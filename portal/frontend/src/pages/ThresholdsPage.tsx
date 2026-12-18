import { useEffect, useMemo, useState } from "react";
import * as ep from "../api/endpoints";
import { Card, Empty, ErrorBox } from "../components/Card";
import { SkeletonText } from "../components/Skeleton";
import {
  ALERT_TO_METRIC,
  REPORT_RANGES,
  THRESHOLD_META,
} from "../components/thresholds/constants";
import { ThresholdAdvisor } from "../components/thresholds/ThresholdAdvisor";
import { ThresholdDetailDrawer } from "../components/thresholds/ThresholdDetailDrawer";
import { ThresholdListCard } from "../components/thresholds/ThresholdListCard";
import { ThresholdSimulatorModal } from "../components/thresholds/ThresholdSimulatorModal";
import { useTitle } from "../hooks/useTitle";

interface FalsePositiveRow {
  alertname: string;
  total: number;
  false_positives: number;
  fp_rate: number;
}

export function ThresholdsPage() {
  useTitle("Ngưỡng");
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const [fpRows, setFpRows] = useState<FalsePositiveRow[]>([]);
  const [fpDays, setFpDays] = useState<string>("30");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [onlyNoisy, setOnlyNoisy] = useState<boolean>(false);
  const [selectedMetric, setSelectedMetric] = useState<string | null>(null);
  const [simOpen, setSimOpen] = useState(false);
  const [simDraftInit, setSimDraftInit] = useState<Record<string, number> | null>(null);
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
    <div className="page" style={{ minHeight: "105vh", paddingBottom: 48 }}>
      {/* Tiêu đề tối giản giống trang Máy & dịch vụ */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          marginBottom: 16,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 15, paddingLeft: -3, marginTop: -5, marginBottom: 8, fontWeight: 600, color: "#0f172a" }}>
            Ngưỡng
          </h2>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <select
            value={fpDays}
            onChange={(e) => setFpDays(e.target.value)}
            style={{
              height: 34,
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 8,
              padding: "0 10px",
              fontSize: 12.5,
              color: "#334155",
              cursor: "pointer",
            }}
          >
            {REPORT_RANGES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={load}
            title="Làm mới dữ liệu"
            style={{
              width: 34,
              height: 34,
              background: "#ffffff",
              color: "#334155",
              border: "1px solid #e2e8f0",
              borderRadius: 8,
              fontSize: 15,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ↻
          </button>

          <button
            type="button"
            onClick={() => setSimOpen(true)}
            style={{
              height: 34,
              background: "#0f766e",
              color: "#ffffff",
              border: "none",
              borderRadius: 8,
              padding: "0 13px",
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Mô phỏng & Xuất YAML
          </button>
        </div>
      </div>

      {err && <ErrorBox>{err}</ErrorBox>}

      {loading ? (
        <Card title="Đang tải cấu hình ngưỡng">
          <SkeletonText lines={8} label="Đang tải dữ liệu ngưỡng" />
        </Card>
      ) : (
        <>
          {/* Hàng trên: 4 ô KPI xếp 2x2 bên trái + Khối đề xuất tinh chỉnh bên phải */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(430px, 1fr))",
              gap: 16,
              alignItems: "stretch",
              marginBottom: 16,
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: 14,
              }}
            >
              <div style={{ background: "#e4f0fb", borderRadius: 12, padding: "14px 16px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: "#ffffff", color: "#0284c7", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700 }}>
                  ≡
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#475569" }}>Ngưỡng đang kích hoạt</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "#0f172a", marginTop: 2 }}>{totalThresholds}</div>
                </div>
              </div>

              <div style={{ background: "#e3f5ec", borderRadius: 12, padding: "14px 16px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: "#ffffff", color: "#0f766e", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700 }}>
                  ⇄
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#475569" }}>Quy tắc theo dõi</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "#0f172a", marginTop: 2 }}>{Object.keys(ALERT_TO_METRIC).length}</div>
                </div>
              </div>

              <div style={{ background: "#fce7ec", borderRadius: 12, padding: "14px 16px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: "#ffffff", color: "#e11d48", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700 }}>
                  △
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#475569" }}>Cảnh báo nhiễu cao</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "#0f172a", marginTop: 2 }}>{noisyCount}</div>
                </div>
              </div>

              <div style={{ background: "#fdede2", borderRadius: 12, padding: "14px 16px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 8, background: "#ffffff", color: "#ea580c", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700 }}>
                  %
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#475569" }}>Tỉ lệ báo giả chung</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "#0f172a", marginTop: 2 }}>{overallFpRate}%</div>
                </div>
              </div>
            </div>

            <ThresholdAdvisor
              rows={fpRows}
              thresholds={thresholds}
              onSelectMetric={(metric) => setSelectedMetric(metric)}
              onApplyToSimulator={(suggestedMap) => {
                setSimDraftInit(suggestedMap);
                setSimOpen(true);
              }}
            />
          </div>

          {/* Hàng dưới: 2 bảng chi tiết */}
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
                <Empty>Chưa ghi nhận dữ liệu báo giả trong khoảng thời gian đã chọn.</Empty>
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
                        <tr
                          key={r.alertname}
                          onClick={() => metricKey && setSelectedMetric(metricKey)}
                          style={{ cursor: metricKey ? "pointer" : "default" }}
                        >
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
        initialDraft={simDraftInit}
        onClose={() => {
          setSimOpen(false);
          setSimDraftInit(null);
        }}
      />
    </div>
  );
}

