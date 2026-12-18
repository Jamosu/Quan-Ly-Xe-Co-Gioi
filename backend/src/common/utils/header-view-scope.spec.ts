import { headerScopeWhere, headerViewScope, installHeaderScope } from './header-view-scope';
import { Prisma } from '@prisma/client';

const database = () => ({
  driverManagementUnit: { findMany: jest.fn().mockResolvedValue([
    { id: 1, parentId: null, complexCode: 'KOUN_MOM', code: 'XN-KM-AD', name: 'Andong Meas' },
    { id: 2, parentId: 1, complexCode: 'KOUN_MOM', code: 'CGTC-AD', name: 'Đội AD' },
    { id: 3, parentId: null, complexCode: 'KOUN_MOM', code: 'XN-KM-DP', name: 'Đầu mối DP' },
    { id: 4, parentId: 3, complexCode: 'KOUN_MOM', code: 'CGTC-DP', name: 'Đội DP có xe ở AD' },
  ]) },
  catalogItem: { findMany: jest.fn().mockResolvedValue([
    { id: 'KM', code: 'KOUN_MOM', type: 'COMPLEX' },
    { id: 'AD', code: 'AD', name: 'Andong Meas', type: 'REGION', parentCode: 'KOUN_MOM' },
    { id: 'DP', code: 'DP', name: 'Daun Penh', type: 'REGION', parentCode: 'KOUN_MOM' },
  ]) },
  vehicle: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 4 }]) },
});

it('uses the same area and descendants for units, reports and assets without including a neighbouring area', async () => {
  const db = database(), scope = { complexCode: 'KOUN_MOM', regionCode: 'AD' };
  expect(await headerScopeWhere(db as never, 'DriverManagementUnit', scope)).toEqual({ complexCode: 'KOUN_MOM', id: { in: [1, 2] } });
  expect(await headerScopeWhere(db as never, 'FleetDailyReport', scope)).toEqual({ managementUnit: { complexCode: 'KOUN_MOM', id: { in: [1, 2] } } });
  expect(await headerScopeWhere(db as never, 'Vehicle', scope)).toEqual({ complexCode: 'KOUN_MOM', regionCode: 'AD' });
  const managementUnit = { complexCode: 'KOUN_MOM', id: { in: [1, 2] } };
  expect(await headerScopeWhere(db as never, 'AlertEvent', scope)).toEqual({
    OR: [{ managementUnit }, { managementUnitId: null, OR: [{ vehicle: { managementUnit } }, { implement: { managementUnit } }] }],
  });
  expect(db.catalogItem.findMany).toHaveBeenCalledTimes(1);
});

it('intersects existing where clauses before count and pagination, and never filters writes or changes access grants', async () => {
  let middleware: Prisma.Middleware;
  const db = { ...database(), $use: jest.fn(fn => { middleware = fn; }) };
  installHeaderScope(db as never);
  const next = jest.fn().mockResolvedValue([]);
  for (const action of ['findMany', 'count', 'aggregate', 'groupBy']) {
    await headerViewScope.run({ complexCode: 'SNOUL' }, () => middleware!({ model: 'Vehicle', action, args: { where: { managementUnitId: { in: [7] } }, skip: 30, take: 30 }, dataPath: [], runInTransaction: false } as never, next));
    expect(next.mock.calls[next.mock.calls.length - 1][0].args).toEqual({ where: { AND: [{ managementUnitId: { in: [7] } }, { complexCode: 'SNOUL' }] }, skip: 30, take: 30 });
  }
  const write = { model: 'Vehicle', action: 'updateMany', args: { where: { id: 7 } } };
  await headerViewScope.run({ complexCode: 'SNOUL' }, () => middleware!(write as never, next));
  expect(next).toHaveBeenLastCalledWith(write);
  expect(await headerScopeWhere(db as never, 'DriverManagementAccessScope', { complexCode: 'SNOUL' })).toBeUndefined();
});

it('isolates simultaneous requests and treats no selection as an unchanged query', async () => {
  const db = database();
  const results = await Promise.all(['KOUN_MOM', 'SNOUL'].map(complexCode => headerViewScope.run({ complexCode }, async () => {
    await Promise.resolve();
    return headerScopeWhere(db as never, 'Vehicle', headerViewScope.getStore()!);
  })));
  expect(results).toEqual([{ complexCode: 'KOUN_MOM' }, { complexCode: 'SNOUL' }]);
  expect(headerViewScope.getStore()).toBeUndefined();
  expect(await headerScopeWhere(db as never, 'Vehicle', {})).toBeUndefined();
});

it('intersects enterprise, unit subtree and area; unknown or incompatible selections return no units', async () => {
  const db = database();
  expect(await headerScopeWhere(db as never, 'Vehicle', { unitId: 1 })).toEqual({ managementUnitId: { in: [1, 2] } });
  expect(await headerScopeWhere(db as never, 'AgriculturalImplement', { unitId: 2 })).toEqual({ managementUnitId: { in: [2] } });
  expect(await headerScopeWhere(db as never, 'FleetDailyReport', { regionCode: 'AD', unitId: 4 })).toEqual({ managementUnit: { id: { in: [] } } });
  expect(await headerScopeWhere(db as never, 'DriverManagementUnit', { unitId: 999 })).toEqual({ id: { in: [] } });
  expect(await headerScopeWhere(db as never, 'DriverManagementUnit', { regionCode: 'AD', unitId: 3 })).toEqual({ id: { in: [] } });
});

it('keeps the regional label of selected units available without including neighbouring regions', async () => {
  const db = database();
  const where = await headerScopeWhere(db as never, 'CatalogItem', { unitId: 2 });
  expect(JSON.stringify(where)).toContain('AD');
  expect(JSON.stringify(where)).not.toContain('DP');
});

it('resolves the mechanical unit to its enterprise and keeps only that land branch', async () => {
  const db = database();
  db.driverManagementUnit.findMany.mockResolvedValue([
    { id: 10, parentId: null, complexCode: 'KOUN_MOM', code: 'CG-KM-XN-CHUOI-DP1', name: 'XN Chuối DP1' },
    { id: 11, parentId: 10, complexCode: 'KOUN_MOM', code: 'CG-DP1', name: 'Đội cơ giới DP1' },
    { id: 20, parentId: null, complexCode: 'KOUN_MOM', code: 'CG-KM-XN-CHUOI-DP2', name: 'XN Chuối DP2' },
  ]);
  db.catalogItem.findMany.mockResolvedValue([
    { id: 'KM', code: 'KOUN_MOM', type: 'COMPLEX' },
    ...[1, 2].flatMap(index => {
      const enterprise = `BE0${index}`;
      const farm = `${enterprise}.F1`;
      const plot = `${farm}.P1`;
      return [
        { id: enterprise, code: enterprise, type: 'ENTERPRISE', name: `Xí nghiệp Chuối DP${index}`, parentCode: 'KOUN_MOM' },
        { id: farm, code: farm, type: 'FARM', metadataJson: { organizationParentId: enterprise } },
        { id: plot, code: plot, type: 'PLOT', metadataJson: { organizationParentId: farm, organizationMergedIds: [`old-${plot}`] } },
        { id: `${plot}.1`, code: `${plot}.1`, type: 'LAND_PARCEL', metadataJson: { organizationParentId: `old-${plot}` } },
      ];
    }),
  ]);
  for (const unitId of [10, 11]) {
    const where = JSON.stringify(await headerScopeWhere(db as never, 'CatalogItem', { complexCode: 'KOUN_MOM', unitId }));
    for (const id of ['KM', 'BE01', 'BE01.F1', 'BE01.F1.P1', 'BE01.F1.P1.1']) expect(where).toContain(`"${id}"`);
    expect(where).not.toContain('BE02');
  }
});
