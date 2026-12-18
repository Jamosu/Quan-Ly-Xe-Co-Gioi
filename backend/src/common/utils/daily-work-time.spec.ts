import { defaultDiaryHours, workRestPeriod, dailyWorkPeriod, dailyWorkTimeError, dailyWorkTimes, scheduledWorkTimes } from './daily-work-time';

it.each([
  ['07:00', '17:00', 2, 8], ['07:00', '10:00', 0, 3], ['10:00', '12:00', 1, 1],
  ['12:00', '14:00', 1, 1], ['11:00', '13:00', 2, 0], ['13:00', '17:00', 0, 4],
])('defaults only the lunch overlap for %s–%s', (start, end, idleHours, actualHours) => {
  expect(defaultDiaryHours(start, end)).toEqual({ idleHours, actualHours });
});
it('reads per-job rest hours, defaults old jobs without rewriting them and supports fractional hours', () => {
  expect(workRestPeriod({ targetUnit: 'Ha' })).toEqual({ start: '11:00', end: '13:00', enabled: true });
  expect(defaultDiaryHours('07:00', '17:00', workRestPeriod({ dailyRestPeriod: { start: '11:30', end: '12:45' } }))).toEqual({ idleHours: 1.25, actualHours: 8.75 });
});

it('validates a complete same-day pair, blanks and the midnight boundary', () => {
  expect(dailyWorkTimeError()).toBe('');
  expect(dailyWorkTimeError('07:00', '10:00')).toBe('');
  expect(dailyWorkTimeError('23:00', '24:00')).toBe('');
  for (const [a, b] of [['07:00', ''], ['7:00', '10:00'], ['24:00', '24:00'], ['10:00', '07:00'], ['07:00', '07:00']]) expect(dailyWorkTimeError(a, b)).not.toBe('');
});
it('uses local assignment hours and clips a legacy schedule to the report day', () => {
  expect(scheduledWorkTimes('2026-12-09T23:00:00Z', '2026-12-10T03:00:00Z', '2026-12-10')).toEqual({ scheduledStartTime: '06:00', scheduledEndTime: '10:00' });
  expect(scheduledWorkTimes('2026-12-09T00:00:00Z', '2026-12-11T00:00:00Z', '2026-12-10')).toEqual({ scheduledStartTime: '00:00', scheduledEndTime: '24:00' });
});
it('prefers recorded times, retains an explicit clear and labels a read-only schedule fallback', () => {
  const hints = { scheduledStartTime: '07:00', scheduledEndTime: '10:00' };
  expect(dailyWorkTimes(hints).fromSchedule).toBe(true);
  expect(dailyWorkPeriod({ ...hints, workStartTime: '07:30', workEndTime: '09:30' })).toBe('07:30 – 09:30');
  expect(dailyWorkPeriod({ ...hints, workStartTime: null, workEndTime: null })).toBe('');
});
