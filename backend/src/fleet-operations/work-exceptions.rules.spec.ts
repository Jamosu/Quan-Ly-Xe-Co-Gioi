import { compareFuel, emptyExceptionConfig, fuelTotals, localToday, missingReport, periodFor, reportFollowUp, revisionOn } from './work-exceptions.rules';
describe('UC19 — tháng nhiên liệu và xe-ngày quá D+3', () => {
  it('shows the monthly negative and positive differences requested by the user', () => {
    expect(fuelTotals([{ standardFuel: 175, receivedFuel: 200 }, { standardFuel: 175, receivedFuel: 200 }], [])).toEqual({ standard: 350, actual: 400, difference: -50 });
    expect(fuelTotals([{ standardFuel: 400, receivedFuel: 350 }], [])).toEqual({ standard: 400, actual: 350, difference: 50 });
    expect(fuelTotals([{ standardFuel: 10, receivedFuel: 10 }], [])).toEqual({ standard: 10, actual: 10, difference: 0 });
  });
  it('keeps missing data distinct from declared zero and includes confirmed idle-day fuel once', () => {
    expect(fuelTotals([], [])).toEqual({ actual: null, standard: null, difference: null });
    expect(fuelTotals([{ standardFuel: null, receivedFuel: 0 }], []).difference).toBeNull();
    expect(fuelTotals([{ standardFuel: 0, receivedFuel: 0 }], [])).toEqual({ standard: 0, actual: 0, difference: 0 });
    expect(fuelTotals([{ standardFuel: 20, receivedFuel: 10 }], [{ receivedFuel: 5 }])).toEqual({ standard: 20, actual: 15, difference: 5 });
  });
  it('requires no invented tolerance to show signed figures, but needs it to flag an exception', () => {
    expect(emptyExceptionConfig()).toEqual({ fuelPeriod: 'MONTH', fuelTolerancePercent: null });
    expect(compareFuel(400, 350, null)).toMatchObject({ state: 'INSUFFICIENT', difference: -50 });
    expect(compareFuel(400, 350, 10)).toMatchObject({ state: 'VIOLATION', difference: -50, limit: 385, thresholdPercent: 10 });
    expect(compareFuel(400, 350, 10).ratioPercent).toBeCloseTo(114.285714);
    expect(compareFuel(400, 350, 10).excessPercent).toBeCloseTo(14.285714);
    expect(compareFuel(385, 350, 10).state).toBe('NORMAL');
    expect(compareFuel(350, 400, 10)).toMatchObject({ state: 'REVIEW', difference: 50 });
    expect(compareFuel(380, 400, 10)).toMatchObject({ state: 'NORMAL', difference: 20, ratioPercent: 95 });
    expect(compareFuel(360, 400, 10).state).toBe('NORMAL');
    expect(compareFuel(359, 400, 10).state).toBe('REVIEW');
    expect(compareFuel(380, 400, null).state).toBe('INSUFFICIENT');
  });
  it('compares the running monthly total strictly above tolerance, keeping zero tolerance', () => {
    expect(compareFuel(110, 100, 10).state).toBe('NORMAL');
    expect(compareFuel(110.01, 100, 10).state).toBe('VIOLATION');
    expect(compareFuel(0, 0, 0).state).toBe('INSUFFICIENT');
    expect(compareFuel(1, 0, 0).state).toBe('INSUFFICIENT');
    expect(compareFuel(null, 100, 0).state).toBe('INSUFFICIENT');
  });
  it('uses calendar months for fuel and complete weeks for the missing-report filter', () => {
    expect(periodFor('2026-01-01', 'WEEK')).toEqual({ from: '2025-12-29', to: '2026-01-04' });
    expect(periodFor('2024-02-29', 'MONTH')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  });
  it('waits until after D+3 in local time and requires confirmation', () => {
    const now = new Date('2026-11-13T17:00:00Z');
    expect(localToday(now)).toBe('2026-11-14');
    expect(missingReport('2026-11-11', false, now)).toBe(false);
    expect(missingReport('2026-11-10', false, now)).toBe(true);
    expect(missingReport('2026-11-10', true, now)).toBe(false);
  });
  it('keeps the threshold version of past months', () => {
    const versions = [{ version: 1, effectiveFrom: '2026-10-01', config: { fuelPeriod: 'MONTH' as const, fuelTolerancePercent: 10 }, actorId: 1, actorName: 'Test', reason: 'Test', savedAt: '' }, { version: 2, effectiveFrom: '2026-11-14', config: { fuelPeriod: 'MONTH' as const, fuelTolerancePercent: 20 }, actorId: 1, actorName: 'Test', reason: 'Test', savedAt: '' }];
    expect(revisionOn(versions, '2026-09-30')).toBeUndefined();
    expect(revisionOn(versions, '2026-10-31')?.config.fuelTolerancePercent).toBe(10);
    expect(revisionOn(versions, '2026-11-14')?.config.fuelTolerancePercent).toBe(20);
  });
  it('preserves the D+3 violation when the report has been added late', () => {
    const now = new Date('2026-11-13T17:00:00Z');
    expect(reportFollowUp('2026-11-10', true, undefined, now, false)).toMatchObject({ state: 'VIOLATION', reportOverdue: true, reason: expect.stringContaining('đã bổ sung') });
    expect(reportFollowUp('2026-11-10', true, undefined, now, true)).toMatchObject({ state: 'NORMAL', reportOverdue: false });
  });
});
