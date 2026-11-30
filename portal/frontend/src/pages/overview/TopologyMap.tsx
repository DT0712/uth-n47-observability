// Topology & Health Map của 3 node lab (monitor, web, db).
// Thiết kế tinh gọn theo hàng ngang (1 hàng 3 cột liền mạch), dễ nhìn, không tốn diện tích cuộn trang.
// Tuân thủ AGENTS.md: tokens.css, 4px grid, hairline outline, không glow.
import { Server, Database, ShieldCheck, ArrowRight, Radio } from "lucide-react";
import { Card } from "../../components/Card";
import { pct } from "../../format";
import type { Overview, OverviewHost } from "../../types";

interface TopologyMapProps {
  o: Overview | null;
  selectedHost?: string;
  onSelectHost: (host: string | undefined) => void;
}

export function TopologyMap({ o, selectedHost, onSelectHost }: TopologyMapProps) {
  const hosts = o?.hosts ?? [];
  const hostMap = new Map<string, OverviewHost>(hosts.map((h) => [h.name.toLowerCase(), h]));

  const monitorHost = hostMap.get("monitor");
  const webHost = hostMap.get("web");
  const dbHost = hostMap.get("db");

  const getNodeStatus = (h?: OverviewHost) => {
    if (!h) return { color: "var(--text-muted)", bg: "var(--bg-inset)", text: "Chưa nối" };
    if (h.open_incidents > 0) return { color: "var(--color-critical)", bg: "var(--st-open-bg)", text: `${h.open_incidents} sự cố` };
    if (h.up === false) return { color: "var(--color-critical)", bg: "var(--st-open-bg)", text: "Mất kết nối" };
    if (h.cpu_percent && h.cpu_percent > 80) return { color: "var(--color-warning)", bg: "var(--st-ack-bg)", text: "Tải cao" };
    return { color: "var(--color-ok)", bg: "var(--st-closed-bg)", text: "Bình thường" };
  };

  const renderCard = (
    name: string,
    tag: string,
    desc: string,
    h: OverviewHost | undefined,
    Icon: typeof Server,
    hostKey: string
  ) => {
    const st = getNodeStatus(h);
    const isSelected = selectedHost === hostKey;

    return (
      <button
        type="button"
        className={`topology-box ${isSelected ? "is-selected" : ""}`}
        onClick={() => onSelectHost(isSelected ? undefined : hostKey)}
        title={`Bấm để ${isSelected ? "bỏ lọc" : "lọc theo máy"} ${name}`}
      >
        <div className="topology-box-top">
          <div className="topology-box-icon" style={{ borderColor: st.color }}>
            <Icon size={16} strokeWidth={1.5} color="var(--text)" />
          </div>
          <div className="topology-box-info">
            <div className="topology-box-title">
              <span className="topology-box-name">{name}</span>
              <span className="topology-box-tag">{tag}</span>
            </div>
            <span className="topology-box-desc">{desc}</span>
          </div>
          <span className="topology-status-pill" style={{ color: st.color, background: st.bg }}>
            <span className="topology-dot" style={{ backgroundColor: st.color }} />
            {st.text}
          </span>
        </div>

        <div className="topology-box-stats">
          <div className="topology-stat">
            <span className="topology-stat-lbl">CPU</span>
            <span className="topology-stat-val">{h?.cpu_percent != null ? pct(h.cpu_percent) : "—"}</span>
          </div>
          <div className="topology-stat">
            <span className="topology-stat-lbl">RAM</span>
            <span className="topology-stat-val">{h?.memory_percent != null ? pct(h.memory_percent) : "—"}</span>
          </div>
          <div className="topology-stat">
            <span className="topology-stat-lbl">Đĩa</span>
            <span className="topology-stat-val">{h?.disk_percent != null ? pct(h.disk_percent) : "—"}</span>
          </div>
        </div>
      </button>
    );
  };

  return (
    <Card
      title="Sơ đồ Máy chủ & Luồng Vận hành"
      sub="Bấm vào từng khối để lọc nhanh dữ liệu toàn màn hình theo máy chủ đó"
    >
      <div className="topology-row">
        {/* Node 1: Web */}
        <div className="topology-col">
          {renderCard("web", "192.168.56.20", "Cổng Web & Nginx Proxy", webHost, Server, "web")}
        </div>

        {/* Mũi tên liên kết Web -> DB */}
        <div className="topology-link" aria-hidden="true">
          <div className="topology-link-line" />
          <div className="topology-link-badge">
            <ArrowRight size={14} />
            <span>SQL :5432</span>
          </div>
        </div>

        {/* Node 2: DB */}
        <div className="topology-col">
          {renderCard("db", "192.168.56.30", "Cơ sở dữ liệu PostgreSQL", dbHost, Database, "db")}
        </div>

        {/* Mũi tên thu thập Monitor */}
        <div className="topology-link" aria-hidden="true">
          <div className="topology-link-line dashed" />
          <div className="topology-link-badge">
            <Radio size={13} />
            <span>Scrape</span>
          </div>
        </div>

        {/* Node 3: Monitor */}
        <div className="topology-col">
          {renderCard("monitor", "192.168.56.10", "Prometheus & Alertmanager", monitorHost, ShieldCheck, "monitor")}
        </div>
      </div>
    </Card>
  );
}
