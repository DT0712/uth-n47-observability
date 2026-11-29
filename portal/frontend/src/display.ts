// Chế độ Trình chiếu: chữ to hơn, tương phản cao hơn cho máy chiếu (CSS ở tokens.css, html[data-present]).
// Lưu trong localStorage để mở lại vẫn giữ; biểu đồ ECharts (vẽ trên canvas, không ăn CSS) đọc `chartFont`.
import { useSyncExternalStore } from "react";

const KEY = "obslab.present";
const SCALE = 1.15; // khớp font-size 18.4px = 16px x 1.15 trong tokens.css
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

let present = read();
apply();

function apply() {
  if (typeof document !== "undefined") document.documentElement.toggleAttribute("data-present", present);
}

export function setPresent(on: boolean) {
  present = on;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* trình duyệt chặn lưu trữ: vẫn bật cho phiên hiện tại */
  }
  apply();
  if (on) enterFullscreen();
  else if (fullscreenOn()) { leavingOnPurpose = true; void document.exitFullscreen?.().catch(() => undefined); }
  listeners.forEach((l) => l());
}

export function usePresent(): boolean {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, () => present);
}

// ---------------------------------------------------------------- màn hình NOC (chỉ trong chế độ Trình chiếu)
// Toàn màn hình: bật chế độ (một cú bấm của người dùng) thì xin Fullscreen; trình duyệt tự thoát toàn màn hình khi bấm
// Esc mà không gửi phím cho trang, nên "thoát toàn màn hình mà không phải do mình" được hiểu là Esc -> thoát chế độ.
let leavingOnPurpose = false;

export function fullscreenOn(): boolean {
  return typeof document !== "undefined" && !!document.fullscreenElement;
}

function enterFullscreen() {
  const el = typeof document !== "undefined" ? document.documentElement : null;
  if (!el?.requestFullscreen || fullscreenOn()) return;
  el.requestFullscreen().catch(() => undefined);  // bị chặn (không có cú bấm, iframe...) thì vẫn ở chế độ, bấm F để thử lại
}

export function toggleFullscreen() {
  if (fullscreenOn()) {
    leavingOnPurpose = true;
    void document.exitFullscreen?.().catch(() => undefined);
  } else enterFullscreen();
}

if (typeof document !== "undefined") {
  document.addEventListener("fullscreenchange", () => {
    if (!fullscreenOn()) {
      if (leavingOnPurpose) leavingOnPurpose = false;
      else if (present) setPresent(false);
    }
    listeners.forEach((l) => l());
  });
}

export function useFullscreen(): boolean {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, fullscreenOn);
}

/** Người dùng xin giảm chuyển động: bỏ đếm số, nhấp nháy, chuyển động biểu đồ. */
export function reducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// Tùy chọn của màn hình NOC: âm báo, tự xoay trang (đều mặc định tắt, nhớ qua localStorage).
export type NocPref = "sound" | "rotate";
const PREF_KEY: Record<NocPref, string> = { sound: "obslab.nocSound", rotate: "obslab.nocRotate" };
const prefListeners = new Set<() => void>();

function readPref(p: NocPref): boolean {
  try {
    return localStorage.getItem(PREF_KEY[p]) === "1";
  } catch {
    return false;
  }
}

export function setNocPref(p: NocPref, on: boolean) {
  try {
    localStorage.setItem(PREF_KEY[p], on ? "1" : "0");
  } catch {
    /* không lưu được: chỉ có tác dụng tới khi tải lại */
  }
  prefCache[p] = on;
  prefListeners.forEach((l) => l());
}

const prefCache: Partial<Record<NocPref, boolean>> = {};
export function useNocPref(p: NocPref): boolean {
  return useSyncExternalStore((l) => {
    prefListeners.add(l);
    return () => prefListeners.delete(l);
  }, () => (prefCache[p] ??= readPref(p)));
}

// Sự cố mới cần nháy sáng trong bảng. Giữ 20 s vì bảng ở các trang tự làm mới 15 s một lần:
// dòng xuất hiện muộn hơn thông báo vẫn kịp nháy khi được vẽ.
const FLASH_MS = 20000;
let flashIds: ReadonlySet<number> = new Set();
const flashListeners = new Set<() => void>();

export function flashIncidents(ids: number[]) {
  flashIds = new Set([...flashIds, ...ids]);
  flashListeners.forEach((l) => l());
  window.setTimeout(() => {
    flashIds = new Set([...flashIds].filter((x) => !ids.includes(x)));
    flashListeners.forEach((l) => l());
  }, FLASH_MS);
}

export function useFlashIds(): ReadonlySet<number> {
  return useSyncExternalStore((l) => {
    flashListeners.add(l);
    return () => flashListeners.delete(l);
  }, () => flashIds);
}

/** Lớp CSS cho một dòng sự cố: nháy sáng khi vừa mở (chỉ trong chế độ Trình chiếu). */
export function useFlashClass(): (id: number) => string {
  const ids = useFlashIds();
  const on = usePresent();
  return (id) => (on && ids.has(id) ? " row-flash" : "");
}

/** Cấu hình chuyển động cho ECharts: chỉ trong chế độ Trình chiếu và khi không xin giảm chuyển động. */
export function chartMotion(on: boolean) {
  return on && !reducedMotion()
    ? { animation: true, animationDuration: 600, animationDurationUpdate: 800, animationEasingUpdate: "cubicInOut" as const }
    : { animation: false };
}

/** Cỡ chữ cho biểu đồ theo chế độ hiện tại. */
export function chartFont(px: number): number {
  return present ? Math.round(px * SCALE * 1.1) : px;  // canvas trông nhỏ hơn chữ HTML cùng cỡ: tăng thêm chút
}
