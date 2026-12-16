// Nhãn mức độ và trạng thái: luôn có chữ, không chỉ dựa vào màu (giao-dien.md mục 7).
import { Wrench } from "lucide-react";
import { ago, exactTime, FIRING_TEXT, SEVERITY_LABEL, spanShort, STATUS_LABEL } from "../format";
import type { IncidentSummary } from "../types";

export function SeverityBadge({ severity }: { severity: string }) {
  return <span className={`badge ${severity}`}>{SEVERITY_LABEL[severity] ?? severity}</span>;
}

export function StatusBadge({ up }: { up: boolean | null }) {
  if (up === null) return <span className="badge unknown">Không rõ</span>;
  return <span className={`badge ${up ? "up" : "down"}`}>{up ? "UP" : "DOWN"}</span>;
}

/** Máy đang có lịch bảo trì: cảnh báo thuộc phạm vi bị chặn (BR-15). */
export function MaintenanceBadge({ on }: { on?: boolean }) {
  if (!on) return null;
  return <span className="badge-sm st-off maintenance-badge" title="Đang có lịch bảo trì, cảnh báo thuộc phạm vi bị chặn">
    <Wrench size={11} aria-hidden="true" />Bảo trì</span>;
}

export function StatusDot({ up, label }: { up: boolean | null; label?: string }) {
  const cls = up === null ? "unknown" : up ? "up" : "down";
  const text = label ?? (up === null ? "Không rõ" : up ? "Online" : "DOWN");
  return (
    <span>
      <span className={`dot ${cls}`} aria-hidden="true" />
      {text}
    </span>
  );
}

/** Sự cố thử nghiệm (BR-09): do kịch bản lỗi gây ra hoặc là cảnh báo thử của check_lab; không phải báo giả. */
export function TestBadge({ inc, inline }: { inc: Pick<IncidentSummary, "fault_run_id" | "is_test">; inline?: boolean }) {
  const runId = inc.fault_run_id;
  if (runId === null && !inc.is_test) return null;
  return <span className="badge-sm st-test" style={inline ? { marginLeft: 6 } : undefined}
               title={runId !== null ? `Do kịch bản lỗi #${runId} gây ra` : "Cảnh báo thử của công cụ check_lab"}>Thử nghiệm</span>;
}

export function FalsePositiveBadge({ on, inline }: { on: boolean; inline?: boolean }) {
  return on ? <span className="badge-sm st-fp" style={inline ? { marginLeft: 6 } : undefined}>Báo giả</span> : null;
}

/** Tình trạng kích hoạt của cảnh báo: chấm nhấp nháy + chữ. */
export function FiringState({ text = FIRING_TEXT.on, title }: { text?: string; title?: string }) {
  return <span className="firing-state on" title={title}><span className="firing-dot" aria-hidden="true" />{text}</span>;
}

/** Ô "Trạng thái" trong danh sách: badge xử lý, bên dưới là đang kích hoạt bao lâu hoặc lần kích hoạt cuối. */
export function IncidentStateCell({ inc, now }: { inc: IncidentSummary; now: number }) {
  const since = inc.firing_since, last = inc.last_fired_at;
  return (
    <span className="status-badges stacked">
      <span className={`badge-sm st-${inc.status}`}>{STATUS_LABEL[inc.status] ?? inc.status}</span>
      {inc.firing && (
        <FiringState text={since ? `${FIRING_TEXT.on} · ${spanShort((now - new Date(since).getTime()) / 1000)}` : FIRING_TEXT.on}
                     title={since ? `${FIRING_TEXT.since} ${exactTime(since)}` : undefined} />
      )}
      {!inc.firing && inc.status !== "closed" && last && (
        <span className="firing-state" title={`${FIRING_TEXT.last} kích hoạt: ${exactTime(last)}`}>{FIRING_TEXT.last} {ago(last, now)}</span>
      )}
    </span>
  );
}

/** Trạng thái xử lý sự cố: badge nhỏ nền nhạt; kèm chấm "Đang kích hoạt" nếu cảnh báo chưa hết. */
export function IncidentStatusBadge({ status, firing }: { status: string; firing?: boolean }) {
  return (
    <span className="status-badges">
      <span className={`badge-sm st-${status}`}>{STATUS_LABEL[status] ?? status}</span>
      {firing && <FiringState />}
    </span>
  );
}
