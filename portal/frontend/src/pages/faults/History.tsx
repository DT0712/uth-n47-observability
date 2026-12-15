// Lịch sử lần chạy: bộ lọc trên URL, xuất CSV/Markdown theo đúng bộ lọc, chọn hai lần chạy để so sánh.
import { Download, GitCompare } from "lucide-react";
import { memo, useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { Ago } from "../../components/Ago";
import { Card, Empty, ErrorBox } from "../../components/Card";
import { Pagination } from "../../components/Pagination";
import { SkeletonTable } from "../../components/Skeleton";
import { Help } from "../../components/Term";
import { useToast } from "../../components/Toast";
import { dateTime, runCaseName } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import type { FaultRun } from "../../types";
import { ACTIVE, FilterBar, RunStatus, sec, toQuery, useRunFilters } from "./common";

const PAGE_SIZE = 20;

export const HistoryCard = memo(function HistoryCard({ isAdmin }: { isAdmin: boolean }) {
  const { filters, update, clear, page } = useRunFilters();
  const query = toQuery(filters);
  const runs = usePolling(() => ep.listRuns({ ...query, page, page_size: PAGE_SIZE }), [JSON.stringify(query), page], 3000);
  const [picked, setPicked] = useState<number[]>([]);
  const [extended, setExtended] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  async function report(format: "csv" | "md") {
    try {
      await ep.downloadReport(format, query, format === "csv" && extended);
      toast.success(`Đã xuất báo cáo ${format === "csv" ? "CSV" : "Markdown"} theo bộ lọc`);
    } catch (e) {
      toast.error(`Không tải được báo cáo: ${e instanceof Error ? e.message : "lỗi không xác định"}`);
    }
  }
  const toggle = useCallback((id: number) => setPicked((x) => (x.includes(id) ? x.filter((i) => i !== id) : [...x, id].slice(0, 2))), []);

  return (
    <Card title="Lịch sử lần chạy" sub={runs.data ? `${runs.data.total} lần khớp bộ lọc` : " "}>
      <FilterBar filters={filters} update={update} clear={clear} />
      <div className="actions history-actions">
        <button className="btn" disabled={picked.length !== 2} title="Đánh dấu hai lần chạy đã kết thúc trong bảng"
                onClick={() => navigate(`/kich-ban-loi/so-sanh?a=${picked[0]}&b=${picked[1]}`)}>
          <GitCompare size={15} aria-hidden="true" />So sánh ({picked.length}/2)</button>
        {isAdmin && <button className="btn" onClick={() => void report("csv")}><Download size={15} aria-hidden="true" />Xuất CSV</button>}
        {isAdmin && <button className="btn" onClick={() => void report("md")}><Download size={15} aria-hidden="true" />Xuất Markdown</button>}
        {isAdmin && (
          <label className="check" title="Mặc định CSV giữ 21 cột. Đối chiếu với tools/detection_time.py: lọc Chế độ = Đo, ghép theo case + injected_at">
            <input type="checkbox" checked={extended} onChange={(e) => setExtended(e.target.checked)} /> CSV thêm cột lý do hủy, chế độ, trạng thái
          </label>
        )}
      </div>
      {runs.error && <ErrorBox>Không tải được lịch sử: {runs.error.message}</ErrorBox>}
      {!runs.data && !runs.error && <SkeletonTable rows={5} cols={6} label="Đang tải lịch sử lần chạy" />}
      {runs.data && runs.data.items.length === 0 && (
        <Empty>{Object.keys(filters).length ? "Không có lần chạy nào khớp bộ lọc." : "Chưa có lần chạy nào."}</Empty>
      )}
      {runs.data && runs.data.items.length > 0 && <RunTable runs={runs.data.items} picked={picked} onPick={toggle} />}
      {runs.data && <Pagination page={page} pageSize={PAGE_SIZE} total={runs.data.total} onPage={(p) => update({ page: p > 1 ? String(p) : undefined })} />}
    </Card>
  );
});

const RunTable = memo(function RunTable({ runs, picked, onPick }: { runs: FaultRun[]; picked: number[]; onPick: (id: number) => void }) {
  const navigate = useNavigate();
  return (
    <div className="table-scroll">
    <table className="table history-table" aria-label="Lịch sử lần chạy">
      <thead><tr><th><span className="sr-only">So sánh</span></th><th>#</th><th>Trường hợp</th><th>Trạng thái</th><th className="num">Phát hiện <Help term="detection" /></th><th>Lúc</th></tr></thead>
      <tbody>
        {runs.map((r) => (
          <tr key={r.id} className="link" tabIndex={0} onClick={() => navigate(`/kich-ban-loi/${r.id}`)}
              onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && navigate(`/kich-ban-loi/${r.id}`)}>
            <td onClick={(e) => e.stopPropagation()}>
              <input type="checkbox" aria-label={`Chọn #${r.id} để so sánh`} checked={picked.includes(r.id)} onChange={() => onPick(r.id)}
                     disabled={ACTIVE.has(r.status) || (picked.length === 2 && !picked.includes(r.id))} />
            </td>
            <td>{r.id}</td>
            <td><b>{runCaseName(r)}</b><div className="muted">{r.root_alert}</div></td>
            <td><RunStatus r={r} /></td>
            <td className="num">{r.mode === "explore" ? <span className="muted" title="Lần chạy khám phá không tính vào thống kê thời gian phát hiện">Khám phá</span>
              : r.status === "completed" ? (r.root_detection_s === null ? "Không phát hiện" : sec(r.root_detection_s)) : "—"}</td>
            <td className="muted nowrap" title={dateTime(r.requested_at)}><Ago at={r.requested_at} /></td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
});
