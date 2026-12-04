# Máy đo: htbichhue (2026-12-02 01:35 → 12-03 01:35)

| Thành phần | Giá trị |
|---|---|
| Máy | Dell Inspiron 15 3530 |
| CPU | 13th Gen Intel Core i7-1355U (10 nhân, 12 luồng) |
| RAM | 16 GB (Windows báo 15,7 GB) |
| Hệ điều hành | Windows 11 Home Single Language 10.0.26300 |
| VirtualBox / Vagrant | 7.2.22 / 2.4.9 |
| VM | monitor 2 GB, web 1 GB, db 1,5 GB (mặc định của `.env.example`) |
| Ảo hóa | Hyper-V/WSL2 đang bật cùng VirtualBox |

Việc bất thường trong lúc đo: không có lần ngủ, khởi động lại hay kịch bản lỗi nào.

Đây là lần đo thứ ba; hai lần trước bị loại vì máy mất sạc ban đêm rồi ngủ (Modern Standby, S0):

- Lần 1 (2026-11-30 12:36 → 12-01 12:36): mất sạc 22:31–00:30, màn hình tự tắt 23:48, Windows dừng hẳn khoảng 15 phút khi
  chạy pin ("Austerity Battery Drain Budget Exceeded"), mất 919 s dữ liệu trên cả 3 VM.
- Lần 2 (bắt đầu 2026-12-01 12:52, dừng sớm lúc 12-02 01:35): mất sạc 00:56–01:24, màn hình tắt sau 3 phút khi chạy pin,
  máy ngủ, mất 708 s dữ liệu.

Máy này dùng Modern Standby nên `baseline.py` (ES_SYSTEM_REQUIRED) không ngăn được việc tắt màn hình dẫn tới ngủ. Trước
lần đo này đã đặt `powercfg /change monitor-timeout-ac 0` / `-dc 0` và `standby-timeout-ac 0` / `-dc 0` (màn hình không
tắt, máy không ngủ cả khi cắm sạc lẫn chạy pin).

RAM trống của Windows thấp, đây là điểm khác máy mẫu: lúc vừa `vagrant up` chỉ còn khoảng 0,7–1,3 GB và Windows phân trang
mạnh trong vài phút đầu (tới khoảng 35 000 trang/giây) rồi giảm dần. Trong lúc đo, RAM trống thấp nhất
2 081 MB, cao nhất 3 288 MB (khuyến nghị ≥ 2 048 MB). Prometheus đánh giá luật trễ tối đa
0.255 s, vòng luật bị lỡ 0.0; 0 dòng sức khỏe có target down, lỗi giả lập
hoặc cảnh báo đang bật (`health.jsonl`, 144 dòng).
