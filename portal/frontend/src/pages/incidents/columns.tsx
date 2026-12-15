// Cột bật/tắt được của bảng sự cố. Mặc định màn hình hẹp ẩn cột phụ; lựa chọn của người dùng nhớ ở localStorage và luôn được ưu tiên.
import { Columns3 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery";

export const COLUMNS = [
  { key: "host", label: "Máy / instance" },
  { key: "assignee", label: "Người phụ trách" },
  { key: "episodes", label: "Số đợt", secondary: true },
  { key: "summary", label: "Tóm tắt", secondary: true },
  { key: "opened", label: "Mở lúc" },
] as const;
export type ColumnKey = (typeof COLUMNS)[number]["key"];

/** Dưới bề rộng này, bảng đủ cột không vừa khi menu bên trái đang mở. */
const NARROW = "(max-width: 1399px)";
const KEY = "obslab.incidents.columns";

function saved(): Partial<Record<ColumnKey, boolean>> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function useColumns() {
  const narrow = useMediaQuery(NARROW);
  const [chosen, setChosen] = useState(saved);
  const shows = (key: ColumnKey) => chosen[key] ?? !(narrow && COLUMNS.some((c) => c.key === key && "secondary" in c));
  const toggle = (key: ColumnKey) => {
    const next = { ...chosen, [key]: !shows(key) };
    setChosen(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* trình duyệt chặn lưu trữ: chỉ giữ cho lần xem này */
    }
  };
  return { shows, toggle };
}
export type Columns = ReturnType<typeof useColumns>;

export function ColumnMenu({ columns }: { columns: Columns }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);
  return (
    <div className="column-menu" ref={ref} onKeyDown={(e) => { if (open && e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}>
      <button className="btn btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}><Columns3 size={14} aria-hidden="true" />Cột</button>
      {open && (
        <div className="custom-select-menu" role="group" aria-label="Cột hiển thị">
          {COLUMNS.map((c) => (
            <label key={c.key} className="custom-select-item column-item">
              <input type="checkbox" checked={columns.shows(c.key)} onChange={() => columns.toggle(c.key)} />{c.label}</label>
          ))}
        </div>
      )}
    </div>
  );
}
