export const EXCEPTION_NAMES = { FUEL: 'Vượt định mức nhiên liệu', MISSING: 'Chưa báo cáo quá hạn', IDLE: 'Không giao việc và không có nhật ký trong 3 ngày', CAPABILITY: 'Sai công năng', PURPOSE: 'Sai mục đích bàn giao', PRODUCTIVITY: 'Năng suất bất thường', GPS: 'Sai lệch GPS–nhật ký' } as const;
export const inactiveExceptionKinds = ['IDLE', 'CAPABILITY', 'PRODUCTIVITY'];
export const excludedCurrentExceptionKinds = [...inactiveExceptionKinds, 'GPS'];
export type ExceptionKind = keyof typeof EXCEPTION_NAMES;
export type EvaluationState = 'NORMAL' | 'VIOLATION' | 'INSUFFICIENT' | 'REVIEW';
export interface ExceptionConfig { fuelPeriod: 'MONTH'; fuelTolerancePercent: number | null; gpsHoursTolerance?: number | null; gpsMaxGapMinutes?: number | null }
export interface ConfigRevision { effectiveFrom: string; config: ExceptionConfig; version: number; actorId: number; actorName: string; reason: string; savedAt: string }
export interface ExceptionEvidence {
  kind: ExceptionKind; key: string; assetKey: string; assetCode: string; assetName: string; managementUnitId: number;
  from: string; to: string; state: EvaluationState; reason: string; actual: number | null; standard: number | null;
  limit: number | null; difference?: number | null; ratioPercent?: number | null; excessPercent?: number | null; thresholdPercent?: number | null; reportIds: number[]; dayReportIds: number[]; configVersion: number | null; details: Record<string, unknown>;
}
export const dateText = (value: Date) => value.toISOString().slice(0, 10);
export const localToday = (now = new Date()) => dateText(new Date(+now + 7 * 3600000));
export const revisionOn = (versions: ConfigRevision[], date: string) => [...versions].reverse().find(row => row.effectiveFrom <= date);
export const emptyExceptionConfig = (): ExceptionConfig => ({ fuelPeriod: 'MONTH', fuelTolerancePercent: null });
export function periodFor(date: string, mode: 'WEEK' | 'MONTH') {
  const start = new Date(`${date}T00:00:00Z`), end = new Date(start);
  if (mode === 'MONTH') { start.setUTCDate(1); end.setUTCMonth(end.getUTCMonth() + 1, 0); }
  else { start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7); end.setTime(+start + 6 * 86400000); }
  return { from: dateText(start), to: dateText(end) };
}
export function fuelTotals(work: Record<string, unknown>[], idle: Record<string, unknown>[]) {
  const values = [...work, ...idle], valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const actual = values.length && values.every(row => valid(row.receivedFuel)) ? values.reduce((sum, row) => sum + Number(row.receivedFuel), 0) : null;
  const standard = values.length && work.every(row => valid(row.standardFuel)) ? work.reduce((sum, row) => sum + Number(row.standardFuel), 0) : null;
  return { actual, standard, difference: actual != null && standard != null ? Math.round((standard - actual) * 1e6) / 1e6 : null };
}
export function compareFuel(actual: number | null, standard: number | null, tolerance: number | null): Pick<ExceptionEvidence, 'state' | 'reason' | 'actual' | 'standard' | 'limit' | 'difference' | 'ratioPercent' | 'excessPercent' | 'thresholdPercent'> {
  const limit = standard != null && tolerance != null ? Math.round(standard * (1 + tolerance / 100) * 1e6) / 1e6 : null;
  const difference = actual != null && standard != null ? Math.round((standard - actual) * 1e6) / 1e6 : null;
  const ratioPercent = actual != null && standard != null && standard > 0 ? actual * 100 / standard : null;
  const excessPercent = ratioPercent == null ? null : ratioPercent - 100;
  const result = { actual, standard, limit, difference, ratioPercent, excessPercent, thresholdPercent: tolerance };
  if (actual == null || standard == null || standard < 0) return { ...result, state: 'INSUFFICIENT', reason: 'Chưa có đủ nhiên liệu thực nhận hoặc định mức trong nhật ký đã xác nhận của tháng.' };
  const comparison = `Định mức tháng ${standard} lít − thực nhận ${actual} lít = ${difference! > 0 ? '+' : ''}${difference} lít.`;
  if (ratioPercent == null) return { ...result, state: 'INSUFFICIENT', reason: `${comparison} Định mức bằng 0; không chia cho 0 để tính tỷ lệ.` };
  if (tolerance == null) return { ...result, state: 'INSUFFICIENT', reason: `${comparison} Tỷ lệ thực nhận / định mức = ${ratioPercent}%. Chưa cấu hình ngưỡng cảnh báo.` };
  if (actual < standard * (1 - tolerance / 100) - 1e-6) return { ...result, state: 'REVIEW', reason: `${comparison} Tỷ lệ thực nhận / định mức = ${ratioPercent}%, dưới ${100 - tolerance}%. Cảnh báo hiệu quả – cần xem xét định mức. Chuyên viên Cơ giới kiểm tra định mức so với thực tế; hệ thống không tự điều chỉnh định mức.` };
  return { ...result, state: actual > limit! + 1e-6 ? 'VIOLATION' : 'NORMAL', reason: `${comparison} Tỷ lệ thực nhận / định mức = ${ratioPercent}%, chênh ${excessPercent! > 0 ? '+' : ''}${excessPercent}%. Không cảnh báo trong khoảng ${100 - tolerance}%–${100 + tolerance}%, gồm hai mốc biên.` };
}
export function missingReport(date: string, confirmed: boolean, now = new Date(), overdueAt?: Date) {
  return !confirmed && (overdueAt ? now >= overdueAt : +new Date(`${localToday(now)}T00:00:00Z`) - +new Date(`${date}T00:00:00Z`) > 3 * 86400000);
}

export interface ScheduleGap {
  firstDay: string;
  active: boolean;
  lastScheduledDay?: string;
  level?: 'REMINDER' | 'ALERT';
  endedOn?: string;
}

export function openScheduleGap(lastScheduledDay: string | undefined, today: string) {
  if (!lastScheduledDay) return null;
  const last = +new Date(lastScheduledDay + 'T00:00:00Z');
  const warningDay = dateText(new Date(last + 2 * 86400000));
  const alertDay = dateText(new Date(last + 4 * 86400000));
  return warningDay <= today ? { firstDay: dateText(new Date(last + 86400000)), warningDay, alertDay } : null;
}

export function scheduleGapReason(gap: ScheduleGap) {
  const label = gap.level === 'ALERT' ? 'Cảnh báo từ ngày thứ tư' : 'Nhắc từ ngày thứ hai';
  return `${label}. Chưa được giao việc từ ${gap.firstDay}.`;
}

export function reportFollowUp(day: string, reported: boolean, scheduleGap: ScheduleGap | undefined, now: Date, reportedOnTime = reported, overdueAt?: Date) {
  const reportOverdue = missingReport(day, reportedOnTime, now, overdueAt);
  const state: EvaluationState = reportOverdue ? 'VIOLATION' : scheduleGap?.active ? 'REVIEW' : 'NORMAL';
  const deadlineName = overdueAt ? `hạn ngày ${localToday(overdueAt)}` : 'D+3';
  const reportReason = !reportOverdue ? '' : reported
    ? `Xe-ngày ${day} đã bổ sung nhật ký hoặc tình trạng xe sau ${overdueAt ? deadlineName : 'hạn D+3'}.`
    : `Xe-ngày ${day} đã quá ${deadlineName}, chưa có nhật ký làm việc hoặc tình trạng không hoạt động đã xác nhận.`;
  const scheduleReason = scheduleGap?.active ? scheduleGapReason(scheduleGap) : '';
  const reason = [reportReason, scheduleReason].filter(Boolean).join(' ') || (reported
    ? `Xe-ngày ${day} đã có nhật ký hoặc tình trạng không hoạt động được xác nhận.`
    : 'Đã đối chiếu lại lịch giao việc và thời hạn báo cáo.');
  return { state, reason, reportOverdue };
}
