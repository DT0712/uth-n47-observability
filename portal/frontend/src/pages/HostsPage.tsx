// Máy & dịch vụ (UC02–UC04, FR-P04–P06): danh sách máy, lọc/tìm kiếm URL, chi tiết máy, chi tiết dịch vụ, chọn thời gian tùy chỉnh, Grafana.
import { Activity, AlertTriangle, ExternalLink, Flame, Gauge, RefreshCw, Search, Server } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { IncidentStatusBadge, SeverityBadge, StatusBadge, StatusDot } from "../components/Badges";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CopyButton } from "../components/CopyButton";
import { CustomSelect } from "../components/CustomSelect";
import { KpiTile } from "../components/KpiTile";
import { SkeletonChart, SkeletonText } from "../components/Skeleton";
import { LoadFailed, StatusPanel } from "../components/StatusPanel";
import { LineChartCard } from "../components/charts";
import { ago, bytesPerSec, duration, pct } from "../format";
import { dashboardUid, GRAFANA_PANELS, soloUrl, withRange } from "../grafana";
import { usePolling } from "../hooks/usePolling";
import { useTheme } from "../hooks/useTheme";
import type { IncidentSummary, MetricSeries, MetricSeriesSet, OverviewHost } from "../types";
import { useTitle } from "../hooks/useTitle";

type RangeOption = ep.MetricRange | "custom";
type HostFilter = "all" | "down" | "incidents";

const RANGES: { value: RangeOption; label: string }[] = [
  { value: "15m", label: "15 phút" }, { value: "1h", label: "1 giờ" }, { value: "6h", label: "6 giờ" },
  { value: "24h", label: "24 giờ" }, { value: "7d", label: "7 ngày" }, { value: "custom", label: "Tùy chọn" },
];
const METRIC_TITLE: Record<string, [string, string]> = {
  cpu: ["CPU", "%"], memory: ["RAM", "%"], disk: ["Đĩa", "%"], network_rx: ["Mạng nhận", "B/s"], network_tx: ["Mạng gửi", "B/s"],
  up: ["Trạng thái up (1 = up)", "0/1"], probe_success: ["Probe thành công (1 = ok)", "0/1"], probe_duration: ["Thời gian probe", "s"],
  request_rate: ["Request/giây", "rps"], latency_p95: ["Độ trễ p95", "s"], error_ratio: ["Tỉ lệ lỗi 5xx", "ratio"],
  connections_active: ["Kết nối đang mở", "count"], connections_usage: ["% kết nối PostgreSQL", "%"],
  transactions: ["Giao dịch/giây", "rps"],
};

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultCustomWindow(): { start: string; end: string } {
  const end = new Date();
  const start = new Date(end.getTime() - 2 * 3600 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

function useRange(): {
  range: RangeOption;
  custom: { start: string; end: string };
  setRange: (r: string) => void;
  applyCustom: (startLocal: string, endLocal: string) => string | null;
} {
  const [params, setParams] = useSearchParams();
  const raw = params.get("range") ?? "1h";
  const range: RangeOption = raw === "15m" || raw === "1h" || raw === "6h" || raw === "24h" || raw === "7d" || raw === "custom" ? raw : "1h";
  const fallback = useMemo(() => defaultCustomWindow(), []);
  const start = params.get("start") ?? fallback.start;
  const end = params.get("end") ?? fallback.end;

  const setRange = (r: string) => {
    const p = new URLSearchParams(params);
    p.set("range", r);
    if (r === "custom") {
      if (!p.get("start")) p.set("start", fallback.start);
      if (!p.get("end")) p.set("end", fallback.end);
    } else {
      p.delete("start");
      p.delete("end");
    }
    setParams(p, { replace: true });
  };

  const applyCustom = (startLocal: string, endLocal: string): string | null => {
    const s = new Date(startLocal);
    const e = new Date(endLocal);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return "Nhập đầy đủ thời điểm bắt đầu và kết thúc.";
    if (e.getTime() <= s.getTime()) return "Thời điểm kết thúc phải sau thời điểm bắt đầu.";
    if (e.getTime() - s.getTime() > 15 * 86400 * 1000) return "Khoảng thời gian tối đa 15 ngày.";
    const p = new URLSearchParams(params);
    p.set("range", "custom");
    p.set("start", s.toISOString());
    p.set("end", e.toISOString());
    setParams(p, { replace: true });
    return null;
  };

  return { range, custom: { start, end }, setRange, applyCustom };
}

function CustomRangeBar({ start, end, onApply }: {
  start: string;
  end: string;
  onApply: (startLocal: string, endLocal: string) => string | null;
}) {
  const [sVal, setSVal] = useState(() => toLocalInput(start));
  const [eVal, setEVal] = useState(() => toLocalInput(end));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setSVal(toLocalInput(start));
    setEVal(toLocalInput(end));
  }, [start, end]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setErr(onApply(sVal, eVal));
  }

  return (
    <form className="custom-range-bar" onSubmit={submit} aria-label="Khoảng thời gian tùy chọn">
      <label>Từ <input type="datetime-local" aria-label="Từ thời điểm" value={sVal} onChange={(e) => setSVal(e.target.value)} required /></label>
      <label>Đến <input type="datetime-local" aria-label="Đến thời điểm" value={eVal} onChange={(e) => setEVal(e.target.value)} required /></label>
      <button type="submit" className="btn btn-primary btn-sm">Áp dụng</button>
      {err && <span className="form-error" style={{ margin: 0 }} role="alert">{err}</span>}
    </form>
  );
}

function RangeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <CustomSelect
      className="range-select"
      aria-label="Khoảng thời gian"
      value={value}
      onChange={onChange}
      alignRight
      options={RANGES}
    />
  );
}

/** Mở dashboard Grafana với biến của đối tượng và khoảng thời gian đang chọn (FR-P05). */
function GrafanaButton({ url, range, custom }: {
  url: string | null | undefined; range?: string; custom?: { start: string; end: string };
}) {
  if (!url) return null;
  return (
    <a className="btn" href={range ? withRange(url, range, custom) : url} target="_blank" rel="noreferrer">
      Mở Grafana <ExternalLink size={13} strokeWidth={1.5} style={{ verticalAlign: -2 }} />
    </a>
  );
}

/** Panel Grafana nhúng d-solo (FR-P06, ADR-0008): những biểu đồ portal không tự vẽ, cùng khoảng thời gian và theme với trang. */
function GrafanaPanels({ url, range, custom }: {
  url: string | null | undefined; range: string; custom?: { start: string; end: string };
}) {
  const { theme } = useTheme();
  const panels = url ? GRAFANA_PANELS[dashboardUid(url) ?? ""] : undefined;
  if (!url || !panels) return null;
  return (
    <Card title="Panel Grafana" sub="Nhúng từ Grafana (Viewer ẩn danh). Panel trống thì kiểm Grafana ở cổng 3000 hoặc dùng nút Mở Grafana.">
      <div className="grafana-panels">
        {panels.map((p) => (
          <iframe key={`${p.id}-${range}-${theme}-${custom?.start ?? ""}-${custom?.end ?? ""}`}
                  title={`Grafana: ${p.title}`} src={soloUrl(url, p.id, range, theme, custom)} loading="lazy" />
        ))}
      </div>
    </Card>
  );
}

/** Gom các series cùng `metric` thành một biểu đồ (vd. đĩa có nhiều phân vùng). */
function MetricCharts({ set, error, connectGroup }: { set: MetricSeriesSet | null; error: Error | null; connectGroup?: string }) {
  if (error) {
    return <ErrorBox>{/prometheus/i.test(error.message) ? "Không đọc được Prometheus. Biểu đồ sẽ hiện khi portal nối với lab." : error.message}</ErrorBox>;
  }
  if (!set) return <div className="chart-grid">{[0, 1, 2, 3].map((i) => <section className="card" key={i}><SkeletonChart label="Đang tải biểu đồ" /></section>)}</div>;
  const groups = new Map<string, MetricSeries[]>();
  for (const s of set.series) groups.set(s.metric, [...(groups.get(s.metric) ?? []), s]);
  if (groups.size === 0) return <Empty>Không có dữ liệu trong khoảng này.</Empty>;
  return (
    <div className="chart-grid">
      {[...groups.entries()].map(([metric, series]) => {
        const [title, unit] = METRIC_TITLE[metric] ?? [metric, series[0].unit];
        return (
          <Card key={metric} title={title} sub={series.length > 1 ? `${series.length} đường` : undefined}>
            <LineChartCard series={series} unit={unit} label={title} connectGroup={connectGroup} />
          </Card>
        );
      })}
    </div>
  );
}

function IncidentsCard({ items, title = "Sự cố liên quan" }: { items: IncidentSummary[]; title?: string }) {
  return (
    <Card title={title} sub="Chưa đóng">
      {items.length === 0 ? <Empty>Không có sự cố đang mở.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td><SeverityBadge severity={i.severity} /></td>
                  <td><Link to={`/su-co/${i.id}`}>{i.alertname}</Link></td>
                  <td><IncidentStatusBadge status={i.status} firing={i.firing} /></td>
                  <td className="muted">{ago(i.opened_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// Danh sách máy & dịch vụ
export function HostListPage() {
  useTitle("Máy & dịch vụ");
  const overview = usePolling(() => ep.getOverview({}), []);
  const series24h = usePolling(() => ep.getOverviewSeries("24h", {}).catch(() => null), [], 60000);
  const [params, setParams] = useSearchParams();
  const rawFilter = params.get("filter");
  const filter: HostFilter = rawFilter === "down" || rawFilter === "incidents" ? rawFilter : "all";
  const query = params.get("q") ?? "";

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (!v || v === "all") next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };
  const resetFilters = () => setParams({}, { replace: true });

  const o = overview.data;
  const hosts = o?.hosts ?? [];
  const allServices = useMemo(
    () => hosts.flatMap((h) => h.services.map((s) => ({ ...s, hostId: h.id, hostName: h.name }))),
    [hosts],
  );
  const uptimeMap = useMemo(
    () => new Map(series24h.data?.uptime.map((u) => [u.service_id, u.ratio]) ?? []),
    [series24h.data],
  );

  const hostsUp = hosts.filter((h) => h.up === true).length;
  const servicesUp = allServices.filter((s) => s.up === true).length;
  const hostsWithInc = hosts.filter((h) => h.open_incidents > 0).length;
  const maxCpu = hosts.reduce<number | null>((m, h) => (h.cpu_percent == null ? m : m == null ? h.cpu_percent : Math.max(m, h.cpu_percent)), null);
  const maxRam = hosts.reduce<number | null>((m, h) => (h.memory_percent == null ? m : m == null ? h.memory_percent : Math.max(m, h.memory_percent)), null);

  const filteredHosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return hosts.filter((h) => {
      if (filter === "down" && h.up !== false) return false;
      if (filter === "incidents" && h.open_incidents === 0) return false;
      if (!q) return true;
      return h.name.toLowerCase().includes(q) || h.services.some((s) => s.name.toLowerCase().includes(q));
    });
  }, [hosts, filter, query]);

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><strong>Máy &amp; dịch vụ</strong></div>
        <div className="spacer" />
        <button type="button" className="icon-btn" onClick={() => { overview.refresh(); series24h.refresh(); }} aria-label="Làm mới" title="Làm mới (phím R)">
          <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      {overview.error && !o && <ErrorBox>{overview.error.message}</ErrorBox>}
      {o && !o.metrics_available && <p className="notice info">Không đọc được Prometheus: trạng thái và chỉ số hiện "Không rõ".</p>}

      <div className="hosts-kpis" aria-label="Tóm tắt hạ tầng">
        <KpiTile icon={Server} loading={!o} label="Máy đang chạy" value={`${hostsUp}/${hosts.length}`} />
        <KpiTile icon={Activity} tone="accent" loading={!o} label="Dịch vụ hoạt động" value={`${servicesUp}/${allServices.length}`} />
        <KpiTile icon={AlertTriangle} tone={hostsWithInc > 0 ? "danger" : "neutral"} loading={!o} label="Máy có sự cố mở" value={hostsWithInc} to="/su-co" />
        <KpiTile icon={Gauge} loading={!o} label="CPU đỉnh" value={pct(maxCpu)}
                 note={maxRam != null ? `RAM đỉnh ${pct(maxRam)}` : undefined} />
      </div>

      <div className="chips" aria-label="Lọc danh sách máy">
        {([
          ["all", `Tất cả (${hosts.length})`],
          ["down", `Đang DOWN (${hosts.filter((h) => h.up === false).length})`],
          ["incidents", `Có sự cố (${hostsWithInc})`],
        ] as [HostFilter, string][]).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`chip-btn${filter === key ? " is-active" : ""}`}
            aria-pressed={filter === key}
            onClick={() => setParam("filter", key)}
          >
            {label}
          </button>
        ))}
        {(filter !== "all" || query !== "") && (
          <button type="button" className="chip-btn" onClick={resetFilters}>Đặt lại</button>
        )}
        <div className="search-input-wrap ml-auto">
          <Search size={14} strokeWidth={1.5} aria-hidden="true" />
          <input
            type="search"
            className="search-input"
            value={query}
            onChange={(e) => setParam("q", e.target.value)}
            placeholder="Tìm máy hoặc dịch vụ…"
            aria-label="Tìm máy hoặc dịch vụ"
          />
        </div>
      </div>

      <div className="host-grid">
        {!o && !overview.error && [0, 1, 2].map((i) => (
          <section className="card host-card" key={i}><SkeletonText lines={7} label="Đang tải máy" /></section>
        ))}
        {o && filteredHosts.length === 0 && (
          <Empty>
            Không có máy nào khớp bộ lọc hiện tại.{" "}
            <button type="button" className="link-btn" onClick={resetFilters}>Đặt lại bộ lọc</button>
          </Empty>
        )}
        {filteredHosts.map((h) => <HostCard key={h.id} h={h} />)}
      </div>

      {o && allServices.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <Card title="Danh mục dịch vụ" sub={`${servicesUp}/${allServices.length} dịch vụ đang hoạt động · Uptime tính trong 24 giờ qua`}>
            <div className="svc-bento-grid">
              {allServices.map((s) => {
                const ratio = uptimeMap.get(s.id);
                const ratioPct = ratio != null ? ratio * 100 : null;
                const barColor = ratioPct == null ? "var(--text-muted)"
                  : ratioPct >= 99 ? "var(--status-up)" : ratioPct >= 95 ? "var(--sev-warning)" : "var(--sev-critical)";
                return (
                  <div className="svc-bento-card" key={s.id}>
                    <div className="incident-head">
                      <b style={{ fontSize: "0.9375rem" }}>
                        <Link to={`/may-dich-vu/dich-vu/${s.id}`} style={{ textDecoration: "none" }}>{s.name}</Link>
                      </b>
                      <StatusBadge up={s.up} />
                      {s.open_incidents > 0 && <span className="badge-sm st-open">{s.open_incidents} sự cố</span>}
                    </div>
                    <div className="muted" style={{ fontSize: "var(--fs-small)", marginTop: 6, display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span>Máy: <b>{s.hostName}</b></span>
                      {s.probe_ok !== null && (
                        <span style={{ color: s.probe_ok ? "var(--status-up)" : "var(--sev-critical)" }}>
                          Probe: {s.probe_ok ? "OK" : "Lỗi"}
                        </span>
                      )}
                    </div>
                    <div style={{ marginTop: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", marginBottom: 4 }}>
                        <span className="muted">Uptime 24h</span>
                        <b style={{ fontVariantNumeric: "tabular-nums" }}>{ratioPct != null ? pct(ratioPct) : "—"}</b>
                      </div>
                      <div className="gauge-track">
                        <div className="gauge-bar" style={{ width: `${ratioPct != null ? Math.min(100, Math.max(0, ratioPct)) : 0}%`, backgroundColor: barColor }} />
                      </div>
                    </div>
                    <div className="actions" style={{ marginTop: 12 }}>
                      <Link className="btn btn-sm" to={`/may-dich-vu/dich-vu/${s.id}`}>Chi tiết dịch vụ</Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

function HostGaugeRow({ label, value }: { label: string; value: number | null }) {
  const v = value != null ? Math.min(100, Math.max(0, value)) : 0;
  const color = value == null ? "var(--text-muted)"
    : value >= 85 ? "var(--sev-critical)" : value >= 70 ? "var(--sev-warning)" : "var(--brand-600)";
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <div className="gauge-wrap">
          <span className="gauge-val" style={{ color: value != null && value >= 85 ? color : undefined }}>{pct(value)}</span>
          <div className="gauge-track"><div className="gauge-bar" style={{ width: `${v}%`, backgroundColor: color }} /></div>
        </div>
      </dd>
    </>
  );
}

function HostCard({ h }: { h: OverviewHost }) {
  return (
    <section className="card host-card" aria-label={`Máy ${h.name}`}>
      <div className="incident-head">
        <h2 style={{ margin: 0 }}><Link to={`/may-dich-vu/${h.id}`}>{h.name}</Link></h2>
        <StatusBadge up={h.up} />
        {h.open_incidents > 0 && <span className="badge-sm st-open">{h.open_incidents} sự cố</span>}
      </div>
      <dl className="kv">
        <HostGaugeRow label="CPU" value={h.cpu_percent} />
        <HostGaugeRow label="RAM" value={h.memory_percent} />
        <HostGaugeRow label="Đĩa /" value={h.disk_percent} />
        <dt>Mạng ↓ / ↑</dt><dd>{bytesPerSec(h.network_rx_bps)} / {bytesPerSec(h.network_tx_bps)}</dd>
        <dt>Uptime</dt><dd>{duration(h.uptime_s)}</dd>
      </dl>
      <div className="muted hint">Dịch vụ</div>
      {h.services.length === 0 ? <p className="muted">Không có dịch vụ được giám sát.</p> : (
        <ul className="svc-list">
          {h.services.map((s) => (
            <li key={s.id}><Link to={`/may-dich-vu/dich-vu/${s.id}`}>{s.name}</Link> <StatusDot up={s.up} /></li>
          ))}
        </ul>
      )}
      <div className="actions" style={{ marginTop: 12 }}>
        <Link className="btn btn-primary" to={`/may-dich-vu/${h.id}`}>Xem chi tiết</Link>
        <GrafanaButton url={h.grafana_url} />
      </div>
    </section>
  );
}

// Chi tiết máy
export function HostDetailPage() {
  const id = Number(useParams().id);
  const validId = Number.isInteger(id) && id > 0;
  const { range, custom, setRange, applyCustom } = useRange();
  const host = usePolling(() => (validId ? ep.getHost(id) : Promise.resolve(null)), [id, validId], 60000);
  useTitle(host.data ? `Máy ${host.data.name}` : "Máy");
  const name = host.data?.name;
  const live = usePolling(() => (name ? ep.getOverview({ host: name }) : Promise.resolve(null)), [name]);
  const metrics = usePolling(
    () => (validId ? ep.getHostMetrics(id, range, range === "custom" ? custom : undefined) : Promise.resolve(null)),
    [id, validId, range, custom.start, custom.end],
  );
  const incidents = usePolling(() => (name ? ep.listIncidents({ host: name, status: "open,acknowledged", page_size: 20 })
                                            : Promise.resolve(null)), [name]);

  if (!validId) {
    return (
      <div className="page">
        <StatusPanel code="404" title="Không tìm thấy máy" actions={<Link className="btn btn-primary" to="/may-dich-vu">Về danh sách máy</Link>}>
          Mã máy trên đường dẫn không hợp lệ.
        </StatusPanel>
      </div>
    );
  }
  if (host.error && !host.data) {
    return <div className="page"><LoadFailed error={host.error} what="máy" back="/may-dich-vu" backLabel="Về danh sách máy" /></div>;
  }
  const h = host.data;
  const now = live.data?.hosts.find((x) => x.name === name);
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/may-dich-vu">Máy &amp; dịch vụ</Link> › <strong>{h?.name ?? "…"}</strong></div>
        <div className="spacer" />
        {h && (
          <Link className="btn" to={`/su-co?host=${encodeURIComponent(h.name)}`}>
            <AlertTriangle size={14} strokeWidth={1.5} aria-hidden="true" /> Sự cố máy này
          </Link>
        )}
        <Link className="btn" to="/kich-ban-loi">
          <Flame size={14} strokeWidth={1.5} aria-hidden="true" /> Kịch bản lỗi
        </Link>
        <GrafanaButton url={h?.grafana_url} range={range} custom={range === "custom" ? custom : undefined} />
        <RangeSelect value={range} onChange={setRange} />
      </div>
      {range === "custom" && <CustomRangeBar start={custom.start} end={custom.end} onApply={applyCustom} />}
      {h && (
        <div className="kpi-grid kpi-row" aria-label="Chỉ số hiện tại">
          <Stat label="Trạng thái" value={now ? (now.up === null ? "Không rõ" : now.up ? "UP" : "DOWN") : "—"} />
          <Stat label="CPU" value={pct(now?.cpu_percent)} />
          <Stat label="RAM" value={pct(now?.memory_percent)} />
          <Stat label="Đĩa /" value={pct(now?.disk_percent)} />
          <Stat label="Mạng nhận" value={bytesPerSec(now?.network_rx_bps)} note={`Gửi: ${bytesPerSec(now?.network_tx_bps)}`} />
          <Stat label="Uptime" value={duration(now?.uptime_s)} />
        </div>
      )}
      <div className="grid-2">
        <div className="col"><MetricCharts set={metrics.data} error={metrics.error} connectGroup={`host-${id}`} /></div>
        <div className="col">
          <Card title="Thông tin">
            <dl className="kv">
              <dt>Địa chỉ</dt>
              <dd className="kv-copy">{h?.address ?? "—"}{h?.address && <CopyButton value={h.address} label="địa chỉ IP" />}</dd>
              <dt>Nhãn instance</dt>
              <dd className="kv-copy"><code>{h?.prom_instance}</code>{h?.prom_instance && <CopyButton value={h.prom_instance} label="nhãn instance" />}</dd>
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
      <GrafanaPanels url={h?.grafana_url} range={range} custom={range === "custom" ? custom : undefined} />
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="kpi" aria-label={`${label}: ${value}`}>
      <div className="label" style={{ marginTop: 0 }}>{label}</div>
      <div className="value text">
        {value}
        {note && <span className="note">{note}</span>}
      </div>
    </div>
  );
}

// Chi tiết dịch vụ
export function ServiceDetailPage() {
  const id = Number(useParams().id);
  const validId = Number.isInteger(id) && id > 0;
  const { range, custom, setRange, applyCustom } = useRange();
  const svc = usePolling(() => (validId ? ep.getService(id) : Promise.resolve(null)), [id, validId], 60000);
  useTitle(svc.data ? `Dịch vụ ${svc.data.name}` : "Dịch vụ");
  const hostId = svc.data?.host_id;
  const host = usePolling(() => (hostId ? ep.getHost(hostId) : Promise.resolve(null)), [hostId], 60000);
  const metrics = usePolling(
    () => (validId ? ep.getServiceMetrics(id, range, range === "custom" ? custom : undefined) : Promise.resolve(null)),
    [id, validId, range, custom.start, custom.end],
  );
  const incidents = usePolling(() => (svc.data && host.data
    ? ep.listIncidents({ host: host.data.name, service: svc.data.name, status: "open,acknowledged", page_size: 20 })
    : Promise.resolve(null)), [svc.data?.name, host.data?.name]);

  if (!validId) {
    return (
      <div className="page">
        <StatusPanel code="404" title="Không tìm thấy dịch vụ" actions={<Link className="btn btn-primary" to="/may-dich-vu">Về danh sách máy</Link>}>
          Mã dịch vụ trên đường dẫn không hợp lệ.
        </StatusPanel>
      </div>
    );
  }
  if (svc.error && !svc.data) {
    return <div className="page"><LoadFailed error={svc.error} what="dịch vụ" back="/may-dich-vu" backLabel="Về danh sách máy" /></div>;
  }
  const s = svc.data;
  const promExpr = s ? Object.entries(s.prom_labels).map(([k, v]) => `${k}="${v}"`).join(", ") : "";
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb">
          <Link to="/may-dich-vu">Máy &amp; dịch vụ</Link> › {host.data ? <Link to={`/may-dich-vu/${host.data.id}`}>{host.data.name}</Link> : "…"}
          {" › "}<strong>{s?.name ?? "…"}</strong>
        </div>
        <div className="spacer" />
        {host.data && s && (
          <Link className="btn" to={`/su-co?host=${encodeURIComponent(host.data.name)}&service=${encodeURIComponent(s.name)}`}>
            <AlertTriangle size={14} strokeWidth={1.5} aria-hidden="true" /> Sự cố liên quan
          </Link>
        )}
        <GrafanaButton url={s?.grafana_url} range={range} custom={range === "custom" ? custom : undefined} />
        <RangeSelect value={range} onChange={setRange} />
      </div>
      {range === "custom" && <CustomRangeBar start={custom.start} end={custom.end} onApply={applyCustom} />}
      <div className="grid-2">
        <div className="col"><MetricCharts set={metrics.data} error={metrics.error} connectGroup={`svc-${id}`} /></div>
        <div className="col">
          <Card title="Thông tin">
            <dl className="kv">
              <dt>Loại</dt><dd>{s?.kind}</dd>
              <dt>Nhãn Prometheus</dt>
              <dd className="kv-copy"><code>{promExpr}</code>{promExpr && <CopyButton value={promExpr} label="nhãn Prometheus" />}</dd>
              <dt>Probe</dt>
              <dd className="kv-copy">{s?.probe_instance ?? "—"}{s?.probe_instance && <CopyButton value={s.probe_instance} label="probe" />}</dd>
            </dl>
          </Card>
          <IncidentsCard items={incidents.data?.items ?? []} />
        </div>
      </div>
      <GrafanaPanels url={s?.grafana_url} range={range} custom={range === "custom" ? custom : undefined} />
    </div>
  );
}