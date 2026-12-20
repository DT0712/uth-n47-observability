"""GĐ4 nâng cấp: cơ chế an toàn. Tự hủy từng điều kiện (đồng hồ giả), dừng khẩn cấp, thời gian nghỉ, khóa lab, preflight
dạng danh sách. Dùng SSH giả và Prometheus giả; không đụng VM."""

from __future__ import annotations

import threading

import pytest
from sqlalchemy import select

from app.db import models as m
from app.services.fake_faults import SimulatedFaultSSH
from tests.test_fault_impact import _step_after
from tests.test_fault_steps import CPU_WEB, PG_DB_30, explore, run_of
from tests.test_faults import am_alert, start, tick
from tests.test_incidents import payload, send

LONG = {**CPU_WEB, "hold_s": 600}
DOWN = {("probe_success", "web:80"): 0, ("probe_success", "http://web/health"): 0, "nginx_up": 0,
        "lab:nginx_request_rate:rps": 0}  # điểm ảnh hưởng 70 (sàn)


def nginx_down(prom, clock):
    """Người dùng mất dịch vụ kể từ bây giờ (baseline trước đó bình thường)."""
    _step_after(prom, clock.now().timestamp(), DOWN)


def audits(db, action):
    db.expire_all()
    return db.scalars(select(m.AuditLog).where(m.AuditLog.action == action)).all()


def code(r):
    return r.json()["error"]["code"]


# ------------------------------------------------------------------ an toàn: mọi chế độ
@pytest.mark.parametrize("mode", ["measure", "explore"])
def test_mat_prometheus_qua_n_giay_thi_tu_huy(app, client, admin_h, db, prom, ssh, clock, mode):
    rid = explore(client, admin_h, [LONG], mode=mode).json()["id"]
    tick(app, clock, 10)
    prom.is_ready = False
    tick(app, clock, 2)            # mất lần đầu
    tick(app, clock, 59)           # 59 s: chưa quá ngưỡng 60 s
    assert run_of(client, admin_h, rid)["abort_at"] is None
    tick(app, clock, 1)            # 60 s: bắt đầu đếm ngược 15 s, lỗi vẫn còn
    run = run_of(client, admin_h, rid)
    assert (run["status"], run["abort_code"], run["stop_reason"]) == ("running", "prometheus_lost", None)
    assert "Prometheus" in run["abort_reason"] and "web" in ssh.active
    assert audits(db, "fault_auto_abort") == []
    tick(app, clock, 14)
    assert "web" in ssh.active
    tick(app, clock, 1)            # hết đếm ngược: gỡ lỗi
    run = run_of(client, admin_h, rid)
    assert run["status"] == "recovering" and run["stop_reason"] == "prometheus_lost" and "web" not in ssh.active
    assert run["valid"] is False and "Mất Prometheus" in run["invalid_reasons"][-1]
    (a,) = audits(db, "fault_auto_abort")
    assert a.user_id is None and a.object_id == str(rid)
    assert a.detail["code"] == "prometheus_lost" and a.detail["mode"] == mode and a.detail["reason"] == run["abort_reason"]
    tick(app, clock, 5)
    assert run_of(client, admin_h, rid)["status"] == "completed"
    events = client.get(f"/api/faults/runs/{rid}/timeline", headers=admin_h).json()["events"]
    assert any(e["kind"] == "run_aborted" and "Prometheus" in e["detail"] for e in events)


def test_prometheus_tro_lai_truoc_khi_het_dem_nguoc_thi_chay_tiep(app, client, admin_h, db, prom, ssh, clock):
    rid = start(client, admin_h, hold_s=600).json()["id"]
    prom.is_ready = False
    tick(app, clock, 1)
    tick(app, clock, 60)
    assert run_of(client, admin_h, rid)["abort_code"] == "prometheus_lost"
    prom.is_ready = True
    tick(app, clock, 10)
    tick(app, clock, 30)
    run = run_of(client, admin_h, rid)
    assert run["status"] == "running" and run["valid"] is True and "web" in ssh.active
    assert run["abort_code"] is run["abort_at"] is run["abort_reason"] is None and audits(db, "fault_auto_abort") == []


def test_mat_prometheus_tung_luc_ngan_khong_cong_don(app, client, admin_h, prom, clock):
    rid = start(client, admin_h, hold_s=600).json()["id"]
    for _ in range(4):
        prom.is_ready = False
        tick(app, clock, 1)
        tick(app, clock, 40)
        prom.is_ready = True
        tick(app, clock, 1)
    assert run_of(client, admin_h, rid)["abort_code"] is None


def test_vuot_tong_thoi_gian_thi_tu_huy(app, client, admin_h, db, ssh, clock):
    """Bước 2 gây muộn (backend đứng một lúc) nên giữ quá tổng thời gian 90 s đã hứa: hủy ở 90 + 30 + đếm ngược 15."""
    rid = explore(client, admin_h, [CPU_WEB, PG_DB_30], stop_on_alert=False).json()["id"]
    tick(app, clock, 100)          # bước 2 (giữ 60 s) mới được gây ở giây 100
    assert "db" in ssh.active
    tick(app, clock, 19)           # 119 s
    assert run_of(client, admin_h, rid)["abort_code"] is None
    tick(app, clock, 1)            # 120 s
    run = run_of(client, admin_h, rid)
    assert run["abort_code"] == "overtime" and "90 s" in run["abort_reason"] and "db" in ssh.active
    tick(app, clock, 15)
    run = run_of(client, admin_h, rid)
    assert run["stop_reason"] == "overtime" and "db" not in ssh.active and run["steps"][1]["stop_reason"] == "overtime"
    assert audits(db, "fault_auto_abort")[0].detail["code"] == "overtime"


def test_measure_het_thoi_gian_giu_binh_thuong_khong_phai_bi_huy(app, client, admin_h, clock):
    rid = start(client, admin_h, hold_s=60).json()["id"]
    tick(app, clock, 89)           # backend đứng tới giây 89 (< 60 + 30): vẫn gỡ như thường
    run = run_of(client, admin_h, rid)
    assert run["status"] == "recovering" and run["stop_reason"] == "not_detected" and run["valid"] is True
    assert run["abort_code"] is None


# ------------------------------------------------------------------ theo mức ảnh hưởng: chỉ explore
def test_explore_diem_anh_huong_cao_thi_tu_huy(app, client, admin_h, db, prom, ssh, clock):
    r = explore(client, admin_h, [LONG, {**PG_DB_30, "start_after_s": 25}], mode="explore")
    rid = r.json()["id"]
    assert r.json()["abort_score"] == 70
    nginx_down(prom, clock)
    tick(app, clock, 16)
    run = run_of(client, admin_h, rid)
    assert run["abort_code"] == "impact_high" and "70 ≥ ngưỡng 70" in run["abort_reason"]
    assert client.get(f"/api/faults/runs/{rid}/impact", headers=admin_h).json()["score"] == 70  # cùng một giá trị
    tick(app, clock, 12)           # giây 28: tới giờ bước 2 nhưng đang đếm ngược -> không gây thêm lỗi
    assert "db" not in ssh.active and "web" in ssh.active
    tick(app, clock, 3)
    run = run_of(client, admin_h, rid)
    assert run["status"] == "recovering" and run["stop_reason"] == "impact_high" and ssh.active == {}
    assert [s["status"] for s in run["steps"]] == ["recovering", "cancelled"]
    assert audits(db, "fault_auto_abort")[0].detail["code"] == "impact_high"


def test_measure_khong_bao_gio_bi_huy_theo_anh_huong(app, client, admin_h, db, prom, ssh, clock):
    """Cùng mức ảnh hưởng và cảnh báo lan ra máy khác như trên, nhưng measure phải đo tới cùng: T0/T1 giữ nguyên."""
    r = start(client, admin_h, scenario="service-stop", params={"service": "nginx"}, hold_s=240, abort_score=1)
    rid = r.json()["id"]
    assert r.json()["abort_score"] is None
    nginx_down(prom, clock)
    send(client, payload(am_alert("HostHighCpu", host="db", clock=clock)))  # critical, ngoài phạm vi
    for _ in range(5):
        tick(app, clock, 20)
    run = run_of(client, admin_h, rid)
    assert run["status"] == "running" and run["abort_code"] is None and "web" in ssh.active
    assert client.get(f"/api/faults/runs/{rid}/impact", headers=admin_h).json()["score"] >= 70
    send(client, payload(am_alert("NginxDown", service="nginx", clock=clock)))
    tick(app, clock, 30)
    tick(app, clock, 180)
    run = run_of(client, admin_h, rid)
    assert run["status"] == "completed" and run["valid"] is True and run["root_detection_s"] == pytest.approx(100)
    assert audits(db, "fault_auto_abort") == []


@pytest.mark.parametrize(("body", "aborted"), [({"abort_score": None}, False), ({"abort_score": 80}, False), ({"abort_score": 60}, True)])
def test_nguong_diem_theo_tung_lan_chay(app, client, admin_h, prom, clock, body, aborted):
    rid = explore(client, admin_h, [LONG], mode="explore", **body).json()["id"]
    nginx_down(prom, clock)
    tick(app, clock, 16)
    assert (run_of(client, admin_h, rid)["abort_code"] == "impact_high") is aborted


def test_explore_canh_bao_critical_tren_may_ngoai_pham_vi(app, client, admin_h, ssh, clock):
    rid = explore(client, admin_h, [LONG], mode="explore", abort_score=None).json()["id"]
    clock.advance(20)
    send(client, payload(am_alert("HostHighMemory", host="db", severity="warning", clock=clock)))  # warning: không tính
    send(client, payload(am_alert("NginxDown", service="nginx", clock=clock)))  # critical nhưng trên máy trong phạm vi
    tick(app, clock, 1)
    assert run_of(client, admin_h, rid)["abort_code"] is None
    starts = clock.now().isoformat().replace("+00:00", "Z")
    send(client, payload(am_alert("PostgresDown", host="db", service="postgresql", starts=starts, clock=clock)))
    tick(app, clock, 1)
    run = run_of(client, admin_h, rid)
    assert run["abort_code"] == "unrelated_critical" and "PostgresDown trên db" in run["abort_reason"]
    tick(app, clock, 15)
    assert run_of(client, admin_h, rid)["stop_reason"] == "unrelated_critical" and ssh.active == {}


def test_co_lan_chay_khac_thi_khong_tu_huy_theo_anh_huong(app, client, admin_h, db, prom, ssh, clock):
    """Điểm ảnh hưởng tính trên toàn lab: hai lần chạy cùng lúc thì không biết ai gây ra -> không hủy, báo shared_with."""
    a = explore(client, admin_h, [LONG], mode="explore").json()["id"]
    b = start(client, admin_h, host="db", hold_s=600).json()["id"]
    nginx_down(prom, clock)
    send(client, payload(am_alert("PostgresDown", host="db", service="postgresql", clock=clock)))
    for _ in range(4):
        tick(app, clock, 16)
    assert run_of(client, admin_h, a)["abort_code"] is None and "web" in ssh.active
    impact = client.get(f"/api/faults/runs/{a}/impact", headers=admin_h).json()
    assert impact["score"] >= 70 and impact["shared_with"] == [b] and impact["shared_active"] is True
    # điều kiện an toàn vẫn áp dụng cho cả hai
    prom.is_ready = False
    tick(app, clock, 1)
    tick(app, clock, 60)
    assert {run_of(client, admin_h, x)["abort_code"] for x in (a, b)} == {"prometheus_lost"}


def test_lan_chay_khac_bat_dau_giua_luc_dem_nguoc_thi_bo_dem_nguoc(app, client, admin_h, prom, clock):
    a = explore(client, admin_h, [LONG], mode="explore").json()["id"]
    nginx_down(prom, clock)
    tick(app, clock, 16)
    assert run_of(client, admin_h, a)["abort_code"] == "impact_high"
    b = start(client, admin_h, host="db", hold_s=600).json()["id"]
    tick(app, clock, 16)
    assert run_of(client, admin_h, a)["abort_code"] is None and run_of(client, admin_h, a)["status"] == "running"
    # lần chạy b đã xong vẫn trùng thời gian với a: điểm "tệ nhất từ T0" còn lẫn ảnh hưởng của b
    client.post(f"/api/faults/runs/{b}/stop", headers=admin_h)
    tick(app, clock, 200)
    tick(app, clock, 20)
    assert run_of(client, admin_h, b)["status"] == "completed" and run_of(client, admin_h, a)["abort_code"] is None
    impact = client.get(f"/api/faults/runs/{a}/impact", headers=admin_h).json()
    assert impact["shared_with"] == [b] and impact["shared_active"] is False


# ------------------------------------------------------------------ hủy khi VM không trả lời, dừng tay giữa đếm ngược
def test_vm_khong_tra_loi_thi_thu_huy_lai(app, client, admin_h, db, prom, ssh, clock):
    rid = explore(client, admin_h, [LONG], mode="explore").json()["id"]
    nginx_down(prom, clock)
    tick(app, clock, 16)
    ssh.down = {"web"}
    tick(app, clock, 15)
    run = run_of(client, admin_h, rid)
    assert run["status"] == "running" and run["stop_reason"] == "impact_high"  # vẫn giữ khóa máy
    assert [x["host"] for x in client.get("/api/faults/locks", headers=admin_h).json()] == ["web"]
    ssh.down = set()
    tick(app, clock, 2)
    run = run_of(client, admin_h, rid)
    assert run["status"] == "recovering" and "web" not in ssh.active
    assert len(audits(db, "fault_auto_abort")) == 1 and len(run["invalid_reasons"]) == 1  # thử lại không ghi trùng


def test_admin_dung_tay_khi_dang_dem_nguoc(app, client, admin_h, db, prom, clock):
    rid = explore(client, admin_h, [LONG], mode="explore").json()["id"]
    nginx_down(prom, clock)
    tick(app, clock, 16)
    r = client.post(f"/api/faults/runs/{rid}/stop", headers=admin_h)
    assert r.status_code == 200 and r.json()["stop_reason"] == "admin_stopped" and r.json()["abort_at"] is None
    tick(app, clock, 20)
    assert run_of(client, admin_h, rid)["stop_reason"] == "admin_stopped" and audits(db, "fault_auto_abort") == []


def test_prometheus_giu_khoa_cung_khong_lam_ngung_go_loi(app, client, admin_h, ssh, clock, monkeypatch):
    rid = start(client, admin_h, hold_s=60).json()["id"]
    monkeypatch.setattr(app.state.fault_runner, "_observe", lambda: 1 / 0)
    tick(app, clock, 60)
    assert run_of(client, admin_h, rid)["status"] == "recovering" and ssh.active == {}


# ------------------------------------------------------------------ dừng khẩn cấp
def test_dung_khan_cap_recover_moi_vm(app, client, admin_h, operator_h, db, ssh, clock):
    a = start(client, admin_h, hold_s=600).json()["id"]
    assert client.post("/api/faults/emergency-stop", headers=operator_h).status_code == 403
    assert "web" in ssh.active
    clock.advance(5)
    r = client.post("/api/faults/emergency-stop", headers=admin_h)
    assert r.status_code == 200, r.text
    assert r.json() == {"hosts": [{"host": "web", "ok": True, "error": None}, {"host": "db", "ok": True, "error": None}],
                        "run_ids": [a]}
    assert sorted(ssh.calls[-2:]) == [("db", "recover"), ("web", "recover")] and ssh.active == {}  # cả máy không có lần chạy
    run = run_of(client, admin_h, a)
    assert run["status"] == "recovering" and run["stop_reason"] == run["abort_code"] == "emergency_stop"
    assert run["valid"] is False and run["abort_reason"] == "Dừng khẩn cấp tất cả"
    (e,) = audits(db, "fault_emergency_stop")
    assert e.user_id is not None and e.detail["run_ids"] == [a]
    tick(app, clock, 2)
    assert run_of(client, admin_h, a)["status"] == "completed"
    assert client.get("/api/faults/locks", headers=admin_h).json() == []


def test_dung_khan_cap_khi_mot_vm_khong_tra_loi(app, client, admin_h, ssh, clock):
    a = start(client, admin_h, hold_s=600).json()["id"]
    b = start(client, admin_h, host="db", hold_s=600).json()["id"]
    ssh.down = {"web"}
    body = client.post("/api/faults/emergency-stop", headers=admin_h).json()
    assert [(h["host"], h["ok"]) for h in body["hosts"]] == [("web", False), ("db", True)]
    assert "không phản hồi" in body["hosts"][0]["error"] and sorted(body["run_ids"]) == [a, b]
    assert run_of(client, admin_h, b)["status"] == "recovering"  # máy lành được gỡ ngay
    assert run_of(client, admin_h, a)["status"] == "running"
    tick(app, clock, 2)
    assert "web" in ssh.active
    ssh.down = set()
    tick(app, clock, 2)  # VM trả lời lại: tự gỡ nốt
    assert run_of(client, admin_h, a)["stop_reason"] == "emergency_stop" and ssh.active == {}


def test_dung_khan_cap_huy_buoc_chua_toi_gio(app, client, admin_h, ssh, clock):
    rid = explore(client, admin_h, [LONG, PG_DB_30]).json()["id"]
    client.post("/api/faults/emergency-stop", headers=admin_h)
    tick(app, clock, 60)
    assert [s["stop_reason"] for s in run_of(client, admin_h, rid)["steps"]] == ["emergency_stop"] * 2
    assert not any(c == ("db", "service-stop start duration=120 service=postgresql") for c in ssh.calls)


def test_dung_khan_cap_khong_cho_vm_dang_treo_trong_tick(app, client, admin_h, ssh, clock):
    """tick đang giữ khóa (SSH treo): lệnh recover vẫn tới VM ngay, không chờ tick."""
    start(client, admin_h, hold_s=600)
    runner = app.state.fault_runner
    reached = threading.Event()
    orig = ssh.call

    def call(host, command):
        if command == "recover":
            reached.set()
        return orig(host, command)
    ssh.call = call
    with runner._lock:
        t = threading.Thread(target=lambda: client.post("/api/faults/emergency-stop", headers=admin_h))
        t.start()
        assert reached.wait(5)
        assert runner._halt.is_set()
    t.join(10)
    assert not t.is_alive() and not runner._halt.is_set() and ssh.active == {}


def test_dung_khan_cap_khi_khong_co_gi_chay(client, admin_h):
    r = client.post("/api/faults/emergency-stop", headers=admin_h).json()
    assert r["run_ids"] == [] and all(h["ok"] for h in r["hosts"])


def test_ssh_gia_lap_nhan_lenh_recover(clock):
    """Chế độ PORTAL_FAKE_PROMETHEUS: dừng khẩn cấp cũng chạy được."""
    sim = SimulatedFaultSSH(clock, lambda _: None)
    sim.call("web", "cpu start duration=300")
    assert sim.call("web", "recover") | {"ts": 0} == {"ok": True, "action": "recover", "host": "web", "ts": 0, "active": False}
    assert sim.active == {} and sim.history[0]["end"] is not None
    assert sim.call("db", "recover")["ok"] is True


# ------------------------------------------------------------------ thời gian nghỉ, khóa lab, preflight
def test_thoi_gian_nghi_theo_may(app, client, admin_h, clock):
    app.state.fault_runner.cooldown_s = 60
    rid = start(client, admin_h).json()["id"]
    client.post(f"/api/faults/runs/{rid}/stop", headers=admin_h)
    tick(app, clock, 20)
    r = start(client, admin_h)
    assert r.status_code == 409 and code(r) == "fault_cooldown" and "40 s" in r.json()["error"]["message"]
    pf = client.get("/api/faults/preflight?host=web", headers=admin_h).json()
    assert pf["cooldown_left_s"] == 40 and pf["clean"] is False
    assert start(client, admin_h, host="db").status_code == 202  # máy khác không phải chờ
    clock.advance(40)
    assert start(client, admin_h).status_code == 202


def test_khoa_lab_chan_lan_chay_moi(app, client, admin_h, operator_h, db, ssh, clock):
    running = start(client, admin_h, hold_s=600).json()["id"]
    url = "/api/faults/lab-lock"
    assert client.put(url, headers=operator_h, json={"locked": True, "reason": "đo baseline"}).status_code == 403
    assert client.put(url, headers=admin_h, json={"locked": True, "reason": " "}).status_code == 422
    state = client.put(url, headers=admin_h, json={"locked": True, "reason": "đo baseline"}).json()
    assert state["locked"] is True and state["locked_by"] == "admin"
    assert client.get(url, headers=operator_h).json()["reason"] == "đo baseline"
    calls = len(ssh.calls)
    r = start(client, admin_h, host="db")
    assert r.status_code == 409 and code(r) == "lab_locked" and len(ssh.calls) == calls
    tick(app, clock, 5)
    assert run_of(client, admin_h, running)["status"] == "running"  # lần đang chạy không bị ảnh hưởng
    assert client.put(url, headers=admin_h, json={"locked": False}).json()["locked"] is False
    assert start(client, admin_h, host="db").status_code == 202
    assert len(audits(db, "lab_lock")) == 1 and len(audits(db, "lab_unlock")) == 1


def test_preflight_dang_danh_sach(client, admin_h, checks):
    def rows():
        return {c["key"]: c for c in client.get("/api/faults/preflight?host=web", headers=admin_h).json()["checks"]}
    ok = rows()
    assert list(ok) == ["lab_lock", "host_free", "cooldown", "maintenance", "eval_lag", "clock", "alerts"]
    assert all(c["ok"] for c in ok.values()) and [k for k, c in ok.items() if c["blocking"]] == ["lab_lock", "host_free", "cooldown"]
    checks.lag, checks.problem, checks.alerts = None, "đồng hồ web lệch", ["HostHighCpu(db, firing)"]
    start(client, admin_h)
    bad = rows()
    assert [k for k, c in bad.items() if not c["ok"]] == ["host_free", "eval_lag", "clock", "alerts"]
    assert "HostHighCpu" in bad["alerts"]["detail"]


# ------------------------------------------------------------------ báo cáo
def test_bao_cao_ghi_ly_do_huy(app, client, admin_h, prom, clock):
    start(client, admin_h, hold_s=600)
    prom.is_ready = False
    for s in (1, 60, 15, 200):
        tick(app, clock, s)
    csv = client.get("/api/reports/fault-runs?format=csv&valid_only=false&extended=1", headers=admin_h).text
    assert csv.splitlines()[0].endswith(",abort_reason,mode,status") and "Mất Prometheus quá 60 s" in csv
    md = client.get("/api/reports/fault-runs?format=md&valid_only=false", headers=admin_h).text
    assert "Bị hủy giữa chừng: 1/1 lần" in md
    assert "Mất Prometheus" not in client.get("/api/reports/fault-runs?format=csv", headers=admin_h).text  # không hợp lệ


# ------------------------------------------------------------------ lab thật: xác nhận tên máy ở backend
RUNS = "/api/faults/runs"


@pytest.mark.parametrize("confirm", [None, [], ["db"], ["WEB"], [" web"], ["web", "db"], [""]])
def test_lab_that_thieu_hoac_sai_ten_may_thi_tu_choi_va_ghi_audit(client, admin_h, db, ssh, confirm):
    body = {"scenario": "cpu", "host": "web"} | ({} if confirm is None else {"confirm_hosts": confirm})
    r = client.post(RUNS, headers=admin_h, json=body)
    assert r.status_code == 422 and code(r) == "host_confirm_required"
    assert r.json()["error"]["details"][0]["field"] == "confirm_hosts" and "web" in r.json()["error"]["message"]
    assert ssh.calls == [] and client.get(RUNS, headers=admin_h).json()["total"] == 0  # không đụng VM, không tạo lần chạy
    (a,) = audits(db, "fault_start")
    assert a.user_id is not None and a.object_id is None
    assert a.detail["status"] == "rejected" and a.detail["reject_code"] == "host_confirm_required"
    assert a.detail["host"] == "web" and a.detail["confirm_hosts"] == confirm


def test_lab_that_dung_ten_may_thi_chay(client, admin_h, db, ssh):
    r = client.post(RUNS, headers=admin_h, json={"scenario": "cpu", "host": "web", "confirm_hosts": ["web"]})
    assert r.status_code == 202 and "web" in ssh.active
    (a,) = audits(db, "fault_start")
    assert a.detail["status"] == "running" and "reject_code" not in a.detail


def test_lab_that_nhieu_may_phai_du_moi_may(client, admin_h, ssh):
    body = {"steps": [CPU_WEB, PG_DB_30]}
    for confirm in (["web"], ["db"]):
        assert code(client.post(RUNS, headers=admin_h, json={**body, "confirm_hosts": confirm})) == "host_confirm_required"
    assert ssh.calls == []
    assert client.post(RUNS, headers=admin_h, json={**body, "confirm_hosts": ["db", "web"]}).status_code == 202


def test_lab_that_chay_mau_so_voi_may_cua_mau(client, admin_h, ssh):
    """Máy lấy từ mẫu ở backend: mẫu bị sửa thêm máy sau khi người dùng mở hộp thoại thì xác nhận cũ không còn khớp."""
    t = client.post("/api/faults/templates", headers=admin_h, json={"name": "chỉ web", "tags": [], "steps": [CPU_WEB]}).json()
    client.patch(f"/api/faults/templates/{t['id']}", headers=admin_h, json={"steps": [CPU_WEB, PG_DB_30]})
    r = client.post(RUNS, headers=admin_h, json={"template_id": t["id"], "confirm_hosts": ["web"]})
    assert r.status_code == 422 and code(r) == "host_confirm_required" and ssh.calls == []


def test_che_do_xem_thu_khong_can_xac_nhan(app, client, admin_h):
    app.state.fault_simulated = True
    assert client.post(RUNS, headers=admin_h, json={"scenario": "cpu", "host": "web"}).status_code == 202


def test_operator_van_bi_chan_truoc_khi_xet_xac_nhan(client, operator_h):
    r = client.post(RUNS, headers=operator_h, json={"scenario": "cpu", "host": "web", "confirm_hosts": ["web"]})
    assert r.status_code == 403
