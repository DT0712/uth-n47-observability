"""Ảnh hưởng và dòng sự kiện của một lần chạy kịch bản lỗi (GĐ3 nâng cấp: giám sát trực tiếp).

Ảnh hưởng: chỉ số người dùng thấy được, so với baseline là trung bình khoảng T0 − 5 phút → T0 (T0 = lúc gây lỗi sớm nhất),
thu ngắn lại nếu khoảng đó còn dính lần chạy trước (xem baseline_window).
Biểu thức chỉ lấy từ danh mục dựng sẵn IMPACT_METRICS (recording rule/metric của lab), không từ người dùng.

Điểm "Ảnh hưởng người dùng" 0–100 (impact score; tính ở đây để giao diện, báo cáo và tự hủy ở GĐ4 dùng cùng giá trị):
  - 30 điểm: probe thành công giảm so với baseline (giảm hết = 30);
  - 20 điểm: lưu lượng nginx giảm: bắt đầu tính khi giảm quá 20 % (dưới mức đó là dao động thường), giảm 80 % = 20;
  - 20 điểm: tỷ lệ 5xx tăng so với baseline (tăng bằng ngưỡng service_error_ratio = 20);
  - 15 điểm: p95 tăng, thang log: gấp 10 lần baseline hoặc vượt ngưỡng service_latency_p95_seconds = 15;
  - 15 điểm: lan truyền, mỗi cảnh báo vai trò extra/unrelated 5 điểm, tối đa 15.
Sàn điểm: phần phục vụ người dùng coi như bị down (probe < 50 % hoặc lưu lượng nginx giảm > 80 %) thì điểm tối thiểu là
FLOOR_SCORE (mức cao); lý do trả trong `floor_reasons`. Sàn chỉ xét khi baseline bình thường: probe ≥ 50 %, lưu lượng ≥
ngưỡng service_min_request_rate_rps (ít request quá thì % giảm không có nghĩa).
Tải trên đối tượng bị gây lỗi (CPU/RAM/đĩa, trạng thái service...) nằm ở `targets`, KHÔNG tính vào điểm.
Giá trị dùng để chấm là mức tệ nhất kể từ T0 (không phải giá trị hiện tại), để điểm không tụt khi lỗi vừa được gỡ.
Thiếu dữ liệu một chỉ số thì phần đó 0 điểm và được liệt kê trong `missing`. Prometheus lỗi → score = None.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import models as m
from app.services import reports
from app.services.fault_catalog import LAB_CONFIG
from app.services.monitoring import iso, step_for, threshold_map
from app.services.prometheus import PrometheusAPI, PrometheusError, as_float, selector

BASELINE_S = 300  # baseline = T0 − 5 phút → T0
BASELINE_MIN_S = 120  # còn ít hơn mức này sau khi thu ngắn thì % thay đổi không đáng tin: phải ghi rõ
BASELINE_USABLE_S = 30  # ít hơn 2 mẫu thì không đủ làm mốc: dùng lại cả 5 phút (vẫn kèm ghi chú)
# Sau khi gỡ lỗi, chỉ số còn mang dư âm: rate[1m] + 15 s scrape + 15 s đánh giá luật. Đo trên lab thật: lưu lượng về mức thường sau 84 s
RECOVERY_S = 90.0
TAIL_S = 180  # sau khi gỡ lỗi xem thêm 3 phút (chỉ số hồi phục)
SPARK_POINTS = 60
RETENTION_S = 15 * 86400  # PROM_RETENTION của lab: quá hạn này Prometheus không còn dữ liệu để chụp

# Khoảng trống giữa hai mẫu lớn hơn 2 chu kỳ scrape là gián đoạn. Dung sai 1 s: trên lab thật hai mẫu cách nhau 14,7–15,3 s, nên
# hụt đúng một mẫu cho khoảng trống 30 s cộng trừ phần dao động này.
GAP_S = 2.0 * LAB_CONFIG["scrape_interval_s"]
GAP_JITTER_S = 1.0
GAP_STEP_S = 5.0
GAP_NOTE = "Số liệu bị gián đoạn, điểm có thể thấp hơn thực tế"

# Lý do không có số liệu. Hai lý do đầu là kết luận cuối, lưu vào impact_snapshot dạng {"unavailable": <mã>}
UNAVAILABLE = {
    "no_data": "Không có số liệu: Prometheus không có dữ liệu của khoảng thời gian này.",
    "expired": "Không có số liệu: không chụp được trong 15 ngày Prometheus còn giữ dữ liệu.",
    "not_injected": "Không có số liệu: lần chạy chưa gây lỗi.",
    "prometheus_error": "Không có số liệu: Prometheus không phản hồi. Portal sẽ tự thử chụp lại.",
}

BASELINE_NOTE = "Baseline bị ảnh hưởng bởi lần chạy #{}, % thay đổi có thể sai"

# key -> (tên hiển thị, biểu thức, đơn vị, chiều xấu: "down" = giảm là xấu, "up" = tăng là xấu)
IMPACT_METRICS: dict[str, tuple[str, str, str, str]] = {
    "probe_success": ("Probe thành công", selector("probe_success"), "ratio", "down"),
    "error_ratio": ("Tỷ lệ lỗi 5xx (demo-app)", selector("lab:service_error_ratio:ratio", {"service": "demo-app"}), "ratio", "up"),
    "latency_p95": ("Latency p95 (demo-app)", selector("lab:service_latency_p95:seconds", {"service": "demo-app"}), "s", "up"),
    "request_rate": ("Lưu lượng nginx", selector("lab:nginx_request_rate:rps", {"service": "nginx"}), "rps", "down"),
}
# Nhãn hiện cho người dùng (luồng sự kiện, báo cáo); khớp format.ts của giao diện
ROLE_LABEL = {"root": "Cảnh báo gốc", "expected": "Mong đợi", "extra": "Sau khi gỡ (nhiễu)", "unrelated": "Không liên quan"}
MODE_LABEL = {"measure": "Đo", "explore": "Khám phá"}
STATUS_LABEL = {"completed": "Hoàn tất", "failed": "Thất bại", "cancelled": "Đã hủy"}
WEIGHTS = {"probe_success": 30, "request_rate": 20, "error_ratio": 20, "latency_p95": 15, "spread": 15}
HIGH_SCORE = 70  # từ đây là mức cao
FLOOR_SCORE = float(HIGH_SCORE)
PROBE_DOWN = 0.5
TRAFFIC_NOISE, TRAFFIC_DOWN = 0.2, 0.8  # tỷ lệ giảm: dưới 20 % bỏ qua, quá 80 % coi như mất dịch vụ
OVERLAP_S = 60.0  # dư âm của lần chạy trước trong các chỉ số rate[1m]
MIN_RPS = 0.6  # khi không đọc được ngưỡng service_min_request_rate_rps

# Trạng thái service: KHÔNG dùng `up` của nginx/postgres, vì đó là exporter (vẫn 1 khi dịch vụ dừng); cùng chỉ số với alerts.yml
NGINX_UP = selector("nginx_up", {"job": "nginx"})
SERVICE_UP = {"nginx": NGINX_UP, "postgresql": selector("pg_up", {"job": "postgres"}), "demo-app": selector("up", {"job": "demo-app"})}
HOST_LOAD = {"cpu": ("CPU", "lab:host_cpu_usage:percent", {}, "host_cpu_usage_percent"),
             "memory": ("RAM", "lab:host_memory_usage:percent", {}, "host_memory_usage_percent"),
             "disk": ("Đĩa /mnt/labdisk", "lab:filesystem_usage:percent", {"mountpoint": "/mnt/labdisk"}, "filesystem_usage_percent")}


def level(score: float | None) -> str | None:
    if score is None:
        return None
    return "low" if score < 30 else "medium" if score < HIGH_SCORE else "high"


def _clamp(x: float) -> float:
    return max(0.0, min(1.0, x))


def _mean_by_time(rows: list[dict]) -> list[list]:
    """Gộp nhiều series (vd. 3 probe) thành trung bình theo thời điểm."""
    acc: dict[float, list[float]] = {}
    for r in rows:
        for t, v in r["values"]:
            f = as_float(v)
            if f is not None:
                acc.setdefault(float(t), []).append(f)
    return [[t, sum(vs) / len(vs)] for t, vs in sorted(acc.items())]


def _pct(now: float | None, base: float | None) -> float | None:
    if now is None or base is None or base == 0:
        return None
    return round((now - base) / abs(base) * 100, 1)


def _downsample(points: list[list], n: int) -> list[list]:
    if len(points) <= n:
        return points
    stride = len(points) / n
    return [points[int(i * stride)] for i in range(n - 1)] + [points[-1]]


def ended_at(run: m.FaultRun) -> datetime | None:
    """Lúc hết lỗi. Lần chạy đã kết thúc mà không xác nhận được đã gỡ (VM mất liên lạc) thì lấy hạn VM tự gỡ."""
    if run.status in m.FAULT_RUN_ACTIVE or run.injected_at is None:
        return run.recovered_at
    return run.recovered_at or max((s.injected_at + timedelta(seconds=s.vm_duration_s) for s in run.steps if s.injected_at),
                                   default=run.injected_at)


def window_of(run: m.FaultRun, now: datetime) -> tuple[float, float, float] | None:
    """(T0, start, end) theo giây epoch; None nếu chưa gây lỗi."""
    if run.injected_at is None:
        return None
    t0 = run.injected_at.timestamp()
    end = now.timestamp()
    ended = ended_at(run)
    if ended is not None and run.status not in ("running",):
        end = min(end, ended.timestamp() + TAIL_S)
    return t0, t0 - BASELINE_S, max(end, t0 + 15)


def _previous_run(db: Session, run: m.FaultRun) -> tuple[int, float] | None:
    """(id, lúc hết dư âm theo epoch) của lần chạy khác còn dính vào T0 − 5 phút → T0 muộn nhất; None nếu khoảng này sạch.
    Lần chạy khác còn lỗi lúc T0 thì "hết dư âm" là chính T0 (không còn đoạn sạch nào)."""
    if run.injected_at is None:
        return None
    t0 = run.injected_at.timestamp()
    rows = db.scalars(select(m.FaultRun).where(
        m.FaultRun.id != run.id, m.FaultRun.injected_at.is_not(None), m.FaultRun.injected_at < run.injected_at,
        or_(m.FaultRun.recovered_at.is_(None), m.FaultRun.status.in_(m.FAULT_RUN_ACTIVE),
            m.FaultRun.recovered_at > run.injected_at - timedelta(seconds=BASELINE_S + RECOVERY_S)))).all()
    found = None
    for other in rows:
        ended = None if other.status == "running" else ended_at(other)
        clean_from = t0 if ended is None else min(t0, ended.timestamp() + RECOVERY_S)
        if clean_from > t0 - BASELINE_S and (found is None or (clean_from, other.id) > (found[1], found[0])):
            found = other.id, clean_from
    return found


def baseline_window(db: Session, run: m.FaultRun, t0: float) -> tuple[float, int | None]:
    """(lúc bắt đầu tính baseline, id lần chạy làm baseline không đáng tin hoặc None).

    Khoảng T0 − 5 phút dính lúc gây lỗi hoặc khôi phục của lần chạy trước thì chỉ lấy đoạn liền trước T0, sau khi lần chạy đó hết
    dư âm. Đoạn còn lại dưới BASELINE_MIN_S thì vẫn dùng nhưng nêu tên lần chạy đó."""
    prev = _previous_run(db, run)
    if prev is None:
        return t0 - BASELINE_S, None
    run_id, clean_from = prev
    left = t0 - clean_from
    return (clean_from if left >= BASELINE_USABLE_S else t0 - BASELINE_S), (run_id if left < BASELINE_MIN_S else None)


def baseline_note(run_id: int | None) -> str | None:
    return None if run_id is None else f"{BASELINE_NOTE.format(run_id)}."


def overlapping_runs(db: Session, run: m.FaultRun, now: datetime) -> list[int]:
    """Các lần chạy khác có lỗi trùng thời gian với lần chạy này. Điểm ảnh hưởng đo trên TOÀN LAB nên khi có trùng thì không
    biết lần chạy nào gây ra: giao diện hiện banner, và không tự hủy theo ảnh hưởng. Lần chạy vừa gỡ lỗi trong OVERLAP_S
    trước T0 cũng tính (chỉ số dùng rate[1m] còn mang dư âm của nó)."""
    other = select(m.FaultRun.id).where(m.FaultRun.id != run.id).order_by(m.FaultRun.id)
    if run.injected_at is None:
        return list(db.scalars(other.where(m.FaultRun.status.in_(m.FAULT_RUN_ACTIVE))))
    end = run.recovered_at if run.recovered_at is not None and run.status != "running" else now
    return list(db.scalars(other.where(
        m.FaultRun.injected_at.is_not(None), m.FaultRun.injected_at <= end,
        or_(m.FaultRun.status.in_(m.FAULT_RUN_ACTIVE),
            m.FaultRun.recovered_at >= run.injected_at - timedelta(seconds=OVERLAP_S)))))


def role_counts(db: Session, run: m.FaultRun) -> dict[str, int]:
    rows = db.execute(select(m.FaultRunAlert.role, func.count()).where(m.FaultRunAlert.fault_run_id == run.id)
                      .group_by(m.FaultRunAlert.role)).all()
    out = {"root": 0, "expected": 0, "extra": 0, "unrelated": 0}
    out.update({role: n for role, n in rows})
    return out


def _zero_when_down(points: list[list], up: list[list]) -> list[list]:
    """nginx dừng thì exporter không còn số đếm request: chuỗi lưu lượng BIẾN MẤT chứ không về 0. Lúc nginx_up = 0 thì
    lưu lượng là 0."""
    merged = {t: v for t, v in points}
    merged.update({t: 0.0 for t, v in up if v == 0})
    return [[t, v] for t, v in sorted(merged.items())]


def _metric(prom: PrometheusAPI, key: str, t0: float, base_from: float, start: float, end: float, step: float) -> dict[str, Any]:
    title, expr, unit, bad = IMPACT_METRICS[key]
    points = _mean_by_time(prom.query_range(expr, start, end, step))
    if key == "request_rate":
        points = _zero_when_down(points, _mean_by_time(prom.query_range(NGINX_UP, start, end, step)))
    return {"key": key, "title": title, "unit": unit, "bad": bad, **_compare(points, bad, t0, base_from)}


def _longest_gap(prom: PrometheusAPI, run: m.FaultRun, t0: float, now: datetime) -> float | None:
    """Khoảng trống dài nhất (giây) giữa hai mẫu trong lúc đang có lỗi, nếu quá GAP_S; None = số liệu liên tục.

    Phải hỏi timestamp(): truy vấn giá trị bình thường được Prometheus điền lại bằng mẫu cũ tới 5 phút nên không thấy khoảng
    trống. Chỉ xét probe_success và nginx_up: hai chuỗi này luôn có mẫu (0 hoặc 1) khi Prometheus và exporter hoạt động, kể cả
    lúc dịch vụ dừng. Chuỗi p95, 5xx, lưu lượng mất đi khi dịch vụ dừng là do chính lỗi, không phải gián đoạn."""
    ended = ended_at(run) if run.status != "running" else None
    limit = max((s.injected_at.timestamp() + s.vm_duration_s for s in run.steps if s.injected_at), default=t0)
    stop = min((ended or now).timestamp(), limit)
    start, end = t0 - 4 * LAB_CONFIG["scrape_interval_s"], min(stop + GAP_S, now.timestamp())
    worst = 0.0
    for expr in (IMPACT_METRICS["probe_success"][1], NGINX_UP):
        for r in prom.query_range(f"timestamp({expr})", start, end, GAP_STEP_S):
            seen = sorted({f for _, v in r["values"] if (f := as_float(v)) is not None})
            if not seen:
                continue
            marks = [min(start, seen[0]), *seen, max(end, seen[-1])]  # hai đầu: chuỗi bắt đầu muộn hoặc mất hẳn
            worst = max([worst, *(b - a for a, b in zip(marks, marks[1:]) if a < stop and b > t0)])
    return round(worst, 1) if worst > GAP_S + GAP_JITTER_S else None


def gap_note(gap_s: float | None) -> str | None:
    return None if gap_s is None else f"{GAP_NOTE} (khoảng trống dài nhất {gap_s:.0f} s)."


def _compare(points: list[list], bad: str, t0: float, base_from: float) -> dict[str, Any]:
    before = [v for t, v in points if base_from <= t < t0]
    after = [v for t, v in points if t >= t0]
    baseline = sum(before) / len(before) if before else None
    current = points[-1][1] if points else None
    worst = (min(after) if bad == "down" else max(after)) if after else None
    return {"baseline": baseline, "current": current, "worst": worst,
            "change_pct": _pct(current, baseline), "worst_change_pct": _pct(worst, baseline),
            "spark": [[t, round(v, 6)] for t, v in _downsample(points, SPARK_POINTS)]}


def _target_spec(s: m.FaultRunStep) -> tuple[str, str, str, str, str, str | None] | None:
    """Bước -> (key, tên, biểu thức, đơn vị, chiều xấu, tên ngưỡng) của chỉ số cho thấy lỗi đang tác động lên đối tượng."""
    if s.scenario in HOST_LOAD:
        title, rule, labels, thr = HOST_LOAD[s.scenario]
        return f"{s.scenario}-{s.host}", f"{title} {s.host}", selector(rule, {"instance": s.host, **labels}), "%", "up", thr
    if s.scenario == "service-stop" and s.params.get("service") in SERVICE_UP:
        name = str(s.params["service"])
        return f"up-{name}", f"Dịch vụ {name}", SERVICE_UP[name], "up", "down", None
    if s.scenario == "latency":
        return "latency_p95", *IMPACT_METRICS["latency_p95"], "service_latency_p95_seconds"
    if s.scenario == "errors":
        return "error_ratio", *IMPACT_METRICS["error_ratio"], "service_error_ratio"
    return None


def _targets(prom: PrometheusAPI, run: m.FaultRun, thr: dict[str, float | None], t0: float, base_from: float, start: float,
             end: float, step: float) -> list[dict[str, Any]]:
    """Tải/trạng thái của từng đối tượng bị gây lỗi (mỗi đối tượng một dòng dù có nhiều bước)."""
    specs = {spec[0]: spec for s in run.steps if (spec := _target_spec(s))}
    out = []
    for key, title, expr, unit, bad, thr_name in specs.values():
        limit = thr.get(thr_name) if thr_name else None
        row = {"key": key, "title": title, "unit": unit, "bad": bad, "threshold": limit,
               **_compare(_mean_by_time(prom.query_range(expr, start, end, step)), bad, t0, base_from)}

        def over(v: float | None, unit: str = unit, limit: float | None = limit) -> bool | None:
            if v is None:
                return None
            return v < 1 if unit == "up" else None if limit is None else v > limit

        row["breached"], row["worst_breached"] = over(row["current"]), over(row["worst"])
        out.append(row)
    return out


def floor_reasons(metrics: dict[str, dict], thr: dict[str, float | None]) -> list[str]:
    """Lý do áp sàn điểm (rỗng = không áp)."""
    out = []
    x = metrics.get("probe_success")
    if x and x["baseline"] is not None and x["worst"] is not None and x["baseline"] >= PROBE_DOWN > x["worst"]:
        out.append(f"probe thành công chỉ còn {x['worst'] * 100:.0f}%")
    drop = _traffic_drop(metrics, thr)
    if drop is not None and drop > TRAFFIC_DOWN:
        out.append(f"lưu lượng nginx giảm {drop * 100:.0f}%")
    return out


def _traffic_drop(metrics: dict[str, dict], thr: dict[str, float | None]) -> float | None:
    x = metrics.get("request_rate")
    if not x or x["baseline"] is None or x["worst"] is None:
        return None
    if x["baseline"] < (thr.get("service_min_request_rate_rps") or MIN_RPS):
        return 0.0
    return _clamp((x["baseline"] - x["worst"]) / x["baseline"])


def score_parts(metrics: dict[str, dict], roles: dict[str, int], thr: dict[str, float | None]) -> tuple[dict[str, float], list[str]]:
    parts: dict[str, float] = {}
    missing: list[str] = []

    def have(key: str) -> dict | None:
        x = metrics.get(key)
        if x is None or x["baseline"] is None or x["worst"] is None:
            missing.append(key)
            return None
        return x

    if x := have("probe_success"):
        parts["probe_success"] = WEIGHTS["probe_success"] * (
            _clamp((x["baseline"] - x["worst"]) / x["baseline"]) if x["baseline"] > 0 else 0.0)
    if have("request_rate"):
        drop = _traffic_drop(metrics, thr) or 0.0
        parts["request_rate"] = WEIGHTS["request_rate"] * _clamp((drop - TRAFFIC_NOISE) / (TRAFFIC_DOWN - TRAFFIC_NOISE))
    if x := have("error_ratio"):
        limit = thr.get("service_error_ratio") or 0.05
        parts["error_ratio"] = WEIGHTS["error_ratio"] * _clamp((x["worst"] - x["baseline"]) / limit)
    if x := have("latency_p95"):
        limit = thr.get("service_latency_p95_seconds")
        if limit is not None and x["worst"] >= limit:
            parts["latency_p95"] = float(WEIGHTS["latency_p95"])
        elif x["baseline"] > 0 and x["worst"] > x["baseline"]:
            parts["latency_p95"] = WEIGHTS["latency_p95"] * _clamp(math.log10(x["worst"] / x["baseline"]))
        else:
            parts["latency_p95"] = 0.0
    parts["spread"] = float(min(WEIGHTS["spread"], 5 * (roles.get("extra", 0) + roles.get("unrelated", 0))))
    return {k: round(v, 1) for k, v in parts.items()}, missing


def _empty(db: Session, run: m.FaultRun, now: datetime) -> dict[str, Any]:
    """Khung kết quả khi chưa có (hoặc không có) số liệu từ Prometheus."""
    roles = role_counts(db, run)
    shared = overlapping_runs(db, run, now)
    return {"t0": run.injected_at, "baseline_s": BASELINE_S, "start": None, "end": None, "step_s": None,
                            "metrics_available": True, "metrics": [], "probes": [], "roles": roles, "score": None,
                            "level": None, "parts": {}, "missing": [], "targets": [], "floor_reasons": [], "unavailable": None, "gap_s": None,
                            "baseline_affected_by": None,
                            "shared_with": shared, "shared_active": bool(shared) and db.scalar(
                                select(func.count()).where(m.FaultRun.id.in_(shared),
                                                           m.FaultRun.status.in_(m.FAULT_RUN_ACTIVE))) > 0}


def impact(db: Session, prom: PrometheusAPI, run: m.FaultRun, now: datetime) -> dict[str, Any]:
    base = _empty(db, run, now)
    roles = base["roles"]
    win = window_of(run, now)
    if win is None:
        return base | {"unavailable": None if run.status in m.FAULT_RUN_ACTIVE else "not_injected"}
    t0, start, end = win
    step = step_for(end - start)
    base_from, affected = baseline_window(db, run, t0)
    base.update(baseline_s=round(t0 - base_from), baseline_affected_by=affected, start=iso(start), end=iso(end), step_s=step)
    try:
        metrics = {key: _metric(prom, key, t0, base_from, start, end, step) for key in IMPACT_METRICS}
        probes = [{"instance": r["metric"].get("instance", ""), "value": as_float(r["value"][1])}
                  for r in prom.query(selector("probe_success"))]
        thr = threshold_map(prom)
        targets = _targets(prom, run, thr, t0, base_from, start, end, step)
        gap_s = _longest_gap(prom, run, t0, now)
    except PrometheusError:
        base["metrics_available"], base["unavailable"] = False, "prometheus_error"
        base["parts"] = {"spread": float(min(WEIGHTS["spread"], 5 * (roles["extra"] + roles["unrelated"])))}
        return base
    parts, missing = score_parts(metrics, roles, thr)
    if len(missing) == len(IMPACT_METRICS) and run.status not in m.FAULT_RUN_ACTIVE:
        return base | {"unavailable": "no_data"}  # đừng hiện 0 điểm "mức thấp" khi thật ra không biết gì
    reasons = floor_reasons(metrics, thr)
    score = round(min(100.0, max(sum(parts.values()), FLOOR_SCORE if reasons else 0.0)), 1)
    base.update(metrics=list(metrics.values()), probes=sorted(probes, key=lambda p: p["instance"]), score=score,
                level=level(score), parts=parts, missing=missing, targets=targets, floor_reasons=reasons, gap_s=gap_s)
    return base


LIVE_KEYS = ("t0", "roles", "shared_with", "shared_active", "unavailable")  # lấy từ DB lúc xem, không đóng băng trong bản chốt


def snapshot(db: Session, prom: PrometheusAPI, run: m.FaultRun, now: datetime) -> dict[str, Any] | None:
    """Bản chốt để lưu vào impact_snapshot (JSON thuần). None nếu Prometheus trả lời nhưng không có số liệu nào; Prometheus
    không phản hồi thì raise PrometheusError để nơi gọi thử lại sau."""
    d = impact(db, prom, run, now)
    if d["unavailable"] == "prometheus_error":
        raise PrometheusError("Không đọc được Prometheus")
    if d["unavailable"]:
        return None
    out = {k: v for k, v in d.items() if k not in LIVE_KEYS}
    if now.timestamp() > d["end"].timestamp() + TAIL_S:
        out["probes"] = []  # chụp bù muộn: trạng thái probe lúc này không nói gì về lần chạy
    return out | {"start": d["start"].isoformat(), "end": d["end"].isoformat()}


def current(db: Session, prom: PrometheusAPI, run: m.FaultRun, now: datetime) -> dict[str, Any]:
    """Ảnh hưởng để hiển thị: bản chốt nếu có (lần chạy đã xong), không thì tính từ Prometheus."""
    if run.impact_snapshot is None or run.status in m.FAULT_RUN_ACTIVE:
        return impact(db, prom, run, now)
    snap = run.impact_snapshot
    base = _empty(db, run, now)
    if "unavailable" in snap:
        return base | {"unavailable": snap["unavailable"]}
    if "baseline_affected_by" not in snap and (prev := _previous_run(db, run)):
        base["baseline_affected_by"] = prev[0]  # bản chốt cũ: baseline tính trên cả 5 phút, chưa bỏ đoạn dính lần chạy trước
    return {**base, **snap, "start": datetime.fromisoformat(snap["start"]), "end": datetime.fromisoformat(snap["end"])}


# ------------------------------------------------------------------ dòng sự kiện
def _ev(events: list, key: str, at: datetime | None, kind: str, severity: str, title: str, *, step: int | None = None,
        detail: str | None = None) -> None:
    if at is not None:
        events.append({"id": key, "at": at, "kind": kind, "severity": severity, "step_idx": step, "title": title,
                       "detail": detail})


def _step_name(s: m.FaultRunStep) -> str:
    what = f"dừng {s.params.get('service')}" if s.scenario == "service-stop" else s.scenario
    return f"Bước {s.idx + 1}: {what} trên {s.host}"


def timeline(db: Session, prom: PrometheusAPI, run: m.FaultRun, now: datetime) -> dict[str, Any]:
    """Các mốc của lần chạy và từng bước, cảnh báo đã khớp (Prometheus bắn, portal nhận, resolved), theo thời gian.
    Cảnh báo đang pending (chưa đủ `for`) đọc trực tiếp từ ALERTS khi lần chạy còn hoạt động."""
    ev: list[dict[str, Any]] = []
    _ev(ev, "run-requested", run.requested_at, "run_requested", "info",
        f"Bắt đầu lần chạy #{run.id}: {reports.case_name(run)}", detail=f"{len(run.steps)} bước, chế độ {MODE_LABEL.get(run.mode, run.mode)}")
    for s in run.steps:
        planned = run.requested_at + timedelta(seconds=s.start_after_s)
        if s.status == "pending":
            _ev(ev, f"step-{s.idx}-planned", planned, "step_planned", "info", f"{_step_name(s)} (chờ tới giờ)")
        _ev(ev, f"step-{s.idx}-injected", s.injected_at, "step_injected", "warning", f"{_step_name(s)}: gây lỗi",
            step=s.idx, detail=f"giữ tối đa {s.hold_s} s, chờ {s.root_alert}")
        if s.recovered_at is not None:
            _ev(ev, f"step-{s.idx}-recovered", s.recovered_at, "step_recovered", "info", f"{_step_name(s)}: gỡ lỗi",
                step=s.idx, detail=s.stop_reason)
        if s.status in ("failed", "cancelled") and s.injected_at is None:
            _ev(ev, f"step-{s.idx}-{s.status}", s.recovered_at or planned, f"step_{s.status}",
                "warning" if s.status == "failed" else "info",
                f"{_step_name(s)}: {'lỗi' if s.status == 'failed' else 'hủy'}", step=s.idx, detail=s.error or s.stop_reason)
    idx = {s.id: s.idx for s in run.steps}
    rows = db.execute(select(m.FaultRunAlert, m.AlertEpisode).join(m.AlertEpisode)
                      .where(m.FaultRunAlert.fault_run_id == run.id)).all()
    for a, ep in rows:
        sev = ep.severity if ep.severity in ("critical", "warning") else "info"
        name = f"{ep.alertname} ({ep.instance or ep.host or '?'})"
        step = idx.get(a.step_id)
        _ev(ev, f"alert-{ep.id}-firing", ep.starts_at, "alert_firing", sev, f"Prometheus bắn {name}", step=step,
            detail=f"vai trò: {ROLE_LABEL.get(a.role, a.role)}")
        _ev(ev, f"alert-{ep.id}-received", ep.first_received_at, "alert_received", sev, f"Portal nhận {name}", step=step,
            detail=f"sau {a.delay_s:.1f} s kể từ lúc gây lỗi, vai trò: {ROLE_LABEL.get(a.role, a.role)}")
        _ev(ev, f"alert-{ep.id}-resolved", ep.resolved_received_at, "alert_resolved", "info", f"Đã hết {name}", step=step)
    if run.abort_at is not None and run.stop_reason == run.abort_code:
        _ev(ev, "run-aborted", run.abort_at, "run_aborted", "warning",
            "Dừng khẩn cấp tất cả" if run.abort_code == "emergency_stop" else "Tự hủy lần chạy", detail=run.abort_reason)
    if run.status in ("completed", "failed", "cancelled"):
        last = max([e["at"] for e in ev] + ([run.recovered_at] if run.recovered_at else []))
        _ev(ev, "run-finished", last, "run_finished",
            "warning" if run.status == "failed" else "info", f"Kết thúc lần chạy: {STATUS_LABEL.get(run.status, run.status)}",
            detail=run.abort_reason or run.stop_reason)
    ev.sort(key=lambda e: e["at"])  # sort ổn định: cùng thời điểm thì giữ thứ tự sinh (gây lỗi trước, gỡ lỗi sau...)

    pending: list[dict[str, Any]] = []
    available = True
    if run.status in m.FAULT_RUN_ACTIVE:
        hosts = sorted({s.host for s in run.steps})
        try:
            for r in prom.query(selector("ALERTS", {"alertstate": "pending"})):
                lab = r["metric"]
                if lab.get("host") in hosts or any(lab.get("instance", "").startswith(h) for h in hosts):
                    pending.append({"alertname": lab.get("alertname", ""), "instance": lab.get("instance", ""),
                                    "host": lab.get("host"), "severity": lab.get("severity", "warning")})
        except PrometheusError:
            available = False
    return {"now": now, "events": ev, "pending": pending, "prometheus_available": available}
