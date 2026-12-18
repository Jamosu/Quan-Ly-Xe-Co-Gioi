import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MaintenanceMetric, Role, Unit } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MaintenanceService } from './maintenance.service';
import { ImplementMaintenanceMeterDto } from './dto/implement-maintenance-meter.dto';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const standards = [
  { id: 1, vehicleTypeId: 48, metric: MaintenanceMetric.ENGINE_HOUR, isDefault: true, repeatAfterMax: true, milestones: [{ id: 1, meterValue: 250, label: '250 giờ' }], warningPercent: 80, explanationPercent: 110 },
  { id: 2, vehicleTypeId: 48, metric: MaintenanceMetric.ODOMETER_KM, isDefault: true, repeatAfterMax: true, milestones: [{ id: 2, meterValue: 5000, label: '5000 km' }], warningPercent: 80, explanationPercent: 110 },
];
const database = () => {
  const db = {
    maintenanceStandard: { findMany: jest.fn().mockResolvedValue(standards) },
    vehicle: { findUnique: jest.fn().mockResolvedValue({ id: 10, code: 'TEST', unit: Unit.KOUN_MOM, vehicleTypeId: 6, maintenanceHourStandard: standards[0], maintenanceKmStandard: standards[1], totalMachineHours: 200, odoKm: 0 }), update: jest.fn().mockResolvedValue({}) },
    agriculturalImplement: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue({ id: 20, code: 'NC', unit: Unit.KOUN_MOM, totalMachineHours: null, odoKm: null }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    maintenanceOccurrence: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockImplementation(async ({ create }) => ({ id: create.milestoneId, ...create })) },
    operationalAuditLog: { create: jest.fn().mockResolvedValue({}) },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(async (callback) => callback(db));
  const alerts = { emit: jest.fn(), resolveByDedupeKey: jest.fn() };
  return { db, alerts, service: new MaintenanceService(db as any, alerts as any, {} as any) };
};

it('uses both global metrics for a legacy or unclassified vehicle, preferring a type-specific override', async () => {
  const { db, service } = database();
  expect((await service.appliedStandards(6)).map((item) => item.id)).toEqual([1, 2]);
  db.maintenanceStandard.findMany.mockResolvedValueOnce([{ ...standards[0], id: 3, vehicleTypeId: 6, isDefault: false }, ...standards]);
  expect((await service.appliedStandards(6)).map((item) => item.id)).toEqual([3, 2]);
  expect((await service.appliedStandards(null)).map((item) => item.id)).toEqual([1, 2]);
});

it('synchronizes both meter sets and combines their alert tiers without inventing earlier cycles', async () => {
  const { db, service } = database();
  db.vehicle.findUnique.mockResolvedValueOnce({ id: 10, code: 'TEST', unit: Unit.KOUN_MOM, vehicleTypeId: 6, maintenanceHourStandard: standards[0], maintenanceKmStandard: standards[1], totalMachineHours: 200, odoKm: 12000 });
  const result = await service.refreshVehicleOccurrences(10);
  expect(result.standards).toHaveLength(2);
  expect(db.maintenanceOccurrence.upsert).toHaveBeenCalledTimes(2);
  expect(db.maintenanceOccurrence.upsert.mock.calls.map(([input]) => input.create.cycleIndex)).toEqual([0, 2]);
  expect(db.vehicle.update).toHaveBeenCalledWith({ where: { id: 10 }, data: { alertTier: 'AMBER' } });
});

it('confirms reached milestones on profile release and preserves the other meter warning', async () => {
  const { db, alerts, service } = database();
  const completedAt = new Date('2026-12-13T01:00:00Z');
  db.vehicle.findUnique.mockResolvedValueOnce({ totalMachineHours: 250, odoKm: 4500,
    maintenanceHourStandard: standards[0], maintenanceKmStandard: standards[1] } as any);

  await expect(service.confirmDueOnProfileRelease(db as never, 10, actor.id, completedAt, 'Đã bảo dưỡng'))
    .resolves.toMatchObject({ alertTier: 'AMBER' });
  expect(db.maintenanceOccurrence.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ dueMeter: 250, status: 'COMPLETED', completedAt }) }));
  expect(db.maintenanceOccurrence.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ dueMeter: 5000, status: 'UPCOMING', alertTier: 'AMBER' }) }));
  expect(alerts.resolveByDedupeKey).toHaveBeenCalledWith('MAINTENANCE:OCCURRENCE:1', db);
  expect(db.vehicle.update).toHaveBeenCalledWith({ where: { id: 10 }, data: { alertTier: 'AMBER', hoursSinceLastService: 0 } });
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'VEHICLE_MAINTENANCE_CONFIRMED',
    actorId: actor.id, reason: 'Đã bảo dưỡng', newValue: { occurrences: [{ id: 1, metric: 'ENGINE_HOUR', dueMeter: 250 }], totalMachineHours: 250, odoKm: 4500 } }) });
});

it('preserves scheduled work while updating meter progress', async () => {
  const { db, service } = database();
  db.maintenanceOccurrence.findUnique.mockResolvedValueOnce({ status: 'SCHEDULED' });
  await service.refreshVehicleOccurrences(10);
  expect(db.maintenanceOccurrence.upsert.mock.calls[0][0].update.status).toBe('SCHEDULED');
});

it('starts the next repeating cycle when selected exactly at the maximum milestone', async () => {
  const { db, service } = database();
  db.vehicle.findUnique.mockResolvedValueOnce({ id: 10, code: 'TEST', unit: Unit.KOUN_MOM, maintenanceHourStandard: standards[0], maintenanceKmStandard: null, maintenanceHourStartMeter: 250, totalMachineHours: 250, odoKm: 0 } as any);
  await service.refreshVehicleOccurrences(10);
  expect(db.maintenanceOccurrence.upsert).toHaveBeenCalledTimes(1);
  expect(db.maintenanceOccurrence.upsert.mock.calls[0][0].create).toMatchObject({ cycleIndex: 1, previousDueMeter: 250, dueMeter: 500, progressPercent: 0 });
});

it('starts a replacement at the current reading without inventing overdue milestones', async () => {
  const { db, service } = database();
  const hourSet = { ...standards[0], milestones: [{ id: 10, meterValue: 50 }, { id: 11, meterValue: 250 }, { id: 12, meterValue: 1000 }] };
  db.vehicle.findUnique.mockResolvedValueOnce({ id: 10, code: 'TEST', unit: Unit.KOUN_MOM, maintenanceHourStandard: hourSet, maintenanceKmStandard: null, maintenanceHourStartMeter: 950, totalMachineHours: 960, odoKm: 0 } as any);
  await service.refreshVehicleOccurrences(10);
  expect(db.maintenanceOccurrence.upsert).toHaveBeenCalledTimes(1);
  expect(db.maintenanceOccurrence.upsert.mock.calls[0][0].create).toMatchObject({ dueMeter: 1000, previousDueMeter: 950, alertTier: 'GREEN', progressPercent: 20 });
});

it('keeps cancelled occurrences closed without reissuing an alert', async () => {
  const { db, alerts, service } = database();
  db.maintenanceOccurrence.findUnique.mockResolvedValueOnce({ id: 1, status: 'CANCELLED' });
  await service.refreshVehicleOccurrences(10);
  expect(db.maintenanceOccurrence.upsert).toHaveBeenCalledTimes(1);
  expect(alerts.emit).not.toHaveBeenCalled();
  expect(db.vehicle.update).toHaveBeenCalledWith({ where: { id: 10 }, data: { alertTier: 'GREEN' } });
});

it('resumes only reminders paused by a prior selection when that set is selected again', async () => {
  const { db, service } = database();
  db.maintenanceOccurrence.findUnique.mockResolvedValueOnce({ id: 1, status: 'CANCELLED', pausedBySelection: true });
  await service.refreshVehicleOccurrences(10);
  expect(db.maintenanceOccurrence.upsert.mock.calls[0][0].update).toMatchObject({ status: 'UPCOMING', pausedBySelection: false });
});

it('restricts schedules and equipment waiting for readings to the operational actor unit', async () => {
  const { db, service } = database();
  await service.getUpcomingSchedule({ ...actor, role: Role.FARM_MANAGER });
  expect(db.maintenanceOccurrence.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: [{ OR: [{ vehicle: { unit: Unit.KOUN_MOM } }, { implement: { unit: Unit.KOUN_MOM } }] }] }) }));
  expect(db.agriculturalImplement.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: [{ unit: Unit.KOUN_MOM }] }) }));
  await service.getUpcomingSchedule({ ...actor, id: 12, role: Role.DRIVER });
  expect(db.agriculturalImplement.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: [{ currentVehicle: { is: { OR: [{ defaultDriverId: 12 }, { secondaryDriverId: 12 }, { assignedUsers: { some: { id: 12 } } }] } } }] }) }));
});

it('keeps equipment with unknown meters waiting and does not turn missing meters into zero', async () => {
  const { db, service } = database();
  await service.refreshImplementOccurrences(20);
  expect(db.maintenanceOccurrence.upsert).not.toHaveBeenCalled();
  db.agriculturalImplement.findUnique.mockResolvedValueOnce({ id: 20, code: 'NC', unit: Unit.KOUN_MOM, totalMachineHours: 0, odoKm: null });
  await service.refreshImplementOccurrences(20);
  expect(db.maintenanceOccurrence.upsert).toHaveBeenCalledTimes(1);
  expect(db.maintenanceOccurrence.upsert.mock.calls[0][0].where).toEqual({ implementId_milestoneId_cycleIndex: { implementId: 20, milestoneId: 1, cycleIndex: 0 } });
});


it('validates equipment meters, role and concurrent writes, saving an audit only for a successful update', async () => {
  const { db, service } = database();
  await expect(service.updateImplementMeters(20, { totalMachineHours: 1 }, { ...actor, role: Role.DRIVER })).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.updateImplementMeters(20, {}, actor)).rejects.toBeInstanceOf(BadRequestException);
  db.agriculturalImplement.findUnique.mockResolvedValueOnce({ id: 20, code: 'NC', unit: Unit.KOUN_MOM, totalMachineHours: 100, odoKm: null });
  await expect(service.updateImplementMeters(20, { totalMachineHours: 99 }, actor)).rejects.toBeInstanceOf(BadRequestException);
  db.agriculturalImplement.updateMany.mockResolvedValueOnce({ count: 0 });
  await expect(service.updateImplementMeters(20, { totalMachineHours: 1 }, actor)).rejects.toBeInstanceOf(BadRequestException);
  expect(db.operationalAuditLog.create).not.toHaveBeenCalled();
  await service.updateImplementMeters(20, { totalMachineHours: 1 }, actor);
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 1, action: 'IMPLEMENT_METERS_UPDATED' }) }));
});

it.each([null, -1, 'invalid', Infinity])('rejects invalid meter input %s at the API boundary', async (value) => {
  const dto = plainToInstance(ImplementMaintenanceMeterDto, { totalMachineHours: value });
  expect((await validate(dto)).length).toBeGreaterThan(0);
});
