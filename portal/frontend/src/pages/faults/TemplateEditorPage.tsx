// Trình tạo kịch bản (GĐ2 nâng cấp): danh sách bước (thêm, xóa, ↑/↓), tham số sinh từ danh mục lỗi cơ bản, độ trễ bắt
// đầu và thời gian giữ từng bước. Kiểm khô ở backend sau mỗi lần sửa (không đụng VM): lỗi hiện ngay tại bước, bên phải là
// dòng thời gian, chế độ gợi ý (đo/khám phá) và cảnh báo mong đợi của từng bước.
// Đường dẫn: /kich-ban-loi/thu-vien/moi (?tu=<id> để nhân bản), /kich-ban-loi/thu-vien/:id/sua.
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import * as ep from "../../api/endpoints";
import { Card, ErrorBox } from "../../components/Card";
import { CustomSelect } from "../../components/CustomSelect";
import { Field } from "../../components/Modal";
import { SkeletonText } from "../../components/Skeleton";
import { LoadFailed } from "../../components/StatusPanel";
import { mmss, StepTimeline } from "../../components/StepTimeline";
import { Help } from "../../components/Term";
import { useToast } from "../../components/Toast";
import { MODE_HINT, MODE_LABEL } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import { useLeaveGuard } from "../../hooks/useLeaveGuard";
import { useTitle } from "../../hooks/useTitle";
import type { FaultScenario, FaultStepInput, StepsPreview } from "../../types";

type Step = FaultStepInput & { key: number };
type Errors = Record<string, string>;  // "steps.1.hold_s" -> thông báo
const MAX_STEPS = 8;
const VALIDATE_DELAY_MS = 300;

let nextKey = 1;
const withKey = (s: FaultStepInput): Step => ({ ...s, params: { ...s.params }, key: nextKey++ });

function defaultsFor(sc: FaultScenario): Record<string, string | number> {
  return Object.fromEntries(sc.params.map((p) => [p.name, p.default ?? p.choices[0] ?? ""]));
}

function hostsFor(sc: FaultScenario | undefined, params: Record<string, string | number>): string[] {
  if (!sc) return ["web", "db"];
  const only = params.service !== undefined ? sc.service_hosts?.[String(params.service)] : undefined;
  return only ? [only] : sc.hosts;
}

function errorsOf(e: unknown): Errors | null {
  if (!(e instanceof ApiError) || !e.details?.length) return null;
  const out: Errors = {};
  for (const d of e.details as { field?: string; message?: string }[]) out[d.field ?? ""] = d.message ?? e.message;
  return out;
}

export function TemplateEditorPage() {
  const params = useParams();
  const editId = params.id ? Number(params.id) : null;
  const [search] = useSearchParams();
  const cloneId = search.get("tu") ? Number(search.get("tu")) : null;
  useTitle(editId ? "Sửa kịch bản" : "Tạo kịch bản");
  const catalog = usePolling(() => ep.getScenarios(), [], 300000);
  const scenarios = catalog.data;
  const navigate = useNavigate();
  const toast = useToast();

  const [loaded, setLoaded] = useState(!editId && !cloneId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [steps, setSteps] = useState<Step[]>([withKey({ scenario: "cpu", host: "web", params: {}, start_after_s: 0, hold_s: 240 })]);
  const [preview, setPreview] = useState<StepsPreview | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const seq = useRef(0);
  const [saved, setSaved] = useState("");  // ảnh chụp nội dung lúc nạp/lưu; khác thì là có thay đổi chưa lưu
  const snapshot = JSON.stringify([name, description, tagsText, steps.map(({ key: _key, ...x }) => x)]);
  const dirty = loaded && saved !== "" && snapshot !== saved && !saving;
  useLeaveGuard(dirty, "Kịch bản có thay đổi chưa lưu. Rời trang và bỏ thay đổi?");
  useEffect(() => {  // ghi mốc sau lần render đầu khi đã nạp xong
    if (loaded && saved === "") setSaved(snapshot);
  }, [loaded, saved, snapshot]);

  useEffect(() => {  // sửa hoặc nhân bản: nạp mẫu nguồn một lần
    const id = editId ?? cloneId;
    if (!id) return;
    ep.getTemplate(id).then((t) => {
      setName(editId ? t.name : `Bản sao của ${t.name}`);
      setDescription(t.description ?? "");
      setTagsText(t.tags.join(", "));
      setSteps(t.steps.map(withKey));
      if (editId && t.is_builtin) setLoadError("Mẫu dựng sẵn không sửa được; hãy nhân bản.");
      setLoaded(true);
    }).catch((e) => setLoadError(e instanceof Error ? e.message : "Không tải được mẫu"));
  }, [editId, cloneId]);

  useEffect(() => {  // kiểm khô sau mỗi lần sửa: debounce 300 ms; request cũ về muộn (seq đã tăng) thì bỏ kết quả
    if (!loaded) return;
    const my = ++seq.current;
    setChecking(true);
    const t = window.setTimeout(() => {
      ep.validateSteps(steps.map(({ key: _key, ...s }) => s)).then((pv) => {
        if (my !== seq.current) return;
        setPreview(pv);
        setErrors({});
      }).catch((e) => {
        if (my !== seq.current) return;
        setPreview(null);
        setErrors(errorsOf(e) ?? { steps: e instanceof Error ? e.message : "Không kiểm được" });
      }).finally(() => my === seq.current && setChecking(false));
    }, VALIDATE_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [steps, loaded]);
  useEffect(() => () => { seq.current++; }, []);  // rời trang: bỏ mọi kết quả đang chờ

  const update = (i: number, patch: Partial<FaultStepInput>) =>
    setSteps((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) => setSteps((all) => {
    const next = [...all];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    return next;
  });
  const addBtn = useRef<HTMLButtonElement>(null);
  const remove = (i: number) => {
    setSteps((all) => all.filter((_, j) => j !== i));
    addBtn.current?.focus();  // nút vừa bấm biến mất cùng bước: không để tiêu điểm rơi về đầu trang
  };
  function add() {
    const end = Math.max(0, ...steps.map((s) => s.start_after_s + s.hold_s));
    setSteps((all) => [...all, withKey({ scenario: "cpu", host: "db", params: {}, start_after_s: all.length ? Math.min(end + 10, 1800) : 0, hold_s: 120 })]);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setSaveError("Nhập tên kịch bản.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    const body = { name: name.trim(), description: description.trim() || null,
                   tags: tagsText.split(",").map((x) => x.trim()).filter(Boolean),
                   steps: steps.map(({ key: _key, ...s }) => s) };
    try {
      const t = editId ? await ep.updateTemplate(editId, body) : await ep.createTemplate(body);
      setSaved(snapshot);
      toast.success(`Đã lưu kịch bản "${t.name}"`);
      navigate("/kich-ban-loi/thu-vien");
    } catch (err) {
      const errs = errorsOf(err);
      if (errs) setErrors(errs);
      setSaveError(err instanceof Error ? err.message : "Không lưu được");
      setSaving(false);
    }
  }

  const title = editId ? "Sửa kịch bản" : cloneId ? "Nhân bản kịch bản" : "Tạo kịch bản";
  if (catalog.error && !scenarios) {
    return <div className="page"><LoadFailed error={catalog.error} what="danh mục lỗi" back="/kich-ban-loi/thu-vien" backLabel="Về Thư viện" /></div>;
  }
  if (loadError) {
    return <div className="page"><ErrorBox>{loadError}</ErrorBox><p><Link to="/kich-ban-loi/thu-vien">Về Thư viện</Link></p></div>;
  }
  return (
    <div className="page">
      <div className="toolbar">
        <div className="breadcrumb">
          <Link to="/kich-ban-loi">Kịch bản lỗi</Link> › <Link to="/kich-ban-loi/thu-vien">Thư viện</Link> › <strong>{title}</strong>
        </div>
      </div>
      {!loaded || !scenarios ? <section className="card"><SkeletonText lines={6} label="Đang tải" /></section> : (
        <form onSubmit={save} className="grid-2 tpl-editor" aria-label={title}>
          <div className="col">
            <Card title="Thông tin">
              <Field id="t-name" label="Tên kịch bản">
                <input id="t-name" value={name} maxLength={128} onChange={(e) => setName(e.target.value)} required />
              </Field>
              <Field id="t-desc" label="Mô tả (tùy chọn)">
                <textarea id="t-desc" rows={2} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
              </Field>
              <Field id="t-tags" label="Thẻ (cách nhau bằng dấu phẩy)" hint="Tối đa 8 thẻ, mỗi thẻ ≤ 32 ký tự">
                <input id="t-tags" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="vd. lan truyền, db" />
              </Field>
            </Card>
            <Card title={`Các bước (${steps.length}/${MAX_STEPS})`} sub="Thời gian tính từ lúc bấm Chạy; các bước trên cùng máy không được chồng nhau">
              {errors.steps && <p className="form-error" role="alert">{errors.steps}</p>}
              <ol className="step-list">
                {steps.map((s, i) => (
                  <StepEditor key={s.key} step={s} idx={i} count={steps.length} scenarios={scenarios} errors={errors}
                              onChange={(p) => update(i, p)} onMove={(d) => move(i, d)} onRemove={() => remove(i)} />
                ))}
              </ol>
              <button ref={addBtn} type="button" className="btn" onClick={add} disabled={steps.length >= MAX_STEPS}>
                <Plus size={15} aria-hidden="true" />Thêm bước
              </button>
            </Card>
          </div>
          <div className="col">
            <PreviewCard steps={steps} preview={preview} checking={checking} />
            {saveError && <ErrorBox>{saveError}</ErrorBox>}
            <div className="actions tpl-save">
              <Link className="btn" to="/kich-ban-loi/thu-vien">Hủy</Link>
              <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Đang lưu…" : "Lưu kịch bản"}</button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

function StepEditor({ step, idx, count, scenarios, errors, onChange, onMove, onRemove }: {
  step: Step; idx: number; count: number; scenarios: FaultScenario[]; errors: Errors;
  onChange: (p: Partial<FaultStepInput>) => void; onMove: (d: -1 | 1) => void; onRemove: () => void;
}) {
  const sc = scenarios.find((x) => x.scenario === step.scenario);
  const hosts = hostsFor(sc, step.params);
  const err = (f: string) => errors[`steps.${idx}.${f}`];
  const stepErrors = Object.entries(errors).filter(([k]) => k === `steps.${idx}` || k.startsWith(`steps.${idx}.`));
  const n = idx + 1;

  function setScenario(v: string) {
    const next = scenarios.find((x) => x.scenario === v);
    if (!next) return;
    const params = defaultsFor(next);
    const allowed = hostsFor(next, params);
    onChange({ scenario: v, params, host: allowed.includes(step.host) ? step.host : allowed[0] });
  }
  function setParam(name: string, value: string | number) {
    const params = { ...step.params, [name]: value };
    const allowed = hostsFor(sc, params);
    onChange({ params, host: allowed.includes(step.host) ? step.host : allowed[0] });
  }

  return (
    <li className={`step-item${stepErrors.length ? " has-error" : ""}`} aria-label={`Bước ${n}`}>
      <div className="step-item-head">
        <b>Bước {n}</b>
        <div className="actions">
          <button type="button" className="icon-btn" onClick={() => onMove(-1)} disabled={idx === 0} aria-label={`Đưa bước ${n} lên`}><ArrowUp size={15} aria-hidden="true" /></button>
          <button type="button" className="icon-btn" onClick={() => onMove(1)} disabled={idx === count - 1} aria-label={`Đưa bước ${n} xuống`}><ArrowDown size={15} aria-hidden="true" /></button>
          <button type="button" className="icon-btn" onClick={onRemove} disabled={count === 1} aria-label={`Xóa bước ${n}`}><Trash2 size={15} aria-hidden="true" /></button>
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor={`s${step.key}-sc`}>Lỗi</label>
          <CustomSelect id={`s${step.key}-sc`} value={step.scenario} onChange={setScenario}
                        options={scenarios.map((x) => ({ value: x.scenario, label: x.title }))} />
        </div>
        {sc?.params.map((p) => (
          <div className="field" key={p.name}>
            <label htmlFor={`s${step.key}-${p.name}`}>{p.name}{p.type === "integer" ? ` (${p.min}–${p.max})` : ""}</label>
            {p.type === "enum" ? (
              <CustomSelect id={`s${step.key}-${p.name}`} value={String(step.params[p.name] ?? "")}
                            onChange={(v) => setParam(p.name, v)} options={p.choices} />
            ) : (
              <input id={`s${step.key}-${p.name}`} type="number" min={p.min ?? undefined} max={p.max ?? undefined}
                     value={step.params[p.name] ?? ""} aria-invalid={!!err(`params.${p.name}`)} aria-describedby={err(`params.${p.name}`) ? `s${step.key}-err` : undefined}
                     onChange={(e) => setParam(p.name, e.target.value === "" ? "" : Number(e.target.value))} />
            )}
          </div>
        ))}
        <div className="field">
          <label htmlFor={`s${step.key}-host`}>Máy</label>
          <CustomSelect id={`s${step.key}-host`} value={step.host} onChange={(v) => onChange({ host: v })} options={hosts} />
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor={`s${step.key}-after`}>Bắt đầu sau (giây)</label>
          <input id={`s${step.key}-after`} type="number" min={0} max={1800} value={step.start_after_s} aria-invalid={!!err("start_after_s")} aria-describedby={err("start_after_s") ? `s${step.key}-err` : undefined}
                 onChange={(e) => onChange({ start_after_s: Number(e.target.value) })} />
        </div>
        <div className="field">
          <label htmlFor={`s${step.key}-hold`}>Giữ lỗi (giây, 30–{sc?.max_hold_s ?? 840})</label>
          <input id={`s${step.key}-hold`} type="number" min={30} max={sc?.max_hold_s ?? 840} value={step.hold_s} aria-invalid={!!err("hold_s")} aria-describedby={err("hold_s") ? `s${step.key}-err` : undefined}
                 onChange={(e) => onChange({ hold_s: Number(e.target.value) })} />
        </div>
      </div>
      <div id={`s${step.key}-err`}>{stepErrors.map(([k, msg]) => <p key={k} className="form-error" role="alert">{msg}</p>)}</div>
    </li>
  );
}

function PreviewCard({ steps, preview, checking }: { steps: Step[]; preview: StepsPreview | null; checking: boolean }) {
  const total = Math.max(0, ...steps.map((s) => s.start_after_s + s.hold_s));
  const mode = preview?.mode_hint;
  return (
    <Card title="Xem trước" sub={checking ? "Đang kiểm…" : preview ? "Hợp lệ (đã kiểm ở backend, chưa đụng VM)" : "Chưa hợp lệ: xem lỗi ở các bước"}>
      <div className="tpl-head" style={{ marginBottom: 8 }}>
        {mode && <><span className={`badge-sm mode-${mode}`}>{MODE_LABEL[mode]}</span><Help term="mode" /></>}
        <span className="muted">Tổng {mmss(preview?.total_s ?? total)} · {steps.length} bước</span>
      </div>
      {mode && <p className="muted hint" style={{ margin: "0 0 10px" }}>{MODE_HINT[mode]}</p>}
      <StepTimeline steps={steps.map((s, i) => ({ ...s, idx: i }))} total={total} label="Dòng thời gian kịch bản đang soạn" />
      {preview && (
        <table className="table" style={{ marginTop: 12 }} aria-label="Cảnh báo mong đợi từng bước">
          <thead><tr><th>#</th><th>Cảnh báo gốc <Help term="roles" /></th><th>Mong đợi kèm</th></tr></thead>
          <tbody>
            {preview.steps.map((s) => (
              <tr key={s.idx}><td>{s.idx + 1}</td><td><b>{s.root_alert}</b></td>
                <td className="muted">{s.expected_alerts.filter((a) => a !== s.root_alert).join(", ") || "—"}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
