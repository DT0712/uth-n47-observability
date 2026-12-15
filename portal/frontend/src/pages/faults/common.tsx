// Phần dùng chung của các trang kịch bản lỗi: trạng thái lần chạy, cách ghi số, bộ lọc đồng bộ URL, nhãn "ít mẫu".
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import type { RunQuery } from "../../api/endpoints";
import { CustomSelect } from "../../components/CustomSelect";
import { Help } from "../../components/Term";
import { MODE_LABEL, num1, RUN_STATUS_LABEL } from "../../format";
import type { FaultRun } from "../../types";

export const ACTIVE = new Set(["pending", "running", "recovering"]);
export const MIN_SAMPLES = 5;

export const sec = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${num1(v)} s`);

export function RunStatus({ r }: { r: FaultRun }) {
  const cls = r.status === "completed" ? "st-closed" : r.status === "failed" || r.status === "cancelled" ? "st-open"
    : "st-acknowledged";
  return (
    <span className="status-badges">
      <span className={`badge-sm ${cls}`}>{RUN_STATUS_LABEL[r.status] ?? r.status}</span>
      {r.mode === "explore" && <span className="badge-sm mode-explore" title="Không tính vào thống kê thời gian phát hiện">{MODE_LABEL.explore}</span>}
      {!r.valid && <span className="badge-sm st-firing" title={r.invalid_reasons.join("; ")}>không hợp lệ</span>}
    </span>
  );
}

export function FewBadge({ n }: { n: number }) {
  if (n >= MIN_SAMPLES) return null;
  return <span className="badge-sm st-acknowledged" title={`Chỉ có ${n} mẫu (dưới ${MIN_SAMPLES}): số liệu chỉ để tham khảo`}>ít mẫu</span>;
}

// ------------------------------------------------------------------ bộ lọc trên URL
const KEYS = ["status", "scenario", "host", "mode", "valid", "from", "to"] as const;
type FilterKey = (typeof KEYS)[number];
export type RunFilters = Partial<Record<FilterKey, string>>;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Ngày YYYY-MM-DD theo giờ máy người xem -> mốc 0 giờ ngày đó (addDays = 1: 0 giờ ngày sau). Sai định dạng thì bỏ qua. */
export function dayStart(day: string | undefined, addDays = 0): string | undefined {
  const g = DATE.exec(day ?? "");
  if (!g) return undefined;
  return new Date(Number(g[1]), Number(g[2]) - 1, Number(g[3]) + addDays).toISOString();
}

/** Bộ lọc trên URL -> tham số API. "Đến ngày" tính cả ngày đó. */
export function toQuery(f: RunFilters): RunQuery {
  const { from, to, ...rest } = f;
  return { ...rest, from: dayStart(from), to: dayStart(to, 1) };
}

export function useRunFilters() {
  const [params, setParams] = useSearchParams();
  const key = params.toString();
  const filters = useMemo<RunFilters>(() => {
    const p = new URLSearchParams(key);
    return Object.fromEntries(KEYS.flatMap((k) => (p.get(k) ? [[k, p.get(k)!]] : [])));
  }, [key]);
  const update = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    if (!("page" in next)) p.delete("page");  // đổi bộ lọc thì về trang 1
    setParams(p, { replace: true });
  };
  const clear = () => update(Object.fromEntries(KEYS.map((k) => [k, undefined])));
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  return { filters, update, clear, page, params };
}

const SCENARIOS = [
  ["cpu", "CPU cao"], ["memory", "RAM cao"], ["disk", "Đĩa đầy"], ["service-stop", "Dừng dịch vụ"],
  ["latency", "Phản hồi chậm"], ["errors", "Lỗi 5xx"],
];
const select = (all: string, rows: string[][]) => [{ value: "", label: all }, ...rows.map(([value, label]) => ({ value, label }))];

/** only: trang thống kê chỉ lọc kịch bản, máy, ngày (chế độ và hiệu lực luôn cố định). */
export function FilterBar({ filters, update, clear, only }: {
  filters: RunFilters; update: (n: Record<string, string | undefined>) => void; clear: () => void; only?: FilterKey[];
}) {
  const show = (k: FilterKey) => !only || only.includes(k);
  const pick = (k: FilterKey, label: string, options: { value: string; label: string }[]) => show(k) && (
    <CustomSelect className="filter-select" aria-label={label} value={filters[k] ?? ""} onChange={(v) => update({ [k]: v })} options={options} />
  );
  return (
    <div className="chips" role="group" aria-label="Bộ lọc">
      {pick("scenario", "Lọc kịch bản", select("Mọi kịch bản", SCENARIOS))}
      {pick("host", "Lọc máy", select("Mọi máy", [["web", "web"], ["db", "db"]]))}
      {pick("status", "Lọc trạng thái", select("Mọi trạng thái", [["pending,running,recovering", "Đang hoạt động"], ["completed", "Hoàn tất"],
        ["failed", "Thất bại"], ["cancelled", "Đã hủy"]]))}
      {pick("mode", "Lọc chế độ", select("Mọi chế độ", [["measure", MODE_LABEL.measure], ["explore", MODE_LABEL.explore]]))}
      {show("mode") && <Help term="mode" />}
      {pick("valid", "Lọc hiệu lực", select("Hợp lệ và không", [["true", "Hợp lệ"], ["false", "Không hợp lệ"]]))}
      {(["from", "to"] as const).map((k) => (
        <label key={k} className="date-filter">{k === "from" ? "Từ ngày" : "Đến ngày"}
          <input type="date" value={filters[k] ?? ""} min={k === "to" ? filters.from : undefined} max={k === "from" ? filters.to : undefined}
                 onChange={(e) => update({ [k]: e.target.value })} /></label>
      ))}
      {Object.keys(filters).some((k) => show(k as FilterKey)) && <button type="button" className="btn btn-sm" onClick={clear}>Xóa bộ lọc</button>}
    </div>
  );
}
