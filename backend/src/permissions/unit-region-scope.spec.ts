import { ForbiddenException } from '@nestjs/common';
import { PermissionGroupsService } from './permission-groups.service';

function fixture() {
  const complexCode = 'KOUN_MOM';
  const unit = { complexCode, status: 'ACTIVE', level: 'TEAM', parentId: 64 };
  const source = { ...unit, id: 124, code: 'CG-KM-CGLD-DP', name: 'CGLĐ DP',
    responsibleEmployee: { id: 1, status: 'Đang làm việc' } };
  const units = [source, { ...unit, id: 64, level: 'OWNER', code: 'XN-KM-DP', name: 'DP', parentId: null },
    ...[1, 2, 3, 4].map(i => ({ ...unit, id: 137 + i, code: 'CG-KM-XN-CHUOI-DP' + i, name: 'XN ' + i }))];
  const enterprises = [1, 2, 3, 4].map(i => ({ id: 'e' + i, code: 'BE0' + i, name: 'Xí nghiệp Chuối DP' + i,
    parentCode: complexCode, status: 'HOAT_DONG', metadataJson: { organizationSourceCodes: ['XN_CHUOI_DP' + i] } }));
  const regions = ['DP', 'LP'].map(code => ({ id: code, code, name: code }));
  const scopes = [124, 138].map(managementUnitId => ({ complexCode, managementUnitId, isManagerProjection: false, canManageCatalog: false, canAssignDrivers: false }));
  const db = {
    driverManagementUnit: { findUnique: () => source, findMany: () => units },
    catalogItem: { findMany: ({ where }: any) => where.type === 'ENTERPRISE' ? enterprises : regions },
    vehicle: { groupBy: () => [] },
    user: { findMany: () => [{ id: 1, role: 'FARM_MANAGER', unit: complexCode, driverManagementScopes: scopes }] },
    driverManagementAccessScope: { findMany: () => scopes, deleteMany: jest.fn(), createMany: jest.fn() },
    operationalAuditLog: { create: jest.fn() },
    $transaction: (run: Function) => run(db),
  };
  return { service: new PermissionGroupsService(db as any), db, enterprises, units };
}

it('lists DP enterprises for CGLĐ DP and edits only their grants', async () => {
  const { service, db } = fixture();
  const scope = await service.unitRegionScope(124);
  expect(scope.units.map(row => [row.regionId, row.code])).toEqual(['BE01', 'BE02', 'BE03', 'BE04'].map(code => ['DP', code]));
  expect(scope.selectedIds).toEqual([138]);
  const dto = { accountId: 1, expectedUnitIds: [138], managementUnitIds: [124] };
  await expect(service.updateUnitRegionScope(124, dto, 2)).rejects.toThrow(ForbiddenException);
  await service.updateUnitRegionScope(124, { ...dto, managementUnitIds: [139] }, 2);
  expect(db.driverManagementAccessScope.deleteMany.mock.calls[0][0].where.managementUnitId.in).toEqual([138]);
  expect(db.driverManagementAccessScope.createMany.mock.calls[0][0].data[0].managementUnitId).toBe(139);
});

it('honors reassignment and clearing, excluding inactive and ambiguous matches', async () => {
  const { service, enterprises, units } = fixture();
  Object.assign(enterprises[0].metadataJson, { mechanicalWorkRegionId: 'LP' });
  Object.assign(enterprises[1].metadataJson, { mechanicalWorkRegionId: null });
  enterprises[2].status = 'TAM_DUNG';
  units.push({ ...units[5], id: 200 });
  expect((await service.unitRegionScope(124)).units.map(row => row.regionId)).toEqual(['LP', null]);
});

it('keeps company entries without a management link visible in their catalog region', async () => {
  const { service, enterprises } = fixture();
  enterprises.push({ ...enterprises[0], id: 'cat', name: 'Cây ăn trái', code: 'CAT_DP',
    ...{ description: 'DP' }, metadataJson: { organizationSourceCodes: [] } });
  const scope = await service.unitRegionScope(124);
  expect(scope.units).toHaveLength(4);
  expect(scope).toMatchObject({ unlinked: [{ id: 'cat', regionId: 'DP', locked: true }] });
});
