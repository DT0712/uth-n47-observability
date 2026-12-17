# Bảo mật: mối đe dọa, biện pháp và phân quyền

Phạm vi: portal và đường gây lỗi vào VM, trong môi trường lab chạy trên một máy. Cột "Kiểm chứng" ghi test tự động trong
`portal/backend/tests/`, script trong `tools/`, hoặc kết quả kiểm trên lab ở
[kiem-portal-vm.md](../05-thu-nghiem/kiem-portal-vm.md).

## 1. Ranh giới tin cậy

```mermaid
flowchart LR
  U([Người dùng])
  subgraph Z1["Vùng 1 · Windows, chỉ 127.0.0.1"]
    BR[Trình duyệt]
  end
  subgraph Z2["Vùng 2 · VM monitor"]
    PW[portal-web]
    PA[portal-api]
    PD[(portal-db)]
    AM[Alertmanager]
    PR[Prometheus]
    GF[Grafana]
  end
  subgraph Z3["Vùng 3 · VM web, db"]
    WR["wrapper obslab-fault-ssh<br/>user không có quyền"]
    RT["obslab-fault<br/>root, qua sudo"]
  end
  U --> BR
  BR -- "T1 đăng nhập, T5 phân quyền: JWT" --> PW --> PA
  PA --> PD
  AM -- "T2 webhook: token" --> PA
  PA -- "T4 PromQL dựng sẵn" --> PR
  PA -- "T3 SSH: khóa, lệnh cưỡng bức" --> WR --> RT
  BR -. "T6 nhúng: Viewer ẩn danh" .-> GF
```

## 2. Mối đe dọa và biện pháp

### T1. Đăng nhập

| Mối đe dọa | Biện pháp | Kiểm chứng |
|---|---|---|
| Dò mật khẩu | Sai 5 lần trong 5 phút thì tạm khóa cặp (tên, IP) 5 phút, trả 429; mỗi lần sai chờ thêm 1 giây | `test_sai_5_lan_tam_khoa_cap_ten_ip` |
| Giả IP để lách giới hạn | portal-web ghi đè `X-Forwarded-For` bằng IP kết nối thật | Cấu hình `nginx.conf`, chưa có test tự động |
| Cố ý làm khóa tài khoản admin | Khóa theo cặp, không khóa tài khoản; tự mở sau 5 phút | `test_khoa_theo_ip_khong_anh_huong_ip_khac` |
| Dò tên tài khoản có thật | Một thông báo chung; luôn chạy bcrypt kể cả khi tên không tồn tại | `test_dang_nhap_sai_thong_bao_chung` |
| Lộ CSDL làm lộ mật khẩu | Chỉ lưu băm bcrypt cost 12; API không bao giờ trả cột này | `test_tao_va_liet_ke_nguoi_dung` (không trả băm). Chưa có test đọc thẳng CSDL |
| Dùng token cũ hoặc giả | JWT ký HS256, hạn 60 phút; tài khoản bị khóa thì token mất tác dụng ngay | `test_khong_co_token_sai_token_het_han`, `test_khoa_tai_khoan_co_hieu_luc_ngay` |
| CSRF | Token gửi bằng header `Authorization`, không dùng cookie | Thiết kế |
| Mật khẩu, token lọt vào log | Che trong mọi log, kể cả traceback | `test_install_che_ca_tham_so_va_traceback` |

### T2. Webhook

| Mối đe dọa | Biện pháp | Kiểm chứng |
|---|---|---|
| Gửi cảnh báo giả vào portal | Token Bearer riêng, so sánh hằng thời gian, kiểm trước khi đọc payload | `test_webhook_can_token` |
| Gửi lại payload cũ | Trùng SHA-256 thì bỏ qua; đợt định danh bằng `(fingerprint, startsAt)` | `test_gui_lai_y_het_la_trung` |
| Payload sai hoặc quá lớn | Kiểm định dạng, tối đa 1000 cảnh báo; portal-web giới hạn 1 MB | `test_webhook_payload_sai` |
| Một cảnh báo hỏng làm mất cả nhóm | Savepoint cho từng cảnh báo; payload thô được lưu trước | `test_mot_alert_loi_khong_lam_hong_ca_payload` |
| Lộ token trong git | Token nằm trong file trên VM (quyền 0640), Alertmanager đọc bằng `credentials_file` | Kiểm trên lab, mục 3 |

### T3. SSH gây lỗi

| Mối đe dọa | Biện pháp | Kiểm chứng |
|---|---|---|
| Portal bị chiếm dẫn tới chiếm VM | Khóa riêng của lab; `ForceCommand` chỉ chạy được wrapper; không PTY, không forwarding | `tools/check_fault_ssh.py` |
| Chèn lệnh | Wrapper chỉ nhận ký tự `[a-z0-9_= -]`, tối đa 200 ký tự, 8 từ; không `eval` | `tools/check_fault_ssh.py` (12 dạng lệnh bị chặn) |
| Nâng quyền root | `sudo` chỉ cho đúng một file; kịch bản và dịch vụ theo danh sách trên VM | `tools/check_fault_ssh.py` |
| Dùng khóa từ máy khác | `from=` chỉ nhận Windows host và VM monitor | Kiểm trên lab, mục 5 |
| Giả máy chủ SSH | Host key riêng từng VM, `StrictHostKeyChecking=yes` | Cấu hình `fault_ssh.py` |
| Lỗi kéo dài khi mất kết nối | VM tự gỡ khi hết hạn, tối đa 900 giây; backend thử gỡ lại; có dừng khẩn cấp | `test_go_loi_that_bai_thi_thu_lai`, `test_dung_khan_cap_recover_moi_vm` |
| Gây lỗi nhầm máy | Gõ lại đúng tên máy, backend kiểm lại | `test_lab_that_thieu_hoac_sai_ten_may_thi_tu_choi_va_ghi_audit` |

### T4. PromQL

| Mối đe dọa | Biện pháp | Kiểm chứng |
|---|---|---|
| Chèn PromQL qua tham số | Client chỉ gửi mã đối tượng, khoảng thời gian và tên chỉ số trong danh mục; API không nhận PromQL | `test_chen_promql_qua_tham_so_khong_duoc`, `test_chi_gui_bieu_thuc_trong_danh_muc` |
| Chèn qua nhãn do admin nhập | Kiểm ký tự của nhãn khi lưu, thoát ký tự khi dựng truy vấn | `test_nhan_prometheus_an_toan`, `test_dung_promql_an_toan` |
| Truy vấn nặng làm quá tải | Khoảng tối đa 15 ngày, khoảng 120 điểm mỗi chuỗi, timeout 5 giây, nhớ kết quả 15 giây | `test_client_cache_15s`, `test_client_loi_va_timeout` |
| Ghi hoặc xóa dữ liệu Prometheus | Client chỉ gọi API đọc; admin API của Prometheus không bật | Cấu hình Compose |

### T5. Phân quyền

| Mối đe dọa | Biện pháp | Kiểm chứng |
|---|---|---|
| Operator gọi thẳng API admin | Mỗi endpoint khai báo vai trò tối thiểu ở backend, thiếu quyền thì 403 | `test_operator_bi_cam_api_admin`, `test_endpoint_co_trong_hop_dong_va_dung_vai_tro` |
| Giữ quyền cũ sau khi bị hạ vai trò | Vai trò đọc lại từ CSDL ở mỗi request | `test_nang_quyen_co_hieu_luc_ngay` (chiều nâng quyền, cùng cơ chế) |
| Mất admin cuối cùng | Chặn tự khóa, tự hạ quyền và chặn khóa admin cuối | `test_khong_tu_khoa_khong_mat_admin_cuoi` |
| Chối bỏ thao tác | `audit_log` ghi người, thời điểm, IP, kể cả lần chạy bị từ chối; portal không có API sửa hay xóa nhật ký | `test_nhat_ky_ghi_du_va_loc_duoc` |
| Mã độc trong runbook (XSS) | `react-markdown` không chạy HTML nhúng | Thiết kế |

### T6. Nhúng Grafana

| Mối đe dọa | Biện pháp | Kiểm chứng |
|---|---|---|
| Người chưa đăng nhập xem dashboard | **Chấp nhận trong lab:** Viewer ẩn danh, cổng chỉ ở `127.0.0.1` và mạng host-only ([ADR-0008](adr/0008-nhung-grafana-viewer-an-danh.md)) | Kiểm trên lab, mục GĐ7 |
| Sửa dashboard | Vai trò ẩn danh chỉ là Viewer, tắt tự đăng ký; dashboard nạp từ git | Cấu hình Compose |
| Đọc mọi metric qua Grafana | **Chưa chặn:** Viewer gọi được API truy vấn của datasource. Dữ liệu là dữ liệu lab | – |
| Trang khác nhúng Grafana (clickjacking) | **Chưa chặn:** `allow_embedding` bật cho mọi trang. Rủi ro thấp vì chỉ có quyền xem | – |

## 3. Rủi ro còn lại

| Rủi ro | Vì sao chấp nhận trong lab | Cần làm khi dùng thật |
|---|---|---|
| Không có HTTPS | Lưu lượng chỉ trong một máy | TLS ở portal-web và Grafana |
| Token nằm trong `sessionStorage`; chưa có header Content-Security-Policy | Giao diện không chạy HTML từ dữ liệu | CSP, hoặc cookie `HttpOnly` kèm chống CSRF |
| Đăng xuất hay đổi mật khẩu không thu hồi token cũ | Token chỉ sống 60 phút; khóa tài khoản có hiệu lực ngay | Phiên bản token hoặc danh sách thu hồi |
| Prometheus, Alertmanager, alert-recorder không có xác thực. Ai tới được cổng 9093 có thể đưa cảnh báo giả vào Alertmanager, và Alertmanager sẽ chuyển tới portal kèm token đúng | Cổng chỉ mở ở `127.0.0.1` và mạng host-only | Proxy có xác thực, giới hạn mạng |
| Bộ đếm đăng nhập sai nằm trong bộ nhớ, mất khi khởi động lại | Một tiến trình, ít người dùng | Lưu ở CSDL hoặc Redis |
| Giá trị mẫu `change-me-…` trong `.env.example` vẫn chạy được nếu không đổi | Lab không chứa dữ liệu thật | Từ chối khởi động khi secret còn là giá trị mẫu |
| `/vagrant` là thư mục chia sẻ, mọi user trên cả ba VM đọc được `.env` và `.lab-keys/` | Khóa chỉ gây được lỗi mô phỏng có thời hạn | Cấp secret qua kênh riêng |
| `/api/docs` và `/api/openapi.json` xem được không cần đăng nhập | Chỉ lộ mô tả API | Tắt ở môi trường thật |

## 4. Ma trận phân quyền

Admin có mọi quyền của operator. ✓: được dùng; –: bị từ chối (403).

### 4.1. Theo chức năng

| Chức năng | Operator | Admin |
|---|---|---|
| Đăng nhập, đăng xuất, đổi mật khẩu của mình | ✓ | ✓ |
| Xem tổng quan, máy, dịch vụ, biểu đồ, ngưỡng | ✓ | ✓ |
| Xem và xử lý sự cố: xác nhận, ghi chú, báo giả, đóng | ✓ | ✓ |
| Xem runbook, tỉ lệ báo giả | ✓ | ✓ |
| Xem lần chạy, báo cáo, thống kê, thư viện mẫu, trạng thái khóa lab | ✓ | ✓ |
| Chạy, dừng, dừng khẩn cấp kịch bản lỗi | – | ✓ |
| Tạo, sửa, xóa mẫu kịch bản | – | ✓ |
| Khóa hoặc mở lab, nhả khóa máy | – | ✓ |
| Xuất CSV, Markdown các lần chạy | – | ✓ |
| Thêm, sửa, xóa máy và dịch vụ | – | ✓ |
| Nạp lại runbook | – | ✓ |
| Quản lý người dùng | – | ✓ |
| Xem nhật ký thao tác | – | ✓ |

### 4.2. Theo API

59 thao tác trên 48 đường dẫn: 32 cho operator trở lên, 23 chỉ admin, 4 không dùng phiên đăng nhập. Trích từ `x-min-role` trong
[openapi.yaml](api/openapi.yaml); test `test_endpoint_co_trong_hop_dong_va_dung_vai_tro` bảo đảm code khớp với file này.

| Nhóm | API | Operator | Admin |
|---|---|---|---|
| Xác thực | `POST /api/auth/login` | công khai | công khai |
| Xác thực | `GET /api/auth/me` | ✓ | ✓ |
| Xác thực | `POST /api/auth/logout` | ✓ | ✓ |
| Xác thực | `POST /api/auth/password` | ✓ | ✓ |
| Người dùng | `GET /api/users` | – | ✓ |
| Người dùng | `POST /api/users` | – | ✓ |
| Người dùng | `PATCH /api/users/{user_id}` | – | ✓ |
| Máy và dịch vụ | `GET /api/hosts` | ✓ | ✓ |
| Máy và dịch vụ | `POST /api/hosts` | – | ✓ |
| Máy và dịch vụ | `GET /api/hosts/{host_id}` | ✓ | ✓ |
| Máy và dịch vụ | `PATCH /api/hosts/{host_id}` | – | ✓ |
| Máy và dịch vụ | `DELETE /api/hosts/{host_id}` | – | ✓ |
| Máy và dịch vụ | `POST /api/services` | – | ✓ |
| Máy và dịch vụ | `GET /api/services/{service_id}` | ✓ | ✓ |
| Máy và dịch vụ | `PATCH /api/services/{service_id}` | – | ✓ |
| Máy và dịch vụ | `DELETE /api/services/{service_id}` | – | ✓ |
| Giám sát | `GET /api/overview` | ✓ | ✓ |
| Giám sát | `GET /api/overview/series` | ✓ | ✓ |
| Giám sát | `GET /api/hosts/{host_id}/metrics` | ✓ | ✓ |
| Giám sát | `GET /api/services/{service_id}/metrics` | ✓ | ✓ |
| Giám sát | `GET /api/thresholds` | ✓ | ✓ |
| Sự cố | `GET /api/incidents` | ✓ | ✓ |
| Sự cố | `GET /api/incidents/{incident_id}` | ✓ | ✓ |
| Sự cố | `POST /api/incidents/{incident_id}/acknowledge` | ✓ | ✓ |
| Sự cố | `POST /api/incidents/{incident_id}/notes` | ✓ | ✓ |
| Sự cố | `POST /api/incidents/{incident_id}/false-positive` | ✓ | ✓ |
| Sự cố | `POST /api/incidents/{incident_id}/close` | ✓ | ✓ |
| Sự cố | `GET /api/alerts` | ✓ | ✓ |
| Sự cố | `GET /api/reports/false-positives` | ✓ | ✓ |
| Runbook | `GET /api/runbooks` | ✓ | ✓ |
| Runbook | `POST /api/runbooks/reload` | – | ✓ |
| Runbook | `GET /api/runbooks/{alertname}` | ✓ | ✓ |
| Kịch bản lỗi | `GET /api/faults/scenarios` | ✓ | ✓ |
| Kịch bản lỗi | `GET /api/faults/preflight` | – | ✓ |
| Kịch bản lỗi | `GET /api/faults/runs` | ✓ | ✓ |
| Kịch bản lỗi | `POST /api/faults/runs` | – | ✓ |
| Kịch bản lỗi | `GET /api/faults/runs/{run_id}` | ✓ | ✓ |
| Kịch bản lỗi | `GET /api/faults/stats` | ✓ | ✓ |
| Kịch bản lỗi | `GET /api/faults/runs/{run_id}/report` | ✓ | ✓ |
| Kịch bản lỗi | `GET /api/faults/runs/{run_id}/report.md` | ✓ | ✓ |
| Kịch bản lỗi | `GET /api/faults/runs/{run_id}/impact` | ✓ | ✓ |
| Kịch bản lỗi | `GET /api/faults/runs/{run_id}/timeline` | ✓ | ✓ |
| Kịch bản lỗi | `POST /api/faults/runs/{run_id}/stop` | – | ✓ |
| Kịch bản lỗi | `GET /api/faults/templates` | ✓ | ✓ |
| Kịch bản lỗi | `POST /api/faults/templates` | – | ✓ |
| Kịch bản lỗi | `POST /api/faults/templates/validate` | – | ✓ |
| Kịch bản lỗi | `GET /api/faults/templates/{template_id}` | ✓ | ✓ |
| Kịch bản lỗi | `PATCH /api/faults/templates/{template_id}` | – | ✓ |
| Kịch bản lỗi | `DELETE /api/faults/templates/{template_id}` | – | ✓ |
| Kịch bản lỗi | `POST /api/faults/emergency-stop` | – | ✓ |
| Kịch bản lỗi | `GET /api/faults/lab-lock` | ✓ | ✓ |
| Kịch bản lỗi | `PUT /api/faults/lab-lock` | – | ✓ |
| Kịch bản lỗi | `GET /api/faults/locks` | – | ✓ |
| Kịch bản lỗi | `POST /api/faults/locks/{host}/release` | – | ✓ |
| Kịch bản lỗi | `GET /api/reports/fault-runs` | – | ✓ |
| Webhook | `POST /api/webhooks/alertmanager` | token webhook | token webhook |
| Hệ thống | `GET /api/audit` | – | ✓ |
| Hệ thống | `GET /api/health` | công khai | công khai |
| Hệ thống | `GET /metrics` | công khai | công khai |

"Công khai" là không cần đăng nhập. `GET /metrics` chỉ gọi được trong mạng Compose vì portal-web không chuyển tiếp đường này.
