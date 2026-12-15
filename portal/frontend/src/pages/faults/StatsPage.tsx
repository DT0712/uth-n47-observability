// Thống kê thời gian phát hiện: bảng theo trường hợp (so với GĐ3), boxplot, xu hướng, heatmap máy × kịch bản.
// Backend chỉ tính lần chạy đo hợp lệ đã hoàn tất; mọi chỗ ghi n, và n < 5 thì có cảnh báo "ít mẫu".
import { Activity, AlertTriangle, CheckCircle2, FilterX } from "lucide-react";
import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { Card, Empty } from "../../components/Card";
import { seriesColor } from "../../components/charts";
import { CustomSelect } from "../../components/CustomSelect";
import { EChart, token, type EChartsOption } from "../../components/EChart";
import { KpiTile } from "../../components/KpiTile";
import { SkeletonTable } from "../../components/Skeleton";
import { LoadFailed } from "../../components/StatusPanel";
import { Help } from "../../components/Term";
import { dateTime, num1 } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import { useTheme } from "../../hooks/useTheme";
import { useTitle } from "../../hooks/useTitle";
import type { CaseStat, FaultStats, StatSummary } from "../../types";
import { FewBadge, FilterBar, MIN_SAMPLES, sec, toQuery, useRunFilters, type RunFilters } from "./common";

const ONLY: ("scenario" | "host" | "from" | "to")[] = ["scenario", "host", "from", "to"];
const few = (n: number) => (n < MIN_SAMPLES ? " · ít mẫu" : "");

/** Đường dẫn tới lịch sử chỉ gồm các lần chạy được tính vào một ô/trường hợp (giữ khoảng ngày đang lọc). */
export function historyLink(scenario: string, host: string, f: RunFilters): string {
  const p = new URLSearchParams({ scenario, host, status: "completed", mode: "measure", valid: "true" });
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  return `/kich-ban-loi?${p}`;
}

function useInk() {
  const { theme } = useTheme();
  return useMemo(() => ({  // theme: token() đọc màu từ CSS nên phải đọc lại khi đổi Sáng/Tối
    theme, text: token("--text", "#1f2933"), muted: token("--text-muted", "#6b7280"), grid: token("--chart-grid", "#eef0f3"),
    surface: token("--bg-surface", "#ffffff"), line: token("--line", "#e4e7eb"), box: token("--brand-600", "#0d9488"),
    ref: token("--kpi-peach-fg", "#d9692f"), lo: token("--heat-lo", "#e3f5f1"), hi: token("--heat-hi", "#4fb8a8"),
    off: token("--chip-off-bg", "#eceff2"),
  }), [theme]);
}
type Ink = ReturnType<typeof useInk>;
const tip = (c: Ink) => ({ backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, textStyle: { color: c.text, fontSize: 12 } });
const summaryLines = (s: StatSummary) => `n = ${s.n}/${s.runs} lần chạy${few(s.n)}<br/>TB ${sec(s.mean)} · trung vị ${sec(s.median)}`
  + ` · p95 ${sec(s.p95)}<br/>min ${sec(s.min)} · max ${sec(s.max)}`;

export function StatsPage() {
  useTitle("Thống kê phát hiện");
  const { filters: all, update, clear, params } = useRunFilters();
  const filters = Object.fromEntries(Object.entries(all).filter(([k]) => (ONLY as string[]).includes(k))) as RunFilters;
  const query = toQuery(filters);
  const stats = usePolling(() => ep.getFaultStats(query), [JSON.stringify(query)], 60000);
  const d = stats.data;
  if (stats.error && !d) {
    return <div className="page"><LoadFailed error={stats.error} what="thống kê" back="/kich-ban-loi" backLabel="Về Kịch bản lỗi" /></div>;
  }
  const out = d ? d.excluded.explore + d.excluded.invalid + d.excluded.unfinished : 0;
  const fewCases = d?.cases.filter((c) => c.few).length ?? 0;
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/kich-ban-loi">Kịch bản lỗi</Link> › <strong>Thống kê thời gian phát hiện</strong></div>
      </div>
      <FilterBar filters={filters} update={update} clear={clear} only={ONLY} />
      <p className="muted hint">Chỉ tính lần chạy <b>đo</b> (measure) <Help term="mode" /> hợp lệ <Help term="valid" /> đã hoàn tất. Giá trị là thời gian từ lúc gây lỗi tới khi nhận cảnh báo gốc <Help term="detection" />;
        n là số lần có cảnh báo gốc. Dưới {MIN_SAMPLES} mẫu thì ghi "ít mẫu" và số liệu chỉ để tham khảo.</p>
      {!d ? <section className="card"><SkeletonTable rows={5} cols={8} label="Đang tải thống kê" /></section> : (
        <div className="col">
          <div className="hosts-kpis stats-kpis">
            <KpiTile icon={Activity} label="Lần chạy được tính" value={d.total} tone="blue" />
            <KpiTile icon={CheckCircle2} label="Phát hiện được" value={d.detected} note={` /${d.total}`} tone="mint" />
            <KpiTile icon={AlertTriangle} label="Trường hợp ít mẫu" help="few" value={fewCases} note={` /${d.cases.length}`} tone="peach" />
            <KpiTile icon={FilterX} label="Không tính" value={out} tone="lavender"
                     note={out ? ` (${d.excluded.explore} khám phá, ${d.excluded.invalid} không hợp lệ, ${d.excluded.unfinished} chưa hoàn tất)` : undefined} />
          </div>
          {d.cases.length === 0 ? <section className="card"><Empty>Chưa có lần chạy đo hợp lệ nào khớp bộ lọc.</Empty></section> : (
            <>
              <CaseTable stats={d} filters={filters} />
              <div className="grid-2 even">
                <BoxCard cases={d.cases} />
                <TrendCard cases={d.cases} picked={params.get("case")} onPick={(v) => update({ case: v })} />
              </div>
              <HeatCard stats={d} filters={filters} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function CaseTable({ stats, filters }: { stats: FaultStats; filters: RunFilters }) {
  return (
    <Card title="Theo trường hợp" sub="Đơn vị: giây. So với trung bình đo ở GĐ3 (n = 5 mỗi trường hợp). p95 nội suy tuyến tính: n nhỏ thì gần bằng giá trị lớn nhất.">
      <div className="table-scroll" role="region" aria-label="Bảng thống kê, cuộn ngang được" tabIndex={0}>
        <table className="table" aria-label="Thống kê theo trường hợp">
          <thead><tr><th>Trường hợp</th><th className="num">n / lần chạy <Help term="few" /></th><th className="num">TB</th><th className="num">Trung vị</th><th className="num">p95 <Help term="p95" /></th>
            <th className="num">Min</th><th className="num">Max</th><th className="num">Độ lệch chuẩn</th><th className="num">TB GĐ3</th><th className="num">So với GĐ3</th></tr></thead>
          <tbody>
            {stats.cases.map((c) => {
              const delta = c.mean !== null && c.reference ? c.mean - c.reference.mean : null;
              return (
                <tr key={c.case}>
                  <td><Link to={historyLink(c.scenario, c.host, filters)} title="Xem các lần chạy"><b>{c.case}</b></Link><div className="muted">{c.root_alert}</div></td>
                  <td className="num"><FewBadge n={c.n} /> {c.n} / {c.runs}</td>
                  {[c.mean, c.median, c.p95, c.min, c.max, c.stdev].map((v, i) => <td key={i} className="num">{num1(v)}</td>)}
                  <td className="num muted" title={c.reference?.suite}>{num1(c.reference?.mean)}</td>
                  <td className="num">{delta === null ? "—" : `${delta > 0 ? "+" : ""}${num1(delta)}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function BoxCard({ cases }: { cases: CaseStat[] }) {
  const c = useInk();
  const shown = useMemo(() => cases.filter((x) => x.n > 0), [cases]);
  const option = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 8, right: 20, top: 34, bottom: 8, containLabel: true },
    legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: c.muted, fontSize: 11 }, data: ["Phân bố", "Từng lần chạy", "TB GĐ3"] },
    tooltip: { trigger: "item", ...tip(c) },
    xAxis: { type: "value", scale: true,  // so sánh vị trí, không so độ dài: không cần bắt đầu từ 0
             axisLabel: { color: c.muted, fontSize: 11, formatter: "{value} s" }, splitLine: { lineStyle: { color: c.grid } } },
    yAxis: {
      type: "category", inverse: true, data: shown.map((x) => x.case), axisTick: { show: false }, axisLine: { lineStyle: { color: c.grid } },
      axisLabel: { color: c.text, fontSize: 12, formatter: (v: string, i: number) => `${v}\n{s|n = ${shown[i]?.n}${few(shown[i]?.n ?? 0)}}`,
                   rich: { s: { color: c.muted, fontSize: 11, lineHeight: 16 } } },
    },
    series: [
      { name: "Phân bố", type: "boxplot", boxWidth: [14, 28], color: c.box,
        // hộp nét đứt: ít mẫu, tứ phân vị chưa đáng tin
        data: shown.map((x) => ({ name: x.case, value: [x.min, x.q1, x.median, x.q3, x.max],
                                  itemStyle: { color: "transparent", borderColor: c.box, borderWidth: 1.5, borderType: x.few ? "dashed" : "solid" } })),
        tooltip: { formatter: (p: { dataIndex: number }) => `<b>${shown[p.dataIndex].case}</b><br/>${summaryLines(shown[p.dataIndex])}` } },
      { name: "Từng lần chạy", type: "scatter", symbolSize: 7, color: c.box, itemStyle: { opacity: 0.55, borderColor: c.surface, borderWidth: 1 },
        data: shown.flatMap((x) => x.points.map((p) => ({ name: String(p.run_id), value: [p.value, x.case] }))),
        tooltip: { formatter: (p: { name: string; value: [number, string] }) => `#${p.name} ${p.value[1]}<br/>${sec(p.value[0])}` } },
      { name: "TB GĐ3", type: "scatter", symbol: "diamond", symbolSize: 11, color: c.ref, itemStyle: { borderColor: c.surface, borderWidth: 1 },
        data: shown.flatMap((x) => (x.reference ? [{ name: x.case, value: [x.reference.mean, x.case] }] : [])),
        tooltip: { formatter: (p: { name: string; value: [number] }) => `${p.name}<br/>TB GĐ3 ${sec(p.value[0])} (n = 5)` } },
    ],
  }), [shown, c]);
  const missed = cases.filter((x) => x.n === 0);
  return (
    <Card title="Phân bố thời gian phát hiện" sub="Hộp: tứ phân vị và trung vị; râu: min–max. Hộp nét đứt là ít mẫu.">
      <div style={{ height: 80 + shown.length * 46 }}>
        <EChart className="chart-fill" option={option} label={`Boxplot: ${shown.map((x) => `${x.case} trung vị ${sec(x.median)}, n = ${x.n}${few(x.n)}`).join("; ")}`} />
      </div>
      {missed.length > 0 && <p className="muted hint">Không có lần nào phát hiện được: {missed.map((x) => x.case).join(", ")}.</p>}
    </Card>
  );
}

function TrendCard({ cases, picked, onPick }: { cases: CaseStat[]; picked: string | null; onPick: (v: string) => void }) {
  const c = useInk();
  const navigate = useNavigate();
  const cur = cases.find((x) => x.case === picked) ?? [...cases].sort((a, b) => b.n - a.n)[0];
  const option = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 8, right: 84, top: 18, bottom: 8, containLabel: true },
    tooltip: { trigger: "item", ...tip(c), formatter: (p: { name: string; value: [string, number] }) => `#${p.name} · ${dateTime(p.value[0])}<br/>${sec(p.value[1])}` },
    xAxis: { type: "time", axisLine: { lineStyle: { color: c.grid } }, axisTick: { show: false },
             axisLabel: { color: c.muted, fontSize: 11, hideOverlap: true, formatter: { year: "{dd}/{MM}", month: "{dd}/{MM}", day: "{dd}/{MM}", hour: "{HH}:{mm}" } }, splitLine: { show: false } },
    yAxis: { type: "value", min: 0, axisLabel: { color: c.muted, fontSize: 11, formatter: "{value} s" }, splitLine: { lineStyle: { color: c.grid } } },
    series: [{
      type: "line", symbol: "circle", symbolSize: 8, showSymbol: true, color: seriesColor(cur.host, 0), lineStyle: { width: 2 },
      itemStyle: { borderColor: c.surface, borderWidth: 1 },
      data: cur.points.map((p) => ({ name: String(p.run_id), value: [p.at, p.value] })),
      markLine: cur.reference ? {
        silent: true, symbol: "none", lineStyle: { color: c.ref, type: "dashed", width: 1 },
        label: { color: c.muted, fontSize: 11, formatter: `TB GĐ3 ${num1(cur.reference.mean)}` }, data: [{ yAxis: cur.reference.mean }],
      } : undefined,
    }],
  }), [cur, c]);
  return (
    <Card title="Xu hướng theo thời gian" sub={`Mỗi điểm là một lần chạy, n = ${cur.n}${few(cur.n)}. Bấm vào điểm để mở lần chạy.`}
          actions={<CustomSelect aria-label="Trường hợp" className="filter-select" value={cur.case} onChange={onPick} options={cases.map((x) => x.case)} />}>
      {cur.n === 0 ? <Empty>Chưa có lần nào phát hiện được ở trường hợp này.</Empty> : (
        <div className="trend-box">
          <EChart className="chart-fill" option={option} onItemClick={(id) => /^\d+$/.test(id) && navigate(`/kich-ban-loi/${id}`)}
                  label={`Xu hướng ${cur.case}: ${cur.points.map((p) => sec(p.value)).join(", ")}`} />
        </div>
      )}
    </Card>
  );
}

function HeatCard({ stats, filters }: { stats: FaultStats; filters: RunFilters }) {
  const c = useInk();
  const navigate = useNavigate();
  const { hosts, columns, cells } = stats.matrix;
  const option = useMemo<EChartsOption>(() => {
    const of = (name: string) => cells.find((x) => `${x.host}|${x.column}` === name)!;
    const item = (x: (typeof cells)[number], v: number) => ({ name: `${x.host}|${x.column}`, value: [columns.findIndex((k) => k.key === x.column), hosts.indexOf(x.host), v] });
    const hit = cells.filter((x) => x.mean !== null);
    const means = hit.map((x) => x.mean!);
    const lo = means.length ? Math.floor(Math.min(...means)) : 0;
    const hi = Math.max(lo + 1, means.length ? Math.ceil(Math.max(...means)) : 1);
    const gap = { borderColor: c.surface, borderWidth: 2, borderRadius: 4 };
    const axis = { axisTick: { show: false }, axisLine: { show: false }, splitLine: { show: false } };
    return {
      animation: false,
      grid: { left: 8, right: 8, top: 8, bottom: 56, containLabel: true },
      tooltip: { trigger: "item", ...tip(c), formatter: (p: { name: string }) => {
        const x = of(p.name);
        return `<b>${columns.find((k) => k.key === x.column)?.label} · ${x.host}</b><br/>${x.n ? summaryLines(x) : `${x.runs} lần chạy, không lần nào phát hiện được`}`;
      } },
      xAxis: { type: "category", data: columns.map((k) => k.label), ...axis, axisLabel: { color: c.text, fontSize: 12, interval: 0 } },
      yAxis: { type: "category", data: hosts, inverse: true, ...axis, axisLabel: { color: c.text, fontSize: 12 } },
      visualMap: [{ type: "continuous", seriesIndex: 0, min: lo, max: hi, calculable: false, orient: "horizontal", left: "center", bottom: 0,
                   itemWidth: 12, itemHeight: 160, text: [`${hi} s (chậm)`, `${lo} s (nhanh)`], textStyle: { color: c.muted, fontSize: 11 },
                   inRange: { color: [c.lo, c.hi] } },
                  // ECharts bắt buộc mọi series heatmap có visualMap: ô "không phát hiện" dùng một màu trung tính
                  { type: "continuous", show: false, seriesIndex: 1, min: 0, max: 1, inRange: { color: [c.off, c.off] } }],
      series: [
        { type: "heatmap", data: hit.map((x) => item(x, x.mean!)), itemStyle: gap,
          label: { show: true, color: c.text, fontSize: 13, lineHeight: 17,
                   formatter: (p: { name: string }) => `${num1(of(p.name).mean)} s\nn = ${of(p.name).n}${few(of(p.name).n)}` } },
        { type: "heatmap", data: cells.filter((x) => x.mean === null).map((x) => item(x, 0)), itemStyle: gap,
          label: { show: true, color: c.text, fontSize: 12, formatter: "không phát hiện" } },
      ],
    };
  }, [cells, columns, hosts, c]);
  const open = (name: string) => {
    const x = cells.find((y) => `${y.host}|${y.column}` === name);
    if (x) navigate(historyLink(x.scenario, x.host, filters));
  };
  return (
    <Card title="Máy × kịch bản" sub="Thời gian phát hiện trung bình; màu đậm là chậm hơn. Ô trống là chưa có lần đo. Bấm vào ô để xem các lần chạy.">
      <EChart className="heatmap" option={option} onItemClick={open} label="Heatmap thời gian phát hiện trung bình theo máy và kịch bản" />
      <details className="heat-table">
        <summary>Xem dạng bảng</summary>
        <div className="table-scroll">
          <table className="table" aria-label="Máy × kịch bản">
            <thead><tr><th>Máy</th>{columns.map((k) => <th key={k.key}>{k.label}</th>)}</tr></thead>
            <tbody>
              {hosts.map((h) => (
                <tr key={h}><th scope="row">{h}</th>{columns.map((k) => {
                  const x = cells.find((y) => y.host === h && y.column === k.key);
                  return (
                    <td key={k.key}>{x && (
                      <Link to={historyLink(x.scenario, h, filters)}>{x.n ? sec(x.mean) : "không phát hiện"}
                        <div className="muted">n = {x.n}/{x.runs}</div><FewBadge n={x.n} /></Link>
                    )}</td>
                  );
                })}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}
