import { useEffect, useMemo, useState } from "react";
import * as ep from "../api/endpoints";
import { Card, ErrorBox } from "../components/Card";
import { SkeletonText } from "../components/Skeleton";
import {
  ALERT_TO_METRIC,
  REPORT_RANGES,
  THRESHOLD_META,
} from "../components/thresholds/constants";
import { ThresholdAdvisor } from "../components/thresholds/ThresholdAdvisor";
import { ThresholdSimulatorModal } from "../components/thresholds/ThresholdSimulatorModal";
import { ThresholdDetailDrawer } from "../components/thresholds/ThresholdDetailDrawer";
import { ThresholdListCard } from "../components/thresholds/ThresholdListCard";
import { useTitle } from "../hooks/useTitle";

interface FalsePositiveRow {
  alertname: string;
  total: number;
  false_positives: number;
  fp_rate: number;
}

export function ThresholdsPage() {
  useTitle("Ngưỡng & báo giả");
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const [fpRows, setFpRows] = useState<FalsePositiveRow[]>([]);
  const [fpDays, setFpDays] = useState<string>("30");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [onlyNoisy, setOnlyNoisy] = useState<boolean>(false);
  const [selectedMetric, setSelectedMetric] = useState<string | null>(null);
  const [simOpen, setSimOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

    const load = async () => {
    setLoading(true);
    setErr(null);
    try {
      const fromIso =
        fpDays === "all"
          ? undefined
          : new Date(Date.now() - Number(fpDays) * 86400_000).toISOString();

      const [tRes, fpRes] = await Promise.all([
        ep.getThresholds(),
        ep.getFalsePositiveReport(fromIso),
      ]);

      const map: Record<string, number> = {};
      if (Array.isArray(tRes)) {
        for (const item of tRes as Array<{ key?: string; name?: string; value?: number }>) {
          const k = item.key ?? item.name;
          if (k && typeof item.value === "number") {
            map[k] = item.value;
          }
        }
      } else if (tRes && typeof tRes === "object") {
        const raw = (tRes as { thresholds?: Record<string, number> }).thresholds ?? tRes;
        for (const [k, v] of Object.entries(raw)) {
          if (typeof v === "number") map[k] = v;
        }
      }
      setThresholds(map);

      const byAlert = (fpRes as {
        by_alertname?: Array<{
          alertname: string;
          total: number;
          false_positive: number;
          rate: number;
        }>;
      })?.by_alertname ?? [];

      const normalizedRows: FalsePositiveRow[] = byAlert.map((item) => ({
        alertname: item.alertname,
        total: item.total,
        false_positives: item.false_positive,
        fp_rate: Math.round((item.rate ?? 0) * 100),
      }));

      setFpRows(normalizedRows);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Không tải được cấu hình ngưỡng");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [fpDays]);

  const fpByMetric = useMemo(() => {
    const map: Record<string, { rate: number; alertname: string }> = {};
    for (const r of fpRows) {
      const m = ALERT_TO_METRIC[r.alertname];
      if (m && (!map[m] || r.fp_rate > map[m].rate)) {
        map[m] = { rate: r.fp_rate, alertname: r.alertname };
      }
    }
    return map;
  }, [fpRows]);

  const entries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return Object.entries(thresholds).filter(([key]) => {
      const meta = THRESHOLD_META[key];
      const matchesSearch =
        !q ||
        key.toLowerCase().includes(q) ||
        (meta?.label.toLowerCase().includes(q) ?? false);
      const isNoisy = (fpByMetric[key]?.rate ?? 0) >= 25;
      return matchesSearch && (!onlyNoisy || isNoisy);
    });
  }, [thresholds, searchQuery, onlyNoisy, fpByMetric]);

  const totalThresholds = Object.keys(thresholds).length;
  const noisyCount = fpRows.filter((r) => r.fp_rate >= 25 && r.total > 0).length;
  const totalAlertsCount = fpRows.reduce((sum, r) => sum + r.total, 0);
  const totalFpCount = fpRows.reduce((sum, r) => sum + r.false_positives, 0);
  const overallFpRate = totalAlertsCount > 0 ? Math.round((totalFpCount / totalAlertsCount) * 100) : 0;

  return (
    <div className="page">
      <div
        style={{
          background: "linear-gradient(135deg, #e6f4f1 0%, #f0f9f8 100%)",
          border: "1px solid #cce7e1",
          borderRadius: 14,
          padding: "16px 20px",
          marginBottom: 16,
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ width: 42, height: 42, borderRadius: 11, background: "#0f766e", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 18 }}>
            ⚙
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: "#0f766e", fontWeight: 500 }}>Cấu hình giám sát › Ngưỡng & báo giả</div>
            <h2 style={{ margin: "2px 0", fontSize: 19, color: "#0f172a" }}>Ngưỡng & báo giả</h2>
            <div style={{ fontSize: 12, color: "#475569" }}>
              Đồng bộ từ Prometheus; sửa <code className="mono">alerts/thresholds.yml</code> rồi chạy <code className="mono">alerts/scripts/reload.py</code>.
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select
            value={fpDays}
            onChange={(e) => setFpDays(e.target.value)}
            style={{ background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: 8, padding: "7px 12px", fontSize: 12.5, color: "#0f172a", cursor: "pointer" }}
          >
            {REPORT_RANGES.map((r) => (
              <option key={r.value} value={r.value}>Báo cáo: {r.label}</option>
            ))}
          </select>
          <button
              type="button"
              onClick={() => setSimOpen(true)}
              style={{ background: "#ffffff", color: "#0f766e", border: "1px solid #0f766e", borderRadius: 8, padding: "7px 14px", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}
          >
          Mô phỏng & Xuất YAML
          </button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14, marginBottom: 16 }}>
        <div style={{ background: "#f0fdfa", border: "1px solid #ccfbf1", borderLeft: "4px solid #0f766e", borderRadius: 12, padding: "14px 16px" }}>
          <div style={{ fontSize: 12, color: "#475569" }}>Ngưỡng đang kích hoạt</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#0f172a", margin: "4px 0 2px" }}>{totalThresholds}</div>
          <div style={{ fontSize: 11.5, color: "#0f766e" }}>Chỉ số giám sát đồng bộ</div>
        </div>
        <div style={{ background: "#f0f9ff", border: "1px solid #e0f2fe", borderLeft: "4px solid #0284c7", borderRadius: 12, padding: "14px 16px" }}>
          <div style={{ fontSize: 12, color: "#475569" }}>Quy tắc theo dõi</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#0f172a", margin: "4px 0 2px" }}>{Object.keys(ALERT_TO_METRIC).length}</div>
          <div style={{ fontSize: 11.5, color: "#0284c7" }}>Liên kết cảnh báo tự động</div>
        </div>
        <div style={{ background: "#fff7ed", border: "1px solid #ffedd5", borderLeft: "4px solid #ea580c", borderRadius: 12, padding: "14px 16px" }}>
          <div style={{ fontSize: 12, color: "#475569" }}>Cảnh báo nhiễu cao</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#0f172a", margin: "4px 0 2px" }}>{noisyCount}</div>
          <div style={{ fontSize: 11.5, color: "#c2410c" }}>Tỉ lệ báo giả ≥ 25%</div>
        </div>
        <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderLeft: "4px solid #64748b", borderRadius: 12, padding: "14px 16px" }}>
          <div style={{ fontSize: 12, color: "#475569" }}>Tỉ lệ báo giả chung</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#0f172a", margin: "4px 0 2px" }}>{overallFpRate}%</div>
          <div style={{ fontSize: 11.5, color: "#64748b" }}>{totalFpCount}/{totalAlertsCount} sự cố trong kỳ</div>
        </div>
      </div>

      {err && <ErrorBox>{err}</ErrorBox>}

      {loading ? (
        <Card title="Đang tải cấu hình ngưỡng">
          <SkeletonText lines={8} label="Đang tải dữ liệu ngưỡng" />
        </Card>
      ) : (
        <>
          <ThresholdAdvisor
            rows={fpRows}
            thresholds={thresholds}
            onSelectMetric={(metric) => setSelectedMetric(metric)}
          />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(430px, 1fr))", gap: 16 }}>
            <ThresholdListCard
              entries={entries}
              fpByMetric={fpByMetric}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onlyNoisy={onlyNoisy}
              onToggleNoisy={setOnlyNoisy}
              onSelectMetric={setSelectedMetric}
            />
            <Card
              title="Tỉ lệ báo giả theo quy tắc"
              sub="Dữ liệu tổng hợp từ phản hồi xử lý sự cố của vận hành viên"
            >
              {fpRows.length === 0 ? (
                <div>
                  <div style={{ background: "#f8fafc", border: "1px dashed #cbd5e1", borderRadius: 10, padding: "14px 16px", textAlign: "center", marginBottom: 14 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
                      Chưa ghi nhận cảnh báo báo giả trong {fpDays === "all" ? "toàn bộ thời gian" : `${fpDays} ngày qua`}
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                      Hệ thống đang vận hành ổn định. Danh sách các quy tắc cảnh báo đang được giám sát:
                    </div>
                  </div>

                  <table className="table">
                    <thead>
                      <tr>
                        <th>Quy tắc cảnh báo</th>
                        <th>Ngưỡng liên kết</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(ALERT_TO_METRIC).map(([alertName, metricKey]) => (
                        <tr key={alertName} onClick={() => setSelectedMetric(metricKey)} style={{ cursor: "pointer" }}>
                          <td>
                            <div className="mono" style={{ fontWeight: 600, fontSize: 12.5, color: "#0f172a" }}>{alertName}</div>
                            <div className="muted" style={{ fontSize: 11.5 }}>{THRESHOLD_META[metricKey]?.label ?? metricKey}</div>
                          </td>
                          <td className="mono" style={{ fontSize: 12, color: "#0f766e", fontWeight: 600 }}>
                            {thresholds[metricKey] !== undefined ? `${thresholds[metricKey]} ${THRESHOLD_META[metricKey]?.unit ?? ""}` : "—"}
                          </td>
                          <td>
                            <span style={{ background: "#dcfce7", color: "#15803d", padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600 }}>
                              Ổn định (0%)
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Cảnh báo</th>
                      <th>Báo giả / Tổng</th>
                      <th>Tỉ lệ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fpRows.map((r) => {
                      const metricKey = ALERT_TO_METRIC[r.alertname];
                      const isHigh = r.fp_rate >= 25;
                      return (
                        <tr key={r.alertname} onClick={() => metricKey && setSelectedMetric(metricKey)} style={{ cursor: metricKey ? "pointer" : "default" }}>
                          <td>
                            <div className="mono" style={{ fontWeight: 600, fontSize: 13, color: "#0f172a" }}>{r.alertname}</div>
                            {metricKey && THRESHOLD_META[metricKey] && (
                              <div className="muted" style={{ fontSize: 11.5 }}>{THRESHOLD_META[metricKey].label}</div>
                            )}
                          </td>
                          <td className="mono" style={{ fontSize: 13 }}>{r.false_positives} / {r.total}</td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <div style={{ width: 64, height: 6, borderRadius: 999, background: "#e2e8f0", overflow: "hidden" }}>
                                <div style={{ width: `${Math.min(100, r.fp_rate)}%`, height: "100%", background: isHigh ? "#ea580c" : "#0f766e" }} />
                              </div>
                              <strong className="mono" style={{ fontSize: 12.5, color: isHigh ? "#c2410c" : "#0f766e" }}>
                                {r.fp_rate}%
                              </strong>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        </>
      )}

      <ThresholdDetailDrawer
        metricKey={selectedMetric}
        value={selectedMetric ? thresholds[selectedMetric] : undefined}
        fpRows={fpRows}
        onClose={() => setSelectedMetric(null)}
      />
      <ThresholdSimulatorModal
        open={simOpen}
        thresholds={thresholds}
        onClose={() => setSimOpen(false)}
      />
    </div>
  );
}
