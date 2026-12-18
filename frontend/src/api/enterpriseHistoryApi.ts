import { apiClient } from './client';
import type { AllocationContext, AllocationRecord } from './allocationWorkflowApi';
import type { FleetTransfer } from './fleetTransfersApi';

export type EnterpriseHistoryKind = 'ALLOCATION' | 'TRANSFER' | 'BORROWING' | 'ADMIN_BASELINE';

export interface EnterpriseHistoryRow {
  id: string;
  recordId: number;
  code: string;
  kind: EnterpriseHistoryKind;
  operation: string;
  source: 'transfer' | 'borrowing';
  workflowVersion?: number;
  assetCode: string;
  assetName: string;
  plate?: string | null;
  fromUnitName?: string | null;
  toUnitName?: string | null;
  stage: string;
  createdAt: string;
  author: string;
  periodStart: string;
  periodEnd?: string | null;
  receivedAt?: string | null;
  returnedAt?: string | null;
  note: string;
}

export interface EnterpriseHistoryQuery {
  search?: string;
  unitId?: number;
  stage?: string;
  from?: string;
  to?: string;
  kind?: EnterpriseHistoryKind;
  vehicleId?: number;
  sortDirection: 'asc' | 'desc';
  page: number;
  limit: number;
}

export interface EnterpriseHistoryResult {
  items: EnterpriseHistoryRow[];
  counts: Record<EnterpriseHistoryKind, number>;
  total: number;
  units: { id: number; name: string; complexCode: string; unitType: string }[];
}

export type EnterpriseTransferDetail = { record: FleetTransfer | AllocationRecord; units: AllocationContext['units'] };

export const enterpriseHistoryApi = {
  list: async (params: EnterpriseHistoryQuery, signal: AbortSignal) =>
    (await apiClient.get<{ data: EnterpriseHistoryResult }>('/enterprise-fleet-history', { params, signal })).data.data,
  transfer: async (id: number, signal: AbortSignal) =>
    (await apiClient.get<{ data: EnterpriseTransferDetail }>('/enterprise-fleet-history/transfers/' + id, { signal })).data.data,
};

