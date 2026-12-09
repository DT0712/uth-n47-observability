import { Download, RefreshCw, RotateCcw, Square } from "lucide-react";
import { Fragment, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../api/client";
import * as ep from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { Card, Empty, ErrorBox } from "../components/Card";
import { StatusBadge } from "../components/Badges";
import { DetectionBarCard, LineChartCard } from "../components/charts";
import { useToast } from "../components/Toast";
import { SkeletonTable, SkeletonText } from "../components/Skeleton";
import { LoadFailed, StatusPanel } from "../components/StatusPanel";
import { Pagination } from "../components/Pagination";
import { CustomSelect } from "../components/CustomSelect";
import { ago, dateTime, num1, pct, ROLE_LABEL, RUN_STATUS_LABEL, STOP_REASON_LABEL } from "../format";
import { usePolling } from "../hooks/usePolling";
import type { FaultRun, FaultRunDetail, FaultScenario } from "../types";
import { METRICS, type MetricKey } from "./overview/MainChart";
import { useTitle } from "../hooks/useTitle";

interface RunPreset {
  scenario: string;
  host: string;
  params: Record<string, string | number>;
  hold_s: number;
}

const ACTIVE = new Set(["pending", "running", "recovering"]);
const PAGE_SIZE = 20;

function paramText(params: Record<string, string | number>): string {
  const entries = Object.entries(params);
  return entries.length ? entries.map(([k, v]) => `${k}=${v}`).join(", ") : "—";
}

function caseName(r: FaultRun): string {
  return r.scenario === "service-stop" ? `dừng ${r.params.service}` : `${r.scenario} ${r.host}`;
}

function RunStatus({ r }: { r: FaultRun }) {
  const cls = r.status === "completed" ? "st-closed" : r.status === "failed" || r.status === "cancelled" ? "st-open"
    : "st-acknowledged";
  return (
    <span className="status-badges">
      <span className={`badge-sm ${cls}`}>{RUN_STATUS_LABEL[r.status] ?? r.status}</span>
      {!r.valid && <span className="badge-sm st-firing" title={r.invalid_reasons.join("; ")}>không hợp lệ</span>}
    </span>
  );
}

const sec = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${num1(v)} s`);

function metricForScenario(scenario: string): MetricKey {
  if (scenario === "memory") return "memory";
  if (scenario === "latency") return "latency";
  if (scenario === "errors" || scenario === "service-stop") return "requests";
  return "cpu";
}


export function FaultsPage() {
  useTitle("Kịch bản lỗi");
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const location = useLocation();
  const preset = (location.state as { preset?: RunPreset } | null)?.preset ?? null;
  const [page, setPage] = useState(1);
  const [histScenario, setHistScenario] = useState("");
  const [histHost, setHistHost] = useState("");
  const [histStatus, setHistStatus] = useState("");
  const [histValid, setHistValid] = useState("");
  const [validOnlyExport, setValidOnlyExport] = useState(true);
  const [formCtx, setFormCtx] = useState<{ scenario: string; host: string }>({
    scenario: preset?.scenario ?? "cpu",
    host: preset?.host ?? "web",
  });
  const scenarios = usePolling(() => ep.getScenarios(), [], 300000);
  const runs = usePolling(() => ep.listRuns({
    scenario: histScenario || undefined,
    host: histHost || undefined,
    status: histStatus || undefined,
    valid: histValid || undefined,
    page,
    page_size: PAGE_SIZE,
  }), [histScenario, histHost, histStatus, histValid, page], 3000);
  const active = (runs.data?.items ?? []).filter((r) => ACTIVE.has(r.status));
  const simulated = scenarios.data?.find((s) => typeof s.simulated === "boolean")?.simulated;
  const toast = useToast();

  const focusHost = active[0]?.host ?? formCtx.host;
  const focusScenario = active[0]?.scenario ?? formCtx.scenario;

  async function report(format: "csv" | "md") {
    try {
      await ep.downloadReport(format, validOnlyExport, { scenario: histScenario || undefined });
      toast.success(`Đã xuất báo cáo ${format === "csv" ? "CSV" : "Markdown"}`);
    } catch (e) {
      toast.error(`Không tải được báo cáo: ${e instanceof Error ? e.message : "lỗi không xác định"}`);
    }
  }

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><strong>Kịch bản lỗi</strong></div>
        <div className="spacer" />
        {simulated === true && <span className="badge-sm st-closed">Chế độ xem thử: giả lập, không đụng VM</span>}
        {simulated === false && <span className="badge-sm st-open">Lab thật: gây lỗi trên VM</span>}
        <button type="button" className="icon-btn" onClick={runs.refresh} aria-label="Làm mới" title="Làm mới (phím R)">
          <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <div className="faults-bento">
        <div className="col">
          {isAdmin && <RunForm scenarios={scenarios.data} preset={preset} onStarted={runs.refresh} onContextChange={setFormCtx} />}
          <DetectionSummaryCard runs={runs.data?.items ?? null} />
        </div>
        <div className="col">
          {active.length > 0 && <ActiveRuns runs={active} isAdmin={isAdmin} onChange={runs.refresh} />}
          <LiveScenarioCard host={focusHost} scenario={focusScenario} activeRun={active[0] ?? null} />
          <Card title="Lịch sử lần chạy" sub={runs.data ? `${runs.data.total} lần` : " "}
                actions={isAdmin ? (
                  <div className="actions">
                    <label className="check">
                      <input type="checkbox" checked={validOnlyExport} onChange={(e) => setValidOnlyExport(e.target.checked)} />
                      Chỉ xuất lần hợp lệ
                    </label>
                    <button className="btn" onClick={() => void report("csv")}><Download size={15} aria-hidden="true" />Xuất CSV</button>
                    <button className="btn" onClick={() => void report("md")}><Download size={15} aria-hidden="true" />Xuất Markdown</button>
                  </div>
                ) : undefined}>
            <div className="chips" aria-label="Lọc lịch sử lần chạy">
              <CustomSelect
                className="filter-select"
                aria-label="Lọc theo kịch bản"
                value={histScenario}
                onChange={(v) => { setHistScenario(v); setPage(1); }}
                options={[
                  { value: "", label: "Mọi kịch bản" },
                  ...(scenarios.data ?? []).map((s) => ({ value: s.scenario, label: s.title })),
                ]}
              />
              <CustomSelect
                className="filter-select"
                aria-label="Lọc theo máy"
                value={histHost}
                onChange={(v) => { setHistHost(v); setPage(1); }}
                options={[{ value: "", label: "Mọi máy" }, { value: "web", label: "web" }, { value: "db", label: "db" }]}
              />
              <CustomSelect
                className="filter-select"
                aria-label="Lọc theo trạng thái"
                value={histStatus}
                onChange={(v) => { setHistStatus(v); setPage(1); }}
                options={[
                  { value: "", label: "Mọi trạng thái" },
                  ...Object.entries(RUN_STATUS_LABEL).map(([k, v]) => ({ value: k, label: v })),
                ]}
              />
              <CustomSelect
                className="filter-select"
                aria-label="Lọc tính hợp lệ"
                value={histValid}
                onChange={(v) => { setHistValid(v); setPage(1); }}
                options={[
                  { value: "", label: "Tất cả hợp lệ / lỗi" },
                  { value: "true", label: "Chỉ lần hợp lệ" },
                  { value: "false", label: "Không hợp lệ" },
                ]}
              />
            </div>
            {!runs.data && !runs.error && <SkeletonTable rows={5} cols={6} label="Đang tải lịch sử lần chạy" />}
            {runs.data && runs.data.items.length === 0 && <Empty>Chưa có lần chạy nào.</Empty>}
            {runs.data && runs.data.items.length > 0 && <RunTable runs={runs.data.items} />}
            {runs.data && <Pagination page={page} pageSize={PAGE_SIZE} total={runs.data.total} onPage={setPage} />}
          </Card>
        </div>
      </div>
    </div>
  );
}

function LiveScenarioCard({ host, scenario, activeRun }: {
  host: string;
  scenario: string;
  activeRun: FaultRun | null;
}) {
  const [metric, setMetric] = useState<MetricKey>(() => metricForScenario(scenario));
  useEffect(() => {
    setMetric(metricForScenario(scenario));
  }, [scenario]);

  const pollMs = activeRun ? 5000 : 15000;
  const overview = usePolling(() => ep.getOverview({ host }), [host], pollMs);
  const series = usePolling(() => ep.getOverviewSeries("1h", { host }), [host], pollMs);

  const hostInfo = overview.data?.hosts.find((h) => h.name === host);
  const m = METRICS.find((x) => x.key === metric)!;
  const set = series.data?.[metric];

  if (overview.error && !overview.data && series.error && !series.data) return null;

  return (
    <Card
      title={`Theo dõi trực tiếp · ${host}`}
      sub={activeRun
        ? `Đang chạy #${activeRun.id} (${caseName(activeRun)}) — chờ ${activeRun.root_alert}`
        : `Chỉ số hiện tại trên máy ${host} (tự động cập nhật)`}
      actions={
        <div className="actions">
          {hostInfo && <StatusBadge up={hostInfo.up} />}
          <div className="chart-tabs" role="group" aria-label="Chọn chỉ số theo dõi">
            {METRICS.map((x) => (
              <button key={x.key} type="button" aria-pressed={x.key === metric}
                      className={x.key === metric ? "active" : ""} onClick={() => setMetric(x.key)}>
                {x.label}
              </button>
            ))}
          </div>
        </div>
      }
    >
      {hostInfo && (
        <div className="kpi-grid live-kpi-row">
          <div className="kpi">
            <div className="label">CPU</div>
            <div className="val">{pct(hostInfo.cpu_percent)}</div>
          </div>
          <div className="kpi">
            <div className="label">RAM</div>
            <div className="val">{pct(hostInfo.memory_percent)}</div>
          </div>
          <div className="kpi">
            <div className="label">Đĩa /</div>
            <div className="val">{pct(hostInfo.disk_percent)}</div>
          </div>
          <div className="kpi">
            <div className="label">Sự cố mở</div>
            <div className="val" style={{ color: hostInfo.open_incidents > 0 ? "var(--sev-critical)" : undefined }}>
              {hostInfo.open_incidents}
            </div>
          </div>
        </div>
      )}
      {series.data?.metrics_available && set && set.series.length > 0 ? (
        <LineChartCard series={set.series} unit={m.unit} label={`Biểu đồ ${m.label} của ${host}`} />
      ) : (
        <Empty>{series.data && !series.data.metrics_available ? "Không đọc được Prometheus." : "Đang tải dữ liệu biểu đồ…"}</Empty>
      )}
    </Card>
  );
}

function DetectionSummaryCard({ runs }: { runs: FaultRun[] | null }) {
  const rows = useMemo(() => {
    if (!runs) return [];
    const groups = new Map<string, number[]>();
    for (const r of runs) {
      if (r.status !== "completed" || !r.valid || r.root_detection_s == null) continue;
      const key = caseName(r);
      const list = groups.get(key) ?? [];
      list.push(r.root_detection_s);
      groups.set(key, list);
    }
    return [...groups.entries()]
      .map(([name, times]) => {
        const sum = times.reduce((a, b) => a + b, 0);
        return {
          name,
          count: times.length,
          min: Math.min(...times),
          mean: sum / times.length,
          max: Math.max(...times),
        };
      })
      .sort((a, b) => a.mean - b.mean);
  }, [runs]);

  if (!runs || rows.length === 0) return null;
  return (
    <Card title="Tổng hợp thời gian phát hiện" sub="Tính trên các lần chạy hoàn tất và hợp lệ trong trang hiện tại">
      <DetectionBarCard rows={rows} />
      <table className="table" style={{ marginTop: 12 }}>
        <thead>
          <tr><th>Trường hợp</th><th className="num">Số lần</th><th className="num">Min</th><th className="num">Trung bình</th><th className="num">Max</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td><b>{r.name}</b></td>
              <td className="num">{r.count}</td>
              <td className="num">{sec(r.min)}</td>
              <td className="num"><b>{sec(r.mean)}</b></td>
              <td className="num">{sec(r.max)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function RunTable({ runs }: { runs: FaultRun[] }) {
  const navigate = useNavigate();
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>#</th><th>Trường hợp</th><th>Trạng thái</th><th className="num">Phát hiện</th><th>Lúc</th></tr></thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id} className="link" tabIndex={0} onClick={() => navigate(`/kich-ban-loi/${r.id}`)}
                onKeyDown={(e) => e.key === "Enter" && navigate(`/kich-ban-loi/${r.id}`)}>
              <td>{r.id}</td>
              <td><b>{caseName(r)}</b><div className="muted">{r.root_alert}</div></td>
              <td><RunStatus r={r} /></td>
              <td className="num">{r.status === "completed" ? (r.root_detection_s === null ? "Không phát hiện" : sec(r.root_detection_s)) : "—"}</td>
              <td className="muted nowrap">{ago(r.requested_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Form chạy (admin)
function RunForm({ scenarios, preset, onStarted, onContextChange }: {
  scenarios: FaultScenario[] | null;
  preset: RunPreset | null;
  onStarted: () => void;
  onContextChange: (ctx: { scenario: string; host: string }) => void;
}) {
  const [scenario, setScenario] = useState(preset?.scenario ?? "cpu");
  const [host, setHost] = useState(preset?.host ?? "web");
  const [params, setParams] = useState<Record<string, string>>(() =>
    preset ? Object.fromEntries(Object.entries(preset.params).map(([k, v]) => [k, String(v)])) : {},
  );
  const [hold, setHold] = useState(preset?.hold_s ?? 240);
  const [stopOnAlert, setStopOnAlert] = useState(true);
  const [linger, setLinger] = useState(30);
  const [requireClean, setRequireClean] = useState(false);
  const [note, setNote] = useState("");
  const [confirmReal, setConfirmReal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [started, setStarted] = useState<number | null>(null);

  const sc = scenarios?.find((s) => s.scenario === scenario);
  const simulated = scenarios?.find((s) => typeof s.simulated === "boolean")?.simulated;
  const preflight = usePolling(() => ep.getPreflight(host), [host], 10000);

  useEffect(() => {  // đổi kịch bản: chọn VM hợp lệ đầu tiên và điền giá trị mặc định
    if (!sc) return;
    if (!sc.hosts.includes(host)) setHost(sc.hosts[0]);
    setParams((prev) => {
      if (preset && preset.scenario === sc.scenario && Object.keys(prev).length > 0) return prev;
      return Object.fromEntries(sc.params.map((p) => [p.name, String(p.default ?? p.choices[0] ?? "")]));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario, sc?.scenario]);

  const hostsAllowed = useMemo(() => {
    if (!sc) return [];
    if (scenario === "service-stop") return params.service === "postgresql" ? ["db"] : params.service ? ["web"] : sc.hosts;
    return sc.hosts;
  }, [sc, scenario, params.service]);
  useEffect(() => {
    if (hostsAllowed.length && !hostsAllowed.includes(host)) setHost(hostsAllowed[0]);
  }, [hostsAllowed, host]);
  useEffect(() => {
    onContextChange({ scenario, host });
  }, [scenario, host, onContextChange]);

  if (!scenarios) return <Card title="Chạy kịch bản lỗi"><SkeletonText lines={5} label="Đang tải kịch bản" /></Card>;
  if (scenarios.length === 0) return <Card title="Chạy kịch bản lỗi"><Empty>Chưa có kịch bản nào.</Empty></Card>;
  if (simulated === undefined) {
    return (
      <Card title="Chạy kịch bản lỗi">
        <ErrorBox>Backend chưa cho biết chế độ chạy (bản cũ). Khởi động lại backend theo hướng dẫn rồi tải lại trang.
          Form bị ẩn để tránh vô tình gây lỗi thật trên VM.</ErrorBox>
      </Card>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (simulated === false && !confirmReal) {
      setError("Lab thật: đánh dấu ô xác nhận trước khi chạy.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body: ep.FaultRunCreate = {
        scenario, host, hold_s: hold, stop_on_alert: stopOnAlert, linger_s: linger, require_clean: requireClean,
        params: Object.fromEntries((sc?.params ?? []).map((p) => [p.name, p.type === "integer" ? Number(params[p.name]) : params[p.name]])),
        ...(note.trim() ? { note: note.trim() } : {}),
      };
      const run = await ep.startRun(body);
      toast.success(`Đã chạy lần #${run.id}: ${caseName(run)}`);
      setStarted(run.id);
      setConfirmReal(false);
      onStarted();
      preflight.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Không chạy được");
    } finally {
      setBusy(false);
    }
  }

  const pf = preflight.data;
  return (
    <section className="card" aria-label="Chạy kịch bản lỗi">
      <h2>Chạy kịch bản lỗi</h2>
      <p className="sub">Chỉ admin. Lỗi có thời hạn, VM tự gỡ khi hết hạn (ADR-0007). Mỗi VM một lần chạy (BR-06).</p>
      <form onSubmit={submit} className="run-form">
        <div className="form-row">
          <div className="field">
            <label htmlFor="f-scenario">Kịch bản</label>
            <CustomSelect
              id="f-scenario"
              className="range-select"
              value={scenario}
              onChange={setScenario}
              options={scenarios.map((s) => ({ value: s.scenario, label: s.title }))}
              aria-label="Kịch bản"
            />
          </div>
          {sc?.params.map((p) => (
            <div className="field" key={p.name}>
              <label htmlFor={`f-${p.name}`}>{p.name}{p.type === "integer" ? ` (${p.min}–${p.max})` : ""}</label>
              {p.type === "enum" ? (
                <CustomSelect
                  id={`f-${p.name}`}
                  className="range-select"
                  value={params[p.name] ?? ""}
                  onChange={(val) => setParams({ ...params, [p.name]: val })}
                  options={p.choices.map((c) => ({ value: c, label: c }))}
                  aria-label={p.name}
                />
              ) : (
                <input id={`f-${p.name}`} type="number" min={p.min ?? undefined} max={p.max ?? undefined} value={params[p.name] ?? ""}
                       onChange={(e) => setParams({ ...params, [p.name]: e.target.value })} />
              )}
            </div>
          ))}
          <div className="field">
            <label htmlFor="f-host">Máy</label>
            <CustomSelect
              id="f-host"
              className="range-select"
              value={host}
              onChange={setHost}
              options={hostsAllowed.map((h) => ({ value: h, label: h }))}
              aria-label="Máy"
            />
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label htmlFor="f-hold">Giữ lỗi tối đa (giây, 30–{sc?.max_hold_s ?? 840})</label>
            <input id="f-hold" type="number" min={30} max={sc?.max_hold_s ?? 840} value={hold} onChange={(e) => setHold(Number(e.target.value))} />
          </div>
          <div className="field">
            <label htmlFor="f-linger">Giữ thêm sau cảnh báo gốc (giây)</label>
            <input id="f-linger" type="number" min={0} max={120} value={linger} onChange={(e) => setLinger(Number(e.target.value))} />
          </div>
        </div>
        <div className="actions" style={{ marginBottom: 10 }}>
          <label className="check"><input type="checkbox" checked={stopOnAlert} onChange={(e) => setStopOnAlert(e.target.checked)} /> Gỡ sớm khi đã nhận cảnh báo gốc</label>
          <label className="check"><input type="checkbox" checked={requireClean} onChange={(e) => setRequireClean(e.target.checked)} /> Chỉ chạy khi điều kiện đo đạt</label>
        </div>
        <div className="field">
          <label htmlFor="f-note">Ghi chú (tùy chọn)</label>
          <input id="f-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </div>
        <p className="muted hint" style={{ margin: "0 0 10px" }}>
          Cảnh báo gốc mong đợi: <b>{scenario === "service-stop" ? ({ nginx: "NginxDown", "demo-app": "ServiceDown", postgresql: "PostgresDown" } as Record<string, string>)[params.service] ?? "—" : sc?.root_alert}</b>
        </p>

        <div className={`notice ${pf?.clean ? "info" : "warn"}`} aria-label="Điều kiện đo">
          {!pf ? "Đang kiểm điều kiện đo…" : pf.clean ? `Điều kiện đo trên ${host}: đạt (trễ đánh giá luật ${num1(pf.eval_lag_s)} s).` : (
            <>Điều kiện đo trên {host} chưa đạt, lần chạy sẽ bị đánh dấu không hợp lệ:
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{pf.reasons.map((r) => <li key={r}>{r}</li>)}</ul></>
          )}
        </div>
        {simulated === false && (
          <label className="check notice warn" style={{ display: "flex" }}>
            <input type="checkbox" checked={confirmReal} onChange={(e) => setConfirmReal(e.target.checked)} />
            Tôi hiểu lệnh này gây lỗi THẬT trên VM {host} (không chạy khi đang đo baseline).
          </label>
        )}
        {error && <ErrorBox>{error}</ErrorBox>}
        {started && !error && <p className="notice info">Đã bắt đầu lần chạy <Link to={`/kich-ban-loi/${started}`}>#{started}</Link>.</p>}
        <div className="actions" style={{ marginTop: 12 }}>
          <button className="btn btn-primary" type="submit" disabled={busy || !!pf?.active_run_id}>
            {busy ? "Đang gây lỗi…" : pf?.active_run_id ? `Máy ${host} đang bận (#${pf.active_run_id})` : "Chạy"}
          </button>
        </div>
      </form>
    </section>
  );
}

// Lần chạy đang hoạt động
function ActiveRuns({ runs, isAdmin, onChange }: { runs: FaultRun[]; isAdmin: boolean; onChange: () => void }) {
  return (
    <Card title="Đang chạy" sub="Tự làm mới mỗi 3 giây">
      {runs.length === 0 ? <Empty>Không có lần chạy nào đang hoạt động.</Empty>
        : runs.map((r) => <ActiveRun key={r.id} id={r.id} isAdmin={isAdmin} onChange={onChange} />)}
    </Card>
  );
}

function ActiveRun({ id, isAdmin, onChange }: { id: number; isAdmin: boolean; onChange: () => void }) {
  const run = usePolling(() => ep.getRun(id), [id], 3000);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const r = run.data;
  if (!r) return null;
  const elapsed = r.injected_at ? Math.max(0, (now - new Date(r.injected_at).getTime()) / 1000) : null;
  const pctDone = elapsed !== null && r.hold_s > 0 ? Math.min(100, (elapsed / r.hold_s) * 100) : 0;
  async function stop() {
    setError(null);
    try {
      await ep.stopRun(id);
      toast.success(`Đã dừng lần chạy #${id}, đang khôi phục VM`);
      run.refresh();
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không dừng được");
    }
  }
  return (
    <div className="active-run" aria-label={`Lần chạy #${r.id}`}>
      <div className="incident-head">
        <b><Link to={`/kich-ban-loi/${r.id}`}>#{r.id} {caseName(r)}</Link></b>
        <RunStatus r={r} />
        <span className="timer">{elapsed === null ? "—" : `${Math.floor(elapsed)} s`}</span>
        {isAdmin && r.status === "running" && <button className="btn btn-danger" onClick={() => void stop()}><Square size={14} aria-hidden="true" />Dừng</button>}
      </div>
      <div className="muted hint">Chờ {r.root_alert} · giữ tối đa {r.hold_s} s</div>
      <div className="run-progress-track" aria-hidden="true">
        <div className="run-progress-fill" style={{ width: `${pctDone}%` }} />
      </div>
      {r.alerts.length > 0 && (
        <ul className="alert-list">
          {r.alerts.map((a) => <li key={a.alert_episode_id}><span className={`role role-${a.role}`}>{ROLE_LABEL[a.role]}</span> {a.alertname} sau {sec(a.delay_s)}</li>)}
        </ul>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
    </div>
  );
}

// Chi tiết lần chạy
export function FaultRunPage() {
  const id = Number(useParams().id);
  const validId = Number.isInteger(id) && id > 0;
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const navigate = useNavigate();
  const run = usePolling(() => (validId ? ep.getRun(id) : Promise.resolve(null)), [id, validId], 3000);
  const r: FaultRunDetail | null = run.data;
  useTitle(r ? `Lần chạy #${id} ${caseName(r)}` : `Lần chạy #${id}`);

  if (!validId) {
    return (
      <div className="page">
        <StatusPanel code="404" title="Không tìm thấy lần chạy" actions={<Link className="btn btn-primary" to="/kich-ban-loi">Về Kịch bản lỗi</Link>}>
          Mã lần chạy trên đường dẫn không hợp lệ.
        </StatusPanel>
      </div>
    );
  }
  if (run.error && !run.data) {
    return <div className="page"><LoadFailed error={run.error} what="lần chạy" back="/kich-ban-loi" backLabel="Về Kịch bản lỗi" /></div>;
  }
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/kich-ban-loi">Kịch bản lỗi</Link> › <strong>{r ? `#${r.id} ${caseName(r)}` : "…"}</strong></div>
        <div className="spacer" />
        {isAdmin && r && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => navigate("/kich-ban-loi", {
              state: { preset: { scenario: r.scenario, host: r.host, params: r.params, hold_s: r.hold_s } },
            })}
          >
            <RotateCcw size={13} aria-hidden="true" />Chạy lại cấu hình này
          </button>
        )}
      </div>
      {!r ? <div className="grid-2"><section className="card"><SkeletonText lines={8} label="Đang tải lần chạy" /></section>
        <section className="card"><SkeletonTable rows={4} cols={4} /></section></div> : (
        <div className="grid-2">
          <div className="col">
            <section className="card" aria-label="Kết quả">
              <div className="incident-head"><h1>#{r.id} {caseName(r)}</h1><RunStatus r={r} /></div>
              <div className="kpi-grid" style={{ marginTop: 16 }}>
                <div className="kpi"><div className="label" style={{ marginTop: 0 }}>Phát hiện (cảnh báo gốc)</div>
                  <div className="value">{r.status === "completed" && r.root_detection_s === null ? "—" : sec(r.root_detection_s)}</div></div>
                <div className="kpi"><div className="label" style={{ marginTop: 0 }}>Cảnh báo đầu tiên</div>
                  <div className="value">{sec(r.first_detection_s)}</div></div>
                <div className="kpi"><div className="label" style={{ marginTop: 0 }}>Resolved sau khi gỡ</div>
                  <div className="value">{sec(r.root_resolved_s)}</div></div>
              </div>
              <div className="run-milestones" aria-label="Mốc thời gian đo phát hiện">
                <div className="run-milestone">
                  <span className="run-milestone-lbl">1. Gây lỗi (T0)</span>
                  <span className="run-milestone-val">{r.injected_at ? "0,0 s" : "—"}</span>
                </div>
                <div className="run-milestone">
                  <span className="run-milestone-lbl">2. Cảnh báo đầu</span>
                  <span className="run-milestone-val">{r.first_detection_s != null ? `+${sec(r.first_detection_s)}` : "—"}</span>
                </div>
                <div className="run-milestone">
                  <span className="run-milestone-lbl">3. Cảnh báo gốc (T1)</span>
                  <span className="run-milestone-val">{r.root_detection_s != null ? `+${sec(r.root_detection_s)}` : "—"}</span>
                </div>
                <div className="run-milestone">
                  <span className="run-milestone-lbl">4. Hết cảnh báo gốc</span>
                  <span className="run-milestone-val">{r.root_resolved_s != null ? `+${sec(r.root_resolved_s)} sau gỡ` : "—"}</span>
                </div>
              </div>
              {!r.valid && <p className="notice warn">Không hợp lệ: {r.invalid_reasons.join("; ")}</p>}
              {r.error && <ErrorBox>{r.error}</ErrorBox>}
              <dl className="kv">
                <dt>Máy</dt><dd>{r.host}</dd>
                <dt>Tham số</dt><dd>{paramText(r.params)}</dd>
                <dt>Cảnh báo mong đợi</dt><dd>{r.expected_alerts.join(", ")}</dd>
                <dt>Người chạy</dt><dd>{r.requested_by ?? "—"}, {dateTime(r.requested_at)}</dd>
                <dt>Gây lỗi (T0)</dt><dd>{dateTime(r.injected_at)}</dd>
                <dt>Gỡ lỗi</dt><dd>{dateTime(r.recovered_at)} {r.stop_reason ? `(${STOP_REASON_LABEL[r.stop_reason] ?? r.stop_reason})` : ""}</dd>
                <dt>Lệch đồng hồ VM</dt><dd>{r.vm_clock_offset_s === null ? "—" : `${r.vm_clock_offset_s} s`}</dd>
                <dt>Trễ đánh giá luật</dt><dd>{r.eval_lag_s === null ? "—" : `${r.eval_lag_s} s`}</dd>
                {r.note && <><dt>Ghi chú</dt><dd>{r.note}</dd></>}
              </dl>
            </section>
          </div>
          <div className="col">
            <Card title="Cảnh báo đã khớp" sub="Thời gian = lúc portal nhận cảnh báo − lúc gây lỗi">
              {r.alerts.length === 0 ? <Empty>Chưa có cảnh báo nào.</Empty> : (
                <table className="table">
                  <thead><tr><th>Vai trò</th><th>Cảnh báo</th><th>Instance</th><th className="num">Sau</th></tr></thead>
                  <tbody>
                    {r.alerts.map((a) => (
                      <tr key={a.alert_episode_id}><td><span className={`role role-${a.role}`}>{ROLE_LABEL[a.role]}</span></td>
                        <td>{a.alertname}</td><td className="muted">{a.instance}</td><td className="num">{sec(a.delay_s)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card title="Cấu hình lúc chạy (BR-07)">
              <dl className="kv">
                {Object.entries(r.config ?? {}).filter(([k]) => k !== "match_labels").map(([k, v]) => (
                  <Fragment key={k}><dt>{k}</dt><dd>{String(v)}</dd></Fragment>
                ))}
              </dl>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
