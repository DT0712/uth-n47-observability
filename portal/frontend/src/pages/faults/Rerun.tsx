// "Chạy lại với cấu hình này": mở đúng hộp thoại chạy mẫu (preflight, xác nhận tên máy), điền sẵn cấu hình của lần chạy cũ.
// Backend lấy các bước từ lần chạy cũ (rerun_of) và kiểm lại toàn bộ như một lần chạy mới.
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import * as ep from "../../api/endpoints";
import { useToast } from "../../components/Toast";
import { runCaseName } from "../../format";
import type { FaultRunDetail, FaultTemplate } from "../../types";
import { RunTemplateDialog } from "./RunTemplateDialog";

export function RerunButton({ run }: { run: FaultRunDetail }) {
  const [open, setOpen] = useState<{ template: FaultTemplate; simulated: boolean | undefined } | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function prepare() {
    setBusy(true);
    try {
      const steps = (run.steps ?? []).map(({ scenario, host, params, start_after_s, hold_s }) => ({ scenario, host, params, start_after_s, hold_s }));
      // kiểm khô theo giới hạn hiện tại của lab (có thể đã đổi từ lần chạy cũ)
      const [preview, scenarios] = await Promise.all([ep.validateSteps(steps), ep.getScenarios()]);
      setOpen({
        simulated: scenarios[0]?.simulated,
        template: { id: run.id, name: `lại #${run.id} ${runCaseName(run)}`, description: null, tags: [], steps, is_builtin: false, version: 1,
                    created_by: null, created_at: run.requested_at, updated_at: run.requested_at, preview },
      });
    } catch (e) {
      toast.error(`Không chạy lại được cấu hình này: ${e instanceof Error ? e.message : "lỗi không xác định"}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="btn" disabled={busy} onClick={() => void prepare()}><RotateCcw size={15} aria-hidden="true" />Chạy lại với cấu hình này</button>
      {open && <RunTemplateDialog template={open.template} simulated={open.simulated} rerun={run} onClose={() => setOpen(null)} />}
    </>
  );
}
