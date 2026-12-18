import { DISPATCH_REPORT_FIELDS } from './dispatchOrderReport';

export const DAILY_REPORT_FIELDS = DISPATCH_REPORT_FIELDS;
export const dailyReportJobName = (values: Record<string, unknown>) => String(values.assignmentTitle || values.jobName || '');

export const VEHICLE_METER_FIELDS = ['meterStart', 'meterEnd', 'operatingTotal'];
export function dailyReportCellValue<T>(key: string, value: T): T | string {
  return VEHICLE_METER_FIELDS.includes(key) && (value == null || value === '' || value === 0 || typeof value === 'string' && value.trim() !== '' && Number(value) === 0) ? '-' : value;
}

export { dailyWorkTimeError, dailyWorkTimes, dailyWorkPeriod, scheduledWorkTimes, defaultDiaryHours, workRestPeriod, actualWorkHours } from '../../../backend/src/common/utils/daily-work-time';
