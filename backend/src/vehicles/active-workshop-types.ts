import { Prisma } from '@prisma/client';
import { workshopProcessingStatuses } from '../common/utils/daily-vehicle-work';
import { WORKSHOP_TICKET_TRACKING_ENABLED } from '../permissions/permission-catalog';

export async function activeWorkshopTypes(db: Prisma.TransactionClient, vehicleIds: number[]) {
  const result = new Map<number, Set<'REPAIR' | 'MAINTENANCE'>>();
  if (!WORKSHOP_TICKET_TRACKING_ENABLED || !vehicleIds.length) return result;

  const vehicleId = { in: vehicleIds };
  const [requests, repairs, maintenance] = await Promise.all([
    db.workshopRequest.groupBy({
      by: ['vehicleId', 'type'],
      where: { vehicleId, type: { in: ['REPAIR', 'MAINTENANCE'] }, status: { in: workshopProcessingStatuses } },
    }),
    db.repairTicket.groupBy({
      by: ['vehicleId'],
      where: { vehicleId, status: { in: ['IN_REPAIR', 'WAITING_PARTS'] }, cancelledAt: null },
    }),
    db.maintenanceRecord.groupBy({
      by: ['vehicleId'],
      where: { vehicleId, status: 'IN_SERVICE' },
    }),
  ]);
  for (const row of [
    ...requests,
    ...repairs.map(row => ({ ...row, type: 'REPAIR' as const })),
    ...maintenance.map(row => ({ ...row, type: 'MAINTENANCE' as const })),
  ]) {
    if (row.vehicleId === null || (row.type !== 'REPAIR' && row.type !== 'MAINTENANCE')) continue;
    const types = result.get(row.vehicleId) ?? new Set<'REPAIR' | 'MAINTENANCE'>();
    types.add(row.type);
    result.set(row.vehicleId, types);
  }
  return result;
}
