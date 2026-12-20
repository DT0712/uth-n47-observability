// Lớp "màn hình trung tâm giám sát" (NOC) phủ lên chế độ Trình chiếu, cho buổi demo:
//   - dải trạng thái trên cùng: LIVE, trạng thái hệ thống, đồng hồ lớn, các nút tùy chọn;
//   - sự cố MỚI mở (không tính sự cố có sẵn lúc bật chế độ): viền đỏ phát sáng, thông báo lớn tự ẩn sau 6 s,
//     dòng mới nháy sáng trong bảng, âm báo (nếu bật);
//   - lần chạy kịch bản lỗi đang hoạt động: nhãn trên dải trạng thái, bấm để mở trang giám sát;
//   - tự xoay Tổng quan → Máy & dịch vụ → Sự cố mỗi 20 s (nếu bật); phím F, ←/→, Esc.
// Chỉ được gắn khi chế độ Trình chiếu bật (routes/index.tsx); chế độ thường không có gì thay đổi.
import { FlaskConical, Maximize, Minimize, RotateCw, Siren, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import * as ep from "../api/endpoints";
import { liveState } from "./Sla";
import { flashIncidents, setNocPref, setPresent, toggleFullscreen, useFullscreen, useNocPref } from "../display";
import { announcer, getAudioSettings, phraseReminder, phraseResolved } from "../noc/audio";
import { AudioMenu } from "./AudioMenu";
import { mmss } from "./StepTimeline";
import { RUN_STATUS_LABEL, runCaseName, SEVERITY_LABEL } from "../format";
import { REFRESH_EVENT, usePolling } from "../hooks/usePolling";
import type { FaultRun, IncidentSummary } from "../types";

export const ROTATION = ["/tong-quan", "/may-dich-vu", "/su-co"];
const ROTATE_MS = 20000;
const ALERT_MS = 6000;
const POLL_MS = 5000;
const REMIND_MS = 60000;

// ------------------------------------------------------------------ đồng hồ
function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
}

export function NocLayer() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const rotate = useNocPref("rotate");
  const fullscreen = useFullscreen();
  const now = useClock();

  const incidents = usePolling(() => ep.getIncidents({ status: "open,acknowledged,in_progress", page_size: 200 }), [], POLL_MS);
  const runs = usePolling(() => ep.listRuns({ status: "pending,running,recovering", page_size: 20 }), [], POLL_MS);
  const seen = useRef<Map<number, boolean> | null>(null);  // id -> đang firing ở lần hỏi trước
  const latest = useRef<IncidentSummary[]>([]);
  const warned = useRef<Set<number>>(new Set());  // sự cố đã đọc "sắp quá hạn"
  const [alert, setAlert] = useState<{ items: IncidentSummary[]; key: number } | null>(null);

  // So danh sách mới với lần hỏi trước; lần tải đầu chỉ ghi nhận (sự cố có sẵn không báo).
  //   - id chưa thấy: sự cố mới -> hiệu ứng + âm báo theo mức độ + giọng đọc;
  //   - đang firing chuyển sang hết firing (resolved): chuông nhẹ + "Đã khắc phục. ...".
  useEffect(() => {
    const items = incidents.data?.items;
    if (!items) return;
    latest.current = items;
    const prev = seen.current;
    seen.current = new Map(items.map((i) => [i.id, i.firing]));
    if (!prev) return;
    const fresh = items.filter((i) => !prev.has(i.id));
    const resolved = items.filter((i) => prev.get(i.id) === true && !i.firing);
    // BR-12: đọc một lần khi sự cố chuyển sang "sắp quá hạn xác nhận"
    items.filter((i) => !i.acknowledged_at && i.sla?.ack?.state === "at_risk" && !warned.current.has(i.id)).forEach((i) => {
      warned.current.add(i.id);
      announcer.push({ tone: "warning", text: `Sự cố ${i.alertname} trên ${i.host ?? i.instance} sắp quá hạn xác nhận.`, kind: "other" });
    });
    resolved.forEach((i) => announcer.push({ tone: "resolved", text: phraseResolved(i), kind: "other" }));
    if (fresh.length === 0) return;
    flashIncidents(fresh.map((i) => i.id));
    window.dispatchEvent(new Event(REFRESH_EVENT));  // bảng, ô KPI của trang đang xem cập nhật ngay, dòng mới nháy sáng
    setAlert({ items: fresh, key: Date.now() });
    announcer.announceNew(fresh);
  }, [incidents.data]);

  // Nhắc lại sự cố nghiêm trọng chưa xác nhận (tùy chọn, mặc định tắt). Đọc cài đặt mỗi lần để bật/tắt có hiệu lực ngay.
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!getAudioSettings().remind) return;
      const crit = latest.current.filter((i) => i.severity === "critical" && i.status === "open");
      if (crit.length) announcer.push({ tone: "critical", text: phraseReminder(crit), kind: "other" });
    }, REMIND_MS);
    return () => {
      window.clearInterval(t);
      announcer.clear();
    };
  }, []);

  useEffect(() => {
    if (!alert) return;
    const t = window.setTimeout(() => setAlert(null), ALERT_MS);
    return () => window.clearTimeout(t);
  }, [alert]);

  const go = useCallback((step: number) => {
    const idx = ROTATION.findIndex((p) => pathname === p || pathname.startsWith(`${p}/`));
    const next = idx < 0 ? 0 : (idx + step + ROTATION.length) % ROTATION.length;
    navigate(ROTATION[next]);
  }, [navigate, pathname]);

  // Tự xoay: đếm lại từ đầu mỗi khi đổi trang (kể cả đổi tay bằng phím/menu)
  useEffect(() => {
    if (!rotate) return;
    const t = window.setTimeout(() => go(1), ROTATE_MS);
    return () => window.clearTimeout(t);
  }, [rotate, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || typing(e.target)) return;
      if (e.key === "Escape") {
        if (document.querySelector("[role=dialog]")) return;  // Esc đang dùng để đóng hộp thoại
        setPresent(false);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        go(e.key === "ArrowRight" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const total = incidents.data?.total ?? null;
  const breached = (incidents.data?.items ?? []).filter((i) =>
    [i.sla?.ack, i.sla?.resolve].some((x) => x && liveState(x, now.getTime()).state === "breached")).length;
  const lost = !!incidents.error;
  const status = lost ? { cls: "lost", text: "MẤT KẾT NỐI" }
    : total === null ? { cls: "wait", text: "ĐANG KIỂM TRA…" }
    : total === 0 ? { cls: "ok", text: "HỆ THỐNG ỔN ĐỊNH" }
    : { cls: "bad", text: `ĐANG CÓ SỰ CỐ: ${total}` };
  const dateText = now.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });

  return (
    <>
      <div className="noc-strip" role="region" aria-label="Trạng thái trung tâm giám sát">
        <span className={`noc-live${lost ? " off" : ""}`}><span className="dot" aria-hidden="true" />LIVE</span>
        <span className={`noc-status ${status.cls}`} role="status" aria-live="polite">{status.text}</span>
        {/* hỏi lỗi thì bỏ nhãn: không giữ số liệu cũ của một lần chạy có thể đã xong */}
        {!runs.error && <ActiveRunChip runs={runs.data?.items ?? []} now={now} />}
        {breached > 0 && <span className="noc-status bad">QUÁ SLA: {breached}</span>}
        <span className="noc-hint">Rê chuột lên mép trên để mở menu · F toàn màn hình · ←/→ chuyển trang · Esc thoát</span>
        <div className="noc-controls">
          <button className={`noc-btn${rotate ? " on" : ""}`} aria-pressed={rotate} onClick={() => setNocPref("rotate", !rotate)}
                  title="Tự chuyển Tổng quan → Máy & dịch vụ → Sự cố mỗi 20 giây">
            <RotateCw size={16} aria-hidden="true" />Tự xoay
          </button>
          <AudioMenu />
          <button className="noc-btn icon" onClick={toggleFullscreen} aria-label={fullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
                  title={fullscreen ? "Thoát toàn màn hình (F)" : "Toàn màn hình (F)"}>
            {fullscreen ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
          </button>
          <button className="noc-btn icon" onClick={() => setPresent(false)} aria-label="Thoát chế độ Trình chiếu" title="Thoát chế độ (Esc)">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <time className="noc-clock" dateTime={now.toISOString()}>
          <b>{now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</b>
          <small>{dateText}</small>
        </time>
        {rotate && <span key={pathname} className="noc-rotate-bar" aria-hidden="true" />}
      </div>
      {alert && <NewIncidentAlert key={alert.key} items={alert.items} onClose={() => setAlert(null)} />}
    </>
  );
}

/** Đang gây lỗi có chủ đích: người xem màn hình biết ngay sự cố trên màn hình có thể là thử nghiệm. */
function ActiveRunChip({ runs, now }: { runs: FaultRun[]; now: Date }) {
  const [r, ...rest] = runs;
  if (!r) return null;
  const t0 = r.injected_at ?? r.requested_at;
  const elapsed = mmss((now.getTime() - new Date(t0).getTime()) / 1000);
  const state = RUN_STATUS_LABEL[r.status] ?? r.status;
  return (
    <Link className="noc-run" to={rest.length ? "/kich-ban-loi" : `/kich-ban-loi/${r.id}`}
          aria-label={`Kịch bản lỗi đang chạy: #${r.id} ${runCaseName(r)}, ${state}${rest.length ? `, và ${rest.length} lần chạy khác` : ""}`}>
      <FlaskConical size={16} aria-hidden="true" />
      <span className="noc-run-name">#{r.id} {runCaseName(r)}</span>
      <span className="noc-run-state">{state}</span><b>{elapsed}</b>
      {rest.length > 0 && <span>+{rest.length}</span>}
    </Link>
  );
}

function NewIncidentAlert({ items, onClose }: { items: IncidentSummary[]; onClose: () => void }) {
  const [first, ...rest] = items;
  return (
    <>
      <div className="noc-glow" aria-hidden="true" />
      <div className={`noc-alert sev-${first.severity}`} role="alert" onClick={onClose} title="Bấm để ẩn">
        <div className="noc-alert-head"><Siren size={20} aria-hidden="true" />SỰ CỐ MỚI</div>
        <div className="noc-alert-name">{first.alertname}</div>
        <div className="noc-alert-meta">
          <span>Máy <b>{first.host ?? first.instance}</b></span>
          <span className={`sev-pill sev-${first.severity}`}>{SEVERITY_LABEL[first.severity] ?? first.severity}</span>
          {first.fault_run_id !== null ? <span className="test-pill">THỬ NGHIỆM · kịch bản #{first.fault_run_id}</span>
            : first.is_test && <span className="test-pill">THỬ NGHIỆM</span>}
        </div>
        {rest.length > 0 && <div className="noc-alert-more">và {rest.length} sự cố mới khác</div>}
        <span className="noc-alert-timer" aria-hidden="true" />
      </div>
    </>
  );
}
