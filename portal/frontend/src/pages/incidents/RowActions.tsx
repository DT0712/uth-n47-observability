// Thao tác trên một sự cố: nút nhanh hiện khi rê chuột hoặc Tab tới dòng; menu "⋯" luôn có (màn hình cảm ứng, bàn phím).
// Nút không hợp lệ theo trạng thái thì không hiện.
import { Check, CircleCheckBig, ExternalLink, Flag, Hand, MoreHorizontal, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { IncidentSummary } from "../../types";
import { canAck, canClaim, canClose, canMarkFalsePositive, type AskKind, type IncidentActions } from "./actions";

interface Item { key: string; label: string; icon: LucideIcon; run: () => void; quick?: boolean }

export function RowActions({ inc, actions, onAsk, onOpen }: {
  inc: IncidentSummary; actions: IncidentActions; onAsk: (kind: AskKind, inc: IncidentSummary) => void; onOpen: (id: number) => void;
}) {
  const [menu, setMenu] = useState<{ top: number; right: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const busy = actions.pending(inc.id);
  const items: Item[] = [
    ...(canAck(inc) ? [{ key: "ack", label: "Xác nhận", icon: Check, run: () => void actions.acknowledge(inc), quick: true }] : []),
    ...(canClaim(inc) ? [{ key: "claim", label: "Nhận xử lý", icon: Hand, run: () => void actions.claim(inc), quick: true }] : []),
    ...(canClose(inc) ? [{ key: "close", label: "Đóng", icon: CircleCheckBig, run: () => onAsk("close", inc), quick: true }] : []),
    ...(canMarkFalsePositive(inc) ? [{ key: "fp", label: "Đánh dấu báo giả", icon: Flag, run: () => onAsk("false_positive", inc) }] : []),
    { key: "open", label: "Mở chi tiết", icon: ExternalLink, run: () => onOpen(inc.id) },
  ];
  const toggle = () => {
    const r = trigger.current!.getBoundingClientRect();
    // Gần đáy màn hình thì mở lên trên
    const height = items.length * 36 + 10;
    const top = r.bottom + 4 + height > window.innerHeight ? Math.max(8, r.top - height - 4) : r.bottom + 4;
    setMenu((m) => (m ? null : { top, right: Math.max(8, document.documentElement.clientWidth - r.right) }));
  };
  return (
    <div className="row-actions-wrap">
      <div className="row-quick">
        {items.filter((i) => i.quick).map(({ key, label, icon: Icon, run }) => (
          <button key={key} className="btn btn-xs" disabled={busy} onClick={run} aria-label={`${label} sự cố #${inc.id}`}>
            <Icon size={13} aria-hidden="true" />{label}</button>
        ))}
      </div>
      <button ref={trigger} className="row-more" aria-label={`Thao tác khác với sự cố #${inc.id}`} aria-haspopup="menu" aria-expanded={!!menu}
              disabled={busy} onClick={toggle}><MoreHorizontal size={16} aria-hidden="true" /></button>
      {menu && <Menu items={items} at={menu} label={`Sự cố #${inc.id}`} onClose={(focus) => { setMenu(null); if (focus) trigger.current?.focus(); }} trigger={trigger.current} />}
    </div>
  );
}

/** Vẽ ra ngoài bảng (portal) để khung cuộn không cắt mất. */
function Menu({ items, at, label, onClose, trigger }: {
  items: Item[]; at: { top: number; right: number }; label: string; onClose: (focusTrigger: boolean) => void; trigger: HTMLElement | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !trigger?.contains(t)) close.current(false);
    };
    const away = () => close.current(false);
    document.addEventListener("mousedown", outside);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [trigger]);
  const onKey = (e: KeyboardEvent) => {
    const all = [...(ref.current?.querySelectorAll("button") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); onClose(true); }
    else if (e.key === "ArrowDown") { e.preventDefault(); all[(i + 1) % all.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus(); }
  };
  return createPortal(
    <div ref={ref} className="custom-select-menu action-menu" role="menu" aria-label={label} style={at} onKeyDown={onKey}>
      {items.map(({ key, label: text, icon: Icon, run }) => (
        <button key={key} role="menuitem" className="custom-select-item" onClick={() => { onClose(false); run(); }}>
          <span className="action-item"><Icon size={14} aria-hidden="true" />{text}</span></button>
      ))}
    </div>, document.body);
}
