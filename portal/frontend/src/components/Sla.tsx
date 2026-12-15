// Hạn SLA (BR-12) và người phụ trách (BR-10). Trạng thái SLA do backend tính lúc đọc; giữa hai lần hỏi lại, giao diện
// tự đếm ngược theo due_at và tự chuyển sang "Quá SLA" khi hết giờ.
import { useEffect, useState } from "react";
import { countdown, duration } from "../format";
import type { IncidentSummary, SlaState, UserRef } from "../types";

/** Thời điểm hiện tại, cập nhật mỗi `ms` (mặc định 1 s). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

const SLA_TEXT: Record<string, string> = { met: "Đạt", breached: "Quá SLA", at_risk: "Sắp quá hạn" };

/** Trạng thái của một hạn tại thời điểm `now` (chỉ có thể xấu đi so với lúc backend trả về). */
export function liveState(s: SlaState, now: number): { state: SlaState["state"]; remaining: number | null } {
  if (s.remaining_s === null) return { state: s.state, remaining: null };
  const remaining = (new Date(s.due_at).getTime() - now) / 1000;
  return { state: remaining < 0 ? "breached" : s.state, remaining };
}

export function SlaBadge({ state }: { state: SlaState["state"] }) {
  if (state === "ok") return null;
  return <span className={`badge-sm sla-${state}`}>{SLA_TEXT[state]}</span>;
}

/** Hạn đang chạy của sự cố: chưa xác nhận thì hạn xác nhận, còn lại hạn khắc phục. */
export function activeDue(inc: IncidentSummary): { kind: "ack" | "resolve"; sla: SlaState } | null {
  const s = inc.sla;
  if (!s) return null;
  if (inc.status === "closed") {
    const worst = [s.ack, s.resolve].find((x) => x?.state === "breached") ?? s.resolve;
    return worst ? { kind: worst === s.ack ? "ack" : "resolve", sla: worst } : null;
  }
  if (!inc.acknowledged_at && s.ack) return { kind: "ack", sla: s.ack };
  return s.resolve ? { kind: "resolve", sla: s.resolve } : null;
}

/** Ô "Hạn" trong bảng: đếm ngược + badge. */
export function DueCell({ inc, now, big }: { inc: IncidentSummary; now: number; big?: boolean }) {
  const due = activeDue(inc);
  if (!due) return <span className="muted">—</span>;
  const { state, remaining } = liveState(due.sla, now);
  const label = due.kind === "ack" ? "xác nhận" : "khắc phục";
  return (
    <span className={`due due-${state}${big ? " big" : ""}`} title={`Hạn ${label}: ${new Date(due.sla.due_at).toLocaleString("vi-VN")}`}>
      {remaining !== null && <span className="due-time">{countdown(remaining)}</span>}
      <SlaBadge state={state} />
      {remaining !== null && <span className="due-kind muted">{label}</span>}
    </span>
  );
}

/** Ô KPI nhỏ trên trang chi tiết: TTA/TTR nếu đã xong, ngược lại đồng hồ + thanh tiến độ. */
export function SlaTile({ title, sla, doneS, openedAt, now }: {
  title: string; sla: SlaState | null | undefined; doneS: number | null | undefined; openedAt: string; now: number;
}) {
  if (!sla) return null;
  const { state, remaining } = liveState(sla, now);
  const total = (new Date(sla.due_at).getTime() - new Date(openedAt).getTime()) / 1000;
  const used = remaining === null ? 1 : Math.min(1, Math.max(0, (total - remaining) / Math.max(total, 1)));
  return (
    <div className={`sla-tile sla-tile-${state}`} aria-label={`${title}: ${SLA_TEXT[state] ?? "trong hạn"}`}>
      <div className="sla-tile-head"><span>{title}</span><SlaBadge state={state} /></div>
      <div className="sla-tile-value">
        {remaining === null ? (doneS != null ? durationShort(doneS) : "—") : countdown(remaining)}
      </div>
      <div className="sla-tile-note muted">
        {remaining === null ? `hạn ${durationShort(total)}` : remaining < 0 ? `hạn ${durationShort(total)}` : `còn lại / hạn ${durationShort(total)}`}
      </div>
      {remaining !== null && (
        <div className="sla-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used * 100)}>
          <span style={{ width: `${used * 100}%` }} />
        </div>
      )}
    </div>
  );
}

/** 45 giây, 4 phút 10 giây, 1 giờ 5 phút. */
export function durationShort(s: number): string {
  if (s < 60) return `${Math.round(s)} giây`;
  if (s < 3600) {
    const m = Math.floor(s / 60), r = Math.round(s % 60);
    return r ? `${m} phút ${r} giây` : `${m} phút`;
  }
  return duration(s);
}

/** Người phụ trách: chữ cái đầu trong vòng tròn + tên; tài khoản đã khóa thì gạch ngang. */
export function Assignee({ user, me }: { user: UserRef | null | undefined; me?: number }) {
  if (!user) return <span className="muted">Chưa có</span>;
  return (
    <span className={`assignee${user.is_active ? "" : " locked"}`} title={user.is_active ? undefined : "Tài khoản đã bị khóa, cần giao lại"}>
      <span className="avatar-dot user" aria-hidden="true">{user.username.slice(0, 2).toUpperCase()}</span>
      <span className="name">{user.username}</span>
      {user.id === me && <span className="muted"> (bạn)</span>}
    </span>
  );
}
