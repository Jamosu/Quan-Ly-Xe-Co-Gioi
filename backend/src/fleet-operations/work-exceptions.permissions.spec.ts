import { PERMISSION_SCREENS, requestPermission, TCG_UNIT_ACTIONS } from '../permissions/permission-catalog';
import { FleetPermissionGuard } from '../permissions/permission.guard';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { WorkExceptionsService } from './work-exceptions.service';
describe('UC19 permissions', () => {
  it('maps system evaluation to viewing and threshold changes to configuration', () => {
    expect(requestPermission('/fleet-exceptions/reconcile', 'POST')).toEqual({ screens: ['workExceptions'], action: 'view' });
    expect(requestPermission('/fleet-exceptions/context', 'GET')).toEqual({ screens: ['workExceptions'], action: 'view' });
    expect(requestPermission('/fleet-exceptions/settings', 'PUT')).toEqual({ screens: ['workExceptions'], action: 'edit' });
    expect(PERMISSION_SCREENS.find(row => row.key === 'workExceptions')?.paths).toContain('^/ngoai-le-van-hanh(/|$)');
  });
  it('keeps vehicle profile editing separate from journal confirmation and UC19 reading', () => {
    expect(TCG_UNIT_ACTIONS.fleet).toEqual(['view']);
    expect(TCG_UNIT_ACTIONS.rental).toEqual(['view']);
    expect(TCG_UNIT_ACTIONS.vehicleDayReports).toContain('confirm');
    expect(TCG_UNIT_ACTIONS.workExceptions).toEqual(['view']);
  });
  it('allows scoped TCG reads and system reconciliation while rejecting configuration', async () => {
    const guard = new FleetPermissionGuard({} as never);
    const check = (path: string, method: string) => guard.canActivate({ switchToHttp: () => ({ getRequest: () => ({ originalUrl: '/api' + path, method, query: {}, body: {}, user: { id: 1, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 1, permissionGroup: { code: 'A04', isActive: true, permissions: { workExceptions: ['view'] } } } }) }) } as ExecutionContext);
    await expect(check('/fleet-exceptions', 'GET')).resolves.toBe(true);
    await expect(check('/fleet-exceptions/context', 'GET')).resolves.toBe(true);
    await expect(check('/fleet-exceptions/reconcile', 'POST')).resolves.toBe(true);
    await expect(check('/fleet-exceptions/settings', 'PUT')).rejects.toThrow(ForbiddenException);
  });
  it.each([
    { code: 'A03', managementUnitId: null, unitIds: [1, 2] },
    { code: 'A04', managementUnitId: 1, unitIds: [1] },
  ])('keeps merged follow-ups within $code data scope', async ({ code, managementUnitId, unitIds }) => {
    const units = [
      { id: 1, name: 'XN 1', complexCode: 'KOUN_MOM', status: 'ACTIVE' },
      { id: 2, name: 'XN 2', complexCode: 'KOUN_MOM', status: 'ACTIVE' },
      { id: 3, name: 'XN 3', complexCode: 'SNOUL', status: 'ACTIVE' },
    ];
    const db = {
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ complexCode: 'KOUN_MOM', managementUnitId, isManagerProjection: false }]) },
      driverManagementUnit: {
        findMany: jest.fn(async ({ where }) => units.filter(unit => (!where.id?.in || where.id.in.includes(unit.id)) && (!where.complexCode?.in || where.complexCode.in.includes(unit.complexCode)))),
        findUnique: jest.fn(async ({ where }) => units.find(unit => unit.id === where.id)),
      },
      alertEvent: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    };
    const service = new WorkExceptionsService(db as never);
    const actor = { id: 5, role: 'FARM_MANAGER', unit: 'KOUN_MOM', permissionGroupId: 1, permissionGroup: { code, isActive: true, permissions: { workExceptions: ['view'] } } } as const;
    await service.list({ kind: 'MISSING', state: 'ACTIVE' }, actor);
    expect(db.alertEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: expect.arrayContaining([
      expect.objectContaining({ managementUnitId: { in: unitIds } }), { alertType: 'MISSING' },
    ]) } }));
    const schedule = { alertType: 'MISSING', exceptionScheduleActive: true };
    const driver = { sourceId: { startsWith: 'DRIVER:' } };
    const result = await service.list({ kind: 'MISSING', state: 'ACTIVE', subject: 'DRIVER', followUp: 'SCHEDULE' }, actor);
    expect(result.counts.schedule).toBe(0);
    expect(db.alertEvent.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { AND: expect.arrayContaining([
      expect.objectContaining({ managementUnitId: { in: unitIds } }), driver, expect.objectContaining(schedule),
    ]) } }));
    expect(db.alertEvent.count).toHaveBeenLastCalledWith({ where: { AND: expect.arrayContaining([
      expect.objectContaining({ managementUnitId: { in: unitIds } }), driver, expect.objectContaining(schedule),
    ]) } });
    await expect(service.list({ kind: 'MISSING', managementUnitId: 3 }, actor)).rejects.toThrow(ForbiddenException);
  });
  it('loads all active KLH from the company structure catalog even when they have no units or reports', async () => {
    const db = { employeeRecord: { findMany: jest.fn().mockResolvedValue([]) }, driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 1, name: 'XN DP1', complexCode: 'KOUN_MOM' }]) }, catalogItem: { findMany: jest.fn().mockResolvedValue([{ code: 'KOUN_MOM', name: 'Khu liên hợp Koun Mom' }, { code: 'NAM_LAO', name: 'Khu liên hợp Nam Lào' }, { code: 'SNOUL', name: 'Khu liên hợp Snoul' }]) }, alertRule: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = new WorkExceptionsService(db as never);
    const result = await service.context({ id: 1, role: 'SUPER_ADMIN', unit: 'TOAN_KLH' });
    expect(result.settings.map(row => row.complexName)).toEqual(['Khu liên hợp Koun Mom', 'Khu liên hợp Nam Lào', 'Khu liên hợp Snoul']);
    expect(result.settings.every(row => row.canConfigureScope)).toBe(true);
    expect(db.catalogItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { type: 'COMPLEX', status: 'HOAT_DONG', deletedUser: null } }));
  });
});
