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
  onApplyToSimulator?: (suggestedMap: Record<string, number>) => void;
}

export function ThresholdAdvisor({
  rows,
  thresholds,
  onSelectMetric,
  onApplyToSimulator,
}: ThresholdAdvisorProps) {
  const [showYaml, setShowYaml] = useState(false);
  const [copied, setCopied] = useState(false);

  const noisyAlerts = rows
    .filter((r) => r.fp_rate >= 25 && r.total > 0)
    .sort((a, b) => b.fp_rate - a.fp_rate);

  if (noisyAlerts.length === 0) {
    return (
      <Card
        title="Đề xuất tinh chỉnh ngưỡng"
        sub="Tự động phân tích dữ liệu báo giả để gợi ý tối ưu cấu hình Prometheus"
      >
        <div
          style={{
            background: "#f0fdf4",
            border: "1px dashed #86efac",
            borderRadius: 10,
            padding: "22px 18px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#15803d" }}>
            ✓ Các quy tắc cảnh báo đang hoạt động ổn định
          </div>
          <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>
            Chưa ghi nhận quy tắc nào vượt ngưỡng nhiễu (≥ 25% báo giả) trong kỳ báo cáo này.
          </div>
        </div>
      </Card>
    );
  }

  const suggestions = noisyAlerts.map((r) => {
    const metricKey = ALERT_TO_METRIC[r.alertname];
    const meta = metricKey ? THRESHOLD_META[metricKey] : undefined;
    const currentVal = metricKey !== undefined ? thresholds[metricKey] : undefined;

    const isSevere = r.fp_rate >= 70;
    const factor = isSevere ? 1.15 : 1.1;
    let suggestedVal: number | undefined;
    let cappedBySre = false;

    if (typeof currentVal === "number") {
      let rawNext: number;
      if (metricKey === "service_error_ratio") {
        rawNext = Number((currentVal * factor).toFixed(3));
      } else if (metricKey?.endsWith("_percent")) {
        rawNext = Math.round(currentVal * factor);
      } else {
        rawNext = Number((currentVal * factor).toFixed(2));
      }

      if (meta && rawNext > meta.safeMax && currentVal < meta.safeMax) {
        suggestedVal = meta.safeMax;
        cappedBySre = true;
      } else {
        suggestedVal = rawNext;
      }
    }

    const deltaText =
      typeof currentVal === "number" && typeof suggestedVal === "number"
        ? `+${Number((suggestedVal - currentVal).toFixed(3))} ${meta?.unit ?? ""}`
        : "";

    return {
      ...r,
      metricKey,
      label: meta?.label ?? r.alertname,
      unit: meta?.unit ?? "",
      tuningTip:
        meta?.tuningTip ??
        "Cân nhắc nới ngưỡng hoặc tăng thời gian duy trì (for) trong quy tắc Prometheus.",
      currentVal,
      suggestedVal,
      deltaText,
      isSevere,
      cappedBySre,
    };
  });

  const suggestedMap: Record<string, number> = {};
  for (const s of suggestions) {
    if (s.metricKey && typeof s.suggestedVal === "number") {
      suggestedMap[s.metricKey] = s.suggestedVal;
    }
  }

  const yamlSnippet = suggestions
    .filter((s) => s.metricKey && s.suggestedVal !== undefined)
    .map(
      (s) =>
        `  ${s.metricKey}: ${s.suggestedVal} # Gốc: ${s.currentVal} | Báo giả: ${s.fp_rate}% (${s.false_positives}/${s.total})`
    )
    .join("\n");

  const handleCopyYaml = () => {
    navigator.clipboard.writeText(`thresholds:\n${yamlSnippet}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Card
      title={`Đề xuất tinh chỉnh ngưỡng (${noisyAlerts.length} quy tắc nhiễu cao)`}
      sub="Phân tích theo mức độ báo giả thực tế kết hợp giới hạn an toàn SRE"
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 12,
        }}
      >
        <span style={{ fontSize: 12, color: "#475569" }}>
          Tự động nới <strong>+10%</strong> (nhiễu vừa) hoặc <strong>+15%</strong> (nhiễu ≥ 70%) có kẹp trần an toàn:
        </span>

        <div style={{ display: "flex", gap: 6 }}>
          {onApplyToSimulator && Object.keys(suggestedMap).length > 0 && (
            <button
              type="button"
              onClick={() => onApplyToSimulator(suggestedMap)}
              style={{
                background: "#ffffff",
                color: "#0f766e",
                border: "1px solid #0f766e",
                borderRadius: 7,
                padding: "5px 10px",
                fontSize: 11.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Nạp vào Bộ mô phỏng
            </button>
          )}
          {yamlSnippet && (
            <button
              type="button"
              onClick={() => setShowYaml((prev) => !prev)}
              style={{
                background: "#0f766e",
                color: "#ffffff",
                border: "none",
                borderRadius: 7,
                padding: "5px 11px",
                fontSize: 11.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {showYaml ? "Ẩn YAML" : "Xem YAML đề xuất"}
            </button>
          )}
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
          gap: 10,
        }}
      >
        {suggestions.map((item) => (
          <div
            key={item.alertname}
            onClick={() => item.metricKey && onSelectMetric?.(item.metricKey)}
            style={{
              border: item.isSevere ? "1px solid #fdba74" : "1px solid #fde68a",
              borderLeft: item.isSevere ? "4px solid #dc2626" : "4px solid #ea580c",
              background: "#fffaf5",
              borderRadius: 10,
              padding: "11px 13px",
              cursor: item.metricKey ? "pointer" : "default",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <strong className="mono" style={{ fontSize: 12.5, color: "#9a3412" }}>
                  {item.alertname}
                </strong>
                <span
                  style={{
                    background: item.isSevere ? "#fee2e2" : "#ffedd5",
                    color: item.isSevere ? "#b91c1c" : "#c2410c",
                    padding: "2px 7px",
                    borderRadius: 999,
                    fontSize: 10.5,
                    fontWeight: 700,
                  }}
                >
                  {item.isSevere ? "Ưu tiên cao" : "Cần theo dõi"} · {item.fp_rate}%
                </span>
              </div>

              <div style={{ fontSize: 11.5, color: "#475569", marginTop: 3 }}>
                {item.label} ({item.false_positives}/{item.total} sự cố giả)
              </div>
            </div>

            {item.currentVal !== undefined && item.suggestedVal !== undefined && (
              <div
                style={{
                  background: "#ffffff",
                  border: "1px solid #fed7aa",
                  borderRadius: 7,
                  padding: "6px 9px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <div className="mono" style={{ fontSize: 12.5 }}>
                  <span style={{ color: "#64748b" }}>{item.currentVal}</span>
                  <span style={{ margin: "0 5px", color: "#94a3b8" }}>→</span>
                  <strong style={{ color: "#0f766e" }}>
                    {item.suggestedVal} {item.unit}
                  </strong>
                </div>
                <span
                  className="mono"
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: "#0f766e",
                    background: "#f0fdfa",
                    padding: "1px 6px",
                    borderRadius: 5,
                  }}
                >
                  {item.deltaText}
                </span>
              </div>
            )}

            <div style={{ fontSize: 11, color: "#64748b", lineHeight: 1.45 }}>
              {item.cappedBySre ? (
                <span style={{ color: "#b45309", fontWeight: 500 }}>
                  ⚠ Đã kẹp trần an toàn SRE. Khuyên tăng thêm thời gian chờ <code>for</code> trong rule.
                </span>
              ) : (
                item.tuningTip
              )}
            </div>
          </div>
        ))}
      </div>

      {showYaml && yamlSnippet && (
        <div
          style={{
            marginTop: 12,
            border: "1px solid #cbd5e1",
            background: "#f8fafc",
            borderRadius: 9,
            padding: 10,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <span className="mono muted" style={{ fontSize: 11.5 }}>
              alerts/thresholds.yml
            </span>
            <button
              type="button"
              onClick={handleCopyYaml}
              style={{
                background: "#ffffff",
                border: "1px solid #cbd5e1",
                borderRadius: 6,
                padding: "3px 9px",
                fontSize: 11.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {copied ? "Đã chép!" : "Chép YAML"}
            </button>
          </div>
          <pre className="mono" style={{ margin: 0, fontSize: 11.5, overflowX: "auto", color: "#0f172a" }}>
            {`thresholds:\n${yamlSnippet}`}
          </pre>
        </div>
      )}
    </Card>
  );
}
