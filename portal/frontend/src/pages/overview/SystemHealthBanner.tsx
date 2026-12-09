// Hero Banner tổng quan tình trạng toàn lab: Tất cả bình thường hoặc Cảnh báo sự cố.
// Tuân thủ AGENTS.md: không glow, hairline border, tokens.css, font Lexend.
import { CheckCircle2, ShieldAlert } from "lucide-react";
import type { Overview } from "../../types";

export function SystemHealthBanner({ o }: { o: Overview | null }) {
  if (!o) return null;

  const downHosts = o.hosts.filter((h) => h.up === false);
  const upCount = o.hosts.filter((h) => h.up === true).length;
  const openIncidents = o.open_incidents.total;
  const firingCount = o.open_incidents.firing;
  const isHealthy = downHosts.length === 0 && openIncidents === 0;

  return (
    <div className={`health-banner ${isHealthy ? "is-healthy" : "is-degraded"}`}>
      <div className="health-banner-left">
        <div className="health-banner-icon">
          {isHealthy ? (
            <CheckCircle2 size={24} strokeWidth={2} color="var(--status-up)" />
          ) : (
            <ShieldAlert size={24} strokeWidth={2} color="var(--sev-critical)" />
          )}
        </div>
        <div className="health-banner-text">
          <div className="health-banner-title">
            {isHealthy ? "Tất cả hệ thống đang hoạt động bình thường" : "Phát hiện vấn đề trên hạ tầng Lab"}
          </div>
          <div className="health-banner-sub">
            {isHealthy
              ? `${upCount}/${o.hosts.length} máy chủ UP · ${o.hosts.flatMap((h) => h.services).filter((s) => s.up).length} dịch vụ đang chạy ổn định · Không có cảnh báo đang kích hoạt`
              : `${downHosts.length > 0 ? `${downHosts.length} máy chủ mất kết nối. ` : ""}${openIncidents} sự cố đang mở (${firingCount} cảnh báo đang firing).`}
          </div>
        </div>
      </div>

      <div className="health-banner-right">
        <div className="health-live-pill">
          <span className="health-live-dot" aria-hidden="true" />
          <span>Tự cập nhật 15 giây</span>
        </div>
      </div>
    </div>
  );
}
