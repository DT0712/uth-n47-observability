// Thẻ biểu đồ dùng trên trang tổng quan: đường mảnh, đồng hồ bán nguyệt, donut.
import { memo, useMemo } from "react";
import { chartFont, chartMotion, usePresent } from "../display";
import { seconds } from "../format";
import { useTheme } from "../hooks/useTheme";
import type { MetricSeries } from "../types";
import { EChart, token, type EChartsOption } from "./EChart";

const FALLBACK = ["--chart-1", "--chart-2", "--chart-3", "--chart-4"];
const KNOWN: Record<string, [string, string]> = {
  monitor: ["--series-monitor", "#0f9f8f"],
  web: ["--series-web", "#2d6cd2"],
  db: ["--series-db", "#e8650c"],
  "demo-app": ["--series-demo-app", "#7356d6"],
};

/** Màu cố định theo đối tượng (máy, dịch vụ, probe) để cùng một máy luôn cùng màu trên mọi biểu đồ. */
export function seriesColor(label: string, index: number): string {
  if (KNOWN[label]) return token(...KNOWN[label]);
  if (label.startsWith("http") || label.includes(":")) return token("--series-probe", "#d6336c");
  const [name, fallback] = [FALLBACK[index % FALLBACK.length], ["#2d6cd2", "#7356d6", "#12a39a", "#e07b1f"][index % 4]];
  return token(name, fallback);
}

const SERIES_NAME: Record<string, string> = { latency_p95: "p95", probe_duration: "probe" };

function seriesName(s: MetricSeries): string {
  if (s.metric in SERIES_NAME && s.label) return `${s.label.replace(/^https?:\/\//, "")} ${SERIES_NAME[s.metric]}`;
  return s.label || s.metric;
}

function fmtValue(unit: string, v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (unit === "%") return `${v.toFixed(1)}%`;
  if (unit === "s") return seconds(v);
  if (unit === "rps") return `${v.toFixed(2)} req/s`;
  return v.toFixed(2);
}

function axisValue(unit: string, v: number): string {
  if (unit === "%") return `${v}%`;
  if (unit === "s") return v < 1 ? `${Math.round(v * 1000)} ms` : `${v} s`;
  return String(v);
}

/**
 * Biểu đồ đường dùng chung cho mọi trang (cùng một kiểu):
 * nét 1,5 px, làm mượt nhẹ, lấy mẫu LTTB; màu cố định theo máy; tooltip có đường dọc và giá trị mọi đường;
 * chú thích gọn ở góc trên phải, bấm để ẩn/hiện; trục Y tự chọn khoảng đẹp; lưới rất nhạt; đường ngưỡng nét đứt.
 */
/** Mốc thời gian vẽ thêm lên biểu đồ (epoch giây): đường dọc (gây lỗi, nhận cảnh báo, gỡ lỗi) và vùng tô (khoảng gây lỗi).
 *  Dùng ở trang Kịch bản lỗi. */
export interface ChartMarks {
  lines: { t: number; label: string; tone?: "fault" | "alert" | "recover" }[];
  areas: { from: number; to: number; label: string }[];
}

const MARK_COLOR = { fault: ["--st-open-fg", "#b42828"], alert: ["--st-firing-fg", "#7a3cb0"], recover: ["--st-closed-fg", "#1f7a44"] } as const;

/** Vạch dọc (mốc sự cố) và vùng tô nhạt trên trục thời gian; thời điểm tính bằng mili giây. Dùng ở trang Sự cố. */
export interface ChartMarker { at: number; label: string; tone?: "bad" | "ok" | "muted" }
const NO_MARKERS: ChartMarker[] = [];  // hằng để useMemo không tính lại mỗi lần vẽ

export const LineChartCard = memo(function LineChartCard({ series, unit, label, marks, markers = NO_MARKERS, band = null, range = null,
                                                          alwaysThreshold = false }: {
  series: MetricSeries[]; unit: string; label: string; marks?: ChartMarks; markers?: ChartMarker[]; band?: [number, number] | null;
  /** Khoảng trục X cố định (ms); bỏ trống thì theo dữ liệu. */
  range?: [number, number] | null;
  alwaysThreshold?: boolean;
}) {
  const present = usePresent();  // đổi chế độ Trình chiếu thì vẽ lại với màu, cỡ chữ mới
  const { theme } = useTheme();
  const option = useMemo<EChartsOption>(() => {
    const isDark = theme === "dark";
    const muted = token("--text-muted", isDark ? "#707070" : "#6b7280");
    const grid = token("--chart-grid", isDark ? "rgba(255,255,255,0.06)" : "#eef0f3");
    const textColor = token("--text", isDark ? "#ededed" : "#1f2933");
    const bgSurface = token("--bg-surface", isDark ? "#0a0a0a" : "#ffffff");
    const lineBorder = token("--line", isDark ? "rgba(255,255,255,0.08)" : "#e4e7eb");
    const threshold = series.find((s) => s.threshold !== null)?.threshold ?? null;
    const maxValue = Math.max(0, ...series.flatMap((s) => s.points.map(([, v]) => v ?? 0)));
    // Chỉ vẽ đường ngưỡng khi nó nằm gần vùng dữ liệu, để không ép trục Y lên tận ngưỡng (vd 85 % khi CPU chỉ 3 %)
    const showThreshold = threshold !== null && (alwaysThreshold || maxValue >= threshold * 0.5);
    const toneColor = { bad: token("--sev-critical", "#d93636"), ok: token("--status-up", "#2e9e52"), muted: muted };
    const thresholdLine = showThreshold ? [{
      yAxis: threshold, label: { position: marks ? "insideStartTop" : "insideEndTop", formatter: `ngưỡng ${fmtValue(unit, threshold)}` },
      lineStyle: { type: "dashed", color: token("--chart-threshold", "#e59a9a"), width: present ? 1.5 : 1 },
    }] : [];
    const markerLines = markers.map((mk, i) => ({
      // nhãn so le hai hàng để hai mốc gần nhau không đè chữ
      xAxis: mk.at, label: { position: "end", distance: 4 + (i % 2) * 13, formatter: mk.label, color: toneColor[mk.tone ?? "muted"] },
      lineStyle: { type: "solid", color: toneColor[mk.tone ?? "muted"], width: 1.5 },
    }));
    return {
      ...chartMotion(present),
      grid: { left: 8, right: 12, top: markers.length ? 50 : 34, bottom: 8, containLabel: true },
      legend: {
        top: 0, right: 0, icon: "roundRect", itemWidth: 12, itemHeight: 3, itemGap: 12,
        textStyle: { color: muted, fontSize: chartFont(11) }, inactiveColor: isDark ? "#404040" : "#c9ced6",
      },
      tooltip: {
        trigger: "axis", axisPointer: { type: "line", lineStyle: { color: "#9aa3ae", width: 1 } },
        backgroundColor: bgSurface, borderColor: lineBorder, borderWidth: 1,
        textStyle: { color: textColor, fontSize: chartFont(12) },
        valueFormatter: (v: number) => fmtValue(unit, v),
      },
      xAxis: {
        type: "time", boundaryGap: false, ...(range ? { min: range[0], max: range[1] } : {}), axisLine: { lineStyle: { color: grid } }, axisTick: { show: false },
        axisLabel: { color: muted, fontSize: chartFont(11), hideOverlap: true }, splitLine: { show: false },
      },
      yAxis: {
        type: "value", min: 0, splitNumber: 4, scale: false,
        axisLabel: { color: muted, fontSize: chartFont(11), formatter: (v: number) => axisValue(unit, v) },
        splitLine: { lineStyle: { color: grid, width: 1 } },
      },
      series: series.map((s, i) => ({
        id: seriesName(s), name: seriesName(s), type: "line", showSymbol: false, symbol: "circle", symbolSize: 5,
        smooth: 0.3, sampling: "lttb", connectNulls: false,
        color: seriesColor(s.label, i), lineStyle: { width: present ? 2.5 : 1.5 },
        emphasis: { focus: "series", lineStyle: { width: present ? 3 : 2 } },
        data: s.points.map(([t, v]) => [t * 1000, v]),
        markLine: i === 0 ? {
          silent: true, symbol: "none", label: { show: true, color: muted, fontSize: chartFont(10) },
          data: [
            ...thresholdLine,
            ...markerLines,
            ...(marks?.lines ?? []).map((m) => {
              const [name, fallback] = MARK_COLOR[m.tone ?? "fault"];
              const color = token(name, fallback);
              return { xAxis: m.t * 1000, name: m.label, lineStyle: { type: "solid", color, width: 1 },
                       label: { formatter: m.label, color, position: "insideEndTop", fontSize: chartFont(10) } };
            }),
          ],
        } : { data: [] },  // rỗng thay vì undefined: khi gộp option (Trình chiếu) đường ngưỡng cũ không bị giữ lại
        markArea: i === 0 && (marks?.areas.length || band) ? {
          silent: true, itemStyle: { color: token("--chip-danger-bg", token("--st-open-bg", "#fde4e4")), opacity: 0.45 },
          label: { color: muted, fontSize: chartFont(10), position: "insideTop" },
          data: [
            ...(marks?.areas ?? []).map((a) => [{ xAxis: a.from * 1000, name: a.label }, { xAxis: a.to * 1000 }]),
            ...(band ? [[{ xAxis: band[0] }, { xAxis: band[1] }]] : []),
          ],
        } : { data: [] },
      })),
    };
  }, [series, unit, present, theme, marks, markers, band, range, alwaysThreshold]);
  return <EChart className="chart" option={option} smooth={present} label={label} />;
});

/** Đồng hồ bán nguyệt: xanh < 50 % ngưỡng, cam < 100 %, đỏ ≥ ngưỡng (giao-dien.md mục 4). */
export const GaugeCard = memo(function GaugeCard({ name, value, threshold }: { name: string; value: number | null; threshold: number | null }) {
  const present = usePresent();  // đổi chế độ Trình chiếu thì vẽ lại với màu, cỡ chữ mới
  const { theme } = useTheme();
  const option = useMemo<EChartsOption>(() => {
    const max = threshold ? threshold * 1.25 : Math.max(1, (value ?? 0) * 2);
    const ok = token("--status-up", "#2e9e52");
    const warn = token("--sev-warning", "#e07b1f");
    const bad = token("--sev-critical", "#d93636");
    const color = value === null || threshold === null ? token("--status-unknown", "#9aa3ae")
      : value >= threshold ? bad : value >= threshold / 2 ? warn : ok;
    return {
      ...chartMotion(present),
      series: [{
        id: "gauge", type: "gauge", startAngle: 180, endAngle: 0, min: 0, max, radius: "100%", center: ["50%", "72%"],
        progress: { show: true, width: 10, itemStyle: { color } }, pointer: { show: false },
        axisLine: { lineStyle: { width: 10, color: [[1, token("--line", "#e4e7eb")]] } },
        axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
        title: { offsetCenter: [0, "28%"], fontSize: chartFont(11), color: token("--text-muted", "#6b7280") },
        detail: { offsetCenter: [0, "-8%"], fontSize: chartFont(18), fontWeight: 600, color: token("--text", "#1f2933"),
                  formatter: () => seconds(value) },
        data: [{ value: value ?? 0, name }],
      }],
    };
  }, [name, value, threshold, present, theme]);
  return <EChart className="gauge" option={option} smooth={present} label={`${name}: ${seconds(value)}`} />;
});

export const DonutCard = memo(function DonutCard({ data, total }: { data: { name: string; value: number; color: string }[]; total: number }) {
  const present = usePresent();  // đổi chế độ Trình chiếu thì vẽ lại với màu, cỡ chữ mới
  const { theme } = useTheme();
  const option = useMemo<EChartsOption>(() => {
    const isDark = theme === "dark";
    const textColor = token("--text", isDark ? "#ededed" : "#1f2933");
    const muted = token("--text-muted", isDark ? "#707070" : "#6b7280");
    const bgSurface = token("--bg-surface", isDark ? "#0a0a0a" : "#ffffff");
    const lineBorder = token("--line", isDark ? "rgba(255,255,255,0.08)" : "#e4e7eb");
    return {
      ...chartMotion(present),
      tooltip: {
        trigger: "item",
        backgroundColor: bgSurface,
        borderColor: lineBorder,
        borderWidth: 1,
        textStyle: { color: textColor, fontSize: chartFont(12) },
      },
      series: [{
        id: "donut", type: "pie", radius: ["62%", "86%"], avoidLabelOverlap: false, label: {
          show: true, position: "center", formatter: () => `{n|${total}}\n{l|sự cố}`,
          rich: { n: { fontSize: chartFont(24), fontWeight: 700, color: textColor }, l: { fontSize: chartFont(11), color: muted } },
        },
        labelLine: { show: false },
        data: total ? data.map((d) => ({ name: d.name, value: d.value, itemStyle: { color: d.color } }))
          : [{ name: "Không có", value: 1, itemStyle: { color: lineBorder } }],
      }],
    };
  }, [data, total, present, theme]);
  return <EChart className="donut" option={option} smooth={present} label={`Sự cố theo mức độ: tổng ${total}`} />;
});
