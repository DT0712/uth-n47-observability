// Gọi lại một hàm lấy dữ liệu mỗi `intervalMs` (mặc định 15 s = chu kỳ scrape) và khi `deps` đổi.
import { useCallback, useEffect, useRef, useState } from "react";
import { share } from "./share";

/** Phát sự kiện này để mọi dữ liệu đang tự làm mới tải lại ngay (vd màn hình NOC vừa thấy sự cố mới). */
export const REFRESH_EVENT = "obslab:refresh";

export interface Polled<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  refresh: () => void;
}

export function usePolling<T>(fetcher: () => Promise<T>, deps: unknown[], intervalMs = 15000): Polled<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  const seq = useRef(0);

  const run = useCallback(() => {
    const id = ++seq.current;
    fetchRef
      .current()
      .then((d) => {
        if (id === seq.current) {
          setData((prev) => share(prev, d));  // dữ liệu không đổi: giữ tham chiếu cũ, không vẽ lại trang
          setError(null);
        }
      })
      .catch((e: Error) => id === seq.current && setError(e))
      .finally(() => id === seq.current && setLoading(false));
  }, []);

  useEffect(() => {
    setLoading(true);
    run();
    const t = window.setInterval(run, intervalMs);
    window.addEventListener(REFRESH_EVENT, run);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(REFRESH_EVENT, run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, intervalMs, run]);

  return { data, error, loading, refresh: run };
}
