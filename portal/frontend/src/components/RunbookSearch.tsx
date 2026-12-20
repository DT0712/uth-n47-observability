// Ô tìm cảnh báo có gợi ý (combobox): lọc theo tên trên danh sách đã tải, chọn bằng chuột hoặc ↑ ↓ Enter, Esc đóng.
import { Search } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import type { RunbookSummary } from "../types";
import { SeverityBadge } from "./Badges";

/** In đậm đoạn tên trùng với từ khóa. */
function Highlight({ text, term }: { text: string; term: string }) {
  const i = text.toLowerCase().indexOf(term);
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + term.length)}</mark>{text.slice(i + term.length)}</>;
}

export function RunbookSearch({ runbooks, onSelect }: { runbooks: RunbookSummary[] | null; onSelect: (r: RunbookSummary) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const term = query.trim().toLowerCase();
  // Tên bắt đầu bằng từ khóa đứng trước, sau đó theo bảng chữ cái
  const matches = term
    ? (runbooks ?? [])
        .filter((r) => r.alertname.toLowerCase().includes(term))
        .sort((a, b) =>
          Number(b.alertname.toLowerCase().startsWith(term)) - Number(a.alertname.toLowerCase().startsWith(term))
          || a.alertname.localeCompare(b.alertname))
    : [];
  const expanded = open && term !== "" && runbooks !== null;
  const activeId = expanded && matches[active] ? `rb-option-${matches[active].alertname}` : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);

  const pick = (r: RunbookSummary) => {
    setQuery("");
    setOpen(false);
    onSelect(r);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return; // đang gõ dở bằng bộ gõ (IME)
    if (e.key === "Escape") {
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!expanded) setOpen(true);
      else if (matches.length) {
        setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
      }
    } else if (e.key === "Enter" && expanded && matches[active]) {
      e.preventDefault();
      pick(matches[active]);
    }
  };

  return (
    <div className="runbook-search">
      <Search className="runbook-search-icon" size={16} strokeWidth={1.75} aria-hidden="true" />
      <input type="text" role="combobox" aria-label="Tìm kiếm cảnh báo" placeholder="Tìm kiếm cảnh báo..."
             autoComplete="off" spellCheck={false} aria-autocomplete="list" aria-expanded={expanded}
             aria-controls="rb-suggestions" aria-activedescendant={activeId} value={query}
             onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
             onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown} />
      {/* preventDefault giữ focus ở ô nhập, để bấm chuột không bị onBlur đóng danh sách trước */}
      <div className="runbook-suggest" hidden={!expanded} onMouseDown={(e) => e.preventDefault()}>
        <ul id="rb-suggestions" role="listbox" aria-label="Gợi ý cảnh báo">
          {expanded && matches.map((r, i) => (
            <li key={r.alertname} id={`rb-option-${r.alertname}`} role="option" aria-selected={i === active}
                onMouseMove={() => setActive(i)} onClick={() => pick(r)}>
              <span><Highlight text={r.alertname} term={term} /></span>
              {r.severity && <SeverityBadge severity={r.severity} />}
            </li>
          ))}
        </ul>
        {expanded && matches.length === 0 && <p role="status">Không tìm thấy cảnh báo phù hợp</p>}
      </div>
    </div>
  );
}
