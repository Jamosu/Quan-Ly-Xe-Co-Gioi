import { apiClient } from './client';
export interface StandardContext { complexes: string[]; vehicleTypes: { id: number; name: string; allowedWorkItems: { id: string }[] }[]; jobs: { id: string; code: string; name: string; parentCode?: string | null; parentName?: string | null; metadataJson?: { targetUnit?: string } | null }[] }
export interface RequestingEnterprise { id: string; code: string; name: string; complexCode: string }
export interface OperationUnit { code?: string; level?: 'OWNER' | 'TEAM'; parentId?: number | null; id: number; name: string; complexCode: string }
export interface PlanItem { dateFormatErrors?: Partial<Record<'startDate' | 'expectedEndDate', string>>; key: string; title: string; jobId: string; workLocation: string; workLocationId?: string; proposeWorkLocation?: boolean; targetQuantity: number | null; outputUnit: string; startDate: string; expectedEndDate?: string; notes?: string }
export interface PlanLocation { id: string; code: string; name: string; label: string; farmName: string }
export interface PlanningUnit extends OperationUnit { mechanicalHead: { id: number; fullName: string } | null; planners: { id: number; fullName: string }[] }
export interface WorkPlanBatch extends Omit<PlanItem, 'key' | 'jobId' | 'expectedEndDate' | 'notes'> {
  id: number;
  planItemKey: string | null;
  closedAt?: string | null;
  version: number;
  expectedEndDate: string | null;
  notes: string | null;
  acceptedQuantity?: number;
  assignmentCount?: number;
  completedDate?: string | null;
  displayStatus?: 'PENDING_ASSIGNMENT' | 'ASSIGNED' | 'COMPLETED';
}
export interface WorkPlan { displayStatus?: 'DRAFT' | 'IN_REVIEW' | 'WORK_CREATED' | 'COMPLETED'; displayCode?: string; isMechanicalReviewer?: boolean; canEditDraft?: boolean; manualEntry?: boolean; id: number; title: string; createdAt?: string; updatedAt?: string; updatedBy?: { fullName: string } | null; lastEditedAt?: string | null; requestingUnitId?: number | null; requestingEnterpriseId?: string | null; requestingEnterprise?: { id: string; name: string } | null; managementUnitId: number; version: number; extractionStatus: string; sourceUrl?: string | null; sourceFileName: string | null; hasSourceFile?: boolean; extractedText: string; reviewNotes: string; itemsJson: PlanItem[]; managementUnit: { name: string }; requestingUnit: { name: string }; createdBy?: { fullName: string }; batches: WorkPlanBatch[] }
export interface DayReport { id: number; clientRequestId: string; managementUnitId: number; assetKey: string; reportDate: string; activity: string; reason: string; status: string; version: number; snapshotJson: Record<string, string>; createdBy?: { fullName: string } }
export interface DayContext { units: OperationUnit[]; assets: { assetKey: string; code: string; name: string; managementUnitId: number }[]; windows: ReportWindow[]; reports: DayReport[] }
export interface ReportWindow { id: number; assetKey: string; managementUnitId: number; reportDate: string; expiresAt: string; reason: string; revokedAt?: string; createdBy?: { fullName: string } }
export interface MeterChange { id: number; effectiveAt: string; meterType: string; oldReading: number; newReading: number; reason: string; documentName?: string; documentUrl?: string; createdBy?: { fullName: string } }
export interface InsightUsage { assetKey: string; id: number; code: string; name: string; activity: string; allocatedDays: number; workingDays: number; hours: number; utilization: number | null; standardFuel: number; receivedFuel: number; fuelDifference: number; holds: number[]; reportUnitId: number | null; vehicleTypeId?: number | null; vehicleType?: { name: string } | null; assetGroup?: string | null }
export interface ComplianceTotals { expectedDays: number; dueDays: number; dueOnTime: number; dueUnverified: number; unverified: number; onTime: number; late: number; missing: number; pending: number; withinDeadline: number; onTimeRate: number | null }
export interface InsightDay { assetKey: string; code: string; name: string; date: string; managementUnitId: number; activity: string; compliance: string; deadline: string | null; hours: number; standardFuel: number; receivedFuel: number; reports: { id: number; hours: number; values: Record<string, string | number | null> }[] }
export interface VehicleMonthQuery extends OperationQuery { month: string }
export interface VehicleMonthBase { from: string; to: string; assets: { assetKey: string; code: string; name: string }[] }
export type VehicleMonthDiary = VehicleMonthBase & { rows: import('../../../backend/src/fleet-operations/vehicle-month-report').VehicleDiaryRow[] };
export type VehicleMonthFuel = VehicleMonthBase & ReturnType<typeof import('../../../backend/src/fleet-operations/vehicle-month-report').monthlyFuel>;
export interface OperationQuery { reportCode?: import('../../../backend/src/fleet-operations/operational-report-codes').ReportCode; reportContext?: 'WORKPLACE'; includeAllAssets?: '1'; from?: string; to?: string; date?: string; managementUnitId?: number; complexCode?: string; regionCode?: string; vehicleTypeId?: number; jobId?: string; assetGroup?: string; assetKey?: string }
export interface MonthlyActivity { assetKey: string; unitId: number; date: string; meterType: string; quantity: number | null; meterStart?: number | string | null; receivedFuel: number | null; standardFuel: number | null; fuelRate?: number | string | null; operator?: string | number | null; teamLeader?: string | number | null; jobName?: string | number | null }
export interface ReportFilterOptions { units: OperationUnit[]; complexes: { code: string; name: string }[]; types: { id: number; name: string; assetGroup: string | null }[]; groups: { code: string; name: string }[]; jobs: { id: string; code: string; name: string }[] }
export interface OperationalReport extends Insights {
  registryAsOf?: string;
  filterOptions?: ReportFilterOptions;
  monthlyActivity?: MonthlyActivity[];
  uniqueAssets?: number;
  gpsAssetKeys?: string[];
  fuelUsage?: (Pick<InsightUsage, 'assetKey' | 'code' | 'name' | 'reportUnitId'> & { standardFuel: number | null; receivedFuel: number | null })[];
  batches: { plan?: { id: number; title: string; requestingEnterprise?: { id: string; name: string } | null; requestingUnit?: { id: number; name: string } | null } | null; managementUnit?: { name: string } | null; periodQuantity?: number; daysToDeadline?: number | null; id: number; managementUnitId: number; title: string; workLocation: string; jobId: string; startDate: string; expectedEndDate: string | null; closedAt: string | null; outputUnit: string; targetQuantity: number; quantity: number; progress: number | null; days: number; hours: number; receivedFuel: number; assets: number }[];
  exceptions: { id: number; managementUnitId: number; alertType: string; title: string; status: string; occurredAt: string; evidence?: { state?: string; reason?: string }; explanation?: { id: number; status: string } | null }[];
  inspections: { id: number; managementUnitId: number; assetCode: string; inspectedAt: string; classification: string; conclusion: string; status: string; dueAt: string | null; explanation?: { id: number; status: string } | null }[];
  loans: { id: number; code: string; assetCode: string; fromUnitId: number; toUnitId: number; fromUnitName: string; toUnitName: string; startAt: string; endAt: string; returnedAt: string | null; stage: string; overdue: boolean; discrepancy?: { description: string; responsibility?: string; resolution?: string } | null }[];
  integrations: Record<string, string>;
  sanctions: string;
}
export interface OperationsDashboardData extends Pick<Insights, 'from' | 'to' | 'unitSummary' | 'states' | 'compliance' | 'hours' | 'standardFuel' | 'receivedFuel' | 'officialCount' | 'pendingCount' | 'missingBasisDays' | 'productivity'> {
  unitOptions: OperationUnit[];
  officialActivityCount: number;
  workingDays: number;
  allocatedDays: number;
  exceptions: Record<string, number>;
  rows: Pick<InsightDay, 'assetKey' | 'code' | 'name' | 'managementUnitId' | 'activity' | 'compliance'>[];
  loans: { id: number; code: string; assetCode: string; fromUnitId: number; toUnitId: number; fromUnitName: string; toUnitName: string; endAt: string; incoming: boolean; outgoing: boolean; deadline: 'ACTIVE' | 'DUE' | 'OVERDUE' }[];
  requests: { id: number; managementUnitId: number; vehicleType: { name: string }; quantity: number; stage: string; startAt: string; endAt: string }[];
  batches: OperationalReport['batches'];
  gpsAssetKeys: string[];
}
export interface DataContact { createdAt?: string; id: number; managementUnitId: number; userId: number; sourceCode?: 'XN' | 'GNVC' | 'COMPANY_CAR'; delegatesContactId?: number | null; contactRole: 'PRIMARY' | 'BACKUP' | 'DELEGATE'; effectiveFrom: string; effectiveTo: string | null; revokedAt: string | null; reason: string; user: { id: number; fullName: string }; assignedBy: { fullName: string } }
export const BC08_DECISION_LABELS: Record<string, string> = {
  AGREED: 'Đồng ý đề xuất', ADJUSTED: 'Điều chỉnh đề xuất', DIRECT: 'Quyết định trực tiếp',
  REJECTED: 'Từ chối đề xuất', UNRECORDED: 'Chưa ghi quyết định', ADMIN_BASELINE: 'Nháp ban đầu',
  SIGNED: 'Đã ghi chứng từ ký',
};

export interface Insights { unitOptions?: OperationUnit[]; productivityByAsset: { assetKey: string; code: string; operator: string; jobName: string; outputUnit: string; quantity: number; hours: number; norm: number | null; actualProductivity: number | null; attainment: number | null }[]; contactCompliance: { id: number; userId: number; name: string; managementUnitId: number; contactRole: string; sourceCode?: string; delegatesContactId?: number | null; effectiveFrom: string; effectiveTo: string | null; revokedAt: string | null; compliance: ComplianceTotals }[]; unassignedDays: number; missingBasisDays?: number; registry: { assetKey: string; code: string; name: string; vehicleTypeId?: number | null; status?: string; gpsImei?: string | null; vehicleType: string; assetGroup: string | null; frameNumber?: string | null; powerHp?: string | null; unitId: number | null; allocationId: number | null; allocationBasis: string }[]; compliance: ComplianceTotals; unitSummary: (OperationUnit & { total: number; working: number; states: Record<string, number>; compliance: ComplianceTotals })[]; daily: InsightDay[]; from: string; to: string; units: OperationUnit[]; states: Record<string, number>; officialCount: number; pendingCount: number; hours: number; standardFuel: number; receivedFuel: number; usage: InsightUsage[]; productivity: { vehicleTypeId: number | null; vehicleTypeName: string; jobId: string; jobName: string; outputUnit: string; quantity: number; hours: number; actualProductivity: number | null; norm: number | null; fuelTolerancePercent: number | null; fuelDifferencePercent: number | null; fuelOverTolerance: boolean | null; attainment: number | null; standardFuel: number; receivedFuel: number }[]; demand: { id: number; unitId: number; vehicleTypeId: number; vehicleTypeName: string; quantity: number; fulfilled: number; stage: string; responseHours: number | null; linkedTransfers: number[]; linkedBorrowings?: string[] }[]; decisionCounts?: Record<string, number>; decisions: { id: number; kind: string; stage: string; assetCode: string; proposedUnitId: number | null; decidedUnitId: number | null; requestId: number | null; effectiveAt: string | null; decisionDate?: string; result?: string }[]; note: string }
const unwrap = <T,>(r: { data: { data?: T } }) => (r.data.data ?? r.data) as T;
export const fleetOperationsApi = {
  plans: async (signal?: AbortSignal, params?: { from?: string; to?: string; includeUnfinished?: '1'; planCode?: string; planTitle?: string; executionUnitId?: number }) => unwrap<WorkPlan[]>(await apiClient.get('/fleet-work-plans', { signal, params })),
  plan: async (id: number, signal?: AbortSignal) => unwrap<WorkPlan>(await apiClient.get(`/fleet-work-plans/${id}`, { signal })),
  planLocations: async (managementUnitId: number, signal?: AbortSignal) => unwrap<PlanLocation[]>(await apiClient.get('/fleet-work-plans/locations', { params: { managementUnitId }, signal })),
  planContext: async (signal?: AbortSignal) => unwrap<{ requestingEnterprises: RequestingEnterprise[]; requestingUnits: OperationUnit[]; executingUnits: (OperationUnit & { code: string })[]; planningUnits: PlanningUnit[]; jobs: StandardContext['jobs'] }>(await apiClient.get('/fleet-work-plans/context', { signal })),
  previewPlan: async (file: File, signal?: AbortSignal) => {
    const form = new FormData(); form.append('file', file);
    return unwrap<{ items: (PlanItem & { sourceRow?: number; quantityInput?: string })[]; sheetName: string }>(await apiClient.postForm('/fleet-work-plans/preview', form, { signal }));
  },
  uploadPlan: async (data: Record<string, string>, file?: File) => {
    const path = '/fleet-work-plans';
    const config = { timeout: 300000 };
    if (!file) return unwrap<WorkPlan>(await apiClient.post(path, data, config));
    const form = new FormData();
    for (const [key, value] of Object.entries(data)) form.append(key, value);
    form.append('file', file);
    return unwrap<WorkPlan>(await apiClient.postForm(path, form, config));
  },
  savePlanItems: async (row: WorkPlan, items: PlanItem[], reason: string) => unwrap<WorkPlan>(await apiClient.put(`/fleet-work-plans/${row.id}/items`, { expectedVersion: row.version, items, reason })),
  sendPlan: async (row: WorkPlan, items: PlanItem[], reason: string) => unwrap<WorkPlan>(await apiClient.put(`/fleet-work-plans/${row.id}/send`, { expectedVersion: row.version, items, reason })),
  reviewPlan: async (row: WorkPlan, items: PlanItem[], reason: string) => unwrap<WorkPlan>(await apiClient.put(`/fleet-work-plans/${row.id}/review`, { expectedVersion: row.version, items, reason })),
  returnPlan: async (row: WorkPlan, reason: string) => unwrap<WorkPlan>(await apiClient.put(`/fleet-work-plans/${row.id}/return`, { expectedVersion: row.version, reason })),
  dayContext: async (date: string, managementUnitId?: number) => unwrap<DayContext>(await apiClient.get('/daily-reports/activity/context', { params: { date, managementUnitId } })),
  windows: async (date: string, managementUnitId?: number) => unwrap<ReportWindow[]>(await apiClient.get('/daily-reports/windows/list', { params: { date, managementUnitId } })),
  openWindow: async (data: Record<string, unknown>) => unwrap<ReportWindow>(await apiClient.post('/daily-reports/windows', data)),
  revokeWindow: async (row: ReportWindow, reason: string) => apiClient.post(`/daily-reports/windows/${row.id}/revoke`, { expectedVersion: 1, action: 'revoke', reason }),
  meters: async (date: string, managementUnitId: number, assetKey: string, signal?: AbortSignal) => unwrap<MeterChange[]>(await apiClient.get('/daily-reports/meters/list', { params: { date, managementUnitId, assetKey }, signal })),
  changeMeter: async (data: Record<string, unknown>) => unwrap<MeterChange>(await apiClient.post('/daily-reports/meters', data)),
  meterDocument: async (row: MeterChange) => { const r = await apiClient.get(`/daily-reports/meters/${row.id}/document`, { responseType: 'blob' }); const url = URL.createObjectURL(r.data), a = document.createElement('a'); a.href = url; a.download = row.documentName || 'Minh-chung'; a.click(); URL.revokeObjectURL(url); },
  saveDay: async (data: Record<string, unknown>, id?: number) => unwrap<DayReport>(id ? await apiClient.put(`/daily-reports/activity/${id}`, data) : await apiClient.post('/daily-reports/activity', data)),
  transitionDay: async (row: Pick<DayReport, 'id' | 'version'>, action: string, reason?: string) => unwrap<DayReport>(await apiClient.post(`/daily-reports/activity/${row.id}/transition`, { expectedVersion: row.version, action, reason })),
  dashboard: async (params: OperationQuery, signal?: AbortSignal) => unwrap<OperationsDashboardData>(await apiClient.get('/fleet-insights/dashboard', { params, signal })),
  insights: async (params: OperationQuery) => unwrap<Insights>(await apiClient.get('/fleet-insights', { params })),
  report: async (params: OperationQuery, signal?: AbortSignal) => unwrap<OperationalReport>(await apiClient.get('/fleet-insights/reports', { params, signal })),
  exportReport: async (params: OperationQuery, signal?: AbortSignal) => unwrap<OperationalReport>(await apiClient.get('/fleet-insights/reports/export', { params, signal })),
  vehicleMonth: async (params: VehicleMonthQuery, signal?: AbortSignal, exporting = false) => unwrap<VehicleMonthDiary>(await apiClient.get('/fleet-insights/vehicle-month' + (exporting ? '/export' : ''), { params, signal })),
  vehicleFuelMonth: async (params: VehicleMonthQuery, signal?: AbortSignal, exporting = false) => unwrap<VehicleMonthFuel>(await apiClient.get('/fleet-insights/vehicle-fuel-month' + (exporting ? '/export' : ''), { params, signal })),
  vehicleDay: async (params: OperationQuery, signal?: AbortSignal) => unwrap<OperationalReport>(await apiClient.get('/fleet-insights/vehicle-day', { params, signal })),
  contacts: async (managementUnitId?: number, signal?: AbortSignal) => unwrap<{ contacts: DataContact[]; users: { id: number; fullName: string }[]; units?: OperationUnit[] }>(await apiClient.get('/fleet-insights/contacts', { params: { managementUnitId }, signal })),
  assignContact: async (data: { managementUnitId: number; userId: number; sourceCode?: string; replaceContactId?: number; delegatesContactId?: number; contactRole: string; effectiveFrom: string; effectiveTo?: string; reason: string }) => unwrap<DataContact>(await apiClient.post('/fleet-insights/contacts', data)),
  revokeContact: async (id: number, reason: string) => apiClient.post(`/fleet-insights/contacts/${id}/revoke`, { reason }),
  remindCompliance: async (managementUnitId: number, date: string) => unwrap<{ sent: number; missing: number; alreadySent: number; eligibleRecipients: number }>(await apiClient.post('/fleet-insights/remind', { managementUnitId, date })),
  sources: async (params: { from: string; to: string } | { requestId: number }) => unwrap<Array<Partial<InsightUsage> & { assetKey: string; code: string; name: string; vehicleTypeId?: number; reason: string; priority: number; productivity: { jobName: string; outputUnit: string; quantity: number; hours: number; norm: number | null; actual: number | null }[] }>>(await apiClient.get('/fleet-insights/sources', { params })),
};
