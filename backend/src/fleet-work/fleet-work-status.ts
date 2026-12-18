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

export function workDisplayStatus(work: WorkStatusInput, date?: string): 'ASSIGNED' | 'COMPLETED' {
  if (date) {
    const start = new Date(`${date}T00:00:00+07:00`), end = new Date(+start + 86400000);
    work = {
      dailyReports: work.dailyReports.filter(report => report.reportDate.toISOString().slice(0, 10) === date),
      schedules: work.schedules.filter(slot => slot.startAt < end && slot.endAt > start).map(slot => ({
        ...slot, startAt: slot.startAt < start ? start : slot.startAt, endAt: slot.endAt > end ? end : slot.endAt,
      })),
    };
  }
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

export function assignmentDisplayStatus(work: WorkStatusInput, acknowledged: boolean, date?: string): 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' {
  if (workDisplayStatus(work, date) === 'COMPLETED') return 'COMPLETED';
  return acknowledged || work.dailyReports.length > 0 ? 'IN_PROGRESS' : 'ASSIGNED';
}

export function workBatchDisplayStatus(
  assignments: WorkStatusInput[],
  targetQuantity: number,
  acceptedQuantity: number,
): 'PENDING_ASSIGNMENT' | 'ASSIGNED' | 'COMPLETED' {
  const work = assignments.filter(workStillCounts);
  if (!work.length) return 'PENDING_ASSIGNMENT';
  const reachedTarget = acceptedQuantity >= targetQuantity
    || acceptedQuantity > 0 && targetQuantity - acceptedQuantity <= Number.EPSILON * Math.max(1, targetQuantity) * 8;
  return reachedTarget && work.every(row => workDisplayStatus(row) === 'COMPLETED') ? 'COMPLETED' : 'ASSIGNED';
}

export function workBatchProgress(targetQuantity: number, acceptedQuantity: number) {
  return {
    remainingQuantity: Math.max(0, targetQuantity - acceptedQuantity),
    progress: targetQuantity > 0 ? acceptedQuantity / targetQuantity * 100 : null,
  };
}
