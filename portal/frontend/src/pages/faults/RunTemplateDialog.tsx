// Hộp thoại chạy một mẫu kịch bản: tóm tắt, chọn chế độ (đo/khám phá), tùy chọn gỡ sớm, điều kiện đo từng máy,
// xác nhận khi lab thật. Gửi template_id: backend lấy bước từ mẫu và lưu bản chụp mẫu vào lần chạy.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import * as ep from "../../api/endpoints";
import { CustomSelect } from "../../components/CustomSelect";
import { Field, FormModal } from "../../components/Modal";
import { mmss } from "../../components/StepTimeline";
import { Help } from "../../components/Term";
import { useToast } from "../../components/Toast";
import { MODE_HINT, MODE_LABEL, runCaseName } from "../../format";
import { usePolling } from "../../hooks/usePolling";
import type { FaultRunDetail, FaultRunMode, FaultStepInput, FaultTemplate } from "../../types";
import { confirmBody, HostConfirm, hostsConfirmed, PreflightList } from "./Safety";

const DEFAULT_ABORT_SCORE = 70;  // từ đây là mức cao; khớp PORTAL_FAULT_ABORT_SCORE của backend
const FLOOR_SCORE = 70;  // sàn điểm khi người dùng mất dịch vụ; khớp FLOOR_SCORE ở services/fault_impact.py

/** Kịch bản dự kiến chạm sàn điểm: mất quá nửa trong 3 probe của lab (web:80, http://web/health, db:5432). Dừng nginx mất
 *  hai probe đầu; dừng demo-app chỉ mất /health nên phải trùng lúc với dừng postgresql mới đủ. */
export function hitsFloor(steps: FaultStepInput[]): boolean {
  const stops = (service: string) => steps.filter((s) => s.scenario === "service-stop" && s.params.service === service);
  return stops("nginx").length > 0 || stops("demo-app").some((a) => stops("postgresql").some((b) =>
    a.start_after_s < b.start_after_s + b.hold_s && b.start_after_s < a.start_after_s + a.hold_s));
}

function HostCheck({ host }: { host: string }) {
  const pf = usePolling(() => ep.getPreflight(host), [host], 10000);
  return <PreflightList host={host} pf={pf.data} error={pf.error} />;
}

/** rerun: chạy lại một lần chạy cũ (template dựng từ lần chạy đó): điền sẵn tùy chọn cũ và gửi rerun_of thay cho template_id. */
export function RunTemplateDialog({ template, simulated, rerun, onClose }: {
  template: FaultTemplate; simulated: boolean | undefined; rerun?: FaultRunDetail; onClose: () => void;
}) {
  const pv = template.preview;
  const [mode, setMode] = useState<FaultRunMode>(rerun?.mode ?? pv?.mode_hint ?? "explore");
  const [stopOnAlert, setStopOnAlert] = useState(rerun?.stop_on_alert ?? true);
  const [linger, setLinger] = useState(rerun?.linger_s ?? 30);
  const [requireClean, setRequireClean] = useState(false);
  const [note, setNote] = useState(rerun ? `Chạy lại #${rerun.id}` : "");
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [autoAbort, setAutoAbort] = useState(!(rerun?.mode === "explore" && rerun.abort_score === null));
  const [abortScore, setAbortScore] = useState(rerun?.abort_score ?? DEFAULT_ABORT_SCORE);
  const willAbort = mode === "explore" && autoAbort && abortScore <= FLOOR_SCORE && hitsFloor(template.steps);
  const navigate = useNavigate();
  const toast = useToast();

  async function submit() {
    if (!pv) throw new Error("Mẫu không còn hợp lệ, hãy sửa lại trước khi chạy.");
    if (simulated === undefined) throw new Error("Backend chưa cho biết chế độ chạy (bản cũ): không chạy để tránh gây lỗi thật.");
    if (simulated === false && !hostsConfirmed(pv.hosts, typed)) {
      throw new Error(`Lab thật: gõ đúng tên máy ${pv.hosts.map((h) => `"${h}"`).join(", ")} trước khi chạy.`);
    }
    const run = await ep.startRun({
      ...(rerun ? { rerun_of: rerun.id } : { template_id: template.id }), mode, stop_on_alert: stopOnAlert, linger_s: linger, require_clean: requireClean,
      ...(mode === "explore" ? { abort_score: autoAbort ? abortScore : null } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...confirmBody(simulated, pv.hosts, typed),
    });
    toast.success(`Đã chạy lần #${run.id}: ${runCaseName(run)}`);
    navigate(`/kich-ban-loi/${run.id}`);
  }

  return (
    <FormModal title={`Chạy: ${template.name}`} submitLabel="Chạy" onSubmit={submit} onClose={onClose}>
      {!pv ? <p className="form-error">Mẫu không còn hợp lệ, hãy sửa lại trước khi chạy.</p> : (
        <>
          <p className="dialog-desc">
            {pv.steps.length} bước trên {pv.hosts.join(", ")} · tổng {mmss(pv.total_s)} · máy được khóa suốt lần chạy.
          </p>
          <Field id="run-mode" label="Chế độ" help="mode" hint={MODE_HINT[mode]}>
            <CustomSelect id="run-mode" value={mode} onChange={(v) => setMode(v as FaultRunMode)}
                          options={[{ value: "measure", label: `${MODE_LABEL.measure} (measure)`, disabled: !pv.measure_ok },
                                    { value: "explore", label: `${MODE_LABEL.explore} (explore)` }]} />
          </Field>
          <div className="form-row">
            <Field id="run-linger" label="Giữ thêm sau cảnh báo gốc (giây)">
              <input id="run-linger" type="number" min={0} max={120} value={linger} onChange={(e) => setLinger(Number(e.target.value))} />
            </Field>
          </div>
          <div className="actions" style={{ marginBottom: 10 }}>
            <label className="check"><input type="checkbox" checked={stopOnAlert} onChange={(e) => setStopOnAlert(e.target.checked)} /> Gỡ sớm từng bước khi đã nhận cảnh báo gốc của bước</label>
            <label className="check"><input type="checkbox" checked={requireClean} onChange={(e) => setRequireClean(e.target.checked)} /> Chỉ chạy khi điều kiện đo đạt</label>
          </div>
          {mode === "explore" && (
            <div className="notice info" role="group" aria-label="Tự hủy theo ảnh hưởng">
              <label className="check"><input type="checkbox" checked={autoAbort} onChange={(e) => setAutoAbort(e.target.checked)} /> Tự hủy khi điểm ảnh hưởng người dùng đạt ngưỡng</label> <Help term="impact" />
              {autoAbort && (
                <Field id="run-abort-score" label="Ngưỡng điểm (1–100)" help="floor">
                  <input id="run-abort-score" type="number" min={1} max={100} required value={abortScore}
                         onChange={(e) => setAbortScore(Number(e.target.value))} />
                </Field>
              )}
              {willAbort && (
                <div className="notice warn" role="alert" style={{ marginTop: 8 }}>
                  <b>Kịch bản này dự kiến sẽ tự hủy ngay vì chạm sàn điểm 70.</b> Đặt ngưỡng trên 70 hoặc tắt tự hủy nếu muốn quan sát tới cùng.
                </div>
              )}
            </div>
          )}
          <Field id="run-note" label="Ghi chú (tùy chọn)">
            <input id="run-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {pv.hosts.map((h) => <HostCheck key={h} host={h} />)}
          {simulated === false && <HostConfirm hosts={pv.hosts} typed={typed} onChange={setTyped} />}
        </>
      )}
    </FormModal>
  );
}
