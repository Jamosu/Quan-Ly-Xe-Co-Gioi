import { Boxes, Building2, ClipboardList, Layers, MapPin, Settings2, ShieldCheck, Tractor, Truck, Users, Wrench } from 'lucide-react';
import { FLEET_MAINTENANCE_STANDARDS_ENABLED } from '../../../backend/src/permissions/permission-catalog';

export const MISSING_FLEET_GROUP = { value: '__MISSING_GROUP__', label: 'Chưa có nhóm danh mục' };

export const MOTORIZED_FLEET_GROUPS: readonly string[] = ['MAY_CONG_TRINH', 'MAY_NONG_NGHIEP', 'XE_VAN_TAI_CONG_VU'];
export const ATTACHED_FLEET_GROUP = 'THIET_BI_PHU_TRO';
export const EQUIPMENT_FLEET_GROUPS: readonly string[] = [ATTACHED_FLEET_GROUP, 'TAI_SAN_KHAC'];
export const FLEET_GROUP_ORDER = [...MOTORIZED_FLEET_GROUPS, ...EQUIPMENT_FLEET_GROUPS];
export const FLEET_GROUP_META = [
  { code: 'MAY_CONG_TRINH', name: 'Máy công trình', icon: Tractor, bar: 'bg-orange-500', cardBorder: 'border-orange-400', valueColor: 'text-orange-700', color: 'bg-orange-50 text-orange-700 border-orange-200' },
  { code: 'MAY_NONG_NGHIEP', name: 'Máy nông nghiệp', icon: Layers, bar: 'bg-lime-500', cardBorder: 'border-lime-500', valueColor: 'text-lime-700', color: 'bg-lime-50 text-lime-700 border-lime-200' },
  { code: 'XE_VAN_TAI_CONG_VU', name: 'Vận tải & công vụ', icon: Truck, bar: 'bg-sky-500', cardBorder: 'border-sky-400', valueColor: 'text-sky-700', color: 'bg-sky-50 text-sky-700 border-sky-200' },
  { code: 'THIET_BI_PHU_TRO', name: 'Thiết bị gắn/kéo theo xe', icon: Boxes, bar: 'bg-purple-500', cardBorder: 'border-purple-400', valueColor: 'text-purple-700', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  { code: 'TAI_SAN_KHAC', name: 'Tài sản khác', icon: Wrench, bar: 'bg-slate-500', cardBorder: 'border-slate-300', valueColor: 'text-slate-700', color: 'bg-slate-50 text-slate-700 border-slate-200' },
];

export const fleetGroups = (catalog: Array<{ code: string; name: string }>) => [...catalog]
  .sort((a, b) => (FLEET_GROUP_ORDER.indexOf(a.code) < 0 ? 99 : FLEET_GROUP_ORDER.indexOf(a.code)) - (FLEET_GROUP_ORDER.indexOf(b.code) < 0 ? 99 : FLEET_GROUP_ORDER.indexOf(b.code)))
  .map(group => ({ ...(FLEET_GROUP_META.find(item => item.code === group.code) || FLEET_GROUP_META[4]), ...group }));

export const VEHICLE_CATALOG_TITLE = 'Quản lý nhóm/loại xe';

export const FLEET_CATALOGS = [
  { title: 'Công việc', path: '/danh-muc/cong-viec', permissionKey: 'menuCatalogJobs', description: 'Công việc, đơn vị tính và thời gian không làm việc mặc định (nghỉ trưa 2 giờ, có thể chỉnh sửa).', icon: ClipboardList, color: 'bg-orange-50 text-orange-700' },
  { title: VEHICLE_CATALOG_TITLE, path: '/danh-muc/loai-xe', permissionKey: 'menuCatalogVehicles', description: 'Nhóm, chủng loại, thuộc tính kỹ thuật, hãng và model.', icon: Truck, color: 'bg-cyan-50 text-cyan-700' },
  { title: 'Cơ cấu công ty', path: '/danh-muc/co-cau-cong-ty', permissionKey: 'menuCatalogCompany', description: 'Công ty, Khu liên hợp, Khu vực, Xí nghiệp, Nông trường/Trang trại, Lô và Thửa.', icon: Building2, color: 'bg-emerald-50 text-emerald-700' },
  { title: 'Cơ cấu tổ chức cơ giới', path: '/danh-muc/co-cau-don-vi?tab=complexes', permissionKey: 'menuCatalogUnits', fallbackPath: '/danh-muc/co-cau-don-vi?tab=worksites', description: 'Khu vực, Đơn vị/Xí nghiệp, nhân sự phụ trách, nơi tập kết và vị trí làm việc.', icon: Wrench, color: 'bg-teal-50 text-teal-700' },
  { title: 'Đề xuất vị trí', path: '/danh-muc/de-xuat-vi-tri', permissionKey: 'workLocationProposals', description: 'Xem xét và duyệt vị trí làm việc mới theo đơn vị, xí nghiệp.', icon: MapPin, color: 'bg-amber-50 text-amber-700' },
  { title: 'Quản lý nhân viên', path: '/danh-muc/nhan-vien', permissionKey: 'menuCatalogEmployees', description: 'Nhân viên, quản lý, tài xế và người vận hành.', icon: Users, color: 'bg-indigo-50 text-indigo-700' },
  { title: 'Trạng thái Xe/MMTB', path: '/danh-muc/trang-thai', permissionKey: 'menuCatalogStatus', description: 'Tên và mô tả trạng thái.', icon: Settings2, color: 'bg-violet-50 text-violet-700' },
  { title: 'Loại đăng kiểm/kiểm định', path: '/danh-muc/loai-dang-kiem', permissionKey: 'menuCatalogInspection', description: 'Loại áp dụng theo Xe/MMTB.', icon: ShieldCheck, color: 'bg-rose-50 text-rose-700' },
  ...(FLEET_MAINTENANCE_STANDARDS_ENABLED ? [{ title: 'Định mức bảo dưỡng', path: '/danh-muc/dinh-muc-bao-duong', permissionKey: 'menuCatalogMaintenance', description: 'Bộ đo, mốc bảo dưỡng và ngưỡng nhắc.', icon: Wrench, color: 'bg-amber-50 text-amber-700' }] as const : []),
  { title: 'Cấu hình GPS', path: '/danh-muc/cau-hinh-gps', permissionKey: 'menuCatalogGps', description: 'Cảnh báo, biểu tượng xe và Google Maps.', icon: MapPin, color: 'bg-teal-50 text-teal-700' },
] as const;

export const fleetCatalogLinks = (canView: (path: string) => boolean) => FLEET_CATALOGS.map(item =>
  'fallbackPath' in item && !canView(item.path) && canView(item.fallbackPath) ? { ...item, path: item.fallbackPath } : item);

export const isCatalogAdmin = (user: { role?: string; code?: string } | null | undefined) => user?.role === 'SUPER_ADMIN' && !String(user.code || '').startsWith('QLTH-');

export const canEditCatalog = (user: { role?: string; permissionGroupId?: number | null } | null | undefined, allowPermissionGroup = false) => user?.role === 'SUPER_ADMIN' || !!(allowPermissionGroup && user?.role === 'FARM_MANAGER' && user.permissionGroupId);
