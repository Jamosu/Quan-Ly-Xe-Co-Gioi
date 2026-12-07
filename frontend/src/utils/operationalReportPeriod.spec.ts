import { operationalReportRange } from './operationalReportPeriod';
it('uses calendar days, Monday weeks, leap-year months and clipped current periods', () => {
  const today = '2026-11-17';
  expect(operationalReportRange('DAY', today, today)).toEqual({ from: today, to: today });
  expect(operationalReportRange('WEEK', today, today)).toEqual({ from: '2026-11-16', to: today });
  expect(operationalReportRange('MONTH', '2024-02-14', today)).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  expect(operationalReportRange('YEAR', today, today)).toEqual({ from: '2026-01-01', to: today });
  expect(operationalReportRange('YEAR', '2025-11-17', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
  expect(() => operationalReportRange('DAY', '2026-11-18', today)).toThrow();
  expect(() => operationalReportRange('MONTH', '2026-02-30', today)).toThrow();
});
