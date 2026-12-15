// Phím tắt toàn cục cho người vận hành (T: Sáng/Tối, S: thu gọn Sidebar, Ctrl+Shift+X: dừng khẩn cấp, ?: mở bảng phím tắt).
import { useEffect } from "react";

export const EMERGENCY_KEYS = "Ctrl+Shift+X";

/** Đang ở ô nhập liệu: không nhận phím tắt. closest() để bắt cả phần tử con trong vùng contenteditable. */
const isEditing = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
/** Nút của CustomSelect (hộp chọn tự vẽ) cũng là một ô chọn. */
const isSelectTrigger = (t: EventTarget | null) => t instanceof Element && !!t.closest('[aria-haspopup="listbox"]');

interface GlobalShortcutsOptions {
  onToggleTheme?: () => void;
  onToggleSidebar?: () => void;
  onOpenShortcuts?: () => void;
  onEmergencyStop?: () => void;
}

export function useGlobalShortcuts({
  onToggleTheme,
  onToggleSidebar,
  onOpenShortcuts,
  onEmergencyStop,
}: GlobalShortcutsOptions) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (isEditing(e.target)) return;

      // e.code: đúng phím X kể cả khi bộ gõ tiếng Việt đổi e.key
      if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && (e.code === "KeyX" || e.key.toLowerCase() === "x")) {
        if (!onEmergencyStop || isSelectTrigger(e.target)) return;
        e.preventDefault();
        if (!e.repeat) onEmergencyStop();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const key = e.key.toLowerCase();

      if (key === "r") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("obslab:refresh"));
      } else if (key === "t") {
        e.preventDefault();
        onToggleTheme?.();
      } else if (key === "s") {
        e.preventDefault();
        onToggleSidebar?.();
      } else if (e.key === "?") {
        e.preventDefault();
        onOpenShortcuts?.();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onToggleTheme, onToggleSidebar, onOpenShortcuts, onEmergencyStop]);
}
