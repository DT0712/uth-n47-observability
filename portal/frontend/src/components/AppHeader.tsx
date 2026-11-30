// Thanh menu ngang: tên portal, các mục (mục đang chọn là nút viên thuốc), ô người dùng ở góc phải.
import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { LayoutDashboard, Server, AlertOctagon, BookOpen, Flame, Sliders, Shield } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { Brand } from "./Logo";

const ITEMS = [
  { to: "/tong-quan", label: "Tổng quan", icon: LayoutDashboard },
  { to: "/may-dich-vu", label: "Máy & dịch vụ", icon: Server },
  { to: "/su-co", label: "Sự cố", icon: AlertOctagon },
  { to: "/runbook", label: "Runbook", icon: BookOpen },
  { to: "/kich-ban-loi", label: "Kịch bản lỗi", icon: Flame },
  { to: "/nguong", label: "Ngưỡng", icon: Sliders },
  { to: "/quan-tri", label: "Quản trị", icon: Shield, admin: true },
];

export function AppHeader() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const initials = (user?.username ?? "?").slice(0, 2).toUpperCase();
  return (
    <header className="app-header">
      <NavLink to="/tong-quan" className="brand-link" aria-label="Obslab Portal, về Tổng quan"><Brand /></NavLink>
      <nav className="nav" aria-label="Menu chính">
        {ITEMS.filter((i) => !i.admin || user?.role === "admin").map((i) => {
          const Icon = i.icon;
          return (
            <NavLink key={i.to} to={i.to} className={({ isActive }) => (isActive ? "active" : undefined)}>
              <Icon size={15} strokeWidth={1.5} className="nav-icon" />
              <span>{i.label}</span>
            </NavLink>
          );
        })}
      </nav>
      <div className="user-menu">
        <button className="avatar" aria-label="Tài khoản" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {initials}
        </button>
        {open && (
          <div className="user-dropdown" role="menu">
            <div className="who">
              <b>{user?.username}</b>
              <small>{user?.role === "admin" ? "Quản trị viên" : "Vận hành"}</small>
            </div>
            <button role="menuitem" onClick={() => { setOpen(false); navigate("/doi-mat-khau"); }}>
              Đổi mật khẩu
            </button>
            <button role="menuitem" onClick={() => void logout()}>
              Đăng xuất
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
