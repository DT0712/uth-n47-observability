// Trang tổng quan (UC02, FR-P03) — chỉ orchestration, state và data fetching.
// Sub-components tách thành: KpiStrip, MainChart, ServiceCards, RailCards, ServerTable
// Dữ liệu: GET /api/overview, /api/overview/series, /api/incidents, /api/alerts — tự làm mới mỗi 15 s.
import { useCallback, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { ErrorBox } from "../components/Card";
import { PageToolbar } from "../components/PageToolbar";
import { usePolling } from "../hooks/usePolling";
import { useTitle } from "../hooks/useTitle";
import { KpiStrip } from "./overview/KpiStrip";
import { TopologyMap } from "./overview/TopologyMap";
import { SystemHealthBanner } from "./overview/SystemHealthBanner";
import { MainChart } from "./overview/MainChart";
import type { MetricKey } from "./overview/MainChart";
import { ServicesCard, LatencyCard } from "./overview/ServiceCards";
import { SeverityDonut, CurrentIncidents, CurrentAlerts } from "./overview/RailCards";
import { ServerTable } from "./overview/ServerTable";

export function OverviewPage() {
  useTitle("Tổng quan");
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [metric, setMetric] = useState<MetricKey>("cpu");
  const range = (params.get("range") ?? "1h") as ep.Range;
  const host = params.get("host") ?? undefined;
  const service = params.get("service") ?? undefined;

  const overview   = usePolling(() => ep.getOverview({ host, service }), [host, service]);
  const series     = usePolling(() => ep.getOverviewSeries(range, { host, service }), [range, host, service]);
  const incidents  = usePolling(
    () => ep.getIncidents({ status: "open,acknowledged", host, service, page_size: 200 }),
    [host, service],
  );
  const alerts     = usePolling(() => ep.getFiringAlerts(host), [host]);
  const thresholds = usePolling(() => ep.getThresholds(), [], 60000);

  const update = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  const refresh = useCallback(() => {
    overview.refresh(); series.refresh(); incidents.refresh(); alerts.refresh();
  }, [overview, series, incidents, alerts]);

  const o = overview.data;
  return (
    <div className="page">
      <PageToolbar
        crumbs={["Tổng quan", host || service ? "Đang lọc theo máy và dịch vụ" : "Toàn bộ lab"]}
        range={range} asOf={o?.generated_at}
        onRange={(r) => update({ range: r })} onRefresh={refresh}
        hosts={o?.hosts ?? []} host={host} service={service}
        onFilter={(f) => update({ host: f.host, service: f.service })}
      />
      {overview.error && !o && <ErrorBox>Không tải được tổng quan: {overview.error.message}</ErrorBox>}

      <SystemHealthBanner o={o} />

      <TopologyMap
        o={o}
        selectedHost={host}
        onSelectHost={(nextHost) => update({ host: nextHost })}
      />

      <KpiStrip o={o} host={host} service={service} />

      <div className="overview-grid">
        <div className="overview-main">
          <MainChart metric={metric} onMetric={setMetric} s={series.data} />
          <div className="overview-split">
            <ServicesCard o={o} s={series.data} />
            <LatencyCard s={series.data} />
          </div>
          <ServerTable o={o} thresholds={thresholds.data} />
        </div>
        <aside className="overview-rail" aria-label="Chi tiết sự cố">
          <SeverityDonut items={incidents.data?.items ?? []} total={incidents.data?.total ?? 0} loading={!incidents.data}
                         host={host} service={service} />
          <CurrentIncidents items={o?.latest_incidents ?? null} onOpen={(id) => navigate(`/su-co/${id}`)} />
          <CurrentAlerts items={alerts.data?.items ?? null} />
        </aside>
      </div>
    </div>
  );
}
