import { UnauthorizedException } from '@nestjs/common';
import { Application, Prisma, Role, WorkOrderCategory } from '@prisma/client';

export function backendApplication(): Application | undefined {
  const value = process.env.BACKEND_APPLICATION;
  if (!value) return undefined;
  if (value !== Application.FLEET && value !== Application.UNIT_DISPATCH) throw new Error('BACKEND_APPLICATION phải là FLEET hoặc UNIT_DISPATCH.');
  return value;
}

export function assertBackendApplication(application: Application = Application.FLEET, role?: Role) {
  const deployed = backendApplication();
  if (deployed && deployed !== application && !(deployed === Application.UNIT_DISPATCH && role === Role.DRIVER && application === Application.FLEET)) {
    throw new UnauthorizedException('Tài khoản hoặc phiên đăng nhập không thuộc phần mềm này.');
  }
}

export function backendDispatchScope(): Prisma.DispatchOrderWhereInput {
  const deployed = backendApplication();
  if (!deployed) return {};
  return deployed === Application.UNIT_DISPATCH
    ? { workTask: { is: { category: WorkOrderCategory.UNIT_DISPATCH } } }
    : { OR: [{ workTask: { is: { category: { not: WorkOrderCategory.UNIT_DISPATCH } } } }, { workTask: { is: null } }] };
}
