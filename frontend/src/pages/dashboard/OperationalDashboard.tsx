export { DailyOperationsSummary as OperationalDashboard } from './DailyOperationsSummary';
export const reportNumber = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
export const vehicleDayUrl = (assetKey: string, date: string, unit?: number | null) => `/bao-cao/xe-ngay?${new URLSearchParams({ assetKey, date, ...(unit ? { unit: String(unit) } : {}) })}`;
