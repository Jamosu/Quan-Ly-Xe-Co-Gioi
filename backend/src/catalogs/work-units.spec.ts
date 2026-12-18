import { Role, Unit } from '@prisma/client';
import { CatalogsService } from './catalogs.service';
import { canonicalWorkUnit } from '../common/utils/work-unit';

const actor = { id: 1, username: 'editor', role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
const at = new Date('2026-12-10');
const job = (id: string, unit: string) => ({ id, updatedAt: at, metadataJson: { usage: 'WORK', targetUnit: unit, nameKm: 'ភ្ជួរដី', sourceRow: 5 } });
const catalogItem = { findMany: jest.fn(), updateMany: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() };
const db = { catalogItem, $transaction: jest.fn() };
const service = new CatalogsService(db as never);
beforeEach(() => {
  jest.resetAllMocks();
  db.$transaction.mockImplementation(callback => callback({ catalogItem }));
  catalogItem.findMany.mockImplementation(async ({ where }) => where.type === 'WORK_UNIT' ? [] : [job('a', 'Ha'), job('b', 'ha'), job('c', 'km')]);
  catalogItem.create.mockImplementation(async ({ data }) => data);
  catalogItem.updateMany.mockResolvedValue({ count: 1 });
});
it.each([['ha', 'Ha'], ['ống', 'Ống'], ['km', 'Km'], ['trụ', 'Trụ'], [' HA ', 'Ha'], ['tấn', 'Tấn'], ['cây', 'Cây'], ['m3', 'M3'], ['Tấm', 'Tấm'], ['mW', 'MW']])('capitalizes the first letter and merges confirmed aliases: %s', (input, expected) => {
  expect(canonicalWorkUnit(input.normalize('NFD'))).toBe(expected);
});
it('renames all aliases together, preserving job identities and other metadata', async () => {
  expect(await service.changeWorkUnit('Ha', ' Km ', actor)).toEqual({ unit: 'Km', updatedCount: 2 });
  expect(catalogItem.updateMany.mock.calls.map(([args]) => args.where)).toEqual([{ id: 'a', updatedAt: at }, { id: 'b', updatedAt: at }]);
  expect(catalogItem.updateMany.mock.calls[0][0].data).toEqual({ metadataJson: { usage: 'WORK', targetUnit: 'Km', nameKm: 'ភ្ជួរដី', sourceRow: 5 }, updatedUser: 'editor' });
  expect(catalogItem.findMany).toHaveBeenCalledWith({ where: { type: 'DISPATCH_JOB_ITEM', metadataJson: { path: '$.usage', equals: 'WORK' } } });
});
it('removes only the unit from all matching jobs without deleting catalog records', async () => {
  expect(await service.changeWorkUnit('ha', null, actor)).toEqual({ unit: null, updatedCount: 2 });
  expect(catalogItem.updateMany.mock.calls[0][0].data.metadataJson).toEqual({ usage: 'WORK', targetUnit: '', nameKm: 'ភ្ជួរដី', sourceRow: 5 });
});
it('creates a capitalized standalone unit without generating any job', async () => {
  const saved = await service.createWorkUnit('  bao  ', actor);
  expect(saved).toMatchObject({ type: 'WORK_UNIT', name: 'Bao', status: 'HOAT_DONG', createdUser: 'editor' });
  expect(catalogItem.create).toHaveBeenCalledTimes(1);
  expect(catalogItem.updateMany).not.toHaveBeenCalled();
  await expect(service.createWorkUnit('HA', actor)).rejects.toThrow('đã tồn tại');
  await expect(service.createWorkUnit(' ', actor)).rejects.toThrow('Nhập tên');
});
it('renames and deletes a unit with no jobs, and merges a saved duplicate target', async () => {
  const saved = { id: 'unit', type: 'WORK_UNIT', name: 'Bao', updatedAt: at };
  catalogItem.findMany.mockImplementation(async ({ where }) => where.type === 'WORK_UNIT' ? [saved] : []);
  expect(await service.changeWorkUnit('Bao', 'Cái', actor)).toEqual({ unit: 'Cái', updatedCount: 0 });
  expect(catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'Cái' }) }));
  expect(await service.changeWorkUnit('Bao', null, actor)).toEqual({ unit: null, updatedCount: 0 });
  expect(catalogItem.delete).toHaveBeenCalledWith({ where: { id: 'unit', updatedAt: at } });
  catalogItem.findMany.mockImplementation(async ({ where }) => where.type === 'WORK_UNIT' ? [saved, { ...saved, id: 'target', name: 'Cái' }] : []);
  await service.changeWorkUnit('Bao', 'Cái', actor);
  expect(catalogItem.delete).toHaveBeenLastCalledWith({ where: { id: 'unit', updatedAt: at } });
});
it('rejects stale selections, empty names and conflicting updates', async () => {
  await expect(service.changeWorkUnit('missing', 'km', actor)).rejects.toThrow('không còn được dùng');
  await expect(service.changeWorkUnit('ha', ' ', actor)).rejects.toThrow('Nhập tên');
  await expect(service.changeWorkUnit(' ', null, actor)).rejects.toThrow('Nhập tên');
  catalogItem.updateMany.mockResolvedValueOnce({ count: 0 });
  await expect(service.changeWorkUnit('ha', 'km', actor)).rejects.toThrow('vừa thay đổi');
});

it('saves a per-job rest window, preserves unrelated metadata and rejects reversed hours', async () => {
  const current = { ...job('a', 'Ha'), type: 'DISPATCH_JOB_ITEM', code: 'CV1', metadataJson: { ...job('a', 'Ha').metadataJson, dailyRestPeriod: { start: '11:00', end: '13:00', enabled: true } } };
  const tx: any = { catalogItem: { findUnique: jest.fn().mockResolvedValue(current), findFirst: jest.fn().mockImplementation(async ({ where }) => where.type === 'DISPATCH_JOB_GROUP' ? { code: 'G', name: 'Nhóm' } : null), update: jest.fn().mockImplementation(async ({ data }) => data) } };
  const dto: any = { type: 'DISPATCH_JOB_ITEM', code: 'CV1', name: 'Công việc', parentCode: 'G', targetUnit: 'Ha', restStartTime: '11:30', restEndTime: '13:00' };
  const saved = await service.saveDispatchCatalog(dto, actor, 'a', tx);
  expect(saved.metadataJson).toMatchObject({ sourceRow: 5, dailyRestPeriod: { start: '11:30', end: '13:00', enabled: true } });
  expect((await service.saveDispatchCatalog({ ...dto, restStartTime: undefined, restEndTime: undefined }, actor, 'a', tx)).metadataJson).toMatchObject({ dailyRestPeriod: { start: '11:00', end: '13:00' } });
  await expect(service.saveDispatchCatalog({ ...dto, restEndTime: '10:00' }, actor, 'a', tx)).rejects.toThrow('Giờ nghỉ mặc định');
});
