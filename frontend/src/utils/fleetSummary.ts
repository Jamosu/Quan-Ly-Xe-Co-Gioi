import { vehicleStatusName } from '../store/useFleetStatusCatalog';
import { EQUIPMENT_FLEET_GROUPS, MOTORIZED_FLEET_GROUPS } from '../config/fleetCatalogs';
import { isLiquidatedAssignedUnit } from './vehicleLifecycle';
import { inspectionStatus } from '../pages/workshop/inspectionStatus';

export interface AssetStateSource {
  assetType?: 'VEHICLE' | 'IMPLEMENT';
  status: string;
  technicalCondition?: string | null;
  assignedUnitCode?: string | null;
}

export const fleetOperatingLabels = {
  get ACTIVE() { return vehicleStatusName('HOAT_DONG'); },
  get READY() { return vehicleStatusName('CHO_PHAN_CONG'); },
  get MAINTENANCE() { return vehicleStatusName('BAO_DUONG'); },
  get REPAIR() { return vehicleStatusName('SUA_CHUA'); },
  get WORKSHOP() { return vehicleStatusName('DANG_XU_LY_XUONG'); },
  get PAUSED() { return vehicleStatusName('TAM_DUNG'); },
  UNKNOWN: 'Chưa xác định',
};

export const isFleetAssetUnassigned = (asset: { managementUnitId?: number | null; assignedUnitCode?: string | null }) => !asset.managementUnitId && (!asset.assignedUnitCode?.trim() || asset.assignedUnitCode.trim().toLocaleLowerCase('vi') === 'chưa phân bổ');

export const assetOperatingState = (asset: AssetStateSource) => {
  if (isLiquidatedAssignedUnit(asset.assignedUnitCode)) return 'PAUSED';
  if (['ATTACHED', 'IN_DEPOT', 'MAINTENANCE'].includes(asset.status)) {
    if (asset.technicalCondition === 'NEED_REPAIR') return 'REPAIR';
    if (asset.status === 'MAINTENANCE' || asset.technicalCondition === 'WORN_OUT') return 'MAINTENANCE';
    if (asset.technicalCondition === 'GOOD') {
      if (asset.status === 'ATTACHED') return 'ACTIVE';
      if (asset.status === 'IN_DEPOT') return 'READY';
    }
    return 'UNKNOWN';
  }
  // Operating status and free-text technical condition are separate DB fields.
  return ({ HOAT_DONG: 'ACTIVE', CHO_PHAN_CONG: 'READY', BAO_DUONG: 'MAINTENANCE', SUA_CHUA: 'REPAIR', DANG_XU_LY_XUONG: 'WORKSHOP', TAM_DUNG: 'PAUSED' } as const)[asset.status] || 'UNKNOWN';
};

export const fleetState = (asset: AssetStateSource) => ({ ACTIVE: 'ready', READY: 'ready', MAINTENANCE: 'maintenance', REPAIR: 'repair', WORKSHOP: 'workshop', PAUSED: 'paused', UNKNOWN: 'unknown' } as const)[assetOperatingState(asset)];

export type VehicleOperatingKey = 'ACTIVE' | 'READY' | 'MAINTENANCE' | 'REPAIR' | 'WORKSHOP' | 'PAUSED' | 'LIQUIDATED';

export const vehicleOperatingMeta = (vehicle: { status?: string; rawStatus?: string; isLiquidated?: boolean; dailyWorkUntil?: string | null }): { key: VehicleOperatingKey; label: string; variant: 'green' | 'amber' | 'red' | 'blue' | 'gray' } => {
  if (vehicle.isLiquidated) return { key: 'LIQUIDATED', label: 'Đã loại biên / Thanh lý', variant: 'gray' };
  const s = (vehicle.rawStatus || vehicle.status || '') as string;
  if (s === 'inactive' || s === 'TAM_DUNG' || s === 'NGUNG_HOAT_DONG') return { key: 'PAUSED', label: fleetOperatingLabels.PAUSED, variant: 'gray' };
  if (vehicle.dailyWorkUntil && Date.parse(vehicle.dailyWorkUntil) > Date.now()) return { key: 'ACTIVE', label: fleetOperatingLabels.ACTIVE, variant: 'green' };
  if (s === 'workshop' || s === 'DANG_XU_LY_XUONG') return { key: 'WORKSHOP', label: fleetOperatingLabels.WORKSHOP, variant: 'blue' };
  if (s === 'maintenance' || s === 'BAO_DUONG') return { key: 'MAINTENANCE', label: fleetOperatingLabels.MAINTENANCE, variant: 'amber' };
  if (s === 'repair' || s === 'SUA_CHUA') return { key: 'REPAIR', label: fleetOperatingLabels.REPAIR, variant: 'red' };
  return { key: 'READY', label: fleetOperatingLabels.READY, variant: 'gray' };
};

export const isEquipmentAttached = (asset: { currentVehicleId?: number | null; currentVehicle?: unknown; attachedVehicleCode?: string | null; status?: string }) =>
  !!(asset.currentVehicleId || asset.currentVehicle || asset.attachedVehicleCode || asset.status === 'ATTACHED');

export const isEquipmentServiceable = (asset: Omit<AssetStateSource, 'status'> & { status?: string }) =>
  ['READY', 'ACTIVE'].includes(assetOperatingState({ ...asset, status: asset.status ?? '' }));

export interface FleetSummaryRow {
  assetType: 'VEHICLE' | 'IMPLEMENT';
  group?: string;
  state: ReturnType<typeof fleetState>;
  status?: string;
  operatingState?: ReturnType<typeof assetOperatingState>;
  hasGps: boolean;
  unassigned: boolean;
  inspectionExpiryDate?: string | null;
  liquidated?: boolean;
}

export type FleetGroupKind = 'vehicleGroups' | 'equipmentGroups';

export const isFleetInspectionVehicle = (row: Pick<FleetSummaryRow, 'assetType' | 'group' | 'liquidated'>) =>
  row.assetType === 'VEHICLE' && !row.liquidated && MOTORIZED_FLEET_GROUPS.includes(row.group ?? '');

export const summarizeFleet = (rows: readonly FleetSummaryRow[], now = new Date()) => {
  const vehicles = rows.filter(row => row.assetType === 'VEHICLE');
  const vehicleGroupRows = rows.filter(row => matchesFleetMetric(row, 'vehicleGroups'));
  const equipmentGroupRows = rows.filter(row => matchesFleetMetric(row, 'equipmentGroups'));
  const ready = rows.filter(row => row.state === 'ready');
  const active = rows.filter(row => matchesFleetMetric(row, 'active'));
  const idle = rows.filter(row => matchesFleetMetric(row, 'idle'));
  const breakdown = (items: readonly FleetSummaryRow[]) => {
    const vehicles = items.filter(row => matchesFleetMetric(row, 'vehicleGroups')).length;
    const equipment = items.filter(row => matchesFleetMetric(row, 'equipmentGroups')).length;
    return { vehicles, equipment, other: items.length - vehicles - equipment };
  };
  const inspections = vehicles.filter(isFleetInspectionVehicle).map(row => inspectionStatus(row.inspectionExpiryDate || undefined, 30, now));
  return {
    total: rows.length, vehicles: vehicles.length, implements: rows.length - vehicles.length,
    ready: ready.length,
    vehicleGroups: vehicleGroupRows.length,
    equipmentGroups: equipmentGroupRows.length,
    readyVehicleGroups: vehicleGroupRows.filter(row => row.state === 'ready').length,
    readyEquipmentGroups: equipmentGroupRows.filter(row => row.state === 'ready').length,
    active: active.length,
    idle: idle.length,
    activeBreakdown: breakdown(active),
    idleBreakdown: breakdown(idle),
    maintenance: rows.filter(row => row.state === 'maintenance').length,
    repair: rows.filter(row => row.state === 'repair').length,
    workshop: rows.filter(row => row.state === 'workshop').length,
    paused: rows.filter(row => row.state === 'paused').length,
    unknown: rows.filter(row => row.state === 'unknown').length,
    inspection: inspections.filter(status => status !== 'unknown').length,
    overdue: inspections.filter(status => status === 'overdue').length,
    expiring: inspections.filter(status => status === 'expiring').length,
    valid: inspections.filter(status => status === 'valid').length,
    inspectionUnknown: inspections.filter(status => status === 'unknown').length,
    liquidatedVehicles: vehicles.filter(row => row.liquidated).length,
    gps: rows.filter(row => row.hasGps).length,
    unassigned: rows.filter(row => row.unassigned).length,
  };
};

export type FleetSummary = ReturnType<typeof summarizeFleet>;
export type FleetMetricId = 'active' | 'idle' | 'ALL' | 'ready' | 'maintenance' | 'repair' | 'workshop' | 'inspection' | 'gps' | 'assigned' | 'unassigned' | 'paused' | FleetGroupKind;
export type FleetFilterId = FleetMetricId | 'overdue' | 'expiring' | 'valid' | 'inspectionUnknown';
export const matchesFleetMetric = (row: FleetSummaryRow, metric: FleetFilterId) => {
  if (metric === 'vehicleGroups') return MOTORIZED_FLEET_GROUPS.includes(row.group ?? '');
  if (metric === 'equipmentGroups') return EQUIPMENT_FLEET_GROUPS.includes(row.group ?? '');
  if (metric === 'assigned') return !row.unassigned;
  if ((metric === 'active' || metric === 'idle') && row.liquidated) return false;
  if (metric === 'active' && row.operatingState) return row.operatingState === 'ACTIVE';
  if (metric === 'idle' && row.operatingState) return row.operatingState === 'READY';
  if (metric === 'active') return row.status === 'Đang làm việc' || row.status === 'Đang hoạt động' || row.status === 'Đang gắn xe';
  if (metric === 'idle') return row.status === 'Đang chờ vận hành' || row.status === 'Chờ phân công' || row.status === 'Tại bãi / Trong kho' || row.status === 'Tại bãi kho';
  if (metric === 'inspection' || metric === 'overdue' || metric === 'expiring' || metric === 'valid' || metric === 'inspectionUnknown') {
    if (!isFleetInspectionVehicle(row)) return false;
    const status = inspectionStatus(row.inspectionExpiryDate || undefined);
    return metric === 'inspection' ? status !== 'unknown' : status === (metric === 'inspectionUnknown' ? 'unknown' : metric);
  }
  return metric === 'ALL' || (metric === 'gps' ? row.hasGps : metric === 'unassigned' ? row.unassigned : row.state === metric);
};
