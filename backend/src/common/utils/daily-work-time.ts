export type DailyWorkTimes = { workStartTime?: string | null; workEndTime?: string | null; scheduledStartTime?: string | null; scheduledEndTime?: string | null };

export interface WorkRestPeriod { start: string; end: string; enabled: boolean }
export const DEFAULT_WORK_REST: WorkRestPeriod = { start: '11:00', end: '13:00', enabled: true };

export function workRestPeriod(metadata: unknown): WorkRestPeriod {
  const value = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>).dailyRestPeriod : null;
  if (!value || typeof value !== 'object') return { ...DEFAULT_WORK_REST };
  const saved = value as Record<string, unknown>;
  return typeof saved.start === 'string' && typeof saved.end === 'string' && !dailyWorkTimeError(saved.start, saved.end)
    ? { start: saved.start, end: saved.end, enabled: saved.enabled !== false } : { ...DEFAULT_WORK_REST };
}

export function defaultDiaryHours(start?: string | null, end?: string | null, rest: WorkRestPeriod = DEFAULT_WORK_REST) {
  const total = actualWorkHours(start, end, { ...rest, enabled: false });
  const net = actualWorkHours(start, end, rest);
  const idleHours = total == null || net == null ? actualWorkHours(rest.start, rest.end, { ...rest, enabled: false }) ?? 0 : Math.round((total - net) * 1e6) / 1e6;
  return { idleHours: rest.enabled ? idleHours : 0, actualHours: net };
}

export function actualWorkHours(start?: string | null, end?: string | null, rest: WorkRestPeriod = DEFAULT_WORK_REST): number | null {
  if (!start || !end || dailyWorkTimeError(start, end)) return null;
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const first = minutes(start), last = minutes(end);
  const overlap = rest.enabled ? Math.max(0, Math.min(last, minutes(rest.end)) - Math.max(first, minutes(rest.start))) : 0;
  return Math.round((last - first - overlap) / 60 * 1e6) / 1e6;
}

export function dailyWorkTimeError(start?: string | null, end?: string | null): string {
  if (!start && !end) return '';
  if (!start || !end) return 'Giờ làm việc: điền đủ Từ giờ và Đến giờ.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(end)) return 'Giờ làm việc: dùng định dạng HH:mm; chỉ Đến giờ được là 24:00.';
  return end > start ? '' : 'Giờ làm việc: Đến giờ phải sau Từ giờ trong cùng ngày.';
}

export function scheduledWorkTimes(start: Date | string, end: Date | string, date: string) {
  const first = Date.parse(date.slice(0, 10) + 'T00:00:00+07:00'), last = first + 86400000;
  const a = Math.max(+new Date(start), first), b = Math.min(+new Date(end), last);
  if (!Number.isFinite(a + b) || a >= b) return {};
  const clock = (value: number) => new Date(value + 7 * 3600000).toISOString().slice(11, 16);
  return { scheduledStartTime: clock(a), scheduledEndTime: b === last ? '24:00' : clock(b) };
}

export function dailyWorkTimes(value: DailyWorkTimes) {
  const recorded = Object.prototype.hasOwnProperty.call(value, 'workStartTime') || Object.prototype.hasOwnProperty.call(value, 'workEndTime');
  return { workStartTime: (recorded ? value.workStartTime : value.scheduledStartTime) || '', workEndTime: (recorded ? value.workEndTime : value.scheduledEndTime) || '', fromSchedule: !recorded && !!value.scheduledStartTime };
}

export function dailyWorkPeriod(value: DailyWorkTimes) {
  const times = dailyWorkTimes(value);
  return times.workStartTime || times.workEndTime ? `${times.workStartTime || '—'} – ${times.workEndTime || '—'}` : '';
}
