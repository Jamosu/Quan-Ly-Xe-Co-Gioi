import { ForbiddenException } from "@nestjs/common";
import { FleetPermissionGuard } from "./permission.guard";
import { permits, requestPermission } from "./permission-catalog";

describe("Custom permission groups", () => {
  it('keeps UC20 viewing, creation, editing and closing under their own permissions', async () => {
    expect(requestPermission('/field-inspections', 'POST')).toEqual({ screens: ['fieldInspections'], action: 'create' });
    expect(requestPermission('/field-inspections/1', 'PATCH')).toEqual({ screens: ['fieldInspections'], action: 'edit' });
    expect(requestPermission('/field-inspections/1/close', 'POST')).toEqual({ screens: ['fieldInspections'], action: 'approve' });
    await expect(check({ fieldInspections: ['view'] }, '/api/field-inspections', 'GET').result).resolves.toBe(true);
    await expect(check({ fieldInspections: ['view'] }, '/api/field-inspections', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ fieldInspections: ['view', 'edit'] }, '/api/field-inspections/1/close', 'POST').result).rejects.toThrow(ForbiddenException);
    await expect(check({ fieldInspections: ['view', 'approve'] }, '/api/field-inspections/1/close', 'POST').result).resolves.toBe(true);
  });
  it('maps driver diary requests to self-service permissions', () => {
    expect(requestPermission('/daily-reports/assignments', 'GET', {}, {}, undefined, 'DRIVER')).toEqual({ screens: ['driverDailyReports'], action: 'view' });
    expect(requestPermission('/daily-reports', 'POST', {}, {}, undefined, 'DRIVER')).toEqual({ screens: ['driverDailyReports'], action: 'create' });
    expect(requestPermission('/daily-reports/1', 'PUT', {}, {}, undefined, 'DRIVER')).toEqual({ screens: ['driverDailyReports'], action: 'edit' });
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
    vehicle: { findUnique: jest.fn(), findFirst: jest.fn() },
    agriculturalImplement: { findUnique: jest.fn() },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) },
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

  it('blocks Fleet file uploads and accepts scoped Drive link operations', async () => {
    const path = '/api/vehicles/7/meter-evidence';
    await expect(check({}, path, 'PATCH', { headers: { 'content-type': 'multipart/form-data; boundary=test' } }).result).rejects.toThrow('Google Drive');
    await expect(check({ dailyReports: ['view'] }, '/api/fleet-drive/file', 'POST', { body: { kind: 'excel' } }).result).resolves.toBe(true);
    await expect(check({ dailyReports: ['view'] }, '/api/fleet-drive/file', 'POST', { body: { kind: 'icon' } }).result).rejects.toThrow(ForbiddenException);
    await expect(check({ fieldInspections: ['view', 'create'] }, '/api/field-inspections', 'POST',
      { body: { documentUrls: ['https://drive.google.com.example.test/file'] } }).result).rejects.toThrow('Google Drive');
  });

  it('allows a local plan file only through the existing create permission', async () => {
    const multipart = { headers: { 'content-type': 'multipart/form-data; boundary=test' } };
    const path = '/api/fleet-work-plans';
    const permissions = { workPlans: ['view', 'create'] };
    await expect(check(permissions, path, 'POST', multipart).result).resolves.toBe(true);
    await expect(check({ workPlans: ['view'] }, path, 'POST', multipart).result).rejects.toThrow('chưa được cấp thao tác');
    await expect(check(permissions, path + '/1/items', 'PUT', multipart).result).rejects.toThrow('Google Drive');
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
  it('requires the decision queue menu and supports decision recording without history menu access',async()=>{
    const permissions={allocation:['view','edit'],menuAllocationDecisions:['view']};
    const user={id:180,role:'FARM_MANAGER',application:'FLEET',permissionGroupId:1,permissionGroup:{code:'A03',isActive:true,permissions}};
    await expect(check(permissions,'/api/allocation-workflow/decisions','GET',{user}).result).resolves.toBe(true);
    await expect(check(permissions,'/api/allocation-workflow/1/decision','PATCH',{user}).result).resolves.toBe(true);
    await expect(check({allocation:['view'],menuAllocationHistory:['view']},'/api/allocation-workflow/decisions','GET').result).rejects.toThrow('menu');
    await expect(check(permissions,'/api/allocation-workflow/1/prepare_handover','PATCH',{user}).result).rejects.toThrow('menu');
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

  it('separates catalog standards from workshop access and checks the actual fleet report menu', async () => {
    await expect(check({catalogs:['view'],menuCatalogMaintenance:['view']}, '/api/maintenance/standards', 'GET').result).resolves.toBe(true);
    await expect(check({catalogs:['view']}, '/api/maintenance/standards', 'GET').result).rejects.toThrow('menu con');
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
