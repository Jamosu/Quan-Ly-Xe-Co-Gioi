import { apiClient } from './client';
import { driveLinkError } from '../utils/documentLinks';

export async function loadDriveFile(link: string, kind: 'excel' | 'icon' = 'excel') {
  const invalid = driveLinkError(link);
  if (invalid) throw new Error(invalid);
  const response = await apiClient.post<Blob>('/fleet-drive/file', { link: link.trim(), kind }, { responseType: 'blob', timeout: 55000 })
    .catch(async error => {
      const blob = error?.response?.data;
      if (blob instanceof Blob) {
        let message: string | undefined;
        try { message = JSON.parse(await blob.text()).message; } catch { /* use default message */ }
        throw new Error(message || 'Không đọc được tệp trên Google Drive.');
      }
      throw error;
    });
  const name = /^attachment; filename\*=UTF-8''(.+)$/i.exec(String(response.headers['content-disposition'] || ''))?.[1];
  return new File([response.data], name ? decodeURIComponent(name) : 'tai-lieu-drive.xlsx',
    { type: String(response.headers['x-drive-file-type'] || '') });
}
