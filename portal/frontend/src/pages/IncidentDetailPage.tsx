// Chi tiết sự cố (UC06–UC10, FR-P10–P11): trái là thông tin + thao tác + các đợt + dòng thời gian; phải là runbook.
// Quy tắc nghiệp vụ được backend kiểm (BR-01, BR-04); giao diện chỉ bật/tắt nút theo `status` và `can_close`
// và hiện nguyên thông báo lỗi của backend nếu thao tác bị từ chối.
import { Check, CircleCheckBig, ExternalLink } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../api/client";
import * as ep from "../api/endpoints";
import { IncidentStatusBadge, SeverityBadge, TestBadge } from "../components/Badges";
import { Card, Empty, ErrorBox } from "../components/Card";
import { LineChartCard } from "../components/charts";
import { SkeletonTable, SkeletonText } from "../components/Skeleton";
import { LoadFailed, StatusPanel } from "../components/StatusPanel";
import { TextDialog } from "../components/Dialog";
import { useToast } from "../components/Toast";
import { RunbookView } from "../components/RunbookView";
import { ago, dateTime, EVENT_LABEL, time } from "../format";
import { usePolling } from "../hooks/usePolling";
import type { IncidentDetail, IncidentEvent } from "../types";
import { METRICS, type MetricKey } from "./overview/MainChart";
import { useTitle } from "../hooks/useTitle";

type DialogKind = "false_positive" | "close" | null;

export function IncidentDetailPage() {
  const id = Number(useParams().id);
  const validId = Number.isInteger(id) && id > 0;
  const detail = usePolling(() => (validId ? ep.getIncident(id) : Promise.resolve(null)), [id, validId]);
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

  if (!validId) {
    return (
      <div className="page">
        <Breadcrumb />
        <StatusPanel code="404" title="Không tìm thấy sự cố" actions={<Link className="btn btn-primary" to="/su-co">Về danh sách sự cố</Link>}>
          Mã sự cố trên đường dẫn không hợp lệ.
        </StatusPanel>
      </div>
    );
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
                    onFalsePositive={() => setDialog("false_positive")} onClose={() => setDialog("close")} />
          <EpisodesCard inc={inc} />
          <TimelineCard inc={inc} onNote={(text) => act(() => ep.addNote(inc.id, text), "Đã thêm ghi chú")} />
        </div>
        <div className="col">
          <IncidentContextChart inc={inc} />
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
      {dialog === "close" && (
        <TextDialog title="Đóng sự cố" label="Kết luận" minLength={5} submitLabel="Đóng sự cố"
                    hint="Nguyên nhân, cách xử lý, có cần chỉnh ngưỡng/runbook không. Sự cố đã đóng không mở lại được."
                    onSubmit={(text) => act(() => ep.closeIncident(inc.id, text), `Đã đóng sự cố #${inc.id}`)} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

function defaultMetricForAlert(alertname: string): MetricKey {
  const lower = alertname.toLowerCase();
  if (lower.includes("mem")) return "memory";
  if (lower.includes("latency") || lower.includes("slow") || lower.includes("probe")) return "latency";
  if (lower.includes("nginx") || lower.includes("service") || lower.includes("error") || lower.includes("endpoint")) return "requests";
  return "cpu";
}

function IncidentContextChart({ inc }: { inc: IncidentDetail }) {
  const [metric, setMetric] = useState<MetricKey>(() => defaultMetricForAlert(inc.alertname));
  useEffect(() => {
    setMetric(defaultMetricForAlert(inc.alertname));
  }, [inc.alertname]);

  const host = inc.host ?? undefined;
  const openedMs = new Date(inc.opened_at).getTime();
  const isHistorical = inc.status === "closed" || (Number.isFinite(openedMs) && Date.now() - openedMs > 50 * 60 * 1000);
  const hosts = usePolling(() => (host && isHistorical ? ep.listHosts() : Promise.resolve(null)), [host, isHistorical], 300000);
  const hostId = hosts.data?.find((h) => h.name === host)?.id;

  const customWindow = (() => {
    if (!Number.isFinite(openedMs)) return null;
    const startMs = openedMs - 30 * 60 * 1000;
    const endMs = inc.closed_at ? Math.min(Date.now(), new Date(inc.closed_at).getTime() + 15 * 60 * 1000) : Math.min(Date.now(), openedMs + 2 * 3600 * 1000);
    if (endMs <= startMs || endMs - startMs > 15 * 86400 * 1000) return null;
    return { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() };
  })();

  const liveSeries = usePolling(
    () => (host && !isHistorical ? ep.getOverviewSeries("1h", { host }) : Promise.resolve(null)),
    [host, isHistorical],
    15000,
  );
  const histSeries = usePolling(
    () => (hostId && isHistorical && customWindow ? ep.getHostMetrics(hostId, "custom", customWindow) : Promise.resolve(null)),
    [hostId, isHistorical, customWindow?.start, customWindow?.end],
    60000,
  );

  if (!host) return null;

  if (isHistorical && histSeries.data && histSeries.data.series.length > 0) {
    const keyMap: Record<MetricKey, string> = { cpu: "cpu", memory: "memory", requests: "network_rx", latency: "network_tx" };
    const chosen = histSeries.data.series.filter((s) => s.metric === keyMap[metric]);
    const displaySeries = chosen.length > 0 ? chosen : histSeries.data.series.filter((s) => s.metric === "cpu");
    if (displaySeries.length === 0) return null;
    const unit = displaySeries[0].unit;
    return (
      <Card
        title={`Chỉ số máy ${host} quanh thời điểm sự cố`}
        sub={`Từ ${time(customWindow?.start)} tới ${time(customWindow?.end)}`}
      >
        <LineChartCard series={displaySeries} unit={unit} label={`Biểu đồ máy ${host} quanh sự cố`} />
      </Card>
    );
  }

  if (!liveSeries.data || !liveSeries.data.metrics_available) return null;
  const m = METRICS.find((x) => x.key === metric)!;
  const set = liveSeries.data[metric];
  if (!set || set.series.length === 0) return null;

  return (
    <Card
      title={`Chỉ số máy ${host} (1 giờ qua)`}
      sub="Ngữ cảnh thực tế quanh sự cố để đối chiếu khi xử lý"
      actions={
        <div className="chart-tabs" role="group" aria-label="Chọn chỉ số sự cố">
          {METRICS.map((x) => (
            <button key={x.key} type="button" aria-pressed={x.key === metric}
                    className={x.key === metric ? "active" : ""} onClick={() => setMetric(x.key)}>
              {x.label}
            </button>
          ))}
        </div>
      }
    >
      <LineChartCard series={set.series} unit={m.unit} label={`Biểu đồ ${m.label} của ${host}`} />
    </Card>
  );
}

function Breadcrumb({ name }: { name?: string }) {
  return (
    <div className="toolbar">
      <div className="breadcrumb"><Link to="/su-co">Sự cố</Link> › <strong>{name ?? "Chi tiết"}</strong></div>
    </div>
  );
}

function InfoCard({ inc, error, onAck, onFalsePositive, onClose }: {
  inc: IncidentDetail; error: string | null; onAck: () => void; onFalsePositive: () => void; onClose: () => void;
}) {
  const closed = inc.status === "closed";
  return (
    <section className="card" aria-label="Thông tin sự cố">
      <div className="incident-head">
        <SeverityBadge severity={inc.severity} />
        <h1>{inc.alertname}</h1>
        <IncidentStatusBadge status={inc.status} firing={inc.firing} />
        {inc.is_false_positive && <span className="badge-sm st-firing">báo giả</span>}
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
        {inc.is_false_positive && <><dt>Lý do báo giả</dt><dd>{inc.false_positive_reason}</dd></>}
        {closed && <><dt>Đóng</dt><dd>{inc.closed_by ?? "—"}, {dateTime(inc.closed_at)}</dd>
                     <dt>Kết luận</dt><dd>{inc.conclusion}</dd></>}
      </dl>
      {!closed && (
        <div className="actions">
          <button className="btn btn-primary" onClick={onAck} disabled={inc.status !== "open"}><Check size={15} aria-hidden="true" />Xác nhận</button>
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
        <p className="notice warn">Cảnh báo vẫn đang firing nên chưa đóng được (BR-01). Chờ cảnh báo hết, hoặc đánh dấu báo giả nếu không có vấn đề thật.</p>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
    </section>
  );
}

function EpisodesCard({ inc }: { inc: IncidentDetail }) {
  return (
    <Card title="Các đợt cảnh báo" sub="Mỗi lần cảnh báo bắn → hết là một đợt; cùng cảnh báo bắn lại khi sự cố chưa đóng được gộp vào đây">
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>#</th><th>Trạng thái</th><th>Prometheus bắn</th><th>Portal nhận</th><th>Hết lúc</th></tr></thead>
          <tbody>
            {inc.episodes.map((e, i) => (
              <tr key={e.id}>
                <td>{i + 1}</td>
                <td><span className={`badge-sm ${e.status === "firing" ? "st-firing" : "st-closed"}`}>{e.status === "firing" ? "firing" : "resolved"}</span></td>
                <td className="nowrap">{time(e.starts_at)}</td>
                <td className="nowrap">{time(e.first_received_at)}</td>
                <td>{e.resolved_received_at ? time(e.resolved_received_at) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** "Do kịch bản lỗi #N gây ra lúc …" với giờ theo trình duyệt (backend lưu nội dung kèm giờ UTC làm dự phòng). */
function FaultRunLine({ e }: { e: IncidentEvent }) {
  const d = e.data!;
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
            <div><b>{EVENT_LABEL[e.type] ?? e.type}</b> <span className="when">· {e.user ?? "hệ thống"} · {dateTime(e.at)}</span></div>
            {e.type === "fault_run" && e.data ? <FaultRunLine e={e} />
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
