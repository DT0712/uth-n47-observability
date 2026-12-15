// Cảnh báo khi rời trang lúc có việc dở (form chưa lưu, lần chạy đang hoạt động). Ứng dụng dùng BrowserRouter nên
// không có useBlocker: bắt beforeunload (đóng tab, tải lại, gõ địa chỉ) và bắt click vào link nội bộ ở pha capture
// (chạy trước Link của React Router; đã preventDefault thì Link không điều hướng). Nút Back của trình duyệt chưa chặn.
import { useEffect, useRef } from "react";

/** within: chỉ hỏi khi link dẫn ra ngoài phần này của ứng dụng (vd. "/kich-ban-loi"). */
export function useLeaveGuard(when: boolean, message: string, within?: string) {
  const msg = useRef(message);
  msg.current = message;

  useEffect(() => {
    if (!when) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = msg.current;  // trình duyệt hiện thông báo chuẩn của nó
      return msg.current;
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (within && (url.pathname === within || url.pathname.startsWith(`${within}/`))) return;
      if (!window.confirm(msg.current)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [when, within]);
}
