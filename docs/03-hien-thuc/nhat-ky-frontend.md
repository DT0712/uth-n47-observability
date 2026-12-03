# Nhật ký cập nhật Frontend (Obslab Portal)

Tài liệu theo dõi các tính năng, cải tiến giao diện và tối ưu kỹ thuật của `portal/frontend` theo từng ngày (mới nhất ở trên) để phục vụ báo cáo tiến độ cá nhân và tổng hợp nhóm.

> **Cách cập nhật mỗi ngày:** Thêm một mục `## YYYY-MM-DD — <Tóm tắt chính>` lên đầu danh sách, liệt kê các đầu việc kèm mã commit (nếu có) và trạng thái kiểm thử (`vitest`, `vite build`).

---

## 2026-12-03 — Trực quan hóa chiều sâu cho các trang phụ (Nhóm 1)
- **Trang Điểm cuối & Uptime SLA (`/uptime`):**
  - Trang mới nhìn từ phía người dùng cuối, dựng trên dữ liệu Blackbox probe sẵn có (`probe_success`, `probe_duration`).
  - 4 ô KPI tổng hợp: đầu nối online, SLA khả dụng TB, độ trễ đầu cuối TB, số đầu nối lỗi/vượt ngưỡng.
  - Mỗi đầu nối một dải 60 vạch trạng thái (xanh/cam/đỏ/rỗng) có tooltip khung giờ và độ trễ; bảng đối chiếu cam kết SLA ≥ 99,9 %.
  - Biểu đồ độ trễ phản hồi HTTP/TCP; khoảng thời gian (`15m`–`7d`) lưu trên URL.
  - Thêm mục menu **Điểm cuối & SLA** và route `/uptime`.
- **Trang Máy & dịch vụ (`e7f952b`, `d989c7b`):**
  - Bổ sung dòng lưu lượng mạng trực tiếp (`Mạng ↓ / ↑`) vào thẻ máy chủ.
  - Thêm tầng Bento **Danh mục dịch vụ** hiển thị trạng thái `UP/DOWN`, `Probe`, số sự cố mở và thanh **Uptime 24h** cho từng dịch vụ (`nginx`, `demo-app`, `postgresql`).
- **Trang Sự cố & Chi tiết sự cố (`7c65490`, `332ad71`, `4b38c53`):**
  - Tính toán và hiển thị 2 chỉ số vận hành NOC chuẩn: **MTTA** (thời gian xác nhận TB) và **MTTR** (thời gian xử lý TB).
  - Thêm biểu đồ cột xếp chồng **Phân bố sự cố theo thời gian** (`IncidentTimelineCard`) chia theo mức độ nghiêm trọng.
  - Nhúng thẻ biểu đồ **Chỉ số máy quanh thời điểm sự cố** (`IncidentContextChart`) ngay trên trang Chi tiết sự cố để đối chiếu trực tiếp cạnh Runbook.
- **Trang Ngưỡng (`89f103c`):**
  - Bổ sung cột **So sánh thực tế (`ThresholdBullet`)**: thanh Bullet Bar đối chiếu giá trị **Hiện tại** và **Đỉnh 24h** với vạch đỏ **Ngưỡng**.
- **Trang Runbook (`0ef7834`):**
  - Thêm ô tìm kiếm nhanh + lọc theo mức độ (`Nghiêm trọng` / `Cao`), gắn badge số sự cố đang mở cạnh tên Runbook và nút chuyển nhanh sang danh sách sự cố liên quan.
- **Kiểm thử:** `70/70` test Vitest pass, `vite build` sạch, `unslop-anything` không phát sinh cảnh báo mới.

---

## 2026-12-02 — Bố cục Bento đồng bộ, theo dõi trực tiếp kịch bản lỗi & chuẩn hóa Unslop
- **Trang Kịch bản lỗi (`6204d70`, `9bde252`, `5fedc7e`, `0116925`):**
  - Thêm thẻ **Theo dõi trực tiếp (`LiveScenarioCard`)**: hiển thị 4 chỉ số máy đích và biểu đồ đường thời gian thực ngay bên phải form chạy (tự động đổi metric theo loại kịch bản).
  - Sắp xếp lại thành **lưới Bento 2 cột cân bằng chiều cao**, ẩn gọn thẻ `Đang chạy` khi rảnh để bỏ khoảng trống chết và giảm cuộn dọc.
- **Trang Máy, Sự cố & Ngưỡng (`035848b`, `6606c51`, `6dd32e0`, `f42566a`, `116e297`, `bc704f7`):**
  - Thêm lớp phủ mờ đơn sắc (`areaStyle`) cho biểu đồ 1 đường; thêm thanh đo tài nguyên (`CPU`, `RAM`, `Đĩa /`) trên thẻ máy.
  - Đưa 3 thẻ VM về gọn 1 hàng ngang ở màn hình `1366px`; chuyển trang Ngưỡng sang Bento 2 cột đặt bảng ngưỡng cạnh tỉ lệ báo giả.
- **Chuẩn hóa Accessibility & Code (`d09c320`):**
  - Quét toàn bộ 60 file bằng `unslop-anything`: sửa focus hairline `2px` ở `login.css`, thêm `prefers-reduced-motion` cho hộp thoại ở `incidents.css` và dọn gọn các comment gạch nối rườm rà.

---

## 2026-12-01 — Nâng cấp tương phản Dark Mode, đóng gói Font Offline & tách Bundle
- **Tối ưu kỹ thuật & UX (`63be51e`):**
  - Khắc phục độ tương phản chữ/nền trên nút chính (`.btn-primary`, `.btn-login`) ở chế độ Dark Mode (`--btn-primary-fg: #042f2e` trên `#2dd4bf`).
  - Đóng gói font `@fontsource/lexend` chạy offline 100% trong mạng lab cô lập (gỡ link Google Fonts và bỏ gói thừa `ibm-plex-sans`).
  - Đồng bộ `theme=dark|light` động cho các `iframe` panel Grafana nhúng (`d-solo`).
  - Thêm liên kết bấm thẳng từ bảng Máy chủ & thẻ Dịch vụ ở Tổng quan sang trang chi tiết; thêm nút **Đặt lại bộ lọc** ở trang Sự cố.
  - Bổ sung thẻ **Tổng hợp thời gian phát hiện** (biểu đồ cột ngang + bảng Min / Trung bình / Max) ở trang Kịch bản lỗi và thanh tiến trình tỉ lệ báo giả ở trang Ngưỡng.
  - Cấu hình `manualChunks` trong Vite tách riêng `react-vendor`, `markdown-vendor`, `echarts-vendor` (giảm `index.js` từ ~992 kB xuống ~145 kB).

---

## 2026-11-30 — Chuyển đổi sang Sidebar, Dark Mode chuẩn Vercel & Phím tắt nhanh
- **Hệ thống giao diện & Bố cục khung (`271f4cb`, `e14714f`, `d5eadbe`, `bce6432`, `87b638a`):**
  - Module hóa CSS (`tokens.css`, `shell.css`, `data.css`, `feedback.css`, page-specific) và tách sub-component trang Tổng quan.
  - Chuyển sang bố cục **Sidebar bên trái (`AppSidebar.tsx`)** hỗ trợ thu gọn `68px` / mở rộng `240px` (lưu `localStorage`).
  - Thiết kế mới trang Tổng quan Bento: thêm `SystemHealthBanner`, sơ đồ 3 node tương tác `TopologyMap` (`monitor` – `web` – `db`), bảng `ServerTable` có thanh đo tài nguyên.
- **Đồng bộ Controls & Tương tác (`90bdc31`, `4aeb37b`, `3b94bf7`, `e04446d`, `6598e39`, `6fa0456`, `a654a8a`):**
  - Xây dựng `CustomSelect` thay thế hoàn toàn `<select>` mặc định trình duyệt (cao `34px`, bo góc `8px`, font Lexend đồng nhất).
  - Thêm hệ thống **phím tắt toàn cục** (`R` làm mới, `T` đổi theme, `S` đóng/mở sidebar, `Esc` đóng modal, `?` bảng trợ giúp), bộ chọn chu kỳ **tự động làm mới** (`0`, `15s`, `30s`, `60s`) và micro-animations tinh gọn.
- **Dark Mode chuẩn Vercel / Geist (`8bdfd86`, `8b80e54`):**
  - Hoàn thiện bảng màu **Carbon Neutral** (`#000000` / `#0a0a0a`, viền hairline trắng mờ, badge translucent), khử hoàn toàn ánh xanh rêu cũ và đồng bộ tooltip biểu đồ ECharts.

---

## 2026-11-28 → 2026-11-29 — Tinh chỉnh nhận diện thương hiệu & đáp ứng màn hình 1366px
- Thiết kế lại trang Đăng nhập dạng thẻ 2 nửa (`e0d8f98`), trang Quản trị có dải thống kê và màu chủ đạo xanh ngọc (`36d2f7f`), làm phẳng bảng màu trung tính (`c9a763f`) và căn chỉnh responsive không cuộn ngang ở độ phân giải `1366×768` (`02fc9a8`).

---

## 2026-11-26 → 2026-11-27 — Xây dựng nền tảng Frontend GĐ6 & tích hợp Lab thật GĐ7
- **GĐ6 (`386684f` → `6dfe5ac`):** Hoàn thành 5 phần cốt lõi (Đăng nhập JWT, Tổng quan, Sự cố & Runbook, Máy & dịch vụ + Ngưỡng, Kịch bản lỗi & Báo cáo, Quản trị & Đổi mật khẩu) và luồng gắn nhãn Sự cố thử nghiệm (BR-09).
- **GĐ7 & UX nền tảng (`eaaf708` → `ac3c2b3`):** Triển khai container `portal-web` (Nginx + React) lên VM `monitor`, nhúng panel Grafana `d-solo`, bổ sung `ErrorBoundary`, trang `404`, `Skeleton` loading, `Toast` thông báo, logo/favicon và đếm ngược khi bị khóa đăng nhập tạm thời (`429`).
