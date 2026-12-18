import { expect, it } from 'vitest';
import { unifiedVehicleTypes } from './unifiedVehicleTypes';
import type { VehicleTypeMaster } from '../types';
it('combines both sources by their assigned groups without deduping similar labels or losing original IDs', () => {
  const vehicle = { id: 7, code: 'TRAILER', name: 'Rơ moóc', assetGroup: 'THIET_BI_PHU_TRO', active: true, defaultMaintenanceHours: 250 } as VehicleTypeMaster;
  const equipment = { id: '7', type: 'VEHICLE_CATEGORY', code: 'TRAILER', name: 'Rơ moóc', status: 'TAM_DUNG' as const, equipmentCount: 3, metadataJson: { assetGroup: 'THIET_BI_PHU_TRO' } };
  const rows = unifiedVehicleTypes([vehicle], [equipment]);
  expect(rows).toHaveLength(2); expect(new Set(rows.map(row => row.id)).size).toBe(2);
  expect(rows.map(row => row.assetGroup)).toEqual(['THIET_BI_PHU_TRO', 'THIET_BI_PHU_TRO']);
  expect(rows[0].vehicleType).toBe(vehicle); expect(rows[1].catalog).toBe(equipment);
  expect(rows[1].active).toBe(false); expect(rows[1].defaultMaintenanceHours).toBeUndefined();
  expect(rows[1].equipmentCount).toBe(3);
});
it('leaves unknown groups unset so no unconfirmed classification is invented', () => {
  const [row] = unifiedVehicleTypes([], [{ id: 'x', type: 'VEHICLE_CATEGORY', code: 'X', name: 'X', status: 'HOAT_DONG' }]);
  expect(row.assetGroup).toBeUndefined();
});
