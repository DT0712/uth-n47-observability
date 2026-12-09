// Bảng đường dẫn -> màn hình (tách chunk theo route với React.lazy).
// RequireAuth chặn người chưa đăng nhập; RequireRole ẩn trang admin với operator (quyền thật kiểm ở backend).
import { Menu } from "lucide-react";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { AppSidebar } from "../components/AppSidebar";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { Brand } from "../components/Logo";
import { ShortcutsModal } from "../components/ShortcutsModal";
import { SkeletonText } from "../components/Skeleton";
import { useGlobalShortcuts } from "../hooks/useGlobalShortcuts";
import { useTheme } from "../hooks/useTheme";
import { LoginPage } from "../pages/LoginPage";
import type { Role } from "../types";

const OverviewPage = lazy(() => import("../pages/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const HostListPage = lazy(() => import("../pages/HostsPage").then((m) => ({ default: m.HostListPage })));
const HostDetailPage = lazy(() => import("../pages/HostsPage").then((m) => ({ default: m.HostDetailPage })));
const ServiceDetailPage = lazy(() => import("../pages/HostsPage").then((m) => ({ default: m.ServiceDetailPage })));
const UptimePage = lazy(() => import("../pages/UptimePage").then((m) => ({ default: m.UptimePage })));
const IncidentListPage = lazy(() => import("../pages/IncidentListPage").then((m) => ({ default: m.IncidentListPage })));
const IncidentDetailPage = lazy(() => import("../pages/IncidentDetailPage").then((m) => ({ default: m.IncidentDetailPage })));
const RunbookPage = lazy(() => import("../pages/RunbookPage").then((m) => ({ default: m.RunbookPage })));
const FaultsPage = lazy(() => import("../pages/FaultsPage").then((m) => ({ default: m.FaultsPage })));
const FaultRunPage = lazy(() => import("../pages/FaultsPage").then((m) => ({ default: m.FaultRunPage })));
const ThresholdsPage = lazy(() => import("../pages/ThresholdsPage").then((m) => ({ default: m.ThresholdsPage })));
const AdminPage = lazy(() => import("../pages/AdminPage").then((m) => ({ default: m.AdminPage })));
const ChangePasswordPage = lazy(() => import("../pages/ChangePasswordPage").then((m) => ({ default: m.ChangePasswordPage })));
const NotFoundPage = lazy(() => import("../pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })));

function PageFallback() {
  return (
    <div className="page">
      <SkeletonText lines={6} label="Đang tải trang" />
    </div>
  );
}

function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    return localStorage.getItem("obslab_sidebar_collapsed") === "true";
  });

  const toggleSidebar = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("obslab_sidebar_collapsed", String(next));
      return next;
    });
  };

  useGlobalShortcuts({
    onToggleTheme: toggleTheme,
    onToggleSidebar: toggleSidebar,
    onOpenShortcuts: () => setShortcutsOpen(true),
  });

  if (!ready) return <PageFallback />;
  if (!user) return <Navigate to="/dang-nhap" replace state={{ from: location.pathname + location.search }} />;
  return (
    <div className="app-layout">
      <div className="mobile-bar">
        <Brand />
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={() => setMobileOpen(true)}
          aria-label="Mở menu điều hướng"
        >
          <Menu size={18} strokeWidth={1.5} />
        </button>
      </div>
      {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-hidden="true" />}
      <AppSidebar
        collapsed={collapsed}
        onToggle={toggleSidebar}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="app-content">
        <ErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </div>
      <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user } = useAuth();
  return user?.role === role ? <>{children}</> : <Navigate to="/tong-quan" replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/dang-nhap" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Navigate to="/tong-quan" replace />} />
        <Route path="/tong-quan" element={<OverviewPage />} />
        <Route path="/may-dich-vu" element={<HostListPage />} />
        <Route path="/may-dich-vu/:id" element={<HostDetailPage />} />
        <Route path="/may-dich-vu/dich-vu/:id" element={<ServiceDetailPage />} />
        <Route path="/uptime" element={<UptimePage />} />
        <Route path="/su-co" element={<IncidentListPage />} />
        <Route path="/su-co/:id" element={<IncidentDetailPage />} />
        <Route path="/runbook" element={<RunbookPage />} />
        <Route path="/kich-ban-loi" element={<FaultsPage />} />
        <Route path="/kich-ban-loi/:id" element={<FaultRunPage />} />
        <Route path="/nguong" element={<ThresholdsPage />} />
        <Route path="/quan-tri" element={<RequireRole role="admin"><AdminPage /></RequireRole>} />
        <Route path="/doi-mat-khau" element={<ChangePasswordPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}