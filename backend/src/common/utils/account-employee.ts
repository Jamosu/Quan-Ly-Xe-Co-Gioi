import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SOFTWARE_ROLES } from './employee-software-role';
import { isEmail } from 'class-validator';

export const accountEmployeeFields = {
  id: true, empCode: true, fullName: true, phone: true, email: true,
  complex: true, enterprise: true, team: true, position: true, softwareRole: true, isFleetDriver: true, status: true,
} satisfies Prisma.EmployeeRecordSelect;

export async function accountEmployee(tx: Prisma.TransactionClient, id: number, asDriver = false, allowUnassigned = false) {
  const employee = await tx.employeeRecord.findUnique({ where: { id }, select: accountEmployeeFields });
  if (!employee || !['Hoạt động', 'Đang làm việc'].includes(employee.status))
    throw new BadRequestException('Chọn nhân viên đang làm việc trong Danh mục nhân viên.');
  if (!asDriver && !(allowUnassigned && employee.softwareRole === 'EMPLOYEE') && !SOFTWARE_ROLES.some(role => role !== 'EMPLOYEE' && role === employee.softwareRole))
    throw new BadRequestException('Phân vai trò phần mềm cho nhân viên trước khi cấp tài khoản.');
  if (!isEmail(employee.email?.trim() || ''))
    throw new BadRequestException('Bổ sung email hợp lệ tại Danh mục nhân viên trước khi tạo tài khoản.');
  return employee;
}
