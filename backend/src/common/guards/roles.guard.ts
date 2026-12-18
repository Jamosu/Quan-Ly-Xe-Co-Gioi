import { hasAdministrationGrant } from '../../permissions/administration';
import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { entryPermission } from '../../permissions/entry-scope';
import { permitsFleetProfileDelete } from '../../permissions/permission-catalog';
import { DAILY_DIARY_WORKFLOW } from '../utils/daily-diary-workflow';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    if (hasAdministrationGrant(request)) return true;
    if (!DAILY_DIARY_WORKFLOW.driverEntry && request.user?.role === Role.DRIVER && /^\/api\/daily-reports(?:\/|\?|$)/.test(request.originalUrl || request.url || '')) {
      throw new ForbiddenException('Giai đoạn hiện tại nhật ký do đơn vị nhập; tài xế chỉ nhận công việc.');
    }
    const cancelReportExport = /^\/api\/dashboard\/dispatch-report\/exports\/[^/?]+(?:\?.*)?$/.test(request.originalUrl || request.url || '');
    if (request.method === 'DELETE' && !cancelReportExport && !permitsFleetProfileDelete(request.user, request.originalUrl || request.url || '', request.method) && (request.user?.role !== Role.SUPER_ADMIN || String(request.user.code || '').startsWith('QLTH-'))) {
      throw new ForbiddenException('Chỉ Admin được xóa dữ liệu. Nhân sự quản lý được ngưng hoạt động và thay thế nhân sự.');
    }

    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();

    if (!user || !user.role) {
      throw new ForbiddenException('Bạn không có quyền truy cập vào tài nguyên này.');
    }

    // SUPER_ADMIN có toàn quyền
    if (user.role === Role.SUPER_ADMIN) {
      return true;
    }

    const hasRole = requiredRoles.includes(user.role);
    const route=String(request.originalUrl||request.url||'').split('?')[0];
    if(route==='/api/vehicles/assignments' && request.method==='GET' && entryPermission(user,'allocation','view'))return true;
    if (route==='/api/fleet-transfers' && ['POST','GET'].includes(request.method) && entryPermission(user,'allocation',request.method==='GET'?'view':'create')) return true;
    if (!hasRole) {
      throw new ForbiddenException(
        `Vai trò ${user.role} không đủ quyền hạn. Yêu cầu: [${requiredRoles.join(', ')}]`,
      );
    }

    return true;
  }
}
