// Bảng tình trạng máy chủ — CPU, RAM, đĩa, uptime với thanh thước đo tài nguyên (Resource Gauge Bars).
import { Link } from "react-router-dom";
import { Card } from "../../components/Card";
import { StatusBadge } from "../../components/Badges";
import { SkeletonTable } from "../../components/Skeleton";
import { duration, pct } from "../../format";
import type { Overview, Threshold } from "../../types";

export function ServerTable({ o, thresholds }: { o: Overview | null; thresholds: Threshold[] | null }) {
  const thr = new Map((thresholds ?? []).map((t) => [t.name, t.value]));

  const getBarColor = (v: number | null, name: string) => {
    if (v === null) return "var(--text-muted)";
    const t = thr.get(name);
    if (t != null && v >= t) return "var(--sev-critical)";
    if (t != null && v >= t * 0.9) return "var(--sev-warning)";
    if (v > 85) return "var(--sev-critical)";
    if (v > 70) return "var(--sev-warning)";
    return "var(--brand-600)";
  };

  const renderGaugeCell = (v: number | null, name: string, label: string, extra = "") => {
    const t = thr.get(name);
    const color = getBarColor(v, name);
    const valPercent = v != null ? Math.min(100, Math.max(0, v)) : 0;

    return (
      <td className={`gauge-cell ${extra}`.trim()} title={t != null && v != null ? `${label}: ${pct(v)} · Ngưỡng ${pct(t)}` : undefined}>
        <div className="gauge-wrap">
          <span className="gauge-val" style={{ color: v != null && t != null && v >= t ? color : undefined }}>
            {pct(v)}
          </span>
          <div className="gauge-track">
            <div
              className="gauge-bar"
              style={{
                width: `${valPercent}%`,
                backgroundColor: color,
              }}
            />
          </div>
        </div>
      </td>
    );
  };

  const NO_PROM = "Không đọc được Prometheus. Chỉ số sẽ hiện khi portal nối với lab.";

  return (
    <Card title="Tình trạng máy chủ" sub="Mức độ chiếm dụng CPU, RAM, ổ đĩa thực tế; thanh chuyển đỏ khi vượt ngưỡng cảnh báo">
      {!o ? <SkeletonTable rows={3} cols={6} label="Đang tải máy chủ" /> : (
        <table className="table table-gauges">
          <thead>
            <tr>
              <th style={{ width: "18%" }}>Máy chủ</th>
              <th style={{ width: "14%" }}>Trạng thái</th>
              <th style={{ width: "22%" }}>CPU</th>
              <th style={{ width: "22%" }}>RAM</th>
              <th style={{ width: "16%" }} className="hide-sm">Ổ đĩa</th>
              <th style={{ width: "8%" }} className="num hide-sm">Uptime</th>
            </tr>
          </thead>
          <tbody>
            {o.hosts.map((h) => (
              <tr key={h.id}>
                <td className="row-title">
                  <Link to={`/may-dich-vu/${h.id}`} className="server-name" style={{ color: "inherit", textDecoration: "none" }}>
                    {h.name}
                  </Link>
                </td>
                <td><StatusBadge up={h.up} /></td>
                {renderGaugeCell(h.cpu_percent, "host_cpu_usage_percent", "CPU")}
                {renderGaugeCell(h.memory_percent, "host_memory_usage_percent", "RAM")}
                {renderGaugeCell(h.disk_percent, "filesystem_usage_percent", "Đĩa", "hide-sm")}
                <td className="num hide-sm server-uptime">{duration(h.uptime_s)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {o && !o.metrics_available && <p className="sub" style={{ marginTop: 10 }}>{NO_PROM}</p>}
    </Card>
  );
}
