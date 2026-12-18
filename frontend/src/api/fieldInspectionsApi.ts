import { apiClient } from './client';
import { FleetDocument } from './fleetDocumentsApi';

export interface InspectionDetails {
  description: string;
  directResponsible?: string; indirectResponsible1?: string;
  indirectResponsible2?: string; operationsManager?: string; notes?: string;
}
export interface FieldInspection {
  id: number; vehicleId: number | null; implementId: number | null;
  alertEventId?: number | null;
  sharedExplanationId?: number | null; requiresExplanation?: boolean;
  explanation?: { id: number; status: string } | null;
  managementUnitId: number; complexCode: string; unitName: string; assetCode: string; assetName: string;
  inspectedAt: string; classification: string; status: string;
  detailsJson: InspectionDetails; documents: FleetDocument[]; version: number;
  createdByName: string; updatedByName: string; createdAt: string; updatedAt: string;
  events: { action: string; note?: string; at: string; actorName: string }[];
}
export interface InspectionContext {
  automaticExplanations?: boolean;
  units: { id: number; name: string; complexCode: string }[];
  assets: { id: number; code: string; name: string; assetType: string; managementUnitId: number }[];
}
export interface InspectionImportDefaults { complexCode?: string }
export interface InspectionImportRow extends InspectionDetails {
  line: number; assetCode: string; assetName: string; unitName: string; inspectedAt: string; classification?: string; documentUrls: string[]; errors: string[];
}
export interface InspectionImportPreview { sheet: string; rows: InspectionImportRow[] }

export const fieldInspectionsApi = {
  list: async (): Promise<FieldInspection[]> => (await apiClient.get('/field-inspections')).data.data,
  detail: async (id: number, signal?: AbortSignal): Promise<FieldInspection> => (await apiClient.get(`/field-inspections/${id}`, { signal })).data.data,
  context: async (): Promise<InspectionContext> => (await apiClient.get('/field-inspections/context')).data.data,
  save: async (id: number | null, body: object) => {
    return id === null ? apiClient.post('/field-inspections', body) : apiClient.patch(`/field-inspections/${id}`, body);
  },
  close: (row: FieldInspection, note: string) => apiClient.post(`/field-inspections/${row.id}/close`, { expectedVersion: row.version, note }),
  previewImport: async (sourceUrl: string, defaults: InspectionImportDefaults): Promise<InspectionImportPreview> =>
    (await apiClient.post('/field-inspections/import/preview', { ...defaults, sourceUrl }, { timeout: 55000 })).data.data,
  importExcel: async (sourceUrl: string, defaults: InspectionImportDefaults): Promise<{ created: number; skipped: number }> =>
    (await apiClient.post('/field-inspections/import', { ...defaults, sourceUrl }, { timeout: 55000 })).data.data,
};
export const INSPECTION_CLASSIFICATIONS: Record<string, string> = { VAN_HANH: 'Vận hành', BDC1: 'BDC1', KHAC: 'Khác' };
export const INSPECTION_CONCLUSIONS: Record<string, string> = { MATCH: 'Đúng', VIOLATION: 'Vi phạm', DATA_ERROR: 'Sai sót nhập liệu' };
