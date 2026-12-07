import { apiClient } from './client';
import { FleetDocument } from './fleetDocumentsApi';

export const EXPLANATION_STATES: Record<string, string> = { WAITING: 'Chờ giải trình', SUBMITTED: 'Chờ đánh giá', SUPPLEMENT: 'Cần bổ sung', CLOSED: 'Đã đóng sổ' };
export interface ExplanationContent { cause: string; result: string; documentIds: number[] }
export interface ExplanationSubmission extends ExplanationContent {
  actorId: number; actorName: string; at: string;
  review?: { decision: string; note: string; actorId: number; actorName: string; at: string };
}
export interface ExplanationSummary {
  id: number; inspectionId: number | null; alertEventId: number | null;
  linkedInspections?: { id: number; status: string }[]; automatic?: boolean; recipientId?: number | null;
  assetCode: string; assetName: string; title: string; unitName: string; complexCode: string; managementUnitId: number;
  dueAt: string | null; status: string; version: number; createdByName: string; updatedByName: string; createdAt: string; updatedAt: string;
}
export interface Explanation extends ExplanationSummary {
  requestText: string;
  sourceSnapshot: { title?: string; message?: string; detailsJson?: { description: string; location?: string }; conclusion?: string; documents?: FleetDocument[]; status?: string };
  sourceCurrent?: { status: string; message?: string; updatedAt: string; explanationClosedAt?: string | null };
  draft: ExplanationContent | null; submissions: ExplanationSubmission[];
  events: { action: string; actorName: string; at: string; note?: string }[];
  documents: FleetDocument[];
}
export interface ExplanationQuery { page?: number; limit?: number; search?: string; status?: string; complexCode?: string; direction?: string; source?: string; sourceId?: number }
export const exceptionExplanationsApi = {
  list: async (params: ExplanationQuery): Promise<{ items: ExplanationSummary[]; pagination: { total: number } }> => (await apiClient.get('/exception-explanations', { params })).data.data,
  detail: async (id: number): Promise<Explanation> => (await apiClient.get(`/exception-explanations/${id}`)).data.data,
  create: async (body: { source: string; sourceId: number; requestText: string; dueAt?: string }): Promise<Explanation> => (await apiClient.post('/exception-explanations', body)).data.data,
  save: async (id: number, submit: boolean, body: ExplanationContent & { expectedVersion: number; documentUrls: string[] }): Promise<Explanation> => {
    const path = `/exception-explanations/${id}/${submit ? 'submit' : 'draft'}`;
    return (await (submit ? apiClient.post(path, body) : apiClient.patch(path, body))).data.data;
  },
  review: async (id: number, body: { expectedVersion: number; decision: string; note: string }): Promise<Explanation> => (await apiClient.post(`/exception-explanations/${id}/review`, body)).data.data,
};
