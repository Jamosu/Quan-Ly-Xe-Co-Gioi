import { Prisma, VehicleStatus, WorkshopRequestStatus } from '@prisma/client';
import { isLiquidatedAssignedUnit } from './vehicle-lifecycle';
import { workSupplementalKey } from '../../fleet-work/fleet-work-assets';
import { WORKSHOP_TICKET_TRACKING_ENABLED } from '../../permissions/permission-catalog';

const STOP = 'VEHICLE_DAILY_WORK_ENDED';
const localDay = (now: Date) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);

export function dailyVehicleWorkWindow(now: Date) {
  const day = localDay(now);
  const start = new Date(`${day}T06:00:00+07:00`);
  const end = new Date(`${day}T17:00:00+07:00`);
  return now >= start && now < end ? { day, start, end } : null;
}

type WorkVehicle = { id: number; status: VehicleStatus; assignedUnitCode?: string | null; conditionStatus?: string | null; rentalState?: string | null; contractStatus?: string | null; catalogAttributes?: Prisma.JsonValue | null };

export const vehicleWorkRetired = (vehicle?: Partial<WorkVehicle> | null) => {
  const attrs = vehicle?.catalogAttributes;
  const contractStatus = attrs && typeof attrs === 'object' && !Array.isArray(attrs) ? attrs.contractStatus : undefined;
  return isLiquidatedAssignedUnit(vehicle?.assignedUnitCode) || isLiquidatedAssignedUnit(contractStatus ?? vehicle?.contractStatus) || vehicle?.rentalState === 'PAUSED';
};

const openWorkshop = { type: { in: ['MAINTENANCE', 'REPAIR'] }, status: { notIn: ['COMPLETED', 'CANCELLED'] } } satisfies Prisma.WorkshopRequestWhereInput;
export const workshopProcessingStatuses: WorkshopRequestStatus[] = [
  'IN_PROGRESS', 'WAITING_PARTS', 'WAITING_VENDOR', 'READY_FOR_ACCEPTANCE', 'REWORK_REQUIRED', 'HANDED_OVER',
];
const openRepair = { cancelledAt: null, status: { not: 'COMPLETED' } } satisfies Prisma.RepairTicketWhereInput;
const openMaintenance = { status: 'IN_SERVICE' } satisfies Prisma.MaintenanceRecordWhereInput;
export const activeVehicleHold = (now: Date): Prisma.VehicleUnavailabilityWhereInput => ({
  cancelledAt: null, status: 'APPROVED', startAt: { lte: now }, OR: [{ endAt: null }, { endAt: { gt: now } }],
});

export async function vehicleWorkBlockers(db: Prisma.TransactionClient, vehicleId: number, now: Date) {
  const [requests, repair, maintenance, hold] = await Promise.all([
    db.workshopRequest.findMany({ where: { vehicleId, ...openWorkshop }, select: { type: true, status: true } }),
    db.repairTicket.findFirst({ where: { vehicleId, ...openRepair }, select: { id: true } }),
    db.maintenanceRecord.findFirst({ where: { vehicleId, ...openMaintenance }, select: { id: true } }),
    db.vehicleUnavailability.findFirst({ where: { vehicleId, ...activeVehicleHold(now) }, select: { id: true } }),
  ]);
  return {
    repair: !!repair || requests.some(request => request.type === 'REPAIR'),
    maintenance: !!maintenance || requests.some(request => request.type === 'MAINTENANCE'),
    inWorkshop: requests.some(request => workshopProcessingStatuses.includes(request.status)),
    hold: !!hold,
  };
}

export const needsTechnicalRelease = (vehicle: Pick<WorkVehicle, 'status' | 'conditionStatus'>) =>
  vehicle.status === 'SUA_CHUA' || vehicle.status === 'BAO_DUONG' || vehicle.status === 'DANG_XU_LY_XUONG'
  || /hư hỏng|đang bảo dưỡng|cần bảo dưỡng|đang sửa chữa|cần sửa/iu.test(vehicle.conditionStatus?.normalize('NFC') || '');

export async function stopDailyVehicleWork(db: Prisma.TransactionClient, vehicleId: number, actorId: number, now: Date, reason: string) {
  await db.operationalAuditLog.create({ data: {
    entityType: 'VEHICLE', entityId: vehicleId, actorId, action: STOP, createdAt: now, reason,
    newValue: { dailyWorkEnded: true },
  } });
}

export async function withDailyVehicleWork<T extends WorkVehicle>(db: Prisma.TransactionClient, vehicles: T[], now = new Date()) {
  const window = dailyVehicleWorkWindow(now);
  const eligible = vehicles.filter(vehicle => (vehicle.status === 'CHO_PHAN_CONG' || vehicle.status === 'HOAT_DONG')
    && !vehicleWorkRetired(vehicle) && !needsTechnicalRelease(vehicle)).map(vehicle => vehicle.id);
  if (!window || !eligible.length) return vehicles.map(vehicle => ({ ...vehicle, dailyWorkUntil: null }));
  const [events, schedules] = await Promise.all([db.operationalAuditLog.findMany({
    where: { entityType: 'VEHICLE', entityId: { in: eligible }, action: STOP, createdAt: { gte: window.start, lte: now } },
    select: { entityId: true, createdAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  }), db.fleetWorkSchedule.findMany({
    where: { active: true, startAt: { lt: window.end }, endAt: { gt: window.start }, assignment: { OR: [{ vehicleId: { in: eligible } }, { snapshotJson: { path: '$.supplementalAssetKey', string_starts_with: 'VEHICLE:' } }] } },
    select: { createdAt: true, assignment: { select: { vehicleId: true, snapshotJson: true } } },
  })]);
  const stops = new Map(events.map(event => [event.entityId, event.createdAt]));
  const working = new Set<number>();
  const eligibleIds = new Set(eligible);
  for (const schedule of schedules) {
    const other = workSupplementalKey(schedule.assignment.snapshotJson);
    for (const id of [schedule.assignment.vehicleId, other?.startsWith('VEHICLE:') ? Number(other.slice(8)) : null]) {
      if (id == null || !eligibleIds.has(id)) continue;
      const stop = stops.get(id);
      if (!stop || schedule.createdAt > stop) working.add(id);
    }
  }
  const available = working.size ? await db.vehicle.findMany({ where: {
    id: { in: [...working] }, status: { in: ['CHO_PHAN_CONG', 'HOAT_DONG'] },
    ...(WORKSHOP_TICKET_TRACKING_ENABLED ? { workshopRequests: { none: openWorkshop }, repairTickets: { none: openRepair },
      maintenanceRecords: { none: openMaintenance } } : {}),
    unavailability: { none: activeVehicleHold(now) },
  }, select: { id: true } }) : [];
  const active = new Set(available.map(vehicle => vehicle.id));
  return vehicles.map(vehicle => ({ ...vehicle, dailyWorkUntil: active.has(vehicle.id) ? window.end : null }));
}
