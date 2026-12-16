// Giám sát trực tiếp một lần chạy kịch bản lỗi (GĐ3 nâng cấp): pha + đếm ngược, ảnh hưởng so với baseline T0 − 5 phút
// (impact score, chỉ số, sparkline, đếm vai trò), biểu đồ chỉ số của máy đích có mốc lần chạy, luồng sự kiện, sơ đồ lab.
// Dữ liệu: /runs/{id} (trang cha), /runs/{id}/impact, /runs/{id}/timeline, metrics sẵn có của máy/dịch vụ, /api/overview,
// /api/alerts. Mọi biểu thức PromQL nằm ở backend.
import { ArrowDown, Gauge } from "lucide-react";
import { Fragment, memo, useEffect, useMemo, useRef, useState } from "react";
import * as ep from "../../api/endpoints";
import { Card, Empty, ErrorBox } from "../../components/Card";
import { LineChartCard, type ChartMarks } from "../../components/charts";
import { EChart, token, type EChartsOption } from "../../components/EChart";
import { KpiTile, type Tone } from "../../components/KpiTile";
import { SkeletonChart, SkeletonText } from "../../components/Skeleton";
import { mmss } from "../../components/StepTimeline";
import { Help } from "../../components/Term";
import { dateTime, ROLE_LABEL, RUN_STATUS_LABEL, STOP_REASON_LABEL } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import { useTheme } from "../../hooks/useTheme";
import type {
  AlertEpisode, EventSeverity, FaultImpact, FaultRunDetail, FaultTimeline, HostDetail, ImpactMetric, ImpactTarget, MetricSeries, Overview,
} from "../../types";

const ACTIVE = new Set(["pending", "running", "recovering"]);
const ts = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() / 1000 : null);

/** Đồng hồ cục bộ, nhảy mỗi giây khi `on` (đếm ngược). */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

// ------------------------------------------------------------------ pha + đếm ngược
const PHASES = [
  { key: "pending", label: "Chuẩn bị" },
  { key: "running", label: "Gây lỗi" },
  { key: "recovering", label: "Khôi phục" },
  { key: "done", label: "Kết thúc" },
];

export function PhaseStepper({ r }: { r: FaultRunDetail }) {
  const active = ACTIVE.has(r.status);
  const now = useNow(active);
  const at = r.status === "pending" ? 0 : r.status === "running" ? 1 : r.status === "recovering" ? 2 : 3;
  const total = r.max_total_s ?? r.hold_s;
  const base = ts(r.mode === "explore" ? r.requested_at : r.injected_at ?? r.requested_at) ?? 0;
  const elapsed = Math.max(0, Math.min(total, now / 1000 - base));
  const steps = r.steps ?? [];
  return (
    <div className="run-phase">
      <ol className="stepper" aria-label="Các pha của lần chạy">
        {PHASES.map((p, i) => {
          const state = i < at ? "done" : i === at ? "current" : "todo";
          const label = i === 3 && !active ? RUN_STATUS_LABEL[r.status] ?? r.status : p.label;
          return (
            <li key={p.key} className={`stepper-item ${state}${i === 3 && r.status === "failed" ? " failed" : ""}`}
                aria-current={state === "current" ? "step" : undefined}>
              <span className="stepper-dot" aria-hidden="true">{i + 1}</span>{label}
            </li>
          );
        })}
      </ol>
      {active && (
        <div className="countdown">
          <div className="countdown-head">
            <span>Đã chạy {mmss(elapsed)}</span>
            <span className="muted">còn tối đa {mmss(total - elapsed)}</span>
          </div>
          <div className="countdown-track" role="progressbar" aria-label="Thời gian lần chạy" aria-valuemin={0}
               aria-valuemax={total} aria-valuenow={Math.round(elapsed)} aria-valuetext={`đã chạy ${mmss(elapsed)} trên tối đa ${mmss(total)}`}>
            <span className="countdown-fill" style={{ width: `${(elapsed / Math.max(total, 1)) * 100}%` }} />
          </div>
        </div>
      )}
      {steps.length > 1 && (
        <ul className="step-states" aria-label="Trạng thái từng bước">
          {steps.map((s) => (
            <li key={s.idx}><span className={`badge-sm stp-${s.status}`}>{s.idx + 1}</span> {s.scenario === "service-stop" ? `dừng ${s.params.service}` : s.scenario} · {s.host}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ ảnh hưởng
const LEVEL_TONE: Record<string, Tone> = { low: "mint", medium: "peach", high: "pink" };
export const LEVEL_LABEL: Record<string, string> = { low: "thấp", medium: "vừa", high: "cao" };
const SCORE_LABEL = "Ảnh hưởng người dùng";

// Câu đầy đủ ở services/fault_impact.py (UNAVAILABLE); prometheus_error đã có dòng riêng theo metrics_available
const UNAVAILABLE: Record<string, string> = {
  no_data: "Không có số liệu: Prometheus không có dữ liệu của khoảng thời gian này.",
  expired: "Không có số liệu: không chụp được trong 15 ngày Prometheus còn giữ dữ liệu.",
  not_injected: "Không có số liệu: lần chạy chưa gây lỗi.",
};

export const gapNote = (i: FaultImpact): string | null =>
  (i.gap_s ? `Số liệu bị gián đoạn, điểm có thể thấp hơn thực tế (khoảng trống dài nhất ${Math.round(i.gap_s)} s).` : null);

export const baselineNote = (i: FaultImpact): string | null =>
  (i.baseline_affected_by ? `Baseline bị ảnh hưởng bởi lần chạy #${i.baseline_affected_by}, % thay đổi có thể sai.` : null);
const baselineSpan = (s: number) => (s >= 60 ? `${(s / 60).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} phút` : `${s} giây`);

export function impactValue(m: Pick<ImpactMetric, "unit" | "key">, v: number | null): string {
  if (v === null) return "—";
  if (m.unit === "ratio") return `${(v * 100).toFixed(m.key === "probe_success" ? 0 : 1)}%`;
  if (m.unit === "s") return v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`;
  if (m.unit === "rps") return `${v.toFixed(1)} req/s`;
  return v.toFixed(2);
}

function changeText(m: ImpactMetric): { text: string; tone: "bad" | "good" | "flat" } {
  if (m.change_pct === null) {
    if (m.baseline === 0 && m.current !== null && m.current > 0) return { text: "từ 0", tone: m.bad === "up" ? "bad" : "good" };
    return { text: "—", tone: "flat" };
  }
  const worse = m.bad === "up" ? m.change_pct > 1 : m.change_pct < -1;
  const better = m.bad === "up" ? m.change_pct < -1 : m.change_pct > 1;
  return { text: `${m.change_pct > 0 ? "+" : ""}${m.change_pct.toFixed(1)}%`, tone: worse ? "bad" : better ? "good" : "flat" };
}

function targetValue(t: ImpactTarget, v: number | null): string {
  if (v === null) return "—";
  if (t.unit === "up") return v >= 1 ? "đang chạy" : "đã dừng";
  if (t.unit === "s") return v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`;
  return `${(t.unit === "ratio" ? v * 100 : v).toFixed(1)}%`;
}

function targetState(t: ImpactTarget): { text: string; cls: string } {
  if (t.current === null) return { text: "chưa có số liệu", cls: "sev-info" };
  if (t.breached) return { text: t.unit === "up" ? "dịch vụ dừng" : "vượt ngưỡng", cls: "sev-critical" };
  if (t.worst_breached) return { text: t.unit === "up" ? "đã dừng, nay chạy lại" : "đã vượt ngưỡng, nay hết", cls: "sev-warning" };
  return { text: t.unit === "up" ? "chưa dừng" : "dưới ngưỡng", cls: "sev-info" };
}

/** Lỗi đang tác động thế nào lên chính đối tượng bị gây lỗi: kịch bản CPU không làm người dùng thấy gì nhưng CPU vẫn 100%. */
function TargetTile({ targets }: { targets: ImpactTarget[] }) {
  return (
    <div className="impact-tile target-tile" role="group" aria-label="Tải trên đối tượng bị gây lỗi">
      <div className="impact-title">Tải trên đối tượng bị gây lỗi</div>
      {targets.map((t) => {
        const st = targetState(t);
        const value = targetValue(t, t.current);
        return (
          <div key={t.key} className="target-row" role="group" aria-label={`${t.title}: ${value}, ${st.text}`}>
            <div className="target-name">{t.title} <span className={`badge-sm ${st.cls}`}>{st.text}</span></div>
            <div className="impact-value">{value}</div>
            <div className="muted impact-base">
              trước: {targetValue(t, t.baseline)}
              {t.unit !== "up" && <> · tệ nhất: {targetValue(t, t.worst)}</>}
              {t.threshold !== null && <> · ngưỡng: {targetValue(t, t.threshold)}</>}
            </div>
            {t.spark.length > 0 && <Sparkline points={t.spark} bad={!!t.worst_breached} label={`Diễn biến ${t.title}`} />}
          </div>
        );
      })}
    </div>
  );
}

const Sparkline = memo(function Sparkline({ points, bad, label }: { points: [number, number][]; bad: boolean; label: string }) {
  const { theme } = useTheme();
  const option = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 0, right: 0, top: 2, bottom: 2 },
    xAxis: { type: "time", show: false },
    yAxis: { type: "value", show: false, scale: true },
    series: [{ type: "line", showSymbol: false, smooth: 0.3, data: points.map(([t, v]) => [t * 1000, v]),
               lineStyle: { width: 1.5 }, color: bad ? token("--st-open-fg", "#b42828") : token("--kpi-blue-fg", "#2d6cd2"),
               areaStyle: { opacity: 0.08 } }],
  }), [points, bad, theme]);  // theme: token() đọc màu từ CSS nên phải tính lại khi đổi Sáng/Tối
  return <EChart className="sparkline" option={option} label={label} />;
});

export const ImpactPanel = memo(function ImpactPanel({ impact, loading, error = null }: {
  impact: FaultImpact | null; loading: boolean; error?: Error | null;
}) {
  if (!impact) {
    if (error) return <Card title="Ảnh hưởng"><ErrorBox>Không tải được số liệu ảnh hưởng: {error.message}</ErrorBox></Card>;
    return <Card title="Ảnh hưởng"><KpiTile icon={Gauge} label={SCORE_LABEL} value="—" tone="blue" loading={loading} /></Card>;
  }
  const score = impact.score;
  const targets = impact.targets ?? [];
  const floor = impact.floor_reasons ?? [];
  return (
    <Card title="Ảnh hưởng" sub={impact.t0 ? `So với trung bình ${baselineSpan(impact.baseline_s)} trước lúc gây lỗi` : "Chưa gây lỗi: chưa có số liệu"}>
      <div className="impact-top">
        <div>
          <KpiTile icon={Gauge} label={SCORE_LABEL} help="impact" tone={impact.level ? LEVEL_TONE[impact.level] : "blue"}
                   value={score === null ? "—" : Math.round(score)}
                   note={impact.level ? ` /100 · ${LEVEL_LABEL[impact.level]}` : undefined} />
          {floor.length > 0 && <p className="hint impact-floor">Mức cao vì {floor.join("; ")}. <Help term="floor" /></p>}
        </div>
        {targets.length > 0 && <TargetTile targets={targets} />}
      </div>
      <p className="impact-sub">Cảnh báo theo vai trò <Help term="roles" /></p>
      <ul className="role-counts" aria-label="Cảnh báo theo vai trò">
        {(["root", "expected", "extra", "unrelated"] as const).map((k) => (
          <li key={k} className={`role-count role-${k}`} aria-label={`${ROLE_LABEL[k]}: ${impact.roles[k] ?? 0}`}>
            <b>{impact.roles[k] ?? 0}</b><span>{ROLE_LABEL[k]}</span>
          </li>
        ))}
      </ul>
      {!impact.metrics_available && <p className="notice warn">Không đọc được Prometheus: chưa tính được chỉ số ảnh hưởng.</p>}
      {impact.unavailable && UNAVAILABLE[impact.unavailable] && <p className="notice info">{UNAVAILABLE[impact.unavailable]}</p>}
      {gapNote(impact) && <p className="notice warn">{gapNote(impact)}</p>}
      {impact.metrics.length > 0 && baselineNote(impact) && <p className="notice warn">{baselineNote(impact)}</p>}
      {impact.missing.length > 0 && <p className="muted hint">Thiếu dữ liệu: {impact.missing.join(", ")} (phần điểm tương ứng tính 0).</p>}
      {impact.metrics.length > 0 && (
        <div className="impact-grid">
          {impact.metrics.map((m) => {
            const c = changeText(m);
            return (
              <div key={m.key} className="impact-tile" role="group" aria-label={`${m.title}: ${impactValue(m, m.current)}, thay đổi ${c.text}`}>
                <div className="impact-title">{m.title}{m.key === "latency_p95" && <> <Help term="latency_p95" /></>}</div>
                <div className="impact-value">{impactValue(m, m.current)} <span className={`impact-change ${c.tone}`}>{c.text}</span></div>
                <div className="muted impact-base">trước: {impactValue(m, m.baseline)} · tệ nhất: {impactValue(m, m.worst)}</div>
                <Sparkline points={m.spark} bad={c.tone === "bad"} label={`Diễn biến ${m.title}`} />
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
});

// ------------------------------------------------------------------ biểu đồ chỉ số liên quan, có mốc lần chạy
interface ChartSpec {
  key: string;
  title: string;
  unit: string;
  kind: "host" | "service";
  id: number;
  metrics?: string;
  pick: (s: MetricSeries) => boolean;
  stepIdx: number[];
}

function chartSpecs(r: FaultRunDetail, hosts: HostDetail[]): ChartSpec[] {
  const out = new Map<string, ChartSpec>();
  const svc = (name: string) => hosts.flatMap((h) => h.services).find((s) => s.name === name || s.prom_labels.service === name);
  for (const s of r.steps ?? []) {
    let spec: Omit<ChartSpec, "stepIdx"> | null = null;
    const host = hosts.find((h) => h.name === s.host);
    if ((s.scenario === "cpu" || s.scenario === "memory" || s.scenario === "disk") && host) {
      const title = { cpu: "CPU", memory: "RAM", disk: "Đĩa /mnt/labdisk" }[s.scenario];
      spec = { key: `${s.scenario}-${s.host}`, title: `${title} ${s.host}`, unit: "%", kind: "host", id: host.id, metrics: s.scenario,
               pick: (x) => s.scenario !== "disk" || x.label.includes("/mnt/labdisk") };
    } else if (s.scenario === "latency" || s.scenario === "errors") {
      const app = svc("demo-app");
      if (app) {
        const metric = s.scenario === "latency" ? "latency_p95" : "error_ratio";
        spec = { key: `${metric}-demo-app`, title: s.scenario === "latency" ? "Latency p95 demo-app" : "Tỷ lệ lỗi 5xx demo-app",
                 unit: s.scenario === "latency" ? "s" : "ratio", kind: "service", id: app.id, pick: (x) => x.metric === metric };
      }
    } else if (s.scenario === "service-stop") {
      const target = svc(String(s.params.service));
      if (target) {
        // `up` của nginx/postgresql là exporter, vẫn 1 khi dịch vụ dừng: chỉ vẽ probe
        spec = { key: `up-${target.name}`, title: `${target.name}: probe`, unit: "0/1", kind: "service", id: target.id,
                 pick: (x) => x.metric === "probe_success" };
      }
    }
    if (!spec) continue;
    const prev = out.get(spec.key);
    out.set(spec.key, { ...spec, stepIdx: [...(prev?.stepIdx ?? []), s.idx] });
  }
  return [...out.values()];
}

function marksFor(r: FaultRunDetail, stepIdx: number[], end: number): ChartMarks {
  const steps = (r.steps ?? []).filter((s) => stepIdx.includes(s.idx));
  const multi = (r.steps ?? []).length > 1;
  const lines: ChartMarks["lines"] = [];
  const areas: ChartMarks["areas"] = [];
  for (const s of steps) {
    const inj = ts(s.injected_at);
    const rec = ts(s.recovered_at);
    if (inj !== null) {
      lines.push({ t: inj, label: multi ? `B${s.idx + 1} gây lỗi` : "gây lỗi", tone: "fault" });
      areas.push({ from: inj, to: rec ?? end, label: "" });
    }
    if (rec !== null) lines.push({ t: rec, label: "gỡ", tone: "recover" });
  }
  for (const a of r.alerts) {
    if (a.role !== "root" || (a.step_idx !== undefined && a.step_idx !== null && !stepIdx.includes(a.step_idx))) continue;
    const t = ts(a.received_at);
    if (t !== null) lines.push({ t, label: a.alertname, tone: "alert" });
  }
  return { lines, areas };
}

const RunChart = memo(function RunChart({ spec, start, end, marks, live }: {
  spec: ChartSpec; start: string; end: string; marks: ChartMarks; live: boolean;
}) {
  const data = usePolling(
    () => (spec.kind === "host" ? ep.getHostMetricsWindow(spec.id, start, end, spec.metrics) : ep.getServiceMetricsWindow(spec.id, start, end)),
    [spec.kind, spec.id, spec.metrics, live ? "" : start, live ? "" : end], live ? 15000 : 3_600_000);
  const series = useMemo(() => (data.data?.series ?? []).filter(spec.pick), [data.data, spec]);
  return (
    <div className="run-chart">
      <h3>{spec.title}</h3>
      {data.error && !data.data ? <ErrorBox>Không tải được số liệu: {data.error.message}</ErrorBox>
        : !data.data ? <SkeletonChart label={`Đang tải biểu đồ ${spec.title}`} />
        : series.length === 0 ? <Empty>Chưa có số liệu.</Empty>
        : <LineChartCard series={series} unit={spec.unit === "ratio" ? "" : spec.unit} label={`Biểu đồ ${spec.title} quanh lần chạy`} marks={marks} />}
    </div>
  );
});

export const RunCharts = memo(function RunCharts({ r, impact }: { r: FaultRunDetail; impact: FaultImpact | null }) {
  const hostList = usePolling(() => ep.listHostsFull(), [], 600_000);
  const hosts = hostList.data;
  const live = ACTIVE.has(r.status);
  const t0 = ts(r.injected_at);
  const specs = useMemo(() => (hosts ? chartSpecs(r, hosts) : []), [r, hosts]);
  // Khoảng: từ T0 − 5 phút tới (hết lần chạy + 3 phút) hoặc bây giờ; khi đang chạy, mỗi lần tải lại lấy tới "bây giờ"
  const start = impact?.start ?? (t0 === null ? "" : new Date((t0 - 300) * 1000).toISOString());
  const end = impact?.end ?? new Date().toISOString();
  const endTs = Math.round(ts(end) ?? Date.now() / 1000);
  const marks = useMemo(() => Object.fromEntries(specs.map((s) => [s.key, marksFor(r, s.stepIdx, endTs)])),
    [specs, r, endTs]);
  if (t0 === null) return null;
  return (
    <Card title="Chỉ số của đối tượng bị gây lỗi" sub="Đỏ: khoảng gây lỗi; đường dọc: gây lỗi, nhận cảnh báo gốc, gỡ lỗi">
      {hostList.error && !hosts ? <ErrorBox>Không tải được danh sách máy: {hostList.error.message}</ErrorBox>
        : !hosts ? <SkeletonChart label="Đang tải biểu đồ" /> : specs.length === 0 ? <Empty>Không có biểu đồ phù hợp.</Empty> : (
        <div className="run-charts">
          {specs.map((s) => <RunChart key={s.key} spec={s} start={start} end={end} live={live} marks={marks[s.key]} />)}
        </div>
      )}
    </Card>
  );
});

// ------------------------------------------------------------------ luồng sự kiện
const SEV_LABEL: Record<EventSeverity, string> = { critical: "Nghiêm trọng", warning: "Cảnh báo", info: "Thông tin" };

export const EventStream = memo(function EventStream({ timeline, error = null }: { timeline: FaultTimeline | null; error?: Error | null }) {
  const [shown, setShown] = useState<Record<EventSeverity, boolean>>({ critical: true, warning: true, info: true });
  const [follow, setFollow] = useState(true);
  const box = useRef<HTMLOListElement>(null);
  const events = (timeline?.events ?? []).filter((e) => shown[e.severity]);
  const lastId = events.at(-1)?.id;

  useEffect(() => {  // sự kiện mới: tự cuộn xuống cuối nếu người dùng chưa cuộn lên
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastId, follow, events.length]);

  function onScroll() {
    const el = box.current;
    if (!el) return;
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
  }
  function toLatest() {
    setFollow(true);
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }

  return (
    <Card title="Luồng sự kiện" actions={
      <div className="chips sev-filter" role="group" aria-label="Lọc theo mức độ">
        {(Object.keys(SEV_LABEL) as EventSeverity[]).map((s) => (
          <button key={s} type="button" className={`chip-btn sev-${s}`} aria-pressed={shown[s]}
                  onClick={() => setShown((x) => ({ ...x, [s]: !x[s] }))}>{SEV_LABEL[s]}</button>
        ))}
      </div>
    }>
      {timeline && !timeline.prometheus_available && <p className="muted hint">Không đọc được Prometheus: chưa thấy cảnh báo pending.</p>}
      {(timeline?.pending.length ?? 0) > 0 && (
        <ul className="pending-list" aria-label="Cảnh báo đang pending">
          {timeline!.pending.map((p) => (
            <li key={`${p.alertname}-${p.instance}`}><span className="badge-sm st-acknowledged">pending</span> {p.alertname} <span className="muted">({p.instance})</span></li>
          ))}
        </ul>
      )}
      <div className="event-wrap">
        {!timeline && (error ? <ErrorBox>Không tải được luồng sự kiện: {error.message}</ErrorBox> : <SkeletonText lines={5} label="Đang tải luồng sự kiện" />)}
        {/* tabIndex: khung cuộn phải cuộn được bằng phím mũi tên */}
        <ol ref={box} className="event-list" aria-label="Sự kiện của lần chạy" aria-live="polite" tabIndex={0} hidden={!timeline} onScroll={onScroll}>
          {events.length === 0 ? <li className="muted">Không có sự kiện nào khớp bộ lọc.</li>
            : events.map((e) => (
              <li key={e.id} className={`event sev-${e.severity}`}>
                <time dateTime={e.at} title={dateTime(e.at)}>{new Date(e.at).toLocaleTimeString("vi-VN", { hour12: false })}</time>
                <div><b>{e.title}</b>{e.detail && <div className="muted">{STOP_REASON_LABEL[e.detail] ?? e.detail}</div>}</div>
              </li>
            ))}
        </ol>
        {!follow && (
          <button type="button" className="btn btn-sm event-latest" onClick={toLatest}>
            <ArrowDown size={14} aria-hidden="true" />Về mới nhất
          </button>
        )}
      </div>
    </Card>
  );
});

// ------------------------------------------------------------------ sơ đồ lab
interface LabNode { id: string; label: string; kind: "host" | "service"; host: string; x: number; y: number }
const NODES: LabNode[] = [
  { id: "monitor", label: "monitor", kind: "host", host: "monitor", x: 0, y: 100 },
  { id: "web", label: "web", kind: "host", host: "web", x: 220, y: 30 },
  { id: "nginx", label: "nginx", kind: "service", host: "web", x: 380, y: 0 },
  { id: "demo-app", label: "demo-app", kind: "service", host: "web", x: 380, y: 80 },
  { id: "db", label: "db", kind: "host", host: "db", x: 220, y: 190 },
  { id: "postgresql", label: "postgresql", kind: "service", host: "db", x: 380, y: 190 },
];
const EDGES: [string, string, string][] = [
  ["monitor", "web", "scrape + probe"], ["monitor", "db", "scrape + probe"], ["web", "nginx", "chạy trên"],
  ["web", "demo-app", "chạy trên"], ["db", "postgresql", "chạy trên"], ["nginx", "demo-app", "proxy"],
  ["demo-app", "postgresql", "truy vấn"],
];
type NodeState = "ok" | "warning" | "critical" | "unknown";
const STATE_LABEL: Record<NodeState, string> = { ok: "bình thường", warning: "có cảnh báo", critical: "nghiêm trọng", unknown: "chưa rõ" };

function nodeAlerts(n: LabNode, alerts: AlertEpisode[]): AlertEpisode[] {
  return alerts.filter((a) => (n.kind === "service" ? a.service === n.id : a.host === n.id && (!a.service || !NODES.some((x) => x.id === a.service))));
}

/** Màu node và lý do của nó. Ưu tiên cảnh báo đang firing (mọi nguồn, không chỉ của lần chạy), sau đó tới up/probe. */
function nodeState(n: LabNode, alerts: AlertEpisode[], overview: Overview | null): { state: NodeState; why: string | null } {
  const mine = nodeAlerts(n, alerts);
  if (mine.some((a) => a.severity === "critical")) return { state: "critical", why: null };
  if (mine.length) return { state: "warning", why: null };
  if (!overview) return { state: "unknown", why: null };
  if (n.kind === "host") {
    const h = overview.hosts.find((x) => x.name === n.id);
    if (h?.up === false) return { state: "critical", why: "máy không trả số liệu (up = 0)" };
    return { state: h ? "ok" : "unknown", why: null };
  }
  const s = overview.hosts.flatMap((h) => h.services).find((x) => x.name === n.id);
  if (s?.probe_ok === false) return { state: "critical", why: "probe đang lỗi" };
  if (s?.up === false) return { state: "critical", why: "dịch vụ không trả số liệu (up = 0)" };
  return { state: s ? "ok" : "unknown", why: null };
}

/** Cảnh báo này có phải của lần chạy đang xem không; sơ đồ tô màu theo trạng thái HIỆN TẠI của lab nên phải nói rõ. */
function alertOrigin(r: FaultRunDetail, a: AlertEpisode): { mine: boolean; text: string } {
  if (r.alerts.some((x) => x.alert_episode_id === a.id)) return { mine: true, text: "thuộc lần chạy này" };
  const t0 = ts(r.injected_at ?? r.requested_at) ?? 0;
  return { mine: false, text: (ts(a.starts_at) ?? 0) < t0 ? "có từ trước lần chạy" : "ngoài lần chạy này" };
}
const alertLine = (r: FaultRunDetail, a: AlertEpisode) => `${a.alertname} (${a.instance}), từ ${dateTime(a.starts_at)}, ${alertOrigin(r, a).text}`;

const STATE_COLOR: Record<NodeState, [string, string]> = {
  ok: ["--st-closed-fg", "#1f7a44"], warning: ["--st-ack-fg", "#9a5a0c"], critical: ["--st-open-fg", "#b42828"],
  unknown: ["--chip-off-fg", "#5b6570"],
};

export const LabMap = memo(function LabMap({ r, impact }: { r: FaultRunDetail; impact: FaultImpact | null }) {
  const live = ACTIVE.has(r.status);
  const firingPoll = usePolling(() => ep.getFiringAlerts(), [], live ? 5000 : 60000);
  const firing = firingPoll.data;
  const alerts = useMemo(() => firing?.items ?? [], [firing]);
  const overviewPoll = usePolling(() => ep.getOverview({}), [], live ? 15000 : 60000);
  const overview = overviewPoll.data;
  const loadError = (!firing && firingPoll.error) || (!overview && overviewPoll.error) || null;
  const [selected, setSelected] = useState<string | null>(null);
  const targets = useMemo(() => new Set((r.steps ?? []).flatMap((s) => (s.scenario === "service-stop" ? [s.host, String(s.params.service)] : [s.host]))),
    [r.steps]);
  const { theme } = useTheme();
  const info = useMemo(() => Object.fromEntries(NODES.map((n) => {
    const { state, why } = nodeState(n, alerts, overview);
    return [n.id, { state, lines: [...nodeAlerts(n, alerts).map((a) => alertLine(r, a)), ...(why ? [why] : [])] }];
  })) as Record<string, { state: NodeState; lines: string[] }>, [alerts, overview, r]);
  // Cảnh báo làm node đổi màu nhưng không do lần chạy này gây ra
  const foreign = NODES.flatMap((n) => nodeAlerts(n, alerts).filter((a) => !alertOrigin(r, a).mine).map((a) => ({ node: n.label, a })));

  const option = useMemo<EChartsOption>(() => {
    const brand = token("--brand-700", "#4338ca");
    const text = token("--text", "#1f2933");
    const line = token("--map-edge", "#64748b");
    return {
      animation: false,
      tooltip: {
        renderMode: "richText",  // chữ thuần: tên cảnh báo/instance tới từ webhook, không chèn vào HTML
        confine: true, backgroundColor: token("--bg-surface", "#ffffff"), borderColor: token("--line-strong", "#d1d5db"),
        textStyle: { color: text, fontSize: 12 },
        formatter: (p: { dataType?: string; name?: string; data?: { value?: string } }) => {
          if (p.dataType === "edge") return p.data?.value ?? "";
          const x = info[p.name ?? ""];
          return x ? [`${p.name}: ${STATE_LABEL[x.state]}`, ...x.lines].join("\n") : "";
        },
      },
      series: [{
        // Chừa lề cho nhãn bên phải; không đặt bottom/height để ECharts giữ đúng tỉ lệ (đặt cả hai thì node bị kéo méo)
        type: "graph", layout: "none", roam: false, left: 40, right: 90, top: "middle", symbolSize: 46, edgeSymbol: ["none", "arrow"], edgeSymbolSize: 7,
        label: { show: true, color: text, fontSize: 11, position: "bottom" },
        lineStyle: { color: line, width: 2, opacity: 1, curveness: 0.1 },
        data: NODES.map((n) => {
          const [name, fallback] = STATE_COLOR[info[n.id].state];
          const target = targets.has(n.id);
          return {
            name: n.id, x: n.x, y: n.y, symbol: n.kind === "host" ? "roundRect" : "circle", symbolSize: n.kind === "host" ? 46 : 38,
            label: { position: n.kind === "host" ? "bottom" : "right" },  // cột dịch vụ có mũi tên dọc: nhãn bên phải để không bị đè
            itemStyle: { color: token(name, fallback), borderColor: target ? text : "transparent", borderWidth: target ? 4 : 0,
                         shadowBlur: selected === n.id ? 12 : 0, shadowColor: brand },
          };
        }),
        links: EDGES.map(([source, target, value]) => ({ source, target, value })),
      }],
    };
  }, [info, targets, selected, theme]);

  const sel = NODES.find((n) => n.id === selected) ?? null;
  return (
    <Card title="Sơ đồ lab" sub="Màu theo cảnh báo đang firing lúc này, từ mọi nguồn; viền đậm: đối tượng bị gây lỗi. Bấm node để xem chi tiết.">
      {loadError && <ErrorBox>Không tải được đủ trạng thái của lab nên màu node có thể thiếu: {loadError.message}</ErrorBox>}
      <EChart className="lab-map" option={option} label="Sơ đồ lab: monitor, web (nginx, demo-app), db (postgresql)" onItemClick={(n) => NODES.some((x) => x.id === n) && setSelected(n)} />
      {foreign.length > 0 && (
        <div className="notice warn" role="note" aria-label="Cảnh báo không do lần chạy này">
          Có cảnh báo đang firing không do lần chạy này gây ra:
          <ul className="pf-list">
            {foreign.map(({ node, a }) => <li key={`${node}-${a.id}`}><b>{node}</b>: {alertLine(r, a)}</li>)}
          </ul>
        </div>
      )}
      <ul className="lab-nodes" aria-label="Các node của lab">
        {NODES.map((n) => (
          <li key={n.id}>
            <button type="button" className={`lab-node st-${info[n.id].state}`} aria-pressed={selected === n.id}
                    title={info[n.id].lines.join("\n") || undefined}
                    onClick={() => setSelected(selected === n.id ? null : n.id)}>
              {n.label}{targets.has(n.id) ? " ◆" : ""}<span className="sr-only">: {STATE_LABEL[info[n.id].state]}{targets.has(n.id) ? ", bị gây lỗi" : ""}</span>
            </button>
          </li>
        ))}
      </ul>
      {sel && <NodePanel r={r} node={sel} alerts={nodeAlerts(sel, alerts)} overview={overview} impact={impact} state={info[sel.id].state} />}
    </Card>
  );
});

function NodePanel({ r, node, alerts, overview, impact, state }: {
  r: FaultRunDetail; node: LabNode; alerts: AlertEpisode[]; overview: Overview | null; impact: FaultImpact | null; state: NodeState;
}) {
  const host = overview?.hosts.find((h) => h.name === node.host);
  const svc = host?.services.find((s) => s.name === node.id);
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toFixed(1)}%`);
  const probes = (impact?.probes ?? []).filter((p) => (node.id === "db" || node.id === "postgresql" ? p.instance.startsWith("db")
    : node.id === "nginx" || node.id === "web" ? p.instance.includes("web") : node.id === "demo-app" ? p.instance.includes("health") : false));
  return (
    <div className="node-panel" role="region" aria-label={`Chi tiết node ${node.label}`}>
      <b>{node.label}</b> <span className="muted">· {STATE_LABEL[state]}</span>
      <dl className="kv">
        {node.kind === "host" ? (
          <><dt>CPU</dt><dd>{pct(host?.cpu_percent)}</dd><dt>RAM</dt><dd>{pct(host?.memory_percent)}</dd>
            <dt>Đĩa</dt><dd>{pct(host?.disk_percent)}</dd></>
        ) : (
          <><dt>Scrape số liệu</dt><dd>{svc?.up === null || svc?.up === undefined ? "—" : svc.up ? "được (up = 1)" : "lỗi (up = 0)"}</dd></>
        )}
        {probes.map((p) => (
          <Fragment key={p.instance}><dt>probe {p.instance}</dt><dd>{p.value === null ? "—" : p.value >= 1 ? "đạt" : "lỗi"}</dd></Fragment>
        ))}
      </dl>
      {alerts.length === 0 ? <p className="muted">Không có cảnh báo đang firing.</p> : (
        <ul className="alert-list">
          {alerts.map((a) => <li key={a.id}><span className={`badge-sm sev-${a.severity}`}>{a.severity}</span> {a.alertname} <span className="muted">({a.instance}), từ {dateTime(a.starts_at)}, {alertOrigin(r, a).text}</span></li>)}
        </ul>
      )}
    </div>
  );
}
