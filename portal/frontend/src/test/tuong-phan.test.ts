// Tương phản chữ / nền của nhãn mức độ, trạng thái, SLA: WCAG AA (≥ 4,5 : 1) ở giao diện sáng, tối và Trình chiếu.
// Tính thẳng từ tokens.css, nên đổi màu ở đó mà làm nhãn khó đọc thì test này hỏng.
/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import raw from "../styles/tokens.css?raw";
import app from "../styles/app.css?raw";

type Rgb = [number, number, number];
const css = raw.replace(/\/\*[\s\S]*?\*\//g, "");
function block(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = css.indexOf(`${selector} {`); i >= 0; i = css.indexOf(`${selector} {`, i + 1)) {
    const body = css.slice(i, css.indexOf("}", i));
    for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  }
  return out;
}
const light = block(":root"), dark = { ...light, ...block('[data-theme="dark"]') };
const present = block("html[data-present]");
const THEMES = { "sáng": light, "tối": dark, "trình chiếu": { ...light, ...present } };

function color(value: string, t: Record<string, string>, under: Rgb): Rgb {
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) return color(t[ref[1]], t, under);
  if (value.startsWith("#")) return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
  const [r, g, b, a] = value.match(/[\d.]+/g)!.map(Number);
  return [r, g, b].map((c, i) => c * a + under[i] * (1 - a)) as Rgb;
}
function luminance(c: Rgb) {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SOLID = ["critical", "warning", "info", "up", "down", "unknown"].map((k) => `badge-${k}`);
const SOFT = ["st-open", "st-ack", "st-progress", "st-closed", "st-firing", "st-fp", "sla-over", "st-test", "chip-off", "chip-danger"];
const PAIRS: [string, string, string | null][] = [
  ...[...SOLID, ...SOFT].map((k): [string, string, string] => [k, `--${k}-fg`, `--${k}-bg`]),
  ...["peach", "lavender", "blue"].map((k): [string, string, string] => [`chip ${k}`, `--on-${k}`, `--kpi-${k}-bg`]),
  // Chữ đặt thẳng trên nền thẻ: cột Hạn, "Đang kích hoạt", dòng phụ "SLA xác nhận"
  ...["--st-firing-fg", "--sla-over-fg", "--st-ack-fg", "--text-secondary", "--text-muted", "--danger"].map((k): [string, string, null] => [k, k, null]),
];

describe.each(Object.entries(THEMES))("tương phản nhãn, giao diện %s", (_, t) => {
  it.each(PAIRS)("%s ≥ 4,5 : 1", (_name, fg, bg) => {
    for (const surface of ["--bg-card", "--bg-surface", "--row-hover-solid"]) {
      const under = color(t[surface], t, [255, 255, 255]);
      const back = bg ? color(t[bg], t, under) : under;
      expect(contrast(color(t[fg], t, back), back), `trên ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

it("nhãn nền đặc dùng đúng cặp màu đã kiểm", () => {
  for (const k of SOLID) expect(app).toContain(`.badge.${k.slice(6)} { background: var(--${k}-bg); color: var(--${k}-fg); }`);
});
