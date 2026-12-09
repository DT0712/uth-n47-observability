// Gọi lại một hàm lấy dữ liệu mỗi `intervalMs` (mặc định 15 s = chu kỳ scrape) và khi `deps` đổi.
// Tạm dừng khi tab trình duyệt ẩn và tải lại ngay khi quay lại tab hoặc bấm phím tắt R (obslab:refresh).
import { useCallback, useEffect, useRef, useState } from "react";

export const REFRESH_EVENT = "obslab:refresh";

export interface Polled<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  /** Thời điểm lần lấy dữ liệu thành công gần nhất (ms, giờ trình duyệt). */
  updatedAt: number | null;
  refresh: () => void;
}

export function usePolling<T>(fetcher: () => Promise<T>, deps: unknown[], intervalMs = 15000): Polled<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  const seq = useRef(0);

  const run = useCallback(() => {
    const id = ++seq.current;
    fetchRef
      .current()
      .then((d) => {
        if (id === seq.current) {
          setData(d);
          setError(null);
          setUpdatedAt(Date.now());
        }
      })
      .catch((e: Error) => id === seq.current && setError(e))
      .finally(() => id === seq.current && setLoading(false));
  }, []);

  useEffect(() => {
    setLoading(true);
    run();
    const t = window.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        run();
      }
    }, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    window.addEventListener(REFRESH_EVENT, run);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(REFRESH_EVENT, run);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, intervalMs, run]);

  return { data, error, loading, updatedAt, refresh: run };
}
