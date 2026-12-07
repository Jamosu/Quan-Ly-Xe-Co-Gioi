import { Role, Unit } from '@prisma/client';
import { FleetWorkService, dailyWorkPeriod } from './fleet-work.service';
import { requestPermission } from '../permissions/permission-catalog';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const query = { startAt: '2026-11-14T00:00:00+07:00', endAt: '2026-11-15T00:00:00+07:00', page: 1, limit: 1 };
it('allows a local day ending at midnight and rejects automatic multi-day reservations', () => {
  expect(dailyWorkPeriod({ startAt: query.startAt, endAt: query.endAt }).endAt.toISOString()).toBe('2026-11-14T17:00:00.000Z');
  expect(() => dailyWorkPeriod({ startAt: query.startAt, endAt: '2026-11-15T00:01:00+07:00' })).toThrow('Tiếp tục');
});
it('uses the existing view/create permission for resources and manual continuation', () => {
  for (const path of ['/fleet-work/resources', '/fleet-work/continuations']) expect(requestPermission(path, 'GET')).toEqual({ screens: ['workAssignments'], action: 'view' });
  expect(requestPermission('/fleet-work', 'POST')).toEqual({ screens: ['workAssignments'], action: 'create' });
});
it('returns unpaginated active reservations and retains scope and local-day boundaries', async () => {
  const assignments = [{ id: 1, vehicleId: 31, driverEmployeeId: 5, title: 'Việc 1', snapshotJson: {}, vehicle: { assetGroup: 'MAY_CONG_TRINH' }, schedules: [{ startAt: new Date(query.startAt), endAt: new Date(query.endAt) }] }];
  const db: any = { fleetWorkAssignment: { findMany: jest.fn().mockResolvedValue(assignments) } };
  const service = new FleetWorkService(db);
  jest.spyOn(service, 'context').mockResolvedValue({ units: [{ id: 10 }], assets: [], drivers: [], otherAssets: [], jobs: [] } as never);
  const result = await service.resources(query, actor);
  expect(result.assignments).toHaveLength(1);
  expect(result.assignments[0].primaryAsset).toBe(true);
  const args = db.fleetWorkAssignment.findMany.mock.calls[0][0];
  expect(args).not.toHaveProperty('take');
  expect(args.where.managementUnitId).toEqual({ in: [10] });
  expect(args.where.schedules.some).toMatchObject({ active: true, startAt: { lt: new Date(query.endAt) }, endAt: { gt: new Date(query.startAt) } });
});
it('shows only the latest unfinished continuation, preserves confirmed cumulative output, and writes nothing', async () => {
  const parent = { id: 1, continuationOfId: null, batchId: null, startAt: new Date('2026-11-11T00:00:00Z'), endAt: new Date('2026-11-11T10:00:00Z'), plannedQuantity: 10, schedules: [{ active: true }], dailyReports: [{ valuesJson: { actualOutput: 2 } }] };
  const child = { ...parent, id: 2, continuationOfId: 1, startAt: new Date('2026-11-12T00:00:00Z'), endAt: new Date('2026-11-12T10:00:00Z'), plannedQuantity: 8, dailyReports: [{ valuesJson: { actualOutput: 3 } }] };
  const db: any = { fleetWorkAssignment: { findMany: jest.fn().mockResolvedValue([parent, child]), create: jest.fn() } };
  const result = await new FleetWorkService(db).continuations(query, actor);
  expect(result).toHaveLength(1); expect(result[0]).toMatchObject({ id: 2, acceptedQuantity: 5, remainingQuantity: 5 });
  expect(db.fleetWorkAssignment.create).not.toHaveBeenCalled();
  expect(db.fleetWorkAssignment.findMany.mock.calls[0][0].include.dailyReports.where).toMatchObject({ status: 'ACCEPTED', confirmedById: { not: null } });
});
