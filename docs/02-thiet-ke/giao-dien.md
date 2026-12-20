# Định hướng giao diện Obslab Portal

> GĐ4, ghi trước khi code. Frontend GĐ6 làm theo tài liệu này; chi tiết nhỏ (khoảng cách, cỡ chữ chính xác) chốt trên giao
> diện thật ([ADR-0009](adr/0009-bo-wireframe-gd4.md)). Màn hình và dữ liệu: [kiến trúc mục 5](kien-truc-portal.md#5-màn-hình-thay-cho-wireframe), [API](api/README.md).

Tên sản phẩm hiển thị: **Obslab Portal**. Giao diện tiếng Việt, tối ưu cho màn hình ≥ 1366 px (NFR-14).

## 1. Phong cách chung

- **Nền sáng:** trang trắng hoặc xám rất nhạt; nội dung nằm trong các **thẻ (card)** bo góc, nền xám nhạt, không viền đậm,
  nhiều khoảng trắng giữa và trong thẻ.
- **Ít màu, màu có nghĩa:** màu đậm chỉ dùng cho trạng thái (UP/DOWN, mức độ) và mục menu đang chọn. Ô KPI dùng màu pastel.
- **Font không chân**, chữ xám đậm; tiêu đề thẻ cỡ vừa, nhãn phụ nhỏ và xám nhạt hơn; số liệu quan trọng cỡ to.
- **Icon nét mảnh** (bộ `lucide-react`, nét 1,5 px), một màu theo ô chứa nó.
- Có giao diện **sáng và tối** (nút Sáng/Tối trên thanh menu, `data-theme` trên `<html>`) và chế độ **Trình chiếu** (mục 7a); ba
  thứ kết hợp được với nhau.

## 2. Bộ màu và chữ (design tokens)

Khai báo thành biến CSS trong một file duy nhất (`src/styles/tokens.css`); component không ghi mã màu trực tiếp. Bảng dưới là
giá trị của giao diện sáng; giao diện tối và Trình chiếu đặt lại cùng tên biến trong file đó.

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--bg-page` | `#F5F8F8` | Nền trang |
| `--bg-card` | `#F1F3F5` | Nền thẻ |
| `--bg-surface` | `#FFFFFF` | Thanh menu, ô nhập, bảng bên trong thẻ |
| `--text` | `#1F2933` | Chữ chính |
| `--text-muted` | `#616875` | Nhãn phụ, chú thích, trục biểu đồ |
| `--line` | `#E4E7EB` | Lưới biểu đồ, đường kẻ bảng |
| `--nav-active` | `#0F766E` (`--brand-700`) | Mục menu đang chọn, nút chính |
| `--radius-card` / `--radius-pill` | `12px` / `999px` | Bo góc thẻ / nút viên thuốc, chip, badge |

**Ô KPI pastel** (nền / icon):

| Tên | Nền | Icon |
|---|---|---|
| Cam đào | `#FDEBDD` | `#D9692F` |
| Tím nhạt | `#EEEAFB` | `#6A4BD0` |
| Hồng | `#FCE8EF` | `#C9416F` |
| Xanh dương nhạt | `#E3EEFB` | `#2560BF` |
| Xanh bạc hà | `#DDF3EA` | `#1E8F6A` |

**Trạng thái và mức độ** (badge viên thuốc, luôn kèm chữ chứ không chỉ màu). Cột *Màu* dùng cho chấm, vạch, biểu đồ; nhãn dùng cặp nền / chữ
`--badge-*` (sáng: nền đậm chữ trắng, riêng *Cao* nền cam chữ nâu đậm; tối: nền tươi chữ sẫm):

| Nhãn hiển thị | Giá trị dữ liệu | Màu |
|---|---|---|
| Nghiêm trọng | `severity=critical` | đỏ `#D93636` |
| Cao | `severity=warning` | cam `#E07B1F` |
| Thấp | `severity=info` | xanh ngọc `#12A39A` |
| UP / Online | `up=true` | xanh lá `#2E9E52` |
| DOWN | `up=false` | đỏ `#D93636` |
| Không rõ | `null` (mất dữ liệu) | xám `#9AA3AE` |

Các luật hiện có chỉ dùng `critical` và `warning`; `info` để sẵn.

**Màu đường biểu đồ:** `#2D6CD2`, `#7356D6`, `#12A39A`, `#E07B1F` theo thứ tự; đường ngưỡng nét đứt màu đỏ nhạt.

**Chữ:** font `Inter` (hỗ trợ đầy đủ tiếng Việt, đóng gói kèm frontend để chạy được khi không có Internet), dự phòng
`system-ui, "Segoe UI", sans-serif`. Cỡ: 13 px nhãn phụ, 14 px nội dung, 16 px tiêu đề thẻ (đậm vừa 600), 24–28 px số KPI.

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

- **Thanh menu ngang** trên cùng, nền trắng: tên "Obslab Portal" bên trái, các mục ở giữa, **mục đang chọn là nút viên thuốc
  nền `--nav-active` chữ trắng**. Mục chỉ dành cho admin (Quản trị) ẩn với operator. Góc phải: ô người dùng tròn (chữ cái đầu
  của tên), bấm ra menu: tên, vai trò, đổi mật khẩu, đăng xuất.
- **Dưới menu:** breadcrumb bên trái; **ô chọn khoảng thời gian** góc phải (1 giờ, 6 giờ, 24 giờ; trang chi tiết thêm 15 phút,
  7 ngày, tùy chọn); hàng **chip lọc** chọn máy/dịch vụ, chip có nút ✕ để bỏ. Bộ lọc và khoảng thời gian nằm trên URL
  (`?host=web&range=1h`) để chia sẻ link và giữ khi tải lại.
- **Lưới 3 cột** khi rộng ≥ 1366 px (tỉ lệ khoảng 1 : 1,1 : 1); dưới 1366 px còn 2 cột, cột phải xuống dưới. Khoảng cách
  giữa thẻ 16 px, đệm trong thẻ 16–20 px.

## 4. Màn hình tổng quan

| Cột | Thẻ | Nội dung | Dữ liệu |
|---|---|---|---|
| Trái | **Hàng ô KPI** (2 hàng × 3 ô) | Mỗi ô: icon nét mảnh, nhãn nhỏ, số to. Bấm vào ô thì sang trang lọc sẵn | `GET /api/overview` |
| | ↳ Máy đang giám sát (xanh dương nhạt) | Số host đang bật | `hosts` |
| | ↳ Máy DOWN (hồng) | Số host `up=false`; 0 thì hiện "Không có" | `hosts[].up` |
| | ↳ Cảnh báo đang firing (cam đào) | | `open_incidents.firing` |
| | ↳ Sự cố đang mở (tím nhạt) | | `open_incidents.total` |
| | ↳ Kịch bản lỗi đang chạy (xanh bạc hà) | 0 thì hiện "Không có" | `faults_running` |
| | ↳ Thời gian phát hiện TB (cam đào) | Giây, các lần chạy hợp lệ 24 giờ qua; chưa có thì "—" | `detection_mean_s` |
| | **Dịch vụ** | Mỗi dịch vụ một dòng: icon tròn, tên, chấm trạng thái + chữ "Online"/"DOWN", uptime % trong khoảng thời gian, máy chạy nó | `hosts[].services[]`, `GET /api/overview/series` |
| | **Độ trễ** | Đồng hồ bán nguyệt: p95 latency của demo-app, thời gian probe từng endpoint. Vạch màu theo ngưỡng hiện hành (xanh < 50 % ngưỡng, cam < 100 %, đỏ ≥ ngưỡng) | `GET /api/overview/series`, `GET /api/thresholds` |
| Giữa | **CPU**, **RAM** | Biểu đồ đường mảnh (1,5 px), mỗi máy một đường; trục và lưới nhạt; đường ngưỡng nét đứt; chú thích nhỏ phía dưới | `GET /api/overview/series` |
| | **Request** | Request/giây của demo-app | như trên |
| | **Độ trễ theo thời gian** | p95 latency, thời gian probe | như trên |
| Phải | **Sự cố theo mức độ** | Donut (Nghiêm trọng / Cao / Thấp) với tổng ở giữa; bên cạnh là danh sách cảnh báo nhiều sự cố nhất kèm badge và số lượng | `GET /api/incidents` (khoảng thời gian đang chọn) |
| | **Sự cố hiện tại** | Bảng: badge mức độ, tên cảnh báo, máy, trạng thái xử lý, mở lúc; bấm dòng sang chi tiết | `latest_incidents` |
| | **Tình trạng máy chủ** | Bảng: máy, badge UP/DOWN, CPU/RAM/đĩa %, uptime | `hosts[]` |
| | **Cảnh báo hiện tại** | Bảng các đợt đang firing: badge, tên, instance, firing từ | `GET /api/alerts?status=firing` |

- Tự làm mới mỗi 15 s (bằng chu kỳ scrape); có nút làm mới tay. Khi `metrics_available=false`: các thẻ biểu đồ và đồng hồ hiện
  "Không đọc được Prometheus", các thẻ sự cố vẫn hoạt động.
- Chip lọc máy/dịch vụ lọc mọi thẻ trên trang.

## 5. Màn hình khác

Dùng cùng khung (menu, breadcrumb, chip, khoảng thời gian) và cùng thẻ:

| Màn hình | Bố cục |
|---|---|
| Đăng nhập | Một thẻ giữa trang trên nền `--bg-page`: tên Obslab Portal, ô tên đăng nhập, mật khẩu, nút viên thuốc `--nav-active` |
| Máy & dịch vụ (chi tiết) | Hàng ô KPI của máy (CPU, RAM, đĩa, mạng, uptime); lưới biểu đồ 2 cột; thẻ dịch vụ con; thẻ sự cố liên quan; nút "Mở Grafana" |
| Sự cố (danh sách) | Chip lọc trạng thái/mức độ/máy/cảnh báo; một thẻ bảng rộng, phân trang |
| Sự cố (chi tiết) | 2 cột: trái là thông tin + các đợt cảnh báo + dòng thời gian + nút thao tác (Xác nhận, Ghi chú, Báo giả, Đóng); phải là runbook |
| Runbook | Danh sách bên trái, nội dung Markdown bên phải |
| Kịch bản lỗi | 7 trang: danh sách, thư viện, trình tạo, chi tiết, báo cáo, thống kê, so sánh; xem mục 5a |
| Ngưỡng | Bảng: tên, giá trị, badge provisional/baselined, cơ sở |
| Quản trị | Tab: Máy & dịch vụ, Người dùng, Nhật ký thao tác; mỗi tab một thẻ bảng + form trong hộp thoại |

## 5a. Các trang Kịch bản lỗi

| Trang | Đường dẫn | Nội dung |
|---|---|---|
| Danh sách | `/kich-ban-loi` | Form chạy nhanh kèm điều kiện đo, lần đang chạy, khóa lab, khóa máy (admin); lịch sử có bộ lọc trên URL, chọn 2 lần để so sánh, xuất CSV/Markdown |
| Thư viện | `/kich-ban-loi/thu-vien` | Thẻ mẫu có dòng thời gian thu nhỏ; chạy, nhân bản; sửa, xóa mẫu tự tạo |
| Trình tạo | `/kich-ban-loi/thu-vien/moi`, `/:id/sua` | Trái là thông tin và các bước, phải là xem trước; backend kiểm khô sau mỗi lần sửa, lỗi hiện ngay tại bước |
| Chi tiết | `/kich-ban-loi/:id` | Pha, đếm ngược, banner tự hủy, ảnh hưởng, biểu đồ có mốc, luồng sự kiện, sơ đồ lab, các bước, cảnh báo đã khớp |
| Báo cáo | `/kich-ban-loi/:id/bao-cao` | Kết luận, ảnh hưởng, cảnh báo theo vai trò, khuyến nghị, dòng thời gian; tải Markdown, in |
| Thống kê | `/kich-ban-loi/thong-ke` | Ô số, bảng theo trường hợp, hộp phân bố, xu hướng, heatmap máy × kịch bản kèm dạng bảng |
| So sánh | `/kich-ban-loi/so-sanh?a=&b=` | Hai lần chạy cạnh nhau, biểu đồ chồng theo thời gian từ T0 |

- **Màu chế độ:** Đo xanh dương, Khám phá tím; luôn kèm chữ. Bước trên dòng thời gian tô theo loại lỗi và đánh số; bước chưa tới
  giờ viền chấm, nền trong.
- **Dừng khẩn cấp tất cả** luôn ở góc phải trên cùng của danh sách, thư viện và trang lần đang chạy; phím `Ctrl+Shift+X` ở mọi trang.
- **Hỏi backend:** 3 s ở trang đang chạy, 5 s cho dải NOC. `usePolling` giữ nguyên tham chiếu của phần dữ liệu không đổi
  (`hooks/share.ts`), thẻ và biểu đồ là `React.memo`, nên lần hỏi không có gì mới thì không thẻ nào vẽ lại. Đồng hồ đếm và chữ
  "5 phút trước" (`Ago`) tự chạy riêng.
- **Từng thẻ tự báo trạng thái của mình:** đang tải là `Skeleton`, rỗng là `Empty`, hỏng là `ErrorBox` kèm tên phần bị hỏng; một API
  hỏng không che các thẻ khác, và lỗi không bị hiện thành "không có lần chạy".

### Chú giải chỉ số

Nút "?" (`Help` trong `components/Term.tsx`) đứng cạnh T0, T1, thời gian phát hiện, cảnh báo đầu tiên, resolved, p95 (thống kê và
latency), điểm ảnh hưởng, sàn điểm, Đo/Khám phá, vai trò cảnh báo, trễ đánh giá luật, lệch đồng hồ, điều kiện đo, "ít mẫu". Nội
dung nằm ở **một bảng duy nhất** `TERMS`; đổi công thức hay ngưỡng ở backend thì sửa ở đó. Mở bằng rê chuột, Tab tới hoặc bấm; Esc
chỉ đóng chú giải, không đóng hộp thoại đang chứa nó; trình đọc màn hình đọc qua `aria-describedby`. Không in ra giấy.

## 5b. Nâng cấp xử lý sự cố (giữ phong cách hiện tại)

Dùng lại thẻ, `table-pro`, badge, toast, hộp thoại, `CustomSelect`, màu trong `tokens.css`; không thêm thư viện.

| Chỗ | Bổ sung |
|---|---|
| Danh sách sự cố | Tab nhanh **Tất cả · Sự cố của tôi (N) · Chưa có người phụ trách · Cần chú ý SLA**; cột *Người phụ trách* (chữ cái đầu trong vòng tròn + tên; "đã khóa" gạch ngang) và *Hạn* (xem 5c); ô chọn ở đầu mỗi dòng và ô chọn tất cả trang này → thanh thao tác nổi phía dưới bảng "Đã chọn N · Xác nhận · Gán người phụ trách… · Đánh dấu báo giả… · Đóng… · Bỏ chọn"; nút **Xuất CSV** cạnh bộ lọc (tải theo bộ lọc đang chọn) |
| Chi tiết sự cố | Dải trên cùng: badge trạng thái (thêm **Đang xử lý** màu xanh dương), người phụ trách + nút **Nhận xử lý** (khi chưa phải mình) / **Giao cho…** (hộp thoại chọn người + lời nhắn) / **Bỏ giao**; nút **Bắt đầu xử lý**. Hai ô KPI nhỏ "Xác nhận" và "Khắc phục": TTA/TTR nếu đã xong, ngược lại đồng hồ đếm ngược tới hạn với thanh tiến độ đổi màu xanh → vàng (≥ 80 %) → đỏ. Thẻ **Chỉ số quanh sự cố**: 1–2 biểu đồ nhỏ (ECharts sẵn có) với vùng tô nhạt từ lúc mở tới lúc hết, vạch dọc "Mở", "Hết cảnh báo", đường ngưỡng đứt nét. Thẻ **Sự cố liên quan** (cùng máy ±10 phút): dòng gọn tên cảnh báo, badge mức độ/trạng thái, "+3 phút"/"−5 phút", link; trống thì ẩn thẻ |
| Dòng thời gian | Thêm biểu tượng cho *giao việc* ("A giao cho B: lời nhắn"), *bắt đầu xử lý*, nhãn nhỏ "hàng loạt", "đối soát bảo trì" |
| Tổng quan | Ô "Sự cố của tôi" và "Quá SLA" bấm được, mở danh sách đã lọc; thẻ máy đang bảo trì có badge xám **Bảo trì** (biểu tượng cờ lê) |
| Thống kê sự cố (menu mới, dưới Sự cố) | Hàng 4 ô KPI (MTTA, MTTR, tỉ lệ báo giả, tỉ lệ đạt SLA) có so với kỳ trước; hai biểu đồ cột cùng trục tuần: MTTA/MTTR, và số sự cố (tách riêng thay vì hai trục Y trên một biểu đồ, dễ đọc sai); bảng theo máy; bảng theo loại cảnh báo (top N in đậm); chọn khoảng 4/8/12 tuần hoặc tùy chọn, lọc máy/mức độ; nút Xuất CSV; ghi chú "Không tính N sự cố thử nghiệm" |
| Quản trị → Lịch bảo trì | Bảng: phạm vi (chip máy + dịch vụ), bắt đầu–kết thúc, còn lại, lý do, người tạo, badge trạng thái (Sắp tới, Đang hiệu lực, Đã hết, Đã hủy) và cảnh báo nhỏ khi silence lệch; form tạo trong hộp thoại (chọn máy → dịch vụ tùy chọn, nút nhanh 30 phút / 1 giờ / 4 giờ / tùy chọn, lý do); nút Hủy có xác nhận |
| Quản trị → SLA | Bảng 3 mức độ: hạn xác nhận, hạn khắc phục, % sắp quá hạn, người sửa gần nhất; sửa trong hộp thoại; ghi rõ "Chỉ áp dụng cho sự cố mở sau khi lưu" |
| Chế độ Trình chiếu / NOC | Dải trạng thái thêm "QUÁ SLA: N" đỏ khi N > 0; bảng sự cố hiện cột Hạn với đếm ngược lớn; giọng đọc thêm "Sự cố … sắp quá hạn xác nhận" một lần khi sự cố chuyển sang *sắp quá hạn* (theo cài đặt âm báo hiện có) |

## 5c. Trang Sự cố bản gọn

- **Màu đỏ** chỉ dùng cho mức *Nghiêm trọng*, *đang kích hoạt* và quá SLA nghiêm trọng (quá hơn 24 giờ **và** mức Cao trở lên;
  hằng số `SLA_SEVERE_*` trong `format.ts`). Quá SLA thường màu cam; trạng thái *Mở* màu xám. Dòng Nghiêm trọng đang kích
  hoạt có vạch đỏ ở mép trái.
- **Từ ngữ**: `firing` hiển thị là *Đang kích hoạt* (chữ ở `FIRING_TEXT`), dạng chấm nhấp nháy + chữ + thời lượng, dưới badge
  trạng thái xử lý; hết rồi thì *Lần cuối … trước*. Tắt nhấp nháy khi người dùng chọn giảm chuyển động.
- **Cột Hạn**: dòng chính "Còn 2 g 10 ph" / "Quá 15 ngày 1 g" (đã đóng: "Đạt hạn" / "Trễ …"), dòng phụ "SLA xác nhận" /
  "SLA khắc phục", tooltip `dd/MM/yyyy HH:mm`.
- **Sắp xếp** mặc định *Ưu tiên xử lý* (backend `sort=priority`): mức độ → đang kích hoạt → quá SLA lâu hơn → mới hơn; đã đóng
  xuống cuối. Lựa chọn nằm trên URL và nhớ ở `localStorage` (`obslab.incidents.sort`).
- **KPI**: Nghiêm trọng, Mức Cao, Đang kích hoạt, Chưa có người phụ trách, Quá SLA (bấm để lọc, bấm lại để bỏ) và MTTA, MTTR
  30 ngày. Chỉ đếm sự cố chưa đóng, không tính thử nghiệm.
- **Sự cố thử nghiệm** ẩn theo mặc định (`test=all` trên URL để hiện cả hai), có dòng "Đang ẩn N sự cố thử nghiệm". Liên kết từ
  Tổng quan và trang máy dùng `test=all` vì số ở đó gồm cả thử nghiệm.
- **Thao tác trên dòng**: nút nhanh khi rê chuột hoặc Tab tới dòng, menu "⋯" luôn có; chỉ hiện thao tác hợp lệ. Cập nhật lạc
  quan, lỗi thì trả lại như cũ và báo toast.
- **Bề rộng**: cột chọn, Mức độ, Cảnh báo, tiêu đề và nút "⋯" được ghim khi cuộn. Dưới 1400 px ẩn *Số đợt*, *Tóm tắt* (1366 px
  là cỡ máy chiếu của đề tài, đủ cột thì không vừa); nút **Cột** bật/tắt, nhớ ở `obslab.incidents.columns`. Dưới 768 px mỗi sự
  cố là một thẻ, KPI thành dải vuốt ngang, menu trái thu gọn và mở ra thì đè lên trang.

## 6. Thành phần dùng lại

`AppHeader` (menu viên thuốc, ô người dùng), `PageToolbar` (breadcrumb, chip, khoảng thời gian), `Card`, `KpiTile`,
`StatusBadge`, `SeverityBadge`, `LineChartCard`, `GaugeCard`, `DonutCard`, `EChart`, `Skeleton`, `Empty`, `ErrorBox`,
`FormModal`/`Field`, `StepTimeline` (dòng thời gian các bước), `Help` (chú giải chỉ số), `Ago` (thời gian tương đối tự chạy).
Thư viện biểu đồ: **Apache ECharts** (chỉ nạp phần dùng tới).

## 7. Khả năng tiếp cận

- Màu không phải kênh duy nhất: badge luôn có chữ, chấm trạng thái kèm chữ "Online"/"DOWN".
- Tương phản chữ trên nền ≥ 4,5 : 1 ở cả sáng, tối và Trình chiếu; `src/test/tuong-phan.test.ts` tính lại từ `tokens.css` cho mọi nhãn mức độ, trạng
  thái, SLA.
- Điều hướng được bằng bàn phím; ô focus có viền rõ.
- Hộp thoại (`hooks/useDialogFocus.ts`): mở thì đưa tiêu điểm vào trong, Tab quay vòng bên trong, đóng thì trả về nút đã mở. Cao hơn
  màn hình thì cuộn bên trong, hàng nút luôn nhìn thấy.
- Biểu đồ và sơ đồ có `aria-label`; heatmap và sơ đồ lab có thêm dạng bảng hoặc danh sách nút cho bàn phím.
- Lỗi của ô nhập nối bằng `aria-invalid` và `aria-describedby`.
- `prefers-reduced-motion`: một luật chung trong `pages.css` tắt mọi animation và transition.
- Đang tải: skeleton (`role="status"`, nhãn "Đang tải …") giữ đúng bố cục; tắt nhấp nháy khi người dùng chọn giảm chuyển động.
- Kết quả thao tác: toast góc dưới phải (thành công `aria-live="polite"`, 4 s; lỗi `role="alert"`, 8 s, có nút đóng).
  Lỗi cần sửa trong form vẫn hiện tại form.
- Lỗi giao diện: `ErrorBoundary` hiện thông báo và nút tải lại thay vì trắng trang; đường dẫn sai có trang 404.
- Tiêu đề tab theo trang (`Sự cố #12 NginxDown · Obslab Portal`); favicon cùng hình logo.

## 7b. Màu chủ đạo, nút, bảng (từ 29/11/2026)

- Màu chủ đạo **xanh ngọc** (`--brand-50` … `--brand-900`, đồng bộ ảnh nền trang đăng nhập): menu và tab đang chọn,
  nút chính, dải tiêu đề trang. Mọi màu nằm trong `tokens.css`; component chỉ dùng biến.
- Nút: `btn` (phụ, viền xám), `btn-primary` (chính, xanh ngọc đặc), `btn-danger` (viền và chữ đỏ, nền đỏ nhạt khi
  rê chuột); cỡ `btn-sm`, `btn-xs`; icon lucide 12–16 px trước chữ (bút, thùng rác, dấu cộng, tải xuống…).
- Bảng quản trị `table-pro`: tiêu đề nền xanh ngọc rất nhạt chữ xám xanh, dòng xen kẽ, rê chuột tô sáng, đường kẻ liền;
  chip monospace cho IP/nhãn; chip màu cho loại dịch vụ (database cam, app tím, web xanh dương), vai trò, trạng thái,
  loại thao tác; chấm tròn tên máy cùng màu biểu đồ (monitor xanh ngọc, web xanh dương, db cam).
- Nền trang trắng ngả xanh ngọc, họa tiết chấm mờ ở góc trên phải và dưới trái.

## 7a. Màn hình 1366 px và chế độ Trình chiếu

- Kiểm ở 1366 × 768 (Edge headless, 10 trang × 2 chế độ): không cuộn ngang, không thẻ nào tràn. Ở 1366 px Tổng quan
  giữ 3 cột; ô số trong bảng ở cột hẹp được xuống dòng, thời gian và tiêu đề cột thì không.
- Nút **Trình chiếu** trên thanh menu (nhớ qua `localStorage`) gắn `data-present` lên `<html>`:
  - chữ to hơn 15 %: cỡ chữ dùng `rem`, chỉ đổi cỡ chữ gốc 16 → 18,4 px; khoảng cách giữ nguyên;
  - tương phản cao hơn: chữ phụ `#3b4550`, đường kẻ `#c3cbd4`, thẻ nền trắng có viền, nền ô KPI đậm hơn; khi đang ở giao diện tối
    thì dùng bộ màu riêng (giữ nền tối, chữ và đường kẻ sáng hơn), không lấy bộ màu sáng;
  - biểu đồ vẽ lại với chữ to hơn, nét 2,5 px;
  - dưới 1600 px Tổng quan chuyển 2 cột, cột sự cố/máy chủ xuống dưới và trải hết chiều ngang.
- **Màn hình NOC** (`components/NocLayer.tsx`, `styles/noc.css`), chỉ có trong chế độ Trình chiếu:
  - bật chế độ thì xin toàn màn hình (Fullscreen API; bị chặn thì vẫn ở chế độ, bấm F để thử lại); thanh menu ẩn
    lên mép trên, rê chuột (hoặc Tab tới) mới trượt xuống;
  - dải trạng thái nền xanh đậm: chấm LIVE nhấp nháy (xám khi mất kết nối), "HỆ THỐNG ỔN ĐỊNH" xanh hoặc
    "ĐANG CÓ SỰ CỐ: N" đỏ (đếm sự cố chưa đóng, hỏi mỗi 5 s), đồng hồ lớn, nút Tự xoay, Âm báo, Toàn màn hình, Thoát;
  - có kịch bản lỗi đang chạy thì dải hiện thêm ô tím "#N tên, trạng thái, đã chạy m:ss" (nhiều lần chạy thì kèm "+n"), hỏi mỗi
    5 s, bấm để mở trang giám sát: người xem biết ngay sự cố trên màn hình là do thử nghiệm;
  - sự cố **mới** (id chưa thấy kể từ lúc bật chế độ; sự cố có sẵn không báo): viền màn hình phát sáng đỏ 3 nhịp
    (~3,6 s), thẻ thông báo giữa màn hình (tên cảnh báo, máy, mức độ, nhãn "THỬ NGHIỆM · kịch bản #N") tự ẩn sau 6 s,
    bấm để ẩn sớm; mọi dữ liệu trên trang tải lại ngay và dòng mới trong bảng sự cố nháy nền đỏ nhạt ~7 s;
    kèm âm báo và giọng đọc nếu bật (xem dưới);
  - **âm báo** (`noc/audio.ts`, menu `components/AudioMenu.tsx`), cài đặt lưu trong `localStorage` (`obslab.nocAudio`):
    - âm tự tạo bằng Web Audio (không dùng tệp âm thanh): nghiêm trọng = 3 tiếng báo động vút lên gấp; cao = hai nốt
      chuông trầm; thấp = một nốt chuông; hết sự cố (đang firing → hết firing) = chuông nhẹ đi xuống;
    - giọng đọc vi-VN (Web Speech API, ưu tiên giọng "Natural"/"Online" của Edge) sau âm báo: "Cảnh báo nghiêm trọng.
      Nginx Down trên máy web." (+ "Sự cố thử nghiệm, kịch bản số N."), "Đã khắc phục. …"; tên cảnh báo tách chữ hoa
      cho dễ nghe; máy không có giọng vi-VN thì chỉ phát âm báo và menu ghi rõ;
    - hàng đợi đọc lần lượt, không chồng tiếng; quá 3 sự cố mới trong 10 s thì các thông báo chưa đọc gộp thành
      "Có N sự cố mới." (âm theo mức độ cao nhất);
    - menu: bật/tắt âm (mặc định tắt), bật/tắt giọng đọc, âm lượng (mặc định 70 %), nhắc lại sự cố nghiêm trọng chưa
      xác nhận mỗi 60 s (mặc định tắt), nút "Phát thử" (chuỗi âm + "Đã bật âm báo.");
    - trình duyệt chỉ cho phát âm sau một thao tác: âm thanh tự mở ở lần bấm hoặc gõ phím đầu tiên sau khi tải trang;
  - số trong ô KPI đếm từ giá trị cũ tới giá trị mới (0,7 s); biểu đồ gộp option theo `id` đường nên chuyển động mượt
    thay vì vẽ lại;
  - Tự xoay (mặc định tắt): Tổng quan → Máy & dịch vụ → Sự cố mỗi 20 s, thanh tiến trình mảnh dưới dải trạng thái;
    đổi trang bằng tay thì đếm lại;
  - phím: F toàn màn hình, ←/→ trang trước/sau trong vòng xoay, Esc thoát chế độ (Esc trong hộp thoại vẫn chỉ đóng hộp
    thoại; trình duyệt thoát toàn màn hình bằng Esc cũng được hiểu là thoát chế độ);
  - `prefers-reduced-motion`: không đếm số, không nhấp nháy, không chuyển động biểu đồ; viền đỏ và dòng mới hiện tĩnh.

## 8. API cần bổ sung cho bố cục này

Đã thêm vào [openapi.yaml](api/openapi.yaml):
- `Overview.faults_running`, `Overview.detection_mean_s`.
- `GET /api/overview/series?range=1h|6h|24h&host=&service=`: chuỗi thời gian gộp cho cột giữa và thẻ độ trễ/uptime, một lần
  gọi thay vì mỗi biểu đồ một lần (nhẹ cho Prometheus, cache 15 s).
- Tham số lọc `host`, `service` cho `GET /api/overview`.
