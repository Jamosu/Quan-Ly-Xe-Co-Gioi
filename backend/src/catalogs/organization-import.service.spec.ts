import { CatalogItem } from '@prisma/client';
import { OrganizationImportService, planOrganizationImport } from './organization-import.service';
import { OrganizationImportDto, OrganizationRowDto } from './dto/organization-import.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
const item = (id: string, type: string, code: string, parentCode?: string, extra = {}) => ({ id, type, code, name: code, parentCode, status: 'HOAT_DONG', metadataJson: {}, ...extra }) as CatalogItem;
const row = (type = 'FARM', code = 'NT', parentCode = 'XN', extra = {}) => ({ type, code, name: code, parentCode, source: 'test.xlsx / FARM', sourceRow: 2, ...extra }) as OrganizationRowDto;
const root = [item('klh', 'COMPLEX', 'KM'), item('xn', 'ENTERPRISE', 'XN', 'KM')];
const plan = (rows: OrganizationRowDto[], existing = root, mappings = []) => planOrganizationImport({ rows, mappings }, existing);

it('orders parents before children even when files are selected backwards', () => {
  const result = plan([row('LAND_PARCEL', 'T', 'L'), row('PLOT', 'L', 'NT'), row()]);
  expect(result.summary).toMatchObject({ create: 3, errors: 0 });
  expect(result.results.map(r => r.type)).toEqual(['FARM', 'PLOT', 'LAND_PARCEL']);
  expect(result.results[1].data.metadataJson).toMatchObject({ organizationParentId: result.results[0].data.id });
});
it.each(['FARM', 'PLOT', 'LAND_PARCEL'])('rejects absent/wrong %s parent', type => {
  expect(plan([row(type, 'NEW', 'KM')]).summary.errors).toBe(1);
});
it('blocks duplicate source and database codes; uses explicit ID mapping without renaming history', () => {
  expect(plan([row(), row()]).summary.errors).toBe(1);
  const existing = root.concat(item('second-xn', 'ENTERPRISE', 'XN', 'KM'));
  expect(plan([row()], existing).summary.errors).toBe(1);
  const result = plan([row('FARM', 'NT', 'BE01')], existing, [{ type: 'ENTERPRISE', sourceCode: 'BE01', targetId: 'xn' }]);
  expect(result.summary.errors).toBe(0);
  expect(result.results[0].data).toMatchObject({ parentCode: 'XN', metadataJson: { organizationParentId: 'xn' } });
});
it('rejects empty names, inactive parents and conflicting ancestry hints', () => {
  expect(plan([row('FARM', 'NT', 'XN', { name: '' })]).summary.errors).toBe(1);
  expect(plan([row()], root.map(r => r.type === 'ENTERPRISE' ? { ...r, status: 'TAM_DUNG' } : r)).summary.errors).toBe(1);
  expect(plan([row(), row('PLOT', 'L', 'NT', { enterpriseCode: 'OTHER' })]).summary.errors).toBe(1);
});
it('resolves persisted source aliases without requesting the same mapping again', () => {
  const aliased = root.map(item => item.type === 'ENTERPRISE' ? { ...item, metadataJson: { organizationSourceCodes: ['BE01'] } } : item);
  expect(plan([row('FARM', 'NT', 'BE01')], aliased).summary.errors).toBe(0);
  expect(plan([row('FARM', 'NT', 'BE01')], aliased).results[0].data.parentCode).toBe('XN');
});
it('accepts old exported IDs and saved mappings after an enterprise merge', () => {
  const merged = root.map(r => r.type === 'ENTERPRISE' ? { ...r, metadataJson: { organizationMergedIds: ['old-xn'] } } : r);
  expect(plan([row('ENTERPRISE', 'XN', 'KM', { targetId: 'old-xn' })], merged).summary.errors).toBe(0);
  expect(plan([row('FARM', 'N', 'XN', { parentId: 'old-xn' })], merged).summary.errors).toBe(0);
  expect(plan([row('FARM', 'N', 'SOURCE')], merged, [{ type: 'ENTERPRISE', sourceCode: 'SOURCE', targetId: 'old-xn' }]).summary.errors).toBe(0);
});
it('preserves old values and metadata on blanks, keeps zero, and is idempotent', () => {
  const before = item('nt', 'FARM', 'NT', 'XN', { address: 'Saved', areaHa: 20, metadataJson: { other: 'kept', plannedAreaHa: 30 } });
  const input = row('FARM', 'NT', 'XN', { address: '', cultivatedAreaHa: 0 });
  const first = plan([input], root.concat(before));
  expect(first.results[0].data).toMatchObject({ id: 'nt', metadataJson: { other: 'kept', plannedAreaHa: 30, cultivatedAreaHa: 0 } });
  expect(first.results[0].data).not.toHaveProperty('address');
  const saved = { ...before, ...first.results[0].data } as CatalogItem;
  expect(plan([input], root.concat(saved)).summary).toMatchObject({ unchanged: 1, create: 0, errors: 0 });
});
it('accepts exported IDs to disambiguate records but rejects mismatched IDs', () => {
  const duplicates = root.concat(item('second', 'ENTERPRISE', 'XN', 'KM'));
  expect(plan([row('ENTERPRISE', 'XN', 'KM', { targetId: 'xn' })], duplicates).summary.errors).toBe(0);
  expect(plan([row('ENTERPRISE', 'XN', 'KM', { targetId: 'klh' })], duplicates).summary.errors).toBe(1);
  const exported = [row('ENTERPRISE', 'XN', 'KM', { targetId: 'xn' }), row('ENTERPRISE', 'XN', 'KM', { targetId: 'second' })];
  expect(plan(exported, duplicates).summary.errors).toBe(0);
  expect(plan([...exported, row()], duplicates).summary.errors).toBe(1);
  expect(plan([...exported, row('FARM', 'N', 'XN', { parentId: 'xn' })], duplicates).summary.errors).toBe(0);
});
it('validates nested DTO fields, limits and both areas at the API boundary', async () => {
  for (const data of [{ rows: [], mappings: [] }, { rows: [row('INVALID')], mappings: [] }, { rows: [row('FARM', 'N', 'XN', { plannedAreaHa: -1 })], mappings: [] }]) {
    expect((await validate(plainToInstance(OrganizationImportDto, data))).length).toBeGreaterThan(0);
  }
});
it('revalidates hash inside the transaction and audits a successful apply with the authenticated actor', async () => {
  const tx = { catalogItem: { findMany: jest.fn().mockResolvedValue(root), create: jest.fn() }, operationalAuditLog: { create: jest.fn() } };
  const db = { ...tx, $transaction: jest.fn(callback => callback(tx)) };
  const service = new OrganizationImportService(db as any), input = { rows: [row()], mappings: [] };
  const preview = await service.preview(input);
  await expect(service.apply({ ...input, previewHash: 'stale' }, { id: 5, username: 'real' })).rejects.toThrow('thay đổi');
  expect(tx.catalogItem.create).not.toHaveBeenCalled();
  await service.apply({ ...input, previewHash: preview.previewHash }, { id: 5, username: 'real' });
  expect(tx.catalogItem.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ createdUser: 'real' }) }));
  expect(tx.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 5, action: 'ORGANIZATION_IMPORT' }) }));
});
it('does not apply when preview has errors and does not report success if a write fails', async () => {
  const tx = { catalogItem: { findMany: jest.fn().mockResolvedValue(root), create: jest.fn().mockRejectedValue(new Error('database failure')) }, operationalAuditLog: { create: jest.fn() } };
  const service = new OrganizationImportService({ ...tx, $transaction: callback => callback(tx) } as any);
  const bad = { rows: [row('PLOT', 'L', 'missing')], mappings: [] };
  await expect(service.apply({ ...bad, previewHash: (await service.preview(bad)).previewHash }, { id: 1, username: 'a' })).rejects.toThrow('Còn lỗi');
  expect(tx.catalogItem.create).not.toHaveBeenCalled();
  const good = { rows: [row()], mappings: [] };
  await expect(service.apply({ ...good, previewHash: (await service.preview(good)).previewHash }, { id: 1, username: 'a' })).rejects.toThrow('database failure');
});
