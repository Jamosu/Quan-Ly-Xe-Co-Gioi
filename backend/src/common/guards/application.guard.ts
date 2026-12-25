import { DASHBOARD_ASSETS_PATH, delegatedAdministration } from '../../permissions/permission-catalog';
import { AUDIT_VISIT_PATH } from '../../audit/audit-activity';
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
    if (path === AUDIT_VISIT_PATH && req.method === 'POST' && req.user?.application === 'FLEET') return true;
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
        && (req.user?.role === Role.SUPER_ADMIN || path === '/permission-groups/accounts' && delegatedAdministration(req.user, 'menuAdminUsers', 'create'));
      if (!read && (/^\/(vehicle-driver-assignments|driver-management\/assignments)(\/|$)/.test(path) || req.body?.role === Role.DRIVER && !createDriverAccount || /^\/vehicles(?:\/\d+)?$/.test(path) && req.body?.defaultDriverId !== undefined)) {
        throw new ForbiddenException('Thông tin và phân công tài xế được quản lý tại phần mềm Điều xe.');
      }
      if (req.user?.role === Role.DRIVER) {
        const driverRoute = read
          ? ['/auth/profile', '/fleet-work/mine', '/fleet-work/push', DASHBOARD_ASSETS_PATH].includes(path)
          : req.method === 'POST' && (path === '/fleet-work/push' || /^\/auth\/(heartbeat|logout)$/.test(path) || /^\/fleet-work\/\d+\/acknowledge$/.test(path));
        if (!driverRoute) throw new ForbiddenException('Tài xế chỉ được xem và xác nhận đã nhận công việc được giao.');
        return true;
      }
    }
    if (backendApplication() !== 'UNIT_DISPATCH' && req.user && !isUnitDispatch(req.user)) {
      const groupCode = req.user.permissionGroup?.code;
      const diaryPath = path.replace(/\/+$/, '').toLowerCase();
      const diaryEntry = req.method === 'PUT' && /^\/daily-reports\/(?:\d+(?:\/correction)?|activity\/\d+)$/.test(diaryPath)
        || req.method === 'POST' && (/^\/daily-reports(?:\/(?:batch|unplanned(?:\/batch)?|activity|\d+\/submit))?$/.test(diaryPath)
          || /^\/daily-reports\/activity\/\d+\/transition$/.test(diaryPath) && req.body?.action === 'submit');
      if (diaryEntry && req.user.role !== Role.SUPER_ADMIN && (!['A01','A02','A03','A04','A05','A06'].includes(groupCode || '') || req.user.role !== Role.FARM_MANAGER)) {
        throw new ForbiddenException('Chỉ Admin, Trưởng Cơ giới hoặc Kế hoạch XN được nhập và sửa nhật ký.');
      }
      if (groupCode === 'A05' && /^\/daily-reports(?:\/|$)/.test(diaryPath)) {
        const draftEntry = req.method === 'POST' && /^\/daily-reports(?:\/(?:batch|scheduled-batch|activity))?$/.test(diaryPath)
          || req.method === 'PUT' && /^\/daily-reports\/(?:\d+|activity\/\d+)$/.test(diaryPath);
        if (diaryPath === '/daily-reports/export' || !read && !draftEntry) {
          throw new ForbiddenException('Kế hoạch XN chỉ được xem, nhập và sửa nháp nhật ký.');
        }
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
