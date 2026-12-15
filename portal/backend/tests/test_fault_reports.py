"""GĐ5 nâng cấp: thống kê thời gian phát hiện, bộ lọc, xuất báo cáo, báo cáo từng lần chạy + luật khuyến nghị, chạy lại."""

from __future__ import annotations

import csv
import io
import re
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.db import models as m
from app.services import fault_stats, run_report
from app.services.run_report import FINDINGS, GENERAL, Ctx, recommend
from tests.test_fault_impact import _step_after
from tests.test_fault_safety import DOWN
from tests.test_fault_steps import CPU_WEB, PG_DB_30, explore, run_of
from tests.test_faults import ROOT, _complete, start, tick

T = datetime(2026, 12, 1, 8, 0, tzinfo=timezone.utc)
ROOTS = {"cpu": "HostHighCpu", "memory": "HostHighMemory", "service-stop": "NginxDown"}
RUNS, STATS, REPORT = "/api/faults/runs", "/api/faults/stats", "/api/reports/fault-runs"


def make(**kw) -> m.FaultRun:
    """Lần chạy một bước đã hoàn tất (không lưu DB)."""
    sc, host = kw.pop("scenario", "cpu"), kw.pop("host", "web")
    params = kw.pop("params", {"service": "nginx"} if sc == "service-stop" else {})
    at, root, first = kw.pop("at", T), kw.pop("root", 110.0), kw.pop("first", None)
    resolved, reason = kw.pop("resolved", 28.0), kw.pop("stop_reason", "root_alert_received")
    base = dict(scenario=sc, target_host=host, params=params, hold_s=240, stop_on_alert=True, linger_s=30,
                root_alert=ROOTS[sc], expected_alerts=[ROOTS[sc]], status="completed", valid=True, invalid_reasons=[],
                requested_at=at, injected_at=at, recovered_at=at + timedelta(seconds=150), stop_reason=reason, mode="measure",
                first_detection_s=first or root, root_detection_s=root, root_resolved_s=resolved, max_total_s=240)
    run = m.FaultRun(**base | kw)
    run.steps = [m.FaultRunStep(idx=0, scenario=sc, host=host, params=params, start_after_s=0, hold_s=240, vm_duration_s=300,
                                root_alert=ROOTS[sc], expected_alerts=[ROOTS[sc]], match_labels={"host": host}, status="done",
                                injected_at=run.injected_at, recovered_at=run.recovered_at, stop_reason=reason,
                                first_detection_s=first or root, root_detection_s=root, root_resolved_s=resolved)]
    return run


@pytest.fixture
def add(client, db):
    admin = db.scalar(select(m.User).where(m.User.role == "admin"))

    def _add(**kw) -> int:
        run = make(**kw)
        run.requested_by = admin.id
        db.add(run)
        db.commit()
        return run.id
    return _add


# ------------------------------------------------------------------ thống kê
def test_phan_vi_va_it_mau():
    s = fault_stats.summarize([10, 20, 30, 40, 50])
    assert (s["n"], s["few"], s["mean"], s["median"], s["min"], s["max"], s["q1"], s["q3"]) == (5, False, 30, 30, 10, 50, 20, 40)
    assert s["p95"] == pytest.approx(48) and s["stdev"] == pytest.approx(15.811, abs=1e-3)
    assert fault_stats.summarize([7.0]) | {"stdev": 0} == {
        "n": 1, "few": True, "mean": 7, "median": 7, "p95": 7, "min": 7, "max": 7, "q1": 7, "q3": 7, "stdev": 0}
    none = fault_stats.summarize([])
    assert none["n"] == 0 and none["few"] and none["mean"] is none["p95"] is None  # không phải 0


def test_thong_ke_chi_tinh_measure_hop_le(client, operator_h, add):
    for i, v in enumerate((100, 110, 120, 130, 140)):
        add(root=float(v), at=T + timedelta(hours=i))
    add(scenario="service-stop", root=40.0, resolved=57.0)
    add(root=None, stop_reason="not_detected")                                   # hợp lệ, không phát hiện: tính vào runs
    add(root=999.0, valid=False, invalid_reasons=["bẩn"])
    add(root=999.0, mode="explore")
    add(root=None, status="failed", valid=False)
    d = client.get(STATS, headers=operator_h).json()
    assert d["total"] == 7 and d["detected"] == 6 and d["min_samples"] == 5
    assert d["excluded"] == {"explore": 1, "unfinished": 1, "invalid": 1}
    cases = {c["case"]: c for c in d["cases"]}
    assert set(cases) == {"cpu web", "dừng nginx"}
    cpu = cases["cpu web"]
    assert (cpu["runs"], cpu["n"], cpu["few"], cpu["mean"], cpu["median"], cpu["min"], cpu["max"]) == (6, 5, False, 120, 120, 100, 140)
    assert cpu["p95"] == 138 and [p["value"] for p in cpu["points"]] == [100, 110, 120, 130, 140]
    assert cpu["reference"] == {"mean": 113.9, "suite": "gd3-dot3", "n": 5}
    assert cases["dừng nginx"]["few"] is True and cases["dừng nginx"]["n"] == 1
    cells = {(c["host"], c["column"]): c for c in d["matrix"]["cells"]}
    assert set(cells) == {("web", "cpu"), ("web", "service-stop:nginx")}  # ô không có dữ liệu thì không có mặt
    assert cells["web", "cpu"]["mean"] == 120 and cells["web", "cpu"]["n"] == 5
    assert d["matrix"]["hosts"] == ["web", "db"] and len(d["matrix"]["columns"]) == 8


def test_thong_ke_theo_bo_loc(client, operator_h, add):
    add(root=100.0, at=T)
    add(root=120.0, at=T + timedelta(days=2))
    add(root=90.0, host="db", at=T + timedelta(days=2))

    def q(qs):
        return [(c["case"], c["n"]) for c in client.get(f"{STATS}?{qs}", headers=operator_h).json()["cases"]]
    assert q("host=db") == [("cpu db", 1)] and q("scenario=memory") == []
    assert q("from=2026-12-02T00:00:00Z") == [("cpu db", 1), ("cpu web", 1)]
    assert q("to=2026-12-02T00:00:00Z") == [("cpu web", 1)]
    assert client.get(STATS).status_code == 401


def test_so_lieu_gd3_khop_tai_lieu():
    """GD3_REFERENCE chép từ docs/05-thu-nghiem/thoi-gian-phat-hien.md: tài liệu đổi thì test báo."""
    doc = (ROOT / "docs/05-thu-nghiem/thoi-gian-phat-hien.md").read_text(encoding="utf-8")
    main = {g[0]: g[1] for g in re.findall(r"^\| ([\w ]+) \| \w+ \| [\d,]+ \| ([\d,]+) \|", doc, re.M)}
    after_d = re.findall(r"^\| \| sau(?: \(`gd3-dot4`\))? \|.*\| ([\d,]+) \([\d,–]+\) \|$", doc, re.M)
    v1 = re.findall(r"^\| \| \| \*\*`gd3-dot5`\*\* \| [\d,]+ \| \*\*([\d,]+)\*\*", doc, re.M)
    want = {c: float(main[c].replace(",", ".")) for c in ("memory db", "disk db", "cpu web")}
    want |= dict(zip(("dừng nginx", "dừng demo-app", "dừng postgresql"), (float(x.replace(",", ".")) for x in after_d), strict=True))
    want |= dict(zip(("errors web", "latency web"), (float(x.replace(",", ".")) for x in v1), strict=True))
    assert {k: v[0] for k, v in fault_stats.GD3_REFERENCE.items()} == want


# ------------------------------------------------------------------ lịch sử và xuất theo bộ lọc
def test_lich_su_loc_theo_ngay_va_nhieu_trang_thai(client, operator_h, add):
    a = add(at=T)
    b = add(at=T + timedelta(days=1), status="failed", valid=False)
    c = add(at=T + timedelta(days=2), mode="explore")

    def ids(qs):
        return [r["id"] for r in client.get(f"{RUNS}?{qs}", headers=operator_h).json()["items"]]
    assert ids("") == [c, b, a]
    assert ids("from=2026-12-02T00:00:00Z") == [c, b]
    assert ids("from=2026-12-01T08:00:00Z&to=2026-12-02T08:00:00Z") == [a]  # [from, to)
    assert ids("status=completed,failed&mode=measure") == [b, a]
    assert ids("status=running,recovering") == []


OLD_COLUMNS = ("run_id,case,scenario,target,params,injected_at,valid,invalid_reason,detected,first_alert,first_s,root_alert,"
               "root_s,extra_alerts,recover_noise,unrelated_alerts,recovered_at,root_resolved_s,stop_reason,vm_clock_offset_s,"
               "eval_lag_s")


def test_xuat_theo_bo_loc_giu_cot_cu(client, admin_h, add):
    a = add(root=100.0)
    b = add(root=90.0, host="db", valid=False, invalid_reasons=["bẩn"])
    c = add(mode="explore")
    d = add(status="failed", valid=False, root=None)

    def rows(qs=""):
        text = client.get(f"{REPORT}?format=csv{qs}", headers=admin_h).text.lstrip("﻿")
        more = client.get(f"{REPORT}?format=csv{qs}&extended=1", headers=admin_h).text.lstrip("﻿")
        assert text.splitlines()[0] == OLD_COLUMNS
        assert more.splitlines()[0] == OLD_COLUMNS + ",abort_reason,mode,status"
        old, new = (list(csv.reader(io.StringIO(x))) for x in (text, more))
        assert [r[:21] for r in new] == old  # 21 cột đầu không đổi giá trị
        return [int(x["run_id"]) for x in csv.DictReader(io.StringIO(text))]
    assert rows() == [a]  # mặc định như trước: đo, hợp lệ, hoàn tất
    assert rows("&valid_only=false") == [a, b]
    assert rows("&valid_only=false&mode=all&status=all") == [a, b, c, d]
    assert rows("&valid_only=false&valid=false&mode=all&status=all") == [b, d]
    assert rows("&valid_only=false&mode=all&status=all&host=db") == [b]
    assert rows("&valid_only=false&mode=explore&status=all") == [c]
    md = client.get(f"{REPORT}?format=md&valid_only=false&mode=all&status=all", headers=admin_h).text
    assert "4 lần chạy khớp bộ lọc" in md and "chỉ tính 1 lần chạy đo (measure) hợp lệ" in md
    assert "| cpu web | HostHighCpu | 1 | 0 | 100,0 | 100,0 | 100,0 | 100,0 |  | 100,0 | 1 | ít mẫu |" in md
    assert "cpu db |" not in md  # không hợp lệ: không vào thống kê


# ------------------------------------------------------------------ luật khuyến nghị
def ctx(run=None, alerts=(), samples=5, **impact) -> Ctx:
    base = {"metrics": [], "parts": {}, "floor_reasons": [], "shared_with": []}
    return Ctx(run or make(), base | impact, [dict(zip(("role", "alertname", "instance", "host"), a)) for a in alerts], samples)


def lat(baseline, worst):
    return [{"key": "latency_p95", "baseline": baseline, "worst": worst}]


ABORT = {"stop_reason": "impact_high", "abort_code": "impact_high", "abort_reason": "Điểm 70", "valid": False, "mode": "explore"}
CASES = [  # (luật, khớp, không khớp)
    ("D01", ctx(make(status="failed", error="VM từ chối")), ctx()),
    ("D02", ctx(make(**ABORT)), ctx(make(abort_code="impact_high", abort_reason="x"))),  # đếm ngược rồi thôi: không phải bị hủy
    ("D03", ctx(make(valid=False, invalid_reasons=["lệch giờ"])), ctx(make(**ABORT))),
    ("D04", ctx(make(root=None, stop_reason="not_detected")), ctx(make(root=None, stop_reason="admin_stopped"))),
    ("D05", ctx(make(root=144.0)), ctx(make(root=143.9))),  # TB GĐ3 113,9 + 30
    ("D06", ctx(alerts=[("unrelated", "PostgresDown", "db", "db")]), ctx(alerts=[("extra", "EndpointDown", "web:80", "web")])),
    ("D07", ctx(floor_reasons=["probe thành công chỉ còn 33%"]), ctx(floor_reasons=["x"], shared_with=[2])),
    ("D08", ctx(parts={"latency_p95": 15.0}, metrics=lat(0.05, 0.9)),
     ctx(parts={"latency_p95": 15.0}, metrics=lat(0.05, 0.9), alerts=[("expected", "EndpointSlow", "web", "web")])),
    ("D09", ctx(parts={"error_ratio": 20.0}, metrics=[{"key": "error_ratio", "baseline": 0, "worst": 0.4}]),
     ctx(parts={"error_ratio": 19.9})),
    ("D10", ctx(make(resolved=90.1)), ctx(make(resolved=90.0))),
    ("D11", ctx(alerts=[("extra", "EndpointDown", "web:80", "web")]), ctx()),
    ("D12", ctx(make(first=80.0, root=84.4)), ctx(make(first=84.0, root=84.4))),
    ("D13", ctx(shared_with=[7]), ctx()),
    ("C01", ctx(samples=4), ctx(samples=5)),
    ("C02", ctx(make(mode="explore")), ctx()),
    ("C03", ctx(), ctx(make(root=None))),
    ("C06", ctx(make(root=None, stop_reason="admin_stopped")), ctx(make(root=None, stop_reason="not_detected"))),
]


@pytest.mark.parametrize(("rule", "yes", "no"), CASES, ids=[c[0] for c in CASES])
def test_tung_luat_khuyen_nghi(rule, yes, no):
    r = next(r for r in (*FINDINGS, *GENERAL) if r.id.startswith(rule))
    title, evidence, advice = r.check(yes)
    assert title and evidence and advice and r.check(no) is None


def test_moi_luat_phat_hien_deu_co_test():
    tested = {c[0] for c in CASES}
    assert {r.id[:3] for r in FINDINGS} <= tested and len({r.id for r in (*FINDINGS, *GENERAL)}) == len(FINDINGS) + len(GENERAL)


@pytest.mark.parametrize("c", [c for _, yes, no in CASES for c in (yes, no)])
def test_luon_co_3_toi_5_khuyen_nghi_ghi_ro_luat(c):
    items, omitted = recommend(c)
    assert 3 <= len(items) <= 5 and omitted == []
    ids = [x["rule"] for x in items]
    assert len(set(ids)) == len(ids) and all(x["condition"] and x["evidence"] for x in items)
    assert [x["general"] for x in items] == sorted(x["general"] for x in items)  # luật phát hiện đứng trước


def test_qua_5_luat_thi_cat_va_noi_ro():
    c = ctx(make(root=150.0, first=100.0, resolved=99.0, valid=False), alerts=[("unrelated", "X", "db", "db"), ("extra", "Y", "web", "web")],
            floor_reasons=["probe"])
    items, omitted = recommend(c)
    assert [x["rule"][:3] for x in items] == ["D03", "D05", "D06", "D07", "D10"] and [x[:3] for x in omitted] == ["D11", "D12"]


# ------------------------------------------------------------------ báo cáo từng lần chạy
def test_bao_cao_lan_chay_do(app, client, admin_h, operator_h, clock):
    rid = start(client, admin_h).json()["id"]
    assert client.get(f"{RUNS}/{rid}/report", headers=admin_h).json()["error"]["code"] == "fault_not_finished"
    client.post(f"{RUNS}/{rid}/stop", headers=admin_h)
    tick(app, clock, 200)
    rid = _complete(app, client, admin_h, clock, 112.0)
    r = client.get(f"{RUNS}/{rid}/report", headers=operator_h).json()
    assert r["conclusion"] == {"verdict": "detected", "text": "Phát hiện sau 112,0 s bằng HostHighCpu (TB GĐ3 113,9 s)."}
    assert r["run"]["id"] == rid and r["run"]["linger_s"] == 30 and r["samples"] == 1 and r["abort_reason"] is None
    assert [a["role"] for a in r["alerts"]] == ["root"] and r["timeline"][0]["kind"] == "run_requested"
    assert 3 <= len(r["recommendations"]) <= 5
    md = client.get(f"{RUNS}/{rid}/report.md", headers=operator_h)
    assert f'filename="bao-cao-lan-chay-{rid}.md"' in md.headers["content-disposition"]
    for h in ("## Kết luận", "## Ảnh hưởng người dùng", "## Cảnh báo theo vai trò", "## Dòng thời gian", "## Khuyến nghị (sinh theo luật)"):
        assert h in md.text
    assert all(f"`{x['rule']}`" in md.text for x in r["recommendations"])
    assert client.get(f"{RUNS}/999/report", headers=admin_h).status_code == 404
    assert client.get(f"{RUNS}/{rid}/report").status_code == 401


def test_bao_cao_lan_chay_bi_huy_va_chot_so_lieu_anh_huong(app, client, admin_h, db, prom, clock):
    """Tự hủy vì ảnh hưởng cao: báo cáo có điểm tệ nhất, lý do sàn, abort_reason; số liệu chốt vào DB nên không mất theo Prometheus."""
    rid = explore(client, admin_h, [{**CPU_WEB, "hold_s": 600}, {**PG_DB_30, "start_after_s": 300}]).json()["id"]
    _step_after(prom, clock.now().timestamp(), DOWN)
    for _ in range(4):
        tick(app, clock, 10)
    run = run_of(client, admin_h, rid)
    assert run["stop_reason"] == "impact_high"
    tick(app, clock, 5)
    live = client.get(f"{RUNS}/{rid}/report", headers=admin_h).json()
    assert live["impact"]["source"] == "live" and live["impact"]["score"] == 70
    tick(app, clock, 200)  # quá 3 phút sau khi gỡ lỗi: chốt
    db.expire_all()
    assert db.get(m.FaultRun, rid).impact_snapshot["score"] == 70
    prom.fail = True  # Prometheus mất hoặc đã xóa dữ liệu cũ
    r = client.get(f"{RUNS}/{rid}/report", headers=admin_h).json()
    assert r["impact"]["source"] == "snapshot" and r["impact"]["score"] == 70 and len(r["impact"]["floor_reasons"]) == 2
    assert r["conclusion"]["verdict"] == "aborted" and r["abort_reason"].startswith("Điểm ảnh hưởng người dùng 70")
    assert [x["rule"][:3] for x in r["recommendations"]][:2] == ["D02", "D07"]
    assert client.get(f"{RUNS}/{rid}/impact", headers=admin_h).json()["score"] == 70  # trang chi tiết dùng cùng số
    md = client.get(f"{RUNS}/{rid}/report.md", headers=admin_h).text
    assert "Lý do bị hủy: Điểm ảnh hưởng" in md and "**70/100** (mức cao)" in md and "Áp sàn 70 điểm vì probe" in md


def test_markdown_thoat_ky_tu_bang():
    assert run_report._cell("a|b\nc") == "a\\|b c"


# ------------------------------------------------------------------ chạy lại với cấu hình cũ
def test_chay_lai_giu_buoc_che_do_va_ten_mau(app, client, admin_h, db, clock):
    t = client.post("/api/faults/templates", headers=admin_h, json={"name": "Lan truyền", "tags": [], "steps": [CPU_WEB, PG_DB_30]}).json()
    a = client.post(RUNS, headers=admin_h, json={"template_id": t["id"], "confirm_hosts": ["web", "db"]}).json()["id"]
    client.post(f"{RUNS}/{a}/stop", headers=admin_h)
    tick(app, clock, 200)
    client.delete(f"/api/faults/templates/{t['id']}", headers=admin_h)  # mẫu bị xóa vẫn chạy lại được
    r = client.post(RUNS, headers=admin_h, json={"rerun_of": a, "confirm_hosts": ["web", "db"]})
    assert r.status_code == 202, r.text
    new, old = run_of(client, admin_h, r.json()["id"]), run_of(client, admin_h, a)
    keys = ("scenario", "host", "params", "start_after_s", "hold_s")
    assert [[s[k] for k in keys] for s in new["steps"]] == [[s[k] for k in keys] for s in old["steps"]]
    assert new["mode"] == "explore" and new["case"] == "khám phá: Lan truyền" and new["template_id"] is None
    log = db.scalars(select(m.AuditLog).where(m.AuditLog.action == "fault_start").order_by(m.AuditLog.id.desc())).first()
    assert log.detail["rerun_of"] == a


def test_chay_lai_van_qua_xac_nhan_va_preflight(client, admin_h, operator_h):
    a = start(client, admin_h).json()["id"]
    r = client.post(RUNS, headers=admin_h, json={"rerun_of": a})
    assert r.status_code == 422 and r.json()["error"]["code"] == "host_confirm_required"
    r = client.post(RUNS, headers=admin_h, json={"rerun_of": a, "confirm_hosts": ["web"]})
    assert r.status_code == 409 and r.json()["error"]["code"] == "fault_host_busy"
    assert client.post(RUNS, headers=admin_h, json={"rerun_of": 999, "confirm_hosts": ["web"]}).status_code == 404
    assert client.post(RUNS, headers=admin_h, json={"rerun_of": a, "template_id": 1}).status_code == 422
    assert client.post(RUNS, headers=operator_h, json={"rerun_of": a}).status_code == 403
