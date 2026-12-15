// Hộp thoại chọn người phụ trách (BR-10): dùng cho một sự cố ở trang chi tiết và cho nhiều sự cố ở danh sách.
import { useState } from "react";
import * as ep from "../api/endpoints";
import { usePolling } from "../hooks/usePolling";
import type { UserRef } from "../types";
import { FormModal } from "./Modal";
import { SkeletonText } from "./Skeleton";
import { Assignee } from "./Sla";

export function AssignDialog({ title, currentId, hint, withNote = false, onSubmit, onClose }: {
  title: string; currentId?: number; hint?: string; withNote?: boolean;
  onSubmit: (user: UserRef, note: string) => Promise<void>; onClose: () => void;
}) {
  const users = usePolling(() => ep.listAssignable(), [], 300000);
  const [picked, setPicked] = useState<number | null>(null);
  const [note, setNote] = useState("");
  return (
    <FormModal title={title} submitLabel="Giao" onClose={onClose}
               onSubmit={async () => {
                 const user = users.data?.find((u) => u.id === picked);
                 if (!user) throw new Error("Chọn một người");
                 await onSubmit(user, note.trim());
               }}>
      <div className="field">
        <label>Giao cho</label>
        {!users.data ? <SkeletonText lines={3} label="Đang tải danh sách người dùng" /> : (
          <div className="user-pick" role="radiogroup" aria-label="Người nhận">
            {users.data.map((u) => (
              <label key={u.id}>
                <input type="radio" name="assignee" checked={picked === u.id} onChange={() => setPicked(u.id)} disabled={u.id === currentId} />
                <Assignee user={u} />
                {u.id === currentId && <span className="muted">(đang phụ trách)</span>}
              </label>
            ))}
          </div>
        )}
        {hint && <small className="muted">{hint}</small>}
      </div>
      {withNote && (
        <div className="field">
          <label htmlFor="assign-note">Lời nhắn (không bắt buộc)</label>
          <textarea id="assign-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}
    </FormModal>
  );
}
