import { apiClient } from './client';
import { FleetDocument } from './fleetDocumentsApi';
import { FleetTransfer } from './fleetTransfersApi';
type AllocationDepot = { id: number; name: string; address: string | null };
export interface AllocationRecord extends FleetTransfer {
  workflowVersion: number;
  complexCode: string;
  requestId?: number;
  allowedWorkItems?: { id: string; name: string }[];
  effectiveTo?: string;
  workflow: { version: number; purpose: string; purposeJobIds?: string[]; plannedDate?: string; proposedUnitId: number | null; proposedPurpose?: string; proposedJobIds?: string[]; destinationDepot?: AllocationDepot; signedHandover?: { reference: string; recordedById: number }; decision?: { result: string; by: string; date: string; reference: string; note: string; adjusted: boolean; recordedBy?: { id: number; username: string; fullName: string }; recordedByGroupCode?: string | null; recordedForGroupCode?: string | null }; condition?: { reference: string; description: string; meterType: string; meter: number; fuel: number; accessories: string } };
}
export interface VehicleRequest {
  documents?: FleetDocument[];
  id: number; managementUnitId: number; vehicleTypeId: number; quantity: number; startAt: string; endAt: string;
  purpose: string; reason: string; stage: string; plan?: string; proposal?: string; decisionNote?: string;
  createdAt: string; updatedAt: string; fulfilledAt?: string;
  managementUnit: { name: string; complexCode: string }; vehicleType: { name: string };
  transfers: { id: number; stage: string; kind: string }[]; borrowings: { id: number; stage: string; code: string }[];
  events: { action: string; actorId?: number; actorName?: string; actorUsername?: string; actorGroupCode?: string | null; at: string; note: string }[];
}
export interface AllocationContext {
  units: { id: number; name: string; code: string; complexCode: string; unitType?: string }[];
  destinationUnits?: AllocationContext['units'];
  depots?: (AllocationDepot & { complexCode: string | null; unitIds: number[] })[];
  canRecordSigned?: boolean;
  types: { id: number; name: string; code: string; allowedWorkItems?: { id: string; name: string }[] }[];
  assets: { id: number; key: string; assetType: string; code: string; name: string; complexCode: string; managementUnitId: number | null; assignedUnitCode?: string | null; vehicleTypeId: number | null; status: string }[];
  records: AllocationRecord[]; requests: VehicleRequest[];
}
export interface AllocationBaselineCandidate {
  id: number; assetType: 'VEHICLE' | 'IMPLEMENT'; code: string; name: string; unitName?: string;
}

export interface AllocationDiaryReviewRow extends AllocationBaselineCandidate {
  complexCode: string;
  managementUnitId: number;
  state: 'READY' | 'REVIEW' | 'ISSUABLE';
  loans: { code: string; toUnitName: string }[];
  pending: { id: number; date: string; kind: string }[];
}

const unwrap = <T,>(r: { data: { data: T } }) => r.data.data;
export const allocationWorkflowApi = {
  context: () => apiClient.get('/allocation-workflow').then(unwrap<AllocationContext>),
  baselines: (complexCode: string) => apiClient.get('/allocation-workflow/baselines', { params: { complexCode } }).then(unwrap<AllocationBaselineCandidate[]>),
  diaryAllocationReview: (complexCode: string) => apiClient.get('/allocation-workflow/baselines/review', { params: { complexCode } }).then(unwrap<AllocationDiaryReviewRow[]>),
  issueBaselines: (assets: Pick<AllocationBaselineCandidate, 'id' | 'assetType'>[]) => apiClient.post('/allocation-workflow/baselines', { assets: assets.map(({ id, assetType }) => ({ assetId: id, assetType })) }).then(unwrap<AllocationRecord[]>),
  recordSigned: (body: object) => apiClient.post('/allocation-workflow/signed', body).then(unwrap<AllocationRecord[]>),
  propose: (body: object) => apiClient.post('/allocation-workflow', body).then(unwrap<AllocationRecord[]>),
  recall: (body: { fromUnitId: number; destinationDepotId: number; assets: { assetType: string; assetId: number }[]; reason?: string }) => apiClient.post('/allocation-workflow/recall', body).then(unwrap<AllocationRecord[]>),
  advance: (id: number, body: { action: string; [key: string]: unknown }) => apiClient.patch(`/allocation-workflow/${id}/${body.action}`, body).then(unwrap<AllocationRecord>),
  request: (body: object) => apiClient.post('/allocation-workflow/requests', body).then(unwrap<VehicleRequest>),
  plan: (id: number, body: object) => apiClient.patch(`/allocation-workflow/requests/${id}`, body).then(unwrap<VehicleRequest>),
};
export const ALLOCATION_KINDS: Record<string, string> = { INITIAL_ALLOCATION: 'Phân bổ', TRANSFER: 'Điều chuyển', RECALL: 'Thu hồi', ADMIN_BASELINE: 'Biên bản mặc định do Admin cấp' };
export const ALLOCATION_STAGES: Record<string, string> = { PROPOSED: 'Chờ xem xét', REVIEWED: 'Đã xem xét', DECIDED: 'Đã ghi quyết định', READY_TO_HANDOVER: 'Chờ bên giao xác nhận', HANDED_OVER: 'Chờ bên nhận xác nhận', DISCREPANCY: 'Sai khác chờ xử lý', COMPLETED: 'Đã tiếp nhận', RETURNED: 'Đã trả hồ sơ' };
export const ALLOCATION_ACTIONS: Record<string, string> = { direct_recall: 'Thu hồi trực tiếp', issue_baseline: 'Admin cấp biên bản mặc định', direct_decision: 'Ghi nhận chỉ đạo trực tiếp', propose: 'Lập đề xuất', review: 'Xem xét đề xuất', return: 'Trả lại hồ sơ', decision: 'Ghi quyết định TGĐ', prepare_handover: 'Lập biên bản bàn giao', handover: 'Xác nhận giao', receive: 'Xác nhận nhận', discrepancy: 'Báo sai khác', resolve: 'Xử lý sai khác và giao lại' };
export function allocationActionLabel(action: string, kind: string) {
  if (action === 'complete_signed') return 'Ghi nhận chứng từ đã ký';
  if (action === 'decision' && kind === 'RECALL') return 'Ghi căn cứ thu hồi';
  if (action === 'prepare_handover') {
    const label = ALLOCATION_KINDS[kind];
    return label ? `Lập biên bản ${label.toLowerCase()}` : ALLOCATION_ACTIONS[action];
  }
  return ALLOCATION_ACTIONS[action] || 'Cập nhật hồ sơ';
}
export function allocationDocumentAuthor(record: Pick<FleetTransfer, 'kind' | 'events'>) {
  const action = record.kind === 'ADMIN_BASELINE' ? 'issue_baseline' : 'prepare_handover';
  const event = [...record.events].reverse().find(row => row.action === action || row.action === 'complete_signed');
  return event?.actorName?.trim() || event?.actorUsername?.trim() || null;
}
export const REQUEST_STAGES: Record<string, string> = { SUBMITTED: 'Lập đơn', SEEN: 'Đã xem', CONSIDERING: 'Đang xem xét', PROPOSED: 'Đã đề xuất phương án', APPROVED: 'Đã duyệt phương án', UNMET: 'Chưa đáp ứng', FULFILLED: 'Hoàn thành' };
