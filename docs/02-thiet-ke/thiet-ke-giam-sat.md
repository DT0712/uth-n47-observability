# Thiết kế giám sát

Gom thiết kế của phần lõi giám sát: luồng dữ liệu, chỉ số, ngưỡng, luật cảnh báo, chống cảnh báo thừa. Nguồn cấu hình, đều nằm trong
git: `monitor/prometheus/prometheus.yml`, `monitor/prometheus/rules/{recording,thresholds,alerts}.yml`,
`monitor/alertmanager/alertmanager.yml`, `monitor/blackbox/blackbox.yml`.

## 1. Luồng dữ liệu

```mermaid
flowchart LR
  subgraph SRC["Nguồn số liệu"]
    NE["node_exporter × 3"]
    APP["demo-app /metrics"]
    NX["nginx-exporter"]
    PX["postgres-exporter"]
    BB["Blackbox<br/>1 HTTP, 2 TCP"]
    SELF["Thành phần giám sát<br/>và portal-api"]
  end
  subgraph PROM["Prometheus · chu kỳ 15 s"]
    TS[("TSDB<br/>giữ 15 ngày")]
    REC["11 recording rule<br/>lab:*"]
    THR["8 ngưỡng<br/>lab:threshold:*"]
    ALR["13 luật cảnh báo<br/>for, unless"]
  end
  AM["Alertmanager<br/>gom nhóm, inhibit"]
  AR["alert-recorder<br/>alerts.jsonl"]
  PA["portal-api<br/>sự cố"]
  GF["Grafana<br/>5 dashboard"]

  NE & APP & NX & PX & BB & SELF -- "scrape 15 s" --> TS
  TS --> REC
  REC --> ALR
  THR --> ALR
  TS --> ALR
  ALR -- "firing, resolved" --> AM
  AM -- "webhook" --> AR
  AM -- "webhook + token" --> PA
  TS & REC & THR -- "PromQL" --> GF
  REC & THR -- "PromQL" --> PA
```

Ngưỡng tách khỏi luật: luật so chỉ số với chuỗi `lab:threshold:*`, nên đổi ngưỡng chỉ sửa một file
([ADR-0004](adr/0004-nguong-canh-bao-dang-recording-rule.md)). alert-recorder nhận cảnh báo song song với portal để đối chứng thời
gian phát hiện ([ADR-0006](adr/0006-alert-recorder-song-song-portal.md)).

### Các mốc thời gian

| Tham số | Giá trị | Ý nghĩa |
|---|---|---|
| `scrape_interval`, `scrape_timeout` | 15 s, 10 s | Nhịp lấy mẫu |
| `evaluation_interval` | 15 s | Nhịp đánh giá luật |
| `for` | 30 s, 1 phút hoặc 2 phút | Điều kiện phải đúng liên tục bao lâu mới bắn |
| `keep_firing_for` | 45 s, 4 luật | Giữ firing sau khi hết lỗi, để cảnh báo hệ quả resolved trước |
| `group_wait` | 5 s | Chờ gom nhóm trước lần gửi đầu |
| `group_interval`, `repeat_interval` | 30 s, 1 giờ | Nhịp gửi thay đổi, nhịp nhắc lại |
| `group_by` | `alertname`, `instance`, `service` | Mỗi đối tượng một nhóm thông báo |
| `--storage.tsdb.retention.time` | 15 ngày | Thời hạn lưu metric |

Cận dưới của thời gian phát hiện (BR-07) = chờ scrape (0–15 s) + chờ đánh giá luật (0–15 s) + `for` + `group_wait`. Với luật
`for: 30s` là 35–65 s; số đo thực tế là 35,9–56,4 s ([kết quả đo](../05-thu-nghiem/thoi-gian-phat-hien.md)).

## 2. Nguồn scrape

| Job | Target | Nhãn chính | Cho biết |
|---|---|---|---|
| `node` | monitor, web, db `:9100` | `instance`, `host` | CPU, RAM, đĩa, mạng, uptime, dịch vụ systemd |
| `demo-app` | `web:80` (`/metrics` qua Nginx) | `service=demo-app` | Request, lỗi, độ trễ của ứng dụng |
| `nginx` | `web:9113` | `service=nginx` | `nginx_up`, request, kết nối |
| `postgres` | `db:9187` | `service=postgresql` | `pg_up`, kết nối, giao dịch |
| `blackbox-http` | `http://web/health` (module `http_2xx`, timeout 8 s) | `host=web`, `service=demo-app` | Endpoint có trả 2xx không, mất bao lâu |
| `blackbox-tcp` | `web:80`, `db:5432` (module `tcp_connect`, timeout 5 s) | `service=nginx`, `postgresql` | Cổng có mở không |
| `prometheus`, `alertmanager`, `grafana`, `blackbox-exporter`, `portal-api`, `alert-recorder` | trong mạng Compose | `host=monitor` | Hệ thống giám sát và portal còn sống |

## 3. Bảng chỉ số

Mọi chỉ số dẫn xuất tính trước bằng recording rule, dùng chung cho luật, dashboard, portal và công cụ đo baseline. Cửa sổ `rate` là
1 phút.

| Recording rule | Đơn vị | Cách tính | Ngưỡng |
|---|---|---|---|
| `lab:host_cpu_usage:percent` | % | 100 × (1 − tỉ lệ thời gian `idle`, trung bình mọi lõi) | có |
| `lab:host_memory_usage:percent` | % | 100 × (1 − `MemAvailable` / `MemTotal`) | có |
| `lab:filesystem_usage:percent` | % | 100 × (1 − còn trống / dung lượng), bỏ hệ file ảo và thư mục chia sẻ | có |
| `lab:host_network_receive:bytes_per_second` | B/s | Tổng byte nhận, bỏ `lo` và card của Docker | – |
| `lab:host_network_transmit:bytes_per_second` | B/s | Tổng byte gửi, bỏ như trên | – |
| `lab:service_request_rate:rps` | request/s | Request tới `/api/work` của demo-app | có (mức tối thiểu) |
| `lab:service_error_ratio:ratio` | 0–1 | Request 5xx / tổng request `/api/work`; không có lỗi thì bằng 0 | có |
| `lab:service_latency_p95:seconds` | s | Phân vị 95 từ histogram thời gian xử lý `/api/work` | có |
| `lab:nginx_request_rate:rps` | request/s | Request qua Nginx | – |
| `lab:postgres_connections_usage:percent` | % | Kết nối đang dùng / `max_connections` | có |
| `lab:postgres_transactions:tps` | giao dịch/s | Commit + rollback | – |

Các chỉ số gốc dùng thẳng trong luật: `up`, `nginx_up`, `pg_up`, `probe_success`, `probe_duration_seconds`. Với Nginx và PostgreSQL phải
dùng `nginx_up`, `pg_up`; `up` của hai job này chỉ cho biết exporter còn sống.

## 4. Ngưỡng v1

Chốt ngày 2026-11-27 sau khi đo baseline 24 giờ lúc hệ thống bình thường. Cách đo và số liệu đầy đủ:
[baseline.md](../05-thu-nghiem/baseline.md).

| Ngưỡng `lab:threshold:…` | Tạm thời | **v1** | Baseline | Lý do |
|---|---|---|---|---|
| `host_cpu_usage_percent` | 85 | **85** | cao nhất 5,7 | Ngưỡng sức chứa: báo khi sắp hết tài nguyên, không phải khi khác thường |
| `host_memory_usage_percent` | 90 | **90** | cao nhất 42,8 | Như trên |
| `filesystem_usage_percent` | 90 | **90** | cao nhất 26,4 | Như trên |
| `postgres_connections_usage_percent` | 80 | **80** | cao nhất 3 | Như trên |
| `endpoint_probe_duration_seconds` | 2 | **0,25** | cao nhất 0,034 | Khoảng 7 lần mức cao nhất: đủ xa để không báo giả, đủ gần để phát hiện sớm |
| `service_latency_p95_seconds` | 1 | **0,25** | cao nhất 0,067 | Trùng mốc bucket 250 ms của histogram, nên không phụ thuộc phép nội suy |
| `service_error_ratio` | 0,05 | **0,05** | 0 | Theo mục tiêu 95 % request thành công |
| `service_min_request_rate_rps` | 0,2 | **0,6** | thấp nhất 1,22 | Một nửa lưu lượng thấp nhất. Dưới mức này không xét tỉ lệ lỗi, vì một lỗi lẻ đã vượt 5 % |

Giới hạn: baseline đo trên một máy, trong 24 giờ có tải nền đều.

## 5. 13 luật cảnh báo

| # | Cảnh báo | Điều kiện (rút gọn) | `for` | Mức | Nhóm |
|---|---|---|---|---|---|
| 1 | `HostHighCpu` | CPU > ngưỡng | 1 phút | warning | host |
| 2 | `HostHighMemory` | RAM > ngưỡng | 1 phút | warning | host |
| 3 | `HostDiskAlmostFull` | Đĩa > ngưỡng | 1 phút | warning | host |
| 4 | `ServiceDown` | `up{job="demo-app"} == 0`, trừ khi Nginx cùng máy đang down | 30 s (+45 s) | critical | service |
| 5 | `NginxDown` | `nginx_up == 0` | 30 s (+45 s) | critical | service |
| 6 | `PostgresDown` | `pg_up == 0` | 30 s (+45 s) | critical | service |
| 7 | `PostgresTooManyConnections` | Kết nối > ngưỡng | 1 phút | warning | service |
| 8 | `ServiceHighErrorRate` | Tỉ lệ 5xx > ngưỡng **và** lưu lượng > mức tối thiểu | 1 phút | warning | service |
| 9 | `ServiceHighLatency` | p95 > ngưỡng | 1 phút | warning | service |
| 10 | `EndpointDown` | `probe_success == 0`, trừ khi Nginx, PostgreSQL cùng máy hoặc demo-app đang down | 30 s | critical | endpoint |
| 11 | `EndpointSlow` | Thời gian probe HTTP > ngưỡng | 1 phút | warning | endpoint |
| 12 | `TargetDown` | `up == 0` với mọi job trừ `demo-app` | 1 phút (+45 s) | warning | monitoring |
| 13 | `ThresholdConfigMissing` | Thiếu ít nhất một trong 8 chuỗi ngưỡng | 2 phút | warning | monitoring |

(+45 s) là `keep_firing_for`. Mỗi cảnh báo có một runbook cùng tên trong [`runbooks/`](../../runbooks/README.md); test
`test_moi_canh_bao_trong_luat_deu_co_runbook` kiểm việc này.

- **Vì sao Down dùng 30 giây, còn lại 1 phút:** mất dịch vụ là trạng thái rõ ràng, cần báo nhanh; chỉ số dao động cần thời gian để lọc
  đột biến ngắn. Baseline không có lần vượt ngưỡng nào, nên giữ `for` như ban đầu.
- **Vì sao có luật 13:** nếu một ngưỡng bị xóa hoặc đổi tên, luật dùng nó sẽ im lặng mãi mãi.

## 6. Chống cảnh báo thừa

Một nguyên nhân thường kéo theo nhiều hệ quả: Nginx dừng thì ứng dụng và endpoint cũng không truy cập được. Có hai lớp chặn để người
trực chỉ thấy nguyên nhân gốc.

**Lớp 1: `unless` trong luật (Prometheus).** Hệ quả không được tính khi dữ liệu đã cho thấy nguyên nhân.

| Cảnh báo hệ quả | Không tính khi |
|---|---|
| `ServiceDown` | `nginx_up == 0` trên cùng `host` |
| `EndpointDown` | `nginx_up == 0` hoặc `pg_up == 0` trên cùng `host`; hoặc `up{job="demo-app"} == 0` cùng `host`, `service` |

**Lớp 2: `inhibit_rules` (Alertmanager).** Cảnh báo nguồn đang firing thì không gửi cảnh báo đích.

| # | Nguồn | Đích bị chặn | Cùng nhãn |
|---|---|---|---|
| 1 | `ServiceDown` | `EndpointDown`, `EndpointSlow`, `ServiceHighErrorRate`, `ServiceHighLatency` | `service` |
| 2 | `NginxDown` | `ServiceDown`, `EndpointDown`, `EndpointSlow`, `ServiceHighErrorRate`, `ServiceHighLatency` | `host` |
| 3 | `PostgresDown` | `EndpointDown` | `host` |
| 4 | `TargetDown` của job `node` | `TargetDown`, `ServiceDown`, `NginxDown`, `PostgresDown`, `EndpointDown`, `EndpointSlow` | `host` |

```mermaid
flowchart LR
  TDN["TargetDown<br/>job = node"] --> ND[NginxDown]
  TDN --> PGD[PostgresDown]
  TDN --> SD[ServiceDown]
  TDN --> TD2["TargetDown<br/>job khác"]
  TDN --> ED[EndpointDown]
  TDN --> ES[EndpointSlow]
  ND --> SD
  ND --> ED
  ND --> ES
  ND --> ER[ServiceHighErrorRate]
  ND --> HL[ServiceHighLatency]
  SD --> ED
  SD --> ES
  SD --> ER
  SD --> HL
  PGD --> ED
```

Mũi tên A → B nghĩa là A đang firing thì B không được gửi.

**Vì sao cần cả hai lớp.** Inhibit chỉ chặn được khi cảnh báo nguồn tới trước hoặc trong `group_wait` 5 giây. Nhịp scrape của từng job
lệch nhau, nên hệ quả có thể bắn trước nguyên nhân hơn 5 giây. Mô phỏng 100.000 lần khi chỉ có inhibit: lọt 20,3 % (dừng Nginx), 5,8 %
(dừng demo-app), 5,7 % (dừng PostgreSQL). Sau khi thêm `unless`, đo trên lab 15 lần không lọt lần nào (`gd3-dot4`). Phân tích đầy đủ:
[chỉnh inhibit, phương án D](../05-thu-nghiem/thoi-gian-phat-hien.md#chỉnh-inhibit-phương-án-d-đã-áp-dụng-2026-11-26).

Nếu exporter của nguyên nhân cũng mất thì không có `nginx_up`, `pg_up`, và `EndpointDown` vẫn báo. Năm tình huống được kiểm tự động
trong `monitor/prometheus/tests/alerts-nguyen-nhan.test.yml`.

**Còn tồn tại:** khi ứng dụng chậm, `ServiceHighLatency` và `EndpointSlow` cùng báo, chưa có luật chặn cho cặp này.

## 7. Định tuyến thông báo

Mọi cảnh báo gửi tới hai nơi với cùng `group_wait`, đều có thông báo resolved:

| Nơi nhận | Địa chỉ | Dùng để |
|---|---|---|
| `alert-recorder` (`continue: true`) | `http://alert-recorder:5001/alerts` | Ghi thời điểm nhận ra file, độc lập với portal |
| `portal` | `http://portal-api:8000/api/webhooks/alertmanager`, kèm token | Tạo và cập nhật sự cố |

Lab không gửi email, SMS hay chat ra ngoài (ngoài phạm vi đề tài).
