import { useState } from "react";
import { ALERT_TO_METRIC, THRESHOLD_META } from "./constants";

interface FalsePositiveRow {
  alertname: string;
  total: number;
  false_positives: number;
  fp_rate: number;
}

interface ThresholdDetailDrawerProps {
  metricKey: string | null;
  value: number | undefined;
  fpRows: FalsePositiveRow[];
  onClose: () => void;
}

export function ThresholdDetailDrawer({ metricKey, value, fpRows, onClose }: ThresholdDetailDrawerProps) {
  const [copiedLine, setCopiedLine] = useState(false);

  if (!metricKey) return null;

  const meta = THRESHOLD_META[metricKey];
  const label = meta?.label ?? metricKey;
  const unit = meta?.unit ?? "";
  const description = meta?.description ?? "Chỉ số ngưỡng giám sát hệ thống được đồng bộ từ Prometheus.";
  const tuningTip = meta?.tuningTip ?? "Điều chỉnh trong tệp cấu hình YAML và nạp lại quy tắc Prometheus.";

  const relatedAlerts = Object.entries(ALERT_TO_METRIC)
    .filter(([, m]) => m === metricKey)
    .map(([alertName]) => alertName);

  const matchingStats = fpRows.filter((r) => relatedAlerts.includes(r.alertname));

  const yamlLine = `${metricKey}: ${value ?? 0}`;
  const handleCopyLine = () => {
    navigator.clipboard.writeText(yamlLine);
    setCopiedLine(true);
    setTimeout(() => setCopiedLine(false), 2000);
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(15, 23, 42, 0.45)",
        backdropFilter: "blur(2px)",
        display: "flex",
        justifyContent: "flex-end",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 450,
          height: "100%",
          background: "#ffffff",
          borderLeft: "1px solid #e2e8f0",
          boxShadow: "-12px 0 32px rgba(15, 23, 42, 0.14)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Header xanh ngọc nhạt đồng bộ với Banner */}
        <div
          style={{
            padding: "18px 22px",
            background: "linear-gradient(135deg, #e6f4f1 0%, #f0f9f8 100%)",
            borderBottom: "1px solid #cce7e1",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
          }}
        >
          <div>
            <span
              className="mono"
              style={{
                fontSize: 11.5,
                color: "#0f766e",
                background: "#ffffff",
                padding: "3px 8px",
                borderRadius: 6,
                border: "1px solid #99f6e4",
                fontWeight: 600,
              }}
            >
              {metricKey}
            </span>
            <h3 style={{ margin: "8px 0 0", fontSize: 18, color: "#0f172a" }}>{label}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "#ffffff",
              border: "1px solid #cbd5e1",
              borderRadius: 8,
              padding: "6px 12px",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              color: "#334155",
            }}
          >
            ✕ Đóng
          </button>
        </div>

        {/* Nội dung cuộn bên trong */}
        <div style={{ padding: "20px 22px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 16, fontSize: 13 }}>
          {/* Thẻ giá trị hiện tại & dải chuẩn */}
          <div
            style={{
              background: "#f0fdfa",
              border: "1px solid #99f6e4",
              borderLeft: "4px solid #0f766e",
              borderRadius: 10,
              padding: "14px 16px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: "#115e59", fontWeight: 500 }}>Ngưỡng kích hoạt hiện tại</div>
              <div style={{ marginTop: 4, display: "flex", alignItems: "baseline", gap: 6 }}>
                <strong className="mono" style={{ fontSize: 26, color: "#0f766e" }}>
                  {value !== undefined ? value : "—"}
                </strong>
                <span style={{ fontSize: 13, color: "#0f766e", fontWeight: 600 }}>{unit}</span>
              </div>
            </div>
            {meta && (
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 11, color: "#64748b" }}>Dải khuyến nghị SRE</div>
                <div className="mono" style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a", marginTop: 2 }}>
                  {meta.safeMin} – {meta.safeMax} {unit}
                </div>
              </div>
            )}
          </div>

          {/* Ý nghĩa chỉ số */}
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: "#64748b", letterSpacing: 0.4, marginBottom: 5 }}>
              Ý NGHĨA CHỈ SỐ
            </div>
            <p style={{ margin: 0, lineHeight: 1.6, color: "#334155" }}>{description}</p>
          </div>

          {/* Khuyến nghị vận hành */}
          <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderLeft: "4px solid #ea580c", borderRadius: 10, padding: "12px 14px" }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "#c2410c", marginBottom: 4 }}>
              Khuyến nghị tinh chỉnh
            </div>
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: "#7c2d12" }}>{tuningTip}</p>
          </div>

          {/* Quy tắc cảnh báo liên kết */}
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: "#64748b", letterSpacing: 0.4, marginBottom: 6 }}>
              QUY TẮC CẢNH BÁO LIÊN KẾT
            </div>
            {matchingStats.length === 0 ? (
              <div style={{ background: "#f8fafc", border: "1px dashed #cbd5e1", borderRadius: 8, padding: "10px 12px", fontSize: 12, color: "#64748b" }}>
                {relatedAlerts.length > 0
                  ? `Áp dụng cho quy tắc: ${relatedAlerts.join(", ")} (chưa phát sinh báo giả).`
                  : "Chưa ghi nhận dữ liệu lịch sử cảnh báo cho chỉ số này."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {matchingStats.map((stat) => (
                  <div
                    key={stat.alertname}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      border: "1px solid #e2e8f0",
                      background: "#f8fafc",
                      borderRadius: 8,
                      padding: "10px 12px",
                      fontSize: 12.5,
                    }}
                  >
                    <div>
                      <div className="mono" style={{ fontWeight: 700, color: "#0f172a" }}>{stat.alertname}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>{stat.false_positives}/{stat.total} sự cố báo giả</div>
                    </div>
                    <span
                      style={{
                        padding: "3px 9px",
                        borderRadius: 999,
                        fontWeight: 700,
                        fontSize: 11.5,
                        background: stat.fp_rate >= 25 ? "#ffedd5" : "#dcfce7",
                        color: stat.fp_rate >= 25 ? "#c2410c" : "#15803d",
                      }}
                    >
                      {stat.fp_rate}% báo giả
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cách thay đổi giá trị này + nút copy nhanh */}
          <div style={{ borderTop: "1px solid #e2e8f0", paddingTop: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: "#64748b", letterSpacing: 0.4 }}>
                CÁCH CẬP NHẬT CẤU HÌNH
              </span>
              <button
                type="button"
                onClick={handleCopyLine}
                style={{
                  background: "#f0fdfa",
                  color: "#0f766e",
                  border: "1px solid #99f6e4",
                  borderRadius: 6,
                  padding: "3px 9px",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {copiedLine ? "Đã chép dòng YAML!" : "Chép dòng YAML"}
              </button>
            </div>
            <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8, fontSize: 12.5, color: "#334155" }}>
              <li>
                Mở tệp <code className="mono" style={{ background: "#f1f5f9", padding: "2px 6px", borderRadius: 4 }}>alerts/thresholds.yml</code>
              </li>
              <li>
                Chỉnh dòng <code className="mono" style={{ background: "#f1f5f9", padding: "2px 6px", borderRadius: 4 }}>{yamlLine}</code>
              </li>
              <li>
                Chạy lệnh <code className="mono" style={{ background: "#f1f5f9", padding: "2px 6px", borderRadius: 4 }}>python alerts/scripts/reload.py</code>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
