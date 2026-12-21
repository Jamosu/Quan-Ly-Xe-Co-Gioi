import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OperationalActor } from './operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from './unit-operations-scope';

const dp1 = { id: 1, complexCode: 'KM', status: 'ACTIVE' };
const dp2 = { ...dp1, id: 2 };
const actor = (code: string): OperationalActor => ({
  id: 5, role: 'FARM_MANAGER', unit: 'KM', application: 'FLEET', employeeRecordId: 12,
  permissionGroup: { code, isActive: true, permissions: {} },
});
function setup(code: string) {
  const employee = { status: 'Đang làm việc', softwareRole: code, complex: 'KM',
    responsibilityHistory: [{ managementUnit: dp1 }], responsibleUnits: [dp1] };
  const grants = jest.fn().mockResolvedValue([{ managementUnitId: 1, complexCode: 'KM' }]);
  const findUnique = jest.fn().mockResolvedValue(employee);
  const db = { employeeRecord: { findUnique }, driverManagementAccessScope: { findMany: grants },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([dp1, dp2]),
      findUnique: jest.fn().mockImplementation(({ where }) => where.id === 1 ? dp1 : dp2) } } as unknown as Prisma.TransactionClient;
  return { db, employee, grants, findUnique };
}

it.each(['A04', 'A05'])('moves %s with personnel, revokes immediately and ignores stale account grants', async code => {
  const { db, employee, grants, findUnique } = setup(code);
  const user = actor(code);
  expect(await scopedManagementUnitIds(db, user)).toEqual([1]);
  const active = { status: 'ACTIVE', level: 'TEAM' };
  expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: user.employeeRecordId },
    select: expect.objectContaining(code === 'A04'
      ? { responsibleUnits: expect.objectContaining({ where: active }) }
      : { responsibilityHistory: expect.objectContaining({ where: {
        kind: 'PLANNER', endedAt: null, startedAt: { lte: expect.any(Date) }, managementUnit: active,
      } }) }),
  }));
  if (code === 'A04') employee.responsibleUnits = [dp2];
  else employee.responsibilityHistory = [{ managementUnit: dp2 }];
  expect(await scopedManagementUnitIds(db, user)).toEqual([2]);
  await expect(assertManagementUnitAccess(db, user, 1)).rejects.toThrow(ForbiddenException);
  await expect(assertManagementUnitAccess(db, user, 2)).resolves.toEqual(dp2);
  employee.responsibilityHistory = [];
  employee.responsibleUnits = [];
  expect(await scopedManagementUnitIds(db, user)).toEqual([]);
  await expect(assertManagementUnitAccess(db, user, 2)).rejects.toThrow(ForbiddenException);
  expect(grants).not.toHaveBeenCalled();
});

it.each(['A04', 'A05'])('denies %s missing, inactive, mismatched or cross-complex employees', async code => {
  const { db, employee, grants } = setup(code);
  const user = actor(code);
  expect(await scopedManagementUnitIds(db, { ...user, employeeRecordId: null })).toEqual([]);
  employee.complex = 'OTHER';
  expect(await scopedManagementUnitIds(db, user)).toEqual([]);
  employee.complex = 'KM';
  employee.softwareRole = 'A03';
  expect(await scopedManagementUnitIds(db, user)).toEqual([]);
  employee.softwareRole = code;
  employee.status = 'Đã nghỉ việc';
  expect(await scopedManagementUnitIds(db, user)).toEqual([]);
  expect(grants).not.toHaveBeenCalled();
});

it('preserves non-personnel scope', async () => {
  const { db, findUnique } = setup('A03');
  expect(await scopedManagementUnitIds(db, actor('A03'))).toEqual([1]);
  expect(findUnique).not.toHaveBeenCalled();
});
