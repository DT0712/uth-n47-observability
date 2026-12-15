// Theo dõi một media query CSS; môi trường không có matchMedia thì coi như không khớp (màn hình rộng).
import { useSyncExternalStore } from "react";

export const PHONE = "(max-width: 767px)";

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore((notify) => {
    const m = window.matchMedia?.(query);
    m?.addEventListener("change", notify);
    return () => m?.removeEventListener("change", notify);
  }, () => !!window.matchMedia?.(query).matches);
}
