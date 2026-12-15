// Hàng KPI đầu trang Sự cố: đếm sự cố chưa đóng, không tính sự cố thử nghiệm (BR-09). Bấm một ô thì bảng lọc đúng các sự cố
// được đếm; bấm lại ô đang chọn thì bỏ lọc. MTTA, MTTR lấy từ thống kê 30 ngày gần nhất.
import { AlarmClockOff, AlertOctagon, AlertTriangle, BellRing, Timer, UserX, Wrench } from "lucide-react";
import * as ep from "../../api/endpoints";
import { KpiTile, type Tone } from "../../components/KpiTile";
import { spanShort } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import type { IncidentCounts } from "../../types";

const STATS_DAYS = 30;
const TILES: { key: keyof IncidentCounts; label: string; icon: typeof Timer; tone: Tone; filter: [string, string] }[] = [
  { key: "critical", label: "Nghiêm trọng", icon: AlertOctagon, tone: "pink", filter: ["severity", "critical"] },
  { key: "warning", label: "Mức Cao", icon: AlertTriangle, tone: "peach", filter: ["severity", "warning"] },
  { key: "firing", label: "Đang kích hoạt", icon: BellRing, tone: "pink", filter: ["firing", "true"] },
  { key: "unassigned", label: "Chưa có người phụ trách", icon: UserX, tone: "blue", filter: ["assignee", "none"] },
  { key: "sla_breached", label: "Quá SLA", icon: AlarmClockOff, tone: "peach", filter: ["sla", "breached"] },
];
const FILTERS = ["status", "severity", "host", "alertname", "firing", "false_positive", "test", "assignee", "sla"];

export function IncidentKpis({ counts, params }: { counts: IncidentCounts | null; params: URLSearchParams }) {
  const stats = usePolling(() => ep.getIncidentStats({ from: new Date(Date.now() - STATS_DAYS * 86400_000).toISOString() }), [], 300000);
  const mean = (v: number | null | undefined) => (v == null ? "—" : spanShort(v));
  const note = `${STATS_DAYS} ngày gần nhất`;
  const on = FILTERS.filter((k) => params.get(k) !== null);
  return (
    <div className="incident-kpis" role="group" aria-label="Tổng quan sự cố chưa đóng">
      {TILES.map(({ key, label, icon, tone, filter: [k, v] }) => {
        const active = on.length === 1 && params.get(k) === v;
        return <KpiTile key={key} icon={icon} tone={tone} label={label} value={counts?.[key] ?? "—"} loading={!counts}
                        active={active} to={active ? "/su-co" : `/su-co?${k}=${v}`} />;
      })}
      <KpiTile icon={Timer} tone="lavender" label="MTTA" value={mean(stats.data?.summary?.mtta_s)} note={note} loading={stats.loading && !stats.data} to="/thong-ke-su-co" />
      <KpiTile icon={Wrench} tone="mint" label="MTTR" value={mean(stats.data?.summary?.mttr_s)} note={note} loading={stats.loading && !stats.data} to="/thong-ke-su-co" />
    </div>
  );
}
