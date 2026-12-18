import type { DailyBatch, DailyStatus } from '../api/dailyReportsApi';
import { fuelQuotaForMeter } from '../../../backend/src/common/utils/fuel-quota-meter';
import type { DailyContext, DailyEntry, DailyValues } from '../api/dailyReportsApi';

export const reportToday = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
export const validReportMonth = (value: string | null) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '') ? value! : reportToday().slice(0, 7);
export const DAILY_STATUSES: Record<DailyStatus, string> = { DRAFT: 'Nháp', SUBMITTED_ON_TIME: 'Chờ xác nhận', ACCEPTED: 'Đã xác nhận', REVISION_REQUESTED: 'Trả lại chỉnh sửa' };
export const WORK_DIARY_STATUSES: Record<DailyStatus, string> = { ...DAILY_STATUSES, ACCEPTED: 'Hoàn thành' };
export const dateInMonth = (month: string) => reportToday().startsWith(month) ? reportToday() : `${month}-01`;
export const numericKeys = ['meterStart', 'meterEnd', 'actualOutput', 'idleHours', 'fuelRate', 'receivedFuel'];
export const activityLabels: Record<string, string> = { WORKING: 'Có hoạt động', READY_IDLE: 'Sẵn sàng, không hoạt động', BROKEN_WAITING: 'Hỏng, chờ xử lý', IN_WORKSHOP: 'Đang sửa chữa / bảo dưỡng' };
export const blank = { activity: 'WORKING', activityReason: '', lateEntryReason: '', assignmentId: '', assignmentVersion: '', meterChangeId: '', assetKey: '', supplementalAssetKey: '', jobId: '', operatorName: '', teamLeaderEmployeeId: '', workLocation: '', workFenceId: '', meterType: 'HOURS' as 'HOURS' | 'KM', meterStart: '', meterEnd: '', actualOutput: '', outputUnit: '', actualHours: '', idleHours: '', fuelRate: '', receivedFuel: '', notes: '' };
export interface DailyForm extends Omit<typeof blank, 'meterType'> { meterType: 'HOURS' | 'KM'; reportDate: string; managementUnitId: string; clientRequestId: string }
export type DailyReportCreateState = { continueReport?: DailyEntry; imported?: { rows: DailyForm[]; notice: string } };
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
export const changeDailyMeter=(row:DailyForm,meterType:DailyForm['meterType'],assets:DailyAsset[])=>({meterType,meterChangeId:'',meterStart:'',meterEnd:'',fuelRate:assetFuelRate(meterType,assets.find(asset=>assetKeyOf(asset)===row.assetKey))});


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
  const hour=fuelQuotaForMeter(next,'HOURS'),km=fuelQuotaForMeter(next,'KM');
  const meterType=hour!=null&&km==null?'HOURS':km!=null&&hour==null?'KM':row.meterType;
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
  const numbers = numericKeys.every(key => row[key as keyof DailyForm] === '' || Number.isFinite(Number(row[key as keyof DailyForm])) && Number(row[key as keyof DailyForm]) >= 0);
  const total = row.meterStart !== '' && row.meterEnd !== '' ? Number(row.meterEnd) - Number(row.meterStart) : null;
  if (row.activity !== 'WORKING') return !!(row.reportDate.startsWith(`${month}-`) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === row.reportDate && row.assetKey && row.activityReason.trim() && (row.receivedFuel === '' || Number.isFinite(Number(row.receivedFuel)) && Number(row.receivedFuel) >= 0));
  return !!(row.reportDate.startsWith(`${month}-`) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === row.reportDate && row.assetKey && row.jobId && row.operatorName.trim() && row.workLocation.trim() && numbers
    && (row.meterEnd === '' || row.meterStart !== '') && (total == null || total >= 0) && Number(row.idleHours || 0) <= 24
    && (row.meterType !== 'HOURS' || total == null || total <= 24) && (!(Number(row.actualOutput) > 0) || row.outputUnit.trim()));
}
export function dailyPayload(form: DailyForm, submit: boolean, expectedVersion?: number): Record<string, unknown> {
  const [assetType, assetId] = form.assetKey.split(':');
  return { clientRequestId: form.clientRequestId, reportDate: form.reportDate, managementUnitId: Number(form.managementUnitId),
    activity: form.activity, activityReason: form.activityReason, lateEntryReason: form.lateEntryReason,
    ...(form.activity === 'WORKING' && form.assignmentId ? { assignmentId: Number(form.assignmentId), assignmentVersion: Number(form.assignmentVersion) } : {}),
    ...(form.activity === 'WORKING' && form.meterChangeId ? { meterChangeId: form.meterChangeId === 'ORIGINAL' ? null : Number(form.meterChangeId) } : {}),
    ...(assetType === 'VEHICLE' ? { vehicleId: Number(assetId) } : { implementId: Number(assetId) }), jobId: form.jobId, meterType: form.meterType, supplementalAssetKey: form.supplementalAssetKey || null,
    operatorName: form.operatorName, teamLeaderEmployeeId: form.teamLeaderEmployeeId ? Number(form.teamLeaderEmployeeId) : null, workLocation: form.workLocation, ...(form.workFenceId ? { workFenceId: form.workFenceId } : { workFenceId: null }), outputUnit: form.outputUnit, notes: form.notes,
    ...(expectedVersion && form.actualHours !== '' ? { actualHours: Number(form.actualHours) } : {}),
    ...Object.fromEntries(numericKeys.map(key => [key, form[key as keyof DailyForm] === '' ? null : Number(form[key as keyof DailyForm])])), expectedVersion, submit };
}
export const isSampleReportLeader = (name?: string | number | null) => typeof name === 'string' && /^\[mẫu\]/iu.test(name.normalize('NFC').trim());

export function continueDailyForm(row: DailyEntry, month: string): DailyForm {
  const v = row.valuesJson;
  if (row.reportKind === 'ACTIVITY') return { ...newDailyForm(month, String(row.managementUnitId)), activity: row.activity || String(v.activity || 'READY_IDLE'), activityReason: row.reason || String(v.activityReason || ''), assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` };
  return { ...newDailyForm(month, String(row.managementUnitId)), assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, jobId: row.jobId, meterType: row.meterType,
    operatorName: String(v.operatorName || ''), teamLeaderEmployeeId: isSampleReportLeader(v.teamLeaderName) ? '' : String(v.teamLeaderEmployeeId ?? ''), workLocation: String(v.workLocation || ''), outputUnit: String(v.outputUnit || ''), fuelRate: v.fuelRate == null ? '' : String(v.fuelRate), meterStart: v.meterEnd == null ? '' : String(v.meterEnd) };
}
