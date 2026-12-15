// Danh sách máy & danh mục dịch vụ (UC02, FR-P04).
import { Activity, AlertTriangle, Gauge, RefreshCw, Search, Server } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { MaintenanceBadge, StatusBadge, StatusDot } from "../../components/Badges";
import { Card, Empty, ErrorBox } from "../../components/Card";
import { KpiTile } from "../../components/KpiTile";
import { SkeletonText } from "../../components/Skeleton";
import { bytesPerSec, duration, pct } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import { useTitle } from "../../hooks/useTitle";
import type { OverviewHost } from "../../types";
import { GrafanaButton, ResourceBar, ServiceKindIcon } from "./HostShared";

type HostFilter = "all" | "down" | "incidents";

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

  const uptimeMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const u of series24h.data?.uptime ?? []) {
      if (u.ratio !== null) m.set(u.service_id, u.ratio * 100);
    }
    return m;
  }, [series24h.data]);

  const hosts = o?.hosts ?? [];
  const allServices = useMemo(
    () => hosts.flatMap((h) => h.services.map((s) => ({ ...s, hostId: h.id, hostName: h.name }))),
    [hosts]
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
        <div className="breadcrumb"><strong>Máy & dịch vụ</strong></div>
        <div className="spacer" />
        <button className="icon-btn" onClick={() => { overview.refresh(); series24h.refresh(); }} aria-label="Làm mới">
          <RefreshCw size={16} strokeWidth={1.65} aria-hidden="true" />
        </button>
      </div>

      {overview.error && !o && <ErrorBox>{overview.error.message}</ErrorBox>}
      {o && !o.metrics_available && <p className="notice info">Không đọc được Prometheus: trạng thái và chỉ số hiện "Không rõ".</p>}

      <div className="hosts-kpis" aria-label="Tóm tắt hạ tầng">
        <KpiTile icon={Server} tone="blue" loading={!o} label="Máy đang chạy" value={`${hostsUp}/${hosts.length}`} />
        <KpiTile icon={Activity} tone="mint" loading={!o} label="Dịch vụ hoạt động" value={`${servicesUp}/${allServices.length}`} />
        <KpiTile icon={AlertTriangle} tone="pink" loading={!o} label="Máy có sự cố mở" value={hostsWithInc} to="/su-co" />
        <KpiTile icon={Gauge} tone="peach" loading={!o} label="CPU đỉnh" value={pct(maxCpu)}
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
        <div className="hosts-search-wrap">
          <Search size={14} strokeWidth={1.7} aria-hidden="true" />
          <input
            type="search"
            className="hosts-search"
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
        {filteredHosts.map((h) => <HostCard key={h.id} h={h} uptimeMap={uptimeMap} />)}
      </div>

      {o && allServices.length > 0 && (
        <section className="svc-catalog-section" aria-label="Danh mục dịch vụ">
          <Card title="Danh mục dịch vụ" sub={`${servicesUp}/${allServices.length} dịch vụ đang chạy · theo dõi Uptime 24h`}>
            <div className="svc-catalog-grid">
              {allServices.map((svc) => (
                <div className="svc-catalog-card" key={svc.id}>
                  <div className="svc-catalog-head">
                    <span className="svc-catalog-icon" aria-hidden="true"><ServiceKindIcon name={svc.name} /></span>
                    <div className="svc-catalog-title">
                      <Link to={`/may-dich-vu/dich-vu/${svc.id}`}>{svc.name}</Link>
                      <div className="muted hint">máy <Link to={`/may-dich-vu/${svc.hostId}`}>{svc.hostName}</Link></div>
                    </div>
                    <StatusBadge up={svc.up} />
                  </div>
                  <ResourceBar label="Uptime 24h" value={uptimeMap.get(svc.id) ?? null} invertUptime />
                </div>
              ))}
            </div>
          </Card>
        </section>
      )}
    </div>
  );
}

function HostCard({ h, uptimeMap }: { h: OverviewHost; uptimeMap: Map<number, number> }) {
  return (
    <section className="card host-card" aria-label={`Máy ${h.name}`}>
      <div className="incident-head">
        <h2 style={{ margin: 0 }}><Link to={`/may-dich-vu/${h.id}`}>{h.name}</Link></h2>
        <StatusBadge up={h.up} /> <MaintenanceBadge on={h.in_maintenance} />
        {h.open_incidents > 0 && <span className="badge-sm st-open">{h.open_incidents} sự cố</span>}
      </div>
      <div className="host-bars">
        <ResourceBar label="CPU" value={h.cpu_percent} />
        <ResourceBar label="RAM" value={h.memory_percent} />
        <ResourceBar label="Đĩa /" value={h.disk_percent} />
      </div>
      <dl className="kv host-meta-kv">
        <dt>Mạng ↓ / ↑</dt><dd>{bytesPerSec(h.network_rx_bps)} / {bytesPerSec(h.network_tx_bps)}</dd>
        <dt>Uptime</dt><dd>{duration(h.uptime_s)}</dd>
      </dl>
      <div className="muted hint">Dịch vụ</div>
      {h.services.length === 0 ? <p className="muted">Không có dịch vụ được giám sát.</p> : (
        <ul className="svc-list">
          {h.services.map((s) => {
            const up24 = uptimeMap.get(s.id);
            return (
              <li key={s.id}>
                <Link to={`/may-dich-vu/dich-vu/${s.id}`}>{s.name}</Link>
                <span className="svc-list-right">
                  {up24 != null && <span className="muted">{pct(up24)}</span>}
                  <StatusDot up={s.up} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="actions" style={{ marginTop: 12 }}>
        <Link className="btn btn-primary" to={`/may-dich-vu/${h.id}`}>Xem chi tiết</Link>
        <GrafanaButton url={h.grafana_url} />
      </div>
    </section>
  );
}
