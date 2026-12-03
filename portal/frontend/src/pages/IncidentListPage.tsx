// Danh sách sự cố (UC05, FR-P09): bộ lọc trên URL, một thẻ bảng rộng, phân trang (giao-dien.md mục 5).
import { RotateCcw } from "lucide-react";
import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { IncidentStatusBadge, SeverityBadge, TestBadge } from "../components/Badges";
import { Card, Empty, ErrorBox } from "../components/Card";
import { IncidentTimelineCard } from "../components/charts";
import { SkeletonTable } from "../components/Skeleton";
import { Pagination } from "../components/Pagination";
import { CustomSelect } from "../components/CustomSelect";
import { ago, duration, time } from "../format";
import { usePolling } from "../hooks/usePolling";
import { useTitle } from "../hooks/useTitle";

const PAGE_SIZE = 25;
const STATUS_OPTIONS = [
  { value: "open,acknowledged", label: "Chưa đóng" },
  { value: "open", label: "Mở" },
  { value: "acknowledged", label: "Đã xác nhận" },
  { value: "closed", label: "Đã đóng" },
  { value: "all", label: "Tất cả" },
];

export function IncidentListPage() {
  useTitle("Sự cố");
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const get = (k: string) => params.get(k) ?? undefined;
  const status = get("status") ?? "open,acknowledged";
  const page = Number(get("page") ?? 1);
  const query = useMemo<ep.IncidentQuery>(() => ({
    status: status === "all" ? undefined : status, severity: get("severity"), host: get("host"), alertname: get("alertname"),
    firing: get("firing"), false_positive: get("false_positive"), test: get("test"), sort: get("sort") ?? "-opened_at", page, page_size: PAGE_SIZE,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [params.toString()]);

  const list = usePolling(() => ep.listIncidents(query), [JSON.stringify(query)]);
  const hosts = usePolling(() => ep.listHosts(), [], 300000);
  const runbooks = usePolling(() => ep.listRunbooks(), [], 300000);

  const update = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    if (!("page" in next)) p.delete("page"); // đổi bộ lọc thì về trang 1
    setParams(p, { replace: true });
  };
  const open = (id: number) => navigate(`/su-co/${id}`);
  const hasCustomFilters = status !== "open,acknowledged" || Boolean(
    get("severity") || get("host") || get("alertname") || get("firing") || get("false_positive") || get("test"),
  );
  const resetFilters = () => setParams(new URLSearchParams(), { replace: true });

  const responseStats = useMemo(() => {
    const items = list.data?.items ?? [];
    const ackDiffs = items
      .filter((i) => i.acknowledged_at)
      .map((i) => (new Date(i.acknowledged_at!).getTime() - new Date(i.opened_at).getTime()) / 1000)
      .filter((s) => s >= 0);
    const closeDiffs = items
      .filter((i) => i.closed_at)
      .map((i) => (new Date(i.closed_at!).getTime() - new Date(i.opened_at).getTime()) / 1000)
      .filter((s) => s >= 0);
    return {
      mtta: ackDiffs.length ? ackDiffs.reduce((a, b) => a + b, 0) / ackDiffs.length : null,
      mttr: closeDiffs.length ? closeDiffs.reduce((a, b) => a + b, 0) / closeDiffs.length : null,
    };
  }, [list.data]);

  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><strong>Sự cố</strong></div>
        <div className="spacer" />
        <CustomSelect
          className="range-select"
          aria-label="Sắp xếp"
          value={get("sort") ?? "-opened_at"}
          onChange={(val) => update({ sort: val })}
          options={[
            { value: "-opened_at", label: "Mới nhất trước" },
            { value: "opened_at", label: "Cũ nhất trước" },
            { value: "severity", label: "Mức độ cao trước" },
          ]}
        />
      </div>
      <div className="chips" aria-label="Bộ lọc">
        <CustomSelect
          className="filter-select"
          aria-label="Trạng thái xử lý"
          value={status}
          onChange={(val) => update({ status: val })}
          options={STATUS_OPTIONS}
        />
        <CustomSelect
          className="filter-select"
          aria-label="Mức độ"
          value={get("severity") ?? ""}
          onChange={(val) => update({ severity: val })}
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
          onChange={(val) => update({ host: val })}
          options={[
            { value: "", label: "Mọi máy" },
            ...(hosts.data ?? []).map((h) => ({ value: h.name, label: h.name })),
          ]}
        />
        <CustomSelect
          className="filter-select"
          aria-label="Cảnh báo"
          value={get("alertname") ?? ""}
          onChange={(val) => update({ alertname: val })}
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
        {hasCustomFilters && (
          <button type="button" className="btn btn-sm" onClick={resetFilters}>
            <RotateCcw size={13} strokeWidth={1.5} aria-hidden="true" />
            Đặt lại bộ lọc
          </button>
        )}
      </div>

      {list.data && list.data.total > 0 && (
        <div className="incidents-kpis" aria-label="Tóm tắt sự cố">
          <div className="kpi">
            <div className="label">Tổng kết quả khớp lọc</div>
            <div className="val">{list.data.total}</div>
          </div>
          <div className="kpi">
            <div className="label">Đang firing (trang này)</div>
            <div className="val" style={{ color: list.data.items.some((i) => i.firing) ? "var(--sev-critical)" : undefined }}>
              {list.data.items.filter((i) => i.firing).length}
            </div>
          </div>
          <div className="kpi">
            <div className="label">Nghiêm trọng (trang này)</div>
            <div className="val" style={{ color: list.data.items.some((i) => i.severity === "critical") ? "var(--sev-critical)" : undefined }}>
              {list.data.items.filter((i) => i.severity === "critical").length}
            </div>
          </div>
          <div className="kpi" title="Mean Time To Acknowledge: thời gian trung bình từ lúc mở tới lúc xác nhận">
            <div className="label">MTTA · Phản hồi TB</div>
            <div className="val">{responseStats.mtta !== null ? duration(responseStats.mtta) : "—"}</div>
          </div>
          <div className="kpi" title="Mean Time To Resolve: thời gian trung bình từ lúc mở tới lúc đóng sự cố">
            <div className="label">MTTR · Xử lý TB</div>
            <div className="val">{responseStats.mttr !== null ? duration(responseStats.mttr) : "—"}</div>
          </div>
        </div>
      )}

      {list.data && list.data.items.length >= 2 && (
        <Card title="Phân bố sự cố theo thời gian" sub="Nhóm theo khung giờ hoặc ngày của các sự cố trên trang hiện tại">
          <IncidentTimelineCard items={list.data.items} />
        </Card>
      )}

      <Card title="Danh sách sự cố" sub={list.data ? `${list.data.total} sự cố` : " "}>
        {list.error && <ErrorBox>Không tải được danh sách: {list.error.message}</ErrorBox>}
        {!list.data && !list.error && <SkeletonTable rows={6} cols={7} label="Đang tải danh sách sự cố" />}
        {list.data && list.data.items.length === 0 && <Empty>Không có sự cố nào khớp bộ lọc.</Empty>}
        {list.data && list.data.items.length > 0 && (
          <table className="table">
            <thead>
              <tr><th>Mức độ</th><th>Cảnh báo</th><th>Máy / instance</th><th>Trạng thái</th><th className="num">Số đợt</th>
                  <th>Tóm tắt</th><th>Mở lúc</th></tr>
            </thead>
            <tbody>
              {list.data.items.map((i) => (
                <tr key={i.id} className="link" tabIndex={0} onClick={() => open(i.id)} onKeyDown={(e) => e.key === "Enter" && open(i.id)}>
                  <td><SeverityBadge severity={i.severity} /></td>
                  <td><b>{i.alertname}</b>{i.is_false_positive && <span className="badge-sm st-firing" style={{ marginLeft: 6 }}>báo giả</span>}
                    <TestBadge runId={i.fault_run_id} inline /></td>
                  <td>{i.host ?? "—"}<div className="muted">{i.instance}</div></td>
                  <td><IncidentStatusBadge status={i.status} firing={i.firing} /></td>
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
