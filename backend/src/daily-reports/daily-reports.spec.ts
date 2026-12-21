import { Prisma, Role, Unit } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DailyReportsService } from './daily-reports.service';
import { DiaryControlsService } from '../fleet-operations/diary-controls.service';
import { TechnicalStandardsService } from '../fleet-operations/technical-standards.service';
import { assertDailyTotals, assertReady, reportDay, reportPeriod, reportValues } from './daily-report-values';
import { SaveDailyReportBatchDto, SaveDailyReportDto, SaveScheduledDiaryBatchDto } from './daily-reports.dto';
import { DAILY_DIARY_WORKFLOW } from '../common/utils/daily-diary-workflow';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const dto = (): SaveDailyReportDto => ({ clientRequestId: '55555555-5555-4555-8555-555555555555', reportDate: '2026-11-07', managementUnitId: 10, vehicleId: 31, jobId: 'job-1', operatorName: 'Người vận hành', teamLeaderEmployeeId: 5, workLocation: 'Lô 7', meterType: 'HOURS', meterStart: 100, meterEnd: 104, actualOutput: 0, outputUnit: 'ha', actualHours: 4, idleHours: 0, fuelRate: 0, receivedFuel: 0 });
const fixture = () => {
  let row: any = null;
  const audit: any[] = [];
  const unit = { id: 10, status: 'ACTIVE', name: 'XN Chuối LP1', code: 'LP1', complexCode: 'KOUN_MOM', responsibleEmployeeId: 5 };
  const asset = { id: 31, code: 'MCA-01', name: 'Máy cày', managementUnitId: 10, assetGroup: 'MAY_NONG_NGHIEP' };
  const job = { id: 'job-1', type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', code: 'CV-01', name: 'Cày đất', metadataJson: { usage: 'WORK' } };
  const db: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    driverManagementUnit: { findUnique: jest.fn(async () => unit), findUniqueOrThrow: jest.fn(async () => unit), findMany: jest.fn().mockResolvedValue([unit]) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) },
    vehicle: { findUnique: jest.fn(async () => asset), findMany: jest.fn().mockResolvedValue([asset]), update: jest.fn() },
    agriculturalImplement: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    employeeRecord: { findUnique: jest.fn().mockResolvedValue({ id: 5, softwareRole: 'A04', responsibleUnits: [unit], fullName: 'Đội trưởng tài xế', empCode: 'TX-5', position: 'Tài xế', isFleetDriver: true, isTeamLeader: true, complex: 'KOUN_MOM', team: 'XN Chuối LP1', status: 'Đang làm việc' }), findMany: jest.fn().mockResolvedValue([]) },
    catalogItem: { findUnique: jest.fn(async () => job), findMany: jest.fn().mockResolvedValue([job]) },
    gpsGeofence: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
    vehicleType: { findUnique: jest.fn().mockResolvedValue({ allowedWorkItems: [{ id: 'job-1' }] }) },
    fleetTransfer: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    fleetBorrowing: { findMany: jest.fn().mockResolvedValue([]) },
    operationalLocation: { findMany: jest.fn().mockResolvedValue([]) },
    workLocationProposal: { findMany: jest.fn().mockResolvedValue([]) },
    fleetDailyReport: {
      findUnique: jest.fn(async ({ where }) => where.clientRequestId && row?.clientRequestId !== where.clientRequestId ? null : row), findUniqueOrThrow: jest.fn(async () => row), findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0),
      create: jest.fn(async ({ data }) => row = { ...data, id: 1, status: data.status || 'DRAFT', version: 1, createdAt: new Date(), updatedAt: new Date() }),
      updateMany: jest.fn(async ({ where, data }) => { if (!row || row.version !== where.version) return { count: 0 }; row = { ...row, ...data, version: row.version + 1 }; return { count: 1 }; }),
    },
    operationalAuditLog: { create: jest.fn(async ({ data }) => { audit.push(data); }), findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
  };
  db.$transaction = jest.fn(async body => {
    if (Array.isArray(body)) return Promise.all(body);
    const saved = structuredClone(row), length = audit.length;
    try { return await body(db); } catch (e) { row = saved; audit.splice(length); throw e; }
  });
  db.fleetWorkAssignment ||= { findUnique: jest.fn() };
  db.fleetWorkAssignment.findMany = jest.fn().mockResolvedValue([]);
  db.fleetMeterChange = { findMany: jest.fn().mockResolvedValue([]) };
  db.fleetTechnicalStandard = { findFirst: jest.fn().mockResolvedValue(null) };
  db.fleetVehicleDayReport = { count: jest.fn().mockResolvedValue(0) };
  return { db, unit, asset, job, audit, row: () => row, service: new DailyReportsService(db, new DiaryControlsService(db), new TechnicalStandardsService(db)) };
};
// Retain coverage for the review workflow that can be reopened in a later rollout.
beforeEach(() => { Object.assign(DAILY_DIARY_WORKFLOW, { driverEntry: true, staffDirectCompletion: false }); jest.useFakeTimers().setSystemTime(new Date('2026-11-07T06:00:00Z')); });
afterEach(() => jest.useRealTimers());

describe('staff-only direct completion phase', () => {
  beforeEach(() => Object.assign(DAILY_DIARY_WORKFLOW, { driverEntry: false, staffDirectCompletion: true }));
  it('saves a complete report and its audit in one transaction, preserves retry and refuses changes after completion', async () => {
    const f = fixture();
    const report = await f.service.save({ ...dto(), submit: true }, actor);
    expect(report).toMatchObject({ status: 'ACCEPTED', confirmedById: actor.id, version: 1 });
    expect(report.confirmedAt).toBeInstanceOf(Date);
    expect(f.row().valuesJson).toMatchObject({ actualHours: 4, operatingTotal: 4, actualOutput: 0, receivedFuel: 0 });
    const retry = await f.service.save({ ...dto(), submit: true }, actor);
    expect(retry.id).toBe(report.id); expect(f.db.fleetDailyReport.create).toHaveBeenCalledTimes(1);
    await expect(f.service.save({ ...dto(), expectedVersion: 1 }, actor, report.id)).rejects.toThrow('khóa');
    expect(f.audit).toHaveLength(1);
    expect(f.audit[0].action).toContain('CREATE_AND_COMPLETE');
  });
  it('keeps draft entry waiting and allows a legacy submitted report to be edited and completed without a review action', async () => {
    const f = fixture();
    await f.service.save(dto(), actor); expect(f.row().status).toBe('DRAFT');
    f.row().status = 'SUBMITTED_ON_TIME';
    const completed = await f.service.save({ ...dto(), notes: 'Đơn vị nhập', submit: true, expectedVersion: 1 }, actor, 1);
    expect(completed.status).toBe('ACCEPTED'); expect(f.row().valuesJson.notes).toBe('Đơn vị nhập');
  });
  it('completes a diary with both meter readings blank and preserves the missing readings', async () => {
    const f = fixture();
    await expect(f.service.save({ ...dto(), meterEnd: null, submit: true }, actor)).rejects.toThrow('nhập đủ chỉ số đầu và cuối');
    const saved = await f.service.save({ ...dto(), meterStart: null, meterEnd: null, idleHours: 2, submit: true }, actor);
    expect(saved).toMatchObject({ status: 'ACCEPTED', valuesJson: {
      meterStart: null, meterEnd: null, operatingTotal: null, standardFuel: null, actualHours: 4, idleHours: 2,
    } });
  });
  it('blocks driver saves and assignment input before writing and rejects incomplete completion atomically', async () => {
    const f = fixture();
    await expect(f.service.save({ ...dto(), assignmentId: 11, submit: true }, { ...actor, role: Role.DRIVER, employeeRecordId: 5 })).rejects.toThrow('đơn vị nhập');
    await expect(f.service.assignments('2026-11-07', { ...actor, role: Role.DRIVER, employeeRecordId: 5 })).rejects.toThrow('đơn vị nhập');
    await expect(f.service.save({ ...dto(), actualOutput: undefined, submit: true }, actor)).rejects.toThrow('nhập đủ');
    expect(f.db.fleetDailyReport.create).not.toHaveBeenCalled(); expect(f.audit).toHaveLength(0);
  });
  it('does not count a complete work report when the vehicle has a conflicting accepted idle report', async () => {
    const f = fixture(); f.db.fleetVehicleDayReport.count.mockResolvedValue(1);
    await expect(f.service.save({ ...dto(), submit: true }, actor)).rejects.toThrow();
    expect(f.row()).toBeNull(); expect(f.audit).toHaveLength(0);
  });
  it('completes more than 50 assigned rows across months in one transaction', async () => {
    const f = fixture();
    f.db.operationalAuditLog.findFirst.mockResolvedValue({ id: 8 });
    const dates = ['2026-10-31', '2026-11-07'];
    const rows = Array.from({ length: 51 }, (_, index) => ({
      ...dto(), clientRequestId: `55555555-5555-4555-8555-${String(index).padStart(12, '0')}`,
      assignmentId: index + 1, assignmentVersion: 1, reportDate: dates[index % dates.length],
    }));
    const payload = plainToInstance(SaveScheduledDiaryBatchDto, { rows });
    expect(await validate(payload)).toEqual([]);
    f.db.fleetWorkAssignment.findUnique.mockImplementation(({ where: { id } }) => {
      const date = rows[id - 1].reportDate;
      const startAt = new Date(date + 'T07:00:00+07:00'), endAt = new Date(date + 'T11:00:00+07:00');
      return { id, managementUnitId: f.unit.id, version: 1, vehicleId: f.asset.id, implementId: null, jobId: f.job.id,
        driverEmployeeId: 5, title: 'Cày đất', outputUnit: 'ha', startAt, endAt,
        snapshotJson: { driverName: 'Người vận hành', teamLeaderEmployeeId: 5, teamLeaderName: 'Đội trưởng tài xế' },
        schedules: [{ active: true, reportable: true, startAt, endAt }] };
    });
    let created = 0;
    f.db.fleetDailyReport.create.mockImplementation(async ({ data }) => ({ ...data, id: ++created, version: 1, createdAt: new Date() }));
    const result = await f.service.saveScheduledBatch(payload.rows, { ...actor, fullName: 'Người nhập hộ' });
    expect(result).toHaveLength(51);
    expect(result.every(row => row.status === 'ACCEPTED')).toBe(true);
    expect(f.db.$transaction).toHaveBeenCalledTimes(1);
    expect(f.audit).toHaveLength(51);
  });
  it('rolls back every completed row and audit when a later row in the same batch fails', async () => {
    const f = fixture();
    await expect(f.service.saveBatch({ month: '2026-11', rows: [{ ...dto(), submit: true }, { ...dto(), clientRequestId: '66666666-6666-4666-8666-666666666666', actualOutput: undefined, submit: true }] }, actor)).rejects.toThrow('nhập đủ');
    expect(f.row()).toBeNull(); expect(f.audit).toHaveLength(0);
  });
  it('keeps the existing A04-only editing restriction after reopening a completed diary', async () => {
    const f = fixture(); await f.service.save(dto(), actor);
    f.row().status = 'SUBMITTED_ON_TIME'; f.row().valuesJson.reviewedOnce = 1;
    await expect(f.service.save({ ...dto(), expectedVersion: 1, submit: true }, actor, 1)).rejects.toThrow('Chỉ Trưởng Cơ giới');
  });
  it('returns an identical legacy pending retry without silently completing it or making another report', async () => {
    const f = fixture(); await f.service.save(dto(), actor);
    f.row().status = 'SUBMITTED_ON_TIME';
    const retry = await f.service.save({ ...dto(), submit: true }, actor);
    expect(retry.status).toBe('SUBMITTED_ON_TIME'); expect(f.db.fleetDailyReport.create).toHaveBeenCalledTimes(1);
    expect(f.audit).toHaveLength(1);
  });
});

it('stores and edits diary hours independently of meter readings, actual hours and fuel', async () => {
  const f = fixture();
  const input = { ...dto(), workStartTime: '07:00', workEndTime: '10:00' };
  const first = await f.service.save(input, actor);
  const next = await f.service.save({ ...input, workStartTime: '08:00', workEndTime: '09:00', expectedVersion: first.version }, actor, first.id);
  expect(next.valuesJson).toMatchObject({ workStartTime: '08:00', workEndTime: '09:00', meterStart: 100, meterEnd: 104, operatingTotal: 4, actualHours: 4, standardFuel: 0 });
  expect(f.audit.some(row => JSON.stringify(row.newValue).includes('08:00'))).toBe(true);
  await expect(f.service.save({ ...input, workEndTime: '06:00', expectedVersion: next.version }, actor, next.id)).rejects.toThrow('Đến giờ phải sau');
  expect(f.row().version).toBe(next.version);
});

it('rolls back the entire imported batch when a later row has an invalid work period', async () => {
  const f = fixture();
  await expect(f.service.saveBatch({ month: '2026-11', rows: [dto(), { ...dto(), clientRequestId: '66666666-6666-4666-8666-666666666666', workStartTime: '10:00', workEndTime: '07:00' }] }, actor)).rejects.toThrow('Dòng 2');
  expect(f.row()).toBeNull(); expect(f.audit).toHaveLength(0);
});

it('groups waiting diary reviews across dates by unit, and denies an account without review rights', async () => {
  const f = fixture();
  const reportDate = new Date('2026-11-01');
  const submittedAt = new Date('2026-11-02T00:00:00Z');
  f.db.fleetDailyReport.groupBy = jest.fn().mockResolvedValue([{ managementUnitId: 10, reportDate, _count: { _all: 2 }, _max: { submittedAt } }]);
  f.db.fleetVehicleDayReport.groupBy = jest.fn().mockResolvedValue([{ managementUnitId: 10, reportDate, _count: { _all: 1 }, _max: { submittedAt: null } }]);
  await expect(f.service.pendingReview({ id: 9, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM })).rejects.toThrow('chờ duyệt');
  expect(f.db.fleetDailyReport.groupBy).not.toHaveBeenCalled();
  expect((await f.service.pendingReview(actor)).items).toEqual([expect.objectContaining({
    id: 'DIARY_REVIEW:10:2026-11-01', title: '3 dòng nhật ký chờ duyệt',
    targetUrl: '/nhap-bao-cao-ngay?view=review&month=2026-11&day=2026-11-01&unit=10',
  })]);
  expect(f.db.fleetDailyReport.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'SUBMITTED_ON_TIME' } }));
});

it.each([false, true])('carries the explicitly assigned group 5 Other asset into linked diary inputs/save (Other only: %s)', async otherOnly => {
  const f = fixture();
  const other = { ...f.asset, id: 32, code: 'KH-32', name: 'Tài sản nhóm 5', assetGroup: 'TAI_SAN_KHAC' };
  const main = otherOnly ? other : f.asset;
  const task = { id: 11, workLocationId: 'assigned-land', managementUnitId: 10, vehicleId: main.id, implementId: null, driverEmployeeId: 5, jobId: 'job-1', workLocation: 'Lô 7', outputUnit: 'ha', version: 1, batchId: null, startAt: new Date('2026-11-07T00:00:00Z'), endAt: new Date('2026-11-07T10:00:00Z'), snapshotJson: { driverName: 'Tài xế', assetCode: main.code, assetName: main.name, unitName: f.unit.name, supplementalAssetKey: 'VEHICLE:32', supplementalAssetCode: other.code, supplementalAssetName: other.name }, schedules: [{ startAt: new Date('2026-11-07T00:00:00Z'), endAt: new Date('2026-11-07T10:00:00Z'), active: true, reportable: true }] };
  f.db.fleetWorkAssignment = { ...f.db.fleetWorkAssignment, findUnique: jest.fn().mockResolvedValue(task) };
  f.db.vehicle.findUnique.mockImplementation(async ({ where }) => where.id === 32 ? other : f.asset);
  f.db.vehicle.findMany.mockResolvedValue([f.asset, other]);
  const inputs = await f.service.assignmentInputs(11, '2026-11-07', actor);
  expect(inputs.assets.map(asset => asset.id)).toContain(main.id);
  expect(inputs.supplementalAssets.map(asset => asset.id).includes(other.id)).toBe(!otherOnly);
  await expect(f.service.save({ ...dto(), vehicleId: main.id, assignmentId: 11, assignmentVersion: 1 }, actor)).rejects.toThrow('phải nhận việc');
  expect(f.db.fleetDailyReport.create).not.toHaveBeenCalled();
  f.db.operationalAuditLog.findFirst.mockResolvedValue({ id: 8 });
  const saved = await f.service.save({ ...dto(), vehicleId: main.id, assignmentId: 11, assignmentVersion: 1 }, { ...actor, fullName: 'Người nhập hộ kiểm thử' });
  expect(saved.vehicleId).toBe(main.id);
  expect(saved.valuesJson).toMatchObject({ workLocationId: 'assigned-land' });
  if (!otherOnly) expect(saved.valuesJson).toMatchObject({ supplementalAssetKey: 'VEHICLE:32', supplementalAssetCode: 'KH-32' });
});

function landFixture() {
  const f = fixture();
  const node = (type: string, code: string, name: string, parentCode?: string) => ({
    type, id: code, code, name, status: 'HOAT_DONG', parentCode, metadataJson: {},
  });
  f.db.catalogItem.findMany.mockResolvedValue([
    node('COMPLEX', 'KOUN_MOM', 'KM'), node('ENTERPRISE', 'LP1', 'LP1', 'KOUN_MOM'),
    node('FARM', 'F', 'Nông trường LP1.1', 'LP1'), node('PLOT', 'P7', 'Lô 7', 'F'),
    node('LAND_PARCEL', 'P7.2', 'Thửa 2', 'P7'),
    node('ENTERPRISE', 'LP2', 'LP2', 'KOUN_MOM'), node('FARM', 'F2', 'Nông trường LP2.1', 'LP2'),
    node('PLOT', 'other', 'Lô 7', 'F2'),
  ]);
  return f;
}

it('persists lot and parcel IDs through batch creation, edits and correction with audit history', async () => {
  const f = landFixture();
  const first = { ...dto(), workLocation: 'Lô 07 LP1.1', workLocationId: 'P7' };
  const saved = await f.service.saveBatch({ month: '2026-11', rows: [first] }, actor);
  expect(saved[0].valuesJson).toMatchObject({ workLocationId: 'P7' });
  f.db.fleetDailyReport.findMany.mockResolvedValueOnce(saved);
  await expect(f.service.saveBatch({ month: '2026-11', rows: [{ ...first, workLocationId: 'other' }] }, actor)).rejects.toThrow('nội dung khác');
  const edit = await f.service.save({ ...first, expectedVersion: 1, workLocation: 'Lô 07 Thửa 02 LP1.1', workLocationId: 'P7.2', submit: true }, actor, 1);
  expect(edit.valuesJson).toMatchObject({ workLocationId: 'P7.2' });
  const corrected = await f.service.correct(1, { expectedVersion: 2, workLocation: 'Lô 07 LP1.1', workLocationId: 'P7' }, actor);
  expect(corrected.valuesJson).toMatchObject({ workLocationId: 'P7' });
  expect(f.audit.at(-1)).toMatchObject({ oldValue: { valuesJson: { workLocationId: 'P7.2' } }, newValue: { valuesJson: { workLocationId: 'P7' } } });
});

it('rejects a foreign or mismatched location and keeps historical references only while unchanged', async () => {
  const f = landFixture();
  for (const workLocationId of ['other', 'P7.2']) {
    await expect(f.service.save({ ...dto(), workLocationId }, actor)).rejects.toThrow('Vị trí không khớp');
  }
  expect(f.db.fleetDailyReport.create).not.toHaveBeenCalled();
  const typed = await f.service.save(dto(), actor);
  expect(typed.valuesJson).toMatchObject({ workLocationId: 'P7' });
  f.db.catalogItem.findMany.mockResolvedValue([]);
  const retained = await f.service.save({ ...dto(), expectedVersion: 1 }, actor, 1);
  expect(retained.valuesJson).toMatchObject({ workLocationId: 'P7' });
  const custom = await f.service.save({ ...dto(), workLocation: 'Bãi cũ', expectedVersion: 2 }, actor, 1);
  expect(custom.valuesJson).not.toHaveProperty('workLocationId');
});

it('marks A04 proxy entry with the authenticated name and keeps the real operator and batch retries', async () => {
  const f = fixture(), proxyActor = { ...actor, role: Role.FARM_MANAGER, employeeRecordId: 5, fullName: 'Nguyễn Văn A', permissionGroup: { code: 'A04', isActive: true, permissions: {} } };
  const request = { month: '2026-11', rows: [{ ...dto(), notes: 'Làm đường lô 7' }] };
  const saved = await f.service.saveBatch(request, proxyActor);
  expect(saved[0].valuesJson).toMatchObject({ operatorName: 'Người vận hành', notes: 'Làm đường lô 7', entryMode: 'ON_BEHALF', proxyEnteredByName: 'Nguyễn Văn A', proxyEnteredById: actor.id });
  expect(saved[0].createdById).toBe(actor.id);
  f.db.fleetDailyReport.findMany.mockResolvedValue(saved);
  expect(await f.service.saveBatch(request, proxyActor)).toEqual(saved);
  expect(f.db.fleetDailyReport.create).toHaveBeenCalledTimes(1);
  expect(f.audit).toHaveLength(1);
});
it('keeps proxy metadata without adding text to notes, including blank and full-length notes', async () => {
  const f = fixture(), proxyActor = { ...actor, role: Role.FARM_MANAGER, employeeRecordId: 5, fullName: 'Nguyễn Văn A', permissionGroup: { code: 'A04', isActive: true, permissions: {} } };
  await f.service.save({ ...dto(), notes: '' }, proxyActor);
  expect(f.row().valuesJson.notes).toBe('');
  await f.service.save({ ...dto(), expectedVersion: 1, notes: 'Nguyễn Văn A Nhập Hộ. Ghi chú bổ sung' }, proxyActor, 1);
  expect(f.row().valuesJson.notes).toBe('Nguyễn Văn A Nhập Hộ. Ghi chú bổ sung');
  await f.service.save({ ...dto(), expectedVersion: 2, notes: 'Đối chiếu xong' }, actor, 1);
  expect(f.row().valuesJson).toMatchObject({ operatorName: 'Người vận hành', notes: 'Đối chiếu xong', proxyEnteredByName: 'Nguyễn Văn A' });
  await f.service.save({ ...dto(), expectedVersion: 3, notes: 'x'.repeat(2000) }, actor, 1);
  expect(f.row().valuesJson.notes).toHaveLength(2000);
  expect(f.row().version).toBe(4);
});

it('replays a legacy proxy request without changing its original notes or creating another diary', async () => {
  const f = fixture(), proxyActor = { ...actor, role: Role.FARM_MANAGER, employeeRecordId: 5, fullName: 'Nguyễn Văn A', permissionGroup: { code: 'A04', isActive: true, permissions: {} } };
  const request = { month: '2026-11', rows: [{ ...dto(), notes: 'Ghi chú gốc' }] };
  await f.service.saveBatch(request, proxyActor);
  delete f.row().valuesJson.notesEnteredByUser;
  f.row().valuesJson.notes = 'Nguyễn Văn A Nhập Hộ. Ghi chú gốc';
  f.db.fleetDailyReport.findMany.mockResolvedValue([f.row()]);
  const [replayed] = await f.service.saveBatch(request, proxyActor);
  expect(replayed.valuesJson).toMatchObject({ notes: 'Ghi chú gốc', proxyEnteredByName: 'Nguyễn Văn A' });
  expect(f.row().valuesJson.notes).toBe('Nguyễn Văn A Nhập Hộ. Ghi chú gốc');
  expect(f.db.fleetDailyReport.create).toHaveBeenCalledTimes(1);
});

it.each([['HOURS',12.5,104,50],['KM',0.35,110,3.5]] as const)('keeps the selected %s quota and totals after save/read even when the vehicle quota changes',async(meterType,fuelRate,meterEnd,standardFuel)=>{
  const f=fixture();
  Object.assign(f.asset,{catalogAttributes:{fuelQuotaHour:'12.5',fuelQuotaKm:'0.35'}});
  await f.service.save({...dto(),meterType,fuelRate,meterEnd,actualHours:null},actor);
  const persisted=JSON.parse(JSON.stringify(f.row()));
  Object.assign(f.asset,{catalogAttributes:{fuelQuotaHour:'99',fuelQuotaKm:'9'}});
  f.db.fleetDailyReport.findMany.mockResolvedValue([persisted]);
  const reopened=await f.service.list({month:'2026-11',page:1,limit:30},actor);
  expect(reopened.items[0]).toMatchObject({meterType,valuesJson:{fuelRate,meterStart:100,meterEnd,standardFuel}});
});

it.each(['HOURS','KM'] as const)('uses the vehicle %s quota from zero without asking for confirmation', async meterType => {
  const f = fixture();
  Object.assign(f.asset, { catalogAttributes: meterType === 'HOURS' ? { fuelQuotaHour: '12.5', fuelQuotaKm: '' } : { fuelQuotaHour: '', fuelQuotaKm: '0.35' } });
  const input = { ...dto(), meterType: 'HOURS' as const, meterStart: 0, meterEnd: 4 };
  const saved = await f.service.save(input, actor);
  expect(saved.meterType).toBe(meterType);
  expect(saved.valuesJson).toMatchObject({ fuelRate: meterType === 'KM' ? 0.35 : 12.5 });
  await expect(f.service.save(input, actor)).resolves.toMatchObject({ id: saved.id, meterType });
  expect(f.db.fleetDailyReport.create).toHaveBeenCalledTimes(1);
  await expect(f.service.save({ ...input, expectedVersion: saved.version }, actor, saved.id)).resolves.toBeDefined();
});

it.each([
  ['2026-11-07T09:55:00Z', '2026-11-07', 'CHO_PHAN_CONG', false],
  ['2026-11-07T10:00:00Z', '2026-11-07', 'CHO_PHAN_CONG', false],
  ['2026-11-07T06:00:00Z', '2026-11-06', 'CHO_PHAN_CONG', false],
  ['2026-11-07T06:00:00Z', '2026-11-07', 'SUA_CHUA', false],
  ['2026-11-07T06:00:00Z', '2026-11-07', 'CHO_PHAN_CONG', true],
] as const)('does not mark a vehicle working from a diary alone: %s %s %s', async (now, reportDate, status, blocked) => {
  jest.setSystemTime(new Date(now));
  const f = fixture();
  f.db.vehicle.findUnique.mockResolvedValue({ ...f.asset, status });
  f.db.workshopRequest = { findMany: jest.fn().mockResolvedValue(blocked ? [{ type: 'REPAIR' }] : []) };
  f.db.repairTicket = f.db.maintenanceRecord = f.db.vehicleUnavailability = { findFirst: jest.fn().mockResolvedValue(null) };
  await f.service.save({ ...dto(), reportDate }, actor);
  expect(f.row()).toBeTruthy();
  const work = f.audit.find(event => event.action === 'VEHICLE_DAILY_WORK_STARTED');
  expect(work).toBeUndefined();
  expect(f.db.vehicle.update).not.toHaveBeenCalled();
});

it('uses the local date deadline exactly, including D+3 and calendar validation', () => {
  expect(reportDay('2026-11-04', true).toISOString()).toContain('2026-11-04');
  expect(() => reportDay('2026-11-03', true)).toThrow('3 ngày');
  expect(() => reportDay('2026-11-08', true)).toThrow('3 ngày');
  expect(() => reportDay('2026-02-30')).toThrow('không hợp lệ');
  expect(reportDay('2026-11-05', true, new Date('2026-11-07T17:00:00Z')).toISOString()).toContain('2026-11-05');
});
it('preserves zero and unknown values and calculates only from the entered meter and rate', () => {
  const values = reportValues(dto(), {});
  expect(values).toMatchObject({ operatingTotal: 4, standardFuel: 0, actualOutput: 0, receivedFuel: 0, idleHours: 0 });
  expect(reportValues({ ...dto(), meterEnd: null, fuelRate: null }, {}).standardFuel).toBeNull();
  expect(() => assertReady({ ...values, receivedFuel: null })).toThrow('Trước khi gửi');
  expect(() => assertReady(values)).not.toThrow();
  expect(() => reportValues({ ...dto(), meterEnd: 99 }, {})).toThrow('nhỏ hơn');
  expect(() => reportValues({ ...dto(), meterEnd: 100 }, {})).toThrow('nhỏ hơn');
  expect(() => reportValues({ ...dto(), meterStart: -1 }, {})).toThrow('số không âm');
  expect(() => reportValues({ ...dto(), meterEnd: -1 }, {})).toThrow('số không âm');
  expect(() => reportValues({ ...dto(), actualOutput: 1, outputUnit: '' }, {})).toThrow('đơn vị tính');
});
it('prevents hours over 24, overlapping meters and mixed meter types across multiple work rows', () => {
  const values = reportValues(dto(), {});
  expect(() => assertDailyTotals(values, [{ meterType: 'HOURS', valuesJson: { actualHours: 21 } }], 'HOURS')).toThrow('24 giờ');
  expect(() => assertDailyTotals(values, [{ meterType: 'HOURS', valuesJson: { meterStart: 103, meterEnd: 105 } }], 'HOURS')).toThrow('trùng');
  expect(() => assertDailyTotals(values, [{ meterType: 'KM', valuesJson: {} }], 'HOURS')).toThrow('cùng loại');
  expect(() => assertDailyTotals(values, [{ meterType: 'HOURS', valuesJson: { meterStart: 104, meterEnd: 105 } }], 'HOURS')).not.toThrow();
});
it('atomically saves and submits with canonical job/equipment snapshots without creating dispatches or changing vehicles', async () => {
  const f = fixture();
  const row = await f.service.save({ ...dto(), submit: true }, actor);
  expect(row).toMatchObject({ status: 'SUBMITTED_ON_TIME', vehicleId: 31, implementId: null });
  expect(row.valuesJson).toMatchObject({ jobCode: 'CV-01', jobName: 'Cày đất', equipmentCode: 'MCA-01', teamLeaderName: 'Đội trưởng tài xế', actualOutput: 0 });
  expect(f.audit).toHaveLength(1);
  expect(f.audit[0]).toMatchObject({ entityType: 'VEHICLE', entityId: 31, actorId: 1, action: 'FLEET_DAILY_REPORT_CREATE_AND_SUBMIT', newValue: { reportId: 1 } });
  expect(f.db.vehicle.update).not.toHaveBeenCalled();
  expect(f.db).not.toHaveProperty('dispatchOrder');
});
it('rolls back the row when recording its audit fails', async () => {
  const f = fixture(); f.db.operationalAuditLog.create.mockRejectedValue(new Error('Audit unavailable'));
  await expect(f.service.save(dto(), actor)).rejects.toThrow('Audit unavailable');
  expect(f.row()).toBeNull();
});
it('rejects two asset IDs, out-of-unit equipment, missing jobs and ungranted unit scopes before writing', async () => {
  const f = fixture();
  await expect(f.service.save({ ...dto(), implementId: 9 }, actor)).rejects.toThrow('đúng một');
  f.asset.managementUnitId = 11;
  await expect(f.service.save(dto(), actor)).rejects.toThrow();
  f.asset.managementUnitId = 10; f.job.metadataJson.usage = 'DISPATCH';
  await expect(f.service.save(dto(), actor)).rejects.toThrow('danh mục Công việc');
  await expect(f.service.save(dto(), { ...actor, role: Role.FARM_MANAGER })).rejects.toThrow('phạm vi');
  expect(f.db.fleetDailyReport.create).not.toHaveBeenCalled();
});
it('preserves snapshots during edits and refuses stale versions', async () => {
  const f = fixture(); await f.service.save(dto(), actor);
  f.asset.name = 'Tên xe đổi sau khi báo cáo'; f.job.name = 'Tên công việc mới';
  const row = await f.service.save({ ...dto(), expectedVersion: 1, notes: 'Sửa số liệu' }, actor, 1);
  expect(row.valuesJson).toMatchObject({ equipmentName: 'Máy cày', jobName: 'Cày đất', notes: 'Sửa số liệu' });
  expect(f.audit[1].oldValue.valuesJson.notes).toBe('');
  await expect(f.service.save({ ...dto(), expectedVersion: 1 }, actor, 1)).rejects.toThrow('đã có người sửa');
});
it('locks submitted/confirmed data, disables work returns, and keeps before/after audit evidence', async () => {
  const f = fixture(); await f.service.save({ ...dto(), submit: true }, actor);
  await expect(f.service.save({ ...dto(), expectedVersion: 1 }, actor, 1)).rejects.toThrow('đã gửi/khóa');
  await f.service.transition(1, 'confirm', { expectedVersion: 1 }, actor);
  expect(f.row().status).toBe('ACCEPTED');
  await expect(f.service.transition(1, 'reject', { expectedVersion: 2, reason: 'Đối chiếu' }, actor)).rejects.toThrow('Trưởng Cơ giới XN');
  await expect(f.service.reopen(1, { expectedVersion: 2 }, actor)).rejects.toThrow('lý do');
  await f.service.reopen(1, { expectedVersion: 2, reason: 'Đối chiếu lại đồng hồ' }, actor);
  expect(f.row()).toMatchObject({ status: 'SUBMITTED_ON_TIME', version: 3, confirmedById: null });
  expect(f.audit[2]).toMatchObject({ oldValue: { status: 'ACCEPTED' }, newValue: { status: 'SUBMITTED_ON_TIME', valuesJson: { reviewedOnce: 1 } }, reason: 'Đối chiếu lại đồng hồ' });
  await expect(f.service.correct(1, { expectedVersion: 3, actualOutput: 2 }, actor)).rejects.toThrow('Chỉ Trưởng Cơ giới XN');
});
it('lets a reviewer correct a previously returned diary without a reason and records the editor and original output', async () => {
  const f = fixture();
  await f.service.save({ ...dto(), submit: true }, actor);
  f.row().status = 'REVISION_REQUESTED';
  const reviewer = { ...actor, id: 2, fullName: 'Trưởng Cơ giới' };
  const corrected = await f.service.correct(1, { expectedVersion: 1, actualOutput: 2 }, reviewer);
  expect(corrected).toMatchObject({ status: 'SUBMITTED_ON_TIME', updatedById: 2, valuesJson: {
    actualOutput: 2, reportedOutput: 0, lastEditorId: 2, lastEditorName: 'Trưởng Cơ giới', lastEditedAt: expect.any(String),
  } });
  const again = await f.service.correct(1, { expectedVersion: corrected.version, actualOutput: 3 }, reviewer);
  expect(again.valuesJson).toMatchObject({ actualOutput: 3, reportedOutput: 0 });
  expect(f.audit[2]).toMatchObject({ action: 'FLEET_DAILY_REPORT_CORRECT', oldValue: { valuesJson: { actualOutput: 2 } }, newValue: { valuesJson: { actualOutput: 3 } } });
});
it('does not submit an incomplete draft or allow history from an unrelated unit', async () => {
  const f = fixture(); await f.service.save({ ...dto(), meterEnd: null }, actor);
  await expect(f.service.transition(1, 'submit', { expectedVersion: 1 }, actor)).rejects.toThrow('Trước khi gửi');
  await expect(f.service.history(1, { ...actor, role: Role.FARM_MANAGER })).rejects.toThrow('phạm vi');
  expect(f.db.operationalAuditLog.findMany).not.toHaveBeenCalled();
});
it('turns an idempotency collision into a conflict instead of silently adding a second row', async () => {
  const f = fixture(); f.db.fleetDailyReport.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Duplicate request', { code: 'P2002', clientVersion: '5.22.0' }));
  await expect(f.service.save(dto(), actor)).rejects.toThrow('đã được lưu');
});
it('validates numbers, IDs, request IDs and meter units at the API boundary', async () => {
  expect(await validate(plainToInstance(SaveDailyReportDto, dto()))).toEqual([]);
  for (const patch of [{ actualHours: -1 }, { meterStart: '100' }, { idleHours: 25 }, { managementUnitId: 0 }, { meterType: 'LITERS' }, { clientRequestId: 'fake' }]) {
    expect((await validate(plainToInstance(SaveDailyReportDto, { ...dto(), ...patch }))).length).toBeGreaterThan(0);
  }
});
it('exports the entire authorized date/status selection in one database snapshot, without page slicing', async () => {
  const f = fixture();
  f.db.fleetDailyReport.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
  await expect(f.service.exportRows({ date: '2026-11-07', managementUnitId: 10, status: 'ACCEPTED', page: 9, limit: 1 }, actor)).resolves.toHaveLength(2);
  expect(f.db.fleetDailyReport.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { reportDate: new Date('2026-11-07T00:00:00Z'), managementUnitId: 10, status: 'ACCEPTED' } }));
  expect(f.db.fleetDailyReport.findMany.mock.calls[0][0]).not.toHaveProperty('skip');
  expect(f.db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  await expect(f.service.exportRows({ date: '2026-11-07', managementUnitId: 10, page: 1, limit: 30 }, { ...actor, role: Role.FARM_MANAGER })).rejects.toThrow('phạm vi');
});
it('retains administrator history access after a unit stops while preventing new edits', async () => {
  const f = fixture(); await f.service.save(dto(), actor);
  f.unit.status = 'INACTIVE';
  await expect(f.service.history(1, actor)).resolves.toEqual([]);
  await expect(f.service.save({ ...dto(), expectedVersion: 1 }, actor, 1)).rejects.toThrow('đang hoạt động');
});

it('selects complete calendar months, including leap years, and refuses ambiguous periods', () => {
  expect(reportPeriod({ fromDate: '2026-12-29', toDate: '2027-01-04' })).toEqual({ gte: new Date('2026-12-29'), lte: new Date('2027-01-04') });
  for (const query of [{ fromDate: '2026-12-29' }, { fromDate: '2026-12-29', toDate: '2026-12-28' },
    { fromDate: '2026-12-29', toDate: '2027-01-04', month: '2026-12' }, { fromDate: '2026-02-30', toDate: '2026-03-01' }]) {
    expect(() => reportPeriod(query)).toThrow();
  }
  expect(reportPeriod({ month: '2024-02' })).toEqual({ gte: new Date('2024-02-01'), lte: new Date('2024-02-29') });
  expect(reportPeriod({ month: '2026-12' })).toEqual({ gte: new Date('2026-12-01'), lte: new Date('2026-12-31') });
  for (const query of [{}, { month: '2026-13' }, { month: '2026-00' }, { month: '2026-11', date: '2026-11-07' }]) expect(() => reportPeriod(query)).toThrow();
});
it.each([undefined, 'asc', 'desc'] as const)('orders the entire month and export consistently: %s', async sortDirection => {
  const f = fixture();
  await f.service.list({ month: '2026-11', page: 2, limit: 30, sortDirection }, actor);
  const query = f.db.fleetDailyReport.findMany.mock.calls[0][0];
  expect(query).toMatchObject({ where: { reportDate: { gte: new Date('2026-11-01'), lte: new Date('2026-11-30') } }, orderBy: { id: sortDirection ?? 'asc' }, skip: 30, take: 30 });
  await f.service.exportRows({ month: '2026-11', page: 2, limit: 30, sortDirection }, actor);
  const exported = f.db.fleetDailyReport.findMany.mock.calls[1][0];
  expect(exported.where).toEqual(query.where); expect(exported.orderBy).toEqual({ id: sortDirection ?? 'asc' }); expect(exported).not.toHaveProperty('skip');
});
it('validates nested batches at the boundary and requires one month, unit and fresh identity per row', async () => {
  expect(await validate(plainToInstance(SaveDailyReportBatchDto, { month: '2026-11', rows: [dto()] }))).toEqual([]);
  for (const rows of [[], [{ ...dto(), actualHours: 'bad' }]]) expect((await validate(plainToInstance(SaveDailyReportBatchDto, { month: '2026-11', rows }))).length).toBeGreaterThan(0);
  const f = fixture(), other = { ...dto(), clientRequestId: '66666666-6666-4666-8666-666666666666' };
  await expect(f.service.saveBatch({ month: '2026-11', rows: Array.from({ length: 51 }, dto) }, actor)).rejects.toThrow('1 đến 50 dòng');
  expect(await validate(plainToInstance(SaveDailyReportBatchDto, { importSource: 'EXTERNAL_EXCEL', month: '2026-11', rows: Array.from({ length: 51 }, dto) }))).toEqual([]);
  for (const rows of [[dto(), dto()], [dto(), { ...other, managementUnitId: 11 }], [dto(), { ...other, reportDate: '2026-10-31' }], [dto(), { ...other, implementId: 8 }], [dto(), { ...other, submit: true }]]) await expect(f.service.saveBatch({ month: '2026-11', rows }, actor)).rejects.toThrow();
  expect(f.db.fleetDailyReport.create).not.toHaveBeenCalled();
});
it('rolls back every row and audit when a later batch row fails', async () => {
  const f = fixture(); f.db.catalogItem.findUnique.mockImplementation(async ({ where }) => where.id === 'missing' ? null : f.job);
  await expect(f.service.saveBatch({ month: '2026-11', rows: [dto(), { ...dto(), clientRequestId: '66666666-6666-4666-8666-666666666666', jobId: 'missing' }] }, actor)).rejects.toThrow('Dòng 2');
  expect(f.db.fleetDailyReport.create).toHaveBeenCalledTimes(1); expect(f.row()).toBeNull(); expect(f.audit).toHaveLength(0);
});
it('returns a committed identical retry without adding rows/audits and rejects changed content or a different actor', async () => {
  const f = fixture(), request = { month: '2026-11', rows: [dto()] };
  const saved = await f.service.saveBatch(request, actor);
  f.db.fleetDailyReport.findMany.mockResolvedValue(saved);
  expect(await f.service.saveBatch(request, actor)).toEqual(saved);
  expect(f.db.fleetDailyReport.create).toHaveBeenCalledTimes(1); expect(f.audit).toHaveLength(1);
  await expect(f.service.saveBatch({ ...request, rows: [{ ...dto(), notes: 'Nội dung khác' }] }, actor)).rejects.toThrow('nội dung khác');
  await expect(f.service.saveBatch(request, { ...actor, id: 2 })).rejects.toThrow('nội dung khác');
});
it('records Excel origin separately from user notes and replays the same draft', async () => {
  const f = fixture();
  f.db.operationalLocation.findMany.mockResolvedValue([{ id: 1, code: 'LO-7', name: 'Lô 7' }]);
  const request = { month: '2026-11', importSource: 'EXTERNAL_EXCEL' as const, rows: [{ ...dto(),
    operatorEmployeeId: 5, operatorName: 'Đội trưởng tài xế', notes: 'Ghi chú gốc', submit: false,
  }] };
  await expect(f.service.saveBatch({ ...request, rows: [{ ...request.rows[0], operatorName: 'Sai tên người vận hành' }] }, actor)).rejects.toThrow('thêm nhân viên');
  await expect(f.service.saveBatch({ ...request, rows: [{ ...request.rows[0], workLocation: 'Vị trí chưa đề xuất' }] }, actor)).rejects.toThrow('xác nhận Đề xuất thêm mới');
  const [saved] = await f.service.saveBatch(request, actor);
  expect(saved.status).toBe('DRAFT');
  expect(saved.displayCode).toMatch(/^\d{9,}$/);
  expect(saved.valuesJson).toMatchObject({ notes: 'Ghi chú gốc', importSource: 'EXTERNAL_EXCEL' });
  f.db.fleetDailyReport.findMany.mockResolvedValue([saved]);
  expect(await f.service.saveBatch(request, actor)).toEqual([saved]);
  expect(f.db.fleetDailyReport.create).toHaveBeenCalledTimes(1);
  await expect(f.service.saveBatch({ ...request, rows: [{ ...dto(), submit: true }] }, actor)).rejects.toThrow('chỉ lưu nháp');
});
it('suggests only previously entered names/locations and active depots of the authorized unit', async () => {
  const f = fixture();
  f.db.fleetDailyReport.findMany.mockResolvedValue([{ valuesJson: { operatorName: 'Tên thực tế', workLocation: 'Lô 7' } }, { valuesJson: { operatorName: 'Tên thực tế', workLocation: 'Bãi LP1' } }]);
  f.db.operationalLocation.findMany.mockResolvedValue([{ name: 'Bãi LP1', address: 'Địa chỉ thật' }]);
  const refs = await f.service.context(10, '2026-11-07', actor);
  expect(refs.operators).toEqual(['Tên thực tế']);
  expect(refs.workLocations).toEqual([{ name: 'Bãi LP1', address: 'Địa chỉ thật' }, { name: 'Lô 7', address: null }]);
  expect(f.db.fleetDailyReport.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { managementUnitId: 10, reportDate: { lte: new Date('2026-11-07') } }, take: 200 }));
  expect(f.db.operationalLocation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { active: true, complexCode: 'KOUN_MOM', OR: [{ enterpriseCode: 'LP1' }, { unitDepots: { some: { managementUnitId: 10 } } }] } }));
  await expect(f.service.context(10, '2026-11-07', { ...actor, role: Role.FARM_MANAGER })).rejects.toThrow('phạm vi');
  expect(f.db.operationalLocation.findMany).toHaveBeenCalledTimes(1);
});
it('splits the scoped asset lookups into primary machines and supplemental equipment', async () => {
  const f = fixture();
  f.db.agriculturalImplement.findMany.mockResolvedValue([
    { id: 32, assetGroup: null, vehicleType: { assetGroup: 'THIET_BI_PHU_TRO' } },
    { id: 33, assetGroup: 'TAI_SAN_KHAC', vehicleType: { assetGroup: 'MAY_NONG_NGHIEP' } },
  ]);
  const result = await f.service.context(10, '2026-11-07', actor);
  expect(result.assets.map(asset => asset.id)).toEqual([31]);
  expect(result.supplementalAssets).toEqual([{ id: 32, type: 'IMPLEMENT' }]);
  const groups = { in: ['MAY_CONG_TRINH', 'MAY_NONG_NGHIEP', 'XE_VAN_TAI_CONG_VU', 'THIET_BI_PHU_TRO'] };
  for (const model of [f.db.vehicle, f.db.agriculturalImplement]) {
    expect(model.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [
        { OR: [{ AND: [{ OR: expect.arrayContaining([expect.objectContaining({ managementUnitId: { in: [10] }, createdAt: { lt: expect.any(Date) } })]) }, { id: { notIn: [] } }] }, { id: { in: [] } }] },
        { OR: [{ assetGroup: groups }, { assetGroup: null, vehicleType: { assetGroup: groups } }] },
      ] },
    }));
  }
});

it('saves scoped group 4 equipment separately, supports clearing, and rejects it as a primary asset', async () => {
  const f = fixture();
  const implement = { id: 32, code: 'TB-32', name: 'Bộ kéo', managementUnitId: 11, assetGroup: 'THIET_BI_PHU_TRO' };
  f.db.agriculturalImplement.findUnique.mockResolvedValue(implement);
  await expect(f.service.save({ ...dto(), vehicleId: undefined, implementId: 32 }, actor)).rejects.toThrow('3 nhóm đầu');
  const input = { ...dto(), supplementalAssetKey: 'IMPLEMENT:32' };
  await expect(f.service.save(input, actor)).rejects.toThrow();
  await expect(f.service.save({ ...dto(), supplementalAssetKey: 'VEHICLE:31' }, actor)).rejects.toThrow('Thiết bị gắn/kéo theo xe');
  implement.managementUnitId = 10;
  const request = { month: '2026-11', rows: [input] };
  const [saved] = await f.service.saveBatch(request, actor);
  expect(saved).toMatchObject({ vehicleId: 31, implementId: null, valuesJson: { supplementalAssetKey: 'IMPLEMENT:32', supplementalAssetName: 'Bộ kéo', supplementalAssetCode: 'TB-32' } });
  f.db.fleetDailyReport.findMany.mockResolvedValueOnce([saved]).mockResolvedValueOnce([saved]);
  expect(await f.service.saveBatch(request, actor)).toEqual([saved]);
  await expect(f.service.saveBatch({ ...request, rows: [dto()] }, actor)).rejects.toThrow('nội dung khác');
  const cleared = await f.service.save({ ...input, expectedVersion: 1, supplementalAssetKey: null }, actor, saved.id);
  expect(cleared.valuesJson).not.toHaveProperty('supplementalAssetKey');
});

it('returns separate lists of active unit leaders and drivers for diary entry and Excel', async () => {
  const f = fixture();
  const leader = { id: 5, empCode: 'TX-5', fullName: 'Đội trưởng tài xế', position: 'Tài xế', isFleetDriver: true, isTeamLeader: true, status: 'Đang làm việc', complex: 'KOUN_MOM', team: 'XN Chuối LP1' };
  const employeeLeader = { ...leader, id: 6, empCode: 'NV-6', fullName: 'Nhân viên cơ giới', position: 'Đội trưởng Cơ giới thi công', isFleetDriver: false, isTeamLeader: false };
  const delegatedLeader = { ...leader, id: 10, empCode: 'NV-10', fullName: 'Nhân viên được phân công', position: 'Kế hoạch XN', isFleetDriver: false };
  const sample = { ...leader, id: 11, fullName: '[MẪU] Đội trưởng tài xế' };
  const mechanic = { ...leader, id: 12, position: 'Trưởng cơ giới XN', isFleetDriver: false, isTeamLeader: false };
  const designatedDriver = { ...leader, id: 13, empCode: 'TX-13', fullName: 'Công nhân vận hành', position: 'Công nhân', isTeamLeader: false, isFleetDriver: true, team: null, farm: 'LP1' };
  f.db.employeeRecord.findMany.mockResolvedValue([leader, employeeLeader, delegatedLeader, sample, mechanic, designatedDriver,
    { ...leader, id: 7, team: 'XN Chuối DP1' }, { ...leader, id: 8, isTeamLeader: false }, { ...leader, id: 9, status: 'Đã nghỉ việc' }]);
  const refs = await f.service.context(10, '2026-11-07', actor);
  expect(refs.teamLeaders.map(employee => employee.id)).toEqual([5]);
  expect(refs.operatorEmployees.map(employee => employee.id)).toEqual([5, 11, 13, 8]);
  expect(f.db.employeeRecord.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ OR: expect.arrayContaining([{ isFleetDriver: true }, { position: { contains: 'tài xế' } }]) }),
    select: expect.objectContaining({ farm: true }),
  }));
  for (const ineligible of [sample, mechanic, employeeLeader, delegatedLeader]) {
    f.db.employeeRecord.findUnique.mockResolvedValue(ineligible);
    await expect(f.service.save({ ...dto(), teamLeaderEmployeeId: ineligible.id }, actor)).rejects.toThrow('Chọn nhân viên làm đội trưởng');
  }
  expect(f.db.fleetDailyReport.create).not.toHaveBeenCalled();
  f.db.employeeRecord.findUnique.mockResolvedValue(leader);
  const saved = await f.service.save({ ...dto(), teamLeaderEmployeeId: leader.id, submit: true }, actor);
  expect(saved.valuesJson).toMatchObject({ teamLeaderEmployeeId: 5, teamLeaderName: leader.fullName });
});
it('submits without the removed actual-hours input and preserves the correct leader snapshot', async () => {
  const f = fixture();
  const saved = await f.service.save({...dto(),actualHours:undefined,submit:true},actor);
  expect(saved.valuesJson).toMatchObject({teamLeaderEmployeeId:5,teamLeaderName:'Đội trưởng tài xế',actualHours:null,operatingTotal:4});
  await expect(f.service.save({...dto(),clientRequestId:'66666666-6666-4666-8666-666666666666',teamLeaderEmployeeId:null,submit:true},actor)).rejects.toThrow('Chọn nhân viên làm đội trưởng');
});
it('counts meter hours across all rows even though the actual-hours column is no longer entered', () => {
  expect(() => assertDailyTotals({meterStart:100,meterEnd:116,operatingTotal:16,actualHours:null,idleHours:0}, [{meterType:'HOURS',valuesJson:{meterStart:116,meterEnd:132,operatingTotal:16,actualHours:null}}], 'HOURS')).toThrow('24 giờ');
});
it('checks duplicates only inside the authorized unit/day and returns no private employee/account data', async () => {
  const f = fixture();
  f.db.fleetDailyReport.findMany.mockResolvedValue([{id:7,vehicleId:31,implementId:null,valuesJson:{operatorName:'Người vận hành',jobName:'Việc đã nhập',notes:'Không cần trả'}}]);
  expect(await f.service.duplicates({date:'2026-11-07',managementUnitId:10,page:1,limit:30},actor)).toEqual([{id:7,reportDate:'2026-11-07',assetKey:'VEHICLE:31',operatorName:'Người vận hành',jobName:'Việc đã nhập'}]);
  expect(f.db.fleetDailyReport.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{managementUnitId:10,reportDate:new Date('2026-11-07')}}));
  f.db.fleetDailyReport.findMany.mockClear();
  await expect(f.service.duplicates({date:'2026-11-07',managementUnitId:10,page:1,limit:30},{...actor,role:Role.FARM_MANAGER})).rejects.toThrow('phạm vi');
  expect(f.db.fleetDailyReport.findMany).not.toHaveBeenCalled();
});
