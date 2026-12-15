// So sánh hai lần chạy đã kết thúc: bảng chênh lệch (B − A) rồi hai báo cáo cạnh nhau. Hai id nằm trên URL (?a=&b=).
import { ArrowLeftRight, Printer } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { Card, Empty, ErrorBox } from "../../components/Card";
import { CustomSelect } from "../../components/CustomSelect";
import { SkeletonText } from "../../components/Skeleton";
import { Help, type TermKey } from "../../components/Term";
import { dateTime, num1, ROLE_LABEL, runCaseName } from "../../format";
import { usePolling, type Polled } from "../../hooks/usePolling";
import { useTitle } from "../../hooks/useTitle";
import type { FaultRunReport, ImpactMetric } from "../../types";
import { sec } from "./common";
import { impactValue } from "./RunMonitor";
import { ReportBody, useReport } from "./RunReport";

const idOf = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null);

/** Những điều làm cho phép so sánh kém ý nghĩa; hiện trước bảng chênh lệch. */
export function compareWarnings(a: FaultRunReport, b: FaultRunReport): string[] {
  if (a.run.id === b.run.id) return ["Đang so sánh một lần chạy với chính nó."];
  const out: string[] = [];
  const [ca, cb] = [runCaseName(a.run), runCaseName(b.run)];
  if (ca !== cb) out.push(`Hai trường hợp khác nhau (${ca} và ${cb}): chênh lệch không nói lên thay đổi của hệ thống.`);
  for (const { run } of [a, b]) {
    if (run.mode === "explore") out.push(`#${run.id} là lần chạy khám phá: không tính vào thống kê thời gian phát hiện.`);
    else if (!run.valid) out.push(`#${run.id} không hợp lệ: số liệu không dùng để kết luận.`);
  }
  return out;
}

export function ComparePage() {
  useTitle("So sánh lần chạy");
  const [params, setParams] = useSearchParams();
  const [a, b] = [idOf(params.get("a")), idOf(params.get("b"))];
  const runs = usePolling(() => ep.listRuns({ status: "completed,failed,cancelled", page_size: 100 }), [], 60000);
  const left = useReport(a);
  const right = useReport(b);
  const set = (next: Record<string, string>) => setParams({ ...Object.fromEntries(params), ...next }, { replace: true });

  const choose = (k: "a" | "b", id: number | null) => {
    const items = (runs.data?.items ?? []).map((r) => ({ value: String(r.id), label: `#${r.id} ${runCaseName(r)}` }));
    // lần chạy cũ hơn 100 lần gần nhất vẫn mở được từ URL
    if (id && !items.some((i) => i.value === String(id))) items.unshift({ value: String(id), label: `#${id}` });
    return <CustomSelect aria-label={`Lần chạy ${k.toUpperCase()}`} value={id ? String(id) : ""} onChange={(v) => set({ [k]: v })}
                         options={[{ value: "", label: `Chọn lần chạy ${k.toUpperCase()}` }, ...items]} />;
  };
  // usePolling giữ dữ liệu cũ trong lúc tải id mới: chỉ dùng khi đúng id đang chọn
  const A = left.data?.run.id === a ? left.data : null;
  const B = right.data?.run.id === b ? right.data : null;
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/kich-ban-loi">Kịch bản lỗi</Link> › <strong>So sánh lần chạy</strong></div>
        <div className="spacer" />
        {choose("a", a)}
        <button className="btn" aria-label="Đổi chỗ A và B" title="Đổi chỗ A và B" disabled={!a || !b} onClick={() => set({ a: String(b), b: String(a) })}>
          <ArrowLeftRight size={15} aria-hidden="true" /></button>
        {choose("b", b)}
        <button className="btn" disabled={!A || !B} onClick={() => window.print()}><Printer size={15} aria-hidden="true" />In</button>
      </div>
      {runs.error && !runs.data && <ErrorBox>Không tải được danh sách lần chạy để chọn: {runs.error.message}</ErrorBox>}
      {A && B && <Delta a={A} b={B} />}
      <div className="compare-grid">
        <Side label="A" id={a} rep={A} state={left} />
        <Side label="B" id={b} rep={B} state={right} />
      </div>
    </div>
  );
}

function Side({ label, id, rep, state }: { label: string; id: number | null; rep: FaultRunReport | null; state: Polled<FaultRunReport | null> }) {
  return (
    <section aria-label={`Lần chạy ${label}`} className="compare-side">
      {!id ? <div className="card"><Empty>Chọn lần chạy {label} ở thanh trên.</Empty></div>
        : state.error ? <ErrorBox>Không tải được báo cáo #{id}: {state.error.message}</ErrorBox>
        : !rep ? <div className="card"><SkeletonText lines={8} label={`Đang tải báo cáo ${label}`} /></div> : (
          <>
            <h2 className="compare-title">{label}: <Link to={`/kich-ban-loi/${id}/bao-cao`}>#{id} {runCaseName(rep.run)}</Link>{" "}
              <span className="muted">{dateTime(rep.run.injected_at)}</span></h2>
            <ReportBody rep={rep} />
          </>
        )}
    </section>
  );
}

type Row = { name: string; a: string; b: string; delta: string; help?: TermKey };

function rowsOf(a: FaultRunReport, b: FaultRunReport): Row[] {
  const diff = (x: number | null | undefined, y: number | null | undefined, fmt: (v: number) => string) => {
    if (x === null || x === undefined || y === null || y === undefined) return "—";
    const d = y - x;
    return `${d > 0 ? "+" : d < 0 ? "−" : ""}${fmt(Math.abs(d))}`;
  };
  const time = (name: string, get: (r: FaultRunReport) => number | null) =>
    ({ name, a: sec(get(a)), b: sec(get(b)), delta: diff(get(a), get(b), (v) => `${num1(v)} s`) });
  const count = (name: string, get: (r: FaultRunReport) => number | null, none = "—") =>
    ({ name, a: String(get(a) ?? none), b: String(get(b) ?? none), delta: diff(get(a), get(b), String) });
  const metric = (r: FaultRunReport, key: ImpactMetric["key"]) => (r.impact.source === "none" ? undefined : r.impact.metrics.find((m) => m.key === key));
  const keys = [...new Set([...a.impact.metrics, ...b.impact.metrics].map((m) => m.key))];
  return [
    { ...time("Phát hiện (cảnh báo gốc)", (r) => r.run.root_detection_s), help: "detection" },
    { ...time("Cảnh báo đầu tiên", (r) => r.run.first_detection_s), help: "first" },
    { ...time("Resolved sau khi gỡ", (r) => r.run.root_resolved_s), help: "resolved" },
    { ...count("Điểm ảnh hưởng tệ nhất", (r) => (r.impact.score === null ? null : Math.round(r.impact.score)), "không có số liệu"), help: "impact" },
    ...keys.flatMap((k) => {
      const [x, y] = [metric(a, k), metric(b, k)];
      const any = x ?? y;
      return any ? [{ name: `${any.title} (tệ nhất)`, a: impactValue(any, x?.worst ?? null), b: impactValue(any, y?.worst ?? null),
                      help: k === "latency_p95" ? "latency_p95" as const : undefined,
                      delta: diff(x?.worst, y?.worst, (v) => impactValue(any, v)) }] : [];
    }),
    ...(["expected", "extra", "unrelated"] as const).map((role) =>
      count(`Số cảnh báo "${ROLE_LABEL[role]}"`, (r) => r.alerts.filter((x) => x.role === role).length)),
  ];
}

function Delta({ a, b }: { a: FaultRunReport; b: FaultRunReport }) {
  return (
    <div className="compare-delta">
      <Card title="Chênh lệch" sub="B − A. Đây chỉ là hai lần chạy đơn lẻ: muốn kết luận về thay đổi thì dùng trang Thống kê với ít nhất 5 mẫu mỗi bên.">
        {compareWarnings(a, b).map((w) => <p key={w} className="notice warn">{w}</p>)}
        <table className="table" aria-label="Bảng chênh lệch">
          <thead><tr><th>Chỉ số</th><th className="num">A #{a.run.id}</th><th className="num">B #{b.run.id}</th><th className="num">B − A</th></tr></thead>
          <tbody>{rowsOf(a, b).map((r) => (
            <tr key={r.name}><td>{r.name}{r.help && <> <Help term={r.help} /></>}</td><td className="num">{r.a}</td><td className="num">{r.b}</td><td className="num"><b>{r.delta}</b></td></tr>
          ))}</tbody>
        </table>
      </Card>
    </div>
  );
}
