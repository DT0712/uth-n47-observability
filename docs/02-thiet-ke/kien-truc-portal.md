# Kiến trúc web portal (GĐ4, phần 1)

> Trạng thái: **thiết kế GĐ4, chờ mentor duyệt**. Truy vết tới [use case](../01-phan-tich/use-case.md), [yêu cầu](../01-phan-tich/yeu-cau.md)
> (FR-P, NFR) và quy tắc nghiệp vụ BR-01…BR-08 trong [nghiệp vụ](../01-phan-tich/nghiep-vu.md). Dữ liệu: [erd.md](erd.md).
> Không có wireframe ([ADR-0009](adr/0009-bo-wireframe-gd4.md)); định hướng giao diện: [giao-dien.md](giao-dien.md).

## 1. Bối cảnh và ranh giới

```mermaid
flowchart LR
  U([Trình duyệt<br/>Operator / Admin]) -- "HTTP 127.0.0.1:18080" --> FE
  subgraph MON["VM monitor · Docker Compose (ADR-0002)"]
    FE["portal-web<br/>Nginx: file tĩnh React + proxy /api"] --> BE["portal-api<br/>FastAPI, 1 tiến trình"]
    BE --> PDB[("portal-db<br/>PostgreSQL 16 (ADR-0005)")]
    AM[Alertmanager] -- "webhook + Bearer token" --> BE
    BE -- "silence API v2 (lịch bảo trì)" --> AM
    AM -- webhook --> REC[alert-recorder]
    BE -- "PromQL chỉ đọc" --> P[Prometheus]
    P -- scrape /metrics --> BE
    G[Grafana]
  end
  BE -- "SSH khóa lab, ForceCommand (ADR-0007)" --> WEB[VM web] & DB[VM db]
  U -. "link / iframe d-solo 127.0.0.1:3000 (ADR-0008)" .-> G
```

- Portal là **công cụ xử lý cảnh báo** và **công cụ chạy thử nghiệm**. Nó không thay Prometheus, Alertmanager hay Grafana:
  không tự đánh giá ngưỡng, không gửi thông báo ra ngoài, không vẽ dashboard chuyên sâu.
- Nguồn sự thật: metric và ngưỡng ở **Prometheus** (portal chỉ đọc); vòng đời cảnh báo và sự cố, người dùng, lần chạy kịch
  bản ở **portal-db**; nội dung runbook ở **`runbooks/*.md` trong git** (portal nạp vào CSDL để tìm kiếm và hiển thị).
- alert-recorder vẫn nhận webhook song song và là đối chứng độc lập cho thời gian phát hiện (ADR-0006).

## 2. Thành phần

| Container | Ảnh / công nghệ | Cổng | Vai trò |
|---|---|---|---|
| `portal-web` | `nginx:1.27-alpine` + bản build React (Vite, TypeScript) | 8080 trong VM → `127.0.0.1:18080` trên Windows | Phục vụ SPA; proxy `/api/*` tới `portal-api`; không có logic |
| `portal-api` | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic 2, uvicorn | 8000 (chỉ mạng Compose) | REST API, xác thực, phân quyền, nhận webhook, đọc Prometheus, chạy kịch bản lỗi, tính thời gian phát hiện, xuất báo cáo, `/metrics` (NFR-13) |
| `portal-db` | `postgres:16-alpine`, volume riêng | 5432 (chỉ mạng Compose) | CSDL portal |

`portal-api` chạy **một tiến trình uvicorn**: tác vụ nền (theo dõi lần chạy kịch bản, nạp runbook) chạy trong cùng event
loop, không cần hàng đợi riêng. Đủ cho lab 3 VM và vài người dùng; trạng thái lưu trong CSDL nên khởi động lại không mất.

### Mô-đun backend

```
portal/backend/app/
  main.py            tạo app, gắn router, tác vụ nền lúc khởi động (bootstrap admin, nạp runbook, khôi phục lần chạy dở)
  core/              config (.env), security (bcrypt, JWT), deps (người dùng hiện tại, yêu cầu vai trò), clock
  db/                engine, session, base; models/ (SQLAlchemy); migrations/ (Alembic)
  schemas/           Pydantic cho request/response
  api/               auth, users, hosts, services, overview, metrics, alerts, incidents, runbooks, thresholds,
                     faults, reports, webhooks, audit
  services/
    alert_ingest.py  webhook → đợt cảnh báo → sự cố (BR-03, BR-08), idempotent (NFR-06)
    incidents.py     chuyển trạng thái xử lý, kiểm tra BR-01/BR-04, dòng thời gian; giao việc, bắt đầu xử lý,
                     hàng loạt (BR-10, BR-11, BR-14)
    sla.py           chính sách SLA, tính hạn lúc mở, trạng thái SLA, TTA/TTR (BR-12)
    incident_context.py  sự cố liên quan (BR-13), chỉ số quanh sự cố theo alertname
    incident_stats.py    MTTA/MTTR theo tuần/máy/cảnh báo, CSV
    alertmanager.py  client silence API v2 (timeout 5 s); bản giả cho chế độ xem thử và test
    maintenance.py   lịch bảo trì, đối soát cảnh báo khi hết hạn/hủy (BR-15)
    alert_reconcile.py  luồng nền đối chiếu đợt đang kích hoạt với Alertmanager + Prometheus (BR-16)
    prometheus.py    client PromQL chỉ đọc, timeout, bộ nhớ đệm ngắn
    runbooks.py      đọc runbooks/*.md (front matter + nội dung)
    fault_runner.py  gọi obslab-fault qua SSH, vòng đời lần chạy, tự khôi phục
    detection.py     khớp cảnh báo với lần chạy, tính thời gian phát hiện (cùng thuật toán tools/detection_time.py)
    reports.py       CSV + Markdown
    audit.py
```

Frontend (`portal/frontend/src/`): `api/` (client fetch có token), `pages/` theo màn hình (mục 5), `components/`, `routes/`
(chặn route theo vai trò; chỉ để ẩn giao diện, quyền thật kiểm ở backend).

## 3. Quyết định chính

| Chủ đề | Thiết kế | Lý do / yêu cầu |
|---|---|---|
| Xác thực | Đăng nhập username + mật khẩu → JWT HS256, hạn `PORTAL_JWT_EXPIRE_MINUTES` (60). Gửi trong header `Authorization: Bearer`. SPA giữ token trong bộ nhớ + `sessionStorage` (đóng tab là mất). Không refresh token: hết hạn thì đăng nhập lại | FR-P01, NFR-02. Header thay cho cookie nên không cần chống CSRF |
| Mật khẩu | bcrypt (cost 12). Admin đầu tiên tạo từ `PORTAL_BOOTSTRAP_ADMIN_*` khi bảng `users` rỗng | NFR-02 |
| Đăng nhập sai | Chờ 1 s (`asyncio.sleep`, không giữ luồng xử lý) rồi trả 401 chung. Sai 5 lần trong 5 phút theo **cặp tên + IP** thì tạm khóa cặp đó 5 phút: trả 429 + `Retry-After`, không kiểm mật khẩu, ghi audit `login_locked`. Không khóa tài khoản: IP khác vẫn vào được, hết hạn tự mở (tối đa 1 giờ), nên admin không bao giờ bị khóa vĩnh viễn. Bộ đếm trong bộ nhớ của tiến trình (`PORTAL_LOGIN_MAX_FAILURES`, `_WINDOW_S`, `_LOCKOUT_S`). nginx ghi đè `X-Forwarded-For` bằng IP thật để client không giả IP | NFR-02 |
| Phân quyền | 2 vai trò `admin` ⊃ `operator`. Mỗi endpoint khai báo vai trò tối thiểu bằng dependency; thiếu quyền → 403. Tài khoản bị khóa → 401 dù token còn hạn (kiểm tra mỗi request) | FR-P02, NFR-03 |
| Webhook | `POST /api/webhooks/alertmanager`, token chia sẻ `PORTAL_WEBHOOK_TOKEN` (biến mới) qua `http_config.authorization` của Alertmanager; sai/thiếu → 401. Lưu payload thô trước, xử lý sau trong cùng transaction | NFR-05, NFR-06 |
| Idempotent | Đợt cảnh báo định danh bằng `(fingerprint, starts_at)` (BR-03), có ràng buộc unique. Gửi lặp chỉ cập nhật `last_received_at`, không tạo bản ghi mới | NFR-06 |
| Sự cố | Khóa `(alertname, instance)`; tối đa **một** sự cố chưa đóng mỗi khóa (unique index có điều kiện). Đợt firing mới gắn vào sự cố đang mở, nếu không có thì tạo sự cố mới (BR-08). Sự cố đã đóng không mở lại | BR-08 |
| Đọc Prometheus | Backend làm proxy có danh sách truy vấn dựng sẵn; client chỉ gửi tham số (host, khoảng thời gian), **không** gửi PromQL tùy ý. Timeout 5 s, cache 15 s theo truy vấn, mỗi series khoảng 120 điểm (bước là bội của 15 s) | An toàn, nhẹ cho Prometheus |
| Kịch bản lỗi | Backend gọi `obslab-fault` qua SSH (OpenSSH client như `tools/lib/faultssh.py`), khóa và `known_hosts` từ `.lab-keys/` (mount chỉ đọc). Chỉ admin; tham số kiểm ở backend **và** trên VM; mỗi VM tối đa một lần chạy đang hoạt động (unique index có điều kiện + VM tự từ chối). VM tự gỡ khi hết `duration` (ADR-0007), backend gỡ sớm khi đã nhận cảnh báo gốc | FR-P13, BR-05, BR-06, NFR-04, NFR-07 |
| Mốc thời gian | Mọi mốc lưu UTC, tới mili-giây (`timestamptz`). T0 = `started_ts` do VM trả về, hiệu chỉnh theo độ lệch đồng hồ VM↔monitor đọc từ Prometheus. T1 = lúc backend nhận webhook (đồng hồ monitor). Cùng nguồn đồng hồ với alert-recorder nên đối chiếu được ở GĐ7 | NFR-08, ADR-0006 |
| Điều kiện đo | Trước khi gây lỗi, backend kiểm tra như `fault.py`: không có lần chạy khác trên VM, không có cảnh báo đang firing của VM, độ trễ đánh giá luật ≤ 1 s (SC-04), đồng hồ VM ổn định. Lần chạy vẫn được phép khi không đạt nhưng bị đánh dấu `valid=false` kèm lý do | Kết quả đáng tin như CLI |
| Runbook | Nạp `runbooks/*.md` lúc khởi động và khi admin bấm "nạp lại"; khóa theo `alertname` trong front matter. Sửa trên UI (FR-P18, C) để sau | FR-P11 |
| Audit | Ghi `audit_log` cho mọi thao tác thay đổi dữ liệu, đăng nhập (thành công/thất bại) và chạy/dừng kịch bản | FR-P17, ADR-0007 |
| Secret trong log | `core/redact.py` bọc formatter của mọi handler: che mật khẩu trong chuỗi kết nối (`postgresql://portal:***@…`), `Bearer`, JWT, băm bcrypt và đúng giá trị các secret trong cấu hình, kể cả trong traceback. Chỗ tự in ra ngoài logging (`app.db.migrate`) gọi `redact()` trực tiếp. Script provision không đưa mật khẩu qua `sudo` (dòng lệnh hay `--preserve-env`), vì `sudo` ghi cả hai vào nhật ký hệ thống | NFR-02 |
| Lỗi API | JSON thống nhất `{"error": {"code", "message", "details"}}`; danh sách phân trang `{"items", "total", "page", "page_size"}` | [Thiết kế API](api/README.md) |
| Giao diện | Tiếng Việt, màn hình ≥ 1366 px; giờ hiển thị theo múi giờ trình duyệt, API luôn trả UTC ISO-8601 | NFR-14 |
| Người phụ trách, trạng thái *đang xử lý* | Cột mới trên `incidents`, endpoint động từ `/assign`, `/start` như các thao tác cũ (mỗi thao tác có kiểm tra và audit riêng). Khóa dòng khi đổi | BR-10, BR-11 |
| SLA | Hạn lưu sẵn trên sự cố lúc mở (đổi chính sách không ảnh hưởng sự cố cũ, lọc "Quá SLA" bằng SQL); trạng thái tính khi đọc, **không** có tác vụ nền. Giao diện tự đếm ngược giữa hai lần hỏi lại | BR-12 |
| Thao tác hàng loạt | Một request, mỗi sự cố một transaction; trả kết quả từng sự cố thay vì "tất cả hoặc không" để một sự cố còn firing không chặn cả lô | BR-14 |
| Lịch bảo trì | Portal **không** tự lọc webhook: dùng silence có sẵn của Alertmanager (đúng chỗ, alert-recorder cũng không nhận cảnh báo bị chặn). Gọi Alertmanager trước rồi mới ghi CSDL, lỗi thì bù trừ. Chỉ matcher `host`/`service` dựng sẵn. Đối soát khi hết hạn/hủy để sự cố không kẹt ở firing | BR-15, ADR-0006 |
| Thống kê sự cố | Tính bằng SQL trên `incidents` (không cần Prometheus); loại sự cố thử nghiệm; tuần theo múi giờ người xem | BR-09, BR-12 |

## 4. Luồng dữ liệu chính

1. **Cảnh báo** (UC12, FR-P08): Alertmanager gửi payload nhóm theo `[alertname, instance, service]` → backend lưu
   `webhook_receipts` → với mỗi alert: tìm hoặc tạo `alert_episodes` → nếu `firing` và chưa gắn sự cố thì gắn hoặc tạo
   `incidents` → nếu có lần chạy kịch bản đang hoạt động trên host đó thì `detection` khớp và ghi `fault_run_alerts` → nếu
   `resolved` thì đóng đợt và ghi dòng thời gian của sự cố. Chi tiết: [sơ đồ tuần tự](so-do-tuan-tu.md).
2. **Xử lý sự cố** (UC05–UC09): operator xác nhận → ghi chú → (báo giả + lý do) hoặc chờ resolved → đóng kèm kết luận.
   Máy trạng thái ở [erd.md](erd.md#máy-trạng-thái-sự-cố).
3. **Tổng quan / chi tiết** (UC02, UC03, UC11): backend gọi Prometheus theo danh sách truy vấn dựng sẵn, ghép với danh mục
   host/service trong CSDL và số sự cố đang mở.
4. **Kịch bản lỗi** (UC16–UC18): admin tạo lần chạy → backend kiểm tra điều kiện → SSH `start` → theo dõi → nhận cảnh báo gốc
   (hoặc hết thời gian) → SSH `stop` → chờ resolved → tính kết quả → báo cáo.

## 5. Màn hình (thay cho wireframe)

| Màn hình | Vai trò | Nội dung | UC / FR |
|---|---|---|---|
| Đăng nhập | – | Form username/mật khẩu, thông báo lỗi chung (không lộ tài khoản có tồn tại hay không) | UC01 |
| Tổng quan | operator | Thẻ mỗi host: UP/DOWN, CPU/RAM/đĩa/mạng hiện tại, dịch vụ con và trạng thái; số sự cố đang mở theo mức độ; danh sách sự cố mới nhất | UC02, FR-P03 |
| Chi tiết host/service | operator | Biểu đồ lịch sử (15m, 1h, 6h, 24h, 7d, tùy chọn), đường ngưỡng; sự cố liên quan; nút mở Grafana; panel nhúng (S) | UC03, UC04, FR-P04–06 |
| Cảnh báo & sự cố | operator | Bảng sự cố có lọc (trạng thái xử lý, firing/resolved, mức độ, host, alertname, thời gian, người phụ trách, SLA) và phân trang; cột người phụ trách, hạn SLA; chọn nhiều dòng để xác nhận/đóng hàng loạt; nút Xuất CSV | UC05, UC19, UC21, UC23, UC24 |
| Chi tiết sự cố | operator | Thông tin, người phụ trách, TTA/TTR và đồng hồ SLA, các đợt cảnh báo, biểu đồ nhỏ quanh sự cố, sự cố liên quan, dòng thời gian, nút nhận xử lý / giao / bắt đầu xử lý / xác nhận / ghi chú / báo giả / đóng; runbook bên cạnh | UC06–UC10, UC19–UC22 |
| Thống kê sự cố | operator | Ô KPI (MTTA, MTTR, tỉ lệ báo giả, tỉ lệ đạt SLA), biểu đồ theo tuần, bảng theo máy và theo loại cảnh báo, top cảnh báo; xuất CSV | UC26, FR-P28 |
| Lịch bảo trì | admin | Tab trong Quản trị: bảng lịch (phạm vi, thời gian, lý do, người tạo, trạng thái, trạng thái silence), form tạo, nút hủy | UC25, FR-P27 |
| Chính sách SLA | admin | Tab trong Quản trị: bảng 3 mức độ, sửa trong hộp thoại | UC27, FR-P22 |
| Runbook | operator | Danh sách + nội dung Markdown | UC10 |
| Ngưỡng | operator | Bảng `lab:threshold:*`, giá trị, trạng thái provisional/baselined, basis | UC11, FR-P12 |
| Kịch bản lỗi | admin (xem: operator) | Chạy nhanh, thư viện và trình tạo kịch bản nhiều bước; giám sát trực tiếp; lịch sử, báo cáo, thống kê, so sánh; xuất CSV/Markdown ([chi tiết](giao-dien.md#5a-các-trang-kịch-bản-lỗi), [ADR-0010](adr/0010-kich-ban-nhieu-buoc-va-hai-che-do.md), [ADR-0011](adr/0011-co-che-bao-ve-kich-ban-loi.md)) | UC16–UC18, FR-P13–15 |
| Quản trị | admin | Host/service (CRUD, ánh xạ nhãn Prometheus, dashboard Grafana); người dùng (tạo, khóa, đổi vai trò); nhật ký thao tác | UC13, UC14, FR-P07, FR-P16–17 |

## 6. Cấu hình

Thêm vào `.env.example` khi hiện thực (giá trị giả):

| Biến | Ví dụ | Ghi chú |
|---|---|---|
| `PORTAL_DB_PASSWORD`, `PORTAL_JWT_SECRET`, `PORTAL_JWT_EXPIRE_MINUTES`, `PORTAL_BOOTSTRAP_ADMIN_*` | đã có | |
| `PORTAL_WEBHOOK_TOKEN` | `change-me-lab-only` | Alertmanager và portal cùng đọc |
| `PORTAL_FAULT_MAX_DURATION_S` | `840` | ≤ giới hạn 900 s của `obslab-fault` trừ biên an toàn |
| `PORTAL_FAULT_PROM_LOST_S` | `60` | Mất Prometheus lâu hơn ngần này thì tự hủy lần chạy (mục 9) |
| `PORTAL_FAULT_ABORT_COUNTDOWN_S` | `15` | Đếm ngược trước khi tự hủy |
| `PORTAL_FAULT_ABORT_SCORE` | `70` | Điểm ảnh hưởng mặc định để tự hủy lần chạy `explore` |
| `PORTAL_FAULT_COOLDOWN_S` | `60` | Thời gian nghỉ giữa hai lần chạy trên cùng máy |
| `PORTAL_SEED_INVENTORY` | `true` | Nạp 3 VM mẫu khi bảng hosts trống |
| `PORTAL_PROMETHEUS_URL`, `PORTAL_GRAFANA_PUBLIC_URL` | `http://prometheus:9090`, `http://localhost:3000` | URL trong mạng Compose và URL trình duyệt mở |
| `PORTAL_ALERT_RECONCILE` | `true` | Bật luồng tự đối chiếu cảnh báo (BR-16). Đặt `false` trong `.env` rồi `vagrant provision monitor` để tắt; xem [SC-06](../04-trien-khai/xu-ly-su-co.md#sc-06-sự-cố-trên-portal-kẹt-ở-đang-kích-hoạt) |
| `PORTAL_ALERTMANAGER_URL` | `http://alertmanager:9093` | Silence API v2 cho lịch bảo trì. Khi `PORTAL_FAKE_PROMETHEUS=true` dùng bản giả trong bộ nhớ, không gọi mạng |

## 7. Phát triển và kiểm thử trên Windows

- Backend chạy được không cần lab: `DATABASE_URL=sqlite:///...` cho phát triển và test (không đặt thì backend dừng; CSDL mẫu
  `portal-dev.db` cần `PORTAL_USE_DEV_DB=1`, test không bao giờ mở được file này: `app/db/guard.py`); model chỉ dùng kiểu chung
  (JSON, DateTime có múi giờ, unique index có điều kiện đều có ở cả SQLite và PostgreSQL). Prometheus, SSH và đồng hồ là
  interface, test thay bằng bản giả.
- Test tự động: pytest + `httpx` (TestClient) cho API; Vitest + Testing Library cho frontend; payload webhook mẫu lấy từ
  dữ liệu thật của alert-recorder (`docs/05-thu-nghiem/du-lieu/`).
- **Rủi ro:** khác biệt SQLite/PostgreSQL. Giảm bằng cách chạy lại toàn bộ test với PostgreSQL trong container khi triển khai
  lên VM monitor (sau baseline).

## 8. Bảo mật và hạn chế

- Cổng portal chỉ bind `127.0.0.1` trên Windows (như Grafana/Prometheus). Không có HTTPS trong lab; môi trường thật cần TLS.
- Backend không có shell tới VM: SSH chỉ chạy được wrapper với danh sách lệnh cho phép (ADR-0007); backend kiểm tham số
  trước để báo lỗi sớm và rõ.
- Không lộ PromQL tùy ý, không lộ đường dẫn file; Markdown runbook được render phía client có lọc HTML.
- Đăng nhập sai nhiều lần: ghi audit và chậm phản hồi (1 s); không khóa tài khoản tự động (tránh tự khóa admin trong lab).
- Hạn chế đã biết: JWT không thu hồi được trước khi hết hạn (khóa tài khoản có hiệu lực ngay nhờ kiểm tra mỗi request,
  nhưng đổi vai trò cũng vậy); Grafana ngoài phân quyền portal (ADR-0008).

## 9. Cơ chế an toàn của kịch bản lỗi

Hiện thực trong `services/fault_runner.py`; lớp cuối cùng vẫn là timer trên VM (ADR-0007).

| Cơ chế | Áp dụng | Cách hoạt động |
|---|---|---|
| Tự hủy: mất Prometheus quá `PORTAL_FAULT_PROM_LOST_S` | `measure`, `explore` | Không quan sát được lab thì không tiếp tục gây lỗi |
| Tự hủy: vượt tổng thời gian `max_total_s` quá 30 s | `measure`, `explore` | Phòng khi bước bị gây muộn hoặc chưa gỡ được |
| Tự hủy: điểm "Ảnh hưởng người dùng" ≥ `abort_score` | chỉ `explore` | Dùng đúng điểm của `/runs/{id}/impact`, tính lại mỗi 15 s; đổi hoặc tắt được cho từng lần chạy |
| Tự hủy: cảnh báo critical trên máy ngoài phạm vi | chỉ `explore` | Lỗi lan sang máy không thuộc lần chạy |
| Dừng khẩn cấp tất cả (nút, `Ctrl+Shift+X`) | mọi lần chạy | `obslab-fault recover` song song trên mọi VM, kể cả máy không có lần chạy; VM không trả lời thì portal thử lại |
| Xác nhận tên máy | lần chạy mới trên lab thật | Backend bắt buộc `confirm_hosts` đúng bằng tập máy sẽ bị gây lỗi; thiếu/sai trả 422 `host_confirm_required` và ghi audit `fault_start` (`rejected`) |
| Nhắc chờ đủ 5 phút | lần chạy mới | `warnings` của preflight: lần chạy gần nhất trên lab chưa kết thúc hoặc kết thúc chưa đủ 5 phút. Chỉ báo: không chặn, không đổi `clean`, `valid` |
| Thời gian nghỉ, khóa lab | lần chạy mới | Trả 409; khóa lab dùng khi đo baseline, không dừng lần đang chạy |

- `measure` không bao giờ bị hủy theo ảnh hưởng, vì hủy sớm sẽ làm sai T0/T1 và thời gian phát hiện.
- Trước khi tự hủy có đếm ngược; điều kiện hết trước đó thì chạy tiếp. Trong lúc đếm ngược không gây thêm bước mới.
- Lần chạy bị hủy có `stop_reason = abort_code`, `abort_reason` ghi lý do, `valid = false`, kèm dòng audit
  `fault_auto_abort` (người thực hiện rỗng = hệ thống) hoặc `fault_emergency_stop`.

**Giới hạn: điểm ảnh hưởng tính trên toàn lab.** Các chỉ số (probe, lưu lượng nginx, 5xx, p95) là của cả lab, không tách
được theo lần chạy. Khi có lần chạy khác trùng thời gian thì không xác định được lần nào gây ra ảnh hưởng, nên:

- không lần chạy nào bị tự hủy theo ảnh hưởng (cả điểm lẫn cảnh báo ngoài phạm vi); hai điều kiện an toàn vẫn áp dụng;
- trang chi tiết hiện "Đang có lần chạy khác, điểm ảnh hưởng tính chung toàn lab" (`shared_with`, `shared_active`);
- "trùng thời gian" gồm cả lần chạy đã xong nhưng có lỗi sau T0, hoặc gỡ lỗi trong 60 s trước T0, vì điểm chấm theo mức tệ
  nhất từ T0 và các chỉ số dùng `rate[1m]`.

Vì vậy muốn cơ chế tự hủy theo ảnh hưởng có tác dụng, chỉ chạy một kịch bản `explore` tại một thời điểm. Giao diện chỉ hỏi
xác nhận khi đóng tab hoặc bấm link ra khỏi phần Kịch bản lỗi; nút Back của trình duyệt chưa chặn được. Rời trang không dừng
lần chạy: backend vẫn theo dõi và gỡ lỗi đúng hạn.

## 10. Thống kê và báo cáo kịch bản lỗi

- **Bộ lọc dùng chung** (`fault_stats.filter_runs`): lịch sử, thống kê và xuất file nhận cùng tham số (trạng thái, kịch bản,
  máy, chế độ, hiệu lực, khoảng ngày theo lúc yêu cầu chạy), giao diện giữ bộ lọc trên URL.
- **Thống kê chỉ tính lần chạy `measure` hợp lệ đã hoàn tất**; giá trị là thời gian tới cảnh báo gốc. `n` là số lần có cảnh báo
  gốc, `runs` là số lần chạy. n < 5 thì ghi "ít mẫu". Phân vị nội suy tuyến tính. Cột so sánh lấy TB đo ở GĐ3
  (`GD3_REFERENCE`, test so khớp với `docs/05-thu-nghiem/thoi-gian-phat-hien.md`).
- **CSV**: mặc định đúng 21 cột như trước nâng cấp, `extended=1` thêm `abort_reason`, `mode`, `status`. `tests/test_csv_doi_chieu.py` phát lại 5 đợt đo của GĐ3 qua
  portal rồi so từng giá trị với `tools/detection_time.py`. Khác nhau có chủ ý: CLI ghi `scenario` là `service-stop:nginx`, portal
  ghi `service-stop` kèm `params`; portal gộp hai cột cảnh báo hệ quả thành `extra_alerts`.
  **Khi đối chiếu với CLI**: lọc Chế độ = Đo rồi xuất, ghép hai file theo `case` + `injected_at`, không so nguyên dòng header.
- **Chốt số liệu ảnh hưởng**: 3 phút sau khi gỡ lỗi, runner lưu kết quả `fault_impact` vào `fault_runs.impact_snapshot`, vì
  Prometheus chỉ giữ 15 ngày. Áp dụng cho mọi lần chạy đã gây lỗi, kể cả tự hủy, dừng khẩn cấp, thất bại. `recover_on_startup`
  chụp bù lần chạy kết thúc trước hoặc trong lúc backend tắt. Prometheus không phản hồi thì thử lại, giãn dần 15 giây → 5 phút.
  Không chụp được thì lưu `{"unavailable": "no_data" | "expired"}` và báo cáo ghi "Không có số liệu" kèm lý do: `no_data` khi
  Prometheus trả lời mà không có mẫu nào sau 1 giờ, `expired` khi quá 15 ngày.
- **Số liệu gián đoạn**: trong lúc đang có lỗi mà hai mẫu cách nhau quá 2 chu kỳ scrape (30 giây, dung sai 1 giây) thì báo cáo và
  thẻ Ảnh hưởng ghi "Số liệu bị gián đoạn, điểm có thể thấp hơn thực tế". Dò bằng `timestamp()` của `probe_success` và `nginx_up`,
  vì truy vấn giá trị được Prometheus điền lại mẫu cũ tới 5 phút. Không xét chuỗi p95, 5xx, lưu lượng: chúng mất đi khi dịch vụ
  dừng là do chính lỗi.
- **Baseline dính lần chạy trước**: khoảng T0 − 5 phút → T0 chồng lên lúc gây lỗi hoặc khôi phục của lần chạy khác thì chỉ lấy đoạn
  liền trước T0, sau khi lần chạy đó hết dư âm. Dư âm tính 90 giây sau khi gỡ lỗi: `rate[1m]` + 15 giây scrape + 15 giây đánh giá
  luật (đo trên lab thật: lưu lượng về mức thường sau 84 giây). Còn dưới 2 phút thì báo cáo và thẻ Ảnh hưởng ghi "Baseline bị ảnh
  hưởng bởi lần chạy #N, % thay đổi có thể sai"; còn dưới 30 giây (2 mẫu) thì dùng lại cả 5 phút, vẫn kèm ghi chú. Chỉ ảnh hưởng
  phần Ảnh hưởng và điều kiện tự hủy theo điểm, không liên quan T0, T1, CSV. Bản chốt lưu trước khi có cách tính này không tính lại,
  chỉ được kèm ghi chú nếu có dính. Lỗi gây bằng `tools/fault.py` không nằm trong DB của portal nên không nhận ra được.
- **Khuyến nghị sinh theo luật** (`services/run_report.py`), không dùng AI. Mỗi khuyến nghị ghi mã luật, điều kiện và bằng chứng.
  Luật phát hiện D01–D13 xếp theo ưu tiên, lấy tối đa 5; chưa đủ 3 thì bổ sung luật chung C01–C06; luật khớp mà bị cắt được
  liệt kê.
- **Chạy lại** gửi `rerun_of`: backend lấy bước từ lần chạy cũ rồi kiểm như lần chạy mới (khóa, cooldown, preflight, xác nhận tên máy).
- **In**: `styles/print.css`; bộ màu tối nằm trong `@media screen` nên bản in luôn dùng màu sáng.
