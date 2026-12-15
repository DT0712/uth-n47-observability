// Định dạng số và thời gian hiển thị (tiếng Việt, giờ theo trình duyệt).
const nf1 = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${nf1.format(v)} %`);
export const num1 = (v: number | null | undefined) => (v === null || v === undefined ? "—" : nf1.format(v));

export function bytesPerSec(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  if (v >= 1e6) return `${nf1.format(v / 1e6)} MB/s`;
  if (v >= 1e3) return `${nf1.format(v / 1e3)} kB/s`;
  return `${nf1.format(v)} B/s`;
}

export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return `${d} ngày ${h} giờ`;
  if (h) return `${h} giờ ${m} phút`;
  return `${m} phút`;
}

export function seconds(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  return v < 1 ? `${Math.round(v * 1000)} ms` : `${nf1.format(v)} s`;
}

export function time(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
}

export const SEVERITY_LABEL: Record<string, string> = { critical: "Nghiêm trọng", warning: "Cao", info: "Thấp" };
export const STATUS_LABEL: Record<string, string> = { open: "Mở", acknowledged: "Đã xác nhận", closed: "Đã đóng" };

export const EVENT_LABEL: Record<string, string> = {
  opened: "Mở sự cố", episode_firing: "Cảnh báo bắn", episode_resolved: "Cảnh báo hết (resolved)",
  acknowledged: "Xác nhận", note: "Ghi chú", false_positive: "Đánh dấu báo giả", closed: "Đóng sự cố",
  fault_run: "Kịch bản lỗi",
};

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit",
                                                 day: "2-digit", month: "2-digit", year: "numeric" });
}

/** "3 phút trước", "2 giờ trước" — so với thời điểm hiện tại của trình duyệt. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} giây trước`;
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  return `${Math.floor(s / 86400)} ngày trước`;
}

export const RUN_STATUS_LABEL: Record<string, string> = {
  pending: "Đang chuẩn bị", running: "Đang gây lỗi", recovering: "Đang khôi phục", completed: "Hoàn tất",
  failed: "Thất bại", cancelled: "Đã hủy",
};
export const ROLE_LABEL: Record<string, string> = {
  root: "Cảnh báo gốc", expected: "Mong đợi", extra: "Sau khi gỡ (nhiễu)", unrelated: "Không liên quan",
};
export const STOP_REASON_LABEL: Record<string, string> = {
  root_alert_received: "Đã nhận cảnh báo gốc", hold_expired: "Hết thời gian giữ", not_detected: "Không phát hiện",
  admin_stopped: "Admin dừng", backend_restarted: "Backend khởi động lại", steps_completed: "Đã chạy hết các bước",
  start_failed: "Bước khác lỗi khi bắt đầu", manual_unlock: "Nhả khóa bằng tay",
  prometheus_lost: "Tự hủy: mất Prometheus", overtime: "Tự hủy: vượt tổng thời gian",
  impact_high: "Tự hủy: ảnh hưởng người dùng cao", unrelated_critical: "Tự hủy: cảnh báo ngoài phạm vi",
  emergency_stop: "Dừng khẩn cấp",
};

// ---------------------------------------------------------- kịch bản lỗi nhiều bước
export const MODE_LABEL: Record<string, string> = { measure: "Đo", explore: "Khám phá" };
export const MODE_HINT: Record<string, string> = {
  measure: "Một bước, bắt đầu ngay: thời gian phát hiện được tính vào thống kê.",
  explore: "Nhiều bước hoặc bắt đầu sau: theo dõi lan truyền, không tính vào thống kê thời gian phát hiện.",
};
export const STEP_STATUS_LABEL: Record<string, string> = {
  pending: "Chờ tới giờ", running: "Đang gây lỗi", recovering: "Đang khôi phục", done: "Xong", failed: "Lỗi",
  cancelled: "Đã hủy",
};

/** Tên trường hợp của lần chạy: backend mới trả sẵn (`case`); bản cũ thì dựng từ kịch bản và máy. */
export function runCaseName(r: { case?: string; scenario: string; host: string; params: Record<string, string | number> }): string {
  if (r.case) return r.case;
  return r.scenario === "service-stop" ? `dừng ${r.params.service}` : `${r.scenario} ${r.host}`;
}

/** Mô tả ngắn một bước, vd. "dừng nginx trên web" hoặc "memory percent=95 trên db". */
export function stepLabel(s: { scenario: string; host: string; params: Record<string, string | number> }): string {
  if (s.scenario === "service-stop") return `dừng ${s.params.service ?? "?"} trên ${s.host}`;
  const p = Object.entries(s.params).map(([k, v]) => `${k}=${v}`).join(" ");
  return `${s.scenario}${p ? ` ${p}` : ""} trên ${s.host}`;
}
