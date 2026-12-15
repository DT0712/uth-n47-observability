# ADR-0010: Kịch bản lỗi nhiều bước và hai chế độ đo/khám phá

- **Trạng thái:** Chấp nhận — 2026-12-15

## Bối cảnh
Kịch bản ban đầu chỉ gây một lỗi trên một máy và phục vụ một mục đích: đo thời gian phát hiện. Muốn xem lỗi **lan truyền** (vd.
CPU web cao rồi dừng postgresql) thì cần nhiều lỗi, nhiều máy, lệch giờ nhau. Nhưng khi các lỗi chồng nhau, cảnh báo của lỗi này
trễ đi hoặc đến sớm vì lỗi kia, nên thời gian phát hiện không còn so sánh được với số liệu đã đo ở GĐ3.

## Quyết định
- **Kịch bản là danh sách bước** (1–8 bước). Mỗi bước là một lỗi cơ bản sẵn có của `obslab-fault`, trên một máy, có `start_after_s`
  và `hold_s`. Không thêm lệnh mới trên VM: ADR-0007 giữ nguyên hiệu lực và mỗi bước vẫn có thời hạn tự gỡ riêng.
- **Hai chế độ:**

  | | `measure` (Đo) | `explore` (Khám phá) |
  |---|---|---|
  | Số bước | đúng 1, bắt đầu ngay | 1–8, nhiều máy, lệch giờ |
  | Tính vào thống kê thời gian phát hiện | có, khi hợp lệ | không bao giờ |
  | Tự hủy theo ảnh hưởng | không (làm sai T0/T1) | có ([ADR-0011](0011-co-che-bao-ve-kich-ban-loi.md)) |

- **Khóa theo máy**: lần chạy khóa mọi máy của các bước trong suốt lần chạy (`fault_host_locks`, khóa chính là tên máy), mở rộng
  BR-06 cho lần chạy nhiều máy. Hai bước trên cùng một máy không được chồng thời gian.
- **Mỗi bước có T0 và thời gian phát hiện riêng.** Cảnh báo được khớp theo từng bước; các cột phát hiện của lần chạy `explore` để trống.
- **Mẫu kịch bản** lưu trong CSDL, có phiên bản. Lần chạy giữ `template_snapshot`, nên sửa hoặc xóa mẫu không làm đổi lịch sử.

## Hệ quả
- (+) Số liệu GĐ3 và số đo mới cùng một cách đo, so sánh được; xem lan truyền không làm bẩn thống kê.
- (+) Giới hạn an toàn ở VM không đổi.
- (−) Bộ chạy phức tạp hơn: theo dõi nhiều bước, khóa nhiều máy, khôi phục từng bước khi backend khởi động lại.
- (−) Chỉ số ảnh hưởng (probe, lưu lượng, 5xx, p95) là của cả lab, nên không biết phần nào do bước nào gây ra.

## Phương án đã cân nhắc
- **Một chế độ, tự loại lần chạy nhiều bước khỏi thống kê**: người dùng không biết trước kết quả có được tính không; ghi rõ chế độ
  thì chọn trước khi chạy.
- **Công cụ chaos có sẵn** (Chaos Mesh, Litmus, Pumba): nhắm tới Kubernetes hoặc container, trong khi lab là dịch vụ systemd trên VM.
- **Viết kịch bản nhiều bước bằng shell trên VM**: phải mở rộng danh sách lệnh được phép qua SSH, và một VM không điều phối được VM khác.
