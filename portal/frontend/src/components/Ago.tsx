// "3 phút trước" tự cập nhật. Trang không còn vẽ lại khi dữ liệu không đổi (hooks/share.ts) nên chữ thời gian tương đối phải
// có nhịp riêng: một bộ đếm 5 s dùng chung, chỉ ô nào đổi chữ mới vẽ lại.
import { useSyncExternalStore } from "react";
import { ago } from "../format";

const TICK_MS = 5000;
const listeners = new Set<() => void>();
let now = Date.now();
let timer = 0;

function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1) {
    timer = window.setInterval(() => {
      now = Date.now();
      listeners.forEach((f) => f());
    }, TICK_MS);
  }
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) window.clearInterval(timer);
  };
}

export function Ago({ at }: { at: string | null | undefined }) {
  // Mốc mới hơn nhịp gần nhất (vừa tạo) thì tính theo chính mốc đó: "0 giây trước"
  if (listeners.size === 0) now = Date.now();
  return <>{useSyncExternalStore(subscribe, () => ago(at, now))}</>;
}
