export const FLEET_ATTRIBUTE_CATALOGS = [
  { key: 'contractStatus', type: 'CONTRACT_STATUS', title: 'Tình trạng hợp đồng', column: 'L' },
  { key: 'work', type: 'ASSET_WORK', title: 'Công việc của xe', column: 'N' },
  { key: 'ownership', type: 'ASSET_OWNERSHIP', title: 'Thuộc / Sở hữu', column: 'P' },
  { key: 'meterStatus', type: 'METER_STATUS', title: 'Tình trạng đồng hồ', column: 'R' },
  { key: 'fuelType', type: 'FUEL_TYPE', title: 'Loại nhiên liệu', column: 'S' },
] as const;
export type FleetAttributeKey = typeof FLEET_ATTRIBUTE_CATALOGS[number]['key'];
export type FleetCatalogAttributes = Partial<Record<FleetAttributeKey, string>> & { productivity?: string; fuelQuotaHour?: string; fuelQuotaKm?: string; classificationReview?: string; firstUseYear?: string; receivedYear?: string; usedYearsAtReception?: string; receiptSource?: string };
