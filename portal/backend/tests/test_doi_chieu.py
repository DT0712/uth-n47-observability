"""Tự đối chiếu cảnh báo với Alertmanager (BR-16) và nhãn thử nghiệm cho cảnh báo của check_lab (BR-09)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import logging
import re
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select

from app.core.timeutil import parse_am_time
from app.db import models as m
from app.services.alertmanager import AlertmanagerClient
from app.services.prometheus import AlertRule, PrometheusClient, PrometheusError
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


# ------------------------------------------------------------------ "trống" chưa chắc là đã hết
def test_may_ngu_hai_lan_hoi_cach_xa_nhau_thi_dem_lai(app, client, admin_h, clock, stuck):
    """Tình huống 1: máy ảo tạm dừng hoặc laptop ngủ, đồng hồ nhảy 8 phút giữa hai lần hỏi."""
    assert app.state.alert_reconciler.tick() == 0
    clock.advance(8 * 60)
    assert app.state.alert_reconciler.tick() == 0
    assert _tick(app, clock, 4) == 0  # từ lúc tỉnh dậy phải đủ lại 5 phút
    assert _inc(client, admin_h)["firing"] and _tick(app, clock, 2) == 1


def test_du_5_phut_nhung_chua_du_10_lan_hoi(app, clock, stuck):
    assert _tick(app, clock, 8, every=1) == 0  # 9 lần hỏi
    assert _tick(app, clock, 0) == 1  # lần thứ 10


@pytest.mark.parametrize("rules", [
    lambda now: [],
    lambda now: [AlertRule("NginxDown", 30, 15, "err", now)],
    lambda now: [AlertRule("NginxDown", 30, 15, "ok", now), AlertRule("HostHighCpu", 60, 15, "unknown", None)],
    lambda now: [AlertRule("NginxDown", 30, 15, "ok", now - timedelta(minutes=2))],
    lambda now: [AlertRule("HostHighCpu", 60, 15, "ok", now)],  # không có luật của chính cảnh báo này
], ids=["chưa nạp", "lỗi", "chưa đánh giá", "ngừng đánh giá", "thiếu luật"])
def test_luat_khong_tin_duoc_thi_khong_go(app, client, admin_h, prom, clock, stuck, rules):
    """Tình huống 2: Prometheus trả lời được nhưng danh sách trống vì luật chưa chạy."""
    for _ in range(40):
        prom.rules = rules(clock.now())
        assert app.state.alert_reconciler.tick() == 0
        clock.advance(30)
    assert _inc(client, admin_h)["firing"]
    prom.rules = None
    assert _tick(app, clock, 6) == 1


def test_luat_phai_duoc_danh_gia_2_chu_ky_tu_luc_bat_dau_dem(app, prom, clock, stuck):
    # Chu kỳ 4 phút: luật vẫn "vừa đánh giá" nhưng sau 5 phút mới có một lần mới
    start = clock.now()
    for i in range(16):
        n = int((clock.now() - start).total_seconds() // 240)
        prom.rules = [AlertRule("NginxDown", 30, 240, "ok", start + timedelta(minutes=4 * n))]
        assert app.state.alert_reconciler.tick() == 0, i  # tới phút 7,5
        clock.advance(30)
    prom.rules = [AlertRule("NginxDown", 30, 240, "ok", clock.now())]
    assert app.state.alert_reconciler.tick() == 1


@pytest.mark.parametrize("longest", [120, 900])
def test_prometheus_vua_khoi_dong_lai(app, client, admin_h, prom, clock, stuck, longest, caplog):
    """Prometheus khởi động lại giữa hai lần hỏi nên portal không thấy lỗi nào; `for` dài nhất đọc từ API luật."""
    assert _tick(app, clock, 4.5) == 0
    prom.started = clock.now()
    asked = 0
    while app.state.alert_reconciler.tick() == 0:
        prom.rules = [AlertRule("NginxDown", 30, 15, "ok", clock.now()), AlertRule("ChamNhat", longest, 15, "ok", clock.now())]
        assert (asked := asked + 1) < 100
        clock.advance(30)
        prom.rules = [AlertRule(r.name, r.for_s, 15, "ok", clock.now()) for r in prom.rules]
    up = (clock.now() - prom.started).total_seconds()
    assert longest + 60 < up <= longest + 60 + 30
    assert not _inc(client, admin_h)["firing"]
    held = [r.getMessage() for r in caplog.records if "chưa gỡ" in r.getMessage()]
    assert len(held) == 1 and f"{longest} giây của ChamNhat" in held[0]  # ghi một lần, không lặp mỗi 30 giây


# ------------------------------------------------------------------ tình huống 3: gỡ nhầm, Alertmanager báo lại
def _same_again(client):
    """Nhắc lại theo repeat_interval: payload y hệt tin đầu tiên."""
    return send(client, payload(alert()))


@pytest.mark.parametrize("identical", [True, False], ids=["payload trùng", "payload khác"])
def test_go_nham_thi_tu_phuc_hoi(app, client, admin_h, clock, stuck, caplog, identical):
    assert _tick(app, clock, 6) == 1
    if identical:
        r = _same_again(client)
        assert r["duplicate"] is True and r["episodes_updated"] == 1 and r["incidents_created"] == 0
    else:
        assert send(client, {**payload(alert()), "groupKey": "khac"})["duplicate"] is False
    body = _inc(client, admin_h)
    assert body["firing"] is True and body["resolved_at"] is None and not body["can_close"]
    assert [(e["status"], e["ends_at"]) for e in body["episodes"]] == [("firing", None)]
    ev = body["events"][-1]
    assert ev["type"] == "episode_firing" and ev["data"]["reopened"] is True and ev["data"]["episode_id"] == stuck.id
    assert any(r.levelno == logging.WARNING and f"báo lại đợt #{stuck.id}" in r.getMessage() for r in caplog.records)
    assert _same_again(client)["episodes_updated"] == 0  # lần nhắc sau không ghi thêm
    # Sau đó hết thật theo tin của Alertmanager
    send(client, payload(alert("resolved")))
    assert _inc(client, admin_h)["firing"] is False


def test_bao_lai_khi_su_co_da_dong_thi_tao_su_co_moi(app, client, admin_h, clock, stuck):
    _tick(app, clock, 6)
    assert client.post("/api/incidents/1/close", headers=admin_h, json={"conclusion": "Đã khởi động lại nginx"}).status_code == 200
    assert _same_again(client)["incidents_created"] == 1
    old, new = _inc(client, admin_h), client.get("/api/incidents/2", headers=admin_h).json()
    assert old["status"] == "closed" and old["firing"] is False and "sự cố #2" in old["events"][-1]["content"]
    assert new["status"] == "open" and new["firing"] is True and [e["id"] for e in new["episodes"]] == [stuck.id]


def test_tin_nhac_lai_binh_thuong_van_bi_bo_qua(app, client, admin_h, clock, stuck):
    """Đợt còn firing, portal chưa từng tự gỡ: payload y hệt bị bỏ qua hoàn toàn, không thêm gì vào lịch sử."""
    def rows():
        with app.state.db.SessionLocal() as db:
            ep = db.scalars(select(m.AlertEpisode)).one()
            return (ep.status, ep.last_received_at, len(db.scalars(select(m.IncidentEvent)).all()),
                    len(db.scalars(select(m.Incident)).all()), len(db.scalars(select(m.WebhookReceipt)).all()))
    before, detail = rows(), _inc(client, admin_h)
    for _ in range(3):  # Alertmanager nhắc lại mỗi giờ (phiên đăng nhập giả chỉ 1 giờ nên dùng 10 phút)
        clock.advance(600)
        assert _same_again(client) == {"receipt_id": None, "duplicate": True, "episodes_created": 0, "episodes_updated": 0,
                                       "incidents_created": 0, "errors": 0}
    assert rows() == before and _inc(client, admin_h)["events"] == detail["events"]
    # Nhắc lại với nội dung khác (nhóm có thêm cảnh báo): vẫn không thêm dòng lịch sử nào
    send(client, {**payload(alert()), "groupKey": "khac"})
    assert _inc(client, admin_h)["events"] == detail["events"] and _inc(client, admin_h)["firing"]


def test_dot_het_theo_tin_that_thi_giu_nguyen(app, client, admin_h, stuck):
    send(client, payload(alert("resolved")))
    assert _same_again(client)["episodes_updated"] == 0  # tin firing cũ tới muộn
    assert _inc(client, admin_h)["firing"] is False


# ------------------------------------------------------------------ lịch sử, log, công tắc
def test_lich_su_va_log_ghi_ro_dot_ly_do_gio(app, client, admin_h, clock, stuck, caplog):
    _tick(app, clock, 6)
    ev = _inc(client, admin_h)["events"][-1]
    iso = lambda t: t.isoformat().replace("+00:00", "Z")  # noqa: E731
    assert ev["data"] == {"reconciled": True, "episode_id": stuck.id, "starts_at": iso(stuck.starts_at),
                          "ends_at": iso(stuck.last_received_at)}
    assert "không còn cảnh báo này" in ev["content"] and ev["at"]
    lines = [r for r in caplog.records if "đánh dấu hết" in r.getMessage()]
    assert len(lines) == 1 and lines[0].levelno == logging.WARNING
    text = lines[0].getMessage()
    for part in (f"đợt #{stuck.id}", "sự cố #1", "NginxDown", "máy web", iso(stuck.starts_at), iso(stuck.last_received_at),
                 parse_am_time(ev["at"]).strftime("gỡ lúc %Y-%m-%dT%H:%M:%S"), "lý do: Alertmanager và Prometheus"):
        assert part in text


@pytest.mark.parametrize("on", [True, False])
def test_cong_tac_va_log_khoi_dong(app, on, caplog, monkeypatch):
    from fastapi.testclient import TestClient
    started = []
    monkeypatch.setattr(app.state.alert_reconciler, "start", lambda: started.append(1))
    app.state.settings.alert_reconcile = on
    caplog.set_level(logging.INFO, logger="uvicorn.error")
    with TestClient(app):
        pass
    assert bool(started) is on
    assert any(f"PORTAL_ALERT_RECONCILE): {'BẬT' if on else 'TẮT'}" in r.getMessage() for r in caplog.records)


def test_cong_tac_duoc_truyen_toi_container():
    root = Path(__file__).resolve().parents[3]
    for f in (".env.example", "Vagrantfile", "provision/monitor.sh", "monitor/docker-compose.yml"):
        if not (root / f).exists():
            pytest.skip("chạy ngoài repo")
        assert re.search(r"PORTAL_ALERT_RECONCILE", (root / f).read_text(encoding="utf-8")), f


# ------------------------------------------------------------------ client Prometheus
def _prom(data, status=200):
    return PrometheusClient("http://prom", transport=httpx.MockTransport(
        lambda r: httpx.Response(status, json={"status": "success", "data": data(r) if callable(data) else data})))


def test_client_doc_luat_va_luc_khoi_dong():
    def data(r):
        if r.url.path == "/api/v1/status/runtimeinfo":
            return {"startTime": "2026-12-16T05:00:00.123456789Z"}
        assert r.url.path == "/api/v1/rules" and r.url.params["type"] == "alert"
        rule = {"type": "alerting", "name": "A", "duration": 120, "keepFiringFor": 45, "health": "ok", "alerts": [],
                "lastEvaluation": "2026-12-16T05:10:00.5Z"}
        return {"groups": [{"name": "g", "interval": 15, "rules": [
            rule, {**rule, "name": "B", "duration": 0, "health": "unknown", "lastEvaluation": "0001-01-01T00:00:00Z"}]}]}
    c = _prom(data)
    a, b = c.alert_rules()
    assert (a.name, a.for_s, a.interval_s, a.health) == ("A", 120, 15, "ok") and a.last_evaluation.minute == 10
    assert b.health == "unknown" and b.last_evaluation is None
    assert c.started_at() == datetime(2026, 12, 16, 5, 0, 0, 123456, tzinfo=timezone.utc)


def test_client_tra_loi_la_thi_bao_loi():
    with pytest.raises(PrometheusError):
        _prom({"groups": [{"rules": [{"type": "alerting"}]}]}).alert_rules()
    with pytest.raises(PrometheusError):
        _prom({}).started_at()
    with pytest.raises(PrometheusError):
        _prom({}, status=503).alert_rules()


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
