// Chi tiết sự cố (UC06–UC10, UC19–UC20, FR-P10–P11, FR-P19–P21): trái là thông tin + người phụ trách + SLA + thao tác
// + các đợt + dòng thời gian; phải là runbook.
// Quy tắc nghiệp vụ được backend kiểm (BR-01, BR-04, BR-10–BR-12); giao diện chỉ bật/tắt nút theo `status`, `can_close`
// và hiện nguyên thông báo lỗi của backend nếu thao tác bị từ chối.
import { Check, CircleCheckBig, ExternalLink, Hand, Play, UserPlus, UserX } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../api/client";
import * as ep from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { FalsePositiveBadge, FiringState, IncidentStatusBadge, SeverityBadge, TestBadge } from "../components/Badges";
import { Card, Empty, ErrorBox } from "../components/Card";
import { SkeletonChart, SkeletonTable, SkeletonText } from "../components/Skeleton";
import { LoadFailed } from "../components/StatusPanel";
import { Assignee, SlaTile, useNow } from "../components/Sla";
import { FormModal } from "../components/Modal";
import { LineChartCard, type ChartMarker } from "../components/charts";
import { METRIC_TITLE } from "./hosts/HostShared";
import { TextDialog } from "../components/Dialog";
import { useToast } from "../components/Toast";
import { RunbookView } from "../components/RunbookView";
import { ago, dateTime, EVENT_LABEL, FIRING_TEXT, time } from "../format";
import { usePolling } from "../hooks/usePolling";
import type { AssignEventData, FaultRunEventData, IncidentDetail, IncidentEvent, IncidentMetrics, MetricSeries } from "../types";
import { useTitle } from "../hooks/useTitle";

type DialogKind = "false_positive" | "close" | "assign" | null;

export function IncidentDetailPage() {
  const id = Number(useParams().id);
  const detail = usePolling(() => ep.getIncident(id), [id]);
  useTitle(detail.data ? `Sự cố #${id} ${detail.data.alertname}` : `Sự cố #${id}`);
  const alertname = detail.data?.alertname;
  const runbook = usePolling(() => (alertname ? ep.getRunbook(alertname) : Promise.resolve(null)), [alertname], 300000);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  // Lỗi hiện tại chỗ (thẻ thông tin hoặc hộp thoại) để người dùng đọc kỹ; thành công báo bằng toast
  async function act(fn: () => Promise<unknown>, ok: string) {
    setError(null);
    try {
      await fn();
      toast.success(ok);
      detail.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Không thực hiện được");
      throw err;
    }
  }

  if (detail.error && !detail.data) {
    return (
      <div className="page">
        <Breadcrumb />
        <LoadFailed error={detail.error} what="sự cố" back="/su-co" backLabel="Về danh sách sự cố" />
      </div>
    );
  }
  const inc = detail.data;
  if (!inc) {
    return (
      <div className="page">
        <Breadcrumb />
        <div className="grid-2">
          <div className="col">
            <section className="card"><SkeletonText lines={6} label="Đang tải sự cố" /></section>
            <section className="card"><SkeletonTable rows={3} cols={4} /></section>
          </div>
          <div className="col"><section className="card"><SkeletonText lines={10} /></section></div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <Breadcrumb name={`#${inc.id} ${inc.alertname}`} />
      <div className="grid-2">
        <div className="col">
          <InfoCard inc={inc} error={error} onAck={() => act(() => ep.acknowledge(inc.id), `Đã xác nhận sự cố #${inc.id}`).catch(() => null)}
                    onFalsePositive={() => setDialog("false_positive")} onClose={() => setDialog("close")}
                    onStart={() => act(() => ep.startIncident(inc.id), `Sự cố #${inc.id} chuyển sang đang xử lý`).catch(() => null)}
                    onAssign={(uid, msg) => act(() => ep.assignIncident(inc.id, uid), msg).catch(() => null)}
                    onAssignOther={() => setDialog("assign")} />
          <MetricsCard inc={inc} />
          <RelatedCard inc={inc} />
          <EpisodesCard inc={inc} />
          <TimelineCard inc={inc} onNote={(text) => act(() => ep.addNote(inc.id, text), "Đã thêm ghi chú")} />
        </div>
        <div className="col">
          <Card title="Runbook" sub={inc.runbook ? inc.runbook.title : undefined}
                actions={<Link className="btn" to={`/runbook?alert=${inc.alertname}`}>Mở trang runbook</Link>}>
            {!inc.runbook && <Empty>Chưa có runbook cho {inc.alertname}.</Empty>}
            {inc.runbook && !runbook.data && <SkeletonText lines={8} label="Đang tải runbook" />}
            {runbook.data && <RunbookView runbook={runbook.data} />}
          </Card>
        </div>
      </div>
      {dialog === "false_positive" && (
        <TextDialog title="Đánh dấu báo giả" label="Lý do (bắt buộc)" minLength={5} submitLabel="Đánh dấu báo giả"
                    hint="Ghi rõ vì sao không có vấn đề thật, vd. tải đột biến ngắn hợp lệ, ngưỡng còn tạm thời… Dùng để rà soát ngưỡng."
                    onSubmit={(text) => act(() => ep.markFalsePositive(inc.id, text), `Đã đánh dấu sự cố #${inc.id} là báo giả`)} onClose={() => setDialog(null)} />
      )}
      {dialog === "assign" && (
        <AssignDialog inc={inc} onClose={() => setDialog(null)}
                      onSubmit={async (uid, note, name) => {
                        await ep.assignIncident(inc.id, uid, note);
                        toast.success(`Đã giao sự cố #${inc.id} cho ${name}`);
                        detail.refresh();
                      }} />
      )}
      {dialog === "close" && (
        <TextDialog title="Đóng sự cố" label="Kết luận" minLength={5} submitLabel="Đóng sự cố"
                    hint="Nguyên nhân, cách xử lý, có cần chỉnh ngưỡng/runbook không. Sự cố đã đóng không mở lại được."
                    onSubmit={(text) => act(() => ep.closeIncident(inc.id, text), `Đã đóng sự cố #${inc.id}`)} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

function Breadcrumb({ name }: { name?: string }) {
  return (
    <div className="toolbar">
      <div className="breadcrumb"><Link to="/su-co">Sự cố</Link> › <strong>{name ?? "Chi tiết"}</strong></div>
    </div>
  );
}

function InfoCard({ inc, error, onAck, onFalsePositive, onClose, onStart, onAssign, onAssignOther }: {
  inc: IncidentDetail; error: string | null; onAck: () => void; onFalsePositive: () => void; onClose: () => void;
  onStart: () => void; onAssign: (userId: number | null, okMessage: string) => void; onAssignOther: () => void;
}) {
  const closed = inc.status === "closed";
  const { user } = useAuth();
  const now = useNow();
  const mine = !!user && inc.assignee?.id === user.id;
  return (
    <section className="card" aria-label="Thông tin sự cố">
      <div className="incident-head">
        <SeverityBadge severity={inc.severity} />
        <h1>{inc.alertname}</h1>
        <IncidentStatusBadge status={inc.status} firing={inc.firing} />
        <FalsePositiveBadge on={inc.is_false_positive} />
        <TestBadge runId={inc.fault_run_id} />
      </div>
      {inc.summary && <p className="muted" style={{ margin: "8px 0 0" }}>{inc.summary}</p>}
      <dl className="kv">
        <dt>Máy / instance</dt><dd>{inc.host ?? "—"} · {inc.instance}{inc.service ? ` · ${inc.service}` : ""}</dd>
        {inc.fault_run_id !== null && (
          <><dt>Nguồn</dt><dd><Link to={`/kich-ban-loi/${inc.fault_run_id}`}>Kịch bản lỗi #{inc.fault_run_id}</Link>
            {" "}<span className="muted">(thử nghiệm: phát hiện đúng, không phải báo giả)</span></dd></>
        )}
        <dt>Mở lúc</dt><dd>{dateTime(inc.opened_at)} ({ago(inc.opened_at)})</dd>
        <dt>Xác nhận</dt><dd>{inc.acknowledged_at ? `${inc.acknowledged_by ?? "—"}, ${dateTime(inc.acknowledged_at)}` : "Chưa"}</dd>
        {inc.in_progress_at && <><dt>Bắt đầu xử lý</dt><dd>{inc.in_progress_by ?? "—"}, {dateTime(inc.in_progress_at)}</dd></>}
        {inc.resolved_at && !inc.firing && <><dt>Hết cảnh báo</dt><dd>{dateTime(inc.resolved_at)}</dd></>}
        {inc.is_false_positive && <><dt>Lý do báo giả</dt><dd>{inc.false_positive_reason}</dd></>}
        {closed && <><dt>Đóng</dt><dd>{inc.closed_by ?? "—"}, {dateTime(inc.closed_at)}</dd>
                     <dt>Kết luận</dt><dd>{inc.conclusion}</dd></>}
      </dl>
      <div className="owner-strip" aria-label="Người phụ trách">
        <span className="label">Người phụ trách</span>
        <Assignee user={inc.assignee} me={user?.id} />
        {inc.assigned_at && <span className="muted">từ {time(inc.assigned_at)}</span>}
        <span className="spacer" />
        {!closed && user && !mine && (
          <button className="btn btn-sm btn-primary" onClick={() => onAssign(user.id, `Bạn đã nhận xử lý sự cố #${inc.id}`)}>
            <Hand size={14} aria-hidden="true" />Nhận xử lý</button>
        )}
        {!closed && <button className="btn btn-sm" onClick={onAssignOther}><UserPlus size={14} aria-hidden="true" />Giao cho…</button>}
        {!closed && inc.assignee && (
          <button className="btn btn-sm" onClick={() => onAssign(null, `Đã bỏ giao sự cố #${inc.id}`)}>
            <UserX size={14} aria-hidden="true" />Bỏ giao</button>
        )}
      </div>
      <div className="sla-tiles">
        <SlaTile title="Xác nhận (TTA)" sla={inc.sla?.ack} doneS={inc.tta_s} openedAt={inc.opened_at} now={now} severity={inc.severity} />
        <SlaTile title="Khắc phục (TTR)" sla={inc.sla?.resolve} doneS={inc.ttr_s} openedAt={inc.opened_at} now={now} severity={inc.severity} />
      </div>
      {!closed && (
        <div className="actions">
          <button className="btn btn-primary" onClick={onAck} disabled={inc.status !== "open"}><Check size={15} aria-hidden="true" />Xác nhận</button>
          <button className="btn" onClick={onStart} disabled={inc.status === "in_progress"}><Play size={15} aria-hidden="true" />Bắt đầu xử lý</button>
          <button className="btn" onClick={onFalsePositive} disabled={inc.is_false_positive}>Đánh dấu báo giả</button>
          <button className="btn" onClick={onClose} disabled={!inc.can_close}><CircleCheckBig size={15} aria-hidden="true" />Đóng sự cố</button>
          {inc.grafana_url && (
            <a className="btn" href={inc.grafana_url} target="_blank" rel="noreferrer">
              Mở Grafana <ExternalLink size={13} strokeWidth={1.5} style={{ verticalAlign: -2 }} />
            </a>
          )}
        </div>
      )}
      {!closed && !inc.can_close && (
        <p className="notice warn">Cảnh báo vẫn đang kích hoạt nên chưa đóng được (BR-01). Chờ cảnh báo hết, hoặc đánh dấu báo giả nếu không có vấn đề thật.</p>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
    </section>
  );
}

function EpisodesCard({ inc }: { inc: IncidentDetail }) {
  return (
    <Card title="Các đợt cảnh báo" sub="Mỗi lần cảnh báo kích hoạt → hết là một đợt; cùng cảnh báo kích hoạt lại khi sự cố chưa đóng được gộp vào đây">
      <table className="table">
        <thead><tr><th>#</th><th>Trạng thái</th><th>Kích hoạt lúc</th><th>Portal nhận</th><th>Hết lúc</th></tr></thead>
        <tbody>
          {inc.episodes.map((e, i) => (
            <tr key={e.id}>
              <td>{i + 1}</td>
              <td>{e.status === "firing" ? <FiringState /> : <span className="badge-sm st-closed">{FIRING_TEXT.off}</span>}</td>
              <td className="nowrap">{time(e.starts_at)}</td>
              <td className="nowrap">{time(e.first_received_at)}</td>
              <td>{e.resolved_received_at ? time(e.resolved_received_at) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** "Do kịch bản lỗi #N gây ra lúc …" với giờ theo trình duyệt (backend lưu nội dung kèm giờ UTC làm dự phòng). */
function FaultRunLine({ e }: { e: IncidentEvent }) {
  const d = e.data as FaultRunEventData;
  return (
    <div className="content">
      Do <Link to={`/kich-ban-loi/${d.fault_run_id}`}>kịch bản lỗi #{d.fault_run_id}</Link> ({d.case})
      {" "}gây ra lúc {dateTime(d.injected_at)}
    </div>
  );
}

function TimelineCard({ inc, onNote }: { inc: IncidentDetail; onNote: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onNote(text.trim());
      setText("");
    } catch {
      /* lỗi đã hiện ở thẻ thông tin */
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Dòng thời gian" sub="Mọi thao tác đều ghi người thực hiện và thời điểm">
      <ol className="timeline">
        {inc.events.map((e) => (
          <li key={e.id} className={`ev-${e.type}`}>
            <div><b>{EVENT_LABEL[e.type] ?? e.type}</b> <span className="when">· {e.user ?? "hệ thống"} · {dateTime(e.at)}</span>
              {e.data && "bulk" in e.data && e.data.bulk && <span className="badge-sm st-closed tag">hàng loạt</span>}
              {e.data && "reconciled" in e.data && e.data.reconciled && <span className="badge-sm st-test tag">đối soát bảo trì</span>}</div>
            {e.type === "fault_run" && e.data ? <FaultRunLine e={e} />
              : e.type === "assigned" && e.data ? <AssignLine e={e} />
              : e.content && <div className="content">{e.content}</div>}
          </li>
        ))}
      </ol>
      {inc.status !== "closed" && (
        <form className="note-form" onSubmit={submit} aria-label="Thêm ghi chú">
          <textarea aria-label="Ghi chú" rows={3} placeholder="Ghi lại bước kiểm tra, kết quả, lệnh đã chạy…" value={text}
                    onChange={(e) => setText(e.target.value)} maxLength={5000} />
          <div className="actions">
            <button className="btn btn-primary" type="submit" disabled={busy || !text.trim()}>{busy ? "Đang lưu…" : "Thêm ghi chú"}</button>
          </div>
        </form>
      )}
    </Card>
  );
}

/** "op1 nhận xử lý", "op1 giao cho op2: lời nhắn", "op1 bỏ giao (trước đó: op2)". */
function AssignLine({ e }: { e: IncidentEvent }) {
  const d = e.data as AssignEventData;
  const who = e.user ?? "hệ thống";
  const text = d.to_user === null ? `${who} bỏ giao${d.from_user ? ` (trước đó: ${d.from_user})` : ""}`
    : d.to_user === e.user ? `${who} nhận xử lý${d.from_user ? ` (thay ${d.from_user})` : ""}`
    : `${who} giao cho ${d.to_user}`;
  return <div className="content">{text}{e.content ? `: ${e.content}` : ""}</div>;
}

function AssignDialog({ inc, onSubmit, onClose }: {
  inc: IncidentDetail; onSubmit: (userId: number, note: string, name: string) => Promise<void>; onClose: () => void;
}) {
  const users = usePolling(() => ep.listAssignable(), [], 300000);
  const [picked, setPicked] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const name = users.data?.find((u) => u.id === picked)?.username ?? "";
  return (
    <FormModal title={`Giao sự cố #${inc.id}`} submitLabel="Giao" onClose={onClose}
               onSubmit={async () => {
                 if (picked === null) throw new Error("Chọn một người");
                 await onSubmit(picked, note.trim(), name);
               }}>
      <div className="field">
        <label>Giao cho</label>
        {!users.data ? <SkeletonText lines={3} label="Đang tải danh sách người dùng" /> : (
          <div className="user-pick" role="radiogroup" aria-label="Người nhận">
            {users.data.map((u) => (
              <label key={u.id}>
                <input type="radio" name="assignee" checked={picked === u.id} onChange={() => setPicked(u.id)}
                       disabled={u.id === inc.assignee?.id} />
                <Assignee user={u} />
                {u.id === inc.assignee?.id && <span className="muted">(đang phụ trách)</span>}
              </label>
            ))}
          </div>
        )}
        {inc.status === "open" && <small className="muted">Sự cố đang mở: giao việc sẽ ghi luôn mốc xác nhận (BR-11).</small>}
      </div>
      <div className="field">
        <label htmlFor="assign-note">Lời nhắn (không bắt buộc)</label>
        <textarea id="assign-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </FormModal>
  );
}

// ------------------------------------------------------------------ chỉ số quanh sự cố (UC22), sự cố liên quan (BR-13)
const MARKER_TONE: Record<string, ChartMarker["tone"]> = { opened: "bad", episode_firing: "bad", resolved: "ok", closed: "ok" };

function MetricsCard({ inc }: { inc: IncidentDetail }) {
  // Hỏi lại thưa hơn trang (1 phút); vạch mốc đổi khi trạng thái sự cố đổi
  const metrics = usePolling(() => ep.getIncidentMetrics(inc.id), [inc.id, inc.status, inc.firing], 60000);
  return (
    <Card title="Chỉ số quanh sự cố" sub="Từ 15 phút trước lúc mở tới 15 phút sau khi hết cảnh báo; vùng tô: từ lúc mở tới lúc hết cảnh báo">
      <IncidentCharts data={metrics.data} error={metrics.error} />
    </Card>
  );
}

function IncidentCharts({ data, error }: { data: IncidentMetrics | null; error: Error | null }) {
  const { markers, band, range, groups } = useMemo(() => {
    if (!data) return { markers: [], band: null, range: null, groups: [] as [string, MetricSeries[]][] };
    const ms = (iso: string) => new Date(iso).getTime();
    const mk: ChartMarker[] = data.markers.map((x) => ({ at: ms(x.at), label: x.label, tone: MARKER_TONE[x.kind] ?? "muted" }));
    const open = data.markers.find((x) => x.kind === "opened");
    const end = data.markers.find((x) => x.kind === "resolved");
    const bandRange: [number, number] = [open ? ms(open.at) : ms(data.start), end ? ms(end.at) : ms(data.end)];
    const g = new Map<string, MetricSeries[]>();
    for (const s of data.series) g.set(s.metric, [...(g.get(s.metric) ?? []), s]);
    const span: [number, number] = [ms(data.start), ms(data.end)];
    return { markers: mk, band: bandRange, range: span, groups: [...g.entries()] };
  }, [data]);
  if (error) return <ErrorBox>Không tải được chỉ số: {error.message}</ErrorBox>;
  if (!data) return <SkeletonChart label="Đang tải biểu đồ quanh sự cố" />;
  if (!data.metrics_available) return <p className="notice info">Không đọc được Prometheus nên chưa vẽ được biểu đồ; phần còn lại của sự cố vẫn dùng bình thường.</p>;
  if (groups.length === 0) return <Empty>Không có dữ liệu chỉ số trong khoảng này.</Empty>;
  return (
    <>
      {data.truncated && <p className="notice info">Sự cố kéo dài hơn 24 giờ: chỉ vẽ 24 giờ cuối.</p>}
      <div className="incident-charts">
        {groups.map(([metric, series]) => {
          const [title, unit] = METRIC_TITLE[metric] ?? [metric, series[0].unit];
          return (
            <div key={metric}>
              <div className="mini-title">{title}</div>
              <LineChartCard series={series} unit={unit} label={`${title} quanh sự cố`} markers={markers} band={band} range={range} alwaysThreshold />
            </div>
          );
        })}
      </div>
    </>
  );
}

function offsetText(s: number): string {
  const m = Math.round(Math.abs(s) / 60);
  if (m === 0) return "cùng lúc";
  return `${s < 0 ? "−" : "+"}${m} phút`;
}

function RelatedCard({ inc }: { inc: IncidentDetail }) {
  const items = inc.related ?? [];
  if (items.length === 0) return null;
  return (
    <Card title="Sự cố liên quan" sub={`Cùng máy ${inc.host ?? ""}, mở cách nhau tối đa 10 phút. Chỉ để tham khảo, không gộp.`}>
      <ul className="related-list">
        {items.map((r) => (
          <li key={r.id}>
            <span className="offset nowrap">{offsetText(r.offset_s)}</span>
            <SeverityBadge severity={r.severity} />
            <Link to={`/su-co/${r.id}`}><b>#{r.id} {r.alertname}</b></Link>
            <span className="muted">{r.service ?? r.instance}</span>
            <span className="spacer" />
            <IncidentStatusBadge status={r.status} firing={r.firing} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
