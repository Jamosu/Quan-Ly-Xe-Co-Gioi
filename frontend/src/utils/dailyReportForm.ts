import { actualWorkHours, dailyWorkTimeError } from './dailyReportFields';
import { DAILY_DIARY_WORKFLOW } from '../../../backend/src/common/utils/daily-diary-workflow';
export { DAILY_DIARY_WORKFLOW, completeDiaryMeterPair, requiredDiaryMeasures } from '../../../backend/src/common/utils/daily-diary-workflow';
import type { DailyBatch, DailyStatus } from '../api/dailyReportsApi';
import { fuelQuotaForMeter, vehicleFuelMeter } from '../../../backend/src/common/utils/fuel-quota-meter';
import type { DailyContext, DailyEntry, DailyValues } from '../api/dailyReportsApi';
import { validWorkDate, workDateRange, workMonthRange, workYearRange } from './workDateRange';
import { readWorkRecordFilters } from './workRecordFilters';

export function updateDailyIdle<T extends { workStartTime: string; workEndTime: string; idleHours: string; actualHours: string }>(form: T, idleHours: string): T {
  const total = actualWorkHours(form.workStartTime, form.workEndTime, { start: '11:00', end: '13:00', enabled: false });
  return { ...form, idleHours, ...(total != null && idleHours !== '' && Number.isFinite(Number(idleHours)) ? { actualHours: String(Math.max(0, Math.round((total - Number(idleHours)) * 1e6) / 1e6)) } : {}) };
}

export const reportToday = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
export const validReportMonth = (value: string | null) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '') ? value! : reportToday().slice(0, 7);
export const DAILY_STATUSES: Record<DailyStatus, string> = DAILY_DIARY_WORKFLOW.staffDirectCompletion ? { DRAFT: 'Chờ nhập nhật ký', SUBMITTED_ON_TIME: 'Chờ nhập nhật ký', ACCEPTED: 'Hoàn thành', REVISION_REQUESTED: 'Chờ nhập nhật ký' } : { DRAFT: 'Nháp', SUBMITTED_ON_TIME: 'Chờ xác nhận', ACCEPTED: 'Đã xác nhận', REVISION_REQUESTED: 'Trả lại chỉnh sửa' };
export const AWAITING_DIARY_ENTRY = 'Chờ nhập nhật ký';
export const WORK_DIARY_STATUSES: Record<DailyStatus, string> = {
  ...DAILY_STATUSES, DRAFT: AWAITING_DIARY_ENTRY, ACCEPTED: 'Hoàn thành',
};
export const dateInMonth = (month: string) => reportToday().startsWith(month) ? reportToday() : `${month}-01`;
export function dailyDiaryListFilters(params: URLSearchParams) {
  const month = validReportMonth(params.get('month')), unit = params.get('unit') || '';
  const dayParam = params.get('day');
  const day = validWorkDate(dayParam) && dayParam.startsWith(month + '-') ? dayParam : '';
  const customPeriod = params.has('fromDate') || params.has('toDate');
  const currentDay = reportToday();
  const annual = !customPeriod && !params.has('month') && !day;
  const range = workDateRange(params, day ? { fromDate: day, toDate: day } : annual ? workYearRange(currentDay) : workMonthRange(month));
  const { fromDate, toDate } = range;
  const invalidRange = fromDate > toDate;
  const date = customPeriod && !invalidRange && (currentDay < fromDate || currentDay > toDate) ? fromDate : day || dateInMonth(month);
  const period = annual ? { ...range, includeUnfinished: '1' as const } : customPeriod ? range : day ? { date: day } : { month };
  const recordFilters = readWorkRecordFilters(params);
  const query = { ...period, ...recordFilters, managementUnitId: unit ? Number(unit) : undefined };
  return { month, unit, day, annual, range, fromDate, toDate, invalidRange, date, query };
}
export const numericKeys = ['meterStart', 'meterEnd', 'actualOutput', 'actualHours', 'idleHours', 'fuelRate', 'receivedFuel'];
export const activityLabels: Record<string, string> = { WORKING: 'Có hoạt động', READY_IDLE: 'Sẵn sàng, không hoạt động', BROKEN_WAITING: 'Hỏng, chờ xử lý', IN_WORKSHOP: 'Đang sửa chữa / bảo dưỡng' };
export const blank = { workStartTime: '', workEndTime: '', activity: 'WORKING', activityReason: '', lateEntryReason: '', assignmentId: '', assignmentVersion: '', meterChangeId: '', assetKey: '', supplementalAssetKey: '', jobId: '', operatorName: '', operatorEmployeeId: '', teamLeaderEmployeeId: '', workLocation: '', workLocationId: '', workFenceId: '', meterType: 'HOURS' as 'HOURS' | 'KM', meterStart: '', meterEnd: '', actualOutput: '', outputUnit: '', actualHours: '', idleHours: '', fuelRate: '', receivedFuel: '', notes: '' };
export interface DailyForm extends Omit<typeof blank, 'meterType'> { meterType: 'HOURS' | 'KM'; reportDate: string; managementUnitId: string; clientRequestId: string }
export type DailyReportCreateState = { continueReport?: DailyEntry; annualList?: boolean };
export type PendingDailyReport = { payload: DailyBatch; forms: DailyForm[]; keep: boolean };
export const dailyReportPendingKey = (userId: number | string | undefined) => `fleet-daily-pending:${userId}`;
export function readDailyReportPending(userId: number | string | undefined): PendingDailyReport | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(dailyReportPendingKey(userId)) || 'null');
    return saved?.payload?.rows?.length && saved.forms?.length ? saved : null;
  } catch {
    return null;
  }
}
type DailyAsset = DailyContext['assets'][number];
const assetKeyOf = (asset: DailyAsset) => `${asset.type}:${asset.id}`;
export const dailyAssetNameOptions = (assets: DailyAsset[] = []) => assets.map(asset => ({ value: assetKeyOf(asset), label: asset.name, subLabel: asset.code }));
export const dailySupplementalLabel = (values?: DailyValues) => values?.supplementalAssetName ? [values.supplementalAssetName, values.supplementalAssetCode].filter(Boolean).join(' · ') : '';
export const assetFuelRate = (meterType:DailyForm['meterType'],asset?:DailyAsset)=>String(fuelQuotaForMeter(asset,meterType)??'');


export function dailyAssetCodeOptions(assets: DailyAsset[], current?: DailyAsset) {
  if (!current) return [];
  return assets
    .filter(asset => asset.type === current.type && (
      asset.id === current.id || current.vehicleTypeId != null && asset.vehicleTypeId === current.vehicleTypeId
    ))
    .map(asset => ({ value: assetKeyOf(asset), label: asset.code, subLabel: asset.name }));
}

export function changeDailyAsset(row: DailyForm, assetKey: string, assets: DailyAsset[]): Partial<DailyForm> | undefined {
  if (row.assetKey === assetKey) return;
  const next = assets.find(asset => assetKeyOf(asset) === assetKey);
  if (assetKey && !next) return;
  const meterType = vehicleFuelMeter(next, row.meterType);
  const fuelRate = assetFuelRate(meterType, next);
  if (!row.assetKey) return { assetKey, meterType, meterChangeId: '', fuelRate };

  const previous = assets.find(asset => assetKeyOf(asset) === row.assetKey);
  const hasReadings = [row.meterStart, row.meterEnd, row.actualHours, row.idleHours, row.receivedFuel].some(value => value !== '')
    || (row.fuelRate !== '' && row.fuelRate !== assetFuelRate(row.meterType, previous));
  if (hasReadings && !window.confirm('Đổi MMTB sẽ xóa chỉ số đồng hồ, số giờ và nhiên liệu thực nhận của máy cũ, đồng thời cập nhật định mức theo máy mới. Bạn có muốn tiếp tục?')) return;
  return { assetKey, meterType, meterChangeId: '', supplementalAssetKey: '', workFenceId: '', fuelRate, meterStart: '', meterEnd: '', actualHours: '', idleHours: '', receivedFuel: '' };
}
export const newDailyForm = (month: string, unit: string): DailyForm => ({ ...blank, reportDate: dateInMonth(month), managementUnitId: unit, clientRequestId: crypto.randomUUID() });
export const dailyFormHasData = (row: DailyForm) => row.activity !== 'WORKING' || Object.keys(blank).some(key => !['activity', 'meterType', 'teamLeaderEmployeeId'].includes(key) && (row[key as keyof DailyForm] ?? '') !== '');
export function dailyFormComplete(row: DailyForm, month: string) {
  const date = new Date(`${row.reportDate}T00:00:00Z`);
  if (row.activity === 'WORKING' && dailyWorkTimeError(row.workStartTime, row.workEndTime)) return false;
  const numbers = numericKeys.every(key => row[key as keyof DailyForm] === '' || Number.isFinite(Number(row[key as keyof DailyForm])) && Number(row[key as keyof DailyForm]) >= 0);
  const total = row.meterStart !== '' && row.meterEnd !== '' ? Number(row.meterEnd) - Number(row.meterStart) : null;
  if (row.activity !== 'WORKING') return !!(row.reportDate.startsWith(`${month}-`) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === row.reportDate && row.assetKey && row.activityReason.trim() && (row.receivedFuel === '' || Number.isFinite(Number(row.receivedFuel)) && Number(row.receivedFuel) >= 0));
  return !!(row.reportDate.startsWith(`${month}-`) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === row.reportDate && row.assetKey && row.jobId && row.operatorName.trim() && row.workLocation.trim() && numbers
    && (row.meterEnd === '' || row.meterStart !== '') && (total == null || total > 0) && Number(row.idleHours || 0) + Number(row.actualHours || 0) <= 24
    && (row.meterType !== 'HOURS' || total == null || total <= 24) && (!(Number(row.actualOutput) > 0) || row.outputUnit.trim()));
}
export function dailyPayload(form: DailyForm, submit: boolean, expectedVersion?: number): Record<string, unknown> {
  const [assetType, assetId] = form.assetKey.split(':');
  return { workStartTime: form.workStartTime || null, workEndTime: form.workEndTime || null, clientRequestId: form.clientRequestId, reportDate: form.reportDate, managementUnitId: Number(form.managementUnitId),
    activity: form.activity, activityReason: form.activityReason, lateEntryReason: form.lateEntryReason,
    ...(form.activity === 'WORKING' && form.assignmentId ? { assignmentId: Number(form.assignmentId), assignmentVersion: Number(form.assignmentVersion) } : {}),
    ...(form.activity === 'WORKING' && form.meterChangeId ? { meterChangeId: form.meterChangeId === 'ORIGINAL' ? null : Number(form.meterChangeId) } : {}),
    ...(assetType === 'VEHICLE' ? { vehicleId: Number(assetId) } : { implementId: Number(assetId) }), jobId: form.jobId, meterType: form.meterType, supplementalAssetKey: form.supplementalAssetKey || null,
    ...(form.activity === 'WORKING' && !form.assignmentId && form.operatorEmployeeId ? { operatorEmployeeId: Number(form.operatorEmployeeId) } : {}),
    operatorName: form.operatorName, teamLeaderEmployeeId: form.teamLeaderEmployeeId ? Number(form.teamLeaderEmployeeId) : null, workLocation: form.workLocation, ...(form.workLocationId ? { workLocationId: form.workLocationId } : {}), ...(form.workFenceId ? { workFenceId: form.workFenceId } : { workFenceId: null }), outputUnit: form.outputUnit, notes: form.notes,
    ...Object.fromEntries(numericKeys.filter(key => key !== 'actualHours' || form.actualHours !== '').map(key => [key, form[key as keyof DailyForm] === '' ? null : Number(form[key as keyof DailyForm])])), expectedVersion, submit };
}
export const isSampleReportLeader = (name?: string | number | null) => typeof name === 'string' && /^\[mẫu\]/iu.test(name.normalize('NFC').trim());

export function continueDailyForm(row: DailyEntry, month: string): DailyForm {
  const v = row.valuesJson;
  if (row.reportKind === 'ACTIVITY') return { ...newDailyForm(month, String(row.managementUnitId)), activity: row.activity || String(v.activity || 'READY_IDLE'), activityReason: row.reason || String(v.activityReason || ''), assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` };
  return { ...newDailyForm(month, String(row.managementUnitId)), assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, jobId: row.jobId, meterType: row.meterType,
    operatorName: String(v.operatorName || ''), operatorEmployeeId: String(row.operatorEmployeeId ?? ''), teamLeaderEmployeeId: isSampleReportLeader(v.teamLeaderName) ? '' : String(v.teamLeaderEmployeeId ?? ''), workLocation: String(v.workLocation || ''), workLocationId: String(v.workLocationId || ''), outputUnit: String(v.outputUnit || ''), fuelRate: v.fuelRate == null ? '' : String(v.fuelRate), meterStart: v.meterEnd == null ? '' : String(v.meterEnd) };
}
