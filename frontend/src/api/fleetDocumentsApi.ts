import { apiClient } from './client';

export interface FleetDocument {
  id: number;
  externalUrl?: string | null;
  filename: string;
  size: number;
  uploaderName: string;
  uploaderCode: string;
  createdAt: string;
  note?: string;
}

export async function downloadFleetDocument(path: string, file: FleetDocument) {
  if (file.externalUrl) { window.open(file.externalUrl, '_blank', 'noopener,noreferrer'); return; }
  const { data } = await apiClient.get<Blob>(`${path}/${file.id}`, { responseType: 'blob' });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
