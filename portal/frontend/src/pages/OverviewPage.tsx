// Trang tổng quan (UC02, FR-P03).
//   Trên:  dải 6 ô KPI trung tính, trải hết chiều ngang
//   Trái:  một biểu đồ chính (tab CPU/RAM/Request/Độ trễ) + Dịch vụ và Độ trễ hiện tại bên dưới
//   Phải:  donut sự cố theo mức độ, sự cố hiện tại, tình trạng máy chủ, cảnh báo đang firing
// Dữ liệu: GET /api/overview, /api/overview/series, /api/incidents, /api/alerts — tự làm mới mỗi 15 s.
import { Activity, AlertTriangle, Bell, FlaskConical, Server, Timer } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { IncidentStatusBadge, SeverityBadge, StatusBadge, StatusDot, TestBadge } from "../components/Badges";
import { Card, Empty, ErrorBox } from "../components/Card";
import { DonutCard, LineChartCard } from "../components/charts";
import { token } from "../components/EChart";
import { KpiTile } from "../components/KpiTile";
import { SkeletonChart, SkeletonTable } from "../components/Skeleton";
import { PageToolbar } from "../components/PageToolbar";
import { duration, pct, seconds, SEVERITY_LABEL, time } from "../format";
import { usePolling } from "../hooks/usePolling";
import type { IncidentSummary, MetricSeriesSet, Overview, OverviewSeries } from "../types";
import { useTitle } from "../hooks/useTitle";

const NO_PROM = "Không đọc được Prometheus. Chỉ số sẽ hiện khi portal nối với lab.";

type MetricKey = "cpu" | "memory" | "requests" | "latency";
const METRICS: { key: MetricKey; label: string; sub: string; unit: string }[] = [
  { key: "cpu", label: "CPU", sub: "Phần trăm CPU theo máy", unit: "%" },
  { key: "memory", label: "RAM", sub: "Phần trăm RAM đã dùng theo máy", unit: "%" },
  { key: "requests", label: "Request", sub: "Request mỗi giây của demo app", unit: "rps" },
  { key: "latency", label: "Độ trễ", sub: "p95 demo app và thời gian probe", unit: "s" },
];

export function OverviewPage() {
  useTitle("Tổng quan");
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [metric, setMetric] = useState<MetricKey>("cpu");
  const range = (params.get("range") ?? "1h") as ep.Range;
  const host = params.get("host") ?? undefined;
  const service = params.get("service") ?? undefined;
  const filters = useMemo(() => ({ host, service }), [host, service]);

  const overview = usePolling(() => ep.getOverview(filters), [host, service]);
  const series = usePolling(() => ep.getOverviewSeries(range, filters), [range, host, service]);
  // Donut tính MỌI sự cố chưa đóng, cùng bộ lọc với ô KPI "Sự cố đang mở" (không phụ thuộc khoảng thời gian)
  const incidents = usePolling(
    () => ep.getIncidents({ status: "open,acknowledged", host, service, page_size: 200 }),
    [host, service],
  );
  const alerts = usePolling(() => ep.getFiringAlerts(host), [host]);

  const update = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  const refresh = useCallback(() => {
    overview.refresh();
    series.refresh();
    incidents.refresh();
    alerts.refresh();
  }, [overview, series, incidents, alerts]);

  const o = overview.data;
  return (
    <div className="page">
      <PageToolbar crumbs={["Tổng quan", host || service ? "Đang lọc theo lựa chọn" : "Toàn bộ lab"]} range={range}
                   onRange={(r) => update({ range: r })} onRefresh={refresh} hosts={o?.hosts ?? []} host={host}
                   service={service} onFilter={(f) => update({ host: f.host, service: f.service })} />
      {overview.error && !o && <ErrorBox>Không tải được tổng quan: {overview.error.message}</ErrorBox>}

      <KpiStrip o={o} />

      <div className="overview-grid">
        <div className="overview-main">
          <MainChart metric={metric} onMetric={setMetric} s={series.data} />
          <div className="overview-split">
            <ServicesCard o={o} s={series.data} />
            <LatencyCard s={series.data} />
          </div>
          <ServerTable o={o} />
        </div>
        <aside className="overview-rail" aria-label="Chi tiết sự cố">
          <SeverityDonut items={incidents.data?.items ?? []} total={incidents.data?.total ?? 0} loading={!incidents.data} />
          <CurrentIncidents items={o?.latest_incidents ?? null} onOpen={(id) => navigate(`/su-co/${id}`)} />
          <CurrentAlerts items={alerts.data?.items ?? null} />
        </aside>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ dải KPI
function KpiStrip({ o }: { o: Overview | null }) {
  const down = o ? o.hosts.filter((h) => h.up === false).length : null;
  const v = (x: number | null | undefined) => (x === null || x === undefined ? "—" : x);
  const loading = !o;
  return (
    <div className="overview-kpis">
      <KpiTile icon={Server} loading={loading} label="Máy đang giám sát" value={v(o?.hosts.length)} to="/may-dich-vu" />
      <KpiTile icon={AlertTriangle} tone={down ? "danger" : "neutral"} loading={loading} label="Máy DOWN" value={v(down)} to="/may-dich-vu" />
      <KpiTile icon={Bell} tone="warning" loading={loading} label="Cảnh báo đang firing" value={v(o?.open_incidents.firing)} to="/su-co?firing=true" />
      <KpiTile icon={Activity} tone="warning" loading={loading} label="Sự cố đang mở" value={v(o?.open_incidents.total)} to="/su-co"
               note={o?.open_incidents.test ? `${o.open_incidents.test} thử nghiệm` : undefined} />
      <KpiTile icon={FlaskConical} loading={loading} label="Kịch bản lỗi đang chạy" value={v(o?.faults_running)} to="/kich-ban-loi" />
      <KpiTile icon={Timer} tone="accent" loading={loading} label="Thời gian phát hiện TB"
               value={o?.detection_mean_s != null ? seconds(o.detection_mean_s) : "—"} to="/kich-ban-loi" />
    </div>
  );
}

// ------------------------------------------------------------------ biểu đồ chính
function MainChart({ metric, onMetric, s }: { metric: MetricKey; onMetric: (m: MetricKey) => void; s: OverviewSeries | null }) {
  const m = METRICS.find((x) => x.key === metric)!;
  const set: MetricSeriesSet | undefined = s?.[metric];
  return (
    <Card title="Chỉ số theo thời gian" sub={m.sub} actions={
      <div className="chart-tabs" role="group" aria-label="Chọn chỉ số">
        {METRICS.map((x) => (
          <button key={x.key} aria-pressed={x.key === metric} className={x.key === metric ? "active" : ""}
                  onClick={() => onMetric(x.key)}>{x.label}</button>
        ))}
      </div>
    }>
      {!s && <SkeletonChart height={320} label={`Đang tải biểu đồ ${m.label}`} />}
      {s && !s.metrics_available && <Empty>{NO_PROM}</Empty>}
      {s?.metrics_available && set && set.series.length === 0 && <Empty>Không có dữ liệu trong khoảng này.</Empty>}
      {s?.metrics_available && set && set.series.length > 0 && (
        <LineChartCard tall series={set.series} unit={m.unit} label={`Biểu đồ ${m.label}`} />
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ dịch vụ và độ trễ
function ServicesCard({ o, s }: { o: Overview | null; s: OverviewSeries | null }) {
  const services = o?.hosts.flatMap((h) => h.services.map((svc) => ({ ...svc, host: h.name }))) ?? [];
  const uptime = new Map(s?.uptime.map((u) => [u.service_id, u.ratio]) ?? []);
  return (
    <Card title="Dịch vụ" sub={!o ? " " : o.metrics_available
      ? `${services.filter((x) => x.up).length}/${services.length} dịch vụ đang chạy` : "Chưa có dữ liệu"}>
      {!o && <SkeletonTable rows={3} cols={3} label="Đang tải dịch vụ" />}
      {o && services.length === 0 && <Empty>Chưa có dịch vụ nào trong danh mục.</Empty>}
      {services.map((svc) => (
        <div className="svc-row" key={svc.id}>
          <div className="svc-icon" aria-hidden="true">{svc.name.slice(0, 1).toUpperCase()}</div>
          <div>
            <div className="name">{svc.name}</div>
            <div className="meta"><StatusDot up={svc.up} /> · máy {svc.host}</div>
          </div>
          <div className="uptime">
            <b>{uptime.get(svc.id) != null ? pct((uptime.get(svc.id) as number) * 100) : "—"}</b>
            <span className="meta">uptime</span>
          </div>
        </div>
      ))}
    </Card>
  );
}

function LatencyCard({ s }: { s: OverviewSeries | null }) {
  return (
    <Card title="Độ trễ" sub="Giá trị hiện tại so với ngưỡng">
      {!s && <SkeletonChart height={130} label="Đang tải độ trễ" />}
      {s && !s.metrics_available && <Empty>{NO_PROM}</Empty>}
      {s?.metrics_available && s.latency_now.length === 0 && <Empty>Không có dịch vụ đo độ trễ.</Empty>}
      {s?.metrics_available && s.latency_now.length > 0 && (
        <ul className="latency-list">
          {s.latency_now.map((g) => {
            const ratio = g.value_s != null && g.threshold_s ? Math.min(1, g.value_s / g.threshold_s) : 0;
            const state = g.threshold_s != null && g.value_s != null && g.value_s >= g.threshold_s ? "bad"
              : ratio >= 0.5 ? "warn" : "ok";
            return (
              <li key={g.name}>
                <div className="latency-row">
                  <span className="latency-name">{g.name}</span>
                  <b className="latency-value" aria-label={`${g.name}: ${seconds(g.value_s)}`}>{seconds(g.value_s)}</b>
                </div>
                <div className="latency-bar" aria-hidden="true"><span className={state} style={{ width: `${Math.round(ratio * 100)}%` }} /></div>
                <span className="latency-threshold">ngưỡng {seconds(g.threshold_s)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ cột phải
function SeverityDonut({ items, total, loading }: { items: IncidentSummary[]; total: number; loading: boolean }) {
  const counts = { critical: 0, warning: 0, info: 0 } as Record<string, number>;
  const byAlert = new Map<string, { severity: string; n: number }>();
  for (const i of items) {
    counts[i.severity] = (counts[i.severity] ?? 0) + 1;
    const cur = byAlert.get(i.alertname) ?? { severity: i.severity, n: 0 };
    byAlert.set(i.alertname, { severity: cur.severity, n: cur.n + 1 });
  }
  const colors = { critical: token("--sev-critical", "#d93636"), warning: token("--sev-warning", "#e07b1f"), info: token("--sev-info", "#12a39a") };
  const data = (["critical", "warning", "info"] as const).map((k) => ({ name: SEVERITY_LABEL[k], value: counts[k], color: colors[k] }));
  const top = [...byAlert.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);
  return (
    <Card title="Sự cố theo mức độ" sub={total > items.length
      ? `Tất cả sự cố đang mở (đang hiện ${items.length}/${total})` : "Tất cả sự cố đang mở"}>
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

function CurrentIncidents({ items, onOpen }: { items: IncidentSummary[] | null; onOpen: (id: number) => void }) {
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

function ServerTable({ o }: { o: Overview | null }) {
  return (
    <Card title="Tình trạng máy chủ">
      {!o ? <SkeletonTable rows={3} cols={6} label="Đang tải máy chủ" /> : (
        <table className="table">
          <thead><tr>
            <th>Máy</th><th>Trạng thái</th><th className="num">CPU</th><th className="num">RAM</th>
            <th className="num hide-sm">Đĩa</th><th className="num hide-sm">Uptime</th>
          </tr></thead>
          <tbody>
            {o.hosts.map((h) => (
              <tr key={h.id}>
                <td className="row-title">{h.name}</td>
                <td><StatusBadge up={h.up} /></td>
                <td className="num">{pct(h.cpu_percent)}</td>
                <td className="num">{pct(h.memory_percent)}</td>
                <td className="num hide-sm">{pct(h.disk_percent)}</td>
                <td className="num hide-sm">{duration(h.uptime_s)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {o && !o.metrics_available && <p className="sub" style={{ marginTop: 10 }}>{NO_PROM}</p>}
    </Card>
  );
}

function CurrentAlerts({ items }: { items: { id: number; alertname: string; instance: string; severity: string; first_received_at: string }[] | null }) {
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