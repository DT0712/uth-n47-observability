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
    UC19(["UC19 Nhận xử lý / giao sự cố"])
    UC20(["UC20 Bắt đầu xử lý"])
    UC21(["UC21 Theo dõi SLA, MTTA/MTTR"])
    UC22(["UC22 Xem sự cố liên quan + biểu đồ quanh sự cố"])
    UC23(["UC23 Xác nhận / đóng hàng loạt"])
    UC24(["UC24 Xuất danh sách sự cố CSV"])
    UC25(["UC25 Quản lý lịch bảo trì"])
    UC26(["UC26 Xem thống kê sự cố"])
    UC27(["UC27 Cấu hình SLA"])
  end

  OP --- UC01 & UC02 & UC03 & UC04 & UC05 & UC06 & UC07 & UC08 & UC09 & UC10 & UC11 & UC17
  OP --- UC19 & UC20 & UC21 & UC22 & UC23 & UC24 & UC26
  AD -. kế thừa Operator .-> OP
  AD --- UC13 & UC14 & UC15 & UC16 & UC18 & UC25 & UC27
  AMG --- UC12
  UC25 --- AMG
  UC02 & UC03 & UC11 & UC22 --- PRM
  UC16 --- VM
  UC04 --- GRF
  UC16 -. include .-> UC17
  UC10 -. extend - mở từ màn hình cảnh báo .-> UC05
  UC22 -. extend - trong chi tiết sự cố .-> UC05
  UC23 -. include .-> UC06 & UC09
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
| UC16 | Chạy kịch bản lỗi | Admin | M | CPU cao, disk đầy, dừng service; có thời hạn; BR-05, BR-06 |
| UC17 | Xem kết quả & thời gian phát hiện | Operator, Admin | M | Tự khớp cảnh báo với lần chạy |
| UC18 | Xuất báo cáo thử nghiệm | Admin | S | CSV + Markdown |
| UC19 | Nhận xử lý / giao sự cố | Operator | S | Nhận cho mình, giao người khác, bỏ giao; lọc "Sự cố của tôi" (BR-10) |
| UC20 | Bắt đầu xử lý | Operator | S | Chuyển sang *đang xử lý* (BR-11) |
| UC21 | Theo dõi SLA, MTTA/MTTR | Operator | S | TTA/TTR từng sự cố, đồng hồ hạn, badge "Sắp quá hạn"/"Quá SLA" (BR-12) |
| UC22 | Xem sự cố liên quan + biểu đồ quanh sự cố | Operator | S | Cùng máy ±10 phút, chỉ hiển thị (BR-13); biểu đồ chỉ số của cảnh báo, vạch lúc mở/hết |
| UC23 | Xác nhận / đóng hàng loạt | Operator | S | Từng sự cố kiểm riêng BR-01 (BR-14) |
| UC24 | Xuất danh sách sự cố CSV | Operator | S | Theo bộ lọc đang chọn |
| UC25 | Quản lý lịch bảo trì | Admin | S | Tạo/xem/hủy silence theo máy hoặc dịch vụ, có hạn và lý do (BR-15) |
| UC26 | Xem thống kê sự cố | Operator | S | MTTA/MTTR theo tuần, máy, loại cảnh báo; top cảnh báo; tỉ lệ báo giả; tỉ lệ đạt SLA; không tính sự cố thử nghiệm; CSV |
| UC27 | Cấu hình SLA | Admin | C | Thời hạn xác nhận/khắc phục và ngưỡng "sắp quá hạn" theo mức độ |

### Đặc tả ngắn các use case mới

**UC19 Nhận xử lý / giao sự cố.** Tiền điều kiện: sự cố chưa đóng. Luồng chính: operator bấm *Nhận xử lý* → hệ thống gán
operator làm người phụ trách; nếu sự cố đang *mở* thì ghi luôn xác nhận (BR-11) → dòng thời gian ghi "X nhận xử lý".
Luồng phụ: chọn *Giao cho…* một tài khoản đang hoạt động khác; chọn *Bỏ giao*. Ngoại lệ: sự cố đã đóng (409), tài khoản
đích bị khóa hoặc không tồn tại (422).

**UC20 Bắt đầu xử lý.** Tiền điều kiện: sự cố ở *mở* hoặc *đã xác nhận*. Hệ thống chuyển sang *đang xử lý*, ghi mốc; nếu
chưa có người phụ trách thì gán người bấm; nếu đang *mở* thì ghi luôn mốc xác nhận.

**UC23 Xác nhận / đóng hàng loạt.** Operator chọn nhiều dòng ở danh sách → *Xác nhận*, *Gán người phụ trách*, *Đánh dấu báo giả*
(một lý do dùng chung) hoặc *Đóng* (một kết luận dùng chung) → hệ thống xử lý từng sự cố, trả bảng kết quả: thành công, bỏ qua (đã ở trạng thái đích), thất bại kèm lý do (vd.
còn firing). Giao diện báo bằng toast và đánh dấu các dòng lỗi.

**UC25 Quản lý lịch bảo trì.** Admin chọn máy (và tùy chọn một dịch vụ), thời điểm bắt đầu (mặc định ngay), thời lượng
hoặc thời điểm kết thúc, lý do → hệ thống tạo silence trong Alertmanager, lưu lịch kèm người tạo, ghi audit. Admin hủy một
lịch đang hiệu lực hoặc sắp tới → hệ thống expire silence, ghi audit, đối soát cảnh báo. Ngoại lệ: máy đang chạy kịch
bản lỗi (409), Alertmanager không trả lời (503, không lưu gì).

\* MoSCoW: **M** = phải có, **S** = nên có, **C** = có thì tốt. Nếu trễ tiến độ, cắt từ C rồi tới S.
