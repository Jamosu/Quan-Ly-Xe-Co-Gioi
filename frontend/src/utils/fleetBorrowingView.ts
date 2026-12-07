import type { FleetBorrowing } from '../api/fleetBorrowingsApi';

export const BORROWING_STATUSES = [
  { key: 'SENT', label: 'Đã gửi đơn', stages: ['PENDING_LENDER'] },
  { key: 'ACCEPTED', label: 'Chấp nhận', stages: ['PENDING_CG'] },
  { key: 'APPROVED', label: 'Đã duyệt', stages: ['PENDING_HANDOVER', 'HANDED_OVER', 'BORROWED'] },
  { key: 'RETURNED', label: 'Đã hoàn trả', stages: ['RETURN_REQUESTED', 'PENDING_CLOSE'] },
  { key: 'RETURN_CONFIRMED', label: 'Đã xác nhận hoàn trả', stages: ['COMPLETED'] },
  { key: 'REJECTED', label: 'Từ chối', stages: ['REJECTED'] },
] as const;
export const borrowingStatus = (stage: string) => BORROWING_STATUSES.find(status => (status.stages as readonly string[]).includes(stage));
export const borrowingDateTime = (value?: string | null) => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
export function borrowingMilestones(record: FleetBorrowing) {
  const actions: Record<string, string[]> = { SENT: ['create'], ACCEPTED: ['lender_approve'], APPROVED: ['cg_approve'], RETURNED: ['request_return'], RETURN_CONFIRMED: ['receive_return', 'complete'] };
  return BORROWING_STATUSES.filter(status => status.key !== 'REJECTED').map(status => {
    const event = [...record.events].reverse().find(event => actions[status.key].includes(event.action) && (status.key !== 'RETURN_CONFIRMED' || event.toStage === 'COMPLETED'));
    const fallback = status.key === 'SENT' ? record.createdAt : status.key === 'APPROVED' ? record.approvedAt : status.key === 'RETURN_CONFIRMED' && record.stage === 'COMPLETED' ? record.completedAt : null;
    return { ...status, at: event?.createdAt ?? fallback ?? null, actor: event?.actorSnapshot.fullName ?? null };
  });
}
export const borrowingCurrentMilestone = (record: FleetBorrowing) => borrowingMilestones(record).find(milestone => milestone.key === borrowingStatus(record.stage)?.key);
export const currentBorrowingMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date());
export function borrowingMonthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { borrowFrom: '', borrowTo: '' };
  const [year, number] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { borrowFrom: `${month}-01`, borrowTo: `${month}-${lastDay}` };
}
