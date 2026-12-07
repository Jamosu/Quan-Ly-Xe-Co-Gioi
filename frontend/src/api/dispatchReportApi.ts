import { API_BASE_URL, apiClient } from './client';

export interface DispatchExportRequest {
  sortDirection?: 'asc' | 'desc';
  source: string; scope: 'all' | 'page'; year?: number; fromDate?: string; toDate?: string;
  unit: string; page: number; pageSize: number;
  format?: 'compact' | 'full' | 'diary';
  equipmentCode?: string; equipmentName?: string; teamLeaderName?: string; operatorName?: string;
  workLocation?: string; jobCode?: string; jobName?: string; diaryCode?: string;
}
export interface DispatchExportProgress {
  id: string; state: 'PREPARING' | 'READY' | 'DOWNLOADING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  filename: string; bytes: number; size: number; rows: number; sourceConnected: boolean; error?: string;
}
const path = '/dashboard/dispatch-report/exports';
const unwrap = (response: any) => response.data.data ?? response.data;
export const createDispatchExport = async (request: DispatchExportRequest, signal?: AbortSignal): Promise<DispatchExportProgress & { downloadToken: string }> => unwrap(await apiClient.post(path, request, { signal }));
export const getDispatchExport = async (id: string, signal?: AbortSignal): Promise<DispatchExportProgress> => unwrap(await apiClient.get(`${path}/${encodeURIComponent(id)}`, { signal }));
export const cancelDispatchExport = async (id: string): Promise<DispatchExportProgress> => unwrap(await apiClient.delete(`${path}/${encodeURIComponent(id)}`));
export function startDispatchDownload(id: string, token: string, filename: string) {
  const link = document.createElement('a');
  link.href = `${API_BASE_URL.replace(/\/$/, '')}${path}/${encodeURIComponent(id)}/file?token=${encodeURIComponent(token)}`;
  link.download = filename;
  link.style.display = 'none'; document.body.appendChild(link); link.click(); link.remove();
}
