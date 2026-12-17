# Sơ đồ triển khai

Mô tả ba VM, mạng, cổng và container đang dùng. Nguồn: `Vagrantfile`, `.env.example`, `provision/*.sh`,
`monitor/docker-compose.yml`. Lý do chọn kiến trúc: [ADR-0001](adr/0001-moi-truong-3-vm-vagrant.md),
[ADR-0002](adr/0002-stack-giam-sat-docker-compose-tren-vm-monitor.md). Địa chỉ và cổng là giá trị mặc định, đổi được trong `.env`.

## 1. Sơ đồ tổng thể

```mermaid
flowchart TB
  subgraph WIN["Máy Windows (VirtualBox, Vagrant) · host-only 192.168.56.1"]
    BR["Trình duyệt"]
    CLI["tools/*.py"]
  end

  subgraph MON["VM monitor · 192.168.56.10 · 2 vCPU, 2048 MB"]
    NE1["node_exporter :9100<br/>(systemd)"]
    subgraph DC["Docker Compose · dự án obslab · mạng obslab_default"]
      PW["obslab-portal-web<br/>Nginx :8080"]
      PA["obslab-portal-api<br/>FastAPI :8000, nội bộ"]
      PD[("obslab-portal-db<br/>PostgreSQL 16 :5432, nội bộ")]
      PR["obslab-prometheus<br/>:9090"]
      AM["obslab-alertmanager<br/>:9093"]
      GF["obslab-grafana<br/>:3000"]
      BB["obslab-blackbox<br/>:9115, nội bộ"]
      AR["obslab-alert-recorder<br/>:5001"]
    end
  end

  subgraph WEB["VM web · 192.168.56.11 · 1 vCPU, 1024 MB"]
    NG["Nginx :80"]
    APP["demo-app (uvicorn)<br/>127.0.0.1:8000"]
    LG["demo-loadgen<br/>RPS = 2"]
    NX["nginx-exporter :9113"]
    NE2["node_exporter :9100"]
    FA1["sshd :22 → obslab-fault"]
  end

  subgraph DB["VM db · 192.168.56.12 · 1 vCPU, 1536 MB"]
    PG[("PostgreSQL 16 :5432<br/>CSDL của demo-app")]
    PX["postgres-exporter :9187"]
    NE3["node_exporter :9100"]
    FA2["sshd :22 → obslab-fault"]
  end

  BR -- "127.0.0.1:18080" --> PW
  BR -- "127.0.0.1:3000" --> GF
  BR -- "127.0.0.1:9090" --> PR
  BR -- "127.0.0.1:9093" --> AM
  CLI -- "SSH :22, khóa lab" --> FA1 & FA2

  PW -- "/api" --> PA
  PA --> PD
  PA -- "PromQL" --> PR
  PR -- "cảnh báo" --> AM
  AM -- "webhook" --> AR
  AM -- "webhook + token" --> PA
  GF -- "PromQL" --> PR
  PR -- "probe" --> BB

  PR -- "scrape" --> NE1 & NE2 & NE3 & NX & PX
  PR -- "/metrics qua Nginx" --> NG
  BB -- "HTTP, TCP :80" --> NG
  BB -- "TCP :5432" --> PG
  PA -- "SSH :22, khóa lab" --> FA1 & FA2

  LG --> NG
  NG --> APP
  APP -- "SQL" --> PG
  NX -- "stub_status" --> NG
  PX --> PG
```

Prometheus còn scrape chính nó, Alertmanager, Grafana, Blackbox, portal-api và alert-recorder; các đường này được lược bớt cho dễ đọc.

## 2. Mạng

Mỗi VM có hai card mạng. Card NAT do Vagrant tạo mặc định, card host-only khai báo bằng `private_network`.

```mermaid
flowchart LR
  NET((Internet))
  subgraph WIN["Windows"]
    LO["127.0.0.1<br/>18080, 3000, 9090, 9093"]
    HO["Card host-only<br/>192.168.56.1"]
  end
  subgraph V["VirtualBox"]
    NAT1["NAT của monitor"]
    NAT2["NAT của web"]
    NAT3["NAT của db"]
    HN["Mạng host-only<br/>192.168.56.0/24"]
  end
  M["monitor<br/>.10"]
  W["web<br/>.11"]
  D["db<br/>.12"]

  LO -- "chuyển tiếp cổng" --> NAT1 --> M
  M -. "tải gói, ảnh Docker" .-> NAT1
  W -. "tải gói" .-> NAT2
  D -. "tải gói" .-> NAT3
  NAT1 & NAT2 & NAT3 -.-> NET
  HO --- HN
  HN --- M & W & D
```

| Mạng | Phạm vi | Dùng để |
|---|---|---|
| NAT (mỗi VM một mạng riêng) | VM ra Internet; chiều vào chỉ qua cổng chuyển tiếp | Cài gói, kéo ảnh Docker, `vagrant ssh`, mở giao diện web từ Windows |
| Host-only `192.168.56.0/24` | Windows và ba VM, không ra ngoài máy | Scrape, probe, SQL của demo-app, SSH gây lỗi, công cụ dòng lệnh |
| `obslab_default` (bridge của Docker) | Trong VM monitor | Các container gọi nhau bằng tên dịch vụ. Container ra ngoài bằng IP của VM monitor |

Tên `monitor`, `web`, `db` được phân giải bằng `/etc/hosts` trên VM và `extra_hosts` trong các container Prometheus, Blackbox và
portal-api.

## 3. Cổng chuyển tiếp ra Windows

Chỉ VM monitor có cổng chuyển tiếp dịch vụ, tất cả gắn vào `127.0.0.1`, nên máy khác trong mạng LAN không truy cập được.

| Địa chỉ trên Windows | Cổng trong VM monitor | Dịch vụ | Biến cấu hình |
|---|---|---|---|
| `127.0.0.1:18080` | 8080 | Portal | `HOST_PORT_PORTAL` |
| `127.0.0.1:3000` | 3000 | Grafana | `HOST_PORT_GRAFANA` |
| `127.0.0.1:9090` | 9090 | Prometheus | `HOST_PORT_PROMETHEUS` |
| `127.0.0.1:9093` | 9093 | Alertmanager | `HOST_PORT_ALERTMANAGER` |

Ngoài ra Vagrant tự mở một cổng SSH trên `127.0.0.1` cho mỗi VM để dùng `vagrant ssh`. alert-recorder (5001) không có cổng
chuyển tiếp; từ Windows gọi qua `192.168.56.10:5001`.

## 4. Container trên VM monitor

| Container | Ảnh | Cổng trong mạng Compose | Mở ra VM | Dữ liệu và cấu hình |
|---|---|---|---|---|
| `obslab-prometheus` | `prom/prometheus:v2.54.1` | 9090 | 9090 | Volume `prometheus-data` (giữ 15 ngày); `monitor/prometheus/` chỉ đọc |
| `obslab-alertmanager` | `prom/alertmanager:v0.27.0` | 9093 | 9093 | Volume `alertmanager-data`; `monitor/alertmanager/` và file token webhook, chỉ đọc |
| `obslab-blackbox` | `prom/blackbox-exporter:v0.25.0` | 9115 | không | `monitor/blackbox/` chỉ đọc |
| `obslab-alert-recorder` | `obslab/alert-recorder:local` (build tại chỗ) | 5001 | 5001 | `data/alerts/alerts.jsonl` trên thư mục chia sẻ |
| `obslab-grafana` | `grafana/grafana:11.2.0` | 3000 | 3000 | Volume `grafana-data`; provisioning và dashboard chỉ đọc |
| `obslab-portal-db` | `postgres:16-alpine` | 5432 | không | Volume `portal-db-data` |
| `obslab-portal-api` | `obslab/portal-api:local` (build tại chỗ) | 8000 | không | `runbooks/`, `.lab-keys/` chỉ đọc |
| `obslab-portal-web` | `obslab/portal-web:local` (`nginx:1.27-alpine`) | 8080 | 8080 | File tĩnh của giao diện nằm trong ảnh |

Mọi container đặt `restart: unless-stopped`, log giới hạn 10 MB × 3 file. portal-api chỉ khởi động khi portal-db đã healthy, rồi
chép khóa SSH với quyền 600, chạy migration và mới chạy uvicorn.

## 5. Dịch vụ trên VM web và db

Chạy trực tiếp bằng systemd, không dùng Docker, để kịch bản lỗi dừng được dịch vụ thật.

| VM | Dịch vụ | Cổng | Ghi chú |
|---|---|---|---|
| web | Nginx | 80 | Proxy tới demo-app. `/metrics`, `/nginx_status` chỉ cho monitor và chính máy web; `/admin/` trả 403 |
| web | `demo-app` | 127.0.0.1:8000 | Chỉ truy cập được qua Nginx |
| web | `demo-loadgen` | – | Tải nền 2 request mỗi giây qua Nginx |
| web | `nginx-exporter` 1.3.0 | 9113 | |
| db | PostgreSQL 16 | 5432 | `pg_hba.conf` chỉ cho IP của web và monitor vào CSDL của demo-app |
| db | `postgres-exporter` 0.15.0 | 9187 | Kết nối bằng tài khoản chỉ đọc `pg_monitor` |
| web, db | `sshd` + `obslab-fault` | 22 | Nhận lệnh gây lỗi từ `192.168.56.1` và `192.168.56.10` ([ADR-0007](adr/0007-ssh-gioi-han-cho-kich-ban-loi.md)) |
| cả ba | `node_exporter` 1.8.2 | 9100 | |
| cả ba | `chrony` | – | Đồng bộ đồng hồ, điều kiện để đo thời gian phát hiện |

Mỗi VM có ổ giả lập `/mnt/labdisk` 512 MB (file loop, ext4) cho kịch bản đầy đĩa, nên không đụng tới ổ hệ thống. Hai CSDL PostgreSQL
tách biệt: một trên VM db cho demo-app (đối tượng được giám sát), một trong container `portal-db` cho portal
([ADR-0005](adr/0005-csdl-rieng-cho-portal.md)).

## 6. Thứ tự dựng

`vagrant up` chạy cho từng VM: `common.sh` (gói, đồng hồ, `/etc/hosts`, ổ giả lập) → `node_exporter.sh` → `monitor.sh`, `web.sh`
hoặc `db.sh` → `fault_agent.sh` (chỉ web, db). Thứ tự VM là monitor, web, db.

**Cần lưu ý khi dựng lại từ đầu:** `fault_agent.sh` ghi khóa SSH và host key mới vào `.lab-keys/` sau khi portal-api đã chạy, còn
portal-api chỉ chép khóa một lần lúc khởi động. Vì vậy sau `vagrant up` lần đầu cần khởi động lại container `obslab-portal-api`
thì portal mới gây lỗi được. Điều này suy ra từ `docker-entrypoint.sh` và thứ tự provision, chưa thử trên lab.
