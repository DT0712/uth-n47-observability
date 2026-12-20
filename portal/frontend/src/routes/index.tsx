// Bảng đường dẫn -> màn hình. RequireAuth chặn người chưa đăng nhập; RequireRole ẩn trang admin với operator
// (chỉ để ẩn giao diện — quyền thật luôn được kiểm ở backend).
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { AppSidebar } from "../components/AppSidebar";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { NocLayer } from "../components/NocLayer";
import { ShortcutsModal } from "../components/ShortcutsModal";
import { SkeletonText } from "../components/Skeleton";
import { useGlobalShortcuts } from "../hooks/useGlobalShortcuts";
import { useTheme } from "../hooks/useTheme";
import { AdminPage } from "../pages/AdminPage";
import { ChangePasswordPage } from "../pages/ChangePasswordPage";
import { FaultRunPage, FaultsPage } from "../pages/FaultsPage";
import { EmergencyStopDialog, openEmergencyStop } from "../pages/faults/Safety";
import { ComparePage } from "../pages/faults/ComparePage";
import { RunReportPage } from "../pages/faults/RunReport";
import { StatsPage } from "../pages/faults/StatsPage";
import { LibraryPage } from "../pages/faults/LibraryPage";
import { TemplateEditorPage } from "../pages/faults/TemplateEditorPage";
import { HostDetailPage, HostListPage, ServiceDetailPage } from "../pages/HostsPage";
import { IncidentDetailPage } from "../pages/IncidentDetailPage";
import { IncidentListPage } from "../pages/IncidentListPage";
import { IncidentStatsPage } from "../pages/IncidentStatsPage";
import { LoginPage } from "../pages/LoginPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { OverviewPage } from "../pages/OverviewPage";
import { RunbookPage } from "../pages/RunbookPage";
import { ThresholdsPage } from "../pages/ThresholdsPage";
import { usePresent } from "../display";
import { PHONE, useMediaQuery } from "../hooks/useMediaQuery";
import type { Role } from "../types";

function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  const present = usePresent();
  const { theme, toggleTheme } = useTheme();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    return localStorage.getItem("obslab_sidebar_collapsed") === "true";
  });

  // Điện thoại: menu luôn thu gọn, mở ra thì nằm đè lên trang và tự đóng khi chuyển trang; không đổi lựa chọn đã nhớ ở máy tính
  const phone = useMediaQuery(PHONE);
  const [phoneMenu, setPhoneMenu] = useState(false);
  useEffect(() => setPhoneMenu(false), [location.pathname]);

  const toggleSidebar = () => {
    if (phone) return setPhoneMenu((v) => !v);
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
    onEmergencyStop: user?.role === "admin" ? openEmergencyStop : undefined,
  });

  if (!ready) return <div className="page"><SkeletonText lines={4} label="Đang tải" /></div>;
  if (!user) return <Navigate to="/dang-nhap" replace state={{ from: location.pathname + location.search }} />;
  return (
    <div className="app-layout">
      <div className="header-shell">
        <AppSidebar
          collapsed={phone ? !phoneMenu : collapsed}
          onToggle={toggleSidebar}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />
      </div>
      <div className="app-content">
        {present && <NocLayer />}
        <ErrorBoundary resetKey={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </div>
      {user.role === "admin" && <EmergencyStopDialog />}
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
        <Route path="/su-co" element={<IncidentListPage />} />
        <Route path="/su-co/:id" element={<IncidentDetailPage />} />
        <Route path="/thong-ke-su-co" element={<IncidentStatsPage />} />
        <Route path="/runbook" element={<RunbookPage />} />
        <Route path="/kich-ban-loi" element={<FaultsPage />} />
        <Route path="/kich-ban-loi/:id" element={<FaultRunPage />} />
        <Route path="/kich-ban-loi/:id/bao-cao" element={<RunReportPage />} />
        <Route path="/kich-ban-loi/thong-ke" element={<StatsPage />} />
        <Route path="/kich-ban-loi/so-sanh" element={<ComparePage />} />
        <Route path="/kich-ban-loi/thu-vien" element={<LibraryPage />} />
        <Route path="/kich-ban-loi/thu-vien/moi" element={<RequireRole role="admin"><TemplateEditorPage /></RequireRole>} />
        <Route path="/kich-ban-loi/thu-vien/:id/sua" element={<RequireRole role="admin"><TemplateEditorPage /></RequireRole>} />
        <Route path="/nguong" element={<ThresholdsPage />} />
        <Route path="/quan-tri" element={<RequireRole role="admin"><AdminPage /></RequireRole>} />
        <Route path="/doi-mat-khau" element={<ChangePasswordPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
