"""Lịch bảo trì = silence của Alertmanager (BR-15, UC25)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import select

from app.db import models as m
from app.services.alertmanager import AlertmanagerClient, AlertmanagerError
from tests.test_incidents import _err, alert, payload, send


def _ids(client, h) -> dict[str, int]:
    hosts = client.get("/api/hosts", headers=h).json()
    hosts = hosts["items"] if isinstance(hosts, dict) else hosts
    out = {x["name"]: x["id"] for x in hosts}
    out.update({f"{x['name']}/{s['name']}": s["id"] for x in hosts for s in x["services"]})
    return out


def _create(client, h, **kw):
    body = {"host_id": _ids(client, h)["web"], "duration_minutes": 60, "reason": "Nâng cấp nginx", **kw}
    return client.post("/api/maintenance", headers=h, json=body)


# ------------------------------------------------------------------ tạo
def test_tao_lich_cho_dich_vu_goi_alertmanager_va_ghi_audit(client, am, clock, admin_h):
    ids = _ids(client, admin_h)
    r = _create(client, admin_h, service_id=ids["web/nginx"])
    w = r.json()
    assert r.status_code == 201, r.text
    assert w["state"] == "active" and w["silence_state"] == "active" and w["created_by"] == "admin"
    assert w["matchers"] == [{"name": "host", "value": "web"}, {"name": "service", "value": "nginx"}]
    s = am.silences[w["silence_id"]]
    assert s["ends"] - s["starts"] == timedelta(minutes=60) and s["starts"] == clock.now()
    assert s["by"] == "admin" and s["comment"] == "[obslab-portal] Nâng cấp nginx"
    log = client.get("/api/audit?action=maintenance_create", headers=admin_h).json()["items"][0]
    assert log["object_id"] == str(w["id"]) and log["detail"]["service"] == "nginx"


def test_chi_admin(client, admin_h, operator_h):
    wid = _create(client, admin_h).json()["id"]
    assert _create(client, admin_h).status_code == 201  # trùng thời gian vẫn cho phép
    body = {"host_id": 1, "duration_minutes": 60, "reason": "Nâng cấp"}
    for r in (client.get("/api/maintenance", headers=operator_h), client.delete(f"/api/maintenance/{wid}", headers=operator_h),
              client.get(f"/api/maintenance/{wid}", headers=operator_h),
              client.post("/api/maintenance", headers=operator_h, json=body)):
        assert r.status_code == 403


def test_kiem_du_lieu_vao(client, am, clock, admin_h):
    ids, now = _ids(client, admin_h), clock.now()
    iso = lambda **d: (now + timedelta(**d)).isoformat()  # noqa: E731
    bad = [{"reason": "   ab   "}, {"duration_minutes": 4}, {"duration_minutes": 10081}, {"duration_minutes": None},
           {"ends_at": iso(hours=1)}, {"service_id": ids["db/postgresql"]}, {"starts_at": iso(minutes=-2)},
           {"starts_at": iso(days=31)}, {"duration_minutes": None, "ends_at": iso(minutes=3)},
           {"duration_minutes": None, "ends_at": iso(days=8)}, {"duration_minutes": None, "ends_at": iso(hours=-1)},
           {"starts_at": "2026-11-27T08:00:00"}]
    for kw in bad:
        assert _create(client, admin_h, **kw).status_code == 422, kw
    assert _create(client, admin_h, host_id=999).status_code == 404
    assert am.silences == {}


def test_lich_tuong_lai_roi_hieu_luc_roi_het_han(client, clock, admin_h):
    start = (clock.now() + timedelta(minutes=10)).isoformat()
    w = _create(client, admin_h, starts_at=start, duration_minutes=15).json()
    assert w["state"] == "scheduled" and w["silence_state"] == "pending"
    in_mt = lambda: {h["name"]: h["in_maintenance"] for h in client.get("/api/overview", headers=admin_h).json()["hosts"]}  # noqa: E731
    assert not any(in_mt().values())
    clock.advance(11 * 60)
    assert in_mt() == {"monitor": False, "web": True, "db": False}
    count = lambda s: client.get(f"/api/maintenance?state={s}", headers=admin_h).json()["total"]  # noqa: E731
    assert (count("active"), count("scheduled"), count("scheduled,active")) == (1, 0, 1)
    clock.advance(15 * 60)
    assert not any(in_mt().values()) and (count("active"), count("expired")) == (0, 1)
    assert client.get(f"/api/maintenance/{w['id']}", headers=admin_h).json()["reconciled_at"] is not None
    assert client.get("/api/maintenance?state=la", headers=admin_h).status_code == 422


def test_alertmanager_khong_tra_loi(client, am, admin_h):
    wid = _create(client, admin_h).json()["id"]
    am.fail = True
    r = _create(client, admin_h)
    assert r.status_code == 503 and _err(r) == "alertmanager_unavailable"
    assert client.delete(f"/api/maintenance/{wid}", headers=admin_h).status_code == 503
    page = client.get("/api/maintenance", headers=admin_h).json()
    assert page["total"] == 1  # lần tạo lỗi không lưu gì, lần hủy lỗi không đổi gì
    assert page["items"][0]["state"] == "active" and page["items"][0]["silence_state"] == "unknown"


def test_luu_csdl_loi_thi_go_silence(client, am, clock, admin_h, monkeypatch):
    def boom(*a, **kw):
        raise RuntimeError("CSDL lỗi")

    monkeypatch.setattr("app.api.maintenance.audit.record", boom)
    with pytest.raises(RuntimeError):
        _create(client, admin_h)
    assert list(am.silence_states().values()) == ["expired"]
    assert client.get("/api/maintenance", headers=admin_h).json()["total"] == 0


def test_silence_bi_xoa_ngoai_portal(client, am, admin_h):
    w = _create(client, admin_h).json()
    am.silences.clear()
    assert client.get(f"/api/maintenance/{w['id']}", headers=admin_h).json()["silence_state"] == "missing"
    assert client.delete(f"/api/maintenance/{w['id']}", headers=admin_h).json()["state"] == "cancelled"


# ------------------------------------------------------------------ hủy và đối soát
def test_huy_lich(client, am, admin_h):
    w = _create(client, admin_h).json()
    r = client.delete(f"/api/maintenance/{w['id']}", headers=admin_h)
    assert r.status_code == 200 and r.json()["state"] == "cancelled" and r.json()["cancelled_by"] == "admin"
    assert r.json()["silence_state"] == "expired" and r.json()["reconciled_at"]
    r = client.delete(f"/api/maintenance/{w['id']}", headers=admin_h)
    assert r.status_code == 409 and _err(r) == "maintenance_not_active"
    assert client.get("/api/audit?action=maintenance_cancel", headers=admin_h).json()["total"] == 1
    assert client.delete("/api/maintenance/999", headers=admin_h).status_code == 404


def _firing(app) -> m.AlertEpisode:
    with app.state.db.SessionLocal() as db:
        return db.scalars(select(m.AlertEpisode)).one()


def test_canh_bao_het_trong_luc_bao_tri_duoc_doi_soat(app, client, am, clock, admin_h):
    send(client, payload(alert()))
    ep = _firing(app)
    inc = client.get("/api/incidents", headers=admin_h).json()["items"][0]
    assert inc["firing"] and ep.host
    _create(client, admin_h, host_id=_ids(client, admin_h)[ep.host], duration_minutes=10)
    am.alerts = set()  # hết trong lúc bị chặn, portal không nhận được webhook
    clock.advance(5 * 60)
    assert client.get(f"/api/incidents/{inc['id']}", headers=admin_h).json()["firing"]  # còn lịch thì chưa kết luận
    clock.advance(6 * 60)
    body = client.get(f"/api/incidents/{inc['id']}", headers=admin_h).json()
    assert body["firing"] is False and body["resolved_at"]
    ev = [e for e in body["events"] if e["type"] == "episode_resolved"]
    assert len(ev) == 1 and ev[0]["data"]["reconciled"] is True
    r = client.post(f"/api/incidents/{inc['id']}/close", headers=admin_h, json={"conclusion": "Xong bảo trì"})
    assert r.status_code == 200  # không còn kẹt ở firing (BR-01)


@pytest.mark.parametrize("source", ["alertmanager", "prometheus"])
def test_doi_soat_khong_dong_nham_canh_bao_con_firing(app, client, am, prom, admin_h, source):
    send(client, payload(alert()))
    ep = _firing(app)
    if source == "alertmanager":
        am.alerts = {ep.fingerprint}
    else:  # Alertmanager vừa khởi động lại nên danh sách trống, Prometheus vẫn báo firing
        prom.set("ALERTS", {"alertname": ep.alertname, "instance": ep.instance, "alertstate": "firing"}, 1)
    w = _create(client, admin_h, host_id=_ids(client, admin_h)[ep.host]).json()
    assert client.delete(f"/api/maintenance/{w['id']}", headers=admin_h).json()["reconciled_at"]
    assert client.get("/api/incidents", headers=admin_h).json()["items"][0]["firing"] is True


def test_doi_soat_loi_thi_thu_lai_sau(app, client, am, prom, clock, admin_h):
    send(client, payload(alert()))
    w = _create(client, admin_h, host_id=_ids(client, admin_h)[_firing(app).host]).json()
    prom.fail = True
    assert client.delete(f"/api/maintenance/{w['id']}", headers=admin_h).json()["reconciled_at"] is None
    prom.fail = False
    get = lambda: client.get("/api/incidents", headers=admin_h).json()["items"][0]["firing"]  # noqa: E731
    assert get() is True  # chờ 60 s mới thử lại
    clock.advance(61)
    assert get() is False


# ------------------------------------------------------------------ kịch bản lỗi và danh mục
def test_kich_ban_loi_va_bao_tri_loai_tru_nhau(app, client, clock, admin_h):
    pre = lambda: client.get("/api/faults/preflight?host=web", headers=admin_h).json()  # noqa: E731
    assert pre()["clean"] is True
    w = _create(client, admin_h).json()
    assert pre()["clean"] is False and "đang bảo trì" in pre()["reasons"][0]
    client.delete(f"/api/maintenance/{w['id']}", headers=admin_h)
    assert pre()["clean"] is True
    with app.state.db.SessionLocal() as db:
        db.add(m.FaultRun(scenario="cpu", target_host="web", hold_s=60, root_alert="HostHighCpu", status="running",
                          requested_by=1, requested_at=clock.now()))
        db.commit()
    r = _create(client, admin_h)
    assert r.status_code == 409 and _err(r) == "maintenance_host_busy"
    assert _create(client, admin_h, host_id=_ids(client, admin_h)["db"]).status_code == 201


def test_xoa_may_con_lich_bao_tri(client, admin_h):
    ids = _ids(client, admin_h)
    w = _create(client, admin_h, service_id=ids["web/nginx"]).json()
    for url in (f"/api/hosts/{ids['web']}", f"/api/services/{ids['web/nginx']}"):
        r = client.delete(url, headers=admin_h)
        assert r.status_code == 409 and _err(r) == "maintenance_exists"
    client.delete(f"/api/maintenance/{w['id']}", headers=admin_h)
    assert client.delete(f"/api/services/{ids['web/nginx']}", headers=admin_h).status_code == 204
    assert client.delete(f"/api/hosts/{ids['web']}", headers=admin_h).status_code == 204


# ------------------------------------------------------------------ client thật (HTTP giả)
def test_client_alertmanager_goi_dung_api_v2():
    seen = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append((req.method, req.url.path, req))
        if req.method == "POST":
            return httpx.Response(200, json={"silenceID": "abc"})
        if req.url.path == "/api/v2/silences":
            return httpx.Response(200, json=[{"id": "abc", "status": {"state": "active"}}])
        if req.url.path == "/api/v2/alerts":
            return httpx.Response(200, json=[{"fingerprint": "f1"}])
        return httpx.Response(200)

    c = AlertmanagerClient("http://am:9093/", transport=httpx.MockTransport(handler))
    t = datetime(2026, 12, 15, 7, tzinfo=timezone.utc)
    matchers = [{"name": "host", "value": 'w"eb'}]
    assert c.create_silence(matchers, t, t + timedelta(hours=1), "admin", "lý do") == "abc"
    assert json.loads(seen[0][2].content) == {
        "matchers": [{"name": "host", "value": 'w"eb', "isRegex": False, "isEqual": True}],
        "startsAt": "2026-12-15T07:00:00.000Z", "endsAt": "2026-12-15T08:00:00.000Z", "createdBy": "admin", "comment": "lý do"}
    assert c.active_fingerprints(matchers) == {"f1"}
    assert seen[-1][2].url.params["filter"] == 'host="w\\"eb"'
    c.expire_silence("abc")
    assert seen[-1][:2] == ("DELETE", "/api/v2/silence/abc")
    n = len(seen)
    c.expire_silence("da-mat")
    assert len(seen) == n + 1  # chỉ đọc danh sách, không xóa silence không tồn tại


def test_client_alertmanager_loi():
    def down(req):
        raise httpx.ConnectError("x")

    for h in (down, lambda r: httpx.Response(500, text="hỏng"), lambda r: httpx.Response(200, text="không phải json")):
        with pytest.raises(AlertmanagerError):
            AlertmanagerClient("http://am", transport=httpx.MockTransport(h)).silence_states()
