import { apiClient } from './client';
import type { DailyStatus } from './dailyReportsApi';

export interface WorkSnapshot { unitName: string; driverName: string; driverCode: string; assetName: string; assetCode: string; jobName: string; jobCode: string; supplementalAssetKey?: string; supplementalAssetCode?: string; supplementalAssetName?: string; teamLeaderEmployeeId?: number; teamLeaderName?: string }
export type WorkDisplayStatus = 'PENDING_ASSIGNMENT' | 'ASSIGNED' | 'COMPLETED';
export type WorkAssignmentStatus = Exclude<WorkDisplayStatus, 'PENDING_ASSIGNMENT'>;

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

export interface FleetWorkEntry {
  displayStatus?: WorkAssignmentStatus;
  displayCode?: string; planningRecord?: { id: number; displayCode: string; title: string } | null;
  batchId?: number | null; batch?: FleetWorkBatch | null; continuationOfId?: number | null; scheduleActive?: boolean; hasSubmittedReport?: boolean; _count?: { dailyReports: number };
  id: number; clientRequestId: string; managementUnitId: number; driverEmployeeId: number; vehicleId: number | null; implementId: number | null; jobId: string;
  title: string; workLocation: string; startAt: string; endAt: string; plannedQuantity: number | null; outputUnit: string | null; notes: string | null;
  snapshotJson: WorkSnapshot; version: number; createdAt: string; updatedAt: string; createdBy: { fullName: string }; updatedBy: { fullName: string };
}
export interface FleetWorkContext {
  units: Array<{ id: number; code: string; name: string; complexCode: string }>;
  jobs: Array<{ id: string; code: string; name: string; metadataJson?: { targetUnit?: string } }>;
  assets: WorkAsset[];
  otherAssets?: WorkAsset[];
  drivers: Array<{ id: number; empCode: string; fullName: string }>;
  teamLeaders?: FleetWorkContext['drivers'];
}
export interface WorkAsset { id: number; code: string; name: string; type: 'VEHICLE' | 'IMPLEMENT'; assetGroup: string; allowedJobIds: string[] }
export interface FleetWorkQuery { search?: string; sortDirection?: 'asc' | 'desc'; startAt: string; endAt: string; managementUnitId?: number; page?: number; limit?: number; availableOnly?: '1'; excludeAssignmentId?: number }
export interface FleetWorkSave {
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
export interface FleetWorkBatch {
  planId?: number | null; displayCode?: string; notes?: string | null;
  plan?: { id?: number; displayCode?: string; title: string; requestingEnterprise?: { name: string; parentCode?: string | null; parentName?: string | null } | null; requestingUnit?: { name: string; complexCode?: string } | null } | null;
  acceptedHours?: number; workingDays?: number; reportDays?: number; productivity?: number | null;
  id: number; clientRequestId: string; managementUnitId: number; title: string; planReference: string | null; jobId: string; workLocation: string; targetQuantity: number; outputUnit: string; startDate: string; expectedEndDate: string | null;
  closedAt: string | null; version: number; createdAt: string; updatedAt: string; createdBy?: { fullName: string }; updatedBy?: { fullName: string }; managementUnit?: { name: string; complexCode?: string }; job?: { name: string };
  acceptedQuantity: number; pendingQuantity: number; remainingQuantity: number; progress: number | null; standardFuel: number; receivedFuel: number; reportCount: number; acceptedCount: number;
}
export interface FleetWorkReschedule { reason: string; preview: boolean; items: Array<{ id: number; expectedVersion: number; clientRequestId: string; startAt: string; endAt: string; continueFromAt?: string; remainingQuantity?: number }> }
const unwrap = <T,>(response: { data: { data?: T } }) => (response.data.data ?? response.data) as T;
export const fleetWorkApi = {
  forPlan: async (id: number, signal?: AbortSignal) => unwrap<{ plan: { id: number; title: string; displayCode: string; managementUnitId: number; extractionStatus: string; managementUnit: { name: string; code: string; complexCode: string } }; items: FleetWorkEntry[] }>(await apiClient.get(`/fleet-work/plan/${id}`, { signal })),
  detail: async (id: number, signal?: AbortSignal) => unwrap<FleetWorkEntry & { diaries: { id: number; displayCode: string; reportDate: string; status: DailyStatus }[] }>(await apiClient.get(`/fleet-work/${id}`, { signal })),
  resources: async (params: FleetWorkQuery, signal?: AbortSignal) => unwrap<WorkResourceData>(await apiClient.get('/fleet-work/resources', { params, signal })),
  continuations: async (params: FleetWorkQuery, signal?: AbortSignal) => unwrap<WorkContinuation[]>(await apiClient.get('/fleet-work/continuations', { params, signal })),
  saveOutsidePlan: async (items: FleetWorkSave[]) => unwrap<FleetWorkEntry[]>(await apiClient.post('/fleet-work/outside-plan', { items })),
  saveDay: async (items: FleetWorkSave[]) => unwrap<FleetWorkEntry[]>(await apiClient.post('/fleet-work/day', { items })),
  reschedule: async (data: FleetWorkReschedule) => unwrap<{ preview: boolean; items: FleetWorkEntry[] }>(await apiClient.post('/fleet-work/reschedule', data)),
  batches: async (managementUnitId?: number, signal?: AbortSignal, date?: string, planId?: number) => unwrap<FleetWorkBatch[]>(await apiClient.get('/fleet-work/batches', { params: { managementUnitId, date, planId }, signal })),
  batch: async (id: number, signal?: AbortSignal, date?: string) => unwrap<FleetWorkBatch & { assignments: Array<FleetWorkEntry & { dailyReports: import('./dailyReportsApi').DailyEntry[] }> }>(await apiClient.get(`/fleet-work/batches/${id}`, { params: { date }, signal })),
  createBatch: async (data: Record<string, unknown>) => unwrap<FleetWorkBatch>(await apiClient.post('/fleet-work/batches', data)),
  closeBatch: async (row: FleetWorkBatch, closed: boolean, reason: string, endDate?: string) => unwrap<FleetWorkBatch>(await apiClient.put(`/fleet-work/batches/${row.id}/close`, { expectedVersion: row.version, closed, reason, endDate })),
  context: async (params: FleetWorkQuery, signal?: AbortSignal) => unwrap<FleetWorkContext>(await apiClient.get('/fleet-work/context', { params, signal })),
  pending: async (params: FleetWorkQuery, signal?: AbortSignal) => unwrap<{ items: PendingFleetWork[]; total: number }>(await apiClient.get('/fleet-work/pending', { params, signal })),
  list: async (params: FleetWorkQuery & { includeStatusCounts?: '1'; status?: WorkAssignmentStatus }, signal?: AbortSignal) =>
    unwrap<{ items: FleetWorkEntry[]; total: number; statusCounts?: Record<WorkAssignmentStatus, number> }>(await apiClient.get('/fleet-work', { params, signal })),
  save: async (data: FleetWorkSave, id?: number) => unwrap<FleetWorkEntry>(id ? await apiClient.put(`/fleet-work/${id}`, data) : await apiClient.post('/fleet-work', data)),
  history: async (id: number, signal?: AbortSignal) => unwrap<FleetWorkHistory[]>(await apiClient.get(`/fleet-work/${id}/history`, { signal })),
};
