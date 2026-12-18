import { ReactNode, useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAppStore } from "../../store/useAppStore";
import { canUsePath, usePermissions } from "../../store/usePermissions";
import { Button } from "../common/Button";

export function PermissionBoundary({ children }: { children: ReactNode }) {
  const userId = String(useAppStore((s) => s.currentUser?.id));
  const { access, error, load, userId: loadedId } = usePermissions();
  const { pathname, search } = useLocation();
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
  if (pathname === '/doi-xe/ho-so-xe/bien-dong' && params.has('vehicleId') && canUsePath('/bao-cao/lich-su-xe'))
    return <Navigate to={'/bao-cao/lich-su-xe' + search} replace />;
  if (pathname === '/doi-xe/lich-su-phan-xe')
    return <Navigate to={'/doi-xe/lich-su' + search} replace />;
  if (pathname === '/doi-xe/phan-xe' && transferId && /^\d+$/.test(transferId) && canUsePath('/doi-xe/lich-su'))
    return <Navigate to={'/doi-xe/lich-su' + search} replace />;
  if (!canUsePath(pathname)) {
    if (pathname === '/doi-xe/lich-su' && !transferId && /^[1-9]\d*$/.test(params.get('vehicleId') || '') &&
        canUsePath('/doi-xe/ho-so-xe/bien-dong'))
      return <Navigate to={'/doi-xe/ho-so-xe/bien-dong' + search} replace />;
    const landing = pathname === '/dashboard' &&
      ['/doi-xe/ho-so-xe', '/doi-xe/xe-thue', '/workplace', '/nhap-bao-cao-ngay'].find(path => canUsePath(path));
    if (landing) return <Navigate to={landing} replace />;
    return (
      <div role="alert" className="rounded-xl border bg-white p-6">
        <h1 className="text-lg font-bold">Chưa được cấp quyền màn hình</h1>
        <p className="mt-2 text-sm">
          Liên hệ Admin để được gán nhóm quyền phù hợp.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
