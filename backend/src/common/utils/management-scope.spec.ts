import { ForbiddenException } from '@nestjs/common';
import { Role, Unit } from '@prisma/client';
import { assertManagementUnitAccess, descendantManagementUnitIds, resourceManagementUnitIds, scopedManagementUnitIds } from './management-scope';

const actor = { id: 7, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM };
const rows = [
  { id: 12, parentId: null, complexCode: 'KOUN_MOM', status: 'ACTIVE' },
  { id: 21, parentId: 12, complexCode: 'KOUN_MOM', status: 'ACTIVE' },
  { id: 22, parentId: 21, complexCode: 'KOUN_MOM', status: 'ACTIVE' },
  { id: 23, parentId: null, complexCode: 'KOUN_MOM', status: 'ACTIVE' },
  { id: 24, parentId: 12, complexCode: 'SNOUL', status: 'ACTIVE' },
];
function db(projected = false, active = false) {
  return {
    driverManagementUnit: { findUnique: jest.fn().mockImplementation(({ where }) => Promise.resolve(rows.find(row => row.id === where.id))), findMany: jest.fn().mockResolvedValue(rows) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 12, complexCode: 'KOUN_MOM', isManagerProjection: projected }]) },
    managementUnitManagerAssignment: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue(active ? [{ managementUnitId: 12 }] : []) },
  } as any;
}
describe('management-unit scope through all descendant levels', () => {
  it('covers grandchildren once, does not cross complexes and tolerates cycles', () => {
    expect(descendantManagementUnitIds(rows, [12, 21])).toEqual([12, 21, 22]);
    expect(descendantManagementUnitIds([{ ...rows[0], parentId: 21 }, rows[1]], [12])).toEqual([12, 21]);
    expect(descendantManagementUnitIds(rows, [999])).toEqual([]);
  });
  it('loads only active resources and includes every descendant', async () => {
    const prisma = db();
    expect(await resourceManagementUnitIds(prisma, 12)).toEqual([12, 21, 22]);
    expect(prisma.driverManagementUnit.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'ACTIVE' } }));
  });
  it('retains explicit grants independently of personnel and denies siblings, ancestors and other complexes', async () => {
    const prisma = db();
    expect(await scopedManagementUnitIds(prisma, actor)).toEqual([12, 21, 22]);
    expect((await assertManagementUnitAccess(prisma, actor, 22)).id).toBe(22);
    for (const id of [23, 24]) await expect(assertManagementUnitAccess(prisma, actor, id)).rejects.toThrow(ForbiddenException);
    prisma.driverManagementAccessScope.findMany.mockResolvedValue([{ managementUnitId: 21, complexCode: 'KOUN_MOM', isManagerProjection: false }]);
    expect(await scopedManagementUnitIds(prisma, actor)).toEqual([21, 22]);
    await expect(assertManagementUnitAccess(prisma, actor, 12)).rejects.toThrow(ForbiddenException);
  });
  it('activates the entire branch only during an effective projected manager assignment', async () => {
    const prisma = db(true);
    expect(await scopedManagementUnitIds(prisma, actor)).toEqual([]);
    await expect(assertManagementUnitAccess(prisma, actor, 22)).rejects.toThrow(ForbiddenException);
    prisma.managementUnitManagerAssignment.findMany.mockResolvedValue([{ managementUnitId: 12 }]);
    expect(await scopedManagementUnitIds(prisma, actor)).toEqual([12, 21, 22]);
    expect((await assertManagementUnitAccess(prisma, actor, 22)).id).toBe(22);
    prisma.managementUnitManagerAssignment.findMany.mockResolvedValue([]);
    await expect(assertManagementUnitAccess(prisma, actor, 22)).rejects.toThrow(ForbiddenException);
  });
  it('preserves the A04 restriction on a broad complex grant and validates explicit root complex', async () => {
    const prisma = db();
    prisma.driverManagementAccessScope.findMany.mockResolvedValue([{ complexCode: 'KOUN_MOM', managementUnitId: null }]);
    expect(await scopedManagementUnitIds(prisma, { ...actor, permissionGroup: { code: 'A04' } } as any)).toEqual([]);
    prisma.driverManagementAccessScope.findMany.mockResolvedValue([{ complexCode: 'SNOUL', managementUnitId: 12 }]);
    expect(await scopedManagementUnitIds(prisma, actor)).toEqual([]);
  });
});
