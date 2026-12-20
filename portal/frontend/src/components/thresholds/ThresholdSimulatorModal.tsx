import { useEffect, useState } from "react";
import { THRESHOLD_META } from "./constants";

interface ThresholdSimulatorModalProps {
  open: boolean;
  thresholds: Record<string, number>;
  initialDraft?: Record<string, number> | null;
  onClose: () => void;
}

export function ThresholdSimulatorModal({
  open,
  thresholds,
  initialDraft,
  onClose,
}: ThresholdSimulatorModalProps) {
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initialDraft ? { ...thresholds, ...initialDraft } : { ...thresholds });
      setCopied(false);
    }
  }, [open, thresholds, initialDraft]);


  if (!open) return null;

  const keys = Object.keys(thresholds);
  const changedCount = keys.filter((k) => draft[k] !== thresholds[k]).length;

  const yamlLines = keys.map((k) => {
    const val = draft[k] ?? thresholds[k];
    const orig = thresholds[k];
    const diffNote = val !== orig ? ` # Đã chỉnh (gốc: ${orig})` : "";
    return `  ${k}: ${val}${diffNote}`;
  });
  const fullYaml = `thresholds:\n${yamlLines.join("\n")}\n`;

  const handleCopy = () => {
    navigator.clipboard.writeText(fullYaml);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([fullYaml], { type: "text/yaml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "thresholds.yml";
    a.click();
    URL.revokeObjectURL(url);
  };

  const getRiskStyle = (key: string, val: number) => {
    const meta = THRESHOLD_META[key];
    if (!meta) return { text: "Tùy chỉnh", bg: "#f1f5f9", color: "#475569", accent: "#0f766e" };
    if (val < meta.safeMin) {
      return { text: "Nhạy (dễ báo giả)", bg: "#fef3c7", color: "#b45309", accent: "#d97706" };
    }
    if (val > meta.safeMax) {
      return { text: "Lỏng (rủi ro trễ)", bg: "#fee2e2", color: "#b91c1c", accent: "#dc2626" };
    }
    return { text: "Chuẩn khuyến nghị", bg: "#dcfce7", color: "#15803d", accent: "#0f766e" };
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1100,
        background: "rgba(15, 23, 42, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <style>{`
        .sim-range {
          -webkit-appearance: none;
          appearance: none;
          height: 6px;
          border-radius: 999px;
          outline: none;
          cursor: pointer;
        }
        .sim-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--thumb-color, #0f766e);
          border: 2px solid #ffffff;
          box-shadow: 0 1px 4px rgba(15, 23, 42, 0.3);
          cursor: pointer;
        }
        .sim-range::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--thumb-color, #0f766e);
          border: 2px solid #ffffff;
          box-shadow: 0 1px 4px rgba(15, 23, 42, 0.3);
          cursor: pointer;
        }
      `}</style>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 920,
          maxHeight: "90vh",
          background: "#ffffff",
          borderRadius: 14,
          border: "1px solid #e2e8f0",
          boxShadow: "0 20px 40px rgba(15, 23, 42, 0.16)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center", background: "#f0fdfa" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 17, color: "#0f172a" }}>Bộ mô phỏng & Tinh chỉnh cấu hình YAML</h3>
            <div style={{ fontSize: 12, color: "#0f766e", marginTop: 2 }}>
              Kéo thanh trượt để thử nghiệm ngưỡng mới, kiểm tra độ an toàn và xuất tệp <code>thresholds.yml</code>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => setDraft({ ...thresholds })}
              style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: 8, padding: "6px 12px", fontSize: 12, cursor: "pointer", color: "#334155" }}
            >
              Đặt lại gốc
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{ background: "#0f766e", color: "#ffffff", border: "none", borderRadius: 8, padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
            >
              Đóng
            </button>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1.25fr 1fr", gap: 16, padding: 20, overflowY: "auto" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {keys.map((key) => {
              const meta = THRESHOLD_META[key];
              const orig = thresholds[key];
              const val = draft[key] ?? orig;
              const isChanged = val !== orig;
              const risk = getRiskStyle(key, val);
              const pct = meta
                ? Math.min(100, Math.max(0, ((val - meta.min) / (meta.max - meta.min)) * 100))
                : 50;

              return (
                <div
                  key={key}
                  style={{
                    border: isChanged ? `1.5px solid ${risk.accent}` : "1px solid #e2e8f0",
                    background: isChanged ? "#fafafa" : "#ffffff",
                    borderRadius: 10,
                    padding: "10px 14px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div>
                      <strong style={{ fontSize: 13, color: "#0f172a" }}>{meta?.label ?? key}</strong>
                      <span style={{ marginLeft: 8, background: risk.bg, color: risk.color, padding: "2px 7px", borderRadius: 999, fontSize: 10.5, fontWeight: 600 }}>
                        {risk.text}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: 13, fontWeight: 700, color: risk.accent }}>
                      {val} {meta?.unit ?? ""}
                      {isChanged && <span style={{ fontSize: 11, color: "#64748b", fontWeight: 400 }}> (gốc: {orig})</span>}
                    </div>
                  </div>

                  {meta && (
                    <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="mono muted" style={{ fontSize: 11 }}>{meta.min}</span>
                      <input
                        type="range"
                        className="sim-range"
                        min={meta.min}
                        max={meta.max}
                        step={meta.step}
                        value={val}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                        style={{
                          flex: 1,
                          background: `linear-gradient(to right, ${risk.accent} 0%, ${risk.accent} ${pct}%, #e2e8f0 ${pct}%, #e2e8f0 100%)`,
                          ["--thumb-color" as string]: risk.accent,
                        }}
                      />
                      <span className="mono muted" style={{ fontSize: 11 }}>{meta.max}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ display: "flex", flexDirection: "column", background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: 12, padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>Bản xem trước alerts/thresholds.yml</div>
                <div style={{ fontSize: 11.5, color: "#64748b" }}>
                  {changedCount > 0 ? `Đã thay đổi ${changedCount} chỉ số so với cấu hình đang chạy` : "Chưa có thay đổi nào"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  onClick={handleCopy}
                  style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: 7, padding: "5px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  {copied ? "Đã chép!" : "Chép YAML"}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  style={{ background: "#0f766e", color: "#ffffff", border: "none", borderRadius: 7, padding: "5px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Tải .yml
                </button>
              </div>
            </div>

            <pre className="mono" style={{ flex: 1, margin: 0, padding: 12, background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: 12, lineHeight: 1.6, overflowX: "auto", color: "#0f172a" }}>
              {fullYaml}
            </pre>

            <div style={{ marginTop: 10, fontSize: 11.5, color: "#475569", lineHeight: 1.5 }}>
              <strong>Áp dụng vào hệ thống:</strong> Thay thế nội dung tệp <code className="mono">alerts/thresholds.yml</code> và chạy <code className="mono">python alerts/scripts/reload.py</code>.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
