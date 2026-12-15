"""Trang thống kê sự cố (UC26, FR-P28). Đồng hồ giả: thứ Năm 2026-11-26 14:00 giờ Việt Nam."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.db import models as m

URL = "/api/reports/incident-stats"
T = datetime(2026, 11, 26, 5, 0, tzinfo=timezone.utc)


@pytest.fixture
def add(app):
    n = 0

    def _add(opened=T, ack=None, close=None, name="NginxDown", host="web", severity="critical", fp=False, test=False):
        """ack, close: số phút sau lúc mở. Hạn SLA 5 / 30 phút."""
        nonlocal n
        n += 1
        at = lambda x: None if x is None else opened + timedelta(minutes=x)  # noqa: E731
        with app.state.db.SessionLocal() as db:
            run = None
            if test:
                run = m.FaultRun(scenario="cpu", target_host="web", hold_s=60, root_alert=name, status="completed",
                                 requested_by=1, requested_at=opened)
                db.add(run)
                db.flush()
            db.add(m.Incident(alertname=name, instance=f"i{n}", host=host, severity=severity, opened_at=opened, firing=False,
                              status="closed" if close is not None else "acknowledged" if ack is not None else "open",
                              acknowledged_at=at(ack), closed_at=at(close), conclusion="xong" if close is not None else None,
                              ack_due_at=at(5), resolve_due_at=at(30), is_false_positive=fp,
                              false_positive_reason="nhiễu" if fp else None, fault_run_id=run.id if run else None))
            db.commit()
    return _add


def get(client, h, **q):
    r = client.get(URL, headers=h, params=q)
    assert r.status_code == 200, r.text
    return r.json()


def test_mtta_mttr_bao_gia_va_sla(client, operator_h, add):
    add(ack=2, close=20)
    add(ack=10, close=40, name="HostHighCpu", host="db")
    add(close=4, fp=True)  # đóng thẳng: không vào MTTA, báo giả: không vào MTTR
    add()  # còn mở
    add(ack=1, close=1000, test=True)  # thử nghiệm: bị loại
    s = get(client, operator_h)
    assert s["test_excluded"] == 1
    assert s["summary"] == {"key": "all", "incidents": 4, "acknowledged": 2, "closed": 3, "false_positive": 1,
                            "false_positive_rate": 0.25, "mtta_s": 360.0, "mttr_s": 1800.0,
                            "sla_ack_met_rate": 0.6667, "sla_resolve_met_rate": 0.6667}
    assert [(r["key"], r["incidents"]) for r in s["by_alertname"]] == [("NginxDown", 3), ("HostHighCpu", 1)]
    assert [(r["key"], r["mttr_s"]) for r in s["by_host"]] == [("web", 1200.0), ("db", 2400.0)]


def test_tuan_bat_dau_thu_hai_theo_mui_gio(client, operator_h, add):
    sunday_utc = datetime(2026, 11, 22, 18, 0, tzinfo=timezone.utc)  # đã là 01:00 thứ Hai 23/11 ở Việt Nam
    add(opened=sunday_utc)
    weeks = get(client, operator_h)["by_week"]
    assert len(weeks) == 8 and weeks[0]["key"] == "2026-10-05" and weeks[-1]["key"] == "2026-11-23"
    assert [w["incidents"] for w in weeks] == [0] * 7 + [1]
    assert weeks[0]["mtta_s"] is None and weeks[0]["false_positive_rate"] is None
    assert [w["incidents"] for w in get(client, operator_h, tz="UTC")["by_week"]] == [0] * 6 + [1, 0]


def test_loc_khoang_may_muc_do(client, operator_h, add):
    add()
    add(host="db", severity="warning")
    add(host=None)
    add(opened=T - timedelta(days=100))
    assert get(client, operator_h)["summary"]["incidents"] == 3
    assert get(client, operator_h, host="db")["summary"]["incidents"] == 1
    assert get(client, operator_h, severity="critical")["summary"]["incidents"] == 2
    assert "(không rõ)" in [r["key"] for r in get(client, operator_h)["by_host"]]
    s = get(client, operator_h, **{"from": "2026-08-01T00:00:00+07:00", "to": T.isoformat()})
    assert s["summary"]["incidents"] == 1  # to không gồm chính nó
    assert s["by_week"][0]["key"] == "2026-07-27"


@pytest.mark.parametrize("q", [{"tz": "Sao/Hoa"}, {"tz": "../etc/passwd"}, {"severity": "la"}, {"format": "pdf"},
                               {"from": "2026-11-01T00:00:00"}, {"from": "2026-11-27T00:00:00Z"},
                               {"from": "2025-01-01T00:00:00Z"}])
def test_tham_so_sai(client, operator_h, q):
    assert client.get(URL, headers=operator_h, params=q).status_code == 422


def test_csv_va_quyen(client, operator_h, add):
    assert client.get(URL).status_code == 401
    add(ack=2, close=20, host="=1+1")
    r = client.get(URL, headers=operator_h, params={"format": "csv"})
    text = r.content.decode("utf-8")
    assert r.headers["content-type"].startswith("text/csv") and "thong-ke-su-co-" in r.headers["content-disposition"]
    assert text.startswith("\ufeff# summary\r\nkey,incidents,")
    assert [x for x in text.splitlines() if "# " in x] == ["\ufeff# summary", "# by_week", "# by_host", "# by_alertname"]
    assert "\r\n'=1+1,1,1,1,0,0.0,120.0,1200.0,1.0,1.0\r\n" in text
