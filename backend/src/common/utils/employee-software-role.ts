import { BadRequestException, UnauthorizedException } from '@nestjs/common';

import { REPAIR_STAFF_GROUP } from '../../permissions/permission-catalog';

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
  // A linked personnel record that has left still closes the account.
  if (employee && ['Đã nghỉ việc', 'HOP_NHAT_HRM', 'LUU_TRU_MAU'].includes(employee.status)) {
    throw new UnauthorizedException('Nhân sự đã ngưng làm việc hoặc hồ sơ đã được hợp nhất.');
  }
  if (user.permissionGroup?.code === REPAIR_STAFF_GROUP) {
    if (!user.permissionGroup.isActive || user.role !== 'WORKSHOP_MANAGER' || !user.unit || user.unit === 'TOAN_KLH') {
      throw new UnauthorizedException('Nhân sự sửa chữa cần nhóm quyền đang hoạt động và phạm vi một KLH do Admin cấp.');
    }
  }
  // Since 2026-12-18 accounts do not depend on the employee catalog: the Admin-granted permission group and
  // scope decide what a web account may do. Driver accounts keep their driver-profile check (fleet-driver-access).
}
