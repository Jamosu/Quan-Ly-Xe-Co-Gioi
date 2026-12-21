import * as bcrypt from 'bcrypt';
import { PermissionGroupsService } from './permission-groups.service';
import { canHandleSsoRequests, isPendingSsoRequest } from './sso-access-request';
import { administrationRequest } from './permission-catalog';

describe('Workspace SSO access requests', () => {
  let db: any;
  let service: PermissionGroupsService;
  let request: any;
  const employee = { id: 30, empCode: 'NV030', fullName: 'Nhân viên B', phone: '0900', email: 'nv.b@thagrico.vn', complex: 'KOUN_MOM', softwareRole: 'A03', isFleetDriver: false, status: 'Đang làm việc' };

  beforeEach(() => {
    request = { id: 73, code: 'SSO-1-abc', isActive: false, application: 'FLEET', role: 'FARM_MANAGER', username: 'nv.b@thagrico.vn', employeeRecordId: null, unit: 'KOUN_MOM', enterpriseId: null, permissionGroupId: null, permissionGroup: null, personalAccess: null, driverManagementScopes: [] };
    db = {
      user: { findUnique: jest.fn(async () => request), findFirst: jest.fn().mockResolvedValue(null), update: jest.fn().mockResolvedValue({ id: 73 }) },
      fleetPermissionGroup: { findUnique: jest.fn().mockResolvedValue({ id: 15, code: 'A03', isActive: true }) },
      employeeRecord: { findUnique: jest.fn().mockResolvedValue(employee) },
      catalogItem: { findFirst: jest.fn().mockResolvedValue({ code: 'KOUN_MOM', metadataJson: null }) },
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 5, complexCode: 'KOUN_MOM' }]) },
      driverManagementAccessScope: { deleteMany: jest.fn(), createMany: jest.fn() },
      alertEvent: { updateMany: jest.fn() },
      operationalAuditLog: { create: jest.fn() },
    };
    db.$transaction = jest.fn(async (work: (tx: any) => unknown) => work(db));
    service = new PermissionGroupsService(db);
  });

  it('uses the configured initial password only at approval and never for sign-in', async () => {
    const previous = process.env.FLEET_INITIAL_PASSWORD;
    const dto = { complexCode: 'KOUN_MOM', groupId: 15, scopeLevel: 'COMPLEX' as const, useInitialPassword: true };
    try {
      delete process.env.FLEET_INITIAL_PASSWORD;
      await expect(service.approveSsoRequest(73, dto, 1)).rejects.toThrow('Chưa cấu hình');
      expect(db.user.update).not.toHaveBeenCalled();
      process.env.FLEET_INITIAL_PASSWORD = 'Example-Initial-42';
      await expect(service.approveSsoRequest(73, { ...dto, password: 'Example-Other-42' }, 1)).rejects.toThrow('Chỉ chọn');
      await service.approveSsoRequest(73, dto, 1);
      const hash = db.user.update.mock.calls.find(([q]: any[]) => q.data.isActive)[0].data.passwordHash;
      expect(await bcrypt.compare('Example-Initial-42', hash)).toBe(true);
      expect(JSON.stringify(db.operationalAuditLog.create.mock.calls)).not.toContain('Example-Initial-42');
    } finally {
      if (previous === undefined) delete process.env.FLEET_INITIAL_PASSWORD;
      else process.env.FLEET_INITIAL_PASSWORD = previous;
    }
  });

  it('links the chosen employee, grants the group and the whole complex, then activates the account', async () => {
    await service.approveSsoRequest(73, { password: 'Example-Password-42', employeeRecordId: 30, groupId: 15, scopeLevel: 'COMPLEX' }, 1);
    expect(db.user.update).toHaveBeenNthCalledWith(1, { where: { id: 73 }, data: { employeeRecordId: 30, fullName: 'Nhân viên B', phone: '0900', unit: 'KOUN_MOM' } });
    expect(db.driverManagementAccessScope.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ userId: 73, complexCode: 'KOUN_MOM', managementUnitId: null, grantedById: 1 })] });
    expect(db.user.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ isActive: true, code: expect.stringMatching(/^INPUT-\d+-NV030$/) }) }));
    expect(db.alertEvent.updateMany).toHaveBeenCalledWith({ where: { dedupeKey: 'SSO_ACCESS_REQUEST:73' }, data: expect.objectContaining({ status: 'RESOLVED', handledById: 1 }) });
    const { passwordHash } = db.user.update.mock.calls.find(([q]: any[]) => q.data.isActive)[0].data;
    expect(await bcrypt.compare('Example-Password-42', passwordHash)).toBe(true);
    expect(JSON.stringify(db.operationalAuditLog.create.mock.calls)).not.toContain('Example-Password-42');
    expect(JSON.stringify(db.operationalAuditLog.create.mock.calls)).not.toContain(passwordHash);
    expect(db.operationalAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'ACCOUNT_SSO_REQUEST_APPROVE', actorId: 1, entityId: 73 }) });
  });

  it('grants specific units when the Admin picks them', async () => {
    await service.approveSsoRequest(73, { password: 'Example-Password-42', employeeRecordId: 30, groupId: 15, scopeLevel: 'UNIT', managementUnitIds: [5] }, 1);
    expect(db.driverManagementAccessScope.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ userId: 73, managementUnitId: 5 })] });
  });

  it('approves without an employee record: the Admin picks the KLH and the account is Workspace-only', async () => {
    await service.approveSsoRequest(73, { password: 'Example-Password-42', groupId: 15, scopeLevel: 'COMPLEX', complexCode: 'KOUN_MOM', fullName: 'Võ Hoàng Anh' }, 1);
    expect(db.employeeRecord.findUnique).not.toHaveBeenCalled();
    expect(db.user.update).toHaveBeenNthCalledWith(1, { where: { id: 73 }, data: { unit: 'KOUN_MOM', fullName: 'Võ Hoàng Anh' } });
    expect(db.driverManagementAccessScope.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ userId: 73, complexCode: 'KOUN_MOM', managementUnitId: null })] });
    expect(db.user.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ isActive: true, code: expect.stringMatching(/^SSO-WS-73-/) }) }));
    expect(isPendingSsoRequest({ code: 'SSO-WS-73-1', isActive: false })).toBe(false);
  });

  it('needs a KLH when no employee record is linked', async () => {
    await expect(service.approveSsoRequest(73, { password: 'Example-Password-42', groupId: 15, scopeLevel: 'COMPLEX' }, 1)).rejects.toThrow('Chọn Khu liên hợp');
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it.each([undefined, 30])('grants A06 for the approved complex with employee %s', async employeeRecordId => {
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 18, code: 'A06', isActive: true });
    await service.approveSsoRequest(73, { password: 'Example-Password-42', employeeRecordId, complexCode: employeeRecordId ? 'OTHER' : 'KOUN_MOM', groupId: 18, scopeLevel: 'COMPLEX' }, 1);
    expect(db.driverManagementAccessScope.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ userId: 73, complexCode: 'KOUN_MOM', managementUnitId: null })] });
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ permissionGroupId: 18 }) }));
  });

  it('grants A06 the primary KLH and distinct additional active complexes', async () => {
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 18, code: 'A06', isActive: true });
    db.catalogItem.findFirst.mockImplementation(async ({ where }: { where: { code: string } }) => ({ code: where.code }));
    await service.approveSsoRequest(73, { password: 'Example-Password-42', groupId: 18, complexCode: 'KOUN_MOM', scopeLevel: 'COMPLEX', complexes: ['KOUN_MOM','KLH_B'] }, 1);
    expect(db.driverManagementAccessScope.createMany).toHaveBeenCalledWith({ data: [
      expect.objectContaining({ complexCode: 'KOUN_MOM', managementUnitId: null }),
      expect.objectContaining({ complexCode: 'KLH_B', managementUnitId: null }),
    ] });
  });

  it('rejects A06 unit scope before changing the request', async () => {
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 18, code: 'A06', isActive: true });
    await expect(service.approveSsoRequest(73, { password: 'Example-Password-42', groupId: 18, scopeLevel: 'UNIT', managementUnitIds: [5] }, 1)).rejects.toThrow('Khu liên hợp');
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it.each(['DRIVER', 'REPAIR_STAFF'])('leaves %s accounts to the dedicated creation flow', async code => {
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 9, code, isActive: true });
    await expect(service.approveSsoRequest(73, { password: 'Example-Password-42', employeeRecordId: 30, groupId: 9, scopeLevel: 'COMPLEX' }, 1)).rejects.toThrow('Tạo tài khoản');
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('creates a web account without the employee catalog, and keeps the driver profile for drivers', async () => {
    db.user.create = jest.fn().mockResolvedValue({ id: 101 });
    db.user.findUnique.mockResolvedValue(null);
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 15, code: 'A03', isActive: true });
    await service.createAccount({ username: ' NV.C@Thaco.com.vn ', fullName: 'Nhân viên C', password: 'Example-Password-42', groupId: 15, complexes: ['KOUN_MOM'] }, 1);
    expect(db.employeeRecord.findUnique).not.toHaveBeenCalled();
    expect(db.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      username: 'nv.c@thaco.com.vn', fullName: 'Nhân viên C', employeeRecordId: null, permissionGroupId: 15, unit: 'KOUN_MOM', role: 'FARM_MANAGER',
    }) }));
    db.fleetPermissionGroup.findUnique.mockResolvedValue({ id: 20, code: 'DRIVER', isActive: true });
    await expect(service.createAccount({ username: 'tx.moi', fullName: 'Tài xế', password: 'secret1', groupId: 20, complexes: ['KOUN_MOM'] }, 1)).rejects.toThrow('hồ sơ tài xế');
  });

  it('refuses an employee who already has another Fleet account', async () => {
    db.user.findFirst.mockResolvedValue({ id: 5 });
    await expect(service.approveSsoRequest(73, { password: 'Example-Password-42', employeeRecordId: 30, groupId: 15, scopeLevel: 'COMPLEX' }, 1)).rejects.toThrow('đã có tài khoản Fleet');
  });

  it.each([
    ['an active account', { isActive: true }],
    ['a regular account', { code: 'INPUT-1-NV' }],
    ['a rejected request', { code: 'SSO-TUCHOI-73-1' }],
  ])('does not treat %s as a pending request', async (_name, patch) => {
    Object.assign(request, patch);
    await expect(service.approveSsoRequest(73, { password: 'Example-Password-42', employeeRecordId: 30, groupId: 15, scopeLevel: 'COMPLEX' }, 1)).rejects.toThrow('không còn chờ duyệt');
    await expect(service.rejectSsoRequest(73, undefined, 1)).rejects.toThrow('không còn chờ duyệt');
  });

  it('rejects a request, keeping the account locked and closing the notification', async () => {
    await service.rejectSsoRequest(73, 'Không thuộc KLH', 1);
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 73 }, data: { code: expect.stringMatching(/^SSO-TUCHOI-73-/), notes: 'Không thuộc KLH' } }));
    expect(db.user.update.mock.calls[0][0].data).not.toHaveProperty('isActive');
    expect(db.alertEvent.updateMany).toHaveBeenCalledWith({ where: { dedupeKey: 'SSO_ACCESS_REQUEST:73' }, data: expect.objectContaining({ status: 'DISMISSED', handlingReason: 'Không thuộc KLH' }) });
  });

  it('maps approve and reject to the Users assign permission and limits who is notified', () => {
    expect(administrationRequest('/permission-groups/accounts/73/sso-approve', 'POST')).toEqual({ screens: ['menuAdminGroups', 'menuAdminUsers'], action: 'assign' });
    expect(administrationRequest('/permission-groups/accounts/73/sso-reject', 'POST')).toEqual({ screens: ['menuAdminGroups', 'menuAdminUsers'], action: 'assign' });
    const delegate = { application: 'FLEET', role: 'FARM_MANAGER', permissionGroupId: 6, permissionGroup: { isActive: true, permissions: { menuAdminUsers: ['view', 'assign'] } } };
    expect(canHandleSsoRequests({ application: 'FLEET', role: 'SUPER_ADMIN', code: 'ADMIN-001' })).toBe(true);
    expect(canHandleSsoRequests({ application: 'FLEET', role: 'SUPER_ADMIN', code: 'QLTH-01' })).toBe(false);
    expect(canHandleSsoRequests(delegate)).toBe(false);
    expect(canHandleSsoRequests({ ...delegate, application: 'UNIT_DISPATCH', role: 'SUPER_ADMIN' })).toBe(false);
    expect(isPendingSsoRequest({ code: 'SSO-1', isActive: false })).toBe(true);
  });
});
