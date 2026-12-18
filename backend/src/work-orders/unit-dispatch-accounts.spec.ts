import { Application, Role, Unit } from '@prisma/client';
import { UnitDispatchController } from './unit-dispatch.controller';

const admin = { id: 137, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH, application: Application.UNIT_DISPATCH };
describe('Personal unit accounts in account administration', () => {
  it('lists stored Dispatch accounts and denies Fleet or non-admin access', async () => {
    const accounts = [{ id: 103, username: 'personal.unit', fullName: 'Unit personnel', application: Application.UNIT_DISPATCH }];
    const db = { user: { findMany: jest.fn().mockResolvedValue(accounts) } };
    const controller = new UnitDispatchController(db as never, {} as never, {} as never, {} as never);
    expect(await controller.users(admin)).toEqual(accounts);
    expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { application: Application.UNIT_DISPATCH }, select: expect.not.objectContaining({ passwordHash: true }) }));
    expect(() => controller.users({ ...admin, application: Application.FLEET })).toThrow('quản trị');
    expect(() => controller.users({ ...admin, role: Role.FARM_MANAGER })).toThrow('quản trị');
  });
  it('keeps the personnel link when renaming an existing account without resetting its password', async () => {
    const current = { id: 103, username: 'old.personal', application: Application.UNIT_DISPATCH };
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue(current), findFirst: jest.fn().mockResolvedValue(null), update: jest.fn().mockResolvedValue({ ...current, username: 'new.personal' }) },
      employeeRecord: { updateMany: jest.fn() },
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 138, complexCode: Unit.KOUN_MOM }]) },
      driverManagementAccessScope: { deleteMany: jest.fn(), createMany: jest.fn() },
      operationalAuditLog: { create: jest.fn() },
    };
    const db = { $transaction: (body: (client: typeof tx) => unknown) => body(tx) };
    const controller = new UnitDispatchController(db as never, {} as never, {} as never, {} as never);
    await controller.updateUser(103, { username: 'new.personal', fullName: 'Unit personnel', role: Role.FARM_MANAGER, isActive: true, managementUnitIds: [138] }, admin);
    expect(tx.employeeRecord.updateMany).toHaveBeenCalledWith({ where: { username: 'old.personal' }, data: { username: 'new.personal' } });
    expect(tx.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.not.objectContaining({ passwordHash: expect.anything() }) }));
    expect(tx.driverManagementAccessScope.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ userId: 103, managementUnitId: 138 })] });
  });
});
