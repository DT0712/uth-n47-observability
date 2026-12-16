"""Tự đối chiếu cảnh báo với Alertmanager (BR-16) và nhãn thử nghiệm cho cảnh báo của check_lab (BR-09)."""

from __future__ import annotations

from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select

from app.core.timeutil import parse_am_time
from app.db import models as m
from app.services.alertmanager import AlertmanagerClient
from tests.test_incidents import alert, payload, send


@pytest.fixture
def stuck(app, client, admin_h, am, prom, clock):
    """Một sự cố đang firing mà Alertmanager không còn nhớ (lab đã tắt rồi bật lại)."""
    send(client, payload(alert()))
    with app.state.db.SessionLocal() as db:
        ep = db.scalars(select(m.AlertEpisode)).one()
    prom.alert_samples = []
    return ep


def _tick(app, clock, minutes: float, every: float = 0.5) -> int:
    done = app.state.alert_reconciler.tick()
    for _ in range(int(minutes / every)):
        clock.advance(every * 60)
        done += app.state.alert_reconciler.tick()
    return done


def _inc(client, h):
    return client.get("/api/incidents/1", headers=h).json()


def test_dot_bi_ket_duoc_danh_dau_het_dung_gio(app, client, admin_h, prom, clock, stuck):
    start = stuck.last_received_at.timestamp()
    # Cảnh báo còn tới phút 10 rồi lab tắt; 25 phút sau có đợt khác, không được tính vào đợt này
    prom.alert_samples = [start + 15 * i for i in range(41)] + [start + 1500, start + 1515]
    clock.advance(40 * 60)
    assert _tick(app, clock, 4.5) == 0 and _inc(client, admin_h)["firing"]
    assert _tick(app, clock, 1) == 1
    body = _inc(client, admin_h)
    assert body["firing"] is False and body["can_close"] and body["status"] == "open"  # không tự đóng
    last = stuck.last_received_at + timedelta(minutes=10)
    assert parse_am_time(body["resolved_at"]) == parse_am_time(body["last_fired_at"]) == last
    ev = [e for e in body["events"] if e["type"] == "episode_resolved"]
    assert len(ev) == 1 and ev[0]["user"] is None and "tự đối chiếu" in ev[0]["content"]
    assert ev[0]["data"]["reconciled"] is True and parse_am_time(ev[0]["data"]["ends_at"]) == last
    assert _tick(app, clock, 10) == 0  # không lặp lại


def test_khong_co_lich_su_thi_lay_lan_cuoi_portal_nhan_tin(app, client, admin_h, clock, stuck):
    assert _tick(app, clock, 6) == 1
    assert parse_am_time(_inc(client, admin_h)["last_fired_at"]) == stuck.last_received_at


@pytest.mark.parametrize("source", ["alertmanager", "prometheus"])
def test_mot_noi_con_bao_thi_giu_nguyen(app, client, admin_h, am, prom, clock, stuck, source):
    if source == "alertmanager":
        am.starts = {stuck.fingerprint: stuck.starts_at}
    else:
        prom.set("ALERTS", {"alertname": stuck.alertname, "instance": stuck.instance, "alertstate": "firing"}, 1)
    assert _tick(app, clock, 20) == 0 and _inc(client, admin_h)["firing"]


def test_canh_bao_bao_lai_trong_luc_cho_thi_dem_lai(app, client, admin_h, am, clock, stuck):
    """Vừa bật lab: hai nơi trống vài phút rồi luật mới đủ thời gian for."""
    assert _tick(app, clock, 4) == 0
    am.starts = {stuck.fingerprint: stuck.starts_at}
    assert _tick(app, clock, 1) == 0
    am.starts = {}
    assert _tick(app, clock, 4) == 0 and _tick(app, clock, 2) == 1


@pytest.mark.parametrize("down", ["am", "prom"])
def test_mat_ket_noi_thi_khong_ket_luan(app, client, admin_h, am, prom, clock, stuck, down):
    target = {"am": am, "prom": prom}[down]
    assert _tick(app, clock, 4) == 0
    target.fail = True
    assert _tick(app, clock, 20) == 0
    target.fail = False
    assert _tick(app, clock, 4) == 0  # đếm lại từ đầu
    assert _tick(app, clock, 2) == 1


def test_dot_moi_dang_firing_khong_che_dot_cu_bi_ket(app, client, admin_h, am, clock, stuck):
    later = stuck.starts_at + timedelta(minutes=20)
    clock.advance(25 * 60)
    again = alert(starts=later.isoformat().replace("+00:00", "Z"))
    send(client, payload(again))
    am.starts = {stuck.fingerprint: later}
    assert _tick(app, clock, 6) == 1
    body = _inc(client, admin_h)
    assert body["firing"] is True and [e["status"] for e in body["episodes"]] == ["resolved", "firing"]


def test_tin_het_toi_truoc_thi_khong_ghi_hai_lan(app, client, admin_h, clock, stuck):
    assert _tick(app, clock, 4) == 0
    send(client, payload(alert("resolved")))
    assert _tick(app, clock, 4) == 0
    assert len([e for e in _inc(client, admin_h)["events"] if e["type"] == "episode_resolved"]) == 1


def test_khong_co_canh_bao_thi_khong_goi_mang(app, prom, am):
    am.fail = prom.fail = True
    before = len(prom.calls)
    assert app.state.alert_reconciler.tick() == 0 and len(prom.calls) == before


def test_client_doc_canh_bao_kem_luc_bat_dau():
    def handler(r: httpx.Request) -> httpx.Response:
        assert (r.method, r.url.path, r.url.query) == ("GET", "/api/v2/alerts", b"")
        return httpx.Response(200, json=[{"fingerprint": "a1", "startsAt": "2026-12-15T05:19:18.000Z"}])
    got = AlertmanagerClient("http://am", transport=httpx.MockTransport(handler)).active_alerts()
    assert got == {"a1": parse_am_time("2026-12-15T05:19:18Z")}


# ------------------------------------------------------------------ nhãn thử nghiệm
def test_canh_bao_cua_check_lab_la_su_co_thu_nghiem(client, admin_h):
    lab = alert()
    lab["fingerprint"] = "lab-test"
    lab["labels"] = {"alertname": "LabTestAlert", "severity": "info", "instance": "check_lab", "test_id": "check-1"}
    send(client, payload(alert(), lab))
    items = {i["alertname"]: i for i in client.get("/api/incidents", headers=admin_h).json()["items"]}
    test, real = items.pop("LabTestAlert"), next(iter(items.values()))
    assert test["is_test"] is True and test["fault_run_id"] is None and real["is_test"] is False
    names = lambda q: [i["id"] for i in client.get(f"/api/incidents?{q}", headers=admin_h).json()["items"]]  # noqa: E731
    assert names("test=true") == [test["id"]] and names("test=false") == [real["id"]]
    s = client.get("/api/incidents/summary", headers=admin_h).json()
    assert s["real"]["total"] == 1 and s["test"]["total"] == 1
    assert client.get("/api/overview", headers=admin_h).json()["open_incidents"]["test"] == 1
    assert client.get("/api/reports/false-positives", headers=admin_h).json()["test_excluded"] == 1
