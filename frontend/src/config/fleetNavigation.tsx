import {
  LayoutDashboard,
  Briefcase,
  Navigation,
  Truck,
  FileSpreadsheet,
  Wrench,
  ClipboardCheck,
  BarChart3,
  Database,
  ShieldCheck,
} from 'lucide-react';
import { WORKSHOP_TICKET_TRACKING_ENABLED } from '../../../backend/src/permissions/permission-catalog';
import { MECHANICAL_PERSONNEL_PATH, WORK_BATCH_ACCESS } from '../store/usePermissions';
import { fleetCatalogLinks } from './fleetCatalogs';
import { WORKSHOP_ROUTES } from './workshopRoutes';

interface NavSubItem {
  label: string;
  path: string;
}

interface NavItem {
  permissionKey?: string;
  viewAnyOf?: readonly string[];
  label: string;
  path: string;
  children?: NavSubItem[];
}

export interface NavGroup {
  id: string;
  icon: React.ReactNode;
  title: string;
  path?: string;
  badge?: number;
  badgeColor?: string;
  children?: NavItem[];
}

export function fleetNavigation(canUsePath: (path: string) => boolean): NavGroup[] {
  return [
    { id: 'dashboard', icon: <LayoutDashboard className="w-4 h-4" />, title: 'Dashboard', path: '/dashboard' },
    { id: 'workplace', icon: <Briefcase className="w-4 h-4" />, title: 'Workplace', path: '/workplace' },
    { id: 'fleet', icon: <Truck className="w-4 h-4" />, title: 'Quản lý Xe & MMTB', path: '/doi-xe' },
    { id: 'rental', icon: <Truck className="w-4 h-4" />, title: 'Quản lý Xe & MMTB thuê', path: '/doi-xe/xe-thue' },
    {
      id: 'allocation', icon: <FileSpreadsheet className="w-4 h-4" />, title: 'Phân bổ & Mượn Xe/MMTB', children: [
        { label: 'Phân xe', path: '/doi-xe/phan-xe', permissionKey: 'menuAllocation' },
        { label: 'Lịch sử biến động xe', path: '/doi-xe/lich-su', permissionKey: 'menuAllocationHistory' },
        { label: 'Nhu cầu bổ sung xe', path: '/doi-xe/nhu-cau-bo-sung', permissionKey: 'vehicleRequests' },
        { label: 'Mượn xe MMTB', path: '/doi-xe/tiep-nhan', permissionKey: 'borrowing' },
      ]
    },
    {
      id: 'daily-work', icon: <ClipboardCheck className="w-4 h-4" />, title: 'Công việc hằng ngày', children: [
        { label: 'Kế hoạch đơn vị', path: '/ke-hoach-xi-nghiep', permissionKey: 'workPlans' },
        { label: 'Giao công việc', path: '/giao-cong-viec', permissionKey: 'workAssignments' },
        { label: 'Nhập báo cáo ngày', path: '/nhap-bao-cao-ngay', permissionKey: 'dailyReports' },
        { label: 'Đợt & Lũy kế', ...WORK_BATCH_ACCESS },
        { label: 'Ngoại lệ vận hành', path: '/ngoai-le-van-hanh', permissionKey: 'workExceptions' },
        { label: 'Kiểm tra hiện trường', path: '/kiem-tra-hien-truong', permissionKey: 'fieldInspections' },
        { label: 'Giải trình ngoại lệ', path: '/giai-trinh-ngoai-le', permissionKey: 'exceptionExplanations' },
      ],
    },
    {
      id: 'gps', icon: <Navigation className="w-4 h-4" />, title: 'GPS & Giám sát', children: [
        { label: 'Bản đồ Xe/MMTB', path: '/gps/realtime', permissionKey: 'menuGpsLive' },
        { label: 'Lịch sử hành trình', path: '/gps/playback', permissionKey: 'menuGpsHistory' },
        { label: 'Thiết bị GPS & Cảm biến', path: '/doi-xe/gps-cam-bien', permissionKey: 'menuGpsDevices' },
        { label: 'Vùng giám sát', path: '/gps/geofence', permissionKey: 'menuGpsFences' },
      ]
    },
    {
      id: 'workshop', icon: <Wrench className="w-4 h-4" />, title: 'Theo dõi trạng thái xe', children: [
        { label: 'Đăng kiểm', path: WORKSHOP_ROUTES.inspection, permissionKey: 'inspection' },
        ...(WORKSHOP_TICKET_TRACKING_ENABLED ? [
          { label: 'Sửa chữa', path: WORKSHOP_ROUTES.repairTracking, permissionKey: 'repairs' },
          { label: 'Bảo dưỡng', path: WORKSHOP_ROUTES.maintenanceTracking, permissionKey: 'maintenance' },
        ] : []),
      ]
    },
    {
      id: 'reports', icon: <BarChart3 className="w-4 h-4" />, title: 'Báo cáo', children: [
        { label: 'Tổng hợp', path: '/bao-cao/so-sanh-klh', permissionKey: 'menuReportFleet' },
        { label: 'Báo cáo ngày tổng hợp', path: '/bao-cao/danh-sach-lenh-dieu-xe', permissionKey: 'menuReportDaily' },
        { label: 'Hiệu quả, năng suất & nhu cầu', path: '/bao-cao/hieu-qua-van-hanh', permissionKey: 'operationalReports' },
        { label: 'Nhật ký hoạt động xe', path: '/bao-cao/xe-ngay', permissionKey: 'vehicleActivityReport' },
        { label: 'Bảng kê nhiên liệu xe', path: '/bao-cao/nhien-lieu-theo-xe', permissionKey: 'vehicleFuelReport' },
        { label: 'Lịch sử từng xe', path: '/bao-cao/lich-su-xe', permissionKey: 'menuFleetHistory' },
      ]
    },
    {
      id: 'master-data', icon: <Database className="w-4 h-4" />, title: 'Danh mục', children: [
        ...fleetCatalogLinks(canUsePath).map(item => ({ label: item.title, path: item.path, permissionKey: item.permissionKey })),
        ...(!canUsePath('/danh-muc/co-cau-don-vi') && canUsePath(MECHANICAL_PERSONNEL_PATH)
          ? [{ label: 'Nhân sự phụ trách', path: MECHANICAL_PERSONNEL_PATH }] : []),
      ]
    },
    {
      id: 'permissions', icon: <ShieldCheck className="w-4 h-4" />, title: 'Quản trị hệ thống', children: [
        { label: 'Người dùng & Tài khoản', path: '/phan-quyen/nguoi-dung', permissionKey: 'menuAdminUsers' },
        { label: 'Nhóm quyền & Nhân sự nhập liệu', path: '/phan-quyen/nhom-quyen', permissionKey: 'menuAdminGroups' },
        { label: 'Nhật ký hệ thống', path: '/phan-quyen/audit', permissionKey: 'menuAdminAudit' },
      ]
    },
  ];
}
