# AGENTS.md — Quy tắc dự án HKDN-VNPT (uth-n47-observability)
# Đọc bởi mọi session. Chỉ ghi rule áp dụng toàn dự án; rule theo vùng → .lcagent/rules-areas.md.

## Frontend (portal/frontend)

- **CSS modules**: `styles/app.css` chỉ là entry `@import`; viết rule mới vào file tương ứng:
  `shell.css` (khung/nav), `data.css` (thẻ/bảng/badge), `feedback.css` (skeleton/toast), page-specific files.
- **Không ghi mã màu trực tiếp** vào component hay CSS ngoài `tokens.css`; dùng CSS variable `--var-name`.
- **Không dùng focus glow** (`box-shadow: 0 0 0 Npx color`); thay bằng hairline 2px: `outline: 2px solid var(--brand-600)` hoặc `border-color: var(--brand-600)` không shadow.
- **Không gradient màu** trên surface, background, button, text. Gradient chỉ được phép là tone shift neutral nhẹ bên trong cùng một màu trung tính.
- **Page component**: được phép dài hơn 300 dòng code nếu trang có cấu trúc liền mạch, không nhất thiết phải tách nhỏ thành quá nhiều file gây phân mảnh trừ khi logic thực sự phức tạp.
- **Spacing**: tuân thủ 4px grid. Tránh giá trị lẻ như `mt-[13px]`; dùng bội số 4.
- **Bố cục khung (Shell)**: Dùng **Sidebar bên trái** (`AppSidebar.tsx`), hỗ trợ thu gọn (collapsed 68px) và mở rộng (240px); lưu trạng thái vào `localStorage('obslab_sidebar_collapsed')`.
- **Icons**: lucide, 16–18px, strokeWidth 1.5, màu theo text role (secondary/muted).

## Trả lời & tiết kiệm token (ưu tiên cao)

- Trả lời ngắn gọn, đi thẳng vào việc; không mở bài, không tóm tắt lại, không giải thích sâu trừ khi được hỏi.
- Giải thích tối đa vài gạch đầu dòng; chỉ đưa lệnh/code cần thiết.
- Không đọc cả file lớn hay quét toàn repo khi không cần; đọc đúng dòng, grep đúng chỗ.
- Hạn chế chạy lệnh in output dài; lọc/giới hạn output (`Select-String`, `-Tail`).
- Không hỏi lại điều có thể tự kiểm trong 1 bước; nếu mơ hồ thật thì hỏi 1 câu ngắn.
- Kết thúc bằng tối đa 1–2 dòng: đã bỏ qua gì / rủi ro cần biết.

## Code tối giản (ponytail)

- Thay đổi nhỏ nhất mà giải quyết trọn vấn đề. Thứ tự chọn: không cần làm → dùng cái có sẵn trong repo → thư viện chuẩn → dependency đã cài → code tối thiểu.
- Không thêm abstraction, wrapper, option, config, code "để sau" khi không ai yêu cầu. Xóa tốt hơn thêm.
- Sửa bug: grep mọi chỗ gọi, sửa gốc 1 lần. Giữ cấu trúc/quy ước sẵn có.
- Logic mới không tầm thường (nhánh, vòng lặp, parser, bảo mật) để lại 1 test nhỏ.
- Không bao giờ cắt: validate ở biên tin cậy, xử lý lỗi chống mất dữ liệu, bảo mật, accessibility.

## UI/UX (ui-ux-pro-max, chỉ khi làm giao diện)

- Ưu tiên quy tắc Frontend ở trên và design token có sẵn; chỉ tra cứu skill khi cần quyết định style/màu/font mới, mỗi truy vấn 1 ý.
- Accessibility: tương phản đủ, focus thấy rõ, nút icon có nhãn, vùng chạm ≥ 40px.
- Trạng thái đầy đủ: loading (skeleton), rỗng, lỗi; tránh layout shift.

## Unslop (chỉ khi được yêu cầu "unslop"/làm đẹp giao diện)

- Hướng đã chốt cho portal: công cụ giám sát cho operator; tính cách `điềm tĩnh, chính xác, kỹ thuật`; thế giới: phòng trực ca đêm, đồng hồ đo. Không hỏi lại hướng trừ khi đổi lớn.
- Chrome yên tĩnh: neutral + 1 màu nhấn (`--brand-*`); mỗi màn chỉ 1 điểm nhấn (biểu đồ/số liệu chính).
- Dấu hiệu "AI" phải bỏ: gradient tím, glow, chữ gradient, emoji làm nhãn, badge "New ✨", chữ hoa giãn cách, phần tử nhấp nháy, spacing không đều.
- Sửa theo thứ tự: spacing → màu → icon → chữ (copy) → font → bố cục → chi tiết; chỉ thêm visual/motion khi màn đã ổn.
- Copy ngắn, cụ thể, tiếng Việt; tránh chữ chung chung kiểu "hiện đại, mượt mà".
- Báo cáo: mỗi bước 1 dòng thay đổi; không dựng story video trừ khi được yêu cầu.

## Quy trình làm việc

- **Bắt buộc tự kiểm thử sau khi sửa:**
  - Frontend: chạy `npm run typecheck` + `npm test` (trong `portal/frontend`).
  - Backend: chạy `pytest` phần liên quan.
  - **Tiết kiệm token khi kiểm thử:** Chỉ báo tóm tắt 1–2 dòng: kết quả pass/fail + lỗi chính nếu có; không in tràn lan toàn bộ log test vào ngữ cảnh chat.
- Không tự commit/push; chỉ commit khi được yêu cầu. Commit message tiếng Việt, theo kiểu sẵn có: `<Phạm vi>: <mô tả ngắn>` (vd: `Giao diện: ...`, `Lab: ...`).
- Không sửa file ngoài phạm vi yêu cầu; không format lại cả file.
- Không xóa/ghi đè `.env`, dữ liệu, volume, VM (`vagrant destroy`, `docker volume rm`, `git reset --hard`) khi chưa hỏi.
- Lệnh chạy lâu (vagrant, build ảnh) chạy nền, báo khi xong; không chờ/poll liên tục.

## Môi trường & lệnh

- Windows + PowerShell; lệnh viết theo PowerShell (không dùng cú pháp bash trên host).
- Lab 3 VM Vagrant: `monitor` (192.168.56.10), `web`, `db`. Vào VM: `vagrant ssh <tên>`; trong VM dùng bash.
- Portal: `http://127.0.0.1:18080`, Grafana `:3000`, Prometheus `:9090`, Alertmanager `:9093`.
- Cấu hình đọc từ `.env` > `.env.example`; không ghi bí mật vào git.

## Khi báo lỗi / debug

- Tìm nguyên nhân gốc trước, đưa ra 1 cách sửa chính; chỉ nêu phương án khác khi cách chính có rủi ro.
- Trích tối đa 5–10 dòng log liên quan, không dán cả log.
- Nếu bị chặn (quyền, mạng, thiếu tool) → báo ngắn và dừng, không vòng lặp thử mù.

## Bảo mật

- Không ghi bí mật (mật khẩu, JWT secret, token webhook, khóa SSH) vào code, log, commit, docs; chỉ đọc từ `.env`/biến môi trường. `.env`, `.lab-keys/`, `private_key` luôn nằm trong `.gitignore`.
- Không in giá trị bí mật ra terminal/chat; khi cần kiểm chỉ báo "có/không" hoặc che (`abc***`).
- Backend: validate mọi input ở API (Pydantic); query DB qua ORM/tham số hóa, không nối chuỗi SQL.
- Không chạy lệnh shell từ input người dùng; SSH/fault chỉ dùng danh sách lệnh cố định (allowlist).
- Endpoint mới mặc định yêu cầu đăng nhập + kiểm quyền (role); webhook phải kiểm token Bearer.
- Mật khẩu chỉ lưu dạng hash (bcrypt/argon2); không trả hash hay thông tin nhạy cảm trong response.
- Frontend: không dùng `dangerouslySetInnerHTML`/`eval`; không lưu bí mật trong code client.
- Container/dịch vụ: chỉ mở cổng cần thiết, bind `127.0.0.1` khi chỉ dùng nội bộ; mount chỉ đọc khi có thể; không chạy root nếu tránh được.
- Thêm dependency mới phải hỏi trước; ưu tiên gói phổ biến, ghim phiên bản.
- Thấy lỗ hổng/bí mật lộ trong repo → báo ngay, không tự xóa lịch sử git.

## Bản đồ repo (tra ở đây trước khi quét)

Xem bản đồ chi tiết tại: `docs/BAN_DO_REPO.md`.
- `portal/frontend/src/` — React + Vite + TS: `pages/` (trang + sub-component), `components/`, `api/`, `auth/`, `hooks/`, `routes/`, `styles/` (tokens.css, app.css), `test/`.
- `portal/backend/app/` — FastAPI: `api/` (route), `schemas/` (Pydantic), `services/` (nghiệp vụ), `db/` (model ORM), `core/` (cấu hình, bảo mật); `migrations/` (Alembic), `tests/` (pytest).
- `monitor/` — stack giám sát trên VM monitor: `prometheus/` (rule, scrape), `alertmanager/`, `grafana/`, `blackbox/`, `alert-recorder/`, `docker-compose.yml`.
- `provision/` — script dựng VM (`common.sh`, `monitor.sh`, `web.sh`, `db.sh`, `lib.sh`); `Vagrantfile` ở gốc.
- `apps/demo-web/` — ứng dụng mẫu trên VM web. `faults/` — kịch bản tạo lỗi. `runbooks/` — hướng dẫn xử lý sự cố.
- `tools/` — CLI đo đạc (detection_time, reload…); `data/` (alerts, events), `results/` (baseline, detection).
- `docs/` — tài liệu: `01-phan-tich`, `02-thiet-ke`, `05-thu-nghiem`, `lo-trinh.md`.

## Cách làm việc với agent (cho người dùng)

- Mỗi nhiệm vụ 1 phiên chat mới; phiên dài thì `/compact`.
- Nêu đúng tên file/dòng lỗi; dán text thay ảnh chụp (ảnh tốn ~1–2k token).
- Chỉ cần kết quả thì ghi "chỉ sửa, không giải thích".
- Việc nhỏ (CSS, tra lệnh, sửa lặt vặt) dùng model Flash; việc khó (thiết kế, debug sâu) mới dùng Opus/Pro.

## Chung

- Viết comment bằng tiếng Việt trong code, nhất là giải thích nghiệp vụ.
- TypeScript strict — không dùng `any` nếu có thể tránh.
