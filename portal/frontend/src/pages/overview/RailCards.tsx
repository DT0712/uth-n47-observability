// Cột phải tổng quan: donut sự cố, danh sách sự cố hiện tại, cảnh báo đang firing.
import { Card, Empty } from "../../components/Card";
import { DonutCard } from "../../components/charts";
import { IncidentStatusBadge, SeverityBadge, TestBadge } from "../../components/Badges";
import { SkeletonChart, SkeletonTable } from "../../components/Skeleton";
import { token } from "../../components/EChart";
import { SEVERITY_LABEL, time } from "../../format";
import type { IncidentSummary } from "../../types";

export function SeverityDonut({ items, total, loading }: { items: IncidentSummary[]; total: number; loading: boolean }) {
  const counts = { critical: 0, warning: 0, info: 0 } as Record<string, number>;
  const byAlert = new Map<string, { severity: string; n: number }>();
  for (const i of items) {
    counts[i.severity] = (counts[i.severity] ?? 0) + 1;
    const cur = byAlert.get(i.alertname) ?? { severity: i.severity, n: 0 };
    byAlert.set(i.alertname, { severity: cur.severity, n: cur.n + 1 });
  }
  const colors = {
    critical: token("--sev-critical", "#d93636"),
    warning:  token("--sev-warning",  "#e07b1f"),
    info:     token("--sev-info",     "#12a39a"),
  };
  const data = (["critical", "warning", "info"] as const).map((k) => ({
    name: SEVERITY_LABEL[k], value: counts[k], color: colors[k],
  }));
  const top = [...byAlert.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);
  return (
    <Card title="Sự cố theo mức độ" sub={total > items.length
      ? `Đang hiện ${items.length}/${total} sự cố chưa đóng` : "Chưa đóng, tính cả sự cố thử nghiệm"}>
      {loading ? <SkeletonChart height={170} label="Đang tải sự cố theo mức độ" /> : <div className="donut-wrap">
        <DonutCard data={data} total={total} />
        {top.length === 0 ? <p className="muted">Không có sự cố.</p> : (
          <ul className="legend-list">
            {top.map(([name, x]) => (
              <li key={name}><SeverityBadge severity={x.severity} /> {name}<span className="count">{x.n}</span></li>
            ))}
          </ul>
        )}
      </div>}
    </Card>
  );
}

export function CurrentIncidents({ items, onOpen }: { items: IncidentSummary[] | null; onOpen: (id: number) => void }) {
  return (
    <Card title="Sự cố hiện tại" sub="Chưa đóng, mới nhất trước">
      {!items ? <SkeletonTable rows={3} cols={3} label="Đang tải sự cố" />
        : items.length === 0 ? <Empty>Không có sự cố đang mở.</Empty> : (
        <table className="table">
          <thead><tr><th>Mức độ</th><th>Cảnh báo</th><th>Trạng thái</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className="link" onClick={() => onOpen(i.id)} tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && onOpen(i.id)}>
                <td><SeverityBadge severity={i.severity} /></td>
                <td>
                  <div className="row-title">{i.alertname}<TestBadge runId={i.fault_run_id} inline /></div>
                  <div className="row-meta">{i.host ?? i.instance} · {time(i.opened_at)}</div>
                </td>
                <td><IncidentStatusBadge status={i.status} firing={i.firing} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function CurrentAlerts({ items }: {
  items: { id: number; alertname: string; instance: string; severity: string; first_received_at: string }[] | null;
}) {
  return (
    <Card title="Cảnh báo hiện tại" sub="Các đợt đang firing">
      {!items ? <SkeletonTable rows={2} cols={2} label="Đang tải cảnh báo" />
        : items.length === 0 ? <Empty>Không có cảnh báo đang firing.</Empty> : (
        <ul className="alert-feed">
          {items.map((a) => (
            <li key={a.id}>
              <SeverityBadge severity={a.severity} />
              <div>
                <div className="row-title">{a.alertname}</div>
                <div className="row-meta">{a.instance} · {time(a.first_received_at)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
