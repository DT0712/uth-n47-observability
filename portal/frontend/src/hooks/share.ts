// Giữ lại tham chiếu cũ cho những phần dữ liệu không đổi giữa hai lần tải. Backend trả JSON mới mỗi 3 s nhưng nội dung
// thường y hệt: giữ tham chiếu thì setState không vẽ lại trang, memo/useMemo của biểu đồ và thẻ cũng không chạy lại.

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Trả `prev` nếu `next` giống hệt về nội dung; khác thì trả bản mới, trong đó nhánh nào không đổi vẫn là nhánh cũ. */
export function share<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (!isObject(prev) || !isObject(next) || Array.isArray(prev) !== Array.isArray(next)) return next;
  const a = prev as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  const keys = Object.keys(b);
  let same = Object.keys(a).length === keys.length;
  const out: Record<string, unknown> = Array.isArray(next) ? ([] as unknown as Record<string, unknown>) : {};
  for (const k of keys) {
    out[k] = share(a[k], b[k]);
    if (!(k in a) || !Object.is(out[k], a[k])) same = false;
  }
  return (same ? prev : out) as T;
}
