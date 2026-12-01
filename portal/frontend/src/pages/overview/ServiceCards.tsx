// Thẻ dịch vụ + độ trễ hiện tại — thiết kế card hiện đại với thanh tiến trình trực quan.
import { Link } from "react-router-dom";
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
    <Card
      title="Dịch vụ"
      sub={!o ? " " : o.metrics_available
        ? `${services.filter((x) => x.up).length}/${services.length} dịch vụ đang chạy` : "Chưa có dữ liệu"}
    >
      {!o && <SkeletonTable rows={3} cols={3} label="Đang tải dịch vụ" />}
      {o && services.length === 0 && <Empty>Chưa có dịch vụ nào trong danh mục.</Empty>}
      <div className="svc-list-modern">
        {services.map((svc) => {
          const ratio = uptime.get(svc.id);
          const ratioPct = ratio != null ? ratio * 100 : null;
          return (
            <Link className="svc-card-item" key={svc.id} to={`/may-dich-vu/dich-vu/${svc.id}`} style={{ textDecoration: "none", color: "inherit" }}>
              <div className="svc-card-header">
                <div className="svc-icon-box">{svc.name.slice(0, 1).toUpperCase()}</div>
                <div className="svc-card-info">
                  <div className="svc-card-name">{svc.name}</div>
                  <div className="svc-card-sub">
                    <StatusDot up={svc.up} />
                    <span>Máy: {svc.host}</span>
                  </div>
                </div>
                <div className="svc-card-uptime">
                  <span className="uptime-val">{ratioPct != null ? pct(ratioPct) : "—"}</span>
                  <span className="uptime-lbl">Uptime</span>
                </div>
              </div>
              {ratioPct != null && (
                <div className="svc-card-bar-track">
                  <div
                    className="svc-card-bar-fill"
                    style={{
                      width: `${Math.min(100, Math.max(0, ratioPct))}%`,
                      backgroundColor: ratioPct >= 99 ? "var(--status-up)" : "var(--sev-warning)",
                    }}
                  />
                </div>
              )}
            </Link>
          );
        })}
      </div>
    </Card>
  );
}

export function LatencyCard({ s }: { s: OverviewSeries | null }) {
  return (
    <Card title="Độ trễ Phản hồi (p95)" sub="Giá trị đo thực tế so sánh trực quan với ngưỡng cho phép">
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
              : ratio >= 0.75 ? "warn" : "ok";

            const barColor = state === "bad" ? "var(--sev-critical)" : state === "warn" ? "var(--sev-warning)" : "var(--brand-600)";

            const aria = `${g.name}: ${known ? seconds(g.value_s as number) : "không rõ"}`;
            return (
              <li key={g.name} className="latency-item" aria-label={aria}>
                <div className="latency-row">
                  <span className="latency-name">{g.name}</span>
                  <span className="latency-value" style={{ color: state === "bad" ? barColor : undefined }}>
                    {known ? seconds(g.value_s as number) : "—"}
                    {g.threshold_s != null && (
                      <span className="latency-threshold"> / max {seconds(g.threshold_s)}</span>
                    )}
                  </span>
                </div>
                <div className="latency-bar">
                  <span
                    style={{
                      width: `${Math.min(100, Math.max(4, ratio * 100))}%`,
                      backgroundColor: barColor,
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
