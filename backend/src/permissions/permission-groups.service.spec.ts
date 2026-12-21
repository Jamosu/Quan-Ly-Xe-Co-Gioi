import { PermissionGroupsService } from "./permission-groups.service";
describe("Permission group lifecycle", () => {
  const db = {
    catalogItem: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn() },
    fleetPermissionGroup: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    user: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    employeeRecord: { findUnique: jest.fn(), update: jest.fn() },
    driverManagementUnit: { findMany: jest.fn(), updateMany: jest.fn() },
    driverManagementAccessScope: { deleteMany: jest.fn(), createMany: jest.fn() },
    operationalAuditLog: { create: jest.fn() },
    unitPersonnelAssignment: { findFirst: jest.fn(), updateMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const service = new PermissionGroupsService(db as never);
  beforeEach(() => {
    jest.resetAllMocks();
    db.catalogItem.count.mockImplementation(({ where }) => where.code.in.length);
    db.$transaction.mockImplementation((fn) => fn(db));
  });
  it('preserves the scoped A06 policy while allowing an administrator to disable the group', async () => {
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 4, code: 'A06', permissions: {} });
    await expect(service.update(4, { permissions: { fleet: ['view'] } }, 'admin', true)).rejects.toThrow('A06');
    await service.update(4, { isActive: false }, 'admin', true);
    expect(db.fleetPermissionGroup.update).toHaveBeenCalledTimes(1);
  });
  it.each(['DRIVER', 'A04', 'A05', 'REPAIR_STAFF'])('lets Fleet Admin switch any valid action on and off for %s', async code => {
    const permissions = { fleet: ['view', 'edit'], workPlans: ['view'], dailyReports: ['view', 'confirm'], menuAdminAudit: ['view', 'export'] };
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 4, code, permissions: {} });
    await service.update(4, { permissions }, 'editor', true);
    await service.update(4, { permissions: { workPlans: [] } }, 'editor', true);
    expect(db.fleetPermissionGroup.update).toHaveBeenCalledTimes(2);
    await expect(service.update(4, { permissions }, 'editor')).rejects.toThrow();
    await expect(service.update(4, { permissions: { workPlans: ['invalid'] } }, 'editor', true)).rejects.toThrow();
    await expect(service.update(4, { permissions: { menuCatalogJobs: ['view'] } }, 'editor', true)).rejects.toThrow();
  });
  it('stores vehicle type import on its own menu and requires the parent view', async () => {
    const dto = {
      code: 'ENTRY_FLEET', name: 'Nhập liệu thử', isActive: true,
      permissions: { catalogs: ['view', 'create', 'edit'], menuCatalogVehicles: ['view', 'import'] },
    };
    await service.create(dto, 'admin');
    expect(db.fleetPermissionGroup.create).toHaveBeenCalledWith({ data: expect.objectContaining({ permissions: dto.permissions }) });
    await expect(service.create({ ...dto, permissions: { menuCatalogVehicles: ['view', 'import'] } }, 'admin'))
      .rejects.toThrow('Quyền menu con cần kèm quyền Hiển thị');
  });
  it('saves driver work changes without regranting stored alert permissions', async () => {
    const alerts = { alerts: ['view'], menuAlertsOpen: ['view'] };
    db.fleetPermissionGroup.findUnique.mockResolvedValue({
      id: 28, code: 'DRIVER', permissions: { ...alerts, driverDailyReports: ['view'] },
    });
    const permissions = { ...alerts, driverDailyReports: ['view', 'confirm'] };
    await service.update(28, { permissions }, 'admin');
    expect(db.fleetPermissionGroup.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ permissions }),
    }));
    await expect(service.update(28, { permissions: { ...permissions, alerts: ['view', 'edit'] } }, 'admin'))
      .rejects.toThrow('Nhóm Tài xế chỉ xem');
  });
  it('rejects stale explicit regional account grants for A04', async () => {
    db.user.findUnique.mockResolvedValue({ id: 7, role: 'FARM_MANAGER', application: 'FLEET', unit: 'KOUN_MOM', permissionGroupId: 4, permissionGroup: { code: 'A04' }, driverManagementScopes: [] });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 4, code: 'A04', isActive: true });
    await expect(service.assign(7, 4, undefined, [64], 1)).rejects.toThrow('Cơ cấu đơn vị');
    expect(db.driverManagementAccessScope.createMany).not.toHaveBeenCalled();
  });
  const setupA03Scope = () => {
    db.user.findUnique.mockResolvedValue({ id: 7, role: 'FARM_MANAGER', application: 'FLEET', unit: 'KOUN_MOM', permissionGroupId: 3, permissionGroup: { code: 'A03' }, driverManagementScopes: [{ complexCode: 'KOUN_MOM', managementUnitId: null }] });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 3, code: 'A03', isActive: true });
    db.driverManagementUnit.findMany.mockResolvedValue([{ id: 64, complexCode: 'KOUN_MOM' }]);
  };
  it('updates a specialist to specific units without granting operational powers', async () => {
    setupA03Scope();
    await service.assign(7, 3, undefined, [64], 1, 'UNIT');
    expect(db.driverManagementAccessScope.createMany).toHaveBeenCalledWith({ data: [{ userId: 7, complexCode: 'KOUN_MOM', managementUnitId: 64, canManageCatalog: false, canAssignDrivers: false, grantedById: 1 }] });
  });
  it('restores a generic account to its existing KLH and records the scope level in audit', async () => {
    setupA03Scope();
    await service.assign(7, 3, undefined, [], 1, 'COMPLEX');
    expect(db.driverManagementAccessScope.createMany).toHaveBeenCalledWith({ data: [{ userId: 7, complexCode: 'KOUN_MOM', managementUnitId: null, canManageCatalog: false, canAssignDrivers: false, grantedById: 1 }] });
    expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ newValue: expect.objectContaining({ scopeLevel: 'COMPLEX', complexes: ['KOUN_MOM'] }) }) }));
  });
  it('rejects empty scope, missing grantor and A04 whole-KLH access without deleting old grants', async () => {
    setupA03Scope();
    await expect(service.assign(7, 3, undefined, [], 1, 'UNIT')).rejects.toThrow('ít nhất');
    await expect(service.assign(7, 3, undefined, [64])).rejects.toThrow('Admin');
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 4, code: 'A04', isActive: true });
    await expect(service.assign(7, 4, undefined, [], 1, 'COMPLEX')).rejects.toThrow('cụ thể');
    expect(db.driverManagementAccessScope.deleteMany).not.toHaveBeenCalled();
  });
  it('never replaces a driver personal-work scope with unit management', async () => {
    setupA03Scope();
    db.user.findUnique.mockResolvedValue({ id: 7, role: 'DRIVER', application: 'FLEET' });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 28, code: 'DRIVER', isActive: true });
    await expect(service.assign(7, 28, undefined, [64], 1, 'UNIT')).rejects.toThrow('Tài xế chỉ xem');
    expect(db.driverManagementAccessScope.deleteMany).not.toHaveBeenCalled();
  });
  it('grants CNTT only the selected KLHs and keeps assignment projections', async () => {
    setupA03Scope();
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 18, code: 'A06', isActive: true });
    db.catalogItem.findFirst.mockImplementation(({ where }) => ({ code: where.code }));
    await expect(service.assign(7, 18, undefined, [64], 1, 'UNIT')).rejects.toThrow('CNTT cần');
    await expect(service.assign(7, 18, undefined, [], 1, 'COMPLEX', [])).rejects.toThrow('CNTT cần');
    expect(db.driverManagementAccessScope.deleteMany).not.toHaveBeenCalled();
    await service.assign(7, 18, undefined, undefined, 1, 'COMPLEX', ['KOUN_MOM', 'KLH_TEST']);
    expect(db.driverManagementAccessScope.deleteMany).toHaveBeenCalledWith({ where: { userId: 7, isManagerProjection: false } });
    expect(db.driverManagementAccessScope.createMany.mock.calls[0][0].data).toEqual(
      ['KOUN_MOM', 'KLH_TEST'].map(complexCode => ({ userId: 7, complexCode, managementUnitId: null, canManageCatalog: false, canAssignDrivers: false, grantedById: 1 })),
    );
  });
  it("rejects unknown screens, unsupported actions and operations without view", async () => {
    for (const permissions of [
      { secret: ["view"] },
      { fleet: ["approve"] },
      { fleet: ["create"] },
    ])
      await expect(
        service.create({ code: "ENTRY", name: "Entry", permissions }, "admin"),
      ).rejects.toThrow();
    expect(db.fleetPermissionGroup.create).not.toHaveBeenCalled();
  });
  it("does not let a group assignment change an administrator", async () => {
    db.user.findUnique.mockResolvedValue({
      role: "SUPER_ADMIN",
      application: "FLEET",
    });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ isActive: true });
    await expect(service.assign(1, 1)).rejects.toThrow();
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it("refuses deletion of an assigned group", async () => {
    db.fleetPermissionGroup.findUnique.mockResolvedValue({
      _count: { users: 1 },
    });
    await expect(service.remove(1)).rejects.toThrow();
    expect(db.fleetPermissionGroup.delete).not.toHaveBeenCalled();
  });
  const setupA05 = () => {
    db.catalogItem.findFirst.mockResolvedValue({ code: 'KOUN_MOM' });
    db.user.findUnique.mockResolvedValue({ id: 227, role: 'FARM_MANAGER', unit: 'KOUN_MOM', application: 'FLEET', enterpriseId: 'BE01', permissionGroupId: 17, permissionGroup: { code: 'A05' }, driverManagementScopes: [] });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 17, code: 'A05', isActive: true });
    db.catalogItem.findMany.mockResolvedValue([{ id: 'KM', code: 'KOUN_MOM', type: 'COMPLEX' }, { id: 'BE01', code: 'DP1', type: 'ENTERPRISE', metadataJson: { organizationParentId: 'KM' } }]);
    db.driverManagementUnit.findMany.mockResolvedValue([{ id: 138, complexCode: 'KOUN_MOM', level: 'TEAM' }]);
  };
  const employee = { id: 284, empCode: 'NV-284', email: 'plan@fleet.test', fullName: 'Kế hoạch', status: 'Đang làm việc', complex: 'KOUN_MOM', softwareRole: 'A05' };
  const account = { employeeRecordId: 284, username: 'NV-284', fullName: 'Kế hoạch', password: 'Example-Password-42', groupId: 17, complexes: ['KOUN_MOM'] };
  it('rejects manual A05 unit grants and unlinked accounts', async () => {
    setupA05();
    await expect(service.assign(227, 17, 'BE01', [138], 1)).rejects.toThrow('Cơ cấu đơn vị');
    await expect(service.assign(227, 17, undefined, undefined, 1)).rejects.toThrow('nhân sự');
    await expect(service.createAccount({ ...account, managementUnitIds: [138] }, 1)).rejects.toThrow('Cơ cấu đơn vị');
    expect(db.driverManagementAccessScope.createMany).not.toHaveBeenCalled();
  });
  it.each(['A04', 'A05'])('links an existing %s employee without an account grant', async code => {
    setupA05();
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 17, code, isActive: true });
    db.user.findUnique.mockResolvedValue(null);
    db.employeeRecord.findUnique.mockResolvedValue({ ...employee, softwareRole: code });
    db.user.create.mockResolvedValue({ id: 227 });
    await service.createAccount(account, 1);
    expect(db.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ username: 'NV-284', employeeRecordId: 284, enterpriseId: null }) }));
    expect(db.employeeRecord.update).not.toHaveBeenCalled();
    expect(db.driverManagementAccessScope.createMany).not.toHaveBeenCalled();
  });
  it.each([['DRIVER','A05'],['A05','DRIVER'],['A04','A05'],['A05','A04']])('synchronizes %s to %s and closes incompatible assignments', async (from, to) => {
    setupA05();
    const before = from === 'DRIVER' ? 'EMPLOYEE' : from, after = to === 'DRIVER' ? 'EMPLOYEE' : to;
    db.user.findUnique.mockResolvedValue({ id: 227, application: 'FLEET', role: from === 'DRIVER' ? 'DRIVER' : 'FARM_MANAGER', unit: 'KOUN_MOM',
      employeeRecordId: employee.id, permissionGroup: { code: from }, permissionGroupId: 12, driverManagementScopes: [] });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 17, code: to, isActive: true });
    db.employeeRecord.findUnique.mockResolvedValue({ ...employee, softwareRole: before });
    db.employeeRecord.update.mockResolvedValue({ ...employee, softwareRole: after, isFleetDriver: to === 'DRIVER' });
    db.driverManagementUnit.findMany.mockResolvedValue([]);
    await service.assign(227, 17, undefined, undefined, 1, undefined, undefined, { groupId: 17, expectedSoftwareRole: before, username: 'changed' });
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ ...(to === 'DRIVER' ? { role: 'DRIVER' } : from === 'DRIVER' ? { role: 'FARM_MANAGER' } : {}), username: 'changed' }) }));
    expect(db.employeeRecord.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ softwareRole: after }) }));
    expect(db.unitPersonnelAssignment.updateMany).toHaveBeenCalled();
    expect(db.driverManagementAccessScope.createMany).not.toHaveBeenCalled();
    expect(db.operationalAuditLog.create).toHaveBeenCalledTimes(2);
  });
  it('keeps the driver group limited to viewing and acknowledging assignments', async () => {
    await expect(service.create({ code: 'DRIVER', name: 'Tài xế', permissions: { fleet: ['view'] } }, 'admin')).rejects.toThrow('Nhóm Tài xế');
    await service.create({ code: 'DRIVER', name: 'Tài xế', permissions: { driverDailyReports: ['view', 'confirm'] } }, 'admin');
    expect(db.fleetPermissionGroup.create).toHaveBeenCalled();
  });
  it('allows A05 to assign work and configure diary entry without approval', async () => {
    await expect(service.create({
      code: 'A05', name: 'Kế hoạch XN', permissions: { dailyReports: ['view', 'confirm'] },
    }, 'admin')).rejects.toThrow('Kế hoạch XN chỉ được xem, nhập và sửa nháp nhật ký.');
    await service.create({
      code: 'A05', name: 'Kế hoạch XN', permissions: { workAssignments: ['view', 'create'], dailyReports: ['view', 'create', 'edit'], vehicleDayReports: ['view', 'create', 'edit'] },
    }, 'admin');
    expect(db.fleetPermissionGroup.create).toHaveBeenCalled();
  });
  it('creates a driver through the group endpoint using a real driver employee, without management scopes', async () => {
    db.catalogItem.findFirst.mockResolvedValue({ code: 'KLH_MOI' });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 20, code: 'DRIVER', isActive: true });
    db.employeeRecord.findUnique.mockResolvedValue({ id: 90, fullName: 'Tài xế thử', position: 'Tài xế', complex: 'KLH_MOI', status: 'Hoạt động', email: 'driver@fleet.test' });
    db.user.findUnique.mockResolvedValue(null); db.user.findFirst.mockResolvedValue(null); db.user.create.mockResolvedValue({ id: 99 });
    await service.createAccount({ employeeRecordId: 90, username: 'driver.ui', fullName: 'Tài xế thử', password: 'sample', groupId: 20, complexes: ['KLH_MOI'] }, 1);
    expect(db.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ role: 'DRIVER', permissionGroupId: 20, employeeRecordId: 90, unit: 'KLH_MOI' }) }));
    expect(db.driverManagementAccessScope.createMany).not.toHaveBeenCalled();
  });
  it('creates a Workspace account with a hashed Fleet password', async () => {
    db.catalogItem.findFirst.mockResolvedValue({ code: 'KLH_MOI' });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 15, code: 'A03', isActive: true });
    db.employeeRecord.findUnique.mockResolvedValue({ id: 91, empCode: 'NV091', fullName: 'Chuyên viên SSO', softwareRole: 'A03', complex: 'KLH_MOI', status: 'Đang làm việc', email: 'cv.sso@thagrico.vn' });
    db.user.findUnique.mockResolvedValue(null); db.user.findFirst.mockResolvedValue(null); db.user.create.mockResolvedValue({ id: 100 });
    await service.createAccount({ employeeRecordId: 91, username: 'NV091', fullName: 'Chuyên viên SSO', password: 'Example-Password-42', groupId: 15, complexes: ['KLH_MOI'] }, 1);
    const { data } = db.user.create.mock.calls[0][0];
    expect(data).toMatchObject({ employeeRecordId: 91, permissionGroupId: 15, role: 'FARM_MANAGER', unit: 'KLH_MOI' });
    expect(data.passwordHash).toMatch(/^\$2[aby]\$/);
  });
  it('requires a password for both direct creation and Workspace approval', async () => {
    db.catalogItem.findFirst.mockResolvedValue({ code: 'KLH_MOI' });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 20, code: 'DRIVER', isActive: true });
    const { validate } = await import('class-validator');
    const { CreateEntryAccountDto, ApproveSsoRequestDto } = await import('./permission-group.dto');
    for (const dto of [new CreateEntryAccountDto(), new ApproveSsoRequestDto()]) {
      for (const password of [undefined, '', '      ', 'short']) {
        const issues = await validate(Object.assign(dto, { password }));
        expect(issues.some(error => error.property === 'password')).toBe(true);
      }
    }
    expect(db.user.create).not.toHaveBeenCalled();
  });
  it('rejects an ordinary HRM employee before creating an account through the group endpoint', async () => {
    db.catalogItem.findFirst.mockResolvedValue({ code: 'KLH_MOI' });
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 20, code: 'ENTRY', isActive: true });
    db.employeeRecord.findUnique.mockResolvedValue({ id: 90, fullName: 'Nhân viên HRM', softwareRole: 'EMPLOYEE', complex: 'KLH_MOI', status: 'Đang làm việc', email: 'employee@fleet.test' });
    db.user.findUnique.mockResolvedValue(null);
    await expect(service.createAccount({ employeeRecordId: 90, username: 'ordinary.ui', fullName: 'Nhân viên HRM', password: 'sample', groupId: 20, complexes: ['KLH_MOI'] }, 1)).rejects.toThrow('Phân vai trò phần mềm');
    expect(db.user.create).not.toHaveBeenCalled();
  });
  it("stores the author with a new validated group", async () => {
    await service.create(
      {
        code: "ENTRY",
        name: "Entry",
        permissions: { fleet: ["view", "create"] },
      },
      "admin",
    );
    expect(db.fleetPermissionGroup.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        createdBy: "admin",
        updatedBy: "admin",
        permissions: { fleet: ["view", "create"] },
      }),
    });
  });
  it('saves scoped TCG rights and rejects menus without XN scope', async () => {
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ code: 'A04' });
    await expect(service.update(19, { permissions: { reports: ['view', 'edit'] } }, 'admin')).rejects.toThrow('Quyền màn hình/thao tác không hợp lệ');
    await expect(service.update(19, { code: 'GENERIC' }, 'admin')).rejects.toThrow('Giữ nguyên mã');
    for (const key of ['fleet', 'rental']) {
      await expect(service.update(19, { permissions: { [key]: ['view', 'edit'] } }, 'admin')).rejects.toThrow('giới hạn dữ liệu theo XN');
    }
    const permissions = { fleet: ['view'], menuFleetHistory: ['view'], dailyReports: ['view'], reports: ['view', 'export'], menuReportDaily: ['view'], dashboard: ['view'], diaryCompliance: ['view', 'create', 'export'] };
    await service.update(19, { permissions }, 'admin');
    expect(db.fleetPermissionGroup.update).toHaveBeenCalledWith({
      where: { id: 19 }, data: { permissions, updatedBy: 'admin' },
    });
  });

 it('shares only canonical status names with signed-in users without granting catalog editing', async () => {
   db.user.findUnique.mockResolvedValue({ permissionGroupId: 8, permissionGroup: { name: 'XN', isActive: true, permissions: { fleet: ['view'] } } });
   db.catalogItem.findMany.mockResolvedValue([{ code: 'SUA_CHUA', name: 'Tên đã đổi' }]);
   const access = await service.access(3);
   expect(access.assetStatuses).toEqual([{ code: 'SUA_CHUA', name: 'Tên đã đổi' }]);
   expect(access.permissions).toEqual({ fleet: ['view'] });
   expect(db.catalogItem.findMany).toHaveBeenCalledWith({ where: { type: 'ASSET_STATUS', code: { in: expect.arrayContaining(['HOAT_DONG', 'DANG_XU_LY_XUONG']) } }, select: { code: true, name: true } });
 });

});
