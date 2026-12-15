// Kịch bản lỗi (UC16–UC18, FR-P13–P15): form chạy (chỉ admin), lần chạy đang hoạt động, lịch sử, xuất báo cáo.
// Form chỉ hiện khi backend cho biết chế độ (trường `simulated`): backend cũ không có trường này -> không cho chạy,
// tránh vô tình gây lỗi thật trên VM. Chế độ lab thật (simulated=false) phải xác nhận thêm một bước.
import { BarChart3, FileText, GitCompare, Library, Square, Unlock } from "lucide-react";
import { Fragment, memo, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../api/client";
import * as ep from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { Ago } from "../components/Ago";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
import { Help } from "../components/Term";
import { useToast } from "../components/Toast";
import { SkeletonTable, SkeletonText } from "../components/Skeleton";
import { LoadFailed } from "../components/StatusPanel";
import {
  dateTime, MODE_LABEL, ROLE_LABEL, RUN_STATUS_LABEL, runCaseName, STEP_STATUS_LABEL, STOP_REASON_LABEL,
} from "../format";
import { StepTimeline } from "../components/StepTimeline";
import { ACTIVE, RunStatus, sec } from "./faults/common";
import { HistoryCard } from "./faults/History";
import { RerunButton } from "./faults/Rerun";
import {
  AbortBanner, confirmBody, EmergencyStopButton, HostConfirm, hostsConfirmed, isBlocked, LabLockCard, PreflightList, SharedRunsBanner,
} from "./faults/Safety";
import { EventStream, ImpactPanel, LabMap, PhaseStepper, RunCharts } from "./faults/RunMonitor";
import { useLeaveGuard } from "../hooks/useLeaveGuard";
import { usePolling } from "../hooks/usePolling";
import type { FaultRun, FaultRunDetail, FaultScenario, HostLock } from "../types";
import { Field, FormModal } from "../components/Modal";
import { useTitle } from "../hooks/useTitle";

const SECTION = "/kich-ban-loi";
const leaveText = (ids: number[]) => `Lần chạy ${ids.map((i) => `#${i}`).join(", ")} đang hoạt động và sẽ tiếp tục gây lỗi khi bạn rời trang. Rời trang?`;

function paramText(params: Record<string, string | number>): string {
  const entries = Object.entries(params);
  return entries.length ? entries.map(([k, v]) => `${k}=${v}`).join(", ") : "—";
}

const caseName = runCaseName;

// ------------------------------------------------------------------ trang chính
export function FaultsPage() {
  useTitle("Kịch bản lỗi");
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const scenarios = usePolling(() => ep.getScenarios(), [], 300000);
  const runs = usePolling(() => ep.listRuns({ status: [...ACTIVE].join(","), page_size: 100 }), [], 3000);
  const active = useMemo(() => (runs.data?.items ?? []).filter((r) => ACTIVE.has(r.status)), [runs.data]);
  const simulated = scenarios.data?.[0]?.simulated;
  useLeaveGuard(isAdmin && active.length > 0, leaveText(active.map((r) => r.id)), SECTION);

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><strong>Kịch bản lỗi</strong></div>
        <div className="spacer" />
        <Link className="btn" to="/kich-ban-loi/thong-ke"><BarChart3 size={15} aria-hidden="true" />Thống kê</Link>
        <Link className="btn" to="/kich-ban-loi/thu-vien"><Library size={15} aria-hidden="true" />Thư viện kịch bản</Link>
        {simulated === true && <span className="badge-sm st-closed">Chế độ xem thử: giả lập, không đụng VM</span>}
        {simulated === false && <span className="badge-sm st-open">Lab thật: gây lỗi trên VM</span>}
        {isAdmin && <EmergencyStopButton />}
      </div>
      <div className="grid-2 even">
        <div className="col">
          {isAdmin && <RunForm scenarios={scenarios.data} loadError={scenarios.error} onStarted={runs.refresh} />}
          <ActiveRuns runs={runs.data ? active : null} error={runs.data ? null : runs.error} isAdmin={isAdmin} onChange={runs.refresh} />
          <LabLockCard isAdmin={isAdmin} />
          {isAdmin && <LocksCard onChange={runs.refresh} />}
        </div>
        <div className="col">
          <HistoryCard isAdmin={isAdmin} />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ form chạy (admin)
const RunForm = memo(function RunForm({ scenarios, loadError, onStarted }: {
  scenarios: FaultScenario[] | null; loadError: Error | null; onStarted: () => void;
}) {
  const [scenario, setScenario] = useState("cpu");
  const [host, setHost] = useState("web");
  const [params, setParams] = useState<Record<string, string>>({});
  const [hold, setHold] = useState(240);
  const [stopOnAlert, setStopOnAlert] = useState(true);
  const [linger, setLinger] = useState(30);
  const [requireClean, setRequireClean] = useState(false);
  const [note, setNote] = useState("");
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [resting, setResting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [started, setStarted] = useState<number | null>(null);

  const sc = scenarios?.find((s) => s.scenario === scenario);
  const simulated = scenarios?.[0]?.simulated;
  const preflight = usePolling(() => ep.getPreflight(host), [host], resting ? 3000 : 10000);
  const wait = preflight.data?.cooldown_left_s ?? 0;
  useEffect(() => setResting(wait > 0), [wait]);  // đang nghỉ giữa hai lần chạy: hỏi lại dày hơn để mở nút đúng lúc

  useEffect(() => {  // đổi kịch bản: chọn VM hợp lệ đầu tiên và điền giá trị mặc định
    if (!sc) return;
    if (!sc.hosts.includes(host)) setHost(sc.hosts[0]);
    setParams(Object.fromEntries(sc.params.map((p) => [p.name, String(p.default ?? p.choices[0] ?? "")])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario, sc?.scenario]);

  const hostsAllowed = useMemo(() => {
    if (!sc) return [];
    const only = params.service ? sc.service_hosts?.[params.service] : undefined;  // service-stop: máy chứa service
    return only ? [only] : sc.hosts;
  }, [sc, params.service]);
  useEffect(() => {
    if (hostsAllowed.length && !hostsAllowed.includes(host)) setHost(hostsAllowed[0]);
  }, [hostsAllowed, host]);

  if (!scenarios && loadError) {
    return <Card title="Chạy kịch bản lỗi"><ErrorBox>Không tải được danh mục kịch bản: {loadError.message}</ErrorBox></Card>;
  }
  if (!scenarios) return <Card title="Chạy kịch bản lỗi"><SkeletonText lines={5} label="Đang tải kịch bản" /></Card>;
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
    if (simulated === false && !hostsConfirmed([host], typed)) {
      setError(`Lab thật: gõ đúng tên máy "${host}" trước khi chạy.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body: ep.FaultRunCreate = {
        scenario, host, hold_s: hold, stop_on_alert: stopOnAlert, linger_s: linger, require_clean: requireClean,
        params: Object.fromEntries((sc?.params ?? []).map((p) => [p.name, p.type === "integer" ? Number(params[p.name]) : params[p.name]])),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...confirmBody(simulated, [host], typed),
      };
      const run = await ep.startRun(body);
      toast.success(`Đã chạy lần #${run.id}: ${caseName(run)}`);
      setStarted(run.id);
      setTyped({});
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
                  onChange={(v) => setParams({ ...params, [p.name]: v })}
                  options={p.choices}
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
              options={hostsAllowed}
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
          <span className="with-help"><label className="check"><input type="checkbox" checked={requireClean} onChange={(e) => setRequireClean(e.target.checked)} /> Chỉ chạy khi điều kiện đo đạt</label><Help term="valid" /></span>
        </div>
        <div className="field">
          <label htmlFor="f-note">Ghi chú (tùy chọn)</label>
          <input id="f-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </div>
        <p className="muted hint" style={{ margin: "0 0 10px" }}>
          Cảnh báo gốc mong đợi: <b>{sc?.root_by_service && Object.keys(sc.root_by_service).length
            ? sc.root_by_service[params.service] ?? "—" : sc?.root_alert}</b> <Help term="roles" />
        </p>

        <PreflightList host={host} pf={pf} error={preflight.error} />
        {simulated === false && <HostConfirm hosts={[host]} typed={typed} onChange={setTyped} />}
        {error && <ErrorBox>{error}</ErrorBox>}
        {started && !error && <p className="notice info">Đã bắt đầu lần chạy <Link to={`/kich-ban-loi/${started}`}>#{started}</Link>.</p>}
        <div className="actions" style={{ marginTop: 12 }}>
          <button className="btn btn-primary" type="submit" disabled={busy || isBlocked(pf)}>
            {busy ? "Đang gây lỗi…" : pf?.active_run_id ? `Máy ${host} đang bận (#${pf.active_run_id})`
              : wait > 0 ? `Máy ${host} đang nghỉ (${wait} s)` : isBlocked(pf) ? "Chưa chạy được" : "Chạy"}
          </button>
        </div>
      </form>
    </section>
  );
});

// ------------------------------------------------------------------ lần chạy đang hoạt động
const ActiveRuns = memo(function ActiveRuns({ runs, error, isAdmin, onChange }: {
  runs: FaultRun[] | null; error: Error | null; isAdmin: boolean; onChange: () => void;
}) {
  return (
    <Card title="Đang chạy" sub="Tự làm mới mỗi 3 giây">
      {error ? <ErrorBox>Không tải được lần chạy đang hoạt động: {error.message}</ErrorBox>
        : !runs ? <SkeletonText lines={2} label="Đang tải lần chạy đang hoạt động" />
        : runs.length === 0 ? <Empty>Không có lần chạy nào đang hoạt động.</Empty>
        : runs.map((r) => <ActiveRun key={r.id} id={r.id} isAdmin={isAdmin} onChange={onChange} />)}
    </Card>
  );
});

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
  if (!r) {
    return run.error ? <ErrorBox>Không tải được lần chạy #{id}: {run.error.message}</ErrorBox>
      : <div className="active-run"><SkeletonText lines={2} label={`Đang tải lần chạy #${id}`} /></div>;
  }
  const elapsed = r.injected_at ? Math.max(0, (now - new Date(r.injected_at).getTime()) / 1000) : null;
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
    <div className="active-run" role="group" aria-label={`Lần chạy #${r.id}`}>
      <div className="incident-head">
        <b><Link to={`/kich-ban-loi/${r.id}`}>#{r.id} {caseName(r)}</Link></b>
        <RunStatus r={r} />
        <span className="timer">{elapsed === null ? "—" : `${Math.floor(elapsed)} s`}</span>
        {isAdmin && r.status === "running" && <button className="btn btn-danger" onClick={() => void stop()}><Square size={14} aria-hidden="true" />Dừng</button>}
      </div>
      <AbortBanner r={r} />
      <div className="muted hint">Chờ {r.root_alert} · giữ tối đa {r.hold_s} s</div>
      {r.alerts.length > 0 && (
        <ul className="alert-list">
          {r.alerts.map((a) => <li key={a.alert_episode_id}><span className={`role role-${a.role}`}>{ROLE_LABEL[a.role]}</span> {a.alertname} sau {sec(a.delay_s)}</li>)}
        </ul>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
    </div>
  );
}

// ------------------------------------------------------------------ chi tiết lần chạy
export function FaultRunPage() {
  const id = Number(useParams().id);
  const run = usePolling(() => ep.getRun(id), [id], 3000);
  useTitle(run.data ? `Lần chạy #${id} ${caseName(run.data)}` : `Lần chạy #${id}`);
  const live = run.data ? ACTIVE.has(run.data.status) : true;
  // Đang chạy: dòng sự kiện 3 s, ảnh hưởng 15 s (= chu kỳ scrape, Prometheus cũng cache 15 s); đã xong: tải một lần
  const timeline = usePolling(() => ep.getRunTimeline(id), [id, live], live ? 3000 : 3_600_000);
  const impact = usePolling(() => ep.getRunImpact(id), [id, live], live ? 15000 : 3_600_000);
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const refresh = run.refresh;
  const stop = useCallback(async () => {
    await ep.stopRun(id);
    refresh();
  }, [id, refresh]);
  useLeaveGuard(isAdmin && !!run.data && live, leaveText([id]), SECTION);
  if (run.error && !run.data) {
    return <div className="page"><LoadFailed error={run.error} what="lần chạy" back="/kich-ban-loi" backLabel="Về Kịch bản lỗi" /></div>;
  }
  const r: FaultRunDetail | null = run.data;
  const config = Object.entries(r?.config ?? {}).filter(([k]) => k !== "match_labels");
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/kich-ban-loi">Kịch bản lỗi</Link> › <strong>{r ? `#${r.id} ${caseName(r)}` : "…"}</strong></div>
        <div className="spacer" />
        {r && !live && isAdmin && <RerunButton run={r} />}
        {r && !live && <Link className="btn" to={`/kich-ban-loi/so-sanh?a=${id}`}><GitCompare size={15} aria-hidden="true" />So sánh</Link>}
        {r && !live && <Link className="btn btn-primary" to={`/kich-ban-loi/${id}/bao-cao`}><FileText size={15} aria-hidden="true" />Báo cáo</Link>}
        {isAdmin && live && <EmergencyStopButton />}
      </div>
      {r && <AbortBanner r={r} onStop={isAdmin ? stop : undefined} />}
      {r && <SharedRunsBanner r={r} impact={impact.data} live={live} />}
      {!r ? <div className="grid-2"><section className="card"><SkeletonText lines={8} label="Đang tải lần chạy" /></section>
        <section className="card"><SkeletonTable rows={4} cols={4} /></section></div> : (
        <div className="grid-2">
          <div className="col">
            <section className="card" aria-label="Kết quả">
              <div className="incident-head"><h1>#{r.id} {caseName(r)}</h1><RunStatus r={r} /></div>
              <PhaseStepper r={r} />
              <div className="kpi-grid" style={{ marginTop: 14 }}>
                <div className="kpi peach"><div className="label" style={{ marginTop: 0 }}>Phát hiện (cảnh báo gốc) <Help term="detection" /></div>
                  <div className="value">{r.status === "completed" && r.root_detection_s === null ? "—" : sec(r.root_detection_s)}</div></div>
                <div className="kpi lavender"><div className="label" style={{ marginTop: 0 }}>Cảnh báo đầu tiên <Help term="first" /></div>
                  <div className="value">{sec(r.first_detection_s)}</div></div>
                <div className="kpi mint"><div className="label" style={{ marginTop: 0 }}>Resolved sau khi gỡ <Help term="resolved" /></div>
                  <div className="value">{sec(r.root_resolved_s)}</div></div>
              </div>
              {!r.valid && <p className="notice warn">Không hợp lệ: {r.invalid_reasons.join("; ")}</p>}
              {r.error && <ErrorBox>{r.error}</ErrorBox>}
              <dl className="kv">
                <dt>Chế độ <Help term="mode" /></dt><dd>{MODE_LABEL[r.mode ?? "measure"]}</dd>
                <dt>Máy</dt><dd>{r.steps?.length ? [...new Set(r.steps.map((s) => s.host))].join(", ") : r.host}</dd>
                <dt>Tham số</dt><dd>{paramText(r.params)}</dd>
                <dt>Cảnh báo mong đợi</dt><dd>{r.expected_alerts.join(", ")}</dd>
                <dt>Người chạy</dt><dd>{r.requested_by ?? "—"}, {dateTime(r.requested_at)}</dd>
                <dt>Gây lỗi (T0) <Help term="t0" /></dt><dd>{dateTime(r.injected_at)}</dd>
                <dt>Gỡ lỗi</dt><dd>{dateTime(r.recovered_at)} {r.stop_reason ? `(${STOP_REASON_LABEL[r.stop_reason] ?? r.stop_reason})` : ""}</dd>
                <dt>Lệch đồng hồ VM <Help term="clock" /></dt><dd>{r.vm_clock_offset_s === null ? "—" : `${r.vm_clock_offset_s} s`}</dd>
                <dt>Trễ đánh giá luật <Help term="eval_lag" /></dt><dd>{r.eval_lag_s === null ? "—" : `${r.eval_lag_s} s`}</dd>
                {r.mode === "explore" && r.abort_score !== undefined && <><dt>Tự hủy theo ảnh hưởng <Help term="floor" /></dt>
                  <dd>{r.abort_score === null ? "tắt" : `khi điểm ≥ ${r.abort_score}`}</dd></>}
                {r.note && <><dt>Ghi chú</dt><dd>{r.note}</dd></>}
              </dl>
            </section>
            <ImpactPanel impact={impact.data} loading={impact.loading} error={impact.error} />
            <RunCharts r={r} impact={impact.data} />
          </div>
          <div className="col">
            <EventStream timeline={timeline.data} error={timeline.error} />
            <LabMap r={r} impact={impact.data} />
            {r.steps && r.steps.length > 0 && (r.mode === "explore" || r.steps.length > 1) && <StepsCard r={r} />}
            <Card title="Cảnh báo đã khớp" sub="Thời gian = lúc portal nhận cảnh báo (T1) − lúc gây lỗi (T0)" help="t1">
              {r.alerts.length === 0 ? <Empty>Chưa có cảnh báo nào.</Empty> : (
                <table className="table">
                  <thead><tr><th>Vai trò <Help term="roles" /></th><th>Cảnh báo</th><th>Instance</th>{r.mode === "explore" && <th>Bước</th>}<th className="num">Sau</th></tr></thead>
                  <tbody>
                    {r.alerts.map((a) => (
                      <tr key={a.alert_episode_id}><td><span className={`role role-${a.role}`}>{ROLE_LABEL[a.role]}</span></td>
                        <td>{a.alertname}</td><td className="muted">{a.instance}</td>
                        {r.mode === "explore" && <td className="muted">{a.step_idx === null || a.step_idx === undefined ? "—" : a.step_idx + 1}</td>}
                        <td className="num">{sec(a.delay_s)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card title="Cấu hình lúc chạy (BR-07)">
              {config.length === 0 ? <Empty>Lần chạy này không lưu cấu hình.</Empty> : (
                <dl className="kv">
                  {config.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{String(v)}</dd></Fragment>)}
                </dl>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ các bước của lần chạy (nhiều bước)
const StepsCard = memo(function StepsCard({ r }: { r: FaultRunDetail }) {
  const steps = r.steps ?? [];
  return (
    <Card title={`Các bước (${steps.length})`} sub="Mỗi bước có thời gian phát hiện riêng, tính từ lúc gây lỗi của bước đó">
      <StepTimeline steps={steps} total={r.max_total_s ?? undefined} label={`Dòng thời gian lần chạy #${r.id}`} />
      <table className="table" style={{ marginTop: 12 }}>
        <thead><tr><th>#</th><th>Bước</th><th>Trạng thái</th><th className="num">Phát hiện <Help term="detection" /></th><th>Kết thúc</th></tr></thead>
        <tbody>
          {steps.map((s) => (
            <tr key={s.idx}>
              <td>{s.idx + 1}</td>
              <td><b>{s.scenario === "service-stop" ? `dừng ${s.params.service}` : s.scenario}</b> trên {s.host}
                <div className="muted">từ giây {s.start_after_s}, giữ {s.hold_s} s · chờ {s.root_alert}</div></td>
              <td><span className={`badge-sm stp-${s.status}`}>{STEP_STATUS_LABEL[s.status] ?? s.status}</span>
                {s.error && <div className="muted" title={s.error}>{s.error}</div>}</td>
              <td className="num">{s.status === "done" && s.root_detection_s === null ? "Không phát hiện" : sec(s.root_detection_s)}</td>
              <td className="muted">{s.stop_reason ? STOP_REASON_LABEL[s.stop_reason] ?? s.stop_reason : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
});

// ------------------------------------------------------------------ khóa máy: nhả bằng tay khi VM không trả lời
const LocksCard = memo(function LocksCard({ onChange }: { onChange: () => void }) {
  const locks = usePolling(() => ep.listLocks(), [], 5000);
  const [releasing, setReleasing] = useState<HostLock | null>(null);
  if (locks.error && !locks.data) {
    return <Card title="Khóa máy"><ErrorBox>Không tải được khóa máy: {locks.error.message}</ErrorBox></Card>;
  }
  if (!locks.data?.length) return null;  // thẻ chỉ có ý nghĩa khi có máy đang bị khóa
  return (
    <Card title="Khóa máy" sub="Mỗi máy chỉ một lần chạy. Chỉ nhả bằng tay khi VM không trả lời và lần chạy bị kẹt.">
      <table className="table">
        <thead><tr><th>Máy</th><th>Lần chạy</th><th>Từ</th><th /></tr></thead>
        <tbody>
          {locks.data.map((l) => (
            <tr key={l.host}>
              <td><b>{l.host}</b></td>
              <td><Link to={`/kich-ban-loi/${l.fault_run_id}`}>#{l.fault_run_id} {l.case}</Link>
                <div className="muted">{RUN_STATUS_LABEL[l.run_status] ?? l.run_status}</div></td>
              <td className="muted" title={dateTime(l.locked_at)}><Ago at={l.locked_at} /></td>
              <td><button className="btn btn-sm" onClick={() => setReleasing(l)}><Unlock size={14} aria-hidden="true" />Nhả khóa bằng tay</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {releasing && (
        <ReleaseLockDialog lock={releasing} onClose={() => setReleasing(null)}
                           onDone={() => { locks.refresh(); onChange(); }} />
      )}
    </Card>
  );
});

function ReleaseLockDialog({ lock, onClose, onDone }: { lock: HostLock; onClose: () => void; onDone: () => void }) {
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  const toast = useToast();
  async function submit() {
    if (confirm.trim() !== lock.host) throw new Error(`Gõ đúng tên máy "${lock.host}" để xác nhận.`);
    if (reason.trim().length < 3) throw new Error("Ghi lý do (ít nhất 3 ký tự).");
    const r = await ep.releaseLock(lock.host, confirm.trim(), reason.trim());
    toast.success(`Đã nhả khóa ${lock.host}` + (r.cut_steps.length ? `; cắt bước ${r.cut_steps.join(", ")} của lần #${r.fault_run_id}` : ""));
    onDone();
  }
  return (
    <FormModal title={`Nhả khóa máy ${lock.host}`} submitLabel="Nhả khóa" onSubmit={submit} onClose={onClose}>
      <p className="notice warn" style={{ marginTop: 0 }}>
        Portal <b>không</b> gọi VM nên không chắc lỗi đã được gỡ: lỗi còn sót sẽ tự gỡ khi hết thời hạn. Các bước chưa xong
        trên {lock.host} của lần #{lock.fault_run_id} bị đánh dấu lỗi/hủy và lần chạy mất hiệu lực đo.
      </p>
      <Field id="unlock-confirm" label={`Gõ "${lock.host}" để xác nhận`}>
        <input id="unlock-confirm" value={confirm} autoComplete="off" onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <Field id="unlock-reason" label="Lý do">
        <input id="unlock-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)}
               placeholder="vd. VM web treo, SSH quá 15 s" />
      </Field>
    </FormModal>
  );
}
