import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { assertOwnLandWrite, assertWorkLocationUnit, canUseWorkLocation, locationKey, resolveWorkLocation, unitLocationChoices } from './work-locations';
import { WORKSITES } from '../permissions/permission-catalog';

const admin = { id: 1, role: 'SUPER_ADMIN', unit: 'KM' } as const;
const item = (id: string, type: string, name: string, parentId?: string) => ({ id, type, name, code: id, status: 'HOAT_DONG', parentCode: parentId, metadataJson: parentId ? { organizationParentId: parentId } : {} });
const rows = [item('KM', 'COMPLEX', 'KM'), item('XN1', 'ENTERPRISE', 'XN1', 'KM'), item('XN2', 'ENTERPRISE', 'XN2', 'KM'), item('F1', 'FARM', 'Trang trại 1', 'XN1'), item('F2', 'FARM', 'Trang trại 2', 'XN1'), item('F3', 'FARM', 'Trang trại khác', 'XN2'), item('P1', 'PLOT', 'Lô 1', 'F1'), item('P2', 'PLOT', 'Lô 1', 'F2'), item('P3', 'PLOT', 'Lô 1', 'F3')];
function database() {
  return { driverManagementUnit: { findUnique: jest.fn(async () => ({ id: 10, code: 'XN1', name: 'XN1', complexCode: 'KM', enterpriseCatalogId: 'XN1', status: 'ACTIVE' })), findUniqueOrThrow: jest.fn(async () => ({ id: 10, code: 'XN1', name: 'XN1', complexCode: 'KM', enterpriseCatalogId: 'XN1' })), findMany: jest.fn(async () => [{ id: 10, code: 'XN1', name: 'XN1', complexCode: 'KM', enterpriseCatalogId: 'XN1' }]) },
    catalogItem: { findMany: jest.fn(async () => rows) }, operationalLocation: { findMany: jest.fn(async () => [{ id: 4, code: 'VT4', name: 'Bãi thi công', active: true }]) }, workLocationProposal: { findUnique: jest.fn(async () => null), findMany: jest.fn(async () => []), create: jest.fn() } };
}
it('normalizes whitespace/case and keeps Vietnamese accents significant', () => {
  expect(locationKey('  LÔ  1 ')).toBe(locationKey('Lô 1'));
  expect(locationKey('Lô')).not.toBe(locationKey('Lo'));
});
it('uses all worksite units for leadership, limits other staff, and respects explicit permission changes', async () => {
  const db = database();
  Object.assign(db, { driverManagementAccessScope: { findMany: async () => [] } });
  const actor = { id: 2, role: 'FARM_MANAGER', application: 'FLEET', unit: 'KM', permissionGroupId: 2 } as const;
  const leader = { ...actor, permissionGroup: { code: 'A02', isActive: true, permissions: {} } };
  const head = { ...actor, permissionGroup: { code: 'A04', isActive: true, permissions: {} } };
  const scoped = { ...actor, permissionGroup: { code: 'A05', isActive: true, permissions: { workLocationProposals: ['view', 'create'] } } };
  await expect(assertWorkLocationUnit(db as never, leader, 10)).resolves.toMatchObject({ id: 10 });
  await expect(assertWorkLocationUnit(db as never, scoped, 10)).rejects.toBeInstanceOf(ForbiddenException);
  expect(canUseWorkLocation(leader, WORKSITES, 'create')).toBe(true);
  expect(canUseWorkLocation(scoped, WORKSITES, 'create')).toBe(true);
  expect(canUseWorkLocation(head, WORKSITES, 'create')).toBe(true);
  expect(canUseWorkLocation(head, WORKSITES, 'edit')).toBe(false);
  expect(canUseWorkLocation({ ...head, permissionGroup: { ...head.permissionGroup, permissions: { [WORKSITES]: ['view'] } } }, WORKSITES, 'create')).toBe(false);
  await expect(assertWorkLocationUnit(db as never, head, 10)).rejects.toBeInstanceOf(ForbiddenException);
  expect(canUseWorkLocation({ ...leader, permissionGroup: { ...leader.permissionGroup, permissions: { [WORKSITES]: ['view'] } } }, WORKSITES, 'create')).toBe(false);
});
it('keeps same-named lots separate by farm and excludes another enterprise', async () => {
  const choices = await unitLocationChoices(database() as never, 10);
  expect(choices.map(row => row.id).sort()).toEqual(['P1', 'P2', 'SITE:4']);
  expect(choices.find(row => row.id === 'P1')?.farmName).toBe('Trang trại 1');
});
it('requires explicit farm choice for a repeated lot label but accepts the chosen reference', async () => {
  const db = database() as never;
  await expect(resolveWorkLocation(db, admin, { managementUnitId: 10, workLocation: 'Lô 1' }, 'test')).rejects.toBeInstanceOf(BadRequestException);
  await expect(resolveWorkLocation(db, admin, { managementUnitId: 10, workLocation: 'Lô 1', workLocationId: 'P2' }, 'test')).resolves.toBe('P2');
});
it('rejects a supplied reference from another enterprise and unknown text without consent', async () => {
  const db = database() as never;
  await expect(resolveWorkLocation(db, admin, { managementUnitId: 10, workLocation: 'Lô 1', workLocationId: 'P3' }, 'test')).rejects.toThrow('không thuộc');
  await expect(resolveWorkLocation(db, admin, { managementUnitId: 10, workLocation: 'Vị trí chưa có' }, 'test')).rejects.toThrow('Đề xuất');
});
it('preview with consent never creates a proposal', async () => {
  const db = database();
  await expect(resolveWorkLocation(db as never, admin, { managementUnitId: 10, workLocation: 'Vị trí chưa có', proposeWorkLocation: true }, 'test', true)).resolves.toBeNull();
  expect(db.workLocationProposal.create).not.toHaveBeenCalled();
});
it('retains the stored location snapshot while continuing an existing referenced work item', async () => {
  await expect(resolveWorkLocation(database() as never, admin, { managementUnitId: 10, workLocation: 'Tên lịch sử' }, 'test', false, { workLocation: 'Tên lịch sử', workLocationId: 'PROPOSAL:12' })).resolves.toBe('PROPOSAL:12');
});
it('checks old and new enterprise when editing own land', async () => {
  const db = database();
  const actor = { ...admin, role: 'FARM_MANAGER', employeeRecordId: 5, permissionGroupId: 1, permissionGroup: { code: 'A05', isActive: true, permissions: { ownLandCatalogs: ['view', 'create', 'edit'] } } };
  Object.assign(db, { employeeRecord: { findUnique: async () => ({ status: 'Đang làm việc', softwareRole: 'A05', complex: 'KM',
    responsibilityHistory: [{ managementUnit: { id: 10, complexCode: 'KM' } }] }) } });
  await expect(assertOwnLandWrite(db as never, actor as never, rows.find(row => row.id === 'P1') as never, { parentCode: 'F3', metadataJson: { organizationParentId: 'F3' } })).rejects.toBeInstanceOf(ForbiddenException);
  await expect(assertOwnLandWrite(db as never, actor as never, rows.find(row => row.id === 'P3') as never, { parentCode: 'F1', metadataJson: { organizationParentId: 'F1' } })).rejects.toBeInstanceOf(ForbiddenException);
});

it('resolves the human-readable farm/lot/parcel choice and retains old code-prefixed Excel choices', async () => {
  const db = database();
  db.catalogItem.findMany.mockResolvedValue([...rows, item('T1', 'LAND_PARCEL', 'Thửa 4', 'P1')]);
  for (const [workLocation, id] of [['Lô 01 · Trang trại 2', 'P2'], ['Lô 01 Thửa 04 · Trang trại 1', 'T1'], ['P2 · Lô 01 · Trang trại 2', 'P2']]) {
    await expect(resolveWorkLocation(db as never, admin, { managementUnitId: 10, workLocation }, 'Excel')).resolves.toBe(id);
  }
  await expect(resolveWorkLocation(db as never, admin, { managementUnitId: 10, workLocation: 'Lô 01 · Trang trại khác' }, 'Excel')).rejects.toThrow('Đề xuất');
});

it('accepts the compact lot/parcel/farm snapshot and rejects the same parcel in a wrong farm', async () => {
  const db = database();
  db.catalogItem.findMany.mockResolvedValue([...rows.filter(row => row.id !== 'F1'), item('F1', 'FARM', 'Nông trường DP1.3', 'XN1'), item('T1', 'LAND_PARCEL', 'Thửa 4', 'P1')]);
  await expect(resolveWorkLocation(db as never, admin, { managementUnitId: 10, workLocation: 'Lô 01 Thửa 04 DP1.3' }, 'UI')).resolves.toBe('T1');
  await expect(resolveWorkLocation(db as never, admin, { managementUnitId: 10, workLocation: 'Lô 01 Thửa 04 DP1.4', workLocationId: 'T1' }, 'UI')).rejects.toThrow('không thuộc');
});
