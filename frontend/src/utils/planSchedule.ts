import type { WorkPlan } from '../api/fleetOperationsApi';
import { fleetLocalDay } from '../../../backend/src/common/utils/fleet-record-code';

export function planSchedule(plan: WorkPlan, today = fleetLocalDay(new Date())) {
  const jobs = plan.batches.length ? plan.batches : plan.itemsJson;
  const result = { total: jobs.length, completed: 0, late: 0, early: 0, onTime: 0, dueToday: 0, remaining: 0, missingDeadline: 0 };
  for (const job of jobs) {
    const complete = 'displayStatus' in job && job.displayStatus === 'COMPLETED';
    if (complete) result.completed++;
    const deadline = job.expectedEndDate?.slice(0, 10);
    const completedDate = 'completedDate' in job ? job.completedDate : null;
    if (!deadline || complete && !completedDate) { result.missingDeadline++; continue; }
    const reference = complete ? completedDate! : today;
    const days = Math.round((Date.parse(deadline) - Date.parse(reference)) / 86400000);
    if (!Number.isFinite(days)) { result.missingDeadline++; continue; }
    if (days < 0) result.late++;
    else if (complete && days > 0) result.early++;
    else if (complete) result.onTime++;
    else if (!days) result.dueToday++;
    else result.remaining++;
  }
  return result;
}

export function planTimingLabel(plan: WorkPlan) {
  const timing = planSchedule(plan);
  if (!timing.total) return 'Chưa có công việc';
  return [timing.late && `${timing.late} trễ hạn`, timing.early && `${timing.early} hoàn thành sớm`,
    timing.onTime && `${timing.onTime} đúng hạn`, timing.dueToday && `${timing.dueToday} đến hạn hôm nay`,
    timing.remaining && `${timing.remaining} còn hạn`, timing.missingDeadline && `${timing.missingDeadline} chưa đủ ngày đối chiếu`].filter(Boolean).join(' · ');
}
