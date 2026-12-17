# Tác nhân và use case

> Trạng thái: **bản nháp GĐ0**. Đặc tả chi tiết (luồng chính/phụ) cho các use case mức **M** sẽ bổ sung ở GĐ4.

## 1. Tác nhân

| Tác nhân | Loại | Mô tả |
|---|---|---|
| **Operator** | Người | Người trực vận hành: theo dõi tổng quan, tiếp nhận và xử lý cảnh báo/sự cố, đọc runbook |
| **Admin** | Người | Kế thừa mọi quyền của Operator; quản lý người dùng, host/service, runbook; **chạy kịch bản lỗi**, xuất báo cáo thử nghiệm |
| **Alertmanager** | Hệ thống | Gửi webhook cảnh báo (firing/resolved) tới portal |
| **Prometheus** | Hệ thống | Cung cấp metric hiện tại và lịch sử qua HTTP API |
| **VM lab (web, db)** | Hệ thống | Nhận lệnh gây lỗi/khôi phục qua SSH bị giới hạn (ADR-0007) |
| **Grafana** | Hệ thống | Hiển thị dashboard chuyên sâu, được portal link hoặc nhúng |

## 2. Sơ đồ use case

```mermaid
flowchart LR
  OP([👤 Operator])
  AD([👤 Admin])
  AMG([⚙️ Alertmanager])
  PRM([⚙️ Prometheus])
  VM([⚙️ VM lab])
  GRF([⚙️ Grafana])

  subgraph Portal["Web portal giám sát"]
    UC01(["UC01 Đăng nhập / đăng xuất"])
    UC02(["UC02 Xem tổng quan host/service"])
    UC03(["UC03 Xem chi tiết + lịch sử theo khoảng thời gian"])
    UC04(["UC04 Mở / nhúng dashboard Grafana"])
    UC05(["UC05 Xem danh sách & lịch sử cảnh báo"])
    UC06(["UC06 Xác nhận cảnh báo"])
    UC07(["UC07 Ghi chú xử lý"])
    UC08(["UC08 Đánh dấu báo giả"])
    UC09(["UC09 Đóng sự cố"])
    UC10(["UC10 Xem runbook"])
    UC11(["UC11 Xem ngưỡng hiện hành"])
    UC12(["UC12 Nhận webhook cảnh báo"])
    UC13(["UC13 Quản lý host/service"])
    UC14(["UC14 Quản lý người dùng & vai trò"])
    UC15(["UC15 Quản lý runbook"])
    UC16(["UC16 Chạy kịch bản lỗi"])
    UC17(["UC17 Xem kết quả & thời gian phát hiện"])
    UC18(["UC18 Xuất báo cáo thử nghiệm"])
  end

  OP --- UC01 & UC02 & UC03 & UC04 & UC05 & UC06 & UC07 & UC08 & UC09 & UC10 & UC11 & UC17
  AD -. kế thừa Operator .-> OP
  AD --- UC13 & UC14 & UC15 & UC16 & UC18
  AMG --- UC12
  UC02 & UC03 & UC11 --- PRM
  UC16 --- VM
  UC04 --- GRF
  UC16 -. include .-> UC17
  UC10 -. extend - mở từ màn hình cảnh báo .-> UC05
```

## 3. Danh sách use case

| Mã | Use case | Tác nhân chính | Ưu tiên* | Ghi chú |
|---|---|---|---|---|
| UC01 | Đăng nhập / đăng xuất | Operator, Admin | M | JWT, phân quyền phía server |
| UC02 | Xem tổng quan | Operator | M | Trạng thái UP/DOWN, CPU/RAM/disk/network hiện tại, số cảnh báo đang mở |
| UC03 | Xem chi tiết host/service | Operator | M | Biểu đồ lịch sử, chọn khoảng thời gian, cảnh báo liên quan |
| UC04 | Mở/nhúng Grafana | Operator | S | Link kèm biến + khoảng thời gian; nhúng panel `d-solo` |
| UC05 | Xem danh sách & lịch sử cảnh báo | Operator | M | Lọc theo trạng thái, mức độ, host/service, thời gian |
| UC06 | Xác nhận cảnh báo | Operator | M | Ghi người xác nhận + thời điểm |
| UC07 | Ghi chú xử lý | Operator | M | Nhiều ghi chú theo thời gian |
| UC08 | Đánh dấu báo giả | Operator | M | Bắt buộc lý do (BR-04) |
| UC09 | Đóng sự cố | Operator | M | Kiểm tra BR-01 |
| UC10 | Xem runbook | Operator | M | Tự gắn theo `alertname` |
| UC11 | Xem ngưỡng hiện hành | Operator | S | Đọc `lab:threshold:*`, hiển thị trạng thái provisional/baselined |
| UC12 | Nhận webhook cảnh báo | Alertmanager | M | Idempotent, xác thực bằng token chia sẻ |
| UC13 | Quản lý host/service | Admin | M | Danh sách đối tượng hiển thị trên portal, ánh xạ tới nhãn Prometheus |
| UC14 | Quản lý người dùng & vai trò | Admin | S | Tối thiểu: tạo/khoá tài khoản, gán vai trò |
| UC15 | Quản lý runbook | Admin | C | Phiên bản đầu nạp từ `runbooks/*.md`; sửa trên UI để sau |
| UC16 | Chạy kịch bản lỗi | Admin | M | Chạy nhanh một lỗi hoặc chạy mẫu nhiều bước; có thời hạn, tự hủy, dừng khẩn cấp; BR-05, BR-06, [ADR-0010](../02-thiet-ke/adr/0010-kich-ban-nhieu-buoc-va-hai-che-do.md), [ADR-0011](../02-thiet-ke/adr/0011-co-che-bao-ve-kich-ban-loi.md) |
| UC17 | Xem kết quả & thời gian phát hiện | Operator, Admin | M | Giám sát trực tiếp, thống kê, so sánh; tự khớp cảnh báo với từng bước |
| UC18 | Xuất báo cáo thử nghiệm | Admin | S | CSV + Markdown theo bộ lọc. Báo cáo của từng lần chạy thuộc UC17, operator cũng xem và tải được |

\* MoSCoW: **M** = phải có, **S** = nên có, **C** = có thì tốt. Nếu trễ tiến độ, cắt từ C rồi tới S.

## Chi tiết UC16–UC18 (kịch bản lỗi)

### UC16 Chạy kịch bản lỗi

- **Điều kiện trước:** admin đã đăng nhập; lab không bị khóa; mọi máy của kịch bản đều rảnh và đã nghỉ đủ 60 s từ lần gỡ lỗi gần nhất.
- **Luồng chính:**
  1. Admin điền form "Chạy kịch bản lỗi" (một lỗi), hoặc chọn mẫu trong Thư viện (nhiều bước), hoặc bấm "Chạy lại với cấu hình này".
  2. Portal hiện điều kiện đo của từng máy và chế độ: `measure` (một bước, tính thống kê) hoặc `explore`.
  3. Trên lab thật, admin gõ lại tên các máy sẽ bị gây lỗi; backend kiểm lại.
  4. Portal khóa máy, gây lỗi từng bước qua SSH (ADR-0007), ghi T0 theo từng bước.
  5. Trang giám sát hiện pha, thời gian còn lại, ảnh hưởng, sơ đồ lab và luồng sự kiện.
  6. Gỡ lỗi khi đã nhận cảnh báo gốc, hết thời gian giữ, hoặc xong mọi bước; chờ resolved; nhả khóa máy; chốt số liệu ảnh hưởng.
- **Luồng khác:**
  - Máy bận, lab khóa, chưa nghỉ đủ → 409, không đụng tới VM. Sai tên máy → 422, ghi nhật ký.
  - Admin dừng một lần chạy, hoặc **dừng khẩn cấp tất cả** (nút, `Ctrl+Shift+X`).
  - Portal **tự hủy** sau đếm ngược 15 s: mất Prometheus, quá thời gian; riêng `explore` thêm điểm ảnh hưởng chạm ngưỡng hoặc cảnh báo
    critical ngoài phạm vi.
  - VM không trả lời → portal thử gỡ lại; timer trên VM vẫn tự gỡ. Admin nhả khóa máy bằng tay khi cần, kèm lý do.
- **Quản lý mẫu:** tạo, nhân bản, sửa, xóa mẫu tự tạo; mẫu dựng sẵn chỉ xem và nhân bản.

### UC17 Xem kết quả & thời gian phát hiện

- Operator xem được mọi trang (lịch sử, thư viện, giám sát, báo cáo, thống kê, so sánh), không có nút gây lỗi.
- **Thống kê** chỉ tính lần chạy `measure` hợp lệ đã hoàn tất; dưới 5 mẫu ghi "ít mẫu". Mọi chỉ số có chú giải tại chỗ.
- **Báo cáo từng lần chạy** (sau khi kết thúc): kết luận, ảnh hưởng, cảnh báo theo vai trò, 3–5 khuyến nghị sinh theo luật kèm bằng
  chứng; tải Markdown hoặc in. Số liệu thiếu hoặc gián đoạn thì ghi rõ, không để trống.

### UC18 Xuất báo cáo thử nghiệm

- Admin xuất CSV hoặc Markdown theo bộ lọc của trang lịch sử. CSV mặc định 21 cột, đối chiếu được với `tools/detection_time.py`; tùy
  chọn thêm cột lý do hủy, chế độ, trạng thái.
