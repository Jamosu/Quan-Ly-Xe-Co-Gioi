import type { WorkLocationInput } from './workLocationsApi';
import type { AssignmentReferenceUnit, outsideWorkColumns } from '../../../backend/src/common/utils/work-plan-excel-columns';
import { apiClient } from './client';
import type { WorkRecordFilters } from '../utils/workRecordFilters';
import type { DailyStatus } from './dailyReportsApi';

export interface WorkSnapshot { workStop?: { at: string; code: string; beforeStart: boolean }; unitName: string; driverName: string; driverCode: string; assetName: string; assetCode: string; jobName: string; jobCode: string; supplementalAssetKey?: string; supplementalAssetCode?: string; supplementalAssetName?: string; teamLeaderEmployeeId?: number; teamLeaderName?: string }
export type WorkDisplayStatus = 'PENDING_ASSIGNMENT' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED';
export type WorkAssignmentStatus = Exclude<WorkDisplayStatus, 'PENDING_ASSIGNMENT'>;
export type WorkAssignmentFilterStatus = WorkAssignmentStatus | 'LATE_RECEIPT';
export type WorkAssignmentStatusCounts = Record<WorkAssignmentStatus, number> & { LATE_RECEIPT?: number };

export interface PendingFleetWork {
  id: number;
  title: string;
  workLocation: string;
  startDate: string;
  expectedEndDate: string | null;
  managementUnit: { name: string };
  plan: { id: number; displayCode: string };
  displayStatus: 'PENDING_ASSIGNMENT';
}

export interface FleetWorkEntry extends WorkLocationInput {
  canAdjust?: boolean;
  acknowledgedAt?: string | null;
  acknowledgedOnBehalfBy?: string;
  displayStatus?: WorkAssignmentStatus;
  schedules?: Array<{ reportable: boolean }>;
  displayCode?: string; planningRecord?: { id: number; displayCode: string; title: string } | null;
  batchId?: number | null; batch?: FleetWorkBatch | null; continuationOfId?: number | null; scheduleActive?: boolean; hasSubmittedReport?: boolean; _count?: { dailyReports: number };
  id: number; clientRequestId: string; managementUnitId: number; driverEmployeeId: number; vehicleId: number | null; implementId: number | null; jobId: string;
  title: string; workLocation: string; startAt: string; endAt: string; plannedQuantity: number | null; outputUnit: string | null; notes: string | null;
  snapshotJson: WorkSnapshot; version: number; createdAt: string; updatedAt: string; createdBy: { fullName: string }; updatedBy: { fullName: string };
}
export interface FleetWorkContext {
  units: Array<{ id: number; code: string; name: string; complexCode: string }>;
  jobs: Array<{ id: string; code: string; name: string; parentCode?: string | null; parentName?: string | null; metadataJson?: { targetUnit?: string } }>;
  assets: WorkAsset[];
  otherAssets?: WorkAsset[];
  drivers: Array<{ id: number; empCode: string; fullName: string }>;
  teamLeaders?: FleetWorkContext['drivers'];
}
export interface WorkAsset { id: number; code: string; name: string; type: 'VEHICLE' | 'IMPLEMENT'; assetGroup: string; allowedJobIds: string[] }
export interface FleetWorkQuery extends WorkRecordFilters { search?: string; sortDirection?: 'asc' | 'desc'; startAt: string; endAt: string; includeUnfinished?: '1'; managementUnitId?: number; page?: number; limit?: number; availableOnly?: '1'; excludeAssignmentId?: number }
export interface FleetWorkSave extends WorkLocationInput {
  continuationOfId?: number; continuationVersion?: number;
  batchId?: number | null;
  supplementalAssetKey?: string | null;
  teamLeaderEmployeeId?: number;
  clientRequestId: string; managementUnitId: number; driverEmployeeId: number; vehicleId: number | null; implementId: number | null; jobId: string;
  title: string; workLocation: string; startAt: string; endAt: string; plannedQuantity: number | null; outputUnit: string | null; notes: string; expectedVersion?: number;
}
export interface FleetWorkHistory { id: number; action: string; createdAt: string; reason?: string | null; actor: { fullName: string }; oldValue?: FleetWorkEntry | null; newValue: FleetWorkEntry }
export interface WorkResourceData {
  assets: WorkAsset[]; drivers: FleetWorkContext['drivers'];
  assignments: Array<Pick<FleetWorkEntry, 'id' | 'title' | 'vehicleId' | 'implementId' | 'driverEmployeeId' | 'snapshotJson'> & { primaryAsset: boolean; schedules: Array<{ startAt: string; endAt: string }> }>;
}
export type WorkContinuation = FleetWorkEntry & { acceptedQuantity: number; remainingQuantity: number | null };
export interface FleetWorkBatch extends WorkLocationInput {
  canExportAssignments?: boolean;
  planId?: number | null; displayCode?: string; notes?: string | null;
  plan?: { id?: number; displayCode?: string; title: string; extractionStatus?: string; requestingEnterprise?: { name: string; parentCode?: string | null; parentName?: string | null } | null; requestingUnit?: { name: string; complexCode?: string } | null } | null;
  displayStatus?: 'PENDING_ASSIGNMENT' | 'ASSIGNED' | 'COMPLETED';
  acceptedHours?: number; workingDays?: number; reportDays?: number; productivity?: number | null;
  id: number; clientRequestId: string; managementUnitId: number; title: string; planReference: string | null; jobId: string; workLocation: string; targetQuantity: number; outputUnit: string; startDate: string; expectedEndDate: string | null;
  closedAt: string | null; version: number; createdAt: string; updatedAt: string; createdBy?: { fullName: string }; updatedBy?: { fullName: string }; managementUnit?: { name: string; complexCode?: string; status?: string }; job?: { name: string };
  acceptedQuantity: number; pendingQuantity: number; remainingQuantity: number; progress: number | null; standardFuel: number; receivedFuel: number; reportCount: number; acceptedCount: number;
}
const unwrap = <T,>(response: { data: { data?: T } }) => (response.data.data ?? response.data) as T;
export interface PlanAssignmentInput extends WorkLocationInput {
  line: number; planCode?: string; batchCode: string; date: string; startTime: string; endTime: string;
  workLocation?: string;
  vehicleCode: string; driverCode?: string; leaderCode?: string; driverName?: string; leaderName?: string;
  supplementalCode?: string; quantity?: number | null; notes?: string;
}
export interface PlanAssignmentResult { line: number; title: string; workCode: string | null; error: string | null; managementUnitId?: number; workLocation?: string; workLocationId?: string | null; canProposeWorkLocation?: boolean; fieldErrors?: Record<string, string[]> }
export type OutsideWorkExcelRow = Record<keyof typeof outsideWorkColumns, string> & { line: number; proposeWorkLocation?: boolean };
export interface OutsideWorkExcelResult {
  rows: { line: number; managementUnitId?: number; values: Record<string, string>; fieldErrors: Record<string, string[]>; error: string | null; canProposeWorkLocation?: boolean }[];
  saved: FleetWorkEntry[];
  references: AssignmentReferenceUnit[];
}
export const fleetWorkApi = {
  assignmentExcel: async (batchIds: number[]) => apiClient.post('/fleet-work/batches/assignment-excel', { batchIds }, { responseType: 'blob' }),
  planExcel: async (rows: PlanAssignmentInput[], preview: boolean, referenceBatchCodes?: string[]) => unwrap<{ rows: PlanAssignmentResult[]; references?: AssignmentReferenceUnit[]; referenceBatchUnits?: Record<string, number> }>(
    await apiClient.post('/fleet-work/plan-excel' + (preview ? '/preview' : ''), { rows, referenceBatchCodes }),
  ),
  forPlan: async (id: number, signal?: AbortSignal) => unwrap<{ plan: { id: number; title: string; displayCode: string; managementUnitId: number; extractionStatus: string; managementUnit: { name: string; code: string; complexCode: string } }; items: FleetWorkEntry[] }>(await apiClient.get(`/fleet-work/plan/${id}`, { signal })),
  detail: async (id: number, signal?: AbortSignal) => unwrap<FleetWorkEntry & { acknowledgedAt: string | null; diaries: { id: number; displayCode: string; reportDate: string; status: DailyStatus }[] }>(await apiClient.get(`/fleet-work/${id}`, { signal })),
  resources: async (params: FleetWorkQuery, signal?: AbortSignal) => unwrap<WorkResourceData>(await apiClient.get('/fleet-work/resources', { params, signal })),
  continuations: async (params: FleetWorkQuery, signal?: AbortSignal) => unwrap<WorkContinuation[]>(await apiClient.get('/fleet-work/continuations', { params, signal })),
  saveOutsidePlan: async (items: FleetWorkSave[]) => unwrap<FleetWorkEntry[]>(await apiClient.post('/fleet-work/outside-plan', { items })),
  outsidePlanTemplate: async (managementUnitId?: number) => apiClient.get<Blob>('/fleet-work/outside-plan/template', { responseType: 'blob', params: { managementUnitId } }),
  outsidePlanExcel: async (rows: OutsideWorkExcelRow[], preview: boolean, managementUnitId?: number) => unwrap<OutsideWorkExcelResult>(
    await apiClient.post('/fleet-work/outside-plan/excel' + (preview ? '/preview' : ''), { rows, managementUnitId }),
  ),
  saveDay: async (items: FleetWorkSave[]) => unwrap<FleetWorkEntry[]>(await apiClient.post('/fleet-work/day', { items })),
  batches: async (params: { managementUnitId?: number; date?: string; planId?: number; fromDate?: string; toDate?: string; includeUnfinished?: '1' }, signal?: AbortSignal) =>
    unwrap<FleetWorkBatch[]>(await apiClient.get('/fleet-work/batches', { params, signal })),
  batch: async (id: number, signal?: AbortSignal, date?: string) => unwrap<FleetWorkBatch & { assignments: Array<FleetWorkEntry & { dailyReports: import('./dailyReportsApi').DailyEntry[] }> }>(await apiClient.get(`/fleet-work/batches/${id}`, { params: { date }, signal })),
  createBatch: async (data: Record<string, unknown>) => unwrap<FleetWorkBatch>(await apiClient.post('/fleet-work/batches', data)),
  closeBatch: async (row: FleetWorkBatch, closed: boolean, reason: string, endDate?: string) => unwrap<FleetWorkBatch>(await apiClient.put(`/fleet-work/batches/${row.id}/close`, { expectedVersion: row.version, closed, reason, endDate })),
  context: async (params: FleetWorkQuery, signal?: AbortSignal) => unwrap<FleetWorkContext>(await apiClient.get('/fleet-work/context', { params, signal })),
  pending: async (params: FleetWorkQuery, signal?: AbortSignal) => unwrap<{ items: PendingFleetWork[]; total: number }>(await apiClient.get('/fleet-work/pending', { params, signal })),
  list: async (params: FleetWorkQuery & { includeStatusCounts?: '1'; status?: WorkAssignmentFilterStatus }, signal?: AbortSignal) =>
    unwrap<{ items: FleetWorkEntry[]; total: number; statusCounts?: WorkAssignmentStatusCounts }>(await apiClient.get('/fleet-work', { params, signal })),
  reportExport: async (params: FleetWorkQuery & { status?: WorkAssignmentFilterStatus }) =>
    unwrap<Array<FleetWorkEntry & { reports: import('./dailyReportsApi').DailyEntry[] }>>(await apiClient.get('/fleet-work/report-export', { params })),
  acknowledgeOnBehalf: async (id: number, data: { date: string; expectedVersion: number; phoneConfirmed: true }) =>
    unwrap<{ acknowledgedAt: string }>(await apiClient.post(`/fleet-work/${id}/acknowledge-on-behalf`, data)),
  save: async (data: FleetWorkSave, id?: number) => unwrap<FleetWorkEntry>(id ? await apiClient.put(`/fleet-work/${id}`, data) : await apiClient.post('/fleet-work', data)),
  history: async (id: number, signal?: AbortSignal) => unwrap<FleetWorkHistory[]>(await apiClient.get(`/fleet-work/${id}/history`, { signal })),
};
