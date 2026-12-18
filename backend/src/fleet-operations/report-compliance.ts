export interface ComplianceRecord { status: string; confirmedById: number | null; confirmedAt: Date | null; submittedAt: Date | null }
export const complianceDeadline = (date: string) => new Date(+new Date(`${date}T00:00:00+07:00`) + 4 * 86400000);
export function dayCompliance(date: string, records: ComplianceRecord[], now = new Date(), unreportedAssignments = 0) {
  const deadline = complianceDeadline(date), due = now >= deadline;
  const accepted = records.filter(row => row.status === 'ACCEPTED' && row.confirmedById != null);
  const pending = records.some(row => row.status === 'SUBMITTED_ON_TIME' || row.status === 'REVISION_REQUESTED');
  const complete = accepted.length > 0 && !pending && unreportedAssignments === 0;
  const unverified = complete && accepted.some(row => !row.confirmedAt || !row.submittedAt);
  const timely = complete && accepted.every(row => row.confirmedAt && row.submittedAt && row.confirmedAt < deadline && row.submittedAt < deadline);
  return { deadline: deadline.toISOString(), due, status: unverified ? 'UNVERIFIED' : complete ? timely ? 'ON_TIME' : 'LATE' : due ? 'MISSING' : pending ? 'PENDING' : 'WITHIN_DEADLINE' };
}
export const emptyCompliance = () => ({ expectedDays: 0, dueDays: 0, dueOnTime: 0, dueUnverified: 0, unverified: 0, onTime: 0, late: 0, missing: 0, pending: 0, withinDeadline: 0, onTimeRate: null as number | null });
const complianceKeys = { ON_TIME: 'onTime', LATE: 'late', MISSING: 'missing', PENDING: 'pending', WITHIN_DEADLINE: 'withinDeadline', UNVERIFIED: 'unverified' } as const;
export function addCompliance(total: ReturnType<typeof emptyCompliance>, value: ReturnType<typeof dayCompliance>) {
  total.expectedDays++;
  if (value.due) { total.dueDays++; if (value.status === 'ON_TIME') total.dueOnTime++; if (value.status === 'UNVERIFIED') total.dueUnverified++; }
  const key = complianceKeys[value.status];
  total[key]++;
  total.onTimeRate = total.dueDays && !total.dueUnverified ? total.dueOnTime / total.dueDays * 100 : null;
}
