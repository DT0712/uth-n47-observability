# knowledge.md — Facts giữa các session (HKDN-VNPT)
- 2026-11-30: Frontend stack: React + TypeScript + Vite, CSS thuần (không Tailwind), icon lucide-react, chart ECharts qua wrapper EChart.tsx.
- 2026-11-30: CSS entry point là `styles/app.css` (chỉ @import); styles chia theo: tokens.css → shell.css → data.css → feedback.css → overview.css → login.css → incidents.css → pages.css.
- 2026-11-30: OverviewPage.tsx chỉ còn orchestration (~65 dòng); sub-component tách vào `pages/overview/` (KpiStrip, MainChart, ServiceCards, RailCards, ServerTable).
- 2026-11-30: Màu accent chính: teal (--brand-600 = #0d9488). Logo: SVG flat — ô đen + đường nhịp tim ngọc, không gradient.
- 2026-11-30: Focus ring: hairline 2px outline, không glow/box-shadow màu.
