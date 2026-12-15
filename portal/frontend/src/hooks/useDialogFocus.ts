// Tiêu điểm bàn phím của hộp thoại: mở thì đưa vào trong, Tab quay vòng bên trong, đóng thì trả về nút đã mở.
import { useEffect, useRef } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Phần tử ngoài hộp thoại có tiêu điểm gần nhất, để trả lại khi hộp thoại dùng autoFocus. */
let lastOutside: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    const el = e.target as HTMLElement;
    if (!el.closest?.("[role=dialog]")) lastOutside = el;
  });
}

export function useDialogFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    // autoFocus chạy trước effect nên activeElement có thể đã ở trong hộp thoại: khi đó dùng phần tử ngoài gần nhất
    const opener = box.contains(document.activeElement) ? lastOutside : (document.activeElement as HTMLElement | null);
    const items = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0);
    if (!box.contains(document.activeElement)) {
      (items().find((el) => !el.classList.contains("help-btn")) ?? box).focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const all = items();
      if (!all.length) return;
      const [first, last] = [all[0], all[all.length - 1]];
      const at = document.activeElement;
      if (!box.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && (at === first || at === box)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return ref;
}
