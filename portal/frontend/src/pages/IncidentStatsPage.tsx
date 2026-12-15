// Thống kê sự cố (UC26, FR-P28): MTTA, MTTR, báo giả, đạt SLA theo tuần, máy, loại cảnh báo. Không tính sự cố thử nghiệm.
import { ChartColumn, Download, RefreshCw, ShieldCheck, ThumbsDown, Timer, Wrench } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
import { KpiTile } from "../components/KpiTile";
import { SkeletonTable } from "../components/Skeleton";
import { useToast } from "../components/Toast";
import { WeeklyCountChart, WeeklyTimeChart } from "../components/WeeklyCharts";
import { pct, SEVERITY_LABEL, span, weekLabel } from "../format";
import { usePolling } from "../hooks/usePolling";
import { useTitle } from "../hooks/useTitle";
import type { IncidentStatsRow } from "../types";

const TOP = 5;
const WEEK_MS = 7 * 86400000;
const PRESETS = [{ value: "4", label: "4 tuần" }, { value: "8", label: "8 tuần" }, { value: "12", label: "12 tuần" },
                 { value: "tuy-chon", label: "Tùy chọn" }];
/** Windows và Chrome cũ báo tên cũ của múi giờ Việt Nam, máy chủ có thể không có tên này. */
const TZ = (() => {
  const z = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return !z || z === "Asia/Saigon" ? "Asia/Ho_Chi_Minh" : z;
})();

/** 00:00 thứ Hai (giờ trình duyệt) của tuần cách đây `n - 1` tuần. */
export function weeksAgo(n: number, now = new Date()): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * (n - 1));
  return d;
}

const rate = (v: number | null | undefined) => (v == null ? "—" : pct(v * 100));

export function IncidentStatsPage() {
  useTitle("Thống kê sự cố");
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const preset = PRESETS.some((p) => p.value === params.get("ky")) ? params.get("ky")! : "8";
  const host = params.get("host") ?? "", severity = params.get("severity") ?? "";
  const fromDay = params.get("tu") ?? "", toDay = params.get("den") ?? "";
  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };

  // Khoảng đang xem; kỳ trước là khoảng liền trước, cùng độ dài
  const { q, prev } = useMemo(() => {
    const custom = preset === "tuy-chon" && fromDay && toDay;
    const start = custom ? new Date(`${fromDay}T00:00`) : weeksAgo(preset === "tuy-chon" ? 8 : Number(preset));
    const end = custom ? new Date(`${toDay}T00:00`) : null;
    end?.setDate(end.getDate() + 1); // gồm cả ngày kết thúc
    const length = end ? end.getTime() - start.getTime() : Math.ceil((Date.now() - start.getTime()) / WEEK_MS) * WEEK_MS;
    const common = { host: host || undefined, severity: severity || undefined, tz: TZ };
    return {
      q: { ...common, from: start.toISOString(), to: end?.toISOString() },
      prev: { ...common, from: new Date(start.getTime() - Math.max(length, 0)).toISOString(), to: start.toISOString() },
    };
  }, [preset, fromDay, toDay, host, severity]);
  const stats = usePolling(() => ep.getIncidentStats(q), [q], 60000);
  const before = usePolling(() => ep.getIncidentStats(prev).catch(() => null), [prev], 300000);
  const hosts = usePolling(() => ep.listHosts(), [], 300000);
  const s = stats.error ? null : stats.data, p = before.data?.summary;

  async function exportCsv() {
    setExporting(true);
    try {
      await ep.exportIncidentStats(q);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không xuất được CSV");
    } finally {
      setExporting(false);
    }
  }

  const note = (text: string) => (p && text !== "—" ? `kỳ trước ${text}` : undefined);
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/su-co">Sự cố</Link> › <strong>Thống kê</strong></div>
        <div className="spacer" />
        <button className="btn btn-sm" onClick={exportCsv} disabled={exporting || !s}>
          <Download size={14} aria-hidden="true" />{exporting ? "Đang xuất…" : "Xuất CSV"}</button>
        <button className="icon-btn" onClick={() => { stats.refresh(); before.refresh(); }} aria-label="Làm mới">
          <RefreshCw size={16} strokeWidth={1.65} aria-hidden="true" /></button>
      </div>

      <div className="chips" aria-label="Bộ lọc thống kê">
        {PRESETS.map((x) => (
          <button key={x.value} type="button" className={`chip-btn${preset === x.value ? " is-active" : ""}`}
                  aria-pressed={preset === x.value} onClick={() => set({ ky: x.value })}>{x.label}</button>
        ))}
        {preset === "tuy-chon" && <>
          <label className="check">Từ <input type="date" className="stats-date" aria-label="Từ ngày" value={fromDay} max={toDay || undefined}
                                           onChange={(e) => set({ tu: e.target.value })} /></label>
          <label className="check">đến <input type="date" className="stats-date" aria-label="Đến ngày" value={toDay} min={fromDay || undefined}
                                            onChange={(e) => set({ den: e.target.value })} /></label>
        </>}
        <CustomSelect className="filter-select" aria-label="Máy" value={host} onChange={(v) => set({ host: v })}
                      options={[{ value: "", label: "Mọi máy" }, ...(hosts.data ?? []).map((h) => ({ value: h.name, label: h.name }))]} />
        <CustomSelect className="filter-select" aria-label="Mức độ" value={severity} onChange={(v) => set({ severity: v })}
                      options={[{ value: "", label: "Mọi mức độ" }, ...Object.entries(SEVERITY_LABEL).map(([value, label]) => ({ value, label }))]} />
      </div>
      {preset === "tuy-chon" && !(fromDay && toDay) && <p className="notice info">Chọn đủ hai ngày; trong lúc chờ đang hiện 8 tuần gần nhất.</p>}
      {stats.error && <ErrorBox>Không tải được thống kê: {stats.error.message}</ErrorBox>}

      {!stats.error && <>
        <div className="kpi-grid kpi-row four">
          <KpiTile icon={Timer} tone="blue" loading={!s} label="MTTA (xác nhận)" value={span(s?.summary.mtta_s)} note={note(span(p?.mtta_s))} />
          <KpiTile icon={Wrench} tone="peach" loading={!s} label="MTTR (khắc phục)" value={span(s?.summary.mttr_s)} note={note(span(p?.mttr_s))} />
          <KpiTile icon={ThumbsDown} tone="pink" loading={!s} label="Tỉ lệ báo giả" value={rate(s?.summary.false_positive_rate)}
                   note={note(rate(p?.false_positive_rate))} />
          <KpiTile icon={ShieldCheck} tone="mint" loading={!s} label="Khắc phục đúng SLA" value={rate(s?.summary.sla_resolve_met_rate)}
                   note={note(rate(p?.sla_resolve_met_rate))} />
        </div>
        {s && <p className="sub stats-note"><ChartColumn size={14} aria-hidden="true" />
          {s.summary.incidents} sự cố, {s.summary.closed} đã đóng. Không tính {s.test_excluded} sự cố thử nghiệm; MTTR không tính báo giả.</p>}
        {!s ? <SkeletonTable rows={5} cols={6} label="Đang tải thống kê" />
          : s.summary.incidents === 0 ? <Card title="Theo tuần"><Empty>Không có sự cố nào trong khoảng này.</Empty></Card> : <>
            <div className="chart-grid stats-block">
              <Card title="Thời gian xử lý theo tuần" sub="Trung bình theo tuần mở sự cố"><WeeklyTimeChart weeks={s.by_week} /></Card>
              <Card title="Số sự cố theo tuần" sub="Tuần bắt đầu từ thứ Hai"><WeeklyCountChart weeks={s.by_week} /></Card>
            </div>
            <StatsTable title="Theo loại cảnh báo" sub={`Sắp theo số sự cố; ${TOP} loại nhiều nhất in đậm`} head="Cảnh báo" rows={s.by_alertname} top={TOP} />
            <StatsTable title="Theo máy" head="Máy" rows={s.by_host} />
            <StatsTable title="Theo tuần" head="Tuần từ" rows={[...s.by_week].reverse()} label={weekLabel} />
          </>}
      </>}
    </div>
  );
}

function StatsTable({ title, sub, head, rows, top = 0, label = (k) => k }: {
  title: string; sub?: string; head: string; rows: IncidentStatsRow[]; top?: number; label?: (key: string) => string;
}) {
  return (
    <div className="stats-block">
      <Card title={title} sub={sub}>
        <div className="table-pro-wrap">
          <table className="table-pro">
            <thead><tr><th>{head}</th><th className="num">Sự cố</th><th className="num">Đã đóng</th><th className="num">MTTA</th>
              <th className="num">MTTR</th><th className="num">Báo giả</th><th className="num">Xác nhận đúng SLA</th>
              <th className="num">Khắc phục đúng SLA</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key}>
                  <td>{i < top ? <b>{label(r.key)}</b> : label(r.key)}</td>
                  <td className="num">{i < top ? <b>{r.incidents}</b> : r.incidents}</td>
                  <td className="num">{r.closed}</td>
                  <td className="num">{span(r.mtta_s)}</td>
                  <td className="num">{span(r.mttr_s)}</td>
                  <td className="num">{rate(r.false_positive_rate)}</td>
                  <td className="num">{rate(r.sla_ack_met_rate)}</td>
                  <td className="num">{rate(r.sla_resolve_met_rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
