"""GĐ3 nâng cấp: ảnh hưởng (baseline T0 − 5 phút, % thay đổi, impact score) và dòng sự kiện của lần chạy."""

from __future__ import annotations

import pytest

from app.services.fault_impact import _zero_when_down, floor_reasons, level, score_parts
from tests.test_faults import am_alert, start, tick
from tests.test_incidents import payload, send

THR = {"service_error_ratio": 0.05, "service_latency_p95_seconds": 1.0, "service_min_request_rate_rps": 0.6}


def metric(baseline, worst):
    return {"baseline": baseline, "worst": worst}


OK = {"probe_success": metric(1, 1), "request_rate": metric(6, 6), "error_ratio": metric(0, 0), "latency_p95": metric(0.05, 0.05)}


@pytest.mark.parametrize(("metrics", "roles", "want"), [
    ({}, {}, 0),  # không ảnh hưởng gì
    ({"probe_success": metric(1, 2 / 3)}, {}, 10),  # 1/3 probe mất: 30 * 1/3
    ({"request_rate": metric(6, 5)}, {}, 0),  # lưu lượng giảm 17 %: dao động thường, không tính
    ({"request_rate": metric(6, 3)}, {}, 10),  # giảm 50 %: giữa 20 % và 80 %
    ({"request_rate": metric(6, 0)}, {}, 20),
    ({"request_rate": metric(0.2, 0)}, {}, 0),  # baseline dưới ngưỡng tối thiểu: % giảm không có nghĩa
    ({"error_ratio": metric(0, 0.05), "latency_p95": metric(0.05, 0.5)}, {}, 35),  # 5xx bằng ngưỡng, p95 gấp 10
    ({"latency_p95": metric(0.5, 1.2)}, {}, 15),  # p95 vượt ngưỡng dù chưa gấp 10 lần
    ({"probe_success": metric(1, 0), "request_rate": metric(6, 0), "error_ratio": metric(0, 1), "latency_p95": metric(0.05, 5)},
     {"extra": 3, "unrelated": 1}, 100),  # mọi thứ tệ nhất
])
def test_cong_thuc_impact_score(metrics, roles, want):
    parts, missing = score_parts({**OK, **metrics}, roles, THR)
    assert missing == [] and round(sum(parts.values()), 1) == want


@pytest.mark.parametrize(("metrics", "n"), [
    ({}, 0),
    ({"probe_success": metric(1, 0.5)}, 0), ({"probe_success": metric(1, 0.49)}, 1),  # sàn khi DƯỚI 50 %
    ({"request_rate": metric(10, 2)}, 0), ({"request_rate": metric(10, 1.9)}, 1),  # sàn khi giảm QUÁ 80 %
    ({"probe_success": metric(1, 1 / 3), "request_rate": metric(6, 0)}, 2),
    ({"probe_success": metric(0.3, 0)}, 0),  # đã down từ trước khi gây lỗi
    ({"request_rate": metric(0.2, 0)}, 0),  # quá ít request để kết luận
    ({"probe_success": metric(None, None), "request_rate": metric(6, None)}, 0),
])
def test_san_diem_khi_dich_vu_nguoi_dung_bi_down(metrics, n):
    assert len(floor_reasons({**OK, **metrics}, THR)) == n


def test_luu_luong_bien_mat_khi_nginx_dung_la_0():
    up = [[0, 1], [15, 0], [30, 0], [45, 1]]
    assert _zero_when_down([[0, 6.0], [15, 5.0]], up) == [[0, 6.0], [15, 0.0], [30, 0.0]]  # 45: chưa có số, không bịa


def test_thieu_du_lieu_va_muc():
    parts, missing = score_parts({"probe_success": metric(None, 0.5), "error_ratio": metric(0, 0.025)},
                                 {"extra": 1}, THR)
    assert missing == ["probe_success", "request_rate", "latency_p95"] and parts == {"error_ratio": 10.0, "spread": 5.0}
    assert [level(x) for x in (None, 0, 29.9, 30, 69.9, 70, 100)] == [None, "low", "low", "medium", "medium", "high", "high"]


def _step_after(prom, t0, after):
    """query_range giả: giá trị baseline trước t0, `after[metric]` từ t0 trở đi."""
    orig = prom.query_range

    def query_range(expr, start, end, step):
        rows = orig(expr, start, end, step)
        for r in rows:
            name = r["metric"].get("__name__") or expr.split("{")[0]
            inst = r["metric"].get("instance")
            new = after.get((name, inst), after.get(name))
            if new is not None:
                r["values"] = [[t, str(new) if t >= t0 else v] for t, v in r["values"]]
        return rows
    prom.query_range = query_range


def test_impact_lan_chay_dung_nginx(app, client, admin_h, operator_h, prom, ssh, clock):
    rid = start(client, admin_h, scenario="service-stop", params={"service": "nginx"}).json()["id"]
    t0 = clock.now().timestamp()
    _step_after(prom, t0, {("probe_success", "web:80"): 0, ("probe_success", "http://web/health"): 0,
                           "nginx_up": 0, "lab:nginx_request_rate:rps": 0, "lab:service_latency_p95:seconds": 0.094})
    tick(app, clock, 60)
    send(client, payload(am_alert("NginxDown", clock=clock), am_alert("EndpointDown", instance="web:80", clock=clock),
                         am_alert("HostHighCpu", host="db", clock=clock)))
    r = client.get(f"/api/faults/runs/{rid}/impact", headers=operator_h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["metrics_available"] and d["baseline_s"] == 300 and d["roles"] == {"root": 1, "expected": 1, "extra": 0, "unrelated": 1}
    by = {x["key"]: x for x in d["metrics"]}
    assert by["probe_success"]["baseline"] == 1 and round(by["probe_success"]["worst"], 3) == 0.333
    assert by["probe_success"]["change_pct"] == -66.7 and by["request_rate"]["change_pct"] == -100
    assert by["latency_p95"]["change_pct"] == 100.0 and by["error_ratio"]["change_pct"] is None  # baseline 0
    assert len(by["probe_success"]["spark"]) <= 60 and by["probe_success"]["spark"][0][1] == 1
    # 30*2/3 + lưu lượng mất hết 20 + p95 gấp đôi: 15*log10(2) + 1 cảnh báo unrelated: 5 = 49.5 -> sàn 70 (mức cao)
    assert d["parts"] == {"probe_success": 20.0, "request_rate": 20.0, "error_ratio": 0.0, "latency_p95": 4.5, "spread": 5.0}
    assert d["score"] == 70 and d["level"] == "high" and d["missing"] == []
    assert d["floor_reasons"] == ["probe thành công chỉ còn 33%", "lưu lượng nginx giảm 100%"]
    (t,) = d["targets"]
    assert (t["title"], t["unit"], t["baseline"], t["current"], t["breached"]) == ("Dịch vụ nginx", "up", 1, 0, True)
    assert {p["instance"] for p in d["probes"]} == {"web:80", "http://web/health", "db:5432"}


def test_impact_chua_gay_loi_va_prometheus_loi(app, client, admin_h, prom, ssh, clock):
    rid = client.post("/api/faults/runs", headers=admin_h,
                      json={"steps": [{"scenario": "cpu", "host": "web", "start_after_s": 30, "hold_s": 60}],
                            "confirm_hosts": ["web"]}).json()["id"]
    d = client.get(f"/api/faults/runs/{rid}/impact", headers=admin_h).json()
    assert d["t0"] is None and d["metrics"] == [] and d["score"] is None
    tick(app, clock, 30)
    prom.fail = True
    d = client.get(f"/api/faults/runs/{rid}/impact", headers=admin_h).json()
    assert d["metrics_available"] is False and d["score"] is None and d["parts"] == {"spread": 0.0}
    t = client.get(f"/api/faults/runs/{rid}/timeline", headers=admin_h)
    assert t.status_code == 200 and t.json()["prometheus_available"] is False
    assert client.get("/api/faults/runs/999/impact", headers=admin_h).status_code == 404


def test_dong_su_kien_va_pending(app, client, admin_h, prom, ssh, clock):
    rid = start(client, admin_h, linger_s=0).json()["id"]
    prom.set("ALERTS", {"alertname": "HostHighCpu", "alertstate": "pending", "host": "web", "instance": "web",
                        "severity": "warning"}, 1)
    prom.set("ALERTS", {"alertname": "PostgresDown", "alertstate": "pending", "host": "db", "instance": "db",
                        "severity": "critical"}, 1)
    d = client.get(f"/api/faults/runs/{rid}/timeline", headers=admin_h).json()
    assert [p["alertname"] for p in d["pending"]] == ["HostHighCpu"]  # chỉ máy của lần chạy
    tick(app, clock, 100)
    firing = am_alert("HostHighCpu", clock=clock, severity="warning")
    send(client, payload(firing))
    tick(app, clock, 1)
    tick(app, clock, 30)
    send(client, payload(am_alert("HostHighCpu", status="resolved", starts=firing["startsAt"], clock=clock, severity="warning")))
    tick(app, clock, 1)
    d = client.get(f"/api/faults/runs/{rid}/timeline", headers=admin_h).json()
    kinds = [e["kind"] for e in d["events"]]
    assert kinds == ["run_requested", "step_injected", "alert_firing", "alert_received", "step_recovered",
                     "alert_resolved", "run_finished"], kinds
    assert d["pending"] == []  # lần chạy đã kết thúc: không đọc ALERTS
    recv = d["events"][3]
    assert recv["severity"] == "warning" and recv["step_idx"] == 0 and "sau 100.0 s" in recv["detail"]
    times = [e["at"] for e in d["events"]]
    assert times == sorted(times)


def test_prometheus_gia_phan_anh_loi_gia_lap(clock):
    from app.services.fake_prometheus import SyntheticPrometheus
    p = SyntheticPrometheus(clock)
    now = clock.now().timestamp()
    p.effects = [{"scenario": "service-stop", "host": "web", "params": {"service": "nginx"}, "start": now - 60, "end": None},
                 {"scenario": "memory", "host": "db", "params": {"percent": "90"}, "start": now - 600, "end": now - 300}]
    probes = {r["metric"]["instance"]: float(r["value"][1]) for r in p.query('probe_success')}
    assert probes == {"web:80": 0.0, "http://web/health": 0.0, "db:5432": 1.0}
    rows = p.query_range('lab:host_memory_usage:percent{host="db"}', now - 900, now, 60)
    vals = {t: float(v) for t, v in rows[0]["values"]}
    assert vals[now - 420] == 90.0 and vals[now - 240] < 90


def test_impact_cpu_hien_tai_doi_tuong_nhung_diem_nguoi_dung_thap(app, client, admin_h, prom, ssh, clock):
    rid = start(client, admin_h).json()["id"]
    _step_after(prom, clock.now().timestamp(), {("lab:host_cpu_usage:percent", "web"): 97})
    tick(app, clock, 60)
    d = client.get(f"/api/faults/runs/{rid}/impact", headers=admin_h).json()
    assert d["score"] == 0 and d["level"] == "low" and d["floor_reasons"] == []
    (t,) = d["targets"]
    assert (t["key"], t["title"], t["unit"], t["threshold"]) == ("cpu-web", "CPU web", "%", 85)
    assert t["baseline"] == pytest.approx(2.3) and t["current"] == t["worst"] == 97
    assert t["breached"] is True and t["worst_breached"] is True


def test_moi_kich_ban_co_chi_so_doi_tuong(app, client, admin_h, ssh, clock):
    for body, key, thr in (({"scenario": "memory", "host": "db", "params": {"percent": 95}}, "memory-db", 90),
                           ({"scenario": "disk", "params": {"percent": 95}}, "disk-web", 90),
                           ({"scenario": "service-stop", "host": "db", "params": {"service": "postgresql"}}, "up-postgresql", None),
                           ({"scenario": "service-stop", "params": {"service": "demo-app"}}, "up-demo-app", None),
                           ({"scenario": "latency", "params": {"latency_ms": 3000}}, "latency_p95", 1)):
        r = start(client, admin_h, **body)
        assert r.status_code == 202, r.text
        rid = r.json()["id"]
        (t,) = client.get(f"/api/faults/runs/{rid}/impact", headers=admin_h).json()["targets"]
        assert t["key"] == key and t["threshold"] == thr and t["baseline"] is not None and t["breached"] is False
        client.post(f"/api/faults/runs/{rid}/stop", headers=admin_h)
        tick(app, clock, 200)
