# Yêu cầu chức năng và phi chức năng

> Trạng thái: **bản nháp GĐ0**. Mỗi yêu cầu có mã để truy vết tới thiết kế (GĐ4), mã nguồn và ca kiểm thử (GĐ8).
> Ưu tiên theo MoSCoW (M/S/C). Các con số mục tiêu đánh dấu ⏳ sẽ được **đo rồi mới chốt**, không đặt tuỳ ý.

## 1. Yêu cầu chức năng

### 1.1 Hạ tầng giám sát (lõi — GĐ1–3)

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| FR-M01 | Thu thập CPU, RAM, disk, network, uptime của cả 3 VM (Node Exporter) | M |
| FR-M02 | Thu thập metric Nginx (nginx-exporter) và PostgreSQL (postgres-exporter) | M |
| FR-M03 | Kiểm tra endpoint HTTP/TCP từ góc nhìn bên ngoài (Blackbox) | M |
| FR-M04 | Lưu lịch sử metric tối thiểu theo `PROM_RETENTION` (mặc định 15 ngày) | M |
| FR-M05 | Luật cảnh báo: CPU cao, RAM cao, disk gần đầy, service down, endpoint lỗi/chậm, Nginx/PostgreSQL down | M |
| FR-M06 | Ngưỡng tách riêng, có trạng thái provisional/baselined, đổi không cần sửa luật (ADR-0004) | M |
| FR-M07 | Dashboard Grafana: tổng quan, theo host, theo service, Nginx, PostgreSQL — provisioning từ file trong git | M |
| FR-M08 | Kịch bản lỗi trên VM: CPU cao, disk đầy giả lập, dừng service; có thời hạn tự khôi phục | M |
| FR-M09 | Kịch bản bổ sung: endpoint chậm/lỗi, RAM cao | S |
| FR-M10 | Đo baseline N phút và xuất thống kê + giá trị ứng viên ngưỡng | M |
| FR-M11 | Tính thời gian phát hiện từ log alert-recorder, xuất CSV/Markdown (độc lập với portal) | M |
| FR-M12 | Script kiểm tra nhanh toàn bộ lab (target UP, Grafana có dữ liệu) | S |

### 1.2 Web portal (GĐ5–7) — truy vết tới [use case](use-case.md)

| Mã | Yêu cầu | UC | Ưu tiên |
|---|---|---|---|
| FR-P01 | Đăng nhập bằng tài khoản/mật khẩu; phiên dùng JWT có hạn | UC01 | M |
| FR-P02 | Hai vai trò admin/operator; kiểm tra quyền ở **backend** cho mọi API | UC01, UC14 | M |
| FR-P03 | Trang tổng quan: danh sách host/service, UP/DOWN, CPU/RAM/disk/network hiện tại, số cảnh báo đang mở | UC02 | M |
| FR-P04 | Trang chi tiết: biểu đồ lịch sử với khoảng thời gian chọn được (15m, 1h, 6h, 24h, 7d, tuỳ chọn) | UC03 | M |
| FR-P05 | Nút mở dashboard Grafana tương ứng (kèm biến + khoảng thời gian) | UC04 | M |
| FR-P06 | Nhúng panel Grafana trong trang chi tiết | UC04 | S |
| FR-P07 | CRUD host/service được giám sát (tên, loại, ánh xạ nhãn Prometheus, link dashboard) | UC13 | M |
| FR-P08 | Endpoint nhận webhook Alertmanager, lưu bản ghi thô + cập nhật cảnh báo theo fingerprint, idempotent; gắn đợt vào sự cố đang mở cùng (alertname, instance) hoặc tạo sự cố mới (BR-08) | UC12 | M |
| FR-P09 | Danh sách cảnh báo/sự cố có lọc và phân trang; lịch sử đầy đủ | UC05 | M |
| FR-P10 | Xác nhận, ghi chú, đánh dấu báo giả (bắt buộc lý do), đóng sự cố; lưu người và thời điểm | UC06–09 | M |
| FR-P11 | Runbook gắn theo `alertname`, nạp từ `runbooks/*.md`, hiển thị ngay trong màn hình cảnh báo | UC10 | M |
| FR-P12 | Hiển thị ngưỡng hiện hành và trạng thái (đọc từ Prometheus) | UC11 | S |
| FR-P13 | Admin chạy kịch bản lỗi một bước hoặc nhiều bước (chọn lỗi, VM, tham số trong giới hạn), lưu thành mẫu; hai chế độ `measure`/`explore` (ADR-0010); ghi thời điểm gây lỗi/khôi phục; theo dõi trực tiếp, tự hủy và dừng khẩn cấp (ADR-0011) | UC16 | M |
| FR-P14 | Tự khớp cảnh báo về với từng bước của lần chạy và tính thời gian phát hiện; điểm ảnh hưởng người dùng; thống kê theo trường hợp (chỉ lần `measure` hợp lệ), so sánh hai lần chạy | UC17 | M |
| FR-P15 | Xuất kết quả các lần chạy theo bộ lọc (CSV, Markdown); báo cáo từng lần chạy kèm khuyến nghị sinh theo luật | UC18 | S |
| FR-P16 | Quản lý người dùng (tạo, khoá, đổi vai trò) | UC14 | S |
| FR-P17 | Nhật ký thao tác (audit log) cho các hành động thay đổi dữ liệu và chạy kịch bản | — | S |
| FR-P18 | Sửa runbook trên giao diện | UC15 | C |

### 1.3 Nâng cấp xử lý sự cố (sau GĐ7)

| Mã | Yêu cầu | UC | Ưu tiên |
|---|---|---|---|
| FR-P19 | Người phụ trách sự cố: nút "Nhận xử lý", giao cho người khác, bỏ giao; lọc "Sự cố của tôi" và "Chưa có người phụ trách"; ghi dòng thời gian và audit (BR-10) | UC19 | S |
| FR-P20 | Trạng thái "Đang xử lý" giữa Đã xác nhận và Đã đóng (BR-11) | UC20 | S |
| FR-P21 | TTA, TTR từng sự cố; hạn xác nhận và hạn khắc phục theo chính sách SLA của mức độ; badge "Sắp quá hạn"/"Quá SLA" ở danh sách, chi tiết và chế độ Trình chiếu; lọc theo trạng thái SLA (BR-12) | UC21 | S |
| FR-P22 | Admin xem và sửa chính sách SLA theo mức độ (thời hạn xác nhận, khắc phục, % sắp quá hạn) | UC27 | C |
| FR-P23 | Sự cố liên quan cùng máy ±10 phút trong chi tiết sự cố, chỉ hiển thị (BR-13) | UC22 | S |
| FR-P24 | Biểu đồ nhỏ chỉ số liên quan tới cảnh báo quanh thời điểm sự cố (15 phút trước lúc mở tới 15 phút sau khi hết), có vạch lúc mở, lúc hết cảnh báo và đường ngưỡng | UC22 | S |
| FR-P25 | Xác nhận, giao, đánh dấu báo giả và đóng nhiều sự cố một lần, kết quả từng sự cố (BR-14) | UC23 | S |
| FR-P26 | Xuất danh sách sự cố theo bộ lọc hiện tại ra CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt) | UC24 | S |
| FR-P27 | Lịch bảo trì: admin tạo/xem/hủy silence của Alertmanager theo máy hoặc dịch vụ, có thời hạn, lý do, người tạo; audit; đối soát khi hết hạn; kiểm điều kiện đo của kịch bản lỗi (BR-15) | UC25 | S |
| FR-P28 | Trang thống kê sự cố: MTTA/MTTR trung bình theo tuần, theo máy, theo loại cảnh báo; top cảnh báo nhiều nhất; tỉ lệ báo giả; tỉ lệ đạt SLA; không tính sự cố thử nghiệm; xuất CSV | UC26 | S |
| FR-P29 | Tự đối chiếu đợt cảnh báo đang kích hoạt với Alertmanager và Prometheus, để sự cố không kẹt khi lab tắt trước lúc gửi tin hết (BR-16) | UC05 | S |

## 2. Yêu cầu phi chức năng

| Mã | Nhóm | Yêu cầu | Cách kiểm chứng |
|---|---|---|---|
| NFR-01 | Bảo mật | Không có credential thật trong repo; chỉ `.env.example`; `.env`, `.lab-keys/` bị gitignore | Rà soát repo, `git log -p` |
| NFR-02 | Bảo mật | Mật khẩu băm bằng thuật toán chậm (bcrypt/argon2); JWT có hạn (`PORTAL_JWT_EXPIRE_MINUTES`) | Kiểm thử đơn vị, xem CSDL |
| NFR-03 | Bảo mật | Phân quyền kiểm tra ở backend; operator gọi API admin nhận 403 | Kiểm thử API |
| NFR-04 | Bảo mật | SSH gây lỗi bị giới hạn theo ADR-0007; portal không thể chạy lệnh tuỳ ý trên VM | Thử gửi lệnh ngoài danh sách → bị từ chối |
| NFR-05 | Bảo mật | Webhook xác thực bằng token chia sẻ; cổng dịch vụ chỉ bind host-only/127.0.0.1 | Gọi webhook không token → 401 |
| NFR-06 | Tin cậy | Nhận webhook idempotent (gửi lặp không tạo bản ghi trùng); portal lỗi không làm mất dữ liệu đo (ADR-0006) | Gửi lặp payload; tắt portal rồi chạy kịch bản |
| NFR-07 | Tin cậy | Kịch bản lỗi luôn tự khôi phục khi hết hạn, kể cả khi mất kết nối portal | Ngắt mạng giữa chừng, kiểm tra VM |
| NFR-08 | Độ chính xác | Mốc thời gian lưu tới mili-giây, cùng nguồn đồng hồ cho T0 và T1; đồng bộ giờ bằng chrony | Đối chiếu portal với CLI ⏳ (sai lệch chấp nhận chốt ở GĐ7) |
| NFR-09 | Hiệu năng | Trang tổng quan tải trong thời gian chấp nhận được với 3 VM ⏳ | Đo ở GĐ8 |
| NFR-10 | Tài nguyên | Tổng RAM cấp cho 3 VM ≤ 6.5 GB trên máy 16 GB; giám sát không làm quá tải VM được giám sát ⏳ | Đo overhead exporter ở GĐ3 |
| NFR-11 | Tái lập | `vagrant destroy -f && vagrant up` dựng lại toàn bộ lab không cần thao tác tay (trừ tạo `.env`) | Chạy thử trên máy sạch; ghi thời gian dựng ⏳ |
| NFR-12 | Bảo trì | Cấu hình (luật, ngưỡng, dashboard, provisioning) là file trong git; script provisioning idempotent | `vagrant provision` lặp lại không lỗi |
| NFR-13 | Quan sát được | Portal backend tự xuất `/metrics` và được Prometheus giám sát | Target `portal` UP |
| NFR-14 | Khả dụng | Giao diện tiếng Việt, dùng được trên màn hình laptop ≥ 1366 px | Kiểm thử thủ công |
| NFR-15 | Tương thích | Script phía host chạy được trên Windows PowerShell và WSL; Python ≥ 3.10 | Chạy thử cả hai |

## 3. Ràng buộc

- Máy host Windows 16 GB RAM; **Vagrant 2.4.9 + VirtualBox 7.2.22** (phiên bản nhóm đã cài và kiểm thử); Ubuntu 24.04 trên VM.
- Công nghệ: Prometheus, Alertmanager, Grafana, Node Exporter, Blackbox, nginx-exporter, postgres-exporter;
  portal FastAPI + PostgreSQL + React (Vite).
- Không kết nối hệ thống thật; không dữ liệu nhạy cảm.
- Ngưỡng cảnh báo và các mục tiêu ⏳ chỉ chốt sau khi đo.
