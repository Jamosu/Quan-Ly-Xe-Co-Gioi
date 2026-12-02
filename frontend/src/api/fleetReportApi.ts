import { apiClient } from './client';

export type ReportPeriod = 'day' | 'week' | 'month' | 'year' | 'custom';
export type ReportCategory = 'vehicles' | 'repairs' | 'maintenance' | 'inspections' | 'transfers';
export interface FleetReportRow {
  id: number | string; vehicleId: number; code: string; name: string; plate: string; complexCode: string; complexName: string;
  unitName: string; regionName?: string; group?: string; groupName?: string; typeName?: string; status: string; condition?: string; liquidated?: boolean;
  managementUnitId?: number | null; fromUnitId?: number | null; toUnitId?: number | null;
  date?: string | null; recordCode?: string; source?: string; description?: string; completedAt?: string | null;
  inspectionDate?: string | null; inspectionExpiryDate?: string | null; nextInspectionDate?: string | null; inPeriod?: boolean;
  fromComplexName?: string; toComplexName?: string; fromRegion?: string; toRegion?: string; fromUnit?: string; toUnit?: string;
  requestedDate?: string; rootCause?: string | null; resolution?: string | null; cost?: number | null;
  handoverPerson?: string | null; receiverPerson?: string; documentRef?: string | null;
}
export interface FleetReport {
  period: ReportPeriod; bucket?: 'day' | 'month' | 'year'; startDate: string; endDate: string; generatedAt: string; timezone: string;
  vehicles: FleetReportRow[]; repairs: FleetReportRow[]; maintenance: FleetReportRow[]; inspections: FleetReportRow[]; transfers: FleetReportRow[];
  summary: Array<{ id: string; complexName: string; total: number; active: number; repair: number; maintenance: number; workshop?: number; stopped: number; liquidated: number; inspectionExpired: number; transfers: number }>;
  trend: Array<{ label: string; repair: number; maintenance: number; inspection: number; transfer: number }>;
}
export const getFleetReport = async (period: ReportPeriod, anchorDate: string, complexCode: string, signal?: AbortSignal, range?: { startDate: string; endDate: string; bucket?: NonNullable<FleetReport['bucket']> }, regionCode?: string): Promise<FleetReport> => {
  const response = await apiClient.get('/dashboard/fleet-report', { params: { period, anchorDate, complexCode, regionCode, ...(period === 'custom' ? range : {}) }, signal });
  return response.data.data ?? response.data;
};
