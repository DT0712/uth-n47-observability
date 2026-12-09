// Dải 6 ô KPI tổng quan — số đọc ngay, kèm icon tương ứng để nhận diện nhanh theo phong cách Bento/Data-dense.
import { Server, AlertTriangle, Bell, ShieldAlert, Flame, Timer } from "lucide-react";
import { qs } from "../../api/client";
import { KpiTile } from "../../components/KpiTile";
import { seconds } from "../../format";
import type { Overview } from "../../types";

export function KpiStrip({ o, host, service }: { o: Overview | null; host?: string; service?: string }) {
  const down = o ? o.hosts.filter((h) => h.up === false).length : null;
  const v = (x: number | null | undefined) => (x === null || x === undefined ? "—" : x);
  const loading = !o;
  const hostLink = host ? `/may-dich-vu${qs({ q: host })}` : "/may-dich-vu";
  const downLink = down ? "/may-dich-vu?filter=down" : "/may-dich-vu";
  const firingLink = `/su-co${qs({ firing: "true", host, service })}`;
  const openLink = `/su-co${qs({ host, service })}`;
  return (
    <div className="overview-kpis">
      <KpiTile icon={Server} loading={loading} label="Máy đang giám sát" value={v(o?.hosts.length)} to={hostLink} />
      <KpiTile icon={AlertTriangle} tone={down ? "danger" : "neutral"} loading={loading} label="Máy DOWN" value={v(down)} to={downLink} />
      <KpiTile icon={Bell} tone="warning" loading={loading} label="Cảnh báo đang bắn (đợt)" value={v(o?.open_incidents.firing)} to={firingLink} />
      <KpiTile icon={ShieldAlert} tone="warning" loading={loading} label="Sự cố chưa đóng" value={v(o?.open_incidents.total)} to={openLink}
               note={o?.open_incidents.test ? `${o.open_incidents.test} thử nghiệm` : undefined} />
      <KpiTile icon={Flame} loading={loading} label="Kịch bản lỗi đang chạy" value={v(o?.faults_running)} to="/kich-ban-loi" />
      <KpiTile icon={Timer} tone="accent" loading={loading} label="Thời gian phát hiện TB"
               value={o?.detection_mean_s != null ? seconds(o.detection_mean_s) : "—"} to="/kich-ban-loi"
               note={o?.detection_mean_s != null ? "trung bình các lần có phát hiện" : undefined} />
    </div>
  );
}
