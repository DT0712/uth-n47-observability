// Danh sách runbook chia nhóm theo trường severity; bấm tiêu đề nhóm để thu gọn / mở rộng.
import { ChevronDown } from "lucide-react";
import { Link } from "react-router-dom";
import { SEVERITY_LABEL } from "../format";
import type { RunbookSummary } from "../types";

export type GroupKey = "critical" | "warning" | "other";

export const groupOf = (severity: string | null): GroupKey =>
  severity === "critical" || severity === "warning" ? severity : "other";

// "other" chỉ hiện khi có runbook mức khác hoặc thiếu severity, để không mục nào bị mất khỏi danh sách
const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "critical", label: SEVERITY_LABEL.critical },
  { key: "warning", label: SEVERITY_LABEL.warning },
  { key: "other", label: "Khác" },
];

export function RunbookGroups({ runbooks, selected, collapsed, onToggle }: {
  runbooks: RunbookSummary[];
  selected?: string;
  collapsed: ReadonlySet<GroupKey>;
  onToggle: (key: GroupKey) => void;
}) {
  return (
    <>
      {GROUPS.map(({ key, label }) => {
        const items = runbooks.filter((r) => groupOf(r.severity) === key);
        if (key === "other" && items.length === 0) return null;
        const open = !collapsed.has(key);
        return (
          <div key={key} className={`runbook-group ${key}`}>
            <h3>
              <button type="button" aria-expanded={open} aria-controls={`rb-group-${key}`} onClick={() => onToggle(key)}>
                <ChevronDown size={16} aria-hidden="true" />
                <span>{label}</span>
                <span className="count">{items.length}</span>
              </button>
            </h3>
            <ul id={`rb-group-${key}`} className="runbook-list" hidden={!open}>
              {items.map((r) => (
                <li key={r.alertname}>
                  <Link to={`/runbook?alert=${r.alertname}`} className={r.alertname === selected ? "active" : undefined}
                        aria-current={r.alertname === selected ? "page" : undefined}>
                    {r.alertname}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}
