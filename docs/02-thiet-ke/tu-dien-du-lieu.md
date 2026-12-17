# Từ điển dữ liệu portal

CSDL `portal` (PostgreSQL 16, container `obslab-portal-db`) có **15 bảng, 169 cột**: 11 bảng của thiết kế ban đầu và 4 bảng thêm
khi nâng cấp kịch bản lỗi nhiều bước (`fault_templates`, `fault_run_steps`, `fault_host_locks`, `lab_lock`). Sơ đồ quan hệ ở
[erd.md](erd.md).

Cột, kiểu, khóa và ràng buộc dưới đây được trích từ `portal/backend/app/db/models.py` (kiểu ghi theo PostgreSQL). Test
`test_migration_khop_models_va_ha_cap_duoc` bảo đảm migration tạo ra đúng các bảng này.

## 1. Quy ước

| Quy ước | Nội dung |
|---|---|
| Thời gian | `timestamptz`, luôn lưu UTC; ứng dụng từ chối thời gian không có múi giờ |
| Giá trị liệt kê | Lưu dạng chuỗi kèm `CHECK`, không dùng kiểu `ENUM` để migration đơn giản |
| Cột `json` | Dữ liệu có cấu trúc thay đổi: nhãn, tham số, payload, bản chụp |
| Mặc định | Do ứng dụng gán khi thêm dòng. Chỉ `fault_runs.mode` có mặc định ngay trong CSDL |
| Khóa chính `id` | Số nguyên tự tăng, trừ `lab_lock` (luôn là 1) |
| Cột "Khóa" | PK: khóa chính. FK: khóa ngoại; không ghi "xóa theo" nghĩa là CSDL chặn xóa dòng đang được tham chiếu |

Tổng quan 15 bảng:

| Nhóm | Bảng |
|---|---|
| [Quản trị và danh mục](#2-quản-trị-và-danh-mục) | `users`, `hosts`, `services`, `runbooks` |
| [Cảnh báo và sự cố](#3-cảnh-báo-và-sự-cố) | `webhook_receipts`, `alert_episodes`, `incidents`, `incident_events` |
| [Kịch bản lỗi](#4-kịch-bản-lỗi) | `fault_templates`, `fault_runs`, `fault_run_steps`, `fault_run_alerts`, `fault_host_locks`, `lab_lock` |
| [Nhật ký](#5-nhật-ký) | `audit_log` |

`alert_episodes` và `incidents` không có khóa ngoại tới `hosts` hay `services`: tên máy, tên dịch vụ lấy từ nhãn cảnh báo, nên cảnh
báo của máy chưa khai báo vẫn được lưu. `fault_run_steps.host` và `fault_host_locks.host` cũng là tên máy dạng chuỗi.

## 2. Quản trị và danh mục

### 2.1. `users`

Tài khoản đăng nhập portal. Tài khoản admin đầu tiên được tạo từ biến môi trường khi bảng rỗng.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã tài khoản |
| `username` | varchar(64) | – | không | UNIQUE | Tên đăng nhập |
| `password_hash` | varchar(128) | – | không | – | Băm bcrypt (cost 12), không lưu mật khẩu gốc |
| `role` | varchar(16) | – | không | CHECK trong: `admin`, `operator` | Vai trò |
| `is_active` | boolean | – | không | mặc định `true` | `false`: tài khoản bị khóa |
| `created_at` | timestamptz | – | không | – | Lúc tạo |
| `last_login_at` | timestamptz | – | có | – | Lần đăng nhập đúng gần nhất |

### 2.2. `hosts`

Máy được giám sát, ánh xạ tới nhãn `instance` của Prometheus. Nạp sẵn 3 VM khi bảng rỗng.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã máy |
| `name` | varchar(32) | – | không | UNIQUE | Tên máy, trùng nhãn `host` |
| `address` | varchar(64) | – | có | – | Địa chỉ IP hoặc tên, chỉ để hiển thị |
| `prom_instance` | varchar(128) | – | không | – | Giá trị nhãn `instance` của Node Exporter |
| `grafana_dashboard_uid` | varchar(64) | – | có | – | UID dashboard Grafana của máy |
| `description` | text | – | có | – | Mô tả |
| `enabled` | boolean | – | không | mặc định `true` | `false`: ẩn khỏi trang tổng quan |

### 2.3. `services`

Dịch vụ chạy trên một máy, ánh xạ tới nhãn Prometheus và địa chỉ probe.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã dịch vụ |
| `host_id` | integer | FK → `hosts.id`, xóa theo: CASCADE | không | – | Máy chứa dịch vụ |
| `name` | varchar(32) | – | không | – | Tên dịch vụ |
| `kind` | varchar(16) | – | không | CHECK trong: `web`, `app`, `database`, `other` | Loại, quyết định bộ chỉ số được vẽ |
| `prom_labels` | json | – | không | mặc định `{}` | Nhãn dùng để lọc metric, vd. `{job, service}` |
| `probe_instance` | varchar(128) | – | có | – | Nhãn `instance` của probe Blackbox |
| `grafana_dashboard_uid` | varchar(64) | – | có | – | UID dashboard Grafana của dịch vụ |
| `enabled` | boolean | – | không | mặc định `true` | `false`: ẩn khỏi trang tổng quan |

Ràng buộc và chỉ mục nhiều cột:

- `UNIQUE (host_id, name)`: tên dịch vụ không trùng trên cùng máy.

### 2.4. `runbooks`

Bản sao runbook đọc từ `runbooks/*.md`, nguồn gốc vẫn là file trong git.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã runbook |
| `alertname` | varchar(128) | – | không | UNIQUE | Cảnh báo mà runbook áp dụng |
| `title` | varchar(256) | – | không | – | Tiêu đề |
| `severity` | varchar(16) | – | có | – | Mức độ ghi trong front matter |
| `category` | varchar(32) | – | có | – | Nhóm: host, service, endpoint, monitoring |
| `status` | varchar(16) | – | không | mặc định `draft` | Trạng thái biên soạn |
| `body_md` | text | – | không | – | Nội dung Markdown |
| `source_path` | varchar(256) | – | không | – | Đường dẫn file nguồn |
| `source_sha256` | varchar(64) | – | không | – | SHA-256 của file, để biết file có đổi không |
| `loaded_at` | timestamptz | – | không | – | Lúc nạp gần nhất |

## 3. Cảnh báo và sự cố

### 3.1. `webhook_receipts`

Payload thô của mỗi webhook Alertmanager, dùng để chống trùng và để tra lại.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã lần nhận |
| `received_at` | timestamptz | – | không | – | Lúc backend nhận (T1) |
| `payload_sha256` | varchar(64) | – | không | UNIQUE | SHA-256 của payload đã chuẩn hóa |
| `group_key` | text | – | có | – | Khóa nhóm của Alertmanager |
| `status` | varchar(16) | – | không | CHECK trong: `firing`, `resolved` | Trạng thái của cả nhóm |
| `alert_count` | integer | – | không | – | Số cảnh báo trong payload |
| `payload` | json | – | không | – | Payload nguyên gốc |

### 3.2. `alert_episodes`

Một đợt cảnh báo, từ lúc firing tới lúc resolved.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã đợt |
| `fingerprint` | varchar(64) | – | không | – | Định danh cảnh báo do Alertmanager tính từ bộ nhãn |
| `starts_at` | timestamptz | – | không | – | Lúc Prometheus bắt đầu bắn cảnh báo |
| `ends_at` | timestamptz | – | có | – | Lúc kết thúc theo Alertmanager |
| `status` | varchar(16) | – | không | CHECK trong: `firing`, `resolved` | Trạng thái của đợt |
| `alertname` | varchar(128) | – | không | – | Tên cảnh báo |
| `instance` | varchar(256) | – | không | mặc định `""` | Đối tượng bị cảnh báo |
| `host` | varchar(64) | – | có | – | Máy, lấy từ nhãn |
| `service` | varchar(64) | – | có | – | Dịch vụ, lấy từ nhãn |
| `severity` | varchar(16) | – | không | mặc định `warning` | Mức độ, lấy từ nhãn |
| `labels` | json | – | không | mặc định `{}` | Toàn bộ nhãn |
| `annotations` | json | – | không | mặc định `{}` | Toàn bộ chú thích, gồm `summary` |
| `first_received_at` | timestamptz | – | không | – | Lần đầu nhận đợt này, dùng làm T1 khi tính thời gian phát hiện |
| `resolved_received_at` | timestamptz | – | có | – | Lúc nhận resolved |
| `last_received_at` | timestamptz | – | không | – | Lần nhận gần nhất, kể cả khi Alertmanager gửi nhắc lại |
| `incident_id` | integer | FK → `incidents.id` | có | – | Sự cố chứa đợt này |
| `last_receipt_id` | integer | FK → `webhook_receipts.id` | có | – | Webhook gần nhất nói về đợt này |

Ràng buộc và chỉ mục nhiều cột:

- `UNIQUE (fingerprint, starts_at)`: định danh một đợt cảnh báo (BR-03).
- `INDEX ix_alert_episodes_host_received (host, first_received_at)`: phục vụ lọc và sắp xếp.

### 3.3. `incidents`

Hồ sơ xử lý sự cố, gộp các đợt cùng `(alertname, instance)` trong lúc chưa đóng (BR-08).

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã sự cố |
| `alertname` | varchar(128) | – | không | – | Tên cảnh báo, nửa đầu của khóa gộp |
| `instance` | varchar(256) | – | không | mặc định `""` | Đối tượng, nửa sau của khóa gộp |
| `host` | varchar(64) | – | có | – | Máy |
| `service` | varchar(64) | – | có | – | Dịch vụ |
| `severity` | varchar(16) | – | không | CHECK trong: `critical`, `warning`, `info` | Mức cao nhất trong các đợt |
| `status` | varchar(16) | – | không | CHECK trong: `open`, `acknowledged`, `closed`; mặc định `open` | Trạng thái xử lý của người vận hành |
| `firing` | boolean | – | không | mặc định `true` | Còn ít nhất một đợt đang firing |
| `is_false_positive` | boolean | – | không | mặc định `false` | Đã đánh dấu báo giả |
| `false_positive_reason` | text | – | có | – | Lý do báo giả |
| `conclusion` | text | – | có | – | Kết luận khi đóng |
| `opened_at` | timestamptz | – | không | – | Lúc mở |
| `acknowledged_at` | timestamptz | – | có | – | Lúc xác nhận |
| `acknowledged_by` | integer | FK → `users.id` | có | – | Người xác nhận |
| `closed_at` | timestamptz | – | có | – | Lúc đóng |
| `closed_by` | integer | FK → `users.id` | có | – | Người đóng |
| `fault_run_id` | integer | FK → `fault_runs.id` | có | có chỉ mục | Lần chạy kịch bản lỗi đầu tiên gây ra sự cố; khác rỗng là sự cố thử nghiệm |

Ràng buộc và chỉ mục nhiều cột:

- `CHECK (is_false_positive = false OR length(false_positive_reason) > 0)`: BR-04, báo giả phải có lý do.
- `CHECK (status <> 'closed' OR firing = false OR is_false_positive = true)`: BR-01, không đóng khi còn firing, trừ báo giả.
- `INDEX ix_incidents_status_opened (status, opened_at)`: phục vụ lọc và sắp xếp.
- `UNIQUE INDEX ux_incidents_open_key (alertname, instance) WHERE status <> 'closed'`: BR-08, mỗi khóa tối đa một sự cố chưa đóng.

### 3.4. `incident_events`

Dòng thời gian của sự cố, gồm thao tác của người và sự kiện do hệ thống ghi.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã sự kiện |
| `incident_id` | integer | FK → `incidents.id`, xóa theo: CASCADE | không | có chỉ mục | Sự cố |
| `at` | timestamptz | – | không | – | Thời điểm |
| `user_id` | integer | FK → `users.id` | có | – | Người thực hiện; rỗng là hệ thống |
| `type` | varchar(32) | – | không | CHECK trong: `opened`, `episode_firing`, `episode_resolved`, `acknowledged`, `note`, `false_positive`, `closed`, `fault_run` | Loại sự kiện |
| `content` | text | – | có | – | Nội dung ghi chú, lý do hoặc kết luận |
| `data` | json | – | có | – | Dữ liệu kèm theo, vd. `episode_id`, `fault_run_id` |

## 4. Kịch bản lỗi

### 4.1. `fault_templates`

Mẫu kịch bản lỗi nhiều bước, dựng sẵn hoặc do admin tạo. *(Bảng của kịch bản nhiều bước)*

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã mẫu |
| `builtin_key` | varchar(32) | – | có | UNIQUE | Khóa của mẫu dựng sẵn; rỗng với mẫu tự tạo |
| `name` | varchar(128) | – | không | – | Tên mẫu |
| `description` | text | – | có | – | Mô tả |
| `tags` | json | – | không | mặc định `[]` | Danh sách thẻ |
| `steps` | json | – | không | mặc định `[]` | Danh sách bước: lỗi, máy, tham số, giây bắt đầu, thời gian giữ |
| `is_builtin` | boolean | – | không | mặc định `false` | Mẫu dựng sẵn, không sửa hay xóa được |
| `version` | integer | – | không | mặc định `1` | Phiên bản của mẫu |
| `created_by` | integer | FK → `users.id` | có | – | Người tạo |
| `created_at` | timestamptz | – | không | – | Lúc tạo |
| `updated_at` | timestamptz | – | không | – | Lúc sửa gần nhất |

### 4.2. `fault_runs`

Một lần chạy kịch bản lỗi. Các cột mô tả lỗi (`scenario`, `target_host`, `params`...) là của bước đầu tiên.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã lần chạy |
| `scenario` | varchar(32) | – | không | CHECK trong: `cpu`, `memory`, `disk`, `service-stop`, `latency`, `errors` | Lỗi cơ bản của bước đầu |
| `target_host` | varchar(64) | – | không | – | Máy của bước đầu |
| `params` | json | – | không | mặc định `{}` | Tham số của bước đầu |
| `hold_s` | integer | – | không | – | Thời gian giữ lỗi; với `explore` là tổng thời gian các bước |
| `stop_on_alert` | boolean | – | không | mặc định `true` | Gỡ lỗi sớm khi đã nhận cảnh báo gốc |
| `linger_s` | integer | – | không | mặc định `30` | Chờ thêm sau cảnh báo gốc rồi mới gỡ |
| `root_alert` | varchar(128) | – | không | – | Cảnh báo gốc mong đợi |
| `expected_alerts` | json | – | không | mặc định `[]` | Mọi cảnh báo mong đợi, gồm cả cảnh báo gốc |
| `status` | varchar(16) | – | không | CHECK trong: `pending`, `running`, `recovering`, `completed`, `failed`, `cancelled`; mặc định `pending` | Trạng thái lần chạy |
| `valid` | boolean | – | không | mặc định `true` | Kết quả đo dùng được cho thống kê |
| `invalid_reasons` | json | – | không | mặc định `[]` | Các lý do không hợp lệ |
| `note` | text | – | có | – | Ghi chú của admin |
| `requested_by` | integer | FK → `users.id` | không | – | Admin yêu cầu chạy |
| `requested_at` | timestamptz | – | không | – | Lúc yêu cầu |
| `injected_at` | timestamptz | – | có | – | T0 theo đồng hồ monitor |
| `injected_at_vm` | timestamptz | – | có | – | T0 theo đồng hồ VM, trước khi hiệu chỉnh |
| `vm_clock_offset_s` | float | – | có | – | Đồng hồ VM trừ đồng hồ monitor (giây) |
| `eval_lag_s` | float | – | có | – | Độ trễ đánh giá luật của Prometheus lúc chạy |
| `recovered_at` | timestamptz | – | có | – | Lúc gỡ lỗi xong |
| `stop_reason` | varchar(64) | – | có | – | Lý do gỡ: `root_alert_received`, `hold_expired`, `not_detected`, `admin_stopped`, mã tự hủy... |
| `error` | text | – | có | – | Thông báo lỗi khi gọi VM |
| `first_detection_s` | float | – | có | – | Giây từ T0 tới cảnh báo mong đợi đầu tiên |
| `root_detection_s` | float | – | có | – | Giây từ T0 tới cảnh báo gốc |
| `root_resolved_s` | float | – | có | – | Giây từ lúc gỡ lỗi tới resolved của cảnh báo gốc |
| `config` | json | – | có | – | Cấu hình đo lúc chạy: scrape, evaluation, `for`, `group_wait` (BR-07) |
| `mode` | varchar(16) | – | không | CHECK trong: `measure`, `explore`; mặc định `measure` | Chế độ đo hoặc khám phá |
| `template_id` | integer | FK → `fault_templates.id`, xóa theo: SET NULL | có | – | Mẫu đã dùng |
| `template_snapshot` | json | – | có | – | Bản chụp mẫu lúc chạy, còn lại khi mẫu bị sửa hoặc xóa |
| `abort_reason` | text | – | có | – | Lý do hủy bằng lời |
| `max_total_s` | integer | – | có | – | Tổng thời gian dự kiến của các bước |
| `abort_code` | varchar(32) | – | có | – | Mã điều kiện tự hủy |
| `abort_at` | timestamptz | – | có | – | Lúc sẽ hủy (đang đếm ngược) hoặc đã hủy |
| `abort_score` | integer | – | có | – | Ngưỡng điểm ảnh hưởng để tự hủy, chỉ với `explore`; rỗng là tắt |
| `impact_snapshot` | json | – | có | – | Số liệu ảnh hưởng chốt sau khi kết thúc, vì Prometheus chỉ giữ 15 ngày |

Ràng buộc và chỉ mục nhiều cột:

- `UNIQUE INDEX ux_fault_runs_active_host (target_host) WHERE status IN ('pending', 'running', 'recovering')`: BR-06, mỗi máy tối đa một lần chạy đang hoạt động.

### 4.3. `fault_run_steps`

Một bước của lần chạy: gây một lỗi cơ bản trên một máy. *(Bảng của kịch bản nhiều bước)*

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã bước |
| `fault_run_id` | integer | FK → `fault_runs.id`, xóa theo: CASCADE | không | có chỉ mục | Lần chạy |
| `idx` | integer | – | không | – | Thứ tự bước, từ 0 |
| `scenario` | varchar(32) | – | không | CHECK trong: `cpu`, `memory`, `disk`, `service-stop`, `latency`, `errors` | Lỗi cơ bản |
| `host` | varchar(64) | – | không | – | Máy bị gây lỗi |
| `params` | json | – | không | mặc định `{}` | Tham số của lỗi |
| `start_after_s` | integer | – | không | mặc định `0` | Bắt đầu sau bao nhiêu giây từ lúc yêu cầu chạy |
| `hold_s` | integer | – | không | – | Thời gian giữ lỗi |
| `root_alert` | varchar(128) | – | không | – | Cảnh báo gốc của bước |
| `expected_alerts` | json | – | không | mặc định `[]` | Cảnh báo mong đợi của bước |
| `match_labels` | json | – | không | mặc định `{}` | Nhãn phải khớp để tính là cảnh báo của bước |
| `vm_duration_s` | integer | – | không | – | Thời hạn VM tự gỡ lỗi (= `hold_s` + 60, tối đa 900) |
| `status` | varchar(16) | – | không | CHECK trong: `pending`, `running`, `recovering`, `done`, `failed`, `cancelled`; mặc định `pending` | Trạng thái bước |
| `vm_clock_offset_s` | float | – | có | – | Độ lệch đồng hồ VM lúc chạy |
| `injected_at` | timestamptz | – | có | – | T0 của bước theo đồng hồ monitor |
| `injected_at_vm` | timestamptz | – | có | – | T0 của bước theo đồng hồ VM |
| `recovered_at` | timestamptz | – | có | – | Lúc gỡ lỗi của bước |
| `stop_reason` | varchar(64) | – | có | – | Lý do gỡ |
| `error` | text | – | có | – | Thông báo lỗi |
| `first_detection_s` | float | – | có | – | Giây từ T0 của bước tới cảnh báo mong đợi đầu tiên |
| `root_detection_s` | float | – | có | – | Giây từ T0 của bước tới cảnh báo gốc |
| `root_resolved_s` | float | – | có | – | Giây từ lúc gỡ tới resolved của cảnh báo gốc |

Ràng buộc và chỉ mục nhiều cột:

- `UNIQUE (fault_run_id, idx)`: mỗi thứ tự bước chỉ một lần.

### 4.4. `fault_run_alerts`

Cảnh báo đã khớp với lần chạy, kèm vai trò và độ trễ.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã dòng khớp |
| `fault_run_id` | integer | FK → `fault_runs.id`, xóa theo: CASCADE | không | – | Lần chạy |
| `alert_episode_id` | integer | FK → `alert_episodes.id` | không | – | Đợt cảnh báo |
| `role` | varchar(16) | – | không | CHECK trong: `root`, `expected`, `extra`, `unrelated` | Vai trò của cảnh báo trong lần chạy |
| `delay_s` | float | – | không | – | Giây từ T0 của bước khớp tới lúc nhận; `unrelated` tính từ bước đầu tiên |
| `step_id` | integer | FK → `fault_run_steps.id`, xóa theo: SET NULL | có | – | Bước khớp; rỗng nếu `unrelated` |

Ràng buộc và chỉ mục nhiều cột:

- `UNIQUE (fault_run_id, alert_episode_id)`: một đợt chỉ khớp một lần với mỗi lần chạy.

### 4.5. `fault_host_locks`

Máy đang bị một lần chạy giữ (BR-06). Không có dòng nghĩa là máy rảnh. *(Bảng của kịch bản nhiều bước)*

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `host` | varchar(64) | PK | không | – | Tên máy bị khóa |
| `fault_run_id` | integer | FK → `fault_runs.id`, xóa theo: CASCADE | không | – | Lần chạy giữ khóa |
| `locked_at` | timestamptz | – | không | – | Lúc khóa |

### 4.6. `lab_lock`

Khóa toàn lab, dùng khi đo baseline. Có dòng `id = 1` thì mọi lần chạy mới bị từ chối. *(Bảng của kịch bản nhiều bước)*

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Luôn bằng 1 |
| `reason` | text | – | không | – | Lý do khóa |
| `locked_by` | integer | FK → `users.id` | có | – | Admin khóa |
| `locked_at` | timestamptz | – | không | – | Lúc khóa |

## 5. Nhật ký

### 5.1. `audit_log`

Nhật ký thao tác: đăng nhập, thay đổi dữ liệu, chạy và dừng kịch bản lỗi.

| Cột | Kiểu | Khóa | Rỗng | Ràng buộc, mặc định | Ý nghĩa |
|---|---|---|---|---|---|
| `id` | integer | PK | không | – | Mã dòng |
| `at` | timestamptz | – | không | có chỉ mục | Thời điểm |
| `user_id` | integer | FK → `users.id` | có | – | Người thực hiện; rỗng là hệ thống hoặc không xác định |
| `action` | varchar(32) | – | không | – | Thao tác, vd. `login_failed`, `fault_start` |
| `object_type` | varchar(32) | – | có | – | Loại đối tượng |
| `object_id` | varchar(64) | – | có | – | Mã đối tượng |
| `detail` | json | – | có | – | Chi tiết, không chứa mật khẩu |
| `client_ip` | varchar(64) | – | có | – | IP của client |
