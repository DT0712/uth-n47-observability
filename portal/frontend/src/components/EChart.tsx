// Bọc Apache ECharts thành component React. Chỉ nạp các loại biểu đồ cần dùng để gói nhỏ hơn.
import { BarChart, BoxplotChart, GaugeChart, GraphChart, HeatmapChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { memo, useEffect, useRef } from "react";

echarts.use([BarChart, BoxplotChart, HeatmapChart, ScatterChart, VisualMapComponent, LineChart, PieChart, GaugeChart, GraphChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent,
             MarkAreaComponent, CanvasRenderer]);

export type EChartsOption = echarts.EChartsCoreOption;

/** `smooth`: gộp option mới vào biểu đồ cũ (giữ đường theo tên) để ECharts chuyển động từ giá trị cũ sang mới
 *  thay vì vẽ lại từ đầu — dùng trong chế độ Trình chiếu. */
export const EChart = memo(function EChart({ option, className, label, smooth = false, onItemClick }: {
  option: EChartsOption; className?: string; label: string; smooth?: boolean;
  /** Bấm vào một phần tử (vd. node của sơ đồ): nhận `name` của phần tử. */
  onItemClick?: (name: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const clickRef = useRef(onItemClick);
  clickRef.current = onItemClick;

  useEffect(() => {
    if (!ref.current) return;
    chart.current = echarts.init(ref.current, undefined, { renderer: "canvas" });
    chart.current.on("click", (p) => clickRef.current?.(String((p as { name?: unknown }).name ?? "")));
    const ro = new ResizeObserver(() => chart.current?.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, smooth ? { replaceMerge: ["series"] } : { notMerge: true });
  }, [option, smooth]);

  return <div ref={ref} className={className} role="img" aria-label={label} />;
});

/** Đọc màu từ tokens.css để biểu đồ dùng chung bộ màu với phần còn lại. */
export function token(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
