// Biểu đồ chính tổng quan: tab CPU / RAM / Request / Độ trễ.
import { Card, Empty } from "../../components/Card";
import { LineChartCard } from "../../components/charts";
import { SkeletonChart } from "../../components/Skeleton";
import type { MetricSeriesSet, OverviewSeries } from "../../types";

export type MetricKey = "cpu" | "memory" | "requests" | "latency";
export const METRICS: { key: MetricKey; label: string; sub: string; unit: string }[] = [
  { key: "cpu",      label: "CPU",     sub: "Phần trăm CPU theo máy",          unit: "%" },
  { key: "memory",   label: "RAM",     sub: "Phần trăm RAM đã dùng theo máy",  unit: "%" },
  { key: "requests", label: "Request", sub: "Request mỗi giây của demo app",   unit: "rps" },
  { key: "latency",  label: "Độ trễ",  sub: "p95 demo app và thời gian probe", unit: "s" },
];

const NO_PROM = "Không đọc được Prometheus. Chỉ số sẽ hiện khi portal nối với lab.";

export function MainChart({
  metric, onMetric, s,
}: { metric: MetricKey; onMetric: (m: MetricKey) => void; s: OverviewSeries | null }) {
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
