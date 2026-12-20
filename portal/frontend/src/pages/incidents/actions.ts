// Thao tác trên danh sách sự cố với cập nhật lạc quan: bảng đổi ngay khi bấm, backend từ chối thì trả lại như cũ kèm toast.
// Điều kiện hiện nút theo đúng BR-01, BR-10, BR-11; backend vẫn là nơi quyết định.
import { useCallback, useEffect, useMemo, useState } from "react";
import * as ep from "../../api/endpoints";
import { useToast } from "../../components/Toast";
import type { BulkResult, IncidentSummary, UserRef } from "../../types";

export const canAck = (i: IncidentSummary) => i.status === "open";
/** Sự cố đang mở thì "Xác nhận" đã nhận luôn người phụ trách, nên chỉ cần nút này khi đã xác nhận mà chưa có người. */
export const canClaim = (i: IncidentSummary) => i.status !== "closed" && i.status !== "open" && !i.assignee;
export const canClose = (i: IncidentSummary) => i.status !== "closed" && (!i.firing || i.is_false_positive);
export const canMarkFalsePositive = (i: IncidentSummary) => i.status !== "closed" && !i.is_false_positive;

type Patch = Partial<IncidentSummary>;
const stamp = () => new Date().toISOString();
const assignPatch = (i: IncidentSummary, user: UserRef): Patch =>
  ({ assignee: user, ...(i.status === "open" ? { status: "acknowledged" as const, acknowledged_at: stamp() } : {}) });
const closePatch = (): Patch => ({ status: "closed", closed_at: stamp() });

export type BulkRequest =
  | { action: "acknowledge" } | { action: "close"; conclusion: string }
  | { action: "assign"; user: UserRef } | { action: "false_positive"; reason: string };
const BULK_VERB = { acknowledge: "xác nhận", close: "đóng", assign: "giao", false_positive: "đánh dấu báo giả" };

const message = (e: unknown) => (e instanceof Error ? e.message : "lỗi không xác định");

/** items: dữ liệu vừa tải (đổi tham chiếu mỗi lần tải xong); refresh: tải lại danh sách và số liệu. */
export function useIncidentActions(items: IncidentSummary[] | undefined, me: UserRef | null, refresh: () => void) {
  const toast = useToast();
  // done: backend đã nhận, chỉ còn chờ danh sách mới về là bỏ bản vá
  const [patches, setPatches] = useState<Map<number, { patch: Patch; done: boolean }>>(new Map());
  useEffect(() => setPatches((old) => {
    const left = [...old].filter(([, p]) => !p.done);
    return left.length === old.size ? old : new Map(left);
  }), [items]);

  const apply = (list: [number, Patch][]) => setPatches((old) => new Map([...old, ...list.map(([id, patch]) => [id, { patch, done: false }] as const)]));
  const finish = (ok: number[], failed: number[]) => setPatches((old) => {
    const next = new Map(old);
    ok.forEach((id) => { const p = next.get(id); if (p) next.set(id, { ...p, done: true }); });
    failed.forEach((id) => next.delete(id));
    return next;
  });

  /** inDialog: lỗi trả về cho hộp thoại hiện tại chỗ (giữ nguyên chữ đã nhập) thay vì toast. */
  async function one(inc: IncidentSummary, patch: Patch, call: () => Promise<unknown>, ok: string, inDialog = false) {
    apply([[inc.id, patch]]);
    try {
      await call();
      finish([inc.id], []);
      toast.success(ok);
    } catch (e) {
      finish([], [inc.id]);
      if (inDialog) throw e;
      toast.error(`Sự cố #${inc.id}: ${message(e)}`);
    } finally {
      refresh();
    }
  }

  async function bulk(list: IncidentSummary[], req: BulkRequest): Promise<BulkResult> {
    const patchOf = (i: IncidentSummary): Patch | null =>
      req.action === "acknowledge" ? (canAck(i) && me ? assignPatch(i, i.assignee ?? me) : null)
        : req.action === "assign" ? assignPatch(i, req.user)
          : req.action === "false_positive" ? { is_false_positive: true }
            : canClose(i) ? closePatch() : null;
    const ids = list.map((i) => i.id);
    apply(list.flatMap((i) => { const p = patchOf(i); return p ? [[i.id, p] as [number, Patch]] : []; }));
    try {
      const { action, ...rest } = req;
      const r = await ep.bulkIncidents(action, ids, "user" in rest ? { user_id: rest.user.id } : rest);
      const ok = r.results.filter((x) => x.outcome === "ok").map((x) => x.id);
      finish(ok, ids.filter((id) => !ok.includes(id)));
      const text = `Đã ${BULK_VERB[action]} ${r.succeeded} sự cố${r.skipped ? `, bỏ qua ${r.skipped}` : ""}${r.failed ? `, ${r.failed} không thực hiện được` : ""}`;
      (r.failed ? toast.error : toast.success)(text);
      return r;
    } catch (e) {
      finish([], ids);
      throw e;
    } finally {
      refresh();
    }
  }

  const shown = useMemo(() => (items ?? []).map((i) => {
    const p = patches.get(i.id);
    return p ? { ...i, ...p.patch } : i;
  }), [items, patches]);
  const pending = useCallback((id: number) => patches.get(id)?.done === false, [patches]);

  return {
    items: shown, pending, bulk,
    acknowledge: (i: IncidentSummary) => one(i, me ? assignPatch(i, i.assignee ?? me) : {}, () => ep.acknowledge(i.id), `Đã xác nhận sự cố #${i.id}`),
    claim: (i: IncidentSummary) => (me ? one(i, assignPatch(i, me), () => ep.assignIncident(i.id, me.id), `Bạn đã nhận xử lý sự cố #${i.id}`) : Promise.resolve()),
    markFalsePositive: (i: IncidentSummary, reason: string) =>
      one(i, { is_false_positive: true }, () => ep.markFalsePositive(i.id, reason), `Đã đánh dấu sự cố #${i.id} là báo giả`, true),
    close: (i: IncidentSummary, conclusion: string) => one(i, closePatch(), () => ep.closeIncident(i.id, conclusion), `Đã đóng sự cố #${i.id}`, true),
  };
}
export type IncidentActions = ReturnType<typeof useIncidentActions>;
/** Thao tác cần nhập chữ nên mở hộp thoại. */
export type AskKind = "close" | "false_positive";
