import type { VehicleProfile } from '../types';
import { assetOwnership } from '../utils/fleetRental';
import { apiClient, apiService } from './client';
import { FleetDocument } from './fleetDocumentsApi';
import { CatalogItem } from '../data/catalogData';
import { resolveImplementGroup } from '../utils/fleetAssets';
import { isLiquidatedAssignedUnit } from '../utils/vehicleLifecycle';

export const TRANSFER_STAGES: Record<string, string> = {
  PROPOSED: 'Chờ xem xét', REVIEWED: 'Đã xem xét', DECIDED: 'Đã ghi quyết định', READY_TO_HANDOVER: 'Chờ xác nhận giao', DISCREPANCY: 'Sai khác chờ xử lý', PENDING_CHECK: 'Chờ kiểm tra', RETURNED: 'Đã trả lại', VALIDATED: 'Hợp lệ · Chờ bàn giao', HANDED_OVER: 'Đã bàn giao · Chờ tiếp nhận', COMPLETED: 'Đã tiếp nhận',
};
export const TRANSFER_ACTIONS: Record<string, string> = { request: 'Lập đề nghị', initial_receive: 'Tiếp nhận ban đầu', validate: 'Kiểm tra hợp lệ', return: 'Trả lại đề nghị', handover: 'Xác nhận bàn giao', receive: 'Xác nhận tiếp nhận', correct_handover_date: 'Sửa ngày bàn giao' };
export interface TransferRegion { code: string; name: string; complexCode: string; vehicleRegionCode: string }
export interface FleetTransfer {
  workflowVersion?: number;
  documents?: FleetDocument[];
  allowedActions?: string[];
  fromRegion?: TransferRegion | null; toRegion?: TransferRegion | null; regionSource?: 'SNAPSHOT' | 'CURRENT_CATALOG';
  sourceSnapshot?: { currentLocationName?: string; gatheringLocation?: string; location?: string; managerName?: string; allocationDate?: string | null };
  id: number; kind: string; stage: string; vehicleId?: number | null; implementId?: number | null;
  assetCode: string; assetName: string; fromUnitName?: string | null; fromUnitCode?: string | null; toUnitId: number | null; toUnitName: string; toUnitCode: string;
  requestedDate: string; receivedAt?: string | null; reason: string; handoverPerson?: string | null; receiverPerson: string;
  destination?: string | null; managerName?: string | null; managerPhone?: string | null; documentRef?: string | null; notes?: string | null;
  checkResult?: string | null; returnReason?: string | null; createdAt: string; updatedAt: string; createdBy?: { fullName: string; username?: string };
  events: Array<{ action: string; actorId: number; actorName: string; actorUsername?: string; actorGroupCode?: string | null; at: string; note: string; documentRef?: string | null; oldDate?: string; newDate?: string }>;
}
export interface AllocationAsset {
  workshop?: Pick<VehicleProfile, 'maintenanceHourStandardId' | 'maintenanceKmStandardId' | 'maintenanceAlertTier' | 'activeWorkshopTypes'>;
  vehicleTypeId?: number | null;
  ownership?: string;
  typeCode?: string; regionCode?: string; notes?: string; driverCode?: string; attachedVehicleCode?: string; attachedVehicleName?: string;
  isAssignable?: boolean; usageMode?: string; technicalCondition?: string; createdAt?: string; updatedAt?: string;
  sourceGroup?: string | null;
  inspectionExpiry?: string | null; inspectionDate?: string | null; hasInspection?: boolean;
  gpsImei?: string | null; liquidated?: boolean; unitName?: string;
  catalogAttributes?: { ownership?: unknown; contractStatus?: unknown } | null;
  key: string; id: number; assetType: 'VEHICLE' | 'IMPLEMENT'; code: string; name: string; plate?: string; typeName: string; group: string; complexCode: string;
  assignedUnitCode?: string | null; managementUnitId?: number | null; location?: string | null; managerName?: string | null; managerPhone?: string | null;
  allocationDate?: string | null; status: string; legacyHistory?: string | null; profileUrl: string;
}
const unwrap = (res: any) => res.data?.data ?? res.data;
export { isFleetAssetUnassigned as isAssetUnassigned } from '../utils/fleetSummary';

export const fleetTransfersApi = {
  async list(params: Record<string, unknown> = {}): Promise<FleetTransfer[]> {
    const first = unwrap(await apiClient.get('/fleet-transfers', { params: { ...params, limit: 1000 } }));
    const items = first.items as FleetTransfer[];
    for (let page = 2; page <= first.pagination.totalPages; page++) items.push(...unwrap(await apiClient.get('/fleet-transfers', { params: { ...params, page, limit: 1000 } })).items);
    return items;
  },
  async assets(complexCode?: string): Promise<AllocationAsset[]> {
    const [vehicleRes, implementsRes, categoriesRes] = await Promise.all([
      apiClient.get('/vehicles/assignments', { params: { complexCode, limit: 10000 } }),
      apiService.getAllImplements({ unit: complexCode }),
      apiClient.get('/catalogs', { params: { type: 'VEHICLE_CATEGORY' } }),
    ]);
    const vehicles = unwrap(vehicleRes);
    const categories = unwrap(categoriesRes) as CatalogItem[];
    const rows = vehicles.items;
    for (let page = 2; page <= vehicles.pagination.totalPages; page++) rows.push(...unwrap(await apiClient.get('/vehicles/assignments', { params: { complexCode, page, limit: 10000 } })).items);
    return [...rows.map((v: any) => ({
      key: `VEHICLE:${v.id}`, id: v.id, assetType: 'VEHICLE' as const, code: v.code, name: v.name, plate: v.plate,
      typeCode: v.vehicleType?.code || v.category, typeName: v.vehicleType?.name || v.category || 'Chưa xác định loại',
      ownership: assetOwnership(v.catalogAttributes?.ownership), group: (v.assetGroup !== undefined ? v.assetGroup : v.vehicleType?.assetGroup) || '', complexCode: v.complexCode, regionCode: v.regionCode,
      notes: v.notes, driverCode: v.defaultDriver?.code, assignedUnitCode: v.assignedUnitCode, managementUnitId: v.managementUnitId,
      unitName: v.managementUnit?.name || v.assignedUnitCode, gpsImei: v.gpsImei, liquidated: isLiquidatedAssignedUnit(v.assignedUnitCode),
      location: v.currentLocationName, managerName: v.managerName, managerPhone: v.managerPhone, allocationDate: v.allocationDate,
      status: ['HOAT_DONG', 'CHO_PHAN_CONG'].includes(v.status) ? v.dailyWorkUntil && Date.parse(v.dailyWorkUntil) > Date.now() ? 'HOAT_DONG' : 'CHO_PHAN_CONG' : v.status, technicalCondition: v.conditionStatus, isAssignable: v.vehicleType?.isAssignable !== false,
      createdAt: v.createdAt, updatedAt: v.updatedAt, legacyHistory: v.transferHistory,
      inspectionExpiry: v.inspectionExpiryDate || v.inspectionExpiry, inspectionDate: v.inspectionDate,
      hasInspection: Boolean(v.inspectionExpiryDate || v.inspectionExpiry || v.inspectionDate),
      profileUrl: `/doi-xe/${assetOwnership(v.catalogAttributes?.ownership) === 'THUÊ' ? 'xe-thue' : 'ho-so-xe'}?assetType=VEHICLE&assetId=${v.id}`
    })),
      ...implementsRes.items.map((v: any) => {
        const category = categories.find((item) => item.code === v.category);
        const manager = v.managementUnit?.managerAssignments?.[0]?.manager;
        return { key: `IMPLEMENT:${v.id}`, id: v.id, assetType: 'IMPLEMENT' as const, code: v.code, name: v.name, typeCode: v.category, typeName: category?.name || v.category, ownership: assetOwnership(v.catalogAttributes?.ownership), group: resolveImplementGroup(v.sourceGroup, category, v.assetGroup), sourceGroup: v.sourceGroup, complexCode: v.unit, assignedUnitCode: v.assignedUnitCode, managementUnitId: v.managementUnitId, location: v.gatheringLocation, managerName: manager?.fullName || v.managerName, managerPhone: manager?.phone || v.managerPhone, status: v.status, technicalCondition: v.technicalCondition, usageMode: v.usageMode, createdAt: v.createdAt, updatedAt: v.updatedAt, attachedVehicleCode: v.attachedVehicleCode, attachedVehicleName: v.attachedVehicleName, profileUrl: `/doi-xe/${assetOwnership(v.catalogAttributes?.ownership) === 'THUÊ' ? 'xe-thue' : 'ho-so-xe'}?assetType=IMPLEMENT&assetId=${v.id}` };
      })];
  },
  async create(data: Record<string, unknown>): Promise<FleetTransfer> { return unwrap(await apiClient.post('/fleet-transfers', data)); },
  async createBatch(data: Record<string, unknown>): Promise<FleetTransfer[]> {
    return unwrap(await apiClient.post('/fleet-transfers/batch', data));
  },
  async advance(id: number, data: { action: string; note: string; documentRef?: string }): Promise<FleetTransfer> { return unwrap(await apiClient.patch(`/fleet-transfers/${id}`, data)); },
  async correctHandoverDate(id: number, data: { handoverDate: string; note: string }): Promise<FleetTransfer> { return unwrap(await apiClient.patch(`/fleet-transfers/${id}/handover-date`, data)); },
  async correctAllocationDate(vehicleId: number, data: { handoverDate: string; note: string }): Promise<{ allocationDate: string }> { return unwrap(await apiClient.patch(`/fleet-transfers/vehicles/${vehicleId}/allocation-date`, data)); },
};
