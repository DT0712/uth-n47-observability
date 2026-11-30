// Định dạng số và thời gian hiển thị (tiếng Việt, giờ theo trình duyệt).
// Mọi con số trên giao diện đi qua đây để bảng và biểu đồ không lệch nhau (3,5 % chứ không phải 3.5%).
const nf1 = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${nf1.format(v)} %`);
export const num1 = (v: number | null | undefined) => (v === null || v === undefined ? "—" : nf1.format(v));

/** Giá trị một điểm dữ liệu theo đơn vị của chỉ số (tooltip, nhãn ngưỡng). */
export function metricValue(unit: string, v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  switch (unit) {
    case "%": return `${nf1.format(v)} %`;
    case "ratio": return `${nf1.format(v * 100)} %`;  // backend trả 0–1, người đọc cần %
    case "s": return seconds(v);
    case "rps": return `${nf2.format(v)} req/s`;
    case "B/s": return bytesPerSec(v);
    case "0/1": return v ? "1 (up)" : "0 (down)";
    default: return nf2.format(v);
  }
}

/** Nhãn trục Y: ngắn hơn tooltip, cùng đơn vị và cùng dấu thập phân. */
export function metricAxis(unit: string, v: number): string {
  switch (unit) {
    case "%": return `${nf1.format(v)} %`;
    case "ratio": return `${nf1.format(v * 100)} %`;
    case "s": return v < 1 ? `${Math.round(v * 1000)} ms` : `${nf1.format(v)} s`;
    case "B/s": return bytesPerSec(v);
    case "rps": return nf1.format(v);
    default: return nf1.format(v);
  }
}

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
  return v < 1 ? `${Math.round(v * 1000)} ms` : `${nf1.format(v)} s`;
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
  admin_stopped: "Admin dừng", backend_restarted: "Backend khởi động lại",
};
