// Báo cáo một lần chạy đã kết thúc: kết luận, ảnh hưởng, cảnh báo theo vai trò, dòng thời gian, khuyến nghị theo luật.
// ReportBody dùng chung cho trang báo cáo và trang so sánh. In bằng print CSS (styles/print.css).
import { Download, GitCompare, Printer } from "lucide-react";
import { Fragment } from "react";
import { Link, useParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { useAuth } from "../../auth/AuthContext";
import { Card, Empty } from "../../components/Card";
import { SkeletonText } from "../../components/Skeleton";
import { LoadFailed } from "../../components/StatusPanel";
import { Help } from "../../components/Term";
import { useToast } from "../../components/Toast";
import { dateTime, MODE_LABEL, ROLE_LABEL, runCaseName, STEP_STATUS_LABEL, stepLabel, STOP_REASON_LABEL } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import { useTitle } from "../../hooks/useTitle";
import type { FaultRunReport, ImpactMetric } from "../../types";
import { FewBadge, RunStatus, sec } from "./common";
import { RerunButton } from "./Rerun";
import { baselineNote, gapNote, impactValue, LEVEL_LABEL } from "./RunMonitor";

const ONCE = 3_600_000;  // lần chạy đã kết thúc: báo cáo gần như không đổi, không cần tải lại liên tục
const VERDICT: Record<FaultRunReport["conclusion"]["verdict"], [string, string]> = {
  detected: ["Phát hiện được", "st-closed"], not_detected: ["Không phát hiện đủ", "st-open"], invalid: ["Không hợp lệ", "st-firing"],
  aborted: ["Bị hủy giữa chừng", "st-open"], failed: ["Không hoàn tất", "st-open"],
};
const ROLES = ["root", "expected", "extra", "unrelated"] as const;

export const useReport = (id: number | null) => usePolling(() => (id ? ep.getRunReport(id) : Promise.resolve(null)), [id], ONCE);

export function RunReportPage() {
  const id = Number(useParams().id);
  const rep = useReport(id);
  const isAdmin = useAuth().user?.role === "admin";
  const toast = useToast();
  const r = rep.data;
  useTitle(r ? `Báo cáo #${id} ${runCaseName(r.run)}` : `Báo cáo #${id}`);
  if (rep.error && !r) {
    return <div className="page"><LoadFailed error={rep.error} what="báo cáo" back={`/kich-ban-loi/${id}`} backLabel="Về lần chạy" /></div>;
  }
  async function save() {
    try {
      await ep.downloadRunReport(id);
    } catch (e) {
      toast.error(`Không tải được báo cáo: ${e instanceof Error ? e.message : "lỗi không xác định"}`);
    }
  }
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/kich-ban-loi">Kịch bản lỗi</Link> › <Link to={`/kich-ban-loi/${id}`}>#{id}</Link> › <strong>Báo cáo</strong></div>
        <div className="spacer" />
        {r && isAdmin && <RerunButton run={r.run} />}
        <Link className="btn" to={`/kich-ban-loi/so-sanh?a=${id}`}><GitCompare size={15} aria-hidden="true" />So sánh</Link>
        <button className="btn" disabled={!r} onClick={() => void save()}><Download size={15} aria-hidden="true" />Tải Markdown</button>
        <button className="btn btn-primary" disabled={!r} onClick={() => window.print()}><Printer size={15} aria-hidden="true" />In</button>
      </div>
      {!r ? <section className="card"><SkeletonText lines={10} label="Đang tải báo cáo" /></section> : (
        <>
          <header className="report-head">
            <h1>Báo cáo lần chạy #{r.run.id}: {runCaseName(r.run)}</h1>
            <p className="muted">Tạo lúc {dateTime(r.generated_at)} · người chạy {r.run.requested_by ?? "—"}</p>
          </header>
          <ReportBody rep={r} />
        </>
      )}
    </div>
  );
}

/** Câu của luật viết `for`, `group_wait` bằng dấu nháy ngược (dùng chung với bản Markdown): trên trang hiện thành <code>. */
function Text({ children }: { children: string }) {
  return <>{children.split("`").map((t, i) => (i % 2 ? <code key={i}>{t}</code> : t))}</>;
}

const orNoData = (x: ImpactMetric, v: number | null) => (v === null ? "không có số liệu" : impactValue(x, v));

export function ReportBody({ rep }: { rep: FaultRunReport }) {
  const { run: r, impact, conclusion } = rep;
  const [verdict, tone] = VERDICT[conclusion.verdict];
  const invalid = r.valid ? [] : r.invalid_reasons.filter((x) => !rep.abort_reason || !x.includes(rep.abort_reason));  // lý do hủy đã hiện riêng
  return (
    <div className="col report">
      <Card title="Kết luận">
        <p className="report-verdict"><span className={`badge-sm ${tone}`}>{verdict}</span> {conclusion.text}</p>
        {rep.abort_reason && <p className="notice danger"><b>Lý do bị hủy:</b> {rep.abort_reason}</p>}
        {invalid.length > 0 && <p className="notice warn">Không hợp lệ: {invalid.join("; ")}</p>}
        <dl className="kv">
          <dt>Trạng thái</dt><dd><RunStatus r={r} /></dd>
          <dt>Chế độ <Help term="mode" /></dt><dd>{MODE_LABEL[r.mode ?? "measure"]}</dd>
          <dt>Gây lỗi (T0) <Help term="t0" /></dt><dd>{dateTime(r.injected_at)}</dd>
          <dt>Gỡ lỗi</dt><dd>{dateTime(r.recovered_at)}{r.stop_reason ? ` (${STOP_REASON_LABEL[r.stop_reason] ?? r.stop_reason})` : ""}</dd>
          <dt>Phát hiện <Help term="detection" /></dt><dd>{sec(r.root_detection_s)}{rep.reference && <span className="muted"> · TB GĐ3 {sec(rep.reference.mean)}</span>}</dd>
          <dt>Resolved sau khi gỡ <Help term="resolved" /></dt><dd>{sec(r.root_resolved_s)}</dd>
          {rep.samples !== null && <><dt>Số mẫu (n) <Help term="few" /></dt><dd>n = {rep.samples} <FewBadge n={rep.samples} /></dd></>}
          {r.note && <><dt>Ghi chú</dt><dd>{r.note}</dd></>}
        </dl>
        {(r.steps?.length ?? 0) > 1 && (
          <table className="table" aria-label="Các bước">
            <thead><tr><th>#</th><th>Bước</th><th>Trạng thái</th><th className="num">Phát hiện</th><th>Kết thúc</th></tr></thead>
            <tbody>{r.steps!.map((s) => (
              <tr key={s.idx}><td>{s.idx + 1}</td><td>{stepLabel(s)}</td><td>{STEP_STATUS_LABEL[s.status] ?? s.status}</td><td className="num">{sec(s.root_detection_s)}</td>
                <td className="muted">{s.stop_reason ? STOP_REASON_LABEL[s.stop_reason] ?? s.stop_reason : "—"}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>

      <Card title="Ảnh hưởng người dùng" sub={impact.source_note}>
        <p className="report-score">
          {impact.score === null ? "Không có số liệu" : (
            <><b>{Math.round(impact.score)}</b>/100 · mức {impact.level ? LEVEL_LABEL[impact.level] : "—"} <span className="muted">(điểm tệ nhất)</span></>
          )} <Help term="impact" />
        </p>
        {impact.source !== "none" && gapNote(impact) && <p className="notice warn">{gapNote(impact)}</p>}
        {impact.source !== "none" && baselineNote(impact) && <p className="notice warn">{baselineNote(impact)}</p>}
        {(impact.floor_reasons?.length ?? 0) > 0 && <p className="notice warn">Áp sàn 70 điểm vì {impact.floor_reasons!.join("; ")}. <Help term="floor" /></p>}
        {(impact.shared_with?.length ?? 0) > 0 && (
          <p className="notice info">Trùng hoặc sát thời gian với lần chạy {impact.shared_with!.map((i) => `#${i}`).join(", ")}: điểm tính chung toàn lab.</p>
        )}
        {impact.source !== "none" && impact.metrics.length > 0 && (
          <table className="table" aria-label="Chỉ số ảnh hưởng">
            <thead><tr><th>Chỉ số</th><th className="num">Trước khi gây lỗi</th><th className="num">Tệ nhất</th></tr></thead>
            <tbody>{impact.metrics.map((x) => (
              <tr key={x.key}><td>{x.title}{x.key === "latency_p95" && <> <Help term="latency_p95" /></>}</td><td className="num">{orNoData(x, x.baseline)}</td><td className="num">{orNoData(x, x.worst)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>

      <Card title="Cảnh báo theo vai trò" sub="Thời gian tính từ lúc gây lỗi (T1 − T0)" help="roles">
        <dl className="kv report-roles">
          {ROLES.map((role) => {
            const got = rep.alerts.filter((a) => a.role === role);
            return (
              <Fragment key={role}>
                <dt><span className={`role role-${role}`}>{ROLE_LABEL[role]}</span> {got.length}</dt>
                <dd>{got.length ? got.map((a) => `${a.alertname} (${a.instance ?? a.host ?? "?"}) ${sec(a.delay_s)}`).join(" · ") : <span className="muted">không có</span>}</dd>
              </Fragment>
            );
          })}
        </dl>
      </Card>

      <Card title="Khuyến nghị" sub="Sinh theo luật cố định từ số liệu của lần chạy này, không dùng AI">
        <ol className="rec-list" aria-label="Danh sách khuyến nghị">
          {rep.recommendations.map((x) => (
            <li key={x.rule}>
              <b><Text>{x.title}</Text></b>{x.general && <span className="badge-sm st-test" title="Chỉ dùng khi lần chạy chưa đủ 3 khuyến nghị từ số liệu">luật chung</span>}
              <div><Text>{x.advice}</Text></div>
              <div className="muted">Bằng chứng: <Text>{x.evidence}</Text></div>
              <div className="muted">Luật <code>{x.rule}</code>: <Text>{x.condition}</Text></div>
            </li>
          ))}
        </ol>
        {rep.omitted_rules.length > 0 && <p className="muted hint">Luật khác cũng khớp: {rep.omitted_rules.join(", ")}.</p>}
      </Card>

      <Card title="Dòng thời gian">
        {rep.timeline.length === 0 ? <Empty>Không có sự kiện nào.</Empty> : (
          <table className="table" aria-label="Dòng thời gian">
            <thead><tr><th>Thời điểm</th><th>Sự kiện</th></tr></thead>
            <tbody>{rep.timeline.map((e) => (
              <tr key={e.id}><td className="nowrap muted">{dateTime(e.at)}</td>
                <td><b>{e.title}</b>{e.detail && <div className="muted">{STOP_REASON_LABEL[e.detail] ?? e.detail}</div>}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
