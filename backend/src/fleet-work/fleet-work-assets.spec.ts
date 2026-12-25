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
    driverManagementUnit: { findUnique: jest.fn().mockResolvedValue(unit), findUniqueOrThrow: jest.fn().mockResolvedValue(unit), findMany: jest.fn().mockResolvedValue([unit]) },
    operationalLocation: { findMany: jest.fn().mockResolvedValue([{ id: 1, code: 'VT1', name: input.workLocation }]) },
    workLocationProposal: { findMany: jest.fn().mockResolvedValue([]) },
    vehicle: { findUnique: jest.fn(async ({ where }) => assets.find(row => row.id === where.id)), findMany: jest.fn().mockResolvedValue(assets.filter(row => row.id !== 61)) },
    agriculturalImplement: { findUnique: jest.fn(async ({ where }) => assets.find(row => row.id === where.id)), findMany: jest.fn().mockResolvedValue([assets[3]]) },
    employeeRecord: { findUnique: jest.fn().mockResolvedValue({ id: 5, empCode: 'TX-5', fullName: 'Tài xế 5', status: 'Hoạt động', position: 'Tài xế', complex: 'KOUN_MOM', enterprise: 'DP1' }), findMany: jest.fn().mockResolvedValue([]) },
    catalogItem: { findUnique: jest.fn().mockResolvedValue({ id: 'job', code: 'CV', name: 'Công việc', type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { usage: 'WORK' } }), findMany: jest.fn().mockResolvedValue([]) },
    fleetBorrowing: { findMany: jest.fn().mockResolvedValue([]) }, fleetTransfer: { findMany: jest.fn().mockResolvedValue([]) },
    fleetWorkAssignment: {
      findUnique: jest.fn(async () => stored || null), findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }) => stored = { ...data, id: 1, version: 1 }),
    },
    alertEvent: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn() },
    fleetWorkSchedule: { create: jest.fn() }, operationalAuditLog: { create: jest.fn() },
  };
  db.$transaction = jest.fn(body => body(db));
  return { db, assets, service: new FleetWorkService(db) };
}

it('alerts on an overlapping QLSC appointment without blocking dispatch before receipt', async () => {
  const previous = process.env.QLSC_ENABLED;
  process.env.QLSC_ENABLED = '1';
  try {
    const f = fixture();
    f.db.alertEvent.findMany.mockResolvedValue([{ id: 5, message: 'Bảo dưỡng', metadataJson: { appointment: Date.parse(input.startAt) } }]);
    await expect(f.service.save(input, actor)).resolves.toMatchObject({ vehicleId: 31 });
    expect(f.db.alertEvent.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ vehicleId: 31, alertType: 'QLSC_CONFLICT' }),
    }));
  } finally {
    if (previous === undefined) delete process.env.QLSC_ENABLED;
    else process.env.QLSC_ENABLED = previous;
  }
});

it.each(['SUA_CHUA', 'BAO_DUONG'])('blocks dispatch after actual receipt for %s', async status => {
  const f = fixture();
  f.assets[0].status = status;
  await expect(f.service.save(input, actor)).rejects.toThrow('bảo dưỡng hoặc sửa chữa');
  expect(f.db.fleetWorkAssignment.create).not.toHaveBeenCalled();
});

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
  expect(JSON.stringify(f.db.fleetWorkAssignment.findMany.mock.calls[0][0].where)).toContain(supplementalAssetKey);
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
  const f = fixture();
  f.db.fleetWorkAssignment.findMany.mockResolvedValue([{ vehicleId: 99, driverEmployeeId: 7, snapshotJson: { supplementalAssetKey: 'IMPLEMENT:61' } }]);
  await expect(f.service.save({ ...input, supplementalAssetKey: 'IMPLEMENT:61' }, actor)).rejects.toMatchObject({
    response: { fieldErrors: { supplementalCode: ['Xe/MMTB đã có công việc trùng khoảng thời gian.'], startTime: expect.any(Array), endTime: expect.any(Array) } },
  });
});

it('rejects malformed Other IDs and mixed assets in a shared daily assignment', async () => {
  for (const value of ['VEHICLE:0', 'OTHER:1', 'VEHICLE:2147483648', 'IMPLEMENT:1e2']) expect(() => parseWorkAssetKey(value)).toThrow();
  const f = fixture();
  f.db.fleetWorkBatch = { findMany: jest.fn().mockResolvedValue([]) };
  await expect(f.service.saveDay({ items: [{ ...input, supplementalAssetKey: 'VEHICLE:41' },
    { ...input, clientRequestId: '77777777-7777-4777-8777-777777777777', supplementalAssetKey: 'VEHICLE:51' }] }, actor))
    .rejects.toThrow('cùng một kế hoạch');
  expect(f.db.fleetWorkAssignment.create).not.toHaveBeenCalled();
});

it.each(['BAO_DUONG', 'SUA_CHUA', 'DANG_XU_LY_XUONG'])('excludes %s from both pickers and rechecks stale selections on save', async status => {
  const f = fixture();
  const query = { ...input, page: 1, limit: 30, availableOnly: '1' as const };
  const before = await f.service.context(query, actor);
  expect(before.assets.map(row => row.id)).toContain(31);
  expect(before.otherAssets.map(row => row.id)).toContain(41);
  f.assets[0].status = f.assets[1].status = status;
  const after = await f.service.context(query, actor);
  expect(after.assets).toEqual([]);
  expect(after.otherAssets.map(row => row.id)).not.toContain(41);
  await expect(f.service.save(input, actor)).rejects.toMatchObject({
    response: { fieldErrors: { vehicleCode: [expect.stringContaining('bảo dưỡng')] } },
  });
  f.assets[0].status = 'CHO_PHAN_CONG';
  await expect(f.service.save({ ...input, supplementalAssetKey: 'VEHICLE:41' }, actor)).rejects.toMatchObject({
    response: { fieldErrors: { supplementalCode: [expect.stringContaining('bảo dưỡng')] } },
  });
  expect(f.db.fleetWorkAssignment.create).not.toHaveBeenCalled();
  expect(f.db.fleetWorkSchedule.create).not.toHaveBeenCalled();
});

it.each(['CHO_PHAN_CONG', 'HOAT_DONG', 'TAM_DUNG'])('lists and schedules a vehicle with status %s without changing its status', async status => {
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

it('keeps the implement status check', async () => {
  const implementsFixture = fixture();
  Object.assign(implementsFixture.assets[3], { status: 'SUA_CHUA' });
  await expect(implementsFixture.service.save({ ...input, supplementalAssetKey: 'IMPLEMENT:61' }, actor)).rejects.toThrow('Khác xe');
});


it('requires one vehicle and limits optional equipment to the attachment catalog group on a unit plan', async () => {
  const f = fixture();
  f.db.fleetWorkBatch = { findUnique: jest.fn().mockResolvedValue({
    id: 9, planId: 3, managementUnitId: 10, jobId: input.jobId, title: input.title, workLocation: input.workLocation, outputUnit: null,
    plan: { extractionStatus: 'READY' },
  }), findMany: jest.fn().mockResolvedValue([]) };
  const leader = { id: 6, fullName: 'Đội trưởng 6', position: 'Đội trưởng', isFleetDriver: true, isTeamLeader: true, status: 'Hoạt động', complex: 'KOUN_MOM', enterprise: 'DP1' };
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

it.each([null, 'PLOT:31', 'PROPOSAL:31'])('inherits the exact plan location without proposing or changing it: %s', async workLocationId => {
  const f = fixture();
  const batch = { id: 9, planId: 3, managementUnitId: 10, jobId: input.jobId, title: input.title, workLocation: input.workLocation,
    workLocationId, outputUnit: null, plan: { extractionStatus: 'READY' } };
  f.db.fleetWorkBatch = { findUnique: jest.fn().mockResolvedValue(batch), findMany: jest.fn().mockResolvedValue([]) };
  const driver = await f.db.employeeRecord.findUnique();
  f.db.employeeRecord.findUnique.mockResolvedValue({ ...driver, isFleetDriver: true, isTeamLeader: true });
  const planned = { ...input, batchId: batch.id, teamLeaderEmployeeId: driver.id };
  await expect(f.service.save({ ...planned, workLocation: 'Vị trí khác' }, actor)).rejects.toThrow('phải đúng đợt');
  await expect(f.service.save({ ...planned, workLocationId: 'PLOT:999' }, actor)).rejects.toThrow('Lô/thửa phải giữ đúng');
  await expect(f.service.save({ ...planned, title: 'Nội dung khác' }, actor)).rejects.toThrow('Nội dung giao phải giữ đúng');
  await expect(f.service.save(planned, actor)).resolves.toMatchObject({ workLocation: batch.workLocation, workLocationId });
});
