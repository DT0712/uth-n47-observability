import { useState } from "react";
import { Card } from "../Card";
import { ALERT_TO_METRIC, THRESHOLD_META } from "./constants";

interface FalsePositiveRow {
  alertname: string;
  total: number;
  false_positives: number;
  fp_rate: number;
}

interface ThresholdAdvisorProps {
  rows: FalsePositiveRow[];
  thresholds: Record<string, number>;
  onSelectMetric?: (metricKey: string) => void;
}

export function ThresholdAdvisor({ rows, thresholds, onSelectMetric }: ThresholdAdvisorProps) {
  const [showYaml, setShowYaml] = useState(false);
  const [copied, setCopied] = useState(false);

  const noisyAlerts = rows.filter((r) => r.fp_rate >= 25 && r.total > 0);
  if (noisyAlerts.length === 0) return null;

  const suggestions = noisyAlerts.map((r) => {
    const metricKey = ALERT_TO_METRIC[r.alertname];
    const currentVal = metricKey !== undefined ? thresholds[metricKey] : undefined;
    let suggestedVal: number | undefined;

    if (typeof currentVal === "number") {
      if (metricKey === "service_error_ratio") {
        suggestedVal = Number(Math.min(0.95, currentVal * 1.1).toFixed(3));
      } else if (metricKey?.endsWith("_percent")) {
        suggestedVal = Math.min(98, Math.round(currentVal * 1.1));
      } else {
        suggestedVal = Number((currentVal * 1.1).toFixed(2));
      }
    }

    return {
      ...r,
      metricKey,
      label: metricKey ? THRESHOLD_META[metricKey]?.label ?? metricKey : r.alertname,
      unit: metricKey ? THRESHOLD_META[metricKey]?.unit ?? "" : "",
      currentVal,
      suggestedVal,
    };
  });

  const yamlSnippet = suggestions
    .filter((s) => s.metricKey && s.suggestedVal !== undefined)
    .map((s) => `  ${s.metricKey}: ${s.suggestedVal} # Hiện tại: ${s.currentVal} (Báo giả ${s.fp_rate}%)`)
    .join("\n");

  const handleCopyYaml = () => {
    navigator.clipboard.writeText(`thresholds:\n${yamlSnippet}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div style={{ marginBottom: 16 }}>
      <Card
        title={`Đề xuất tinh chỉnh ngưỡng (${noisyAlerts.length} quy tắc nhiễu cao)`}
        sub="Tự động tính toán mức nới lỏng +10% cho các cảnh báo có tỉ lệ báo giả ≥ 25%"
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <span style={{ fontSize: 12.5, color: "#475569" }}>
            Hệ thống phát hiện quy tắc cảnh báo đang kích hoạt giả nhiều lần, đề xuất điều chỉnh giá trị ngưỡng:
          </span>
          {yamlSnippet && (
            <button
              type="button"
              onClick={() => setShowYaml((prev) => !prev)}
              style={{
                background: "#0f766e",
                color: "#ffffff",
                border: "none",
                borderRadius: 8,
                padding: "6px 12px",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {showYaml ? "Ẩn YAML mẫu" : "Xem YAML đề xuất"}
            </button>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 12 }}>
          {suggestions.map((item) => (
            <div
              key={item.alertname}
              onClick={() => item.metricKey && onSelectMetric?.(item.metricKey)}
              style={{
                border: "1px solid #fed7aa",
                borderLeft: "4px solid #ea580c",
                background: "#fff7ed",
                borderRadius: 10,
                padding: "12px 14px",
                cursor: item.metricKey ? "pointer" : "default",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <strong className="mono" style={{ fontSize: 13, color: "#9a3412" }}>{item.alertname}</strong>
                <span style={{ background: "#ffedd5", color: "#c2410c", padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600 }}>
                  {item.fp_rate}% báo giả
                </span>
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{item.label}</div>
              {item.currentVal !== undefined && item.suggestedVal !== undefined && (
                <div className="mono" style={{ marginTop: 8, fontSize: 13 }}>
                  <span style={{ color: "#64748b" }}>{item.currentVal} {item.unit}</span>
                  <span style={{ margin: "0 6px", color: "#94a3b8" }}>→</span>
                  <strong style={{ color: "#0f766e" }}>{item.suggestedVal} {item.unit}</strong>
                </div>
              )}
            </div>
          ))}
        </div>

        {showYaml && yamlSnippet && (
          <div style={{ marginTop: 14, border: "1px solid #cbd5e1", background: "#f8fafc", borderRadius: 10, padding: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span className="mono muted" style={{ fontSize: 12 }}>alerts/thresholds.yml</span>
              <button
                type="button"
                onClick={handleCopyYaml}
                style={{
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  borderRadius: 6,
                  padding: "4px 10px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {copied ? "Đã chép!" : "Chép YAML"}
              </button>
            </div>
            <pre className="mono" style={{ margin: 0, fontSize: 12, overflowX: "auto", color: "#0f172a" }}>
              {`thresholds:\n${yamlSnippet}`}
            </pre>
          </div>
        )}
      </Card>
    </div>
  );
}
