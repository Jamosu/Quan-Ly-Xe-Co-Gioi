import { Role } from '@prisma/client';
import { DriverManagementService } from './driver-management.service';
import { directoryRegions } from '../common/utils/mechanical-directory-region';
import { requestPermission } from '../permissions/permission-catalog';

const actor = { id: 1, role: Role.SUPER_ADMIN } as never;
const region = { id: 'r', code: 'R', name: 'Daun Penh', type: 'REGION', parentCode: 'KM', status: 'HOAT_DONG' };
const source = (id: string, workRegion?: string | null) => ({ id, name: id, type: 'ENTERPRISE', parentCode: 'KM', status: 'HOAT_DONG', metadataJson: workRegion === undefined ? { keep: 'original' } : { keep: 'original', mechanicalWorkRegionId: workRegion } });
function fixture() {
  const sources = [source('xn1'), source('xn2','r'), source('xn3','other')];
  const rows = sources.map(item => ({ id: `enterprise:${item.id}`, enterpriseId: item.id, complexCode: 'KM', workRegionCatalogId: item.metadataJson.mechanicalWorkRegionId, unit: null }));
  const tx = { $queryRaw: jest.fn(), catalogItem: {
    findUniqueOrThrow: jest.fn(async ({ where }) => where.id === 'r' ? region : sources.find(item => item.id === where.id)),
    update: jest.fn().mockResolvedValue({}),
  }, driverManagementUnit: { findUnique: jest.fn().mockResolvedValue(null) }, operationalAuditLog: { create: jest.fn() } };
  const db = { $transaction: jest.fn(work => work(tx)) };
  const service = new DriverManagementService(db as never, { findAll: jest.fn().mockResolvedValue([region, { ...region, id: 'other', code: 'OTHER' }]) } as never);
  jest.spyOn(service, 'unitDirectory').mockResolvedValue(rows as never);
  const expectedAssignments = rows.map(row => ({ enterpriseId: row.enterpriseId, regionCatalogId: row.workRegionCatalogId || null }));
  return { service, tx, db, expectedAssignments, sources };
}
it('assigns multiple enterprise catalog rows without creating a mechanical profile, depot or permission', async () => {
  const f = fixture();
  expect(await f.service.assignRegionEnterprises('r', { enterpriseIds: ['xn1','xn2'], expectedAssignments: f.expectedAssignments }, actor)).toEqual({ changed: 1 });
  expect(f.tx.catalogItem.update).toHaveBeenCalledWith({ where: { id: 'xn1' }, data: { metadataJson: { keep: 'original', mechanicalWorkRegionId: 'r' } } });
  expect(f.tx.catalogItem.update).toHaveBeenCalledTimes(1);
  expect(f.tx.operationalAuditLog.create).toHaveBeenCalledTimes(1);
});
it('unchecks only the selected region and preserves enterprises in other regions', async () => {
  const f = fixture(); await f.service.assignRegionEnterprises('r', { enterpriseIds: [], expectedAssignments: f.expectedAssignments }, actor);
  expect(f.tx.catalogItem.update).toHaveBeenCalledWith({ where: { id: 'xn2' }, data: { metadataJson: { keep: 'original', mechanicalWorkRegionId: null } } });
  expect(f.tx.catalogItem.update).toHaveBeenCalledTimes(1);
});
it('rejects invisible or foreign-complex enterprise IDs before writing', async () => {
  const f = fixture(); await expect(f.service.assignRegionEnterprises('r', { enterpriseIds: ['outside'], expectedAssignments: [] }, actor)).rejects.toThrow('phạm vi');
  expect(f.db.$transaction).not.toHaveBeenCalled();
  await expect(f.service.assignRegionEnterprises('outside', { enterpriseIds: [], expectedAssignments: [] }, actor)).rejects.toThrow('phạm vi');
});
it('rejects a stale region snapshot and repeated expected IDs', async () => {
  const f = fixture();
  await expect(f.service.assignRegionEnterprises('r', { enterpriseIds: [], expectedAssignments: f.expectedAssignments.map(item => ({ ...item, regionCatalogId: null })) }, actor)).rejects.toThrow('vừa thay đổi');
  await expect(f.service.assignRegionEnterprises('r', { enterpriseIds: [], expectedAssignments: [...f.expectedAssignments, f.expectedAssignments[0]] }, actor)).rejects.toThrow('trùng');
});
it('uses explicit workplace grouping including a cleared selection before operational unit scope', () => {
  expect(directoryRegions({ complexCode: 'KM', workRegionCatalogId: null, unit: { regionCatalogId: 'r' } }, [region])).toEqual([]);
  expect(directoryRegions({ complexCode: 'OTHER', workRegionCatalogId: 'r', unit: null }, [region])).toEqual([]);
  expect(requestPermission('/driver-management/unit-directory/regions/r/enterprises','POST')).toEqual({ screens: ['catalogs'], action: 'edit' });
});
