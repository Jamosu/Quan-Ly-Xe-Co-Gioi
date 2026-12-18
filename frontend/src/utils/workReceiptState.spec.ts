import { workReceiptState } from './workReceiptState';

const work = { startAt: '2026-12-10T07:00:00+07:00', createdAt: '2026-12-10T07:00:00+07:00', acknowledgedAt: null, scheduleActive: true };
const at = (time: string) => +new Date('2026-12-10T' + time + '+07:00');

it.each([
  ['06:59:59', ''], ['07:00:00', 'waiting'], ['08:00:00', 'waiting'], ['09:59:59', 'waiting'], ['10:00:00', 'overdue'], ['23:59:59', 'overdue'],
])('marks unreceived work at %s as %s', (time, tone) => {
  expect(workReceiptState(work, at(time)).tone).toBe(tone);
});

it('retains the warning after the assigned day and ignores inactive schedules', () => {
  expect(workReceiptState(work, +new Date('2026-12-11T00:00:00+07:00')).tone).toBe('overdue');
  expect(workReceiptState(work, +new Date('2026-12-09T09:00:00+07:00')).tone).toBe('');
  expect(workReceiptState({ ...work, scheduleActive: false }, at('09:00:00')).tone).toBe('');
});

it('starts from the actual assignment when a shift is assigned after it has begun', () => {
  const lateAssignment = { ...work, createdAt: '2026-12-10T09:00:00+07:00' };
  expect(workReceiptState(lateAssignment, at('10:00:00')).tone).toBe('waiting');
  expect(workReceiptState(lateAssignment, at('12:00:00')).tone).toBe('overdue');
});

it('counts from assignment time for same-day work and from shift start for work assigned in advance', () => {
  const afternoonShift = { ...work, startAt: '2026-12-10T13:00:00+07:00' };
  expect(workReceiptState(afternoonShift, at('10:00:00')).tone).toBe('overdue');
  const advance = { ...work, createdAt: '2026-12-09T07:00:00+07:00' };
  expect(workReceiptState(advance, at('06:59:59')).tone).toBe('');
  expect(workReceiptState(advance, at('10:00:00')).tone).toBe('overdue');
});

it.each([['09:59:59', 'Đã nhận'], ['10:00:00', 'Nhận trễ'], ['10:30:00', 'Nhận trễ']])('retains receipt at %s as %s without a pending warning', (time, label) => {
  expect(workReceiptState({ ...work, acknowledgedAt: new Date(at(time)).toISOString() }, at('11:00:00'))).toEqual({ tone: '', label });
});
