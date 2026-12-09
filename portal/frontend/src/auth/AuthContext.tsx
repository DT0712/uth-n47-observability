// Giữ token và người đang đăng nhập cho cả ứng dụng.
// Token nằm trong bộ nhớ + sessionStorage (đóng tab là mất) theo docs/02-thiet-ke/kien-truc-portal.md mục 3.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { setToken, setUnauthorizedHandler } from "../api/client";
import * as endpoints from "../api/endpoints";
import { useToast } from "../components/Toast";
import type { User } from "../types";

const KEY = "obslab.token";
const EXP_KEY = "obslab.expiresAt";
const EXPIRED_MSG_KEY = "obslab.sessionExpired";

interface AuthState {
  user: User | null;
  ready: boolean; // đã kiểm xong token cũ trong sessionStorage chưa
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

/** Lấy và xóa thông báo hết phiên để trang Đăng nhập hiển thị một lần. */
export function consumeSessionExpiredNotice(): boolean {
  try {
    const flag = window.sessionStorage.getItem(EXPIRED_MSG_KEY) === "1";
    if (flag) window.sessionStorage.removeItem(EXPIRED_MSG_KEY);
    return flag;
  } catch {
    return false;
  }
}

const AuthContext = createContext<AuthState | null>(null);

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const toast = useToast();

  const clear = useCallback(() => {
    setToken(null);
    storage()?.removeItem(KEY);
    storage()?.removeItem(EXP_KEY);
    setUser(null);
  }, []);

  const handleUnauthorized = useCallback(() => {
    try {
      storage()?.setItem(EXPIRED_MSG_KEY, "1");
    } catch {
      /* bỏ qua */
    }
    clear();
  }, [clear]);

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized); // token hết hạn hoặc tài khoản bị khóa -> về trang đăng nhập
    const saved = storage()?.getItem(KEY);
    if (!saved) {
      setReady(true);
      return;
    }
    setToken(saved);
    endpoints
      .me()
      .then(setUser)
      .catch(clear)
      .finally(() => setReady(true));
    return () => setUnauthorizedHandler(null);
  }, [clear, handleUnauthorized]);

  // Cảnh báo nhẹ trước khi phiên JWT hết hạn 5 phút
  useEffect(() => {
    if (!user) return;
    const exp = storage()?.getItem(EXP_KEY);
    if (!exp) return;
    const msLeft = new Date(exp).getTime() - Date.now();
    if (!Number.isFinite(msLeft) || msLeft <= 0) return;
    const warnIn = msLeft - 5 * 60 * 1000;
    if (warnIn <= 0) {
      toast.info("Phiên đăng nhập sắp hết hạn trong vài phút tới.");
      return;
    }
    const timer = window.setTimeout(() => {
      toast.info("Phiên đăng nhập còn khoảng 5 phút nữa sẽ hết hạn.");
    }, warnIn);
    return () => window.clearTimeout(timer);
  }, [user, toast]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await endpoints.login(username, password);
    setToken(res.access_token);
    storage()?.setItem(KEY, res.access_token);
    storage()?.setItem(EXP_KEY, res.expires_at);
    storage()?.removeItem(EXPIRED_MSG_KEY);
    setUser(res.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await endpoints.logout(); // chỉ để ghi nhật ký; JWT không thu hồi được
    } catch {
      /* bỏ qua */
    }
    clear();
  }, [clear]);

  const value = useMemo(() => ({ user, ready, login, logout }), [user, ready, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth phải nằm trong <AuthProvider>");
  return ctx;
}
