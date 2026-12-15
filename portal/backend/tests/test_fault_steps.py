"""Kịch bản nhiều bước (GĐ1 nâng cấp): kiểm bước, engine nhiều bước/nhiều máy, khóa máy, lỗi SSH giữa chừng, khởi động
lại backend, mẫu dựng sẵn, migration chuyển dữ liệu cũ. Dùng SSH giả, đồng hồ giả; không đụng VM."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from sqlalchemy import create_engine, select, text

from app.db import models as m
from app.db.migrate import upgrade
from app.services import fault_catalog as cat
from app.services.fault_templates import seed_templates
from tests.conftest import TEST_DATABASE_URL, reset_test_database
from tests.test_faults import am_alert, start, tick
from tests.test_incidents import payload, send


def explore(client, h, steps, **body):
    return client.post("/api/faults/runs", headers=h, json={
        "steps": steps, "confirm_hosts": list({s["host"] for s in steps}), **body})


def run_of(client, h, rid):
    return client.get(f"/api/faults/runs/{rid}", headers=h).json()


CPU_WEB = {"scenario": "cpu", "host": "web", "hold_s": 60}
PG_DB_30 = {"scenario": "service-stop", "host": "db", "params": {"service": "postgresql"}, "start_after_s": 30,
            "hold_s": 60}


# ------------------------------------------------------------------ kiểm bước (fault_catalog.plan_steps)
def test_kiem_buoc_measure_chi_mot_buoc_bat_dau_ngay():
    with pytest.raises(Exception) as e:
        cat.plan_steps([CPU_WEB, {**CPU_WEB, "host": "db"}], "measure", 840)
    assert e.value.details[0]["field"] == "steps"
    with pytest.raises(Exception) as e:
        cat.plan_steps([{**CPU_WEB, "start_after_s": 10}], "measure", 840)
    assert e.value.details[0]["field"] == "steps.0.start_after_s"
    assert len(cat.plan_steps([CPU_WEB], "measure", 840)) == 1


@pytest.mark.parametrize("steps,field", [
    ([CPU_WEB, {"scenario": "memory", "host": "web", "start_after_s": 65, "hold_s": 60}], "steps.1.start_after_s"),
    ([CPU_WEB, {"scenario": "latency", "host": "db", "hold_s": 60}], "steps.1.host"),
    ([CPU_WEB, {"scenario": "memory", "host": "db", "params": {"percent": 99}}], "steps.1.params.percent"),
    ([{**CPU_WEB, "hold_s": 10}], "steps.0.hold_s"),
    ([CPU_WEB, {"scenario": "cpu", "host": "db", "start_after_s": 1700, "hold_s": 200}], "steps"),
    ([], "steps"),
    ([CPU_WEB] * 9, "steps"),
])
def test_kiem_buoc_explore_tu_choi(steps, field):
    with pytest.raises(Exception) as e:
        cat.plan_steps(steps, "explore", 840)
    assert e.value.details[0]["field"] == field


def test_hai_buoc_cung_may_noi_tiep_hop_le():
    out = cat.plan_steps([CPU_WEB, {"scenario": "memory", "host": "web", "start_after_s": 70, "hold_s": 60}], "explore", 840)
    assert [s.end_s for s in out] == [60, 130]


def test_mau_dung_san_hop_le_va_danh_muc_tra_canh_bao_goc_theo_service(client, operator_h):
    for t in cat.BUILTIN_TEMPLATES:
        assert cat.plan_steps(t["steps"], "measure", 840)
    rows = {r["scenario"]: r for r in client.get("/api/faults/scenarios", headers=operator_h).json()}
    assert rows["service-stop"]["root_by_service"] == {"nginx": "NginxDown", "demo-app": "ServiceDown",
                                                       "postgresql": "PostgresDown"}
    assert rows["service-stop"]["service_hosts"]["postgresql"] == "db" and rows["cpu"]["root_by_service"] == {}


# ------------------------------------------------------------------ API
def test_api_nhieu_buoc_mac_dinh_explore_va_measure_sai_bi_tu_choi(client, admin_h, ssh):
    r = explore(client, admin_h, [CPU_WEB], mode="measure")
    assert r.status_code == 202 and r.json()["mode"] == "measure"
    client.post(f"/api/faults/runs/{r.json()['id']}/stop", headers=admin_h)
    r = explore(client, admin_h, [{**CPU_WEB, "host": "db", "start_after_s": 5}], mode="measure")
    assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == "steps.0.start_after_s"
    r = client.post("/api/faults/runs", headers=admin_h, json={"scenario": "cpu", "host": "db", "steps": [CPU_WEB]})
    assert r.status_code == 422
    r = explore(client, admin_h, [{**CPU_WEB, "host": "db"}, {**PG_DB_30, "start_after_s": 70}])
    assert r.status_code == 202 and r.json()["mode"] == "explore" and r.json()["step_count"] == 2


# ------------------------------------------------------------------ engine nhiều bước, nhiều máy
def test_explore_hai_may_vong_doi_va_thoi_gian_phat_hien_tung_buoc(app, client, admin_h, ssh, clock):
    r = explore(client, admin_h, [CPU_WEB, PG_DB_30], linger_s=0)
    assert r.status_code == 202, r.text
    run = r.json()
    rid = run["id"]
    assert run["status"] == "running" and run["hosts"] == ["web", "db"] and run["case"] == "khám phá: 2 bước"
    assert ssh.calls == [("web", "cpu start duration=120")] and "db" not in ssh.active
    # Khóa cả hai máy: không chạy được lần chạy nào khác trên db dù máy đích của lần chạy là web
    busy = start(client, admin_h, host="db")
    assert busy.status_code == 409 and busy.json()["error"]["code"] == "fault_host_busy"
    assert client.get("/api/faults/preflight?host=db", headers=admin_h).json()["active_run_id"] == rid

    tick(app, clock, 29)
    assert "db" not in ssh.active
    tick(app, clock, 1)                    # giây 30: bước 2 bắt đầu
    assert ssh.calls[-1] == ("db", "service-stop start duration=120 service=postgresql")
    clock.advance(10)
    send(client, payload(am_alert("PostgresDown", host="db", instance="db", service="postgresql", clock=clock)))
    clock.advance(5)
    send(client, payload(am_alert("HostHighCpu", host="web", clock=clock, severity="warning")))
    clock.advance(1)
    send(client, payload(am_alert("NginxDown", host="web", service="nginx", clock=clock)))  # không bước nào mong đợi
    tick(app, clock, 0)                    # stop_on_alert + linger 0: gỡ cả hai bước
    d = run_of(client, admin_h, rid)
    assert [s["status"] for s in d["steps"]] == ["recovering", "recovering"] and d["status"] == "recovering"
    roles = {a["alertname"]: (a["role"], a["step_idx"], a["delay_s"]) for a in d["alerts"]}
    assert roles == {"PostgresDown": ("root", 1, 10.0), "HostHighCpu": ("root", 0, 45.0),
                     "NginxDown": ("unrelated", None, 46.0)}
    tick(app, clock, 200)                  # hết thời gian chờ resolved
    d = run_of(client, admin_h, rid)
    assert d["status"] == "completed" and d["stop_reason"] == "steps_completed"
    assert [(s["root_detection_s"], s["stop_reason"]) for s in d["steps"]] == [(45.0, "root_alert_received"),
                                                                               (10.0, "root_alert_received")]
    assert d["root_detection_s"] is None   # explore: không có thời gian phát hiện cấp lần chạy, không vào thống kê
    # Nhả khóa: chạy được trên db
    assert start(client, admin_h, host="db").status_code == 202


def test_hai_buoc_noi_tiep_tren_cung_may(app, client, admin_h, ssh, clock):
    rid = explore(client, admin_h, [CPU_WEB, {"scenario": "memory", "host": "web", "start_after_s": 70,
                                              "hold_s": 60}]).json()["id"]
    tick(app, clock, 60)                   # bước 1 hết giờ giữ, không phát hiện
    assert ssh.calls[-1] == ("web", "cpu stop") and "web" not in ssh.active
    tick(app, clock, 10)
    assert ssh.calls[-1] == ("web", "memory start duration=120 percent=95")
    tick(app, clock, 60)
    tick(app, clock, 1)
    d = run_of(client, admin_h, rid)
    assert d["status"] == "completed" and [s["stop_reason"] for s in d["steps"]] == ["not_detected", "not_detected"]
    assert d["injected_at"].startswith("2026-11-26T07:00:00") and d["recovered_at"].startswith("2026-11-26T07:02:10")


def test_ssh_loi_giua_chung_buoc_sau_that_bai_lan_chay_van_ket_thuc(app, client, admin_h, ssh, clock):
    rid = explore(client, admin_h, [CPU_WEB, PG_DB_30]).json()["id"]
    ssh.fail_next = ("db: quá 15 s không phản hồi", None)
    tick(app, clock, 30)
    d = run_of(client, admin_h, rid)
    assert d["steps"][1]["status"] == "failed" and "bước 2 (db)" in d["error"] and d["status"] == "running"
    assert ssh.calls[-1] == ("db", "service-stop stop")  # không biết lỗi đã gây chưa: gỡ cho chắc
    tick(app, clock, 30)
    tick(app, clock, 1)
    d = run_of(client, admin_h, rid)
    assert d["status"] == "completed" and [s["status"] for s in d["steps"]] == ["done", "failed"]
    assert start(client, admin_h, host="db").status_code == 202


def test_buoc_dau_loi_thi_go_cac_buoc_da_gay_va_nha_khoa(app, client, admin_h, ssh, clock):
    original = ssh.call

    def flaky(host, command):
        if host == "db" and "start" in command:
            raise ssh.Error("đang có kịch bản khác chạy trên VM này", 3)
        return original(host, command)

    ssh.call = flaky
    r = explore(client, admin_h, [CPU_WEB, {"scenario": "cpu", "host": "db", "hold_s": 60}])
    assert r.status_code == 409 and r.json()["error"]["code"] == "fault_host_busy"
    assert "web" not in ssh.active and ssh.calls[-1] == ("web", "cpu stop")
    run = client.get("/api/faults/runs", headers=admin_h).json()["items"][0]
    assert run["status"] == "failed" and run["valid"] is False
    ssh.call = original
    assert start(client, admin_h).status_code == 202 and start(client, admin_h, host="db").status_code == 202


def test_admin_dung_explore_huy_buoc_chua_chay(app, client, admin_h, ssh, clock):
    rid = explore(client, admin_h, [CPU_WEB, PG_DB_30]).json()["id"]
    tick(app, clock, 5)
    r = client.post(f"/api/faults/runs/{rid}/stop", headers=admin_h)
    assert r.status_code == 200 and r.json()["status"] == "recovering" and r.json()["stop_reason"] == "admin_stopped"
    d = run_of(client, admin_h, rid)
    assert [s["status"] for s in d["steps"]] == ["recovering", "cancelled"] and ssh.active == {}
    tick(app, clock, 2)
    assert run_of(client, admin_h, rid)["status"] == "completed"


def test_khoi_dong_lai_go_lan_chay_explore_do(app, client, admin_h, ssh, clock):
    rid = explore(client, admin_h, [CPU_WEB, PG_DB_30]).json()["id"]
    app.state.fault_runner.recover_on_startup()
    d = run_of(client, admin_h, rid)
    assert d["status"] == "completed" and d["valid"] is False and "khởi động lại" in d["invalid_reasons"][-1]
    assert [(s["status"], s["stop_reason"]) for s in d["steps"]] == [("done", "backend_restarted"), ("cancelled", None)]
    assert ssh.active == {} and start(client, admin_h, host="db").status_code == 202


def test_khoi_dong_lai_khi_vm_khong_ket_noi_duoc_thi_de_lai(app, client, admin_h, ssh, clock):
    rid = explore(client, admin_h, [CPU_WEB]).json()["id"]
    ssh.fail_next = ("web: quá 15 s không phản hồi", None)
    app.state.fault_runner.recover_on_startup()
    assert run_of(client, admin_h, rid)["status"] == "running"


def test_khoi_dong_lai_nha_khoa_va_don_khoa_mo_coi(app, client, admin_h, ssh, clock, db):
    done = explore(client, admin_h, [{**CPU_WEB, "host": "db"}]).json()["id"]
    client.post(f"/api/faults/runs/{done}/stop", headers=admin_h)
    tick(app, clock, 2)
    assert run_of(client, admin_h, done)["status"] == "completed"
    # Khóa mồ côi: lần chạy đã kết thúc mà khóa còn sót (vd. backend chết giữa lúc kết thúc và nhả khóa)
    db.add(m.FaultHostLock(host="db", fault_run_id=done, locked_at=clock.now()))
    db.commit()
    alive = explore(client, admin_h, [CPU_WEB]).json()["id"]  # đang chạy trên web, VM không liên lạc được lúc khởi động
    ssh.fail_next = ("web: quá 15 s không phản hồi", None)
    app.state.fault_runner.recover_on_startup()
    db.expire_all()
    locks = {x.host: x.fault_run_id for x in db.scalars(select(m.FaultHostLock))}
    assert locks == {"web": alive}         # khóa mồ côi trên db đã dọn; lần chạy chưa xử lý được vẫn giữ khóa web
    assert start(client, admin_h, host="db").status_code == 202
    assert start(client, admin_h, host="web").status_code == 409
    app.state.fault_runner.recover_on_startup()  # lần sau liên lạc được: gỡ và nhả khóa
    db.expire_all()
    assert run_of(client, admin_h, alive)["status"] == "completed"
    assert alive not in {x.fault_run_id for x in db.scalars(select(m.FaultHostLock))}


# ------------------------------------------------------------------ thống kê chỉ tính measure
def test_bao_cao_va_tong_quan_bo_qua_explore(app, client, admin_h, ssh, clock):
    rid = explore(client, admin_h, [CPU_WEB, PG_DB_30], linger_s=0).json()["id"]
    clock.advance(20)
    send(client, payload(am_alert("HostHighCpu", host="web", clock=clock, severity="warning")))
    tick(app, clock, 0)
    tick(app, clock, 200)                  # bước 2 bắt đầu (trễ vì không có tick giữa chừng), giữ 60 s
    tick(app, clock, 60)
    tick(app, clock, 200)
    assert run_of(client, admin_h, rid)["status"] == "completed"
    csv_text = client.get("/api/reports/fault-runs?format=csv&valid_only=false", headers=admin_h).text
    assert len(csv_text.strip().splitlines()) == 1  # chỉ dòng tiêu đề
    assert client.get("/api/overview", headers=admin_h).json()["detection_mean_s"] is None
    assert client.get("/api/faults/runs?mode=explore", headers=admin_h).json()["total"] == 1
    assert client.get("/api/faults/runs?mode=measure", headers=admin_h).json()["total"] == 0
    assert client.get("/api/faults/runs?host=db", headers=admin_h).json()["total"] == 1  # khớp bước bất kỳ


# ------------------------------------------------------------------ mẫu dựng sẵn
def test_nap_mau_dung_san_khi_khoi_dong_va_cap_nhat_phien_ban(app, client, db, clock, monkeypatch):
    rows = db.scalars(select(m.FaultTemplate).order_by(m.FaultTemplate.id)).all()
    assert [t.builtin_key for t in rows] == [t["key"] for t in cat.BUILTIN_TEMPLATES]
    assert all(t.is_builtin and t.version == 1 for t in rows)
    assert seed_templates(db, clock) == 0  # chạy lại không thêm gì
    changed = [dict(t) for t in cat.BUILTIN_TEMPLATES]
    changed[0] = {**changed[0], "name": "CPU cao (web)"}
    monkeypatch.setattr("app.services.fault_templates.BUILTIN_TEMPLATES", changed)
    assert seed_templates(db, clock) == 1
    first = db.scalar(select(m.FaultTemplate).where(m.FaultTemplate.builtin_key == "cpu-web"))
    assert first.name == "CPU cao (web)" and first.version == 2


# ------------------------------------------------------------------ migration chuyển dữ liệu cũ
def test_migration_chuyen_lan_chay_cu_thanh_measure_mot_buoc(tmp_path):
    engine = create_engine(reset_test_database() if TEST_DATABASE_URL else f"sqlite:///{tmp_path / 'b.db'}")
    upgrade(engine, "7c1e2a9b4d30")
    t0 = datetime(2026, 11, 26, 7, 0, tzinfo=timezone.utc)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO users (id, username, password_hash, role, is_active, created_at) "
                          "VALUES (1, 'admin', 'x', 'admin', true, :t)"), {"t": t0})
        for rid, status in ((1, "completed"), (2, "running")):
            conn.execute(text(
                "INSERT INTO fault_runs (id, scenario, target_host, params, hold_s, stop_on_alert, linger_s, root_alert, "
                "expected_alerts, status, valid, invalid_reasons, requested_by, requested_at, injected_at, "
                "root_detection_s, config) VALUES (:id, 'disk', :host, '{\"percent\": 95}', 240, true, 30, "
                "'HostDiskAlmostFull', '[\"HostDiskAlmostFull\"]', :st, true, '[]', 1, :t, :t, 79.0, "
                "'{\"match_labels\": {\"host\": \"web\", \"mountpoint\": \"/mnt/labdisk\"}, \"vm_duration_s\": 300}')"),
                {"id": rid, "host": "web" if rid == 1 else "db", "st": status, "t": t0})
    upgrade(engine)
    with engine.connect() as conn:
        runs = conn.execute(text("SELECT id, mode, max_total_s FROM fault_runs ORDER BY id")).all()
        steps = conn.execute(text("SELECT fault_run_id, idx, scenario, host, status, vm_duration_s, root_detection_s "
                                  "FROM fault_run_steps ORDER BY fault_run_id")).all()
        locks = conn.execute(text("SELECT host, fault_run_id FROM fault_host_locks")).all()
    assert [tuple(r) for r in runs] == [(1, "measure", 240), (2, "measure", 240)]
    assert [tuple(s) for s in steps] == [(1, 0, "disk", "web", "done", 300, 79.0), (2, 0, "disk", "db", "running", 300, 79.0)]
    assert [tuple(x) for x in locks] == [("db", 2)]
    engine.dispose()


# ------------------------------------------------------------------ nhả khóa bằng tay (VM không trả lời)
def test_nha_khoa_bang_tay_khi_vm_khong_tra_loi(app, client, admin_h, operator_h, ssh, clock):
    rid = explore(client, admin_h, [CPU_WEB, PG_DB_30]).json()["id"]
    locks = client.get("/api/faults/locks", headers=admin_h).json()
    assert [(x["host"], x["fault_run_id"], x["run_status"]) for x in locks] == [("db", rid, "running"), ("web", rid, "running")]
    assert client.get("/api/faults/locks", headers=operator_h).status_code == 403
    url = "/api/faults/locks/web/release"
    assert client.post(url, headers=operator_h, json={"confirm": "web", "reason": "VM treo"}).status_code == 403
    bad = client.post(url, headers=admin_h, json={"confirm": "db", "reason": "VM treo"})
    assert bad.status_code == 422 and bad.json()["error"]["details"][0]["field"] == "confirm"
    calls = len(ssh.calls)
    # nhả web: bước 1 bị cắt, bước 2 (db) vẫn chạy; không gọi VM
    r = client.post(url, headers=admin_h, json={"confirm": "web", "reason": "VM treo"})
    assert r.status_code == 200 and r.json() == {"host": "web", "fault_run_id": rid, "run_status": "running", "cut_steps": [1]}
    assert len(ssh.calls) == calls
    d = run_of(client, admin_h, rid)
    assert d["steps"][0]["status"] == "failed" and d["steps"][0]["stop_reason"] == "manual_unlock"
    assert d["valid"] is False and any("nhả bằng tay" in x for x in d["invalid_reasons"])
    assert client.get("/api/faults/preflight?host=web", headers=admin_h).json()["active_run_id"] is None
    assert client.post(url, headers=admin_h, json={"confirm": "web", "reason": "VM treo"}).status_code == 404
    # nhả nốt db khi bước 2 còn chờ: lần chạy kết thúc failed, không còn khóa
    r = client.post("/api/faults/locks/db/release", headers=admin_h, json={"confirm": "db", "reason": "VM treo"})
    assert r.json()["run_status"] == "failed" and r.json()["cut_steps"] == [2]
    d = run_of(client, admin_h, rid)
    assert d["status"] == "failed" and d["abort_reason"] == "manual_unlock" and d["steps"][1]["status"] == "cancelled"
    assert client.get("/api/faults/locks", headers=admin_h).json() == []
    tick(app, clock, 60)
    assert run_of(client, admin_h, rid)["status"] == "failed"
    audit = client.get("/api/audit?action=fault_unlock", headers=admin_h).json()["items"]
    assert len(audit) == 2 and {a["detail"]["host"] for a in audit} == {"web", "db"}


def test_operator_bi_chan_chay_va_kiem_kho(client, operator_h):
    for body in ({"scenario": "cpu", "host": "web"}, {"template_id": 1}, {"steps": [CPU_WEB]}):
        assert client.post("/api/faults/runs", headers=operator_h, json=body).status_code == 403
    r = client.post("/api/faults/templates/validate", headers=operator_h, json={"steps": [CPU_WEB]})
    assert r.status_code == 403
