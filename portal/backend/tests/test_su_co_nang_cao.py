"""Nâng cấp xử lý sự cố: người phụ trách, đang xử lý, SLA (BR-10–12), liên quan, chỉ số (BR-13), hàng loạt, CSV (BR-14)."""

from __future__ import annotations

import csv
import io

from app.services.incident_export import COLUMNS
from tests.conftest import login
from tests.test_incidents import _err, alert, payload, send


def _new(client, h, **kw) -> int:
    send(client, payload(alert(**kw)))
    return max(i["id"] for i in client.get("/api/incidents", headers=h).json()["items"])


def _user(client, admin_h, name: str, role: str = "operator") -> int:
    r = client.post("/api/users", headers=admin_h, json={"username": name, "password": f"{name}-pass-123", "role": role})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _me(client, h) -> int:
    return client.get("/api/auth/me", headers=h).json()["id"]


# ------------------------------------------------------------------ người phụ trách (BR-10)
def test_nhan_xu_ly_khi_dang_mo_ghi_luon_xac_nhan(client, clock, operator_h):
    inc = _new(client, operator_h)
    clock.advance(40)
    r = client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={"user_id": _me(client, operator_h)})
    body = r.json()
    assert r.status_code == 200 and body["status"] == "acknowledged" and body["acknowledged_by"] == "op1"
    assert body["assignee"] == {"id": _me(client, operator_h), "username": "op1", "is_active": True}
    assert body["tta_s"] == 40.0 and body["assigned_at"] == body["acknowledged_at"]
    ev = body["events"][-1]
    assert ev["type"] == "assigned" and ev["user"] == "op1" and ev["data"] == {"from_user": None, "to_user": "op1"}


def test_giao_cho_nguoi_khac_bo_giao_va_audit(client, operator_h, admin_h):
    op2 = _user(client, admin_h, "op2")
    inc = _new(client, operator_h)
    client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={"user_id": _me(client, operator_h)})
    r = client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={"user_id": op2, "note": "  Ca sau xử lý  "})
    ev = r.json()["events"][-1]
    assert r.json()["assignee"]["username"] == "op2"
    assert ev["content"] == "Ca sau xử lý" and ev["data"] == {"from_user": "op1", "to_user": "op2"}
    r = client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={"user_id": None})
    assert r.json()["assignee"] is None and r.json()["status"] == "acknowledged"  # bỏ giao không lùi trạng thái
    assert r.json()["events"][-1]["data"] == {"from_user": "op2", "to_user": None}
    n = len(r.json()["events"])
    r = client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={"user_id": None})
    assert len(r.json()["events"]) == n  # giao lại đúng người hiện tại: không ghi gì thêm
    logs = client.get("/api/audit?action=incident_assign", headers=admin_h).json()["items"]
    assert len(logs) == 3 and logs[0]["object_id"] == str(inc)


def test_giao_cho_tai_khoan_khoa_hoac_khong_ton_tai(client, operator_h, admin_h):
    op2 = _user(client, admin_h, "op2")
    client.patch(f"/api/users/{op2}", headers=admin_h, json={"is_active": False})
    inc = _new(client, operator_h)
    for uid in (op2, 9999):
        r = client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={"user_id": uid})
        assert r.status_code == 422 and _err(r) == "assignee_invalid"
    assert client.get(f"/api/incidents/{inc}", headers=operator_h).json()["status"] == "open"  # không đổi gì
    assert client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={}).status_code == 422  # thiếu user_id


def test_nguoi_phu_trach_bi_khoa_van_hien_de_giao_lai(client, operator_h, admin_h):
    op2 = _user(client, admin_h, "op2")
    inc = _new(client, operator_h)
    client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={"user_id": op2})
    client.patch(f"/api/users/{op2}", headers=admin_h, json={"is_active": False})
    assert client.get(f"/api/incidents/{inc}", headers=operator_h).json()["assignee"] == \
        {"id": op2, "username": "op2", "is_active": False}


def test_xac_nhan_khong_doi_nguoi_phu_trach_co_san(client, operator_h, admin_h):
    op2 = _user(client, admin_h, "op2")
    inc = _new(client, operator_h)
    client.post(f"/api/incidents/{inc}/assign", headers=admin_h, json={"user_id": op2})  # admin giao khi đang mở
    body = client.get(f"/api/incidents/{inc}", headers=operator_h).json()
    assert body["status"] == "acknowledged" and body["acknowledged_by"] == "admin" and body["assignee"]["username"] == "op2"


def test_khong_giao_su_co_da_dong(client, operator_h):
    inc = _new(client, operator_h)
    send(client, payload(alert(status="resolved")))
    client.post(f"/api/incidents/{inc}/close", headers=operator_h, json={"conclusion": "Đã xử lý xong"})
    r = client.post(f"/api/incidents/{inc}/assign", headers=operator_h, json={"user_id": None})
    assert r.status_code == 409 and _err(r) == "incident_closed"


def test_loc_su_co_cua_toi_va_chua_co_nguoi(client, operator_h, admin_h):
    a = _new(client, operator_h, fp="a")
    b = _new(client, operator_h, fp="b", name="PostgresDown", instance="db", host="db")
    _new(client, operator_h, fp="c", name="HostHighCpu", severity="warning")
    client.post(f"/api/incidents/{a}/assign", headers=operator_h, json={"user_id": _me(client, operator_h)})
    client.post(f"/api/incidents/{b}/assign", headers=operator_h, json={"user_id": _me(client, admin_h)})

    def ids(q, h=operator_h):
        return sorted(i["id"] for i in client.get(f"/api/incidents?{q}", headers=h).json()["items"])

    assert ids("assignee=me") == [a]
    assert ids("assignee=me", admin_h) == [b]
    assert ids(f"assignee={_me(client, admin_h)}") == [b]
    assert len(ids("assignee=none")) == 1
    assert client.get("/api/incidents?assignee=ai-do", headers=operator_h).status_code == 422
    assert client.get("/api/overview", headers=operator_h).json()["open_incidents"]["mine"] == 1


# ------------------------------------------------------------------ đang xử lý (BR-11)
def test_bat_dau_xu_ly_tu_mo(client, clock, operator_h):
    inc = _new(client, operator_h)
    clock.advance(20)
    r = client.post(f"/api/incidents/{inc}/start", headers=operator_h)
    body = r.json()
    assert r.status_code == 200 and body["status"] == "in_progress" and body["in_progress_by"] == "op1"
    assert body["acknowledged_at"] == body["in_progress_at"] and body["tta_s"] == 20.0
    assert body["assignee"]["username"] == "op1"
    assert [e["type"] for e in body["events"]][-3:] == ["acknowledged", "assigned", "in_progress"]
    r = client.post(f"/api/incidents/{inc}/start", headers=operator_h)
    assert r.status_code == 409 and _err(r) == "incident_already_in_progress"
    r = client.post(f"/api/incidents/{inc}/acknowledge", headers=operator_h)
    assert _err(r) == "incident_not_open"  # không lùi trạng thái
    assert [i["id"] for i in client.get("/api/incidents?status=in_progress", headers=operator_h).json()["items"]] == [inc]


def test_dong_tu_dang_xu_ly_va_ttr(client, clock, operator_h, admin_h):
    inc = _new(client, operator_h)
    client.post(f"/api/incidents/{inc}/acknowledge", headers=operator_h)
    client.post(f"/api/incidents/{inc}/start", headers=operator_h)
    r = client.post(f"/api/incidents/{inc}/close", headers=operator_h, json={"conclusion": "Thử đóng sớm"})
    assert _err(r) == "incident_still_firing"  # BR-01 vẫn áp dụng
    clock.advance(600)
    send(client, payload(alert(status="resolved")))
    clock.advance(120)
    body = client.post(f"/api/incidents/{inc}/close", headers=operator_h, json={"conclusion": "Đã bật lại Nginx"}).json()
    assert body["status"] == "closed" and body["ttr_s"] == 720.0
    assert body["resolved_at"] < body["closed_at"]
    assert _err(client.post(f"/api/incidents/{inc}/start", headers=operator_h)) == "incident_closed"
    assert client.get("/api/audit?action=incident_start", headers=admin_h).json()["total"] == 1


# ------------------------------------------------------------------ SLA (BR-12)
def test_han_sla_theo_muc_do_va_trang_thai(client, clock, operator_h):
    inc = _new(client, operator_h)  # critical: xác nhận 5 phút, khắc phục 30 phút, sắp quá hạn ở 80 %
    sla = client.get(f"/api/incidents/{inc}", headers=operator_h).json()["sla"]
    assert sla["ack"]["due_at"].startswith("2026-11-26T07:05:00") and sla["resolve"]["due_at"].startswith("2026-11-26T07:30")
    assert sla["ack"]["state"] == "ok" and sla["ack"]["remaining_s"] == 300.0

    def states():
        s = client.get(f"/api/incidents/{inc}", headers=operator_h).json()["sla"]
        return s["ack"]["state"], s["resolve"]["state"]

    clock.advance(239)
    assert states() == ("ok", "ok")
    clock.advance(1)  # 240 s = 80 % của 5 phút
    assert states() == ("at_risk", "ok")
    clock.advance(61)
    assert states() == ("breached", "ok")
    client.post(f"/api/incidents/{inc}/acknowledge", headers=operator_h)  # xác nhận muộn: vẫn là quá SLA
    s = client.get(f"/api/incidents/{inc}", headers=operator_h).json()["sla"]
    assert s["ack"] == {"due_at": s["ack"]["due_at"], "state": "breached", "remaining_s": None}
    overview = client.get("/api/overview", headers=operator_h).json()["open_incidents"]
    assert overview["sla_breached"] == 1 and overview["sla_at_risk"] == 0


def test_xac_nhan_dung_han_la_dat(client, clock, operator_h):
    inc = _new(client, operator_h, name="HostHighCpu", severity="warning")  # warning: 15 / 120 phút
    clock.advance(600)
    client.post(f"/api/incidents/{inc}/acknowledge", headers=operator_h)
    s = client.get(f"/api/incidents/{inc}", headers=operator_h).json()["sla"]
    assert s["ack"]["state"] == "met" and s["resolve"]["state"] == "ok"


def test_muc_do_tang_thi_tinh_lai_han(client, clock, operator_h):
    inc = _new(client, operator_h, severity="warning")
    clock.advance(60)
    send(client, payload(alert(severity="critical", starts="2026-11-26T07:01:00Z")))
    s = client.get(f"/api/incidents/{inc}", headers=operator_h).json()
    assert s["severity"] == "critical" and s["sla"]["ack"]["due_at"].startswith("2026-11-26T07:05:00")  # vẫn từ lúc mở


def test_loc_va_sap_xep_theo_sla(client, clock, operator_h):
    crit = _new(client, operator_h, fp="a")
    warn = _new(client, operator_h, fp="b", name="HostHighCpu", severity="warning")
    clock.advance(250)  # crit đã dùng 83 % hạn xác nhận; warn mới 28 %
    assert [i["id"] for i in client.get("/api/incidents?sla=at_risk", headers=operator_h).json()["items"]] == [crit]
    assert client.get("/api/incidents?sla=breached", headers=operator_h).json()["total"] == 0
    clock.advance(800)  # crit quá hạn xác nhận; warn 1050 s / 900 s cũng quá
    assert client.get("/api/incidents?sla=breached", headers=operator_h).json()["total"] == 2
    assert client.get("/api/incidents?sla=attention", headers=operator_h).json()["total"] == 2
    assert [i["id"] for i in client.get("/api/incidents?sort=due", headers=operator_h).json()["items"]] == [crit, warn]
    assert client.get("/api/incidents?sla=xau", headers=operator_h).status_code == 422


def test_su_co_dong_thang_tu_mo(client, clock, operator_h):
    inc = _new(client, operator_h)
    send(client, payload(alert(status="resolved")))
    clock.advance(100)
    body = client.post(f"/api/incidents/{inc}/close", headers=operator_h, json={"conclusion": "Tự hết, đã kiểm"}).json()
    assert body["tta_s"] is None and body["ttr_s"] == 100.0
    assert body["sla"]["ack"]["state"] == "met" and body["sla"]["resolve"]["state"] == "met"


# ------------------------------------------------------------------ chính sách SLA
def test_chinh_sach_sla_chi_ap_dung_su_co_moi(client, clock, operator_h, admin_h):
    pols = client.get("/api/sla-policies", headers=operator_h).json()
    assert [(p["severity"], p["ack_minutes"], p["resolve_minutes"], p["warn_percent"]) for p in pols] == \
        [("critical", 5, 30, 80), ("warning", 15, 120, 80), ("info", 60, 480, 80)]
    old = _new(client, operator_h, fp="old")
    body = {"ack_minutes": 10, "resolve_minutes": 60, "warn_percent": 90}
    assert client.put("/api/sla-policies/critical", headers=operator_h, json=body).status_code == 403
    r = client.put("/api/sla-policies/critical", headers=admin_h, json=body)
    assert r.status_code == 200 and r.json()["updated_by"] == "admin" and r.json()["ack_minutes"] == 10
    new = _new(client, operator_h, fp="new", name="PostgresDown", instance="db", host="db")
    due = {i: client.get(f"/api/incidents/{i}", headers=operator_h).json()["sla"]["ack"]["due_at"] for i in (old, new)}
    assert due[old].startswith("2026-11-26T07:05:00") and due[new].startswith("2026-11-26T07:10:00")
    log = client.get("/api/audit?action=sla_policy_update", headers=admin_h).json()["items"][0]
    assert log["detail"]["old"]["ack_minutes"] == 5 and log["detail"]["new"]["ack_minutes"] == 10


def test_chinh_sach_sla_khong_hop_le(client, admin_h):
    bad = [{"ack_minutes": 30, "resolve_minutes": 10}, {"ack_minutes": 0, "resolve_minutes": 10},
           {"ack_minutes": 5, "resolve_minutes": 30, "warn_percent": 40}]
    for body in bad:
        assert client.put("/api/sla-policies/critical", headers=admin_h, json=body).status_code == 422
    assert client.put("/api/sla-policies/khac", headers=admin_h, json=bad[0]).status_code in (404, 422)


def test_operator_moi_duoc_tu_nhan(client, admin_h):
    _user(client, admin_h, "op3")
    h = login(client, "op3", "op3-pass-123")
    inc = _new(client, h)
    r = client.post(f"/api/incidents/{inc}/assign", headers=h, json={"user_id": _me(client, h)})
    assert r.status_code == 200 and r.json()["assignee"]["username"] == "op3"


def test_danh_sach_nguoi_nhan_cho_operator(client, operator_h, admin_h):
    op2 = _user(client, admin_h, "op2")
    client.patch(f"/api/users/{op2}", headers=admin_h, json={"is_active": False})
    r = client.get("/api/users/assignable", headers=operator_h)
    assert r.status_code == 200 and [u["username"] for u in r.json()] == ["admin", "op1"]
    assert set(r.json()[0]) == {"id", "username", "is_active"}
    assert client.get("/api/users", headers=operator_h).status_code == 403


# ------------------------------------------------------------------ phần 2: sự cố liên quan (BR-13)
def test_su_co_lien_quan_cung_may_trong_10_phut(client, clock, operator_h):
    a = _new(client, operator_h, fp="a")                                      # web, 07:00
    clock.advance(180)
    b = _new(client, operator_h, fp="b", name="HostHighCpu", severity="warning", service="")  # web, +3 phút
    c = _new(client, operator_h, fp="c", name="PostgresDown", instance="db", host="db", service="postgresql")  # máy khác
    clock.advance(480)
    d = _new(client, operator_h, fp="d", name="EndpointSlow", severity="warning", service="demo-app")  # web, +11 phút so với a
    rel = client.get(f"/api/incidents/{a}", headers=operator_h).json()["related"]
    assert [(r["id"], r["offset_s"]) for r in rel] == [(b, 180.0)]
    rel = client.get(f"/api/incidents/{b}", headers=operator_h).json()["related"]
    assert [(r["id"], r["offset_s"]) for r in rel] == [(a, -180.0), (d, 480.0)]
    assert rel[0]["status"] == "open" and rel[0]["sla"]["ack"] is not None  # dòng tóm tắt đầy đủ
    assert client.get(f"/api/incidents/{c}", headers=operator_h).json()["related"] == []
    assert client.get(f"/api/incidents/{a}", headers=operator_h).json()["status"] == "open"  # chỉ hiển thị, không gộp


# ------------------------------------------------------------------ phần 2: chỉ số quanh sự cố
def test_chi_so_quanh_su_co_theo_loai_canh_bao(client, clock, operator_h, prom):
    inc = _new(client, operator_h)  # NginxDown trên web/nginx
    clock.advance(600)
    prom.now = clock.now().timestamp()
    body = client.get(f"/api/incidents/{inc}/metrics", headers=operator_h).json()
    assert body["metrics_available"] is True and body["truncated"] is False
    assert [s["metric"] for s in body["series"]] == ["up", "request_rate"]
    assert body["start"].startswith("2026-11-26T06:45:00") and body["end"].startswith("2026-11-26T07:10:00")
    assert [x["kind"] for x in body["markers"]] == ["opened"]

    client.post(f"/api/incidents/{inc}/acknowledge", headers=operator_h)
    clock.advance(60)
    send(client, payload(alert(status="resolved")))
    clock.advance(3600)
    prom.now = clock.now().timestamp()
    h = login(client, "op1", "op1-pass-123")  # token cũ đã hết hạn theo đồng hồ giả
    body = client.get(f"/api/incidents/{inc}/metrics", headers=h).json()
    assert [x["kind"] for x in body["markers"]] == ["opened", "acknowledged", "resolved"]
    assert body["end"].startswith("2026-11-26T07:26:00")  # hết cảnh báo 07:11 + 15 phút


def test_chi_so_cpu_co_nguong_va_canh_bao_la_dung_cpu_ram(client, operator_h, prom):
    prom.set("lab:threshold:host_cpu_usage_percent", {}, 85)
    cpu = _new(client, operator_h, fp="cpu", name="HostHighCpu", severity="warning", service="")
    s = client.get(f"/api/incidents/{cpu}/metrics", headers=operator_h).json()["series"]
    assert [(x["metric"], x["threshold"]) for x in s] == [("cpu", 85.0)]
    other = _new(client, operator_h, fp="x", name="TargetDown", service="")
    assert [x["metric"] for x in client.get(f"/api/incidents/{other}/metrics", headers=operator_h).json()["series"]] == \
        ["cpu", "memory"]


def test_chi_so_khi_prometheus_loi_va_su_co_dai(client, clock, operator_h, prom):
    inc = _new(client, operator_h)
    prom.fail = True
    r = client.get(f"/api/incidents/{inc}/metrics", headers=operator_h)
    assert r.status_code == 200 and r.json()["metrics_available"] is False and r.json()["series"] == []
    prom.fail = False
    clock.advance(30 * 3600)
    h = login(client, "op1", "op1-pass-123")
    body = client.get(f"/api/incidents/{inc}/metrics", headers=h).json()
    assert body["truncated"] is True and body["markers"] == []  # lúc mở nằm ngoài 24 giờ cuối
    assert client.get("/api/incidents/9999/metrics", headers=h).status_code == 404


# ------------------------------------------------------------------ phần 3: thao tác hàng loạt (BR-14)
def test_xac_nhan_hang_loat_moi_su_co_mot_ket_qua(client, operator_h, admin_h):
    a = _new(client, operator_h, fp="a")
    b = _new(client, operator_h, fp="b", name="HostHighCpu", severity="warning")
    client.post(f"/api/incidents/{b}/start", headers=operator_h)
    r = client.post("/api/incidents/bulk", headers=operator_h, json={"action": "acknowledge", "ids": [b, 9999, a]})
    body = r.json()
    assert r.status_code == 200 and (body["succeeded"], body["skipped"], body["failed"]) == (1, 1, 1)
    assert [(x["id"], x["outcome"], x["code"]) for x in body["results"]] == \
        [(b, "skipped", "incident_not_open"), (9999, "failed", "not_found"), (a, "ok", None)]  # đúng thứ tự ids
    d = client.get(f"/api/incidents/{a}", headers=operator_h).json()
    assert d["status"] == "acknowledged" and d["assignee"]["username"] == "op1"  # như thao tác đơn (BR-10)
    assert next(e for e in d["events"] if e["type"] == "acknowledged")["data"] == {"bulk": True}
    assert client.get(f"/api/incidents/{b}", headers=operator_h).json()["status"] == "in_progress"  # không lùi
    logs = client.get("/api/audit?action=acknowledged", headers=admin_h).json()["items"]
    assert [x["object_id"] for x in logs if (x["detail"] or {}).get("bulk")] == [str(a)]


def test_dong_hang_loat_van_kiem_br01(client, operator_h):
    firing = _new(client, operator_h, fp="a")
    done = _new(client, operator_h, fp="b", name="HostHighCpu", severity="warning")
    fake = _new(client, operator_h, fp="c", name="EndpointSlow", severity="warning")
    send(client, payload(alert(status="resolved", fp="b", name="HostHighCpu", severity="warning")))
    client.post(f"/api/incidents/{fake}/false-positive", headers=operator_h, json={"reason": "Tải hợp lệ"})
    req = {"action": "close", "ids": [firing, done, fake], "conclusion": "Đã kiểm, ổn định"}
    body = client.post("/api/incidents/bulk", headers=operator_h, json=req).json()
    assert [(x["outcome"], x["code"]) for x in body["results"]] == \
        [("failed", "incident_still_firing"), ("ok", None), ("ok", None)]  # sự cố firing lỗi không chặn hai sự cố sau
    assert client.get(f"/api/incidents/{firing}", headers=operator_h).json()["status"] == "open"
    d = client.get(f"/api/incidents/{done}", headers=operator_h).json()
    assert d["status"] == "closed" and d["conclusion"] == "Đã kiểm, ổn định" and d["closed_by"] == "op1"
    again = client.post("/api/incidents/bulk", headers=operator_h, json=req).json()
    assert [x["outcome"] for x in again["results"]] == ["failed", "skipped", "skipped"]
    # xác nhận sự cố đã đóng là lỗi, không phải "đã ở trạng thái đích"
    r = client.post("/api/incidents/bulk", headers=operator_h, json={"action": "acknowledge", "ids": [done]}).json()
    assert (r["results"][0]["outcome"], r["results"][0]["code"]) == ("failed", "incident_closed")


def test_hang_loat_kiem_dau_vao(client, operator_h):
    for body in ({"action": "close", "ids": [1]}, {"action": "close", "ids": [1], "conclusion": "       "},
                 {"action": "acknowledge", "ids": []}, {"action": "acknowledge", "ids": [1, 1]},
                 {"action": "acknowledge", "ids": list(range(1, 102))}, {"action": "start", "ids": [1]}):
        r = client.post("/api/incidents/bulk", headers=operator_h, json=body)
        assert r.status_code == 422 and _err(r) == "validation_error", body
    assert client.post("/api/incidents/bulk", json={"action": "acknowledge", "ids": [1]}).status_code == 401


# ------------------------------------------------------------------ phần 3: xuất CSV
def test_xuat_csv_theo_bo_loc(client, clock, operator_h):
    a = _new(client, operator_h, fp="a", summary='=HYPERLINK("http://x"), dòng "lạ"')
    _new(client, operator_h, fp="b", name="PostgresDown", instance="db", host="db", service="postgresql")
    clock.advance(60)
    client.post(f"/api/incidents/{a}/acknowledge", headers=operator_h)
    r = client.get("/api/incidents/export?host=web", headers=operator_h)
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert r.headers["content-disposition"] == 'attachment; filename="su-co-20261126T070100Z.csv"'
    assert r.content.startswith(b"\xef\xbb\xbf")
    rows = list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert list(rows[0]) == COLUMNS and [x["id"] for x in rows] == [str(a)]  # đúng bộ lọc
    row = rows[0]
    assert (row["status"], row["assignee"], row["firing"], row["test"]) == ("acknowledged", "op1", "true", "false")
    assert (row["opened_at"], row["tta_s"], row["ttr_s"], row["sla_ack"], row["sla_resolve"]) == \
        ("2026-11-26T07:00:00Z", "60.0", "", "met", "ok")
    assert row["summary"] == '\'=HYPERLINK("http://x"), dòng "lạ"'  # không để Excel chạy thành công thức
    n = len(list(csv.reader(io.StringIO(client.get("/api/incidents/export", headers=operator_h).text))))
    assert n == 3  # tiêu đề + 2 sự cố, không phân trang


def test_xuat_csv_qua_lon_va_rong(client, operator_h, monkeypatch):
    r = client.get("/api/incidents/export", headers=operator_h)
    assert r.status_code == 200 and len(r.text.strip().splitlines()) == 1
    _new(client, operator_h)
    monkeypatch.setattr("app.services.incident_export.MAX_ROWS", 0)
    r = client.get("/api/incidents/export", headers=operator_h)
    assert r.status_code == 422 and _err(r) == "export_too_large"
    assert client.get("/api/incidents/export").status_code == 401
