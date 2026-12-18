import { isWorkshopTicketPath, REPAIR_STAFF_GROUP, WORKSHOP_TICKET_TRACKING_ENABLED } from "../../../../backend/src/permissions/permission-catalog";
import { ReactNode, useEffect } from "react";
import { Navigate, useLocation, useMatch } from "react-router-dom";
import { useAppStore } from "../../store/useAppStore";
import { canUsePath, usePermissions } from "../../store/usePermissions";
import { Button } from "../common/Button";
import { reportScreenVisit, screenVisitPath } from "../../api/client";

function ScreenVisit({ path }: { path: string }) {
  useEffect(() => {
    // Let route redirects and StrictMode's initial cleanup settle before recording a visit.
    const timer = window.setTimeout(() => { void reportScreenVisit(path).catch(() => undefined); }, 0);
    return () => window.clearTimeout(timer);
  }, [path]);
  return null;
}

export function PermissionBoundary({ children, recordVisits }: { children: ReactNode; recordVisits?: boolean }) {
  const userId = String(useAppStore((s) => s.currentUser?.id));
  const { access, error, load, userId: loadedId } = usePermissions();
  const { pathname, search } = useLocation();
  const dashboard = useMatch('/dashboard');
  useEffect(() => {
    void load(userId);
    const refresh = () => void load(userId);
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("thaco_fleet_catalog_changed", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("thaco_refresh_current_page", refresh);
    window.addEventListener("thaco_permissions_changed", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("thaco_fleet_catalog_changed", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("thaco_refresh_current_page", refresh);
      window.removeEventListener("thaco_permissions_changed", refresh);
    };
  }, [userId, load]);
  if (!access || loadedId !== userId)
    return (
      <div role="status" className="p-6">
        {error || "Đang tải quyền sử dụng…"}
        {error && <Button onClick={() => void load(userId)}>Tải lại</Button>}
      </div>
    );
  const params = new URLSearchParams(search);
  const transferId = params.get('transferId');
  if (!dashboard && !WORKSHOP_TICKET_TRACKING_ENABLED && (isWorkshopTicketPath(pathname) || access.groupCode === REPAIR_STAFF_GROUP)) {
    const profile = ['/doi-xe/ho-so-xe', '/doi-xe/xe-thue'].find(path => canUsePath(path));
    if (profile) return <Navigate to={profile} replace />;
    return <div role="status" className="rounded-xl border bg-white p-6">Màn hình phiếu sửa chữa và bảo dưỡng đang tạm ẩn.</div>;
  }
  if (pathname === '/doi-xe/ho-so-xe/bien-dong' && params.has('vehicleId') && canUsePath('/bao-cao/lich-su-xe'))
    return <Navigate to={'/bao-cao/lich-su-xe' + search} replace />;
  if (pathname === '/doi-xe/lich-su-phan-xe')
    return <Navigate to={'/doi-xe/lich-su' + search} replace />;
  if (pathname === '/doi-xe/phan-xe' && transferId && /^\d+$/.test(transferId) && canUsePath('/doi-xe/lich-su'))
    return <Navigate to={'/doi-xe/lich-su' + search} replace />;
  const permissionPath = pathname === '/danh-muc/co-cau-don-vi' ? pathname + search : pathname;
  if (!canUsePath(permissionPath)) {
    if (pathname === '/doi-xe/lich-su' && !transferId && /^[1-9]\d*$/.test(params.get('vehicleId') || '') &&
        canUsePath('/doi-xe/ho-so-xe/bien-dong'))
      return <Navigate to={'/doi-xe/ho-so-xe/bien-dong' + search} replace />;
    return (
      <div role="alert" className="rounded-xl border bg-white p-6">
        <h1 className="text-lg font-bold">Chưa được cấp quyền màn hình</h1>
        <p className="mt-2 text-sm">
          Liên hệ Admin để được gán nhóm quyền phù hợp.
        </p>
      </div>
    );
  }
  return <>{children}{recordVisits && <ScreenVisit path={screenVisitPath(pathname, search)} />}</>;
}
