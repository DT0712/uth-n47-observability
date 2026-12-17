# Tài liệu phân tích thiết kế: mục lục

Mục lục của phần phân tích (A1–A8) và thiết kế (B1–B13), dùng để viết chương 2 và chương 3 của
[báo cáo cuối kỳ](bao-cao-cuoi-ky.md). Mọi sơ đồ vẽ bằng Mermaid, GitHub hiển thị trực tiếp.

## A. Phân tích

| Mã | Nội dung | Tài liệu | Sơ đồ |
|---|---|---|---|
| A1 | Bối cảnh, vấn đề, mục tiêu, phạm vi | [nghiep-vu.md, mục 1](../01-phan-tich/nghiep-vu.md#1-bối-cảnh-và-vấn-đề) và [mục 2](../01-phan-tich/nghiep-vu.md#2-phạm-vi) | |
| A2 | Thuật ngữ | [nghiep-vu.md, mục 3](../01-phan-tich/nghiep-vu.md#3-thuật-ngữ) | |
| A3 | Quy trình nghiệp vụ và quy tắc BR-01…BR-09 | [nghiep-vu.md, mục 4](../01-phan-tich/nghiep-vu.md#4-quy-trình-nghiệp-vụ) | 3 lưu đồ |
| A4 | Tác nhân, sơ đồ và danh sách use case | [use-case.md](../01-phan-tich/use-case.md) | Use case |
| A5 | Đặc tả use case chi tiết | [dac-ta-use-case.md](../01-phan-tich/dac-ta-use-case.md) **(mới)** | Quan hệ use case, 2 lưu đồ |
| A6 | Yêu cầu chức năng | [yeu-cau.md, mục 1](../01-phan-tich/yeu-cau.md#1-yêu-cầu-chức-năng) | |
| A7 | Yêu cầu phi chức năng và ràng buộc | [yeu-cau.md, mục 2](../01-phan-tich/yeu-cau.md#2-yêu-cầu-phi-chức-năng) và [mục 3](../01-phan-tich/yeu-cau.md#3-ràng-buộc) | |
| A8 | Ma trận truy vết yêu cầu ↔ use case ↔ API ↔ test | [ma-tran-truy-vet.md](../01-phan-tich/ma-tran-truy-vet.md) **(mới)** | |

## B. Thiết kế

| Mã | Nội dung | Tài liệu | Sơ đồ |
|---|---|---|---|
| B1 | Kiến trúc tổng thể và thành phần portal | [kien-truc-portal.md](../02-thiet-ke/kien-truc-portal.md) | Kiến trúc |
| B2 | Các quyết định kiến trúc (11 ADR) | [adr/](../02-thiet-ke/adr/README.md) | |
| B3 | Sơ đồ triển khai: VM, mạng, cổng, container | [trien-khai.md](../02-thiet-ke/trien-khai.md) **(mới)** | Triển khai, mạng |
| B4 | Thiết kế giám sát: chỉ số, ngưỡng, 13 luật, inhibit | [thiet-ke-giam-sat.md](../02-thiet-ke/thiet-ke-giam-sat.md) **(mới)** | Luồng dữ liệu, inhibit |
| B5 | Mô hình dữ liệu (ERD) và ràng buộc | [erd.md](../02-thiet-ke/erd.md) | ERD |
| B6 | Từ điển dữ liệu, 15 bảng | [tu-dien-du-lieu.md](../02-thiet-ke/tu-dien-du-lieu.md) **(mới)** | |
| B7 | Sơ đồ lớp mức miền | [so-do-lop.md](../02-thiet-ke/so-do-lop.md) **(mới)** | 3 sơ đồ lớp |
| B8 | Sơ đồ tuần tự, 6 luồng | [so-do-tuan-tu.md](../02-thiet-ke/so-do-tuan-tu.md) | 6 sơ đồ tuần tự |
| B9 | Máy trạng thái sự cố và lần chạy kịch bản lỗi | [erd.md, sự cố](../02-thiet-ke/erd.md#máy-trạng-thái-sự-cố) và [lần chạy](../02-thiet-ke/erd.md#vòng-đời-lần-chạy-kịch-bản-lỗi) | 2 sơ đồ trạng thái |
| B10 | Thiết kế API | [api/README.md](../02-thiet-ke/api/README.md), [openapi.yaml](../02-thiet-ke/api/openapi.yaml) | |
| B11 | Bảo mật: mối đe dọa, biện pháp, ma trận phân quyền | [bao-mat.md](../02-thiet-ke/bao-mat.md) **(mới)** | Ranh giới tin cậy |
| B12 | Sitemap và luồng điều hướng | [sitemap.md](../02-thiet-ke/sitemap.md) **(mới)** | Sitemap, điều hướng |
| B13 | Thiết kế giao diện | [giao-dien.md](../02-thiet-ke/giao-dien.md) | |

## Đọc kèm

| Chủ đề | Tài liệu |
|---|---|
| Baseline và lý do chọn ngưỡng | [baseline.md](../05-thu-nghiem/baseline.md) |
| Kết quả đo thời gian phát hiện | [thoi-gian-phat-hien.md](../05-thu-nghiem/thoi-gian-phat-hien.md) |
| Kiểm portal trên lab thật | [kiem-portal-vm.md](../05-thu-nghiem/kiem-portal-vm.md) |

## Chỗ các tài liệu nói khác nhau

Các tài liệu đánh dấu **(mới)** lấy số liệu từ code và cấu hình ngày 2026-12-17. Vài tài liệu cũ chưa cập nhật theo; khi trích vào báo
cáo, dùng giá trị ở cột phải.

| Tài liệu cũ | Đang ghi | Giá trị đúng hiện tại |
|---|---|---|
| [02-thiet-ke/README.md](../02-thiet-ke/README.md) | 11 bảng, 35 đường dẫn, 42 thao tác, 9 ADR | 15 bảng, 48 đường dẫn, 59 thao tác, 11 ADR |
| [api/README.md](../02-thiet-ke/api/README.md) | 35 đường dẫn, 42 thao tác; ma trận quyền thiếu API thêm sau | Ma trận đủ ở [bao-mat.md](../02-thiet-ke/bao-mat.md#42-theo-api) |
| [kien-truc-portal.md, mục 2](../02-thiet-ke/kien-truc-portal.md#mô-đun-backend) | Có `detection.py`, `core/deps.py`, `api/webhooks` | Việc khớp cảnh báo nằm trong `fault_runner.py`; `deps.py` ở `api/`; webhook ở `api/incidents.py` |
