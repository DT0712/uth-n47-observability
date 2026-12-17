# Đặc tả use case chi tiết

Đặc tả bảy nhóm use case chính. Danh sách đầy đủ UC01–UC18 và sơ đồ tổng thể ở [use-case.md](use-case.md); quy tắc nghiệp vụ
BR-01…BR-09 ở [nghiep-vu.md](nghiep-vu.md#4-quy-trình-nghiệp-vụ). Mã lỗi, giới hạn và tên API dưới đây lấy từ code hiện tại
(`portal/backend/app/`).

| Mục | Use case | Mã |
|---|---|---|
| [1](#1-đăng-nhập-uc01) | Đăng nhập | UC01 |
| [2](#2-xem-tổng-quan-uc02) | Xem tổng quan | UC02 |
| [3](#3-xử-lý-sự-cố-uc05-uc06-uc07-uc09-uc10) | Xử lý sự cố | UC05, UC06, UC07, UC09, UC10 |
| [4](#4-đánh-dấu-báo-giả-uc08) | Đánh dấu báo giả | UC08 |
| [5](#5-nhận-webhook-cảnh-báo-uc12) | Nhận webhook cảnh báo | UC12 |
| [6](#6-chạy-kịch-bản-lỗi-uc16) | Chạy kịch bản lỗi | UC16 |
| [7](#7-quản-lý-người-dùng-uc14) | Quản lý người dùng | UC14 |

Quan hệ giữa các use case này:

```mermaid
flowchart LR
  OP([Operator])
  AD([Admin])
  AM([Alertmanager])
  VM([VM web, db])
  PR([Prometheus])
  subgraph P["Obslab Portal"]
    U1(["UC01 Đăng nhập"])
    U2(["UC02 Xem tổng quan"])
    U5(["UC05–07, 09, 10 Xử lý sự cố"])
    U8(["UC08 Đánh dấu báo giả"])
    U12(["UC12 Nhận webhook"])
    U16(["UC16 Chạy kịch bản lỗi"])
    U14(["UC14 Quản lý người dùng"])
  end
  AD -. "kế thừa" .-> OP
  OP --- U1 & U2 & U5
  AD --- U16 & U14
  AM --- U12
  U2 --- PR
  U16 --- VM & PR
  U8 -. "extend" .-> U5
  U12 -. "tạo, cập nhật sự cố" .-> U5
  U12 -. "khớp cảnh báo" .-> U16
```

Điều kiện chung: mọi use case trừ UC01 và UC12 cần phiên đăng nhập còn hạn. Nếu không, API trả 401 (`not_authenticated`,
`token_expired` hoặc `account_disabled`) và giao diện quay về trang đăng nhập. Operator gọi API của admin nhận 403 `forbidden`.

## 1. Đăng nhập (UC01)

| Mục | Nội dung |
|---|---|
| Tác nhân | Operator, Admin |
| Mục đích | Vào portal với đúng vai trò |
| Kích hoạt | Mở portal khi chưa có phiên, hoặc phiên hết hạn |
| Tiền điều kiện | Tài khoản đã được tạo và chưa bị khóa. Cặp (tên đăng nhập, IP) không trong thời gian tạm khóa |
| Hậu điều kiện (thành công) | Có JWT hạn 60 phút (`PORTAL_JWT_EXPIRE_MINUTES`); `last_login_at` được cập nhật; nhật ký có dòng `login` |
| Hậu điều kiện (thất bại) | Không có phiên; nhật ký có dòng `login_failed`, và `login_locked` nếu lần sai này làm tạm khóa |
| Quy tắc BR | Không có BR riêng. Ràng buộc từ FR-P01, FR-P02, NFR-02 |
| API | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/password` |

**Luồng chính**

1. Người dùng mở một trang của portal. Giao diện chuyển về `/dang-nhap` và nhớ trang định vào.
2. Người dùng nhập tên đăng nhập, mật khẩu rồi bấm Đăng nhập.
3. Backend kiểm cặp (tên, IP) có đang bị tạm khóa không.
4. Backend so mật khẩu với băm bcrypt và kiểm tài khoản còn hoạt động.
5. Backend xóa bộ đếm sai, ghi nhật ký, trả JWT và thông tin người dùng.
6. Giao diện lưu token trong `sessionStorage` và mở trang định vào ban đầu (mặc định là Tổng quan).

**Luồng thay thế và ngoại lệ**

| Mã | Tại bước | Điều kiện | Xử lý |
|---|---|---|---|
| 1a | 2 | Thiếu tên hoặc mật khẩu | Giao diện nhắc nhập đủ, không gọi API |
| 1b | 3 | Cặp (tên, IP) đang tạm khóa | 429 `too_many_login_attempts` kèm `Retry-After`; không kiểm mật khẩu; giao diện đếm ngược và khóa nút |
| 1c | 4 | Sai tên, sai mật khẩu hoặc tài khoản bị khóa | Chờ 1 giây rồi trả 401 `invalid_credentials`, cùng một thông báo cho cả ba trường hợp |
| 1d | 4 | Sai lần thứ 5 trong 5 phút | Tạm khóa cặp (tên, IP) 5 phút, trả 429. IP khác vẫn đăng nhập được bằng tài khoản này |
| 1e | 2 | Mất kết nối tới portal | Giao diện báo lỗi kết nối bằng tiếng Việt |
| 1f | sau 6 | Token hết hạn, hoặc tài khoản bị khóa giữa phiên | Request kế tiếp nhận 401, giao diện quay về đăng nhập |
| 1g | sau 6 | Người dùng đăng xuất | Giao diện xóa token. Backend chỉ ghi nhật ký `logout`, token cũ vẫn có giá trị tới khi hết hạn |

## 2. Xem tổng quan (UC02)

| Mục | Nội dung |
|---|---|
| Tác nhân | Operator (Admin kế thừa); Prometheus là nguồn số liệu |
| Mục đích | Biết ngay máy nào, dịch vụ nào có vấn đề và còn bao nhiêu sự cố chưa đóng |
| Kích hoạt | Đăng nhập xong, hoặc chọn "Tổng quan" |
| Tiền điều kiện | Đã đăng nhập; có ít nhất một máy `enabled` trong danh mục (3 VM được nạp sẵn) |
| Hậu điều kiện | Không đổi dữ liệu |
| Quy tắc BR | BR-09: ô "Sự cố đang mở" ghi riêng số sự cố thử nghiệm |
| API | `GET /api/overview`, `GET /api/overview/series`, `GET /api/incidents`, `GET /api/alerts` |

**Luồng chính**

1. Người dùng mở trang Tổng quan.
2. Backend lấy danh mục máy và dịch vụ từ CSDL, rồi đọc UP/DOWN, CPU, RAM, đĩa, mạng, uptime và kết quả probe từ Prometheus.
3. Backend ghép với số sự cố chưa đóng, 10 sự cố mới nhất, số kịch bản lỗi đang chạy và thời gian phát hiện trung bình 24 giờ qua.
4. Giao diện hiện các ô KPI, biểu đồ, trạng thái dịch vụ, bảng máy chủ và sự cố.
5. Giao diện tự tải lại mỗi 15 giây.

**Luồng thay thế và ngoại lệ**

| Mã | Tại bước | Điều kiện | Xử lý |
|---|---|---|---|
| 2a | 1 | Chọn máy, dịch vụ hoặc khoảng 1 giờ, 6 giờ, 24 giờ | Bộ lọc ghi lên URL và gửi kèm API |
| 2b | 2 | Prometheus không trả lời trong 5 giây | Vẫn trả 200 với `metrics_available = false`. Chỉ số để trống, số sự cố vẫn đúng vì lấy từ CSDL |
| 2c | 2 | Một máy mất dữ liệu | Chỉ số của máy đó là `null`, trạng thái hiện không rõ hoặc DOWN, máy khác không bị ảnh hưởng |
| 2d | 4 | Bấm một ô KPI | Mở trang tương ứng ([sơ đồ điều hướng](../02-thiet-ke/sitemap.md#3-luồng-điều-hướng-chính)) |

Kết quả truy vấn Prometheus được nhớ 15 giây, nên nhiều người mở trang cùng lúc không làm tăng tải.

## 3. Xử lý sự cố (UC05, UC06, UC07, UC09, UC10)

| Mục | Nội dung |
|---|---|
| Tác nhân | Operator (Admin kế thừa) |
| Mục đích | Tiếp nhận, xử lý theo runbook và đóng sự cố kèm kết luận |
| Kích hoạt | Có sự cố mới trên trang Tổng quan hoặc trang Sự cố |
| Tiền điều kiện | Đã đăng nhập; sự cố tồn tại và chưa đóng |
| Hậu điều kiện (thành công) | Sự cố `closed`, có người đóng, thời điểm và kết luận; mỗi thao tác có một dòng trong `incident_events` và `audit_log` |
| Hậu điều kiện (bị từ chối) | Sự cố giữ nguyên trạng thái |
| Quy tắc BR | BR-01, BR-02, BR-08, BR-09 |
| API | `GET /api/incidents`, `GET /api/incidents/{id}`, `POST …/acknowledge`, `POST …/notes`, `POST …/close`, `GET /api/runbooks/{alertname}` |

**Luồng chính**

1. Operator mở trang Sự cố. Danh sách mặc định hiện sự cố chưa đóng, lọc được theo trạng thái, mức độ, máy, cảnh báo, thời gian.
2. Operator mở một sự cố. Trang chi tiết hiện các đợt cảnh báo, dòng thời gian, runbook đúng `alertname` và nút mở Grafana.
3. Operator bấm Xác nhận. Sự cố chuyển `open` → `acknowledged`, ghi người và thời điểm.
4. Operator xử lý theo runbook và thêm ghi chú (1–5000 ký tự), có thể nhiều lần.
5. Alertmanager gửi resolved cho mọi đợt. Cờ `firing` của sự cố thành `false` ([UC12](#5-nhận-webhook-cảnh-báo-uc12)).
6. Operator bấm Đóng và nhập kết luận (5–5000 ký tự). Sự cố chuyển `closed`.

```mermaid
flowchart TD
  S([Mở chi tiết sự cố]) --> A{status = open?}
  A -- đúng --> B[Xác nhận: ghi người, thời điểm]
  A -- "đã xác nhận" --> C
  B --> C[Làm theo runbook, thêm ghi chú]
  C --> D{Có vấn đề thật?}
  D -- không --> E["Đánh dấu báo giả + lý do (UC08)"]
  D -- có --> F{Còn đợt firing?}
  F -- còn --> C
  F -- "hết, mọi đợt resolved" --> G[Đóng, nhập kết luận]
  E --> G
  G --> Z([status = closed, không mở lại])
```

**Luồng thay thế và ngoại lệ**

| Mã | Tại bước | Điều kiện | Xử lý |
|---|---|---|---|
| 3a | 3 | Người khác đã xác nhận trước | 409 `incident_not_open`. Giao diện hiện nguyên thông báo của backend |
| 3b | 3 | Operator đóng thẳng, không xác nhận | Cho phép: chuyển `open` → `closed` nếu đạt điều kiện bước 6 |
| 3c | 6 | Còn đợt firing và chưa đánh dấu báo giả | Nút Đóng bị tắt; gọi thẳng API thì nhận 409 `incident_still_firing` (BR-01) |
| 3d | 3, 4, 6 | Sự cố đã đóng | 409 `incident_closed` |
| 3e | 4, 5 | Cảnh báo kích hoạt lại khi sự cố chưa đóng | Đợt mới gắn vào sự cố này, trạng thái xử lý giữ nguyên (BR-08) |
| 3f | sau 6 | Cảnh báo kích hoạt lại sau khi đóng | Tạo sự cố mới. Sự cố đã đóng không mở lại (BR-08) |
| 3g | 2 | Sự cố do kịch bản lỗi gây ra | Hiện nhãn thử nghiệm và liên kết tới lần chạy. Quy trình xử lý không đổi (BR-09) |
| 3h | 3, 4, 6 | Hai người thao tác cùng lúc | Backend khóa dòng sự cố (`SELECT … FOR UPDATE`), người sau nhận trạng thái mới nhất |

## 4. Đánh dấu báo giả (UC08)

| Mục | Nội dung |
|---|---|
| Tác nhân | Operator (Admin kế thừa) |
| Mục đích | Ghi nhận cảnh báo không phản ánh vấn đề thật, làm căn cứ xem lại ngưỡng |
| Kích hoạt | Kiểm tra theo mục "Phân biệt báo giả" của runbook và thấy không có lỗi thật |
| Tiền điều kiện | Đã đăng nhập; sự cố chưa đóng |
| Hậu điều kiện | `is_false_positive = true` kèm lý do; có sự kiện `false_positive` và dòng nhật ký. Trạng thái xử lý **không** đổi: phải đóng riêng |
| Quy tắc BR | BR-04 (bắt buộc lý do), BR-01 (được đóng dù còn firing), BR-02, BR-09 |
| API | `POST /api/incidents/{id}/false-positive`, `GET /api/reports/false-positives` |

**Luồng chính**

1. Từ trang chi tiết sự cố, operator chọn Đánh dấu báo giả.
2. Operator nhập lý do (5–2000 ký tự).
3. Backend khóa dòng sự cố, kiểm chưa đóng, lưu lý do, ghi sự kiện và nhật ký.
4. Nút Đóng được bật kể cả khi cảnh báo còn firing. Operator đóng sự cố kèm kết luận.

**Luồng thay thế và ngoại lệ**

| Mã | Tại bước | Điều kiện | Xử lý |
|---|---|---|---|
| 4a | 2 | Lý do ngắn hơn 5 ký tự | Giao diện chặn; API trả 422 `validation_error`. CSDL có `CHECK` chặn lý do rỗng |
| 4b | 3 | Sự cố đã đóng | 409 `incident_closed` |
| 4c | 2 | Đánh dấu lại để sửa lý do | Cho phép khi chưa đóng: lý do mới thay lý do cũ, dòng thời gian giữ cả hai |
| 4d | 1 | Sự cố thử nghiệm (do kịch bản lỗi) | Không phải báo giả. Báo cáo tỉ lệ báo giả loại sự cố này khỏi cả tử số và mẫu số (BR-09) |

Phiên bản này không có thao tác bỏ đánh dấu báo giả.

## 5. Nhận webhook cảnh báo (UC12)

| Mục | Nội dung |
|---|---|
| Tác nhân | Alertmanager (hệ thống) |
| Mục đích | Biến cảnh báo thành đợt cảnh báo và sự cố, không trùng, không mất |
| Kích hoạt | Alertmanager gửi nhóm cảnh báo firing hoặc resolved sau `group_wait` 5 giây, hoặc gửi nhắc lại sau 1 giờ |
| Tiền điều kiện | Alertmanager có đúng token `PORTAL_WEBHOOK_TOKEN`; payload theo định dạng webhook phiên bản 4 |
| Hậu điều kiện | Payload gốc nằm trong `webhook_receipts`; đợt cảnh báo và sự cố được tạo hoặc cập nhật; cờ `firing` của sự cố đúng với các đợt |
| Quy tắc BR | BR-03, BR-08, BR-09 |
| API | `POST /api/webhooks/alertmanager` |

**Luồng chính**

1. Alertmanager gửi payload kèm `Authorization: Bearer`.
2. Backend kiểm token, rồi kiểm định dạng payload.
3. Backend lấy thời điểm nhận (T1), lưu payload thô cùng mã SHA-256.
4. Với mỗi cảnh báo firing chưa có cặp `(fingerprint, startsAt)`, backend tạo đợt mới (BR-03).
5. Backend gắn đợt vào sự cố chưa đóng cùng `(alertname, instance)`, không có thì tạo sự cố `open` (BR-08).
6. Nếu có lần chạy kịch bản lỗi đang hoạt động, backend khớp đợt mới với lần chạy và gắn nhãn thử nghiệm khi phù hợp (BR-09).
7. Backend trả 200 kèm số đợt, số sự cố đã tạo hoặc cập nhật.

```mermaid
flowchart TD
  A([POST webhook]) --> B{Đúng token?}
  B -- sai --> X1[401 invalid_webhook_token]
  B -- đúng --> C{Đúng định dạng v4?}
  C -- sai --> X2[422 validation_error]
  C -- đúng --> D{SHA-256 đã có?}
  D -- có --> X3[200 duplicate = true, không đổi gì]
  D -- chưa --> E[Lưu webhook_receipts]
  E --> F{"Đã có đợt (fingerprint, startsAt)?"}
  F -- "có, vẫn firing" --> G[Cập nhật last_received_at]
  F -- "có, nay resolved" --> H[Đóng đợt, tính lại firing của sự cố]
  F -- chưa --> I[Tạo đợt]
  I --> J{"Có sự cố chưa đóng cùng (alertname, instance)?"}
  J -- có --> K[Gắn đợt vào sự cố]
  J -- không --> L[Tạo sự cố open]
  K --> M[Đợt firing: khớp lần chạy kịch bản lỗi]
  L --> M
  G --> Z([200])
  H --> Z
  M --> Z
```

**Luồng thay thế và ngoại lệ**

| Mã | Tại bước | Điều kiện | Xử lý |
|---|---|---|---|
| 5a | 2 | Thiếu hoặc sai token | 401 `invalid_webhook_token`, không lưu gì |
| 5b | 2 | Payload sai định dạng | 422 `validation_error` |
| 5c | 3 | Payload giống hệt lần trước | 200 với `duplicate = true`, không xử lý lại |
| 5d | 4 | Đợt đã có, vẫn firing | Chỉ cập nhật `last_received_at` |
| 5e | 4 | Đợt đã có, nay resolved | Đóng đợt, tính lại `firing` của sự cố, ghi sự kiện. Sự cố không tự đóng (BR-01) |
| 5f | 4 | Resolved của đợt chưa từng thấy (portal tắt lúc firing) | Tạo đợt đã resolved, dòng thời gian ghi là nhận muộn |
| 5g | 4–6 | Một cảnh báo trong nhóm bị lỗi | Chỉ hoàn tác cảnh báo đó (savepoint), đếm vào `errors`. Các cảnh báo khác và payload thô vẫn được lưu |
| 5h | 5 | Hai webhook cùng tạo một sự cố | Chỉ mục duy nhất chặn bản thứ hai; backend đọc lại sự cố vừa có và gắn vào |

Sơ đồ tuần tự: [so-do-tuan-tu.md, mục 2](../02-thiet-ke/so-do-tuan-tu.md#2-nhận-webhook-cảnh-báo).

## 6. Chạy kịch bản lỗi (UC16)

| Mục | Nội dung |
|---|---|
| Tác nhân | Admin; VM web, db nhận lệnh; Prometheus và Alertmanager phát hiện |
| Mục đích | Gây lỗi có kiểm soát để chứng minh cảnh báo hoạt động và đo thời gian phát hiện |
| Kích hoạt | Admin điền form "Chạy kịch bản lỗi", chạy một mẫu trong Thư viện, hoặc chạy lại một lần chạy cũ |
| Tiền điều kiện | Đã đăng nhập bằng admin; lab không bị khóa; các máy liên quan rảnh và đã nghỉ đủ 60 giây từ lần gỡ lỗi gần nhất |
| Hậu điều kiện (thành công) | Lỗi đã gỡ trên VM; khóa máy đã nhả; lần chạy `completed` có T0, các cảnh báo khớp và thời gian phát hiện |
| Hậu điều kiện (thất bại, bị hủy) | Lỗi đã gỡ, hoặc VM tự gỡ khi hết hạn; lần chạy có `valid = false` kèm lý do |
| Quy tắc BR | BR-05, BR-06, BR-07, BR-09 |
| API | `GET /api/faults/scenarios`, `GET /api/faults/preflight`, `POST /api/faults/runs`, `GET /api/faults/runs/{id}`, `POST …/stop`, `POST /api/faults/emergency-stop` |

**Luồng chính**

1. Admin chọn lỗi, máy, tham số; hoặc chọn một mẫu. Chế độ `measure` gồm đúng một bước và được tính thống kê, `explore` tối đa 8 bước và không tính.
2. Portal hiện danh sách điều kiện đo của từng máy: lab không khóa, máy rảnh, đã nghỉ đủ, Prometheus đánh giá luật kịp giờ, đồng hồ khớp, không có cảnh báo đang hoạt động.
3. Trên lab thật, admin gõ lại đúng tên mọi máy sẽ bị gây lỗi và bấm chạy.
4. Backend kiểm lại tên máy, tham số và điều kiện, tạo lần chạy và khóa các máy.
5. Backend gửi lệnh qua SSH bị giới hạn, ghi T0 theo đồng hồ monitor, trả 202. Các bước sau được gây khi tới giờ.
6. Alertmanager gửi cảnh báo ([UC12](#5-nhận-webhook-cảnh-báo-uc12)). Backend khớp vào bước và tính thời gian phát hiện T1 − T0.
7. Tác vụ nền gỡ lỗi sau khi nhận cảnh báo gốc 30 giây, hoặc khi hết thời gian giữ.
8. Backend chờ resolved (tối đa 180 giây), kết thúc lần chạy và nhả khóa máy. Ba phút sau khi gỡ lỗi, số liệu ảnh hưởng được chốt.

**Luồng thay thế và ngoại lệ**

| Mã | Tại bước | Điều kiện | Xử lý |
|---|---|---|---|
| 6a | 4 | Thiếu hoặc sai tên máy xác nhận | 422 `host_confirm_required`; nhật ký `fault_start` ghi `rejected` |
| 6b | 4 | Tham số ngoài giới hạn, bước chồng nhau trên cùng máy, quá 8 bước hoặc quá 1800 giây | 422 `validation_error`, chỉ rõ trường của từng bước. Không gọi VM |
| 6c | 4 | Lab đang khóa, máy bận, chưa nghỉ đủ | 409 `lab_locked`, `fault_host_busy` (BR-06), `fault_cooldown` |
| 6d | 4 | Trễ luật, lệch đồng hồ hoặc đang có cảnh báo | Vẫn chạy nhưng `valid = false` kèm lý do. Nếu yêu cầu `require_clean` thì trả 409 `fault_preflight_failed` |
| 6e | 5 | VM từ chối lệnh | 409 `fault_vm_refused`; lần chạy `failed`, gỡ các bước đã gây |
| 6f | 5 | Không kết nối được VM | 503 `vm_unreachable`; gửi lệnh gỡ cho chắc; lần chạy `failed` |
| 6g | 7 | Hết thời gian giữ mà chưa có cảnh báo gốc | Gỡ lỗi, `stop_reason = not_detected`, thời gian phát hiện để trống |
| 6h | 5–7 | Admin bấm Dừng | Gỡ lỗi ngay, `stop_reason = admin_stopped` |
| 6i | 5–7 | Admin dừng khẩn cấp (nút hoặc Ctrl+Shift+X) | Gửi `recover` song song tới mọi VM, hủy mọi lần chạy đang gây lỗi |
| 6j | 5–7 | Mất Prometheus quá 60 giây, hoặc quá tổng thời gian 30 giây | Đếm ngược 15 giây rồi tự hủy. Điều kiện hết trước đó thì chạy tiếp |
| 6k | 5–7 | Chỉ `explore`: điểm ảnh hưởng chạm ngưỡng (mặc định 70), hoặc cảnh báo critical ở máy ngoài phạm vi | Như 6j. Bỏ qua nếu có lần chạy khác trùng thời gian |
| 6l | 7 | VM không trả lời khi gỡ | Thử lại mỗi 2 giây. Timer trên VM tự gỡ khi hết `hold_s + 60` giây (BR-05). Admin có thể nhả khóa máy bằng tay, kèm lý do |
| 6m | 5–8 | Backend khởi động lại giữa chừng | Khi khởi động, backend hỏi trạng thái VM, gỡ lỗi còn sót, đánh dấu `valid = false` |

Operator xem được mọi lần chạy và báo cáo nhưng không có nút gây lỗi; gọi thẳng API thì nhận 403.
Chi tiết cơ chế an toàn: [kiến trúc portal, mục 9](../02-thiet-ke/kien-truc-portal.md#9-cơ-chế-an-toàn-của-kịch-bản-lỗi).

## 7. Quản lý người dùng (UC14)

| Mục | Nội dung |
|---|---|
| Tác nhân | Admin |
| Mục đích | Cấp, khóa tài khoản và gán vai trò |
| Kích hoạt | Mở Quản trị → Người dùng |
| Tiền điều kiện | Đã đăng nhập bằng admin |
| Hậu điều kiện | Tài khoản được tạo hoặc đổi; thay đổi có hiệu lực từ request kế tiếp của người đó; nhật ký có dòng `create` hoặc `update`, không chứa mật khẩu |
| Quy tắc BR | Không có BR riêng. Ràng buộc từ FR-P16, FR-P17, NFR-02, NFR-03. Luôn còn ít nhất một admin đang hoạt động |
| API | `GET /api/users`, `POST /api/users`, `PATCH /api/users/{id}`, `GET /api/audit` |

**Luồng chính**

1. Admin mở danh sách người dùng.
2. Admin chọn thêm người dùng, nhập tên đăng nhập (3–64 ký tự `a-z 0-9 _ . -`), mật khẩu (8–128 ký tự) và vai trò.
3. Backend kiểm trùng tên, băm mật khẩu bằng bcrypt, lưu tài khoản và ghi nhật ký.
4. Danh sách hiện tài khoản mới.

**Luồng thay thế và ngoại lệ**

| Mã | Tại bước | Điều kiện | Xử lý |
|---|---|---|---|
| 7a | 2 | Đổi vai trò, khóa hoặc mở khóa tài khoản | `PATCH`. Vai trò và trạng thái được đọc lại từ CSDL ở mỗi request, nên có hiệu lực ngay dù token còn hạn |
| 7b | 2 | Đặt lại mật khẩu cho người khác | Nhật ký chỉ ghi "đặt lại". Token cũ của người đó vẫn dùng được tới khi hết hạn |
| 7c | 3 | Trùng tên đăng nhập | 409 `duplicate` |
| 7d | 2 | Tên hoặc mật khẩu sai định dạng | 422 `validation_error` |
| 7e | 7a | Admin tự khóa hoặc tự hạ vai trò | 409 `self_modification` |
| 7f | 7a | Khóa hoặc hạ admin đang hoạt động cuối cùng | 409 `last_admin` |
| 7g | 1 | Operator mở trang Quản trị | Giao diện đưa về Tổng quan; API trả 403 |

Portal không có chức năng xóa người dùng: chỉ khóa, để nhật ký và dòng thời gian sự cố còn tên người thực hiện.
