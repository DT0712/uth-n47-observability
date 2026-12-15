// Biểu đồ cột theo tuần của trang thống kê. Thời gian và số lượng nằm ở hai biểu đồ riêng (không dùng hai trục Y).
import { useMemo } from "react";
import { chartFont, chartMotion, usePresent } from "../display";
import { span, weekLabel } from "../format";
import { useTheme } from "../hooks/useTheme";
import type { IncidentStatsRow } from "../types";
import { EChart, token, type EChartsOption } from "./EChart";

interface Bars { name: string; color: string; data: (number | null)[] }

function BarChart({ weeks, bars, unit, format, label, integer }: {
  weeks: string[]; bars: Bars[]; unit: string; format: (v: number | null) => string; label: string; integer?: boolean;
}) {
  const present = usePresent();
  const { theme } = useTheme();
  const option = useMemo<EChartsOption>(() => {
    const isDark = theme === "dark";
    const muted = token("--text-muted", isDark ? "#707070" : "#6b7280");
    const grid = token("--chart-grid", "#eef0f3");
    return {
      ...chartMotion(present),
      grid: { left: 8, right: 12, top: 34, bottom: 8, containLabel: true },
      legend: bars.length > 1 ? { top: 0, right: 0, icon: "roundRect", itemWidth: 12, itemHeight: 8, itemGap: 12,
                                  textStyle: { color: muted, fontSize: chartFont(11) } } : { show: false },
      tooltip: {
        trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { opacity: 0.08 } },
        backgroundColor: token("--bg-surface", "#ffffff"), borderColor: token("--line", "#e4e7eb"), borderWidth: 1,
        textStyle: { color: token("--text", "#1f2933"), fontSize: chartFont(12) },
        valueFormatter: (v: number | null | undefined) => format(v ?? null),
      },
      xAxis: { type: "category", data: weeks.map(weekLabel), axisLine: { lineStyle: { color: grid } }, axisTick: { show: false },
               axisLabel: { color: muted, fontSize: chartFont(11), hideOverlap: true } },
      yAxis: { type: "value", min: 0, splitNumber: 4, ...(integer ? { minInterval: 1 } : {}), name: unit,
               nameTextStyle: { color: muted, fontSize: chartFont(11), align: "left" },
               axisLabel: { color: muted, fontSize: chartFont(11) }, splitLine: { lineStyle: { color: grid, width: 1 } } },
      series: bars.map((b) => ({ id: b.name, name: b.name, type: "bar", data: b.data, barMaxWidth: 24, barGap: "10%",
                                 itemStyle: { color: b.color, borderRadius: [4, 4, 0, 0] } })),
    };
  }, [weeks, bars, unit, format, integer, present, theme]);
  return <EChart className="chart" option={option} smooth={present} label={label} />;
}

const count = (v: number | null) => `${v ?? 0} sự cố`;

export function WeeklyTimeChart({ weeks }: { weeks: IncidentStatsRow[] }) {
  const { theme } = useTheme();
  const { keys, bars, unit, format } = useMemo(() => {
    const max = Math.max(0, ...weeks.flatMap((w) => [w.mtta_s ?? 0, w.mttr_s ?? 0]));
    const [div, name] = max >= 2 * 86400 ? [86400, "ngày"] : max >= 2 * 3600 ? [3600, "giờ"] : [60, "phút"];
    const scale = (v: number | null) => (v === null ? null : v / div);
    return {
      keys: weeks.map((w) => w.key), unit: name, format: (v: number | null) => span(v === null ? null : v * div),
      bars: [{ name: "MTTA", color: token("--chart-1", "#2d6cd2"), data: weeks.map((w) => scale(w.mtta_s)) },
             { name: "MTTR", color: token("--chart-4", "#e07b1f"), data: weeks.map((w) => scale(w.mttr_s)) }],
    };
    // theme: đọc lại màu từ tokens.css khi đổi sáng / tối
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weeks, theme]);
  return <BarChart weeks={keys} bars={bars} unit={unit} format={format} label="MTTA và MTTR trung bình theo tuần" />;
}

export function WeeklyCountChart({ weeks }: { weeks: IncidentStatsRow[] }) {
  const { theme } = useTheme();
  const { keys, bars } = useMemo(() => ({
    keys: weeks.map((w) => w.key),
    bars: [{ name: "Sự cố", color: token("--chart-3", "#12a39a"), data: weeks.map((w) => w.incidents) }],
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [weeks, theme]);
  return <BarChart weeks={keys} bars={bars} unit="sự cố" format={count} integer label="Số sự cố theo tuần" />;
}
