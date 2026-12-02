import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { isUnitDispatch } from '../utils/application-access';
import { backendApplication } from '../utils/backend-application';

@Injectable()
export class ApplicationGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const path = String(req.originalUrl || req.url || '').split('?')[0].replace(/^\/api\/?/, '/');
    const read = ['GET', 'HEAD'].includes(req.method);
    const reportRead = read && path === '/unit-dispatch/sheet-import/report';
    const reportExport = req.method === 'POST' && path === '/dashboard/dispatch-report/exports'
      || read && /^\/dashboard\/dispatch-report\/exports\/[^/]+(?:\/file)?$/.test(path)
      || req.method === 'DELETE' && /^\/dashboard\/dispatch-report\/exports\/[^/]+$/.test(path);
    if (backendApplication() !== 'UNIT_DISPATCH') {
      if (/^\/(fuel|mobile-driver|driver-kpi|users\/drivers)(\/|$)/.test(path) || /^\/auth\/mobile-(login|refresh)$/.test(path)) {
        throw new ForbiddenException('Xe cơ giới chỉ quản lý Xe/MMTB; không có quản lý tài xế hoặc cấp dầu.');
      }
      const createDriverAccount = req.method === 'POST'
        && (path === '/users' || path === '/permission-groups/accounts')
        && req.user?.role === Role.SUPER_ADMIN;
      if (!read && (/^\/(vehicle-driver-assignments|driver-management\/assignments)(\/|$)/.test(path) || req.body?.role === Role.DRIVER && !createDriverAccount || /^\/vehicles(?:\/\d+)?$/.test(path) && req.body?.defaultDriverId !== undefined)) {
        throw new ForbiddenException('Thông tin và phân công tài xế được quản lý tại phần mềm Điều xe.');
      }
      if (req.user?.role === Role.DRIVER) {
        const driverRoute = read
          ? path === '/alerts' || /^\/auth\/profile$/.test(path) || /^\/daily-reports(?:$|\/assignments(?:\/\d+\/inputs)?$|\/\d+(?:\/history)?|\/(activity\/context|windows\/list|meters\/list))$/.test(path)
          : req.method === 'PATCH' && /^\/alerts\/\d+\/read$/.test(path) || req.method === 'POST' && (/^\/auth\/(heartbeat|logout)$/.test(path) || path === '/daily-reports' || path === '/daily-reports/activity' || /^\/daily-reports\/\d+\/submit$/.test(path) || /^\/daily-reports\/activity\/\d+\/transition$/.test(path) && req.body?.action === 'submit')
            || req.method === 'PUT' && /^\/daily-reports\/(?:\d+|activity\/\d+)$/.test(path);
        if (!driverRoute) throw new ForbiddenException('Tài xế chỉ được xem công việc và nhật ký của mình, không được xác nhận hoặc truy cập quản trị.');
        return true;
      }
    }
    if (backendApplication() !== 'UNIT_DISPATCH' && !isUnitDispatch(req.user)) {
      if (!reportRead && !reportExport && /^\/(production-plans|dispatch-orders|transport|internal-feed|work-orders|operation-confirmations|unit-dispatch|dashboard\/dispatch-report)(\/|$)/.test(path)) {
        throw new ForbiddenException('Chức năng vận hành này thuộc giai đoạn sau của BRD v2.7.');
      }
    }
    if (this.reflector.getAllAndOverride(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;
    if (!isUnitDispatch(req.user)) {
      if (!read && /^\/(unit-dispatch|catalogs\/dispatch)(\/|$)/.test(path)) throw new ForbiddenException('Tài nguyên này được quản trị tại phần mềm Điều phối.');
      return true;
    }
    const admin = req.user.role === Role.SUPER_ADMIN;
    const allowed = read
      ? /^\/(auth|fleet-borrowings|work-orders|availability|driver-management\/units|vehicles|vehicle-types|implements|catalogs|operational-locations|users\/drivers|unit-dispatch|operational-realtime)(\/|$)/.test(path)
      : /^\/auth\/(heartbeat|logout)$/.test(path)
        || (['POST', 'PATCH'].includes(req.method) && /^\/fleet-borrowings(?:\/|$)/.test(path))
        || /^\/work-orders(?:\/|$)/.test(path)
        || /^\/unit-dispatch(?:\/|$)/.test(path)
        || (admin && /^\/catalogs\/dispatch(?:\/|$)/.test(path));
    if (read && !admin && /^\/catalogs\/(employees|personnel|companies)(\/|$)/.test(path)) throw new ForbiddenException('Danh sách nhân sự được quản lý tại phần mềm nguồn.');
    if (!allowed) throw new ForbiddenException('Tài khoản Điều phối không có quyền thay đổi hoặc quản trị dữ liệu của Xe cơ giới.');
    return true;
  }
}
