import { apiClient } from './client';
import { FleetDocument } from './fleetDocumentsApi';
import { AllocationAsset } from './fleetTransfersApi';
import { DriverManagementUnit } from './driverManagementApi';

export const BORROWING_STAGES: Record<string, string> = { PENDING_LENDER: 'Chờ đơn vị cho mượn đồng ý', PENDING_CG: 'Chờ Ban điều hành cơ giới duyệt', PENDING_HANDOVER: 'Chờ bàn giao', HANDED_OVER: 'Chờ nhận xe', BORROWED: 'Đang mượn', RETURN_REQUESTED: 'Chờ bên cho mượn xác nhận hoàn trả', PENDING_CLOSE: 'Chờ bên cho mượn đóng phiếu', COMPLETED: 'Đã đóng phiếu', REJECTED: 'Từ chối' };
export const BORROWING_ACTIONS: Record<string, string> = { create: 'Lập phiếu', lender_approve: 'Chấp nhận cho mượn', cg_approve: 'Ban quản lý KLH xác nhận', reject: 'Từ chối', propose_adjustment: 'Đề nghị điều chỉnh khi duyệt', confirm_adjustment_lender: 'Bên cho mượn xác nhận điều chỉnh', confirm_adjustment_borrower: 'Bên mượn xác nhận điều chỉnh', decline_adjustment_lender: 'Bên cho mượn từ chối điều chỉnh', decline_adjustment_borrower: 'Bên mượn từ chối điều chỉnh', handover: 'Xác nhận bàn giao', receive: 'Xác nhận nhận xe', request_return: 'Hoàn trả xe', receive_return: 'Xác nhận hoàn trả và đóng phiếu', complete: 'Xác nhận đóng phiếu', request_extension: 'Đề nghị gia hạn', approve_extension: 'Duyệt gia hạn', reject_extension: 'Từ chối gia hạn', report_discrepancy: 'Ghi sai khác khi nhận lại', explain_discrepancy: 'Giải trình sai khác', resolve_discrepancy: 'Xác định trách nhiệm và xử lý' };
export interface BorrowingCondition { description: string; meterType: 'HOURS' | 'KM'; meter: number; fuel: number; accessories: string }
export interface BorrowingWorkflow {
  version: 1;
  reason?: string;
  original?: { assetCode: string; startAt: string; endAt: string };
  adjustments?: { version: number; assetCode: string; startAt: string; endAt: string; reason: string; lender?: number; borrower?: number; outcome?: string; decisionNote?: string }[];
  handover?: BorrowingCondition;
  returned?: BorrowingCondition;
  extension?: { previousEndAt: string; requestedEndAt: string; requestedAt: string; note: string; approved?: boolean; decidedAt?: string; decisionNote?: string; cancelledAt?: string };
  discrepancy?: { description: string; explanation?: string; responsibility?: string; resolution?: string; resolvedAt?: string };
}
export interface BorrowingActionFields { replacement?: { assetType: 'VEHICLE' | 'IMPLEMENT'; assetId: number }; adjustedStartAt?: string; adjustedEndAt?: string; condition?: BorrowingCondition; extensionEndAt?: string; hasDiscrepancy?: boolean; responsibility?: string; resolution?: string }
export interface BorrowingEvent {
  id: number; action: string; fromStage?: string; toStage: string; createdAt: string; note: string;
  actorSnapshot: { id: number; code: string; username: string; fullName: string; application: string; role: string; unit: string; actingSide: string; actingUnitId?: number; actingUnitName: string };
}
export interface FleetBorrowing {
  workflow?: BorrowingWorkflow | null;
  documents?: FleetDocument[];
  id: number; code: string; vehicleId?: number; implementId?: number; assetCode: string; assetName: string;
  assetSnapshot: { type: string; plate?: string; group?: string }; fromUnitId: number; toUnitId: number; fromUnitName: string; toUnitName: string;
  complexCode: string; startAt: string; endAt: string; purpose: string; stage: string; version: number; createdAt: string; updatedAt: string; approvedAt?: string; returnedAt?: string | null; completedAt?: string | null;
  allowedActions: string[]; overdue: boolean; events: BorrowingEvent[];
}
export interface BorrowingContext { units: DriverManagementUnit[]; assets: AllocationAsset[]; manageableUnitIds: number[] | null; canApproveCg: boolean }
const unwrap = <T,>(res: { data: { data?: T } | T }): T => ((res.data as { data?: T }).data ?? res.data) as T;
export const borrowingError = (error: unknown) => { const e = error as { response?: { data?: { message?: string | string[] } }; message?: string }; const value = e.response?.data?.message || e.message || 'Không thực hiện được. Vui lòng thử lại.'; return Array.isArray(value) ? value.join('; ') : value; };
export const fleetBorrowingsApi = {
  context: (complexCode?: string) => apiClient.get('/fleet-borrowings/context', { params: { complexCode } }).then(unwrap<BorrowingContext>),
  async list(params: Record<string, unknown>) {
    const first = unwrap<{ items: FleetBorrowing[]; pagination: { totalPages: number } }>(await apiClient.get('/fleet-borrowings', { params: { ...params, limit: 1000 } }));
    const items = [...first.items];
    for (let page = 2; page <= first.pagination.totalPages; page++) items.push(...unwrap<{ items: FleetBorrowing[] }>(await apiClient.get('/fleet-borrowings', { params: { ...params, limit: 1000, page } })).items);
    return items;
  },
  detail: (id: number, signal?: AbortSignal) => apiClient.get(`/fleet-borrowings/${id}`, { signal }).then(unwrap<FleetBorrowing>),
  create: (data: { fromUnitId: number; toUnitId: number; assets: { assetType: 'VEHICLE' | 'IMPLEMENT'; assetId: number }[]; startAt: string; endAt: string; purpose: string; reason: string; documentUrls?: string[]; requestId?: number }) => apiClient.post('/fleet-borrowings', data).then(unwrap<FleetBorrowing[]>),
  advance: (row: FleetBorrowing, action: string, note: string, fields: BorrowingActionFields = {}) => apiClient.patch(`/fleet-borrowings/${row.id}`, { ...fields, action, note, expectedVersion: row.version }).then(unwrap<FleetBorrowing>),
};
