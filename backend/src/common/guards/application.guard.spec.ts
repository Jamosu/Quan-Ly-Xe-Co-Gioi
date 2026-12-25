import { Application, Role } from '@prisma/client';
import { ApplicationGuard } from './application.guard';
const reflector = { getAllAndOverride: () => false };
const guard = new ApplicationGuard(reflector as never);
const context = (method: string, path: string, application: Application = Application.UNIT_DISPATCH, role: Role = Role.SUPER_ADMIN, body?: Record<string, unknown>, groupCode?: string) => ({ getHandler() {}, getClass() {}, switchToHttp: () => ({ getRequest: () => ({ method, originalUrl: `/api${path}`, user: { id: 5, role, application, permissionGroup: groupCode ? { code: groupCode } : undefined }, body }) }) }) as never;
describe('application boundary', () => {
  it.each([['GET', '/gps/live'], ['GET', '/gps/devices'], ['PUT', '/gps/vehicles/143/connection'], ['GET', '/gps/vehicles/143/history'], ['GET', '/gps/alarms'], ['GET', '/gps/geofences'], ['POST', '/gps/geofences'], ['GET', '/gps/map-settings'], ['PUT', '/gps/map-settings']])('denies dispatch credentials %s %s', (method, path) => {
    expect(() => guard.canActivate(context(method, path))).toThrow();
  });
  it.each(['/vehicles/1', '/vehicle-types/1', '/driver-management/units/1', '/users/1', '/catalogs/bulk-sync', '/fleet-transfers', '/fleet-transfers/1'])('denies dispatch Admin writes to fleet %s', path => {
    for (const method of ['POST', 'PATCH']) expect(() => guard.canActivate(context(method, path))).toThrow('Xe cơ giới');
  });
  it('allows fleet references, unit work and the separate Admin surface', () => {
    expect(guard.canActivate(context('GET', '/driver-management/units'))).toBe(true);
    expect(guard.canActivate(context('POST', '/work-orders/manual'))).toBe(true);
    expect(guard.canActivate(context('POST', '/fleet-borrowings'))).toBe(true);
    expect(guard.canActivate(context('PATCH', '/fleet-borrowings/1'))).toBe(true);
    expect(guard.canActivate(context('POST', '/unit-dispatch/users'))).toBe(true);
    expect(guard.canActivate(context('POST', '/catalogs/dispatch'))).toBe(true);
    expect(() => guard.canActivate(context('POST', '/catalogs/dispatch', Application.UNIT_DISPATCH, Role.FARM_MANAGER))).toThrow();
  });
  it('preserves the fleet application boundary and existing endpoints', () => {
    expect(guard.canActivate(context('POST', '/vehicles', Application.FLEET))).toBe(true);
    expect(guard.canActivate(context('POST', '/daily-reports', Application.FLEET, Role.FARM_MANAGER, undefined, 'A04'))).toBe(true);
    expect(() => guard.canActivate(context('GET', '/daily-reports', Application.UNIT_DISPATCH))).toThrow();
  });
});

describe('fleet vehicle-only scope', () => {
  const originalApplication = process.env.BACKEND_APPLICATION;
  beforeEach(() => { process.env.BACKEND_APPLICATION = 'FLEET'; });
  afterEach(() => { if (originalApplication === undefined) delete process.env.BACKEND_APPLICATION; else process.env.BACKEND_APPLICATION = originalApplication; });

  it('allows only Fleet Admin to create a driver account from the permission-group form', () => {
    const path = '/permission-groups/accounts';
    const body = { role: Role.DRIVER };
    expect(guard.canActivate(context('POST', path, Application.FLEET, Role.SUPER_ADMIN, body))).toBe(true);
    expect(() => guard.canActivate(context('POST', path, Application.FLEET, Role.FARM_MANAGER, body))).toThrow();
    expect(() => guard.canActivate(context('POST', path, Application.UNIT_DISPATCH, Role.SUPER_ADMIN, body))).toThrow();
    expect(() => guard.canActivate(context('PATCH', '/users/7', Application.FLEET, Role.SUPER_ADMIN, body))).toThrow();
  });

  it.each([
    ['GET', '/dashboard/assets'], ['GET', '/auth/profile'], ['GET', '/fleet-work/mine?date=2026-12-09'],
    ['GET', '/fleet-work/push'], ['POST', '/fleet-work/push'],
    ['POST', '/fleet-work/1/acknowledge'], ['POST', '/auth/logout'],
  ])('admits driver assignment and session requests %s %s', (method, path) => {
    expect(guard.canActivate(context(method, path, Application.FLEET, Role.DRIVER))).toBe(true);
  });

  it.each([
    ['GET', '/alerts'], ['PATCH', '/alerts/1/read'], ['GET', '/daily-reports'],
    ['POST', '/daily-reports'], ['PUT', '/daily-reports/1'], ['POST', '/daily-reports/1/submit'],
    ['POST', '/daily-reports/activity'], ['PUT', '/daily-reports/activity/1'],
    ['POST', '/daily-reports/activity/1/transition'], ['POST', '/dashboard/assets'], ['GET', '/fleet-work'], ['GET', '/dashboard'],
  ])('blocks driver diary and management requests %s %s', (method, path) => {
    expect(() => guard.canActivate(context(method, path, Application.FLEET, Role.DRIVER))).toThrow();
  });

  it.each([
    ['POST', '/daily-reports'], ['POST', '/Daily-Reports/'],
    ['PUT', '/daily-reports/1'], ['POST', '/daily-reports/1/submit'],
    ['POST', '/daily-reports/batch'], ['POST', '/daily-reports/unplanned/batch'],
    ['POST', '/daily-reports/activity'], ['PUT', '/daily-reports/activity/1'],
    ['POST', '/daily-reports/activity/1/transition'],
  ])('allows diary entry for Admin and A04 %s %s', (method, path) => {
    const invoke = (code: string) => guard.canActivate(context(method, path, Application.FLEET, Role.FARM_MANAGER, { action: 'submit' }, code));
    expect(invoke('A04')).toBe(true);
    if (/\/submit$|\/unplanned\/batch$|\/transition$/.test(path)) expect(() => invoke('A05')).toThrow();
    else expect(invoke('A05')).toBe(true);
    expect(guard.canActivate(context(method, path, Application.FLEET, Role.SUPER_ADMIN, { action: 'submit' }))).toBe(true);
  });

  it('lets A05 enter scheduled drafts without review, reopen or export', () => {
    const check = (method: string, path: string) => guard.canActivate(context(method, path, Application.FLEET, Role.FARM_MANAGER, undefined, 'A05'));
    expect(check('GET', '/daily-reports')).toBe(true);
    expect(check('POST', '/daily-reports/scheduled-batch')).toBe(true);
    expect(() => check('GET', '/daily-reports/export')).toThrow();
    expect(() => check('POST', '/daily-reports/review-batch')).toThrow();
    expect(() => check('POST', '/daily-reports/1/reopen')).toThrow();
  });

  it.each([
    ['POST', '/fuel/dispense'], ['GET', '/fuel/warehouses'],
    ['POST', '/users/drivers/profiles'], ['PATCH', '/users/drivers/1/profile'],
    ['GET', '/users/drivers'], ['GET', '/users/drivers/profiles'], ['GET', '/users/drivers/1/profile'],
    ['POST', '/vehicle-driver-assignments'], ['POST', '/vehicle-driver-assignments/1/end'],
    ['POST', '/driver-management/assignments'], ['POST', '/driver-kpi/calculate'],
    ['GET', '/mobile-driver/tasks'], ['POST', '/auth/mobile-login'], ['POST', '/auth/mobile-refresh'],
  ])('blocks %s %s, including removed mobile authentication', (method, path) => {
    expect(() => guard.canActivate(context(method, path, Application.FLEET))).toThrow();
  });

  it('blocks removed mobile login even though it was public', () => {
    const publicGuard = new ApplicationGuard({ getAllAndOverride: () => true } as never);
    expect(() => publicGuard.canActivate(context('POST', '/auth/mobile-login', Application.FLEET))).toThrow();
    expect(publicGuard.canActivate(context('POST', '/auth/login', Application.FLEET))).toBe(true);
  });

  it('keeps vehicle quotas and organization management available', () => {
    expect(guard.canActivate(context('PATCH', '/vehicles/1', Application.FLEET))).toBe(true);
    expect(guard.canActivate(context('POST', '/driver-management/units', Application.FLEET))).toBe(true);
    expect(guard.canActivate(context('GET', '/vehicle-driver-assignments', Application.FLEET))).toBe(true);
  });

  it('keeps driver mobile endpoints usable on the separate dispatch backend', () => {
    process.env.BACKEND_APPLICATION = 'UNIT_DISPATCH';
    expect(guard.canActivate(context('GET', '/mobile-driver/tasks', Application.FLEET, Role.DRIVER))).toBe(true);
  });
});


describe('BRD v2.7 phase one', () => {
  it.each(['/work-orders', '/dispatch-orders', '/unit-dispatch/sheet-import/preview', '/unit-dispatch/sheet-import/commit'])('blocks Fleet operations at %s', path => {
    expect(() => guard.canActivate(context('POST', path, Application.FLEET))).toThrow();
  });
  it.each([
    ['GET', '/workshop/requests'],
    ['POST', '/workshop/requests'],
    ['PATCH', '/workshop/requests/1'],
    ['POST', '/repairs'],
    ['POST', '/maintenance/records'],
  ])('allows workshop operations in Fleet only: %s %s', (method, path) => {
    expect(guard.canActivate(context(method, path, Application.FLEET))).toBe(true);
    expect(() => guard.canActivate(context(method, path, Application.UNIT_DISPATCH))).toThrow();
  });
  it.each(['/fleet-transfers', '/fleet-borrowings', '/gps/live', '/dashboard/fleet-report', '/implements/7/repair-history'])('keeps phase one API %s', path => {
    expect(guard.canActivate(context('GET', path, Application.FLEET))).toBe(true);
  });
  it.each([
    ['GET', '/unit-dispatch/sheet-import/report'],
    ['POST', '/dashboard/dispatch-report/exports'],
    ['GET', '/dashboard/dispatch-report/exports/test-id'],
    ['GET', '/dashboard/dispatch-report/exports/test-id/file'],
    ['DELETE', '/dashboard/dispatch-report/exports/test-id'],
  ])('restores report reading and export without enabling operational writes: %s %s', (method, path) => {
    expect(guard.canActivate(context(method, path, Application.FLEET))).toBe(true);
  });
  it.each([
    ['POST', '/unit-dispatch/sheet-import/report'],
    ['PATCH', '/dashboard/dispatch-report/exports/test-id'],
    ['POST', '/dashboard/dispatch-report/exports/test-id'],
    ['DELETE', '/dashboard/dispatch-report/exports/test-id/file'],
  ])('keeps non-report operations blocked: %s %s', (method, path) => {
    expect(() => guard.canActivate(context(method, path, Application.FLEET))).toThrow();
  });
});
