# Sơ đồ lớp mức miền của backend

Các lớp nghiệp vụ và quan hệ giữa chúng trong `portal/backend/app/`. Sơ đồ chỉ giữ thuộc tính và thao tác có ý nghĩa nghiệp vụ; đủ cột
xem ở [từ điển dữ liệu](tu-dien-du-lieu.md).

Cách đọc: lớp thực thể (mục 1, 2) là model SQLAlchemy và **không chứa hành vi**. Nghiệp vụ nằm ở tầng dịch vụ (mục 3). Trong đó
`FaultRunner`, `LoginGuard`, các client là lớp thật; phần ghi `«module»` là mô-đun gồm các hàm, vẽ như lớp để thấy trách nhiệm.

## 1. Miền giám sát và sự cố

```mermaid
classDiagram
  direction LR
  class User {
    +str username
    +str password_hash
    +Role role
    +bool is_active
  }
  class Host {
    +str name
    +str prom_instance
    +bool enabled
  }
  class Service {
    +str name
    +ServiceKind kind
    +dict prom_labels
    +str probe_instance
  }
  class WebhookReceipt {
    +datetime received_at
    +str payload_sha256
    +json payload
  }
  class AlertEpisode {
    +str fingerprint
    +datetime starts_at
    +AlertStatus status
    +str alertname
    +str instance
    +datetime first_received_at
    +datetime resolved_received_at
  }
  class Incident {
    +str alertname
    +str instance
    +Severity severity
    +IncidentStatus status
    +bool firing
    +bool is_false_positive
    +str conclusion
  }
  class IncidentEvent {
    +datetime at
    +EventType type
    +str content
  }
  class Runbook {
    +str alertname
    +str title
    +str body_md
  }
  class AuditLog {
    +datetime at
    +str action
    +json detail
  }
  class IncidentStatus {
    <<enumeration>>
    open
    acknowledged
    closed
  }
  class Role {
    <<enumeration>>
    admin
    operator
  }

  Host "1" *-- "0..*" Service : chứa
  Incident "0..1" o-- "0..*" AlertEpisode : gộp theo alertname và instance
  Incident "1" *-- "1..*" IncidentEvent : dòng thời gian
  WebhookReceipt "0..1" <-- "0..*" AlertEpisode : lần nhận gần nhất
  Incident "0..*" ..> "0..1" Runbook : tra theo alertname
  Incident "0..*" --> "0..2" User : người xác nhận, người đóng
  IncidentEvent "0..*" --> "0..1" User : người thực hiện
  AuditLog "0..*" --> "0..1" User : người thực hiện
  Incident --> IncidentStatus
  User --> Role
```

Đường nét đứt tới `Runbook` là tra cứu theo tên, không có khóa ngoại. Tương tự, `Incident` và `AlertEpisode` giữ tên máy, tên dịch
vụ dạng chuỗi lấy từ nhãn cảnh báo chứ không tham chiếu `Host`, `Service`.

Các khối `«enumeration»` là tập giá trị cho phép. Trong code chúng là cột chuỗi kèm ràng buộc `CHECK`, không phải lớp riêng.

## 2. Miền kịch bản lỗi

```mermaid
classDiagram
  direction LR
  class FaultTemplate {
    +str name
    +list steps
    +bool is_builtin
    +int version
  }
  class FaultRun {
    +FaultRunMode mode
    +FaultRunStatus status
    +bool valid
    +list invalid_reasons
    +datetime injected_at
    +float root_detection_s
    +str abort_code
    +json impact_snapshot
  }
  class FaultRunStep {
    +int idx
    +Scenario scenario
    +str host
    +dict params
    +int start_after_s
    +int hold_s
    +str root_alert
    +datetime injected_at
    +float root_detection_s
  }
  class FaultRunAlert {
    +MatchRole role
    +float delay_s
  }
  class FaultHostLock {
    +str host
    +datetime locked_at
  }
  class LabLock {
    +str reason
    +datetime locked_at
  }
  class AlertEpisode {
    +str alertname
    +datetime first_received_at
  }
  class Incident {
    +int fault_run_id
  }
  class User {
    +str username
  }
  class FaultRunMode {
    <<enumeration>>
    measure
    explore
  }
  class MatchRole {
    <<enumeration>>
    root
    expected
    extra
    unrelated
  }

  FaultTemplate "0..1" <-- "0..*" FaultRun : chạy từ mẫu, giữ bản chụp
  FaultRun "1" *-- "1..8" FaultRunStep : gồm các bước
  FaultRun "1" *-- "0..*" FaultRunAlert : cảnh báo đã khớp
  FaultRunStep "0..1" <-- "0..*" FaultRunAlert : bước khớp
  FaultRunAlert "0..*" --> "1" AlertEpisode
  FaultRun "1" <-- "0..2" FaultHostLock : giữ khóa máy
  FaultRun "0..1" <-- "0..*" Incident : sự cố thử nghiệm, BR-09
  FaultRun "0..*" --> "1" User : admin yêu cầu
  FaultTemplate "0..*" --> "0..1" User : người tạo
  LabLock "0..1" --> "0..1" User : admin khóa
  FaultRun --> FaultRunMode
  FaultRunAlert --> MatchRole
```

`FaultHostLock` tối đa 2 dòng vì kịch bản lỗi chỉ chạy trên hai máy `web` và `db`.

## 3. Tầng dịch vụ

```mermaid
classDiagram
  direction TB
  class alert_ingest {
    <<module>>
    +ingest(db, payload, clock, hooks) IngestResult
  }
  class incidents {
    <<module>>
    +acknowledge()
    +add_note()
    +mark_false_positive()
    +close()
    +can_close(incident) bool
    +false_positive_report()
  }
  class monitoring {
    <<module>>
    +overview()
    +overview_series()
    +host_metrics()
    +service_metrics()
    +thresholds()
  }
  class fault_catalog {
    <<module>>
    +plan(scenario, host, params, hold_s) Plan
    +plan_steps(steps, mode, max_hold_s) StepPlan[]
  }
  class fault_impact {
    <<module>>
    +impact()
    +snapshot()
    +timeline()
  }
  class run_report {
    <<module>>
    +build()
    +recommend()
    +to_markdown()
  }
  class audit {
    <<module>>
    +record()
    +record_system()
  }
  class FaultRunner {
    -Lock _lock
    +preflight(db, host) dict
    +start(db, user, steps, mode) FaultRun
    +stop(db, run_id) FaultRun
    +emergency_stop(db) dict
    +release_by_hand(db, host, reason)
    +on_firing(db, episode)
    +tick()
    +recover_on_startup()
  }
  class LoginGuard {
    +int max_failures
    +retry_after(key, now) int
    +failure(key, now) FailureResult
    +success(key)
  }
  class Clock {
    +now() datetime
  }
  class PrometheusAPI {
    <<interface>>
    +query(expr)
    +query_range(expr, start, end, step)
    +ready() bool
  }
  class FaultSSH {
    <<interface>>
    +call(host, command) dict
  }
  class LabChecksAPI {
    <<interface>>
    +eval_lag()
    +clock_offset(host)
    +clock_problem(host)
    +active_alerts()
  }
  class PrometheusClient {
    -cache 15 s
    -timeout 5 s
  }
  class OpenSSHFaultClient {
    -dict vm_ips
  }
  class LabChecks

  PrometheusAPI <|.. PrometheusClient
  PrometheusAPI <|.. SyntheticPrometheus
  FaultSSH <|.. OpenSSHFaultClient
  FaultSSH <|.. SimulatedFaultSSH
  LabChecksAPI <|.. LabChecks
  LabChecksAPI <|.. SimulatedLabChecks

  FaultRunner --> FaultSSH : gây và gỡ lỗi
  FaultRunner --> LabChecksAPI : điều kiện đo
  FaultRunner --> PrometheusAPI : tự hủy, chốt số liệu
  FaultRunner --> Clock
  FaultRunner ..> fault_catalog
  FaultRunner ..> fault_impact
  FaultRunner ..> audit
  LabChecks --> PrometheusAPI
  alert_ingest ..> FaultRunner : hook on_firing
  incidents ..> audit
  monitoring ..> PrometheusAPI
  fault_impact ..> PrometheusAPI
  run_report ..> fault_impact
```

| Thành phần | Trách nhiệm | Quy tắc |
|---|---|---|
| `alert_ingest` | Webhook → đợt cảnh báo → sự cố, chống trùng | BR-03, BR-08 |
| `incidents` | Chuyển trạng thái xử lý, dòng thời gian, tỉ lệ báo giả | BR-01, BR-02, BR-04, BR-09 |
| `FaultRunner` | Vòng đời lần chạy, tự hủy, dừng khẩn cấp, khớp cảnh báo, tính T1 − T0 | BR-05, BR-06, BR-09 |
| `fault_catalog` | Danh mục 6 lỗi cơ bản, giới hạn tham số, kiểm chồng chéo giữa các bước, cấu hình đo | BR-06, BR-07 |
| `monitoring` | Mọi truy vấn PromQL phục vụ giao diện, lấy từ danh mục dựng sẵn | – |
| `LoginGuard` | Tạm khóa cặp tên đăng nhập và IP | – |

BR-05 (chỉ admin) được kiểm ở tầng API bằng `require_admin`; `FaultRunner` và VM lo phần thời hạn.

**Vì sao có ba interface.** `create_app()` nhận bản thật hoặc bản giả của Prometheus, SSH và kiểm tra điều kiện đo, cùng với `Clock`.
Nhờ vậy test tua thời gian được và không bao giờ chạm vào lab. Chế độ xem thử giao diện trên Windows dùng các bản
`Synthetic`/`Simulated`.

`alert_ingest` không phụ thuộc trực tiếp `FaultRunner`: nó chỉ gọi danh sách hook, và `create_app()` đăng ký
`fault_runner.on_firing` vào đó.
