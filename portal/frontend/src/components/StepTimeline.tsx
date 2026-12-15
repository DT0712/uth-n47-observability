// Dòng thời gian các bước của một kịch bản: mỗi máy một hàng, mỗi bước một thanh từ start_after_s tới start_after_s + hold_s.
// Chỉ CSS (không thư viện, không hiệu ứng): dùng ở trình tạo kịch bản, thẻ thư viện và trang lần chạy.
import { STEP_STATUS_LABEL, stepLabel } from "../format";

export interface TimelineStep {
  idx: number;
  scenario: string;
  host: string;
  params: Record<string, string | number>;
  start_after_s: number;
  hold_s: number;
  status?: string;
}

export function mmss(s: number): string {
  const v = Math.max(0, Math.round(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
}

export function StepTimeline({ steps, total, compact = false, label = "Dòng thời gian các bước" }: {
  steps: TimelineStep[]; total?: number; compact?: boolean; label?: string;
}) {
  const end = Math.max(total ?? 0, ...steps.map((s) => s.start_after_s + s.hold_s), 1);
  const hosts = [...new Set(steps.map((s) => s.host))];
  return (
    <div className={`step-timeline${compact ? " compact" : ""}`} role="list" aria-label={label}>
      {hosts.map((host) => (
        <div className="st-row" key={host}>
          <span className="st-host">{host}</span>
          <div className="st-track">
            {steps.filter((s) => s.host === host).map((s) => {
              const text = `Bước ${s.idx + 1}: ${stepLabel(s)}, giây ${s.start_after_s}–${s.start_after_s + s.hold_s}`
                + (s.status ? ` (${STEP_STATUS_LABEL[s.status] ?? s.status})` : "");
              return (
                <span key={s.idx} role="listitem" aria-label={text} title={text}
                      className={`st-bar sc-${s.scenario}${s.status ? ` stp-${s.status}` : ""}`}
                      style={{ left: `${(s.start_after_s / end) * 100}%`, width: `${Math.max((s.hold_s / end) * 100, 2)}%` }}>
                  {!compact && <b>{s.idx + 1}</b>}
                </span>
              );
            })}
          </div>
        </div>
      ))}
      {!compact && (
        <div className="st-axis" aria-hidden="true">
          <span>0:00</span><span>{mmss(end / 2)}</span><span>{mmss(end)}</span>
        </div>
      )}
    </div>
  );
}
