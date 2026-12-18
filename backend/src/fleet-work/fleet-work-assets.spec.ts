import { Role, Unit } from '@prisma/client';
import { FleetWorkService } from './fleet-work.service';
import { SaveFleetWorkDto } from './fleet-work.dto';
import { parseWorkAssetKey } from './fleet-work-assets';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
beforeEach(() => { jest.useFakeTimers().setSystemTime(new Date('2026-11-14T06:00:00Z')); });
afterEach(() => jest.useRealTimers());
const input: SaveFleetWorkDto = { clientRequestId: '55555555-5555-4555-8555-555555555555', managementUnitId: 10, driverEmployeeId: 5, vehicleId: 31, jobId: 'job', title: 'Công việc thử', workLocation: 'Lô 7.2', startAt: '2026-11-14T07:00:00+07:00', endAt: '2026-11-14T11:00:00+07:00' };
function fixture() {
  const unit = { id: 10, status: 'ACTIVE', code: 'DP1', name: 'XN DP1', complexCode: 'KOUN_MOM', parentId: null };
  const assets = [
    { id: 31, code: 'UI-31', name: 'Máy ủi', assetGroup: 'MAY_CONG_TRINH' },
    { id: 41, code: 'MP-41', name: 'Máy phát điện', assetGroup: 'THIET_BI_PHU_TRO' },
    { id: 51, code: 'KH-51', name: 'Tài sản khác', assetGroup: 'TAI_SAN_KHAC' },
    { id: 61, code: 'NC-61', name: 'Thiết bị kéo', assetGroup: 'THIET_BI_PHU_TRO' },
    { id: 71, code: 'CHUA-XAC-DINH', name: 'Chưa phân nhóm', assetGroup: null },
  ].map(row => ({ ...row, managementUnitId: 10, status: 'CHO_PHAN_CONG', vehicleType: null }));
  let stored: any;
  const db: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    driverManagementUnit: { findUnique: jest.fn().mockResolvedValue(unit), findMany: jest.fn().mockResolvedValue([unit]) },
    vehicle: { findUnique: jest.fn(async ({ where }) => assets.find(row => row.id === where.id)), findMany: jest.fn().mockResolvedValue(assets.filter(row => row.id !== 61)) },
    agriculturalImplement: { findUnique: jest.fn(async ({ where }) => assets.find(row => row.id === where.id)), findMany: jest.fn().mockResolvedValue([assets[3]]) },
    employeeRecord: { findUnique: jest.fn().mockResolvedValue({ id: 5, empCode: 'TX-5', fullName: 'Tài xế 5', status: 'Hoạt động', position: 'Tài xế', complex: 'KOUN_MOM', enterprise: 'DP1' }), findMany: jest.fn().mockResolvedValue([]) },
    catalogItem: { findUnique: jest.fn().mockResolvedValue({ id: 'job', code: 'CV', name: 'Công việc', type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { usage: 'WORK' } }), findMany: jest.fn().mockResolvedValue([]) },
    fleetBorrowing: { findMany: jest.fn().mockResolvedValue([]) }, fleetTransfer: { findMany: jest.fn().mockResolvedValue([]) },
    fleetWorkAssignment: {
      findUnique: jest.fn(async () => stored || null), findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }) => stored = { ...data, id: 1, version: 1 }),
    },
    fleetWorkSchedule: { create: jest.fn() }, operationalAuditLog: { create: jest.fn() },
  };
  db.$transaction = jest.fn(body => body(db));
  return { db, assets, service: new FleetWorkService(db) };
}

it('splits the context by catalog group instead of database entity or asset name', async () => {
  const f = fixture();
  const context = await f.service.context({ ...input, page: 1, limit: 30 }, actor);
  expect(context.assets.map(row => row.code)).toEqual(['UI-31']);
  expect(context.otherAssets.map(row => row.code)).toEqual(['MP-41', 'KH-51', 'NC-61']);
});

it.each([41, 51, 71])('rejects group 4/5 and unclassified asset %i as the main vehicle', async vehicleId => {
  const f = fixture();
  await expect(f.service.save({ ...input, vehicleId }, actor)).rejects.toThrow('Khác xe');
  expect(f.db.fleetWorkAssignment.create).not.toHaveBeenCalled();
});

it.each(['VEHICLE:41', 'VEHICLE:51', 'IMPLEMENT:61'])('keeps a vehicle and %s together, audits both and checks both reservations', async supplementalAssetKey => {
  const f = fixture();
  const saved = await f.service.save({ ...input, supplementalAssetKey }, actor);
  expect(saved).toMatchObject({ vehicleId: 31, snapshotJson: { assetCode: 'UI-31', supplementalAssetKey } });
  expect(f.db.operationalAuditLog.create.mock.calls[0][0].data.newValue.snapshotJson.supplementalAssetKey).toBe(supplementalAssetKey);
  expect(JSON.stringify(f.db.fleetWorkAssignment.findFirst.mock.calls[0][0].where)).toContain(supplementalAssetKey);
  expect(await f.service.save({ ...input, supplementalAssetKey }, actor)).toEqual(saved);
  await expect(f.service.save({ ...input, supplementalAssetKey: null }, actor)).rejects.toThrow('Mã yêu cầu');
});

it('requires the explicit Other choice for a generator-only assignment', async () => {
  const f = fixture();
  expect(await f.service.save({ ...input, vehicleId: 41, supplementalAssetKey: 'VEHICLE:41' }, actor)).toMatchObject({ vehicleId: 41, snapshotJson: { supplementalAssetKey: 'VEHICLE:41' } });
  await expect(fixture().service.save({ ...input, supplementalAssetKey: 'VEHICLE:31' }, actor)).rejects.toThrow('nhóm 4 và 5');
});

it('rejects an unavailable or out-of-scope additional asset and does not create a partial assignment', async () => {
  for (const patch of [{ assignedUnitCode: 'Loại biên' }, { managementUnitId: 99 }]) {
    const f = fixture(); Object.assign(f.assets[1], patch);
    await expect(f.service.save({ ...input, supplementalAssetKey: 'VEHICLE:41' }, actor)).rejects.toThrow();
    expect(f.db.fleetWorkAssignment.create).not.toHaveBeenCalled();
  }
  const f = fixture(); f.db.fleetWorkAssignment.findFirst.mockResolvedValue({ id: 99 });
  await expect(f.service.save({ ...input, supplementalAssetKey: 'IMPLEMENT:61' }, actor)).rejects.toThrow('trùng');
});

it('rejects malformed Other IDs and mixed assets in a shared daily assignment', async () => {
  for (const value of ['VEHICLE:0', 'OTHER:1', 'VEHICLE:2147483648', 'IMPLEMENT:1e2']) expect(() => parseWorkAssetKey(value)).toThrow();
  expect(() => fixture().service.saveDay({ items: [{ ...input, supplementalAssetKey: 'VEHICLE:41' }, { ...input, supplementalAssetKey: 'VEHICLE:51' }] }, actor)).toThrow('Khác xe');
});

it.each(['BAO_DUONG', 'SUA_CHUA', 'DANG_XU_LY_XUONG', 'TAM_DUNG'])('lists and schedules a vehicle with status %s without changing its status', async status => {
  const f = fixture();
  Object.assign(f.assets[0], { status });
  const context = await f.service.context({ ...input, page: 1, limit: 30, availableOnly: '1' }, actor);
  expect(JSON.stringify(f.db.vehicle.findMany.mock.calls[0][0].where)).not.toContain('"status"');
  expect(context.assets.map(row => row.id)).toContain(31);
  await expect(f.service.save(input, actor)).resolves.toMatchObject({ vehicleId: 31 });
  expect(f.db.fleetWorkSchedule.create).toHaveBeenCalledTimes(1);
  expect(f.assets[0].status).toBe(status);
});

it('excludes retired vehicles in both the picker and direct assignment', async () => {
  const f = fixture();
  Object.assign(f.assets[0], { status: 'TAM_DUNG', assignedUnitCode: 'Đã thanh lý' });
  const context = await f.service.context({ ...input, page: 1, limit: 30 }, actor);
  expect(context.assets).toEqual([]);
  await expect(f.service.save(input, actor)).rejects.toThrow('loại biên');
  expect(f.db.fleetWorkAssignment.create).not.toHaveBeenCalled();
});

it('allows a vehicle under repair as an additional asset but keeps the implement status check', async () => {
  const f = fixture();
  Object.assign(f.assets[1], { status: 'SUA_CHUA' });
  await expect(f.service.save({ ...input, supplementalAssetKey: 'VEHICLE:41' }, actor)).resolves.toMatchObject({ snapshotJson: { supplementalAssetKey: 'VEHICLE:41' } });
  const implementsFixture = fixture();
  Object.assign(implementsFixture.assets[3], { status: 'SUA_CHUA' });
  await expect(implementsFixture.service.save({ ...input, supplementalAssetKey: 'IMPLEMENT:61' }, actor)).rejects.toThrow('Khác xe');
});


it('requires one vehicle and limits optional equipment to the attachment catalog group on a unit plan', async () => {
  const f = fixture();
  f.db.fleetWorkBatch = { findUnique: jest.fn().mockResolvedValue({
    id: 9, planId: 3, managementUnitId: 10, jobId: input.jobId, workLocation: input.workLocation, outputUnit: null,
  }), findMany: jest.fn().mockResolvedValue([]) };
  const leader = { id: 6, fullName: 'Đội trưởng 6', position: 'Đội trưởng', status: 'Hoạt động', complex: 'KOUN_MOM', enterprise: 'DP1' };
  const driver = await f.db.employeeRecord.findUnique();
  f.db.employeeRecord.findUnique.mockImplementation(({ where }) => Promise.resolve(where.id === leader.id ? leader : driver));
  const planned = { ...input, batchId: 9, teamLeaderEmployeeId: 6 };
  await expect(f.service.save({ ...planned, vehicleId: 41, supplementalAssetKey: 'VEHICLE:41' }, actor)).rejects.toThrow('một xe');
  await expect(f.service.save({ ...planned, supplementalAssetKey: 'VEHICLE:51' }, actor)).rejects.toThrow('gắn/kéo');
  expect(f.db.fleetWorkAssignment.create).not.toHaveBeenCalled();
  await expect(f.service.save({ ...planned, supplementalAssetKey: 'IMPLEMENT:61' }, actor)).resolves.toMatchObject({
    vehicleId: 31, snapshotJson: { supplementalAssetKey: 'IMPLEMENT:61' },
  });
});
