import { apiClient } from './client';
import type { WorkRecordFilters } from '../utils/workRecordFilters';
import type { FleetWorkEntry } from './fleetWorkApi';

export type DailyValues = Record<string, string | number | null>;
export type DailyStatus = 'DRAFT' | 'SUBMITTED_ON_TIME' | 'ACCEPTED' | 'REVISION_REQUESTED';
export interface DailyEntry {
  displayCode?: string; workCode?: string | null; planningRecord?: { id: number; displayCode: string } | null;
  reportKind?: 'WORK' | 'ACTIVITY'; activity?: string; reason?: string; snapshotJson?: DailyValues;
  meterChangeId?: number | null;
  driverMayEdit?: boolean;
  assignmentId?: number | null; operatorEmployeeId?: number | null;
  id: number; clientRequestId: string; reportDate: string; managementUnitId: number; vehicleId: number | null; implementId: number | null; jobId: string;
  meterType: 'HOURS' | 'KM'; status: DailyStatus; version: number; valuesJson: DailyValues; createdAt: string; updatedAt: string;
  createdBy: { fullName: string }; updatedBy: { fullName: string }; confirmedBy?: { fullName: string } | null;
}
export interface ScheduledDailyEntry {
  id: number;
  assignmentId: number;
  managementUnitId: number;
  reportDate: string;
  reportKind: 'SCHEDULED';
  status: 'AWAITING_ENTRY';
  workCode: string;
  valuesJson: DailyValues;
}
export type DailyListEntry = DailyEntry | ScheduledDailyEntry;
export type ScheduledDiaryInput = ScheduledDailyEntry & { input: {
  assignmentVersion: number; jobId: string; vehicleId: number | null; implementId: number | null;
  teamLeaderEmployeeId: number | null; teamLeaders: { id: number; fullName: string }[];
  meterType: DailyEntry['meterType']; fuelRates: DailyAssignment['fuelRates'];
} };
export type DiaryBatchInput = ScheduledDiaryInput | (DailyEntry & { reportKind: 'WORK' | 'ACTIVITY'; teamLeaders?: { id: number; fullName: string }[] });
export type DiaryDowntimeJob = { id: string; code: string; name: string };
export type DailyStatusCounts = Partial<Record<DailyStatus | 'AWAITING_ENTRY' | 'LATE_ENTRY', number>>;
export interface DailyContext {
  downtimeJobs?: DiaryDowntimeJob[];
  workFences?: import('../components/fleet/WorkFenceSelect').WorkFenceChoice[];
  teamLeaders?: Array<{ id: number; empCode: string; fullName: string }>;
  operators?: string[];
  operatorEmployees?: Array<{ id: number; empCode: string; fullName: string }>;
  workLocations?: Array<{ name: string; address?: string | null }>;
  workLocationChoices?: import('./workLocationsApi').WorkLocationChoice[];
  units: Array<{ id: number; code: string; name: string; complexCode: string; teamLeaderName?: string }>;
  jobs: Array<{ id: string; code: string; name: string; parentCode?: string | null; parentName?: string | null; metadataJson?: { targetUnit?: string; dailyRestPeriod?: { start: string; end: string; enabled: boolean } } }>;
  assets: Array<{ id: number; type: 'VEHICLE' | 'IMPLEMENT'; code: string; name: string; vehicleTypeId?: number | null; catalogAttributes?: {fuelQuotaHour?:string;fuelQuotaKm?:string}; effectiveFuelQuotaRate?:number|null; effectiveFuelQuotaUnit?:string|null; fuelQuotaRate?: number | null; fuelQuotaUnit?: string }>;
  supplementalAssets?: DailyContext['assets'];
}
export interface DailyHistory { id: number; action: string; createdAt: string; reason?: string; actor: { fullName: string }; oldValue?: DailyEntry; newValue: DailyEntry }
export type DailyAssignmentInputs = { restPeriod?: import('../../../backend/src/common/utils/daily-work-time').WorkRestPeriod } & Pick<DailyContext, 'teamLeaders' | 'supplementalAssets' | 'workFences'> & { assets: Array<DailyContext['assets'][number] & { fuelRates: DailyAssignment['fuelRates']; technicalStandard?: { id: number; version: number; fuelBasis: string; fuelRate: number; outputUnit: string } | null }> };
export interface DailyFilter extends WorkRecordFilters { diaryCode?: string; sortDirection?: 'asc' | 'desc'; includeActivity?: '1'; scheduledOnly?: '1'; includeUnfinished?: '1'; assetKey?: string; date?: string; month?: string; fromDate?: string; toDate?: string; managementUnitId?: number; assignmentId?: number; linkedOnly?: '1'; status?: string; page: number; limit: number }
export interface DailyAssignment extends Omit<FleetWorkEntry, 'createdBy' | 'updatedBy'> { reportCountForDay?: number; hasSubmittedReport?: boolean; fuelRates: { HOURS: number | null; KM: number | null } }
export interface DailyBatch { month: string; rows: Record<string, unknown>[]; importSource?: 'EXTERNAL_EXCEL' }
export interface DailyDuplicateRow { id: number; reportDate: string; assetKey: string; operatorName: string; jobName: string }
const unwrap = <T,>(response: { data: { data?: T } & Partial<T> }) => (response.data.data ?? response.data) as T;
export const dailyReportsApi = {
  correct: async (row: DailyEntry, fields: Record<string, unknown>, reason?: string) => unwrap<DailyEntry>(await apiClient.put(`/daily-reports/${row.id}/correction`, { ...fields, expectedVersion: row.version, reason })),
  unplannedBatch: async (items: { work: import('./fleetWorkApi').FleetWorkSave; report: Record<string, unknown> }[]) => unwrap<{ work: FleetWorkEntry; diary: DailyEntry }[]>(await apiClient.post('/daily-reports/unplanned/batch', { items })),
  unplanned: async (data: { work: import('./fleetWorkApi').FleetWorkSave; report: Record<string, unknown> }) => unwrap<{ work: FleetWorkEntry; diary: DailyEntry }>(await apiClient.post('/daily-reports/unplanned', data)),
  reviewBatch: async (managementUnitId: number, reportDate: string, rows: DailyEntry[], action: 'confirm' | 'reject', reason?: string, activities: import('./fleetOperationsApi').DayReport[] = []) => unwrap<DailyEntry[]>(await apiClient.post('/daily-reports/review-batch', { managementUnitId, reportDate, rows: rows.map(row => ({ id: row.id, version: row.version })), activityRows: activities.map(row => ({ id: row.id, version: row.version })), action, reason })),
  assignmentInputs: async (id: number, date: string, signal?: AbortSignal) => unwrap<DailyAssignmentInputs>(await apiClient.get(`/daily-reports/assignments/${id}/inputs`, { params: { date }, signal })),
  assignments: async (date: string, signal?: AbortSignal) => unwrap<DailyAssignment[]>(await apiClient.get('/daily-reports/assignments', { params: { date }, signal })),
  get: async (id: number, signal?: AbortSignal) => unwrap<DailyEntry>(await apiClient.get(`/daily-reports/${id}`, { signal })),
  previewReopen: async (ids: number[], signal?: AbortSignal) =>
    unwrap<DailyEntry[]>(await apiClient.get('/daily-reports/reopen-batch', { params: { ids: ids.join(',') }, signal })),
  previewFilteredReopen: async (params: Omit<DailyFilter, 'page' | 'limit'>, signal?: AbortSignal) =>
    unwrap<DailyEntry[]>(await apiClient.get('/daily-reports/reopen-batch/filtered', { params, signal })),
  reopenBatch: async (rows: DailyEntry[], reason: string) =>
    unwrap<DailyEntry[]>(await apiClient.post('/daily-reports/reopen-batch', { rows: rows.map(row => ({ id: row.id, version: row.version })), reason })),
  context: async (date: string, managementUnitId?: number, signal?: AbortSignal, includeLocationChoices = false) => unwrap<DailyContext>(await apiClient.get('/daily-reports/context', { params: { date, managementUnitId, includeLocationChoices: includeLocationChoices ? '1' : undefined }, signal })),
  list: async (params: DailyFilter, signal?: AbortSignal) => unwrap<{ items: DailyEntry[]; total: number; statusCounts?: DailyStatusCounts }>(await apiClient.get('/daily-reports', { params, signal })),
  diaryList: async (params: DailyFilter, signal?: AbortSignal) => unwrap<{ items: DailyListEntry[]; total: number; statusCounts?: DailyStatusCounts }>(await apiClient.get('/daily-reports', {
    params: { ...params, includeActivity: '1', includeScheduled: '1' }, signal,
  })),
  exportRows: async (params: Omit<DailyFilter, 'page' | 'limit'>) => unwrap<DailyEntry[]>(await apiClient.get('/daily-reports/export', { params })),
  duplicates: async (date: string, managementUnitId: number, signal?: AbortSignal) => unwrap<DailyDuplicateRow[]>(await apiClient.get('/daily-reports/duplicates', { params: { date, managementUnitId }, signal })),
  save: async (data: Record<string, unknown>, id?: number) => unwrap<DailyEntry>(id ? await apiClient.put(`/daily-reports/${id}`, data) : await apiClient.post('/daily-reports', data)),
  saveBatch: async (data: DailyBatch) => unwrap<DailyEntry[]>(await apiClient.post('/daily-reports/batch', data)),
  scheduledBatch: async (params: DailyFilter, signal?: AbortSignal) =>
    unwrap<{ items: DiaryBatchInput[]; total: number; downtimeJobs?: DiaryDowntimeJob[] }>(await apiClient.get('/daily-reports/scheduled-batch', { params, signal })),
  saveScheduledBatch: async (rows: Record<string, unknown>[]) =>
    unwrap<DailyEntry[]>(await apiClient.post('/daily-reports/scheduled-batch', { rows })),
  transition: async (row: DailyEntry, action: 'submit' | 'confirm' | 'reject' | 'reopen', reason?: string, incorrectAsset?: boolean) => unwrap<DailyEntry>(await apiClient.post(`/daily-reports/${row.id}/${action}`, { expectedVersion: row.version, reason, incorrectAsset })),
  history: async (id: number, activity = false) => unwrap<DailyHistory[]>(await apiClient.get(activity ? `/daily-reports/activity/${id}/history` : `/daily-reports/${id}/history`)),
};
