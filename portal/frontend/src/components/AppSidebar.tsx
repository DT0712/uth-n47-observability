// Sidebar điều hướng bên trái dạng Datadog / Grafana Cloud.
// Hỗ trợ thu gọn (collapsed: chỉ hiện icon) và mở rộng (expanded: hiện icon + nhãn).
import { useState, useRef, useEffect } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  LayoutDashboard, Server, Activity, AlertOctagon, BookOpen, Flame, Sliders, Shield,
  ChevronLeft, ChevronRight, LogOut, KeyRound, Sun, Moon, Keyboard, X
} from "lucide-react";
import * as ep from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { usePolling } from "../hooks/usePolling";
import { Brand } from "./Logo";

const ITEMS = [
  { to: "/tong-quan", label: "Tổng quan", icon: LayoutDashboard },
  { to: "/may-dich-vu", label: "Máy & dịch vụ", icon: Server },
  { to: "/uptime", label: "Điểm cuối & SLA", icon: Activity },
  { to: "/su-co", label: "Sự cố", icon: AlertOctagon },
  { to: "/runbook", label: "Runbook", icon: BookOpen },
  { to: "/kich-ban-loi", label: "Kịch bản lỗi", icon: Flame },
  { to: "/nguong", label: "Ngưỡng", icon: Sliders },
  { to: "/quan-tri", label: "Quản trị", icon: Shield, admin: true },
];

export function AppSidebar({
  collapsed,
  onToggle,
  theme = "light",
  onToggleTheme,
  onOpenShortcuts,
  mobileOpen = false,
  onCloseMobile,
}: {
  collapsed: boolean;
  onToggle: () => void;
  theme?: "light" | "dark";
  onToggleTheme?: () => void;
  onOpenShortcuts?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}) {
  const { user, logout } = useAuth();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const initials = (user?.username ?? "?").slice(0, 2).toUpperCase();
  const health = usePolling(() => ep.getHealth(), [], 30000);

  // Đóng dropdown khi click ra ngoài
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    if (userMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [userMenuOpen]);

  const h = health.data;
  const healthText = !h ? "" : h.status === "ok" ? "Hệ thống sẵn sàng" : !h.database ? "Lỗi CSDL" : "Mất Prometheus";
  const healthDot = !h ? "unknown" : h.status === "ok" ? "up" : "down";

  return (
    <aside className={`app-sidebar ${collapsed ? "is-collapsed" : ""} ${mobileOpen ? "is-mobile-open" : ""}`}>
      {/* Đỉnh Sidebar: Logo + Nút Collapse */}
      <div className="sidebar-header">
        <NavLink to="/tong-quan" className="sidebar-brand-link" aria-label="Obslab Portal, về Tổng quan" onClick={onCloseMobile}>
          <Brand />
        </NavLink>
        <button
          type="button"
          className="sidebar-toggle-btn"
          onClick={onToggle}
          title={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
          aria-label={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
        <button
          type="button"
          className="sidebar-mobile-close"
          onClick={onCloseMobile}
          aria-label="Đóng menu"
        >
          <X size={16} />
        </button>
      </div>

      {/* Menu chính */}
      <nav className="sidebar-nav" aria-label="Menu chính">
        {ITEMS.filter((i) => !i.admin || user?.role === "admin").map((i) => {
          const Icon = i.icon;
          return (
            <NavLink
              key={i.to}
              to={i.to}
              className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`}
              title={collapsed ? i.label : undefined}
              onClick={onCloseMobile}
            >
              <Icon size={18} strokeWidth={1.5} className="sidebar-icon" />
              {!collapsed && <span className="sidebar-label">{i.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* Đáy Sidebar: Trạng thái hệ thống + Tiện ích + Tài khoản người dùng */}
      <div className="sidebar-footer">
        {h && (
          <div
            className="sidebar-health"
            role="status"
            title={`${healthText} · API v${h.version} · DB: ${h.database ? "OK" : "Lỗi"} · Prometheus: ${h.prometheus ? "OK" : "Lỗi"}`}
          >
            <span className={`dot ${healthDot}`} aria-hidden="true" />
            <span className="sidebar-health-text">{healthText}</span>
          </div>
        )}
        <div className="sidebar-tools">
          <button
            type="button"
            className="sidebar-tool-btn"
            onClick={onToggleTheme}
            title={theme === "dark" ? "Chuyển sang giao diện sáng (T)" : "Chuyển sang giao diện tối (T)"}
            aria-label="Đổi giao diện"
          >
            {theme === "dark" ? <Sun size={17} strokeWidth={1.5} /> : <Moon size={17} strokeWidth={1.5} />}
            {!collapsed && <span>{theme === "dark" ? "Sáng" : "Tối"}</span>}
          </button>
          <button
            type="button"
            className="sidebar-tool-btn"
            onClick={onOpenShortcuts}
            title="Bảng phím tắt (?)"
            aria-label="Phím tắt"
          >
            <Keyboard size={17} strokeWidth={1.5} />
            {!collapsed && <span>Phím tắt</span>}
          </button>
        </div>

        <div className="sidebar-user" ref={dropdownRef}>
          <button
            type="button"
            className="sidebar-user-btn"
            onClick={() => setUserMenuOpen((o) => !o)}
            aria-label="Tài khoản"
            aria-expanded={userMenuOpen}
            title={user?.username}
          >
            <span className="avatar avatar-sm">{initials}</span>
            {!collapsed && (
              <div className="sidebar-user-info">
                <span className="sidebar-username">{user?.username}</span>
                <span className="sidebar-user-role">{user?.role === "admin" ? "Quản trị viên" : "Vận hành"}</span>
              </div>
            )}
          </button>

          {userMenuOpen && (
            <div className="sidebar-user-dropdown" role="menu">
              <div className="dropdown-user-header">
                <div className="dropdown-username">{user?.username}</div>
                <div className="dropdown-role">{user?.role === "admin" ? "Quản trị viên" : "Vận hành"}</div>
              </div>
              <div className="dropdown-divider" />
              <button
                type="button"
                role="menuitem"
                className="user-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onToggleTheme?.();
                }}
              >
                {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
                <span>{theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="user-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenShortcuts?.();
                }}
              >
                <Keyboard size={15} />
                <span>Phím tắt nhanh (?)</span>
              </button>
              <div className="dropdown-divider" />
              <button
                type="button"
                role="menuitem"
                className="user-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  navigate("/doi-mat-khau");
                }}
              >
                <KeyRound size={15} />
                <span>Đổi mật khẩu</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="user-dropdown-item danger"
                onClick={() => void logout()}
              >
                <LogOut size={15} />
                <span>Đăng xuất</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
