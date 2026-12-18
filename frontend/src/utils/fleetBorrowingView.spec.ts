import { afterEach, expect, it, vi } from 'vitest';
import { borrowingMonthRange, borrowingStatus, currentBorrowingMonth, borrowingMilestones } from './fleetBorrowingView';
import type { FleetBorrowing } from '../api/fleetBorrowingsApi';
afterEach(() => { vi.useRealTimers(); });
it.each([
  ['PENDING_LENDER', 'Đã gửi đơn'], ['PENDING_CG', 'Chấp nhận'],
  ['PENDING_HANDOVER', 'Đã duyệt'], ['HANDED_OVER', 'Đã duyệt'], ['BORROWED', 'Đã duyệt'],
  ['RETURN_REQUESTED', 'Đã hoàn trả'], ['PENDING_CLOSE', 'Đã hoàn trả'], ['COMPLETED', 'Đã xác nhận hoàn trả'],
  ['REJECTED', 'Từ chối'],
])('maps %s to %s and separates borrower return from lender confirmation', (stage, label) => {
  expect(borrowingStatus(stage)?.label).toBe(label);
});
it('uses each real confirmation event for its milestone instead of copying the last update time', () => {
  const events = ['create', 'lender_approve', 'cg_approve', 'request_return', 'receive_return'].map((action, index) => ({ id: index + 1, action, toStage: ['PENDING_LENDER', 'PENDING_CG', 'PENDING_HANDOVER', 'RETURN_REQUESTED', 'COMPLETED'][index], createdAt: `2026-10-27T0${index}:00:00Z`, note: 'Xác nhận', actorSnapshot: { id: index + 1, code: 'NV', username: 'nv', fullName: `Người ${index + 1}`, application: 'UNIT_DISPATCH', role: 'FARM_MANAGER', unit: 'KOUN_MOM', actingSide: index === 4 ? 'LENDER' : '', actingUnitName: 'XN A' } }));
  const record = { stage: 'COMPLETED', createdAt: events[0].createdAt, updatedAt: '2026-10-28T00:00:00Z', events } as FleetBorrowing;
  expect(borrowingMilestones(record).map(milestone => milestone.at)).toEqual(events.map(event => event.createdAt));
  expect(borrowingMilestones(record).at(-1)?.actor).toBe('Người 5');
  expect(borrowingMilestones({ ...record, stage: 'PENDING_LENDER', events: [events[0]] }).slice(1).every(milestone => milestone.at === null)).toBe(true);
});
it('uses the current Vietnam month and derives full calendar months including leap years', () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-30T18:00:00Z'));
  expect(currentBorrowingMonth()).toBe('2026-10');
  expect(borrowingMonthRange(currentBorrowingMonth())).toEqual({ borrowFrom: '2026-10-01', borrowTo: '2026-10-31' });
  expect(borrowingMonthRange('2024-02')).toEqual({ borrowFrom: '2024-02-01', borrowTo: '2024-02-29' });
  expect(borrowingMonthRange('2026-02').borrowTo).toBe('2026-02-28');
  expect(borrowingMonthRange('')).toEqual({ borrowFrom: '', borrowTo: '' });
});
