import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role, Unit } from '@prisma/client';
import { MaintenanceService } from './maintenance.service';

jest.mock('../common/utils/management-scope', () => ({ scopedManagementUnitIds: jest.fn().mockResolvedValue([20]) }));
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const setup = () => {
  const db = {
    $queryRaw: jest.fn(), $transaction: jest.fn(),
    vehicle: { findFirst: jest.fn().mockResolvedValue({ id: 10 }), findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 10, maintenanceHourStandardId: 1, maintenanceKmStandardId: 2, totalMachineHours: 950, odoKm: 5000 }), findUnique: jest.fn(), update: jest.fn() },
    maintenanceStandard: { findUnique: jest.fn().mockImplementation(async ({ where }) => ({ id: where.id, vehicleTypeId: null, status: 'ACTIVE', metric: where.id === 2 ? 'ODOMETER_KM' : 'ENGINE_HOUR' })) },
    maintenanceOccurrence: { findMany: jest.fn().mockResolvedValue([{ id: 50 }]), updateMany: jest.fn() },
    operationalAuditLog: { create: jest.fn() },
  };
  db.$transaction.mockImplementation(async callback => callback(db));
  const alerts = { resolveByDedupeKey: jest.fn() };
  const service = new MaintenanceService(db as any, alerts as any, {} as any);
  jest.spyOn(service, 'getVehicleMaintenanceSummary').mockResolvedValue({ mode: 'STANDARD' } as any);
  return { db, alerts, service };
};
it('replaces only the hour selection, preserves km/counters, and archives only occurrences without a record', async () => {
  const { db, alerts, service } = setup();
  await service.setVehicleStandards(10, { hourStandardId: 3, kmStandardId: 2 }, actor);
  expect(db.vehicle.update).toHaveBeenCalledWith({ where: { id: 10 }, data: { maintenanceHourStandardId: 3, maintenanceKmStandardId: 2, maintenanceHourStartMeter: 950 } });
  expect(db.maintenanceOccurrence.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ standardId: { notIn: [3, 2] }, records: { none: {} }, workshopRequests: { none: {} } }) }));
  expect(db.maintenanceOccurrence.updateMany).toHaveBeenCalledWith({ where: { id: { in: [50] } }, data: { status: 'CANCELLED', alertTier: 'GREEN', pausedBySelection: true } });
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'VEHICLE_STANDARDS_CHANGED', actorId: 1, oldValue: { hourStandardId: 1, kmStandardId: 2 }, newValue: { hourStandardId: 3, kmStandardId: 2 } }) }));
  expect(alerts.resolveByDedupeKey).toHaveBeenCalledWith('MAINTENANCE:OCCURRENCE:50');
});
it('rejects a wrong metric and an inactive replacement before any write', async () => {
  const { db, service } = setup();
  await expect(service.setVehicleStandards(10, { hourStandardId: 2, kmStandardId: null }, actor)).rejects.toBeInstanceOf(BadRequestException);
  db.maintenanceStandard.findUnique.mockResolvedValue({ id: 3, metric: 'ENGINE_HOUR', vehicleTypeId: null, status: 'INACTIVE' });
  await expect(service.setVehicleStandards(10, { hourStandardId: 3, kmStandardId: null }, actor)).rejects.toBeInstanceOf(BadRequestException);
  expect(db.vehicle.update).not.toHaveBeenCalled();
});
it('keeps a previously assigned inactive version when editing the other metric', async () => {
  const { db, service } = setup();
  db.maintenanceStandard.findUnique.mockResolvedValue({ id: 1, metric: 'ENGINE_HOUR', vehicleTypeId: null, status: 'INACTIVE' });
  await service.setVehicleStandards(10, { hourStandardId: 1, kmStandardId: null }, actor);
  expect(db.vehicle.update).toHaveBeenCalledWith(expect.objectContaining({ data: { maintenanceHourStandardId: 1, maintenanceKmStandardId: null, maintenanceKmStartMeter: null } }));
});
it('does not duplicate audit/occurrence changes on a repeated save', async () => {
  const { db, service } = setup();
  await service.setVehicleStandards(10, { hourStandardId: 1, kmStandardId: 2 }, actor);
  expect(db.vehicle.update).not.toHaveBeenCalled();
  expect(db.operationalAuditLog.create).not.toHaveBeenCalled();
});
it('denies drivers and enforces the existing management scope for managers', async () => {
  const { db, service } = setup();
  await expect(service.setVehicleStandards(10, { hourStandardId: 1, kmStandardId: 2 }, { ...actor, role: Role.DRIVER })).rejects.toBeInstanceOf(ForbiddenException);
  db.vehicle.findFirst.mockResolvedValue(null);
  await expect(service.setVehicleStandards(10, { hourStandardId: 1, kmStandardId: 2 }, { ...actor, role: Role.FARM_MANAGER })).rejects.toBeInstanceOf(NotFoundException);
  expect(db.vehicle.findFirst).toHaveBeenCalledWith({ where: { id: 10, OR: [{ managementUnitId: { in: [20] } }] }, select: { id: true } });
  expect(db.$transaction).not.toHaveBeenCalled();
});
it('leaves a vehicle without assignments unconfigured even with high legacy service hours', async () => {
  const { db, service } = setup();
  db.vehicle.findUnique.mockResolvedValue({ id: 10, maintenanceHourStandard: null, maintenanceKmStandard: null, hoursSinceLastService: 1000 });
  await expect(service.refreshVehicleOccurrences(10)).resolves.toMatchObject({ mode: 'UNCONFIGURED', standards: [], alertTier: 'GREEN' });
  expect(db.maintenanceOccurrence.updateMany).not.toHaveBeenCalled();
  expect(db.vehicle.update).toHaveBeenCalledWith({ where: { id: 10 }, data: { alertTier: 'GREEN' } });
});
