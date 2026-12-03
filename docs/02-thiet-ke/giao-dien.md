# Định hướng giao diện Obslab Portal

> GĐ4, ghi trước khi code. Frontend GĐ6 làm theo tài liệu này; chi tiết nhỏ (khoảng cách, cỡ chữ chính xác) chốt trên giao
> diện thật ([ADR-0009](adr/0009-bo-wireframe-gd4.md)). Màn hình và dữ liệu: [kiến trúc mục 5](kien-truc-portal.md#5-màn-hình-thay-cho-wireframe), [API](api/README.md).

Tên sản phẩm hiển thị: **Obslab Portal**. Giao diện tiếng Việt, tối ưu cho màn hình ≥ 1366 px (NFR-14).

## 1. Phong cách chung

- **Hai chế độ hiển thị (Light / Dark Mode):**
  - **Chế độ sáng (Light Mode):** nền trang xám lạnh ngả lục nhẹ (`#f1f4f3`); nội dung nằm trong các **thẻ (card)** nền trắng (`#ffffff`), viền mảnh, bo góc 14 px; khoảng trắng đều theo lưới 4 px.
  - **Chế độ ca đêm (Dark Mode - phong cách Vercel / Geist):** nền pitch-black (`#000000`), thẻ và bề mặt tối than chì (`#0a0a0a`), viền hairline tinh xảo (`rgba(255, 255, 255, 0.08)` đến `0.16`), chữ trắng trung tính sắc nét (`#ededed`, `#a1a1a1`, `#707070`), badge translucent mờ không chói mắt. Hỗ trợ phím tắt `T` chuyển đổi nhanh.
- **Ít màu, màu có nghĩa:** giao diện chỉ dùng thang trung tính và **một màu nhấn xanh ngọc kỹ thuật** (`--brand-600` đến `--brand-800`). Màu đậm chỉ dành cho trạng thái (UP/DOWN, mức độ sự cố), đường biểu đồ và một hành động chính. Ô KPI để nền trung tính: số là thứ nổi bật, không tô pastel.
- **Font chữ:** Font không chân hiện đại **Lexend** cho toàn bộ giao diện (tiêu đề, nhãn, nút bấm, bảng biểu); **IBM Plex Mono** cho số liệu kỹ thuật, thời gian, nhãn máy/IP (đóng gói sẵn, chạy offline). Số liệu dùng chữ số tabular (`tabular-nums`).
- **Icon nét mảnh:** Bộ `lucide-react`, nét 1,5 px, kích thước 16–18 px, màu theo vai trò ngữ nghĩa (secondary/muted).

## 2. Bộ màu và chữ (design tokens)

Khai báo thành biến CSS trong một file duy nhất (`src/styles/tokens.css`); component không ghi mã màu trực tiếp.

| Token | Giá trị (Light) | Giá trị (Dark - Vercel) | Dùng cho |
|---|---|---|---|
| `--bg-page` | `#f1f4f3` | `#000000` | Nền trang toàn hệ thống |
| `--bg-card` | `#ffffff` | `#0a0a0a` | Nền thẻ dữ liệu |
| `--bg-surface` | `#ffffff` | `#0a0a0a` | Bề mặt menu, ô nhập, bảng trong thẻ |
| `--bg-sidebar` | `#ffffff` | `#000000` | Nền sidebar điều hướng bên trái |
| `--bg-inset` | `#f4f7f6` | `#171717` | Hàng kẻ, đầu bảng, ô lồng bên trong thẻ |
| `--text` | `#0f1716` | `#ededed` | Chữ chính |
| `--text-secondary` | `#3f4e4b` | `#a1a1a1` | Chữ phụ, nhãn điều hướng |
| `--text-muted` | `#647471` | `#707070` | Nhãn phụ, chú thích, trục biểu đồ |
| `--line` / `--line-strong` | `rgba(20,40,37,.10)` / `18%` | `rgba(255,255,255,.08)` / `16%` | Đường kẻ mảnh / viền rõ hơn khi hover hoặc focus |
| `--brand-50` … `--brand-900` | `#f0fdf9` … `#134e4a` | `#171717` … `#99f6e4` | Điểm nhấn xanh ngọc: hành động chính, mục đang chọn, nét biểu đồ |
| `--radius-card` / `--radius-control` | `14px` / `8px` | `14px` / `8px` | Bo góc thẻ / ô điều khiển, dropdown, nút |

**Màu nhận diện đối tượng** (máy, dịch vụ): chip loại đối tượng ở trang Quản trị dùng nền trung tính và một **chấm 6 px** màu tương ứng (database cam đào `#D9692F`, app tím `#7356D6`, web xanh dương `#2D6CD2`).

**Trạng thái và mức độ** (badge nhỏ nền nhạt hoặc translucent, chữ đậm cùng tông, luôn kèm chữ):

| Nhãn hiển thị | Giá trị dữ liệu | Tông màu Light | Tông màu Dark (Translucent) |
|---|---|---|---|
| Nghiêm trọng | `severity=critical` | đỏ `#dc2626` / nền `#fee2e2` | đỏ `#f87171` / `rgba(239, 68, 68, 0.12)` |
| Cao | `severity=warning` | cam `#d97706` / nền `#fef3c7` | vàng cam `#fbbf24` / `rgba(245, 158, 11, 0.12)` |
| Thấp | `severity=info` | xanh `#0284c7` / nền `#e3edfb` | xanh trời `#38bdf8` / `rgba(56, 189, 248, 0.12)` |
| UP / Online | `up=true` | xanh lá `#16a34a` / nền `#dcfce7` | xanh lá `#34d399` / `rgba(16, 185, 129, 0.12)` |
| DOWN | `up=false` | đỏ `#dc2626` / nền `#fee2e2` | đỏ `#f87171` / `rgba(239, 68, 68, 0.12)` |
| Không rõ | `null` (mất dữ liệu) | xám `#94a3b8` / nền `#f4f7f6` | xám `#a3a3a3` / `#171717` |

**Màu đường biểu đồ:** mỗi đối tượng một màu cố định — monitor `#0f9f8f`, web `#2d6cd2`, db `#e8650c`, demo-app `#7356d6`, probe `#d6336c`; đường ngưỡng nét đứt đỏ nhạt. Lưới và nhãn trục dùng màu xám của thang nền.

**Chữ:** `Lexend` cho giao diện, `IBM Plex Mono` cho số liệu phụ/thời gian. Cỡ: 12–13 px nhãn phụ, 14 px nội dung, 16 px tiêu đề thẻ (600), 22 px tiêu đề trang, 28 px số KPI. Số dùng `font-variant-numeric: tabular-nums`.

## 3. Khung trang (Layout Shell)

Bố cục chuẩn sử dụng **Sidebar bên trái (`AppSidebar.tsx`)** thay cho thanh menu ngang trên đỉnh:

```
┌──────────────┬────────────────────────────────────────────────────────────────────────┐
│ [Logo] Obslab│ [Breadcrumb: Tổng quan]           [⟳ Làm mới] [Auto: 30s ▾] [1 giờ ▾]   │
│              ├────────────────────────────────────────────────────────────────────────┤
│ (Tổng quan)  │ [Banner: Tình trạng hệ thống & cảnh báo firing]                       │
│ Máy & dịch vụ│ [Topology Map 3 Node: monitor ── web ── db]                           │
│ Sự cố        ├──────────────────────────┬───────────────────────────────┬─────────────┤
│ Runbook      │ Lưới Bento / Cột trái    │ Cột giữa                      │ Cột phải    │
│ Kịch bản lỗi │                          │                               │             │
│ Ngưỡng       │                          │                               │             │
│ Quản trị     │                          │                               │             │
│ ──────────── │                          │                               │             │
│ [☼/☽] [Admin]│                          │                               │             │
└──────────────┴──────────────────────────┴───────────────────────────────┴─────────────┘
```

- **Sidebar bên trái (`AppSidebar.tsx`):**
  - Chiều rộng 240 px, hỗ trợ thu gọn xuống 68 px (`is-collapsed`) qua nút toggle hoặc phím tắt `S`. Trạng thái lưu vào `localStorage('obslab_sidebar_collapsed')`.
  - Icon Lucide 18 px nét 1,5 px, nhãn chữ Lexend. Mục đang chọn có nền `--brand-50`, chữ `--brand-800`, viền hairline `--brand-100`.
  - Mục "Quản trị" tự động ẩn đối với người dùng vai trò Operator.
  - Chân sidebar: nút đổi giao diện Sáng / Tối (Dark mode toggle, phím `T`), avatar & menu popup người dùng (đổi mật khẩu, đăng xuất).
- **Thanh công cụ trên cùng (Page Toolbar):**
  - Breadcrumb bên trái; cụm điều khiển bên phải gồm: Nút làm mới ngay kèm hiệu ứng xoay (phím `R`), Menu chọn chu kỳ tự động làm mới (`AutoRefreshSelector`: Tắt, 15s, 30s, 60s; lưu `localStorage`), Menu chọn khoảng thời gian (1h, 6h, 24h, 7d).
  - Phím tắt `?` mở bảng hướng dẫn toàn bộ phím tắt của hệ thống. Phím `Esc` đóng modal/popover.
- **Hàng chip lọc:** Chọn máy/dịch vụ, chip có nút ✕ để bỏ lọc. Toàn bộ tham số lọc và khoảng thời gian đồng bộ trên URL (`?host=web&range=1h`).
- **Lưới nội dung:** Max-width 1600 px, padding 32 px. Sử dụng lưới Bento co giãn mượt mà.

## 4. Màn hình tổng quan

- **Thanh cảnh báo hạ tầng (`SystemHealthBanner`):** Nằm ngay trên cùng, tổng hợp nhanh trạng thái: số sự cố đang mở, cảnh báo đang firing, tình trạng kết nối.
- **Sơ đồ cấu trúc mạng & sức khỏe (`TopologyMap`):** Trực quan hóa 3 máy ảo lab (`monitor` ── `web` ── `db`) theo hàng ngang 3 khối; thể hiện vai trò, IP, dịch vụ chính và số sự cố thời gian thực. Bấm vào từng node để lọc nhanh toàn bộ dữ liệu trang theo máy đó (hoặc bấm lại để hủy lọc).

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
| | **Tình trạng máy chủ** | Bảng: máy, badge UP/DOWN, thanh đo CPU/RAM dạng bar trực quan, đĩa %, uptime; số chạm 90 % ngưỡng chuyển vàng, vượt ngưỡng chuyển đỏ | `hosts[]` |
| Phải | **Sự cố theo mức độ** | Donut (Nghiêm trọng / Cao / Thấp) với tổng ở giữa; bên cạnh là danh sách cảnh báo nhiều sự cố nhất kèm badge và số lượng | `GET /api/incidents` |
| | **Sự cố hiện tại** | Bảng: badge mức độ, tên cảnh báo, máy, trạng thái xử lý, mở lúc; bấm dòng sang chi tiết | `latest_incidents` |
| | **Cảnh báo hiện tại** | Danh sách các đợt đang firing: badge, tên, instance, firing từ | `GET /api/alerts?status=firing` |

- Tự động làm mới theo chu kỳ người dùng chọn (mặc định 30 s); có nút làm mới thủ công (phím tắt `R`). Khi `metrics_available=false`: các thẻ biểu đồ và đồng hồ hiện "Không đọc được Prometheus", các thẻ sự cố vẫn hoạt động.
- Chip lọc máy/dịch vụ lọc mọi thẻ trên trang.

## 5. Màn hình khác

Dùng cùng khung (sidebar, breadcrumb, chip lọc, khoảng thời gian) và cùng hệ thống thẻ:

| Màn hình | Bố cục |
|---|---|
| Đăng nhập | Thẻ 2 nửa giữa trang: nửa trái nền than chì/xanh ngọc với logo và minh họa tủ máy chủ (đèn đứng yên), nửa phải là form; dưới 900 px chỉ còn form |
| Máy & dịch vụ (chi tiết) | Hàng ô KPI của máy (CPU, RAM, đĩa, mạng, uptime); lưới biểu đồ 2 cột; thẻ dịch vụ con; thẻ sự cố liên quan; nút "Mở Grafana" |
| Điểm cuối & Uptime SLA | 4 ô KPI tổng hợp (online, SLA TB, độ trễ đầu cuối, đầu nối lỗi); danh sách đầu nối Blackbox với thanh trạng thái 60 khoảng và mốc SLA; biểu đồ độ trễ phản hồi + bảng đối chiếu cam kết SLA; khoảng thời gian trên URL (`?range=`) |
| Sự cố (danh sách) | Chip lọc trạng thái/mức độ/máy/cảnh báo; một thẻ bảng rộng, phân trang |
| Sự cố (chi tiết) | 2 cột: trái là thông tin + các đợt cảnh báo + dòng thời gian + nút thao tác (Xác nhận, Ghi chú, Báo giả, Đóng); phải là runbook |
| Runbook | Danh sách bên trái, nội dung Markdown bên phải |
| Kịch bản lỗi | Thẻ form chạy (admin); thẻ lần chạy đang hoạt động với đồng hồ đếm và các cảnh báo đã nhận; bảng lịch sử với thời gian phát hiện; nút xuất CSV/Markdown |
| Ngưỡng | Bảng: tên, giá trị, badge provisional/baselined, cơ sở |
| Quản trị | Tab: Máy & dịch vụ, Người dùng, Nhật ký thao tác; mỗi tab một thẻ bảng + form trong hộp thoại |

## 6. Thành phần dùng lại

- Khung điều hướng & công cụ: `AppSidebar` (hỗ trợ thu gọn 68px/240px), `PageToolbar`, `CustomSelect` (thay thế thẻ `<select>` mặc định, bo góc 8px, đồng bộ 34px), `ShortcutsHelpModal`.
- Trực quan hóa dữ liệu: `TopologyMap`, `SystemHealthBanner`, `Card`, `KpiTile`, `StatusBadge`, `SeverityBadge`, `IncidentStatusBadge`, `LineChartCard`, `DonutCard`.
- Tương tác & phản hồi: `Pagination`, `Toast`, `StatusPanel`, `Dialog`, `Modal`, `AutoRefreshSelector`.
- Thư viện biểu đồ: **Apache ECharts 5.5** (đóng gói theo nhu cầu: line, pie, markLine), màu đọc từ CSS variables của `tokens.css`.

## 7. Khả năng tiếp cận & Phím tắt

- Màu không phải kênh duy nhất: badge luôn có chữ, chấm trạng thái kèm chữ "Online"/"DOWN".
- Tương phản chữ trên nền: Đạt chuẩn WCAG AA (≥ 4,5 : 1) trên cả hai theme Sáng và Tối.
- **Hệ thống phím tắt tiện lợi (Keyboard Shortcuts):**
  - `R`: Làm mới dữ liệu tức thì (kèm animation xoay icon).
  - `T`: Chuyển đổi nhanh chế độ Dark Mode / Light Mode.
  - `S`: Thu gọn hoặc mở rộng Sidebar bên trái.
  - `Esc`: Đóng nhanh các popover, dropdown hoặc modal đang mở.
  - `?`: Mở bảng hướng dẫn danh sách phím tắt.
- **Tự động làm mới thông minh:** Hỗ trợ 4 mức chu kỳ (Tắt, 15s, 30s, 60s); tự động tạm dừng khi chuyển sang tab trình duyệt khác (`visibilitychange`) để tiết kiệm tài nguyên mạng và máy trạm.
- Đang tải: skeleton (`role="status"`, nhãn "Đang tải …") giữ đúng bố cục; tắt nhấp nháy khi người dùng chọn giảm chuyển động (`prefers-reduced-motion`).
- Kết quả thao tác: toast góc dưới phải (thành công `aria-live="polite"`, 4 s; lỗi `role="alert"`, 8 s, có nút đóng).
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
