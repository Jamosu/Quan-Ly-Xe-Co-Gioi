import { apiClient } from './client';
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
export interface DailyContext {
  workFences?: import('../components/fleet/WorkFenceSelect').WorkFenceChoice[];
  teamLeaders?: Array<{ id: number; empCode: string; fullName: string }>;
  operators?: string[];
  workLocations?: Array<{ name: string; address?: string | null }>;
  units: Array<{ id: number; code: string; name: string; complexCode: string; teamLeaderName?: string }>;
  jobs: Array<{ id: string; code: string; name: string; metadataJson?: { targetUnit?: string } }>;
  assets: Array<{ id: number; type: 'VEHICLE' | 'IMPLEMENT'; code: string; name: string; vehicleTypeId?: number | null; catalogAttributes?: {fuelQuotaHour?:string;fuelQuotaKm?:string}; effectiveFuelQuotaRate?:number|null; effectiveFuelQuotaUnit?:string|null; fuelQuotaRate?: number | null; fuelQuotaUnit?: string }>;
  supplementalAssets?: DailyContext['assets'];
}
export interface DailyHistory { id: number; action: string; createdAt: string; reason?: string; actor: { fullName: string }; oldValue?: DailyEntry; newValue: DailyEntry }
export type DailyAssignmentInputs = Pick<DailyContext, 'teamLeaders' | 'supplementalAssets' | 'workFences'> & { assets: Array<DailyContext['assets'][number] & { fuelRates: DailyAssignment['fuelRates']; technicalStandard?: { id: number; version: number; fuelBasis: string; fuelRate: number; outputUnit: string } | null }> };
export interface DailyFilter { sortDirection?: 'asc' | 'desc'; includeActivity?: '1'; assetKey?: string; date?: string; month?: string; fromDate?: string; toDate?: string; managementUnitId?: number; assignmentId?: number; linkedOnly?: '1'; status?: string; page: number; limit: number }
export interface DailyAssignment extends Omit<FleetWorkEntry, 'createdBy' | 'updatedBy'> { reportCountForDay?: number; hasSubmittedReport?: boolean; fuelRates: { HOURS: number | null; KM: number | null } }
export interface DailyBatch { month: string; rows: Record<string, unknown>[] }
export interface DailyDuplicateRow { id: number; reportDate: string; assetKey: string; operatorName: string; jobName: string }
const unwrap = <T,>(response: { data: { data?: T } & Partial<T> }) => (response.data.data ?? response.data) as T;
export const dailyReportsApi = {
  correct: async (row: DailyEntry, fields: Record<string, unknown>, reason?: string) => unwrap<DailyEntry>(await apiClient.put(`/daily-reports/${row.id}/correction`, { ...fields, expectedVersion: row.version, reason })),
  unplannedBatch: async (items: { work: import('./fleetWorkApi').FleetWorkSave; report: Record<string, unknown> }[]) => unwrap<{ work: FleetWorkEntry; diary: DailyEntry }[]>(await apiClient.post('/daily-reports/unplanned/batch', { items })),
  unplanned: async (data: { work: import('./fleetWorkApi').FleetWorkSave; report: Record<string, unknown> }) => unwrap<{ work: FleetWorkEntry; diary: DailyEntry }>(await apiClient.post('/daily-reports/unplanned', data)),
  reviewBatch: async (managementUnitId: number, reportDate: string, rows: DailyEntry[], action: 'confirm' | 'reject', reason?: string, activities: import('./fleetOperationsApi').DayReport[] = []) => unwrap<DailyEntry[]>(await apiClient.post('/daily-reports/review-batch', { managementUnitId, reportDate, rows: rows.map(row => ({ id: row.id, version: row.version })), activityRows: activities.map(row => ({ id: row.id, version: row.version })), action, reason })),
  remind: async (id: number, date: string, clientRequestId: string) => unwrap<{ sent: number; driverName: string }>(await apiClient.post(`/daily-reports/assignments/${id}/remind`, { date, clientRequestId })),
  assignmentInputs: async (id: number, date: string, signal?: AbortSignal) => unwrap<DailyAssignmentInputs>(await apiClient.get(`/daily-reports/assignments/${id}/inputs`, { params: { date }, signal })),
  assignments: async (date: string, signal?: AbortSignal) => unwrap<DailyAssignment[]>(await apiClient.get('/daily-reports/assignments', { params: { date }, signal })),
  get: async (id: number, signal?: AbortSignal) => unwrap<DailyEntry>(await apiClient.get(`/daily-reports/${id}`, { signal })),
  context: async (date: string, managementUnitId?: number, signal?: AbortSignal) => unwrap<DailyContext>(await apiClient.get('/daily-reports/context', { params: { date, managementUnitId }, signal })),
  list: async (params: DailyFilter, signal?: AbortSignal) => unwrap<{ items: DailyEntry[]; total: number; statusCounts?: Partial<Record<DailyStatus, number>> }>(await apiClient.get('/daily-reports', { params, signal })),
  exportRows: async (params: Omit<DailyFilter, 'page' | 'limit'>) => unwrap<DailyEntry[]>(await apiClient.get('/daily-reports/export', { params })),
  duplicates: async (date: string, managementUnitId: number, signal?: AbortSignal) => unwrap<DailyDuplicateRow[]>(await apiClient.get('/daily-reports/duplicates', { params: { date, managementUnitId }, signal })),
  save: async (data: Record<string, unknown>, id?: number) => unwrap<DailyEntry>(id ? await apiClient.put(`/daily-reports/${id}`, data) : await apiClient.post('/daily-reports', data)),
  saveBatch: async (data: DailyBatch) => unwrap<DailyEntry[]>(await apiClient.post('/daily-reports/batch', data)),
  transition: async (row: DailyEntry, action: 'submit' | 'confirm' | 'reject' | 'reopen', reason?: string, incorrectAsset?: boolean) => unwrap<DailyEntry>(await apiClient.post(`/daily-reports/${row.id}/${action}`, { expectedVersion: row.version, reason, incorrectAsset })),
  history: async (id: number, activity = false) => unwrap<DailyHistory[]>(await apiClient.get(activity ? `/daily-reports/activity/${id}/history` : `/daily-reports/${id}/history`)),
};
