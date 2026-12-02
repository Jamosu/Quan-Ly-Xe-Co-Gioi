export const normalizeVehiclePlate = (value?: string | null) =>
  (value || '').normalize('NFC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');

export const normalizeFleetIdentifier = (value?: unknown) => String(value ?? '').normalize('NFC').trim().toUpperCase();

export interface FleetIdentityValues {
  id?: number; code?: string; bravoCode?: string | null; assetCode?: string | null;
  plate?: string | null; frameNumber?: string | null; engineNumber?: string | null; standardPurpose?: string | null;
}

export function fleetIdentityKeys(value: FleetIdentityValues) {
  const property = (...labels: string[]) => labels.map(label => (value.standardPurpose || '').split('·').map(part => part.trim()).find(part => part.startsWith(`${label}:`))?.slice(label.length + 1).trim()).filter(Boolean);
  return {
    code: [normalizeFleetIdentifier(value.code)].filter(Boolean),
    bravo: [...new Set([value.bravoCode, value.assetCode, ...property('Mã tài sản (Bravo)', 'Mã Bravo ERP', 'Mã Bravo', 'Mã tài sản kế toán', 'Mã tài sản (Kế toán)', 'Mã tài sản')].map(normalizeFleetIdentifier).filter(Boolean))],
    plate: [normalizeVehiclePlate(value.plate || property('Biển số')[0])].filter(Boolean),
    frame: [normalizeFleetIdentifier(value.frameNumber || property('Số khung')[0])].filter(Boolean),
    engine: [normalizeFleetIdentifier(value.engineNumber || property('Số máy')[0])].filter(Boolean),
  };
}
