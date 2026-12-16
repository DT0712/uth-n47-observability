// Cơ chế an toàn của kịch bản lỗi (GĐ4 nâng cấp): dừng khẩn cấp tất cả (nút + Ctrl+Shift+X), banner đếm ngược tự hủy, banner
// nhiều lần chạy cùng lúc, danh sách kiểm tra trước khi chạy, xác nhận lab thật bằng tên máy, khóa lab.
// Điều kiện tự hủy do backend quyết định (services/fault_runner.py); giao diện chỉ hiển thị abort_code/abort_at/abort_reason.
import { CircleCheck, CircleX, Lock, LockOpen, OctagonX, Square, TriangleAlert } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { Card, ErrorBox } from "../../components/Card";
import { Field, FormModal } from "../../components/Modal";
import { Help } from "../../components/Term";
import { useToast } from "../../components/Toast";
import { dateTime, num1 } from "../../format";
import { EMERGENCY_KEYS } from "../../hooks/useGlobalShortcuts";
import { REFRESH_EVENT, usePolling } from "../../hooks/usePolling";
import type { FaultImpact, FaultRun, Preflight } from "../../types";
import { useNow } from "./RunMonitor";

// ------------------------------------------------------------------ dừng khẩn cấp tất cả
/** Mở hộp xác nhận dừng khẩn cấp; EmergencyStopDialog (gắn ở khung trang, chỉ admin) lắng nghe. */
const EMERGENCY_EVENT = "obslab:emergency-stop";
export const openEmergencyStop = () => window.dispatchEvent(new CustomEvent(EMERGENCY_EVENT));

export function EmergencyStopButton() {
  return (
    <button type="button" className="btn btn-emergency" onClick={openEmergencyStop} title={`Gỡ mọi lỗi trên mọi VM (${EMERGENCY_KEYS})`}
            aria-keyshortcuts="Control+Shift+X">
      <OctagonX size={15} aria-hidden="true" />Dừng khẩn cấp tất cả
    </button>
  );
}

const STOP_WORD = "DUNG";

export function EmergencyStopDialog() {
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const toast = useToast();
  useEffect(() => {
    const onOpen = () => { setWord(""); setOpen(true); };
    window.addEventListener(EMERGENCY_EVENT, onOpen);
    return () => window.removeEventListener(EMERGENCY_EVENT, onOpen);
  }, []);
  if (!open) return null;

  async function stop() {
    const r = await ep.emergencyStop();
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT));
    const bad = r.hosts.filter((h) => !h.ok);
    if (bad.length) {
      throw new Error(`Chưa gỡ được trên ${bad.map((h) => `${h.host} (${h.error})`).join("; ")}. `
        + "Portal tiếp tục thử với các lần chạy đang mở và VM tự gỡ khi hết thời hạn; bấm lại để thử ngay.");
    }
    toast.success(`Đã gỡ lỗi trên ${r.hosts.map((h) => h.host).join(", ")}`
      + (r.run_ids.length ? `; dừng lần chạy ${r.run_ids.map((i) => `#${i}`).join(", ")}` : "; không có lần chạy nào đang gây lỗi"));
  }
  return (
    <FormModal title="Dừng khẩn cấp tất cả?" submitLabel="Dừng tất cả" busyLabel="Đang gỡ lỗi…" danger onSubmit={stop}
               enterSubmits={word.trim().toUpperCase() === STOP_WORD} onClose={() => setOpen(false)}>
      <p className="dialog-desc">
        Gỡ mọi lỗi trên <b>mọi VM</b> (web, db) và dừng mọi lần chạy. Lần chạy bị dừng mất hiệu lực đo.
        Bấm nút <b>Dừng tất cả</b>, hoặc gõ <b>{STOP_WORD}</b> rồi nhấn <kbd className="kbd-key">Enter</kbd>. <kbd className="kbd-key">Esc</kbd> để bỏ qua.
      </p>
      {/* Ô này nhận tiêu điểm: Enter khi chưa gõ đủ chữ thì không làm gì */}
      <Field id="emergency-word" label={`Gõ ${STOP_WORD} (nếu dùng bàn phím)`}>
        <input id="emergency-word" value={word} autoFocus autoComplete="off" spellCheck={false}
               onChange={(e) => setWord(e.target.value)} />
      </Field>
    </FormModal>
  );
}

// ------------------------------------------------------------------ tự hủy
export function AbortBanner({ r, onStop }: { r: FaultRun; onStop?: () => Promise<void> }) {
  const done = !!r.abort_code && r.stop_reason === r.abort_code;
  const counting = !done && !!r.abort_at && r.status === "running";
  const now = useNow(counting);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!r.abort_at || (!done && !counting)) return null;
  const emergency = r.abort_code === "emergency_stop";
  if (done) {
    const title = r.status === "running" ? (emergency ? "Đang dừng khẩn cấp" : "Đang tự hủy")
      : emergency ? "Đã dừng khẩn cấp" : "Đã tự hủy";
    return (
      <div className="notice danger abort-banner" role="status">
        <OctagonX size={18} aria-hidden="true" />
        <div><b>{title}</b> lúc {dateTime(r.abort_at)}{emergency ? "." : `: ${r.abort_reason}.`}
          {r.status === "running" && " VM chưa trả lời, portal đang thử gỡ lại; VM cũng tự gỡ khi hết thời hạn."}</div>
      </div>
    );
  }
  const left = Math.max(0, Math.ceil((new Date(r.abort_at).getTime() - now) / 1000));
  async function stop() {
    setBusy(true);
    try {
      await onStop?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không dừng được");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="notice danger abort-banner">
      <TriangleAlert size={18} aria-hidden="true" />
      <div className="abort-text">
        <b role="alert">Lần chạy sắp bị tự hủy: {r.abort_reason}.</b>
        <div>{left > 0 ? <>Gỡ lỗi sau <span role="timer" aria-live="off" className="abort-left">{left} s</span>, trừ khi điều kiện này hết trước đó.</>
          : "Đang gỡ lỗi…"}</div>
      </div>
      {onStop && <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void stop()}>
        <Square size={14} aria-hidden="true" />Dừng ngay</button>}
    </div>
  );
}

/** Điểm ảnh hưởng đo trên toàn lab: có lần chạy khác trùng thời gian thì không quy được cho lần chạy này. */
export function SharedRunsBanner({ r, impact, live }: { r: FaultRun; impact: FaultImpact | null; live: boolean }) {
  const ids = impact?.shared_with ?? [];
  if (!ids.length) return null;
  return (
    <div className="notice warn shared-banner" role="note" aria-label="Nhiều lần chạy cùng lúc">
      {live && impact?.shared_active ? "Đang có lần chạy khác" : "Có lần chạy khác trùng hoặc sát thời gian"}, điểm ảnh hưởng tính chung toàn lab
      ({ids.map((id, i) => <span key={id}>{i > 0 && ", "}<Link to={`/kich-ban-loi/${id}`}>#{id}</Link></span>)}).
      {live && r.mode === "explore" && " Lần chạy này không tự hủy theo mức ảnh hưởng."}
    </div>
  );
}

// ------------------------------------------------------------------ kiểm tra trước khi chạy
/** Có mục chặn (lab khóa, máy bận, chưa đủ thời gian nghỉ) thì backend sẽ từ chối chạy. */
export const isBlocked = (pf: Preflight | null): boolean =>
  !!pf && (!!pf.active_run_id || (pf.checks ?? []).some((c) => c.blocking && !c.ok));

export function PreflightList({ host, pf, error = null }: { host: string; pf: Preflight | null; error?: Error | null }) {
  if (!pf && error) return <ErrorBox>Không kiểm được điều kiện đo trên {host}: {error.message}</ErrorBox>;
  if (!pf) return <div className="notice info" role="group" aria-label={`Điều kiện đo trên ${host}`}>Đang kiểm điều kiện đo trên {host}…</div>;
  const blocked = isBlocked(pf);
  const title = pf.clean ? `Điều kiện đo trên ${host}: đạt (trễ đánh giá luật ${num1(pf.eval_lag_s)} s).`
    : blocked ? `Chưa chạy được trên ${host}:` : `Điều kiện đo trên ${host} chưa đạt, lần chạy sẽ bị đánh dấu không hợp lệ:`;
  return (
    <div className={`notice ${pf.clean ? "info" : "warn"}`} role="group" aria-label={`Điều kiện đo trên ${host}`}>
      {title} <Help term="valid" />
      {pf.checks ? (
        <ul className="check-list">
          {pf.checks.map((c) => (
            <li key={c.key} className={c.ok ? "pf-ok" : c.blocking ? "pf-bad" : "pf-warn"}
                aria-label={`${c.label}: ${c.ok ? "đạt" : "không đạt"}${c.detail ? `, ${c.detail}` : ""}`}>
              {c.ok ? <CircleCheck size={15} aria-hidden="true" /> : <CircleX size={15} aria-hidden="true" />}
              <span><b>{c.label}</b>{c.detail && <span className="check-detail"> · {c.detail}</span>}</span>
            </li>
          ))}
        </ul>
      ) : !pf.clean && <ul className="pf-list">{pf.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
      {(pf.warnings?.length ?? 0) > 0 && (
        <ul className="check-list" aria-label="Lưu ý, không chặn">
          {pf.warnings!.map((x) => <li key={x} className="pf-warn"><TriangleAlert size={15} aria-hidden="true" /><span><b>Lưu ý</b><span className="check-detail"> · {x}</span></span></li>)}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ xác nhận lab thật
export const hostsConfirmed = (hosts: string[], typed: Record<string, string>) =>
  hosts.every((h) => (typed[h] ?? "").trim() === h);
/** Tên máy người dùng đã gõ, gửi kèm lệnh chạy: backend kiểm lại (422 host_confirm_required nếu không khớp). */
export const confirmBody = (simulated: boolean | undefined, hosts: string[], typed: Record<string, string>) =>
  simulated === false ? { confirm_hosts: hosts.map((h) => (typed[h] ?? "").trim()) } : {};

export function HostConfirm({ hosts, typed, onChange }: {
  hosts: string[]; typed: Record<string, string>; onChange: (v: Record<string, string>) => void;
}) {
  return (
    <div className="notice warn" role="group" aria-label="Xác nhận lab thật">
      Lệnh này gây lỗi <b>THẬT</b> trên VM {hosts.join(", ")}.
      <div className="form-row" style={{ marginTop: 8 }}>
        {hosts.map((h) => (
          <Field key={h} id={`confirm-host-${h}`} label={`Gõ "${h}" để xác nhận`}>
            <input id={`confirm-host-${h}`} value={typed[h] ?? ""} autoComplete="off" spellCheck={false}
                   onChange={(e) => onChange({ ...typed, [h]: e.target.value })} />
          </Field>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ khóa lab
/** Admin: thẻ khóa/mở lab. Operator: chỉ thấy thông báo khi lab đang bị khóa. */
export const LabLockCard = memo(function LabLockCard({ isAdmin }: { isAdmin: boolean }) {
  const lock = usePolling(() => ep.getLabLock(), [], 10000);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const s = lock.data;
  if (!s && lock.error && isAdmin) {
    return <Card title="Khóa lab"><ErrorBox>Không tải được trạng thái khóa lab: {lock.error.message}</ErrorBox></Card>;
  }
  if (!s || typeof s.locked !== "boolean" || (!s.locked && !isAdmin)) return null;

  function done(text: string) {
    toast.success(text);
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT));  // nạp lại cả danh sách kiểm tra của form chạy
  }
  async function unlock() {
    setError(null);
    try {
      await ep.setLabLock(false);
      done("Đã mở khóa lab");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không mở khóa được");
    }
  }
  return (
    <Card title="Khóa lab" sub="Dùng khi đang đo baseline: chặn mọi lần chạy mới, không dừng lần đang chạy."
          actions={isAdmin ? (s.locked
            ? <button type="button" className="btn" onClick={() => void unlock()}><LockOpen size={14} aria-hidden="true" />Mở khóa lab</button>
            : <button type="button" className="btn" onClick={() => setAsking(true)}><Lock size={14} aria-hidden="true" />Khóa lab</button>) : undefined}>
      {s.locked
        ? <p className="notice warn" style={{ margin: 0 }}><b>Lab đang bị khóa</b>: {s.reason} ({s.locked_by ?? "—"}, {dateTime(s.locked_at)})</p>
        : <p className="muted" style={{ margin: 0 }}>Lab đang mở.</p>}
      {error && <ErrorBox>{error}</ErrorBox>}
      {asking && (
        <FormModal title="Khóa lab" submitLabel="Khóa lab" onClose={() => setAsking(false)}
                   onSubmit={async () => {
                     if (reason.trim().length < 3) throw new Error("Ghi lý do (ít nhất 3 ký tự).");
                     await ep.setLabLock(true, reason.trim());
                     setReason("");
                     done("Đã khóa lab");
                   }}>
          <Field id="lab-lock-reason" label="Lý do">
            <input id="lab-lock-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)}
                   placeholder="vd. đo baseline tới 17:00" />
          </Field>
        </FormModal>
      )}
    </Card>
  );
});
