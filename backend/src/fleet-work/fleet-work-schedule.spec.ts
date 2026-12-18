import { scheduledForDay } from './fleet-work-schedule';
import { FleetWorkService } from './fleet-work.service';
import { Role, Unit } from '@prisma/client';
import { FleetWorkBatchesService } from './fleet-work-batches.service';

it('keeps archived report days available without returning an obsolete future reservation', () => {
  const old = { startAt: new Date('2026-11-10T00:00:00Z'), endAt: new Date('2026-11-12T10:00:00Z') };
  const task = { ...old, schedules: [
    { ...old, active: false, reportable: false },
    { startAt: old.startAt, endAt: new Date('2026-11-10T06:00:00Z'), active: false, reportable: true },
  ] };
  expect(scheduledForDay(task, '2026-11-10')).toMatchObject({ endAt: new Date('2026-11-10T06:00:00Z'), scheduleActive: false });
  expect(() => scheduledForDay(task, '2026-11-11')).toThrow('Ngày báo cáo');
});
it('uses local day boundaries and an active extension while retaining old slots for audit', () => {
  const task = { startAt: new Date('2026-11-10T17:00:00Z'), endAt: new Date('2026-11-11T01:00:00Z'), schedules: [
    { startAt: new Date('2026-11-10T17:00:00Z'), endAt: new Date('2026-11-11T04:00:00Z'), active: true, reportable: true },
    { startAt: new Date('2026-11-10T17:00:00Z'), endAt: new Date('2026-11-11T01:00:00Z'), active: false, reportable: true },
  ] };
  expect(scheduledForDay(task, '2026-11-11').endAt.toISOString()).toBe('2026-11-11T04:00:00.000Z');
  expect(() => scheduledForDay(task, '2026-11-10')).toThrow('Ngày báo cáo');
});
it('reads the original grouped schedule audit without rewriting stored history', async () => {
  const row = { id: 2, continuationOfId: 1, snapshotJson: { assetCode: 'XE-1' }, startAt: '2026-11-11T00:00:00Z', endAt: '2026-11-11T04:00:00Z' };
  const audit = { id: 4, action: 'FLEET_WORK_RESCHEDULE', reason: 'Dời phần còn lại.', newValue: { assignmentId: 1, schedules: [row] } };
  const db = { fleetWorkAssignment: { findUnique: jest.fn().mockResolvedValue({ id: 1, managementUnitId: 10 }) }, driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ id: 10, status: 'ACTIVE' }) }, operationalAuditLog: { findMany: jest.fn().mockResolvedValue([audit]) } };
  const history = await new FleetWorkService(db as never).history(1, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM });
  expect(history[0].newValue).toMatchObject({ ...row, assignmentId: 1 });
  expect(audit.newValue).not.toHaveProperty('snapshotJson');
});

it.each(['received', 'previous-version-receipt', 'draft', 'completed'])(
  'blocks both direct updates and legacy rescheduling before any write for %s work', async state => {
    const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
    const input = { clientRequestId: '55555555-5555-4555-8555-555555555555', managementUnitId: 10,
      driverEmployeeId: 5, vehicleId: 31, jobId: 'job', title: 'Việc trong ngày', workLocation: 'Lô 1',
      startAt: '2026-12-10T07:00:00+07:00', endAt: '2026-12-10T17:00:00+07:00', expectedVersion: 2, notes: 'Chỉ sửa ghi chú' };
    const receipt = { entityId: 1, createdAt: new Date(), newValue: { assignmentVersion: state === 'received' ? 2 : 1, driverEmployeeId: 5 } };
    const report = { status: state === 'completed' ? 'ACCEPTED' : 'DRAFT', confirmedById: state === 'completed' ? 1 : null };
    const db = {
      $queryRaw: jest.fn(), $transaction: jest.fn(),
      driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ id: 10, status: 'ACTIVE' }) },
      fleetWorkAssignment: { findUnique: jest.fn().mockResolvedValue({ ...input, id: 1, version: 2, batchId: null, snapshotJson: {} }), updateMany: jest.fn(), create: jest.fn() },
      fleetWorkSchedule: { count: jest.fn().mockResolvedValue(1), updateMany: jest.fn(), create: jest.fn() },
      fleetDailyReport: { findMany: jest.fn().mockResolvedValue(state.includes('receipt') || state === 'received' ? [] : [report]) },
      operationalAuditLog: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue(state.includes('receipt') || state === 'received' ? [receipt] : []), create: jest.fn() },
    };
    db.$transaction.mockImplementation(fn => fn(db));
    const work = new FleetWorkService(db as never), batches = new FleetWorkBatchesService(db as never, work);
    await expect(work.save(input, actor, 1)).rejects.toThrow('không được điều chỉnh');
    for (const preview of [true, false]) await expect(batches.reschedule({ reason: 'Dời lịch', preview,
      items: [{ id: 1, expectedVersion: 2, clientRequestId: input.clientRequestId, startAt: input.startAt, endAt: input.endAt }],
    }, actor)).rejects.toThrow('không được điều chỉnh');
    expect(db.$queryRaw).toHaveBeenCalled();
    expect(db.fleetWorkAssignment.updateMany).not.toHaveBeenCalled();
    expect(db.fleetWorkAssignment.create).not.toHaveBeenCalled();
    expect(db.fleetWorkSchedule.updateMany).not.toHaveBeenCalled();
    expect(db.fleetWorkSchedule.create).not.toHaveBeenCalled();
    expect(db.operationalAuditLog.create).not.toHaveBeenCalled();
  },
);
