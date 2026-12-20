// Thành phần dùng chung cho nhóm trang Máy & dịch vụ: thanh đo tài nguyên, biểu đồ gom metric, sự cố liên quan, Grafana.
import { Check, Copy, Cpu, Database, ExternalLink, Globe } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { Ago } from "../../components/Ago";
import { IncidentStatusBadge, SeverityBadge } from "../../components/Badges";
import { Card, Empty, ErrorBox } from "../../components/Card";
import { CustomSelect } from "../../components/CustomSelect";
import { SkeletonChart } from "../../components/Skeleton";
import { LineChartCard } from "../../components/charts";
import { pct } from "../../format";
import { dashboardUid, GRAFANA_PANELS, soloUrl, withRange } from "../../grafana";
import type { IncidentSummary, MetricSeries, MetricSeriesSet } from "../../types";

export const RANGES: { value: ep.MetricRange; label: string }[] = [
  { value: "15m", label: "15 phút" }, { value: "1h", label: "1 giờ" }, { value: "6h", label: "6 giờ" },
  { value: "24h", label: "24 giờ" }, { value: "7d", label: "7 ngày" },
];

export const METRIC_TITLE: Record<string, [string, string]> = {
  cpu: ["CPU", "%"], memory: ["RAM", "%"], disk: ["Đĩa", "%"], network_rx: ["Mạng nhận", "B/s"], network_tx: ["Mạng gửi", "B/s"],
  up: ["Trạng thái up (1 = up)", "0/1"], probe_success: ["Probe thành công (1 = ok)", "0/1"], probe_duration: ["Thời gian probe", "s"],
  request_rate: ["Request/giây", "rps"], latency_p95: ["Độ trễ p95", "s"], error_ratio: ["Tỉ lệ lỗi 5xx", "ratio"],
  connections_active: ["Kết nối đang mở", "count"], connections_usage: ["% kết nối PostgreSQL", "%"],
  transactions: ["Giao dịch/giây", "rps"],
};

export function useRange(): [ep.MetricRange, (r: string) => void] {
  const [params, setParams] = useSearchParams();
  const range = (params.get("range") ?? "1h") as ep.MetricRange;
  return [range, (r) => {
    const p = new URLSearchParams(params);
    p.set("range", r);
    setParams(p, { replace: true });
  }];
}

export function RangeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <CustomSelect
      className="range-select"
      aria-label="Khoảng thời gian"
      value={value}
      onChange={onChange}
      options={RANGES}
    />
  );
}

export function CopyBtn({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button type="button" className="copy-inline-btn" onClick={copy} aria-label={`Sao chép ${label}`} title={`Sao chép ${label}`}>
      {copied ? <Check size={13} strokeWidth={2} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.65} aria-hidden="true" />}
    </button>
  );
}

/** Thanh đo tài nguyên trực quan đổi màu theo ngưỡng tải (< 70% xanh, 70–85% cam, ≥ 85% đỏ). */
export function ResourceBar({ label, value, invertUptime = false }: {
  label: string; value: number | null | undefined; invertUptime?: boolean;
}) {
  const clamped = value === null || value === undefined || Number.isNaN(value) ? null : Math.max(0, Math.min(100, value));
  let tone = "is-ok";
  if (clamped !== null) {
    if (invertUptime) tone = clamped < 95 ? "is-bad" : clamped < 99 ? "is-warn" : "is-ok";
    else tone = clamped >= 85 ? "is-bad" : clamped >= 70 ? "is-warn" : "is-ok";
  }
  return (
    <div className="res-bar-row">
      <div className="res-bar-head"><span>{label}</span><b>{pct(value)}</b></div>
      <div className="res-bar-track" aria-hidden="true">
        <div className={`res-bar-fill ${tone}`} style={{ width: `${clamped ?? 0}%` }} />
      </div>
    </div>
  );
}

export function ServiceKindIcon({ name }: { name: string }) {
  const k = name.toLowerCase();
  if (k.includes("postgres") || k.includes("db")) return <Database size={16} strokeWidth={1.7} aria-hidden="true" />;
  if (k.includes("nginx") || k.includes("web") || k.includes("http")) return <Globe size={16} strokeWidth={1.7} aria-hidden="true" />;
  return <Cpu size={16} strokeWidth={1.7} aria-hidden="true" />;
}

/** Mở dashboard Grafana với biến của đối tượng và khoảng thời gian đang chọn (FR-P05). */
export function GrafanaButton({ url, range }: { url: string | null | undefined; range?: string }) {
  if (!url) return null;
  return (
    <a className="btn" href={range ? withRange(url, range) : url} target="_blank" rel="noreferrer">
      Mở Grafana <ExternalLink size={13} strokeWidth={1.5} style={{ verticalAlign: -2 }} />
    </a>
  );
}

/** Panel Grafana nhúng d-solo (FR-P06, ADR-0008). */
export function GrafanaPanels({ url, range }: { url: string | null | undefined; range: string }) {
  const panels = url ? GRAFANA_PANELS[dashboardUid(url) ?? ""] : undefined;
  if (!url || !panels) return null;
  return (
    <Card title="Panel Grafana" sub="Nhúng từ Grafana (Viewer ẩn danh). Panel trống thì kiểm Grafana ở cổng 3000 hoặc dùng nút Mở Grafana.">
      <div className="grafana-panels">
        {panels.map((p) => (
          <iframe key={`${p.id}-${range}`} title={`Grafana: ${p.title}`} src={soloUrl(url, p.id, range)} loading="lazy" />
        ))}
      </div>
    </Card>
  );
}

/** Gom các series cùng `metric` thành một biểu đồ (vd. đĩa có nhiều phân vùng). */
export function MetricCharts({ set, error }: { set: MetricSeriesSet | null; error: Error | null }) {
  if (error) {
    return <ErrorBox>{/prometheus/i.test(error.message) ? "Không đọc được Prometheus. Biểu đồ sẽ hiện khi portal nối với lab." : error.message}</ErrorBox>;
  }
  if (!set) return <div className="chart-grid">{[0, 1, 2, 3].map((i) => <section className="card" key={i}><SkeletonChart label="Đang tải biểu đồ" /></section>)}</div>;
  const groups = new Map<string, MetricSeries[]>();
  for (const s of set.series) groups.set(s.metric, [...(groups.get(s.metric) ?? []), s]);
  if (groups.size === 0) return <Empty>Không có dữ liệu trong khoảng này.</Empty>;
  return (
    <div className="chart-grid">
      {[...groups.entries()].map(([metric, series]) => {
        const [title, unit] = METRIC_TITLE[metric] ?? [metric, series[0].unit];
        return (
          <Card key={metric} title={title} sub={series.length > 1 ? `${series.length} đường` : undefined}>
            <LineChartCard series={series} unit={unit} label={title} />
          </Card>
        );
      })}
    </div>
  );
}

export function IncidentsCard({ items, title = "Sự cố liên quan" }: { items: IncidentSummary[]; title?: string }) {
  return (
    <Card title={title} sub="Chưa đóng">
      {items.length === 0 ? <Empty>Không có sự cố đang mở.</Empty> : (
        <table className="table">
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td><SeverityBadge severity={i.severity} /></td>
                <td><Link to={`/su-co/${i.id}`}>{i.alertname}</Link></td>
                <td><IncidentStatusBadge status={i.status} firing={i.firing} /></td>
                <td className="muted"><Ago at={i.opened_at} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
