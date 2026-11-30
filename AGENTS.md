# AGENTS.md — Quy tắc dự án HKDN-VNPT (uth-n47-observability)
# Đọc bởi mọi session. Chỉ ghi rule áp dụng toàn dự án; rule theo vùng → .lcagent/rules-areas.md.

## Frontend (portal/frontend)

- **CSS modules**: `styles/app.css` chỉ là entry `@import`; viết rule mới vào file tương ứng:
  `shell.css` (khung/nav), `data.css` (thẻ/bảng/badge), `feedback.css` (skeleton/toast), page-specific files.
- **Không ghi mã màu trực tiếp** vào component hay CSS ngoài `tokens.css`; dùng CSS variable `--var-name`.
- **Không dùng focus glow** (`box-shadow: 0 0 0 Npx color`); thay bằng hairline 2px: `outline: 2px solid var(--brand-600)` hoặc `border-color: var(--brand-600)` không shadow.
- **Không gradient màu** trên surface, background, button, text. Gradient chỉ được phép là tone shift neutral nhẹ bên trong cùng một màu trung tính.
- **Page component lớn** (>150 dòng) phải tách sub-component ra folder `pages/<page-name>/`.
  Ví dụ: `OverviewPage.tsx` chỉ orchestration; sub-component ở `pages/overview/`.
- **Spacing**: tuân thủ 4px grid. Tránh giá trị lẻ như `mt-[13px]`; dùng bội số 4.
- **Icons**: lucide, 16–18px, strokeWidth 1.5, màu theo text role (secondary/muted).

## Chung

- Viết comment bằng tiếng Việt trong code, nhất là giải thích nghiệp vụ.
- TypeScript strict — không dùng `any` nếu có thể tránh.
