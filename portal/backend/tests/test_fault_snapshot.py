"""Chụp số liệu ảnh hưởng 3 phút sau khi gỡ lỗi: backend khởi động lại, dừng khẩn cấp/tự hủy, Prometheus lỗi lúc chụp.
Không chụp được thì báo cáo phải ghi "Không có số liệu", không để trống và không hiện 0 điểm."""

from __future__ import annotations

from datetime import timedelta

import pytest

from app.core.clock import FakeClock
from app.db import models as m
from app.db.migrate import upgrade
from app.main import create_app
from app.services.fault_impact import RETENTION_S, UNAVAILABLE
from app.services.fault_runner import NO_DATA_AFTER_S, FaultRunner
from tests.conftest import login
from tests.test_fault_steps import CPU_WEB, PG_DB_30, explore
from tests.test_faults import start, tick

RUNS = "/api/faults/runs"


def restart(app, clock, ssh, checks, prom, down_s: float = 0) -> None:
    """Backend tắt down_s giây rồi bật lại: runner mới (mất mọi trạng thái trong bộ nhớ), chạy đúng thủ tục khởi động."""
    clock.advance(down_s)
    app.state.fault_runner = FaultRunner(ssh, checks, clock, app.state.db.SessionLocal, prom=prom)
    app.state.alert_hooks[:] = [app.state.fault_runner.on_firing]
    app.state.fault_runner.recover_on_startup()


def snap(db, rid):
    db.expire_all()
    return db.get(m.FaultRun, rid).impact_snapshot


def report(client, h, rid) -> dict:
    r = client.get(f"{RUNS}/{rid}/report", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def assert_no_data(client, h, rid, reason: str) -> None:
    r = report(client, h, rid)
    assert r["impact"]["source"] == "none" and r["impact"]["score"] is None and r["impact"]["level"] is None
    assert r["impact"]["unavailable"] == reason and r["impact"]["source_note"] == UNAVAILABLE[reason]
    assert r["impact"]["source_note"].startswith("Không có số liệu")
    md = client.get(f"{RUNS}/{rid}/report.md", headers=h).text
    assert "**Không có số liệu.**" in md and UNAVAILABLE[reason] in md and "/100" not in md
    assert client.get(f"{RUNS}/{rid}/impact", headers=h).json()["unavailable"] == reason


@pytest.fixture
def stopped(app, client, admin_h, clock) -> int:
    """Lần chạy đã kết thúc, mới gỡ lỗi 5 s (chưa tới lúc chụp)."""
    rid = start(client, admin_h).json()["id"]
    clock.advance(40)
    client.post(f"{RUNS}/{rid}/stop", headers=admin_h)
    tick(app, clock, 5)
    return rid


# ------------------------------------------------------------------ backend khởi động lại
def test_khoi_dong_lai_trong_3_phut_cho_thi_tick_sau_van_chup(app, db, stopped, clock, ssh, checks, prom):
    restart(app, clock, ssh, checks, prom, 60)
    assert snap(db, stopped) is None  # mới 65 s: chưa đủ phần hồi phục
    tick(app, clock, 100)
    assert snap(db, stopped) is None
    tick(app, clock, 20)
    assert snap(db, stopped)["metrics"]


def test_tat_lau_hon_mot_gio_thi_chup_bu_ngay_khi_khoi_dong(app, db, client, admin_h, stopped, clock, ssh, checks, prom):
    restart(app, clock, ssh, checks, prom, 2 * 86400)
    s = snap(db, stopped)  # recover_on_startup tự chụp, không chờ tick
    run = db.get(m.FaultRun, stopped)
    assert s["metrics"] and s["probes"] == []  # probe lúc này không nói gì về lần chạy của 2 ngày trước
    assert s["end"] == (run.recovered_at + timedelta(seconds=180)).isoformat()  # đúng khoảng của lần chạy
    h = login(client, "admin", "admin-pass-123")
    assert report(client, h, stopped)["impact"]["source"] == "snapshot"


def test_dang_gay_loi_ma_backend_tat_thi_go_roi_chup(app, db, client, admin_h, clock, ssh, checks, prom):
    rid = start(client, admin_h).json()["id"]
    restart(app, clock, ssh, checks, prom, 30)
    assert "web" not in ssh.active and snap(db, rid) is None
    tick(app, clock, 185)
    assert snap(db, rid)["metrics"]


def test_vm_tu_go_trong_luc_backend_tat(app, db, client, admin_h, clock, ssh, checks, prom):
    rid = start(client, admin_h).json()["id"]
    ssh.active.clear()
    restart(app, clock, ssh, checks, prom, 30)
    tick(app, clock, 185)
    assert snap(db, rid)["metrics"]
    r = report(client, admin_h, rid)
    assert r["run"]["status"] == "cancelled" and "trước khi gây lỗi" not in r["conclusion"]["text"]  # đã gây lỗi rồi
    assert "khởi động lại" in r["conclusion"]["text"]


def test_prometheus_loi_luc_khoi_dong_khong_chan_backend(app, db, stopped, clock, ssh, checks, prom):
    prom.fail = True
    restart(app, clock, ssh, checks, prom, 600)
    assert snap(db, stopped) is None
    prom.fail = False
    tick(app, clock, 16)
    assert snap(db, stopped)["metrics"]


# ------------------------------------------------------------------ dừng khẩn cấp, tự hủy, mất liên lạc VM
def test_dung_khan_cap_van_chup(app, db, client, admin_h, clock):
    rid = start(client, admin_h).json()["id"]
    clock.advance(20)
    assert client.post("/api/faults/emergency-stop", headers=admin_h).status_code == 200
    tick(app, clock, 185)
    s = report(client, admin_h, rid)
    assert snap(db, rid)["metrics"] and s["impact"]["source"] == "snapshot" and s["conclusion"]["verdict"] == "aborted"


def test_tu_huy_roi_khoi_dong_lai_van_chup(app, db, client, admin_h, clock, ssh, checks, prom, monkeypatch):
    rid = explore(client, admin_h, [CPU_WEB, PG_DB_30], abort_score=70).json()["id"]
    real = prom.query_range
    t0 = clock.now().timestamp()

    def query_range(expr, start_, end, step):
        out = real(expr, start_, end, step)
        if expr.startswith(("probe_success", "nginx_up")):
            for s in out:
                s["values"] = [[t, "0" if t >= t0 else v] for t, v in s["values"]]
        return out
    monkeypatch.setattr(prom, "query_range", query_range)
    for _ in range(4):
        tick(app, clock, 16)
    run = client.get(f"{RUNS}/{rid}", headers=admin_h).json()
    assert run["stop_reason"] == "impact_high" and not ssh.active
    restart(app, clock, ssh, checks, prom, 600)
    assert snap(db, rid)["score"] >= 70 and snap(db, rid)["floor_reasons"]


def test_khong_xac_nhan_duoc_luc_go_thi_lay_han_vm_tu_go(app, db, client, admin_h, stopped, clock):
    """recovered_at rỗng (VM mất liên lạc giữa chừng): trước đây không bao giờ được chụp."""
    run = db.get(m.FaultRun, stopped)
    run.status, run.recovered_at = "failed", None
    for s in run.steps:
        s.recovered_at = None
    end = run.injected_at + timedelta(seconds=run.steps[0].vm_duration_s + 180)
    db.commit()
    tick(app, clock, 200)
    assert snap(db, stopped) is None  # VM có thể còn đang chịu lỗi
    tick(app, clock, 400)
    assert snap(db, stopped)["end"] == end.isoformat()


# ------------------------------------------------------------------ Prometheus lỗi hoặc không còn dữ liệu
def test_prometheus_loi_luc_chup_thi_ghi_ro_va_thu_lai_gian_dan(app, db, client, admin_h, stopped, clock, prom):
    prom.fail = True
    tick(app, clock, 200)
    assert snap(db, stopped) is None
    assert_no_data(client, admin_h, stopped, "prometheus_error")
    tries = []
    for _ in range(60):  # 15 phút, mỗi 15 s
        n = len(prom.calls)
        tick(app, clock, 15)
        tries.append(len(prom.calls) > n)
    assert 4 <= sum(tries) <= 8  # 15, 30, 60, 120, 240, 300 s: không dồn dập
    clock.advance(3 * 3600)  # quá 1 giờ: vẫn phải thử, không bỏ cuộc
    prom.fail = False
    tick(app, clock, 1)
    assert snap(db, stopped)["metrics"]


def test_prometheus_mat_du_lieu_thi_ket_luan_khong_co_so_lieu(app, db, client, admin_h, stopped, clock, prom):
    thresholds = [d for d in prom.data if d[0].startswith("lab:threshold")]
    prom.data = thresholds  # Prometheus trả lời nhưng không có mẫu nào của khoảng này
    tick(app, clock, 200)
    assert snap(db, stopped) is None  # còn chờ: có thể chỉ là tạm thời
    assert_no_data(client, admin_h, stopped, "no_data")
    clock.advance(NO_DATA_AFTER_S)
    tick(app, clock, 1)
    assert snap(db, stopped) == {"unavailable": "no_data"}
    assert_no_data(client, login(client, "admin", "admin-pass-123"), stopped, "no_data")


def test_qua_han_luu_prometheus_thi_khong_hoi_nua(app, db, client, stopped, clock, ssh, checks, prom):
    calls = len(prom.calls)
    restart(app, clock, ssh, checks, prom, RETENTION_S + 60)
    assert snap(db, stopped) == {"unavailable": "expired"} and len(prom.calls) == calls
    assert_no_data(client, login(client, "admin", "admin-pass-123"), stopped, "expired")


def test_chua_gay_loi_thi_ghi_ro(app, client, admin_h, db, ssh, clock):
    ssh.fail_next = ("web: từ chối", 3)
    start(client, admin_h)
    rid = db.query(m.FaultRun.id).scalar()
    tick(app, clock, 300)
    assert snap(db, rid) is None
    assert_no_data(client, admin_h, rid, "not_injected")


def test_thieu_mot_phan_thi_neu_ten_chi_so(app, client, admin_h, stopped, clock, prom):
    prom.data = [d for d in prom.data if d[0] != "lab:service_latency_p95:seconds"]
    tick(app, clock, 200)
    r = report(client, admin_h, stopped)
    assert r["impact"]["source"] == "snapshot" and "Không có số liệu: Latency p95 (demo-app)" in r["impact"]["source_note"]
    assert "| Latency p95 (demo-app) | không có số liệu | không có số liệu |" in client.get(f"{RUNS}/{stopped}/report.md", headers=admin_h).text


def test_mot_lan_chay_loi_la_khong_chan_lan_khac(app, client, admin_h, db, stopped, clock, monkeypatch):
    other = start(client, admin_h, host="db").json()["id"]
    client.post(f"{RUNS}/{other}/stop", headers=admin_h)
    from app.services import fault_impact
    real = fault_impact.snapshot

    def broken(db_, prom_, run, now):
        if run.id == other:
            raise ValueError("dữ liệu lạ")
        return real(db_, prom_, run, now)
    monkeypatch.setattr(fault_impact, "snapshot", broken)
    tick(app, clock, 5)
    tick(app, clock, 200)
    assert snap(db, stopped) is not None and snap(db, other) is None


# ------------------------------------------------------------------ số liệu gián đoạn trong lúc gây lỗi
NOTE = "Số liệu bị gián đoạn, điểm có thể thấp hơn thực tế"


@pytest.mark.parametrize("gap,metric,expected", [
    ((30, 90), "", 75),        # mất 4 mẫu giữa lúc đang có lỗi
    ((30, 60), "", 45),        # mất 2 mẫu
    ((30, 45), "", None),      # mất 1 mẫu: khoảng trống đúng 30 s, chưa quá 2 chu kỳ
    ((30, 90), "nginx_up", 75),  # chỉ exporter nginx không scrape được
    ((-30, 45), "", 90),       # gián đoạn vắt qua lúc gây lỗi
    ((90, 200), "", 125),      # mất tới sau khi gỡ lỗi (gỡ ở giây 120)
    ((-200, -60), "", None),   # trước khi gây lỗi: không tính
    ((135, 400), "", None),    # sau khi gỡ lỗi: không tính
], ids=["4-mau", "2-mau", "1-mau", "chi-nginx", "vat-qua-T0", "toi-sau-khi-go", "truoc-T0", "sau-khi-go"])
def test_so_lieu_gian_doan(app, db, client, admin_h, clock, prom, gap, metric, expected):
    t0 = clock.now().timestamp()
    prom.gaps = [(t0 + gap[0], t0 + gap[1], metric)]
    rid = start(client, admin_h).json()["id"]
    clock.advance(120)
    client.post(f"{RUNS}/{rid}/stop", headers=admin_h)
    tick(app, clock, 5)
    tick(app, clock, 200)
    s = snap(db, rid)
    assert s["metrics"]
    if expected is None:
        assert s["gap_s"] is None
    else:  # mất tới tận cuối cửa sổ thì chỉ biết "ít nhất"
        assert s["gap_s"] == expected or (gap[1] > 150 and 60 <= s["gap_s"] <= expected)
    r = report(client, admin_h, rid)
    assert r["impact"]["gap_s"] == s["gap_s"]
    md = client.get(f"{RUNS}/{rid}/report.md", headers=admin_h).text
    assert (NOTE in md) is (expected is not None)


def test_gian_doan_hien_ngay_khi_dang_chay(app, client, admin_h, clock, prom):
    rid = start(client, admin_h).json()["id"]
    t0 = clock.now().timestamp()
    clock.advance(30)
    assert client.get(f"{RUNS}/{rid}/impact", headers=admin_h).json()["gap_s"] is None
    prom.gaps = [(t0 + 30, t0 + 9999, "")]  # Prometheus ngừng scrape, vẫn trả lời bằng mẫu cũ
    clock.advance(45)
    assert client.get(f"{RUNS}/{rid}/impact", headers=admin_h).json()["gap_s"] == 60


def test_dung_dich_vu_khong_bi_coi_la_gian_doan(app, client, admin_h, clock, prom):
    """nginx dừng: lưu lượng, p95 và 5xx mất chuỗi vì chính lỗi; probe_success và nginx_up vẫn có mẫu bằng 0."""
    rid = start(client, admin_h, scenario="service-stop", params={"service": "nginx"}).json()["id"]
    t0 = clock.now().timestamp()
    prom.gaps = [(t0, t0 + 9999, "lab:")]
    clock.advance(90)
    assert client.get(f"{RUNS}/{rid}/impact", headers=admin_h).json()["gap_s"] is None


# ------------------------------------------------------------------ chế độ xem thử
def test_xem_thu_khoi_dong_lai_van_chup_dung_anh_huong(settings):
    """PORTAL_FAKE_PROMETHEUS: lỗi giả lập được dựng lại từ DB khi khởi động nên chụp bù ra đúng mức ảnh hưởng."""
    from fastapi.testclient import TestClient
    clock = FakeClock()
    cfg = settings.model_copy(update={"fake_prometheus": True})
    one = create_app(cfg, clock)
    upgrade(one.state.db.engine)
    with TestClient(one) as c:
        h = login(c, "admin", "admin-pass-123")
        r = c.post(RUNS, headers=h, json={"mode": "measure", "scenario": "service-stop", "host": "web", "params": {"service": "nginx"}, "hold_s": 60})
        assert r.status_code == 202, r.text
        rid = r.json()["id"]
        clock.advance(61)
        one.state.fault_runner.tick()
        clock.advance(181)
        one.state.fault_runner.tick()
        two = create_app(cfg, clock)  # "khởi động lại": app mới, Prometheus giả mới, cùng CSDL
        two.state.db.engine, two.state.db.SessionLocal = one.state.db.engine, one.state.db.SessionLocal
        two.state.fault_runner.Session = one.state.db.SessionLocal
        with one.state.db.SessionLocal() as s:
            s.get(m.FaultRun, rid).impact_snapshot = None
            s.commit()
        with TestClient(two):
            with one.state.db.SessionLocal() as s:
                got = s.get(m.FaultRun, rid).impact_snapshot
                assert got and got["score"] >= 70 and got["floor_reasons"]
    one.state.db.engine.dispose()
