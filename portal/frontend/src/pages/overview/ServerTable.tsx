// Bảng tình trạng máy chủ — CPU, RAM, đĩa, uptime, tô màu khi vượt ngưỡng.
import { Card } from "../../components/Card";
import { StatusBadge } from "../../components/Badges";
import { SkeletonTable } from "../../components/Skeleton";
import { duration, pct } from "../../format";
import type { Overview, Threshold } from "../../types";

export function ServerTable({ o, thresholds }: { o: Overview | null; thresholds: Threshold[] | null }) {
  const thr = new Map((thresholds ?? []).map((t) => [t.name, t.value]));
  const level = (v: number | null, name: string) => {
    const t = thr.get(name);
    if (v === null || t === null || t === undefined) return "";
    if (v >= t) return "over";
    if (v >= t * 0.9) return "near";
    return "";
  };
  const cell = (v: number | null, name: string, label: string, extra = "") => {
    const t = thr.get(name);
    const cls = level(v, name);
    return (
      <td className={`num ${cls} ${extra}`.trim()} title={t === null || t === undefined ? undefined : `${label}: ${pct(v)} · ngưỡng ${pct(t)}`}>
        {pct(v)}
      </td>
    );
  };

  const NO_PROM = "Không đọc được Prometheus. Chỉ số sẽ hiện khi portal nối với lab.";

  return (
    <Card title="Tình trạng máy chủ" sub="CPU, RAM, đĩa và uptime của từng máy; đỏ khi vượt ngưỡng">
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
                {cell(h.cpu_percent,    "host_cpu_usage_percent",    "CPU")}
                {cell(h.memory_percent, "host_memory_usage_percent", "RAM")}
                {cell(h.disk_percent,   "filesystem_usage_percent",  "Đĩa", "hide-sm")}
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
