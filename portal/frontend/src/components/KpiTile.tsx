// Ô KPI trung tính: nhãn + số to dạng tabular, ghi chú mờ; bấm vào thì sang trang lọc sẵn.
// Icon là tuỳ chọn: hàng KPI để trống icon để số liệu là thứ duy nhất nổi bật.
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { Skeleton } from "./Skeleton";

/** danger/warning chỉ tô icon (khi có); giá trị vẫn là màu chữ chính để cả hàng không thành đèn báo. */
export type Tone = "neutral" | "accent" | "danger" | "warning";

export function KpiTile({ icon: Icon, label, value, tone = "neutral", to, note, loading = false }: {
  icon?: LucideIcon; label: string; value: string | number; tone?: Tone; to?: string; note?: string; loading?: boolean;
}) {
  const aria = loading ? `${label}: đang tải` : `${label}: ${value}${note ? ` (${note})` : ""}`;
  const isText = typeof value === "string" && !/^[\d,.\s]+(s|%)?$/.test(value);
  const body = (
    <>
      <div className="kpi-top">
        <span className="label">{label}</span>
        {Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" />}
      </div>
      {loading ? <Skeleton width={56} height={24} /> : (
        <div className={`value${isText ? " text" : ""}`}>{value}{note && <span className="note">{note}</span>}</div>
      )}
    </>
  );
  return to ? (
    <Link className={`kpi ${tone}`} to={to} aria-label={aria}>
      {body}
    </Link>
  ) : (
    <div className={`kpi ${tone}`} aria-label={aria}>
      {body}
    </div>
  );
}
