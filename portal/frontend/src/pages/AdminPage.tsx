// Quản trị (chỉ admin; UC13, UC14, UC21, FR-P07, FR-P16, FR-P17, FR-P21): tab Máy & dịch vụ, Người dùng, SLA, Lịch bảo trì, Nhật ký.
// Tab nằm trên URL (?tab=nguoi-dung). Quy tắc (tự khóa, admin cuối, trùng tên…) do backend kiểm; giao diện hiện nguyên lỗi.
import {
  Activity, Boxes, Check, Copy, Hourglass, KeyRound, Lock, LockOpen, Pencil, Plus,
  Power, RotateCcw, ScrollText, Search, Server, Settings2, Shield, ShieldCheck, Trash2, Users, Wrench
} from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import * as ep from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { Ago } from "../components/Ago";
import { Card, Empty, ErrorBox } from "../components/Card";
import { CustomSelect } from "../components/CustomSelect";
import { KpiTile } from "../components/KpiTile";
import { useToast } from "../components/Toast";
import { SkeletonTable } from "../components/Skeleton";
import { Field, FormModal } from "../components/Modal";
import { Pagination } from "../components/Pagination";
import { dateTime } from "../format";
import { usePolling, type Polled } from "../hooks/usePolling";
import { SeverityBadge } from "../components/Badges";
import type { HostDetail, Page, ServiceDetail, SlaPolicy, User } from "../types";
import { useTitle } from "../hooks/useTitle";
import { MaintenanceTab } from "./MaintenanceTab";

const TABS = [
  { id: "may", label: "Máy & dịch vụ", icon: Server,
    desc: "Danh mục máy và dịch vụ hiển thị trên portal, kèm nhãn Prometheus tương ứng." },
  { id: "nguoi-dung", label: "Người dùng", icon: Users,
    desc: "Tài khoản, vai trò Quản trị viên / Vận hành, khóa và đặt lại mật khẩu." },
  { id: "sla", label: "SLA", icon: Hourglass,
    desc: "Hạn xác nhận và khắc phục sự cố theo mức độ; chỉ áp dụng cho sự cố mở sau khi lưu." },
  { id: "bao-tri", label: "Lịch bảo trì", icon: Wrench,
    desc: "Tạm chặn cảnh báo của một máy hoặc một dịch vụ trong lúc bảo trì, có thời hạn và lý do." },
  { id: "nhat-ky", label: "Nhật ký thao tác", icon: ScrollText,
    desc: "Mọi thao tác thay đổi dữ liệu, đăng nhập, chạy và dừng kịch bản lỗi." },
];
const DAY_MS = 24 * 3600 * 1000;

export function AdminPage() {
  useTitle("Quản trị");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "may";
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  const hosts = usePolling(() => ep.listHostsFull(), [], 60000);
  const users = usePolling(() => ep.listUsers(), [], 60000);
  const recent = usePolling(() => ep.listAudit({ from: new Date(Date.now() - DAY_MS).toISOString(), page_size: 1 }), [], 30000);
  return (
    <div className="page">
      <header className="page-hero">
        <div className="page-hero-icon" aria-hidden="true"><Settings2 size={24} /></div>
        <div>
          <div className="crumb">Quản trị › {current.label}</div>
          <h1>Quản trị hệ thống</h1>
          <p>{current.desc}</p>
        </div>
      </header>
      <AdminStats hosts={hosts.data} users={users.data} actions24h={recent.data?.total ?? null} />
      <div className="tabs" role="tablist" aria-label="Quản trị">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : undefined}
                  onClick={() => setParams({ tab: t.id }, { replace: true })}>
            <t.icon size={16} aria-hidden="true" />{t.label}
          </button>
        ))}
      </div>
      {tab === "may" && <InventoryTab hosts={hosts} />}
      {tab === "nguoi-dung" && <UsersTab users={users} />}
      {tab === "sla" && <SlaTab />}
      {tab === "bao-tri" && <MaintenanceTab hosts={hosts.data} />}
      {tab === "nhat-ky" && <AuditTab users={users.data} />}
    </div>
  );
}

function AdminStats({ hosts, users, actions24h }: {
  hosts: HostDetail[] | null; users: Page<User> | null; actions24h: number | null;
}) {
  const services = hosts ? hosts.reduce((n, h) => n + h.services.length, 0) : null;
  const active = users ? users.items.filter((u) => u.is_active).length : null;
  return (
    <div className="kpi-grid kpi-row four">
      <KpiTile icon={Server} tone="blue" label="Máy" value={hosts?.length ?? "—"} loading={!hosts}
               note={hosts ? `${hosts.filter((h) => h.enabled).length} đang bật` : undefined} />
      <KpiTile icon={Boxes} tone="mint" label="Dịch vụ" value={services ?? "—"} loading={!hosts} />
      <KpiTile icon={Users} tone="lavender" label="Người dùng đang hoạt động" value={active ?? "—"} loading={!users}
               note={users ? `trên ${users.items.length} tài khoản` : undefined} />
      <KpiTile icon={Activity} tone="peach" label="Thao tác trong 24 giờ" value={actions24h ?? "—"}
               loading={actions24h === null} to="/quan-tri?tab=nhat-ky" />
    </div>
  );
}

/** Nút sao chép nhanh kèm trạng thái phản hồi */
function CopyChip({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success(`Đã sao chép ${label ?? text}`);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Không thể sao chép vào bộ nhớ tạm");
    }
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <span className="chip-mono">{text}</span>
      <button
        type="button"
        className="btn btn-xs"
        title={`Sao chép ${label ?? text}`}
        aria-label={`Sao chép ${label ?? text}`}
        onClick={() => void handleCopy()}
        style={{ padding: "2px 5px" }}
      >
        {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
      </button>
    </span>
  );
}

/** Máy có màu riêng trên biểu đồ (tokens --series-*); máy khác dùng màu chung. */
const HOST_TONE = new Set(["monitor", "web", "db"]);
const KIND_LABEL: Record<string, string> = { database: "database", app: "app", web: "web", other: "khác" };

// ------------------------------------------------------------------ máy & dịch vụ
type HostForm = { name: string; address: string; prom_instance: string; grafana_dashboard_uid: string; description: string; enabled: boolean };
type ServiceForm = { host_id: string; name: string; kind: string; labels: string; probe_instance: string; grafana_dashboard_uid: string; enabled: boolean };

const blankHost: HostForm = { name: "", address: "", prom_instance: "", grafana_dashboard_uid: "lab-host", description: "", enabled: true };
const orNull = (s: string) => (s.trim() === "" ? null : s.trim());

/** "job=nginx, service=nginx" <-> {job: "nginx", service: "nginx"} */
export function parseLabels(text: string): Record<string, string> {
  return Object.fromEntries(text.split(",").map((p) => p.trim()).filter(Boolean).map((p) => {
    const i = p.indexOf("=");
    return i < 0 ? [p, ""] : [p.slice(0, i).trim(), p.slice(i + 1).trim().replace(/^"|"$/g, "")];
  }));
}
const labelsText = (l: Record<string, string>) => Object.entries(l).map(([k, v]) => `${k}=${v}`).join(", ");

/** Chỉ gửi trường đã đổi (PATCH là sửa một phần). */
function changed<T extends Record<string, unknown>>(before: T, after: T): Partial<T> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k]))) as Partial<T>;
}

function InventoryTab({ hosts }: { hosts: Polled<HostDetail[]> }) {
  const [hostEdit, setHostEdit] = useState<HostDetail | "new" | null>(null);
  const [svcEdit, setSvcEdit] = useState<{ svc: ServiceDetail | null; hostId: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "on" | "off">("all");
  const toast = useToast();

  const filteredHosts = useMemo(() => {
    if (!hosts.data) return [];
    const q = query.trim().toLowerCase();
    return hosts.data.filter((h) => {
      if (statusFilter === "on" && !h.enabled) return false;
      if (statusFilter === "off" && h.enabled) return false;
      if (!q) return true;
      const inHost =
        h.name.toLowerCase().includes(q) ||
        (h.address ?? "").toLowerCase().includes(q) ||
        h.prom_instance.toLowerCase().includes(q) ||
        (h.description ?? "").toLowerCase().includes(q);
      const inSvc = h.services.some(
        (s) => s.name.toLowerCase().includes(q) || s.kind.toLowerCase().includes(q)
      );
      return inHost || inSvc;
    });
  }, [hosts.data, query, statusFilter]);

  async function toggleHost(h: HostDetail) {
    setError(null);
    setBusyId(`host-${h.id}`);
    try {
      await ep.updateHost(h.id, { enabled: !h.enabled });
      toast.success(!h.enabled ? `Đã bật hiển thị máy ${h.name}` : `Đã tắt hiển thị máy ${h.name}`);
      hosts.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không đổi được trạng thái máy");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleService(s: ServiceDetail) {
    setError(null);
    setBusyId(`svc-${s.id}`);
    try {
      await ep.updateService(s.id, { enabled: !s.enabled });
      toast.success(!s.enabled ? `Đã bật dịch vụ ${s.name}` : `Đã tắt dịch vụ ${s.name}`);
      hosts.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không đổi được trạng thái dịch vụ");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(kind: "host" | "service", id: number, name: string) {
    const msg = kind === "host" ? `Xóa máy "${name}" và mọi dịch vụ của nó khỏi portal? (Không ảnh hưởng Prometheus.)`
      : `Xóa dịch vụ "${name}" khỏi portal?`;
    if (!window.confirm(msg)) return;
    setError(null);
    try {
      await (kind === "host" ? ep.deleteHost(id) : ep.deleteService(id));
      toast.success(kind === "host" ? `Đã xóa máy ${name}` : `Đã xóa dịch vụ ${name}`);
      hosts.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không xóa được");
    }
  }

  return (
    <>
      <Card title="Máy & dịch vụ" sub="Không sửa cấu hình Prometheus; chỉ đổi cách portal hiển thị và tra cứu"
            actions={<button className="btn btn-primary" onClick={() => setHostEdit("new")}>
              <Plus size={16} aria-hidden="true" />Thêm máy</button>}>
        {/* Thanh tìm kiếm & bộ lọc nhanh */}
        <div className="chips" style={{ marginBottom: 12, justifyContent: "space-between", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", flex: 1 }}>
            <div style={{ position: "relative", minWidth: 240, flex: "1 1 260px", maxWidth: 380 }}>
              <Search size={14} aria-hidden="true"
                      style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", opacity: 0.6 }} />
              <input
                type="search"
                aria-label="Tìm máy, IP, dịch vụ"
                placeholder="Tìm tên máy, IP, nhãn instance, dịch vụ..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ width: "100%", paddingLeft: 30 }}
              />
            </div>
            <CustomSelect
              className="filter-select"
              aria-label="Lọc trạng thái máy"
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as "all" | "on" | "off")}
              options={[
                { value: "all", label: "Tất cả trạng thái" },
                { value: "on", label: "Đang bật" },
                { value: "off", label: "Đang tắt" },
              ]}
            />
            {(query || statusFilter !== "all") && (
              <button type="button" className="btn btn-sm" onClick={() => { setQuery(""); setStatusFilter("all"); }}>
                <RotateCcw size={13} aria-hidden="true" />Xóa lọc
              </button>
            )}
          </div>
          {hosts.data && (
            <span className="muted" style={{ fontSize: 13 }}>
              Hiển thị <b>{filteredHosts.length}</b>/{hosts.data.length} máy
            </span>
          )}
        </div>

        {error && <ErrorBox>{error}</ErrorBox>}
        {!hosts.data ? <SkeletonTable rows={3} cols={6} label="Đang tải danh mục máy" />
          : filteredHosts.length === 0 ? (
            <Empty>{hosts.data.length === 0 ? "Chưa có máy nào." : "Không tìm thấy máy hoặc dịch vụ phù hợp bộ lọc."}</Empty>
          ) : (
          <div className="table-pro-wrap">
            <table className="table-pro">
              <thead>
                <tr><th>Máy</th><th>Địa chỉ</th><th>Nhãn instance</th><th>Dịch vụ</th><th className="center">Bật</th>
                  <th className="center">Thao tác</th></tr>
              </thead>
              <tbody>
                {filteredHosts.map((h) => (
                  <tr key={h.id} style={!h.enabled ? { opacity: 0.72 } : undefined}>
                    <td>
                      <div className="who">
                        <span className={`avatar-dot ${HOST_TONE.has(h.name) ? h.name : ""}`} aria-hidden="true">
                          {h.name.slice(0, 1).toUpperCase()}</span>
                        <div><b>{h.name}</b>{h.description && <div className="desc">{h.description}</div>}</div>
                      </div>
                    </td>
                    <td>{h.address ? <CopyChip text={h.address} label={`IP ${h.address}`} /> : <span className="muted">—</span>}</td>
                    <td><CopyChip text={h.prom_instance} label={`nhãn ${h.prom_instance}`} /></td>
                    <td>
                      {h.services.length > 0 && (
                        <ul className="svc-nested">
                          {h.services.map((s) => (
                            <li key={s.id}>
                              <span className="svc-name" style={!s.enabled ? { opacity: 0.65 } : undefined}>{s.name}</span>
                              <span className={`chip kind-${s.kind}`}>{KIND_LABEL[s.kind] ?? s.kind}</span>
                              <button
                                type="button"
                                className={`chip ${s.enabled ? "on" : "off"}`}
                                disabled={busyId === `svc-${s.id}`}
                                title="Bấm để bật/tắt nhanh dịch vụ"
                                onClick={() => void toggleService(s)}
                                style={{ cursor: "pointer", border: "none" }}
                              >
                                {s.enabled ? "Bật" : "Tắt"}
                              </button>
                              <span className="row-actions">
                                <button className="btn btn-xs" onClick={() => setSvcEdit({ svc: s, hostId: h.id })}>
                                  <Pencil size={12} aria-hidden="true" />Sửa</button>
                                <button className="btn btn-xs btn-danger" onClick={() => void remove("service", s.id, s.name)}>
                                  <Trash2 size={12} aria-hidden="true" />Xóa</button>
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <button className="btn btn-xs svc-add" onClick={() => setSvcEdit({ svc: null, hostId: h.id })}>
                        <Plus size={12} aria-hidden="true" />Thêm dịch vụ</button>
                    </td>
                    <td className="center">
                      <button
                        type="button"
                        className={`chip ${h.enabled ? "on" : "off"}`}
                        disabled={busyId === `host-${h.id}`}
                        title="Bấm để bật/tắt nhanh hiển thị máy trên portal"
                        onClick={() => void toggleHost(h)}
                        style={{ cursor: "pointer", border: "none", display: "inline-flex", alignItems: "center", gap: 4 }}
                      >
                        <Power size={12} aria-hidden="true" />
                        {h.enabled ? "Đang bật" : "Đang tắt"}
                      </button>
                    </td>
                    <td className="center">
                      <div className="row-actions center">
                        <button className="btn btn-sm" onClick={() => setHostEdit(h)}><Pencil size={14} aria-hidden="true" />Sửa</button>
                        <button className="btn btn-sm btn-danger" onClick={() => void remove("host", h.id, h.name)}>
                          <Trash2 size={14} aria-hidden="true" />Xóa</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {hostEdit && <HostModal host={hostEdit === "new" ? null : hostEdit} onClose={() => setHostEdit(null)} onSaved={hosts.refresh} />}
      {svcEdit && <ServiceModal svc={svcEdit.svc} hostId={svcEdit.hostId} hosts={hosts.data ?? []}
                                onClose={() => setSvcEdit(null)} onSaved={hosts.refresh} />}
    </>
  );
}

function HostModal({ host, onClose, onSaved }: { host: HostDetail | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const initial: HostForm = host ? { name: host.name, address: host.address ?? "", prom_instance: host.prom_instance,
    grafana_dashboard_uid: host.grafana_dashboard_uid ?? "", description: host.description ?? "", enabled: host.enabled } : blankHost;
  const [f, setF] = useState<HostForm>(initial);
  const set = (k: keyof HostForm, v: string | boolean) => setF({ ...f, [k]: v });
  const toBody = (x: HostForm) => ({ name: x.name.trim(), address: orNull(x.address), prom_instance: x.prom_instance.trim(),
    grafana_dashboard_uid: orNull(x.grafana_dashboard_uid), description: orNull(x.description), enabled: x.enabled });
  async function save() {
    if (host) await ep.updateHost(host.id, changed(toBody(initial), toBody(f)));
    else await ep.createHost(toBody(f));
    toast.success(host ? `Đã lưu máy ${f.name.trim()}` : `Đã thêm máy ${f.name.trim()}`);
    onSaved();
  }
  return (
    <FormModal title={host ? `Sửa máy ${host.name}` : "Thêm máy"} submitLabel={host ? "Lưu" : "Thêm"} onSubmit={save} onClose={onClose}>
      <Field id="h-name" label="Tên (chữ thường, số, -)"><input id="h-name" value={f.name} onChange={(e) => set("name", e.target.value)} required /></Field>
      <Field id="h-address" label="Địa chỉ"><input id="h-address" value={f.address} onChange={(e) => set("address", e.target.value)} /></Field>
      <Field id="h-inst" label="Nhãn instance của node exporter" hint="Khớp nhãn instance trong prometheus.yml, vd. web">
        <input id="h-inst" value={f.prom_instance} onChange={(e) => set("prom_instance", e.target.value)} required />
      </Field>
      <Field id="h-uid" label="UID dashboard Grafana"><input id="h-uid" value={f.grafana_dashboard_uid} onChange={(e) => set("grafana_dashboard_uid", e.target.value)} /></Field>
      <Field id="h-desc" label="Mô tả"><input id="h-desc" value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Hiển thị trên portal</label>
    </FormModal>
  );
}

function ServiceModal({ svc, hostId, hosts, onClose, onSaved }: {
  svc: ServiceDetail | null; hostId: number; hosts: HostDetail[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const initial: ServiceForm = svc ? { host_id: String(svc.host_id), name: svc.name, kind: svc.kind, labels: labelsText(svc.prom_labels),
    probe_instance: svc.probe_instance ?? "", grafana_dashboard_uid: svc.grafana_dashboard_uid ?? "", enabled: svc.enabled }
    : { host_id: String(hostId), name: "", kind: "app", labels: "job=", probe_instance: "", grafana_dashboard_uid: "", enabled: true };
  const [f, setF] = useState<ServiceForm>(initial);
  const set = (k: keyof ServiceForm, v: string | boolean) => setF({ ...f, [k]: v });
  const toBody = (x: ServiceForm) => ({ host_id: Number(x.host_id), name: x.name.trim(), kind: x.kind, prom_labels: parseLabels(x.labels),
    probe_instance: orNull(x.probe_instance), grafana_dashboard_uid: orNull(x.grafana_dashboard_uid), enabled: x.enabled });
  async function save() {
    if (svc) await ep.updateService(svc.id, changed(toBody(initial), toBody(f)));
    else await ep.createService(toBody(f));
    toast.success(svc ? `Đã lưu dịch vụ ${f.name.trim()}` : `Đã thêm dịch vụ ${f.name.trim()}`);
    onSaved();
  }
  return (
    <FormModal title={svc ? `Sửa dịch vụ ${svc.name}` : "Thêm dịch vụ"} submitLabel={svc ? "Lưu" : "Thêm"} onSubmit={save} onClose={onClose}>
      <Field id="s-host" label="Máy">
        <CustomSelect
          id="s-host"
          className="range-select"
          value={f.host_id}
          onChange={(v) => set("host_id", v)}
          options={hosts.map((h) => ({ value: h.id, label: h.name }))}
        />
      </Field>
      <Field id="s-name" label="Tên"><input id="s-name" value={f.name} onChange={(e) => set("name", e.target.value)} required /></Field>
      <Field id="s-kind" label="Loại">
        <CustomSelect
          id="s-kind"
          className="range-select"
          value={f.kind}
          onChange={(v) => set("kind", v)}
          options={["web", "app", "database", "other"]}
        />
      </Field>
      <Field id="s-labels" label="Nhãn Prometheus" hint='Dạng job=nginx, service=nginx (chọn chuỗi "up" của dịch vụ)'>
        <input id="s-labels" value={f.labels} onChange={(e) => set("labels", e.target.value)} required />
      </Field>
      <Field id="s-probe" label="Instance của probe (tùy chọn)" hint="vd. web:80 hoặc http://web/health">
        <input id="s-probe" value={f.probe_instance} onChange={(e) => set("probe_instance", e.target.value)} />
      </Field>
      <Field id="s-uid" label="UID dashboard Grafana"><input id="s-uid" value={f.grafana_dashboard_uid} onChange={(e) => set("grafana_dashboard_uid", e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Hiển thị trên portal</label>
    </FormModal>
  );
}

// ------------------------------------------------------------------ người dùng
function UsersTab({ users }: { users: Polled<Page<User>> }) {
  const { user: me } = useAuth();
  const [creating, setCreating] = useState(false);
  const [resetFor, setResetFor] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [userQuery, setUserQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "admin" | "operator">("all");
  const [activeFilter, setActiveFilter] = useState<"all" | "active" | "locked">("all");
  const toast = useToast();

  const filteredUsers = useMemo(() => {
    if (!users.data) return [];
    const q = userQuery.trim().toLowerCase();
    return users.data.items.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (activeFilter === "active" && !u.is_active) return false;
      if (activeFilter === "locked" && u.is_active) return false;
      if (q && !u.username.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users.data, userQuery, roleFilter, activeFilter]);

  async function patch(u: User, body: { role?: string; is_active?: boolean }) {
    setError(null);
    try {
      await ep.updateUser(u.id, body);
      toast.success(body.is_active === false ? `Đã khóa ${u.username}` : body.is_active ? `Đã mở khóa ${u.username}`
        : `Đã đổi vai trò của ${u.username}`);
      users.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không lưu được");
    }
  }

  return (
    <>
      <Card title="Người dùng" sub="Quản trị viên có mọi quyền của Vận hành, thêm quản trị và chạy kịch bản lỗi"
            actions={<button className="btn btn-primary" onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden="true" />Thêm người dùng</button>}>
        {/* Thanh tìm kiếm & bộ lọc người dùng */}
        <div className="chips" style={{ marginBottom: 12, justifyContent: "space-between", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", flex: 1 }}>
            <div style={{ position: "relative", minWidth: 220, maxWidth: 320 }}>
              <Search size={14} aria-hidden="true"
                      style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", opacity: 0.6 }} />
              <input
                type="search"
                aria-label="Tìm tên đăng nhập"
                placeholder="Tìm tên đăng nhập..."
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                style={{ width: "100%", paddingLeft: 30 }}
              />
            </div>
            <CustomSelect
              className="filter-select"
              aria-label="Lọc vai trò"
              value={roleFilter}
              onChange={(v) => setRoleFilter(v as "all" | "admin" | "operator")}
              options={[
                { value: "all", label: "Mọi vai trò" },
                { value: "admin", label: "Quản trị viên" },
                { value: "operator", label: "Vận hành" },
              ]}
            />
            <CustomSelect
              className="filter-select"
              aria-label="Lọc trạng thái tài khoản"
              value={activeFilter}
              onChange={(v) => setActiveFilter(v as "all" | "active" | "locked")}
              options={[
                { value: "all", label: "Mọi trạng thái" },
                { value: "active", label: "Đang hoạt động" },
                { value: "locked", label: "Đã khóa" },
              ]}
            />
          </div>
          {users.data && (
            <span className="muted" style={{ fontSize: 13 }}>
              Hiển thị <b>{filteredUsers.length}</b>/{users.data.items.length} tài khoản
            </span>
          )}
        </div>

        {error && <ErrorBox>{error}</ErrorBox>}
        {!users.data ? <SkeletonTable rows={3} cols={5} label="Đang tải người dùng" />
          : filteredUsers.length === 0 ? <Empty>Không tìm thấy tài khoản phù hợp.</Empty> : (
          <div className="table-pro-wrap">
            <table className="table-pro">
              <thead>
                <tr><th>Tên đăng nhập</th><th>Vai trò</th><th>Trạng thái</th><th>Đăng nhập gần nhất</th>
                  <th className="center">Thao tác</th></tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const self = u.id === me?.id;
                  return (
                    <tr key={u.id}>
                      <td>
                        <div className="who">
                          <span className="avatar-dot user" aria-hidden="true">{u.username.slice(0, 2).toUpperCase()}</span>
                          <div><b>{u.username}</b>{self && <span className="muted"> (bạn)</span>}</div>
                        </div>
                      </td>
                      <td>
                        <span className={`chip ${u.role === "admin" ? "admin" : "operator"}`}>
                          {u.role === "admin" ? <ShieldCheck size={12} aria-hidden="true" /> : <Shield size={12} aria-hidden="true" />}
                          {u.role === "admin" ? "Quản trị viên" : "Vận hành"}
                        </span>
                      </td>
                      <td>
                        <span className={`chip ${u.is_active ? "on" : "locked"}`}>
                          {!u.is_active && <Lock size={12} aria-hidden="true" />}{u.is_active ? "Đang hoạt động" : "Đã khóa"}
                        </span>
                      </td>
                      <td className="muted nowrap" title={u.last_login_at ? dateTime(u.last_login_at) : undefined}>
                        {u.last_login_at ? <Ago at={u.last_login_at} /> : "Chưa đăng nhập"}
                      </td>
                      <td>
                        <div className="row-actions center">
                          <button className="btn btn-sm" disabled={self} title={self ? "Không tự đổi vai trò của mình" : undefined}
                                  onClick={() => void patch(u, { role: u.role === "admin" ? "operator" : "admin" })}>
                            {u.role === "admin" ? "Hạ xuống vận hành" : "Nâng lên quản trị"}
                          </button>
                          <button className={`btn btn-sm${u.is_active ? " btn-danger" : ""}`} disabled={self}
                                  title={self ? "Không tự khóa mình" : undefined}
                                  onClick={() => void patch(u, { is_active: !u.is_active })}>
                            {u.is_active ? <Lock size={14} aria-hidden="true" /> : <LockOpen size={14} aria-hidden="true" />}
                            {u.is_active ? "Khóa" : "Mở khóa"}
                          </button>
                          <button className="btn btn-sm" onClick={() => setResetFor(u)}>
                            <KeyRound size={14} aria-hidden="true" />Đặt lại mật khẩu</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <CreateUserModal onClose={() => setCreating(false)} onSaved={users.refresh} />}
      {resetFor && <ResetPasswordModal user={resetFor} onClose={() => setResetFor(null)} />}
    </>
  );
}

function CreateUserModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("operator");
  const toast = useToast();
  return (
    <FormModal title="Thêm người dùng" submitLabel="Thêm" onClose={onClose}
               onSubmit={async () => {
                 await ep.createUser({ username: username.trim(), password, role });
                 toast.success(`Đã thêm người dùng ${username.trim()}`);
                 onSaved();
               }}>
      <Field id="u-name" label="Tên đăng nhập" hint="3–64 ký tự: chữ thường, số, _ . -">
        <input id="u-name" value={username} onChange={(e) => setUsername(e.target.value)} required />
      </Field>
      <Field id="u-pass" label="Mật khẩu (ít nhất 8 ký tự)">
        <input id="u-pass" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
      </Field>
      <Field id="u-role" label="Vai trò">
        <CustomSelect
          id="u-role"
          className="range-select"
          value={role}
          onChange={setRole}
          options={[
            { value: "operator", label: "Vận hành (operator)" },
            { value: "admin", label: "Quản trị viên (admin)" },
          ]}
        />
      </Field>
    </FormModal>
  );
}

function ResetPasswordModal({ user, onClose }: { user: User; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const toast = useToast();
  return (
    <FormModal title={`Đặt lại mật khẩu cho ${user.username}`} submitLabel="Đặt lại" onClose={onClose}
               onSubmit={async () => {
                 await ep.updateUser(user.id, { password });
                 toast.success(`Đã đặt lại mật khẩu cho ${user.username}`);
               }}>
      <Field id="r-pass" label="Mật khẩu mới (ít nhất 8 ký tự)" hint="Báo cho người dùng qua kênh riêng; mật khẩu không được ghi vào nhật ký.">
        <input id="r-pass" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
      </Field>
    </FormModal>
  );
}

// ------------------------------------------------------------------ SLA (BR-12)
function SlaTab() {
  const pols = usePolling(() => ep.listSlaPolicies(), [], 60000);
  const [editing, setEditing] = useState<SlaPolicy | null>(null);
  return (
    <>
      <Card title="Chính sách SLA" sub="Chỉ áp dụng cho sự cố mở sau khi lưu; sự cố đang mở giữ hạn đã chốt lúc mở">
        {pols.error && <ErrorBox>Không tải được: {pols.error.message}</ErrorBox>}
        {!pols.data ? <SkeletonTable rows={3} cols={5} label="Đang tải chính sách SLA" /> : (
          <div className="table-pro-wrap">
            <table className="table-pro">
              <thead>
                <tr><th>Mức độ</th><th className="num">Hạn xác nhận</th><th className="num">Hạn khắc phục</th>
                  <th className="num">Sắp quá hạn từ</th><th>Sửa gần nhất</th><th className="center">Thao tác</th></tr>
              </thead>
              <tbody>
                {pols.data.map((p) => (
                  <tr key={p.severity}>
                    <td><SeverityBadge severity={p.severity} /></td>
                    <td className="num">{p.ack_minutes} phút</td>
                    <td className="num">{p.resolve_minutes} phút</td>
                    <td className="num">{p.warn_percent} %</td>
                    <td className="muted">{p.updated_at ? <>{p.updated_by ?? "—"}, <Ago at={p.updated_at} /></> : "Mặc định"}</td>
                    <td><div className="row-actions center">
                      <button className="btn btn-sm" onClick={() => setEditing(p)}><Pencil size={14} aria-hidden="true" />Sửa</button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing && <SlaModal policy={editing} onClose={() => setEditing(null)} onSaved={pols.refresh} />}
    </>
  );
}

function SlaModal({ policy, onClose, onSaved }: { policy: SlaPolicy; onClose: () => void; onSaved: () => void }) {
  const [ack, setAck] = useState(String(policy.ack_minutes));
  const [resolve, setResolve] = useState(String(policy.resolve_minutes));
  const [warn, setWarn] = useState(String(policy.warn_percent));
  const toast = useToast();
  return (
    <FormModal title={`Sửa SLA mức ${policy.severity}`} submitLabel="Lưu" onClose={onClose}
               onSubmit={async () => {
                 await ep.updateSlaPolicy(policy.severity, { ack_minutes: Number(ack), resolve_minutes: Number(resolve), warn_percent: Number(warn) });
                 toast.success(`Đã lưu SLA mức ${policy.severity}`);
                 onSaved();
               }}>
      <Field id="sla-ack" label="Hạn xác nhận (phút)" hint="1 – 10080 (7 ngày)">
        <input id="sla-ack" type="number" min={1} max={10080} value={ack} onChange={(e) => setAck(e.target.value)} required />
      </Field>
      <Field id="sla-resolve" label="Hạn khắc phục (phút)" hint="Không nhỏ hơn hạn xác nhận; tối đa 43200 (30 ngày)">
        <input id="sla-resolve" type="number" min={1} max={43200} value={resolve} onChange={(e) => setResolve(e.target.value)} required />
      </Field>
      <Field id="sla-warn" label="Báo sắp quá hạn khi đã dùng (%)" hint="50 – 95">
        <input id="sla-warn" type="number" min={50} max={95} value={warn} onChange={(e) => setWarn(e.target.value)} required />
      </Field>
      <p className="notice info">Chỉ áp dụng cho sự cố mở sau khi lưu.</p>
    </FormModal>
  );
}

// ------------------------------------------------------------------ nhật ký thao tác
const ACTION_LABEL: Record<string, string> = {
  login: "Đăng nhập", login_failed: "Đăng nhập sai", login_locked: "Tạm khóa đăng nhập", logout: "Đăng xuất",
  password_change: "Đổi mật khẩu",
  create: "Tạo", update: "Sửa", delete: "Xóa", acknowledged: "Xác nhận sự cố", incident_note: "Ghi chú sự cố",
  false_positive: "Báo giả", closed: "Đóng sự cố", fault_start: "Chạy kịch bản lỗi", fault_stop: "Dừng kịch bản lỗi",
  runbooks_reload: "Nạp lại runbook", template_create: "Tạo mẫu kịch bản", template_update: "Sửa mẫu kịch bản",
  template_delete: "Xóa mẫu kịch bản", fault_unlock: "Nhả khóa máy bằng tay",
  fault_emergency_stop: "Dừng khẩn cấp tất cả", fault_auto_abort: "Tự hủy kịch bản lỗi", lab_lock: "Khóa lab", lab_unlock: "Mở khóa lab",
  incident_assign: "Giao sự cố", incident_start: "Bắt đầu xử lý",
  sla_policy_update: "Sửa SLA", maintenance_create: "Tạo lịch bảo trì", maintenance_cancel: "Hủy lịch bảo trì",
};
const PAGE_SIZE = 50;

/** Nhóm màu của loại thao tác. */
function actionTone(a: string): string {
  if (a === "login_failed" || a === "login_locked" || a === "delete") return "act-danger";
  if (a === "login" || a === "logout" || a === "password_change") return "act-auth";
  if (a === "create") return "act-create";
  if (a === "update" || a === "runbooks_reload" || a === "sla_policy_update" || a.startsWith("maintenance_")) return "act-update";
  if (["acknowledged", "incident_note", "false_positive", "closed", "incident_assign", "incident_start"].includes(a)) return "act-incident";
  if (a.startsWith("fault_") || a.startsWith("template_") || a.startsWith("lab_")) return "act-fault";
  return "act-other";
}

function toLocalInputValue(msAgo: number): string {
  const d = new Date(Date.now() - msAgo);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function AuditTab({ users }: { users: Page<User> | null }) {
  const [action, setAction] = useState("");
  const [userId, setUserId] = useState("");
  const [from, setFrom] = useState("");
  const [page, setPage] = useState(1);
  const log = usePolling(() => ep.listAudit({
    action: action || undefined, user_id: userId ? Number(userId) : undefined,
    from: from ? new Date(from).toISOString() : undefined, page, page_size: PAGE_SIZE,
  }), [action, userId, from, page], 30000);

  const hasFilter = Boolean(action || userId || from);

  return (
    <Card title="Nhật ký thao tác" sub="Rê chuột lên thời gian để xem giờ đầy đủ">
      <div className="chips" style={{ flexWrap: "wrap", gap: 8 }}>
        <CustomSelect
          className="filter-select"
          aria-label="Loại thao tác"
          value={action}
          onChange={(v) => { setAction(v); setPage(1); }}
          options={[
            { value: "", label: "Mọi thao tác" },
            ...Object.entries(ACTION_LABEL).map(([k, v]) => ({ value: k, label: v })),
          ]}
        />
        <CustomSelect
          className="filter-select"
          aria-label="Người thực hiện"
          value={userId}
          onChange={(v) => { setUserId(v); setPage(1); }}
          options={[
            { value: "", label: "Mọi người" },
            ...(users?.items ?? []).map((u) => ({ value: u.id, label: u.username })),
          ]}
        />
        <label className="check">Từ <input type="datetime-local" aria-label="Từ thời điểm" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></label>
        {/* Các mốc thời gian chọn nhanh */}
        <button type="button" className="btn btn-xs" onClick={() => { setFrom(toLocalInputValue(3600 * 1000)); setPage(1); }}>1 giờ qua</button>
        <button type="button" className="btn btn-xs" onClick={() => { setFrom(toLocalInputValue(DAY_MS)); setPage(1); }}>24 giờ qua</button>
        <button type="button" className="btn btn-xs" onClick={() => { setFrom(toLocalInputValue(7 * DAY_MS)); setPage(1); }}>7 ngày qua</button>
        {hasFilter && (
          <button type="button" className="btn btn-xs" onClick={() => { setAction(""); setUserId(""); setFrom(""); setPage(1); }}>
            <RotateCcw size={12} aria-hidden="true" />Đặt lại lọc
          </button>
        )}
      </div>
      {log.error && <ErrorBox>{log.error.message}</ErrorBox>}
      {log.data && log.data.items.length === 0 && <Empty>Không có mục nào.</Empty>}
      {!log.data && !log.error && <SkeletonTable rows={6} cols={6} label="Đang tải nhật ký" />}
      {log.data && log.data.items.length > 0 && (
        <div className="table-pro-wrap">
          <table className="table-pro">
            <thead><tr><th>Thời điểm</th><th>Người</th><th>Thao tác</th><th>Đối tượng</th><th>Chi tiết</th><th>IP</th></tr></thead>
            <tbody>
              {log.data.items.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap" title={dateTime(a.at)}><Ago at={a.at} /></td>
                  <td>{a.user ? <b>{a.user}</b> : <span className="muted">{a.action === "fault_auto_abort" ? "hệ thống" : "—"}</span>}</td>
                  <td><span className={`chip ${actionTone(a.action)}`}>{ACTION_LABEL[a.action] ?? a.action}</span></td>
                  <td>{a.object_type
                    ? <span className="chip-mono">{a.object_type}{a.object_id ? ` #${a.object_id}` : ""}</span>
                    : <span className="muted">—</span>}</td>
                  <td><code className="audit-detail">{a.detail ? JSON.stringify(a.detail) : "—"}</code></td>
                  <td>{a.client_ip ? <CopyChip text={a.client_ip} label={`IP ${a.client_ip}`} /> : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {log.data && <Pagination page={page} pageSize={PAGE_SIZE} total={log.data.total} onPage={setPage} />}
    </Card>
  );
}