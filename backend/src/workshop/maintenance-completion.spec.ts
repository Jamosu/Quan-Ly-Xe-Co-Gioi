import { MaintenanceMetric, VehicleStatus, WorkshopRequestType } from '@prisma/client';
import { WorkshopService } from './workshop.service';

it.each([MaintenanceMetric.ENGINE_HOUR, MaintenanceMetric.ODOMETER_KM])('completes only the selected %s occurrence and retains the other metric alert', async metric => {
  const tx = {
    maintenanceOccurrence: { update: jest.fn(), findMany: jest.fn().mockResolvedValue([{ alertTier: 'RED' }]) },
    workshopRequest: { findMany: jest.fn().mockResolvedValue([]) }, repairTicket: { findFirst: jest.fn().mockResolvedValue(null) },
    maintenanceRecord: { findFirst: jest.fn().mockResolvedValue(null) }, operationalAuditLog: { create: jest.fn() }, workExecutionSegment: { findFirst: jest.fn().mockResolvedValue(null) }, vehicleUnavailability: { findFirst: jest.fn().mockResolvedValue(null) },
    vehicle: { update: jest.fn() },
  };
  const service = new WorkshopService({} as any, {} as any);
  await (service as any).releaseAsset(tx, { id: 8, type: WorkshopRequestType.MAINTENANCE, vehicleId: 10, vehicle: { maintenanceHourStandardId: 1, maintenanceKmStandardId: 2 }, maintenanceOccurrenceId: 15, maintenanceOccurrence: { standard: { metric } } }, new Date(), 1);
  expect(tx.maintenanceOccurrence.update.mock.calls[0][0].where).toEqual({ id: 15 });
  expect(tx.vehicle.update.mock.calls[0][0].data).toMatchObject({ alertTier: 'RED', status: 'CHO_PHAN_CONG', conditionStatus: 'Bình thường' });
  expect(tx.operationalAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'VEHICLE_DAILY_WORK_ENDED', actorId: 1 }) });
  expect(tx.vehicle.update.mock.calls[0][0].data.odoKm).toBeUndefined();
  expect(tx.vehicle.update.mock.calls[0][0].data.totalMachineHours).toBeUndefined();
  expect(tx.vehicle.update.mock.calls[0][0].data.hoursSinceLastService).toBe(metric === MaintenanceMetric.ENGINE_HOUR ? 0 : undefined);
});

it.each([
  { type: WorkshopRequestType.REPAIR, others: [WorkshopRequestType.MAINTENANCE], currentVehicleId: null, status: VehicleStatus.BAO_DUONG },
  { type: WorkshopRequestType.MAINTENANCE, others: [WorkshopRequestType.REPAIR], currentVehicleId: 5, status: VehicleStatus.SUA_CHUA },
  { type: WorkshopRequestType.MAINTENANCE, others: [WorkshopRequestType.REPAIR], currentVehicleId: 5, status: VehicleStatus.DANG_XU_LY_XUONG, otherStatus: 'IN_PROGRESS' },
  { type: WorkshopRequestType.INSPECTION, others: [WorkshopRequestType.MAINTENANCE, WorkshopRequestType.REPAIR], currentVehicleId: null, status: VehicleStatus.SUA_CHUA },
  { type: WorkshopRequestType.REPAIR, others: [], currentVehicleId: null, status: VehicleStatus.CHO_PHAN_CONG },
  { type: WorkshopRequestType.MAINTENANCE, others: [], currentVehicleId: 5, status: VehicleStatus.CHO_PHAN_CONG },
])('keeps equipment unavailable until its other workshop requests close: %j', async ({ type, others, currentVehicleId, status, otherStatus }) => {
  const tx = { workshopRequest: { findMany: jest.fn().mockResolvedValue(others.map(type => ({ type, status: otherStatus || 'RECEIVED' }))) }, agriculturalImplement: { update: jest.fn() } };
  const service = new WorkshopService({} as never, {} as never);
  await (service as any).releaseAsset(tx, { id: 8, type, implementId: 10, implement: { currentVehicleId } }, new Date());
  expect(tx.workshopRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { not: 8 }, implementId: 10, type: { not: WorkshopRequestType.INSPECTION }, status: { notIn: expect.arrayContaining(['COMPLETED', 'CANCELLED']) } }) }));
  expect(tx.agriculturalImplement.update).toHaveBeenCalledWith({ where: { id: 10 }, data: { status } });
});
