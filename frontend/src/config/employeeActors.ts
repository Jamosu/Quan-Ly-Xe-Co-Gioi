import { REPAIR_STAFF_GROUP, REPAIR_STAFF_NAME } from '../../../backend/src/permissions/permission-catalog';

export const MECHANICAL_MANAGER_POSITION = 'Trưởng cơ giới XN';

// Vai trò phần mềm độc lập với chức danh từ HRM.
export const EMPLOYEE_ACTORS = [
  { code: 'A01', title: 'Ban lãnh đạo KLH' },
  { code: 'A02', title: 'Giám đốc Ban Cơ giới' },
  { code: 'A03', title: 'Chuyên viên Ban Cơ giới' },
  { code: 'A04', title: MECHANICAL_MANAGER_POSITION },
  { code: 'A05', title: 'Kế hoạch XN' },
  { code: 'A06', title: 'Quản trị hệ thống' },
];

export const SOFTWARE_ROLE_OPTIONS = [
  { code: 'EMPLOYEE', title: 'Nhân viên bình thường' },
  { code: 'DRIVER', title: 'Tài xế' },
  ...EMPLOYEE_ACTORS,
  { code: REPAIR_STAFF_GROUP, title: REPAIR_STAFF_NAME },
];
export const softwareRoleLabel = (role?: string | null) => SOFTWARE_ROLE_OPTIONS.find(item => item.code === role)?.title || 'Nhân viên bình thường';

export const POSITION_OPTIONS = [...EMPLOYEE_ACTORS.map(actor => actor.title), 'Tài xế', 'Đội trưởng'];
export const isEmployeeTeamLeader = (employee: { position?: string | null; isFleetDriver?: boolean; isTeamLeader?: boolean }) => employee.isFleetDriver === true && employee.isTeamLeader === true;
export const isEmployeeDriver = (value?: string | null | { position?: string | null; isFleetDriver?: boolean }): boolean => {
  if (typeof value === 'object' && typeof value?.isFleetDriver === 'boolean') return value.isFleetDriver;
  const position = typeof value === 'string' ? value : value?.position;
  return /tài xế|lái xe|thợ lái/.test((position || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN'));
};
export function employeeSoftwareRole(employee: { softwareRole?: string | null; position?: string | null; isFleetDriver?: boolean }) {
  const role = employee.softwareRole || 'EMPLOYEE';
  return role === 'EMPLOYEE' && isEmployeeDriver(employee) ? 'DRIVER' : role;
}
export const eligibleUnitPersonnel = (employee: { softwareRole?: string; position?: string | null; isTeamLeader?: boolean }) => employee.softwareRole === 'A04';
