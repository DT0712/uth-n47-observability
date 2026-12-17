// Dưới menu: breadcrumb, nút làm mới, ô chọn khoảng thời gian; hàng chip lọc máy/dịch vụ.
// Bộ lọc nằm trên URL (?host=web&range=1h) để chia sẻ link và giữ khi tải lại trang.
import { RefreshCw, X } from "lucide-react";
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
}

export function PageToolbar({ crumbs, range, onRange, onRefresh, hosts, host, service, onFilter }: ToolbarProps) {
  const services = [...new Set(hosts.flatMap((h) => h.services.map((s) => s.name)))].sort();
  return (
    <>
      <div className="toolbar">
        <div className="breadcrumb">
          {crumbs.slice(0, -1).map((c) => `${c} › `)}
          <strong>{crumbs[crumbs.length - 1]}</strong>
        </div>
        <div className="spacer" />
        <button className="icon-btn" onClick={onRefresh} aria-label="Làm mới">
          <RefreshCw size={16} strokeWidth={1.5} />
        </button>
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
            onChange={(val) => onFilter({ host: val, service })}
            aria-label="Lọc theo máy"
            placeholder="+ Máy"
            options={hosts.map((h) => ({ value: h.name, label: h.name }))}
          />
        )}
        {!service && (
          <CustomSelect
            className="chip add"
            value=""
            onChange={(val) => onFilter({ host, service: val })}
            aria-label="Lọc theo dịch vụ"
            placeholder="+ Dịch vụ"
            options={services.map((s) => ({ value: s, label: s }))}
          />
        )}
      </div>
    </>
  );
}
