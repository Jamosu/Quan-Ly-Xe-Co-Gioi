import type { FleetBorrowing } from '../api/fleetBorrowingsApi';

export const BORROWING_STATUSES = [
  { key: 'SENT', label: 'Đã gửi đơn', stages: ['PENDING_LENDER'] },
  { key: 'ACCEPTED', label: 'Chấp nhận', stages: ['PENDING_CG'] },
  { key: 'APPROVED', label: 'Giao nhận / Đang mượn', stages: ['PENDING_HANDOVER', 'HANDED_OVER', 'BORROWED'] },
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
    return { ...status, label: status.key === 'APPROVED' ? 'Xác nhận hồ sơ' : status.label,
      optional: status.key === 'APPROVED' && record.term === 'SHORT',
      at: event?.createdAt ?? fallback ?? null, actor: event?.actorSnapshot.fullName ?? null };
  });
}
export const borrowingCurrentMilestone = (record: FleetBorrowing) => borrowingMilestones(record).find(milestone => milestone.key === borrowingStatus(record.stage)?.key);
export const currentBorrowingYear = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric' }).format(new Date());
export const borrowingYearRange = (year: string) => ({ borrowFrom: year + '-01-01', borrowTo: year + '-12-31' });
