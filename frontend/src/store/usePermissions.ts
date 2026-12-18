import { useFleetStatusCatalog } from './useFleetStatusCatalog';
import { create } from "zustand";
import { apiClient } from "../api/client";
import { useAppStore } from "./useAppStore";
import { operationalReportCodes } from "../../../backend/src/fleet-operations/operational-report-codes";
import { usesFixedUnitScope } from "../../../backend/src/permissions/permission-catalog";

export interface PermissionScreen {
  key: string;
  group: string;
  name: string;
  paths: string[];
  actions: string[];
  parent?: string | null;
  adminOnly?: boolean;
  actionLabels?: Partial<Record<string, string>>;
}
export interface PermissionAccess {
  assetStatuses?: Array<{ code: string; name: string }>;
  groupId: number | null;
  groupName?: string;
  groupCode?: string;
  isActive: boolean;
  permissions: Record<string, string[]> | null;
  screens: PermissionScreen[];
  actions: Record<string, string>;
  scopedGroupActions?: Record<string, Record<string, string[]>>;
}
interface PermissionState {
  userId: string;
  access: PermissionAccess | null;
  error: string;
  load: (userId: string) => Promise<void>;
}
let accessRequest = 0;
export const usePermissions = create<PermissionState>((set) => ({
  userId: "",
  access: null,
  error: "",
  load: async (userId) => {
    const requestId = ++accessRequest;
    try {
      const r = await apiClient.get("/permission-groups/access");
      if (requestId !== accessRequest || String(useAppStore.getState().currentUser?.id) !== userId) return;
      const { selectedKLH, selectedRegion, selectedManagementUnit, resetHeaderScope } = useAppStore.getState();
      if (usesFixedUnitScope(r.data.data.groupCode) && [selectedKLH, selectedRegion, selectedManagementUnit].some(value => value !== 'ALL'))
        resetHeaderScope();
      useFleetStatusCatalog.getState().setItems(r.data.data.assetStatuses || []);
      const previous = usePermissions.getState().access;
      set({ userId, access: r.data.data, error: "" });
      if (JSON.stringify(previous) !== JSON.stringify(r.data.data))
        window.dispatchEvent(new Event('operational-data-updated'));
    } catch {
      if (requestId === accessRequest && String(useAppStore.getState().currentUser?.id) === userId)
        set({
          userId,
          access: null,
          error: "Không tải được quyền sử dụng. Vui lòng tải lại.",
        });
    }
  },
}));
export function canUseScreen(screen: string, action = "view") {
  const current = useAppStore.getState().currentUser;
  if (["exceptionExplanations", "diaryCompliance"].includes(screen) && current?.role !== "SUPER_ADMIN" && !current?.permissionGroupId) return false;
  const { userId, access } = usePermissions.getState();
  if (screen === 'workplace') {
    if (action !== 'view' || !current || current.role === 'DRIVER') return false;
    if (current.role === 'SUPER_ADMIN' && !current.permissionGroupId) return !String(current.code || '').startsWith('QLTH-');
    return userId === String(current.id) && !!access?.groupId && access.isActive && !!access.permissions?.workplace?.includes('view');
  }
  if (userId !== String(useAppStore.getState().currentUser?.id) || !access)
    return !useAppStore.getState().currentUser?.permissionGroupId;
  if (!access.groupId) return true;
  if (access.groupCode === 'A04' && ['fleet', 'rental'].includes(screen) && action !== 'view') return false;
  return (
    access.isActive &&
    !!access.permissions?.[screen]?.includes("view") &&
    !!access.permissions?.[screen]?.includes(action)
  );
}
export function screenForPath(path: string) {
  const cleanPath = path.split('?')[0];
  return usePermissions
    .getState()
    .access?.screens.find((s) => s.parent !== undefined && s.paths.some((p) => new RegExp(p).test(cleanPath)))
    ?.key || usePermissions.getState().access?.screens.find((s) => s.paths.some((p) => new RegExp(p).test(cleanPath)))
    ?.key;
}
export function canUsePath(path: string, action = "view") {
  const cleanPath = path.split('?')[0];
  const user = useAppStore.getState().currentUser;
  const admin = user?.role === 'SUPER_ADMIN' && !String(user.code || '').startsWith('QLTH-');
  if (/^\/giai-trinh-ngoai-le(?:\/|$)/.test(cleanPath)) return canUseScreen("exceptionExplanations", action);
  if (/^\/phan-quyen(?:\/|$)/.test(cleanPath) && !admin) return false;
  const { access, userId } = usePermissions.getState();
  if (!access || userId !== String(useAppStore.getState().currentUser?.id))
    return false;
  if (/^\/workplace\/?$/.test(cleanPath)) return canUseScreen('workplace', action);
  if (/^\/doi-xe\/lich-su(?:-phan-xe)?$/.test(cleanPath)) {
    if (!user || !['SUPER_ADMIN', 'FARM_MANAGER', 'DISPATCHER'].includes(user.role) ||
        (!access.groupId && user.role !== 'SUPER_ADMIN')) return false;
    const allocationHistory = canUseScreen('menuAllocationHistory') && canUseScreen('allocation', action);
    return allocationHistory || (action === 'view' && canUseScreen('borrowing'));
  }
  if (!access.groupId) return true;
  if (cleanPath === '/bao-cao/hieu-qua-van-hanh' || cleanPath === '/bao-cao/tuan-thu-nhap-lieu') {
    const report = new URLSearchParams(path.split('?')[1] || '').get('report');
    if (report === 'gps') return canUseScreen('operationalReports', action) && operationalReportCodes(access.groupCode).includes('BC10');
    if (action === 'view') return canUseScreen('operationalReports') || (!report || report === 'tuan-thu') && canUseScreen('diaryCompliance');
  }
  if (cleanPath === '/giao-cong-viec/dot-cong-viec' && action === 'view') return canUseScreen('workAssignments') || canUseScreen('workPlans');
  if (cleanPath === '/doi-xe/ho-so-xe/bien-dong' || cleanPath === '/bao-cao/lich-su-xe') {
    const canReadProfile = canUseScreen('fleet') || canUseScreen('rental');
    return action === 'view' && canReadProfile &&
      (cleanPath === '/doi-xe/ho-so-xe/bien-dong' || canUseScreen('menuFleetHistory'));
  }
  const screen = screenForPath(cleanPath);
  const definition = access.screens.find(s => s.key === screen);
  if (definition?.adminOnly) return admin;
  return !!screen && (definition?.parent
    ? canUseScreen(screen, 'view') && canUseScreen(definition.parent, action)
    : canUseScreen(screen, action));
}

export function useHeaderUnitFilterOnly() {
  const isAdmin = useAppStore(state => state.currentUser?.role === 'SUPER_ADMIN');
  const isMechanizationSpecialist = usePermissions(state => state.access?.groupCode === 'A03');
  return isAdmin || isMechanizationSpecialist;
}

export function useGpsManagementAccess(action = 'edit') {
  const role = useAppStore(state => state.currentUser?.role);
  const access = usePermissions(state => state.access);
  return (role === 'SUPER_ADMIN' || role === 'DISPATCHER' || role === 'FARM_MANAGER' && access?.groupCode === 'A03') && canUseScreen('gps', action);
}
