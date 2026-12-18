import { CatalogItem } from '../data/catalogData';
import { VehicleTypeMaster } from '../types';
export interface UnifiedVehicleType {
  id: string; code: string; name: string; assetGroup?: string; description?: string; active: boolean;
  defaultMaintenanceHours?: number; defaultFuelQuotaRate?: number; defaultFuelQuotaUnit?: string;
  category?: string;
  equipmentCount?: number;
  assetCount?: number;
  vehicleType?: VehicleTypeMaster; catalog?: CatalogItem;
}
export const unifiedVehicleTypes = (vehicles: VehicleTypeMaster[], equipment: CatalogItem[]): UnifiedVehicleType[] => [
  ...vehicles.map(item => ({ ...item, assetCount: item.assetCount ?? item.vehicleCount, id: `vehicle:${item.id}`, vehicleType: item })),
  ...equipment.filter(item => !vehicles.some(type => type.implementCategory === item.code)).map(item => ({ id: `catalog:${item.id}`, code: item.code, name: item.name, assetGroup: item.metadataJson?.assetGroup,
    description: item.description, active: item.status === 'HOAT_DONG', equipmentCount: item.equipmentCount ?? 0, catalog: item })),
];
