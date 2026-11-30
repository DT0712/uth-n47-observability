# Định hướng giao diện Obslab Portal

> GĐ4, ghi trước khi code. Frontend GĐ6 làm theo tài liệu này; chi tiết nhỏ (khoảng cách, cỡ chữ chính xác) chốt trên giao
> diện thật ([ADR-0009](adr/0009-bo-wireframe-gd4.md)). Màn hình và dữ liệu: [kiến trúc mục 5](kien-truc-portal.md#5-màn-hình-thay-cho-wireframe), [API](api/README.md).

Tên sản phẩm hiển thị: **Obslab Portal**. Giao diện tiếng Việt, tối ưu cho màn hình ≥ 1366 px (NFR-14).

## 1. Phong cách chung

- **Nền sáng:** nền trang xám lạnh ngả lục rất nhẹ; nội dung nằm trong các **thẻ (card)** nền gần trắng, viền mảnh, bo góc
  vừa; khoảng trắng đều theo lưới 4 px.
- **Ít màu, màu có nghĩa:** giao diện chỉ dùng một thang xám pha lục và **một màu nhấn xanh ngọc**. Màu đậm chỉ dành cho
  trạng thái (UP/DOWN, mức độ sự cố), đường biểu đồ và một hành động chính. Ô KPI để nền trung tính: số là thứ nổi bật,
  không tô pastel.
- **Font không chân**, chữ xám đậm; tiêu đề thẻ cỡ vừa đậm 600, nhãn phụ nhỏ và xám nhạt hơn; số liệu quan trọng cỡ to,
  dùng chữ số tabular.
- **Icon nét mảnh** (bộ `lucide-react`, nét 1,5 px, 16–18 px), một màu theo chữ; chỉ giữ icon khi nó giải thích nghĩa.
- Chỉ có giao diện sáng ở phiên bản này.

## 2. Bộ màu và chữ (design tokens)

Khai báo thành biến CSS trong một file duy nhất (`src/styles/tokens.css`); component không ghi mã màu trực tiếp.

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--bg-page` | `#EDF1F0` | Nền trang: xám lạnh ngả lục rất nhẹ |
| `--bg-card` | `#FBFCFC` | Nền thẻ |
| `--bg-surface` | `#FFFFFF` | Thanh menu, ô nhập, bảng bên trong thẻ |
| `--bg-inset` | `#F3F6F5` | Hàng kẻ, đầu bảng, ô lồng bên trong thẻ |
| `--text` | `#16211F` | Chữ chính |
| `--text-secondary` | `#4C5B58` | Chữ phụ, nhãn điều hướng |
| `--text-muted` | `#6D7B78` | Nhãn phụ, chú thích, trục biểu đồ |
| `--line` / `--line-strong` | `rgba(20,40,37,.10)` / `18%` | Đường kẻ mảnh / viền rõ hơn khi rê chuột |
| `--brand-50` … `--brand-900` | `#F0FAF8` … `#134E4A` | Màu nhấn xanh ngọc: hành động chính, mục đang chọn, nét biểu đồ |
| `--radius-card` / `--radius-control` / `--radius-pill` | `14px` / `9px` / `999px` | Bo góc thẻ / ô điều khiển / avatar |

**Màu nhận diện đối tượng** (máy, dịch vụ) không tô kín chip nữa: chip loại đối tượng ở trang Quản trị dùng nền trung tính
và một **chấm 6 px** màu tương ứng (database cam đào `#D9692F`, app tím `#7356D6`, web xanh dương `#2D6CD2`).

**Trạng thái và mức độ** (badge nhỏ nền nhạt, chữ đậm cùng tông, luôn kèm chữ chứ không chỉ màu):

| Nhãn hiển thị | Giá trị dữ liệu | Tông màu |
|---|---|---|
| Nghiêm trọng | `severity=critical` | đỏ `#D93636` |
| Cao | `severity=warning` | cam `#E07B1F` |
| Thấp | `severity=info` | xanh ngọc `#12A39A` |
| UP / Online | `up=true` | xanh lá `#2E9E52` |
| DOWN | `up=false` | đỏ `#D93636` |
| Không rõ | `null` (mất dữ liệu) | xám `#9AA3AE` |

Các luật hiện có chỉ dùng `critical` và `warning`; `info` để sẵn.

**Màu đường biểu đồ:** mỗi đối tượng một màu cố định — monitor `#0F9F8F`, web `#2D6CD2`, db `#E8650C`, demo-app `#7356D6`,
probe `#D6336C`; đường ngưỡng nét đứt đỏ nhạt. Lưới và nhãn trục dùng màu xám của thang nền.

**Chữ:** `IBM Plex Sans` cho giao diện, `IBM Plex Mono` cho số liệu phụ/thời gian (đóng gói kèm frontend để chạy khi không
có Internet). Cỡ: 12–13 px nhãn phụ, 14 px nội dung, 16 px tiêu đề thẻ (600), 22 px tiêu đề trang, 28 px số KPI. Số dùng
`font-variant-numeric: tabular-nums`.

## 3. Khung trang

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ Obslab Portal   (Tổng quan) Máy & dịch vụ  Sự cố  Runbook  Kịch bản lỗi  Ngưỡng  Quản trị  [ND] │  thanh menu ngang
├────────────────────────────────────────────────────────────────────────────────────────┤
│ Tổng quan › Toàn bộ lab                                                   [ 1 giờ  ▾ ]  │  breadcrumb, khoảng thời gian
│ (Máy: web ✕) (Dịch vụ: nginx ✕)  (+ Lọc)                                               │  chip lọc
├──────────────────────────┬───────────────────────────────┬─────────────────────────────┤
│ cột trái                 │ cột giữa                      │ cột phải                    │  lưới 3 cột
└──────────────────────────┴───────────────────────────────┴─────────────────────────────┘
```

- **Thanh menu ngang** trên cùng, nền trắng, cao 64 px: tên "Obslab Portal" bên trái, các mục ở giữa, mục đang chọn là
  **mặt phẳng nền `--brand-50`, chữ `--brand-800`, viền `--brand-100`** (không tô kín thanh menu bằng màu đậm). Mục chỉ
  dành cho admin (Quản trị) ẩn với operator. Góc phải: ô người dùng tròn 36 px (chữ cái đầu của tên, viền mảnh), bấm ra
  menu: tên, vai trò, đổi mật khẩu, đăng xuất.
- **Dưới menu:** breadcrumb bên trái; **ô chọn khoảng thời gian** góc phải (1 giờ, 6 giờ, 24 giờ; trang chi tiết thêm 15
  phút, 7 ngày, tùy chọn); hàng **chip lọc** chọn máy/dịch vụ, chip có nút ✕ để bỏ. Bộ lọc và khoảng thời gian nằm trên URL
  (`?host=web&range=1h`) để chia sẻ link và giữ khi tải lại.
- **Lưới nội dung:** trang rộng tối đa 1600 px, đệm hai bên 32 px. Tổng quan dùng cột chính co giãn + cột phải 384 px;
  dưới 1200 px cột phải xuống dưới. Khoảng cách giữa thẻ 16 px, đệm trong thẻ 20 px.

## 4. Màn hình tổng quan

| Cột | Thẻ | Nội dung | Dữ liệu |
|---|---|---|---|
| Trên | **Dải KPI** (6 ô ngăn bằng đường kẻ mảnh trong một khung) | Mỗi ô: nhãn nhỏ, số to; không icon trang trí. Bấm vào ô thì sang trang lọc sẵn | `GET /api/overview` |
| | ↳ Máy đang giám sát | Số host đang bật | `hosts` |
| | ↳ Máy DOWN | Số host `up=false` | `hosts[].up` |
| | ↳ Cảnh báo đang bắn (đợt) | Số đợt đang firing | `open_incidents.firing` |
| | ↳ Sự cố chưa đóng | Tổng chưa đóng; ghi chú riêng số thử nghiệm | `open_incidents.total` |
| | ↳ Kịch bản lỗi đang chạy | | `faults_running` |
| | ↳ Thời gian phát hiện TB | Giây, trung bình các lần có phát hiện; chưa có thì "—" | `detection_mean_s` |
| Trái | **Chỉ số theo thời gian** | Một biểu đồ chính, tab CPU/RAM/Request/Độ trễ; nét 2 px, ghi giá trị mới nhất ở cuối đường; trục và lưới nhạt; đường ngưỡng nét đứt, chú thích khi ngưỡng nằm ngoài khung | `GET /api/overview/series` |
| | **Dịch vụ** | Mỗi dịch vụ một dòng: ô chữ cái trung tính, tên, chấm trạng thái + chữ, uptime % trong khoảng thời gian, máy chạy nó | `hosts[].services[]`, `/series` |
| | **Độ trễ** | Danh sách thanh mảnh theo ngưỡng hiện hành (xanh < 50 % ngưỡng, cam < 100 %, đỏ ≥ ngưỡng); chưa đo thì rãnh nét đứt | `/series`, `/api/thresholds` |
| | **Tình trạng máy chủ** | Bảng: máy, badge UP/DOWN, CPU/RAM/đĩa %, uptime; số chạm 90 % ngưỡng chuyển vàng, vượt ngưỡng chuyển đỏ | `hosts[]` |
| Phải | **Sự cố theo mức độ** | Donut (Nghiêm trọng / Cao / Thấp) với tổng ở giữa; bên cạnh là danh sách cảnh báo nhiều sự cố nhất kèm badge và số lượng | `GET /api/incidents` |
| | **Sự cố hiện tại** | Bảng: badge mức độ, tên cảnh báo, máy, trạng thái xử lý, mở lúc; bấm dòng sang chi tiết | `latest_incidents` |
| | **Cảnh báo hiện tại** | Danh sách các đợt đang firing: badge, tên, instance, firing từ | `GET /api/alerts?status=firing` |

- Tự làm mới mỗi 15 s (bằng chu kỳ scrape); có nút làm mới tay. Khi `metrics_available=false`: các thẻ biểu đồ và đồng hồ hiện
  "Không đọc được Prometheus", các thẻ sự cố vẫn hoạt động.
- Chip lọc máy/dịch vụ lọc mọi thẻ trên trang.

## 5. Màn hình khác

Dùng cùng khung (menu, breadcrumb, chip, khoảng thời gian) và cùng thẻ:

| Màn hình | Bố cục |
|---|---|
| Đăng nhập | Thẻ 2 nửa giữa trang: nửa trái nền xanh ngọc với logo và minh họa tủ máy chủ (đèn đứng yên), nửa phải là form; dưới 900 px chỉ còn form |
| Máy & dịch vụ (chi tiết) | Hàng ô KPI của máy (CPU, RAM, đĩa, mạng, uptime); lưới biểu đồ 2 cột; thẻ dịch vụ con; thẻ sự cố liên quan; nút "Mở Grafana" |
| Sự cố (danh sách) | Chip lọc trạng thái/mức độ/máy/cảnh báo; một thẻ bảng rộng, phân trang |
| Sự cố (chi tiết) | 2 cột: trái là thông tin + các đợt cảnh báo + dòng thời gian + nút thao tác (Xác nhận, Ghi chú, Báo giả, Đóng); phải là runbook |
| Runbook | Danh sách bên trái, nội dung Markdown bên phải |
| Kịch bản lỗi | Thẻ form chạy (admin); thẻ lần chạy đang hoạt động với đồng hồ đếm và các cảnh báo đã nhận; bảng lịch sử với thời gian phát hiện; nút xuất CSV/Markdown |
| Ngưỡng | Bảng: tên, giá trị, badge provisional/baselined, cơ sở |
| Quản trị | Tab: Máy & dịch vụ, Người dùng, Nhật ký thao tác; mỗi tab một thẻ bảng + form trong hộp thoại |

## 6. Thành phần dùng lại

`AppHeader` (menu ngang, ô người dùng), `PageToolbar` (tiêu đề, mốc cập nhật, chip lọc, khoảng thời gian), `Card`, `KpiTile`,
`StatusBadge`, `SeverityBadge`, `IncidentStatusBadge`, `LineChartCard`, `DonutCard`, `Pagination`, `Toast`, `StatusPanel`.
Thư viện biểu đồ: **Apache ECharts 5.5** (đóng gói theo nhu cầu: line, pie, markLine), màu đọc từ token CSS.

## 7. Khả năng tiếp cận

- Màu không phải kênh duy nhất: badge luôn có chữ, chấm trạng thái kèm chữ "Online"/"DOWN".
- Tương phản chữ trên nền ≥ 4,5 : 1 (chữ đậm trên nền badge nhạt; chữ `--text` trên nền thẻ).
- Điều hướng được bằng bàn phím; ô focus có viền rõ.
- Đang tải: skeleton (`role="status"`, nhãn "Đang tải …") giữ đúng bố cục; tắt nhấp nháy khi người dùng chọn giảm chuyển động.
- Kết quả thao tác: toast góc dưới phải (thành công `aria-live="polite"`, 4 s; lỗi `role="alert"`, 8 s, có nút đóng).
  Lỗi cần sửa trong form vẫn hiện tại form.
- Lỗi giao diện: `ErrorBoundary` hiện thông báo và nút tải lại thay vì trắng trang; đường dẫn sai có trang 404.
- Tiêu đề tab theo trang (`Sự cố #12 NginxDown · Obslab Portal`); favicon cùng hình logo.

## 7b. Màu chủ đạo, nút, bảng (từ 29/11/2026, cập nhật 30/11/2026)

- Màu chủ đạo **xanh ngọc** (`--brand-50` … `--brand-900`, đồng bộ ảnh nền trang đăng nhập): mục menu và tab đang chọn
  (nền nhạt, không tô đặc), nút chính, dải tiêu đề trang. Mọi màu nằm trong `tokens.css`; component chỉ dùng biến.
- Nút: `btn` (phụ, viền xám), `btn-primary` (chính, xanh ngọc đặc), `btn-danger` (viền và chữ đỏ, nền đỏ nhạt khi rê
  chuột); cỡ `btn-sm`, `btn-xs`; icon lucide 12–16 px trước chữ. Chữ nút đậm 500, không 600.
- Bảng quản trị `table-pro`: đầu bảng nền `--bg-inset` chữ xám, rê chuột tô sáng, đường kẻ liền; chip monospace cho
  IP/nhãn; **chip loại dịch vụ trung tính + chấm màu 6 px** (database cam, app tím, web xanh dương); chip vai trò, trạng
  thái và loại thao tác giữ nền nhạt cùng tông; chấm tròn tên máy cùng màu biểu đồ (monitor xanh ngọc, web xanh dương,
  db cam).
- Nền trang phẳng màu xám lạnh ngả lục, không họa tiết, không quầng màu.

## 7a. Màn hình 1366 px

- Kiểm ở 1366 × 768: không cuộn ngang, không thẻ nào tràn. Tổng quan giữ cột chính + cột phải 384 px; dưới 1200 px cột
  phải xuống dưới. Dải KPI 6 ô → 3 ô × 2 hàng (≤ 1279 px) → 2 ô × 3 hàng (≤ 899 px), đường ngăn chuyển theo hàng.
- Ô số trong bảng ở cột hẹp được xuống dòng, thời gian và tiêu đề cột thì không. Cột `hide-sm` (đĩa, uptime) ẩn dưới
  720 px.
- Không còn chế độ Trình chiếu: chữ dùng `rem` nên vẫn to theo cài đặt cỡ chữ của trình duyệt.

## 7c. Tinh chỉnh giao diện (30/11/2026)

Hướng: **bảng điều khiển phòng máy — điềm tĩnh, chính xác, như mặt đồng hồ**. Phần chrome (menu, thẻ, nút) im lặng; phần
dữ liệu là chỗ duy nhất có màu và chi tiết.

- **Bố cục:** dải KPI 6 ô thành một khối đọc số duy nhất (một khung, ngăn bằng đường kẻ), bỏ icon trang trí khỏi ô KPI.
- **Màu:** bỏ pastel khỏi ô KPI và chip loại đối tượng; chỉ còn một thang xám pha lục, một màu nhấn xanh ngọc, màu trạng
  thái và màu cố định theo đối tượng trên biểu đồ.
- **Chữ:** IBM Plex Sans/Mono, đậm tối đa 600; bỏ letter-spacing âm trên chữ nhỏ; cỡ nhỏ dưới 12 px được nâng lên 12 px
  (nhãn bảng, chip, nhật ký).
- **Khoảng cách:** thẻ đệm 20 px, trang đệm 32 px, hàng bảng 10 px, mọi khoảng cách về lưới 4 px.
- **Chi tiết:** bo góc theo cấp (ô điều khiển 9, thẻ 14, hộp thoại 16); badge không còn hình viên thuốc; logo dùng màu chữ
  than thay vì xanh navy rời thang màu; biểu đồ một đường ghi giá trị mới nhất ở cuối nét; ngưỡng ngoài khung có chú thích.
- **Chuyển động:** một đường cong `--ease`, 140–200 ms cho rê chuột/focus; bỏ đèn nhấp nháy vô hạn ở trang đăng nhập.

## 8. API cần bổ sung cho bố cục này

Đã thêm vào [openapi.yaml](api/openapi.yaml):
- `Overview.faults_running`, `Overview.detection_mean_s`.
- `GET /api/overview/series?range=1h|6h|24h&host=&service=`: chuỗi thời gian gộp cho cột giữa và thẻ độ trễ/uptime, một lần
  gọi thay vì mỗi biểu đồ một lần (nhẹ cho Prometheus, cache 15 s).
- Tham số lọc `host`, `service` cho `GET /api/overview`.
