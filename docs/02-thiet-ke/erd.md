# Mô hình dữ liệu portal (ERD)

> GĐ4, phần 1. CSDL: PostgreSQL riêng của portal (ADR-0005); test trên Windows dùng SQLite cùng mô hình.
> Kiến trúc: [kien-truc-portal.md](kien-truc-portal.md). Mọi cột thời gian là `timestamptz` UTC, độ chính xác mili-giây (NFR-08).

```mermaid
erDiagram
  users ||--o{ incident_events : "thực hiện"
  users ||--o{ fault_runs : "yêu cầu"
  users ||--o{ audit_log : "thực hiện"
  hosts ||--o{ services : "có"
  webhook_receipts ||--o{ alert_episodes : "cập nhật"
  incidents ||--|{ alert_episodes : "gồm các đợt"
  incidents ||--o{ incident_events : "dòng thời gian"
  runbooks |o--o{ incidents : "theo alertname"
  fault_runs ||--o{ fault_run_alerts : "khớp"
  alert_episodes ||--o{ fault_run_alerts : "được khớp"
  fault_runs |o--o{ incidents : "gây ra (sự cố thử nghiệm)"
  fault_templates |o--o{ fault_runs : "chạy từ mẫu"
  fault_runs ||--|{ fault_run_steps : "gồm các bước"
  fault_run_steps |o--o{ fault_run_alerts : "khớp theo bước"
  fault_runs ||--o{ fault_host_locks : "giữ khóa máy"
  users |o--o{ fault_templates : "tạo"
  users |o--o| lab_lock : "khóa lab"
  users |o--o{ incidents : "phụ trách"
  sla_policies ||--o{ incidents : "hạn tính theo severity"
  users ||--o{ maintenance_windows : "tạo / hủy"
  hosts ||--o{ maintenance_windows : "phạm vi"
  services |o--o{ maintenance_windows : "phạm vi (tùy chọn)"

  users {
    int id PK
    string username UK
    string password_hash "bcrypt"
    string role "admin | operator"
    bool is_active
    timestamptz created_at
    timestamptz last_login_at
  }
  hosts {
    int id PK
    string name UK "monitor | web | db"
    string address "192.168.56.11"
    string prom_instance "nhãn instance của node exporter"
    string grafana_dashboard_uid
    string description
    bool enabled
  }
  services {
    int id PK
    int host_id FK
    string name "nginx | demo-app | postgresql"
    string kind "web | app | database | other"
    json prom_labels "vd. {job: nginx, service: nginx}"
    string probe_instance "nhãn instance của blackbox, có thể rỗng"
    string grafana_dashboard_uid
    bool enabled
  }
  webhook_receipts {
    int id PK
    timestamptz received_at
    string payload_sha256 UK
    string group_key
    string status "firing | resolved"
    int alert_count
    json payload "bản ghi thô"
  }
  alert_episodes {
    int id PK
    string fingerprint
    timestamptz starts_at "UK cùng fingerprint (BR-03)"
    timestamptz ends_at
    string status "firing | resolved"
    string alertname
    string instance
    string host
    string service
    string severity
    json labels
    json annotations
    timestamptz first_received_at "T1 khi firing"
    timestamptz resolved_received_at
    timestamptz last_received_at
    int incident_id FK
    int last_receipt_id FK
  }
  incidents {
    int id PK
    string alertname "khóa gộp (BR-08)"
    string instance "khóa gộp (BR-08)"
    string host
    string service
    string severity "cao nhất trong các đợt"
    string status "open | acknowledged | in_progress | closed"
    bool firing "còn đợt nào firing (dẫn xuất, lưu để lọc nhanh)"
    bool is_false_positive
    string false_positive_reason
    string conclusion
    timestamptz opened_at
    timestamptz acknowledged_at
    int acknowledged_by FK
    timestamptz in_progress_at "MỚI (BR-11)"
    int in_progress_by FK "MỚI"
    timestamptz closed_at
    int closed_by FK
    int assignee_id FK "MỚI: người phụ trách (BR-10)"
    timestamptz assigned_at "MỚI: lần giao gần nhất"
    timestamptz ack_due_at "MỚI: hạn xác nhận (BR-12)"
    timestamptz resolve_due_at "MỚI: hạn khắc phục (BR-12)"
    timestamptz resolved_at "MỚI: lúc đợt cuối hết firing (để vạch biểu đồ)"
    int fault_run_id FK "khác rỗng: sự cố thử nghiệm (BR-09)"
  }
  incident_events {
    int id PK
    int incident_id FK
    timestamptz at
    int user_id FK "rỗng nếu do hệ thống"
    string type "opened | episode_firing | episode_resolved | acknowledged | assigned | in_progress | note | false_positive | closed | fault_run"
    string content
    json data "assigned: {from_user, to_user}; closed/acknowledged hàng loạt: {bulk: true}"
  }
  sla_policies {
    string severity PK "critical | warning | info"
    int ack_minutes "hạn xác nhận"
    int resolve_minutes "hạn khắc phục (đóng)"
    int warn_percent "sắp quá hạn khi đã dùng >= % (mặc định 80)"
    timestamptz updated_at
    int updated_by FK
  }
  maintenance_windows {
    int id PK
    int host_id FK
    int service_id FK "rỗng = cả máy"
    string matchers "JSON matcher gửi Alertmanager, vd. host=web, service=nginx"
    timestamptz starts_at
    timestamptz ends_at
    string reason
    string silence_id "id silence trong Alertmanager"
    int created_by FK
    timestamptz created_at
    int cancelled_by FK
    timestamptz cancelled_at
    timestamptz reconciled_at "đã đối soát cảnh báo sau khi kết thúc (BR-15)"
  }
  runbooks {
    int id PK
    string alertname UK
    string title
    string severity
    string category
    string status "draft | reviewed"
    string body_md
    string source_path
    string source_sha256
    timestamptz loaded_at
  }
  fault_runs {
    int id PK
    string scenario "cpu | memory | disk | service-stop | latency | errors"
    string target_host
    json params
    int hold_s
    bool stop_on_alert
    string root_alert
    json expected_alerts
    string status "pending | running | recovering | completed | failed | cancelled"
    bool valid
    json invalid_reasons
    int requested_by FK
    timestamptz requested_at
    timestamptz injected_at "T0, đồng hồ monitor"
    timestamptz injected_at_vm
    float vm_clock_offset_s
    float eval_lag_s
    timestamptz recovered_at
    string stop_reason
    string error
    float first_detection_s
    float root_detection_s
    float root_resolved_s
    int linger_s "giữ thêm sau cảnh báo gốc"
    string note
    json config "scrape, for, group_wait lúc chạy (BR-07)"
    string mode "measure | explore (ADR-0010)"
    int template_id FK "SET NULL khi xóa mẫu"
    json template_snapshot "bản chụp mẫu lúc chạy"
    int max_total_s
    string abort_code "prometheus_lost | overtime | impact_high | unrelated_critical | emergency_stop"
    timestamptz abort_at "lúc sẽ hủy (đang đếm ngược) hoặc đã hủy"
    string abort_reason
    int abort_score "ngưỡng điểm tự hủy, rỗng: không hủy theo điểm"
    json impact_snapshot "số liệu ảnh hưởng chốt sau khi kết thúc (Prometheus chỉ giữ 15 ngày)"
  }
  fault_run_steps {
    int id PK
    int fault_run_id FK "CASCADE"
    int idx
    string scenario
    string host
    json params
    int start_after_s
    int hold_s
    string root_alert
    json expected_alerts
    json match_labels
    int vm_duration_s "hạn tự gỡ trên VM"
    string status "pending | running | recovering | done | failed | cancelled"
    timestamptz injected_at "T0 của bước"
    timestamptz injected_at_vm
    float vm_clock_offset_s
    timestamptz recovered_at
    string stop_reason
    string error
    float first_detection_s
    float root_detection_s
    float root_resolved_s
  }
  fault_templates {
    int id PK
    string builtin_key UK "rỗng: mẫu tự tạo"
    string name
    string description
    json tags
    json steps
    bool is_builtin
    int version
    int created_by FK
    timestamptz created_at
    timestamptz updated_at
  }
  fault_host_locks {
    string host PK
    int fault_run_id FK "CASCADE"
    timestamptz locked_at
  }
  lab_lock {
    int id PK "luôn là 1: có dòng là đang khóa"
    string reason
    int locked_by FK
    timestamptz locked_at
  }
  fault_run_alerts {
    int id PK
    int fault_run_id FK
    int alert_episode_id FK
    string role "root | expected | extra | unrelated"
    float delay_s "first_received_at - injected_at của bước khớp"
    int step_id FK
  }
  audit_log {
    int id PK
    timestamptz at
    int user_id FK
    string action "login | login_failed | login_locked | create | update | delete | acknowledge | fault_start | fault_stop ..."
    string object_type
    string object_id
    json detail
    string client_ip
  }
```

## Ràng buộc và chỉ mục

| Bảng | Ràng buộc | Nguồn |
|---|---|---|
| `alert_episodes` | `UNIQUE (fingerprint, starts_at)` | BR-03, NFR-06 |
| `incidents` | `UNIQUE (alertname, instance) WHERE status <> 'closed'`: tối đa một sự cố chưa đóng mỗi khóa | BR-08 |
| `incidents` | `CHECK (status <> 'closed' OR NOT firing OR is_false_positive)`: không đóng khi còn firing, trừ báo giả | BR-01 |
| `incidents` | `CHECK (NOT is_false_positive OR length(false_positive_reason) > 0)` | BR-04 |
| `incidents` | `fault_run_id` FK `fault_runs`, có chỉ mục: lọc và loại sự cố thử nghiệm | BR-09 |
| `fault_runs` | `UNIQUE (target_host) WHERE status IN ('pending','running','recovering')`: mỗi VM một lần chạy (theo máy của bước đầu) | BR-06 |
| `fault_host_locks` | Khóa chính `host`: hai lần chạy không thể cùng giữ một máy, kể cả lần chạy nhiều máy | BR-06 |
| `fault_run_steps` | `UNIQUE (fault_run_id, idx)` | ADR-0010 |
| `fault_templates` | `UNIQUE (builtin_key)`: nạp lại mẫu dựng sẵn không tạo trùng | UC16 |
| `webhook_receipts` | `UNIQUE (payload_sha256)`: Alertmanager gửi lại y hệt thì bỏ qua | NFR-06 |
| `services` | `UNIQUE (host_id, name)` | UC13 |
| Chỉ mục | `incidents (status, opened_at)`, `alert_episodes (host, first_received_at)`, `audit_log (at)` | lọc, phân trang, khớp kịch bản |
| `incidents` | `CHECK (status IN ('open','acknowledged','in_progress','closed'))` | BR-11 |
| `incidents` | `CHECK (status NOT IN ('acknowledged', 'in_progress') OR acknowledged_at IS NOT NULL)`: đã xác nhận / đang xử lý thì phải có mốc xác nhận (sự cố *đóng thẳng từ mở* hợp lệ, không có mốc) | BR-11, BR-12 |
| `incidents` | `CHECK (status <> 'in_progress' OR in_progress_at IS NOT NULL)` | BR-11 |
| `incidents` | `assignee_id` FK `users`, chỉ mục `(assignee_id, status)`: lọc "Sự cố của tôi" | BR-10 |
| `incidents` | Chỉ mục `(host, opened_at)`: tìm sự cố liên quan cùng máy ±10 phút | BR-13 |
| `sla_policies` | `CHECK (ack_minutes BETWEEN 1 AND 10080 AND resolve_minutes BETWEEN ack_minutes AND 43200 AND warn_percent BETWEEN 50 AND 95)`; 3 dòng mặc định: critical 5/30, warning 15/120, info 60/480 phút, 80 % | BR-12 |
| `maintenance_windows` | `CHECK (ends_at > starts_at)`; thời hạn 5 phút–7 ngày kiểm ở service; `UNIQUE (silence_id)` | BR-15 |
| `maintenance_windows` | Chỉ mục `(host_id, ends_at)`: máy có đang bảo trì không (preflight kịch bản lỗi, badge) | BR-15 |

Các kiểm tra trên **cũng** nằm ở tầng service để trả lỗi rõ (409/422); ràng buộc CSDL là lớp chặn cuối khi có tranh chấp
(hai webhook tới cùng lúc, hai admin cùng bấm chạy).

## Máy trạng thái sự cố

```mermaid
stateDiagram-v2
  [*] --> open: đợt firing đầu tiên của (alertname, instance)<br/>tính ack_due_at, resolve_due_at
  open --> acknowledged: xác nhận (UC06) hoặc nhận xử lý (UC19)
  open --> in_progress: bắt đầu xử lý (UC20)<br/>ghi luôn acknowledged_at
  acknowledged --> in_progress: bắt đầu xử lý (UC20)
  open --> closed: đóng (UC09)<br/>khi mọi đợt resolved, hoặc báo giả
  acknowledged --> closed: đóng (UC09)
  in_progress --> closed: đóng (UC09)
  closed --> [*]
  note right of open
    Đợt firing mới cùng khóa: gắn vào sự cố, giữ trạng thái (BR-08);
    severity tăng thì tính lại hai hạn SLA (BR-12)
    Ghi chú, báo giả, giao người phụ trách được ở mọi trạng thái chưa đóng
  end note
```

Trạng thái xử lý (`status`) và trạng thái Alertmanager (`firing`) độc lập (BR-01). Sự cố đã đóng không mở lại; đợt firing
sau đó tạo sự cố mới. Không có chuyển trạng thái lùi (BR-11).

## Người phụ trách và SLA (BR-10, BR-12)

- `assignee_id` đổi bằng *nhận xử lý*, *giao*, *bỏ giao*; mỗi lần đổi thêm một dòng `incident_events` loại `assigned`
  (`data`: `from_user`, `to_user`; `to_user` rỗng = bỏ giao) và một dòng `audit_log` `incident_assign`. Xác nhận hoặc bắt
  đầu xử lý khi `assignee_id` rỗng thì gán người bấm và cũng ghi dòng `assigned`.
- `ack_due_at = opened_at + ack_minutes`, `resolve_due_at = opened_at + resolve_minutes` theo `sla_policies` của `severity`
  lúc mở; đợt mới làm `severity` tăng thì tính lại cả hai. Lưu sẵn để lọc "Quá SLA" bằng SQL và để đổi chính sách không
  làm thay đổi sự cố cũ.
- Trạng thái SLA **không lưu**, tính khi đọc với đồng hồ hiện tại (`app.state.clock`), cho từng hạn:
  `met` (xong ≤ hạn), `breached` (xong > hạn, hoặc chưa xong mà quá hạn), `at_risk` (chưa xong, đã dùng ≥ `warn_percent`),
  `ok` (còn lại). "Xong" của hạn xác nhận là `acknowledged_at`, của hạn khắc phục là `closed_at`.
- `resolved_at` = `resolved_received_at` của đợt làm `firing` chuyển sang false (đợt firing mới thì xóa về rỗng); dùng để
  vẽ vạch "hết cảnh báo" và làm mốc cửa sổ biểu đồ, không dùng cho TTR.
## Lịch bảo trì (BR-15)

- Alertmanager là nơi **thực thi**; `maintenance_windows` là bản ghi của portal để biết ai tạo, vì sao, cho máy/dịch vụ
  nào (silence của Alertmanager chỉ có `createdBy` và `comment` dạng chữ). Comment gửi đi có dạng
  `[obslab-portal #id] lý do`, `createdBy` = tên đăng nhập.
- Matcher: `host="<tên máy>"`, thêm `service="<tên dịch vụ>"` nếu chọn dịch vụ (nhãn có sẵn trên mọi cảnh báo, cùng nhãn
  luật inhibit đang dùng). Không cho nhập matcher tùy ý.
- Trạng thái lịch tính khi đọc: `scheduled` (chưa tới `starts_at`), `active`, `expired`, `cancelled`; kèm trạng thái
  silence đọc từ Alertmanager (`active`/`pending`/`expired`/`missing`) để phát hiện lệch (vd. ai đó xóa silence trên giao
  diện Alertmanager).
- Đối soát: khi lịch kết thúc hoặc bị hủy mà `reconciled_at` rỗng, backend đọc `GET /api/v2/alerts` của Alertmanager; đợt
  `firing` trong portal thuộc phạm vi đó mà Alertmanager không còn cảnh báo cùng fingerprint thì đánh dấu `resolved`
  (`ends_at` = lúc đối soát, dòng thời gian ghi "hết trong lúc bảo trì"), rồi ghi `reconciled_at`.

## Vòng đời lần chạy kịch bản lỗi

```mermaid
stateDiagram-v2
  [*] --> pending: admin tạo, kiểm tra điều kiện đo
  pending --> running: SSH start thành công (ghi T0)
  pending --> failed: VM từ chối / SSH lỗi
  running --> recovering: nhận cảnh báo gốc (+ linger) / hết hold_s / xong mọi bước / admin dừng / tự hủy / dừng khẩn cấp
  recovering --> completed: SSH stop xong, chờ resolved hoặc hết thời gian chờ
  recovering --> failed: SSH stop lỗi (VM vẫn tự gỡ khi hết duration)
  running --> cancelled: backend khởi động lại và VM báo đã tự gỡ
  completed --> [*]
  failed --> [*]
  cancelled --> [*]
```

## Sự cố thử nghiệm (BR-09)

Khi webhook mang một đợt firing mới và đợt đó khớp một lần chạy đang hoạt động với vai trò `root`, `expected` hoặc `extra`
(xem `fault_run_alerts.role`; `unrelated` không tính), sự cố chứa đợt đó được gắn nhãn thử nghiệm:

- `incidents.fault_run_id` = lần chạy đầu tiên khớp (không ghi đè nếu sau đó lần chạy khác cũng rơi vào sự cố này).
- Thêm một dòng `incident_events` loại `fault_run` (người thực hiện rỗng = hệ thống), nội dung
  "Do kịch bản lỗi #N (…) gây ra lúc T0"; `data` giữ `fault_run_id`, `case`, `scenario`, `target_host`, `injected_at`, `role`,
  `episode_id`. Mỗi (sự cố, lần chạy) chỉ một dòng dù có nhiều đợt.
- **Không** đổi `status` hay `is_false_positive`: đây là phát hiện đúng, operator vẫn xử lý và đóng như sự cố thường.
- Báo cáo tỉ lệ báo giả loại sự cố thử nghiệm khỏi cả tử số và mẫu số.

Sự cố `LabTestAlert` (cảnh báo thử của `tools/check_lab.py`) cũng là thử nghiệm dù `fault_run_id` rỗng. `Incident.is_test` suy ra từ
`fault_run_id` và `alertname`, không lưu thành cột; mọi bộ lọc, KPI và thống kê dùng thuộc tính này.

Nhãn chỉ được gắn khi đợt cảnh báo tới (không quét lại sự cố cũ). Đợt tới trước T0 − 2 s không khớp nên sự cố thật có sẵn
từ trước khi chạy kịch bản không bị gắn nhầm.

Khi backend khởi động, mọi lần chạy ở `pending/running/recovering` được kiểm tra lại bằng SSH `status`: VM vẫn đang lỗi thì
gỡ (`stop`), đã tự gỡ thì đánh dấu `cancelled` và `valid=false` (NFR-07).

## Không lưu trong CSDL

- Metric, ngưỡng (`lab:threshold:*`): đọc trực tiếp từ Prometheus khi cần.
- Trạng thái SLA, TTA/TTR, sự cố liên quan, thống kê MTTA/MTTR: tính khi đọc từ các cột thời gian.
- Silence: Alertmanager giữ (volume `alertmanager-data`); portal chỉ giữ bản ghi `maintenance_windows` trỏ tới `silence_id`.
- Payload JSONL của alert-recorder: nguồn đối chứng riêng (ADR-0006).
