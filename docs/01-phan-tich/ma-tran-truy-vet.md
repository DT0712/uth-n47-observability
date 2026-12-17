# Ma trận truy vết yêu cầu

Nối yêu cầu ([yeu-cau.md](yeu-cau.md)) với use case ([use-case.md](use-case.md)), API ([openapi.yaml](../02-thiet-ke/api/openapi.yaml))
và bằng chứng kiểm thử. Trạng thái ghi theo code ở thời điểm 2026-12-17.

**Ký hiệu cột trạng thái**

| Ký hiệu | Nghĩa |
|---|---|
| Đạt | Có test tự động hoặc kết quả đo trên lab được ghi lại, phủ nội dung chính của yêu cầu |
| Một phần | Đã làm, nhưng còn phần chưa có bằng chứng kiểm chứng |
| Chưa đo | Đã làm hoặc có sẵn, nhưng chưa có lần kiểm nào được ghi lại |
| Chưa làm | Chưa hiện thực |

Test backend nằm ở `portal/backend/tests/`, test giao diện (`*.test.tsx`) ở `portal/frontend/src/test/`. "Lab, mục n" là
[kiem-portal-vm.md](../05-thu-nghiem/kiem-portal-vm.md).

## 1. Yêu cầu chức năng: hạ tầng giám sát

Nhóm này không có API của portal. Bằng chứng là script trong `tools/` và tài liệu đo; phần lớn chạy tay trên lab chứ không nằm trong bộ
test tự động.

| Yêu cầu | Nội dung | UC liên quan | Hiện thực | Test, bằng chứng | Trạng thái |
|---|---|---|---|---|---|
| FR-M01 | Metric của 3 VM | UC02, UC03 | `node_exporter`, job `node` | `tools/check_lab.py`; [baseline](../05-thu-nghiem/baseline.md): độ phủ 100 % | Đạt |
| FR-M02 | Metric Nginx, PostgreSQL | UC03 | Job `nginx`, `postgres` | `tools/check_lab.py`; lab, mục 4 | Đạt |
| FR-M03 | Probe HTTP, TCP | UC02, UC03 | Blackbox, job `blackbox-*` | `tools/check_lab.py` | Đạt |
| FR-M04 | Lưu metric 15 ngày | UC03 | `PROM_RETENTION=15d` | Cấu hình Compose; chưa đối chiếu dữ liệu đủ 15 ngày | Chưa đo |
| FR-M05 | Luật cảnh báo | UC05, UC12 | `rules/alerts.yml`, 13 luật | `alerts-nguyen-nhan.test.yml`; [đo phát hiện](../05-thu-nghiem/thoi-gian-phat-hien.md) cho 8 trường hợp | Một phần |
| FR-M06 | Ngưỡng tách riêng | UC11 | `rules/thresholds.yml` | `test_nguong_hien_hanh`; `tools/check_lab.py` | Đạt |
| FR-M07 | Dashboard Grafana | UC04 | 5 dashboard trong git | `tools/check_lab.py` (dashboard có dữ liệu) | Đạt |
| FR-M08 | Kịch bản CPU, đĩa, dừng dịch vụ | UC16 | `faults/obslab-fault` | `tools/check_fault_ssh.py`; đợt đo `gd3-dot3` | Đạt |
| FR-M09 | Kịch bản chậm, lỗi 5xx, RAM | UC16 | `faults/obslab-fault` | Như trên | Đạt |
| FR-M10 | Đo baseline | – | `tools/baseline.py` | [baseline.md](../05-thu-nghiem/baseline.md), 24 giờ | Đạt |
| FR-M11 | Tính thời gian phát hiện độc lập | UC17 | `tools/detection_time.py` | `tools/tests/test_detection_time.py` | Đạt |
| FR-M12 | Kiểm tra nhanh lab | – | `tools/check_lab.py` | Chạy trên lab | Đạt |

## 2. Yêu cầu chức năng: web portal

| Yêu cầu | Nội dung | UC | API | Test | Trạng thái |
|---|---|---|---|---|---|
| FR-P01 | Đăng nhập, JWT có hạn | UC01 | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/password` | `test_khong_co_token_sai_token_het_han`, `test_sai_5_lan_tam_khoa_cap_ten_ip`, `test_doi_mat_khau`; `app.test.tsx` | Đạt |
| FR-P02 | Hai vai trò, kiểm ở backend | UC01, UC14 | Mọi API (`x-min-role`) | `test_operator_bi_cam_api_admin`, `test_endpoint_co_trong_hop_dong_va_dung_vai_tro` | Đạt |
| FR-P03 | Trang tổng quan | UC02 | `GET /api/overview`, `GET /api/overview/series` | `test_tong_quan_day_du`, `test_tong_quan_van_dung_khi_prometheus_chet`; `app.test.tsx` | Đạt |
| FR-P04 | Biểu đồ lịch sử, chọn khoảng thời gian | UC03 | `GET /api/hosts/{host_id}`, `GET /api/hosts/{host_id}/metrics`, `GET /api/services/{service_id}`, `GET /api/services/{service_id}/metrics` | `test_metric_host`, `test_metric_host_khoang_tuy_chon_va_loi`, `test_metric_service_theo_loai`; `hosts.test.tsx` | Đạt |
| FR-P05 | Nút mở Grafana | UC04 | Trường `grafana_url` của máy, dịch vụ, sự cố | `test_link_grafana_kem_bien_va_khoang_thoi_gian`, `test_link_grafana_su_co_da_dong_va_su_co_cua_may`; `hosts.test.tsx` | Đạt |
| FR-P06 | Nhúng panel Grafana | UC04 | Không có API riêng, giao diện dựng URL `d-solo` | `hosts.test.tsx`; lab, mục GĐ7 | Đạt |
| FR-P07 | Quản lý máy, dịch vụ | UC13 | `GET /api/hosts`, `POST /api/hosts`, `PATCH /api/hosts/{host_id}`, `DELETE /api/hosts/{host_id}`, `POST /api/services`, `PATCH /api/services/{service_id}`, `DELETE /api/services/{service_id}` | `test_tao_sua_xoa_host`, `test_tao_sua_xoa_service`, `test_operator_chi_xem`; `admin.test.tsx` | Đạt |
| FR-P08 | Nhận webhook | UC12 | `POST /api/webhooks/alertmanager` | `test_firing_tao_dot_va_su_co`, `test_gui_lai_y_het_la_trung`, `test_br08_kich_hoat_lai_gop_vao_su_co_dang_mo`, `test_phat_lai_canh_bao_that_gd3_dot4` | Đạt |
| FR-P09 | Danh sách, lịch sử cảnh báo | UC05 | `GET /api/incidents`, `GET /api/incidents/{incident_id}`, `GET /api/alerts` | `test_loc_va_sap_xep`, `test_lich_su_dot_canh_bao`; `incidents.test.tsx` | Đạt |
| FR-P10 | Xác nhận, ghi chú, báo giả, đóng | UC06, UC07, UC08, UC09 | `POST /api/incidents/{incident_id}/acknowledge`, `POST /api/incidents/{incident_id}/notes`, `POST /api/incidents/{incident_id}/false-positive`, `POST /api/incidents/{incident_id}/close`, `GET /api/reports/false-positives` | `test_quy_trinh_day_du`, `test_bao_gia_cho_phep_dong_khi_con_firing`; `incidents.test.tsx` | Đạt |
| FR-P11 | Runbook theo cảnh báo | UC10 | `GET /api/runbooks`, `GET /api/runbooks/{alertname}`, `POST /api/runbooks/reload` | `test_su_co_hien_runbook_theo_alertname`, `test_moi_canh_bao_trong_luat_deu_co_runbook`; `incidents.test.tsx` | Đạt |
| FR-P12 | Hiển thị ngưỡng | UC11 | `GET /api/thresholds` | `test_nguong_hien_hanh`; `hosts.test.tsx` | Đạt |
| FR-P13 | Chạy kịch bản lỗi | UC16 | `GET /api/faults/scenarios`, `GET /api/faults/preflight`, `POST /api/faults/runs`, `POST /api/faults/runs/{run_id}/stop`, `POST /api/faults/emergency-stop`, `GET /api/faults/templates`, `POST /api/faults/templates`, `POST /api/faults/templates/validate`, `GET /api/faults/templates/{template_id}`, `PATCH /api/faults/templates/{template_id}`, `DELETE /api/faults/templates/{template_id}`, `GET /api/faults/lab-lock`, `PUT /api/faults/lab-lock`, `GET /api/faults/locks`, `POST /api/faults/locks/{host}/release` | `test_explore_hai_may_vong_doi_va_thoi_gian_phat_hien_tung_buoc`, `test_mat_prometheus_qua_n_giay_thi_tu_huy`, `test_dung_khan_cap_recover_moi_vm`, `test_tao_sua_xoa_mau_chi_admin_va_ghi_nhat_ky`; `faults.test.tsx`, `faultSafety.test.tsx`, `faultLibrary.test.tsx` | Đạt |
| FR-P14 | Khớp cảnh báo, thời gian phát hiện, thống kê, so sánh | UC17 | `GET /api/faults/runs`, `GET /api/faults/runs/{run_id}`, `GET /api/faults/runs/{run_id}/impact`, `GET /api/faults/runs/{run_id}/timeline`, `GET /api/faults/stats` | `test_vong_doi_day_du_va_thoi_gian_phat_hien`, `test_thong_ke_chi_tinh_measure_hop_le`, `test_csv_portal_khop_detection_time`; `faultMonitor.test.tsx`, `faultReports.test.tsx` | Đạt |
| FR-P15 | Xuất kết quả, báo cáo lần chạy | UC18, UC17 | `GET /api/reports/fault-runs`, `GET /api/faults/runs/{run_id}/report`, `GET /api/faults/runs/{run_id}/report.md` | `test_bao_cao_csv_va_markdown`, `test_bao_cao_lan_chay_do`, `test_xuat_theo_bo_loc_giu_cot_cu`; `faultReports.test.tsx` | Đạt |
| FR-P16 | Quản lý người dùng | UC14 | `GET /api/users`, `POST /api/users`, `PATCH /api/users/{user_id}` | `test_tao_va_liet_ke_nguoi_dung`, `test_khong_tu_khoa_khong_mat_admin_cuoi`; `admin.test.tsx` | Đạt |
| FR-P17 | Nhật ký thao tác | – | `GET /api/audit` | `test_nhat_ky_ghi_du_va_loc_duoc`, `test_nhat_ky_ghi_thay_doi`; `admin.test.tsx` | Đạt |
| FR-P18 | Sửa runbook trên giao diện | UC15 | Chưa có. Hiện sửa file trong git rồi nạp lại bằng `POST /api/runbooks/reload` | Chưa có | Chưa làm (ưu tiên C) |

## 3. Yêu cầu phi chức năng

| Yêu cầu | Nội dung | UC liên quan | Nơi thực hiện | Test, bằng chứng | Trạng thái |
|---|---|---|---|---|---|
| NFR-01 | Không có credential thật trong repo | – | `.gitignore`, `.env.example` | Chưa ghi lại lần rà soát `git log -p` | Chưa đo |
| NFR-02 | bcrypt, JWT có hạn, không lộ secret | UC01, UC14 | `core/security.py`, `core/redact.py` | `test_khong_co_token_sai_token_het_han`, `test_dat_lai_mat_khau_khong_ghi_vao_nhat_ky`, `test_install_che_ca_tham_so_va_traceback` | Đạt |
| NFR-03 | Operator gọi API admin nhận 403 | Mọi UC của admin | `api/deps.py` | `test_operator_bi_cam_api_admin`, `test_operator_chi_xem`, `test_operator_khong_nap_lai_duoc` | Đạt |
| NFR-04 | SSH gây lỗi bị giới hạn | UC16 | [ADR-0007](../02-thiet-ke/adr/0007-ssh-gioi-han-cho-kich-ban-loi.md) | `tools/check_fault_ssh.py`; lab, mục 5; `test_danh_muc_khop_obslab_fault` | Đạt |
| NFR-05 | Webhook có token, cổng không mở ra ngoài | UC12 | `api/incidents.py`, `Vagrantfile` | `test_webhook_can_token`; lab, mục 2 và 3 | Đạt |
| NFR-06 | Webhook idempotent; portal lỗi không mất dữ liệu đo | UC12 | `services/alert_ingest.py`, [ADR-0006](../02-thiet-ke/adr/0006-alert-recorder-song-song-portal.md) | `test_gui_lai_y_het_la_trung`, `test_repeat_interval_chi_cap_nhat`. Chưa ghi lại lần tắt portal rồi chạy kịch bản | Một phần |
| NFR-07 | Lỗi luôn tự khôi phục | UC16 | Timer trên VM, `services/fault_runner.py` | `test_go_loi_that_bai_thi_thu_lai`, `test_khoi_dong_lai_go_lan_chay_do`; `tools/check_fault_ssh.py`; lab, mục 7 | Đạt |
| NFR-08 | Mốc thời gian chính xác, cùng đồng hồ | UC17 | `fault_run_steps.vm_clock_offset_s` | `test_thoi_gian_luon_utc_co_mui_gio`, `test_csv_portal_khop_detection_time`; lab, mục 6: lệch không quá 0,05 s | Đạt |
| NFR-09 | Tổng quan tải đủ nhanh | UC02 | Nhớ kết quả 15 giây, khoảng 120 điểm mỗi chuỗi | Chưa có số đo; mục tiêu cũng chưa chốt | Chưa đo |
| NFR-10 | Tổng RAM ≤ 6,5 GB, giám sát nhẹ | – | `.env.example`: 4,5 GB | Đạt phần RAM theo cấu hình; chưa đo riêng chi phí của exporter | Một phần |
| NFR-11 | Dựng lại lab bằng một lệnh | – | `Vagrantfile`, `provision/` | Chưa ghi lần dựng trên máy sạch; xem [lưu ý về khóa SSH](../02-thiet-ke/trien-khai.md#6-thứ-tự-dựng) | Chưa đo |
| NFR-12 | Cấu hình trong git, provision lặp lại được | UC11, UC15 | `monitor/`, `provision/` | `tools/reload.py` kiểm cú pháp; chưa ghi kết quả provision lặp lại | Một phần |
| NFR-13 | Portal tự xuất metric | – | `GET /metrics`, `GET /api/health` | `test_metrics_cua_portal`; lab, mục 2 | Đạt |
| NFR-14 | Tiếng Việt, màn hình từ 1366 px | Mọi UC có giao diện | [giao-dien.md](../02-thiet-ke/giao-dien.md) | `test_loi_kiem_du_lieu_bang_tieng_viet`; phần 1366 px kiểm tay, chưa có biên bản | Một phần |
| NFR-15 | Công cụ chạy trên PowerShell và WSL | – | `tools/` | Đã dùng trên Windows; chưa ghi kết quả trên WSL | Một phần |

## 4. Từ use case tới test

Chiều ngược lại, để thấy use case nào thiếu test.

| Use case | Yêu cầu | Test backend tiêu biểu | Test giao diện |
|---|---|---|---|
| UC01 Đăng nhập, đăng xuất | FR-P01, FR-P02 | `test_dang_nhap_sai_thong_bao_chung`, `test_dang_xuat_ghi_nhat_ky` | `app.test.tsx` |
| UC02 Xem tổng quan | FR-P03 | `test_tong_quan_day_du`, `test_chuoi_tong_quan` | `app.test.tsx` |
| UC03 Xem chi tiết máy, dịch vụ | FR-P04 | `test_metric_host`, `test_metric_tra_503_khi_prometheus_chet` | `hosts.test.tsx` |
| UC04 Mở, nhúng Grafana | FR-P05, FR-P06 | `test_link_grafana_kem_bien_va_khoang_thoi_gian` | `hosts.test.tsx` |
| UC05 Danh sách, lịch sử cảnh báo | FR-P09 | `test_loc_va_sap_xep`, `test_lich_su_dot_canh_bao` | `incidents.test.tsx` |
| UC06 Xác nhận | FR-P10 | `test_quy_trinh_day_du` | `incidents.test.tsx` |
| UC07 Ghi chú | FR-P10 | `test_quy_trinh_day_du` | `incidents.test.tsx` |
| UC08 Đánh dấu báo giả | FR-P10 | `test_bao_gia_cho_phep_dong_khi_con_firing`, `test_br04_bao_gia_phai_co_ly_do` | `incidents.test.tsx` |
| UC09 Đóng sự cố | FR-P10 | `test_resolved_dong_dot_va_cho_phep_dong_su_co`, `test_br01_khong_dong_khi_con_firing_tru_bao_gia` | `incidents.test.tsx` |
| UC10 Xem runbook | FR-P11 | `test_xem_mot_runbook` | `incidents.test.tsx` |
| UC11 Xem ngưỡng | FR-P12, FR-M06 | `test_nguong_hien_hanh` | `hosts.test.tsx` |
| UC12 Nhận webhook | FR-P08 | `test_firing_tao_dot_va_su_co`, `test_resolved_khi_chua_thay_firing` | Không có giao diện |
| UC13 Quản lý máy, dịch vụ | FR-P07 | `test_tao_sua_xoa_host`, `test_tao_sua_xoa_service` | `admin.test.tsx` |
| UC14 Quản lý người dùng | FR-P16 | `test_tao_va_liet_ke_nguoi_dung` | `admin.test.tsx` |
| UC15 Quản lý runbook | FR-P11, FR-P18 | `test_nap_lai_phat_hien_them_sua_xoa_va_loi` (chỉ phần nạp lại) | Chưa có |
| UC16 Chạy kịch bản lỗi | FR-P13, FR-M08, FR-M09 | `test_chi_admin_chay_va_kiem_tra`, `test_br06_moi_vm_mot_lan_chay` | `faults.test.tsx`, `faultSafety.test.tsx`, `faultLibrary.test.tsx` |
| UC17 Xem kết quả, thời gian phát hiện | FR-P14 | `test_vong_doi_day_du_va_thoi_gian_phat_hien`, `test_bao_cao_lan_chay_do` | `faultMonitor.test.tsx`, `faultReports.test.tsx` |
| UC18 Xuất báo cáo | FR-P15 | `test_bao_cao_csv_va_markdown` | `faults.test.tsx`, `faultReports.test.tsx` |

## 5. Quy tắc nghiệp vụ

| Quy tắc | Chặn ở service | Chặn ở CSDL | Test |
|---|---|---|---|
| BR-01 Không đóng khi còn firing, trừ báo giả | `incidents.close` | `CHECK` trên `incidents` | `test_br01_khong_dong_khi_con_firing_tru_bao_gia` |
| BR-02 Lưu người và thời điểm | `incidents._log` | – | `test_quy_trinh_day_du` |
| BR-03 Kích hoạt lại sau resolved là đợt mới | `alert_ingest` | `UNIQUE (fingerprint, starts_at)` | `test_br03_dot_canh_bao_duy_nhat_theo_fingerprint_va_starts_at` |
| BR-04 Báo giả phải có lý do | Schema `FalsePositiveIn` | `CHECK` trên `incidents` | `test_br04_bao_gia_phai_co_ly_do` |
| BR-05 Chỉ admin chạy, có thời hạn | `require_admin`, `fault_catalog.plan` | – | `test_chi_admin_chay_va_kiem_tra` |
| BR-06 Một lần chạy trên mỗi máy, nghỉ 60 giây | `FaultRunner.start` | Khóa chính `fault_host_locks`, chỉ mục `ux_fault_runs_active_host` | `test_br06_moi_vm_mot_lan_chay`, `test_thoi_gian_nghi_theo_may` |
| BR-07 Báo cáo ghi rõ cấu hình đo | `fault_catalog.LAB_CONFIG` | – | `test_danh_muc_khop_cau_hinh_lab`, `test_bao_cao_csv_va_markdown` |
| BR-08 Gộp theo `(alertname, instance)` | `alert_ingest._attach` | Chỉ mục `ux_incidents_open_key` | `test_br08_kich_hoat_lai_gop_vao_su_co_dang_mo`, `test_br08_mot_su_co_chua_dong_moi_khoa` |
| BR-09 Sự cố thử nghiệm không phải báo giả | `FaultRunner._tag_incident`, `incidents.false_positive_report` | – | `test_su_co_do_kich_ban_loi_gan_nhan_thu_nghiem`, `test_ti_le_bao_gia_khong_tinh_su_co_thu_nghiem` |

## 6. Phần còn thiếu

Trong 45 yêu cầu: 34 đạt, 6 một phần, 4 chưa đo, 1 chưa làm.

| Trạng thái | Yêu cầu |
|---|---|
| Một phần | FR-M05, NFR-06, NFR-10, NFR-12, NFR-14, NFR-15 |
| Chưa đo | FR-M04, NFR-01, NFR-09, NFR-11 |
| Chưa làm | FR-P18 |

Việc cần làm để khép các dòng này:

- **FR-M05:** 8 trong 13 luật đã được chứng minh là cảnh báo gốc trong các đợt đo. `EndpointDown` có test luật, `EndpointSlow` xuất hiện
  kèm `ServiceHighLatency`. Ba luật chưa có lần kích hoạt nào được ghi trong tài liệu đo: `PostgresTooManyConnections`, `TargetDown`,
  `ThresholdConfigMissing`.
- **FR-M04:** xem dữ liệu cũ nhất còn trong Prometheus sau khi lab chạy đủ 15 ngày.
- **NFR-01:** chạy rà soát lịch sử git và lưu kết quả.
- **NFR-06:** tắt portal, chạy một kịch bản bằng `tools/fault.py`, đối chiếu `alerts.jsonl`.
- **NFR-09:** chốt mục tiêu rồi đo thời gian tải trang Tổng quan.
- **NFR-10, NFR-11, NFR-12, NFR-15:** đo chi phí exporter; dựng lab trên máy sạch và ghi thời gian; chạy provision lần hai; chạy thử
  công cụ trên WSL.
- **NFR-14:** ghi biên bản kiểm tay ở màn hình 1366 px.
- **FR-P18:** ưu tiên C, để sang hướng phát triển.
