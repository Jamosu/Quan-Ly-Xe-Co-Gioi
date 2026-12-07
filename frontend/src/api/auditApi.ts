import { apiClient } from './client';
export interface AuditRow {
  id: number; createdAt: string; entityType: string; entityId: number | null;
  action: string; reason: string | null; actor: { id: number; username: string; fullName: string };
}
export interface AuditFilter { sortDirection?: 'asc' | 'desc'; from: string; to: string; actor?: string; action?: string }
export interface AuditPage { items: AuditRow[]; pagination: { page: number; limit: number; total: number; totalPages: number } }
export async function getAudit(filter: AuditFilter, page: number, signal?: AbortSignal, limit = 30): Promise<AuditPage> {
  const response = await apiClient.get('/audit', { params: { ...filter, page, limit }, signal });
  return response.data.data;
}
export async function downloadAudit(filter: AuditFilter): Promise<Blob> {
  const response = await apiClient.get('/audit/export', { params: filter, responseType: 'blob' });
  return response.data;
}
