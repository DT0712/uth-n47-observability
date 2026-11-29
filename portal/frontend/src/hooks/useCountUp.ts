// Số trong ô KPI "chạy" từ giá trị cũ tới giá trị mới (chỉ trong chế độ Trình chiếu, bỏ khi xin giảm chuyển động).
// Hiểu cả số kèm đơn vị đã định dạng kiểu Việt: "12", "91,7 s", "1.234 %"; chuỗi khác (vd "—") hiện nguyên.
import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "../display";

const DURATION_MS = 700;

export interface Parsed { n: number; decimals: number; suffix: string }

export function parseCount(v: string | number): Parsed | null {
  if (typeof v === "number") return Number.isFinite(v) ? { n: v, decimals: Number.isInteger(v) ? 0 : 1, suffix: "" } : null;
  const m = /^(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d+))?(\s*\D*)$/.exec(v.trim());
  if (!m) return null;
  return { n: Number(`${m[1].replace(/\./g, "")}.${m[2] ?? "0"}`), decimals: m[2]?.length ?? 0, suffix: m[3] };
}

function format(n: number, decimals: number): string {
  return new Intl.NumberFormat("vi-VN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

export function useCountUp(value: string | number, on: boolean): string | number {
  const [shown, setShown] = useState<string | number>(value);
  const prev = useRef<string | number | null>(null);

  useEffect(() => {
    const last = prev.current;
    prev.current = value;
    const to = parseCount(value);
    // Lần đầu có số (sau "—" hoặc lúc mới bật chế độ) thì đếm từ 0
    const from = last === null ? null : parseCount(last) ?? (to ? { ...to, n: 0 } : null);
    if (!on || reducedMotion() || !to || !from || from.suffix !== to.suffix || from.n === to.n) {
      setShown(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / DURATION_MS);
      const e = 1 - (1 - k) ** 3;
      setShown(k < 1 ? format(from.n + (to.n - from.n) * e, to.decimals) + to.suffix : value);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, on]);

  return on ? shown : value;
}
