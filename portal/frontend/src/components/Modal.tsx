// Hộp thoại có form tùy ý (thêm/sửa máy, dịch vụ, người dùng). Esc hoặc bấm nền để hủy.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../api/client";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { Help, type TermKey } from "./Term";

export function FormModal({ title, submitLabel, busyLabel = "Đang lưu…", danger = false, enterSubmits = true, onSubmit, onClose, children }: {
  title: string; submitLabel: string; busyLabel?: string; danger?: boolean; enterSubmits?: boolean; onSubmit: () => Promise<void>; onClose: () => void;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useDialogFocus<HTMLFormElement>();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // enterSubmits=false: Enter trong form không làm gì, chỉ bấm nút chính mới thực hiện (nút là type="button")
  function onFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (enterSubmits && !busy) void submit();
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.details?.length) {
        const d = err.details as { field?: string; message?: string }[];
        setError(`${err.message}: ${d.map((x) => `${x.field ?? ""} ${x.message ?? ""}`.trim()).join("; ")}`);
      } else {
        setError(err instanceof Error ? err.message : "Không lưu được");
      }
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={box} tabIndex={-1} className="dialog form-dialog" role="dialog" aria-modal="true" aria-label={title} onSubmit={onFormSubmit}>
        <h2>{title}</h2>
        {children}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>Hủy</button>
          <button type={enterSubmits ? "submit" : "button"} className={`btn ${danger ? "btn-emergency" : "btn-primary"}`} disabled={busy}
                  onClick={enterSubmits ? undefined : () => void submit()}>
            {busy ? busyLabel : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

export function Field({ id, label, hint, help, children }: { id: string; label: string; hint?: string; help?: TermKey; children: ReactNode }) {
  return (
    <div className="field">
      {help ? <div className="with-help"><label htmlFor={id}>{label}</label><Help term={help} /></div> : <label htmlFor={id}>{label}</label>}
      {children}
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
}
