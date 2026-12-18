import { apiClient } from './client';
export const auditEventLabels = {
  LOGIN: 'Đăng nhập', LOGOUT: 'Đăng xuất', SCREEN_VIEW: 'Mở màn hình',
  POST: 'Thêm mới / thực hiện', PUT: 'Cập nhật toàn bộ', PATCH: 'Cập nhật', DELETE: 'Xóa', EXPORT: 'Tải hoặc xuất dữ liệu',
  AUDIT_RESTORE: 'Khôi phục thao tác', EMPLOYEE_DELETE: 'Xóa hồ sơ nhân viên',
  EMPLOYEE_UPDATE: 'Sửa hồ sơ nhân viên', FLEET_SAMPLE_ACCOUNT_ARCHIVE: 'Lưu trữ tài khoản mẫu',
} as const;
export interface AuditRow {
  id: number; createdAt: string; entityType: string; entityId: number | null;
  action: string; reason: string | null; actor: { id: number; username: string; fullName: string };
  recoveryPath?: string;
  activity?: {
    operation: string;
    resource?: string;
    reference?: string;
    screenName?: string;
    screenPath?: string;
    outcome?: string;
    status?: number;
    method?: string;
    path?: string;
    durationMs?: number;
    groupCode?: string;
  };
}
export interface AuditFilter { sortDirection?: 'asc' | 'desc'; from: string; to: string; actor?: string; action?: string; event?: keyof typeof auditEventLabels }
export interface AuditPage { items: AuditRow[]; pagination: { page: number; limit: number; total: number; totalPages: number } }
export interface AuditRecoveryPreview {
  title: string; target: string; path: string; notice?: string;
  changes: { label: string; current: string | null; restored: string | null }[];
}
export async function getAudit(filter: AuditFilter, page: number, signal?: AbortSignal, limit = 30): Promise<AuditPage> {
  const response = await apiClient.get('/audit', { params: { ...filter, page, limit }, signal });
  return response.data.data;
}
export async function downloadAudit(filter: AuditFilter): Promise<Blob> {
  const response = await apiClient.get('/audit/export', { params: filter, responseType: 'blob' });
  return response.data;
}
export async function previewAuditRecovery(id: number, signal: AbortSignal): Promise<AuditRecoveryPreview> {
  const response = await apiClient.get(`/audit/${id}/restore`, { signal });
  return response.data.data;
}
export async function restoreAuditAction(id: number, reason: string): Promise<{ id: number; path: string }> {
  const response = await apiClient.post(`/audit/${id}/restore`, { reason });
  return response.data.data;
}
