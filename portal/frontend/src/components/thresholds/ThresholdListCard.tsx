import type { Threshold } from "../../types";
import { Card, Empty } from "../Card";
import { THRESHOLD_META } from "./constants";

interface ThresholdListCardProps {
  entries: [string, number][];
  fpByMetric: Record<string, { rate: number; alertname: string }>;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  onlyNoisy: boolean;
  onToggleNoisy: (val: boolean) => void;
  onSelectMetric: (key: string) => void;
  /** Trạng thái chốt của từng ngưỡng (FR-P12): baselined = đã chốt theo baseline. */
  meta?: Record<string, Pick<Threshold, "status" | "basis">>;
}

export function ThresholdListCard({
  entries,
  fpByMetric,
  searchQuery,
  onSearchChange,
  onlyNoisy,
  onToggleNoisy,
  onSelectMetric,
  meta = {},
}: ThresholdListCardProps) {
  const getSensitivity = (key: string, val: number) => {
    const meta = THRESHOLD_META[key];
    if (!meta) return { label: "Mặc định", bg: "#f1f5f9", color: "#475569" };
    if (val < meta.safeMin) return { label: "Nhạy", bg: "#fef3c7", color: "#b45309" };
    if (val > meta.safeMax) return { label: "Lỏng", bg: "#fee2e2", color: "#b91c1c" };
    return { label: "Chuẩn", bg: "#dcfce7", color: "#15803d" };
  };

  return (
    <Card
      title="Ngưỡng đang chạy"
      sub="Bấm vào một dòng bất kỳ để xem giải thích và hướng dẫn sửa YAML"
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Tìm theo tên chỉ số hoặc khóa metric..."
          style={{
            flex: 1,
            minWidth: 180,
            padding: "8px 12px",
            borderRadius: 8,
            border: "1px solid #cbd5e1",
            fontSize: 12.5,
            background: "#ffffff",
            color: "#0f172a",
          }}
        />
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
            cursor: "pointer",
            color: "#334155",
            background: onlyNoisy ? "#fff7ed" : "#f8fafc",
            border: onlyNoisy ? "1px solid #fed7aa" : "1px solid #cbd5e1",
            padding: "7px 10px",
            borderRadius: 8,
            whiteSpace: "nowrap",
          }}
        >
          <input
            type="checkbox"
            checked={onlyNoisy}
            onChange={(e) => onToggleNoisy(e.target.checked)}
            style={{ accentColor: "#0f766e" }}
          />
          Chỉ hiện mục báo giả cao
        </label>
      </div>

      {entries.length === 0 ? (
        <Empty>Không tìm thấy ngưỡng phù hợp với bộ lọc hiện tại.</Empty>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Chỉ số</th>
              <th>Giá trị</th>
              <th>Trạng thái</th>
              <th>Đánh giá</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([key, value]) => {
              const info = THRESHOLD_META[key] ?? { label: key, unit: "" };
              const st = meta[key];
              const fp = fpByMetric[key];
              const sens = getSensitivity(key, value);
              return (
                <tr key={key} onClick={() => onSelectMetric(key)} style={{ cursor: "pointer" }}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>{info.label}</strong>
                      {fp && fp.rate >= 25 && (
                        <span
                          style={{
                            background: "#ffedd5",
                            color: "#c2410c",
                            padding: "2px 7px",
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 600,
                          }}
                        >
                          Báo giả {fp.rate}%
                        </span>
                      )}
                    </div>
                    <div className="mono muted" style={{ fontSize: 12 }}>{key}</div>
                  </td>
                  <td className="mono" style={{ color: "#0f766e", fontWeight: 700 }}>
                    {String(value)} <span className="muted" style={{ fontWeight: 400, fontSize: 11.5 }}>{info.unit}</span>
                  </td>
                  <td title={st?.basis || undefined}>
                    {st && (
                      <span className={`badge-sm ${st.status === "baselined" ? "st-closed" : "st-acknowledged"}`}>
                        {st.status === "baselined" ? "Đã chốt" : "Tạm thời"}
                      </span>
                    )}
                  </td>
                  <td>
                    <span style={{ background: sens.bg, color: sens.color, padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600 }}>
                      {sens.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}
