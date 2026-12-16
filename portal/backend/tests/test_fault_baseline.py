"""Baseline (T0 − 5 phút → T0) không bị lần chạy trước kéo lệch; preflight nhắc khi lần chạy gần nhất kết thúc chưa đủ 5 phút.

Ca gốc trên lab thật (2026-12-15): #15 dừng postgresql 174 s sau khi #14 (dừng nginx 71 s) được gỡ, lưu lượng hiện +46 % dù bình thường."""

from __future__ import annotations

import csv
import io

import pytest

from app.db import models as m
from app.services import fault_impact
from tests.test_fault_snapshot import RUNS, report, snap
from tests.test_fault_steps import CPU_WEB, PG_DB_30, explore
from tests.test_faults import start, tick

NORMAL, LOW = 2.2, 0.0
NOTE = "Baseline bị ảnh hưởng bởi lần chạy #{}, % thay đổi có thể sai"


@pytest.fixture
def traffic(prom, monkeypatch):
    """Lưu lượng nginx = LOW trong các khoảng [từ, đến) của danh sách trả về, còn lại NORMAL."""
    low: list[tuple[float, float]] = []
    real = prom.query_range

    def query_range(expr, start_, end, step):
        rows = real(expr, start_, end, step)
        if expr.startswith("lab:nginx_request_rate:rps"):
            rows = [{**r, "values": [[t, str(LOW if any(a <= float(t) < b for a, b in low) else NORMAL)] for t, _ in r["values"]]}
                    for r in rows]
        return rows
    monkeypatch.setattr(prom, "query_range", query_range)
    return low


def previous(app, client, h, clock, traffic, hold: int = 71, **body) -> int:
    """Một lần chạy đã gỡ lỗi ngay lúc này; lưu lượng thấp từ lúc gây lỗi tới 84 s sau khi gỡ (số đo trên lab thật)."""
    t0 = clock.now().timestamp()
    rid = start(client, h, **body).json()["id"]
    clock.advance(hold)
    assert client.post(f"{RUNS}/{rid}/stop", headers=h).status_code == 200
    traffic.append((t0, clock.now().timestamp() + 84))
    app.state.fault_runner.tick()
    return rid


def rate(client, h, rid) -> tuple[dict, dict]:
    d = client.get(f"{RUNS}/{rid}/impact", headers=h).json()
    return d, next(x for x in d["metrics"] if x["key"] == "request_rate")


def finish(app, client, h, clock, rid) -> None:
    clock.advance(40)
    client.post(f"{RUNS}/{rid}/stop", headers=h)
    tick(app, clock, 5)
    tick(app, clock, 200)


@pytest.mark.parametrize("wait,baseline_s,affected,ok", [
    (174, 84, True, True),     # đúng ca #14 -> #15: còn 84 s sạch
    (209, 119, True, True),    # sát dưới 2 phút
    (210, 120, False, True),   # đúng 2 phút: đủ tin
    (300, 210, False, True),   # chờ đủ 5 phút
    (389, 299, False, True),   # chỉ còn dính dư âm
    (390, 300, False, True),   # vừa hết dính
    (1000, 300, False, True),
    (120, 30, True, True),     # vừa đủ 2 mẫu
    (119, 300, True, False),   # gần như không còn đoạn sạch: dùng cả 5 phút, phải ghi rõ
])
def test_thu_ngan_baseline(app, client, admin_h, clock, traffic, wait, baseline_s, affected, ok):
    old = previous(app, client, admin_h, clock, traffic)
    clock.advance(wait)
    rid = start(client, admin_h, host="db").json()["id"]
    clock.advance(30)
    d, x = rate(client, admin_h, rid)
    assert (d["baseline_s"], d["baseline_affected_by"]) == (baseline_s, old if affected else None)
    if ok:
        assert x["baseline"] == pytest.approx(NORMAL) and x["change_pct"] == 0
    else:
        assert x["baseline"] < NORMAL and x["change_pct"] > 0


def test_lan_chay_truoc_con_dang_co_loi(app, client, admin_h, clock, traffic):
    old = start(client, admin_h).json()["id"]
    clock.advance(200)
    rid = start(client, admin_h, host="db").json()["id"]
    clock.advance(30)
    d, _ = rate(client, admin_h, rid)
    assert (d["baseline_s"], d["baseline_affected_by"]) == (300, old)
    d, _ = rate(client, admin_h, old)  # lần chạy SAU không làm bẩn baseline của lần chạy trước
    assert (d["baseline_s"], d["baseline_affected_by"]) == (300, None)


def test_nhieu_lan_chay_truoc_thi_neu_lan_het_du_am_muon_nhat(app, client, admin_h, clock, traffic):
    previous(app, client, admin_h, clock, traffic, hold=30)
    clock.advance(70)
    second = previous(app, client, admin_h, clock, traffic, hold=30)
    clock.advance(150)
    rid = start(client, admin_h, host="db").json()["id"]
    clock.advance(30)
    d, x = rate(client, admin_h, rid)
    assert (d["baseline_s"], d["baseline_affected_by"]) == (60, second) and x["baseline"] == pytest.approx(NORMAL)


def test_lan_chay_truoc_chua_gay_loi_thi_bo_qua(app, client, admin_h, clock, ssh, db):
    first = explore(client, admin_h, [{**PG_DB_30, "start_after_s": 600}]).json()["id"]
    client.post(f"{RUNS}/{first}/stop", headers=admin_h)
    app.state.fault_runner.tick()
    assert db.get(m.FaultRun, first).injected_at is None
    assert client.get("/api/faults/preflight?host=web", headers=admin_h).json()["warnings"] == []
    clock.advance(70)
    rid = explore(client, admin_h, [CPU_WEB]).json()["id"]
    clock.advance(30)
    d, _ = rate(client, admin_h, rid)
    assert (d["baseline_s"], d["baseline_affected_by"]) == (300, None)


def test_doi_tuong_bi_gay_loi_cung_dung_baseline_da_thu_ngan(app, client, admin_h, clock, traffic, prom, monkeypatch):
    """CPU của cùng máy còn cao do lần chạy trước không được tính vào mốc của lần sau."""
    t_old = clock.now().timestamp()
    real = prom.query_range
    monkeypatch.setattr(prom, "query_range", lambda e, a, b, s: [
        {**r, "values": [[t, "95" if t_old <= float(t) < t_old + 71 + 84 else "5"] for t, _ in r["values"]]} for r in real(e, a, b, s)]
        if e.startswith("lab:host_cpu_usage") else real(e, a, b, s))
    previous(app, client, admin_h, clock, traffic)
    clock.advance(240)
    rid = start(client, admin_h).json()["id"]
    clock.advance(30)
    d, _ = rate(client, admin_h, rid)
    assert d["targets"][0]["baseline"] == pytest.approx(5)


@pytest.mark.parametrize("wait,noted", [(174, True), (240, False)])
def test_bao_cao_va_ban_chot(app, client, admin_h, db, clock, traffic, wait, noted):
    old = previous(app, client, admin_h, clock, traffic)
    clock.advance(wait)
    rid = start(client, admin_h, host="db").json()["id"]
    finish(app, client, admin_h, clock, rid)
    s = snap(db, rid)
    assert (s["baseline_s"], s["baseline_affected_by"]) == (wait - 90, old if noted else None)
    r = report(client, admin_h, rid)
    assert r["impact"]["source"] == "snapshot" and r["impact"]["baseline_affected_by"] == s["baseline_affected_by"]
    md = client.get(f"{RUNS}/{rid}/report.md", headers=admin_h).text
    assert (f"**{NOTE.format(old)}.**" in md) is noted and ("Baseline bị ảnh hưởng" in md) is noted


def test_ban_chot_cu_tinh_ca_5_phut_thi_van_duoc_ghi_ro(app, client, admin_h, db, clock, traffic):
    """Bản chốt lưu trước khi có tính năng này không có baseline_affected_by và không được tính lại."""
    old = previous(app, client, admin_h, clock, traffic)
    clock.advance(240)
    rid = start(client, admin_h, host="db").json()["id"]
    finish(app, client, admin_h, clock, rid)
    for x in (old, rid):
        run = db.get(m.FaultRun, x)
        db.refresh(run)
        run.impact_snapshot = {k: v for k, v in run.impact_snapshot.items() if k != "baseline_affected_by"} | {"baseline_s": 300}
    db.commit()
    assert report(client, admin_h, rid)["impact"]["baseline_affected_by"] == old
    assert report(client, admin_h, old)["impact"]["baseline_affected_by"] is None


# ------------------------------------------------------------------ preflight
def warnings(client, h, host="db") -> dict:
    return client.get(f"/api/faults/preflight?host={host}", headers=h).json()


@pytest.mark.parametrize("wait,left", [(0, 300), (174, 126), (299, 1), (300, None), (3000, None)])
def test_preflight_nhac_neu_chua_du_5_phut(app, client, admin_h, clock, traffic, wait, left):
    assert warnings(client, admin_h)["warnings"] == []
    old = previous(app, client, admin_h, clock, traffic)
    tick(app, clock, wait)
    pf = warnings(client, admin_h)
    if left is None:
        assert pf["warnings"] == []
    else:
        assert len(pf["warnings"]) == 1
        assert f"Lần chạy #{old} kết thúc chưa đủ 5 phút" in pf["warnings"][0] and f"chờ thêm {left} s" in pf["warnings"][0]
    assert pf["clean"] is True and pf["reasons"] == []  # chỉ báo


def test_preflight_nhac_khi_may_khac_con_dang_chay(client, admin_h):
    rid = start(client, admin_h).json()["id"]
    pf = warnings(client, admin_h)
    assert f"Lần chạy #{rid} trên lab chưa kết thúc" in pf["warnings"][0] and pf["clean"] is True


def test_canh_bao_khong_chan_va_khong_lam_mat_hop_le(app, client, admin_h, db, clock, traffic):
    """Kể cả khi đòi điều kiện sạch (require_clean); T0, hợp lệ và CSV không đổi."""
    previous(app, client, admin_h, clock, traffic)
    tick(app, clock, 100)
    assert warnings(client, admin_h)["warnings"]
    r = start(client, admin_h, host="db", require_clean=True, hold_s=60)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    run = db.get(m.FaultRun, rid)
    assert run.valid is True and not run.invalid_reasons
    assert fault_impact.BASELINE_S == 300 and run.injected_at == clock.now()
    tick(app, clock, 61)
    tick(app, clock, 400)
    text = client.get("/api/reports/fault-runs?format=csv&valid_only=false&status=all", headers=admin_h).content.decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(text)))
    assert len(rows[0]) == 21 and not any("aseline" in (v or "") for x in rows for v in x.values())
