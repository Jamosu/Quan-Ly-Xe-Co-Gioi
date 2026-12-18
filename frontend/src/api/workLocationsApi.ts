import { workLocationLabel } from '../../../backend/src/common/utils/work-location-label';
import { excelChoiceLabel } from '../../../backend/src/common/utils/work-plan-excel-columns';
import { apiClient } from './client';
export interface WorkLocationInput { workLocationId?: string | null; proposeWorkLocation?: boolean }
export interface WorkLocationChoice { id: string; code: string; name: string; label: string; farmName: string; status?: string }
export interface WorkLocationReviewEdits {
  name?: string; code?: string; address?: string; lat?: number | null; lng?: number | null; geofenceRadiusM?: number | null;
}
export interface WorkLocationProposal {
  id: number; managementUnitId: number; name: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; version: number;
  reason: string | null; approvedLocationId: number | null; createdAt: string; updatedAt: string; reviewedAt: string | null;
  detailsJson: Omit<WorkLocationReviewEdits, 'name'> & { source?: string; regionName?: string };
  references?: { kind: string; title: string; location?: string; url: string }[];
  historyJson: { action: string; actorId: number; at: string; name?: string; reason?: string; source?: string; before?: { name: string }; after?: { name: string } }[];
  managementUnit: { id: number; name: string; complexCode: string }; createdBy: { id: number; fullName: string }; reviewedBy?: { fullName: string } | null;
}
const unwrap = <T,>(r: { data: { data?: T } }) => (r.data.data ?? r.data) as T;
export const workLocationsApi = {
  locations: async (managementUnitId: number, signal?: AbortSignal) => unwrap<WorkLocationChoice[]>(await apiClient.get('/work-location-proposals/locations', { params: { managementUnitId }, signal })),
  context: async () => unwrap<{ units: { id: number; name: string; complexCode: string }[]; canReview: boolean }>(await apiClient.get('/work-location-proposals/context')),
  list: async (params: Record<string, string | number | undefined>) => unwrap<{ items: WorkLocationProposal[]; pagination: { total: number; totalPages: number } }>(await apiClient.get('/work-location-proposals', { params })),
  detail: async (id: number) => unwrap<WorkLocationProposal>(await apiClient.get(`/work-location-proposals/${id}`)),
  create: async (data: { managementUnitId: number; name: string; code?: string; regionName?: string; address?: string }) => unwrap<WorkLocationProposal>(await apiClient.post('/work-location-proposals', data)),
  review: async (row: WorkLocationProposal, action: 'approve' | 'reject', reason: string, edits?: WorkLocationReviewEdits) => unwrap<WorkLocationProposal>(await apiClient.put(`/work-location-proposals/${row.id}/review`, { expectedVersion: row.version, action, reason, edits })),
  resubmit: async (row: WorkLocationProposal, name: string, code: string, address: string) => unwrap<WorkLocationProposal>(await apiClient.put(`/work-location-proposals/${row.id}/resubmit`, { expectedVersion: row.version, managementUnitId: row.managementUnitId, name, code, address, regionName: row.detailsJson.regionName })),
};
const key = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('vi-VN');
export function matchingWorkLocations(value: string, choices: WorkLocationChoice[]) {
  return choices.filter(row => [row.name, row.label, row.code, excelChoiceLabel(row.code, row.name), excelChoiceLabel(row.code, row.label, row.farmName), excelChoiceLabel('', row.label, row.farmName), workLocationLabel(row)].some(text => text && key(text) === key(value)));
}
export function workLocationError(row: WorkLocationInput & { workLocation: string }, choices: WorkLocationChoice[], loaded: boolean) {
  if (!loaded || !row.workLocation.trim()) return '';
  const matches = matchingWorkLocations(row.workLocation, choices);
  if (matches.length > 1 && !matches.some(choice => choice.id === row.workLocationId)) return 'Chọn Lô/Thửa thuộc trang trại tương ứng trong danh sách.';
  if (!matches.length && !row.workLocationId && !row.proposeWorkLocation) return 'Vị trí chưa có trong đơn vị. Chọn vị trí hiện có hoặc Đề xuất thêm mới.';
  if (row.proposeWorkLocation && row.workLocation.trim().length > 191) return 'Tên vị trí đề xuất tối đa 191 ký tự.';
  return '';
}
