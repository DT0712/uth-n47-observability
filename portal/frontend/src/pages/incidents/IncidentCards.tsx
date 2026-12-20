// Danh sách sự cố trên điện thoại: mỗi sự cố một thẻ, cùng dữ liệu và thao tác với bảng.
import { Ago } from "../../components/Ago";
import { FalsePositiveBadge, IncidentStateCell, SeverityBadge, TestBadge } from "../../components/Badges";
import { DueCell } from "../../components/Sla";
import { useFlashClass } from "../../display";
import { exactTime } from "../../format";
import { AssigneeCell, PickBox, urgentClass, type IncidentListProps } from "./IncidentTable";
import { RowActions } from "./RowActions";

export function IncidentCards({ items, now, me, picked, onToggle, onToggleAll, actions, onAsk, onOpen }: IncidentListProps) {
  const flash = useFlashClass();
  const selectable = items.filter((i) => i.status !== "closed");
  return (
    <div className="incident-cards">
      {selectable.length > 0 && (
        <label className="check"><input type="checkbox" aria-label="Chọn tất cả trang này" onChange={onToggleAll}
                                        checked={selectable.every((i) => picked.has(i.id))} />Chọn tất cả trang này</label>
      )}
      <ul>
        {items.map((i) => (
          <li key={i.id} className={`incident-card${flash(i.id)}${urgentClass(i)}`}>
            <div className="incident-card-head">
              <PickBox inc={i} picked={picked} onToggle={onToggle} />
              <SeverityBadge severity={i.severity} />
              <TestBadge inc={i} /><FalsePositiveBadge on={i.is_false_positive} />
              <span className="spacer" />
              <RowActions inc={i} actions={actions} onAsk={onAsk} onOpen={onOpen} />
            </div>
            <button className="incident-card-title" onClick={() => onOpen(i.id)}>
              <b>{i.alertname}</b> <span className="muted">· {i.host ?? i.instance}</span></button>
            {i.summary && <p className="incident-card-summary">{i.summary}</p>}
            <div className="incident-card-body">
              <IncidentStateCell inc={i} now={now} />
              <DueCell inc={i} now={now} />
              <AssigneeCell inc={i} me={me} actions={actions} />
              <span className="muted" title={exactTime(i.opened_at)}>Mở <Ago at={i.opened_at} /></span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
