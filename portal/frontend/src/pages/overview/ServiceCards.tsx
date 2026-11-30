// Thẻ dịch vụ + độ trễ hiện tại — cột trái dưới biểu đồ chính.
import { Card, Empty } from "../../components/Card";
import { SkeletonChart, SkeletonTable } from "../../components/Skeleton";
import { StatusDot } from "../../components/Badges";
import { pct, seconds } from "../../format";
import type { Overview, OverviewSeries } from "../../types";

const NO_PROM = "Không đọc được Prometheus. Chỉ số sẽ hiện khi portal nối với lab.";

export function ServicesCard({ o, s }: { o: Overview | null; s: OverviewSeries | null }) {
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

export function LatencyCard({ s }: { s: OverviewSeries | null }) {
  return (
    <Card title="Độ trễ" sub="Giá trị hiện tại so với ngưỡng">
      {!s && <SkeletonChart height={130} label="Đang tải độ trễ" />}
      {s && !s.metrics_available && <Empty>{NO_PROM}</Empty>}
      {s?.metrics_available && s.latency_now.length === 0 && <Empty>Không có dịch vụ đo độ trễ.</Empty>}
      {s?.metrics_available && s.latency_now.length > 0 && (
        <ul className="latency-list">
          {s.latency_now.map((g) => {
            const known = g.value_s != null;
            const ratio = known && g.threshold_s ? Math.min(1, (g.value_s as number) / g.threshold_s) : 0;
            const state = !known ? "unknown"
              : g.threshold_s != null && (g.value_s as number) >= g.threshold_s ? "bad"
              : ratio >= 0.5 ? "warn" : "ok";
            return (
              <li key={g.name}>
                <div className="latency-row">
                  <span className="latency-name">{g.name}</span>
                  <b className="latency-value" aria-label={`${g.name}: ${known ? seconds(g.value_s) : "chưa đo"}`}>
                    {known ? seconds(g.value_s) : "chưa đo"}
                  </b>
                </div>
                <div className={`latency-bar ${known ? "" : "unknown"}`.trim()} aria-hidden="true">
                  <span className={state} style={{ width: `${Math.round(ratio * 100)}%` }} />
                </div>
                <span className="latency-threshold">ngưỡng {seconds(g.threshold_s)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
