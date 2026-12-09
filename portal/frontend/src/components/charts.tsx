// Thẻ biểu đồ dùng trên trang tổng quan: đường mảnh, đồng hồ bán nguyệt, donut.
import { useMemo } from "react";
import { metricAxis, metricValue, num1 } from "../format";
import { useTheme } from "../hooks/useTheme";
import type { IncidentSummary, MetricSeries } from "../types";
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
  const [name, fallback] = [FALLBACK[index % FALLBACK.length], ["#12a39a", "#2d6cd2", "#e07b1f", "#7356d6"][index % 4]];
  return token(name, fallback);
}

const SERIES_NAME: Record<string, string> = { latency_p95: "p95", probe_duration: "probe" };

function seriesName(s: MetricSeries): string {
  if (s.metric in SERIES_NAME && s.label) return `${s.label.replace(/^https?:\/\//, "")} ${SERIES_NAME[s.metric]}`;
  return s.label || s.metric;
}

function fmtValue(unit: string, v: number | null | undefined): string {
  return metricValue(unit, v);
}

function axisValue(unit: string, v: number): string {
  return metricAxis(unit, v);
}

/**
 * Biểu đồ đường dùng chung cho mọi trang (cùng một kiểu):
 * nét 1,5 px, làm mượt nhẹ, lấy mẫu LTTB; màu cố định theo máy; tooltip có đường dọc và giá trị mọi đường;
 * chú thích chỉ hiện khi có từ hai đường trở lên; trục Y tự chọn khoảng đẹp; lưới rất nhạt; đường ngưỡng nét đứt.
 */
export function LineChartCard({ series, unit, label, tall = false, connectGroup }: {
  series: MetricSeries[]; unit: string; label: string; tall?: boolean; connectGroup?: string;
}) {
  const { theme } = useTheme();
  const threshold = series.find((s) => s.threshold !== null)?.threshold ?? null;
  const maxValue = Math.max(0, ...series.flatMap((s) => s.points.map(([, v]) => v ?? 0)));
  // Chỉ vẽ đường ngưỡng khi nó nằm gần vùng dữ liệu, để không ép trục Y lên tận ngưỡng (vd 85 % khi CPU chỉ 3 %)
  const showThreshold = threshold !== null && maxValue >= threshold * 0.5;
  const option = useMemo<EChartsOption>(() => {
    const isDark = theme === "dark";
    const muted = token("--text-muted", isDark ? "#707070" : "#6b7280");
    const grid = token("--chart-grid", isDark ? "rgba(255,255,255,0.06)" : "#eef0f3");
    const pointer = token("--chart-pointer", isDark ? "#525252" : "#94a3b8");
    const textColor = token("--text", isDark ? "#ededed" : "#1f2933");
    const bgSurface = token("--bg-surface", isDark ? "#0a0a0a" : "#ffffff");
    const lineBorder = token("--line", isDark ? "rgba(255,255,255,0.12)" : "#e4e7eb");
    const multi = series.length > 1;
    return {
      animation: false,
      grid: { left: 8, right: multi ? 12 : 52, top: multi ? 34 : 6, bottom: 8, containLabel: true },
      legend: multi ? {
        top: 0, right: 0, icon: "roundRect", itemWidth: 12, itemHeight: 3, itemGap: 12,
        textStyle: { color: muted, fontSize: 11 }, inactiveColor: isDark ? "#404040" : "#c9ced6",
      } : undefined,
      tooltip: {
        trigger: "axis", axisPointer: { type: "line", lineStyle: { color: pointer, width: 1 } },
        backgroundColor: bgSurface, borderColor: lineBorder, borderWidth: 1,
        extraCssText: isDark
          ? "box-shadow: 0 8px 24px rgba(0,0,0,0.6); border-radius: 6px;"
          : "box-shadow: 0 8px 24px rgba(20,40,37,0.10); border-radius: 8px;",
        textStyle: { color: textColor, fontSize: 12 },
        valueFormatter: (v: number) => fmtValue(unit, v),
      },
      xAxis: {
        type: "time", boundaryGap: false, axisLine: { lineStyle: { color: grid } }, axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11, hideOverlap: true }, splitLine: { show: false },
      },
      yAxis: {
        type: "value", min: 0, splitNumber: 4, scale: false,
        axisLabel: { color: muted, fontSize: 11, formatter: (v: number) => axisValue(unit, v) },
        splitLine: { lineStyle: { color: grid, width: 1 } },
      },
      series: series.map((s, i) => ({
        name: seriesName(s), type: "line", showSymbol: false, symbol: "circle", symbolSize: 5,
        smooth: 0.3, sampling: "lttb", connectNulls: false,
        color: seriesColor(s.label, i), lineStyle: { width: multi ? 1.5 : 2 },
        areaStyle: !multi ? { opacity: isDark ? 0.10 : 0.08 } : undefined,
        emphasis: { focus: "series", lineStyle: { width: 2.5 } },
        // Một đường: ghi giá trị mới nhất ở cuối nét, như kim chỉ số trên mặt đồng hồ.
        endLabel: !multi ? {
          show: true, distance: 6, fontSize: 11, fontWeight: 500,
          color: seriesColor(s.label, i), formatter: (p: { value: [number, number] }) => fmtValue(unit, p.value[1]),
        } : undefined,
        data: s.points.map(([t, v]) => [t * 1000, v]),
        markLine: i === 0 && showThreshold ? {
          silent: true, symbol: "none", label: { show: true, position: "insideEndTop", color: muted, fontSize: 10,
                                                   formatter: `ngưỡng ${fmtValue(unit, threshold)}` },
          lineStyle: { type: "dashed", color: token("--chart-threshold", isDark ? "#f87171" : "#d8a3a3"), width: 1 }, data: [{ yAxis: threshold }],
        } : undefined,
      })),
    };
  }, [series, unit, showThreshold, threshold, theme]);
  return (
    <div className="chart-holder">
      <EChart className={tall ? "chart chart-tall" : "chart"} option={option} label={label} connectGroup={connectGroup} />
      {series.length === 1 && threshold !== null && !showThreshold && (
        <p className="chart-note">Ngưỡng {fmtValue(unit, threshold)} nằm ngoài khung để giữ tỉ lệ dữ liệu</p>
      )}
    </div>
  );
}

export function DonutCard({ data, total }: { data: { name: string; value: number; color: string }[]; total: number }) {
  const { theme } = useTheme();
  const option = useMemo<EChartsOption>(() => {
    const isDark = theme === "dark";
    const textColor = token("--text", isDark ? "#ededed" : "#1f2933");
    const muted = token("--text-muted", isDark ? "#707070" : "#6b7280");
    const bgSurface = token("--bg-surface", isDark ? "#0a0a0a" : "#ffffff");
    const lineBorder = token("--line", isDark ? "rgba(255,255,255,0.12)" : "#e4e7eb");

    return {
      animation: false,
      tooltip: {
        trigger: "item",
        backgroundColor: bgSurface,
        borderColor: lineBorder,
        borderWidth: 1,
        textStyle: { color: textColor, fontSize: 12 },
        extraCssText: isDark
          ? "box-shadow: 0 8px 24px rgba(0,0,0,0.6); border-radius: 6px;"
          : "box-shadow: 0 8px 24px rgba(20,40,37,0.10); border-radius: 8px;",
      },
      series: [{
        type: "pie", radius: ["62%", "86%"], avoidLabelOverlap: false, label: {
          show: true, position: "center", formatter: () => `{n|${total}}\n{l|sự cố}`,
          rich: { n: { fontSize: 26, fontWeight: 500, color: textColor }, l: { fontSize: 11, color: muted } },
        },
        labelLine: { show: false },
        data: total ? data.map((d) => ({ name: d.name, value: d.value, itemStyle: { color: d.color } }))
          : [{ name: "Không có", value: 1, itemStyle: { color: lineBorder } }],
      }],
    };
  }, [data, total, theme]);
  return <EChart className="donut" option={option} label={`Sự cố theo mức độ: tổng ${total}`} />;
}

/** Biểu đồ cột ngang so sánh thời gian phát hiện trung bình (giây) giữa các kịch bản lỗi. */
export function DetectionBarCard({ rows }: { rows: { name: string; mean: number; min: number; max: number; count: number }[] }) {
  const { theme } = useTheme();
  const option = useMemo<EChartsOption>(() => {
    const isDark = theme === "dark";
    const textColor = token("--text", isDark ? "#ededed" : "#1f2933");
    const muted = token("--text-muted", isDark ? "#707070" : "#6b7280");
    const grid = token("--chart-grid", isDark ? "rgba(255,255,255,0.06)" : "#eef0f3");
    const bgSurface = token("--bg-surface", isDark ? "#0a0a0a" : "#ffffff");
    const lineBorder = token("--line", isDark ? "rgba(255,255,255,0.12)" : "#e4e7eb");
    const barColor = token("--brand-600", "#14b8a6");
    const ordered = [...rows].reverse();

    return {
      animation: false,
      grid: { left: 8, right: 44, top: 8, bottom: 8, containLabel: true },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: bgSurface,
        borderColor: lineBorder,
        borderWidth: 1,
        textStyle: { color: textColor, fontSize: 12 },
        formatter: (params: unknown) => {
          const first = Array.isArray(params) ? params[0] as { dataIndex?: number } : undefined;
          const item = first?.dataIndex != null ? ordered[first.dataIndex] : undefined;
          if (!item) return "";
          return `<b>${item.name}</b><br/>Trung bình: ${num1(item.mean)} s<br/>Min / Max: ${num1(item.min)} s – ${num1(item.max)} s (${item.count} lần)`;
        },
      },
      xAxis: {
        type: "value",
        min: 0,
        splitNumber: 4,
        axisLabel: { color: muted, fontSize: 11, formatter: (v: number) => `${v} s` },
        splitLine: { lineStyle: { color: grid, width: 1 } },
      },
      yAxis: {
        type: "category",
        data: ordered.map((r) => r.name),
        axisLine: { lineStyle: { color: grid } },
        axisTick: { show: false },
        axisLabel: { color: textColor, fontSize: 12 },
      },
      series: [{
        type: "bar",
        data: ordered.map((r) => Number(r.mean.toFixed(1))),
        barMaxWidth: 18,
        itemStyle: { color: barColor, borderRadius: [0, 4, 4, 0] },
        label: {
          show: true,
          position: "right",
          color: muted,
          fontSize: 11,
          formatter: (p: { value: number }) => `${num1(p.value)} s`,
        },
      }],
    };
  }, [rows, theme]);
  return <EChart className="chart" option={option} label="Thời gian phát hiện trung bình theo kịch bản" />;
}

/** Biểu đồ cột xếp chồng phân bố sự cố theo khung giờ hoặc ngày, chia theo mức độ nghiêm trọng. */
export function IncidentTimelineCard({ items }: { items: IncidentSummary[] }) {
  const { theme } = useTheme();
  const option = useMemo<EChartsOption>(() => {
    const isDark = theme === "dark";
    const textColor = token("--text", isDark ? "#ededed" : "#1f2933");
    const muted = token("--text-muted", isDark ? "#707070" : "#6b7280");
    const grid = token("--chart-grid", isDark ? "rgba(255,255,255,0.06)" : "#eef0f3");
    const bgSurface = token("--bg-surface", isDark ? "#0a0a0a" : "#ffffff");
    const lineBorder = token("--line", isDark ? "rgba(255,255,255,0.12)" : "#e4e7eb");

    const times = items.map((i) => new Date(i.opened_at).getTime()).filter((t) => !Number.isNaN(t));
    const spanMs = times.length ? Math.max(...times) - Math.min(...times) : 0;
    const byHour = spanMs <= 72 * 3600 * 1000;

    const pad = (n: number) => String(n).padStart(2, "0");
    const bucketKey = (iso: string) => {
      const d = new Date(iso);
      if (byHour) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`;
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };
    const bucketLabel = (key: string) => {
      if (byHour) {
        const [ymd, hm] = key.split(" ");
        const [, m, d] = ymd.split("-");
        return `${d}/${m} ${hm}`;
      }
      const [, m, d] = key.split("-");
      return `${d}/${m}`;
    };

    const map = new Map<string, { critical: number; warning: number; info: number }>();
    for (const item of items) {
      const k = bucketKey(item.opened_at);
      const cur = map.get(k) ?? { critical: 0, warning: 0, info: 0 };
      cur[item.severity] = (cur[item.severity] ?? 0) + 1;
      map.set(k, cur);
    }
    const keys = [...map.keys()].sort();

    return {
      animation: false,
      grid: { left: 8, right: 12, top: 28, bottom: 8, containLabel: true },
      legend: {
        top: 0, right: 0, icon: "roundRect", itemWidth: 10, itemHeight: 6, itemGap: 12,
        textStyle: { color: muted, fontSize: 11 },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: bgSurface,
        borderColor: lineBorder,
        borderWidth: 1,
        textStyle: { color: textColor, fontSize: 12 },
      },
      xAxis: {
        type: "category",
        data: keys.map(bucketLabel),
        axisLine: { lineStyle: { color: grid } },
        axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11, hideOverlap: true },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        axisLabel: { color: muted, fontSize: 11 },
        splitLine: { lineStyle: { color: grid, width: 1 } },
      },
      series: [
        {
          name: "Nghiêm trọng",
          type: "bar",
          stack: "inc",
          barMaxWidth: 24,
          itemStyle: { color: token("--sev-critical", "#f87171") },
          data: keys.map((k) => map.get(k)!.critical),
        },
        {
          name: "Cao",
          type: "bar",
          stack: "inc",
          barMaxWidth: 24,
          itemStyle: { color: token("--sev-warning", "#fbbf24") },
          data: keys.map((k) => map.get(k)!.warning),
        },
        {
          name: "Thấp",
          type: "bar",
          stack: "inc",
          barMaxWidth: 24,
          itemStyle: { color: token("--sev-info", "#38bdf8") },
          data: keys.map((k) => map.get(k)!.info),
        },
      ],
    };
  }, [items, theme]);
  return <EChart className="chart-compact" option={option} label="Phân bố sự cố theo thời gian" />;
}
