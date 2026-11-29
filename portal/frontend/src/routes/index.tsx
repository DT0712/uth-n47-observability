// Bảng đường dẫn -> màn hình. RequireAuth chặn người chưa đăng nhập; RequireRole ẩn trang admin với operator
// (chỉ để ẩn giao diện — quyền thật luôn được kiểm ở backend).
import type { ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { AppHeader } from "../components/AppHeader";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { NocLayer } from "../components/NocLayer";
import { SkeletonText } from "../components/Skeleton";
import { AdminPage } from "../pages/AdminPage";
import { ChangePasswordPage } from "../pages/ChangePasswordPage";
import { FaultRunPage, FaultsPage } from "../pages/FaultsPage";
import { HostDetailPage, HostListPage, ServiceDetailPage } from "../pages/HostsPage";
import { IncidentDetailPage } from "../pages/IncidentDetailPage";
import { IncidentListPage } from "../pages/IncidentListPage";
import { LoginPage } from "../pages/LoginPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { OverviewPage } from "../pages/OverviewPage";
import { RunbookPage } from "../pages/RunbookPage";
import { ThresholdsPage } from "../pages/ThresholdsPage";
import { usePresent } from "../display";
import type { Role } from "../types";

function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  const present = usePresent();
  if (!ready) return <div className="page"><SkeletonText lines={4} label="Đang tải" /></div>;
  if (!user) return <Navigate to="/dang-nhap" replace state={{ from: location.pathname + location.search }} />;
  return (
    <>
      <div className="header-shell"><AppHeader /></div>
      {present && <NocLayer />}
      <ErrorBoundary resetKey={location.pathname}>
        <Outlet />
      </ErrorBoundary>
    </>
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
