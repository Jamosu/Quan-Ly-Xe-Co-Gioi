import { ConflictException } from '@nestjs/common';
import { Prisma, VehicleStatus } from '@prisma/client';
import { workAssetWhere, workSupplementalKey } from './fleet-work-assets';
import { workDisplayStatus } from './fleet-work-status';

export const workshopStatuses: VehicleStatus[] = ['BAO_DUONG', 'SUA_CHUA', 'DANG_XU_LY_XUONG'];
export const driverReceived = 'FLEET_WORK_DRIVER_ACKNOWLEDGE';

export function workStop(snapshot: Prisma.JsonValue) {
  return (snapshot as Prisma.JsonObject | null)?.workStop as { at: string; code: string; beforeStart: boolean } | undefined;
}

type Task = { id: number; driverEmployeeId: number; snapshotJson: Prisma.JsonValue };
export async function hasReceipt(tx: Prisma.TransactionClient, task: Task) {
  return !!await tx.operationalAuditLog.findFirst({
    where: { entityType: 'WORK_ORDER', entityId: task.id, action: driverReceived,
      newValue: { path: '$.driverEmployeeId', equals: task.driverEmployeeId } },
    select: { id: true },
  });
}

export async function assertReceivable(tx: Prisma.TransactionClient, task: Task & { vehicleId: number | null }) {
  const other = workSupplementalKey(task.snapshotJson);
  const ids = [task.vehicleId, other?.startsWith('VEHICLE:') ? Number(other.slice(8)) : null].filter((id): id is number => !!id);
  if (workStop(task.snapshotJson) || (ids.length && await tx.vehicle.findFirst({
    where: { id: { in: ids }, status: { in: workshopStatuses } }, select: { id: true },
  }))) throw new ConflictException('Xe bảo dưỡng hoặc sửa chữa. Không thể nhận việc, vui lòng liên hệ điều phối đổi xe.');
}

export async function interruptVehicleWork(tx: Prisma.TransactionClient, vehicleId: number, code: string, at: Date, actorId: number) {
  const slots = await tx.fleetWorkSchedule.findMany({
    where: { active: true, endAt: { gt: at }, assignment: {
      AND: [workAssetWhere('VEHICLE', vehicleId), { OR: [{ batchId: null }, { batch: { closedAt: null } }] }] } },
    include: { assignment: { include: { dailyReports: { select: { status: true, confirmedById: true, reportDate: true } } } } },
    orderBy: { assignmentId: 'asc' },
  });
  for (const slot of slots) {
    const task = slot.assignment;
    if (workDisplayStatus({ schedules: [slot], dailyReports: task.dailyReports }) === 'COMPLETED') continue;
    const received = await hasReceipt(tx, task);
    const beforeStart = slot.startAt >= at || (!received && !task.dailyReports.length);
    const stop = { at: at.toISOString(), code, beforeStart };
    const reason = 'Xe ' + code + ' bảo dưỡng hoặc sửa chữa';
    await tx.fleetWorkSchedule.update({ where: { id: slot.id }, data: {
      active: false, reason, ...(beforeStart ? { reportable: false } : { endAt: at }),
    } });
    await tx.fleetWorkAssignment.update({ where: { id: task.id, version: task.version }, data: {
      snapshotJson: { ...task.snapshotJson as Prisma.JsonObject, workStop: stop },
      version: { increment: 1 }, updatedById: actorId,
    } });
    await tx.operationalAuditLog.create({ data: { entityType: 'WORK_ORDER', entityId: task.id, actorId,
      action: 'FLEET_WORK_INTERRUPTED', reason, oldValue: { scheduleId: slot.id, endAt: slot.endAt.toISOString(), reason: slot.reason },
      newValue: { ...stop, vehicleId, received, assignmentId: task.id } } });
  }
}
