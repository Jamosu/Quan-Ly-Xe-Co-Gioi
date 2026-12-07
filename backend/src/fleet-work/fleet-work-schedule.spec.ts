import { scheduledForDay } from './fleet-work-schedule';
import { FleetWorkService } from './fleet-work.service';
import { Role, Unit } from '@prisma/client';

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
