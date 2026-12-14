// Danh sách sự cố (UC05, FR-P09, FR-P19–P21): bộ lọc trên URL, tab nhanh (của tôi, chưa có người, cần chú ý SLA),
// một thẻ bảng rộng có cột người phụ trách và hạn SLA, phân trang (giao-dien.md mục 5, 5b).
import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { useFlashClass } from "../display";
import { IncidentStatusBadge, SeverityBadge, TestBadge } from "../components/Badges";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
import { Assignee, DueCell, useNow } from "../components/Sla";
import { SkeletonTable } from "../components/Skeleton";
import { Pagination } from "../components/Pagination";
import { ago, NOT_CLOSED, time } from "../format";
import { usePolling } from "../hooks/usePolling";
import { useTitle } from "../hooks/useTitle";

const PAGE_SIZE = 25;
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
  const query = useMemo<ep.IncidentQuery>(() => ({
    status: status === "all" ? undefined : status, severity: get("severity"), host: get("host"), alertname: get("alertname"),
    firing: get("firing"), false_positive: get("false_positive"), test: get("test"), assignee: get("assignee"), sla: get("sla"),
    sort: get("sort") ?? "-opened_at", page, page_size: PAGE_SIZE,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [params.toString()]);

  const list = usePolling(() => ep.listIncidents(query), [JSON.stringify(query)]);
  const hosts = usePolling(() => ep.listHosts(), [], 300000);
  const runbooks = usePolling(() => ep.listRunbooks(), [], 300000);
  // Số đếm trên tab nhanh: sự cố chưa đóng của tôi / chưa có người / cần chú ý SLA
  const counts = usePolling(() => Promise.all(["assignee=me", "assignee=none", "sla=attention"].map((q) => {
    const [k, v] = q.split("=");
    return ep.listIncidents({ status: NOT_CLOSED, [k]: v, page_size: 1 }).then((r) => r.total);
  })), [], 30000);
  const { user } = useAuth();
  const now = useNow();

  const update = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    if (!("page" in next)) p.delete("page"); // đổi bộ lọc thì về trang 1
    setParams(p, { replace: true });
  };
  const open = (id: number) => navigate(`/su-co/${id}`);
  const flash = useFlashClass();

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><strong>Sự cố</strong></div>
        <div className="spacer" />
        <CustomSelect
          className="range-select"
          aria-label="Sắp xếp"
          value={get("sort") ?? "-opened_at"}
          onChange={(v) => update({ sort: v })}
          options={[
            { value: "-opened_at", label: "Mới nhất trước" },
            { value: "opened_at", label: "Cũ nhất trước" },
            { value: "severity", label: "Mức độ cao trước" },
            { value: "due", label: "Sắp hết hạn trước" },
          ]}
        />
      </div>
      <QuickTabs current={quickTab(params)} counts={counts.data}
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
          Đang firing
        </label>
        <label className="check">
          <input type="checkbox" checked={get("false_positive") === "true"}
                 onChange={(e) => update({ false_positive: e.target.checked ? "true" : undefined })} />
          Báo giả
        </label>
        <label className="check" title="Sự cố do kịch bản lỗi gây ra (phát hiện đúng, không phải báo giả)">
          <input type="checkbox" checked={get("test") === "false"}
                 onChange={(e) => update({ test: e.target.checked ? "false" : undefined })} />
          Ẩn sự cố thử nghiệm
        </label>
      </div>

      <Card title="Danh sách sự cố" sub={list.data ? `${list.data.total} sự cố` : " "}>
        {list.error && <ErrorBox>Không tải được danh sách: {list.error.message}</ErrorBox>}
        {!list.data && !list.error && <SkeletonTable rows={6} cols={8} label="Đang tải danh sách sự cố" />}
        {list.data && list.data.items.length === 0 && <Empty>Không có sự cố nào khớp bộ lọc.</Empty>}
        {list.data && list.data.items.length > 0 && (
          <table className="table">
            <thead>
              <tr><th>Mức độ</th><th>Cảnh báo</th><th>Máy / instance</th><th>Trạng thái</th><th>Người phụ trách</th>
                  <th>Hạn</th><th className="num">Số đợt</th><th>Tóm tắt</th><th>Mở lúc</th></tr>
            </thead>
            <tbody>
              {list.data.items.map((i) => (
                <tr key={i.id} className={`link${flash(i.id)}`} tabIndex={0} onClick={() => open(i.id)} onKeyDown={(e) => e.key === "Enter" && open(i.id)}>
                  <td><SeverityBadge severity={i.severity} /></td>
                  <td><b>{i.alertname}</b>{i.is_false_positive && <span className="badge-sm st-firing" style={{ marginLeft: 6 }}>báo giả</span>}
                    <TestBadge runId={i.fault_run_id} inline /></td>
                  <td>{i.host ?? "—"}<div className="muted">{i.instance}</div></td>
                  <td><IncidentStatusBadge status={i.status} firing={i.firing} /></td>
                  <td><Assignee user={i.assignee} me={user?.id} /></td>
                  <td><DueCell inc={i} now={now} /></td>
                  <td className="num">{i.episode_count}</td>
                  <td className="muted">{i.summary ?? "—"}</td>
                  <td className="nowrap" title={time(i.opened_at)}>{ago(i.opened_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={(p) => update({ page: String(p) })} />}
      </Card>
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

function QuickTabs({ current, counts, onPick }: { current: Quick | null; counts: number[] | null; onPick: (q: Quick) => void }) {
  const order: Quick[] = ["all", "mine", "none", "sla"];
  return (
    <div className="quick-tabs" role="tablist" aria-label="Lọc nhanh">
      {order.map((q, i) => (
        <button key={q} role="tab" aria-selected={current === q} className={current === q ? "active" : undefined} onClick={() => onPick(q)}>
          {QUICK[q].label}
          {i > 0 && counts && <span className="count">({counts[i - 1]})</span>}
        </button>
      ))}
    </div>
  );
}
