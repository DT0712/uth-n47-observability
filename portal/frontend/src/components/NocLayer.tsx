// Lớp "màn hình trung tâm giám sát" (NOC) phủ lên chế độ Trình chiếu, cho buổi demo:
//   - dải trạng thái trên cùng: LIVE, trạng thái hệ thống, đồng hồ lớn, các nút tùy chọn;
//   - sự cố MỚI mở (không tính sự cố có sẵn lúc bật chế độ): viền đỏ phát sáng, thông báo lớn tự ẩn sau 6 s,
//     dòng mới nháy sáng trong bảng, âm báo (nếu bật);
//   - tự xoay Tổng quan → Máy & dịch vụ → Sự cố mỗi 20 s (nếu bật); phím F, ←/→, Esc.
// Chỉ được gắn khi chế độ Trình chiếu bật (routes/index.tsx); chế độ thường không có gì thay đổi.
import { Maximize, Minimize, RotateCw, Siren, Volume2, VolumeX, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import * as ep from "../api/endpoints";
import { flashIncidents, setNocPref, setPresent, toggleFullscreen, useFullscreen, useNocPref } from "../display";
import { SEVERITY_LABEL } from "../format";
import { REFRESH_EVENT, usePolling } from "../hooks/usePolling";
import type { IncidentSummary } from "../types";

export const ROTATION = ["/tong-quan", "/may-dich-vu", "/su-co"];
const ROTATE_MS = 20000;
const ALERT_MS = 6000;
const POLL_MS = 5000;

// ------------------------------------------------------------------ âm báo (Web Audio, không cần tệp âm thanh)
let audio: AudioContext | null = null;

function primeAudio() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    audio = null;  // trình duyệt không hỗ trợ: im lặng
  }
}

/** Hai tiếng "ting-tong" ngắn, nhỏ. */
export function beep() {
  primeAudio();
  if (!audio) return;
  const t = audio.currentTime;
  [880, 660].forEach((f, i) => {
    const start = t + i * 0.18;
    const osc = audio!.createOscillator();
    const gain = audio!.createGain();
    osc.type = "sine";
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
    osc.connect(gain).connect(audio!.destination);
    osc.start(start);
    osc.stop(start + 0.17);
  });
}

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
  const sound = useNocPref("sound");
  const rotate = useNocPref("rotate");
  const fullscreen = useFullscreen();
  const now = useClock();

  const incidents = usePolling(() => ep.getIncidents({ status: "open,acknowledged", page_size: 200 }), [], POLL_MS);
  const seen = useRef<Set<number> | null>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const [alert, setAlert] = useState<{ items: IncidentSummary[]; key: number } | null>(null);

  // So danh sách mới với các sự cố đã thấy; lần tải đầu chỉ ghi nhận (sự cố có sẵn không báo).
  useEffect(() => {
    const items = incidents.data?.items;
    if (!items) return;
    if (!seen.current) {
      seen.current = new Set(items.map((i) => i.id));
      return;
    }
    const fresh = items.filter((i) => !seen.current!.has(i.id));
    items.forEach((i) => seen.current!.add(i.id));
    if (fresh.length === 0) return;
    flashIncidents(fresh.map((i) => i.id));
    window.dispatchEvent(new Event(REFRESH_EVENT));  // bảng, ô KPI của trang đang xem cập nhật ngay, dòng mới nháy sáng
    setAlert({ items: fresh, key: Date.now() });
    if (soundRef.current) beep();
  }, [incidents.data]);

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
        <span className="noc-hint">Rê chuột lên mép trên để mở menu · F toàn màn hình · ←/→ chuyển trang · Esc thoát</span>
        <div className="noc-controls">
          <button className={`noc-btn${rotate ? " on" : ""}`} aria-pressed={rotate} onClick={() => setNocPref("rotate", !rotate)}
                  title="Tự chuyển Tổng quan → Máy & dịch vụ → Sự cố mỗi 20 giây">
            <RotateCw size={16} aria-hidden="true" />Tự xoay
          </button>
          <button className={`noc-btn${sound ? " on" : ""}`} aria-pressed={sound}
                  onClick={() => { if (!sound) beep(); setNocPref("sound", !sound); }}
                  title={sound ? "Tắt âm báo sự cố mới" : "Bật âm báo khi có sự cố mới"}>
            {sound ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}Âm báo
          </button>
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
          {first.fault_run_id !== null && <span className="test-pill">THỬ NGHIỆM · kịch bản #{first.fault_run_id}</span>}
        </div>
        {rest.length > 0 && <div className="noc-alert-more">và {rest.length} sự cố mới khác</div>}
        <span className="noc-alert-timer" aria-hidden="true" />
      </div>
    </>
  );
}
