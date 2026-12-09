// Giám sát điểm cuối & Uptime SLA (Blackbox HTTP/TCP): góc nhìn người dùng cuối.
// Dữ liệu tận dụng trực tiếp từ /api/hosts và /api/services/{id}/metrics (probe_success, probe_duration).
import { RefreshCw } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { StatusBadge } from "../components/Badges";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
import { LineChartCard } from "../components/charts";
import { SkeletonChart, SkeletonText } from "../components/Skeleton";
import { dateTime, pct, seconds } from "../format";
import { usePolling } from "../hooks/usePolling";
import { useTitle } from "../hooks/useTitle";
import type { MetricSeries, MetricSeriesSet, ServiceDetail } from "../types";

const RANGES: { value: ep.MetricRange; label: string }[] = [
  { value: "15m", label: "15 phút" },
  { value: "1h", label: "1 giờ" },
  { value: "6h", label: "6 giờ" },
  { value: "24h", label: "24 giờ" },
  { value: "7d", label: "7 ngày" },
];

const BAR_COUNT = 60;
const SLA_TARGET = 99.9;

interface ProbeTarget {
  service: ServiceDetail;
  hostId: number;
  hostName: string;
  endpoint: string;
  protocol: "HTTP" | "TCP";
}

interface ProbeSummary {
  target: ProbeTarget;
  upNow: boolean | null;
  slaPct: number | null;
  failedSamples: number;
  totalSamples: number;
  currentLatencyS: number | null;
  meanLatencyS: number | null;
  maxLatencyS: number | null;
  thresholdS: number | null;
  bars: { startTs: number; endTs: number; state: "up" | "degraded" | "down" | "empty"; ratio: number | null; latencyS: number | null }[];
  durationSeries: MetricSeries | null;
}

function buildBars(
  pts: [number, number | null][],
  durPts: [number, number | null][],
  startIso?: string,
  endIso?: string,
): ProbeSummary["bars"] {
  if (pts.length === 0) return [];
  const minTs = startIso ? new Date(startIso).getTime() / 1000 : pts[0][0];
  const maxTs = endIso ? new Date(endIso).getTime() / 1000 : pts[pts.length - 1][0];
  const span = Math.max(60, maxTs - minTs);
  const bucketSpan = span / BAR_COUNT;
  const durMap = new Map<number, number | null>(durPts.map(([t, v]) => [t, v]));

  const buckets: { vals: number[]; durs: number[]; startTs: number; endTs: number }[] = Array.from(
    { length: BAR_COUNT },
    (_, idx) => ({
      vals: [],
      durs: [],
      startTs: minTs + idx * bucketSpan,
      endTs: minTs + (idx + 1) * bucketSpan,
    }),
  );

  for (const [t, v] of pts) {
    if (v === null) continue;
    const idx = Math.min(BAR_COUNT - 1, Math.max(0, Math.floor((t - minTs) / bucketSpan)));
    buckets[idx].vals.push(v);
    const d = durMap.get(t);
    if (d !== null && d !== undefined) buckets[idx].durs.push(d);
  }

  return buckets.map((b) => {
    if (b.vals.length === 0) {
      return { startTs: b.startTs, endTs: b.endTs, state: "empty", ratio: null, latencyS: null };
    }
    const avg = b.vals.reduce((a, x) => a + x, 0) / b.vals.length;
    const lat = b.durs.length ? b.durs.reduce((a, x) => a + x, 0) / b.durs.length : null;
    const state = avg >= 0.999 ? "up" : avg <= 0.001 ? "down" : "degraded";
    return { startTs: b.startTs, endTs: b.endTs, state, ratio: avg, latencyS: lat };
  });
}

function summarizeProbe(target: ProbeTarget, set: MetricSeriesSet | undefined): ProbeSummary {
  const succ = set?.series.find((s) => s.metric === "probe_success") ?? set?.series.find((s) => s.metric === "up");
  const dur = set?.series.find((s) => s.metric === "probe_duration");

  const succPts = succ?.points ?? [];
  const validSucc = succPts.map(([, v]) => v).filter((v): v is number => v !== null);
  const upSamples = validSucc.filter((v) => v >= 1).length;
  const totalSamples = validSucc.length;
  const failedSamples = totalSamples - upSamples;
  const slaPct = totalSamples > 0 ? (upSamples / totalSamples) * 100 : null;
  const lastSucc = [...succPts].reverse().find(([, v]) => v !== null)?.[1] ?? null;
  const upNow = lastSucc === null ? null : lastSucc >= 1;

  const durPts = dur?.points ?? [];
  const validDur = durPts.map(([, v]) => v).filter((v): v is number => v !== null);
  const currentLatencyS = [...durPts].reverse().find(([, v]) => v !== null)?.[1] ?? null;
  const meanLatencyS = validDur.length ? validDur.reduce((a, b) => a + b, 0) / validDur.length : null;
  const maxLatencyS = validDur.length ? Math.max(...validDur) : null;
  const thresholdS = dur?.threshold ?? null;

  const durationSeries: MetricSeries | null = dur
    ? { ...dur, label: target.endpoint }
    : null;

  return {
    target,
    upNow,
    slaPct,
    failedSamples,
    totalSamples,
    currentLatencyS,
    meanLatencyS,
    maxLatencyS,
    thresholdS,
    bars: buildBars(succPts, durPts, set?.start, set?.end),
    durationSeries,
  };
}

export function UptimePage() {
  useTitle("Điểm cuối & Uptime SLA");
  const [params, setParams] = useSearchParams();
  const range = (params.get("range") ?? "24h") as ep.MetricRange;
  const setRange = (r: string) => {
    const p = new URLSearchParams(params);
    p.set("range", r);
    setParams(p, { replace: true });
  };

  const hosts = usePolling(() => ep.listHostsFull(), [], 60000);
  const targets = useMemo<ProbeTarget[]>(() => {
    const out: ProbeTarget[] = [];
    for (const h of hosts.data ?? []) {
      if (!h.enabled) continue;
      for (const s of h.services) {
        if (!s.enabled || !s.probe_instance) continue;
        const protocol = s.probe_instance.startsWith("http") ? "HTTP" : "TCP";
        out.push({ service: s, hostId: h.id, hostName: h.name, endpoint: s.probe_instance, protocol });
      }
    }
    return out;
  }, [hosts.data]);

  const targetKey = targets.map((t) => t.service.id).join(",");
  const metrics = usePolling(
    async () => {
      if (!hosts.data) return null;
      if (targets.length === 0) return {};
      const entries = await Promise.all(
        targets.map(async (t) => [t.service.id, await ep.getServiceMetrics(t.service.id, range)] as const),
      );
      return Object.fromEntries(entries) as Record<number, MetricSeriesSet>;
    },
    [hosts.data, targetKey, range],
    15000,
  );

  const summaries = useMemo<ProbeSummary[]>(
    () => targets.map((t) => summarizeProbe(t, metrics.data?.[t.service.id])),
    [targets, metrics.data],
  );

  const overall = useMemo(() => {
    const online = summaries.filter((s) => s.upNow === true).length;
    const slas = summaries.map((s) => s.slaPct).filter((v): v is number => v !== null);
    const meanSla = slas.length ? slas.reduce((a, b) => a + b, 0) / slas.length : null;
    const lats = summaries.map((s) => s.currentLatencyS).filter((v): v is number => v !== null);
    const meanLat = lats.length ? lats.reduce((a, b) => a + b, 0) / lats.length : null;
    const degraded = summaries.filter(
      (s) => s.upNow === false || (s.currentLatencyS !== null && s.thresholdS !== null && s.currentLatencyS >= s.thresholdS),
    ).length;
    return { online, total: summaries.length, meanSla, meanLat, degraded };
  }, [summaries]);

  const allDurationSeries = useMemo(
    () => summaries.map((s) => s.durationSeries).filter((s): s is MetricSeries => s !== null),
    [summaries],
  );

  const rangeLabel = RANGES.find((r) => r.value === range)?.label ?? range;

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><strong>Điểm cuối &amp; Uptime SLA</strong></div>
        <div className="spacer" />
        <CustomSelect
          className="range-select"
          aria-label="Khoảng thời gian"
          value={range}
          onChange={setRange}
          options={RANGES}
        />
        <button type="button" className="btn btn-icon-text" onClick={() => { hosts.refresh(); metrics.refresh(); }} aria-label="Làm mới dữ liệu">
          <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
      </div>

      {hosts.error && !hosts.data && <ErrorBox>Không tải được danh sách đầu nối: {hosts.error.message}</ErrorBox>}
      {metrics.error && <ErrorBox>{/prometheus/i.test(metrics.error.message) ? "Không đọc được Prometheus nên chưa có dữ liệu probe." : metrics.error.message}</ErrorBox>}

      {hosts.data && targets.length > 0 && (
        <div className="uptime-kpis" aria-label="Tổng hợp SLA">
          <div className="kpi">
            <div className="label">Đầu nối Online</div>
            <div className="value" style={{ color: overall.online < overall.total && metrics.data ? "var(--sev-critical)" : "var(--status-up)" }}>
              {metrics.data ? `${overall.online}/${overall.total}` : "—"}
            </div>
          </div>
          <div className="kpi" title={`Mục tiêu cam kết SLA ≥ ${SLA_TARGET}%`}>
            <div className="label">SLA khả dụng TB ({rangeLabel})</div>
            <div className="value" style={{ color: overall.meanSla !== null && overall.meanSla < SLA_TARGET ? "var(--sev-warning)" : undefined }}>
              {overall.meanSla !== null ? `${overall.meanSla.toFixed(2).replace(".", ",")} %` : "—"}
            </div>
          </div>
          <div className="kpi">
            <div className="label">Độ trễ đầu cuối TB</div>
            <div className="value">{overall.meanLat !== null ? seconds(overall.meanLat) : "—"}</div>
          </div>
          <div className="kpi">
            <div className="label">Đầu nối lỗi / vượt ngưỡng</div>
            <div className="value" style={{ color: overall.degraded > 0 ? "var(--sev-critical)" : undefined }}>
              {metrics.data ? overall.degraded : "—"}
            </div>
          </div>
        </div>
      )}

      <Card
        title="Trạng thái đầu nối theo thời gian (Blackbox Probe)"
        sub={`Mỗi thanh chia thành ${BAR_COUNT} khoảng đều trong ${rangeLabel} qua — rê chuột vào vạch để xem khung giờ và độ trễ`}
      >
        {!hosts.data && !hosts.error && <SkeletonText lines={6} label="Đang tải danh sách điểm cuối" />}
        {hosts.data && targets.length === 0 && <Empty>Chưa có dịch vụ nào cấu hình probe_instance.</Empty>}
        {hosts.data && targets.length > 0 && (
          <div className="uptime-list">
            {summaries.map((s) => {
              const slaText = s.slaPct !== null ? `${s.slaPct.toFixed(2).replace(".", ",")} %` : "—";
              const slaMet = s.slaPct === null || s.slaPct >= SLA_TARGET;
              return (
                <div className="uptime-item" key={s.target.service.id} aria-label={`Điểm cuối ${s.target.endpoint}`}>
                  <div className="uptime-item-head">
                    <div className="uptime-item-title">
                      <span className="chip chip-mono">{s.target.protocol}</span>
                      <code className="uptime-endpoint">{s.target.endpoint}</code>
                      <StatusBadge up={s.upNow} />
                      <span className="muted" style={{ fontSize: "var(--fs-small)" }}>
                        Dịch vụ <Link to={`/may-dich-vu/dich-vu/${s.target.service.id}`}>{s.target.service.name}</Link>
                        {" · "}Máy <Link to={`/may-dich-vu/${s.target.hostId}`}>{s.target.hostName}</Link>
                      </span>
                    </div>
                    <div className="uptime-item-stats">
                      <span className="muted">Hiện tại: <b>{s.currentLatencyS !== null ? seconds(s.currentLatencyS) : "—"}</b></span>
                      <span className={`badge-sm ${slaMet ? "st-closed" : "st-acknowledged"}`}>SLA {slaText}</span>
                    </div>
                  </div>

                  {!metrics.data && !metrics.error ? (
                    <SkeletonText lines={1} label="Đang tải chuỗi uptime" />
                  ) : (
                    <>
                      <div className="uptime-bars" role="img" aria-label={`Thanh trạng thái ${s.target.endpoint}: SLA ${slaText}`}>
                        {(s.bars.length > 0 ? s.bars : Array.from({ length: BAR_COUNT }, (_, i) => ({
                          startTs: i, endTs: i + 1, state: "empty" as const, ratio: null, latencyS: null,
                        }))).map((b, idx) => {
                          const tip = b.state === "empty"
                            ? "Không có mẫu dữ liệu"
                            : `${dateTime(new Date(b.startTs * 1000).toISOString())} · ${
                                b.state === "up" ? "Online 100%" : b.state === "down" ? "Mất kết nối (0%)" : `Gián đoạn (${pct((b.ratio ?? 0) * 100)})`
                              }${b.latencyS !== null ? ` · Độ trễ ${seconds(b.latencyS)}` : ""}`;
                          return <span key={idx} className={`uptime-bar is-${b.state}`} title={tip} />;
                        })}
                      </div>
                      <div className="uptime-foot">
                        <span>{rangeLabel} trước</span>
                        <span>{s.failedSamples > 0 ? `${s.failedSamples}/${s.totalSamples} mẫu lỗi` : `${s.totalSamples} mẫu kiểm tra sạch`}</span>
                        <span>Hiện tại</span>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {targets.length > 0 && (
        <div className="uptime-bento">
          <Card title="Độ trễ phản hồi đầu cuối" sub="Thời gian phản hồi HTTP 2xx và bắt tay TCP (probe_duration_seconds)">
            {!metrics.data && !metrics.error && <SkeletonChart height={200} label="Đang tải biểu đồ độ trễ" />}
            {metrics.data && allDurationSeries.length === 0 && <Empty>Chưa có dữ liệu độ trễ trong khoảng này.</Empty>}
            {metrics.data && allDurationSeries.length > 0 && (
              <LineChartCard series={allDurationSeries} unit="s" label="Độ trễ phản hồi các điểm cuối" />
            )}
          </Card>

          <Card title="Đối chiếu cam kết SLA" sub={`Mục tiêu vận hành chuẩn ≥ ${String(SLA_TARGET).replace(".", ",")} %`}>
            <div className="table-wrap">
              <table className="table">
              <thead>
                <tr>
                  <th>Đầu nối</th>
                  <th className="num">SLA đạt</th>
                  <th className="num">TB / Đỉnh</th>
                  <th>Đánh giá</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => {
                  const met = s.slaPct !== null && s.slaPct >= SLA_TARGET;
                  return (
                    <tr key={s.target.service.id}>
                      <td>
                        <code>{s.target.endpoint}</code>
                        <div className="muted">{s.target.service.name} ({s.target.hostName})</div>
                      </td>
                      <td className="num">
                        <b>{s.slaPct !== null ? `${s.slaPct.toFixed(2).replace(".", ",")} %` : "—"}</b>
                      </td>
                      <td className="num nowrap">
                        {s.meanLatencyS !== null ? seconds(s.meanLatencyS) : "—"}
                        {" / "}
                        {s.maxLatencyS !== null ? seconds(s.maxLatencyS) : "—"}
                      </td>
                      <td>
                        {s.slaPct === null ? (
                          <span className="muted">—</span>
                        ) : (
                          <span className={`badge-sm ${met ? "st-closed" : "st-open"}`}>
                            {met ? "Đạt SLA" : "Dưới ngưỡng"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
