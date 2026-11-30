// Đầu trang: tên trang + mô tả ngắn bên trái, mốc cập nhật + nút làm mới và khoảng thời gian bên phải;
// dưới là hàng chip lọc máy/dịch vụ. Bộ lọc nằm trên URL (?host=web&range=1h) để chia sẻ link và giữ khi tải lại trang.
import { RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { dateTime } from "../format";
import type { OverviewHost } from "../types";
import { CustomSelect } from "./CustomSelect";

export interface ToolbarProps {
  crumbs: string[];
  range: string;
  onRange: (r: string) => void;
  onRefresh: () => void;
  hosts: OverviewHost[];
  host?: string;
  service?: string;
  onFilter: (f: { host?: string; service?: string }) => void;
  /** Thời điểm dữ liệu được tạo (ISO). Có thì hiện "Cập nhật … trước" và cảnh báo khi cũ. */
  asOf?: string | null;
}

/** Tuổi dữ liệu: dưới 60 s là bình thường, quá 60 s thì coi là cũ (chu kỳ scrape 15 s). */
function freshness(asOf: string | null | undefined) {
  if (!asOf) return null;
  const t = new Date(asOf).getTime();
  if (Number.isNaN(t)) return null;
  const age = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (age < 60) return { text: `Cập nhật ${age} giây trước`, stale: false, exact: dateTime(asOf) };
  if (age < 3600) return { text: `Cập nhật ${Math.floor(age / 60)} phút trước`, stale: true, exact: dateTime(asOf) };
  return { text: `Cập nhật ${dateTime(asOf)}`, stale: true, exact: dateTime(asOf) };
}

export function PageToolbar({ crumbs, range, onRange, onRefresh, hosts, host, service, onFilter, asOf }: ToolbarProps) {
  const services = [...new Set(hosts.flatMap((h) => h.services.map((s) => s.name)))].sort();
  const [, setTick] = useState(0);
  const [autoRefresh, setAutoRefresh] = useState<string>(() => {
    return localStorage.getItem("obslab_auto_refresh") || "0";
  });

  const [spinning, setSpinning] = useState(false);

  const triggerRefresh = () => {
    setSpinning(true);
    onRefresh();
    window.setTimeout(() => setSpinning(false), 450);
  };

  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 5000);
    return () => window.clearInterval(t);
  }, []);

  // Tự động làm mới theo chu kỳ được chọn
  useEffect(() => {
    const seconds = Number(autoRefresh);
    if (!seconds || seconds <= 0) return;
    const t = window.setInterval(() => {
      triggerRefresh();
    }, seconds * 1000);
    return () => window.clearInterval(t);
  }, [autoRefresh, onRefresh]);

  // Phím tắt toàn cục R kích hoạt sự kiện obslab:refresh
  useEffect(() => {
    const handleGlobalRefresh = () => {
      triggerRefresh();
    };
    window.addEventListener("obslab:refresh", handleGlobalRefresh);
    return () => window.removeEventListener("obslab:refresh", handleGlobalRefresh);
  }, [onRefresh]);

  const handleAutoRefreshChange = (val: string) => {
    setAutoRefresh(val);
    localStorage.setItem("obslab_auto_refresh", val);
  };

  const fresh = freshness(asOf);
  return (
    <>
      <header className="page-head">
        <div className="page-head-text">
          <h1>{crumbs[0]}</h1>
          {crumbs[1] && <p>{crumbs[1]}</p>}
        </div>
        <div className="page-head-actions">
          {fresh && (
            <span className={`freshness ${fresh.stale ? "stale" : ""}`} role="status" title={fresh.exact}>
              <span className="dot" aria-hidden="true" />
              {fresh.text}
            </span>
          )}
          <button className={`icon-btn ${spinning ? "is-spinning" : ""}`} onClick={triggerRefresh} aria-label="Làm mới (R)" title="Làm mới (phím R)">
            <RefreshCw size={16} strokeWidth={1.5} />
          </button>
          <CustomSelect
            className="range-select auto-refresh-select"
            value={autoRefresh}
            onChange={handleAutoRefreshChange}
            aria-label="Tự động làm mới"
            options={[
              { value: "0", label: "Tự động: Tắt" },
              { value: "15", label: "Tự động: 15s" },
              { value: "30", label: "Tự động: 30s" },
              { value: "60", label: "Tự động: 60s" },
            ]}
          />
          <CustomSelect
            className="range-select"
            value={range}
            onChange={onRange}
            aria-label="Khoảng thời gian"
            options={[
              { value: "1h", label: "1 giờ" },
              { value: "6h", label: "6 giờ" },
              { value: "24h", label: "24 giờ" },
            ]}
          />
        </div>
      </header>
      <div className="chips" aria-label="Bộ lọc">
        {host && (
          <button className="chip" onClick={() => onFilter({ service })} aria-label={`Bỏ lọc máy ${host}`}>
            Máy: <b>{host}</b> <X size={14} />
          </button>
        )}
        {service && (
          <button className="chip" onClick={() => onFilter({ host })} aria-label={`Bỏ lọc dịch vụ ${service}`}>
            Dịch vụ: <b>{service}</b> <X size={14} />
          </button>
        )}
        {!host && (
          <CustomSelect
            className="chip add"
            value=""
            placeholder="+ Máy"
            aria-label="Lọc theo máy"
            options={hosts.map((h) => ({ value: h.name, label: h.name }))}
            onChange={(val) => onFilter({ host: val, service })}
          />
        )}
        {!service && (
          <CustomSelect
            className="chip add"
            value=""
            placeholder="+ Dịch vụ"
            aria-label="Lọc theo dịch vụ"
            options={services.map((s) => ({ value: s, label: s }))}
            onChange={(val) => onFilter({ host, service: val })}
          />
        )}
      </div>
    </>
  );
}
