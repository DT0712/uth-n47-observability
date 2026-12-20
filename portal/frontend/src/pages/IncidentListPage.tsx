// Danh sách sự cố (UC05, FR-P09, FR-P19–P21): hàng KPI, bộ lọc trên URL (mặc định: chưa đóng, ẩn thử nghiệm, ưu tiên xử lý), tab nhanh (của tôi, chưa có người, cần chú ý SLA),
// một thẻ bảng rộng có cột người phụ trách và hạn SLA, phân trang; chọn nhiều để xác nhận / đóng hàng loạt (BR-14),
// xuất CSV theo bộ lọc (giao-dien.md mục 5, 5b).
import { Check, CircleCheckBig, Download, Flag, UserPlus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { AssignDialog } from "../components/AssignDialog";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
import { useNow } from "../components/Sla";
import { TextDialog } from "../components/Dialog";
import { SkeletonTable } from "../components/Skeleton";
import { useToast } from "../components/Toast";
import { Pagination } from "../components/Pagination";
import { FIRING_TEXT, NOT_CLOSED } from "../format";
import { PHONE, useMediaQuery } from "../hooks/useMediaQuery";
import { usePolling } from "../hooks/usePolling";
import { useTitle } from "../hooks/useTitle";
import { useIncidentActions, type AskKind, type BulkRequest } from "./incidents/actions";
import { ColumnMenu, useColumns } from "./incidents/columns";
import { IncidentCards } from "./incidents/IncidentCards";
import { IncidentKpis } from "./incidents/IncidentKpis";
import { IncidentTable } from "./incidents/IncidentTable";
import type { BulkResult, IncidentSummary } from "../types";

const PAGE_SIZE = 25;
const SORTS = [
  { value: "priority", label: "Ưu tiên xử lý" },
  { value: "-opened_at", label: "Mới nhất trước" },
  { value: "opened_at", label: "Cũ nhất trước" },
  { value: "severity", label: "Mức độ cao trước" },
  { value: "due", label: "Sắp hết hạn trước" },
];
// Sắp xếp nằm trên URL như các bộ lọc; nhớ thêm ở localStorage để mở lại trang từ menu vẫn giữ
const SORT_KEY = "obslab.incidents.sort";
function savedSort(): string {
  try {
    const v = localStorage.getItem(SORT_KEY);
    return SORTS.some((s) => s.value === v) ? v! : "priority";
  } catch {
    return "priority";
  }
}
function saveSort(v: string) {
  try {
    localStorage.setItem(SORT_KEY, v);
  } catch {
    /* trình duyệt chặn lưu trữ: URL vẫn giữ lựa chọn */
  }
}
const STATUS_OPTIONS = [
  { value: NOT_CLOSED, label: "Chưa đóng" },
  { value: "open", label: "Mở" },
  { value: "acknowledged", label: "Đã xác nhận" },
  { value: "in_progress", label: "Đang xử lý" },
  { value: "closed", label: "Đã đóng" },
  { value: "all", label: "Tất cả" },
];

export function IncidentListPage() {
  useTitle("Sự cố");
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const get = (k: string) => params.get(k) ?? undefined;
  const status = get("status") ?? NOT_CLOSED;
  const page = Number(get("page") ?? 1);
  const sort = get("sort") ?? savedSort();
  // Ẩn sự cố thử nghiệm là mặc định; test=all hiện cả hai, test=true chỉ sự cố thử nghiệm
  const test = get("test") ?? "false";
  const query = useMemo<ep.IncidentQuery>(() => ({
    status: status === "all" ? undefined : status, severity: get("severity"), host: get("host"), alertname: get("alertname"),
    firing: get("firing"), false_positive: get("false_positive"), test: test === "all" ? undefined : test, assignee: get("assignee"), sla: get("sla"),
    sort, page, page_size: PAGE_SIZE,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [params.toString(), sort]);

  const list = usePolling(() => ep.listIncidents(query), [JSON.stringify(query)]);
  const hosts = usePolling(() => ep.listHosts(), [], 300000);
  const runbooks = usePolling(() => ep.listRunbooks(), [], 300000);
  const summary = usePolling(() => ep.getIncidentSummary(), [], 15000);
  // Số trên tab nhanh theo đúng những gì bảng sẽ hiện: có tính sự cố thử nghiệm hay không
  const tabCount = (k: "mine" | "unassigned" | "sla_attention") => {
    const c = summary.data;
    return c && (test === "true" ? 0 : c.real[k]) + (test === "false" ? 0 : c.test[k]);
  };
  // Đang ẩn bao nhiêu sự cố thử nghiệm khớp các bộ lọc còn lại
  const hidden = usePolling(() => test !== "false" ? Promise.resolve(0)
    : ep.listIncidents({ ...query, test: "true", page: 1, page_size: 1 }).then((r) => r.total), [JSON.stringify({ ...query, page: 0 })], 30000);
  const { user } = useAuth();
  const now = useNow();

  const update = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    if (!("page" in next)) p.delete("page"); // đổi bộ lọc thì về trang 1
    setParams(p, { replace: true });
  };
  const open = (id: number) => navigate(`/su-co/${id}`);
  const toast = useToast();

  // Chọn nhiều: chỉ trong trang đang xem; đổi bộ lọc hoặc sang trang khác thì bỏ chọn
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkAsk, setBulkAsk] = useState<{ kind: "assign" | AskKind; list: IncidentSummary[] } | null>(null);
  const [ask, setAsk] = useState<{ kind: AskKind; inc: IncidentSummary } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  useEffect(() => { setPicked(new Set()); setResult(null); }, [query]);
  const refresh = () => { list.refresh(); summary.refresh(); };
  const actions = useIncidentActions(list.data?.items, user ? { id: user.id, username: user.username, is_active: true } : null, refresh);
  const items = actions.items;
  const chosen = items.filter((i) => i.status !== "closed" && picked.has(i.id));
  const toggle = (id: number) => setPicked((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const toggleAll = () => {
    const ids = items.filter((i) => i.status !== "closed").map((i) => i.id);
    setPicked(chosen.length === ids.length ? new Set() : new Set(ids));
  };

  async function bulk(req: BulkRequest, targets: IncidentSummary[]) {
    setBusy(true);
    try {
      const r = await actions.bulk(targets, req);
      setResult(r.failed ? r : null);
      setPicked(new Set(r.results.filter((x) => x.outcome === "failed").map((x) => x.id)));  // giữ chọn phần lỗi để xử lý tiếp
    } finally {
      setBusy(false);
    }
  }
  const phone = useMediaQuery(PHONE);
  const columns = useColumns();
  const listProps = { items, now, me: user?.id, picked, onToggle: toggle, onToggleAll: toggleAll, actions, onOpen: open,
                      onAsk: (kind: AskKind, inc: IncidentSummary) => setAsk({ kind, inc }) };
  async function exportCsv() {
    try {
      await ep.exportIncidents(query);
      toast.success("Đã xuất danh sách sự cố ra CSV");
    } catch (e) {
      toast.error(`Không xuất được CSV: ${e instanceof Error ? e.message : "lỗi không xác định"}`);
    }
  }

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><strong>Sự cố</strong></div>
        <div className="spacer" />
        <button className="btn" onClick={() => void exportCsv()} title="Xuất mọi sự cố khớp bộ lọc đang chọn">
          <Download size={15} aria-hidden="true" />Xuất CSV</button>
        <CustomSelect
          className="range-select"
          aria-label="Sắp xếp"
          value={sort}
          onChange={(v) => { saveSort(v); update({ sort: v }); }}
          options={SORTS}
        />
      </div>
      <IncidentKpis counts={summary.data?.real ?? null} params={params} />
      <QuickTabs current={quickTab(params)} counts={[tabCount("mine"), tabCount("unassigned"), tabCount("sla_attention")]}
                 onPick={(t) => update({ ...QUICK[t].set, ...(t === "all" ? {} : { status: NOT_CLOSED }) })} />
      <div className="chips" aria-label="Bộ lọc">
        <CustomSelect
          className="filter-select"
          aria-label="Trạng thái xử lý"
          value={status}
          onChange={(v) => update({ status: v })}
          options={STATUS_OPTIONS}
        />
        <CustomSelect
          className="filter-select"
          aria-label="Mức độ"
          value={get("severity") ?? ""}
          onChange={(v) => update({ severity: v })}
          options={[
            { value: "", label: "Mọi mức độ" },
            { value: "critical", label: "Nghiêm trọng" },
            { value: "warning", label: "Cao" },
            { value: "info", label: "Thấp" },
          ]}
        />
        <CustomSelect
          className="filter-select"
          aria-label="Máy"
          value={get("host") ?? ""}
          onChange={(v) => update({ host: v })}
          options={[
            { value: "", label: "Mọi máy" },
            ...(hosts.data ?? []).map((h) => ({ value: h.name, label: h.name })),
          ]}
        />
        <CustomSelect
          className="filter-select"
          aria-label="Cảnh báo"
          value={get("alertname") ?? ""}
          onChange={(v) => update({ alertname: v })}
          options={[
            { value: "", label: "Mọi cảnh báo" },
            ...(runbooks.data ?? []).map((r) => ({ value: r.alertname, label: r.alertname })),
          ]}
        />
        <label className="check">
          <input type="checkbox" checked={get("firing") === "true"} onChange={(e) => update({ firing: e.target.checked ? "true" : undefined })} />
          {FIRING_TEXT.on}
        </label>
        <label className="check">
          <input type="checkbox" checked={get("false_positive") === "true"}
                 onChange={(e) => update({ false_positive: e.target.checked ? "true" : undefined })} />
          Báo giả
        </label>
        <label className="check" title="Sự cố do kịch bản lỗi gây ra (phát hiện đúng, không phải báo giả)">
          <input type="checkbox" checked={test === "false"}
                 onChange={(e) => update({ test: e.target.checked ? undefined : "all" })} />
          Ẩn sự cố thử nghiệm
        </label>
      </div>

      <Card title="Danh sách sự cố" sub={list.data ? `${list.data.total} sự cố` : " "}
            actions={phone ? undefined : <ColumnMenu columns={columns} />}>
        {!!hidden.data && (
          <p className="hidden-note">Đang ẩn {hidden.data} sự cố thử nghiệm
            <button className="btn btn-xs" onClick={() => update({ test: "all" })}>Hiện</button></p>
        )}
        {list.error && <ErrorBox>Không tải được danh sách: {list.error.message}</ErrorBox>}
        {!list.data && !list.error && <SkeletonTable rows={6} cols={9} label="Đang tải danh sách sự cố" />}
        {result && <BulkFailures result={result} onClose={() => setResult(null)} />}
        {list.data && list.data.items.length === 0 && <Empty>Không có sự cố nào khớp bộ lọc.</Empty>}
        {list.data && list.data.items.length > 0 && (
          phone ? <IncidentCards {...listProps} /> : <IncidentTable {...listProps} columns={columns} />
        )}
        {list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={(p) => update({ page: String(p) })} />}
      </Card>
      {chosen.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Thao tác hàng loạt">
          <b>Đã chọn {chosen.length}</b>
          <button className="btn btn-sm btn-primary" disabled={busy}
                  onClick={() => void bulk({ action: "acknowledge" }, chosen).catch((e: Error) => toast.error(e.message))}>
            <Check size={14} aria-hidden="true" />Xác nhận</button>
          <button className="btn btn-sm" disabled={busy} onClick={() => setBulkAsk({ kind: "assign", list: chosen })}>
            <UserPlus size={14} aria-hidden="true" />Gán người phụ trách…</button>
          <button className="btn btn-sm" disabled={busy} onClick={() => setBulkAsk({ kind: "false_positive", list: chosen })}>
            <Flag size={14} aria-hidden="true" />Đánh dấu báo giả…</button>
          <button className="btn btn-sm" disabled={busy} onClick={() => setBulkAsk({ kind: "close", list: chosen })}>
            <CircleCheckBig size={14} aria-hidden="true" />Đóng…</button>
          <button className="btn btn-sm" disabled={busy} onClick={() => setPicked(new Set())}>
            <X size={14} aria-hidden="true" />Bỏ chọn</button>
        </div>
      )}
      {bulkAsk?.kind === "close" && (
        <TextDialog title={`Đóng ${bulkAsk.list.length} sự cố`} label="Kết luận chung" minLength={5} submitLabel="Đóng sự cố"
                    hint="Kết luận này ghi vào mọi sự cố đã chọn. Sự cố còn đang kích hoạt sẽ không đóng được (BR-01). Sự cố đã đóng không mở lại được."
                    onSubmit={(conclusion) => bulk({ action: "close", conclusion }, bulkAsk.list)} onClose={() => setBulkAsk(null)} />
      )}
      {bulkAsk?.kind === "false_positive" && (
        <TextDialog title={`Đánh dấu ${bulkAsk.list.length} sự cố là báo giả`} label="Lý do chung" minLength={5} submitLabel="Đánh dấu báo giả"
                    hint="Lý do này ghi vào mọi sự cố đã chọn. Sự cố đã là báo giả được bỏ qua và giữ lý do cũ."
                    onSubmit={(reason) => bulk({ action: "false_positive", reason }, bulkAsk.list)} onClose={() => setBulkAsk(null)} />
      )}
      {bulkAsk?.kind === "assign" && (
        <AssignDialog title={`Giao ${bulkAsk.list.length} sự cố`} hint="Sự cố đang mở sẽ được ghi luôn mốc xác nhận (BR-11)."
                      onSubmit={(u) => bulk({ action: "assign", user: u }, bulkAsk.list)} onClose={() => setBulkAsk(null)} />
      )}
      {ask?.kind === "close" && (
        <TextDialog title={`Đóng sự cố #${ask.inc.id}`} label="Kết luận" minLength={5} submitLabel="Đóng sự cố"
                    hint="Nguyên nhân, cách xử lý, có cần chỉnh ngưỡng/runbook không. Sự cố đã đóng không mở lại được."
                    onSubmit={(text) => actions.close(ask.inc, text)} onClose={() => setAsk(null)} />
      )}
      {ask?.kind === "false_positive" && (
        <TextDialog title={`Đánh dấu báo giả sự cố #${ask.inc.id}`} label="Lý do (bắt buộc)" minLength={5} submitLabel="Đánh dấu báo giả"
                    hint="Ghi rõ vì sao không có vấn đề thật. Dùng để rà soát ngưỡng."
                    onSubmit={(text) => actions.markFalsePositive(ask.inc, text)} onClose={() => setAsk(null)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ tab nhanh
type Quick = "all" | "mine" | "none" | "sla";
const QUICK: Record<Quick, { label: string; set: Record<string, string | undefined> }> = {
  all: { label: "Tất cả", set: { assignee: undefined, sla: undefined } },
  mine: { label: "Sự cố của tôi", set: { assignee: "me", sla: undefined } },
  none: { label: "Chưa có người phụ trách", set: { assignee: "none", sla: undefined } },
  sla: { label: "Cần chú ý SLA", set: { assignee: undefined, sla: "attention" } },
};

function quickTab(p: URLSearchParams): Quick | null {
  const a = p.get("assignee"), s = p.get("sla");
  if (!a && !s) return "all";
  if (a === "me" && !s) return "mine";
  if (a === "none" && !s) return "none";
  if (!a && s === "attention") return "sla";
  return null;
}

function QuickTabs({ current, counts, onPick }: { current: Quick | null; counts: (number | null)[]; onPick: (q: Quick) => void }) {
  const order: Quick[] = ["all", "mine", "none", "sla"];
  return (
    <div className="quick-tabs" role="tablist" aria-label="Lọc nhanh">
      {order.map((q, i) => (
        <button key={q} role="tab" aria-selected={current === q} className={current === q ? "active" : undefined} onClick={() => onPick(q)}>
          {QUICK[q].label}
          {i > 0 && counts[i - 1] !== null && <span className="count">({counts[i - 1]})</span>}
        </button>
      ))}
    </div>
  );
}

/** Sự cố không thực hiện được trong lần thao tác hàng loạt vừa rồi, kèm lý do của backend. */
function BulkFailures({ result, onClose }: { result: BulkResult; onClose: () => void }) {
  return (
    <div className="notice warn bulk-failures" role="alert">
      <ul>
        {result.results.filter((r) => r.outcome === "failed").map((r) => <li key={r.id}><b>#{r.id}</b>: {r.message}</li>)}
      </ul>
      <button className="btn btn-xs" onClick={onClose}>Ẩn</button>
    </div>
  );
}
