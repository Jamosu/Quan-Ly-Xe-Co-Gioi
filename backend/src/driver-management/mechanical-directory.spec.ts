import { Role } from '@prisma/client';
import { DriverManagementService } from './driver-management.service';
import { CatalogsService } from '../catalogs/catalogs.service';
import { planOrganizationImport } from '../catalogs/organization-import.service';
import { requestMenus, requestPermission } from '../permissions/permission-catalog';
import { organizationCatalogTree } from '../common/utils/organization-catalog-tree';
import { matchesCatalogRegionOwner } from '../common/utils/catalog-region-owner';

const actor: any = { id: 1, role: Role.SUPER_ADMIN };
const enterprise = { id: 'xn', code: 'XN', name: 'Tên nguồn công ty', type: 'ENTERPRISE', parentCode: 'KM', status: 'HOAT_DONG' };
it('uses explicit enterprise and region IDs before legacy names when computing scope', () => {
  const tree = organizationCatalogTree([{ id: 'km', type: 'COMPLEX', code: 'KM', name: 'KM' }, enterprise, { ...enterprise, id: 'other', code: 'OLD', name: 'Tên cơ giới cũ' }] as any);
  const unit = { id: 10, code: 'OLD', name: 'Tên cơ giới cũ', complexCode: 'KM', enterpriseCatalogId: 'xn' };
  const visible = tree.branchIds([unit], [10], []);
  expect(visible.has('xn')).toBe(true); expect(visible.has('other')).toBe(false);
  expect(matchesCatalogRegionOwner({ name: 'Tên cũ', regionCatalogId: 'region' }, { id: 'region', name: 'Tên mới', code: 'NEW' })).toBe(true);
  expect(matchesCatalogRegionOwner({ name: 'Tên cũ', regionCatalogId: 'region' }, { id: 'other', name: 'Tên cũ', code: 'OLD' })).toBe(false);
});
it('projects company enterprises without writing on read and retains unlinked operational IDs', async () => {
  const prisma: any = { driverManagementUnit: { create: jest.fn() } };
  const catalogs: any = { findAll: jest.fn().mockResolvedValue([enterprise]) };
  const service = new DriverManagementService(prisma, catalogs);
  jest.spyOn(service, 'findUnits').mockResolvedValue([{ id: 10, code: 'LEGACY', name: 'Cũ', complexCode: 'KM', status: 'ACTIVE' }] as any);
  const rows = await service.unitDirectory(actor);
  expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ enterpriseId: 'xn', unit: null, configurationStatus: 'UNCONFIGURED' }), expect.objectContaining({ id: 'unit:10', configurationStatus: 'UNLINKED' })]));
  expect(prisma.driverManagementUnit.create).not.toHaveBeenCalled();
});
it('shows a linked enterprise once with its original operational unit', async () => {
  const service = new DriverManagementService({} as any, { findAll: jest.fn().mockResolvedValue([enterprise]) } as any);
  jest.spyOn(service, 'findUnits').mockResolvedValue([{ id: 10, enterpriseCatalogId: 'xn', code: 'OLD', complexCode: 'KM' }] as any);
  const rows = await service.unitDirectory(actor);
  expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ code: 'XN', name: enterprise.name, unit: { id: 10 } });
});
it('shows legacy enterprise data without requiring a saved link to the company record', async () => {
  const dp = { ...enterprise, id: 'BE01', code: 'BE01', name: 'Xí nghiệp Chuối DP1' };
  const lp = { ...enterprise, id: 'XN_CHUOI_LP2', code: 'XN_CHUOI_LP2', name: 'Xí nghiệp Chuối Lumphat 2 (LP2)' };
  const units = [
    { id: 138, code: 'CG-KM-XN-CHUOI-DP1', name: 'XN Chuối DP1', complexCode: 'KM', status: 'ACTIVE', mainDepotId: 7, managementRegion: { code: 'DP' } },
    { id: 143, code: 'CG-KM-XN-CHUOI-LP2', name: 'XN Chuối LP2', complexCode: 'KM', status: 'ACTIVE' },
    { id: 200, code: 'CG-SN-XN-CHUOI-DP1', name: 'XN Chuối DP1', complexCode: 'SN', status: 'ACTIVE' },
  ];
  const service = new DriverManagementService({} as any, { findAll: jest.fn().mockResolvedValue([dp, lp]) } as any);
  const find = jest.spyOn(service, 'findUnits').mockResolvedValue(units as any);
  expect(await service.unitDirectory(actor)).toEqual([
    expect.objectContaining({ id: 'enterprise:BE01', configurationStatus: 'MATCHED', unit: units[0] }),
    expect.objectContaining({ id: 'enterprise:XN_CHUOI_LP2', configurationStatus: 'MATCHED', unit: units[1] }),
    expect.objectContaining({ id: 'unit:200', configurationStatus: 'UNLINKED' }),
  ]);
  find.mockResolvedValue([...units, { ...units[0], id: 139 }] as any);
  expect(await service.unitDirectory(actor)).toContainEqual(expect.objectContaining({ id: 'enterprise:BE01', unit: null }));
});
it('rejects an out-of-scope enterprise and a region from another complex before writing', async () => {
  const catalogs: any = { findAll: jest.fn().mockResolvedValue([]) };
  const service = new DriverManagementService({} as any, catalogs);
  const input = { regionCatalogId: 'r', depotIds: [1] };
  await expect(service.configureEnterprise('xn', input, actor)).rejects.toThrow('trong phạm vi');
  catalogs.findAll.mockImplementation(async type => type === 'ENTERPRISE' ? [enterprise] : [{ id: 'r', parentCode: 'OTHER', status: 'HOAT_DONG' }]);
  await expect(service.configureEnterprise('xn', input, actor)).rejects.toThrow('cùng KLH');
});
it('filters mechanical-only regions from company reads on the server', async () => {
  const rows = [{ id: 'shared', type: 'REGION', metadataJson: {} }, { id: 'private', type: 'REGION', metadataJson: { organizationVisibility: 'MECHANICAL_ONLY' } }];
  const service = new CatalogsService({ catalogItem: { findMany: jest.fn().mockResolvedValue(rows) } } as any);
  expect(await service.findAll('REGION', undefined, undefined, actor, 'COMPANY')).toEqual([rows[0]]);
  expect(await service.findAll('REGION', undefined, undefined, actor, 'MECHANICAL')).toEqual(rows);
});
it('hides explicitly archived samples while retaining HRM records and sample drivers', async () => {
  const employees = [{ id: 1, status: 'LUU_TRU_MAU', fullName: '[MẪU] Trưởng cơ giới' },
    { id: 2, status: 'Đang làm việc', fullName: 'Tài xế mẫu', position: 'Tài xế' },
    { id: 3, status: 'Đang làm việc', fullName: 'Nhân sự thật', hrmLink: { sourceId: 'hrm-3' } }];
  const service = new CatalogsService({ employeeRecord: { findMany: jest.fn().mockResolvedValue(employees) }, catalogItem: { findMany: jest.fn().mockResolvedValue([{ id: 'sample', type: 'REGION', metadataJson: { archivedSample: true } }, { id: 'real', type: 'REGION', metadataJson: {} }]) } } as any);
  expect((await service.findAllEmployees(actor)).map(row => row.id)).toEqual([2, 3]);
  expect((await service.findAll('REGION', undefined, undefined, actor)).map(row => row.id)).toEqual(['real']);
});
it('blocks company imports that target a mechanical-only region', () => {
  const rows: any = [{ type: 'REGION', code: 'P', name: 'Riêng', targetId: 'p', parentCode: 'KM', source: 'test', sourceRow: 2 }];
  const existing: any = [{ id: 'km', type: 'COMPLEX', code: 'KM', name: 'KM', status: 'HOAT_DONG' }, { id: 'p', type: 'REGION', code: 'P', name: 'Riêng', parentCode: 'KM', status: 'HOAT_DONG', metadataJson: { organizationVisibility: 'MECHANICAL_ONLY' } }];
  expect(planOrganizationImport({ rows, mappings: [] }, existing).summary.errors).toBeGreaterThan(0);
});
it('maps setup to existing edit rights and the mechanical menu without granting new actions', () => {
  expect(requestPermission('/driver-management/unit-directory/xn/configure', 'POST')).toEqual({ screens: ['catalogs'], action: 'edit' });
  expect(requestMenus('/driver-management/unit-directory/xn/configure', 'POST')).toEqual(['menuCatalogUnits']);
});
it('keeps an explicitly selected shared region editable when another KLH has a private region with the same code', () => {
  const existing: any = [{ id: 'km', type: 'COMPLEX', code: 'KM', name: 'KM', status: 'HOAT_DONG' },
    { id: 'shared', type: 'REGION', code: 'R', name: 'Chung', parentCode: 'KM', status: 'HOAT_DONG', metadataJson: {} },
    { id: 'private', type: 'REGION', code: 'R', name: 'Riêng', parentCode: 'OTHER', status: 'HOAT_DONG', metadataJson: { organizationVisibility: 'MECHANICAL_ONLY' } }];
  const rows: any = [{ type: 'REGION', code: 'R', targetId: 'shared', name: 'Chung', parentCode: 'KM', source: 'test', sourceRow: 2 }];
  expect(planOrganizationImport({ rows, mappings: [] }, existing).summary.errors).toBe(0);
});
