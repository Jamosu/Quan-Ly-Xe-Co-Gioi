import { BadRequestException, UnauthorizedException } from '@nestjs/common';

import { REPAIR_STAFF_GROUP } from '../../permissions/permission-catalog';
import { isWorkspaceOnlyAccount } from '../../permissions/sso-access-request';

export const SOFTWARE_ROLES = ['EMPLOYEE', 'A01', 'A02', 'A03', 'A04', 'A05', 'A06', REPAIR_STAFF_GROUP] as const;
export function validateSoftwareRole(value: unknown) {
  if (value !== undefined && !SOFTWARE_ROLES.includes(value as typeof SOFTWARE_ROLES[number])) {
    throw new BadRequestException('Chọn một vai trò phần mềm hợp lệ.');
  }
}

export function assertEmployeeSoftwareAccess(user: {
  application?: string; code?: string; role: string; unit?: string;
  permissionGroup?: { code: string; isActive: boolean } | null;
},
  employee?: { softwareRole?: string; status: string } | null) {
  if (user.application === 'UNIT_DISPATCH') return;
  if (employee && ['Đã nghỉ việc', 'HOP_NHAT_HRM', 'LUU_TRU_MAU'].includes(employee.status)) {
    throw new UnauthorizedException('Nhân sự đã ngưng làm việc hoặc hồ sơ đã được hợp nhất.');
  }
  const repairStaff = user.permissionGroup?.code === REPAIR_STAFF_GROUP;
  if (employee?.softwareRole === REPAIR_STAFF_GROUP || repairStaff) {
    if (!repairStaff || !user.permissionGroup?.isActive || employee?.softwareRole !== REPAIR_STAFF_GROUP ||
      user.role !== 'WORKSHOP_MANAGER' || !user.unit || user.unit === 'TOAN_KLH' ||
      !['Hoạt động', 'Đang làm việc'].includes(employee.status)) {
      throw new UnauthorizedException('Nhân sự sửa chữa cần nhóm quyền đang hoạt động và phạm vi một KLH do Admin cấp.');
    }
    return;
  }
  if (user.role === 'DRIVER') return;
  // The independent system administrator is not an HRM personnel role.
  if (user.role === 'SUPER_ADMIN' && !String(user.code || '').startsWith('QLTH-') && !employee) return;
  // A Workspace account an Admin approved without an employee record: its permission group and scope decide.
  if (user.role === 'FARM_MANAGER' && isWorkspaceOnlyAccount(user) && !employee) return;
  if (!employee || !SOFTWARE_ROLES.some(role => role !== 'EMPLOYEE' && role === employee.softwareRole)) {
    throw new UnauthorizedException('Nhân viên chưa được phân vai trò sử dụng Fleet. Liên hệ Admin.');
  }
}
