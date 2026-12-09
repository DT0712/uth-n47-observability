// Ngưỡng hiện hành (UC11, FR-P12): đọc lab:threshold:* từ Prometheus. Portal chỉ hiển thị; sửa ngưỡng trong
// monitor/prometheus/rules/thresholds.yml (ADR-0004). Kèm tỉ lệ báo giả theo cảnh báo để rà soát ngưỡng; sự cố thử
// nghiệm (do kịch bản lỗi gây ra, BR-09) không được tính.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import * as ep from "../api/endpoints";
import { Card, Empty, ErrorBox } from "../components/Card";
import { SkeletonText } from "../components/Skeleton";
import { CustomSelect } from "../components/CustomSelect";
import { metricValue, pct } from "../format";
import { usePolling } from "../hooks/usePolling";
import type { MetricSeriesSet, Overview, OverviewSeries } from "../types";
import { useTitle } from "../hooks/useTitle";

const LABEL: Record<string, [string, string]> = {
  host_cpu_usage_percent: ["CPU của máy", "%"],
  host_memory_usage_percent: ["RAM của máy", "%"],
  filesystem_usage_percent: ["Dung lượng đĩa đã dùng", "%"],
  endpoint_probe_duration_seconds: ["Thời gian probe HTTP", "s"],
  service_latency_p95_seconds: ["Độ trễ p95 của demo app", "s"],
  service_error_ratio: ["Tỉ lệ lỗi 5xx", "ratio"],
  service_min_request_rate_rps: ["Lưu lượng tối thiểu để xét tỉ lệ lỗi", "rps"],
  postgres_connections_usage_percent: ["% kết nối PostgreSQL", "%"],
};

function maxOf(nums: (number | null | undefined)[]): number | null {
  const valid = nums.filter((x): x is number => x !== null && x !== undefined && !Number.isNaN(x));
  return valid.length ? Math.max(...valid) : null;
}

function peakFromSet(set: MetricSeriesSet | undefined, filterLabel?: (lbl: string) => boolean): number | null {
  if (!set) return null;
  const vals: (number | null)[] = [];
  for (const s of set.series) {
    if (filterLabel && !filterLabel(s.label)) continue;
    for (const [, v] of s.points) vals.push(v);
  }
  return maxOf(vals);
}

function buildObservedMap(o: Overview | null, s24: OverviewSeries | null): Record<string, { current: number | null; peak24h: number | null }> {
  const hosts = o?.hosts ?? [];
  const latencyNow = s24?.latency_now ?? [];
  const probeNow = latencyNow.filter((x) => x.name.includes("http") || x.name.includes("probe"));
  const appLatNow = latencyNow.filter((x) => !x.name.includes("http") && !x.name.includes("probe"));

  return {
    host_cpu_usage_percent: {
      current: maxOf(hosts.map((h) => h.cpu_percent)),
      peak24h: peakFromSet(s24?.cpu),
    },
    host_memory_usage_percent: {
      current: maxOf(hosts.map((h) => h.memory_percent)),
      peak24h: peakFromSet(s24?.memory),
    },
    filesystem_usage_percent: {
      current: maxOf(hosts.map((h) => h.disk_percent)),
      peak24h: null,
    },
    endpoint_probe_duration_seconds: {
      current: maxOf((probeNow.length ? probeNow : latencyNow).map((x) => x.value_s)),
      peak24h: peakFromSet(s24?.latency, (lbl) => lbl.includes("http") || lbl.includes(":")),
    },
    service_latency_p95_seconds: {
      current: maxOf((appLatNow.length ? appLatNow : latencyNow).map((x) => x.value_s)),
      peak24h: peakFromSet(s24?.latency, (lbl) => !lbl.includes("http") && !lbl.includes(":")),
    },
  };
}

function ThresholdBullet({ unit, threshold, current, peak24h }: {
  unit: string;
  threshold: number | null;
  current: number | null;
  peak24h: number | null;
}) {
  if (threshold == null || (current == null && peak24h == null)) return <span className="muted">—</span>;
  const maxScale = unit === "%" ? 100 : Math.max(threshold * 1.25, current ?? 0, peak24h ?? 0, 0.001);
  const curPct = current != null ? Math.min(100, Math.max(0, (current / maxScale) * 100)) : 0;
  const peakPct = peak24h != null ? Math.min(100, Math.max(0, (peak24h / maxScale) * 100)) : null;
  const thrPct = Math.min(100, Math.max(0, (threshold / maxScale) * 100));
  const refVal = current ?? peak24h ?? 0;
  const barColor = refVal >= threshold ? "var(--sev-critical)" : refVal >= threshold * 0.85 ? "var(--sev-warning)" : "var(--brand-600)";

  return (
    <div className="bullet-cell" title={`Hiện tại: ${current != null ? metricValue(unit, current) : "—"} · Đỉnh 24h: ${peak24h != null ? metricValue(unit, peak24h) : "—"} · Ngưỡng: ${metricValue(unit, threshold)}`}>
      <div className="bullet-meta">
        <span>Hiện: <b>{current != null ? metricValue(unit, current) : "—"}</b></span>
        {peak24h != null && <span className="muted">Đỉnh 24h: {metricValue(unit, peak24h)}</span>}
      </div>
      <div className="bullet-track">
        {current != null && <div className="bullet-fill" style={{ width: `${curPct}%`, backgroundColor: barColor }} />}
        {peakPct != null && <span className="bullet-peak" style={{ left: `${peakPct}%` }} />}
        <span className="bullet-target" style={{ left: `${thrPct}%` }} />
      </div>
    </div>
  );
}

export function ThresholdsPage() {
  useTitle("Ngưỡng");
  const rows = usePolling(() => ep.getThresholds(), [], 60000);
  const overview = usePolling(() => ep.getOverview({}), [], 15000);
  const series24h = usePolling(() => ep.getOverviewSeries("24h", {}), [], 60000);
  const observed = useMemo(() => buildObservedMap(overview.data, series24h.data), [overview.data, series24h.data]);
  const provisional = rows.data?.filter((r) => r.status === "provisional").length ?? 0;
  return (
    <div className="page">
      <div className="toolbar"><div className="breadcrumb"><strong>Ngưỡng</strong></div></div>
      <div className="thresholds-bento">
        <Card title="Ngưỡng cảnh báo hiện hành"
              sub="Đọc từ Prometheus (lab:threshold:*). Thanh Bullet so sánh mức đỉnh hiện tại & 24h với vạch ngưỡng.">
          {rows.error && <ErrorBox>Không đọc được Prometheus nên chưa có ngưỡng để hiển thị.</ErrorBox>}
          {rows.data && rows.data.length === 0 && <Empty>Không có ngưỡng nào.</Empty>}
          {rows.data && rows.data.length > 0 && (
            <>
              {provisional > 0 && (
                <p className="notice warn">{provisional}/{rows.data.length} ngưỡng còn tạm thời (provisional): chưa chốt theo baseline.</p>
              )}
              <div className="table-wrap">
                <table className="table" style={{ marginTop: 10 }}>
                <thead><tr><th>Chỉ số</th><th className="num">Ngưỡng</th><th style={{ width: "34%" }}>So sánh thực tế</th><th>Trạng thái</th><th>Cơ sở</th></tr></thead>
                <tbody>
                  {rows.data.map((r) => {
                    const unit = LABEL[r.name]?.[1] ?? "";
                    const obs = observed[r.name];
                    return (
                      <tr key={r.name}>
                        <td>
                          <div>{LABEL[r.name]?.[0] ?? r.name}</div>
                          <code className="muted">{r.name}</code>
                        </td>
                        <td className="num"><b>{r.value == null ? "—" : metricValue(unit, r.value)}</b></td>
                        <td><ThresholdBullet unit={unit} threshold={r.value} current={obs?.current ?? null} peak24h={obs?.peak24h ?? null} /></td>
                        <td><span className={`badge-sm ${r.status === "baselined" ? "st-closed" : "st-acknowledged"}`}>
                          {r.status === "baselined" ? "Đã chốt" : "Tạm thời"}</span></td>
                        <td className="muted">{r.basis || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </>
          )}
        </Card>
        <FalsePositiveCard />
      </div>
    </div>
  );
}

const RANGES = [
  { value: "7", label: "7 ngày qua" },
  { value: "30", label: "30 ngày qua" },
  { value: "all", label: "Toàn bộ" },
];

const fromFor = (range: string) =>
  range === "all" ? undefined : new Date(Date.now() - Number(range) * 86400000).toISOString();
const rate = (r: number | null) => (r === null ? "—" : pct(r * 100));

function FalsePositiveCard() {
  const [range, setRange] = useState("30");
  const report = usePolling(() => ep.getFalsePositiveReport(fromFor(range)), [range], 60000);
  const r = report.data;
  const sortedAlerts = r
    ? [...r.by_alertname].sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.false_positive - a.false_positive)
    : [];
  return (
    <Card title="Tỉ lệ báo giả" sub="Sự cố đánh dấu báo giả / sự cố thật, theo thời điểm mở. Cảnh báo nhiều báo giả là ứng viên chỉnh ngưỡng hoặc for."
          actions={
            <CustomSelect
              className="range-select"
              aria-label="Khoảng thời gian"
              value={range}
              onChange={setRange}
              options={RANGES}
            />
          }>
      {report.error && <ErrorBox>Không tải được báo cáo: {report.error.message}</ErrorBox>}
      {!r && !report.error && <SkeletonText lines={4} label="Đang tải báo cáo" />}
      {r && (
        <>
          <p style={{ margin: "4px 0 0" }}>
            <b className="big-number">{rate(r.rate)}</b>{" "}
            <span className="muted">({r.false_positive}/{r.total} sự cố thật)</span>
          </p>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Không tính {r.test_excluded} sự cố thử nghiệm do kịch bản lỗi gây ra (phát hiện đúng).{" "}
            {r.test_excluded > 0 && <Link to="/su-co?status=all&test=true">Xem</Link>}
          </p>
          {sortedAlerts.length === 0 ? <Empty>Chưa có sự cố thật trong khoảng này.</Empty> : (
            <div className="table-wrap">
              <table className="table table-gauges" style={{ marginTop: 10 }}>
              <thead><tr><th>Cảnh báo</th><th className="num">Sự cố thật</th><th className="num">Báo giả</th><th style={{ width: "28%" }}>Tỉ lệ</th></tr></thead>
              <tbody>
                {sortedAlerts.map((g) => {
                  const pctVal = g.rate == null ? 0 : Math.min(100, Math.max(0, g.rate * 100));
                  const barColor = pctVal >= 20 ? "var(--sev-critical)" : pctVal >= 10 ? "var(--sev-warning)" : "var(--brand-600)";
                  return (
                    <tr key={g.alertname}>
                      <td><Link to={`/su-co?status=all&alertname=${g.alertname}&test=false`}>{g.alertname}</Link></td>
                      <td className="num">{g.total}</td>
                      <td className="num">{g.false_positive}</td>
                      <td className="gauge-cell">
                        <div className="gauge-wrap">
                          <span className="gauge-val" style={{ color: pctVal >= 20 ? barColor : undefined }}>{rate(g.rate)}</span>
                          <div className="gauge-track">
                            <div className="gauge-bar" style={{ width: `${pctVal}%`, backgroundColor: barColor }} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
