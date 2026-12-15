// Chi tiết dịch vụ (UC04, FR-P04–P06).
import { Activity, AlertTriangle, Gauge, Server } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { Card } from "../../components/Card";
import { KpiTile } from "../../components/KpiTile";
import { LoadFailed } from "../../components/StatusPanel";
import { pct, seconds } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import { useTitle } from "../../hooks/useTitle";
import type { MetricSeries } from "../../types";
import { CopyBtn, GrafanaButton, GrafanaPanels, IncidentsCard, MetricCharts, RangeSelect, useRange } from "./HostShared";

function latestPoint(series: MetricSeries | undefined): number | null {
  if (!series) return null;
  for (let i = series.points.length - 1; i >= 0; i--) {
    const v = series.points[i][1];
    if (v !== null && v !== undefined) return v;
  }
  return null;
}

function uptimeFromSeries(series: MetricSeries | undefined): number | null {
  if (!series) return null;
  const vals = series.points.map(([, v]) => v).filter((v): v is number => v !== null && v !== undefined);
  if (vals.length === 0) return null;
  return (vals.filter((v) => v >= 0.5).length / vals.length) * 100;
}

export function ServiceDetailPage() {
  const id = Number(useParams().id);
  const [range, setRange] = useRange();
  const svc = usePolling(() => ep.getService(id), [id], 60000);
  useTitle(svc.data ? `Dịch vụ ${svc.data.name}` : "Dịch vụ");
  const hostId = svc.data?.host_id;
  const host = usePolling(() => (hostId ? ep.getHost(hostId) : Promise.resolve(null)), [hostId], 60000);
  const metrics = usePolling(() => ep.getServiceMetrics(id, range), [id, range]);
  const incidents = usePolling(
    () => (svc.data && host.data
      ? ep.listIncidents({ host: host.data.name, service: svc.data.name, status: "open,acknowledged,in_progress", page_size: 20 })
      : Promise.resolve(null)),
    [svc.data?.name, host.data?.name]
  );

  if (svc.error && !svc.data) {
    return <div className="page"><LoadFailed error={svc.error} what="dịch vụ" back="/may-dich-vu" backLabel="Về danh sách máy" /></div>;
  }

  const s = svc.data;
  const allSeries = metrics.data?.series ?? [];
  const upSeries = allSeries.find((x) => x.metric === "up") ?? allSeries.find((x) => x.metric === "probe_success");
  const latSeries = allSeries.find((x) => x.metric === "probe_duration") ?? allSeries.find((x) => x.metric === "latency_p95");
  const currentUp = latestPoint(upSeries);
  const availability = uptimeFromSeries(upSeries);
  const latency = latestPoint(latSeries);

  const promExpr = s ? Object.entries(s.prom_labels).map(([k, v]) => `${k}="${v}"`).join(", ") : "";

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb">
          <Link to="/may-dich-vu">Máy & dịch vụ</Link> › {host.data ? <Link to={`/may-dich-vu/${host.data.id}`}>{host.data.name}</Link> : "…"}
          {" › "}<strong>{s?.name ?? "…"}</strong>
        </div>
        <div className="spacer" />
        {host.data && (
          <Link className="btn" to={`/su-co?host=${encodeURIComponent(host.data.name)}&test=all`}>
            <AlertTriangle size={14} strokeWidth={1.65} aria-hidden="true" /> Sự cố liên quan
          </Link>
        )}
        <GrafanaButton url={s?.grafana_url} range={range} />
        <RangeSelect value={range} onChange={setRange} />
      </div>

      {s && (
        <div className="hosts-kpis" aria-label="Tóm tắt dịch vụ">
          <KpiTile icon={Server} tone="blue" loading={!metrics.data && !metrics.error} label="Trạng thái"
                   value={currentUp === null ? "Không rõ" : currentUp >= 0.5 ? "UP" : "DOWN"} />
          <KpiTile icon={Activity} tone="mint" loading={!metrics.data && !metrics.error}
                   label={`Khả dụng (${range})`} value={pct(availability)} />
          <KpiTile icon={Gauge} tone="lavender" loading={!metrics.data && !metrics.error}
                   label="Độ trễ mới nhất" value={latency !== null ? seconds(latency) : "—"} />
          <KpiTile icon={AlertTriangle} tone="pink" loading={!incidents.data && !incidents.error}
                   label="Sự cố đang mở" value={incidents.data?.total ?? 0} />
        </div>
      )}

      <div className="grid-2">
        <div className="col"><MetricCharts set={metrics.data} error={metrics.error} /></div>
        <div className="col">
          <Card title="Thông tin">
            <dl className="kv">
              <dt>Loại</dt><dd>{s?.kind}</dd>
              <dt>Nhãn Prometheus</dt><dd className="kv-copy"><code>{promExpr}</code>{promExpr && <CopyBtn value={promExpr} label="nhãn Prometheus" />}</dd>
              <dt>Probe</dt><dd className="kv-copy">{s?.probe_instance ?? "—"}{s?.probe_instance && <CopyBtn value={s.probe_instance} label="probe" />}</dd>
            </dl>
          </Card>
          <IncidentsCard items={incidents.data?.items ?? []} />
        </div>
      </div>
      <GrafanaPanels url={s?.grafana_url} range={range} />
    </div>
  );
}
