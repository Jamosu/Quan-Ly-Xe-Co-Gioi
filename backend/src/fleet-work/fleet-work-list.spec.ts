import { Role, Unit } from '@prisma/client';
import { FleetWorkService } from './fleet-work.service';
import { workBatchProgress, workDisplayStatus, workStillCounts } from './fleet-work-status';
import { FleetWorkBatchesService } from './fleet-work-batches.service';

it('loads the work batch requester and executor with their organizations', async () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const db = { fleetWorkBatch: { findMany } };
  await new FleetWorkBatchesService(db as never, {} as never).list({ planId: 12 }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ planId: 12 }), include: expect.objectContaining({
    managementUnit: { select: { name: true, complexCode: true } },
    plan: { select: { id: true, createdAt: true, title: true, requestingEnterprise: { select: { name: true, parentCode: true, parentName: true } }, requestingUnit: { select: { name: true, complexCode: true } } } },
  }) }));
});

it.each([['DRAFT', false], ['REVISION_REQUESTED', false], ['SUBMITTED_ON_TIME', true], ['ACCEPTED', true]])('reports daily submission separately from schedule state: %s', async (status, submitted) => {
  const slot = { active: true, reportable: true, startAt: new Date('2026-11-15T17:00:00Z'), endAt: new Date('2026-11-16T10:00:00Z') };
  const reportDate = new Date('2026-11-16');
  const previousDate = new Date('2026-11-15');
  const findMany = jest.fn().mockResolvedValue([{
    id: 7, createdAt: reportDate, schedules: [slot],
    dailyReports: [{ status, reportDate, confirmedById: status === 'ACCEPTED' ? 1 : null }, { status: 'ACCEPTED', reportDate: previousDate, confirmedById: 1 }],
  }]);
  const db = { fleetWorkAssignment: { findMany, count: jest.fn().mockResolvedValue(1) }, $transaction: (jobs: Promise<unknown>[]) => Promise.all(jobs) };
  const result = await new FleetWorkService(db as never).list({
    startAt: '2026-11-15T00:00:00+07:00', endAt: slot.endAt.toISOString(), page: 1, limit: 30,
  }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(result.items[0]).toMatchObject({ id: 7, scheduleActive: true, hasSubmittedReport: submitted, displayStatus: status === 'ACCEPTED' ? 'COMPLETED' : 'ASSIGNED' });
  expect(result.items[0]).not.toHaveProperty('dailyReports');
  expect(findMany.mock.calls[0][0].include.dailyReports).toEqual({
    select: { status: true, reportDate: true, confirmedById: true },
  });
});

it('requires approval on every Bangkok work date and excludes withdrawn schedules with no diary', () => {
  const lateShift = { startAt: new Date('2026-11-16T19:00:00+07:00'), endAt: new Date('2026-11-17T00:00:00+07:00'), reportable: true };
  const nextShift = { startAt: new Date('2026-11-17T07:00:00+07:00'), endAt: new Date('2026-11-17T12:00:00+07:00'), reportable: true };
  const report = { status: 'ACCEPTED' as const, confirmedById: 1, reportDate: new Date('2026-11-16') };
  const next = { ...report, reportDate: new Date('2026-11-17') };
  expect(workDisplayStatus({ dailyReports: [report], schedules: [lateShift, nextShift] })).toBe('ASSIGNED');
  expect(workDisplayStatus({ dailyReports: [report, next], schedules: [lateShift, nextShift] })).toBe('COMPLETED');
  expect(workDisplayStatus({ dailyReports: [report, { ...next, confirmedById: null }], schedules: [lateShift, nextShift] })).toBe('ASSIGNED');
  expect(workDisplayStatus({ dailyReports: [report], schedules: [lateShift, { ...nextShift, reportable: false }] })).toBe('COMPLETED');
  expect(workStillCounts({ dailyReports: [], schedules: [{ ...nextShift, reportable: false }] })).toBe(false);
});

it('keeps approved work done before the planned start in batch progress', async () => {
  const db = {
    fleetWorkBatch: { findMany: jest.fn().mockResolvedValue([{ id: 12, createdAt: new Date(), startDate: new Date('2026-11-16'), targetQuantity: 13.75 }]) },
    fleetDailyReport: { findMany: jest.fn().mockResolvedValue([
      { assignment: { batchId: 12 }, reportDate: new Date('2026-11-15'), status: 'ACCEPTED', confirmedById: 1, valuesJson: { actualOutput: 2 } },
      { assignment: { batchId: 12 }, reportDate: new Date('2026-11-15'), status: 'SUBMITTED_ON_TIME', confirmedById: null, valuesJson: { actualOutput: 3 } },
    ]) },
  };
  const [batch] = await new FleetWorkBatchesService(db as never, {} as never).list({}, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(batch).toMatchObject({ acceptedQuantity: 2, pendingQuantity: 3, remainingQuantity: 11.75 });
  expect(batch.progress).toBeCloseTo(14.55, 2);
  expect(workBatchProgress(10, 0).progress).toBe(0);
  expect(workBatchProgress(10, 11).progress).toBeCloseTo(110);
  expect(workBatchProgress(0, 2).progress).toBeNull();
});
