# Sitemap và luồng điều hướng

Nguồn: `portal/frontend/src/routes/index.tsx` (đường dẫn), `components/AppSidebar.tsx` (menu) và các liên kết trong `pages/`. Bố cục
từng màn hình: [giao-dien.md](giao-dien.md).

## 1. Sitemap

```mermaid
flowchart LR
  L["/dang-nhap<br/>Đăng nhập"] --> ROOT["Khung portal<br/>menu bên trái"]
  ROOT --> TQ["/tong-quan<br/>Tổng quan"]
  ROOT --> MDV["/may-dich-vu<br/>Máy & dịch vụ"]
  ROOT --> SC["/su-co<br/>Sự cố"]
  ROOT --> RB["/runbook<br/>Runbook"]
  ROOT --> KB["/kich-ban-loi<br/>Kịch bản lỗi"]
  ROOT --> NG["/nguong<br/>Ngưỡng"]
  ROOT --> QT["/quan-tri<br/>Quản trị"]
  ROOT --> MK["/doi-mat-khau<br/>Đổi mật khẩu"]

  MDV --> M1["/may-dich-vu/:id<br/>Chi tiết máy"]
  MDV --> M2["/may-dich-vu/dich-vu/:id<br/>Chi tiết dịch vụ"]
  SC --> S1["/su-co/:id<br/>Chi tiết sự cố"]
  KB --> K1["/kich-ban-loi/:id<br/>Giám sát lần chạy"]
  K1 --> K2["/kich-ban-loi/:id/bao-cao<br/>Báo cáo lần chạy"]
  KB --> K3["/kich-ban-loi/thong-ke<br/>Thống kê"]
  KB --> K4["/kich-ban-loi/so-sanh<br/>So sánh hai lần chạy"]
  KB --> K5["/kich-ban-loi/thu-vien<br/>Thư viện"]
  K5 --> K6["/kich-ban-loi/thu-vien/moi<br/>Tạo mẫu"]
  K5 --> K7["/kich-ban-loi/thu-vien/:id/sua<br/>Sửa mẫu"]
  QT --> Q1["?tab=may<br/>Máy & dịch vụ"]
  QT --> Q2["?tab=nguoi-dung<br/>Người dùng"]
  QT --> Q3["?tab=nhat-ky<br/>Nhật ký"]

  classDef admin fill:#fde8e8,stroke:#c0392b,color:#000;
  class QT,Q1,Q2,Q3,K6,K7 admin;
```

Ô nền đỏ: chỉ admin. Menu bên trái có 7 mục; mục Quản trị ẩn với operator. Đổi mật khẩu mở từ menu tài khoản ở cuối thanh bên.

## 2. Danh sách trang

| Đường dẫn | Trang | Vai trò | Use case | Việc admin làm thêm |
|---|---|---|---|---|
| `/dang-nhap` | Đăng nhập | – | UC01 | |
| `/tong-quan` | Tổng quan | operator | UC02 | |
| `/may-dich-vu` | Danh sách máy, dịch vụ | operator | UC02, UC03 | |
| `/may-dich-vu/:id` | Chi tiết máy | operator | UC03, UC04 | |
| `/may-dich-vu/dich-vu/:id` | Chi tiết dịch vụ | operator | UC03, UC04 | |
| `/su-co` | Danh sách sự cố | operator | UC05 | |
| `/su-co/:id` | Chi tiết sự cố | operator | UC06–UC10 | |
| `/runbook` | Runbook (`?alert=<tên cảnh báo>`) | operator | UC10 | |
| `/kich-ban-loi` | Chạy kịch bản lỗi và lịch sử | operator (xem) | UC16, UC17, UC18 | Form chạy, dừng, khóa lab, nhả khóa máy, xuất báo cáo |
| `/kich-ban-loi/:id` | Giám sát lần chạy | operator (xem) | UC17 | Dừng, chạy lại |
| `/kich-ban-loi/:id/bao-cao` | Báo cáo lần chạy | operator | UC17 | Chạy lại |
| `/kich-ban-loi/thong-ke` | Thống kê thời gian phát hiện | operator | UC17 | |
| `/kich-ban-loi/so-sanh` | So sánh (`?a=<id>&b=<id>`) | operator | UC17 | |
| `/kich-ban-loi/thu-vien` | Thư viện mẫu | operator (xem) | UC16 | Chạy, nhân bản, sửa, xóa mẫu |
| `/kich-ban-loi/thu-vien/moi` | Tạo mẫu (`?tu=<id>` để nhân bản) | admin | UC16 | |
| `/kich-ban-loi/thu-vien/:id/sua` | Sửa mẫu | admin | UC16 | |
| `/nguong` | Ngưỡng hiện hành | operator | UC11 | |
| `/quan-tri` | Quản trị: máy và dịch vụ, người dùng, nhật ký | admin | UC13, UC14 | |
| `/doi-mat-khau` | Đổi mật khẩu của mình | operator | UC01 | |
| `/` | Chuyển tới `/tong-quan` | operator | | |
| Đường dẫn khác | Trang 404, có nút về Tổng quan và Sự cố | operator | | |

## 3. Luồng điều hướng chính

```mermaid
flowchart TD
  DN[Đăng nhập] -- "đúng, về trang định vào" --> TQ[Tổng quan]
  TQ -- "ô Máy đang giám sát, Máy DOWN" --> MDV[Máy & dịch vụ]
  TQ -- "ô Cảnh báo đang firing" --> SCF["Sự cố, lọc firing"]
  TQ -- "ô Sự cố đang mở" --> SC[Sự cố]
  TQ -- "ô Kịch bản lỗi đang chạy" --> KB[Kịch bản lỗi]
  SC --> CT[Chi tiết sự cố]
  SCF --> CT
  CT -- "Mở trang runbook" --> RB[Runbook]
  CT -- "sự cố thử nghiệm" --> LC[Giám sát lần chạy]
  CT -. "tab mới" .-> GF[(Grafana)]
  MDV --> MAY[Chi tiết máy]
  MDV --> DV[Chi tiết dịch vụ]
  MAY --> DV
  MAY -- "sự cố của máy" --> SC
  DV -- "sự cố của máy" --> SC
  MAY -- "kịch bản lỗi" --> KB
  MAY -. "tab mới" .-> GF
  DV -. "tab mới" .-> GF
  KB -- "chạy, hoặc bấm lịch sử" --> LC
  KB --> TV[Thư viện]
  TV -- "chạy mẫu" --> LC
  TV -- "tạo, nhân bản, sửa" --> TM[Trình tạo mẫu]
  KB --> TK[Thống kê]
  TK -- "bấm trường hợp, lọc sẵn" --> KB
  KB -- "chọn hai lần chạy" --> SS[So sánh]
  LC -- "khi đã kết thúc" --> BC[Báo cáo]
  BC --> SS
  LC --> SS
```

## 4. Quy tắc điều hướng

- **Chưa đăng nhập hoặc phiên hết hạn:** chuyển về `/dang-nhap`, đăng nhập xong quay lại đúng trang và bộ lọc cũ.
- **Operator mở trang của admin:** đưa về `/tong-quan`. Đây chỉ là ẩn giao diện; quyền thật được kiểm ở backend
  ([ma trận phân quyền](bao-mat.md#4-ma-trận-phân-quyền)).
- **Bộ lọc nằm trên URL** (tổng quan, máy, sự cố, lịch sử, thống kê), nên chia sẻ liên kết và nút Back giữ nguyên bộ lọc.
- **Đang có lần chạy kịch bản lỗi:** admin rời khỏi phần Kịch bản lỗi bằng liên kết, hoặc đóng tab, thì được hỏi xác nhận. Rời trang
  không dừng lần chạy. Nút Back của trình duyệt chưa chặn được.
- **Chế độ Trình chiếu:** tự chuyển vòng Tổng quan → Máy & dịch vụ → Sự cố mỗi 20 giây, phím ← → để chuyển tay, Esc để thoát.
- **Dừng khẩn cấp:** admin bấm Ctrl+Shift+X ở bất kỳ trang nào để mở hộp xác nhận.
