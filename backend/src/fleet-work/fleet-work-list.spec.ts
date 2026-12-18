import { Role, Unit } from '@prisma/client';
import { FleetWorkService } from './fleet-work.service';
import { assignmentDisplayStatus, workBatchDisplayStatus, workBatchProgress, workDisplayStatus, workStillCounts } from './fleet-work-status';
import { FleetWorkBatchesService } from './fleet-work-batches.service';

it('exports all filtered work and their diaries without page slicing or changing normal list payloads', async () => {
  const slot = { active: true, reportable: true, startAt: new Date('2026-12-10T00:00:00Z'), endAt: new Date('2026-12-10T10:00:00Z') };
  const rows = [1, 2].map(id => ({ id, createdAt: slot.startAt, startAt: slot.startAt, endAt: slot.endAt, schedules: [slot],
    dailyReports: [{ status: 'DRAFT', reportDate: new Date('2026-12-10'), confirmedById: null, valuesJson: { actualOutput: id * 10, idleHours: 0 } }] }));
  const findMany = jest.fn(async args => args.where?.AND?.some((part: { id?: { in: number[] } }) => part.id?.in.length === 0) ? [] : rows);
  const db = { fleetWorkAssignment: { findMany }, operationalAuditLog: { findMany: jest.fn().mockResolvedValue([]) }, $transaction: jest.fn(async callback => callback(db)) };
  const service = new FleetWorkService(db as never);
  const query = { startAt: '2026-12-09T17:00:00Z', endAt: '2026-12-10T17:00:00Z', page: 2, limit: 1 };
  const result = await service.reportExport(query, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(result).toHaveLength(2);
  expect(result[1]).toMatchObject({ reports: [{ valuesJson: { actualOutput: 20, idleHours: 0 } }] });
  expect(findMany.mock.calls[1][0]).toMatchObject({ skip: 0, take: undefined, include: { dailyReports: { include: { createdBy: { select: { fullName: true } } } } } });
  await expect(service.reportExport(query, { id: 3, role: Role.FARM_MANAGER, unit: Unit.TOAN_KLH, permissionGroup: { isActive: true, permissions: {} } } as never)).rejects.toThrow('quyền');
  await expect(service.reportExport(query, { id: 3, role: Role.FARM_MANAGER, unit: Unit.TOAN_KLH, permissionGroup: { isActive: true, permissions: { workAssignments: ['view'] } } } as never)).rejects.toThrow('nhật ký');
  await expect(service.reportExport(query, { id: 3, role: Role.FARM_MANAGER, unit: Unit.TOAN_KLH, permissionGroup: { isActive: true, permissions: { workAssignments: ['view'], dailyReports: ['view'] } } } as never)).rejects.toThrow('xuất giao công việc');
});

it('loads the work batch requester and executor with their organizations', async () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const db = { fleetWorkBatch: { findMany } };
  await new FleetWorkBatchesService(db as never, {} as never).list({ planId: 12 }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ planId: 12 }), include: expect.objectContaining({
    managementUnit: { select: { name: true, complexCode: true, status: true } },
    plan: { select: { id: true, createdAt: true, title: true, extractionStatus: true, requestingEnterprise: { select: { name: true, parentCode: true, parentName: true } }, requestingUnit: { select: { name: true, complexCode: true } } } },
  }) }));
});

it.each([['DRAFT', false], ['REVISION_REQUESTED', false], ['SUBMITTED_ON_TIME', true], ['ACCEPTED', true]])('reports daily submission separately from schedule state: %s', async (status, submitted) => {
  const slot = { active: true, reportable: true, startAt: new Date('2026-11-15T17:00:00Z'), endAt: new Date('2026-11-16T10:00:00Z') };
  const reportDate = new Date('2026-11-16');
  const previousDate = new Date('2026-11-15');
  const findMany = jest.fn().mockResolvedValue([{
    id: 7, createdAt: reportDate, startAt: slot.startAt, endAt: slot.endAt, schedules: [slot],
    dailyReports: [{ status, reportDate, confirmedById: status === 'ACCEPTED' ? 1 : null }, { status: 'ACCEPTED', reportDate: previousDate, confirmedById: 1 }],
  }]);
  const db = { fleetWorkAssignment: { findMany, count: jest.fn().mockResolvedValue(1) }, operationalAuditLog: { findMany: jest.fn().mockResolvedValue([]) }, $transaction: (jobs: Promise<unknown>[]) => Promise.all(jobs) };
  const result = await new FleetWorkService(db as never).list({
    startAt: '2026-11-15T00:00:00+07:00', endAt: slot.endAt.toISOString(), page: 1, limit: 30,
  }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(result.items[0]).toMatchObject({ id: 7, scheduleActive: true, canAdjust: false, hasSubmittedReport: submitted, displayStatus: status === 'ACCEPTED' ? 'COMPLETED' : 'IN_PROGRESS' });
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

it('separates waiting for receipt, work in progress and daily completion independently of batch quantity', () => {
  const startAt = new Date('2026-12-10T07:00:00+07:00'), endAt = new Date('2026-12-12T00:00:00+07:00');
  const work = { schedules: [{ startAt, endAt, reportable: true }], dailyReports: [] };
  expect(assignmentDisplayStatus(work, false, '2026-12-10')).toBe('ASSIGNED');
  expect(assignmentDisplayStatus(work, true, '2026-12-10')).toBe('IN_PROGRESS');
  const completedDay = { ...work, dailyReports: [{ status: 'ACCEPTED' as const, confirmedById: 1, reportDate: new Date('2026-12-10') }] };
  expect(assignmentDisplayStatus(completedDay, true, '2026-12-10')).toBe('COMPLETED');
  expect(assignmentDisplayStatus(completedDay, true, '2026-12-11')).toBe('IN_PROGRESS');
  expect(workBatchDisplayStatus([completedDay], 20, 3)).toBe('ASSIGNED');
});

it('keeps approved work done before the planned start in batch progress', async () => {
  const db = {
    fleetWorkBatch: { findMany: jest.fn().mockResolvedValue([{ id: 12, managementUnit: { status: 'ACTIVE' }, createdAt: new Date(), startDate: new Date('2026-11-16'), targetQuantity: 13.75, assignments: [] }]) },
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


it('completes a batch only after an actual assignment, sufficient output and all diary days are confirmed', () => {
  const date = new Date('2026-12-09T00:00:00Z');
  const slot = { startAt: date, endAt: new Date('2026-12-09T10:00:00Z'), reportable: true };
  const accepted = { reportDate: date, status: 'ACCEPTED' as const, confirmedById: 1 };
  const work = { schedules: [slot], dailyReports: [accepted] };
  expect(workBatchDisplayStatus([], 0, 0)).toBe('PENDING_ASSIGNMENT');
  expect(workBatchDisplayStatus([{ schedules: [{ ...slot, reportable: false }], dailyReports: [] }], 0, 0)).toBe('PENDING_ASSIGNMENT');
  expect(workBatchDisplayStatus([work], 5, 4)).toBe('ASSIGNED');
  expect(workBatchDisplayStatus([work, { schedules: [slot], dailyReports: [] }], 5, 5)).toBe('ASSIGNED');
  expect(workBatchDisplayStatus([work, { ...work, dailyReports: [{ ...accepted, confirmedById: null }] }], 5, 5)).toBe('ASSIGNED');
  expect(workBatchDisplayStatus([work], 5, 5)).toBe('COMPLETED');
});
