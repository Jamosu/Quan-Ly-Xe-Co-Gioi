import { periodFor } from '../../../backend/src/fleet-operations/work-exceptions.rules';
import { reportToday } from './dailyReportForm';
export type OperationalPeriod = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'CUSTOM';
export function operationalReportRange(mode: Exclude<OperationalPeriod, 'CUSTOM'>, anchor: string, today = reportToday()) {
  const day = new Date(anchor + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor) || !Number.isFinite(+day) || day.toISOString().slice(0, 10) !== anchor) throw new Error('Chọn mốc báo cáo hợp lệ.');
  const range = mode === 'DAY' ? { from: anchor, to: anchor } : mode === 'YEAR' ? { from: anchor.slice(0, 4) + '-01-01', to: anchor.slice(0, 4) + '-12-31' } : periodFor(anchor, mode);
  if (range.from > today) throw new Error('Kỳ báo cáo không được ở tương lai.');
  return { from: range.from, to: range.to > today ? today : range.to };
}
