import { ForbiddenException } from "@nestjs/common";
import { FleetPermissionGuard } from "./permission.guard";
import { effectivePermissions } from './account-permissions';
import { permits, requestPermission, requestMenus } from "./permission-catalog";

describe("Custom permission groups", () => {
  const itCheck = (path: string, query = {}, method = 'GET', permissions = {
    allocation: ['view', 'create'], menuAllocation: ['view'], menuAllocationHistory: ['view'],
    fleet: ['view'], rental: ['view'], vehicleRequests: ['view'],
  } as Record<string, string[]>) => check(permissions, '/api' + path, method, {
    query, user: { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 18,
      permissionGroup: { code: 'A06', isActive: true, permissions } },
  }).result;
  it.each(['/allocation-workflow', '/allocation-workflow/notifications', '/fleet-borrowings/context',
    '/fleet-transfers', '/enterprise-fleet-history', '/fleet-insights/sources',
    '/vehicles/filter-options', '/implements/filter-options', '/vehicles/history/events'])('allows A06 scoped read of %s', async path => {
    await expect(itCheck(path)).resolves.toBe(true);
  });
  it('requires explicit KLH even for A06 administration and grants no global settings', async () => {
    const grants = effectivePermissions({ id: 18, code: 'A06', permissions: {} });
    for (const path of ['/permission-groups/accounts', '/permission-groups', '/audit', '/catalogs/work', '/unit-dispatch/sheet-import/report'])
      await expect(itCheck(path, {}, 'GET', grants)).resolves.toBe(true);
    await expect(itCheck('/catalogs/employees', {}, 'POST', grants)).resolves.toBe(true);
    await expect(itCheck('/catalogs/employees/hrm/apply', {}, 'POST', grants)).rejects.toThrow(ForbiddenException);
    await expect(itCheck('/permission-groups/3', {}, 'DELETE', grants)).rejects.toThrow(ForbiddenException);
    await expect(itCheck('/audit/3/restore', {}, 'POST', grants)).rejects.toThrow(ForbiddenException);
    db.driverManagementAccessScope.findMany.mockResolvedValueOnce([]);
    await expect(itCheck('/permission-groups/accounts', {}, 'GET', grants)).rejects.toThrow(ForbiddenException);
  });
  it('rejects another KLH in a grant and checks every existing scope before a password change', async () => {
    const permissions = effectivePermissions({ id: 18, code: 'A06', permissions: {} });
    const user = { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 18,
      permissionGroup: { code: 'A06', isActive: true, permissions } };
    await expect(check(permissions, '/api/permission-groups/accounts', 'POST',
      { user, body: { complexes: ['KOUN_MOM', 'NAM_LAO'] } }).result).rejects.toThrow('ngoài KLH');
    await expect(check(permissions, '/api/users/181', 'PATCH',
      { user, body: { password: 'example' } }).result).rejects.toThrow('ngoài KLH');
    expect(db.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      id: 181, driverManagementScopes: { every: { complexCode: { in: ['KOUN_MOM'] } } },
    }) }));
  });
  it('allows A06 account operations inside granted complexes only, without peer or group administration', async () => {
    const permissions = effectivePermissions({ id: 18, code: 'A06', permissions: {} });
    const user = { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 18, permissionGroup: { code: 'A06', isActive: true, permissions } };
    const run = (path: string, method: string, body = {}) => check(permissions, '/api' + path, method, { user, body }).result;
    const group = { code: 'DRIVER', id: 20, permissions: {} };
    db.fleetPermissionGroup.findUnique.mockResolvedValue(group);
    db.user.findUnique.mockResolvedValue({ role: 'DRIVER', application: 'FLEET', permissionGroup: group });
    await expect(run('/permission-groups/accounts', 'POST', { complexes: ['KOUN_MOM'], groupId: 20 })).resolves.toBe(true);
    for (const [path, method, data] of [['/permission-groups/accounts/19/group', 'PATCH', {groupId:20}], ['/users/19','DELETE',{}], ['/users/19','PATCH',{isActive:false}]] as const) {
      db.user.findFirst.mockResolvedValueOnce({id:19});
      await expect(run(path, method, data)).resolves.toBe(true);
      await expect(run(path, method, data)).rejects.toThrow('ngoài KLH');
    }
    db.user.findFirst.mockResolvedValueOnce({id:19});
    db.user.findUnique.mockResolvedValueOnce({ role: 'FARM_MANAGER', application: 'FLEET', permissionGroup: { code: 'A06' } });
    await expect(run('/users/19','DELETE')).rejects.toThrow('A06');
    await expect(run('/permission-groups/19','DELETE')).rejects.toThrow(ForbiddenException);
  });
  it('limits A06 lookups to allocation references and preserves grant checks', async () => {
    await expect(itCheck('/catalogs')).resolves.toBe(true);
    await expect(itCheck('/catalogs', { type: 'ENTERPRISE' })).rejects.toThrow(ForbiddenException);
    await expect(itCheck('/catalogs', { type: 'VEHICLE_CATEGORY' })).resolves.toBe(true);
    await expect(itCheck('/operational-locations', { type: 'DEPOT' })).resolves.toBe(true);
    await expect(itCheck('/operational-locations', { type: 'WORKSITE' })).rejects.toThrow(ForbiddenException);
    await expect(itCheck('/fleet-borrowings/context', {}, 'GET', { allocation: ['view'] })).rejects.toThrow(ForbiddenException);
    await expect(itCheck('/allocation-workflow/notifications', {}, 'GET', { allocation: ['view'] })).rejects.toThrow(ForbiddenException);
    await expect(itCheck('/allocation-workflow', {}, 'POST')).resolves.toBe(true);
    await expect(itCheck('/allocation-workflow', {}, 'POST', { allocation: ['view'], menuAllocation: ['view'] })).rejects.toThrow(ForbiddenException);
    await expect(itCheck('/allocation-workflow/baselines')).rejects.toThrow(ForbiddenException);
  });
  it('checks A06 writes by menu, action, asset owner and complex', async () => {
    const permissions = {
      fleet: ['view','create','edit','delete','import','status'], rental: ['view'],
      meterChanges: ['view','create'], allocation: ['view','create','edit','approve','confirm'],
      menuAllocation: ['view'], menuAllocationHistory: ['view'], vehicleRequests: ['view','create','edit','confirm'],
    };
    const run = (path: string, method: string, body = {}) => check(permissions, '/api' + path, method, {
      body, user: { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 18,
        permissionGroup: { code: 'A06', isActive: true, permissions } },
    }).result;
    for (const path of ['/vehicles', '/vehicles/import-row', '/implements', '/implements/import-row',
      '/allocation-workflow/signed', '/allocation-workflow/recall', '/allocation-workflow/requests', '/daily-reports/meters'])
      await expect(run(path, 'POST')).resolves.toBe(true);
    for (const path of ['/allocation-workflow/1/review','/allocation-workflow/1/decision','/allocation-workflow/1/receive',
      '/vehicles/1','/vehicles/1/status','/vehicles/1/meter-evidence','/implements/1/status'])
      await expect(run(path, 'PATCH')).resolves.toBe(true);
    await expect(run('/allocation-workflow/requests/1', 'PATCH', { action: 'mark_seen' })).resolves.toBe(true);
    await expect(run('/allocation-workflow/requests/1', 'PATCH', { action: 'propose' })).resolves.toBe(true);
    await expect(run('/allocation-workflow/requests/1', 'PATCH', { action: 'decide' })).rejects.toThrow(ForbiddenException);
    await expect(run('/vehicles/1', 'DELETE')).resolves.toBe(true);
    db.vehicle.findUnique.mockResolvedValueOnce({ catalogAttributes: { ownership: 'THUÊ' } });
    await expect(run('/vehicles/1', 'DELETE')).rejects.toThrow(ForbiddenException);
    await expect(run('/vehicles/1', 'PATCH', { complexCode: 'OTHER' })).rejects.toThrow(ForbiddenException);
    await expect(run('/vehicles/1/fuel-evidence', 'PATCH')).rejects.toThrow(ForbiddenException);
    await expect(run('/catalogs', 'POST')).rejects.toThrow(ForbiddenException);
    await expect(run('/allocation-workflow/baselines', 'POST')).rejects.toThrow(ForbiddenException);
  });
  it('makes only the scoped Dashboard asset read available to every authenticated Fleet role', async () => {
    const path = '/api/dashboard/assets';
    expect(requestPermission('/dashboard/assets', 'GET', {}, {}, 'REPAIR_STAFF')).toEqual({ screens: ['dashboard'], action: 'view' });
    await expect(check({}, path, 'GET').result).resolves.toBe(true);
    await expect(check({}, path, 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({}, '/api/dashboard/fleet-report', 'GET').result).rejects.toThrow(ForbiddenException);
  });
  it('keeps bulk diary opening under the existing reopen permission', async () => {
    for (const [path, method] of [
      ['/daily-reports/reopen-batch', 'GET'],
      ['/daily-reports/reopen-batch', 'POST'],
      ['/daily-reports/reopen-batch/filtered', 'GET'],
    ]) {
      expect(requestPermission(path, method)).toEqual({ screens: ['reportWindows'], action: 'create' });
      await expect(check({ dailyReports: ['view'] }, '/api' + path, method).result).rejects.toThrow(ForbiddenException);
      await expect(check({ dailyReports: ['view'], reportWindows: ['view', 'create'] }, '/api' + path, method).result).resolves.toBe(true);
    }
  });
  it('uses the existing diary creation permission to open and save the batch entry sheet', async () => {
    const path = '/daily-reports/scheduled-batch';
    for (const method of ['GET', 'POST']) {
      expect(requestPermission(path, method)).toEqual({ screens: ['dailyReports'], action: 'create' });
      await expect(check({ dailyReports: ['view'] }, '/api' + path, method).result).rejects.toThrow(ForbiddenException);
      await expect(check({ dailyReports: ['view', 'create'] }, '/api' + path, method).result).resolves.toBe(true);
    }
  });
  it('requires the explicit work report export permission rather than viewing alone', async () => {
    expect(requestPermission('/fleet-work/report-export', 'GET')).toEqual({ screens: ['workAssignments'], action: 'export' });
    await expect(check({ workAssignments: ['view', 'export'], dailyReports: ['view'] }, '/api/fleet-work/report-export', 'GET').result).resolves.toBe(true);
    await expect(check({ workAssignments: ['view'], dailyReports: ['view'] }, '/api/fleet-work/report-export', 'GET').result).rejects.toThrow(ForbiddenException);
    await expect(check({}, '/api/fleet-work/report-export', 'GET').result).rejects.toThrow(ForbiddenException);
  });
  it('maps unit editing/deletion to existing catalog actions and the jobs menu', async () => {
    expect(requestPermission('/catalogs/work/units', 'PUT')).toEqual({ screens: ['catalogs'], action: 'edit' });
    expect(requestPermission('/catalogs/work/units', 'DELETE')).toEqual({ screens: ['catalogs'], action: 'delete' });
    expect(requestMenus('/catalogs/work/units', 'PUT')).toEqual(['menuCatalogJobs']);
    await expect(check({ catalogs: ['view', 'edit'], menuCatalogJobs: ['view'] }, '/api/catalogs/work/units', 'PUT').result).resolves.toBe(true);
    await expect(check({ catalogs: ['view'], menuCatalogJobs: ['view'] }, '/api/catalogs/work/units', 'PUT').result).rejects.toThrow(ForbiddenException);
    await expect(check({ catalogs: ['view', 'edit'] }, '/api/catalogs/work/units', 'PUT').result).rejects.toThrow(ForbiddenException);
  });
  it('checks the Workplace report grant independently of the general report grant', async () => {
    const path = '/api/fleet-insights/reports';
    const request = { query: { reportContext: 'WORKPLACE' } };
    await expect(check({ workplace: ['view'] }, path, 'GET', request).result).resolves.toBe(true);
    await expect(check({ operationalReports: ['view'] }, path, 'GET', request).result).rejects.toThrow(ForbiddenException);
  });
  it('allows importing vehicle types only with the menu grant and shared create and edit rights', async () => {
    const path = '/api/vehicle-types/import';
    const vehicleImport = { menuCatalogVehicles: ['view', 'import'] };
    await expect(check({ ...vehicleImport, catalogs: ['view', 'create', 'edit'] }, path, 'POST').result).resolves.toBe(true);
    await expect(check({ ...vehicleImport, catalogs: ['view', 'edit'] }, path, 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ ...vehicleImport, catalogs: ['view', 'create'] }, path, 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ menuCatalogVehicles: ['view'], catalogs: ['view', 'create', 'edit'] }, path, 'POST').result).rejects.toThrow(ForbiddenException);
  });
  it('distinguishes starting an alert from resolving or dismissing it', async () => {
    const path = '/api/alerts/1/status';
    const menuAlertsOpen = ['view'];
    for (const [status, allowed, denied] of [
      ['IN_PROGRESS', 'edit', 'confirm'],
      ['RESOLVED', 'confirm', 'edit'],
      ['DISMISSED', 'confirm', 'edit'],
    ]) {
      const request = { body: { status } };
      await expect(check({ menuAlertsOpen, alerts: ['view', allowed] }, path, 'PATCH', request).result).resolves.toBe(true);
      await expect(check({ menuAlertsOpen, alerts: ['view', denied] }, path, 'PATCH', request).result).rejects.toThrow(ForbiddenException);
    }
  });
  it('uses existing view permissions for batch exports without granting creation', async () => {
    const path = '/fleet-work/batches/assignment-excel';
    expect(requestPermission(path, 'POST')).toEqual({ screens: ['workAssignments', 'workPlans'], action: 'view' });
    for (const permissions of [{ workAssignments: ['view'] }, { workPlans: ['view'] }]) {
      await expect(check(permissions, '/api' + path, 'POST').result).resolves.toBe(true);
      await expect(check(permissions, '/api/fleet-work/plan-excel', 'POST').result).rejects.toThrow(ForbiddenException);
    }
    await expect(check({}, '/api' + path, 'POST').result).rejects.toThrow(ForbiddenException);
  });
  it('keeps UC20 viewing, creation, editing and closing under their own permissions', async () => {
    expect(requestPermission('/field-inspections', 'POST')).toEqual({ screens: ['fieldInspections'], action: 'create' });
    expect(requestPermission('/field-inspections/1', 'PATCH')).toEqual({ screens: ['fieldInspections'], action: 'edit' });
    expect(requestPermission('/field-inspections/1/close', 'POST')).toEqual({ screens: ['fieldInspections'], action: 'approve' });
    await expect(check({ fieldInspections: ['view'] }, '/api/field-inspections', 'GET').result).resolves.toBe(true);
    await expect(check({ fieldInspections: ['view'] }, '/api/field-inspections', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ fieldInspections: ['view', 'edit'] }, '/api/field-inspections/1/close', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ fieldInspections: ['view', 'approve'] }, '/api/field-inspections/1/close', 'POST').result).resolves.toBe(true);
  });
  it('maps driver work viewing and acknowledgement to distinct permissions', async () => {
    expect(requestPermission('/fleet-work/mine', 'GET')).toEqual({ screens: ['driverDailyReports'], action: 'view' });
    expect(requestPermission('/fleet-work/1/acknowledge', 'POST')).toEqual({ screens: ['driverDailyReports'], action: 'confirm' });
    expect(requestPermission('/daily-reports', 'POST')).toEqual({ screens: ['dailyReports'], action: 'create' });
    await expect(check({ driverDailyReports: ['view'] }, '/api/fleet-work/1/acknowledge', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ driverDailyReports: ['view', 'confirm'] }, '/api/fleet-work/1/acknowledge', 'POST').result).resolves.toBe(true);
  });
  it('allows the confirmed plan workbook under view and requires create to import', async () => {
    expect(requestPermission('/fleet-work-plans/8/assignment-excel', 'GET')).toEqual({ screens: ['workPlans'], action: 'view' });
    for (const path of ['/fleet-work/plan-excel/preview', '/fleet-work/plan-excel']) {
      expect(requestPermission(path, 'POST')).toEqual({ screens: ['workAssignments'], action: 'create' });
      await expect(check({ workAssignments: ['view'] }, '/api' + path, 'POST').result).rejects.toThrow(ForbiddenException);
      await expect(check({ workAssignments: ['view', 'create'] }, '/api' + path, 'POST').result).resolves.toBe(true);
    }
  });
  it('maps work assignment references and mutations to their own screen', () => {
    expect(requestPermission('/fleet-work/context', 'GET')).toEqual({ screens: ['workAssignments'], action: 'view' });
    expect(requestPermission('/fleet-work', 'POST')).toEqual({ screens: ['workAssignments'], action: 'create' });
    expect(requestPermission('/fleet-work/1', 'PUT')).toEqual({ screens: ['workAssignments'], action: 'edit' });
    expect(requestPermission('/fleet-work/1/history', 'GET')).toEqual({ screens: ['workAssignments'], action: 'view' });
    expect(requestPermission('/fleet-work/batches', 'POST')).toEqual({ screens: ['workAssignments'], action: 'create' });
    expect(requestPermission('/fleet-work/pending', 'GET')).toEqual({ screens: ['workAssignments'], action: 'view' });
    expect(requestPermission('/fleet-work/day', 'POST')).toEqual({ screens: ['workAssignments'], action: 'create' });
    expect(requestPermission('/fleet-work/reschedule', 'POST')).toEqual({ screens: ['workAssignments'], action: 'edit' });
    expect(requestPermission('/fleet-work/batches/1/close', 'PUT')).toEqual({ screens: ['workAssignments'], action: 'edit' });
  });
  it('maps daily entry separately from viewing aggregate reports', () => {
    expect(requestPermission('/daily-reports', 'GET')).toEqual({ screens: ['dailyReports'], action: 'view' });
    expect(requestPermission('/daily-reports', 'POST')).toEqual({ screens: ['dailyReports'], action: 'create' });
    expect(requestPermission('/daily-reports/batch', 'POST')).toEqual({ screens: ['dailyReports'], action: 'create' });
    expect(requestPermission('/daily-reports/1', 'PUT')).toEqual({ screens: ['dailyReports'], action: 'edit' });
    expect(requestPermission('/daily-reports/1/submit', 'POST')).toEqual({ screens: ['dailyReports'], action: 'edit' });
    expect(requestPermission('/daily-reports/1/confirm', 'POST')).toEqual({ screens: ['dailyReports'], action: 'confirm' });
    expect(requestPermission('/daily-reports/1/reject', 'POST')).toEqual({ screens: ['dailyReports'], action: 'cancel' });
    expect(requestPermission('/daily-reports/export', 'GET')).toEqual({ screens: ['dailyReports'], action: 'export' });
  });
  it('maps restored report reading and export to report permissions rather than dashboard or import permissions', () => {
    expect(requestPermission('/unit-dispatch/sheet-import/report', 'GET')).toEqual({ screens: ['reports'], action: 'view' });
    for (const [path, method] of [
      ['/dashboard/dispatch-report/exports', 'POST'],
      ['/dashboard/dispatch-report/exports/job', 'GET'],
      ['/dashboard/dispatch-report/exports/job', 'DELETE'],
    ]) expect(requestPermission(path, method)).toEqual({ screens: ['reports'], action: 'export' });
  });
  const db = {
    user: { findFirst: jest.fn(), findUnique: jest.fn() },
    fleetPermissionGroup: { findUnique: jest.fn() },
    driverManagementUnit: { findUnique: jest.fn() },
    vehicle: { findUnique: jest.fn(), findFirst: jest.fn() },
    agriculturalImplement: { findUnique: jest.fn() },
    driverManagementAccessScope: { findFirst: jest.fn(), findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.isManagerProjection === false && !where.complexCode && where.managementUnitId === null ? [{ complexCode: 'KOUN_MOM' }] : [])) },
    workshopRequest: { findUnique: jest.fn() },
    fleetTransfer: { findUnique: jest.fn() },
    fleetBorrowing: { findUnique: jest.fn() },
  };
  const guard = new FleetPermissionGuard(db as never);
  const check = (
    permissions: unknown,
    path = "/api/vehicles",
    method = "GET",
    extra = {},
  ) => {
    const req = {
      method,
      originalUrl: path,
      body: {},
      query: {},
      user: {
        id: 180,
        role: "FARM_MANAGER",
        application: "FLEET",
        permissionGroupId: 1,
        permissionGroup: { isActive: true, permissions },
      },
      ...extra,
    };
    return {
      req,
      result: guard.canActivate({
        switchToHttp: () => ({ getRequest: () => req }),
      } as never),
    };
  };
  beforeEach(() => jest.clearAllMocks());
  it.each(['A01', 'A02', 'A03', 'A04', 'A05', 'DRIVER', 'CUSTOM'])('reserves grants for Admin despite stale %s permissions', async code => {
    const permissions = { menuAdminUsers: ['view','create','assign'], menuAdminGroups: ['view','edit','individual','assign'], menuCatalogUnits: ['view','edit','assign'] };
    const user = { id: 180, application: 'FLEET', role: code === 'DRIVER' ? 'DRIVER' : 'FARM_MANAGER',
      permissionGroupId: 1, permissionGroup: { code, isActive: true, permissions } };
    const grants = effectivePermissions({ id: 1, code, permissions });
    expect(grants.menuAdminUsers || []).not.toContain('assign');
    expect(grants.menuAdminGroups || []).not.toContain('individual');
    expect(grants.menuCatalogUnits || []).not.toContain('assign');
    for (const [method, path] of [['POST','accounts'], ['PATCH','accounts/19/group'], ['PATCH','accounts/19/permissions'],
      ['POST','accounts/19/sso-approve'], ['POST','accounts/19/sso-reject'], ['PATCH','units/138/region-scope'], ['PATCH','1']]) {
      const url = '/api/permission-groups/' + path;
      await expect(check(permissions, url, method, { user }).result).rejects.toThrow(ForbiddenException);
      await expect(check({}, url, method, { user: { application: 'FLEET', role: 'SUPER_ADMIN' } }).result).resolves.toBe(true);
    }
  });

  it('rejects catalog mutations even with legacy A01 grants', async () => {
    const permissions = { catalogs: ['view','create','edit','delete'], menuCatalogJobs: ['view','create','edit'],
      menuCatalogEmployees: ['view'], employeeHrmSync: ['view','edit','create'] };
    const user = { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 1,
      permissionGroup: { code: 'A01', isActive: true, permissions } };
    await expect(check(permissions, '/api/catalogs/work', 'GET', { user }).result).resolves.toBe(true);
    for (const [method, path] of [['POST','catalogs'], ['PUT','catalogs/employees/1'], ['DELETE','vehicle-types/1'], ['PATCH','driver-management/units/1']])
      await expect(check(permissions, '/api/' + path, method, { user }).result).rejects.toThrow('chỉ được xem danh mục');
  });

  it('excludes daily-work notices for A01 while keeping report and borrowing access', async () => {
    const permissions = { dailyReports: ['view','confirm'], diaryCompliance: ['view'], exceptionExplanations: ['view','edit'], borrowing: ['view'] };
    const access = (code: string, path: string, method = 'GET') => check(permissions, '/api' + path, method, {
      user: { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 1,
        permissionGroup: { code, isActive: true, permissions } },
    }).result;
    for (const path of ['/fleet-insights/reminders', '/daily-reports/pending-review', '/exception-explanations/reminders', '/exception-explanations/reminders/1']) {
      await expect(access('A01', path)).rejects.toThrow(ForbiddenException);
    }
    for (const path of ['/fleet-insights/reminders/1/read', '/exception-explanations/reminders/1/read']) {
      await expect(access('A01', path, 'PATCH')).rejects.toThrow(ForbiddenException);
    }
    await expect(access('A01', '/daily-reports')).resolves.toBe(true);
    await expect(access('A01', '/fleet-borrowings/reminders')).resolves.toBe(true);
    await expect(access('A03', '/daily-reports/pending-review')).resolves.toBe(true);
    await expect(access('A02', '/fleet-insights/reminders')).resolves.toBe(true);
  });

  it.each(['A04','A05'])('checks granted borrowing actions and refuses ungranted approval for %s', async code => {
    const send = (borrowing: string[], path: string, action?: string) => {
      const permissions = effectivePermissions({ id: 1, code, permissions: { borrowing } });
      const user = { id: 180, application: 'FLEET', role: 'FARM_MANAGER', permissionGroupId: 1,
        permissionGroup: { code, permissions, isActive: true } };
      return check(permissions, '/api/fleet-borrowings' + path, action ? 'PATCH' : 'POST', { user, body: { action } }).result;
    };
    const saved = ['view','create','edit','export','confirm', ...(code === 'A04' ? ['cancel'] : [])];
    for (const path of ['', '/repeat-check']) {
      await expect(send(saved, path)).resolves.toBe(true);
      await expect(send(['view'], path)).rejects.toThrow(ForbiddenException);
    }
    await expect(send(saved, '/1', 'receive')).resolves.toBe(true);
    if (code === 'A04') {
      await expect(send(saved, '/1', 'lender_approve')).resolves.toBe(true);
      await expect(send(saved, '/1', 'reject')).resolves.toBe(true);
    } else {
      await expect(send(saved, '/1', 'lender_approve')).rejects.toThrow(ForbiddenException);
      await expect(send([...saved, 'cancel'], '/1', 'reject')).rejects.toThrow(ForbiddenException);
    }
    await expect(send(['view','approve'], '/1', 'lender_approve')).rejects.toThrow(ForbiddenException);
    await expect(send(saved, '/1', 'cg_approve')).rejects.toThrow(ForbiddenException);
  });

  it.each(['A04','A05'])('checks each vehicle request action for %s', async code => {
    const send = (actions: string[], action?: string) => {
      const permissions = effectivePermissions({ id: 1, code, permissions: { vehicleRequests: actions } });
      const user = { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 1,
        permissionGroup: { code, isActive: true, permissions } };
      return check(permissions, '/api/allocation-workflow/requests' + (action ? '/1' : ''), action ? 'PATCH' : 'POST', { user, body: { action } }).result;
    };
    const saved = ['view', 'create', 'edit', 'export', 'approve', 'confirm'];
    await expect(send(saved)).resolves.toBe(true);
    for (const action of ['propose', 'reopen']) await expect(send(saved, action)).resolves.toBe(true);
    for (const action of ['consider', 'mark_seen']) {
      if (code === 'A04') await expect(send(saved, action)).resolves.toBe(true);
      else await expect(send(saved, action)).rejects.toThrow(ForbiddenException);
    }
    await expect(send(saved, 'decide')).rejects.toThrow(ForbiddenException);
    await expect(send(['view'], 'propose')).rejects.toThrow(ForbiddenException);
    await expect(send(['view'])).rejects.toThrow(ForbiddenException);
  });

  it('checks independent administrative actions for groups and individual accounts', async () => {
    const view = { menuAdminGroups: ['view'] };
    await expect(check(view, '/api/permission-groups').result).resolves.toBe(true);
    await expect(check(view, '/api/permission-groups/accounts/2/permissions').result).rejects.toThrow(ForbiddenException);
    await expect(check({ menuAdminGroups: ['view', 'individual'] }, '/api/permission-groups/accounts/2/permissions').result).rejects.toThrow(ForbiddenException);
    await expect(check(view, '/api/permission-groups', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ menuAdminGroups: ['view', 'create'] }, '/api/permission-groups', 'POST', { body: { permissions: { menuAdminAudit: ['view'] } } }).result).rejects.toThrow(ForbiddenException);
    await expect(check({ menuAdminAudit: ['view'] }, '/api/audit/export').result).rejects.toThrow(ForbiddenException);
    await expect(check({ menuAdminAudit: ['view', 'export'] }, '/api/audit/export').result).resolves.toBe(true);
  });

  it('keeps GPS polling, retention, map settings and icon actions independent', async () => {
    const rights = { gpsPollingAdministration: ['view', 'polling'], gpsIconAdministration: ['view', 'create'] };
    const url = '/api/gps/polling-settings';
    await expect(check(rights, url, 'PUT', { body: { intervalSeconds: 30 } }).result).resolves.toBe(true);
    await expect(check(rights, url, 'PUT', { body: { intervalSeconds: 30, historyFullResolutionDays: 2 } }).result).rejects.toThrow(ForbiddenException);
    await expect(check(rights, '/api/gps/vehicle-icons', 'POST').result).resolves.toBe(true);
    await expect(check(rights, '/api/gps/vehicle-icons/test', 'DELETE').result).rejects.toThrow(ForbiddenException);
    await expect(check(rights, '/api/gps/map-settings', 'PUT').result).rejects.toThrow(ForbiddenException);
  });

  it.each(['A02', 'A03', 'A04'])('restricts upload and scope for %s', async code => {
    const user = { id: 1, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 2,
      permissionGroup: { code, isActive: true, permissions: { gpsKmzUpload: ['view', 'create'] } } };
    for (const [path, method] of [['/api/gps/overlays', 'POST'], ['/api/gps/overlays/upload-scope', 'GET']]) {
      const result = check({}, path, method, { user }).result;
      if (code === 'A04') await expect(result).rejects.toThrow(ForbiddenException);
      else await expect(result).resolves.toBe(true);
    }
  });
  it('checks the actual catalog child action and KMZ status separately', async () => {
    const grants = { catalogs: ['view'], menuCatalogJobs: ['view', 'delete'], menuCatalogVehicles: ['view'] };
    await expect(check(grants, '/api/catalogs/work/units', 'DELETE').result).resolves.toBe(true);
    await expect(check(grants, '/api/vehicle-types/45', 'DELETE').result).rejects.toThrow(ForbiddenException);
    await expect(check(grants, '/api/catalogs/work/units', 'PUT').result).rejects.toThrow(ForbiddenException);
    const kmz = { kmzAdministration: ['view', 'edit'] };
    await expect(check(kmz, '/api/gps/overlays/test/activate', 'PUT').result).resolves.toBe(true);
    await expect(check(kmz, '/api/gps/overlays/test', 'DELETE').result).rejects.toThrow(ForbiddenException);
  });

  it('allows KMZ lifecycle actions for Fleet Admin independently of a delegated group', async () => {
    const user = { role: 'SUPER_ADMIN', code: 'ADMIN', application: 'FLEET', permissionGroupId: 1,
      permissionGroup: { code: 'A01', isActive: true, permissions: {} } };
    for (const [path, method] of [
      ['/api/gps/overlays/upload-scope', 'GET'],
      ['/api/gps/overlays', 'POST'],
      ['/api/gps/overlays/test', 'DELETE'],
      ['/api/gps/overlays/test/activate', 'PUT'],
    ]) await expect(check({}, path, method, { user }).result).resolves.toBe(true);
    await expect(check({}, '/api/gps/overlays', 'POST', { user: { ...user, code: 'QLTH-TEST' } }).result).rejects.toThrow(ForbiddenException);
  });

  it('blocks Fleet file uploads and accepts scoped Drive link operations', async () => {
    const path = '/api/vehicles/7/meter-evidence';
    await expect(check({}, path, 'PATCH', { headers: { 'content-type': 'multipart/form-data; boundary=test' } }).result).rejects.toThrow('HTTPS');
    await expect(check({ dailyReports: ['view'] }, '/api/fleet-drive/file', 'POST', { body: { kind: 'excel' } }).result).resolves.toBe(true);
    await expect(check({ dailyReports: ['view'] }, '/api/fleet-drive/file', 'POST', { body: { kind: 'icon' } }).result).rejects.toThrow(ForbiddenException);
    await expect(check({ fieldInspections: ['view', 'create'] }, '/api/field-inspections', 'POST',
      { body: { documentUrls: ['https://drive.google.com.example.test/file'] } }).result).rejects.toThrow('HTTPS');
  });

  it('accepts local inspection Excel only at import endpoints with import permission', async () => {
    const multipart = { headers: { 'content-type': 'multipart/form-data; boundary=test' } };
    const permissions = { fieldInspections: ['view', 'create', 'import'] };
    for (const path of ['/api/field-inspections/import', '/api/field-inspections/import/preview']) {
      await expect(check(permissions, path, 'POST', multipart).result).resolves.toBe(true);
      await expect(check({ fieldInspections: ['view', 'create'] }, path, 'POST', multipart).result).rejects.toThrow(ForbiddenException);
    }
    await expect(check(permissions, '/api/field-inspections', 'POST', multipart).result).rejects.toThrow('HTTPS');
  });

  it('allows a local plan file only through the existing create permission', async () => {
    const multipart = { headers: { 'content-type': 'multipart/form-data; boundary=test' } };
    const path = '/api/fleet-work-plans';
    const permissions = { workPlans: ['view', 'create'] };
    await expect(check(permissions, path, 'POST', multipart).result).resolves.toBe(true);
    await expect(check({ workPlans: ['view'] }, path, 'POST', multipart).result).rejects.toThrow('chưa được cấp thao tác');
    await expect(check(permissions, path + '/1/items', 'PUT', multipart).result).rejects.toThrow('HTTPS');
  });

  it('requires plan edit permission to run a saved plan', async () => {
    const path = '/api/fleet-work-plans/1/send';
    await expect(check({ workPlans: ['view', 'create'] }, path, 'PUT').result).rejects.toThrow(ForbiddenException);
    await expect(check({ workPlans: ['view', 'edit'] }, path, 'PUT').result).resolves.toBe(true);
  });

  it('requires the workshop inspection edit permission to update an asset inspection', async () => {
    const path = '/api/vehicles/7/inspection';
    const workshop = { inspection: ['view', 'edit'] };
    expect(requestPermission('/vehicles/7/inspection', 'PATCH')).toEqual({ screens: ['inspection'], action: 'edit' });
    await expect(check(workshop, path, 'PATCH').result).resolves.toBe(true);
    await expect(check({ inspection: ['view'] }, path, 'PATCH').result).rejects.toThrow(ForbiddenException);
    await expect(check({ inspection: ['view', 'confirm'] }, path, 'PATCH', { body: { status: 'COMPLETED' } }).result).rejects.toThrow(ForbiddenException);
    await expect(check({ fleet: ['view', 'edit'] }, path, 'PATCH').result).rejects.toThrow(ForbiddenException);
    await expect(check(workshop, '/api/vehicles/7', 'PATCH').result).rejects.toThrow(ForbiddenException);
  });
  it('lets profile viewers read nested maintenance and asset-linked history without granting operational edits', async () => {
    const permissions = { fleet: ['view'] };
    db.vehicle.findUnique.mockResolvedValue({ catalogAttributes: { ownership: 'KLH' } });
    db.vehicle.findFirst.mockResolvedValue({ catalogAttributes: { ownership: 'KLH' } });
    for (const path of ['/api/maintenance/vehicles/1/profile', '/api/fleet-transfers?vehicleId=1', '/api/fleet-borrowings?vehicleId=1']) {
      const url = path.split('?')[0];
      await expect(check(permissions, url, 'GET', { query: path.includes('?') ? { vehicleId: '1' } : {} }).result).resolves.toBe(true);
    }
    await expect(check(permissions, '/api/maintenance/vehicles/1/standards', 'PATCH').result).rejects.toThrow(ForbiddenException);
    await expect(check(permissions, '/api/fleet-transfers', 'GET').result).rejects.toThrow(ForbiddenException);
    db.vehicle.findUnique.mockResolvedValue({ catalogAttributes: { ownership: 'THUÊ' } });
    db.vehicle.findFirst.mockResolvedValue({ catalogAttributes: { ownership: 'THUÊ' } });
    await expect(check(permissions, '/api/maintenance/vehicles/1/profile', 'GET', { query: { ownership: 'KLH' } }).result).rejects.toThrow(ForbiddenException);
    await expect(check(permissions, '/api/fleet-transfers', 'GET', { query: { vehicleId: '1', ownership: 'KLH' } }).result).rejects.toThrow(ForbiddenException);
    db.vehicle.findFirst.mockResolvedValue(null);
    await expect(check(permissions, '/api/fleet-borrowings', 'GET', { query: { vehicleId: '1' } }).result).rejects.toThrow(ForbiddenException);
    db.vehicle.findUnique.mockReset();
    db.vehicle.findFirst.mockReset();
  });
  it('uses the linked asset source when authorizing a history document', async () => {
    db.fleetTransfer.findUnique.mockResolvedValue({ vehicleId: 7 });
    db.vehicle.findUnique.mockResolvedValue({ catalogAttributes: { ownership: 'THUÊ' } });
    db.vehicle.findFirst.mockResolvedValue({ catalogAttributes: { ownership: 'THUÊ' } });
    await expect(check({ rental: ['view'] }, '/api/fleet-transfers/2/documents/3', 'GET').result).resolves.toBe(true);
    await expect(check({ fleet: ['view'] }, '/api/fleet-transfers/2/documents/3', 'GET').result).rejects.toThrow(ForbiddenException);
    db.fleetTransfer.findUnique.mockReset(); db.vehicle.findUnique.mockReset(); db.vehicle.findFirst.mockReset();
  });
  it('checks delete against stored ownership even when the query claims a different source', async () => {
    db.vehicle.findUnique.mockResolvedValue({ catalogAttributes: { ownership: 'THUÊ' } });
    await expect(check({ fleet: ['view', 'delete'] }, '/api/vehicles/1', 'DELETE', { query: { ownership: 'KLH' } }).result).rejects.toThrow(ForbiddenException);
    await expect(check({ rental: ['view', 'delete'] }, '/api/vehicles/1', 'DELETE').result).resolves.toBe(true);
    await expect(check({ rental: ['view'] }, '/api/vehicles/1', 'DELETE').result).rejects.toThrow(ForbiddenException);
    db.vehicle.findUnique.mockReset();
  });
  it('allows A04 work assignment APIs only when the specific action was granted', async () => {
    const user = { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 1, permissionGroup: { code: 'A04', isActive: true, permissions: { workAssignments: ['view', 'create'] } } };
    await expect(check({}, '/api/fleet-work/context', 'GET', { user }).result).resolves.toBe(true);
    await expect(check({}, '/api/fleet-work', 'POST', { user }).result).resolves.toBe(true);
    await expect(check({}, '/api/fleet-work/1', 'PUT', { user }).result).rejects.toThrow('chưa được cấp');
    await expect(check({}, '/api/fleet-work', 'GET', { user: { ...user, permissionGroup: { ...user.permissionGroup, permissions: { dailyReports: ['view', 'create'] } } } }).result).rejects.toThrow('chưa được cấp');
  });
  it('requires the allocation menu and create grant for direct recall', async () => {
    const path = '/api/allocation-workflow/recall';
    await expect(check({allocation:['view','create'],menuAllocation:['view']}, path, 'POST').result).resolves.toBe(true);
    await expect(check({allocation:['view'],menuAllocation:['view']}, path, 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({allocation:['view','create']}, path, 'POST').result).rejects.toThrow(ForbiddenException);
  });
  it.each(['A03', 'A04'])('checks the menu and create permission for signed allocation on %s', async code => {
    const permissions = { allocation: ['view', 'create'], menuAllocation: ['view'], menuAllocationHistory: ['view'] };
    const user = { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 1, permissionGroup: { code, isActive: true, permissions } };
    await expect(check(permissions, '/api/allocation-workflow/signed', 'POST', { user }).result).resolves.toBe(true);
    await expect(check(permissions, '/api/allocation-workflow/1/complete_signed', 'PATCH', { user }).result).resolves.toBe(true);
    const denied = { ...user, permissionGroup: { ...user.permissionGroup, permissions: { ...permissions, allocation: ['view'] } } };
    await expect(check({}, '/api/allocation-workflow/signed', 'POST', { user: denied }).result).rejects.toThrow(ForbiddenException);
  });
  it('allows only the A03 decision-recording delegation with edit, not other approval actions', async()=>{
    const permissions={allocation:['view','edit'],menuAllocationHistory:['view']};
    const user={id:180,role:'FARM_MANAGER',application:'FLEET',permissionGroupId:1,permissionGroup:{code:'A03',isActive:true,permissions}};
    await expect(check(permissions,'/api/allocation-workflow/1/decision','PATCH',{user}).result).resolves.toBe(true);
    await expect(check(permissions,'/api/allocation-workflow/1/prepare_handover','PATCH',{user}).result).rejects.toThrow(ForbiddenException);
    await expect(check(permissions,'/api/allocation-workflow/1/resolve','PATCH',{user}).result).rejects.toThrow(ForbiddenException);
    const revoked={...user,permissionGroup:{...user.permissionGroup,permissions:{allocation:['view'],menuAllocationHistory:['view']}}};
    await expect(check({},'/api/allocation-workflow/1/decision','PATCH',{user:revoked}).result).rejects.toThrow(ForbiddenException);
  });
  it('allows scoped A04 profile reads and blocks mutation and fleet-wide read paths', async () => {
    const permissions = { fleet: ['view'], rental: ['view'] };
    const extra = { user: { id: 180, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 1,
      permissionGroup: { code: 'A04', isActive: true, permissions } } };
    await expect(check(permissions, '/api/vehicles?search=XE', 'GET', extra).result).resolves.toBe(true);
    await expect(check(permissions, '/api/vehicles/history/events', 'GET', extra).result).resolves.toBe(true);
    await expect(check(permissions, '/api/vehicles/1/meter-history', 'GET', extra).result).resolves.toBe(true);
    await expect(check(permissions, '/api/vehicles/1/meter-evidence', 'PATCH', extra).result).rejects.toThrow(ForbiddenException);
    for (const path of ['/api/vehicles/sos-alerts', '/api/fleet-borrowings/context', '/api/catalogs']) {
      await expect(check(permissions, path, 'GET', extra).result).rejects.toThrow(ForbiddenException);
    }
    await expect(check(permissions, '/api/vehicles/1', 'PATCH', extra).result).rejects.toThrow(ForbiddenException);
    await expect(check(permissions, '/api/vehicles/1/status', 'PATCH', extra).result).rejects.toThrow(ForbiddenException);
    permissions.fleet.push('status');
    await expect(check(permissions, '/api/vehicles/1/status', 'PATCH', extra).result).resolves.toBe(true);
    permissions.fleet.push('edit');
    await expect(check(permissions, '/api/vehicles/1', 'PATCH', extra).result).rejects.toThrow(ForbiddenException);
    await expect(check(permissions, '/api/daily-reports', 'GET', extra).result).rejects.toThrow(ForbiddenException);
    Object.assign(permissions, { dailyReports: ['view'], reports: ['view'] });
    await expect(check(permissions, '/api/daily-reports', 'GET', extra).result).resolves.toBe(true);
    await expect(check(permissions, '/api/vehicles/history/events', 'GET', extra).result).resolves.toBe(true);
  });
  it('keeps vehicle history tied to the underlying profile viewing scope', async () => {
    const history = '/api/vehicles/history/events';
    await expect(check({ reports: ['view'], menuFleetHistory: ['view'] }, history).result).rejects.toThrow(ForbiddenException);
    await expect(check({ fleet: ['view'] }, history).result).resolves.toBe(true);
    await expect(check({ rental: ['view'], menuFleetHistory: ['view'] }, history).result).resolves.toBe(true);
  });
  it('keeps daily-entry rights separate from aggregate viewing and confirmation', async () => {
    await expect(check({ dailyReports: ['view', 'create'] }, '/api/daily-reports/batch', 'POST').result).resolves.toBe(true);
    await expect(check({ dailyReports: ['view', 'edit'] }, '/api/daily-reports/batch', 'POST', { body: { action: 'edit', status: 'DRAFT' } }).result).rejects.toThrow(ForbiddenException);
    await expect(check({ reports: ['view'] }, '/api/daily-reports', 'GET').result).rejects.toThrow(ForbiddenException);
    await expect(check({ dailyReports: ['view', 'create'] }, '/api/daily-reports', 'POST').result).resolves.toBe(true);
    await expect(check({ dailyReports: ['view', 'create'] }, '/api/daily-reports/1/confirm', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ dailyReports: ['view', 'confirm'] }, '/api/daily-reports/1/confirm', 'POST').result).resolves.toBe(true);
    const review = { body: { rows: [{ id: 1, version: 2 }], action: 'confirm' } };
    await expect(check({ dailyReports: ['view', 'confirm'] }, '/api/daily-reports/review-batch', 'POST', review).result).resolves.toBe(true);
    await expect(check({ dailyReports: ['view'] }, '/api/daily-reports/review-batch', 'POST', review).result).rejects.toThrow(ForbiddenException);
    await expect(check({ dailyReports: ['view'] }, '/api/daily-reports/export', 'GET').result).rejects.toThrow(ForbiddenException);
    await expect(check({ dailyReports: ['view', 'cancel'] }, '/api/daily-reports', 'POST', { body: { status: 'CANCELLED', action: 'receive' } }).result).rejects.toThrow(ForbiddenException);
    await expect(check({ dailyReports: ['view', 'cancel'] }, '/api/daily-reports/1/confirm', 'POST', { body: { status: 'CANCELLED' } }).result).rejects.toThrow(ForbiddenException);
    expect(requestPermission('/daily-reports', 'POST', { action: 'receive', status: 'ACCEPTED' })).toEqual({ screens: ['dailyReports'], action: 'create' });
  });
  it('permits report viewing separately from export and does not authorize dispatch imports', async () => {
    await expect(check({ reports: ['view'], menuReportDaily: ['view'] }, '/api/unit-dispatch/sheet-import/report', 'GET').result).resolves.toBe(true);
    await expect(check({ dashboard: ['view'] }, '/api/unit-dispatch/sheet-import/report', 'GET').result).rejects.toThrow(ForbiddenException);
    await expect(check({ reports: ['view'] }, '/api/dashboard/dispatch-report/exports', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ reports: ['view', 'export'], menuReportDaily: ['view'] }, '/api/dashboard/dispatch-report/exports', 'POST').result).resolves.toBe(true);
    await expect(check({ reports: ['view', 'export'], menuReportDaily: ['view'] }, '/api/dashboard/dispatch-report/exports/job', 'DELETE').result).resolves.toBe(true);
    await expect(check({ reports: ['view', 'export'] }, '/api/unit-dispatch/sheet-import/commit', 'POST').result).rejects.toThrow(ForbiddenException);
  });
  it('uses stored asset ownership for read-only repair history and cannot be spoofed by query ownership',async()=>{
    db.agriculturalImplement.findUnique.mockResolvedValue({catalogAttributes:{ownership:'THUÊ'}});
    await expect(check({rental:['view']},'/api/implements/7/repair-history','GET').result).resolves.toBe(true);
    await expect(check({fleet:['view']},'/api/implements/7/repair-history','GET',{query:{ownership:'KLH'}}).result).rejects.toThrow(ForbiddenException);
    await expect(check({},'/api/implements/7/repair-history','GET').result).rejects.toThrow(ForbiddenException);
  });
  it("requires both visibility and the requested action", () => {
    expect(permits({ fleet: ["create"] }, "fleet", "create")).toBe(false);
    expect(permits({ fleet: ["view"] }, "fleet", "create")).toBe(false);
    expect(permits({ fleet: ["view", "create"] }, "fleet", "create")).toBe(
      true,
    );
  });
  it("keeps legacy accounts unchanged", async () => {
    expect(
      await check({}, "/api/anything", "GET", { user: { role: "SUPER_ADMIN" } })
        .result,
    ).toBe(true);
  });
  it("denies mutations, account administration and unknown routes without grants", async () => {
    await expect(
      check({ fleet: ["view"] }, "/api/vehicles", "POST").result,
    ).rejects.toThrow(ForbiddenException);
    await expect(
      check({ fleet: ["view"] }, "/api/users", "POST").result,
    ).rejects.toThrow(ForbiddenException);
    await expect(
      check({ fleet: ["view"] }, "/api/unknown").result,
    ).rejects.toThrow(ForbiddenException);
  });
  it("filters unqualified asset lists to the one granted ownership", async () => {
    const { req, result } = check({ rental: ["view"] });
    expect(await result).toBe(true);
    expect(req.query).toEqual({ ownership: "THUÊ" });
  });
  it("checks the stored ownership for direct asset IDs", async () => {
    db.vehicle.findUnique.mockResolvedValue({
      catalogAttributes: { ownership: "THUÊ" },
    });
    await expect(
      check({ fleet: ["view", "edit"] }, "/api/vehicles/12", "PATCH").result,
    ).rejects.toThrow(ForbiddenException);
  });
  it("rejects moving a profile into an ungranted complex", async () => {
    db.vehicle.findUnique.mockResolvedValue({
      catalogAttributes: { ownership: "KLH" },
    });
    db.driverManagementAccessScope.findMany.mockResolvedValue([]);
    await expect(
      check({ fleet: ["view", "edit"] }, "/api/vehicles/12", "PATCH", {
        body: { complexCode: "NAM_LAO" },
      }).result,
    ).rejects.toThrow(ForbiddenException);
  });
  it("revokes access when the group is inactive while allowing its access metadata", async () => {
    const user = {
      id: 1,
      permissionGroupId: 1,
      application: "FLEET",
      permissionGroup: { isActive: false, permissions: { fleet: ["view"] } },
    };
    await expect(
      check({}, "/api/vehicles", "GET", { user }).result,
    ).rejects.toThrow(ForbiddenException);
    expect(
      await check({}, "/api/permission-groups/access", "GET", { user }).result,
    ).toBe(true);
  });
  it("blocks the old bulk import which lacks per-row scope validation", async () => {
    await expect(
      check({ fleet: ["view", "import"] }, "/api/implements/import", "POST")
        .result,
    ).rejects.toThrow(ForbiddenException);
  });
  it("maps report export and confirms separately from editing", () => {
    expect(requestPermission('/fleet-borrowings/1', 'PATCH', {action: 'cg_approve'}).action).toBe('approve');
    expect(requestPermission('/fleet-borrowings/1', 'PATCH', {action: 'receive'}).action).toBe('confirm');
    expect(requestPermission('/fleet-borrowings/1', 'PATCH', {action: 'request_extension'}).action).toBe('create');
    expect(requestPermission('/fleet-borrowings/1', 'PATCH', {action: 'approve_extension'}).action).toBe('approve');
    expect(requestPermission('/fleet-borrowings/1', 'PATCH', {action: 'reject_extension'}).action).toBe('cancel');
    expect(requestPermission('/fleet-borrowings/1', 'PATCH', {action: 'resolve_discrepancy'}).action).toBe('approve');
    expect(requestPermission("/reports/export", "GET").action).toBe("export");
    expect(
      requestPermission("/maintenance/records/1/complete", "POST").action,
    ).toBe("confirm");
  });
  it('limits repair staff to reading and updating repair tickets and technical forms', async () => {
    const permissions = { repairs: ['view', 'edit', 'create', 'confirm', 'cancel'], maintenance: ['view'] };
    const user = { role: 'WORKSHOP_MANAGER', application: 'FLEET', permissionGroupId: 1,
      permissionGroup: { code: 'REPAIR_STAFF', isActive: true, permissions } };
    const list = '/api/workshop/requests';
    const detail = list + '/1';
    const verify = (path: string, method: string, extra = {}) => check(permissions, path, method, { user, ...extra }).result;
    await expect(verify(list, 'GET')).resolves.toBe(true);
    await expect(verify(detail, 'GET')).resolves.toBe(true);
    await expect(verify(detail, 'PATCH', { body: { status: 'IN_PROGRESS' } })).resolves.toBe(true);
    await expect(verify(detail + '/documents/BM02_REPAIR', 'PATCH', { body: { status: 'COMPLETED' } })).resolves.toBe(true);
    await expect(verify(list, 'GET', { query: { type: 'MAINTENANCE' } })).rejects.toThrow(ForbiddenException);
    await expect(verify(list, 'POST')).rejects.toThrow(ForbiddenException);
    await expect(verify(detail, 'PATCH', { body: { status: 'HANDED_OVER' } })).rejects.toThrow(ForbiddenException);
    await expect(verify(detail, 'PATCH', { body: { status: 'CANCELLED' } })).rejects.toThrow(ForbiddenException);
    await expect(verify(detail + '/documents/BM12_ACCEPTANCE', 'PATCH')).rejects.toThrow(ForbiddenException);
    await expect(verify('/api/catalogs/employees/list', 'GET')).rejects.toThrow(ForbiddenException);
    await expect(verify('/api/repairs', 'GET')).rejects.toThrow(ForbiddenException);
    await expect(verify(detail, 'PATCH', { user: { ...user, permissionGroup: { ...user.permissionGroup, permissions: { repairs: ['view'] } } } }))
      .rejects.toThrow(ForbiddenException);
  });

  it('enforces workshop request type and completion rights',async()=>{
    db.workshopRequest.findUnique.mockResolvedValue({type:'MAINTENANCE'});
    await expect(check({repairs:['view','edit']},'/api/workshop/requests/1','PATCH',{body:{status:'IN_PROGRESS'}}).result).rejects.toThrow(ForbiddenException);
    db.workshopRequest.findUnique.mockResolvedValue({type:'REPAIR'});
    await expect(check({repairs:['view','edit']},'/api/workshop/requests/1','PATCH',{body:{status:'COMPLETED'}}).result).rejects.toThrow(ForbiddenException);
  });
  it('requires create and import together on the scoped import endpoint',async()=>{
    await expect(check({fleet:['view','create']},'/api/vehicles/import-row','POST',{body:{catalogAttributes:{ownership:'KLH'}}}).result).rejects.toThrow(ForbiddenException);
  });
  it('requires submenu access as well as the domain action', async () => {
    await expect(check({allocation:['view'],menuAllocationHistory:['view']},'/api/allocation-workflow/notifications','GET').result).resolves.toBe(true);
    await expect(check({vehicleRequests:['view'],menuAllocationHistory:['view']},'/api/allocation-workflow/notifications','GET').result).rejects.toThrow(ForbiddenException);
    await expect(check({allocation:['view','create']}, '/api/allocation-workflow', 'POST').result).rejects.toThrow('menu con');
    await expect(check({allocation:['view','create'],menuAllocation:['view']}, '/api/allocation-workflow', 'POST').result).resolves.toBe(true);
    await expect(check({allocation:['view','create'],menuAllocationHistory:['view']}, '/api/allocation-workflow', 'POST').result).rejects.toThrow('menu con');
    await expect(check({reports:['view'],menuReportDaily:['view']}, '/api/fleet-reports', 'GET').result).rejects.toThrow('menu con');
  });
  it('does not permit account administration through an ungrouped non-admin account', async () => {
    await expect(check({}, '/api/permission-groups', 'GET', {user:{role:'FARM_MANAGER',application:'FLEET',permissionGroupId:null}}).result).rejects.toThrow('Admin');
  });

  it('suspends maintenance standards in Fleet and checks the actual fleet report menu', async () => {
    await expect(check({catalogs:['view'],menuCatalogMaintenance:['view']}, '/api/maintenance/standards', 'GET').result).rejects.toThrow('tạm ngưng');
    await expect(check({catalogs:['view']}, '/api/maintenance/standards', 'GET').result).rejects.toThrow('tạm ngưng');
    await expect(check({reports:['view'],menuReportDaily:['view']}, '/api/dashboard/fleet-report', 'GET').result).rejects.toThrow('menu con');
    await expect(check({reports:['view'],menuReportFleet:['view']}, '/api/dashboard/fleet-report', 'GET').result).resolves.toBe(true);
  });

  it('lets the Dashboard read its shared scoped data without granting reporting or export rights', async () => {
    await expect(check({dashboard:['view']}, '/api/dashboard/fleet-report', 'GET').result).resolves.toBe(true);
    await expect(check({dashboard:['view'],reports:['view'],menuReportDaily:['view']}, '/api/dashboard/fleet-report', 'GET').result).resolves.toBe(true);
    await expect(check({dashboard:['view']}, '/api/fleet-reports', 'GET').result).rejects.toThrow(ForbiddenException);
    await expect(check({dashboard:['view']}, '/api/unit-dispatch/sheet-import/report', 'GET').result).rejects.toThrow(ForbiddenException);
    await expect(check({dashboard:['view']}, '/api/dashboard/dispatch-report/exports', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({}, '/api/dashboard/fleet-report', 'GET').result).rejects.toThrow(ForbiddenException);
  });

  it('requires operational report or legacy trip-report permissions for GPS summary', async () => {
    const path = '/api/gps/report-alert-summary';
    await expect(check({ operationalReports: ['view'] }, path, 'GET').result).resolves.toBe(true);
    await expect(check({ reports: ['view'], menuReportTrips: ['view'] }, path, 'GET').result).resolves.toBe(true);
    await expect(check({ reports: ['view'], menuReportFleet: ['view'] }, path, 'GET').result).rejects.toThrow(ForbiddenException);
    await expect(check({}, path, 'GET', { user: {
      role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 1,
      permissionGroup: { isActive: true, code: 'A01', permissions: { operationalReports: ['view'] } },
    } }).result).rejects.toThrow(ForbiddenException);
    await expect(check({ gps: ['view'], menuReportTrips: ['view'] }, path, 'GET').result).rejects.toThrow(ForbiddenException);
  });

});
