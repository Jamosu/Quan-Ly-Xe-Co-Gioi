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
};
export type PermissionAction = keyof typeof PERMISSION_ACTIONS;
export const allocationDecisionPermission = (groupCode?: string): PermissionAction => groupCode === 'A03' ? 'edit' : 'approve';
export type PermissionMap = Record<string, PermissionAction[]>;
// Profile DELETE routes archive assets. Keep the existing permission key for saved groups.
export function permitsFleetProfileDelete(actor: { role?: string; application?: string; permissionGroupId?: number | null; permissionGroup?: { isActive: boolean; permissions: unknown } | null } | undefined, path: string, method: string) {
  return method === 'DELETE' && /^\/(?:api\/)?(vehicles|implements)\/\d+$/.test(path.split('?')[0]) &&
    actor?.role === 'FARM_MANAGER' && actor.application === 'FLEET' && !!actor.permissionGroupId &&
    !!actor.permissionGroup?.isActive && ['fleet', 'rental'].some(screen => permits(actor.permissionGroup!.permissions, screen, 'delete'));
}
export const TCG_UNIT_GROUP = 'A04';
export const IT_GROUP = 'A06';
export const usesFixedUnitScope = (code?: string) => code === TCG_UNIT_GROUP || code === 'A05';
export const DRIVER_GROUP = 'DRIVER';
export function canAssignFleetGroup(role: string | undefined, currentCode: string | undefined, targetCode: string) {
  if (role === 'DRIVER') return targetCode === DRIVER_GROUP;
  if (targetCode === DRIVER_GROUP || (usesFixedUnitScope(targetCode) || targetCode === IT_GROUP) && role !== 'FARM_MANAGER') return false;
  return currentCode !== TCG_UNIT_GROUP || targetCode === TCG_UNIT_GROUP;
}
export const DRIVER_GROUP_ACTIONS: PermissionMap = { driverDailyReports: ['view', 'create', 'edit'], alerts: ['view'], menuAlertsOpen: ['view'] };
export const IT_GROUP_ACTIONS: PermissionMap = {
  dashboard: ['view'], workplace: ['view'], fleet: ['view'], rental: ['view'], operationalReports: ['view'],
};
export const TCG_UNIT_ACTIONS: PermissionMap = {
  workplace: ['view'],
  gps: ['view'],
  menuGpsLive: ['view'],
  menuGpsHistory: ['view'],
  dashboard: ['view'],
  diaryCompliance: ['view', 'create', 'export'],
  menuReportTrips: ['view'],
  alerts: ['view'],
  menuAlertsOpen: ['view'],
  workReminders: ['view', 'create'],
  fieldInspections: ['view'],
  exceptionExplanations: ['view', 'edit'],
  menuFleetHistory: ['view'],
  menuAllocationHistory: ['view'],
  allocation: ['view', 'confirm'],
  vehicleRequests: ['view', 'create', 'confirm'],
  borrowing: ['view', 'create', 'approve', 'confirm', 'cancel'],
  fleet: ['view'],
  rental: ['view'],
  dailyReports: ['view', 'create', 'edit', 'export', 'confirm', 'cancel'],
  workAssignments: ['view', 'create', 'edit'],
  reports: ['view', 'export'],
  menuReportDaily: ['view'],
  catalogs: ['view'],
  menuCatalogEmployees: ['view'],
  operators: ['view', 'create', 'edit'],
  workPlans: ['view', 'create', 'edit', 'confirm'],
  workPlanAcceptance: ['view', 'edit'],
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
export interface PermissionScreenDefinition { key: string; group: string; name: string; paths: readonly string[]; actions: readonly PermissionAction[]; parent?: string | null; adminOnly?: boolean; actionLabels?: Partial<Record<PermissionAction, string>>; }
export const PERMISSION_MENUS: readonly PermissionScreenDefinition[] = [
  { key: 'menuAllocationDecisions', parent: 'allocation', group: 'Phân bổ & Mượn', name: 'Quyết định TGĐ (UC11)', paths: ['^/doi-xe/quyet-dinh-tgd(/|$)'], actions: ['view'] },
  { "key": "menuAllocation", "parent": "allocation", "group": "Phân bổ & Mượn", "name": "Phân xe", "paths": ["^/doi-xe/(phan-xe|giao-nhan)(/|$)"], "actions": ["view"] },
  { "key": "menuAllocationHistory", "parent": "allocation", "group": "Phân bổ & Mượn", "name": "Lịch sử biến động xe", "paths": ["^/doi-xe/lich-su(?:-phan-xe)?$"], "actions": ["view"] },
  { "key": "menuGpsLive", "parent": "gps", "group": "GPS & Giám sát", "name": "Bản đồ Xe/MMTB", "paths": ["^/gps/(realtime|tracksolid)(/|$)"], "actions": ["view"] },
  { "key": "menuGpsHistory", "parent": "gps", "group": "GPS & Giám sát", "name": "Lịch sử hành trình", "paths": ["^/gps/playback(/|$)"], "actions": ["view"] },
  { "key": "menuGpsDevices", "parent": "gps", "group": "GPS & Giám sát", "name": "Thiết bị GPS & Cảm biến", "paths": ["^/doi-xe/gps-cam-bien(/|$)"], "actions": ["view"] },
  { "key": "menuGpsFences", "parent": "gps", "group": "GPS & Giám sát", "name": "Vùng giám sát", "paths": ["^/gps/geofence(/|$)"], "actions": ["view"] },
  { "key": "menuGpsSpeed", "parent": "gps", "group": "GPS & Giám sát", "name": "Cảnh báo tốc độ & Vùng", "paths": ["^/gps/speed-alert(/|$)"], "actions": ["view"] },
  { "key": "menuGpsOffline", "parent": "gps", "group": "GPS & Giám sát", "name": "Nhật ký mất kết nối", "paths": ["^/gps/offline-logs(/|$)"], "actions": ["view"] },
  { "key": "menuReportFleet", "parent": "reports", "group": "Báo cáo", "name": "Tổng hợp Xe/MMTB theo KLH", "paths": ["^/bao-cao/so-sanh-klh(/|$)"], "actions": ["view"] },
  { key: 'menuFleetHistory', group: 'Báo cáo', name: 'Lịch sử từng xe', paths: ['^/bao-cao/lich-su-xe$'], actions: ['view'] },
  { "key": "menuReportDaily", "parent": "reports", "group": "Báo cáo", "name": "Báo cáo ngày tổng hợp", "paths": ["^/bao-cao/danh-sach-lenh-dieu-xe(/|$)"], "actions": ["view"] },
  { "key": "menuCatalogJobs", "parent": "catalogs", "group": "Danh mục", "name": "Công việc", "paths": ["^/danh-muc/cong-viec(/|$)"], "actions": ["view"] },
  { "key": "menuCatalogVehicles", "parent": "catalogs", "group": "Danh mục", "name": "Quản lý nhóm/loại xe", "paths": ["^/danh-muc/loai-xe(/|$)"], "actions": ["view"] },
  { "key": "menuCatalogCompany", "parent": "catalogs", "group": "Danh mục", "name": "Cơ cấu công ty", "paths": ["^/danh-muc/co-cau-cong-ty(/|$)"], "actions": ["view"] },
  { "key": "menuCatalogUnits", "parent": "catalogs", "group": "Danh mục", "name": "Cơ cấu cơ giới: Khu vực → Đơn vị & Nhân sự phụ trách", "paths": ["^/danh-muc/co-cau-don-vi(/|$)"], "actions": ["view"] },
  { "key": "menuCatalogEmployees", "parent": "catalogs", "group": "Danh mục", "name": "Quản lý nhân viên", "paths": ["^/danh-muc/(nhan-vien|tai-xe)(/|$)"], "actions": ["view"] },
  { key: 'employeeHrmSync', parent: 'menuCatalogEmployees', group: 'Danh mục', name: 'Quản trị nhân sự và đồng bộ HRM', paths: [], actions: [], adminOnly: true },
  { "key": "menuCatalogStatus", "parent": "catalogs", "group": "Danh mục", "name": "Trạng thái Xe/MMTB", "paths": ["^/danh-muc/trang-thai(/|$)"], "actions": ["view"] },
  { "key": "menuCatalogInspection", "parent": "catalogs", "group": "Danh mục", "name": "Loại đăng kiểm/kiểm định", "paths": ["^/danh-muc/loai-dang-kiem(/|$)"], "actions": ["view"] },
  { "key": "menuCatalogMaintenance", "parent": "catalogs", "group": "Danh mục", "name": "Định mức bảo dưỡng", "paths": ["^/danh-muc/dinh-muc-bao-duong(/|$)"], "actions": ["view"] },
  { "key": "menuCatalogGps", "parent": "catalogs", "group": "Danh mục", "name": "Cấu hình GPS", "paths": ["^/danh-muc/(cau-hinh-gps|bieu-tuong-xe-gps|lop-ban-do-gps)(/|$)"], "actions": ["view"] },
  { "key": "menuAlertsOpen", "parent": "alerts", "group": "Cảnh báo", "name": "Cảnh báo chưa xử lý theo nghiệp vụ", "paths": ["^/canh-bao/chua-xu-ly(/|$)"], "actions": ["view"] },
  { "key": "menuAlertsHistory", "parent": "alerts", "group": "Cảnh báo", "name": "Lịch sử xử lý", "paths": ["^/canh-bao/lich-su(/|$)"], "actions": ["view"] },
  { "key": "menuAdminUsers", "parent": null, "group": "Quản trị hệ thống", "name": "Người dùng, Nhóm quyền & phạm vi đơn vị", "paths": ["^/phan-quyen/(nguoi-dung|vai-tro|don-vi)(/|$)"], "actions": [], "adminOnly": true },
  { "key": "menuAdminGroups", "parent": null, "group": "Quản trị hệ thống", "name": "Nhóm quyền & phạm vi đơn vị", "paths": ["^/phan-quyen/nhom-quyen(/|$)"], "actions": [], "adminOnly": true },
  { "key": "menuAdminAudit", "parent": null, "group": "Quản trị hệ thống", "name": "Nhật ký hệ thống", "paths": ["^/phan-quyen/audit(/|$)"], "actions": [], "adminOnly": true },
];
export const PERMISSION_SCREENS: readonly PermissionScreenDefinition[] = [
  { key: 'workplace', group: 'Công việc hằng ngày', name: 'Xem Workplace', paths: ['^/workplace/?$'], actions: ['view'] },
  { key: 'workExceptions', group: 'Công việc hằng ngày', name: 'Ngoại lệ vận hành và đối chiếu GPS (UC19, UC31)', paths: ['^/ngoai-le-van-hanh(/|$)'], actions: ['view', 'edit'], actionLabels: { edit: 'Cấu hình ngưỡng nhiên liệu' } },
  { key: 'fieldInspections', group: 'Công việc hằng ngày', name: 'Kiểm tra hiện trường (UC20)', paths: ['^/kiem-tra-hien-truong(/|$)'], actions: ['view', 'create', 'edit', 'approve', 'import'] },
  { key: 'exceptionExplanations', group: 'Công việc hằng ngày', name: 'Giải trình ngoại lệ (UC21)', paths: ['^/giai-trinh-ngoai-le(/|$)'], actions: ['view', 'create', 'edit', 'approve'], actionLabels: { create: 'Lập yêu cầu giải trình', edit: 'Lưu nháp / Gửi / Bổ sung', approve: 'Đánh giá / Trả bổ sung / Đóng sổ' } },
  { key: 'operators', group: 'Danh mục', name: 'Thao tác hồ sơ nhân viên (gồm tài xế)', paths: [], actions: ['view', 'create', 'edit'] },
  { key: 'workReminders', group: 'Công việc hằng ngày', name: 'Đôn đốc tài xế chưa gửi nhật ký — tại Giao công việc', paths: [], actions: ['view', 'create'] },
  { key: 'workPlans', group: 'Công việc hằng ngày', name: 'Kế hoạch đơn vị (UC16)', paths: ['^/ke-hoach-xi-nghiep(/tao-moi)?/?$', '^/ke-hoach-xi-nghiep/[1-9][0-9]*/?$', '^/giao-cong-viec/dot-cong-viec(/|$)'], actions: ['view', 'create', 'edit', 'confirm'], actionLabels: { create: 'Tạo kế hoạch / kiểm tra tệp', edit: 'Lưu, gửi kiểm tra và xử lý kế hoạch' } },
  { key: 'operationalReports', group: 'Báo cáo', name: 'Hiệu quả vận hành — 10 loại báo cáo', paths: ['^/bao-cao/hieu-qua-van-hanh(/|$)'], actions: ['view', 'export'] },
  { key: 'workPlanAcceptance', parent: 'workPlans', group: 'Công việc hằng ngày', name: 'Nghiệm thu khối lượng đợt công việc (UC16)', paths: [], actions: ['view', 'edit', 'confirm'], actionLabels: { edit: 'Đề nghị / đối chiếu nghiệm thu', confirm: 'Xác nhận / thống nhất nghiệm thu' } },
  { key: 'vehicleActivityReport', group: 'Báo cáo', name: 'Nhật ký hoạt động xe', paths: ['^/bao-cao/xe-ngay(/|$)'], actions: ['view', 'export'], actionLabels: { export: 'Xuất báo cáo Excel, Word và in' } },
  { key: 'vehicleFuelReport', group: 'Báo cáo', name: 'Bảng kê nhiên liệu xe', paths: ['^/bao-cao/nhien-lieu-theo-xe(/|$)'], actions: ['view', 'export'], actionLabels: { export: 'Xuất báo cáo Excel, Word và in' } },
  { key: 'diaryCompliance', group: 'Báo cáo', name: 'Tuân thủ nhập liệu (UC22 / BC07)', paths: ['^/bao-cao/hieu-qua-van-hanh[?]report=tuan-thu(?:&|$)', '^/bao-cao/tuan-thu-nhap-lieu(/|$)'], actions: ['view', 'create', 'edit', 'export'], actionLabels: { create: 'Gửi nhắc quá hạn D+3', edit: 'Quản lý trách nhiệm nhập liệu' } },
  {
    key: "dashboard",
    group: "Tổng quan",
    name: "Dashboard",
    paths: ["^/dashboard$"],
    actions: ["view"],
  },
  {
    key: "fleet",
    actionLabels: { delete: 'Loại biên' },
    group: "Xe & MMTB",
    name: "Hồ sơ xe mua",
    paths: [
      "^/doi-xe$",
      "^/doi-xe/(ho-so-xe|mmtb|thiet-bi|tai-san-khac|mau)(/|$)",
    ],
    actions: [...rw, "import", "delete"],
  },
  {
    key: "rental",
    actionLabels: { delete: 'Loại biên' },
    group: "Xe & MMTB",
    name: "Hồ sơ xe thuê",
    paths: ["^/doi-xe/xe-thue"],
    actions: [...rw, "import", "delete"],
  },
  {
    // Thao tác từng xe/chọn nhiều dùng allocation.create cho Phân bổ/Điều chuyển và borrowing.create cho Mượn xe.
    key: "allocation",
    group: "Phân bổ & Mượn",
    name: "Thao tác giao nhận · Phân bổ, điều chuyển, thu hồi",
    paths: ["^/doi-xe/(phan-xe|giao-nhan|lich-su-phan-xe)"],
    actions: [...rw, "confirm", "approve"],
  },
  { key: 'vehicleRequests', group: 'Phân bổ & Mượn', name: 'Nhu cầu bổ sung xe (UC13)', paths: ['^/doi-xe/nhu-cau-bo-sung$'], actions: [...rw, 'approve', 'confirm'] },
  {
    key: "borrowing",
    group: "Phân bổ & Mượn",
    name: "Mượn / Cho mượn",
    paths: ["^/doi-xe/tiep-nhan"],
    actions: [...rw, "confirm", "approve", "cancel"],
  },
  {
    key: "gps",
    group: "GPS & Giám sát",
    name: "Bản đồ, hành trình & vùng giám sát",
    paths: ["^/gps(/|$)", "^/doi-xe/gps-cam-bien"],
    actions: [...rw, "delete"],
  },
  {
    key: "repairs",
    group: "Theo dõi trạng thái xe",
    name: "Hư hỏng / Sửa chữa",
    paths: [
      "^/xuong-btsc/(sua-chua|tai-san-hu-hong|yeu-cau|phieu-sua-chua|tien-do)",
    ],
    actions: [...rw, "confirm", "cancel"],
  },
  {
    key: "maintenance",
    group: "Theo dõi trạng thái xe",
    name: "Bảo dưỡng",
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
    actions: ["view", "create", "edit"],
    actionLabels: { create: "Giao công việc theo kế hoạch / ngoài kế hoạch" },
  },
  {
    key: "dailyReports",
    group: "Công việc hằng ngày",
    name: "Nhật ký ngày — nhập trực tiếp / theo việc, nhập hộ & duyệt",
    paths: ["^/nhap-bao-cao-ngay(/|$)"],
    actions: [...rw, "confirm"],
    actionLabels: {
      create: 'Tạo báo cáo ngày / Nhập theo việc / Nhập phát sinh',
      edit: 'Chỉnh sửa số liệu nhật ký đã gửi',
      confirm: 'Duyệt và đóng sổ nhật ký',
    },
  },
  {
    key: 'driverDailyReports',
    group: 'Công việc hằng ngày',
    name: 'Nhật ký tài xế (chỉ công việc và nhật ký của mình)',
    paths: ['^/mobile/driver(/|$)', '^/nhat-ky-tai-xe\\.html$'],
    actions: ['view', 'create', 'edit'],
    actionLabels: { view: 'Xem công việc, đợt lũy kế và nhật ký', edit: 'Sửa nhật ký trước khi duyệt' },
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
    name: "Danh mục Xe/MMTB",
    paths: ["^/danh-muc(/|$)"],
    actions: [...rw, "delete"],
  },
  {
    key: "alerts",
    group: "Cảnh báo",
    name: "Cảnh báo & Thông báo",
    paths: ["^/canh-bao(/|$)", "^/doi-xe/quan-l[iy]-sos"],
    actions: ["view", "edit", "confirm", "export"],
  },
  { key: 'vehicleDayReports', group: 'Công việc hằng ngày', name: 'Nhật ký ngày — tình trạng xe không hoạt động', paths: ['^/nhap-bao-cao-ngay(/|$)'], actions: ['view', 'create', 'edit', 'confirm', 'cancel'] },
  { key: 'reportWindows', group: 'Công việc hằng ngày', name: 'Nhật ký ngày — Chuyên viên Ban Cơ giới cho phép nhập bù quá D+3', paths: ['^/nhap-bao-cao-ngay(/|$)'], actions: ['view', 'create', 'cancel'], actionLabels: { create: 'Mở hạn nhập bù / Mở sổ nhật ký', cancel: 'Thu hồi hạn nhập bù' } },
  { key: 'meterChanges', group: 'Xe & MMTB', name: 'Đồng hồ tại hồ sơ xe mua/thuê — kèm minh chứng', paths: ['^/doi-xe($|/)'], actions: ['view', 'create'], actionLabels: { create: 'Thay / Hiệu chỉnh đồng hồ' } },
  ...PERMISSION_MENUS,
] as const;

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
  const actions = (permissions as PermissionMap)[screen];
  return (
    Array.isArray(actions) &&
    actions.includes("view") &&
    actions.includes(action)
  );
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
  if (path === '/fleet-drive/file' && method === 'POST') return {
    screens: body.kind === 'icon' ? ['gps', 'catalogs'] : ['fleet', 'rental', 'catalogs', 'reports', 'dailyReports', 'fieldInspections'], action: 'view' as const,
  };
  if (/^\/fleet-exceptions(?:\/|$)/.test(path)) return { screens: ['workExceptions'], action: (!read && path.endsWith('/settings') ? 'edit' : 'view') as PermissionAction };
  if (/^\/field-inspections(?:\/|$)/.test(path)) return { screens: ['fieldInspections'], action: (read ? 'view' : /^\/field-inspections\/import(?:\/preview)?$/.test(path) ? 'import' : path.endsWith('/close') ? 'approve' : method === 'POST' ? 'create' : 'edit') as PermissionAction };
  if (/^\/exception-explanations(?:\/|$)/.test(path)) return { screens: ['exceptionExplanations'], action: (read || /^\/exception-explanations\/reminders\/\d+\/read$/.test(path) ? 'view' : path.endsWith('/review') ? 'approve' : /\/(draft|submit)$/.test(path) ? 'edit' : 'create') as PermissionAction };
  const profileScreens = query.ownership === 'THUÊ' ? ['rental'] : query.ownership === 'KLH' ? ['fleet'] : ['fleet', 'rental'];
  if (read && path === '/enterprise-fleet-history') return { screens: ['allocation', 'borrowing'], action: 'view' as const };
  if (read && /^\/enterprise-fleet-history\/transfers\/\d+$/.test(path)) return { screens: ['allocation'], action: 'view' as const };
  if (read && path === '/vehicles/history/events') return { screens: profileScreens, action: 'view' as const };
  if (read && /^\/maintenance\/vehicles\/\d+\/profile$/.test(path)) return { screens: [...profileScreens, 'maintenance'], action: 'view' as const };
  if (/^\/technical-standards(?:\/|$)/.test(path)) return { screens: ['technicalStandards'], action: (read ? 'view' : path.endsWith('/review') ? 'approve' : path.endsWith('/document') ? 'edit' : method === 'POST' ? 'create' : 'edit') as PermissionAction };
  if (/^\/daily-reports\/assignments\/\d+\/remind$/.test(path)) return { screens: ['workReminders'], action: 'create' as const };
  if (read && /^\/fleet-work\/batches(?:\/\d+)?$/.test(path)) return { screens: ['workAssignments', 'workPlans'], action: 'view' as const };
  if (method === 'POST' && /^\/fleet-work-plans\/batches\/\d+\/acceptance$/.test(path)) return { screens: groupCode === TCG_UNIT_GROUP || groupCode === 'A05' ? ['workPlanAcceptance'] : ['workPlanAcceptance', 'workPlans'], action: (['request', 'reconcile'].includes(String(body.action)) ? 'edit' : 'confirm') as PermissionAction };
  if (path === '/fleet-work-plans/template' && read) return { screens: ['workPlans'], action: 'view' as const };
  if (path === '/fleet-work-plans/preview' && method === 'POST') return { screens: ['workPlans'], action: 'create' as const };
  if (/^\/fleet-work-plans\/\d+\/send$/.test(path) && method === 'PUT') return { screens: ['workPlans'], action: 'edit' as const };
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
  if (/^\/catalogs\/employees(?:\/|$)/.test(path) && !read) return { screens: ['employeeHrmSync'], action: 'edit' as const };
  if (/^\/daily-reports\/windows(?:\/|$)/.test(path)) return { screens: read ? ['reportWindows', 'dailyReports', 'driverDailyReports'] : ['reportWindows'], action: (read ? 'view' : path.endsWith('/revoke') ? 'cancel' : 'create') as PermissionAction };
  if (/^\/daily-reports\/meters(?:\/|$)/.test(path)) return { screens: read ? ['meterChanges', 'dailyReports', 'driverDailyReports'] : ['meterChanges'], action: (read ? 'view' : 'create') as PermissionAction };
  if (read && path === '/daily-reports/activity/context') return { screens: actorRole === 'DRIVER' ? ['driverDailyReports'] : ['vehicleDayReports', 'dailyReports', 'reportWindows', 'meterChanges'], action: 'view' as const };
  if (/^\/daily-reports\/activity(?:\/|$)/.test(path)) return { screens: [actorRole === 'DRIVER' ? 'driverDailyReports' : 'vehicleDayReports'], action: (read ? 'view' : path.endsWith('/transition') ? body.action === 'confirm' ? 'confirm' : body.action === 'reject' ? 'cancel' : 'edit' : method === 'POST' ? 'create' : 'edit') as PermissionAction };
  if (read && path === '/daily-reports/pending-review') return { screens: ['dailyReports'], action: 'view' as const };
  if (path === '/daily-reports/review-batch') return { screens: Array.isArray(body.rows) && !body.rows.length && Array.isArray(body.activityRows) && body.activityRows.length ? ['vehicleDayReports'] : ['dailyReports'], action: (body.action === 'reject' ? 'cancel' : 'confirm') as PermissionAction };
  if (read && path === '/maintenance/standards') return { screens: ['catalogs', 'maintenance'], action: 'view' as const };
  if (read && path === '/dashboard/fleet-report') return { screens: ['dashboard', 'reports'], action: 'view' as const };
  if (read && path === '/gps/report-alert-summary') return {
    screens: operationalReportCodes(groupCode).includes('BC10') ? ['reports', 'operationalReports'] : [],
    action: 'view' as const,
  };
  if (read && (path === '/gps/live' || path === '/gps/alarms' || /^\/gps\/vehicles\/\d+\/history$/.test(path))) return { screens: ['gps', 'reports', 'operationalReports'], action: 'view' as const };
  if (read && path === '/gps/map-settings') return { screens: ['catalogs', 'gps', 'reports', 'operationalReports'], action: 'view' as const };
  if (/^\/gps\/(map-settings|vehicle-icons)(?:\/|$)/.test(path)) return { screens: ['catalogs', 'gps'], action: (read ? 'view' : method === 'POST' ? 'create' : method === 'DELETE' ? 'delete' : 'edit') as PermissionAction };
  if (path === '/allocation-workflow/decisions/direct') return { screens: ['allocation'], action: 'approve' as const };
  if (path === '/allocation-workflow/baselines' || path === '/allocation-workflow/baselines/review') return { screens: ['allocation'], action: (read ? 'view' : 'approve') as PermissionAction };
  if (/^\/allocation-workflow(?:\/|$)/.test(path)) {
    if (path.includes('/requests')) return { screens: ['vehicleRequests'], action: (read ? 'view' : method === 'POST' ? 'create' : body.action === 'decide' ? 'approve' : ['mark_seen', 'consider'].includes(String(body.action)) ? 'confirm' : 'edit') as PermissionAction };
    if (read && path === '/allocation-workflow') return { screens: ['allocation', 'vehicleRequests'], action: 'view' as const };
    const workflowAction = path.match(/^\/allocation-workflow\/\d+\/([a-z_]+)$/)?.[1] || String(body.action);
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
  if (/^\/fleet-work(?:\/|$)/.test(path)) return {
    screens: ['workAssignments'], action: (read ? 'view' : path === '/fleet-work/reschedule' ? 'edit' : method === 'POST' ? 'create' : 'edit') as PermissionAction,
  };
  if ((path === '/daily-reports/batch' || path === '/daily-reports') && method === 'POST' && (Array.isArray(body.rows) ? body.rows : [body]).length && (Array.isArray(body.rows) ? body.rows : [body]).every((row: Record<string, unknown>) => row.activity && row.activity !== 'WORKING')) return { screens: ['vehicleDayReports'], action: 'create' as const };
  if (['/daily-reports/unplanned', '/daily-reports/unplanned/batch'].includes(path) && method === 'POST') return { screens: ['dailyReports'], action: 'create' as const };
  if (/^\/daily-reports\/\d+\/reopen$/.test(path) && method === 'POST') return { screens: ['reportWindows'], action: 'create' as const };
  if (/^\/daily-reports(?:\/|$)/.test(path)) return {
    screens: [actorRole === 'DRIVER' ? 'driverDailyReports' : 'dailyReports'],
    action: (read ? path.endsWith('/export') ? 'export' : 'view' : path.endsWith('/confirm') ? 'confirm' : path.endsWith('/reject') ? 'cancel' : method === 'POST' && ['/daily-reports', '/daily-reports/batch'].includes(path) ? 'create' : 'edit') as PermissionAction,
  };
  if (method === 'PATCH' && /^\/fleet-borrowings\/\d+$/.test(path)) {
    const action = String(body.action);
    return { screens: ['borrowing'], action: (['lender_approve', 'cg_approve', 'propose_adjustment', 'approve_extension', 'resolve_discrepancy'].includes(action) ? 'approve' : ['reject', 'reject_extension'].includes(action) ? 'cancel' : action === 'request_extension' ? 'create' : 'confirm') as PermissionAction };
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
    if (['lender_approve', 'cg_approve'].includes(body.action)) action = 'approve';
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
      action,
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
export function requestMenus(path: string, method: string, query: Record<string, unknown> = {}, body: Record<string, unknown> = {}): string[] {
  const read = ['GET', 'HEAD'].includes(method);
  if (read && path === '/gps/report-alert-summary') return ['operationalReports', 'menuReportTrips'];
  if (!read && /^\/vehicle-types(?:\/|$)/.test(path)) return ['menuCatalogVehicles'];
  if (!read && /^\/(driver-management\/units|operational-locations)(?:\/|$)/.test(path)) return ['menuCatalogUnits'];
  if (!read && /^\/catalogs(?:\/[^/]+(?:\/deactivate)?)?$/.test(path)) {
    const type = String(query.catalogType || body.type || '');
    if (['VEHICLE_GROUP', 'VEHICLE_CATEGORY'].includes(type)) return ['menuCatalogVehicles'];
    if (['COMPLEX', 'REGION'].includes(type)) return ['menuCatalogCompany', 'menuCatalogUnits'];
    if (['ENTERPRISE', 'FARM', 'PLOT', 'LAND_PARCEL'].includes(type)) return ['menuCatalogCompany'];
  }
  if (path === '/maintenance/standards') return ['menuCatalogMaintenance'];
  if (read && /^\/enterprise-fleet-history\/transfers\/\d+$/.test(path)) return ['menuAllocationHistory'];
  if (path === '/allocation-workflow/decisions' || path === '/allocation-workflow/decisions/direct') return ['menuAllocationDecisions'];
  if (path === '/allocation-workflow/baselines' || path === '/allocation-workflow/baselines/review') return ['menuAllocation'];
  if (/^\/allocation-workflow\/\d+\/(decision|review|return)$/.test(path)) return ['menuAllocationHistory', 'menuAllocationDecisions'];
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
