"""Trang Sự cố: sắp xếp ưu tiên xử lý, số liệu KPI, thời điểm kích hoạt, thao tác hàng loạt mở rộng (BR-14)."""

from __future__ import annotations

from datetime import timedelta

import pytest

from app.db import models as m
from tests.test_incidents import _err, alert, payload, send
from tests.test_su_co_nang_cao import _me, _new, _user


def _add(db, clock, name, *, severity="warning", firing=True, age_min=0, due_min=60, acked=False, resolve_min=600,
         closed=False, test=False) -> int:
    """Sự cố dựng sẵn; due_min/resolve_min: còn bao nhiêu phút tới hạn xác nhận/khắc phục (âm là đã quá)."""
    now = clock.now()
    opened = now - timedelta(minutes=age_min)
    inc = m.Incident(alertname=name, instance="x", severity=severity, firing=firing, opened_at=opened,
                     status="closed" if closed else "acknowledged" if acked else "open",
                     acknowledged_at=opened if acked else None, closed_at=now if closed else None,
                     ack_due_at=now + timedelta(minutes=due_min), resolve_due_at=now + timedelta(minutes=resolve_min))
    if test:
        run = m.FaultRun(scenario="cpu", target_host="web", hold_s=60, root_alert=name, status="completed", requested_by=1,
                         requested_at=now)
        db.add(run)
        db.flush()
        inc.fault_run_id = run.id
    db.add(inc)
    db.commit()
    return inc.id


def _names(client, h, q="sort=priority"):
    return [i["alertname"] for i in client.get(f"/api/incidents?{q}", headers=h).json()["items"]]


# ------------------------------------------------------------------ sắp xếp ưu tiên
def test_uu_tien_muc_do_roi_kich_hoat_roi_qua_sla_roi_moi(client, clock, db, operator_h):
    # Thêm theo thứ tự xáo trộn để không trùng ngẫu nhiên với thứ tự id
    _add(db, clock, "thap-firing", severity="info", due_min=-9999)
    _add(db, clock, "cao-con-han-cu", age_min=50)
    _add(db, clock, "cao-qua-10", due_min=-10, age_min=30)
    _add(db, clock, "nt-het-firing", severity="critical", firing=False, due_min=-5000)
    _add(db, clock, "cao-het-firing-qua-lau", firing=False, due_min=-9000)
    _add(db, clock, "cao-qua-90", due_min=-90, age_min=100)
    _add(db, clock, "nt-firing", severity="critical")
    _add(db, clock, "cao-con-han-moi", age_min=1)
    assert _names(client, operator_h) == ["nt-firing", "nt-het-firing", "cao-qua-90", "cao-qua-10", "cao-con-han-moi",
                                          "cao-con-han-cu", "cao-het-firing-qua-lau", "thap-firing"]


def test_uu_tien_da_xac_nhan_thi_xet_han_khac_phuc(client, clock, db, operator_h):
    _add(db, clock, "qua-khac-phuc-20", acked=True, due_min=-500, resolve_min=-20)
    _add(db, clock, "con-khac-phuc", acked=True, due_min=-900, resolve_min=30)  # hạn xác nhận đã xong, không tính
    _add(db, clock, "qua-xac-nhan-60", due_min=-60)
    assert _names(client, operator_h) == ["qua-xac-nhan-60", "qua-khac-phuc-20", "con-khac-phuc"]


def test_uu_tien_da_dong_xuong_cuoi_va_phan_trang(client, clock, db, operator_h):
    _add(db, clock, "dong-nt-cu", severity="critical", firing=False, closed=True, age_min=90, due_min=-80)
    _add(db, clock, "dong-nt-moi", severity="critical", firing=False, closed=True, age_min=10)
    _add(db, clock, "mo-thap", severity="info", firing=False)
    assert _names(client, operator_h) == ["mo-thap", "dong-nt-moi", "dong-nt-cu"]
    assert _names(client, operator_h, "sort=priority&page=2&page_size=2") == ["dong-nt-cu"]
    assert client.get("/api/incidents/export?sort=priority", headers=operator_h).status_code == 200


# ------------------------------------------------------------------ KPI
def test_so_lieu_kpi_tach_su_co_thu_nghiem(client, clock, db, operator_h, admin_h):
    a = _add(db, clock, "a", severity="critical")
    _add(db, clock, "b", due_min=-5)
    _add(db, clock, "c", severity="info", firing=False)
    _add(db, clock, "d", closed=True, firing=False, severity="critical")
    _add(db, clock, "t", severity="critical", due_min=-5, test=True)
    client.post(f"/api/incidents/{a}/assign", headers=operator_h, json={"user_id": _me(client, operator_h)})
    body = client.get("/api/incidents/summary", headers=operator_h).json()
    assert body["real"] == {"total": 3, "critical": 1, "warning": 1, "firing": 2, "unassigned": 2, "mine": 1,
                            "sla_breached": 1, "sla_attention": 1}
    assert body["test"]["total"] == 1 and body["test"]["sla_breached"] == 1
    assert client.get("/api/incidents/summary", headers=admin_h).json()["real"]["mine"] == 0
    # Bấm ô KPI phải ra đúng số dòng
    for q, key in (("severity=critical", "critical"), ("firing=true", "firing"), ("assignee=none", "unassigned"),
                   ("sla=breached", "sla_breached"), ("sla=attention", "sla_attention"), ("assignee=me", "mine")):
        url = f"/api/incidents?status=open,acknowledged,in_progress&test=false&{q}"
        assert client.get(url, headers=operator_h).json()["total"] == body["real"][key], key
    assert client.get("/api/incidents/summary").status_code == 401


# ------------------------------------------------------------------ thời điểm kích hoạt
def test_kich_hoat_tu_va_lan_cuoi(client, clock, operator_h):
    inc = _new(client, operator_h)
    get = lambda: client.get(f"/api/incidents/{inc}", headers=operator_h).json()  # noqa: E731
    body = get()
    assert body["firing_since"].startswith("2026-11-26T06:56:18") and body["last_fired_at"] == body["opened_at"]
    clock.advance(600)
    send(client, payload(alert()) | {"groupKey": "khac"})  # gửi lại cùng đợt: lần cuối tiến lên, mốc bắt đầu giữ nguyên
    again = get()
    assert again["firing_since"] == body["firing_since"] and again["last_fired_at"] > body["last_fired_at"]
    send(client, payload(alert(status="resolved")))
    done = get()
    assert done["firing_since"] is None and done["last_fired_at"].startswith("2026-11-26T07:01:03")


# ------------------------------------------------------------------ hàng loạt: giao việc, báo giả
def _bulk(client, h, **body):
    return client.post("/api/incidents/bulk", headers=h, json=body)


def test_giao_hang_loat(client, operator_h, admin_h):
    op2 = _user(client, admin_h, "op2")
    a, b = _new(client, operator_h, fp="a"), _new(client, operator_h, fp="b", name="PostgresDown")
    client.post(f"/api/incidents/{b}/assign", headers=operator_h, json={"user_id": op2})
    r = _bulk(client, operator_h, action="assign", ids=[a, b, 9999], user_id=op2).json()
    assert [(x["outcome"], x["code"]) for x in r["results"]] == \
        [("ok", None), ("skipped", "already_assigned"), ("failed", "not_found")]
    body = client.get(f"/api/incidents/{a}", headers=operator_h).json()
    assert body["assignee"]["username"] == "op2" and body["status"] == "acknowledged"
    assert body["events"][-1]["data"] == {"from_user": None, "to_user": "op2", "bulk": True}
    assert _bulk(client, operator_h, action="assign", ids=[a, b], user_id=None).json()["succeeded"] == 2
    assert client.get(f"/api/incidents/{a}", headers=operator_h).json()["assignee"] is None


def test_bao_gia_hang_loat_roi_dong_duoc(client, operator_h):
    a, b = _new(client, operator_h, fp="a"), _new(client, operator_h, fp="b", name="PostgresDown")
    client.post(f"/api/incidents/{b}/false-positive", headers=operator_h, json={"reason": "Lý do ban đầu"})
    r = _bulk(client, operator_h, action="false_positive", ids=[a, b], reason="Nhiễu do bảo trì").json()
    assert (r["succeeded"], r["skipped"]) == (1, 1)
    assert client.get(f"/api/incidents/{b}", headers=operator_h).json()["false_positive_reason"] == "Lý do ban đầu"
    body = client.get(f"/api/incidents/{a}", headers=operator_h).json()
    assert body["is_false_positive"] and body["events"][-1]["data"] == {"bulk": True}
    assert _bulk(client, operator_h, action="close", ids=[a, b], conclusion="Báo giả").json()["succeeded"] == 2


@pytest.mark.parametrize("body", [{"action": "assign"}, {"action": "false_positive"},
                                  {"action": "false_positive", "reason": "       "}])
def test_hang_loat_thieu_truong(client, operator_h, body):
    assert _bulk(client, operator_h, ids=[1], **body).status_code == 422


def test_giao_hang_loat_nguoi_khong_hop_le(client, operator_h):
    inc = _new(client, operator_h)
    r = _bulk(client, operator_h, action="assign", ids=[inc], user_id=9999)
    assert r.status_code == 422 and _err(r) == "assignee_invalid"
