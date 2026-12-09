// Trang đăng nhập: nền ảnh phủ kín, thẻ 2 nửa (trái: giới thiệu + minh họa; phải: form). Dưới 900 px chỉ còn form.
// Lỗi hiện bằng tiếng Việt theo từng trường hợp: sai tài khoản (401), tạm khóa (429, đếm ngược theo Retry-After),
// mất kết nối hoặc máy chủ chưa sẵn sàng.
import { AlertTriangle, Eye, EyeOff, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { consumeSessionExpiredNotice, useAuth } from "../auth/AuthContext";
import { LoginIllustration } from "../components/LoginIllustration";
import { LogoMark } from "../components/Logo";
import { useTitle } from "../hooks/useTitle";

const REMEMBER_KEY = "obslab.rememberUser";
/** Dòng ghi nguồn ảnh nền (để trống thì không hiện). */
const BG_CREDIT = "";

function savedUser(): string {
  try {
    return localStorage.getItem(REMEMBER_KEY) ?? "";
  } catch {
    return "";
  }
}

function mmss(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function describe(err: unknown): string {
  if (!(err instanceof ApiError)) return "Không đăng nhập được. Thử lại sau.";
  if (err.status === 0) return "Mất kết nối tới máy chủ portal. Kiểm tra mạng hoặc VM monitor rồi thử lại.";
  if (err.status === 401) return "Sai tên đăng nhập hoặc mật khẩu, hoặc tài khoản đã bị khóa.";
  if (err.status === 422) return "Nhập đủ tên đăng nhập và mật khẩu.";
  if (err.status >= 500) return `Máy chủ portal chưa sẵn sàng (lỗi ${err.status}). Thử lại sau ít phút.`;
  return err.message;
}

export function LoginPage() {
  useTitle("Đăng nhập");
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const initialUser = useRef(savedUser()).current;
  const [username, setUsername] = useState(initialUser);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(initialUser !== "");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    consumeSessionExpiredNotice() ? "Phiên đăng nhập đã hết hạn hoặc tài khoản bị khóa. Vui lòng đăng nhập lại." : null,
  );
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const next = (location.state as { from?: string } | null)?.from ?? "/tong-quan";

  const wait = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - now) / 1000)) : 0;
  useEffect(() => {
    if (!lockedUntil) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [lockedUntil]);
  useEffect(() => {
    if (lockedUntil && wait === 0) {
      setLockedUntil(null);
      setError(null);
    }
  }, [lockedUntil, wait]);

  if (user) return <Navigate to={next} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || wait > 0) return;
    if (!username.trim() || !password) {
      setError("Nhập đủ tên đăng nhập và mật khẩu.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
      try {
        if (remember) localStorage.setItem(REMEMBER_KEY, username.trim());
        else localStorage.removeItem(REMEMBER_KEY);
      } catch {
        /* trình duyệt chặn lưu trữ: bỏ qua */
      }
      navigate(next, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        const secs = err.retryAfter ?? 300;
        setNow(Date.now());
        setLockedUntil(Date.now() + secs * 1000);
        setError("Đăng nhập sai quá nhiều lần nên tạm bị khóa.");
      } else {
        setError(describe(err));
      }
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);

  return (
    <main className="login-page">
      <div className="login-shell">
        <div className="login-card">
          <section className="login-hero" aria-label="Giới thiệu">
            <div className="login-hero-brand">
              <LogoMark size={40} />
              <span>Obslab <b>Portal</b></span>
            </div>
            <LoginIllustration />
            <div>
              <p className="login-slogan">Giám sát · Cảnh báo · Xử lý sự cố</p>
              <p className="login-tagline">Hệ thống giám sát máy chủ và trung tâm dữ liệu – Đề tài&nbsp;N4.7</p>
            </div>
          </section>

          <form className="login-form" onSubmit={submit} aria-label="Đăng nhập" noValidate>
            <h1>Đăng nhập</h1>
            <p className="sub">Dùng tài khoản được cấp để vào bảng điều khiển</p>

            <div className="field">
              <label htmlFor="username">Tên đăng nhập</label>
              <input id="username" autoComplete="username" value={username} required autoFocus={!initialUser}
                     onChange={(e) => setUsername(e.target.value)} onKeyUp={onKey} />
            </div>
            <div className="field">
              <label htmlFor="password">Mật khẩu</label>
              <div className="password-wrap">
                <input id="password" type={show ? "text" : "password"} autoComplete="current-password" value={password}
                       required autoFocus={!!initialUser} onChange={(e) => setPassword(e.target.value)}
                       onKeyUp={onKey} onKeyDown={onKey} aria-describedby={caps ? "caps-warning" : undefined} />
                <button type="button" className="password-toggle" onClick={() => setShow((v) => !v)}
                        aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"} aria-pressed={show}>
                  {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
              {caps && (
                <p className="caps-warning" id="caps-warning" role="status">
                  <AlertTriangle size={14} aria-hidden="true" /> Caps Lock đang bật
                </p>
              )}
            </div>

            <label className="check remember">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              Ghi nhớ tên đăng nhập
            </label>

            {error && (
              <p className="form-error" role="alert">
                {error}{wait > 0 && <> Thử lại sau <b>{mmss(wait)}</b>.</>}
              </p>
            )}

            <button className="btn-login" type="submit" disabled={busy || wait > 0}>
              {busy ? <><Loader2 size={18} className="spin" aria-hidden="true" /> Đang đăng nhập…</>
                : wait > 0 ? `Thử lại sau ${mmss(wait)}` : "Đăng nhập"}
            </button>
            <p className="login-forgot">Quên mật khẩu? Liên hệ quản trị viên.</p>
          </form>
        </div>

        {help && (
          <div className="login-help" role="region" aria-label="Trợ giúp đăng nhập">
            <p>Tài khoản do quản trị viên cấp (vai trò Quản trị hoặc Vận hành). Quên mật khẩu thì nhờ quản trị viên đặt lại.</p>
            <p>Sai 5 lần trong 5 phút thì bị tạm khóa 5 phút trên máy này; máy khác vẫn đăng nhập được.</p>
            <p>Phiên làm việc hết hạn sau 60 phút hoặc khi đóng tab.</p>
          </div>
        )}
        <footer className="login-footer">
          <button type="button" className="link-btn" aria-expanded={help} onClick={() => setHelp((v) => !v)}>Trợ giúp</button>
          <span aria-hidden="true">·</span>
          <span>© 2026 Nhóm N4.7 – UTH × VNPT</span>
          {BG_CREDIT && <span className="login-credit">{BG_CREDIT}</span>}
        </footer>
      </div>
    </main>
  );
}
