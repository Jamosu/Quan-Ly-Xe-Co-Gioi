import { apiClient } from './client';
import { FleetDocument } from './fleetDocumentsApi';

export const EXPLANATION_STATES: Record<string, string> = { WAITING: 'Chờ giải trình', SUBMITTED: 'Chờ chuyên viên cơ giới xác nhận', SUPPLEMENT: 'Cần bổ sung', WAITING_RECALL: 'Chờ thu hồi', CLOSED: 'Đã đóng sổ' };
export interface ExplanationContent { cause: string; result: string; documentIds: number[]; providedBy?: string; proxyReason?: string }
export interface OverdueDiarySource {
  id: number; assetKey?: string; assetCode: string; assetName: string;
  reportDate: string; status: string; reportOverdue?: boolean; reportedLate: boolean; decisionEligible?: boolean;
  scheduleGap?: { from: string; to: string; days: number; active: boolean };
}
export interface ExplanationSubmission extends ExplanationContent {
  actorId: number; actorName: string; at: string; proxy?: { providedBy: string; reason: string };
  review?: { decision: string; note: string; actorId: number; actorName: string; at: string };
}
export interface ExplanationSummary {
  id: number; inspectionId: number | null; alertEventId: number | null;
  linkedInspections?: { id: number; status: string }[]; automatic?: boolean; recipientId?: number | null;
  alertCount?: number; inspectionAssetCount?: number;
  assetCode: string; assetName: string; title: string; unitName: string; complexCode: string; managementUnitId: number;
  dueAt: string | null; status: string; version: number; createdByName: string; updatedByName: string; createdAt: string; updatedAt: string;
}
export type ExplanationDecision = 'SUPPLEMENT' | 'CLOSED' | 'CONTINUE' | 'RECALL' | 'PERSONNEL';
export interface Explanation extends ExplanationSummary {
  requestText: string;
  sourceSnapshot: { title?: string; message?: string; detailsJson?: { description: string; location?: string; assets?: { code: string; name: string }[] }; conclusion?: string; documents?: FleetDocument[]; status?: string };
  unitInspections?: { id: number; status: string; inspectedAt: string; classification: string; detailsJson: { description?: string; notes?: string; directResponsible?: string; indirectResponsible1?: string; indirectResponsible2?: string; operationsManager?: string }; documents: FleetDocument[] }[];
  sourceCurrent?: { status: string; message?: string; updatedAt: string; explanationClosedAt?: string | null };
  overdueSources?: OverdueDiarySource[];
  diaryDossier?: boolean;
  resolution?: { decision: ExplanationDecision; documentRef: string; documentId: number; actorName: string; at: string; note: string;
    items: Pick<Required<OverdueDiarySource>, 'id' | 'assetKey' | 'assetCode' | 'assetName' | 'reportDate' | 'reportedLate' | 'status'>[] };
  recalls?: { id: number; vehicleId: number | null; implementId: number | null; stage: string; assetCode: string; destination?: string | null }[];
  recallDepots?: { id: number; name: string; address: string | null }[];
  draft: (ExplanationContent & { proxy?: { providedBy: string; reason: string } }) | null; submissions: ExplanationSubmission[];
  events: { action: string; actorName: string; at: string; note?: string }[];
  documents: FleetDocument[];
}
export interface ExplanationQuery { page?: number; limit?: number; search?: string; status?: string; complexCode?: string; direction?: string; source?: string; sourceId?: number }
export interface DiaryAsset {
  key: string; code: string; name: string; current: boolean;
  alerts: { id: number; date: string; explanationId?: number }[];
}
export const exceptionExplanationsApi = {
  diaryPreview: async (managementUnitId: number, signal: AbortSignal): Promise<DiaryAsset[]> =>
    (await apiClient.get('/exception-explanations/diary-preview', { params: { managementUnitId }, signal })).data.data,
  reminderDetails: async (id: string | number, signal: AbortSignal): Promise<{ overdueSources: OverdueDiarySource[] }> =>
    (await apiClient.get(`/exception-explanations/reminders/${id}`, { signal })).data.data,
  list: async (params: ExplanationQuery): Promise<{ items: ExplanationSummary[]; pagination: { total: number } }> => (await apiClient.get('/exception-explanations', { params })).data.data,
  detail: async (id: number): Promise<Explanation> => (await apiClient.get(`/exception-explanations/${id}`)).data.data,
  create: async (body: { source: string; sourceId: number; diaryAlertIds?: number[]; requestText: string; dueAt?: string }): Promise<Explanation> => (await apiClient.post('/exception-explanations', body)).data.data,
  save: async (id: number, submit: boolean, body: ExplanationContent & { expectedVersion: number; documentUrls: string[] }): Promise<Explanation> => {
    const path = `/exception-explanations/${id}/${submit ? 'submit' : 'draft'}`;
    return (await (submit ? apiClient.post(path, body) : apiClient.patch(path, body))).data.data;
  },
  startRecall: async (id: number, expectedVersion: number, destinationDepotId: number): Promise<Explanation> =>
    (await apiClient.post(`/exception-explanations/${id}/recall`, { expectedVersion, destinationDepotId })).data.data,
  review: async (id: number, body: { expectedVersion: number; decision: ExplanationDecision; note: string; documentRef?: string; documentUrl?: string }): Promise<Explanation> => (await apiClient.post(`/exception-explanations/${id}/review`, body)).data.data,
};
