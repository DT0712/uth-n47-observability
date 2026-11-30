# Bản đồ kiến trúc & thư mục Repo (Codebase Map)
# Dự án: uth-n47-observability (Hệ thống giám sát & Web Portal VNPT)
# Cập nhật: 2026-11-30

Tài liệu này đóng vai trò bản đồ định vị nhanh các thành phần, cấu hình và mã nguồn để tra cứu trực tiếp mà không cần quét toàn bộ repository.

---

## 1. Kiến trúc tổng quan 3 máy ảo (Vagrant Lab)

* [Vagrantfile](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/Vagrantfile): Định nghĩa 3 VM VirtualBox, cấu hình RAM/CPU và chuyển tiếp cổng (port forwarding).
* [.env.example](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/.env.example): Biến môi trường mẫu cho toàn bộ hệ thống.
* `provision/`: Các bash script cài đặt môi trường ban đầu cho VM:
  * [common.sh](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/provision/common.sh): Cấu hình mạng, user, firewall, host chung cho cả 3 VM.
  * [monitor.sh](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/provision/monitor.sh): Dựng Docker Engine, khởi chạy toàn bộ stack quan sát & Portal trên VM `monitor`.
  * [web.sh](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/provision/web.sh): Dựng Nginx + PHP-FPM / demo app trên VM `web`.
  * [db.sh](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/provision/db.sh): Dựng PostgreSQL + postgres_exporter trên VM `db`.
  * [lib.sh](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/provision/lib.sh): Thư viện hàm phụ trợ (logging, check id, download).

| VM | IP nội bộ | Cổng Forward ra Windows | Vai trò |
|---|---|---|---|
| **monitor** | `192.168.56.10` | Portal: `:18080`, Grafana: `:3000`, Prometheus: `:9090`, Alertmanager: `:9093`, SSH: `:2222` | Trung tâm giám sát & Web Portal quản trị |
| **web** | `192.168.56.20` | SSH: `:2200` | Máy chủ Web ứng dụng demo |
| **db** | `192.168.56.30` | SSH: `:2201` | Máy chủ Cơ sở dữ liệu PostgreSQL |

---

## 2. Stack Giám sát (`monitor/`)

Chạy bằng Docker Compose trên VM `monitor`:
* [monitor/docker-compose.yml](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/monitor/docker-compose.yml): Định nghĩa các container Prometheus, Alertmanager, Grafana, Blackbox, alert-recorder, portal.
* `monitor/prometheus/`:
  * `prometheus.yml`: Cấu hình scrape targets (node_exporter, blackbox, postgres_exporter, portal-api).
  * `rules/`: Các tệp luật cảnh báo Alertmanager (Node, Postgres, Web, v.v.).
* `monitor/alertmanager/`: Cấu hình nhận alert, routing và gửi webhook về `portal-api`.
* `monitor/grafana/`: Dashboards provisioning và datasources.
* `monitor/blackbox/`: Cấu hình probe HTTP/TCP kiểm tra tính sẵn sàng.
* `monitor/alert-recorder/`: Bộ ghi sự kiện alert phục vụ đo đạc thời gian phát hiện lỗi.

---

## 3. Web Portal Quản trị (`portal/`)

Ứng dụng web điều hành cho Operator & Admin:

### Frontend (`portal/frontend/`)
React + Vite + TypeScript:
* `src/pages/`: Các trang chức năng chính và component con tương ứng:
  * `overview/`: Dashboard Bento tổng quan (`TopologyMap.tsx`, `ServerTable.tsx`, `SystemHealthBanner.tsx`).
  * `incidents/`: Danh sách & xử lý sự cố / cảnh báo, dòng thời gian, runbook hỗ trợ.
  * `hosts/`: Quản lý danh sách máy chủ, dịch vụ, biểu đồ chỉ số, liên kết Grafana.
  * `faults/`: Quản lý kịch bản lỗi, chạy thử, đo lường và xuất báo cáo CSV/Markdown.
  * `runbooks/`: Hướng dẫn vận hành chuẩn (SOP) theo từng loại cảnh báo.
  * `admin/`: Quản trị máy, dịch vụ, tài khoản người dùng và nhật ký audit log.
* `src/components/`: UI components dùng chung:
  * `AppSidebar.tsx`: Sidebar điều hướng bên trái (thu gọn 68px / mở rộng 240px, lưu `localStorage`, phím tắt `S`).
  * `PageToolbar.tsx`: Thanh công cụ trên cùng (chọn khoảng thời gian, nút làm mới `R`, bộ tự động làm mới `AutoRefreshSelector`).
  * `CustomSelect.tsx`: Dropdown tùy biến đồng bộ chuẩn 34px, bo góc 8px.
  * `ShortcutsHelpModal.tsx`: Hộp thoại hướng dẫn phím tắt nhanh (`?`).
  * `Card.tsx`, `charts.tsx`, `states.tsx`, `Toast.tsx`...
* `src/hooks/`: Custom hooks:
  * `useTheme.ts`: Quản lý giao diện Sáng / Tối (Dark Mode chuẩn Vercel / Geist, phím tắt `T`).
  * `useKeyboardShortcuts.ts`: Lắng nghe phím tắt toàn cục (`R`, `T`, `S`, `Esc`, `?`).
  * `usePolling.ts`: Tự động đồng bộ dữ liệu API theo chu kỳ cấu hình.
* `src/styles/`:
  * [tokens.css](file:///D:/Trifuu/Subjects/HKDN/Project/uth-n47-observability/portal/frontend/src/styles/tokens.css): Hệ thống biến màu (Light + Dark Vercel), khoảng cách (4px grid), font Lexend / IBM Plex Mono.
  * `app.css`, `shell.css`, `data.css`, `feedback.css`, `overview.css`, `login.css`, `incidents.css`, `pages.css`: Quy tắc CSS module hóa từng vùng.
* `src/api/`: Client gọi REST API tới backend.
* `src/auth/`: Context đăng nhập, lưu token JWT và quyền người dùng (admin/operator).

### Backend (`portal/backend/`)
FastAPI + SQLAlchemy + PostgreSQL + Alembic:
* `app/api/`: Định nghĩa các route REST API (`auth`, `incidents`, `hosts`, `runbooks`, `webhook`).
* `app/schemas/`: Lớp kiểm thực Pydantic models (Request/Response schemas).
* `app/services/`: Nghiệp vụ lõi (xử lý sự cố, gọi SSH sang các VM, sync trạng thái).
* `app/db/`: Models ORM SQLAlchemy và cấu hình kết nối DB.
* `app/core/`: Bảo mật, hash mật khẩu, JWT secret, cấu hình hệ thống.
* `migrations/`: Alembic migrations cho lược đồ CSDL PostgreSQL.
* `tests/`: Bộ kiểm thử pytest cho API và nghiệp vụ backend.

---

## 4. Công cụ & Dữ liệu (`tools/`, `data/`, `results/`)

* `tools/`: Các script CLI đo đạc và vận hành:
  * `detection_time.py`: Đo thời gian từ khi lỗi xảy ra tới khi Prometheus/Alertmanager phát hiện.
  * `reload.py`: Reload cấu hình Prometheus/Alertmanager qua HTTP API.
* `data/`:
  * `data/alerts/`: Lưu vết cảnh báo thu thập được.
  * `data/events/`: Nhật ký sự kiện tạo lỗi và phục hồi.
* `results/`: Kết quả đo đạc:
  * `results/baseline/`: Kết quả đo tải nền bình thường (24h).
  * `results/detection/`: Kết quả đo thời gian phát hiện theo từng kịch bản lỗi.

---

## 5. Kịch bản lỗi & Hướng dẫn xử lý (`faults/`, `runbooks/`)

* `faults/`: Kịch bản chích lỗi có kiểm soát (dừng dịch vụ, ngắt mạng, đầy ổ cứng, treo CPU...).
* `runbooks/`: 13 kịch bản vận hành chuẩn (SOP) để xử lý tương ứng từng loại cảnh báo.

---

## 6. Tài liệu thiết kế & Báo cáo (`docs/`)

* `docs/01-phan-tich/`: Phân tích yêu cầu hệ thống và chức năng (`yeu-cau.md`).
* `docs/02-thiet-ke/`: Tài liệu kiến trúc (`kien-truc-portal.md`), thiết kế CSDL, đặc tả API OpenAPI.
* `docs/05-thu-nghiem/`: Kết quả kiểm thử trên VM (`kiem-portal-vm.md`).
* `docs/lo-trinh.md`: Tiến độ và các mốc bàn giao của đồ án.
