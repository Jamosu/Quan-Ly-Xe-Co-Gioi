import { UnauthorizedException } from '@nestjs/common';
import { employeeIsDriver, employed } from './unit-personnel';

export function assertFleetDriverEmployee(employeeRecordId: number | null | undefined, employee?: { id: number; position?: string | null; isFleetDriver?: boolean; status: string } | null) {
  if (!employeeRecordId || !employee || employee.id !== employeeRecordId || !(employee.isFleetDriver ?? employeeIsDriver(employee.position)) || !employed(employee.status)) {
    throw new UnauthorizedException('Tài khoản tài xế cần liên kết đúng hồ sơ nhân viên đang làm việc. Liên hệ Admin để kiểm tra.');
  }
}
