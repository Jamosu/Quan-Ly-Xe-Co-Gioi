import type { Prisma } from '@prisma/client';
import { fleetLocalDay } from '../common/utils/fleet-record-code';

export const workStatusFields = {
  schedules: { select: { startAt: true, endAt: true, reportable: true } },
  dailyReports: { select: { status: true, reportDate: true, confirmedById: true } },
} satisfies Prisma.FleetWorkAssignmentSelect;

type WorkStatusInput = Prisma.FleetWorkAssignmentGetPayload<{ select: typeof workStatusFields }>;
type Approval = Pick<WorkStatusInput['dailyReports'][number], 'status' | 'confirmedById'>;

export const approvedWorkDiary = (report: Approval) => report.status === 'ACCEPTED' && report.confirmedById != null;
export const workStillCounts = (work: WorkStatusInput) => work.dailyReports.length > 0 || work.schedules.some(slot => slot.reportable);

export function workDisplayStatus(work: WorkStatusInput): 'ASSIGNED' | 'COMPLETED' {
  if (!work.dailyReports.length || !work.dailyReports.every(approvedWorkDiary)) return 'ASSIGNED';
  const dates = new Set(work.dailyReports.map(row => row.reportDate.toISOString().slice(0, 10)));
  for (const slot of work.schedules) {
    if (!slot.reportable) continue;
    const lastDay = fleetLocalDay(new Date(+slot.endAt - 1));
    for (let day = fleetLocalDay(slot.startAt); day <= lastDay; day = new Date(+new Date(day) + 86400000).toISOString().slice(0, 10)) {
      if (!dates.has(day)) return 'ASSIGNED';
    }
  }
  return 'COMPLETED';
}

export function workBatchProgress(targetQuantity: number, acceptedQuantity: number) {
  return {
    remainingQuantity: Math.max(0, targetQuantity - acceptedQuantity),
    progress: targetQuantity > 0 ? acceptedQuantity / targetQuantity * 100 : null,
  };
}
