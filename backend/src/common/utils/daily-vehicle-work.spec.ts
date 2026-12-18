import { VehicleStatus } from '@prisma/client';
import { dailyVehicleWorkWindow, withDailyVehicleWork } from './daily-vehicle-work';

it('uses 06:00 inclusive and 17:00 exclusive in local time', () => {
  expect(dailyVehicleWorkWindow(new Date('2026-11-06T22:59:59.999Z'))).toBeNull();
  expect(dailyVehicleWorkWindow(new Date('2026-11-06T23:00:00Z'))?.day).toBe('2026-11-07');
  expect(dailyVehicleWorkWindow(new Date('2026-11-07T09:59:59.999Z'))?.end.toISOString()).toBe('2026-11-07T10:00:00.000Z');
  expect(dailyVehicleWorkWindow(new Date('2026-11-07T10:00:00Z'))).toBeNull();
});

it('requires a schedule even for a vehicle whose stored status is active', async () => {
  const db = { fleetWorkSchedule: { findMany: jest.fn().mockResolvedValue([]) },
    vehicle: { findMany: jest.fn() }, operationalAuditLog: { findMany: jest.fn().mockResolvedValue([]) } };
  const vehicles = [{ id: 1, status: VehicleStatus.HOAT_DONG }, { id: 2, status: VehicleStatus.CHO_PHAN_CONG }];
  const active = await withDailyVehicleWork(db as never, vehicles, new Date('2026-11-07T09:55:00Z'));
  expect(active.map(vehicle => vehicle.dailyWorkUntil)).toEqual([null, null]);
  expect(db.operationalAuditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ action: 'VEHICLE_DAILY_WORK_ENDED' }) }));
  expect(db.vehicle.findMany).not.toHaveBeenCalled();
});

it('uses committed active schedules for the current working day before a diary exists and follows rescheduling', async () => {
  const now = new Date('2026-11-07T02:00:00Z');
  const findMany = jest.fn().mockResolvedValue([{ createdAt: now, assignment: { vehicleId: 1 } }]);
  const db = {
    fleetWorkSchedule: { findMany }, operationalAuditLog: { findMany: jest.fn().mockResolvedValue([]) },
    vehicle: { findMany: jest.fn().mockResolvedValue([{ id: 1 }]) }, fleetDailyReport: { findMany: jest.fn() },
  };
  const vehicles = [{ id: 1, status: VehicleStatus.CHO_PHAN_CONG }];
  expect((await withDailyVehicleWork(db as never, vehicles, now))[0].dailyWorkUntil?.toISOString()).toBe('2026-11-07T10:00:00.000Z');
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
    active: true, startAt: { lt: new Date('2026-11-07T10:00:00Z') }, endAt: { gt: new Date('2026-11-06T23:00:00Z') },
    assignment: { OR: [{ vehicleId: { in: [1] } }, { snapshotJson: { path: '$.supplementalAssetKey', string_starts_with: 'VEHICLE:' } }] },
  } }));
  expect(db.fleetDailyReport.findMany).not.toHaveBeenCalled();
  findMany.mockResolvedValue([]);
  expect((await withDailyVehicleWork(db as never, vehicles, now))[0].dailyWorkUntil).toBeNull();
});

it('preserves later stops, technical blockers and rental pauses despite a daily assignment', async () => {
  const createdAt = new Date('2026-11-07T01:00:00Z');
  const db = {
    fleetWorkSchedule: { findMany: jest.fn().mockResolvedValue([1, 2, 3].map(id => ({ createdAt, assignment: { vehicleId: id } }))) },
    operationalAuditLog: { findMany: jest.fn().mockResolvedValue([{ entityId: 1, action: 'VEHICLE_DAILY_WORK_ENDED', createdAt: new Date('2026-11-07T02:00:00Z'), newValue: {} }]) },
    vehicle: { findMany: jest.fn().mockResolvedValue([{ id: 2 }]) },
  };
  const vehicles = [1, 2, 3, 4, 5].map(id => ({ id, status: id === 4 ? VehicleStatus.SUA_CHUA : VehicleStatus.CHO_PHAN_CONG, rentalState: id === 5 ? 'PAUSED' : null }));
  const result = await withDailyVehicleWork(db as never, vehicles, new Date('2026-11-07T03:00:00Z'));
  expect(result.map(row => !!row.dailyWorkUntil)).toEqual([false, true, false, false, false]);
  expect(db.vehicle.findMany.mock.calls[0][0].where).toMatchObject({ id: { in: [2, 3] }, unavailability: { none: expect.any(Object) } });
  expect(db.vehicle.findMany.mock.calls[0][0].where).not.toHaveProperty('workshopRequests');
  expect(db.fleetWorkSchedule.findMany.mock.calls[0][0].where.assignment.OR[0].vehicleId.in).toEqual([1, 2, 3]);
  expect((await withDailyVehicleWork(db as never, vehicles, new Date('2026-11-07T10:00:00Z'))).every(row => row.dailyWorkUntil == null)).toBe(true);
});

it('marks an additional Other vehicle working only while its shared schedule is active', async () => {
  const db = { fleetWorkSchedule: { findMany: jest.fn().mockResolvedValue([{ createdAt: new Date('2026-11-07T01:00:00Z'), assignment: { vehicleId: 1, snapshotJson: { supplementalAssetKey: 'VEHICLE:2' } } }]) }, operationalAuditLog: { findMany: jest.fn().mockResolvedValue([]) }, vehicle: { findMany: jest.fn().mockResolvedValue([{ id: 2 }]) } };
  const vehicles = [{ id: 2, status: VehicleStatus.CHO_PHAN_CONG }];
  expect((await withDailyVehicleWork(db as never, vehicles, new Date('2026-11-07T02:00:00Z')))[0].dailyWorkUntil).toBeTruthy();
  db.fleetWorkSchedule.findMany.mockResolvedValue([]);
  expect((await withDailyVehicleWork(db as never, vehicles, new Date('2026-11-07T02:00:00Z')))[0].dailyWorkUntil).toBeNull();
});
