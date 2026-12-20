// Bảng sự cố: chọn nhiều, ô trạng thái, hạn, nút nhận việc và thao tác trên từng dòng.
import { Hand } from "lucide-react";
import { Ago } from "../../components/Ago";
import { FalsePositiveBadge, IncidentStateCell, SeverityBadge, TestBadge } from "../../components/Badges";
import { Assignee, DueCell } from "../../components/Sla";
import { useFlashClass } from "../../display";
import { exactTime } from "../../format";
import type { IncidentSummary } from "../../types";
import type { AskKind, IncidentActions } from "./actions";
import type { Columns } from "./columns";
import { RowActions } from "./RowActions";

export interface IncidentListProps {
  items: IncidentSummary[];
  now: number;
  me: number | undefined;
  picked: Set<number>;
  onToggle: (id: number) => void;
  onToggleAll: () => void;
  actions: IncidentActions;
  onAsk: (kind: AskKind, inc: IncidentSummary) => void;
  onOpen: (id: number) => void;
}

/** Nghiêm trọng và cảnh báo chưa hết: vạch đỏ ở mép trái. */
export const urgentClass = (i: IncidentSummary) => (i.severity === "critical" && i.firing ? " row-urgent" : "");

/** Người phụ trách; chưa có thì là nút nhận việc. */
export function AssigneeCell({ inc, me, actions }: { inc: IncidentSummary; me: number | undefined; actions: IncidentActions }) {
  if (inc.assignee || inc.status === "closed") return <Assignee user={inc.assignee} me={me} />;
  return (
    <button className="btn btn-xs" disabled={actions.pending(inc.id)} aria-label={`Nhận sự cố #${inc.id}`} title="Chưa có người phụ trách. Bấm để nhận xử lý"
            onClick={(e) => { e.stopPropagation(); void actions.claim(inc); }} onKeyDown={(e) => e.stopPropagation()}>
      <Hand size={13} aria-hidden="true" />Nhận</button>
  );
}

export function PickBox({ inc, picked, onToggle }: { inc: IncidentSummary; picked: Set<number>; onToggle: (id: number) => void }) {
  const closed = inc.status === "closed";
  return <input type="checkbox" aria-label={`Chọn sự cố #${inc.id}`} checked={picked.has(inc.id) && !closed} disabled={closed} onChange={() => onToggle(inc.id)} />;
}

export function IncidentTable({ items, now, me, picked, onToggle, onToggleAll, actions, onAsk, onOpen, columns }: IncidentListProps & { columns: Columns }) {
  const show = columns.shows;
  const flash = useFlashClass();
  const selectable = items.filter((i) => i.status !== "closed");
  const n = selectable.filter((i) => picked.has(i.id)).length;
  const all = n > 0 && n === selectable.length;
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <div className="table-scroll">
      <table className="table incident-table">
        <thead>
          <tr>
            <th className="pick"><input type="checkbox" aria-label="Chọn tất cả trang này" checked={all} disabled={selectable.length === 0}
                                        ref={(el) => { if (el) el.indeterminate = n > 0 && !all; }} onChange={onToggleAll} /></th>
            <th className="stick-sev">Mức độ</th><th className="stick-name">Cảnh báo</th>
            {show("host") && <th>Máy / instance</th>}<th>Trạng thái</th>{show("assignee") && <th>Người phụ trách</th>}
            <th>Hạn</th>{show("episodes") && <th className="num">Số đợt</th>}{show("summary") && <th>Tóm tắt</th>}{show("opened") && <th>Mở lúc</th>}<th className="actions-col" aria-label="Thao tác" />
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className={`link${flash(i.id)}${urgentClass(i)}`} tabIndex={0} onClick={() => onOpen(i.id)}
                onKeyDown={(e) => e.key === "Enter" && onOpen(i.id)}>
              <td className="pick" onClick={stop} onKeyDown={stop}><PickBox inc={i} picked={picked} onToggle={onToggle} /></td>
              <td className="stick-sev"><SeverityBadge severity={i.severity} /></td>
              <td className="stick-name"><b>{i.alertname}</b><FalsePositiveBadge on={i.is_false_positive} inline /><TestBadge inc={i} inline /></td>
              {show("host") && <td>{i.host ?? i.instance}{i.host && i.instance !== i.host && <div className="muted">{i.instance}</div>}</td>}
              <td><IncidentStateCell inc={i} now={now} /></td>
              {show("assignee") && <td><AssigneeCell inc={i} me={me} actions={actions} /></td>}
              <td><DueCell inc={i} now={now} /></td>
              {show("episodes") && <td className="num">{i.episode_count}</td>}
              {show("summary") && <td className="muted summary-cell" title={i.summary ?? undefined}>{i.summary ?? "—"}</td>}
              {show("opened") && <td className="nowrap" title={exactTime(i.opened_at)}><Ago at={i.opened_at} /></td>}
              <td className="actions-col" onClick={stop} onKeyDown={stop}><RowActions inc={i} actions={actions} onAsk={onAsk} onOpen={onOpen} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
