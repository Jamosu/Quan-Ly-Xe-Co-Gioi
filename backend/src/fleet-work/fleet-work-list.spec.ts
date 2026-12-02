import { Role, Unit } from '@prisma/client';
import { FleetWorkService } from './fleet-work.service';
import { FleetWorkBatchesService } from './fleet-work-batches.service';

it('loads the work batch requester and executor with their organizations', async () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const db = { fleetWorkBatch: { findMany } };
  await new FleetWorkBatchesService(db as never, {} as never).list({}, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ include: expect.objectContaining({
    managementUnit: { select: { name: true, complexCode: true } },
    plan: { select: { title: true, requestingEnterprise: { select: { name: true, parentCode: true, parentName: true } }, requestingUnit: { select: { name: true, complexCode: true } } } },
  }) }));
});

it.each([['DRAFT', false], ['REVISION_REQUESTED', false], ['SUBMITTED_ON_TIME', true], ['ACCEPTED', true]])('reports daily submission separately from schedule state: %s', async (status, submitted) => {
  const slot = { active: true, startAt: new Date('2026-11-15T17:00:00Z'), endAt: new Date('2026-11-16T10:00:00Z') };
  const db = { fleetWorkAssignment: { findMany: jest.fn().mockResolvedValue([{ id: 7, schedules: [slot], dailyReports: [{ status }] }]), count: jest.fn().mockResolvedValue(1) }, $transaction: (jobs: Promise<any>[]) => Promise.all(jobs) };
  const result = await new FleetWorkService(db as never).list({ startAt: slot.startAt.toISOString(), endAt: slot.endAt.toISOString(), page: 1, limit: 30 }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(result.items[0]).toMatchObject({ id: 7, scheduleActive: true, hasSubmittedReport: submitted });
  expect(result.items[0]).not.toHaveProperty('dailyReports');
  expect(db.fleetWorkAssignment.findMany.mock.calls[0][0].include.dailyReports).toEqual({ where: { reportDate: new Date('2026-11-16') }, select: { status: true } });
});
