import { useFleetStatusCatalog } from './useFleetStatusCatalog';
import { create } from "zustand";
import { apiClient } from "../api/client";
import { useAppStore } from "./useAppStore";
import { operationalReportCodes } from "../../../backend/src/fleet-operations/operational-report-codes";
import { blockedCatalogAction, adminOnlyGrant, canPauseFleetAsset, isFleetAdmin, isFleetKmzAdmin, receivesDailyWorkNotices } from "../../../backend/src/permissions/permission-catalog";
import { IT_GROUP, IT_GROUP_ACTIONS, GPS_KMZ_UPLOAD, ADMIN_GPS_MENUS, isGpsKmzUploadGroup, isMechanicalRoleDelegator, MECHANICAL_PERSONNEL_ROLES, REPAIR_STAFF_GROUP, REPAIR_STAFF_ACTIONS, REPAIR_TRACKING_PATH, PermissionAction, allowsVehicleRequestAction, usesFixedUnitScope } from "../../../backend/src/permissions/permission-catalog";

export const MECHANICAL_PERSONNEL_PATH = '/danh-muc/co-cau-don-vi?tab=managers';
export const WORK_BATCH_ACCESS = {
  path: '/giao-cong-viec/dot-cong-viec',
  viewAnyOf: ['workPlans', 'workAssignments'],
} as const;

export interface PermissionScreen {
  key: string;
  group: string;
  name: string;
  paths: string[];
  actions: string[];
  parent?: string | null;
  adminOnly?: boolean;
  administrative?: boolean;
  actionLabels?: Partial<Record<string, string>>;
  operationNote?: string;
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
      if ((usesFixedUnitScope(r.data.data.groupCode) || r.data.data.groupCode === REPAIR_STAFF_GROUP) && [selectedKLH, selectedRegion, selectedManagementUnit].some(value => value !== 'ALL'))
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
  if (isFleetAdmin(current)) return screen !== 'workplace' || action === 'view';
  if (blockedCatalogAction(usePermissions.getState().access?.groupCode, screen, action) || adminOnlyGrant(screen, action, usePermissions.getState().access?.groupCode) || ADMIN_GPS_MENUS.has(screen)) return false;
  if (current?.code?.startsWith('QLTH-') && (screen.startsWith('menuAdmin') || screen === 'employeeHrmSync')) return false;
  if (current?.application === 'FLEET' && !current.permissionGroupId && !usePermissions.getState().access?.groupId) return false;
  if (["exceptionExplanations", "diaryCompliance"].includes(screen) && current?.role !== "SUPER_ADMIN" && !current?.permissionGroupId) return false;
  const { userId, access } = usePermissions.getState();
  if (screen === 'ownLandCatalogs' && current?.role !== 'SUPER_ADMIN'
    && (!current?.permissionGroupId || userId !== String(current.id) || access?.groupId !== current.permissionGroupId)) return false;
  if (['dailyReports', 'vehicleDayReports'].includes(screen) && action !== 'view') {
    const group = userId === String(current?.id) ? access?.groupCode : undefined;
    if (group === 'A05' && !['create', 'edit'].includes(action)) return false;
    if (['create', 'edit'].includes(action) && current?.role !== 'SUPER_ADMIN' && !['A01','A02','A03','A04','A05','A06'].includes(group || '')) return false;
  }
  if (screen === 'workplace') {
    if (action !== 'view' || !current || current.role === 'DRIVER') return false;
    if (current.role === 'SUPER_ADMIN' && !current.permissionGroupId) return !String(current.code || '').startsWith('QLTH-');
    return userId === String(current.id) && !!access?.groupId && access.isActive && !!access.permissions?.workplace?.includes('view');
  }
  if (userId !== String(useAppStore.getState().currentUser?.id) || !access)
    return !useAppStore.getState().currentUser?.permissionGroupId;
  if (!access.groupId) return current?.application !== 'FLEET';
  if (access.groupCode === IT_GROUP && !IT_GROUP_ACTIONS[screen]?.includes(action as PermissionAction)) return false;
  if (screen === 'vehicleRequests' && !allowsVehicleRequestAction(access.groupCode, action)) return false;
  if (access.groupCode === REPAIR_STAFF_GROUP && !REPAIR_STAFF_ACTIONS[screen]?.includes(action as PermissionAction)) return false;
  if (['A04','A05'].includes(access.groupCode || '') && ['fleet', 'rental'].includes(screen) && !['view','status'].includes(action)) return false;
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
export function canUseMechanicalRoleAssignment(action: 'view' | 'edit') {
  const user = useAppStore.getState().currentUser;
  const { access, userId } = usePermissions.getState();
  return user?.role === 'FARM_MANAGER' && user.application === 'FLEET' && userId === String(user.id)
    && !!access?.groupId && isMechanicalRoleDelegator(access.groupCode) && canUseScreen(MECHANICAL_PERSONNEL_ROLES, action);
}
export function canUseGpsKmzUpload(action = 'create') {
  const user = useAppStore.getState().currentUser;
  const { access, userId } = usePermissions.getState();
  if (isFleetKmzAdmin(user)) return true;
  return user?.application === 'FLEET' && userId === String(user.id) && !!access?.groupId
    && isGpsKmzUploadGroup(access.groupCode) && canUseScreen(GPS_KMZ_UPLOAD, action);
}

// Notifications aggregate existing grants and never grant access to their sources.
export function notificationAccess() {
  const user = useAppStore.getState().currentUser;
  const { access, userId } = usePermissions.getState();
  const ready = !!user && !!access?.isActive && userId === String(user.id);
  const code = access?.groupCode;
  const borrowing = ready && canUseScreen('borrowing');
  const allocation = ready && canUseScreen('allocation') && canUseScreen('menuAllocationHistory');
  const dailyWork = ready && (isFleetAdmin(user) || receivesDailyWorkNotices(code));
  const compliance = dailyWork && canUseScreen('diaryCompliance');
  const explanations = dailyWork && (code === 'A04' && canUseScreen('exceptionExplanations', 'edit') ||
    code === 'A05' && canUseScreen('dailyReports'));
  const pendingDiary = dailyWork && code === 'A04' && canUseScreen('dailyReports', 'create');
  const review = dailyWork && ['SUPER_ADMIN','DISPATCHER','FARM_MANAGER'].includes(user?.role || '') &&
    (canUseScreen('dailyReports','confirm') || canUseScreen('dailyReports','cancel'));
  const locations = ready && canUseScreen('workLocationProposals','approve') && (user?.role === 'SUPER_ADMIN' || code === 'A03');
  const workflow = borrowing || allocation || compliance || explanations || pendingDiary || review || locations;
  return { borrowing, allocation, compliance, explanations, pendingDiary, review, locations, workflow };
}

export function canUsePath(path: string, action = "view") {
  const cleanPath = path.split('?')[0];
  const user = useAppStore.getState().currentUser;
  if (cleanPath === '/xuong-btsc/theo-doi') return action === 'view' && (canUseScreen('fleet') || canUseScreen('rental'));
  if (/^\/dashboard\/?$/i.test(cleanPath)) return user?.application === 'FLEET' && action === 'view';
  const admin = user?.role === 'SUPER_ADMIN' && !String(user.code || '').startsWith('QLTH-');
  if (/^\/gps\/(speed-alert|offline-logs)(\/|$)/i.test(cleanPath)) return isFleetAdmin(user);
  if (/^\/giai-trinh-ngoai-le(?:\/|$)/.test(cleanPath)) return canUseScreen("exceptionExplanations", action);

  const { access, userId } = usePermissions.getState();
  if (!access || userId !== String(useAppStore.getState().currentUser?.id))
    return false;
  if (['/thong-bao','/canh-bao','/canh-bao/chua-xu-ly'].includes(cleanPath.replace(/\/$/, ''))) {
    return action === 'view' && notificationAccess().workflow;
  }
  if (isFleetAdmin(user)) return cleanPath !== '/workplace' || action === 'view';
  if (user?.application === 'FLEET' && (!access.groupId || !access.isActive)) return false;
  if (/^\/phan-quyen(?:\/|$)/.test(cleanPath) && !admin) {
    const key = screenForPath(cleanPath);
    if (!key || !key.startsWith('menuAdmin')) return false;
    if (key === 'menuAdminUsers' && action === 'edit') return canUseScreen(key, 'assign');
    return canUseScreen(key, action);
  }
  if (cleanPath === '/danh-muc/nhan-vien' && action !== 'view') return canUseScreen('employeeHrmSync', action);
  if (access.groupCode === REPAIR_STAFF_GROUP)
    return cleanPath.replace(/\/$/, '') === REPAIR_TRACKING_PATH && canUseScreen('repairs', action);
  if (cleanPath === '/danh-muc/co-cau-don-vi' && new URLSearchParams(path.split('?')[1]).get('tab') === 'worksites')
    return canUseScreen('worksites', action);
  if (cleanPath === '/danh-muc/co-cau-don-vi' && new URLSearchParams(path.split('?')[1]).get('tab') === 'managers'
    && (action === 'view' || action === 'edit') && canUseMechanicalRoleAssignment(action)) return true;
  if (cleanPath === '/gps/geofence' && action === 'view' && canUseGpsKmzUpload('view')) return true;
  if (/^\/workplace\/?$/.test(cleanPath)) return canUseScreen('workplace', action);
  if (/^\/doi-xe\/lich-su(?:-phan-xe)?$/.test(cleanPath)) {
    if (!user || !['SUPER_ADMIN', 'FARM_MANAGER', 'DISPATCHER'].includes(user.role) ||
        (!access.groupId && user.role !== 'SUPER_ADMIN')) return false;
    const allocationHistory = canUseScreen('menuAllocationHistory') && canUseScreen('allocation', action);
    return allocationHistory || (action === 'view' && canUseScreen('borrowing'));
  }
  if (!access.groupId) return true;
  if (cleanPath === '/danh-muc/co-cau-cong-ty' && ['create', 'edit', 'delete'].includes(action) && canUseScreen('ownLandCatalogs', action)) return canUseScreen('menuCatalogCompany');
  if (cleanPath === '/bao-cao/hieu-qua-van-hanh' || cleanPath === '/bao-cao/tuan-thu-nhap-lieu') {
    const report = new URLSearchParams(path.split('?')[1] || '').get('report');
    if (report === 'gps') return canUseScreen('operationalReports', action) && operationalReportCodes(access.groupCode).includes('BC10');
    if (action === 'view') return canUseScreen('operationalReports') || (!report || report === 'tuan-thu') && canUseScreen('diaryCompliance');
  }
  if (cleanPath === WORK_BATCH_ACCESS.path && action === 'view') return WORK_BATCH_ACCESS.viewAnyOf.some(key => canUseScreen(key));
  if (cleanPath === '/doi-xe/ho-so-xe/bien-dong' || cleanPath === '/bao-cao/lich-su-xe') {
    const canReadProfile = canUseScreen('fleet') || canUseScreen('rental');
    return action === 'view' && canReadProfile &&
      (cleanPath === '/doi-xe/ho-so-xe/bien-dong' || canUseScreen('menuFleetHistory'));
  }
  const screen = screenForPath(cleanPath);
  const definition = access.screens.find(s => s.key === screen);
  if (definition?.adminOnly) return admin;
  if (screen === 'menuCatalogGps' && action !== 'view' && access.groupId)
    return canUseScreen('gpsIconAdministration', action) || ['edit', 'delete'].includes(action) && canUseScreen('gpsMapAdministration', 'edit');
  if (screen === 'menuCatalogUnits' && action === 'edit' && canUseScreen('employeeHrmSync', 'edit') && canUseScreen('employeeHrmSync', 'roles')) return true;
  if (definition?.parent === 'catalogs' && action !== 'view' && definition.actions.includes(action) && canUseScreen(definition.key, action)) return true;
  return !!screen && (definition?.parent
    ? canUseScreen(screen, 'view') && canUseScreen(definition.parent, action)
    : canUseScreen(screen, action));
}

export function useCanPauseFleetAsset() {
  const user = useAppStore(state => state.currentUser);
  const group = usePermissions(state => state.userId === String(user?.id) && state.access?.isActive
    ? state.access.groupCode : undefined);
  return canPauseFleetAsset(user, group);
}

export function useHeaderUnitFilterOnly() {
  const isAdmin = useAppStore(state => state.currentUser?.role === 'SUPER_ADMIN');
  const isMechanizationSpecialist = usePermissions(state => state.access?.groupCode === 'A03');
  return isAdmin || isMechanizationSpecialist;
}

export function useGpsManagementAccess(action = 'edit') {
  const role = useAppStore(state => state.currentUser?.role);
  const access = usePermissions(state => state.access);
  return (role === 'SUPER_ADMIN' || role === 'DISPATCHER' || role === 'FARM_MANAGER' && ['A01', 'A03', IT_GROUP].includes(access?.groupCode || '')) && canUseScreen('gps', action);
}
