// Quản trị → Lịch bảo trì (chỉ admin; UC25, FR-P27, BR-15): mỗi lịch là một silence trong Alertmanager.
import { Ban, Plus, TriangleAlert } from "lucide-react";
import { useState } from "react";
import * as ep from "../api/endpoints";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
import { Field, FormModal } from "../components/Modal";
import { Pagination } from "../components/Pagination";
import { SkeletonTable } from "../components/Skeleton";
import { useToast } from "../components/Toast";
import { dateTime, time, until } from "../format";
import { usePolling } from "../hooks/usePolling";
import type { HostDetail, Maintenance } from "../types";

export const MAINTENANCE_LABEL: Record<Maintenance["state"], string> = {
  scheduled: "Sắp tới", active: "Đang hiệu lực", expired: "Đã hết", cancelled: "Đã hủy",
};
const STATE_CLASS: Record<Maintenance["state"], string> = {
  scheduled: "st-acknowledged", active: "st-in_progress", expired: "st-off", cancelled: "st-off",
};
const PAGE_SIZE = 25;
const PRESETS = [{ value: "30", label: "30 phút" }, { value: "60", label: "1 giờ" }, { value: "240", label: "4 giờ" },
                 { value: "custom", label: "Tùy chọn" }];

/** Silence trong Alertmanager lệch với lịch của portal (bị xóa hoặc gỡ ngoài portal). */
function silenceProblem(w: Maintenance): string | null {
  if (w.state !== "active" && w.state !== "scheduled") return null;
  if (w.silence_state === "missing") return "Silence không còn trong Alertmanager, cảnh báo không bị chặn";
  if (w.silence_state === "expired") return "Silence đã bị gỡ ngoài portal, cảnh báo không bị chặn";
  if (w.silence_state === "unknown") return "Không đọc được Alertmanager nên chưa rõ silence còn hiệu lực không";
  return null;
}

export function MaintenanceTab({ hosts }: { hosts: HostDetail[] | null }) {
  const [filter, setFilter] = useState("scheduled,active");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState<Maintenance | null>(null);
  const list = usePolling(() => ep.listMaintenance({ state: filter || undefined, page, page_size: PAGE_SIZE }), [filter, page], 15000);
  return (
    <>
      <Card title="Lịch bảo trì" sub="Trong lịch, cảnh báo thuộc phạm vi bị Alertmanager chặn nên không mở sự cố mới; sự cố đang mở giữ nguyên"
            actions={<button className="btn btn-primary btn-sm" onClick={() => setCreating(true)} disabled={!hosts}>
              <Plus size={14} aria-hidden="true" />Tạo lịch bảo trì</button>}>
        <div className="chips">
          <CustomSelect className="filter-select" aria-label="Trạng thái lịch" value={filter}
                        onChange={(v) => { setFilter(v); setPage(1); }}
                        options={[{ value: "scheduled,active", label: "Sắp tới và đang hiệu lực" },
                                  { value: "expired,cancelled", label: "Đã kết thúc" }, { value: "", label: "Tất cả" }]} />
        </div>
        {list.error && <ErrorBox>Không tải được: {list.error.message}</ErrorBox>}
        {!list.data && !list.error && <SkeletonTable rows={3} cols={6} label="Đang tải lịch bảo trì" />}
        {list.data && list.data.items.length === 0 && <Empty>Không có lịch bảo trì nào.</Empty>}
        {list.data && list.data.items.length > 0 && (
          <div className="table-pro-wrap">
            <table className="table-pro">
              <thead><tr><th>Phạm vi</th><th>Thời gian</th><th>Còn lại</th><th>Lý do</th><th>Người tạo</th><th>Trạng thái</th>
                <th className="center">Thao tác</th></tr></thead>
              <tbody>{list.data.items.map((w) => <Row key={w.id} w={w} onCancel={() => setCancelling(w)} />)}</tbody>
            </table>
          </div>
        )}
        {list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
      </Card>
      {creating && hosts && <CreateModal hosts={hosts} onClose={() => setCreating(false)} onSaved={list.refresh} />}
      {cancelling && <CancelModal w={cancelling} onClose={() => setCancelling(null)} onSaved={list.refresh} />}
    </>
  );
}

function Scope({ w }: { w: Maintenance }) {
  return <><span className="chip-mono">{w.host}</span>{" "}
    {w.service ? <span className="chip-mono">{w.service}</span> : <span className="muted">cả máy</span>}</>;
}

function Row({ w, onCancel }: { w: Maintenance; onCancel: () => void }) {
  const live = w.state === "active" || w.state === "scheduled";
  const problem = silenceProblem(w);
  return (
    <tr>
      <td className="nowrap"><Scope w={w} /></td>
      <td className="nowrap" title={`${dateTime(w.starts_at)} – ${dateTime(w.ends_at)}`}>{time(w.starts_at)} – {time(w.ends_at)}</td>
      <td className="nowrap">{w.state === "active" ? until(w.ends_at)
        : w.state === "scheduled" ? <span className="muted">bắt đầu sau {until(w.starts_at)}</span> : <span className="muted">—</span>}</td>
      <td className="wrap">{w.reason}</td>
      <td>{w.created_by}</td>
      <td>
        <span className={`badge-sm ${STATE_CLASS[w.state]}`}
              title={w.cancelled_at ? `${w.cancelled_by ?? "—"} hủy lúc ${dateTime(w.cancelled_at)}` : undefined}>{MAINTENANCE_LABEL[w.state]}</span>
        {problem && <small className="silence-warn"><TriangleAlert size={12} aria-hidden="true" />{problem}</small>}
      </td>
      <td><div className="row-actions center">
        {live ? <button className="btn btn-sm btn-danger" onClick={onCancel} aria-label={`Hủy lịch bảo trì ${w.host}${w.service ? ` ${w.service}` : ""}`}>
          <Ban size={14} aria-hidden="true" />Hủy lịch</button> : <span className="muted">—</span>}
      </div></td>
    </tr>
  );
}

function CreateModal({ hosts, onClose, onSaved }: { hosts: HostDetail[]; onClose: () => void; onSaved: () => void }) {
  const [hostId, setHostId] = useState(String(hosts[0]?.id ?? ""));
  const [serviceId, setServiceId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [preset, setPreset] = useState("60");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const toast = useToast();
  const host = hosts.find((h) => String(h.id) === hostId);
  return (
    <FormModal title="Tạo lịch bảo trì" submitLabel="Tạo lịch" onClose={onClose}
               onSubmit={async () => {
                 const w = await ep.createMaintenance({
                   host_id: Number(hostId), service_id: serviceId ? Number(serviceId) : null, reason: reason.trim(),
                   starts_at: startsAt ? new Date(startsAt).toISOString() : null,
                   ...(preset === "custom" ? { ends_at: new Date(endsAt).toISOString() } : { duration_minutes: Number(preset) }),
                 });
                 toast.success(`Đã tạo lịch bảo trì ${w.host}${w.service ? ` / ${w.service}` : ""}`);
                 onSaved();
               }}>
      <Field id="mt-host" label="Máy">
        <CustomSelect id="mt-host" className="range-select" aria-label="Máy" value={hostId}
                      onChange={(v) => { setHostId(v); setServiceId(""); }}
                      options={hosts.map((h) => ({ value: h.id, label: h.name }))} />
      </Field>
      <Field id="mt-service" label="Dịch vụ">
        <CustomSelect id="mt-service" className="range-select" aria-label="Dịch vụ" value={serviceId} onChange={setServiceId}
                      options={[{ value: "", label: "Cả máy" }, ...(host?.services ?? []).map((s) => ({ value: s.id, label: s.name }))]} />
      </Field>
      <Field id="mt-start" label="Bắt đầu" hint="Để trống = ngay bây giờ">
        <input id="mt-start" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
      </Field>
      <div className="field">
        <span className="field-label" id="mt-duration">Thời hạn</span>
        <div className="chips" role="radiogroup" aria-labelledby="mt-duration">
          {PRESETS.map((p) => (
            <button key={p.value} type="button" role="radio" aria-checked={preset === p.value}
                    className={`chip-btn${preset === p.value ? " is-active" : ""}`} onClick={() => setPreset(p.value)}>{p.label}</button>
          ))}
        </div>
      </div>
      {preset === "custom" && (
        <Field id="mt-end" label="Kết thúc" hint="Từ 5 phút tới 7 ngày sau lúc bắt đầu">
          <input id="mt-end" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required />
        </Field>
      )}
      <Field id="mt-reason" label="Lý do" hint="Ít nhất 5 ký tự; ghi vào nhật ký và vào Alertmanager">
        <textarea id="mt-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={5} maxLength={500} />
      </Field>
    </FormModal>
  );
}

function CancelModal({ w, onClose, onSaved }: { w: Maintenance; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  return (
    <FormModal title="Hủy lịch bảo trì?" submitLabel="Hủy lịch bảo trì" onClose={onClose}
               onSubmit={async () => {
                 await ep.cancelMaintenance(w.id);
                 toast.success(`Đã hủy lịch bảo trì ${w.host}`);
                 onSaved();
               }}>
      <p><Scope w={w} /> – {w.reason}</p>
      <p className="notice info">Cảnh báo còn đang kích hoạt sẽ được gửi lại ngay và có thể mở sự cố mới.</p>
    </FormModal>
  );
}
