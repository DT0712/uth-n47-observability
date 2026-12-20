# Phân tích nghiệp vụ

> Trạng thái: **bản nháp GĐ0** — nhóm đọc và góp ý trước khi sang GĐ4 (thiết kế portal).

## 1. Bối cảnh và vấn đề

Nhóm vận hành một môi trường lab gồm vài máy chủ (web, CSDL, giám sát). Hiện trạng thường gặp ở các lab nhỏ:

| Vấn đề | Hệ quả |
|---|---|
| Không có cái nhìn thống nhất về sức khỏe các máy/dịch vụ | Phải SSH vào từng máy để kiểm tra; phát hiện sự cố khi người dùng báo |
| Không có ngưỡng cảnh báo có căn cứ | Hoặc báo quá nhiều (báo giả, "mệt mỏi cảnh báo"), hoặc bỏ sót sự cố |
| Cảnh báo không được theo dõi tới khi xử lý xong | Không biết ai đang xử lý, đã xử lý thế nào, có phải báo giả không |
| Không có hướng dẫn xử lý | Mỗi lần sự cố lại phải tự mò; người mới không xử lý được |
| Không đo được hiệu quả giám sát | Không trả lời được "mất bao lâu để phát hiện sự cố?" |

**Mục tiêu nghiệp vụ** (theo [đề tài](../../de-tai.md)): thu thập metric sức khỏe, dashboard thống nhất theo
host/service, cảnh báo ngưỡng có thể kiểm thử, quy trình xử lý cảnh báo có runbook và phân biệt báo giả, mô phỏng
lỗi và **đo thời gian phát hiện**. Đây là prototype trong môi trường kiểm soát, **không** thay thế NOC/DCIM thật.

## 2. Phạm vi

**Trong phạm vi**
- 3 VM lab (monitor, web, db) do nhóm quản lý; metric CPU, RAM, disk, network, uptime, endpoint, Nginx, PostgreSQL.
- Cảnh báo ngưỡng (Prometheus/Alertmanager) với ngưỡng chốt sau baseline.
- Web portal: tổng quan, chi tiết, quản lý host/service, xử lý cảnh báo/sự cố, runbook, chạy kịch bản lỗi, báo cáo.
- Grafana cho phân tích chuyên sâu.

**Ngoài phạm vi**
- Kết nối hệ thống/trung tâm dữ liệu thật, dữ liệu nhạy cảm, credential sản xuất.
- Gửi thông báo ra kênh bên ngoài (email, SMS, chat) — có thể mô phỏng sau.
- Phát hiện bất thường bằng học máy (NAB) — hướng mở rộng tuỳ chọn.
- Thu thập và phân tích log tập trung.

## 3. Thuật ngữ

| Thuật ngữ | Định nghĩa trong dự án |
|---|---|
| **Host** | Một máy (VM) được giám sát: monitor, web, db |
| **Service** | Một dịch vụ chạy trên host và có thể kiểm tra được: Nginx, demo app, PostgreSQL, ... |
| **Target** | Một endpoint mà Prometheus scrape hoặc Blackbox probe |
| **Metric** | Chuỗi số đo theo thời gian (vd. % CPU) |
| **Ngưỡng (threshold)** | Giá trị giới hạn mà khi chỉ số vượt qua liên tục trong khoảng `for` thì sinh cảnh báo |
| **Baseline** | Thống kê chỉ số khi hệ thống chạy bình thường, dùng làm căn cứ chọn ngưỡng |
| **Cảnh báo (alert)** | Một lần luật cảnh báo kích hoạt cho một đối tượng cụ thể, định danh bằng *fingerprint* của Alertmanager; từ lúc *firing* tới *resolved* là một **đợt** (episode) |
| **Sự cố (incident)** | Hồ sơ xử lý do operator quản lý, định danh bằng cặp **(alertname, instance)**; gồm một hoặc nhiều đợt của cùng cảnh báo đó trong lúc sự cố chưa đóng (BR-08). Có trạng thái xử lý riêng (mở → đã xác nhận → đang xử lý → đã đóng, BR-11) |
| **Người phụ trách (assignee)** | Một tài khoản đang hoạt động chịu trách nhiệm xử lý sự cố tới khi đóng; tối đa một người mỗi sự cố (BR-10) |
| **TTA / TTR** | *Time to acknowledge* = lúc xác nhận − lúc mở; *time to resolve* = lúc đóng − lúc mở. **MTTA / MTTR** là trung bình của chúng trên một tập sự cố (BR-12) |
| **SLA xử lý** | Thời hạn xác nhận và khắc phục (đóng) theo mức độ, vd. nghiêm trọng: xác nhận trong 5 phút, khắc phục trong 30 phút. Cấu hình được (BR-12) |
| **Lịch bảo trì (maintenance)** | Khoảng thời gian có hạn mà cảnh báo của một máy hoặc một dịch vụ bị tạm chặn, thực hiện bằng *silence* của Alertmanager (BR-15) |
| **Báo giả (false positive)** | Cảnh báo kích hoạt khi không có vấn đề thật cần xử lý (vd. tải đột biến ngắn hợp lệ, ngưỡng quá thấp, lỗi của chính hệ thống giám sát) |
| **Runbook** | Hướng dẫn xử lý cho một loại cảnh báo: ý nghĩa, cách kiểm tra, cách xử lý, cách nhận diện báo giả |
| **Kịch bản lỗi (fault scenario)** | Thao tác có kiểm soát, có thời hạn, gây ra một lỗi giả lập trên VM (CPU cao, disk đầy, dừng service, ...) |
| **Thời gian phát hiện** | Thời điểm hệ thống nhận cảnh báo (firing) − thời điểm gây lỗi |

> **Đã chốt (2026-11-22):** mỗi cảnh báo, xác định bằng **(alertname, instance)**, là **một sự cố**. Nếu cảnh báo
> đó kích hoạt lại khi sự cố còn chưa đóng thì đợt mới được **gộp vào** sự cố đang mở, không tạo sự cố mới (BR-08).
> Gộp các cảnh báo *khác loại nhưng liên quan* (vd. NginxDown + EndpointDown trên cùng host) **không** làm ở phiên
> bản này; xem [Hướng phát triển](#5-hướng-phát-triển).

## 4. Quy trình nghiệp vụ

### 4.1 Xử lý cảnh báo (to-be)

```mermaid
flowchart TD
  A[Prometheus phát hiện chỉ số vượt ngưỡng liên tục trong 'for'] --> B[Alertmanager gom nhóm, gửi webhook]
  B --> C[Portal lưu đợt cảnh báo; gắn vào sự cố đang mở cùng alertname+instance, nếu không có thì tạo sự cố MỞ]
  B --> C2[alert-recorder ghi JSONL phục vụ đo lường]
  C --> D{Operator tiếp nhận}
  D -->|Xác nhận - acknowledge| E[Trạng thái ĐÃ XÁC NHẬN; chưa có người phụ trách thì người xác nhận nhận luôn]
  D -->|Nhận xử lý / giao cho người khác| E
  E --> E2[Bắt đầu xử lý: trạng thái ĐANG XỬ LÝ]
  E2 --> F[Mở runbook + biểu đồ quanh lúc sự cố + sự cố liên quan cùng máy + Grafana]
  F --> G{Có vấn đề thật?}
  G -->|Không| H[Đánh dấu BÁO GIẢ + ghi lý do]
  G -->|Có| I[Xử lý theo runbook, ghi chú các bước]
  I --> J{Alertmanager báo resolved?}
  J -->|Chưa| I
  J -->|Rồi| K[Xác minh trên dashboard]
  H --> L[Đóng sự cố + kết luận]
  K --> L
  L --> M[Định kỳ: rà soát báo giả → đề xuất chỉnh ngưỡng / 'for' / runbook]
```

Quy tắc nghiệp vụ:
- **BR-01** Trạng thái của Alertmanager (*firing/resolved*) và trạng thái xử lý (*mở/đã xác nhận/đã đóng*) độc lập:
  cảnh báo có thể *resolved* mà sự cố chưa đóng (chưa có kết luận), và ngược lại không được đóng sự cố khi cảnh
  báo còn *firing*, trừ khi đánh dấu báo giả.
- **BR-02** Mỗi thao tác (xác nhận, ghi chú, đánh dấu báo giả, đóng) lưu người thực hiện và thời điểm.
- **BR-03** Cảnh báo cùng fingerprint kích hoạt lại sau khi đã *resolved* là **đợt mới**.
- **BR-04** Đánh dấu báo giả bắt buộc có lý do (phục vụ rà soát ngưỡng).
- **BR-08** Khóa gộp sự cố là **(alertname, instance)**. Khi nhận một đợt cảnh báo *firing*: nếu đã có sự cố **chưa
  đóng** cùng khóa thì gắn đợt đó vào sự cố (trạng thái xử lý giữ nguyên, ghi lại vào lịch sử); nếu không thì tạo sự
  cố mới trạng thái *mở*. Sự cố đã đóng không bao giờ được mở lại; lần kích hoạt sau tạo sự cố mới. Điều kiện đóng
  ở BR-01 xét **mọi** đợt thuộc sự cố.
- **BR-10** Người phụ trách: mỗi sự cố có **tối đa một** người phụ trách, phải là tài khoản đang hoạt động. Operator được
  *nhận xử lý* (giao cho mình), giao cho người khác hoặc bỏ giao khi sự cố chưa đóng; sự cố đã đóng giữ người phụ trách
  cuối cùng và không đổi được nữa. Xác nhận hoặc bắt đầu xử lý một sự cố chưa có người phụ trách thì người bấm trở thành
  người phụ trách. Mỗi lần đổi ghi dòng thời gian (người giao, người nhận, người trước đó) và nhật ký thao tác (BR-02).
  Khóa tài khoản không tự bỏ giao; giao diện hiện người phụ trách đã bị khóa để giao lại.
- **BR-11** Trạng thái xử lý chỉ đi tới, không quay lại: *mở → đã xác nhận → đang xử lý → đã đóng*. *Nhận xử lý* hoặc
  *bắt đầu xử lý* một sự cố đang *mở* thì ghi luôn mốc xác nhận (sự cố đã có người tiếp nhận), để TTA không bị bỏ trống.
  Đóng được từ mọi trạng thái chưa đóng nếu thỏa BR-01.
- **BR-12** Thời gian và SLA: TTA = `acknowledged_at − opened_at`, TTR = `closed_at − opened_at`. Hạn xác nhận và hạn
  khắc phục tính **lúc mở sự cố** theo chính sách SLA của mức độ khi đó; khi mức độ tăng (đợt mới nghiêm trọng hơn) thì tính
  lại theo mức mới, vẫn từ `opened_at`. Đổi chính sách chỉ áp dụng cho sự cố mở **sau** đó. Mỗi hạn có một trạng thái:
  *đạt* (xong trước hạn), *còn hạn*, *sắp quá hạn* (đã dùng ≥ `warn_percent` thời hạn, mặc định 80 %), *quá SLA* (quá
  hạn mà chưa xong, hoặc xong sau hạn). Thống kê MTTA/MTTR **không tính** sự cố thử nghiệm (BR-09); MTTR không tính sự cố
  báo giả (không có khắc phục thật).
- **BR-13** Sự cố liên quan của một sự cố là các sự cố **cùng máy** có `opened_at` lệch không quá **10 phút**. Chỉ hiển
  thị để operator tham khảo, **không** gộp và không đổi trạng thái của nhau (giữ BR-08).
- **BR-14** Thao tác hàng loạt (xác nhận, giao việc, báo giả, đóng) xử lý **từng sự cố độc lập** như thao tác đơn: mỗi sự cố kiểm BR-01 và
  ghi người, thời điểm riêng (BR-02). Một sự cố không thỏa (vd. còn firing) chỉ làm sự cố đó thất bại, các sự cố khác vẫn
  được xử lý; kết quả trả về từng sự cố. Tối đa 100 sự cố mỗi lần.
- **BR-15** Lịch bảo trì: chỉ **admin** tạo và hủy; phạm vi là **một máy** hoặc **một dịch vụ trên một máy**; thời hạn từ
  5 phút tới 7 ngày; bắt buộc lý do. Thực hiện bằng silence của Alertmanager: Prometheus vẫn đánh giá luật nhưng cảnh báo
  khớp phạm vi không được gửi đi, nên **không tạo sự cố mới**; sự cố đang mở không bị đổi. Không tạo lịch bảo trì trên máy
  đang chạy kịch bản lỗi (BR-06), và kịch bản lỗi chạy trên máy đang bảo trì bị coi là **không đạt điều kiện đo** (cảnh
  báo bị chặn thì không đo được thời gian phát hiện). Khi lịch bảo trì hết hạn hoặc bị hủy, portal đối soát với
  Alertmanager để các đợt đã hết trong lúc bị chặn được đánh dấu *resolved* (nếu không, sự cố sẽ kẹt ở firing và không
  đóng được theo BR-01).
- **BR-16** Portal tự đối chiếu các đợt *đang kích hoạt* với Alertmanager và Prometheus, từ lúc khởi động và mỗi 30 giây. Đợt mà
  cả hai nơi đều không còn báo được đánh dấu đã hết khi đủ **mọi** điều kiện: vắng liên tục **5 phút** và ít nhất **10 lần hỏi**
  liên tiếp (hai lần cách nhau quá 2 phút thì đếm lại); mọi luật cảnh báo của Prometheus đã nạp, không lỗi, được đánh giá ít nhất
  2 chu kỳ từ lúc bắt đầu đếm; Prometheus đã chạy lâu hơn `for` dài nhất (đọc từ API luật) cộng 1 phút. Một nơi không trả lời thì
  không kết luận và đếm lại. Giờ hết lấy theo lần cuối Prometheus còn thấy cảnh báo; mỗi lần gỡ ghi dòng thời gian "tự đối chiếu"
  (đợt, lý do, giờ) và một dòng log WARNING. Alertmanager báo lại đợt đã tự gỡ thì đợt trở về đang kích hoạt; nếu sự cố đã đóng
  thì đợt chuyển sang sự cố mới. Portal **không** tự đóng hay mở lại sự cố. Tắt bằng `PORTAL_ALERT_RECONCILE=false`.

### 4.1b Vòng đời xử lý và SLA

```mermaid
flowchart LR
  O[MỞ<br/>hạn xác nhận chạy] -->|Xác nhận / Nhận xử lý| A[ĐÃ XÁC NHẬN<br/>có người phụ trách]
  O -->|Bắt đầu xử lý| P
  A -->|Bắt đầu xử lý| P[ĐANG XỬ LÝ<br/>hạn khắc phục chạy]
  O & A & P -->|Đóng: BR-01| C[ĐÃ ĐÓNG<br/>TTR = đóng − mở]
```

Hạn khắc phục tính từ lúc mở, không phải từ lúc bắt đầu xử lý: SLA đo thời gian người dùng bị ảnh hưởng.

### 4.2 Chốt ngưỡng dựa trên baseline

```mermaid
flowchart LR
  A[Hệ thống chạy bình thường với tải nền] --> B[Đo baseline >= 24h]
  B --> C[Thống kê min/mean/p95/p99/max, giá trị ứng viên]
  C --> D[Nhóm thảo luận, chốt ngưỡng + 'for']
  D --> E[Sửa thresholds.yml: provisional → baselined, ghi basis]
  E --> F[Reload, commit]
  F --> G[Chạy kịch bản lỗi + theo dõi báo giả]
  G -->|Báo giả nhiều / bỏ sót| B
```

### 4.3 Thử nghiệm kịch bản lỗi

```mermaid
flowchart LR
  A[Admin chọn kịch bản + VM đích] --> B[Gây lỗi có thời hạn, ghi thời điểm T0]
  B --> C[Chờ cảnh báo mong đợi]
  C -->|Nhận lúc T1| D[Thời gian phát hiện = T1 - T0]
  C -->|Quá thời hạn| E[Ghi 'không phát hiện']
  D --> F[Khôi phục, ghi thời điểm, chờ resolved]
  E --> F
  F --> G[Tổng hợp nhiều lần chạy → báo cáo]
```

- **BR-05** Chỉ **admin** được chạy kịch bản lỗi; mỗi lần chạy có thời hạn tối đa và tự khôi phục.
- **BR-06** Không chạy hai kịch bản đồng thời trên cùng một VM (kết quả đo bị nhiễu). Lần chạy nhiều máy khóa mọi máy nó dùng
  cho tới khi kết thúc; giữa hai lần chạy trên cùng máy phải nghỉ ít nhất 60 giây.
- **BR-07** Thời gian phát hiện chịu cận dưới bởi cấu hình (scrape interval + evaluation interval + `for` +
  `group_wait`); báo cáo phải ghi rõ các giá trị này.
- **BR-09** Sự cố có cảnh báo do một lần chạy kịch bản lỗi gây ra là **sự cố thử nghiệm**: gắn nhãn kèm liên kết tới lần
  chạy, **không** coi là báo giả (cảnh báo đã phát hiện đúng lỗi được gây ra), và không tính vào tỉ lệ báo giả. Cảnh báo thử
  `LabTestAlert` của `tools/check_lab.py --test-alert` cũng là sự cố thử nghiệm (không có lần chạy để liên kết).

## 5. Hướng phát triển

Các ý tưởng đã cân nhắc nhưng **không** làm trong phiên bản này:

- **Gộp cảnh báo liên quan vào một sự cố:** ví dụ NginxDown, EndpointDown và ServiceHighErrorRate cùng xuất hiện trên
  VM web trong vài phút thực chất là một sự cố. Cách làm có thể là gộp theo host + cửa sổ thời gian, hoặc theo quan
  hệ phụ thuộc giữa dịch vụ. Phiên bản này chỉ giảm nhiễu bằng luật *inhibit* của Alertmanager (ServiceDown chặn các
  cảnh báo endpoint/latency/error của cùng service).
- **Sửa ngưỡng từ portal** (ADR-0004): hiện portal chỉ hiển thị ngưỡng.
- **Postmortem (báo cáo sau sự cố):** mẫu ghi nguyên nhân gốc, ảnh hưởng, dòng thời gian, hành động khắc phục và việc cần
  làm, gắn với sự cố nghiêm trọng đã đóng; có thể sinh nháp từ dòng thời gian và biểu đồ quanh sự cố.
- **Trung tâm thông báo trong portal:** chuông báo cho người dùng khi được giao sự cố, sắp quá SLA, có ghi chú mới; đánh
  dấu đã đọc. Hiện chỉ có âm báo và giọng đọc trong chế độ Trình chiếu.
- **Leo thang (escalation):** sự cố quá hạn xác nhận thì tự giao cho người trực cấp 2, có lịch trực theo ca.
- **Gửi thông báo ra ngoài (Telegram, email):** thêm receiver của Alertmanager hoặc portal gửi khi có sự cố mới, được
  giao, sắp quá SLA. Ngoài phạm vi lab vì cần credential và kết nối hệ thống thật.
- **Đồng hồ SLA dừng khi chờ bên ngoài** (*pending*), lịch làm việc theo giờ hành chính: hiện SLA tính liên tục 24/7.
