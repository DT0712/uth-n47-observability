// Chi tiết máy chủ (UC03, FR-P04–P06).
import { AlertTriangle, ArrowDownUp, Clock, Cpu, Flame, HardDrive, MemoryStick, Server } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { StatusDot } from "../../components/Badges";
import { Card, Empty } from "../../components/Card";
import { KpiTile } from "../../components/KpiTile";
import { LoadFailed } from "../../components/StatusPanel";
import { bytesPerSec, duration, pct } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import { useTitle } from "../../hooks/useTitle";
import { CopyBtn, GrafanaButton, GrafanaPanels, IncidentsCard, MetricCharts, RangeSelect, useRange } from "./HostShared";

export function HostDetailPage() {
  const id = Number(useParams().id);
  const [range, setRange] = useRange();
  const host = usePolling(() => ep.getHost(id), [id], 60000);
  useTitle(host.data ? `Máy ${host.data.name}` : "Máy");
  const name = host.data?.name;
  const live = usePolling(() => (name ? ep.getOverview({ host: name }) : Promise.resolve(null)), [name]);
  const metrics = usePolling(() => ep.getHostMetrics(id, range), [id, range]);
  const incidents = usePolling(
    () => (name ? ep.listIncidents({ host: name, status: "open,acknowledged,in_progress", page_size: 20 }) : Promise.resolve(null)),
    [name]
  );

  if (host.error && !host.data) {
    return <div className="page"><LoadFailed error={host.error} what="máy" back="/may-dich-vu" backLabel="Về danh sách máy" /></div>;
  }

  const h = host.data;
  const now = live.data?.hosts.find((x) => x.name === name);

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/may-dich-vu">Máy & dịch vụ</Link> › <strong>{h?.name ?? "…"}</strong></div>
        <div className="spacer" />
        {h && (
          <Link className="btn" to={`/su-co?host=${encodeURIComponent(h.name)}&test=all`}>
            <AlertTriangle size={14} strokeWidth={1.65} aria-hidden="true" /> Sự cố máy này
          </Link>
        )}
        <Link className="btn" to="/kich-ban-loi">
          <Flame size={14} strokeWidth={1.65} aria-hidden="true" /> Kịch bản lỗi
        </Link>
        <GrafanaButton url={h?.grafana_url} range={range} />
        <RangeSelect value={range} onChange={setRange} />
      </div>

      {h && (
        <div className="kpi-grid kpi-row" aria-label="Chỉ số hiện tại">
          <KpiTile icon={Server} tone="blue" label="Trạng thái"
                   value={now ? (now.up === null ? "Không rõ" : now.up ? "UP" : "DOWN") : "—"} />
          <KpiTile icon={Cpu} tone="peach" label="CPU" value={pct(now?.cpu_percent)} />
          <KpiTile icon={MemoryStick} tone="lavender" label="RAM" value={pct(now?.memory_percent)} />
          <KpiTile icon={HardDrive} tone="pink" label="Đĩa /" value={pct(now?.disk_percent)} />
          <KpiTile icon={ArrowDownUp} tone="mint" label="Mạng nhận / gửi"
                   value={`${bytesPerSec(now?.network_rx_bps)} / ${bytesPerSec(now?.network_tx_bps)}`} />
          <KpiTile icon={Clock} tone="blue" label="Uptime" value={duration(now?.uptime_s)} />
        </div>
      )}

      <div className="grid-2">
        <div className="col"><MetricCharts set={metrics.data} error={metrics.error} /></div>
        <div className="col">
          <Card title="Thông tin">
            <dl className="kv">
              <dt>Địa chỉ</dt><dd className="kv-copy">{h?.address ?? "—"}{h?.address && <CopyBtn value={h.address} label="địa chỉ IP" />}</dd>
              <dt>Nhãn instance</dt><dd className="kv-copy"><code>{h?.prom_instance}</code>{h?.prom_instance && <CopyBtn value={h.prom_instance} label="nhãn instance" />}</dd>
              <dt>Mô tả</dt><dd>{h?.description ?? "—"}</dd>
            </dl>
          </Card>
          <Card title="Dịch vụ">
            {!h || h.services.length === 0 ? <Empty>Không có dịch vụ.</Empty> : (
              <ul className="svc-list">
                {h.services.map((s) => {
                  const st = now?.services.find((x) => x.id === s.id);
                  return <li key={s.id}><Link to={`/may-dich-vu/dich-vu/${s.id}`}>{s.name}</Link> <StatusDot up={st?.up ?? null} /></li>;
                })}
              </ul>
            )}
          </Card>
          <IncidentsCard items={incidents.data?.items ?? []} />
        </div>
      </div>
      <GrafanaPanels url={h?.grafana_url} range={range} />
    </div>
  );
}
