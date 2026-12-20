// Trang runbook (UC10): danh sách bên trái, nội dung Markdown bên phải. Chọn runbook nằm trên URL (?alert=NginxDown).
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { Card, Empty, ErrorBox } from "../components/Card";
import { SkeletonText } from "../components/Skeleton";
import { groupOf, RunbookGroups, type GroupKey } from "../components/RunbookGroups";
import { RunbookSearch } from "../components/RunbookSearch";
import { RunbookView } from "../components/RunbookView";
import { usePolling } from "../hooks/usePolling";
import { useTitle } from "../hooks/useTitle";

export function RunbookPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const list = usePolling(() => ep.listRunbooks(), [], 300000);
  const selected = params.get("alert") ?? list.data?.[0]?.alertname;
  useTitle(selected ? `Runbook ${selected}` : "Runbook");
  const runbook = usePolling(() => (selected ? ep.getRunbook(selected) : Promise.resolve(null)), [selected], 300000);

  const [collapsed, setCollapsed] = useState<ReadonlySet<GroupKey>>(new Set());
  const expand = (key: GroupKey) => setCollapsed((c) => new Set([...c].filter((k) => k !== key)));
  const toggle = (key: GroupKey) => setCollapsed((c) => (c.has(key) ? new Set([...c].filter((k) => k !== key)) : new Set([...c, key])));
  // Đổi cảnh báo đang chọn (bấm, tìm kiếm, mở link, nút Back) thì mở nhóm chứa nó
  const current = list.data?.find((r) => r.alertname === selected);
  const currentGroup = current ? groupOf(current.severity) : undefined;
  useEffect(() => {
    if (currentGroup) expand(currentGroup);
  }, [selected, currentGroup]);

  return (
    <div className="page">
      <div className="runbook-head">
        <h1>Runbook</h1>
        <RunbookSearch runbooks={list.data} onSelect={(r) => {
          expand(groupOf(r.severity));
          navigate(`/runbook?alert=${r.alertname}`);
        }} />
      </div>
      <div className="runbook-layout">
        <Card title="Loại cảnh báo" sub={list.data ? `${list.data.length} runbook` : " "}>
          {list.error && <ErrorBox>{list.error.message}</ErrorBox>}
          {!list.data && !list.error && <SkeletonText lines={8} label="Đang tải danh sách runbook" />}
          {list.data && <RunbookGroups runbooks={list.data} selected={selected} collapsed={collapsed} onToggle={toggle} />}
        </Card>
        <Card title={runbook.data?.title ?? "Runbook"}>
          {runbook.error && <ErrorBox>{runbook.error.message}</ErrorBox>}
          {!runbook.data && !runbook.error && (selected || !list.data
            ? <SkeletonText lines={10} label="Đang tải runbook" /> : <Empty>Chưa có runbook nào.</Empty>)}
          {runbook.data && <RunbookView runbook={runbook.data} />}
        </Card>
      </div>
    </div>
  );
}
