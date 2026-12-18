import type { FleetWorkEntry } from '../api/fleetWorkApi';
import { workReceiptDeadline, workReceiptStart } from '../../../backend/src/common/utils/work-receipt-deadline';

export function workReceiptState(work: Pick<FleetWorkEntry, 'startAt' | 'createdAt' | 'acknowledgedAt' | 'scheduleActive'>, now: number) {
  const scheduled = Date.parse(work.startAt), assigned = Date.parse(work.createdAt), received = Date.parse(work.acknowledgedAt || '');
  const start = workReceiptStart(scheduled, assigned);
  const deadline = workReceiptDeadline(start);
  if (Number.isFinite(received)) return { tone: '', label: received >= deadline ? 'Nhận trễ' : 'Đã nhận' };
  if (work.scheduleActive === false || !Number.isFinite(start) || now < start) {
    return { tone: '', label: 'Chưa nhận việc' };
  }
  return now >= deadline ? { tone: 'overdue', label: 'Trễ nhận việc' } : { tone: 'waiting', label: 'Chờ nhận · trong 3 giờ đầu' };
}
