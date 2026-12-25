import { operationalReportCodes } from '../fleet-operations/operational-report-codes';

export const PERMISSION_ACTIONS = {
  view: "Hiển thị / Xem",
  create: "Tạo mới",
  edit: "Sửa",
  delete: "Xóa",
  import: "Nhập Excel",
  export: "Xuất Excel",
  confirm: "Xác nhận",
  approve: "Duyệt",
  cancel: "Hủy xác nhận",
  assign: "Gán nhóm và phạm vi",
  individual: "Cấp quyền cá nhân",
  password: "Đặt lại mật khẩu",
  status: "Kích hoạt / Ngừng hoạt động",
  restore: "Khôi phục",
  sync: "Đồng bộ HRM",
  titles: "Cấu hình chức danh",
  roles: "Phân vai trò phần mềm",
  polling: 'Đổi chu kỳ cập nhật GPS',
  retention: 'Cấu hình lưu trữ hành trình',
};
export type PermissionAction = keyof typeof PERMISSION_ACTIONS;
export const allocationDecisionPermission = (groupCode?: string): PermissionAction => groupCode === 'A03' ? 'edit' : 'approve';
export const isBorrowingReviewGroup = (code?: string) => code === 'A02' || code === 'A03' || code === IT_GROUP;
export function allowsBorrowingDecision(action: string, groupCode?: string) {
  return !groupCode || groupCode === IT_GROUP || groupCode === TCG_UNIT_GROUP || !['lender_approve', 'reject'].includes(action);
}
export function borrowingActionPermission(action: string): PermissionAction {
  if (action === 'lender_approve') return 'confirm';
  if (['cg_approve', 'propose_adjustment', 'approve_extension', 'resolve_discrepancy',
    'return_documents', 'return_extension_documents'].includes(action)) return 'approve';
  if (['reject', 'reject_extension'].includes(action)) return 'cancel';
  if (['request_extension', 'resubmit_documents', 'resubmit_extension_documents'].includes(action)) return 'create';
  return 'confirm';
}
export type PermissionMap = Record<string, PermissionAction[]>;
export const WORKSITES = 'worksites';
export const isWorkLocationLead = (code?: string) => code === 'A02' || code === 'A03';

export function withWorkLocationPermissions(code: string | undefined, stored: unknown): PermissionMap {
  const permissions = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as PermissionMap : {};
  if (Object.prototype.hasOwnProperty.call(permissions, WORKSITES)) return permissions;
  if (isWorkLocationLead(code)) {
    const previous = permissions.workLocationProposals ?? ['view', 'approve'];
    return { ...permissions, [WORKSITES]: ['view', 'create', 'edit'],
      workLocationProposals: [...new Set<PermissionAction>([...previous, 'view', 'create'])] };
  }
  const catalogAccess = permits(permissions, 'menuCatalogUnits', 'view');
  const actions = (['view', 'create', 'edit'] as const).filter(action =>
    (code === TCG_UNIT_GROUP && action !== 'edit') ||
    (catalogAccess && permits(permissions, 'catalogs', action)) ||
    (action !== 'edit' && permits(permissions, 'workLocationProposals', action)));
  return actions.length ? { ...permissions, [WORKSITES]: actions } : permissions;
}
export const GPS_KMZ_UPLOAD = 'gpsKmzUpload';
export const ADMIN_GPS_MENUS = new Set(['menuGpsSpeed', 'menuGpsOffline']);
export const isGpsKmzUploadGroup = (code?: string) => code === IT_GROUP || code === 'A01' || code === 'A02' || code === 'A03';
export const isFleetAdmin = (actor?: { application?: string; role?: string; code?: string } | null) =>
  actor?.application === 'FLEET' && actor.role === 'SUPER_ADMIN' && !actor.code?.startsWith('QLTH-');

// Account and group grants cannot be delegated, even by a legacy personal override.
export const adminOnlyGrant = (key: string, action: string, code?: string) =>
  key === 'menuAdminGroups' && !['view', 'export'].includes(action)
  || key === 'menuAdminUsers' && code !== IT_GROUP && ['create', 'assign', 'delete'].includes(action)
  || key === 'menuCatalogUnits' && action === 'assign';

export const canDeleteFleetAccount = (actor?: { application?: string; role?: string; username?: string; code?: string } | null) =>
  isFleetAdmin(actor) && actor?.username === 'admin';

export const isFleetKmzAdmin = isFleetAdmin;

export function canPauseFleetAsset(actor: Parameters<typeof isFleetAdmin>[0], groupCode?: string) {
  return isFleetAdmin(actor) || groupCode === 'A02' || groupCode === 'A03' || groupCode === IT_GROUP;
}

export function withGpsKmzPermission(code: string | undefined, stored: unknown): PermissionMap {
  const permissions = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as PermissionMap : {};
  if (code === 'A01' || !isGpsKmzUploadGroup(code) || Object.prototype.hasOwnProperty.call(permissions, GPS_KMZ_UPLOAD)) return permissions;
  return { ...permissions, [GPS_KMZ_UPLOAD]: ['view', 'create'] };
}

export function permitsGpsKmzUpload(actor?: { application?: string; role?: string; code?: string; permissionGroupId?: number | null;
  permissionGroup?: { code?: string; isActive: boolean; permissions: unknown } | null }, action: PermissionAction = 'create') {
  const group = actor?.permissionGroup;
  return isFleetKmzAdmin(actor) || (actor?.application === 'FLEET' && !!actor.permissionGroupId && !!group?.isActive
    && isGpsKmzUploadGroup(group.code) && permits(withGpsKmzPermission(group.code, group.permissions), GPS_KMZ_UPLOAD, action));
}

export const MECHANICAL_PERSONNEL_ROLES = 'mechanicalPersonnelRoles';
export const DELEGATED_MECHANICAL_ROLES = ['A04', 'A05', 'A06'] as const;
export const mechanicalRoleChoices = (code?: string): readonly (typeof DELEGATED_MECHANICAL_ROLES)[number][] =>
  code === 'A02' || code === 'A03' ? DELEGATED_MECHANICAL_ROLES : code === 'A04' || code === 'A05' ? ['A06'] : [];
export const isMechanicalRoleDelegator = (code?: string) => mechanicalRoleChoices(code).length > 0;
export const isMechanicalRoleAssignmentPath = (path: string) => /^\/mechanical-personnel\/roles(?:\/\d+)?$/.test(path);
export const isExplanationReminderRequest = (path: string, method: string) =>
  (method === 'GET' || method === 'HEAD') && /^\/exception-explanations\/reminders(?:\/\d+)?$/.test(path) ||
  method === 'PATCH' && /^\/exception-explanations\/reminders\/\d+\/read$/.test(path);

export function withMechanicalRolePermission(code: string | undefined, stored: unknown) {
  const permissions = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as PermissionMap : {};
  if (!isMechanicalRoleDelegator(code) || Object.prototype.hasOwnProperty.call(permissions, MECHANICAL_PERSONNEL_ROLES)) return permissions;
  return { ...permissions, [MECHANICAL_PERSONNEL_ROLES]: ['view', 'edit'] as PermissionAction[] };
}

export function permitsMechanicalRoleAssignment(actor?: { role?: string; application?: string; permissionGroupId?: number | null;
  permissionGroup?: { code?: string; isActive: boolean; permissions: unknown } | null }, action: PermissionAction = 'edit') {
  const group = actor?.permissionGroup;
  return actor?.role === 'FARM_MANAGER' && actor.application === 'FLEET' && !!actor.permissionGroupId
    && !!group?.isActive && isMechanicalRoleDelegator(group.code)
    && permits(withMechanicalRolePermission(group.code, group.permissions), MECHANICAL_PERSONNEL_ROLES, action);
}
// Profile DELETE routes archive assets. Keep the existing permission key for saved groups.
export function permitsFleetProfileDelete(actor: { role?: string; application?: string; permissionGroupId?: number | null; permissionGroup?: { isActive: boolean; permissions: unknown } | null } | undefined, path: string, method: string) {
  return method === 'DELETE' && /^\/(?:api\/)?(vehicles|implements)\/\d+$/.test(path.split('?')[0]) &&
    actor?.role === 'FARM_MANAGER' && actor.application === 'FLEET' && !!actor.permissionGroupId &&
    !!actor.permissionGroup?.isActive && ['fleet', 'rental'].some(screen => permits(actor.permissionGroup!.permissions, screen, 'delete'));
}
// Navigation only. Existing report and detail access is still checked separately.
export const showsDailyWorkMenu = (groupCode?: string) => groupCode !== 'A01';
export const receivesDailyWorkNotices = (groupCode?: string) => groupCode !== 'A01';
export const TCG_UNIT_GROUP = 'A04';
export const IT_GROUP = 'A06';
export const usesFixedUnitScope = (code?: string) => code === TCG_UNIT_GROUP || code === 'A05';
export const DRIVER_GROUP = 'DRIVER';
export const REPAIR_STAFF_GROUP = 'REPAIR_STAFF';
export const DASHBOARD_ASSETS_PATH = '/dashboard/assets';
export const REPAIR_STAFF_NAME = 'Nhân sự sửa chữa';
export const REPAIR_TRACKING_PATH = '/xuong-btsc/sua-chua';
export const WORKSHOP_TICKET_TRACKING_ENABLED = false;
export const FLEET_MAINTENANCE_STANDARDS_ENABLED = false;
export const isWorkshopTicketPath = (path: string) => /^\/xuong-btsc\/(sua-chua|bao-duong|tai-san-hu-hong|ke-hoach|yeu-cau|phieu-sua-chua|tien-do)(?:\/|$)/.test(path);
export const REPAIR_STAFF_ACTIONS: PermissionMap = { repairs: ['view', 'edit'] };
export function canAssignFleetGroup(role: string | undefined, currentCode: string | undefined, targetCode: string) {
  if (role === 'DRIVER') return targetCode !== REPAIR_STAFF_GROUP;
  if (role === 'FARM_MANAGER') return currentCode !== REPAIR_STAFF_GROUP || targetCode !== DRIVER_GROUP;
  return !usesFixedUnitScope(targetCode) && targetCode !== IT_GROUP && targetCode !== DRIVER_GROUP;
}
export const DRIVER_GROUP_ACTIONS: PermissionMap = { driverDailyReports: ['view', 'confirm'], alerts: ['view'], menuAlertsOpen: ['view'] };
// A06 inherits scoped operations. Shared system configuration stays with global administrators.
const scopedAdminLimits: PermissionMap = {
  menuAdminGroups: ['view', 'export'],
  menuAdminUsers: ['view', 'create', 'assign', 'status', 'password', 'delete'],
  menuAdminAudit: ['view', 'export'],
  catalogs: ['view'], menuCatalogUnits: ['view'],
  employeeHrmSync: ['view', 'create', 'edit', 'delete', 'export'], [MECHANICAL_PERSONNEL_ROLES]: [],
  gpsPollingAdministration: [], gpsIconAdministration: ['view'], gpsMapAdministration: ['view'],
  kmzAdministration: ['view'], gpsRuleCatalog: ['view'], driverDailyReports: [],
};
const vehicleRequestActions: PermissionAction[] = ['view', 'create', 'edit', 'export', 'approve', 'confirm'];
const borrowingActions: PermissionAction[] = ['view', 'create', 'edit', 'export', 'confirm', 'approve', 'cancel'];
const unitRequestActions: PermissionAction[] = ['view', 'create', 'edit', 'export', 'confirm'];
export function allowsVehicleRequestAction(code: string | undefined, action: string) {
  if (usesFixedUnitScope(code)) return unitRequestActions.includes(action as PermissionAction) && !(code === 'A05' && action === 'confirm');
  return vehicleRequestActions.includes(action as PermissionAction);
}

export const TCG_UNIT_ACTIONS: PermissionMap = {
  [MECHANICAL_PERSONNEL_ROLES]: ['view', 'edit'],
  workLocationProposals: ['view', 'create', 'edit'],
  worksites: ['view', 'create', 'edit', 'delete'],
  unitDepots: ['view', 'create', 'edit', 'delete'],
  unitDrivers: ['view', 'create', 'edit', 'delete'],
  ownLandCatalogs: ['view', 'create', 'edit'],
  menuCatalogCompany: ['view'],
  workplace: ['view'],
  gps: ['view'],
  menuGpsLive: ['view'],
  menuGpsHistory: ['view'],
  dashboard: ['view'],
  diaryCompliance: ['view', 'create', 'export'],
  menuReportTrips: ['view'],
  alerts: ['view'],
  menuAlertsOpen: ['view'],
  fieldInspections: ['view'],
  exceptionExplanations: ['view', 'edit'],
  menuFleetHistory: ['view'],
  menuAllocationHistory: ['view'],
  menuAllocation: ['view'],
  allocation: ['view', 'create', 'confirm'],
  vehicleRequests: unitRequestActions,
  borrowing: borrowingActions,
  fleet: ['view'],
  rental: ['view'],
  dailyReports: ['view', 'create', 'edit', 'export', 'confirm', 'cancel'],
  reportWindows: ['view', 'create'],
  workAssignments: ['view', 'create', 'edit', 'confirm', 'export'],
  reports: ['view', 'export'],
  menuReportDaily: ['view'],
  catalogs: ['view'],
  menuCatalogEmployees: ['view'],
  operators: ['view', 'create', 'edit'],
  workPlans: ['view', 'create', 'edit', 'confirm'],
  vehicleDayReports: ['view', 'create', 'edit', 'confirm', 'cancel'],
  workExceptions: ['view'],
  meterChanges: ['view', 'create'],
  operationalReports: ['view', 'export'],
  vehicleActivityReport: ['view', 'export'],
  vehicleFuelReport: ['view', 'export'],
};

export function workplaceSections(canView: (screen: string) => boolean, groupCode?: string) {
  const reportCodes = canView('operationalReports') ? operationalReportCodes(groupCode) : [];
  const journal = canView('dailyReports');
  return {
    journal,
    activity: journal || reportCodes.includes('BC02'),
    exceptions: canView('workExceptions') || reportCodes.includes('BC06'),
    explanations: canView('exceptionExplanations'),
    fuel: reportCodes.includes('BC04'),
    productivity: reportCodes.includes('BC03') || reportCodes.includes('BC09'),
    batches: canView('workPlans') || reportCodes.includes('BC05') || reportCodes.includes('BC09'),
    compliance: canView('diaryCompliance') || reportCodes.includes('BC07'),
  };
}
const rw: PermissionAction[] = ["view", "create", "edit", "export"];
export interface PermissionScreenDefinition {
  key: string;
  group: string;
  name: string;
  paths: readonly string[];
  actions: readonly PermissionAction[];
  parent?: string | null;
  adminOnly?: boolean;
  administrative?: boolean;
  actionLabels?: Partial<Record<PermissionAction, string>>;
  operationNote?: string;
}
export const PERMISSION_MENUS: readonly PermissionScreenDefinition[] = [
  { key: 'menuAllocation', parent: 'allocation', group: 'Phân bổ & Mượn', name: 'Phân xe', paths: ['^/doi-xe/(phan-xe|giao-nhan)(/|$)'], actions: ['view'],
    operationNote: 'Thu hồi ngay (Admin, A02/A03/A06 toàn KLH), phân bổ hoặc điều chuyển đã ký dùng quyền Tạo ở ô Thao tác giao nhận. Lập phiếu mượn dùng quyền Tạo ở ô Mượn / Cho mượn.' },
  { key: 'menuAllocationHistory', parent: 'allocation', group: 'Phân bổ & Mượn', name: 'Lịch sử biến động xe', paths: ['^/doi-xe/lich-su(?:-phan-xe)?$'], actions: ['view'],
    operationNote: 'Xem hồ sơ và chứng từ theo phạm vi. Sửa hồ sơ giao nhận, duyệt hoặc xác nhận theo các quyền ở ô Thao tác giao nhận và điều kiện của từng phiếu.' },
  { "key": "menuGpsLive", "parent": "gps", "group": "GPS & Giám sát", "name": "Bản đồ Xe/MMTB", "paths": ["^/gps/(realtime|tracksolid)(/|$)"], "actions": ["view"] },
  { key: 'menuGpsHistory', parent: 'gps', group: 'GPS & Giám sát', name: 'Lịch sử hành trình', paths: ['^/gps/playback(/|$)'], actions: ['view'],
    operationNote: 'Xem và phát lại hành trình, tải KML từ dữ liệu đang xem.' },
  { "key": "menuGpsDevices", "parent": "gps", "group": "GPS & Giám sát", "name": "Thiết bị GPS & Cảm biến", "paths": ["^/doi-xe/gps-cam-bien(/|$)"], "actions": ["view"] },
  { key: 'menuGpsFences', parent: 'gps', group: 'GPS & Giám sát', name: 'Vùng giám sát', paths: ['^/gps/geofence(/|$)'], actions: ['view'],
    operationNote: 'Tạo, sửa và ngừng vùng giám sát dùng quyền tương ứng ở ô Thao tác GPS. API áp dụng giới hạn vai trò và phạm vi vùng.' },
  { "key": "menuGpsSpeed", "parent": "gps", "group": "GPS & Giám sát", "name": "Cảnh báo tốc độ & Vùng", "paths": ["^/gps/speed-alert(/|$)"], "actions": ["view"] },
  { "key": "menuGpsOffline", "parent": "gps", "group": "GPS & Giám sát", "name": "Nhật ký mất kết nối", "paths": ["^/gps/offline-logs(/|$)"], "actions": ["view"] },
  { "key": "menuReportFleet", "parent": "reports", "group": "Báo cáo", "name": "Tổng hợp", "paths": ["^/bao-cao/so-sanh-klh(/|$)"], "actions": ["view"] },
  { "key": "menuReportDaily", "parent": "reports", "group": "Báo cáo", "name": "Báo cáo ngày tổng hợp", "paths": ["^/bao-cao/danh-sach-lenh-dieu-xe(/|$)"], "actions": ["view"] },
  { key: 'menuCatalogJobs', parent: 'catalogs', group: 'Danh mục', name: 'Công việc, nhóm công việc, đơn vị tính và tab Giờ không làm việc', paths: ['^/danh-muc/cong-viec(/|$)'], actions: ['view', 'create', 'edit', 'delete'],
    operationNote: 'Tạo, sửa và xóa công việc, nhóm công việc và đơn vị tính. Chỉ xóa mục chưa sử dụng.' },
  { key: 'menuCatalogVehicles', parent: 'catalogs', group: 'Danh mục', name: 'Quản lý nhóm/loại xe', paths: ['^/danh-muc/loai-xe(/|$)'], actions: ['view', 'create', 'edit', 'delete', 'import'],
    actionLabels: { import: 'Nhập Excel loại xe từ Drive (cần quyền Tạo và Sửa danh mục)' },
    operationNote: 'Thêm, sửa hoặc ngừng danh mục nhóm và loại xe. Chỉ xóa mục chưa sử dụng.' },
  // Khu vực dùng chung CatalogType.REGION với Cơ cấu cơ giới, giữ quyền menu và CRUD danh mục hiện có.
  { key: 'menuCatalogCompany', parent: 'catalogs', group: 'Danh mục', name: 'Cơ cấu công ty', paths: ['^/danh-muc/co-cau-cong-ty(/|$)'], actions: ['view', 'create', 'edit', 'delete'], actionLabels: { view: 'Xem Khu liên hợp, Khu vực và đơn vị' },
    operationNote: 'Quản lý cơ cấu theo phạm vi KLH. Quyền riêng cho Trang trại, Lô, Thửa vẫn áp dụng theo đơn vị được giao.' },
  { key: 'menuCatalogUnits', parent: 'catalogs', group: 'Danh mục', name: 'Cơ cấu cơ giới: Khu vực → Đơn vị, Nhân sự và Tài xế', paths: ['^/danh-muc/co-cau-don-vi(/|$)'], actions: ['view', 'create', 'edit', 'delete', 'assign'], actionLabels: { assign: 'Cấp phạm vi khu vực cho người phụ trách trong KLH (A02, A03)', view: 'Xem đơn vị theo khu vực, phân công cơ giới và danh mục Tài xế' },
    operationNote: 'Quản lý khu vực và đơn vị trong phạm vi được giao. Phân công nhân sự dùng quyền riêng.' },
  { "key": "menuCatalogEmployees", "parent": "catalogs", "group": "Danh mục", "name": "Quản lý nhân viên", "paths": ["^/danh-muc/(nhan-vien|tai-xe)(/|$)"], "actions": ["view"] },
  { key: 'employeeHrmSync', parent: 'menuCatalogEmployees', group: 'Danh mục', name: 'Quản lý nhân viên và đồng bộ HRM', paths: [],
    actions: ['view', 'create', 'edit', 'delete', 'export', 'status', 'titles', 'roles', 'sync'], administrative: true,
    operationNote: 'Xóa hồ sơ lập tay chưa liên kết. Đồng bộ HRM, cấu hình chức danh và bật/tắt pháp nhân, phòng ban áp dụng cho toàn hệ thống.' },
  { key: 'menuCatalogStatus', parent: 'catalogs', group: 'Danh mục', name: 'Trạng thái Xe/MMTB', paths: ['^/danh-muc/trang-thai(/|$)'], actions: ['view', 'create', 'edit', 'delete'],
    operationNote: 'Quản lý trạng thái dùng chung toàn hệ thống.' },
  { key: 'menuCatalogInspection', parent: 'catalogs', group: 'Danh mục', name: 'Loại đăng kiểm/kiểm định', paths: ['^/danh-muc/loai-dang-kiem(/|$)'], actions: ['view', 'create', 'edit', 'delete'],
    operationNote: 'Quản lý loại đăng kiểm dùng chung toàn hệ thống.' },
  { "key": "menuCatalogMaintenance", "parent": "catalogs", "group": "Danh mục", "name": FLEET_MAINTENANCE_STANDARDS_ENABLED ? 'Định mức bảo dưỡng' : 'Định mức bảo dưỡng (tạm ẩn)', "paths": ["^/danh-muc/dinh-muc-bao-duong(/|$)"], "actions": ["view"] },
  { key: 'gpsRuleCatalog', parent: 'menuCatalogGps', group: 'Danh mục', name: 'Quy tắc trong Cấu hình GPS', paths: [], actions: ['view','create','edit','delete'] },
  { key: 'gpsIconAdministration', parent: 'menuCatalogGps', group: 'Danh mục', name: 'Biểu tượng xe GPS dùng chung', paths: [], actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'gpsMapAdministration', parent: 'menuCatalogGps', group: 'Danh mục', name: 'Cấu hình bản đồ GPS dùng chung', paths: [], actions: ['view', 'edit'],
    actionLabels: { edit: 'Sửa lớp bản đồ, bản đồ mặc định và khóa Google Maps' } },
  { key: 'gpsPollingAdministration', parent: 'menuGpsLive', group: 'GPS & Giám sát', name: 'Cài đặt GPS toàn hệ thống', paths: [], actions: ['view', 'polling', 'retention'] },
  { key: 'kmzAdministration', parent: 'menuCatalogGps', group: 'Danh mục', name: 'Quản trị lớp phủ KMZ theo KLH', paths: [], actions: ['view', 'edit', 'delete'],
    actionLabels: { edit: 'Kích hoạt lại lớp phủ', delete: 'Ngừng lớp phủ' } },
  { key: 'menuCatalogGps', parent: 'catalogs', group: 'Danh mục', name: 'Cấu hình GPS', paths: ['^/danh-muc/(cau-hinh-gps|bieu-tuong-xe-gps|lop-ban-do-gps)(/|$)'], actions: ['view'],
    operationNote: 'Chọn riêng từng thao tác ở Biểu tượng xe GPS, Cấu hình bản đồ và Quản trị lớp phủ KMZ.' },
  { "key": "menuAlertsOpen", "parent": "alerts", "group": "Cảnh báo", "name": "Tra cứu cảnh báo đang mở qua API", "paths": [], "actions": ["view"] },
  { "key": "menuAlertsHistory", "parent": "alerts", "group": "Cảnh báo", "name": "Lịch sử xử lý", "paths": ["^/canh-bao/lich-su(/|$)"], "actions": ["view"] },
  { key: 'menuAdminUsers', group: 'Quản trị hệ thống', name: 'Người dùng & Tài khoản', paths: ['^/phan-quyen/(nguoi-dung|vai-tro|don-vi)(/|$)'],
    actions: ['view', 'create', 'assign', 'status', 'password', 'delete'], administrative: true },
  { key: 'menuAdminGroups', group: 'Quản trị hệ thống', name: 'Nhóm quyền & Nhân sự nhập liệu', paths: ['^/phan-quyen/nhom-quyen(/|$)'],
    actions: ['view', 'create', 'edit', 'delete', 'export', 'status', 'assign', 'individual'], administrative: true,
    operationNote: 'Chỉ Admin hệ thống được thay đổi nhóm và cấp quyền cho tài khoản.' },
  { key: 'menuAdminAudit', group: 'Quản trị hệ thống', name: 'Nhật ký hệ thống', paths: ['^/phan-quyen/audit(/|$)'],
    actions: ['view', 'export', 'restore'], administrative: true,
    actionLabels: { export: 'Tải nhật ký CSV', restore: 'Kiểm tra và khôi phục thao tác' },
    operationNote: 'Nhật ký và lịch sử khôi phục bao gồm toàn hệ thống.' },
];
export const PERMISSION_SCREENS: readonly PermissionScreenDefinition[] = [
  { key: 'workplace', group: 'Workplace', name: 'Tổng quan công việc hằng ngày', paths: ['^/workplace/?$'], actions: ['view'],
    actionLabels: { view: 'Hiển thị / Xem Workplace' },
    operationNote: 'Các khối Nhật ký, Ngoại lệ, Giải trình, Đợt công việc và Báo cáo hiển thị theo quyền được cấp ở từng phân hệ.' },
  { key: 'workExceptions', group: 'Công việc hằng ngày', name: 'Ngoại lệ vận hành và đối chiếu GPS', paths: ['^/ngoai-le-van-hanh(/|$)'], actions: ['view', 'edit'], actionLabels: { view: 'Xem ngoại lệ / chạy đối chiếu GPS–nhật ký', edit: 'Cấu hình ngưỡng nhiên liệu' } },
  { key: 'fieldInspections', group: 'Công việc hằng ngày', name: 'Kiểm tra hiện trường', paths: ['^/kiem-tra-hien-truong(/|$)'], actions: ['view', 'create', 'edit', 'approve', 'import'],
    actionLabels: { create: 'Lập biên bản kiểm tra', edit: 'Sửa biên bản đang mở', approve: 'Đánh giá và đóng biên bản', import: 'Nhập Excel biên bản (cần quyền Tạo)' } },
  { key: 'exceptionExplanations', group: 'Công việc hằng ngày', name: 'Giải trình ngoại lệ', paths: ['^/giai-trinh-ngoai-le(/|$)'], actions: ['view', 'create', 'edit', 'approve'], actionLabels: { view: 'Xem giải trình và căn cứ trong phiếu của đơn vị (A04)', create: 'Lập yêu cầu giải trình', edit: 'Lưu nháp / Gửi / Bổ sung', approve: 'Yêu cầu bổ sung / Xác nhận và đóng sổ, hoàn thành biên bản liên kết (A03) / Xử lý ngoại lệ' } },
  { key: GPS_KMZ_UPLOAD, group: 'GPS & Giám sát', name: 'Vùng giám sát · Lớp phủ KMZ (Admin, A01, A02, A03, A06)', paths: ['^/gps/geofence(/|$)'], actions: ['view', 'create'], actionLabels: { create: 'Thêm tệp KMZ trong phạm vi KLH' } },
  { key: 'workLocationProposals', group: 'Danh mục', name: 'Đề xuất vị trí làm việc', paths: ['^/danh-muc/de-xuat-vi-tri(/|$)'], actions: ['view', 'create', 'edit', 'approve'], actionLabels: { create: 'Đề xuất vị trí mới', edit: 'Sửa và gửi lại đề xuất bị từ chối', approve: 'Chỉnh thông tin khi duyệt / từ chối vị trí theo phạm vi được cấp' } },
  { key: 'unitDepots', parent: 'menuCatalogUnits', group: 'Danh mục', name: 'Nơi tập kết theo đơn vị', paths: ['^/danh-muc/co-cau-don-vi\\?tab=areas$'], actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'unitDrivers', parent: 'menuCatalogUnits', group: 'Danh mục', name: 'Tài xế theo đơn vị', paths: ['^/danh-muc/co-cau-don-vi[?]tab=drivers$'], actions: ['view', 'create', 'edit', 'delete'], operationNote: 'Thêm từ nhân viên hoặc tạo hồ sơ. Sửa gồm gán Đội trưởng. Xóa chỉ gỡ khỏi danh sách tài xế.' },
  { key: WORKSITES, group: 'Danh mục', name: 'Cơ cấu tổ chức cơ giới · Vị trí làm việc', paths: ['^/danh-muc/co-cau-don-vi\\?tab=worksites$'], actions: ['view', 'create', 'edit', 'delete'], actionLabels: { create: 'Thêm vị trí làm việc', edit: 'Sửa / ngừng vị trí làm việc' } },
  { key: 'ownLandCatalogs', group: 'Danh mục', name: 'Trang trại, Lô, Thửa trong đơn vị được giao', paths: [], actions: ['view', 'create', 'edit', 'delete'], actionLabels: { delete: 'Xóa trong đơn vị phụ trách', create: 'Thêm / nhập Trang trại, Lô, Thửa', edit: 'Chỉnh sửa trong đơn vị phụ trách' } },
  { key: 'operators', group: 'Danh mục', name: 'Thao tác hồ sơ nhân viên (gồm tài xế)', paths: [], actions: ['view', 'create', 'edit'], actionLabels: { edit: 'Sửa hồ sơ nhân viên. Gán Đội trưởng ở danh sách Tài xế.' } },
  { key: MECHANICAL_PERSONNEL_ROLES, group: 'Danh mục', name: 'Nhân sự phụ trách theo phạm vi được cấp (A02–A05)',
    paths: ['^/danh-muc/co-cau-don-vi[?]tab=managers(?:&|$)'], actions: ['view', 'edit'], actionLabels: { edit: 'Gán, sửa và gỡ vai trò phần mềm trong phạm vi được cấp' } },
  { key: 'workPlans', group: 'Công việc hằng ngày', name: 'Kế hoạch đơn vị', paths: ['^/ke-hoach-xi-nghiep(/tao-moi)?/?$', '^/ke-hoach-xi-nghiep/[1-9][0-9]*/?$', '^/giao-cong-viec/dot-cong-viec(/|$)'], actions: ['view', 'create', 'edit', 'confirm'], actionLabels: { view: 'Xem / tải Excel kế hoạch và danh sách gợi ý', create: 'Tạo kế hoạch / kiểm tra tệp', edit: 'Sửa, chạy, xác nhận hoặc trả kế hoạch' } },
  { key: 'operationalReports', group: 'Báo cáo', name: 'Hiệu quả vận hành — 10 loại báo cáo', paths: ['^/bao-cao/hieu-qua-van-hanh(/|$)'], actions: ['view', 'export'] },
  { key: 'vehicleActivityReport', group: 'Báo cáo', name: 'Nhật ký hoạt động xe', paths: ['^/bao-cao/xe-ngay(/|$)'], actions: ['view', 'export'], actionLabels: { export: 'Xuất báo cáo Excel, Word và in' } },
  { key: 'vehicleFuelReport', group: 'Báo cáo', name: 'Bảng kê nhiên liệu xe', paths: ['^/bao-cao/nhien-lieu-theo-xe(/|$)'], actions: ['view', 'export'], actionLabels: { export: 'Xuất báo cáo Excel, Word và in' } },
  { key: 'menuFleetHistory', group: 'Báo cáo', name: 'Lịch sử từng xe', paths: ['^/bao-cao/lich-su-xe$'], actions: ['view'] },
  { key: 'diaryCompliance', group: 'Báo cáo', name: 'Tuân thủ nhập liệu (BC07)', paths: ['^/bao-cao/hieu-qua-van-hanh[?]report=tuan-thu(?:&|$)', '^/bao-cao/tuan-thu-nhap-lieu(/|$)'], actions: ['view', 'create', 'edit', 'export'], actionLabels: { create: 'Gửi nhắc quá hạn D+3', edit: 'Quản lý trách nhiệm nhập liệu' } },
  {
    key: "dashboard",
    group: "Tổng quan",
    name: "Dashboard",
    paths: ["^/dashboard$"],
    actions: ["view"],
    operationNote: 'Tổng quan Xe/MMTB trong phạm vi tài khoản có sẵn cho mọi vai trò. Quyền Xem quản lý phần phát sinh và báo cáo Dashboard.',
  },
  {
    key: "fleet",
    actionLabels: { status: 'Đổi trạng thái Xe/MMTB', edit: 'Sửa hồ sơ và cập nhật trạng thái Xe/MMTB', delete: 'Loại biên', import: 'Nhận Excel / bổ sung thông tin mô tả mới vào danh mục' },
    group: "Xe & MMTB",
    name: "Hồ sơ xe mua",
    paths: [
      "^/doi-xe$",
      "^/doi-xe/(ho-so-xe|mmtb|thiet-bi|tai-san-khac|mau)(/|$)",
    ],
    actions: [...rw, "import", "delete", "status"],
  },
  {
    key: "rental",
    actionLabels: { status: 'Đổi trạng thái Xe/MMTB', edit: 'Sửa hồ sơ và cập nhật trạng thái Xe/MMTB', delete: 'Loại biên', import: 'Nhận Excel / bổ sung thông tin mô tả mới vào danh mục' },
    group: "Xe & MMTB",
    name: "Hồ sơ xe thuê",
    paths: ["^/doi-xe/xe-thue"],
    actions: [...rw, "import", "delete", "status"],
  },
  {
    // Thao tác từng xe/chọn nhiều dùng allocation.create cho Phân bổ/Điều chuyển và borrowing.create cho Mượn xe.
    key: "allocation",
    group: "Phân bổ & Mượn",
    name: "Thao tác giao nhận · Phân bổ, điều chuyển, thu hồi",
    paths: ["^/doi-xe/(phan-xe|giao-nhan|lich-su-phan-xe)"],
    actions: [...rw, "confirm", "approve"],
    actionLabels: { create: 'Ghi nhận phân bổ, điều chuyển đã ký và thu hồi ngay theo phạm vi được phép' },
  },
  { key: 'vehicleRequests', group: 'Phân bổ & Mượn', name: 'Nhu cầu bổ sung xe', paths: ['^/doi-xe/nhu-cau-bo-sung$'], actions: vehicleRequestActions },
  {
    key: "borrowing",
    group: "Phân bổ & Mượn",
    name: "Mượn / Cho mượn",
    paths: ["^/doi-xe/tiep-nhan"],
    actions: borrowingActions,
    actionLabels: {
      create: 'Lập phiếu, xin gia hạn và bổ sung hồ sơ mượn',
      approve: 'Duyệt hồ sơ mượn (A02, A03, A06 theo phạm vi)',
      confirm: 'Đồng ý cho mượn (A04 bên cho mượn), xác nhận giao, nhận và trả xe',
    },
  },
  {
    key: "gps",
    group: "GPS & Giám sát",
    name: "Thao tác GPS",
    paths: ["^/gps(/|$)", "^/doi-xe/gps-cam-bien"],
    actions: [...rw, "delete"],
    actionLabels: { create: 'Tạo vùng giám sát', edit: 'Sửa vùng hoặc cấu hình GPS theo vai trò', delete: 'Ngừng vùng giám sát', export: 'Xuất dữ liệu GPS theo màn hình' },
  },
  {
    key: "repairs",
    group: "Theo dõi trạng thái xe",
    name: WORKSHOP_TICKET_TRACKING_ENABLED ? 'Hư hỏng / Sửa chữa' : 'Hư hỏng / Sửa chữa (tạm ẩn)',
    paths: [
      "^/xuong-btsc/(sua-chua|tai-san-hu-hong|yeu-cau|phieu-sua-chua|tien-do)",
    ],
    actions: [...rw, "confirm", "cancel"],
    actionLabels: { edit: 'Cập nhật tiến độ, nội dung và biểu mẫu sửa chữa' },
  },
  {
    key: "maintenance",
    group: "Theo dõi trạng thái xe",
    name: WORKSHOP_TICKET_TRACKING_ENABLED ? 'Bảo dưỡng' : 'Bảo dưỡng (tạm ẩn)',
    paths: ["^/xuong-btsc/(bao-duong|ke-hoach)"],
    actions: [...rw, "confirm"],
  },
  {
    key: "inspection",
    group: "Theo dõi trạng thái xe",
    name: "Đăng kiểm / Kiểm định",
    paths: ["^/xuong-btsc/dang-kiem"],
    actions: [...rw, "confirm", "cancel"],
    actionLabels: { edit: 'Sửa phiếu / Gắn đăng kiểm và cập nhật kỳ hạn' },
  },
  {
    key: "workAssignments",
    group: "Công việc hằng ngày",
    name: "Giao công việc, tiếp tục & Đợt / Lũy kế",
    paths: ["^/giao-cong-viec/dot-cong-viec(/|$)", "^/giao-cong-viec(/|$)"],
    actions: ["view", "create", "edit", "confirm", "export"],
    actionLabels: { view: "Xem / tải Excel giao việc theo đợt và danh sách đang lọc", create: "Giao công việc / tạo và tải mẫu công việc phát sinh / nhập Excel phát sinh, kế hoạch và đợt", edit: "Điều chỉnh phân công và lịch trước khi tài xế nhận việc", confirm: "Nhận việc hộ sau khi xác nhận qua điện thoại", export: "Xuất báo cáo MMTB và nhật ký đã có (cần quyền Xem nhật ký)" },
  },
  {
    key: "dailyReports",
    group: "Công việc hằng ngày",
    name: "Nhật ký ngày — nhập và hoàn thành",
    paths: ["^/nhap-bao-cao-ngay/nhap-hang-loat$", "^/nhap-bao-cao-ngay(/|$)"],
    actions: [...rw, "confirm", "cancel"],
    actionLabels: {
      create: 'Nhập nhật ký hàng loạt / Tạo nhật ký / Tải mẫu và nhập Excel (A05 lưu nháp)',
      edit: 'Chỉnh sửa nhật ký chờ nhập (A05 chỉ sửa nháp)',
      export: 'Xuất Excel nhật ký theo mẫu MMTB',
      confirm: 'Duyệt và đóng sổ nhật ký (dự phòng cho giai đoạn tài xế nhập)',
    },
  },
  {
    key: 'driverDailyReports',
    group: 'Công việc hằng ngày',
    name: 'Công việc của tài xế',
    paths: ['^/mobile/driver(/|$)', '^/nhat-ky-tai-xe\\.html$'],
    actions: ['view', 'confirm'],
    actionLabels: { view: 'Xem công việc được giao', confirm: 'Xác nhận đã nhận' },
  },
  {
    key: "reports",
    group: "Báo cáo",
    name: "Báo cáo tổng hợp, đối chiếu & xuất nhật ký đã xác nhận",
    paths: ["^/bao-cao(/|$)", "^/doi-xe/lich-su"],
    actions: ["view", "export"],
  },
  {
    key: "catalogs",
    group: "Danh mục",
    name: "Thao tác chung của Danh mục",
    paths: ["^/danh-muc(/|$)"],
    actions: [...rw],
    operationNote: 'Tạo và sửa chung áp dụng theo menu và vai trò hiện có. Để cấp riêng, chọn thao tác ở từng menu. Xóa cần chọn tại menu tương ứng.',
    actionLabels: { create: 'Tạo danh mục / tạo đơn vị tính công việc', edit: 'Sửa danh mục / Phân khu vực cho xí nghiệp / đổi tên, gộp đơn vị tính công việc / giờ nghỉ mặc định (Giờ không làm việc)' },
  },
  {
    key: "alerts",
    group: "Cảnh báo",
    name: "Cảnh báo vận hành",
    operationNote: "Thông báo cá nhân theo quyền từng nghiệp vụ. Quyền này chỉ áp dụng cho cảnh báo vận hành và lịch sử.",
    paths: ["^/canh-bao(/|$)", "^/doi-xe/quan-l[iy]-sos"],
    actions: ["view", "edit", "confirm", "export"],
    actionLabels: { view: 'Xem và đánh dấu đã đọc', edit: 'Bắt đầu xử lý / cấu hình theo vai trò', confirm: 'Hoàn tất hoặc bỏ qua cảnh báo', export: 'Xuất danh sách cảnh báo' },
  },
  { key: 'vehicleDayReports', group: 'Công việc hằng ngày', name: 'Nhật ký ngày — tình trạng xe không hoạt động', paths: ['^/nhap-bao-cao-ngay(/|$)'], actions: ['view', 'create', 'edit', 'confirm', 'cancel'],
    actionLabels: { create: 'Ghi nhận tình trạng xe trong ngày', edit: 'Sửa tình trạng xe', confirm: 'Duyệt tình trạng xe', cancel: 'Trả lại nhật ký tình trạng xe' } },
  { key: 'reportWindows', group: 'Công việc hằng ngày', name: 'Nhật ký ngày — Mở sổ nhật ký đã hoàn thành', paths: ['^/nhap-bao-cao-ngay/mo-so$', '^/nhap-bao-cao-ngay(/|$)'], actions: ['view', 'create', 'cancel'], actionLabels: { create: 'Mở sổ nhật ký từng dòng hoặc theo bộ lọc', cancel: 'Thu hồi hạn nhập bù cũ' } },
  { key: 'meterChanges', group: 'Xe & MMTB', name: 'Đồng hồ tại hồ sơ xe mua/thuê — kèm minh chứng', paths: ['^/doi-xe($|/)'], actions: ['view', 'create'], actionLabels: { create: 'Thay / Hiệu chỉnh đồng hồ' } },
  ...PERMISSION_MENUS,
] as const;

const catalogKeys = new Set(PERMISSION_SCREENS.filter(screen => screen.group === 'Danh mục').map(screen => screen.key));
export const blockedCatalogAction = (code: string | undefined, key: string, action: string) =>
  code === 'A01' && action !== 'view' && catalogKeys.has(key);

export const IT_GROUP_ACTIONS: PermissionMap = Object.fromEntries(
  PERMISSION_SCREENS.filter(({ key }) => !ADMIN_GPS_MENUS.has(key)).map(({ key, actions }) =>
    [key, scopedAdminLimits[key] ?? (key.startsWith('menuCatalog') ? ['view'] : [...actions])]),
);

export function permits(
  permissions: unknown,
  screen: string,
  action: PermissionAction,
) {
  if (
    !permissions ||
    typeof permissions !== "object" ||
    Array.isArray(permissions)
  )
    return false;
  if (ADMIN_GPS_MENUS.has(screen)) return false;
  const actions = (permissions as PermissionMap)[screen];
  return (
    Array.isArray(actions) &&
    actions.includes("view") &&
    actions.includes(action)
  );
}

export function administrationRequest(path: string, method: string, body: Record<string, unknown> = {}) {
  const read = method === 'GET' || method === 'HEAD';
  const users = ['menuAdminUsers'];
  const groups = ['menuAdminGroups'];
  const audit = ['menuAdminAudit'];
  const employees = ['employeeHrmSync'];
  const required = (screens: string[], action: PermissionAction) => ({ screens, action });
  if (/^\/alerts\/rules(?:\/\d+(?:\/deactivate)?)?$/.test(path)) return required(['gpsRuleCatalog'], read ? 'view' : method === 'DELETE' ? 'delete' : path === '/alerts/rules' ? 'create' : 'edit');
  if (method === 'PUT' && /^\/gps\/overlays\/[^/]+\/activate\/?$/.test(path)) return required(['kmzAdministration'], 'edit');
  if (method === 'DELETE' && /^\/gps\/overlays\/[^/]+\/?$/.test(path)) return required(['kmzAdministration'], 'delete');
  if (path === '/gps/map-settings' && method === 'PUT') return required(['gpsMapAdministration'], 'edit');
  if (path === '/gps/vehicle-icons' && method === 'POST') return required(['gpsIconAdministration'], 'create');
  if (/^\/gps\/vehicle-icons\/[^/]+$/.test(path) && ['DELETE', 'PUT'].includes(method))
    return required(['gpsIconAdministration'], method === 'DELETE' ? 'delete' : 'edit');
  if (path === '/gps/polling-settings' && method === 'PUT')
    return required(['gpsPollingAdministration'], 'intervalSeconds' in body ? 'polling' : 'retention');
  if (path === '/audit' && read) return required(audit, 'view');
  if (path === '/audit/export' && read) return required(audit, 'export');
  if (/^\/audit\/\d+\/restore$/.test(path) && (read || method === 'POST')) return required(audit, 'restore');
  if (read && /^\/permission-groups(?:\/(?:accounts|enterprises))?$/.test(path))
    return required([...groups, ...users], 'view');
  if (path === '/permission-groups' && method === 'POST') return required(groups, 'create');
  if (/^\/permission-groups\/\d+$/.test(path)) {
    if (method === 'DELETE') return required(groups, 'delete');
    if (method === 'PATCH') return required(groups, Object.keys(body).every(k => k === 'isActive') ? 'status' : 'edit');
  }
  if (/^\/users\/\d+$/.test(path) && method === 'DELETE') return required(users, 'delete');
  if (path === '/permission-groups/accounts' && method === 'POST') return required(users, 'create');
  if (/^\/permission-groups\/accounts\/\d+\/group$/.test(path) && method === 'PATCH')
    return required([...groups, ...users], 'assign');
  if (/^\/permission-groups\/accounts\/\d+\/sso-(?:approve|reject)$/.test(path) && method === 'POST')
    return required([...groups, ...users], 'assign');
  if (/^\/permission-groups\/accounts\/\d+\/permissions$/.test(path) && (read || method === 'PATCH'))
    return required(groups, 'individual');
  if (/^\/permission-groups\/units\/\d+\/region-scope$/.test(path) && (read || method === 'PATCH'))
    return required([...groups, ...users, 'menuCatalogUnits'], 'assign');
  if (/^\/users\/\d+$/.test(path) && method === 'PATCH' && Object.keys(body).length === 1) {
    if ('password' in body) return required(users, 'password');
    if ('isActive' in body) return required(users, 'status');
  }
  if (path === '/catalogs/employees' && method === 'POST') return required(employees, 'create');
  if (/^\/catalogs\/employees\/\d+$/.test(path)) {
    if (method === 'PUT') return required(employees, 'edit');
    if (method === 'DELETE') return required(employees, 'delete');
  }
  if (/^\/catalogs\/employees\/hrm\/(preview|apply)$/.test(path) && method === 'POST') return required(employees, 'sync');
  if (/^\/catalogs\/employees\/hrm\/(titles|title-employees)$/.test(path)) return required(employees, 'titles');
  if (/^\/catalogs\/employees\/hrm\/(companies|departments|employees)\/[^/]+\/enabled$/.test(path) && method === 'PATCH')
    return required(employees, 'status');
}

export function delegatedAdministration(actor: {
  application?: string; role?: string; code?: string; permissionGroupId?: number | null;
  permissionGroup?: { code?: string; isActive: boolean; permissions: unknown } | null;
} | undefined, screen: string, action: PermissionAction) {
  return !adminOnlyGrant(screen, action, actor?.permissionGroup?.code) && actor?.application === 'FLEET' && actor.role !== 'DRIVER' && !actor.code?.startsWith('QLTH-')
    && !!actor.permissionGroupId && !!actor.permissionGroup?.isActive && permits(actor.permissionGroup.permissions, screen, action);
}

// Unknown routes are denied for custom groups. Shared reference GETs do not authorize catalog mutations.
export function requestPermission(
  path: string,
  method: string,
  body: Record<string, unknown> = {},
  query: Record<string, unknown> = {},
  groupCode?: string,
  actorRole?: string,
) {
  const read = ["GET", "HEAD"].includes(method);
  if (!receivesDailyWorkNotices(groupCode) && (
    isExplanationReminderRequest(path, method) ||
    (read && ['/daily-reports/pending-review', '/fleet-insights/reminders'].includes(path)) ||
    (method === 'PATCH' && /^\/fleet-insights\/reminders\/\d+\/read$/.test(path))
  )) return { screens: [], action: 'view' as const };
  if (read && path === DASHBOARD_ASSETS_PATH) return { screens: ['dashboard'], action: 'view' as const };
  const administration = administrationRequest(path, method, body);
  if (administration) return administration;
  if (groupCode === REPAIR_STAFF_GROUP) {
    const ticket = /^\/workshop\/requests\/\d+$/.test(path);
    const list = path === '/workshop/requests' && (query.type === undefined || query.type === 'REPAIR');
    if (read && (ticket || list)) return { screens: ['repairs'], action: 'view' as const };
    const document = /^\/workshop\/requests\/\d+\/documents\/(?!BM12_ACCEPTANCE$)[A-Z0-9_]+$/.test(path);
    if (method === 'PATCH' && (document || ticket && !['HANDED_OVER', 'COMPLETED', 'CANCELLED'].includes(String(body.status))))
      return { screens: ['repairs'], action: 'edit' as const };
    return { screens: [], action: 'view' as const };
  }
  const unitAction: PermissionAction = read ? 'view' : method === 'DELETE' ? 'delete' : method === 'POST' && !path.endsWith('/deactivate') ? 'create' : 'edit';
  if (path.startsWith('/catalogs/unit-drivers/')) return { screens: ['unitDrivers'], action: unitAction };
  if (/^\/operational-locations\/worksites(?:\/|$)/.test(path)) return { screens: [WORKSITES], action: unitAction };
  if (['A02', 'A03', 'A04', IT_GROUP].includes(groupCode || '') && /^\/operational-locations(?:\/|$)/.test(path))
    return { screens: ['unitDepots'], action: unitAction };
  if (isMechanicalRoleAssignmentPath(path)) return { screens: [MECHANICAL_PERSONNEL_ROLES], action: (read ? 'view' : 'edit') as PermissionAction };
  if (read && path === '/work-location-proposals/locations') return { screens: ['workPlans', 'workAssignments', 'workLocationProposals', 'ownLandCatalogs'], action: 'view' as const };
  if (/^\/work-location-proposals(?:\/|$)/.test(path)) return { screens: ['workLocationProposals'], action: (read || /^\/work-location-proposals\/notifications\/\d+\/read$/.test(path) ? 'view' : path.endsWith('/review') ? 'approve' : path.endsWith('/resubmit') ? 'edit' : 'create') as PermissionAction };
  const landType = String(query.catalogType || body.type || '');
  if (usesFixedUnitScope(groupCode) && method === 'DELETE' && /^\/catalogs\/[^/]+$/.test(path) && ['FARM','PLOT','LAND_PARCEL'].includes(landType))
    return { screens: ['ownLandCatalogs'], action: 'delete' as const };
  const landRows = Array.isArray(body.rows) ? body.rows as Record<string, unknown>[] : [];
  if (!read && ((/^\/catalogs(?:\/[^/]+)?$/.test(path) && ['FARM', 'PLOT', 'LAND_PARCEL'].includes(landType)) || /^\/catalogs\/organization\/(preview|apply)$/.test(path) && landRows.length > 0 && landRows.every(row => ['FARM', 'PLOT', 'LAND_PARCEL'].includes(String(row.type))))) return { screens: ['catalogs', 'ownLandCatalogs'], action: (method === 'POST' && !path.includes('/organization/') && path !== '/catalogs/bulk-sync' ? 'create' : 'edit') as PermissionAction };

    if (!read && /^\/driver-management\/unit-directory\/regions\/[^/]+\/enterprises$/.test(path)) return { screens: ['catalogs'], action: 'edit' as PermissionAction };
    if (/^\/driver-management\/unit-directory\/[^/]+\/configure$/.test(path)) return { screens: ['catalogs'], action: 'edit' as PermissionAction };
  if (path === '/fleet-drive/file' && method === 'POST') return {
    screens: body.kind === 'icon' ? ['gps', 'catalogs'] : ['fleet', 'rental', 'catalogs', 'reports', 'dailyReports', 'fieldInspections'], action: 'view' as const,
  };
  if (/^\/fleet-exceptions(?:\/|$)/.test(path)) return { screens: ['workExceptions'], action: (!read && path.endsWith('/settings') ? 'edit' : 'view') as PermissionAction };
  if (/^\/field-inspections(?:\/|$)/.test(path)) return { screens: ['fieldInspections'], action: (read ? 'view' : /^\/field-inspections\/import(?:\/preview)?$/.test(path) ? 'import' : path.endsWith('/close') ? 'approve' : method === 'POST' ? 'create' : 'edit') as PermissionAction };
  if (isExplanationReminderRequest(path, method))
    return { screens: ['exceptionExplanations', 'dailyReports'], action: 'view' as const };
  if (path === '/exception-explanations/diary-preview') return { screens: ['exceptionExplanations'], action: 'create' as const };
  if (/^\/exception-explanations(?:\/|$)/.test(path)) return { screens: ['exceptionExplanations'], action: (read ? 'view' : /\/(review|recall)$/.test(path) ? 'approve' : /\/(draft|submit)$/.test(path) ? 'edit' : 'create') as PermissionAction };
  if (groupCode === IT_GROUP && method === 'PATCH' && /^\/vehicles\/\d+\/meter-evidence$/.test(path))
    return { screens: ['meterChanges'], action: 'create' as const };
  const profileScreens = query.ownership === 'THUÊ' ? ['rental'] : query.ownership === 'KLH' ? ['fleet'] : ['fleet', 'rental'];
  if (read && path === '/enterprise-fleet-history') return { screens: ['allocation', 'borrowing'], action: 'view' as const };
  if (read && /^\/enterprise-fleet-history\/transfers\/\d+$/.test(path)) return { screens: ['allocation'], action: 'view' as const };
  if (read && path === '/vehicles/history/events') return { screens: profileScreens, action: 'view' as const };
  if (read && /^\/maintenance\/vehicles\/\d+\/profile$/.test(path)) return { screens: [...profileScreens, 'maintenance'], action: 'view' as const };
  if (/^\/technical-standards(?:\/|$)/.test(path)) return { screens: ['technicalStandards'], action: (read ? 'view' : path.endsWith('/review') ? 'approve' : path.endsWith('/document') ? 'edit' : method === 'POST' ? 'create' : 'edit') as PermissionAction };
  if (read && path === '/fleet-work/report-export') return { screens: ['workAssignments'], action: 'export' as const };
  if (read && /^\/fleet-work\/batches(?:\/\d+)?$/.test(path)) return { screens: ['workAssignments', 'workPlans'], action: 'view' as const };
  if (path === '/fleet-work/batches/assignment-excel' && method === 'POST') return { screens: ['workAssignments', 'workPlans'], action: 'view' as const };
  if (read && path === '/fleet-work/outside-plan/template') return { screens: ['workAssignments'], action: 'create' as const };
  if (method === 'POST' && /^\/fleet-work\/outside-plan\/excel(?:\/preview)?$/.test(path)) return { screens: ['workAssignments'], action: 'create' as const };
  if (read && ['/fleet-work-plans/template', '/fleet-work-plans/locations'].includes(path)) return { screens: ['workPlans'], action: 'view' as const };
  if (path === '/fleet-work-plans/preview' && method === 'POST') return { screens: ['workPlans'], action: 'create' as const };
  if (/^\/fleet-work-plans\/\d+\/(items|send|review|return)$/.test(path) && method === 'PUT') return { screens: ['workPlans'], action: 'edit' as const };
  if (/^\/fleet-work-plans(?:\/|$)/.test(path)) return { screens: ['workPlans'], action: (read ? 'view' : method === 'POST' ? 'create' : 'edit') as PermissionAction };
  if (/^\/fleet-insights\/contacts(?:\/|$)/.test(path)) return { screens: ['diaryCompliance'], action: read ? 'view' as const : 'edit' as const };
  if (path === '/fleet-insights/dashboard' && read) return { screens: ['dashboard'], action: 'view' as const };
  if ((read && path === '/fleet-insights/reminders') || (method === 'PATCH' && /^\/fleet-insights\/reminders\/\d+\/read$/.test(path))) return { screens: ['diaryCompliance'], action: 'view' as const };
  if (path === '/fleet-insights/remind') return { screens: ['diaryCompliance'], action: 'create' as const };
  if (/^\/fleet-insights\/vehicle-(?:fuel-)?month(?:\/export)?$/.test(path)) return {
    screens: [path.includes('/vehicle-fuel-') ? 'vehicleFuelReport' : 'vehicleActivityReport'],
    action: (path.endsWith('/export') ? 'export' : 'view') as PermissionAction,
  };
  if (path === '/fleet-insights/reports/export' && read) return { screens: query.reportCode === 'BC07' ? ['operationalReports', 'diaryCompliance'] : ['operationalReports'], action: 'export' as const };
  if (read && path === '/fleet-insights/reports' && query.reportContext === 'WORKPLACE')
    return { screens: ['workplace'], action: 'view' as const };
  if (/^\/fleet-insights(?:\/|$)/.test(path)) return { screens: path.endsWith('/sources') ? ['allocation', 'vehicleRequests'] : path.endsWith('/vehicle-day') ? ['vehicleActivityReport', 'operationalReports'] : path.endsWith('/reports') ? query.reportCode === 'BC07' ? ['operationalReports', 'diaryCompliance'] : ['operationalReports'] : ['operationalReports', 'dashboard', 'diaryCompliance'], action: 'view' as const };
  if (path === '/catalogs/employees/hrm/directory' && read) return { screens: ['menuCatalogEmployees'], action: 'view' as const };
  if (/^\/catalogs\/employees\/hrm\/(?:titles|title-employees)$/.test(path) && read) return { screens: ['employeeHrmSync'], action: 'view' as const };
  if (/^\/catalogs\/employees\/hrm\/(?:companies|departments|employees)\/[^/]+\/enabled$/.test(path) && !read) return { screens: ['employeeHrmSync'], action: 'edit' as const };
  if (/^\/catalogs\/employees(?:\/|$)/.test(path) && !read) return { screens: ['employeeHrmSync'], action: (method === 'DELETE' ? 'delete' : 'edit') as PermissionAction };
  if (path === '/vehicle-types/import' && method === 'POST') return { screens: ['menuCatalogVehicles'], action: 'import' as const };
  if (/^\/daily-reports\/windows(?:\/|$)/.test(path)) return { screens: read ? ['reportWindows', 'dailyReports'] : ['reportWindows'], action: (read ? 'view' : path.endsWith('/revoke') ? 'cancel' : 'create') as PermissionAction };
  if (/^\/daily-reports\/meters(?:\/|$)/.test(path)) return { screens: read ? ['meterChanges', 'dailyReports'] : ['meterChanges'], action: (read ? 'view' : 'create') as PermissionAction };
  if (read && path === '/daily-reports/activity/context') return { screens: ['vehicleDayReports', 'dailyReports', 'reportWindows', 'meterChanges'], action: 'view' as const };
  if (/^\/daily-reports\/activity(?:\/|$)/.test(path)) return { screens: ['vehicleDayReports'], action: (read ? 'view' : path.endsWith('/transition') ? body.action === 'confirm' ? 'confirm' : body.action === 'reject' ? 'cancel' : 'edit' : method === 'POST' ? 'create' : 'edit') as PermissionAction };
  if (read && path === '/daily-reports/pending-review') return { screens: ['dailyReports'], action: 'view' as const };
  if (path === '/daily-reports/review-batch') return { screens: Array.isArray(body.rows) && !body.rows.length && Array.isArray(body.activityRows) && body.activityRows.length ? ['vehicleDayReports'] : ['dailyReports'], action: (body.action === 'reject' ? 'cancel' : 'confirm') as PermissionAction };
  if (read && path === '/maintenance/standards') return { screens: ['catalogs', 'maintenance'], action: 'view' as const };
  if (read && path === '/dashboard/fleet-report') return { screens: ['dashboard', 'reports'], action: 'view' as const };
  if ((method === 'POST' && /^\/gps\/overlays\/?$/.test(path)) || (read && /^\/gps\/overlays\/upload-scope\/?$/.test(path))) return { screens: [GPS_KMZ_UPLOAD], action: 'create' as const };
  if (/^\/gps\/overlays(?:\/|$)/.test(path)) return { screens: read ? ['gps', 'menuCatalogGps', 'reports', 'operationalReports', GPS_KMZ_UPLOAD] : ['menuCatalogGps'], action: (read ? 'view' : method === 'DELETE' ? 'delete' : 'create') as PermissionAction };
  if (read && path === '/gps/report-alert-summary') return {
    screens: operationalReportCodes(groupCode).includes('BC10') ? ['reports', 'operationalReports'] : [],
    action: 'view' as const,
  };
  if (read && (path === '/gps/live' || path === '/gps/alarms' || /^\/gps\/vehicles\/\d+\/history$/.test(path))) return { screens: ['gps', 'reports', 'operationalReports'], action: 'view' as const };
  if (read && path === '/gps/map-settings') return { screens: ['catalogs', 'gps', 'reports', 'operationalReports'], action: 'view' as const };
  if (/^\/gps\/(map-settings|vehicle-icons)(?:\/|$)/.test(path)) return { screens: ['catalogs', 'gps'], action: (read ? 'view' : method === 'POST' ? 'create' : method === 'DELETE' ? 'delete' : 'edit') as PermissionAction };
  if (path === '/allocation-workflow/baselines' || path === '/allocation-workflow/baselines/review') return { screens: ['allocation'], action: (read ? 'view' : 'approve') as PermissionAction };
  if (/^\/allocation-workflow(?:\/|$)/.test(path)) {
    if (path.includes('/requests')) return { screens: ['vehicleRequests'], action: (read ? 'view' : method === 'POST' ? 'create' : body.action === 'decide' ? 'approve' : ['mark_seen', 'consider'].includes(String(body.action)) ? 'confirm' : 'edit') as PermissionAction };
    if (read && path === '/allocation-workflow') return { screens: ['allocation', 'vehicleRequests'], action: 'view' as const };
    const workflowAction = path.match(/^\/allocation-workflow\/\d+\/([a-z_]+)$/)?.[1] || String(body.action);
    if (!read && (path === '/allocation-workflow/recall' || path === '/allocation-workflow/signed' || workflowAction === 'complete_signed')) return { screens: ['allocation'], action: 'create' as const };
    if (!read && method === 'PATCH' && workflowAction === 'decision') return { screens: ['allocation'], action: allocationDecisionPermission(groupCode) };
    return { screens: ['allocation'], action: (read ? 'view' : method === 'POST' ? 'create' : ['decision', 'prepare_handover', 'resolve'].includes(workflowAction) ? 'approve' : ['handover', 'receive', 'discrepancy'].includes(workflowAction) ? 'confirm' : 'edit') as PermissionAction };
  }
  if ((method === 'PATCH' && /^\/alerts\/\d+\/read$/.test(path)) || (method === 'POST' && path === '/alerts/read-all')) return { screens: ['alerts'], action: 'view' as const };
  const fleetDocument = path.match(/^\/(fleet-transfers|fleet-borrowings)\/\d+\/documents(?:\/\d+)?$/);
  if (fleetDocument) {
    const screen = fleetDocument[1] === 'fleet-transfers' ? 'allocation' : 'borrowing';
    return { screens: read ? [...profileScreens, screen, 'reports'] : [screen], action: (read ? 'view' : 'edit') as PermissionAction };
  }
  if (read && /^\/(fleet-transfers|fleet-borrowings)$/.test(path) && (query.vehicleId || query.implementId))
    return { screens: [...profileScreens, path === '/fleet-transfers' ? 'allocation' : 'borrowing', 'reports'], action: 'view' as const };
  if (method === 'PATCH' && /^\/fleet-transfers\/\d+$/.test(path))
    return { screens: ['allocation'], action: (body.action === 'handover' || body.action === 'receive' ? 'confirm' : 'edit') as PermissionAction };
  if (path === '/fleet-work/push' && (read || method === 'POST')) return { screens: ['driverDailyReports'], action: 'view' as const };
  if (read && path === '/fleet-work/mine') return { screens: ['driverDailyReports'], action: 'view' as const };
  if (method === 'POST' && /^\/fleet-work\/\d+\/acknowledge$/.test(path)) return { screens: ['driverDailyReports'], action: 'confirm' as const };
  if (method === 'POST' && /^\/fleet-work\/\d+\/acknowledge-on-behalf$/.test(path)) return { screens: ['workAssignments'], action: 'confirm' as const };
  if (/^\/fleet-work(?:\/|$)/.test(path)) return {
    screens: ['workAssignments'], action: (read ? 'view' : path === '/fleet-work/reschedule' ? 'edit' : method === 'POST' ? 'create' : 'edit') as PermissionAction,
  };
  if ((path === '/daily-reports/batch' || path === '/daily-reports') && method === 'POST' && (Array.isArray(body.rows) ? body.rows : [body]).length && (Array.isArray(body.rows) ? body.rows : [body]).every((row: Record<string, unknown>) => row.activity && row.activity !== 'WORKING')) return { screens: ['vehicleDayReports'], action: 'create' as const };
  if (['/daily-reports/unplanned', '/daily-reports/unplanned/batch'].includes(path) && method === 'POST') return { screens: ['dailyReports'], action: 'create' as const };
  if (path === '/daily-reports/scheduled-batch' && (read || method === 'POST')) return { screens: ['dailyReports'], action: 'create' as const };
  if (/^\/daily-reports\/\d+\/reopen$/.test(path) && method === 'POST') return { screens: ['reportWindows'], action: 'create' as const };
  if (path === '/daily-reports/reopen-batch' && (read || method === 'POST') || path === '/daily-reports/reopen-batch/filtered' && read) return { screens: ['reportWindows'], action: 'create' as const };
  if (/^\/daily-reports(?:\/|$)/.test(path)) return {
    screens: ['dailyReports'],
    action: (read ? path.endsWith('/export') ? 'export' : 'view' : path.endsWith('/confirm') ? 'confirm' : path.endsWith('/reject') ? 'cancel' : method === 'POST' && ['/daily-reports', '/daily-reports/batch'].includes(path) ? 'create' : 'edit') as PermissionAction,
  };
  if (method === 'POST' && path === '/fleet-borrowings/repeat-check') return { screens: ['borrowing'], action: 'create' as const };
  if (method === 'PATCH' && /^\/fleet-borrowings\/\d+$/.test(path)) {
    const action = String(body.action);
    return { screens: allowsBorrowingDecision(action, groupCode) ? ['borrowing'] : [], action: borrowingActionPermission(action) };
  }
  // The aggregate includes approved Fleet diaries under the existing report permission and unit scope.
  if (path === '/unit-dispatch/sheet-import/report' && read) return { screens: ['reports'], action: 'view' as const };
  if (/^\/dashboard\/dispatch-report\/exports(?:\/|$)/.test(path)) return { screens: ['reports'], action: 'export' as const };
  let action: PermissionAction = read
    ? "view"
    : method === "DELETE"
      ? "delete"
      : method === "POST"
        ? "create"
        : "edit";
  if (/\/(import|import-row|bulk-import)(\/|$)/.test(path)) action = "import";
  if (!read && /\/deactivate$/.test(path)) action = 'edit';
  if (!read && /^\/catalogs\/organization\/(preview|apply)$/.test(path)) action = 'edit';
  if (/\/(export|cost-report)(\/|$)/.test(path)) action = "export";
  if (/\/(confirm|complete|resolve|receive)(\/|$)/.test(path))
    action = "confirm";
  if (/\/(approve|review)(\/|$)/.test(path)) action = "approve";
  if (/\/(cancel|reject)(\/|$)/.test(path)) action = "cancel";
  if (!read && typeof body.action === 'string') {
    if (['lender_approve', 'cg_approve'].includes(body.action)) action = borrowingActionPermission(body.action);
    else if (['reject', 'return', 'cancel'].includes(body.action)) action = 'cancel';
    else if (['validate', 'handover', 'receive', 'request_return', 'receive_return', 'complete'].includes(body.action)) action = 'confirm';
  }
  const root = path.split("/")[1];
  if (method === 'PATCH' && /^\/vehicles\/\d+\/inspection$/.test(path)) return { screens: ['inspection'], action: 'edit' as const };
  if (root === 'workshop' && !/^\/workshop\/requests\/summary$/.test(path)) {
    const type = String(query.type || body.type || '');
    const screen = ({ REPAIR: 'repairs', MAINTENANCE: 'maintenance', INSPECTION: 'inspection' } as Record<string, string>)[type];
    return { screens: screen ? [screen] : ['repairs', 'maintenance', 'inspection'], action };
  }
  if (
    ["vehicles", "implements"].includes(root) &&
    !/^\/vehicles\/(manufacturers|models|catalogs)/.test(path)
  ) {
    const owner =
      query.ownership ||
      (body.catalogAttributes as Record<string, unknown>)?.ownership;
    return {
      screens:
        owner === "THUÊ"
          ? ["rental"]
          : owner === "KLH"
            ? ["fleet"]
            : ["fleet", "rental"],
      action: method === "PATCH" && /^\/(vehicles|implements)\/\d+\/status$/.test(path) ? "status" as const : action,
    };
  }
  const screens: Record<string, string[]> = {
    dashboard: ["dashboard"],
    "fleet-transfers": ["allocation"],
    "fleet-borrowings": ["borrowing"],
    gps: ["gps"],
    repairs: ["repairs"],
    workshop: ["repairs", "maintenance"],
    maintenance: ["maintenance"],
    alerts: ["alerts"],
    reports: ["reports"],
    "fleet-reports": ["reports"],
    "work-orders": ["reports"],
    catalogs: ["catalogs"],
    "vehicle-types": ["catalogs"],
    "driver-management": ["catalogs"],
    "operational-locations": ["catalogs"],
    vehicles: ["catalogs"],
  };
  return { screens: screens[root] || [], action };
}

// Menu access complements domain actions; shared reference reads remain scoped in their services.
export const vehicleReferenceTypes = ['VEHICLE_GROUP', 'VEHICLE_CATEGORY', 'VEHICLE_ORIGIN', 'PURCHASE_CONDITION', 'SUPPLIER', 'COMPANY_OWNER', 'RENTAL_CONTRACTOR', 'FUEL_TYPE', 'MMTB_CODE', 'ASSET_CLASSIFICATION', 'ASSET_CLASSIFICATION_NEW', 'ASSET_WORK', 'ASSET_OWNERSHIP', 'METER_STATUS', 'CONTRACT_STATUS'];
export function requestMenus(path: string, method: string, query: Record<string, unknown> = {}, body: Record<string, unknown> = {}): string[] {
  if (path === DASHBOARD_ASSETS_PATH && ['GET', 'HEAD'].includes(method)) return ['dashboard'];
  if (/^\/operational-locations\/worksites(?:\/|$)/.test(path)) return [WORKSITES];
  const read = ['GET', 'HEAD'].includes(method);
  if (!read && /^\/catalogs\/work(?:\/[^/]+)?$/.test(path)) return ['menuCatalogJobs'];
  if ((method === 'POST' && /^\/gps\/overlays\/?$/.test(path)) || (read && /^\/gps\/overlays\/upload-scope\/?$/.test(path))) return [GPS_KMZ_UPLOAD];
  if (/^\/gps\/overlays(?:\/|$)/.test(path)) return read ? ['menuGpsLive', 'menuGpsHistory', 'menuGpsFences', 'menuCatalogGps', 'menuReportTrips', GPS_KMZ_UPLOAD] : ['menuCatalogGps'];
  if (read && path === '/gps/report-alert-summary') return ['operationalReports', 'menuReportTrips'];
  if (!read && /^\/vehicles\/(?:manufacturers|models)(?:\/\d+)?$/.test(path)) return ['menuCatalogVehicles'];
  if (!read && /^\/vehicle-types(?:\/|$)/.test(path)) return ['menuCatalogVehicles'];
  if (!read && /^\/(driver-management\/(?:units|unit-directory)|operational-locations)(?:\/|$)/.test(path)) return ['menuCatalogUnits'];
  if (!read && /^\/catalogs(?:\/[^/]+(?:\/deactivate)?)?$/.test(path)) {
    const type = String(query.catalogType || body.type || '');
    if (type === 'ASSET_STATUS') return ['menuCatalogStatus'];
    if (type === 'INSPECTION_TYPE') return ['menuCatalogInspection'];
    if (vehicleReferenceTypes.includes(type)) return ['menuCatalogVehicles'];
    if (['COMPLEX', 'REGION'].includes(type)) return ['menuCatalogCompany', 'menuCatalogUnits'];
    if (['ENTERPRISE', 'FARM', 'PLOT', 'LAND_PARCEL'].includes(type)) return ['menuCatalogCompany'];
  }
  if (path === '/maintenance/standards') return ['menuCatalogMaintenance'];
  if (read && /^\/enterprise-fleet-history\/transfers\/\d+$/.test(path)) return ['menuAllocationHistory'];
  if (path === '/allocation-workflow/signed' || path === '/allocation-workflow/recall') return ['menuAllocation'];
  if (/^\/allocation-workflow\/\d+\/complete_signed$/.test(path)) return ['menuAllocationHistory'];
  if (path === '/allocation-workflow/baselines' || path === '/allocation-workflow/baselines/review') return ['menuAllocation'];
  if (/^\/allocation-workflow\/\d+\/(decision|review|return)$/.test(path)) return ['menuAllocationHistory'];
  if (path === '/allocation-workflow/notifications') return ['menuAllocationHistory'];
  if (path === '/allocation-workflow') return read ? ['menuAllocation', 'menuAllocationHistory', 'vehicleRequests'] : ['menuAllocation'];
  if (/^\/allocation-workflow\/requests(?:\/|$)/.test(path)) return ['vehicleRequests'];
  if (/^\/allocation-workflow\/\d+\//.test(path)) return ['menuAllocationHistory'];
  if (/^\/fleet-transfers(?:\/|$)/.test(path)) return read ? ['menuAllocationHistory', 'menuReportFleet'] : method === 'POST' && !/documents/.test(path) ? ['menuAllocation'] : ['menuAllocationHistory'];
  if (/^\/gps\/vehicles\/\d+\/history$/.test(path)) return ['menuGpsHistory', 'operationalReports', 'menuReportTrips'];
  if (/^\/gps\/(map-settings|vehicle-icons)/.test(path) && !read) return ['menuCatalogGps'];
  if (read && path === '/gps/map-settings') return ['menuGpsLive', 'menuGpsHistory', 'menuGpsFences', 'menuGpsSpeed', 'menuCatalogGps', 'operationalReports', 'menuReportTrips'];
  if (/^\/gps\/geofences/.test(path)) return read ? ['menuGpsLive', 'menuGpsFences', 'menuGpsSpeed'] : ['menuGpsFences', 'menuGpsSpeed'];
  if (/^\/gps\/(alarms|speed-alerts)/.test(path)) return ['menuGpsSpeed', 'operationalReports', 'menuReportTrips'];
  if (/^\/gps\/devices/.test(path)) return ['menuGpsDevices', 'menuGpsLive', 'menuGpsOffline'];
  if (/^\/gps\/vehicles\/\d+\/connection-history$/.test(path)) return ['menuGpsDevices'];
  if (/^\/gps\/vehicles\/\d+\/connection$/.test(path)) return ['menuGpsDevices'];
  if (/^\/gps(?:\/|$)/.test(path)) return path === '/gps/live' ? ['menuGpsLive', 'menuGpsHistory', 'menuGpsDevices', 'menuGpsFences', 'menuGpsSpeed', 'menuGpsOffline', 'menuCatalogGps', 'operationalReports', 'menuReportTrips'] : ['menuGpsLive', 'menuGpsHistory', 'menuGpsDevices', 'menuGpsFences', 'menuGpsSpeed', 'menuGpsOffline', 'menuCatalogGps'];
  if (path === '/alerts' || /^\/alerts\/\d+(?:\/read)?$/.test(path)) return ['RESOLVED', 'DISMISSED'].includes(String(query.status)) ? ['menuAlertsHistory'] : ['menuAlertsOpen'];
  if (/^\/alerts\/\d+\/status$/.test(path)) return ['menuAlertsOpen'];
  if (/^\/alerts(?:\/|$)/.test(path)) return ['menuAlertsOpen', 'menuAlertsHistory', 'menuCatalogGps'];
  if (/^\/catalogs\/employees(?:\/|$)/.test(path)) return ['menuCatalogEmployees', 'operators'];
  if (/^\/catalogs\/personnel(?:\/|$)/.test(path)) return ['menuCatalogEmployees'];
  if (/^\/catalogs\/companies(?:\/|$)/.test(path)) return ['menuCatalogCompany'];
  if (path === '/unit-dispatch/sheet-import/report' || /^\/dashboard\/dispatch-report/.test(path)) return ['menuReportDaily'];
  if (path === '/dashboard/fleet-report' && read) return ['dashboard', 'menuReportFleet'];
  if (/^\/fleet-reports(?:\/|$)/.test(path)) return ['menuReportFleet'];
  return [];
}
