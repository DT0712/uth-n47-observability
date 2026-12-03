// Trang runbook (UC10): danh sách bên trái (tìm kiếm + lọc mức độ + đếm sự cố mở), nội dung Markdown bên phải.
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { SeverityBadge } from "../components/Badges";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
import { SkeletonText } from "../components/Skeleton";
import { RunbookView } from "../components/RunbookView";
import { usePolling } from "../hooks/usePolling";
import { useTitle } from "../hooks/useTitle";

export function RunbookPage() {
  const [params] = useSearchParams();
  const [query, setQuery] = useState("");
  const [sev, setSev] = useState("");
  const list = usePolling(() => ep.listRunbooks(), [], 300000);
  const openInc = usePolling(() => ep.getIncidents({ status: "open,acknowledged", page_size: 200 }), [], 30000);

  const openCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of openInc.data?.items ?? []) {
      map.set(i.alertname, (map.get(i.alertname) ?? 0) + 1);
    }
    return map;
  }, [openInc.data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list.data ?? []).filter((r) => {
      if (sev && r.severity !== sev) return false;
      if (!q) return true;
      return r.alertname.toLowerCase().includes(q) || r.title.toLowerCase().includes(q);
    });
  }, [list.data, query, sev]);

  const selected = params.get("alert") ?? list.data?.[0]?.alertname;
  useTitle(selected ? `Runbook ${selected}` : "Runbook");
  const runbook = usePolling(() => (selected ? ep.getRunbook(selected) : Promise.resolve(null)), [selected], 300000);
  const selectedOpenCount = selected ? (openCounts.get(selected) ?? 0) : 0;

  return (
    <div className="page">
      <div className="toolbar"><div className="breadcrumb">Runbook{selected ? " › " : ""}<strong>{selected ?? ""}</strong></div></div>
      <div className="runbook-layout">
        <Card title="Loại cảnh báo" sub={list.data ? `${filtered.length}/${list.data.length} runbook` : " "}>
          <div className="runbook-filters">
            <input
              type="search"
              className="runbook-search"
              placeholder="Tìm cảnh báo hoặc tiêu đề…"
              aria-label="Tìm runbook"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <CustomSelect
              className="filter-select"
              aria-label="Lọc mức độ runbook"
              value={sev}
              onChange={setSev}
              options={[
                { value: "", label: "Mọi mức độ" },
                { value: "critical", label: "Nghiêm trọng" },
                { value: "warning", label: "Cao" },
              ]}
            />
          </div>
          {list.error && <ErrorBox>{list.error.message}</ErrorBox>}
          {!list.data && !list.error && <SkeletonText lines={8} label="Đang tải danh sách runbook" />}
          {list.data && filtered.length === 0 && <Empty>Không có runbook khớp tìm kiếm.</Empty>}
          <ul className="runbook-list">
            {filtered.map((r) => {
              const cnt = openCounts.get(r.alertname) ?? 0;
              return (
                <li key={r.alertname}>
                  <Link to={`/runbook?alert=${r.alertname}`} className={r.alertname === selected ? "active" : undefined}>
                    {r.severity && <SeverityBadge severity={r.severity} />}
                    <span>{r.alertname}</span>
                    {cnt > 0 && <span className="badge-sm st-open" style={{ marginLeft: "auto" }}>{cnt} mở</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card
          title={runbook.data?.title ?? "Runbook"}
          actions={selected ? (
            <div className="actions">
              {selectedOpenCount > 0 && <span className="badge-sm st-open">{selectedOpenCount} sự cố đang mở</span>}
              <Link className="btn btn-sm" to={`/su-co?status=all&alertname=${encodeURIComponent(selected)}`}>
                Xem sự cố liên quan
              </Link>
            </div>
          ) : undefined}
        >
          {runbook.error && <ErrorBox>{runbook.error.message}</ErrorBox>}
          {!runbook.data && !runbook.error && (selected || !list.data
            ? <SkeletonText lines={10} label="Đang tải runbook" /> : <Empty>Chưa có runbook nào.</Empty>)}
          {runbook.data && <RunbookView runbook={runbook.data} />}
        </Card>
      </div>
    </div>
  );
}
