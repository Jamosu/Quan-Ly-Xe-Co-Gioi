import { apiClient } from './client';
import { useAppStore } from '../store/useAppStore';
export interface ExceptionConfig { fuelPeriod: 'MONTH'; fuelTolerancePercent: number | null; gpsHoursTolerance?: number | null; gpsMaxGapMinutes?: number | null }
export interface ExceptionRevision { version: number; effectiveFrom: string; config: ExceptionConfig; actorName: string; reason: string; savedAt: string }
export interface ExceptionSetting { complexCode: string; complexName?: string; version: number; effectiveFrom: string | null; config: ExceptionConfig; history: ExceptionRevision[]; updatedBy: string | null; canConfigureScope: boolean }
export interface ExceptionContext { units: { id: number; name: string; complexCode: string }[]; settings: ExceptionSetting[]; driversNeedingReview?: { id: number; code: string; name: string; complexCode: string | null }[] }
export interface WorkException {
  id: number; kind: 'FUEL' | 'MISSING' | 'IDLE' | 'CAPABILITY' | 'PURPOSE' | 'PRODUCTIVITY' | 'GPS'; title: string; state: 'VIOLATION' | 'INSUFFICIENT' | 'REVIEW' | 'RESOLVED'; unitName: string; updatedAt: string;
  explanationClosedAt?: string | null; explanationId?: number;
  evidence: { managementUnitId?: number; assetKey: string; assetCode: string; assetName: string; from: string; to: string; reason: string; actual: number | null; standard: number | null; difference?: number | null; limit: number | null; reportIds: number[]; dayReportIds: number[]; configVersion: number | null; details: { reportOverdue?: boolean; reportedLate?: boolean; scheduleGap?: { firstDay: string; active: boolean; lastScheduledDay?: string; level?: 'REMINDER' | 'ALERT' }; jobName?: string; jobCode?: string; allocationEvidenceId?: number | null; standardSource?: string; allocationBasis?: string; source?: string; tolerancePercent?: number | null; period?: string | null; journeyUrl?: string; lastSignal?: string | null; imei?: string; pointCount?: number; coveredHours?: number; observedHours?: number } };
  history: { at: string; actor: string; state: string; evidence: WorkException['evidence'] }[];
}
export interface ExceptionQuery { sortDirection?: 'asc' | 'desc'; month?: string; from?: string; to?: string; assetKey?: string; year?: number; managementUnitId?: number; kind?: string; state?: string; subject?: 'ASSET' | 'DRIVER'; followUp?: 'SCHEDULE' | 'REMINDER' | 'ALERT' | 'BOTH'; page?: number; limit?: number; q?: string; byUnit?: '1' }
export interface ExceptionUnitCount { unitId: number | null; total: number; violations?: number }
export interface ExceptionResult { items: WorkException[]; total: number; byUnit?: ExceptionUnitCount[]; counts: { fuel: number; missing: number; schedule?: number; idle?: number; insufficient: number } }
export interface FuelSource { id: number; kind: 'WORK' | 'STATUS'; day: string; jobName: string; standard: number | null; received: number | null }
export interface MonthlyFuelRow { id: string; assetKey: string; assetCode: string; assetName: string; unitName: string; month: string; asOf: string; managementUnitId?: number | null; sources?: FuelSource[]; actual: number | null; standard: number | null; difference: number | null; differencePercent: number | null; ratioPercent: number | null; excessPercent: number | null; limit: number | null; state: 'VIOLATION' | 'NORMAL' | 'INSUFFICIENT' | 'REVIEW' | 'RESOLVED'; reason: string; tolerancePercent: number | null; reportIds: number[]; dayReportIds: number[]; reportCount: number; dayReportCount: number; explanationId?: number }
export interface MonthlyFuelResult { month: string; asOf: string; items: MonthlyFuelRow[]; total: number; byUnit?: ExceptionUnitCount[]; thresholds?: { complexCode: string; complexName?: string; percent: number | null }[]; summary: { overCount: number; underCount: number; balancedCount: number; unknownCount: number; negative: number; positive: number; exceptionCount: number; reviewCount: number; normalCount?: number; insufficientCount?: number } }
export interface FuelMonthlyHistory { assetKey: string; assetCode: string; assetName: string; year: number; items: MonthlyFuelRow[] }
const unwrap = <T>(response: { data: { data: T } }) => response.data.data;
export const workExceptionsApi = {
  detail: async (id: number, signal?: AbortSignal) => unwrap<WorkException>(await apiClient.get(`/fleet-exceptions/${id}`, { signal })),
  context: async () => unwrap<ExceptionContext>(await apiClient.get('/fleet-exceptions/context')),
  reconcile: async (query: ExceptionQuery): Promise<ExceptionResult> => {
    const result = unwrap<ExceptionResult>(await apiClient.post('/fleet-exceptions/reconcile', query, { timeout: 120000 }));
    const { selectedKLH, selectedRegion, selectedManagementUnit } = useAppStore.getState();
    if (query.kind === 'MISSING' && [selectedKLH, selectedRegion, selectedManagementUnit].some(value => value !== 'ALL')) return workExceptionsApi.list(query);
    return result;
  },
  list: async (query: ExceptionQuery, signal?: AbortSignal) => unwrap<ExceptionResult>(await apiClient.get('/fleet-exceptions', { params: query, signal })),
  fuelMonth: async (query: ExceptionQuery, signal?: AbortSignal) => unwrap<MonthlyFuelResult>(await apiClient.get('/fleet-exceptions/fuel-month', { params: query, signal })),
  history: async (assetKey: string, year: number, managementUnitId?: number) => unwrap<FuelMonthlyHistory>(await apiClient.get(`/fleet-exceptions/fuel-history/${encodeURIComponent(assetKey)}`, { params: { year, managementUnitId } })),
  settings: async (setting: ExceptionSetting, effectiveFrom: string, reason: string, config: ExceptionConfig) => unwrap<ExceptionRevision>(await apiClient.put('/fleet-exceptions/settings', { complexCode: setting.complexCode, expectedVersion: setting.version, effectiveFrom, reason, config })),
};
