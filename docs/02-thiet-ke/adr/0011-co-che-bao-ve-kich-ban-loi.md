# ADR-0011: Cơ chế bảo vệ và tự hủy khi chạy kịch bản lỗi

- **Trạng thái:** Chấp nhận — 2026-12-15

## Bối cảnh
Trước đây chỉ có một lớp bảo vệ: lỗi tự gỡ khi hết hạn trên VM (ADR-0007). Với kịch bản nhiều bước (ADR-0010), lỗi kéo dài hơn và
chạm nhiều máy. Cần dừng sớm khi không còn quan sát được lab hoặc khi ảnh hưởng vượt mức chấp nhận, đồng thời tránh bấm nhầm trên
lab thật. Mặt khác, dừng sớm một lần **đo** sẽ làm sai chính thời gian cần đo.

## Quyết định
Các lớp, từ ngoài vào trong; chi tiết và biến cấu hình ở [kiến trúc mục 9](../kien-truc-portal.md#9-cơ-chế-an-toàn-của-kịch-bản-lỗi):

1. **Trước khi chạy:** chỉ admin; kiểm khóa lab, khóa máy, thời gian nghỉ 60 s. Trên lab thật phải gõ đúng tên các máy sẽ bị gây lỗi,
   **backend kiểm lại** và ghi nhật ký khi sai.
2. **Tự hủy vì an toàn** (cả hai chế độ): mất Prometheus quá 60 s; vượt tổng thời gian quá 30 s.
3. **Tự hủy vì ảnh hưởng** (chỉ `explore`): điểm ảnh hưởng người dùng ≥ ngưỡng (mặc định 70, đổi hoặc tắt được từng lần chạy); có cảnh
   báo critical trên máy ngoài phạm vi. `measure` không bao giờ bị hủy theo ảnh hưởng.
4. **Đếm ngược 15 s** trước khi tự hủy: hiện lý do, không gây thêm bước; điều kiện hết thì chạy tiếp.
5. **Dừng khẩn cấp** (nút và `Ctrl+Shift+X`): gỡ lỗi song song trên **mọi** VM, kể cả máy portal tưởng là rảnh.
6. **Lớp cuối:** timer tự gỡ trên VM, vẫn hoạt động khi portal hoặc mạng hỏng.

Điểm ảnh hưởng (0–100) tính ở backend bằng một hàm duy nhất, dùng chung cho trang giám sát, báo cáo và tự hủy. Sàn 70 điểm khi người
dùng gần như mất dịch vụ, vì cộng từng phần có thể cho điểm thấp dù trang web đã chết.

Khi có lần chạy khác trùng thời gian thì **tắt tự hủy theo ảnh hưởng** cho tất cả: chỉ số là của cả lab, không biết lần nào gây ra.
Hai điều kiện an toàn ở lớp 2 vẫn áp dụng.

## Hệ quả
- (+) Portal hỏng, mất mạng hay mất Prometheus đều không để lỗi treo.
- (+) Lần chạy bị hủy có lý do trong báo cáo và nhật ký, bị đánh dấu không hợp lệ nên không lọt vào thống kê.
- (−) `explore` dừng nginx chạm sàn 70 và tự hủy với ngưỡng mặc định; hộp thoại chạy cảnh báo trước, muốn quan sát tới cùng phải nâng
  ngưỡng hoặc tắt.
- (−) Điểm ảnh hưởng là chỉ số tự định nghĩa, không so sánh được với hệ thống khác.
- (−) Phát hiện mất Prometheus và tính điểm có độ trễ (hỏi mỗi 15 s, cộng đếm ngược), nên đây không phải cơ chế dừng tức thời.

## Phương án đã cân nhắc
- **Hủy ngay, không đếm ngược**: một lần scrape lỗi cũng đủ hủy oan lần chạy.
- **Tự hủy cả `measure` theo ảnh hưởng**: lần đo dừng nginx sẽ luôn bị hủy trước khi có cảnh báo, không đo được gì.
- **Chỉ kiểm tên máy ở giao diện**: gọi thẳng API thì bỏ qua được.
