import { FleetVehicleDayReport, Prisma } from '@prisma/client';

export const activityLabels: Record<string, string> = { READY_IDLE: 'Sẵn sàng, không hoạt động', BROKEN_WAITING: 'Hỏng, chờ xử lý', IN_WORKSHOP: 'Đang sửa chữa / bảo dưỡng' };
export function activityEntry<T extends FleetVehicleDayReport>(row: T) {
  const snapshot = row.snapshotJson as Prisma.JsonObject;
  return { ...row, reportKind: 'ACTIVITY' as const, jobId: '', meterType: 'HOURS' as const, assignmentId: null, operatorEmployeeId: null, meterChangeId: null, updatedById: row.createdById, valuesJson: { ...snapshot, workDate: row.reportDate.toISOString().slice(0, 10), jobName: activityLabels[row.activity], activityReason: row.reason, activity: row.activity } as Prisma.JsonObject, updatedBy: 'createdBy' in row ? row.createdBy : null };
}
