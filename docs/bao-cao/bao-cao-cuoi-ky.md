# BÁO CÁO CUỐI KỲ – HỌC KỲ DOANH NGHIỆP

**Đề tài N4.7: Xây dựng hệ thống giám sát máy chủ, Cloud và trung tâm dữ liệu**

> **BẢN NHÁP (2026-12-17). Xóa khung này trước khi nộp.**
>
> - `[ĐIỀN: …]`: thông tin chỉ nhóm mới biết. `[XÁC NHẬN: …]`: câu đã viết theo dấu vết trong repo, nhóm cần kiểm tra lại.
> - `[HÌNH …]`: vị trí chèn hình, kèm nguồn lấy hình. Danh mục đầy đủ ở Phụ lục A.
> - *(Nguồn: …)*: tệp chứa số liệu, đường dẫn tính từ gốc repo. Bảng tra ở Phụ lục B.
> - Các điểm phải xử lý trước khi nộp nằm ở Phụ lục C.

---

## Chương 1. Giới thiệu doanh nghiệp và vị trí thực hiện

*Chương này chỉ có khung và câu hỏi gợi ý, nhóm tự viết.*

### 1.1. Giới thiệu doanh nghiệp VP NEt

`[ĐIỀN]`

- Tên đầy đủ, tên viết tắt, cách viết hoa chính thức của doanh nghiệp là gì? (Mẫu báo cáo ghi "VP NEt", còn `de-tai.md` ghi "mentor VNPT".)
- Doanh nghiệp thành lập năm nào, trụ sở ở đâu, quy mô bao nhiêu người?
- Cơ cấu tổ chức gồm những khối hoặc phòng ban nào?
- Thông tin lấy từ đâu (trang web chính thức, tài liệu mentor cung cấp), truy cập ngày nào?

`[HÌNH 1.1: Logo hoặc sơ đồ tổ chức của doanh nghiệp, nếu được phép sử dụng]`

### 1.2. Lĩnh vực hoạt động

`[ĐIỀN]`

- Sản phẩm, dịch vụ chính là gì? Khách hàng là ai?
- Mảng nào liên quan trực tiếp tới hạ tầng số, máy chủ, Cloud hoặc trung tâm dữ liệu?
- Vì sao giám sát hạ tầng quan trọng với doanh nghiệp này?

### 1.3. Bộ phận tham gia

`[ĐIỀN]`

- Nhóm được phân về bộ phận nào? Bộ phận đó phụ trách việc gì?
- Bộ phận đang dùng công cụ giám sát nào (nếu được phép nêu)?
- Đề tài N4.7 liên hệ thế nào với công việc của bộ phận?

### 1.4. Vị trí và vai trò của sinh viên

`[ĐIỀN]`

- Vị trí chính thức của từng sinh viên trong kỳ doanh nghiệp là gì?
- Hình thức làm việc (tại văn phòng, từ xa), thời gian, số buổi mỗi tuần?
- Ai chịu trách nhiệm phần nào của đề tài?

| Họ tên | MSSV | Vai trò | Phần việc chính |
|---|---|---|---|
| `[ĐIỀN]` | `[ĐIỀN]` | `[ĐIỀN]` | `[ĐIỀN]` |

### 1.5. Mentor và nhóm làm việc

`[ĐIỀN]`

- Họ tên, chức danh của mentor doanh nghiệp và giảng viên hướng dẫn?
- Tần suất họp, kênh trao đổi, cách báo cáo tiến độ?
- Mentor đã góp ý những gì, vào ngày nào, và nhóm đã thay đổi gì theo góp ý? (Ghi lại được góp ý cụ thể thì phần này có giá trị nhất.)

---

## Chương 2. Tổng quan dự án

### 2.1. Bối cảnh và mục tiêu

Trong một hệ thống gồm nhiều máy chủ và dịch vụ, người vận hành cần biết sớm khi một thành phần gặp sự cố, hiểu sự cố ảnh hưởng tới đâu và có hướng dẫn để xử lý. Đề tài N4.7 đặt ra bài toán này ở quy mô phòng thí nghiệm: xây dựng dashboard thống nhất cho máy chủ và dịch vụ, phát hiện bất thường theo ngưỡng, và minh họa quá trình cảnh báo. Sản phẩm là một nguyên mẫu trong môi trường kiểm soát, không thay thế hệ thống NOC hay DCIM chính thức *(Nguồn: `de-tai.md`)*.

Từ yêu cầu của đề tài, nhóm em xác định bốn mục tiêu:

1. Thu thập metric sức khỏe của nhiều máy chủ và dịch vụ, lưu lịch sử và hiển thị theo thời gian.
2. Xây dựng dashboard và bộ luật cảnh báo có thể kiểm thử, với ngưỡng có căn cứ đo đạc.
3. Mô phỏng các kịch bản lỗi và **đo thời gian phát hiện**, tức khoảng thời gian từ lúc gây lỗi tới lúc hệ thống nhận được cảnh báo.
4. Phát triển web portal hỗ trợ quy trình xử lý cảnh báo từ lúc tiếp nhận tới khi đóng sự cố, có runbook và phân biệt báo giả.

Ban đầu nhóm em chạy toàn bộ hệ thống bằng Docker Compose trên một máy. Giảng viên phản hồi rằng hệ thống giám sát phải thể hiện được việc theo dõi nhiều máy chủ riêng biệt. Ở tuần 6, nhóm em lập lại kế hoạch, chuyển sang mô hình ba máy ảo và bổ sung web portal *(Nguồn: `docs/02-thiet-ke/adr/0001-moi-truong-3-vm-vagrant.md`, `docs/lo-trinh.md`)*.

`[HÌNH 2.1: Hai sơ đồ đặt cạnh nhau, "trước" (Docker Compose một máy) và "sau" (3 máy ảo). Vẽ theo ADR-0001]`

### 2.2. Vấn đề cần giải quyết

Nhóm em phân tích hiện trạng thường gặp ở các hệ thống nhỏ và đối chiếu với hướng giải quyết trong đề tài.

**Bảng 2.1. Vấn đề và hướng giải quyết** *(Nguồn cột 1 và 2: `docs/01-phan-tich/nghiep-vu.md`, mục 1)*

| Vấn đề | Hệ quả | Hướng giải quyết |
|---|---|---|
| Không có cái nhìn thống nhất về sức khỏe máy và dịch vụ | Phải SSH vào từng máy; chỉ biết có sự cố khi người dùng báo | Prometheus thu thập tập trung, dashboard Grafana và trang Tổng quan của portal |
| Ngưỡng cảnh báo không có căn cứ | Báo giả quá nhiều hoặc bỏ sót sự cố | Đo baseline 24 giờ rồi mới chốt ngưỡng |
| Cảnh báo không được theo dõi tới khi xử lý xong | Không biết ai xử lý, xử lý thế nào, có phải báo giả không | Vòng đời sự cố trên portal, lưu người thực hiện và thời điểm |
| Không có hướng dẫn xử lý | Mỗi lần sự cố lại phải tự tìm hiểu | Mỗi loại cảnh báo có một runbook |
| Không đo được hiệu quả giám sát | Không biết mất bao lâu để phát hiện sự cố | Kịch bản lỗi có kiểm soát, tự động tính thời gian phát hiện |

Trong năm vấn đề, vấn đề cuối là trọng tâm thực nghiệm của đề tài. Một hệ thống cảnh báo "có hoạt động" chưa đủ, nhóm em cần trả lời được bằng số liệu: lỗi loại nào được phát hiện sau bao lâu, và phép đo đáng tin đến mức nào.

`[HÌNH 2.2: Lưu đồ quy trình xử lý cảnh báo. Nguồn: sơ đồ Mermaid tại docs/01-phan-tich/nghiep-vu.md, mục 4.1]`

### 2.3. Phạm vi công việc

**Trong phạm vi** *(Nguồn: `docs/01-phan-tich/nghiep-vu.md`, mục 2)*:

- Ba máy ảo do nhóm quản lý: `monitor`, `web`, `db`.
- Metric CPU, RAM, đĩa, mạng, uptime, tình trạng endpoint, Nginx và PostgreSQL.
- Cảnh báo theo ngưỡng bằng Prometheus và Alertmanager, ngưỡng chốt sau khi đo baseline.
- Web portal: tổng quan, chi tiết, quản lý máy và dịch vụ, xử lý sự cố, runbook, chạy kịch bản lỗi, báo cáo.

**Ngoài phạm vi**:

- Kết nối hệ thống hoặc trung tâm dữ liệu thật; dùng dữ liệu nhạy cảm hay thông tin đăng nhập của môi trường sản xuất.
- Gửi thông báo ra kênh bên ngoài (email, SMS, chat).
- Phát hiện bất thường bằng học máy.
- Thu thập và phân tích log tập trung.

Công việc được chia thành chín giai đoạn, từ GĐ0 tới GĐ8. Nguyên tắc là làm xong phần lõi giám sát và kịch bản lỗi trước để đạt tiêu chí nghiệm thu tối thiểu, sau đó mới phát triển portal.

**Bảng 2.2. Các giai đoạn thực hiện** *(Nguồn: `docs/lo-trinh.md`)*

| GĐ | Tuần dự kiến | Nội dung |
|---|---|---|
| 0 | 6 | Tái cấu trúc, phân tích nghiệp vụ, yêu cầu, use case |
| 1 | 6–7 | Hạ tầng 3 máy ảo, script cài đặt tự động |
| 2 | 7–8 | Lõi giám sát: thu thập, luật cảnh báo, dashboard |
| 3 | 8–9 | Kịch bản lỗi, baseline 24 giờ, đo thời gian phát hiện |
| 4 | 9 | Thiết kế portal: kiến trúc, ERD, API, sơ đồ tuần tự |
| 5 | 10–12 | Backend |
| 6 | 11–14 | Frontend |
| 7 | 14–15 | Kịch bản lỗi trong portal, đối chiếu kết quả, tích hợp Grafana |
| 8 | 16–18 | Thử nghiệm bổ sung, hoàn thiện tài liệu, demo |

`[HÌNH 2.3: Biểu đồ Gantt. Nguồn: sơ đồ Mermaid tại docs/lo-trinh.md]`

### 2.4. Yêu cầu

Nhóm em gán mã cho từng yêu cầu để truy vết tới thiết kế, mã nguồn và kiểm thử, đồng thời xếp ưu tiên theo phương pháp MoSCoW: M (phải có), S (nên có), C (có thì tốt). Tổng cộng có 12 yêu cầu cho hạ tầng giám sát (FR-M01 đến FR-M12), 18 yêu cầu cho portal (FR-P01 đến FR-P18) và 15 yêu cầu phi chức năng (NFR-01 đến NFR-15) *(Nguồn: `docs/01-phan-tich/yeu-cau.md`)*.

**Bảng 2.3. Các nhóm yêu cầu chức năng chính**

| Nhóm | Nội dung | Mã |
|---|---|---|
| Thu thập và lưu trữ | Metric của 3 máy ảo, Nginx, PostgreSQL, endpoint; lưu mặc định 15 ngày | FR-M01 – M04 |
| Cảnh báo | Luật cho tài nguyên, dịch vụ, endpoint; ngưỡng tách riêng khỏi luật | FR-M05, M06 |
| Hiển thị | Dashboard Grafana quản lý bằng tệp trong git; trang tổng quan và chi tiết trên portal | FR-M07, FR-P03 – P06 |
| Thử nghiệm | Kịch bản lỗi có thời hạn, đo baseline, tính thời gian phát hiện | FR-M08 – M11, FR-P13 – P15 |
| Xử lý sự cố | Nhận webhook, xác nhận, ghi chú, báo giả, đóng, runbook | FR-P08 – P11 |
| Quản trị | Đăng nhập, hai vai trò, máy và dịch vụ, người dùng, nhật ký thao tác | FR-P01, P02, P07, P16, P17 |

**Bảng 2.4. Một số yêu cầu phi chức năng quan trọng**

| Mã | Yêu cầu |
|---|---|
| NFR-03 | Phân quyền kiểm tra ở backend; operator gọi API của admin nhận mã 403 |
| NFR-04 | SSH gây lỗi bị giới hạn; portal không chạy được lệnh tùy ý trên máy ảo |
| NFR-06 | Nhận webhook idempotent: gửi lặp không tạo bản ghi trùng |
| NFR-07 | Kịch bản lỗi luôn tự khôi phục khi hết hạn, kể cả khi mất kết nối portal |
| NFR-08 | Mốc thời gian chính xác tới mili-giây, cùng nguồn đồng hồ cho lúc gây lỗi và lúc nhận cảnh báo |
| NFR-10 | Tổng RAM cấp cho 3 máy ảo không quá 6,5 GB trên máy 16 GB |

Hệ thống có hai tác nhân là người. **Operator** theo dõi và xử lý sự cố. **Admin** có mọi quyền của operator, thêm quyền quản trị và chạy kịch bản lỗi. Nhóm em đặc tả 18 use case, UC01 đến UC18 *(Nguồn: `docs/01-phan-tich/use-case.md`)*.

`[HÌNH 2.4: Sơ đồ use case. Nguồn: sơ đồ Mermaid tại docs/01-phan-tich/use-case.md, mục 2]`

### 2.5. Công nghệ và công cụ sử dụng

**Bảng 2.5. Công nghệ sử dụng** *(Nguồn phiên bản: `monitor/docker-compose.yml`, `provision/versions.env`, `portal/backend/requirements.txt`, `portal/frontend/package.json`, ADR-0001)*

| Lớp | Công nghệ | Phiên bản | Vai trò |
|---|---|---|---|
| Hạ tầng | Vagrant / VirtualBox | 2.4.9 / 7.2.22 | Dựng 3 máy ảo từ mã cấu hình |
| | Ubuntu | 24.04 | Hệ điều hành máy ảo |
| | Docker Engine | 27.3.1 | Chạy các thành phần trên máy `monitor` |
| Giám sát | Prometheus | 2.54.1 | Thu thập, lưu metric, đánh giá luật |
| | Alertmanager | 0.27.0 | Gom nhóm, chặn cảnh báo thừa, gửi webhook |
| | Grafana | 11.2.0 | Dashboard |
| | Node Exporter | 1.8.2 | Metric của máy |
| | Blackbox Exporter | 0.25.0 | Kiểm tra endpoint từ bên ngoài |
| | Nginx / PostgreSQL Exporter | 1.3.0 / 0.15.0 | Metric của dịch vụ |
| Backend | Python, FastAPI | 3.12, 0.115.6 | REST API của portal |
| | SQLAlchemy, Alembic | 2.0.36, 1.14.0 | Truy cập CSDL, quản lý phiên bản lược đồ |
| | PostgreSQL | 16 | CSDL của portal và của ứng dụng demo |
| Frontend | React, TypeScript, Vite | 18.3.1, 5.6.3, 5.4.11 | Giao diện web |
| | Apache ECharts | 5.5.1 | Biểu đồ |
| Kiểm thử | pytest, Vitest, promtool | 8.3.4, 2.1.8, theo Prometheus | Kiểm thử backend, frontend, luật cảnh báo |
| Quản lý mã nguồn | Git, GitHub | – | Phiên bản hóa mã, cấu hình, tài liệu, dữ liệu đo |

Nhóm em có dùng trợ lý lập trình AI Claude Code. Phạm vi sử dụng được khai báo ở mục [Công cụ hỗ trợ](#công-cụ-hỗ-trợ).

`[HÌNH 2.5: Dải logo các công nghệ theo lớp hạ tầng, giám sát, portal (tùy chọn)]`

---

## Chương 3. Nội dung thực hiện

### 3.1. Phân tích công việc

Nhóm em chia bài toán thành ba khối và giải quyết theo thứ tự phụ thuộc.

1. **Lõi giám sát** (GĐ1, GĐ2): có metric và cảnh báo đúng thì các phần sau mới có ý nghĩa.
2. **Thử nghiệm** (GĐ3): gây lỗi có kiểm soát, đo baseline và đo thời gian phát hiện.
3. **Portal** (GĐ4 đến GĐ7): tổ chức quy trình xử lý của con người quanh cảnh báo và tự động hóa việc thử nghiệm.

Từ phân tích nghiệp vụ, nhóm em rút ra chín quy tắc, BR-01 đến BR-09 *(Nguồn: `docs/01-phan-tich/nghiep-vu.md`)*. Bốn quy tắc ảnh hưởng nhiều nhất tới thiết kế là:

- **Hai loại trạng thái độc lập (BR-01).** Trạng thái kỹ thuật của cảnh báo (*firing*, *resolved*) tách khỏi trạng thái xử lý của sự cố (mở, đã xác nhận, đã đóng). Cảnh báo tự hết không có nghĩa là sự cố đã có kết luận. Ngược lại, không được đóng sự cố khi cảnh báo còn *firing*, trừ khi đánh dấu báo giả.
- **Gộp sự cố theo cặp (tên cảnh báo, đối tượng) (BR-08).** Nếu cảnh báo lặp lại khi sự cố chưa đóng, đợt mới được gắn vào sự cố đó. Nhờ vậy người trực không phải xử lý nhiều hồ sơ cho cùng một vấn đề.
- **Không chạy hai kịch bản cùng lúc trên một máy ảo (BR-06).** Hai lỗi chồng nhau làm nhiễu phép đo.
- **Sự cố thử nghiệm không phải báo giả (BR-09).** Cảnh báo do kịch bản lỗi gây ra là phát hiện đúng, nên được gắn nhãn riêng và loại khỏi tỉ lệ báo giả.

**Phân tích thời gian phát hiện.** Thời gian phát hiện bằng T1 − T0, trong đó T0 là lúc gây lỗi và T1 là lúc nhận được cảnh báo. Với cấu hình của nhóm em, nó gồm các thành phần sau:

**Bảng 3.1. Các thành phần của thời gian phát hiện** *(Nguồn: `docs/05-thu-nghiem/thoi-gian-phat-hien.md`)*

| Thành phần | Giá trị |
|---|---|
| Chờ lần thu thập (scrape) kế tiếp | 0–15 s |
| Chờ lần đánh giá luật kế tiếp | 0–15 s |
| Điều kiện phải đúng liên tục (`for`) | 30 s với cảnh báo dịch vụ ngừng, 60 s với cảnh báo tài nguyên, độ trễ, tỉ lệ lỗi |
| Alertmanager chờ gom nhóm (`group_wait`) | 5 s |

Như vậy cảnh báo dịch vụ ngừng có thời gian lý thuyết từ 35 s tới 65 s. Cảnh báo dựa trên tốc độ trong cửa sổ một phút (CPU, độ trễ, tỉ lệ lỗi) lâu hơn, vì giá trị trung bình cần thêm thời gian để vượt ngưỡng. Nhóm em dùng phân tích này để kiểm tra tính hợp lý của kết quả đo ở mục 3.4.

`[HÌNH 3.1: Trục thời gian của một lần phát hiện lỗi: T0 → scrape → đánh giá luật → for → group_wait → T1. Vẽ mới theo Bảng 3.1]`

### 3.2. Phương pháp và giải pháp

#### 3.2.1. Kiến trúc tổng thể

Hệ thống gồm ba máy ảo trong mạng riêng `192.168.56.0/24`, chạy trên một máy Windows 16 GB RAM *(Nguồn: ADR-0001, `.env.example`)*.

**Bảng 3.2. Các máy ảo**

| Máy ảo | Tài nguyên | Vai trò |
|---|---|---|
| `monitor` (192.168.56.10) | 2 vCPU, 2 GB | Prometheus, Alertmanager, Grafana, Blackbox, alert-recorder, portal |
| `web` (192.168.56.11) | 1 vCPU, 1 GB | Nginx và ứng dụng demo |
| `db` (192.168.56.12) | 1 vCPU, 1,5 GB | PostgreSQL của ứng dụng demo |

Tổng RAM cấp phát là 4,5 GB, nằm trong giới hạn 6,5 GB của NFR-10. Cả ba máy đều chạy Node Exporter. Dịch vụ trên `web` và `db` được cài trực tiếp và quản lý bằng systemd, để kịch bản "dừng dịch vụ" giống với máy chủ thật. Các thành phần trên `monitor` chạy bằng Docker Compose để cố định phiên bản và dễ dựng lại (ADR-0002).

`[HÌNH 3.2: Sơ đồ kiến trúc tổng thể (bắt buộc). Nguồn: sơ đồ Mermaid tại README.md, mục "Kiến trúc"; nên vẽ lại bằng draw.io để in rõ]`

Luồng cảnh báo diễn ra như sau. Prometheus thu thập metric mỗi 15 giây và so với ngưỡng. Khi điều kiện đúng liên tục đủ lâu, cảnh báo được chuyển sang Alertmanager. Alertmanager gom nhóm, chặn cảnh báo thừa rồi gửi webhook song song tới hai nơi: portal, để xử lý sự cố, và `alert-recorder`, một dịch vụ nhỏ ghi thời điểm nhận vào tệp. Hai nhánh độc lập giúp dữ liệu đo không bị mất khi portal lỗi và cho phép đối chứng phép tính của portal (ADR-0006).

#### 3.2.2. Các quyết định thiết kế chính

Mỗi quyết định quan trọng được ghi thành một ADR (Architecture Decision Record) gồm bối cảnh, quyết định, hệ quả và phương án đã cân nhắc. Dự án có 11 ADR *(Nguồn: `docs/02-thiet-ke/adr/README.md`)*.

**Bảng 3.3. Các quyết định tiêu biểu**

| ADR | Quyết định | Lý do |
|---|---|---|
| 0004 | Ngưỡng là recording rule riêng (`lab:threshold:*`), có trạng thái tạm thời hoặc đã chốt | Đổi ngưỡng không phải sửa luật; luật, dashboard và portal dùng chung một nguồn |
| 0005 | Portal có CSDL riêng trên `monitor` | Kịch bản làm hỏng PostgreSQL trên `db` không được làm sập công cụ xử lý chính sự cố đó |
| 0006 | Gửi cảnh báo song song tới `alert-recorder` | Có dữ liệu đối chứng độc lập |
| 0007 | Gây lỗi qua SSH bị giới hạn, chỉ admin | Lộ khóa SSH cũng không chiếm được máy ảo |
| 0010 | Hai chế độ: Đo (một bước) và Khám phá (1–8 bước) | Quan sát lỗi lan truyền mà không làm nhiễu thống kê |
| 0011 | Nhiều lớp bảo vệ khi gây lỗi | Lỗi không bị treo khi portal, mạng hoặc Prometheus hỏng |

#### 3.2.3. Chống cảnh báo thừa

Khi Nginx dừng, endpoint cũng hỏng và ứng dụng phía sau không truy cập được. Nếu hệ thống gửi cả ba cảnh báo, người trực khó nhận ra nguyên nhân. Nhóm em dùng hai lớp:

1. **Trong luật Prometheus:** toán tử `unless` loại cảnh báo hệ quả khi nguyên nhân đã thấy rõ.
2. **Trong Alertmanager:** luật *inhibit* chặn thông báo hệ quả khi cảnh báo gốc đang *firing*.

```yaml
# Rút gọn từ monitor/prometheus/rules/alerts.yml
- alert: ServiceDown
  expr: (up{job="demo-app"} == 0) unless on(host) (nginx_up{job="nginx"} == 0)
  for: 30s
```

#### 3.2.4. Thiết kế portal

Portal gồm ba container: `portal-web` (Nginx phục vụ giao diện React và chuyển tiếp `/api`), `portal-api` (FastAPI) và `portal-db` (PostgreSQL 16). Chỉ `portal-web` mở cổng, và cổng này chỉ truy cập được từ chính máy Windows *(Nguồn: `docs/02-thiet-ke/kien-truc-portal.md`)*.

Đặc tả API viết bằng OpenAPI 3.1 và có kiểm thử đối chiếu mọi endpoint với đặc tả. Phiên bản hiện tại có 48 đường dẫn và 59 thao tác *(Nguồn: đếm từ `docs/02-thiet-ke/api/openapi.yaml`)*.

CSDL có 15 bảng, chia thành bốn nhóm *(Nguồn: `portal/backend/app/db/models.py`, `docs/02-thiet-ke/erd.md`)*:

- Danh mục và người dùng: `users`, `hosts`, `services`, `runbooks`.
- Cảnh báo và sự cố: `webhook_receipts`, `alert_episodes`, `incidents`, `incident_events`.
- Kịch bản lỗi: `fault_runs`, `fault_run_steps`, `fault_run_alerts`, `fault_templates`, `fault_host_locks`, `lab_lock`.
- Nhật ký thao tác: `audit_log`.

Nhóm em đưa các quy tắc quan trọng vào ràng buộc của CSDL thay vì chỉ kiểm tra trong mã. Ví dụ, một chỉ mục duy nhất có điều kiện bảo đảm mỗi cặp (tên cảnh báo, đối tượng) chỉ có tối đa một sự cố chưa đóng. Nhờ đó hai webhook tới cùng lúc cũng không tạo ra sự cố trùng.

`[HÌNH 3.3: ERD của portal (bắt buộc). Nguồn: sơ đồ Mermaid tại docs/02-thiet-ke/erd.md; nên tách theo bốn nhóm bảng để chữ đủ lớn khi in]`

`[HÌNH 3.4: Sơ đồ tuần tự "Nhận webhook cảnh báo" và "Admin chạy kịch bản lỗi". Nguồn: docs/02-thiet-ke/so-do-tuan-tu.md, mục 2 và 5]`

#### 3.2.5. Phương pháp đo

**Baseline.** Nhóm em cho hệ thống chạy bình thường 24 giờ với tải nền đều, không gây lỗi, không khởi động lại thành phần nào. Công cụ `tools/baseline.py` tính trung bình, p99 và giá trị lớn nhất của từng chỉ số, rồi gợi ý mức thấp nhất không gây báo giả theo công thức max(p99 + 3σ; max × 1,2). Nhóm em xem xét gợi ý này cùng ý nghĩa của chỉ số rồi mới chốt ngưỡng *(Nguồn: `docs/05-thu-nghiem/baseline.md`)*.

**Thời gian phát hiện.** Mỗi trường hợp lỗi được đo 5 lần theo quy trình sau *(Nguồn: `docs/05-thu-nghiem/thoi-gian-phat-hien.md`)*:

- Thứ tự các trường hợp trong mỗi vòng là ngẫu nhiên. Trước mỗi lần đo có thêm khoảng chờ ngẫu nhiên 0–15 giây để thời điểm gây lỗi không trùng pha với nhịp thu thập.
- T0 lấy từ đồng hồ máy ảo ngay sau khi gây lỗi, hiệu chỉnh theo độ lệch với máy `monitor`. T1 là lúc `alert-recorder` nhận cảnh báo.
- Lần đo chỉ hợp lệ khi lab sạch trước khi đo, Prometheus đánh giá luật trễ không quá 1 giây, đồng hồ máy ảo lệch không quá 0,1 giây và không mất dữ liệu giám sát.

### 3.3. Quá trình triển khai

#### 3.3.1. Hạ tầng và lõi giám sát (GĐ1, GĐ2)

Nhóm em mô tả ba máy ảo trong `Vagrantfile` và cài đặt bằng script shell trong `provision/`. Phiên bản phần mềm được ghim tập trung ở một tệp. Script được viết để chạy lại nhiều lần mà không gây lỗi.

Kết quả của hai giai đoạn gồm:

- 8 recording rule cho ngưỡng, 11 recording rule cho chỉ số dẫn xuất và **13 luật cảnh báo** *(Nguồn: `monitor/prometheus/rules/`)*.
- **5 dashboard Grafana**: Tổng quan, Theo VM, Demo app, Nginx, PostgreSQL *(Nguồn: `monitor/grafana/dashboards/`)*.
- **13 runbook**, mỗi loại cảnh báo một tệp *(Nguồn: `runbooks/`)*.
- Công cụ `check_lab.py` kiểm tra nhanh toàn bộ lab.

**Bảng 3.4. Các luật cảnh báo** *(Nguồn: `monitor/prometheus/rules/alerts.yml`)*

| Nhóm | Cảnh báo | `for` |
|---|---|---|
| Máy | HostHighCpu, HostHighMemory, HostDiskAlmostFull | 1 phút |
| Dịch vụ | ServiceDown, NginxDown, PostgresDown | 30 giây |
| | PostgresTooManyConnections, ServiceHighErrorRate, ServiceHighLatency | 1 phút |
| Endpoint | EndpointDown | 30 giây |
| | EndpointSlow | 1 phút |
| Hệ thống giám sát | TargetDown | 1 phút |
| | ThresholdConfigMissing | 2 phút |

`[HÌNH 3.5: Ảnh dashboard Grafana "Lab — Tổng quan" và "Lab — Theo VM" (bắt buộc). Chụp tại http://localhost:3000, khoảng 1 giờ, lúc lab chạy bình thường]`

#### 3.3.2. Kịch bản lỗi và đo lường (GĐ3)

Nhóm em xây dựng sáu loại lỗi: CPU cao, RAM cao, đĩa đầy, dừng dịch vụ, ứng dụng chậm và ứng dụng trả lỗi *(Nguồn: `faults/README.md`)*. Việc gây lỗi cần quyền root nên được giới hạn nhiều lớp: tài khoản SSH riêng chỉ chạy được một script kiểm tra lệnh, tham số phải nằm trong khoảng cho phép, và khóa chỉ dùng được từ máy Windows và máy `monitor`.

Điểm quan trọng nhất về an toàn là bộ hẹn giờ tự khôi phục trên máy ảo được đặt **trước** khi gây lỗi. Nếu mất kết nối giữa chừng, lỗi vẫn tự được gỡ.

`[HÌNH 3.6: Sơ đồ các lớp giới hạn SSH: khóa → from= → ForceCommand → script lọc lệnh → sudo một lệnh → script gây lỗi. Vẽ theo bảng "Hiện thực" trong ADR-0007]`

#### 3.3.3. Xây dựng portal (GĐ4 đến GĐ7)

Backend được chia thành bảy phần, từ khung dự án, xác thực, danh mục, nhận webhook và sự cố, runbook, truy vấn Prometheus, tới kịch bản lỗi và báo cáo *(Nguồn: `portal/backend/README.md`)*. Frontend chia thành năm phần tương ứng *(Nguồn: `portal/frontend/README.md`)*. Nhóm em phát triển trên Windows với bản giả của Prometheus và SSH, nên lập trình và kiểm thử được mà không cần bật lab.

Một số điểm đáng chú ý trong hiện thực:

- **Bảo mật:** mật khẩu băm bằng bcrypt, token JWT có hạn 60 phút, quyền kiểm tra ở backend cho từng API. Đăng nhập sai 5 lần trong 5 phút thì cặp tên đăng nhập và địa chỉ IP đó bị tạm khóa.
- **Truy vấn an toàn:** trình duyệt chỉ gửi tham số, không gửi được câu PromQL tùy ý.
- **Khả năng phục hồi:** khi backend khởi động lại giữa một lần gây lỗi, nó tự kiểm tra máy ảo, gỡ lỗi và đánh dấu lần chạy không hợp lệ.

Sau khi hoàn thành trên Windows, nhóm em triển khai lên máy `monitor` và kiểm tra lại với lab thật (mục 3.5).

`[HÌNH 3.7: Trang Tổng quan của portal (bắt buộc). Chụp tại http://127.0.0.1:18080]`

`[HÌNH 3.8: Trang chi tiết sự cố với dòng thời gian bên trái, runbook bên phải (bắt buộc). Chọn một sự cố thử nghiệm NginxDown]`

#### 3.3.4. Nâng cấp phần kịch bản lỗi

Phiên bản đầu của portal chỉ gây được một lỗi trên một máy. Sau khi có số liệu đo ổn định, nhóm em mở rộng để quan sát lỗi lan truyền *(Nguồn: ADR-0010, ADR-0011, `docs/02-thiet-ke/kien-truc-portal.md`, mục 9 và 10)*:

- **Kịch bản nhiều bước:** từ 1 đến 8 bước, trên nhiều máy, lệch giờ nhau; lưu thành mẫu có phiên bản.
- **Giám sát trực tiếp:** trang theo dõi có biểu đồ, luồng sự kiện và **điểm ảnh hưởng người dùng** từ 0 đến 100. Điểm được tính từ tỉ lệ kiểm tra endpoint thành công, lưu lượng, tỉ lệ lỗi 5xx, độ trễ p95 và số cảnh báo lan truyền.
- **Cơ chế bảo vệ:** phải gõ lại tên máy trước khi chạy; tự hủy khi mất Prometheus quá 60 giây; ở chế độ Khám phá, tự hủy khi điểm ảnh hưởng chạm ngưỡng (mặc định 70); có nút dừng khẩn cấp tất cả.
- **Báo cáo và thống kê:** báo cáo từng lần chạy kèm khuyến nghị sinh theo luật, thống kê theo trường hợp, so sánh hai lần chạy. Các khuyến nghị dựa trên luật viết sẵn, không dùng AI.

Chế độ Đo không bao giờ tự hủy theo điểm ảnh hưởng, vì dừng sớm sẽ làm sai chính đại lượng cần đo. Đây là lý do nhóm em tách hai chế độ thay vì dùng chung.

`[HÌNH 3.9: Trang giám sát trực tiếp một lần chạy chế độ Khám phá: điểm ảnh hưởng, biểu đồ có mốc, luồng sự kiện]`

`[HÌNH 3.10: Trình tạo kịch bản nhiều bước và trang báo cáo của một lần chạy]`

### 3.4. Kết quả thực hiện

#### 3.4.1. Baseline và ngưỡng cảnh báo

Baseline được đo từ 13:53 ngày 2026-11-26 tới 13:53 ngày 2026-11-27. Dữ liệu sạch: độ phủ mẫu 100 % trên cả ba máy, khoảng trống dài nhất 15 giây (đúng một chu kỳ thu thập), không lỡ vòng đánh giá luật nào. Trong 24 giờ **không có cảnh báo nào**, tức là 0 báo giả với bộ ngưỡng tạm thời *(Nguồn: `docs/05-thu-nghiem/baseline.md`)*.

**Bảng 3.5. Mức bình thường và ngưỡng v1** *(Nguồn: `docs/05-thu-nghiem/baseline.md`)*

| Chỉ số | Trung bình | p99 | Lớn nhất | Ngưỡng tạm thời | Ngưỡng v1 |
|---|---|---|---|---|---|
| CPU (%) | 1,2 | 1,9 | 5,7 | 85 | 85 |
| RAM đã dùng (%) | 31,1 | 42,2 | 42,8 | 90 | 90 |
| Đĩa đã dùng (%) | 14,0 | 26,4 | 26,4 | 90 | 90 |
| Kết nối PostgreSQL (%) | 2,0 | 2,0 | 3,0 | 80 | 80 |
| Thời gian kiểm tra endpoint (s) | 0,003 | 0,005 | 0,034 | 2 | **0,25** |
| Độ trễ p95 của API (s) | 0,047 | 0,048 | 0,067 | 1 | **0,25** |
| Tỉ lệ lỗi | 0 | 0 | 0 | 0,05 | 0,05 |
| Lưu lượng tối thiểu để xét tỉ lệ lỗi (req/s) | 1,59 | 1,78 | 1,84 (nhỏ nhất 1,22) | 0,2 | **0,6** |

Nhóm em không áp dụng máy móc giá trị do công thức gợi ý:

- **Ngưỡng sức chứa** (CPU, RAM, đĩa, kết nối) giữ nguyên. Công thức gợi ý mức CPU khoảng 7 %, nhưng ngưỡng đó sẽ báo cả khi tải tăng hợp lệ. Loại cảnh báo này cần báo khi tài nguyên sắp hết, không phải khi khác thường.
- **Ngưỡng độ trễ** chọn 0,25 s thay vì 0,081 s. Giá trị 0,25 s trùng một mốc của histogram, nên kết quả so sánh không phụ thuộc phép nội suy. Nó cũng gấp khoảng 5 lần mức p95 bình thường, đủ xa để tránh báo giả.
- **Lưu lượng tối thiểu** tăng lên 0,6 req/s. Ở mức 0,2 req/s, một phút chỉ có khoảng 12 request, nên một lỗi lẻ đã vượt ngưỡng 5 %.

`[HÌNH 3.11: Biểu đồ 24 giờ của CPU và độ trễ p95 kèm đường ngưỡng v1. Vẽ từ docs/05-thu-nghiem/baseline/may-mau-20261127/baseline.csv (số thống kê); ảnh Grafana chỉ chụp được khi Prometheus còn giữ dữ liệu (15 ngày)]`

**Baseline trên máy thứ hai.** Một thành viên đo lại trên máy khác trong 24 giờ, từ 01:35 ngày 2026-12-02 *(Nguồn: nhánh `baseline-htbichhue`, tệp `docs/05-thu-nghiem/baseline/htbichhue-20261203/baseline.md`, chưa gộp vào `main`)*.

**Bảng 3.6. So sánh baseline trên hai máy**

| Chỉ số | Máy mẫu: trung bình / lớn nhất | Máy thứ hai: trung bình / lớn nhất | Ngưỡng v1 |
|---|---|---|---|
| CPU (%) | 1,2 / 5,7 | 17,1 / 61,8 | 85 |
| RAM đã dùng (%) | 31,1 / 42,8 | 35,6 / 59,4 | 90 |
| Thời gian kiểm tra endpoint (s) | 0,003 / 0,034 | 0,041 / **0,560** | 0,25 |
| Độ trễ p95 (s) | 0,047 / 0,067 | 0,048 / **0,431** | 0,25 |
| Số cảnh báo trong 24 giờ | 0 | 0 | – |

Kết quả này cho thấy hai điều. Thứ nhất, ngưỡng v1 không gây báo giả: trên máy mẫu (đo khi còn dùng ngưỡng tạm thời) mọi giá trị lớn nhất đều dưới ngưỡng v1, còn máy thứ hai chạy trực tiếp với ngưỡng v1 và không có cảnh báo nào. Thứ hai, trên máy thứ hai thời gian kiểm tra endpoint và p95 có lúc **vượt** 0,25 s. Cảnh báo không xuất hiện vì các lần vượt không kéo dài đủ một phút theo điều kiện `for`. Biên an toàn của hai ngưỡng này vì thế hẹp hơn so với khi chỉ nhìn máy mẫu, và nhóm em cần xem lại nếu chốt ngưỡng v2.

#### 3.4.2. Thời gian phát hiện

Nhóm em thực hiện ba đợt đo chính thức với tổng cộng **65 lần đo**. Cả 65 lần đều hợp lệ và đều phát hiện đúng cảnh báo gốc. Bảng 3.7 lấy kết quả mới nhất của từng trường hợp, ứng với cấu hình luật và ngưỡng hiện hành.

**Bảng 3.7. Thời gian từ lúc gây lỗi tới khi nhận cảnh báo gốc, đơn vị giây, n = 5 mỗi trường hợp** *(Nguồn: `docs/05-thu-nghiem/du-lieu/gd3-dot3.csv`, `gd3-dot4.csv`, `gd3-dot5.csv`, cột `root_s`)*

| Trường hợp | Cảnh báo gốc | Nhỏ nhất | Trung bình | Trung vị | Lớn nhất | Độ lệch chuẩn | Đợt đo |
|---|---|---|---|---|---|---|---|
| Dừng Nginx | NginxDown | 36,5 | **43,2** | 46,0 | 47,3 | 4,8 | `gd3-dot4` |
| Dừng PostgreSQL | PostgresDown | 43,1 | **47,4** | 48,1 | 51,9 | 3,3 | `gd3-dot4` |
| Dừng ứng dụng demo | ServiceDown | 42,6 | **47,9** | 48,5 | 54,3 | 4,8 | `gd3-dot4` |
| RAM cao trên `db` | HostHighMemory | 71,6 | **75,8** | 74,1 | 81,8 | 4,5 | `gd3-dot3` |
| Đĩa đầy trên `db` | HostDiskAlmostFull | 71,5 | **79,0** | 80,7 | 82,9 | 4,5 | `gd3-dot3` |
| Ứng dụng chậm | ServiceHighLatency | 81,6 | **84,3** | 84,1 | 88,7 | 2,8 | `gd3-dot5` |
| Ứng dụng trả lỗi | ServiceHighErrorRate | 78,0 | **85,0** | 84,1 | 97,1 | 7,6 | `gd3-dot5` |
| CPU cao trên `web` | HostHighCpu | 110,5 | **113,9** | 112,2 | 122,2 | 4,8 | `gd3-dot3` |

Nhận xét:

- **Kết quả phù hợp với lý thuyết.** Ba trường hợp dừng dịch vụ nằm trong 36,5–54,3 s, thuộc khoảng lý thuyết 35–65 s.
- **Ba nhóm thời gian tách biệt rõ.** Dịch vụ ngừng được phát hiện sau khoảng 43–48 s; RAM, đĩa, độ trễ và tỉ lệ lỗi sau khoảng 76–85 s; CPU sau khoảng 114 s. CPU chậm nhất vì phải chờ giá trị trung bình một phút vượt 85 %, sau đó thêm một phút điều kiện `for`.
- **Phần lớn thời gian do cấu hình quyết định**, không phải do hiệu năng của hệ thống. Có thể rút ngắn bằng cách giảm `for` hoặc chu kỳ thu thập, đổi lại là nguy cơ báo giả và tải giám sát cao hơn.
- **Không nên so sánh chênh lệch vài giây giữa các loại lỗi.** Mỗi trường hợp chỉ có 5 mẫu, và pha thu thập cố định trong một phiên bật máy nên độ lệch chuẩn trong bảng nhỏ hơn biến động thật.

Sau khi gỡ lỗi, thông báo *resolved* của CPU, RAM và đĩa tới sau khoảng 27–29 s. Các trường hợp còn lại mất khoảng 55–59 s, riêng PostgreSQL có vài lần mất 85 s *(Nguồn: cột `root_resolved_s` của ba tệp trên)*.

`[HÌNH 3.12: Biểu đồ cột ngang thời gian phát hiện trung bình của 8 trường hợp, thanh sai số min–max (bắt buộc). Vẽ từ Bảng 3.7]`

**Ảnh hưởng của ngưỡng v1.** Nhóm em đo lại hai trường hợp có ngưỡng thay đổi. Thời gian trung bình của lỗi ứng dụng thay đổi từ 89,6 s thành 85,0 s, của độ trễ từ 82,8 s thành 84,3 s. Chênh lệch nằm trong biến động giữa hai phiên, nên nhóm em kết luận ngưỡng v1 **không làm thay đổi** thời gian phát hiện với lỗi giả lập mặc định. Lỗi này (trễ 3 giây, 50 % request lỗi) vượt xa cả ngưỡng cũ lẫn mới. Theo thiết kế, ngưỡng v1 phát hiện được độ trễ nhẹ hơn, từ khoảng 300 ms, nhưng nhóm em **chưa đo** trường hợp đó *(Nguồn: `docs/05-thu-nghiem/thoi-gian-phat-hien.md`)*.

#### 3.4.3. Giảm cảnh báo thừa

Trước khi sửa luật, người dùng không nhận thông báo thừa nào trong 15 lần dừng dịch vụ. Tuy vậy, bên trong Prometheus cảnh báo hệ quả vẫn *firing* ở cả 15 lần; chúng chỉ bị Alertmanager chặn. Mô phỏng 100.000 lần với pha thu thập ngẫu nhiên cho thấy cơ chế này có thể để lọt cảnh báo thừa.

**Bảng 3.8. Hiệu quả của phương án dùng `unless`** *(Nguồn: `docs/05-thu-nghiem/thoi-gian-phat-hien.md`, phần "Chỉnh inhibit" và "Kiểm chứng trên lab")*

| Trường hợp | Tỉ lệ lọt theo mô phỏng, luật cũ | Cảnh báo hệ quả *firing*, luật cũ | Cảnh báo hệ quả *firing*, luật mới |
|---|---|---|---|
| Dừng Nginx | 20,3 % | 5/5 | **0/5** |
| Dừng ứng dụng demo | 5,8 % | 5/5 | **0/5** |
| Dừng PostgreSQL | 5,7 % | 5/5 | **0/5** |

Sau khi sửa, cảnh báo hệ quả không còn *firing* ở lần nào, và thời gian phát hiện cảnh báo gốc vẫn trong cùng khoảng. Trường hợp ứng dụng chậm vẫn sinh hai cảnh báo (EndpointSlow và ServiceHighLatency) ở cả 5 lần đo, do nhóm em chưa có luật chặn cho cặp này.

`[HÌNH 3.13: Ảnh trang Alerts của Prometheus khi dừng Nginx: chỉ NginxDown ở trạng thái firing]`

#### 3.4.4. Sản phẩm phần mềm

Portal đang chạy trên máy `monitor` với các màn hình: đăng nhập, tổng quan, máy và dịch vụ, sự cố, runbook, ngưỡng, kịch bản lỗi (7 trang) và quản trị. Giao diện tiếng Việt, có chế độ sáng, tối và Trình chiếu dùng cho màn hình trực vận hành *(Nguồn: `docs/02-thiet-ke/giao-dien.md`)*.

`[HÌNH 3.14: Bộ ảnh màn hình: Máy & dịch vụ, Ngưỡng, Thống kê kịch bản lỗi, chế độ Trình chiếu]`

### 3.5. Kiểm thử và đánh giá

#### 3.5.1. Kiểm thử tự động

**Bảng 3.9. Kết quả kiểm thử tự động**

| Phạm vi | Công cụ | Kết quả | Nguồn |
|---|---|---|---|
| Backend, CSDL SQLite | pytest | 394/394 đạt | Chạy lại ngày 2026-12-17 tại commit `2b82a78`; chưa lưu log |
| Frontend | Vitest | 146/146 đạt | Như trên |
| Backend, CSDL PostgreSQL 16 | pytest | 148/148 đạt (bộ kiểm thử tại thời điểm triển khai, 2026-11-27) | `docs/05-thu-nghiem/kiem-portal-vm.md` |
| Luật cảnh báo nguyên nhân và hệ quả | promtool | Đạt cả 5 tình huống | `docs/05-thu-nghiem/thoi-gian-phat-hien.md` |

Kiểm thử backend dùng đồng hồ giả, Prometheus giả và SSH giả, nên không bao giờ tác động tới lab. Khi chạy với PostgreSQL, bộ kiểm thử chỉ chấp nhận CSDL có tên kết thúc bằng `_test` để tránh xóa nhầm dữ liệu thật.

`[HÌNH 3.15: Ảnh terminal kết quả pytest và Vitest]`

#### 3.5.2. Kiểm tra trên lab thật

Ngày 2026-11-27, nhóm em kiểm tra portal với lab thật theo 7 mục: PostgreSQL, container, luồng cảnh báo, truy vấn Prometheus, SSH, đối chiếu kết quả và tác vụ nền. **Cả 7 mục đều đạt** *(Nguồn: `docs/05-thu-nghiem/kiem-portal-vm.md`)*. Trong đó, kết quả tính của portal được đối chiếu với công cụ dòng lệnh độc lập.

**Bảng 3.10. Đối chiếu thời gian phát hiện giữa portal và công cụ dòng lệnh, đơn vị giây** *(Nguồn: `docs/05-thu-nghiem/kiem-portal-vm.md`, mục 6)*

| Kịch bản | Portal: phát hiện / resolved | `detection_time.py`: phát hiện / resolved |
|---|---|---|
| Dừng Nginx | 43,164 / 57,239 | 43,2 / 57,2 |
| CPU cao trên `web` | 119,238 / 27,371 | 119,2 / 27,4 |
| Ứng dụng trả lỗi | 85,916 / 57,660 | 85,9 / 57,7 |

Sai lệch không quá 0,05 s, do làm tròn, so với tiêu chí đặt ra là 1 s. Cần lưu ý hai cách tính dùng chung mốc gây lỗi T0 do portal ghi. Phần độc lập là thời điểm nhận cảnh báo và thuật toán tính.

Ngày 2026-12-16, sau khi nâng cấp phần kịch bản lỗi, portal được kiểm tra lại trên lab thật ở chế độ Khám phá (các lần chạy #14 đến #19). Các tình huống gồm dừng Nginx, dừng PostgreSQL, mất Prometheus giữa lần chạy, khởi động lại backend giữa lần chạy, cảnh báo nhiễu lúc khôi phục và cảnh báo không liên quan. `[XÁC NHẬN và bổ sung nguồn: kết quả này mới chỉ nằm trong CSDL portal. Cần xuất CSV hoặc báo cáo Markdown từ trang Kịch bản lỗi vào docs/05-thu-nghiem/ rồi mới trích số liệu]`

#### 3.5.3. Độ tin cậy của phép đo

**Bảng 3.11. Các kiểm tra chất lượng của đợt đo `gd3-dot3`** *(Nguồn: `docs/05-thu-nghiem/thoi-gian-phat-hien.md`)*

| Kiểm tra | Giá trị đo | Giới hạn |
|---|---|---|
| Prometheus đánh giá luật trễ | ≤ 0,005 s | 1 s |
| Lệch đồng hồ máy ảo | ≤ 0,092 s, đã hiệu chỉnh | 0,1 s |
| Số lần mất dữ liệu giám sát | 0 | 0 |

Nhóm em đã loại bỏ hai đợt đo. Đợt `gd3-dot1` có 40/40 lần không hợp lệ do Prometheus đánh giá luật trễ 10,44 s. Đợt `gd3-dot2` dở dang ở 7/40 lần do Windows khởi động lại. Dữ liệu của cả hai đợt vẫn được giữ trong repo để làm bằng chứng.

#### 3.5.4. Đối chiếu tiêu chí nghiệm thu

**Bảng 3.12. Mức đáp ứng tiêu chí nghiệm thu của đề tài** *(Tiêu chí: `de-tai.md`)*

| Tiêu chí | Đánh giá | Bằng chứng |
|---|---|---|
| Metric được thu thập và hiển thị theo thời gian | Đạt | 5 dashboard Grafana, trang chi tiết của portal, baseline 24 giờ độ phủ 100 % |
| Ít nhất ba kịch bản cảnh báo được chứng minh bằng demo | Đạt | 6 loại lỗi, 8 trường hợp, 65/65 lần đo phát hiện được |
| Có hướng dẫn xử lý và phân biệt cảnh báo giả | Đạt, cần hoàn thiện | 13 runbook có mục "Phân biệt báo giả", nhưng tất cả còn ở trạng thái nháp (`status: draft`) |
| Không dùng credential sản xuất | Đạt | Repo chỉ có `.env.example` với giá trị giả |

**Bảng 3.13. Yêu cầu phi chức năng chưa có đủ kết quả kiểm chứng**

| Mã | Nội dung | Còn thiếu |
|---|---|---|
| NFR-06 | Portal lỗi không làm mất dữ liệu đo | Chưa ghi lại lần thử tắt portal rồi chạy kịch bản |
| NFR-09 | Thời gian tải trang tổng quan | Chưa đo |
| NFR-10 | Giám sát không làm quá tải máy được giám sát | Đã đạt phần tổng RAM; chưa đo riêng chi phí của exporter |
| NFR-11 | Dựng lại toàn bộ lab từ đầu | Chưa ghi thời gian dựng trên máy sạch |
| NFR-15 | Công cụ chạy trên cả PowerShell và WSL | Chưa ghi kết quả chạy thử trên WSL |

### 3.6. Vấn đề phát sinh và cách giải quyết

Nhóm em ghi lại sự cố theo bốn phần: triệu chứng, nguyên nhân, cách khắc phục và cách phòng tránh. Dưới đây là các vấn đề tiêu biểu.

**Vấn đề 1. Prometheus đánh giá luật trễ sau khi máy tính ngủ (SC-04).** Windows ngủ 23 phút làm các máy ảo đứng lại. Khi thức dậy, mọi công cụ đều báo lab bình thường, nhưng Prometheus đánh giá luật trên dữ liệu cũ 10,44 giây. Hậu quả là cảnh báo tới muộn thêm khoảng 5,4 giây và cơ chế chặn cảnh báo thừa mất tác dụng. Toàn bộ 40 lần đo của đợt đầu phải bỏ. Nhóm em khắc phục bằng cách khởi động lại Prometheus, đồng thời thêm bước kiểm tra độ trễ đánh giá luật vào công cụ đo: trễ quá 1 giây thì từ chối đo *(Nguồn: `docs/04-trien-khai/xu-ly-su-co.md`)*.

**Vấn đề 2. Kết quả tốt nhờ may mắn.** Đợt đo `gd3-dot3` cho 0/15 thông báo thừa. Khi phân tích sâu hơn, nhóm em phát hiện khoảng cách thời gian để cơ chế chặn kịp hoạt động chỉ còn dư 0,55 giây, do pha thu thập của phiên đó thuận lợi. Nhóm em mô phỏng 100.000 lần để ước lượng rủi ro, so sánh bốn phương án, chọn phương án `unless`, viết kiểm thử cho luật và đo lại trên lab *(Nguồn: `docs/05-thu-nghiem/thoi-gian-phat-hien.md`)*.

**Vấn đề 3. Máy tính ngủ khi đo baseline trên máy thứ hai.** Hai lần đo đầu bị loại vì mất nguồn điện ban đêm khiến máy ngủ, mất lần lượt 919 giây và 708 giây dữ liệu. Thành viên thực hiện đã tắt chế độ ngủ và tắt màn hình cho cả hai trường hợp dùng pin và cắm sạc, sau đó đo thành công ở lần thứ ba *(Nguồn: nhánh `baseline-htbichhue`, tệp `htbichhue-20261203/may.md`)*.

**Vấn đề 4. Portal chạy được trên Windows nhưng lỗi trong container.** Mã nguồn tìm thư mục gốc bằng cách đi lên một số cấp cố định. Trong container, cây thư mục nông hơn nên chương trình dừng với lỗi `IndexError` và khởi động lại liên tục. Nhóm em sửa để chương trình dùng thư mục mặc định khi không đủ cấp *(Nguồn: `docs/05-thu-nghiem/kiem-portal-vm.md`)*.

**Vấn đề 5. Số liệu "trước khi lỗi" bị lần chạy trước làm sai.** Điểm ảnh hưởng so sánh với giá trị trung bình 5 phút trước khi gây lỗi. Khi hai lần chạy sát nhau, khoảng 5 phút này chứa cả dư âm của lần trước. Đo trên lab thật, lưu lượng chỉ về mức bình thường sau 84 giây. Nhóm em sửa để hệ thống chỉ lấy đoạn dữ liệu sạch, tính dư âm là 90 giây, và ghi chú rõ khi đoạn sạch ngắn hơn 2 phút. Thay đổi này không ảnh hưởng tới thời gian phát hiện *(Nguồn: `docs/02-thiet-ke/kien-truc-portal.md`, mục 10; commit `cc9c142`)*.

**Vấn đề 6. Mật khẩu xuất hiện trong nhật ký hệ thống.** Lệnh `sudo` ghi cả dòng lệnh và biến môi trường được truyền vào nhật ký, nên mật khẩu CSDL của lab bị ghi lại khi chạy script cài đặt. Nhóm em đổi cách truyền mật khẩu trong script và thêm lớp che dữ liệu nhạy cảm cho mọi log của backend *(Nguồn: `docs/02-thiet-ke/kien-truc-portal.md`, mục 3; commit `2b82a78`)*.

`[HÌNH 3.16: Biểu đồ so sánh thời gian cảnh báo tới ở gd3-dot1 (luật trễ) và gd3-dot3 (bình thường) cho trường hợp dừng dịch vụ. Vẽ từ hai tệp CSV cùng tên]`

---

## Chương 4. Kết quả và kinh nghiệm

### 4.1. Kết quả đạt được

1. **Hệ thống giám sát ba máy ảo** dựng tự động từ mã cấu hình, gồm 13 luật cảnh báo, 5 dashboard và 13 runbook.
2. **Bộ ngưỡng có căn cứ**, chốt từ baseline 24 giờ và được đối chiếu trên máy thứ hai. Hai lần đo 24 giờ đều không có báo giả (lần đầu với ngưỡng tạm thời, lần sau với ngưỡng v1).
3. **Kết quả đo thời gian phát hiện** của 8 trường hợp lỗi qua 65 lần đo hợp lệ, kèm dữ liệu thô và công cụ tính lại.
4. **Web portal** hỗ trợ trọn quy trình xử lý sự cố và chạy thử nghiệm, kết quả khớp công cụ độc lập trong 0,05 giây.
5. **Bộ tài liệu** gồm phân tích, 11 ADR, ERD, đặc tả API, báo cáo đo và hướng dẫn xử lý sự cố của lab.

### 4.2. Kiến thức đã vận dụng

**Bảng 4.1. Kiến thức và nơi vận dụng**

| Lĩnh vực | Vận dụng trong dự án |
|---|---|
| Hệ điều hành và mạng | Quản lý dịch vụ bằng systemd, mạng riêng giữa các máy ảo, SSH và phân quyền, đồng bộ thời gian |
| Giám sát hệ thống | Mô hình thu thập của Prometheus, truy vấn PromQL, histogram và phân vị, gom nhóm và chặn cảnh báo |
| Cơ sở dữ liệu | Thiết kế ERD, ràng buộc duy nhất có điều kiện, khóa dòng, quản lý phiên bản lược đồ |
| Công nghệ phần mềm | Phân tích yêu cầu, use case, ADR, kiểm thử tự động, quản lý phiên bản |
| Phát triển web | REST API, xác thực JWT, phân quyền theo vai trò, giao diện React |
| An toàn thông tin | Đặc quyền tối thiểu, băm mật khẩu, quản lý secret, nhật ký thao tác |
| Thống kê và thực nghiệm | Baseline, đo lặp, ngẫu nhiên hóa thứ tự, tiêu chí loại mẫu, mô phỏng Monte Carlo |

`[XÁC NHẬN: bổ sung tên các học phần tương ứng trong chương trình đào tạo]`

### 4.3. Kỹ năng chuyên môn

`[XÁC NHẬN: đây là các kỹ năng mà sản phẩm đòi hỏi. Chỉ giữ những kỹ năng thành viên trong nhóm thực sự có và giải thích được khi bảo vệ, ghi rõ người phụ trách]`

- Dựng hạ tầng bằng mã với Vagrant, script shell và Docker Compose.
- Viết và kiểm thử luật cảnh báo, thiết kế dashboard.
- Thiết kế và xây dựng ứng dụng web có backend, frontend và CSDL.
- Thiết kế thí nghiệm, đánh giá chất lượng dữ liệu và trình bày kết quả kèm giới hạn.
- Phân tích nguyên nhân gốc dựa trên log và số liệu.
- Giao việc cho trợ lý AI, đọc hiểu và kiểm chứng kết quả do AI tạo ra.

### 4.4. Kỹ năng làm việc nhóm và giao tiếp

`[ĐIỀN: nhóm tự viết. Câu hỏi gợi ý:]`

- Nhóm phân công dựa trên tiêu chí nào? Có lần nào phải chia lại việc không?
- Nhóm họp bao lâu một lần, dùng kênh nào, ai ghi lại quyết định?
- Khi hai người sửa cùng một phần mã (ví dụ giao diện), nhóm xử lý xung đột ra sao?
- Một lần bất đồng ý kiến cụ thể là gì, và nhóm đi tới quyết định như thế nào?
- Nhóm trình bày tiến độ với mentor và giảng viên ra sao? Phản hồi nào làm nhóm thay đổi cách trình bày?

### 4.5. Khó khăn và bài học kinh nghiệm

`[ĐIỀN: nhóm tự viết. Khó khăn kỹ thuật đã có ở mục 3.6, phần này nên tập trung vào trải nghiệm của nhóm. Câu hỏi gợi ý:]`

- Khó khăn lớn nhất của từng thành viên là gì? Điều gì giúp vượt qua?
- Cảm giác và cách phản ứng của nhóm khi phải bỏ cả 40 lần đo, hoặc khi phải đổi hướng ở tuần 6?
- Kế hoạch ban đầu sai ở đâu? Nếu làm lại, nhóm sẽ làm gì khác?
- Dùng trợ lý AI có lúc nào khiến nhóm khó hiểu mã của chính mình không? Nhóm xử lý thế nào?
- Một bài học mỗi người sẽ mang theo vào công việc sau này?

### 4.6. Những nội dung cần tiếp tục cải thiện

**Về thử nghiệm:**

- Tăng số mẫu và đo qua nhiều phiên bật máy, vì 5 lần trong một phiên chưa phản ánh hết biến động.
- Đo với lỗi nhẹ gần ngưỡng, ví dụ độ trễ 300 ms, để kiểm chứng lợi ích của ngưỡng v1.
- Xem lại ngưỡng độ trễ theo kết quả trên máy thứ hai, và đo baseline dài hơn với tải thay đổi theo giờ.
- Hoàn tất các kiểm chứng phi chức năng ở Bảng 3.13.

**Về hệ thống:**

- Bổ sung luật chặn cho cặp EndpointSlow và ServiceHighLatency.
- Rà soát 13 runbook và chuyển khỏi trạng thái nháp.
- Gộp các cảnh báo khác loại nhưng cùng nguyên nhân vào một sự cố.
- Gửi thông báo ra kênh bên ngoài; sửa ngưỡng và runbook trên giao diện (FR-P18 chưa làm).

**Về bảo mật nếu đưa ra ngoài lab:** bật HTTPS, thay toàn bộ secret mặc định, cấp khóa SSH qua kênh riêng và thay chế độ xem Grafana ẩn danh bằng đăng nhập tập trung *(Nguồn: ADR-0007, ADR-0008, `docs/02-thiet-ke/kien-truc-portal.md`, mục 8)*.

**Về quy trình:** một số phần việc của thành viên đang nằm ở nhánh riêng, chưa gộp vào `main`: baseline trên máy thứ hai, nâng cấp xử lý sự cố, nâng cấp trang Ngưỡng và một phần giao diện. Nhóm em cần gộp sớm và thường xuyên hơn.

---

## Chương 5. Kết luận

### 5.1. Kết quả chính

Nhóm em đã xây dựng một nguyên mẫu hệ thống giám sát cho ba máy ảo, bao quát từ thu thập metric, cảnh báo, xử lý sự cố tới đánh giá hiệu quả. Hệ thống phát hiện được toàn bộ 65 lần gây lỗi trong các đợt đo hợp lệ. Thời gian phát hiện trung bình từ 43,2 giây với Nginx ngừng tới 113,9 giây với CPU cao, phù hợp với phân tích lý thuyết. Bộ ngưỡng v1 được chốt từ số liệu đo 24 giờ và không gây báo giả khi chạy 24 giờ trên một máy khác.

Các kết quả này có giá trị trong phạm vi môi trường thử nghiệm: ba máy ảo, tải nền đều, lỗi giả lập rõ rệt và 5 mẫu cho mỗi trường hợp. Nhóm em không suy rộng chúng cho hệ thống sản xuất.

### 5.2. Mức độ hoàn thành công việc

**Bảng 5.1. Mức độ hoàn thành theo giai đoạn** *(Nguồn: `docs/lo-trinh.md`, đối chiếu với repo ngày 2026-12-17)*

| Giai đoạn | Trạng thái | Ghi chú |
|---|---|---|
| GĐ0 – GĐ3 | Hoàn thành | Đạt tiêu chí nghiệm thu tối thiểu từ GĐ3 |
| GĐ4 | Hoàn thành | `[XÁC NHẬN: mentor đã duyệt thiết kế chưa, ngày nào? Tài liệu còn ghi "chờ mentor duyệt"]` |
| GĐ5 – GĐ7 | Hoàn thành | Đã chạy trên lab thật |
| GĐ8 | Đang thực hiện | Còn kiểm chứng phi chức năng, hoàn thiện runbook, tài liệu và demo |

Trong 18 yêu cầu chức năng của portal, 17 yêu cầu mức M và S đã được hiện thực. Yêu cầu còn lại là FR-P18 (sửa runbook trên giao diện, mức C), được chủ động để lại cho giai đoạn sau. `[XÁC NHẬN: nhóm tự bấm thử lần lượt 17 yêu cầu trên portal trước khi giữ câu này]`

### 5.3. Kinh nghiệm đạt được

`[XÁC NHẬN: các ý dưới đây rút từ sự việc có ghi trong tài liệu. Nhóm sửa lại theo đúng điều mình thấy]`

- **Kiểm tra công cụ đo trước khi tin kết quả đo.** Đợt đo đầu trông bình thường nhưng sai toàn bộ, vì chính hệ thống giám sát bị trễ.
- **Kết quả đẹp cũng cần được giải thích.** Con số 0/15 cảnh báo thừa chỉ trở nên đáng tin sau khi nhóm em hiểu vì sao đạt được và loại bỏ yếu tố may mắn.
- **Ngưỡng cần cả số liệu lẫn phán đoán.** Công thức cho biết mức không gây báo giả, còn con người quyết định mức nào đáng để cảnh báo.
- **Thử sớm trên môi trường thật.** Nhiều lỗi chỉ xuất hiện khi chạy trong container hoặc trên lab.
- **Ghi lại quyết định và sự cố** giúp nhóm em không phải tìm lại nguyên nhân khi vấn đề lặp lại.

### 5.4. Định hướng phát triển chuyên môn

`[ĐIỀN: từng thành viên tự viết. Câu hỏi gợi ý:]`

- Sau dự án, bạn muốn theo hướng nào: vận hành hạ tầng, DevOps/SRE, phát triển phần mềm, an toàn thông tin hay hướng khác? Vì sao?
- Phần nào trong dự án khiến bạn hứng thú nhất, phần nào bạn nhận ra không hợp?
- Bạn còn thiếu kiến thức hoặc kỹ năng nào cho hướng đó?
- Kế hoạch cụ thể trong 6–12 tháng tới (khóa học, chứng chỉ, dự án, thực tập)?
- Doanh nghiệp hoặc mentor có gợi ý gì cho định hướng của bạn?

---

## Công cụ hỗ trợ

Nhóm em sử dụng **Claude Code**, trợ lý lập trình AI của Anthropic, trong quá trình thực hiện đề tài. Nhóm em khai báo phạm vi sử dụng để người đọc đánh giá đúng phần đóng góp của nhóm. Lịch sử commit trên nhánh `main` không ghi dấu việc dùng AI, nên mục này là nơi khai báo chính.

### Claude Code được dùng để làm gì

`[XÁC NHẬN: bổ sung hoặc sửa theo thực tế của từng thành viên]`

| Công việc | Mức độ hỗ trợ |
|---|---|
| Viết mã | Viết phần lớn mã của đợt nâng cấp kịch bản lỗi và các bản sửa sau đó (backend, frontend, migration), theo yêu cầu và kế hoạch nhóm duyệt. `[XÁC NHẬN: mức độ ở các giai đoạn GĐ1–GĐ7 trước đó]` |
| Kiểm thử | Viết và chạy kiểm thử tự động |
| Thao tác trên lab | Triển khai lên máy `monitor`, chạy các lần kiểm tra ngày 2026-12-16, sau khi nhóm đồng ý từng việc |
| Phân tích lỗi | Đọc log và số liệu, đề xuất nguyên nhân và cách sửa |
| Tài liệu | Soạn và cập nhật tài liệu kỹ thuật. `[XÁC NHẬN: tài liệu nào]` |
| Báo cáo này | Soạn bản nháp Chương 2, Chương 3, các mục 4.1–4.3, 4.6, 5.1–5.3 và mục này, từ tài liệu và dữ liệu trong repo |

### Nhóm tự làm gì

`[XÁC NHẬN từng dòng. Chỉ giữ những việc nhóm thực sự làm và có thể trình bày khi được hỏi]`

- Chọn đề tài, xác định phạm vi và yêu cầu, làm việc với giảng viên và mentor.
- Quyết định hướng đi và duyệt các phương án, ví dụ chuyển sang ba máy ảo, áp dụng phương án `unless`, chốt ngưỡng v1, tách hai chế độ Đo và Khám phá.
- Chuẩn bị máy, vận hành lab và đo baseline trên hai máy. Một thành viên đã đo lại ba lần để có dữ liệu sạch.
- Kiểm tra giao diện trên màn hình thật, đóng sự cố, xác nhận trước mỗi lần triển khai hoặc gây lỗi trên lab.
- Phát triển các phần trên nhánh riêng: giao diện, trang Ngưỡng, nâng cấp xử lý sự cố. `[XÁC NHẬN: phần nào có dùng trợ lý AI]`
- Viết Chương 1 và các mục 4.4, 4.5, 5.4.

### Cách kiểm chứng kết quả do AI tạo ra

- Mã phải qua kiểm thử tự động và được thử trên lab thật trước khi dùng.
- Số liệu trong báo cáo lấy từ tệp dữ liệu đo có trong repo. Bảng 3.7 được tính lại trực tiếp từ các tệp CSV và khớp với báo cáo đo.
- Portal được đối chiếu với công cụ tính bằng dòng lệnh. Công cụ này có thể cũng được viết với sự hỗ trợ của AI `[XÁC NHẬN]`, nên sự khớp nhau chứng minh hai cách tính nhất quán, không thay cho việc nhóm tự kiểm tra cách tính.
- `[ĐIỀN: ai đọc lại mã, đọc những phần nào? Nhóm đã tự tính tay lại một lần đo nào chưa?]`

### Dữ liệu cung cấp cho công cụ

Công cụ làm việc với mã nguồn, log và số liệu của lab. Lab không chứa dữ liệu của doanh nghiệp và không dùng thông tin đăng nhập của hệ thống thật. `[XÁC NHẬN; kiểm tra thêm quy định của trường và doanh nghiệp về việc dùng AI]`

---

## Tài liệu tham khảo

`[XÁC NHẬN: chỉ giữ tài liệu nhóm đã đọc, bổ sung ngày truy cập và định dạng theo quy định của trường]`

1. Prometheus Documentation. https://prometheus.io/docs/
2. Alertmanager Documentation. https://prometheus.io/docs/alerting/latest/alertmanager/
3. Grafana Documentation. https://grafana.com/docs/
4. FastAPI Documentation. https://fastapi.tiangolo.com/
5. PostgreSQL 16 Documentation. https://www.postgresql.org/docs/16/
6. Vagrant Documentation. https://developer.hashicorp.com/vagrant/docs

---

## Phụ lục A. Danh mục hình cần chèn

| Hình | Nội dung | Cách lấy | Bắt buộc |
|---|---|---|---|
| 1.1 | Logo, sơ đồ tổ chức doanh nghiệp | Doanh nghiệp cung cấp | |
| 2.1 | Kiến trúc trước và sau | Vẽ theo ADR-0001 | |
| 2.2 | Quy trình xử lý cảnh báo | Xuất Mermaid từ `docs/01-phan-tich/nghiep-vu.md` | |
| 2.3 | Gantt | Xuất Mermaid từ `docs/lo-trinh.md` | |
| 2.4 | Use case | Xuất Mermaid từ `docs/01-phan-tich/use-case.md` | x |
| 2.5 | Logo công nghệ | Tự ghép | |
| 3.1 | Trục thời gian phát hiện | Vẽ mới theo Bảng 3.1 | x |
| 3.2 | Kiến trúc tổng thể | Vẽ lại từ Mermaid trong `README.md` | x |
| 3.3 | ERD | Xuất Mermaid từ `docs/02-thiet-ke/erd.md` | x |
| 3.4 | Sơ đồ tuần tự | Xuất Mermaid từ `docs/02-thiet-ke/so-do-tuan-tu.md` | x |
| 3.5 | Dashboard Grafana | Chụp màn hình | x |
| 3.6 | Các lớp giới hạn SSH | Vẽ theo ADR-0007 | |
| 3.7 | Portal: Tổng quan | Chụp màn hình | x |
| 3.8 | Portal: chi tiết sự cố | Chụp màn hình | x |
| 3.9 | Portal: giám sát trực tiếp | Chụp màn hình | |
| 3.10 | Portal: trình tạo kịch bản, báo cáo | Chụp màn hình | |
| 3.11 | Baseline và ngưỡng | Vẽ từ `baseline.csv` hoặc chụp Grafana | |
| 3.12 | Thời gian phát hiện | Vẽ từ Bảng 3.7 | x |
| 3.13 | Trang Alerts của Prometheus | Chụp khi dừng Nginx | |
| 3.14 | Bộ ảnh các trang portal | Chụp màn hình | |
| 3.15 | Kết quả kiểm thử | Chụp terminal | |
| 3.16 | So sánh đợt đo lỗi và đợt đo đạt | Vẽ từ `gd3-dot1.csv`, `gd3-dot3.csv` | |

## Phụ lục B. Nguồn số liệu

| Số liệu | Tệp nguồn |
|---|---|
| Thời gian phát hiện, resolved (Bảng 3.7) | `docs/05-thu-nghiem/du-lieu/gd3-dot3.csv`, `gd3-dot4.csv`, `gd3-dot5.csv` |
| Đợt đo bị loại | `docs/05-thu-nghiem/du-lieu/README.md`, `gd3-dot1.csv`, `gd3-dot2.csv` |
| Phân tích, mô phỏng, cảnh báo thừa (Bảng 3.8, 3.11) | `docs/05-thu-nghiem/thoi-gian-phat-hien.md`, `du-lieu/mo-phong-inhibit.py`, `du-lieu/kiem-chung-d.py` |
| Baseline máy mẫu, ngưỡng v1 (Bảng 3.5) | `docs/05-thu-nghiem/baseline.md`, `baseline/may-mau-20261127/` |
| Baseline máy thứ hai (Bảng 3.6) | Nhánh `baseline-htbichhue`: `docs/05-thu-nghiem/baseline/htbichhue-20261203/` |
| Kiểm tra portal, đối chiếu (Bảng 3.10) | `docs/05-thu-nghiem/kiem-portal-vm.md` |
| Luật, ngưỡng, dashboard | `monitor/prometheus/rules/`, `monitor/grafana/dashboards/` |
| Sự cố khi vận hành | `docs/04-trien-khai/xu-ly-su-co.md` |

Lệnh chạy lại kiểm thử ở Bảng 3.9: `python -m pytest` trong `portal/backend` (dùng `.venv`) và `npm test` trong `portal/frontend`.

## Phụ lục C. Việc cần xử lý trước khi nộp

- [ ] Thống nhất tên doanh nghiệp: mẫu ghi "VP NEt", `de-tai.md` ghi "VNPT".
- [ ] Viết Chương 1, các mục 4.4, 4.5, 5.4.
- [ ] Rà mọi chỗ `[ĐIỀN]` và `[XÁC NHẬN]`, nhất là mục Công cụ hỗ trợ.
- [ ] Gộp baseline của máy thứ hai vào `main`, hoặc ghi rõ nhánh khi trích dẫn.
- [ ] Xuất kết quả các lần chạy #14–#19 ra tệp rồi bổ sung số liệu vào mục 3.5.2.
- [ ] Lưu log kiểm thử vào repo và cập nhật số ở Bảng 3.9 nếu mã thay đổi.
- [ ] Cập nhật tài liệu đã cũ: `README.md` (ghi mới xong GĐ2), `portal/README.md` (ghi đang làm), `docs/02-thiet-ke/README.md` (ghi 11 bảng, 35 đường dẫn, 9 ADR).
- [ ] Cập nhật Bảng 5.1 và Bảng 3.13 nếu GĐ8 có thêm kết quả.
- [ ] Đưa chân trang của mẫu (số trang, "HỌC KỲ DOANH NGHIỆP", "Ban Công nghệ số") vào Word.
- [ ] Xóa khung ghi chú đầu tài liệu và Phụ lục C.
