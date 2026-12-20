// Ô KPI pastel: icon nét mảnh, nhãn nhỏ, số to (kèm ghi chú nhỏ nếu có); bấm vào thì sang trang lọc sẵn.
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { usePresent } from "../display";
import { useCountUp } from "../hooks/useCountUp";
import { Skeleton } from "./Skeleton";
import { Help, type TermKey } from "./Term";

export type Tone = "peach" | "lavender" | "pink" | "blue" | "mint";

export function KpiTile({ icon: Icon, label, value, tone, to, note, help, loading = false, active }: {
  icon: LucideIcon; label: string; value: string | number; tone: Tone; to?: string; note?: string; loading?: boolean;
  help?: TermKey;  // chỉ dùng khi ô không phải là liên kết (không lồng nút trong <a>)
  /** Ô dùng làm bộ lọc: đang được áp dụng hay không. */
  active?: boolean;
}) {
  const aria = loading ? `${label}: đang tải` : `${label}: ${value}${note ? ` (${note})` : ""}`;
  const isText = typeof value === "string" && !/^[\d,.\s]+(s|%)?$/.test(value);
  const shown = useCountUp(value, usePresent() && !loading);
  const body = (
    <>
      <span className="kpi-icon" aria-hidden="true">
        <Icon size={20} strokeWidth={1.75} />
      </span>
      <div>
        <div className="label">{label}{help && !to && <> <Help term={help} /></>}</div>
        {loading ? <Skeleton width={56} height={26} /> : (
          <div className={`value${isText ? " text" : ""}`}>{shown}{note && <span className="note">{note}</span>}</div>
        )}
      </div>
    </>
  );
  return to ? (
    <Link className={`kpi ${tone}${active ? " active" : ""}`} to={to} aria-label={aria} aria-current={active ? "true" : undefined}>
      {body}
    </Link>
  ) : (
    <div className={`kpi ${tone}`} aria-label={aria}>
      {body}
    </div>
  );
}
