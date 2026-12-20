// Ngưỡng hiện hành (UC11, FR-P12): đọc lab:threshold:* từ Prometheus. Portal chỉ hiển thị; sửa ngưỡng trong
// monitor/prometheus/rules/thresholds.yml (ADR-0004). Kèm tỉ lệ báo giả theo cảnh báo để rà soát ngưỡng; sự cố thử
// nghiệm (do kịch bản lỗi gây ra, BR-09) không được tính.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import * as ep from "../api/endpoints";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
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
import { pct } from "../format";
import { useTitle } from "../hooks/useTitle";
import type { FalsePositiveReport, Threshold } from "../types";

interface FalsePositiveRow {
  alertname: string;
  total: number;
  false_positives: number;
  fp_rate: number;
}

export function ThresholdsPage() {
  useTitle("Ngưỡng");
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const [meta, setMeta] = useState<Record<string, Pick<Threshold, "status" | "basis">>>({});
  const [fpReport, setFpReport] = useState<FalsePositiveReport | null>(null);
  const [fpErr, setFpErr] = useState<string | null>(null);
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
    setFpErr(null);
    const fromIso = fpDays === "all" ? undefined : new Date(Date.now() - Number(fpDays) * 86400_000).toISOString();
    const [tRes, fpRes] = await Promise.allSettled([ep.getThresholds(), ep.getFalsePositiveReport(fromIso)]);

    if (tRes.status === "fulfilled") {
      const map: Record<string, number> = {};
      const st: Record<string, Pick<Threshold, "status" | "basis">> = {};
      for (const item of tRes.value) {
        if (typeof item.value === "number") map[item.name] = item.value;
        st[item.name] = { status: item.status, basis: item.basis };
      }
      setThresholds(map);
      setMeta(st);
    } else {
      setThresholds({});
      setMeta({});
      setErr("Không đọc được Prometheus nên chưa có ngưỡng để hiển thị.");
    }

    if (fpRes.status === "fulfilled") {
      setFpReport(fpRes.value);
      setFpRows(fpRes.value.by_alertname.map((item) => ({
        alertname: item.alertname,
        total: item.total,
        false_positives: item.false_positive,
        fp_rate: Math.round((item.rate ?? 0) * 100),
      })));
    } else {
      setFpReport(null);
      setFpRows([]);
      const reason = fpRes.reason;
      setFpErr(`Không tải được báo cáo: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
    setLoading(false);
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
  const provisional = Object.values(meta).filter((m) => m.status === "provisional").length;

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
      {!loading && provisional > 0 && (
        <p className="notice warn">
          {provisional}/{Object.keys(meta).length} ngưỡng còn tạm thời (provisional): chưa chốt theo baseline.
        </p>
      )}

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
              meta={meta}
            />

            <Card
              title="Tỉ lệ báo giả"
              sub="Sự cố đánh dấu báo giả / sự cố thật, theo thời điểm mở. Cảnh báo nhiều báo giả là ứng viên chỉnh ngưỡng hoặc for."
              actions={
                <CustomSelect
                  className="range-select"
                  aria-label="Khoảng thời gian"
                  value={fpDays}
                  onChange={setFpDays}
                  options={REPORT_RANGES}
                />
              }
            >
              {fpErr && <ErrorBox>{fpErr}</ErrorBox>}
              {fpReport && (
                <>
                  <p style={{ margin: "4px 0 0" }}>
                    <b className="big-number">{fpReport.rate === null ? "—" : pct(fpReport.rate * 100)}</b>{" "}
                    <span className="muted">({fpReport.false_positive}/{fpReport.total} sự cố thật)</span>
                  </p>
                  <p className="muted" style={{ margin: "4px 0 10px" }}>
                    Không tính {fpReport.test_excluded} sự cố thử nghiệm do kịch bản lỗi gây ra (phát hiện đúng).{" "}
                    {fpReport.test_excluded > 0 && <Link to="/su-co?status=all&test=true">Xem</Link>}
                  </p>
                </>
              )}
              {!fpErr && fpRows.length === 0 ? (
                <Empty>Chưa có sự cố thật trong khoảng này.</Empty>
              ) : fpRows.length > 0 && (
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
                            <Link className="mono" style={{ fontWeight: 600, fontSize: 13 }} onClick={(e) => e.stopPropagation()}
                                  to={`/su-co?status=all&alertname=${encodeURIComponent(r.alertname)}&test=false`}>{r.alertname}</Link>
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

