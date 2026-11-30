import { useEffect } from "react";

interface GlobalShortcutsOptions {
  onToggleTheme?: () => void;
  onToggleSidebar?: () => void;
  onOpenShortcuts?: () => void;
}

export function useGlobalShortcuts({
  onToggleTheme,
  onToggleSidebar,
  onOpenShortcuts,
}: GlobalShortcutsOptions) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Bỏ qua khi người dùng đang nhập liệu trong ô input, textarea, select hoặc contenteditable
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      // Không xử lý nếu có phím bổ trợ Ctrl / Meta / Alt (tránh xung đột phím tắt trình duyệt)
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
  }, [onToggleTheme, onToggleSidebar, onOpenShortcuts]);
}
