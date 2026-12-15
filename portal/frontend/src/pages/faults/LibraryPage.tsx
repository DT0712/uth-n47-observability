// Thư viện mẫu kịch bản (GĐ2 nâng cấp): lưới thẻ mẫu, lọc theo thẻ/máy; admin chạy, nhân bản, sửa, xóa.
// Mẫu dựng sẵn chỉ nhân bản được (không sửa/xóa). Mọi bước là tổ hợp của 6 lỗi cơ bản, kiểm ở backend.
import { Copy, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { useAuth } from "../../auth/AuthContext";
import { Empty } from "../../components/Card";
import { CustomSelect } from "../../components/CustomSelect";
import { SkeletonTable } from "../../components/Skeleton";
import { LoadFailed } from "../../components/StatusPanel";
import { mmss, StepTimeline } from "../../components/StepTimeline";
import { Help } from "../../components/Term";
import { useToast } from "../../components/Toast";
import { MODE_HINT, MODE_LABEL, stepLabel } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import { useTitle } from "../../hooks/useTitle";
import type { FaultTemplate } from "../../types";
import { EmergencyStopButton } from "./Safety";
import { RunTemplateDialog } from "./RunTemplateDialog";

const ALL = "";

export function LibraryPage() {
  useTitle("Thư viện kịch bản");
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const templates = usePolling(() => ep.listTemplates(), [], 60000);
  const scenarios = usePolling(() => ep.getScenarios(), [], 300000);
  const [tag, setTag] = useState(ALL);
  const [host, setHost] = useState(ALL);
  const [running, setRunning] = useState<FaultTemplate | null>(null);
  const navigate = useNavigate();
  const toast = useToast();

  const all = templates.data ?? [];
  const tags = useMemo(() => [...new Set(all.flatMap((t) => t.tags))].sort(), [all]);
  const shown = all.filter((t) => (tag === ALL || t.tags.includes(tag))
    && (host === ALL || t.steps.some((s) => s.host === host)));

  async function remove(t: FaultTemplate) {
    if (!window.confirm(`Xóa mẫu "${t.name}"? Các lần chạy đã dùng mẫu này vẫn giữ bản chụp của mẫu.`)) return;
    try {
      await ep.deleteTemplate(t.id);
      toast.success(`Đã xóa mẫu "${t.name}"`);
      templates.refresh();
    } catch (e) {
      toast.error(`Không xóa được: ${e instanceof Error ? e.message : "lỗi không xác định"}`);
    }
  }

  if (templates.error && !templates.data) {
    return <div className="page"><LoadFailed error={templates.error} what="thư viện kịch bản" back="/kich-ban-loi" backLabel="Về Kịch bản lỗi" /></div>;
  }
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb"><Link to="/kich-ban-loi">Kịch bản lỗi</Link> › <strong>Thư viện</strong></div>
        <div className="spacer" />
        <CustomSelect aria-label="Lọc theo thẻ" value={tag} onChange={setTag}
                      options={[{ value: ALL, label: "Mọi thẻ" }, ...tags.map((t) => ({ value: t, label: `#${t}` }))]} />
        <CustomSelect aria-label="Lọc theo máy" value={host} onChange={setHost}
                      options={[{ value: ALL, label: "Mọi máy" }, { value: "web", label: "web" }, { value: "db", label: "db" }]} />
        {isAdmin && <Link className="btn btn-primary" to="/kich-ban-loi/thu-vien/moi"><Plus size={15} aria-hidden="true" />Tạo kịch bản</Link>}
        {isAdmin && <EmergencyStopButton />}
      </div>
      {!templates.data ? <section className="card"><SkeletonTable rows={4} cols={3} label="Đang tải thư viện" /></section>
        : shown.length === 0 ? <section className="card"><Empty>{all.length ? "Không có mẫu nào khớp bộ lọc." : "Chưa có mẫu nào."}</Empty></section>
        : (
          <div className="tpl-grid">
            {shown.map((t) => (
              <TemplateCard key={t.id} t={t} isAdmin={isAdmin} onRun={() => setRunning(t)}
                            onClone={() => navigate(`/kich-ban-loi/thu-vien/moi?tu=${t.id}`)}
                            onEdit={() => navigate(`/kich-ban-loi/thu-vien/${t.id}/sua`)} onDelete={() => void remove(t)} />
            ))}
          </div>
        )}
      {running && <RunTemplateDialog template={running} simulated={scenarios.data?.[0]?.simulated} onClose={() => setRunning(null)} />}
    </div>
  );
}

function TemplateCard({ t, isAdmin, onRun, onClone, onEdit, onDelete }: {
  t: FaultTemplate; isAdmin: boolean; onRun: () => void; onClone: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const pv = t.preview;
  const mode = pv?.mode_hint;
  return (
    <section className="card tpl-card" aria-label={`Mẫu ${t.name}`}>
      <div className="tpl-head">
        <h2>{t.name}</h2>
        {mode && <><span className={`badge-sm mode-${mode}`} title={MODE_HINT[mode]}>{MODE_LABEL[mode]}</span><Help term="mode" /></>}
      </div>
      <div className="chips tpl-chips">
        {t.is_builtin && <span className="chip">Dựng sẵn</span>}
        {t.tags.map((x) => <span key={x} className="chip chip-mono">#{x}</span>)}
      </div>
      {t.description && <p className="muted tpl-desc">{t.description}</p>}
      {pv ? (
        <>
          <StepTimeline steps={pv.steps} total={pv.total_s} compact label={`Dòng thời gian mẫu ${t.name}`} />
          <ol className="tpl-steps">
            {pv.steps.map((s) => (
              <li key={s.idx}>{stepLabel(s)} <span className="muted">· {s.start_after_s}–{s.end_s} s · chờ {s.root_alert}</span></li>
            ))}
          </ol>
        </>
      ) : <p className="form-error">Mẫu không còn hợp lệ: sửa lại các bước.</p>}
      <div className="tpl-foot">
        <span className="muted">{pv ? `${pv.hosts.join(", ")} · ${mmss(pv.total_s)}` : "—"} · phiên bản {t.version}</span>
        {isAdmin && (
          <div className="actions">
            {!t.is_builtin && <button className="icon-btn" onClick={onDelete} aria-label={`Xóa mẫu ${t.name}`} title="Xóa"><Trash2 size={15} aria-hidden="true" /></button>}
            {!t.is_builtin && <button className="icon-btn" onClick={onEdit} aria-label={`Sửa mẫu ${t.name}`} title="Sửa"><Pencil size={15} aria-hidden="true" /></button>}
            <button className="icon-btn" onClick={onClone} aria-label={`Nhân bản mẫu ${t.name}`} title="Nhân bản"><Copy size={15} aria-hidden="true" /></button>
            <button className="btn btn-primary btn-sm" onClick={onRun} disabled={!pv}><Play size={14} aria-hidden="true" />Chạy</button>
          </div>
        )}
      </div>
    </section>
  );
}
