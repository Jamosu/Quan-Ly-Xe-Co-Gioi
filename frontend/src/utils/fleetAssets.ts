import { equipmentAssetCodes } from './fleetReception';
import { RentalFields, assetOwnership, rentalStatus, vietnamToday } from './fleetRental';
import type { VehicleProfile } from '../types';
import type { ImplementItem } from '../pages/fleet/EquipmentPage';
import type { CatalogItem } from '../data/catalogData';
import { FLEET_GROUP_ORDER } from '../config/fleetCatalogs';
import { inspectionDaysRemaining, inspectionStatus } from '../pages/workshop/inspectionStatus';
import { assetOperatingState, fleetOperatingLabels, fleetState, isFleetAssetUnassigned, isFleetInspectionVehicle } from './fleetSummary';
import { fleetOwnershipStatus } from './ownershipCatalog';
import { isLiquidatedAssignedUnit } from './vehicleLifecycle';
import { fleetProfileTechnicalStatus } from '../store/useFleetStatusCatalog';

export interface FleetAssetRow extends RentalFields {
  ownership?: string;
  id: string;
  assetId: number;
  assetType: 'VEHICLE' | 'IMPLEMENT';
  code: string;
  name: string;
  plate: string;
  group: string;
  typeCode: string;
  typeName: string;
  reviewNote?: string;
  complex: string;
  assignedUnit: string;
  location: string;
  manager: string;
  phone: string;
  status: string;
  state: ReturnType<typeof fleetState>;
  operatingState?: ReturnType<typeof assetOperatingState>;
  hasGps: boolean;
  unassigned: boolean;
  createdAt?: string;
  updatedAt?: string;
  oldCode?: string;
  bravoCode?: string;
  assetCode?: string;
  manufacturer?: string;
  modelName?: string;
  origin?: string;
  year?: string | number;
  frame?: string;
  engine?: string;
  hours?: number | null;
  km?: number | null;
  inspection?: string;
  inspectionExpiryDate?: string | null;
  liquidated?: boolean;
  vehicle?: VehicleProfile;
  implement?: ImplementItem;
}

export const isDailyVehicleWorking = (vehicle: Pick<VehicleProfile, 'dailyWorkUntil'>, now = Date.now()) =>
  !!vehicle.dailyWorkUntil && Date.parse(vehicle.dailyWorkUntil) > now;

const canonicalGroup = (value?: string) => value?.trim() || '';
export const resolveImplementGroup = (sourceGroup?: string | null, category?: Pick<CatalogItem, 'metadataJson'>, assetGroup?: string | null) => assetGroup !== undefined ? canonicalGroup(assetGroup || undefined) : canonicalGroup(category?.metadataJson?.assetGroup) || (FLEET_GROUP_ORDER.includes(sourceGroup || '') ? sourceGroup! : '');
const property = (purpose: string | null | undefined, label: string) => purpose?.normalize('NFC').split('·').map((part) => part.trim()).find((part) => part.startsWith(`${label}:`))?.slice(label.length + 1).trim() || '';

export const mergeFleetAssets = (vehicles: VehicleProfile[], equipment: ImplementItem[], categories: CatalogItem[]): FleetAssetRow[] => [
  ...vehicles.map((vehicle): FleetAssetRow => ({
    ownership: assetOwnership(vehicle.catalogAttributes?.ownership), rentalContractNumber: vehicle.rentalContractNumber, rentalContractor: vehicle.rentalContractor, rentalStartDate: vehicle.rentalStartDate, rentalEndDate: vehicle.rentalEndDate, rentalState: vehicle.rentalState,
    id: `VEHICLE:${vehicle.id}`, assetId: Number(vehicle.id.replace(/^V/, '')), assetType: 'VEHICLE',
    code: vehicle.internalCode, name: vehicle.name || vehicle.brandModel, plate: vehicle.plateNumber === 'Chưa gắn biển' ? '' : vehicle.plateNumber,
    group: canonicalGroup(vehicle.assetGroup), typeCode: vehicle.vehicleTypeCode || vehicle.categoryCode || '', typeName: vehicle.vehicleCategory, reviewNote: vehicle.catalogAttributes?.classificationReview,
    complex: vehicle.complexCode || '', assignedUnit: vehicle.teamUnit === 'Chưa phân bổ' ? '' : (vehicle.teamUnit || '').normalize('NFC').trim(),
    location: vehicle.currentLocationName || '', manager: vehicle.managerName || '', phone: vehicle.managerPhone || '',
    status: vehicle.isLiquidated ? 'Đã loại biên / Thanh lý'
      : isDailyVehicleWorking(vehicle) ? fleetOperatingLabels.ACTIVE
      : ({ active: fleetOperatingLabels.READY, idle: fleetOperatingLabels.READY, maintenance: fleetOperatingLabels.MAINTENANCE, repair: fleetOperatingLabels.REPAIR, workshop: fleetOperatingLabels.WORKSHOP, standby: fleetOperatingLabels.PAUSED }[vehicle.status] || fleetOperatingLabels.UNKNOWN),
    operatingState: isDailyVehicleWorking(vehicle) ? 'ACTIVE' : ({ active: 'READY', idle: 'READY', maintenance: 'MAINTENANCE', repair: 'REPAIR', workshop: 'WORKSHOP', standby: 'PAUSED' } as const)[vehicle.status] || 'UNKNOWN',
    state: fleetState({ assetType: 'VEHICLE', status: vehicle.rawStatus || ({ active: 'HOAT_DONG', idle: 'CHO_PHAN_CONG', standby: 'TAM_DUNG', repair: 'SUA_CHUA', maintenance: 'BAO_DUONG', workshop: 'DANG_XU_LY_XUONG' } as const)[vehicle.status] || '', assignedUnitCode: vehicle.isLiquidated ? 'Loại biên' : vehicle.assignedUnitCode }),
    hasGps: vehicle.hasGps ?? !!vehicle.gpsImei?.trim(), unassigned: isFleetAssetUnassigned(vehicle),
    inspectionExpiryDate: vehicle.inspectionExpiryDate, liquidated: vehicle.isLiquidated,
    createdAt: vehicle.createdAt, updatedAt: vehicle.updatedAt, vehicle,
    oldCode: vehicle.oldCode, bravoCode: vehicle.bravoCode, assetCode: vehicle.assetCode,
    manufacturer: vehicle.manufacturer, modelName: vehicle.modelName, origin: vehicle.origin, year: vehicle.yearManufactured || undefined,
    frame: vehicle.frameNumber, engine: vehicle.engineNumber, hours: vehicle.currentEngineHours, km: vehicle.currentOdoKm, inspection: vehicle.inspectionExpiry,
  })),
  ...equipment.map((implement): FleetAssetRow => {
    const category = categories.find((item) => item.code === implement.category);
    const manager = implement.managementUnit?.managerAssignments?.[0]?.manager;
    const state = fleetState({ assetType: 'IMPLEMENT', status: implement.status, technicalCondition: implement.technicalCondition, assignedUnitCode: implement.assignedUnitCode });
    return {
      ownership: assetOwnership(implement.catalogAttributes?.ownership), rentalContractNumber: implement.rentalContractNumber, rentalContractor: implement.rentalContractor, rentalStartDate: implement.rentalStartDate, rentalEndDate: implement.rentalEndDate, rentalState: implement.rentalState,
      id: `IMPLEMENT:${implement.id}`, assetId: implement.id, assetType: 'IMPLEMENT', code: implement.code, name: implement.name, plate: '',
      group: resolveImplementGroup(implement.sourceGroup, category, implement.assetGroup),
      typeCode: implement.vehicleType?.code || implement.category, typeName: implement.vehicleType?.name || category?.name || implement.category, reviewNote: implement.catalogAttributes?.classificationReview,
      complex: implement.unit, assignedUnit: (implement.managementUnit?.name || implement.assignedUnitCode || property(implement.standardPurpose, 'Đơn vị')).normalize('NFC').trim(),
      location: implement.gatheringLocation || property(implement.standardPurpose, 'Nơi tập kết'),
      manager: manager?.fullName || implement.managerName || property(implement.standardPurpose, 'Quản lý'), phone: manager?.phone || implement.managerPhone || property(implement.standardPurpose, 'Zalo/SĐT'),
      status: isLiquidatedAssignedUnit(implement.assignedUnitCode) ? 'Đã loại biên / Thanh lý' : fleetOperatingLabels[assetOperatingState(implement)],
      operatingState: assetOperatingState(implement),
      state, hasGps: false, unassigned: isFleetAssetUnassigned(implement), liquidated: isLiquidatedAssignedUnit(implement.assignedUnitCode),
      createdAt: implement.createdAt, updatedAt: implement.updatedAt, implement,
      ...equipmentAssetCodes(implement.standardPurpose || ''),
      manufacturer: property(implement.standardPurpose, 'Hãng'), modelName: property(implement.standardPurpose, 'Model'), origin: property(implement.standardPurpose, 'Xuất xứ'), year: property(implement.standardPurpose, 'Năm SX'),
      hours: implement.totalMachineHours, km: implement.odoKm,
    };
  }),
];

export const FLEET_ARCHIVED_LABEL = 'Đã loại biên';
export const RENTAL_CONTRACT_LABELS = { VALID: 'Còn hạn', EXPIRING: 'Sắp hết hạn', EXPIRED: 'Quá hạn', RETIRED: FLEET_ARCHIVED_LABEL, MISSING_DATES: 'Chưa đủ thông tin thời hạn', PAUSED: 'Tạm dừng thuê' };
export type RentalContractStatus = keyof typeof RENTAL_CONTRACT_LABELS;

export const isRentalRetired = (row: FleetAssetRow) => !!row.liquidated
  || fleetOwnershipStatus(row.vehicle?.catalogAttributes || row.implement?.catalogAttributes, row.vehicle?.contractStatus) === 'Loại biên'
  || isLiquidatedAssignedUnit(row.vehicle?.assignedUnitCode || row.implement?.assignedUnitCode);

export function rentalContractStatus(row: FleetAssetRow, now = new Date()): RentalContractStatus {
  if (isRentalRetired(row)) return 'RETIRED';
  if (row.rentalState === 'PAUSED') return 'PAUSED';
  const start = row.rentalStartDate?.slice(0, 10), end = row.rentalEndDate?.slice(0, 10);
  const validDate = (value?: string) => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (!validDate(start) || !validDate(end) || start! > end!) return 'MISSING_DATES';
  const days = inspectionDaysRemaining(end, now);
  return days === null ? 'MISSING_DATES' : days < 0 ? 'EXPIRED' : days <= 30 ? 'EXPIRING' : 'VALID';
}

export function summarizeRentalContracts(rows: readonly FleetAssetRow[], now = new Date()) {
  const result: Record<RentalContractStatus, number> = { VALID: 0, EXPIRING: 0, EXPIRED: 0, RETIRED: 0, MISSING_DATES: 0, PAUSED: 0 };
  rows.forEach(row => { result[rentalContractStatus(row, now)]++; });
  return result;
}

export function fleetDeadlineWarnings(row: FleetAssetRow, now = new Date(), includeMaintenance = true) {
  const warnings: Array<{ label: string; variant: 'amber' | 'red' | 'gray' }> = [];
  if (isRentalRetired(row)) return warnings;
  if (row.ownership === 'THUÊ' && rentalStatus(row, vietnamToday(now)) === 'EXPIRED') warnings.push({ label: 'Hợp đồng thuê: Hết hạn', variant: 'red' });
  else if (row.ownership === 'THUÊ' && rentalStatus(row, vietnamToday(now)) === 'ACTIVE') {
    const days = inspectionDaysRemaining(row.rentalEndDate || undefined, now);
    if (days !== null && days >= 0 && days <= 30) warnings.push({ label: days === 0 ? 'Hợp đồng thuê: Hết hạn hôm nay' : `Hợp đồng thuê: Còn ${days} ngày`, variant: 'amber' });
  }
  if (row.assetType !== 'VEHICLE') return warnings;
  if (includeMaintenance && row.vehicle?.maintenanceAlertTier === 'RED') warnings.push({ label: 'Bảo dưỡng: Đến hạn', variant: 'red' });
  else if (includeMaintenance && row.vehicle?.maintenanceAlertTier === 'AMBER') warnings.push({ label: 'Bảo dưỡng: Sắp đến hạn', variant: 'amber' });
  if (!isFleetInspectionVehicle(row)) return warnings;
  const inspection = inspectionStatus(row.inspectionExpiryDate || undefined, 30, now);
  if (inspection === 'overdue') warnings.push({ label: 'Kiểm định: Đến / Quá hạn', variant: 'red' });
  else if (inspection === 'expiring') warnings.push({ label: 'Kiểm định: Sắp hết hạn', variant: 'amber' });
  else if (inspection === 'unknown') warnings.push({ label: 'Kiểm định: Chưa có hạn', variant: 'gray' });
  return warnings;
}

const profileLabels = { MAINTENANCE: fleetProfileTechnicalStatus.BAO_DUONG, REPAIR: fleetProfileTechnicalStatus.SUA_CHUA, WORKSHOP: fleetProfileTechnicalStatus.DANG_XU_LY_XUONG };
export const fleetProfileOperatingLabel = (state: ReturnType<typeof assetOperatingState>) =>
  profileLabels[state as keyof typeof profileLabels] ?? fleetOperatingLabels[state];

export const withFleetStatusNames = (rows: FleetAssetRow[], profileStatuses = false) => rows.map(row => ({ ...row,
  status: row.liquidated || isLiquidatedAssignedUnit(row.implement?.assignedUnitCode) || !row.operatingState ? row.status
    : profileStatuses ? fleetProfileOperatingLabel(row.operatingState) : fleetOperatingLabels[row.operatingState],
}));
