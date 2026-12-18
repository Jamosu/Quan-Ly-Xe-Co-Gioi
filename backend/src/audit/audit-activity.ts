import { PERMISSION_MENUS, PERMISSION_SCREENS } from '../permissions/permission-catalog';

export const AUDIT_VISIT_PATH = '/audit/screen';
export const AUDIT_WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];
export const AUDIT_EVENTS = ['LOGIN', 'LOGOUT', 'SCREEN_VIEW', 'EXPORT', 'POST', 'PUT', 'PATCH', 'DELETE', 'AUDIT_RESTORE', 'EMPLOYEE_DELETE', 'EMPLOYEE_UPDATE', 'FLEET_SAMPLE_ACCOUNT_ARCHIVE'] as const;

const screens = [...PERMISSION_MENUS, ...PERMISSION_SCREENS].flatMap(screen =>
  screen.paths.map(pattern => ({ pattern: new RegExp(pattern), name: screen.name })),
);
const unitTabs: Record<string, string> = {
  units: 'Đơn vị cơ giới', managers: 'Nhân sự phụ trách', areas: 'Bãi tập kết',
  worksites: 'Vị trí làm việc', drivers: 'Tài xế', complexes: 'Khu liên hợp', regions: 'Khu vực',
};

const screenNames: Record<string, string> = {
  '/nhat-ky-tai-xe.html': 'Công việc của tài xế',
  '/danh-muc/quan-ly-co-gioi': 'Cơ cấu cơ giới',
  '/danh-muc/co-cau-don-vi': 'Cơ cấu cơ giới',
  '/danh-muc/co-cau-to-chuc': 'Cơ cấu tổ chức',
  '/danh-muc/quan-ly-du-an': 'Quản lý dự án',
  '/doi-xe/mmtb': 'Máy móc thiết bị',
  '/doi-xe/thiet-bi': 'Thiết bị',
  '/doi-xe/tai-san-khac': 'Tài sản khác',
  '/doi-xe/ho-so-xe/bien-dong': 'Biến động xe/MMTB',
  '/phan-quyen/audit': 'Nhật ký hoạt động',
  '/phan-quyen/nguoi-dung': 'Quản lý tài khoản',
  '/phan-quyen/nhom-quyen': 'Nhóm quyền và phạm vi',
};

export function auditScreen(value: unknown) {
  if (value === '/nhat-ky-tai-xe.html') return { screenPath: value, screenName: screenNames[value] };
  if (typeof value !== 'string' || !/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]+(?:\/)?(?:\?tab=[a-z-]+)?$/.test(value) || value.length > 160) return;
  const [pathname, tab] = value.split('?tab=');
  const clean = pathname.replace(/\/$/, '');
  if (['/danh-muc/co-cau-don-vi', '/danh-muc/quan-ly-co-gioi'].includes(clean) && tab && Object.prototype.hasOwnProperty.call(unitTabs, tab)) {
    return { screenPath: `${clean}?tab=${tab}`, screenName: `Cơ cấu cơ giới · ${unitTabs[tab]}` };
  }
  const name = screenNames[clean] || screens.find(screen => screen.pattern.test(clean))?.name;
  if (name) return { screenPath: clean, screenName: name };
}

export function auditActor(person: { id: number; username?: string; fullName?: string; role?: string; permissionGroup?: { code?: string } }) {
  return {
    id: person.id,
    username: person.username || '',
    fullName: person.fullName || '',
    groupCode: person.permissionGroup?.code || null,
    role: person.role || null,
  };
}

const resources: [RegExp, string][] = [
  [/^\/auth\//, 'Phiên đăng nhập'],
  [/^\/(users|permission-groups\/accounts)(?:\/|$)/, 'Tài khoản'],
  [/^\/permission-groups(?:\/|$)/, 'Nhóm quyền và phạm vi'],
  [/^\/catalogs\/(employees|personnel)(?:\/|$)/, 'Hồ sơ nhân sự'],
  [/^\/(driver-management|mechanical-personnel)(?:\/|$)/, 'Cơ cấu và phân công nhân sự'],
  [/^\/operational-locations(?:\/|$)/, 'Địa điểm tập kết và làm việc'],
  [/^\/work-location-proposals(?:\/|$)/, 'Đề xuất vị trí làm việc'],
  [/^\/(catalogs|vehicle-types)(?:\/|$)/, 'Danh mục'],
  [/^\/(vehicles|implements)(?:\/|$)/, 'Xe/MMTB'],
  [/^\/(allocation-workflow|fleet-transfers)(?:\/|$)/, 'Phiếu phân bổ, điều chuyển hoặc thu hồi'],
  [/^\/fleet-borrowings(?:\/|$)/, 'Phiếu mượn xe/MMTB'],
  [/^\/fleet-work-plans(?:\/|$)/, 'Kế hoạch xí nghiệp'],
  [/^\/fleet-work(?:\/|$)/, 'Giao công việc'],
  [/^\/daily-reports(?:\/|$)/, 'Nhật ký vận hành'],
  [/^\/exception-explanations(?:\/|$)/, 'Giải trình ngoại lệ'],
  [/^\/field-inspections(?:\/|$)/, 'Kiểm tra hiện trường'],
  [/^\/dispatch-orders(?:\/|$)/, 'Lệnh điều xe'],
  [/^\/(maintenance|workshop)(?:\/|$)/, 'Bảo dưỡng và sửa chữa'],
  [/^\/repairs(?:\/|$)/, 'Sửa chữa'],
  [/^\/gps(?:\/|$)/, 'GPS và giám sát'],
  [/^\/alerts(?:\/|$)/, 'Thông báo và cảnh báo'],
  [/^\/audit(?:\/|$)/, 'Nhật ký hoạt động'],
];
const workflowActions: Record<string, string> = {
  abandon: 'Dừng xử lý', acknowledge: 'Xác nhận đã nhận', activate: 'Kích hoạt', apply: 'Áp dụng',
  approve: 'Phê duyệt', archive: 'Lưu trữ', cancel: 'Hủy', close: 'Đóng hồ sơ',
  confirm: 'Xác nhận', deactivate: 'Ngưng hoạt động', handover: 'Bàn giao', import: 'Nhập dữ liệu',
  preview: 'Kiểm tra dữ liệu', read: 'Đánh dấu đã đọc', 'read-all': 'Đánh dấu tất cả đã đọc',
  recall: 'Yêu cầu thu hồi', receive: 'Xác nhận tiếp nhận', reject: 'Từ chối',
  remind: 'Gửi nhắc nhở', reopen: 'Mở lại', review: 'Đánh giá',
  submit: 'Gửi hồ sơ', resubmit: 'Gửi lại hồ sơ', sync: 'Đồng bộ', 'bulk-sync': 'Đồng bộ dữ liệu',
};

export function auditDescription(action: string, path: string, body?: Record<string, unknown>) {
  const route = path.replace(/^\/api(?=\/)/, '').replace(/\/$/, '');
  const resource = resources.find(([pattern]) => pattern.test(route))?.[1] || 'Dữ liệu nghiệp vụ';
  const suffix = route.split('/').pop() || '';
  let operation: string;
  switch (action) {
    case 'LOGIN': operation = route.endsWith('/mobile-login') ? 'Đăng nhập ứng dụng tài xế' : 'Đăng nhập'; break;
    case 'LOGOUT': operation = 'Đăng xuất'; break;
    case 'SCREEN_VIEW': operation = 'Mở màn hình'; break;
    case 'EXPORT': operation = 'Tải hoặc xuất dữ liệu'; break;
    case 'DELETE': operation = 'Xóa'; break;
    case 'AUDIT_RESTORE': operation = 'Khôi phục thao tác'; break;
    case 'FLEET_SAMPLE_ACCOUNT_ARCHIVE': operation = 'Lưu trữ tài khoản mẫu'; return { operation, resource: 'Tài khoản' };
    default:
      operation = Object.prototype.hasOwnProperty.call(workflowActions, suffix) ? workflowActions[suffix] : action === 'POST' ? 'Thêm mới / thực hiện' : 'Cập nhật';
      if (action === 'PATCH' && resource === 'Tài khoản' && typeof body?.password === 'string') operation = 'Đổi mật khẩu';
      else if (['PATCH', 'PUT'].includes(action) && typeof body?.isActive === 'boolean') operation = body.isActive ? 'Kích hoạt' : 'Ngưng hoạt động';
  }
  return { operation, resource };
}

export function auditOutcome(status: number) {
  if (status >= 200 && status < 400) return 'Thành công';
  if (status === 401) return 'Chưa xác thực';
  if (status === 403) return 'Bị từ chối quyền';
  if (status === 404) return 'Không tìm thấy dữ liệu';
  if (status === 409) return 'Xung đột dữ liệu';
  if ([400, 422].includes(status)) return 'Dữ liệu không hợp lệ';
  if (status === 429) return 'Vượt giới hạn yêu cầu';
  return status >= 500 ? 'Lỗi hệ thống' : 'Không thành công';
}
