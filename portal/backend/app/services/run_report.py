"""Báo cáo một lần chạy kịch bản lỗi (GĐ5 nâng cấp): kết luận, ảnh hưởng, dòng thời gian, cảnh báo theo vai trò, khuyến nghị.

Khuyến nghị sinh theo LUẬT cố định (bảng RULES), không dùng AI: mỗi khuyến nghị ghi mã luật, điều kiện của luật và số liệu
làm luật khớp, để người đọc kiểm lại được. Luật "phát hiện" (D..) xếp theo độ ưu tiên và lấy tối đa MAX_ITEMS; chưa đủ
MIN_ITEMS thì bổ sung bằng luật "chung" (C..). Luật khớp mà bị cắt vì quá số lượng được liệt kê ở `omitted`.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import models as m
from app.services import fault_impact, reports
from app.services.fault_catalog import ALERT_FOR_S, LAB_CONFIG
from app.services.fault_stats import MIN_SAMPLES, countable, fault_name, filter_runs, reference
from app.services.prometheus import PrometheusAPI

MIN_ITEMS, MAX_ITEMS = 3, 5
SLOW_MARGIN_S = float(LAB_CONFIG["scrape_interval_s"] + LAB_CONFIG["evaluation_interval_s"])  # một chu kỳ scrape + đánh giá luật
SLOW_RESOLVE_S = 90.0  # GĐ3: resolved sau khi gỡ 27–59 s, cá biệt 85 s
LATENCY_ALERTS = {"ServiceHighLatency", "EndpointSlow"}
ERROR_ALERTS = {"ServiceHighErrorRate"}
FINISHED = ("completed", "failed", "cancelled")


def num(v: float | None, digits: int = 1) -> str:
    return "—" if v is None else f"{v:.{digits}f}".replace(".", ",")


@dataclass
class Ctx:
    run: m.FaultRun
    impact: dict[str, Any]
    alerts: list[dict[str, Any]]  # role, alertname, instance, host, delay_s, step_idx
    samples: int  # số lần chạy hợp lệ có cảnh báo gốc của cùng trường hợp (kể cả lần này)

    @property
    def aborted(self) -> bool:
        return self.run.abort_code is not None and self.run.stop_reason == self.run.abort_code

    def names(self, role: str) -> list[str]:
        return [f"{a['alertname']} ({a['instance'] or a['host'] or '?'})" for a in self.alerts if a["role"] == role]

    def has_alert(self, names: set[str]) -> bool:
        return any(a["alertname"] in names for a in self.alerts)

    def metric(self, key: str) -> dict[str, Any]:
        return next((x for x in self.impact["metrics"] if x["key"] == key), {})

    def full(self, part: str) -> bool:
        """Phần điểm này đạt tối đa: chỉ số vượt ngưỡng cảnh báo (p95: hoặc gấp 10 lần baseline)."""
        return (self.impact["parts"] or {}).get(part, 0) >= fault_impact.WEIGHTS[part]


Hit = tuple[str, str, str]  # (tiêu đề, bằng chứng, việc nên làm)


@dataclass(frozen=True)
class Rule:
    id: str
    condition: str
    check: Callable[[Ctx], Hit | None]


# ------------------------------------------------------------------ luật phát hiện, theo thứ tự ưu tiên
def _why_failed(run: m.FaultRun) -> str:
    if run.injected_at is None:
        return run.error or "bị hủy trước khi gây lỗi"
    return run.error or "; ".join(run.invalid_reasons) or "dừng giữa chừng"


def _failed(c: Ctx) -> Hit | None:
    if c.run.status == "completed":
        return None
    return ("Sửa nguyên nhân khiến lần chạy không hoàn tất", f"Trạng thái {c.run.status}: {_why_failed(c.run)}.",
            "Kiểm VM có trả lời không (`obslab-fault status` trên VM), dịch vụ đích có đang chạy không, rồi chạy lại.")


ABORT_ADVICE = {
    "prometheus_lost": "Kiểm container Prometheus và tài nguyên VM monitor trước khi chạy lại: không có Prometheus thì không đo được gì.",
    "overtime": "Kiểm vì sao bước không gỡ đúng hạn (VM treo, SSH chậm) và xem lại thời gian giữ của từng bước.",
    "impact_high": "Nếu mức ảnh hưởng này là chủ đích thì tăng ngưỡng tự hủy hoặc tắt; nếu không, giảm cường độ hoặc rút ngắn thời gian giữ.",
    "unrelated_critical": "Tìm vì sao lỗi lan sang máy ngoài phạm vi trước khi chạy lại; chạy riêng từng bước để khoanh vùng.",
    "emergency_stop": "Ghi lại lý do dừng khẩn cấp vào ghi chú sự cố; kiểm mọi VM đã sạch lỗi rồi mới chạy lại.",
}


def _aborted(c: Ctx) -> Hit | None:
    if not c.aborted:
        return None
    return ("Xử lý nguyên nhân bị hủy rồi chạy lại", f"{c.run.abort_reason}.", ABORT_ADVICE.get(c.run.abort_code or "", ""))


def _invalid(c: Ctx) -> Hit | None:
    if c.run.valid or c.aborted or c.run.status != "completed":
        return None
    return ("Làm sạch điều kiện đo rồi đo lại", f"Không hợp lệ: {'; '.join(c.run.invalid_reasons) or 'không rõ lý do'}.",
            "Chờ cảnh báo cũ hết hẳn, kiểm độ trễ đánh giá luật (SC-04) và đồng hồ VM; bật \"Chỉ chạy khi điều kiện đo đạt\" khi chạy lại.")


def _not_detected(c: Ctx) -> Hit | None:
    missed = [s for s in c.run.steps if s.injected_at and s.root_detection_s is None and s.stop_reason == "not_detected"]
    if not missed:
        return None
    what = "; ".join(f"{fault_name(s.scenario, s.host, s.params)}: giữ {s.hold_s} s không có {s.root_alert}"
                     f" (for {ALERT_FOR_S.get(s.root_alert, '?')} s)" for s in missed)
    return ("Xem lại luật, ngưỡng và `for` của cảnh báo gốc", f"{what}.",
            "Kiểm biểu thức của luật trên Prometheus trong khoảng gây lỗi: chỉ số có vượt ngưỡng không, vượt có đủ lâu hơn `for` "
            "không, nhãn có khớp không, cảnh báo có bị inhibit không.")


def _slow(c: Ctx) -> Hit | None:
    slow = []
    for s in c.run.steps:
        ref = reference(fault_name(s.scenario, s.host, s.params))
        if ref and s.root_detection_s is not None and s.root_detection_s > ref["mean"] + SLOW_MARGIN_S:
            slow.append(f"{fault_name(s.scenario, s.host, s.params)}: {num(s.root_detection_s)} s so với TB GĐ3 {num(ref['mean'])} s ({ref['suite']})")
    if not slow:
        return None
    return ("Tìm nguyên nhân phát hiện chậm", f"{'; '.join(slow)}.",
            "Kiểm độ trễ đánh giá luật của Prometheus (SC-04), `for` của cảnh báo gốc, `group_wait` của Alertmanager; tham số lỗi nhẹ hơn "
            "đợt đo GĐ3 cũng làm chỉ số vượt ngưỡng muộn hơn.")


def _spread(c: Ctx) -> Hit | None:
    names = c.names("unrelated")
    if not names:
        return None
    return ("Hạn chế lỗi lan sang thành phần khác", f"{len(names)} cảnh báo ngoài dự kiến: {', '.join(names)}.",
            "Nếu do lần chạy này gây ra: đặt timeout, circuit breaker và giới hạn kết nối giữa các dịch vụ. Nếu không liên quan: xử lý sự "
            "cố đó trước rồi đo lại.")


def _floor(c: Ctx) -> Hit | None:
    reasons = c.impact["floor_reasons"]
    if not reasons or c.impact["shared_with"]:
        return None
    return ("Giảm điểm lỗi đơn của phần phục vụ người dùng", f"Điểm ảnh hưởng chạm sàn 70: {'; '.join(reasons)}.",
            "Cho dịch vụ tự khởi động lại (systemd `Restart=on-failure`), thêm bản dự phòng sau bộ cân bằng tải hoặc trang lỗi tĩnh để người "
            "dùng không mất hẳn dịch vụ.")


def _latency_gap(c: Ctx) -> Hit | None:
    if not c.full("latency_p95") or c.has_alert(LATENCY_ALERTS):
        return None
    x = c.metric("latency_p95")
    return ("Kiểm luật cảnh báo latency", f"p95 tăng từ {num(x.get('baseline'), 3)} s lên {num(x.get('worst'), 3)} s nhưng không có "
            f"{' hay '.join(sorted(LATENCY_ALERTS))}.",
            "Xem thời gian vượt ngưỡng có đủ `for` không, cảnh báo có bị inhibit có chủ ý không; nếu không thì bổ sung hoặc chỉnh luật.")


def _error_gap(c: Ctx) -> Hit | None:
    if not c.full("error_ratio") or c.has_alert(ERROR_ALERTS):
        return None
    x = c.metric("error_ratio")
    return ("Kiểm luật cảnh báo lỗi 5xx", f"Tỷ lệ 5xx lên tới {num((x.get('worst') or 0) * 100)} % nhưng không có ServiceHighErrorRate.",
            "Xem thời gian vượt ngưỡng có đủ `for` không, lưu lượng có trên mức tối thiểu không, cảnh báo có bị inhibit có chủ ý không.")


def _slow_resolve(c: Ctx) -> Hit | None:
    late = []
    for s in c.run.steps:
        if s.root_detection_s is None or s.recovered_at is None:
            continue
        name = fault_name(s.scenario, s.host, s.params)
        if s.root_resolved_s is None and s.status == "done":
            late.append(f"{name}: chưa nhận resolved của {s.root_alert} khi lần chạy kết thúc")
        elif s.root_resolved_s is not None and s.root_resolved_s > SLOW_RESOLVE_S:
            late.append(f"{name}: resolved sau {num(s.root_resolved_s)} s")
    if not late:
        return None
    return ("Rút ngắn thời gian khôi phục", f"{'; '.join(late)} (GĐ3: 27–59 s, cá biệt 85 s).",
            "Kiểm dịch vụ có lên lại ngay sau khi gỡ lỗi không, rồi xem `keep_firing_for` và `group_interval`.")


def _noise(c: Ctx) -> Hit | None:
    names = c.names("extra")
    if not names:
        return None
    return ("Giảm cảnh báo nhiễu lúc khôi phục", f"{len(names)} cảnh báo tới sau khi đã gỡ lỗi: {', '.join(names)}.",
            "Dùng `keep_firing_for` cho cảnh báo gốc hoặc thêm luật inhibit để cảnh báo hệ quả không gửi khi hệ thống đang hồi phục.")


def _symptom_first(c: Ctx) -> Hit | None:
    early = [s for s in c.run.steps if s.first_detection_s is not None and s.root_detection_s is not None
             and s.first_detection_s < s.root_detection_s - 0.5]
    if not early:
        return None
    return ("Cho cảnh báo chỉ đúng nguyên nhân tới trước", "; ".join(
        f"{fault_name(s.scenario, s.host, s.params)}: cảnh báo đầu tiên {num(s.first_detection_s)} s, {s.root_alert} {num(s.root_detection_s)} s"
        for s in early) + ".",
        "Thêm inhibit hoặc điều kiện `unless` cho cảnh báo triệu chứng (như phương án D ở GĐ3) để người trực thấy nguyên nhân trước.")


def _shared(c: Ctx) -> Hit | None:
    ids = c.impact["shared_with"]
    if not ids:
        return None
    return ("Chạy lại một mình để quy được ảnh hưởng", f"Trùng hoặc sát thời gian với lần chạy {', '.join(f'#{i}' for i in ids)}.",
            "Điểm ảnh hưởng tính chung toàn lab nên không tách được phần của lần chạy này; chạy lại khi không có lần chạy khác.")


FINDINGS: tuple[Rule, ...] = (
    Rule("D01-khong-hoan-tat", "Lần chạy thất bại hoặc bị hủy, không chạy tới hết", _failed),
    Rule("D02-bi-huy", "Lần chạy bị tự hủy hoặc dừng khẩn cấp", _aborted),
    Rule("D03-khong-hop-le", "Lần chạy hoàn tất nhưng không hợp lệ", _invalid),
    Rule("D04-khong-phat-hien", "Giữ lỗi hết thời gian mà không có cảnh báo gốc", _not_detected),
    Rule("D05-phat-hien-cham", f"Cảnh báo gốc chậm hơn TB GĐ3 quá {SLOW_MARGIN_S:.0f} s (một chu kỳ scrape + đánh giá luật)", _slow),
    Rule("D06-lan-truyen", "Có cảnh báo vai trò \"Không liên quan\"", _spread),
    Rule("D07-mat-dich-vu", "Điểm ảnh hưởng chạm sàn 70 và không có lần chạy khác trùng thời gian", _floor),
    Rule("D08-thieu-canh-bao-latency", "p95 vượt ngưỡng hoặc gấp 10 lần baseline mà không có cảnh báo latency", _latency_gap),
    Rule("D09-thieu-canh-bao-5xx", "Tỷ lệ 5xx tăng bằng ngưỡng trở lên mà không có ServiceHighErrorRate", _error_gap),
    Rule("D10-khoi-phuc-cham", f"Cảnh báo gốc resolved sau khi gỡ lỗi quá {SLOW_RESOLVE_S:.0f} s hoặc chưa resolved", _slow_resolve),
    Rule("D11-nhieu-khi-khoi-phuc", "Có cảnh báo tới sau khi đã gỡ lỗi", _noise),
    Rule("D12-trieu-chung-toi-truoc", "Cảnh báo triệu chứng tới trước cảnh báo gốc", _symptom_first),
    Rule("D13-trung-lan-chay-khac", "Có lần chạy khác trùng hoặc sát thời gian", _shared),
)


# ------------------------------------------------------------------ luật chung: chỉ dùng khi chưa đủ MIN_ITEMS
def _few(c: Ctx) -> Hit | None:
    if c.run.mode != "measure" or c.samples >= MIN_SAMPLES:
        return None
    return (f"Đo thêm cho đủ {MIN_SAMPLES} lần", f"Trường hợp {reports.case_name(c.run)} mới có {c.samples} lần đo hợp lệ.",
            "Bấm \"Chạy lại với cấu hình này\" vào các thời điểm khác nhau; dưới 5 mẫu thì trung bình và p95 chỉ để tham khảo.")


def _explore_to_measure(c: Ctx) -> Hit | None:
    if c.run.mode != "explore":
        return None
    cases = list(dict.fromkeys(fault_name(s.scenario, s.host, s.params) for s in c.run.steps))
    return ("Đo riêng từng lỗi của kịch bản", f"Lần chạy khám phá gồm {', '.join(cases)}; không tính vào thống kê.",
            "Chạy từng lỗi ở chế độ đo để có thời gian phát hiện so sánh được.")


def _budget(c: Ctx) -> Hit | None:
    s = next((s for s in c.run.steps if s.root_detection_s is not None and s.root_alert in ALERT_FOR_S), None)
    if s is None:
        return None
    fixed = ALERT_FOR_S[s.root_alert] + LAB_CONFIG["group_wait_s"]
    return ("Cân nhắc phần thời gian phát hiện cố định", f"{s.root_alert}: `for` {ALERT_FOR_S[s.root_alert]} s + group_wait "
            f"{LAB_CONFIG['group_wait_s']} s = {fixed} s trong {num(s.root_detection_s)} s.",
            "Muốn phát hiện nhanh hơn thì giảm `for` trước (đổi lại dễ báo giả hơn); phần còn lại do chu kỳ scrape và đánh giá luật.")


def _stopped_early(c: Ctx) -> Hit | None:
    if any(s.root_detection_s is not None for s in c.run.steps) or any(s.stop_reason == "not_detected" for s in c.run.steps):
        return None
    return ("Chạy lại đủ thời gian", f"Lỗi được gỡ trước khi có cảnh báo gốc (lý do dừng: {c.run.stop_reason or 'không rõ'}).",
            "Để lần chạy tự kết thúc; thời gian giữ phải dài hơn `for` của cảnh báo gốc cộng khoảng 60 s thì mới kết luận được.")


def _runbook(c: Ctx) -> Hit | None:
    return (f"Đi thử runbook {c.run.root_alert}", f"Cảnh báo gốc của lần chạy là {c.run.root_alert}.",
            f"Mở runbook {c.run.root_alert}, làm từng bước chẩn đoán với số liệu của lần chạy này và sửa chỗ chưa đúng.")


def _repeat(c: Ctx) -> Hit | None:
    return ("Giữ làm mốc so sánh", f"Cấu hình lúc chạy đã lưu cùng lần chạy #{c.run.id}.",
            "Sau khi đổi luật, ngưỡng hoặc kiến trúc, chạy lại với cùng cấu hình và dùng trang So sánh để xem thay đổi.")


GENERAL: tuple[Rule, ...] = (
    Rule("C01-it-mau", f"Lần chạy đo và trường hợp này có dưới {MIN_SAMPLES} lần đo hợp lệ", _few),
    Rule("C02-do-rieng", "Lần chạy ở chế độ khám phá", _explore_to_measure),
    Rule("C03-thoi-gian-co-dinh", "Có cảnh báo gốc với `for` đã biết", _budget),
    Rule("C06-dung-som", "Gỡ lỗi trước khi có cảnh báo gốc và chưa hết thời gian giữ", _stopped_early),
    Rule("C04-runbook", "Luôn áp dụng", _runbook),
    Rule("C05-moc-so-sanh", "Luôn áp dụng", _repeat),
)


def recommend(c: Ctx) -> tuple[list[dict[str, Any]], list[str]]:
    """(3–5 khuyến nghị, mã các luật phát hiện khớp nhưng bị cắt)."""
    def run_rules(rules: tuple[Rule, ...], general: bool) -> list[dict[str, Any]]:
        out = []
        for r in rules:
            if hit := r.check(c):
                out.append({"rule": r.id, "condition": r.condition, "general": general, "title": hit[0], "evidence": hit[1],
                            "advice": hit[2]})
        return out

    found = run_rules(FINDINGS, False)
    items = found[:MAX_ITEMS]
    if len(items) < MIN_ITEMS:
        items += run_rules(GENERAL, True)[:MIN_ITEMS - len(items)]
    return items, [x["rule"] for x in found[MAX_ITEMS:]]


# ------------------------------------------------------------------ dựng báo cáo
def _impact(db: Session, prom: PrometheusAPI, run: m.FaultRun, now: datetime) -> dict[str, Any]:
    d = fault_impact.current(db, prom, run, now)
    if d["unavailable"]:
        source, note = "none", fault_impact.UNAVAILABLE[d["unavailable"]]
    elif run.impact_snapshot is not None:
        source, note = "snapshot", "Số liệu đã chốt sau khi lần chạy kết thúc."
    else:
        source, note = "live", "Tính lại từ Prometheus lúc mở báo cáo (lần chạy chưa có số liệu chốt)."
    if d["missing"] and source != "none":
        names = ", ".join(fault_impact.IMPACT_METRICS[k][0] for k in d["missing"])
        note += f" Không có số liệu: {names} (phần điểm này tính 0 nên điểm thật có thể cao hơn)."
    return {**d, "source": source, "source_note": note}


def _conclusion(c: Ctx) -> dict[str, str]:
    run = c.run
    if run.status != "completed":
        return {"verdict": "failed", "text": f"Lần chạy không hoàn tất ({run.status}): {_why_failed(run)}."}
    done = [s for s in run.steps if s.injected_at]
    hit = [s for s in done if s.root_detection_s is not None]
    if run.mode == "explore":
        found = f"{len(hit)}/{len(done)} bước đã gây lỗi có cảnh báo gốc"
    elif run.root_detection_s is not None:
        ref = reference(reports.case_name(run))
        found = f"Phát hiện sau {num(run.root_detection_s)} s bằng {run.root_alert}" + (
            f" (TB GĐ3 {num(ref['mean'])} s)" if ref else "")
    else:
        found = f"Không có cảnh báo gốc {run.root_alert}"
    if c.aborted:
        return {"verdict": "aborted", "text": f"{found}. Lần chạy dừng sớm nên không dùng làm số liệu đo."}
    if not run.valid:
        return {"verdict": "invalid", "text": f"{found}, nhưng không hợp lệ nên không tính vào thống kê."}
    if run.mode == "explore":
        return {"verdict": "detected" if done and len(hit) == len(done) else "not_detected",
                "text": f"{found}. Lần chạy khám phá, không tính vào thống kê."}
    return {"verdict": "detected" if hit else "not_detected", "text": f"{found}."}


def build(db: Session, prom: PrometheusAPI, run: m.FaultRun, now: datetime) -> dict[str, Any]:
    idx = {s.id: s.idx for s in run.steps}
    alerts = [{"role": a.role, "alertname": ep.alertname, "instance": ep.instance, "host": ep.host, "delay_s": a.delay_s,
               "step_idx": idx.get(a.step_id)}
              for a, ep in db.execute(select(m.FaultRunAlert, m.AlertEpisode).join(m.AlertEpisode).where(
                  m.FaultRunAlert.fault_run_id == run.id).order_by(m.FaultRunAlert.delay_s)).all()]
    same = db.scalars(filter_runs(select(m.FaultRun), status="completed", scenario=run.scenario, valid=True, mode="measure",
                                  host=run.target_host)).all()
    case = fault_name(run.scenario, run.target_host, run.params)
    samples = sum(countable(r) and r.root_detection_s is not None and fault_name(r.scenario, r.target_host, r.params) == case
                  for r in same)
    ctx = Ctx(run, _impact(db, prom, run, now), alerts, samples)
    items, omitted = recommend(ctx)
    return {"generated_at": now, "conclusion": _conclusion(ctx), "impact": ctx.impact,
            "abort_reason": run.abort_reason if ctx.aborted else None,
            "timeline": fault_impact.timeline(db, prom, run, now)["events"], "alerts": alerts,
            "recommendations": items, "omitted_rules": omitted, "reference": reference(case) if run.mode == "measure" else None,
            "samples": samples if run.mode == "measure" else None}


ROLE_LABEL = fault_impact.ROLE_LABEL
LEVEL_LABEL = {"low": "thấp", "medium": "vừa", "high": "cao"}


def _cell(v: object) -> str:
    return str(v).replace("\\", "\\\\").replace("|", "\\|").replace("\n", " ")


def _value(x: dict[str, Any], v: float | None) -> str:
    if v is None:
        return "không có số liệu"
    return f"{num(v * 100)} %" if x["unit"] == "ratio" else f"{num(v, 3 if x['unit'] == 's' else 2)} {x['unit']}"


def to_markdown(run: m.FaultRun, rep: dict[str, Any]) -> str:
    def at(t: datetime | None) -> str:
        return t.isoformat(timespec="seconds") if t else "—"

    imp = rep["impact"]
    lines = [f"# Báo cáo lần chạy #{run.id}: {reports.case_name(run)}", "",
             f"- Tạo lúc: {at(rep['generated_at'])} (giờ UTC cho mọi mốc)",
             f"- Chế độ: {run.mode}; trạng thái: {run.status}; hợp lệ: {'có' if run.valid else 'không'}",
             f"- Gây lỗi (T0): {at(run.injected_at)}; gỡ lỗi: {at(run.recovered_at)}; lý do dừng: {run.stop_reason or '—'}",
             *([f"- Lý do bị hủy: {rep['abort_reason']}"] if rep["abort_reason"] else []),
             *([f"- Ghi chú: {' '.join(run.note.split())}"] if run.note else []),
             "", "## Kết luận", "", rep["conclusion"]["text"], "", "## Ảnh hưởng người dùng", ""]
    if imp["score"] is None:
        lines.append("**Không có số liệu.**")
    else:
        lines.append(f"Điểm tệ nhất: **{imp['score']:.0f}/100** (mức {LEVEL_LABEL[imp['level']]}).")
    if imp["floor_reasons"]:
        lines.append(f"Áp sàn 70 điểm vì {'; '.join(imp['floor_reasons'])}.")
    lines += [imp["source_note"]]
    if imp["source"] != "none" and (gap := fault_impact.gap_note(imp["gap_s"])):
        lines += ["", f"**{gap}**", ""]
    if imp["source"] != "none" and (note := fault_impact.baseline_note(imp["baseline_affected_by"])):
        lines += ["", f"**{note}**", ""]
    if imp["shared_with"]:
        lines.append(f"Có lần chạy khác trùng hoặc sát thời gian ({', '.join(f'#{i}' for i in imp['shared_with'])}): điểm tính chung toàn lab.")
    if imp["metrics"] and imp["source"] != "none":
        lines += ["", "| Chỉ số | Trước khi gây lỗi | Tệ nhất |", "|---|---|---|",
                  *(f"| {x['title']} | {_value(x, x['baseline'])} | {_value(x, x['worst'])} |" for x in imp["metrics"])]
    lines += ["", "## Các bước", "", "| # | Bước | Trạng thái | Phát hiện (s) | Resolved sau gỡ (s) | Kết thúc |", "|---|---|---|---|---|---|",
              *(f"| {s.idx + 1} | {fault_name(s.scenario, s.host, s.params)} trên {s.host} | {s.status} | {num(s.root_detection_s)} | "
                f"{num(s.root_resolved_s)} | {_cell(s.stop_reason or s.error or '—')} |" for s in run.steps),
              "", "## Cảnh báo theo vai trò", ""]
    if rep["alerts"]:
        for role, label in ROLE_LABEL.items():
            got = [a for a in rep["alerts"] if a["role"] == role]
            lines.append(f"- {label}: " + (", ".join(f"{a['alertname']} ({a['instance']}) sau {num(a['delay_s'])} s" for a in got) or "không có"))
    else:
        lines.append("Không có cảnh báo nào.")
    lines += ["", "## Dòng thời gian", "", "| Thời điểm | Sự kiện | Chi tiết |", "|---|---|---|",
              *(f"| {at(e['at'])} | {_cell(e['title'])} | {_cell(e['detail'] or '')} |" for e in rep["timeline"]),
              "", "## Khuyến nghị (sinh theo luật)", ""]
    for i, x in enumerate(rep["recommendations"], 1):
        lines += [f"{i}. **{x['title']}**", f"   - Luật: `{x['rule']}`{' (luật chung)' if x['general'] else ''}: {x['condition']}",
                  f"   - Bằng chứng: {x['evidence']}", f"   - Nên làm: {x['advice']}"]
    if rep["omitted_rules"]:
        lines += ["", f"Luật khác cũng khớp: {', '.join(f'`{r}`' for r in rep['omitted_rules'])}."]
    return "\n".join(lines) + "\n"
