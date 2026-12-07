import { afterEach, expect, it, vi } from 'vitest';
import { apiClient, apiService } from './client';

afterEach(() => { vi.restoreAllMocks(); });

it.each([null, 0, 17])('preserves the stored quota %s when reloading instead of restoring a legacy rate', async quota => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { id: 1, code: 'CHT-MĐA-001', name: 'Máy đào KOBELCO bánh xích gàu 1.2m3', fuelQuotaRate: quota, fuelRateStandard: 25 } });
  expect((await apiService.getVehicleProfile(1)).fuelQuotaRate).toBe(quota);
});

it('keeps the inherited value separate so saving a profile cannot turn it into an override', async () => {
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { id: 1, code: 'CHT-MĐA-001', name: 'Máy đào', fuelQuotaRate: null, fuelQuotaUnit: 'L_PER_KM', effectiveFuelQuotaRate: 17, effectiveFuelQuotaUnit: 'L_PER_HOUR', fuelQuotaSource: 'EXCEL' } });
  expect(await apiService.getVehicleProfile(1)).toMatchObject({ fuelQuotaRate: null, effectiveFuelQuotaRate: 17, effectiveFuelQuotaUnit: 'L_PER_HOUR', fuelQuotaSource: 'EXCEL' });
});
