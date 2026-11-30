// Dải 6 ô KPI tổng quan — số đọc ngay, không icon trang trí.
import { KpiTile } from "../../components/KpiTile";
import { seconds } from "../../format";
import type { Overview } from "../../types";

export function KpiStrip({ o }: { o: Overview | null }) {
  const down = o ? o.hosts.filter((h) => h.up === false).length : null;
  const v = (x: number | null | undefined) => (x === null || x === undefined ? "—" : x);
  const loading = !o;
  return (
    <div className="overview-kpis">
      <KpiTile loading={loading} label="Máy đang giám sát" value={v(o?.hosts.length)} to="/may-dich-vu" />
      <KpiTile tone={down ? "danger" : "neutral"} loading={loading} label="Máy DOWN" value={v(down)} to="/may-dich-vu" />
      <KpiTile tone="warning" loading={loading} label="Cảnh báo đang bắn (đợt)" value={v(o?.open_incidents.firing)} to="/su-co?firing=true" />
      <KpiTile tone="warning" loading={loading} label="Sự cố chưa đóng" value={v(o?.open_incidents.total)} to="/su-co"
               note={o?.open_incidents.test ? `${o.open_incidents.test} thử nghiệm` : undefined} />
      <KpiTile loading={loading} label="Kịch bản lỗi đang chạy" value={v(o?.faults_running)} to="/kich-ban-loi" />
      <KpiTile tone="accent" loading={loading} label="Thời gian phát hiện TB"
               value={o?.detection_mean_s != null ? seconds(o.detection_mean_s) : "—"} to="/kich-ban-loi"
               note={o?.detection_mean_s != null ? "trung bình các lần có phát hiện" : undefined} />
    </div>
  );
}
