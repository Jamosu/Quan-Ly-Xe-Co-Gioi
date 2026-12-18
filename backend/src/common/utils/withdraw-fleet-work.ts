import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { workAssetWhere } from '../../fleet-work/fleet-work-assets';

export async function withdrawFleetWork(tx: Prisma.TransactionClient, type: 'VEHICLE' | 'IMPLEMENT', assetId: number, effectiveAt: Date, actorId: number, transferId: number) {
  return withdrawFleetAssignments(tx, workAssetWhere(type, assetId), effectiveAt, actorId, { kind: 'TRANSFER', id: transferId });
}
export async function withdrawFleetAssignments(tx: Prisma.TransactionClient, where: Prisma.FleetWorkAssignmentWhereInput, effectiveAt: Date, actorId: number, reference: { kind: 'TRANSFER' | 'BATCH_CLOSE'; id: number }) {
  const reason = reference.kind === 'TRANSFER' ? `Rút xe theo phiếu giao nhận #${reference.id}` : `Kết thúc đợt #${reference.id}`;
  const assignments = await tx.fleetWorkAssignment.findMany({ where: { ...where, schedules: { some: { active: true, endAt: { gt: effectiveAt } } } }, include: { schedules: { where: { active: true, endAt: { gt: effectiveAt } } }, dailyReports: { select: { reportDate: true } } }, orderBy: { id: 'asc' } });
  for (const task of assignments) {
    for (const schedule of task.schedules) {
      const day = new Date(+effectiveAt + 7 * 3600000).toISOString().slice(0, 10);
      if (task.dailyReports.some(row => row.reportDate.toISOString().slice(0, 10) >= day)) throw new ConflictException('Công việc còn nhật ký sau thời điểm rút lịch. Đối chiếu nhật ký trước khi tiếp tục.');
      await tx.fleetWorkSchedule.update({ where: { id: schedule.id }, data: { active: false, reportable: false } });
      if (schedule.startAt < effectiveAt) await tx.fleetWorkSchedule.create({ data: { assignmentId: task.id, startAt: schedule.startAt, endAt: effectiveAt, active: false, reportable: true, reason, createdById: actorId } });
    }
    const row = await tx.fleetWorkAssignment.update({ where: { id: task.id, version: task.version }, data: { version: { increment: 1 }, updatedById: actorId } });
    await tx.operationalAuditLog.create({ data: { entityType: task.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: task.vehicleId || task.implementId, actorId, action: `FLEET_WORK_WITHDRAW_${reference.kind}`, oldValue: JSON.parse(JSON.stringify(task)), newValue: JSON.parse(JSON.stringify({ assignmentId: row.id, reference, effectiveAt, ...row })), reason: `${reason}; giữ nhật ký và lũy kế cũ.` } });
  }
  return assignments.map(row => row.id);
}
