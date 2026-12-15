"""GĐ2 nâng cấp: thư viện mẫu kịch bản (CRUD, kiểm khô, chạy từ mẫu). SSH giả, không đụng VM."""

from __future__ import annotations

from tests.test_faults import tick

STEPS = [{"scenario": "cpu", "host": "web", "hold_s": 60},
         {"scenario": "service-stop", "host": "db", "params": {"service": "postgresql"}, "start_after_s": 30, "hold_s": 60}]


def _create(client, h, **body):
    return client.post("/api/faults/templates", headers=h, json={"name": "CPU web rồi dừng PostgreSQL", "tags": ["lan"],
                                                                 "steps": STEPS, **body})


def test_danh_sach_co_mau_dung_san_va_xem_truoc(client, operator_h):
    rows = client.get("/api/faults/templates", headers=operator_h).json()
    assert len(rows) == 6 and all(r["is_builtin"] for r in rows)
    nginx = next(r for r in rows if r["name"] == "Dừng nginx")
    assert nginx["preview"]["mode_hint"] == "measure" and nginx["preview"]["steps"][0]["root_alert"] == "NginxDown"
    assert nginx["preview"]["steps"][0]["expected_alerts"] == ["NginxDown", "ServiceDown", "EndpointDown"]


def test_kiem_kho_khong_dung_vm(client, admin_h, ssh):
    r = client.post("/api/faults/templates/validate", headers=admin_h, json={"steps": STEPS})
    body = r.json()
    assert r.status_code == 200 and body["mode_hint"] == "explore" and body["measure_ok"] is False
    assert body["total_s"] == 90 and body["hosts"] == ["web", "db"]
    assert [s["root_alert"] for s in body["steps"]] == ["HostHighCpu", "PostgresDown"]
    bad = [STEPS[0], {"scenario": "memory", "host": "web", "start_after_s": 20, "hold_s": 60}]
    r = client.post("/api/faults/templates/validate", headers=admin_h, json={"steps": bad})
    assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == "steps.1.start_after_s"
    assert "chồng lên bước 1" in r.json()["error"]["details"][0]["message"]
    one = client.post("/api/faults/templates/validate", headers=admin_h, json={"steps": [STEPS[0]]}).json()
    assert one["mode_hint"] == "measure" and one["measure_ok"] is True
    assert ssh.calls == []


def test_tao_sua_xoa_mau_chi_admin_va_ghi_nhat_ky(client, admin_h, operator_h):
    assert _create(client, operator_h).status_code == 403
    r = _create(client, admin_h, tags=[" lan ", "lan", "db"])
    assert r.status_code == 201, r.text
    t = r.json()
    assert t["version"] == 1 and t["created_by"] == "admin" and t["tags"] == ["lan", "db"] and not t["is_builtin"]
    r = client.patch(f"/api/faults/templates/{t['id']}", headers=admin_h, json={"name": "Lan sang db", "steps": [STEPS[0]]})
    assert r.status_code == 200 and r.json()["version"] == 2 and r.json()["preview"]["mode_hint"] == "measure"
    bad = client.patch(f"/api/faults/templates/{t['id']}", headers=admin_h,
                       json={"steps": [{"scenario": "latency", "host": "db"}]})
    assert bad.status_code == 422 and bad.json()["error"]["details"][0]["field"] == "steps.0.host"
    assert client.delete(f"/api/faults/templates/{t['id']}", headers=admin_h).status_code == 204
    assert client.get(f"/api/faults/templates/{t['id']}", headers=admin_h).status_code == 404
    actions = [a["action"] for a in client.get("/api/audit?page_size=50", headers=admin_h).json()["items"]]
    assert {"template_create", "template_update", "template_delete"} <= set(actions)


def test_mau_dung_san_khong_sua_xoa_duoc(client, admin_h):
    builtin = client.get("/api/faults/templates", headers=admin_h).json()[0]
    r = client.patch(f"/api/faults/templates/{builtin['id']}", headers=admin_h, json={"name": "x"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "template_builtin"
    assert client.delete(f"/api/faults/templates/{builtin['id']}", headers=admin_h).status_code == 409


def test_chay_tu_mau_luu_ban_chup_va_xoa_mau_khong_mat_lan_chay(app, client, admin_h, ssh, clock):
    t = _create(client, admin_h).json()
    r = client.post("/api/faults/runs", headers=admin_h, json={"template_id": t["id"], "linger_s": 0,
                                                                    "confirm_hosts": ["web", "db"]})
    assert r.status_code == 202, r.text
    run = r.json()
    assert run["mode"] == "explore" and run["template_id"] == t["id"] and run["case"] == "khám phá: CPU web rồi dừng PostgreSQL"
    detail = client.get(f"/api/faults/runs/{run['id']}", headers=admin_h).json()
    assert detail["template_snapshot"]["version"] == 1 and len(detail["template_snapshot"]["steps"]) == 2
    client.post(f"/api/faults/runs/{run['id']}/stop", headers=admin_h)
    tick(app, clock, 2)
    client.delete(f"/api/faults/templates/{t['id']}", headers=admin_h)
    after = client.get(f"/api/faults/runs/{run['id']}", headers=admin_h).json()
    assert after["template_id"] is None and after["template_snapshot"]["name"] == "CPU web rồi dừng PostgreSQL"
    # mẫu dựng sẵn một bước -> measure
    nginx = next(x for x in client.get("/api/faults/templates", headers=admin_h).json() if x["name"] == "Dừng nginx")
    m = client.post("/api/faults/runs", headers=admin_h, json={"template_id": nginx["id"], "confirm_hosts": ["web"]}).json()
    assert m["mode"] == "measure" and m["case"] == "dừng nginx" and ssh.calls[-1][1].startswith("service-stop start")


def test_tao_lan_chay_phai_dung_mot_cach(client, admin_h):
    for body in ({"template_id": 1, "scenario": "cpu", "host": "web"}, {"template_id": 1, "steps": STEPS}, {}):
        assert client.post("/api/faults/runs", headers=admin_h, json=body).status_code == 422
    assert client.post("/api/faults/runs", headers=admin_h, json={"template_id": 999}).status_code == 404


def test_loi_kiem_du_lieu_bang_tieng_viet(client, admin_h):
    """Trình tạo kịch bản hiện thẳng lỗi này cạnh ô nhập."""
    def messages(**kw):
        r = client.post("/api/faults/templates/validate", headers=admin_h, json={"steps": [{**STEPS[0], **kw}]})
        assert r.status_code == 422
        return {d["field"]: d["message"] for d in r.json()["error"]["details"]}

    assert messages(hold_s=5)["steps.0.hold_s"] == "Phải lớn hơn hoặc bằng 30"
    assert messages(hold_s=9999)["steps.0.hold_s"] == "Phải nhỏ hơn hoặc bằng 840"
    assert messages(hold_s="abc")["steps.0.hold_s"] == "Phải là số nguyên"
    r = client.post("/api/faults/templates", headers=admin_h, json={"name": "  ", "steps": STEPS})
    assert r.json()["error"]["details"][0]["message"] == "Tên mẫu không được để trống"
    assert "Bắt buộc nhập" in client.post("/api/faults/templates", headers=admin_h, json={"steps": STEPS}).text
