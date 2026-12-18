import { beforeEach, expect, it, vi } from 'vitest';
import { apiService } from '../api/client';
import { parseOperationalImport } from './operationalExcelTemplates';
import { importVehicleProfiles } from './fleetAssetImport';

vi.mock('../api/client', () => ({ apiService: { getVehicleTypes: vi.fn(), createVehicle: vi.fn().mockResolvedValue({}) } }));
vi.mock('../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn().mockResolvedValue([{ id: 1, code: 'DV1', name: 'Đội 1', complexCode: 'SNOUL' }]) } }));
vi.mock('./operationalExcelTemplates', () => ({ parseOperationalImport: vi.fn(), toIsoDate: vi.fn() }));
const row = { code: 'XE-01', name: 'Xe 1', assetGroup: 'MAY_CONG_TRINH', category: 'MDA', complexCode: 'SNOUL', assignedUnitCode: 'DV1', status: 'HOAT_DONG', gpsImei: 'source-device', managementUnitId: 1, totalMachineHours: '0' };
const types = [{ id: 1, code: 'MDA', category: 'XE_XUC', assetGroup: 'MAY_CONG_TRINH', active: true, isAssignable: true }, { id: 2, code: 'MPD', category: 'MAY_PHAT_DIEN', assetGroup: 'THIET_BI_PHU_TRO', active: true, isAssignable: false }];
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiService.getVehicleTypes).mockResolvedValue(types as any);
  vi.mocked(apiService.createVehicle).mockResolvedValue({} as any);
  vi.mocked(parseOperationalImport).mockResolvedValue([row]);
});

it('imports both vehicle scopes using canonical types while keeping allocation and GPS for their existing workflows', async () => {
  vi.mocked(parseOperationalImport).mockResolvedValue([row, { ...row, code: 'MP-02', category: 'MPD', assetGroup: 'THIET_BI_PHU_TRO' }]);
  expect(await importVehicleProfiles(new File([], 'assets.xlsx'))).toContain('Đã nhập 2 hồ sơ chưa phân bổ');
  const payload = vi.mocked(apiService.createVehicle).mock.calls[0][0];
  expect(payload).toMatchObject({ unit: 'SNOUL', vehicleTypeId: 1, status: 'CHO_PHAN_CONG', totalMachineHours: 0 });
  expect(payload).not.toHaveProperty('assignedUnitCode');
  expect(payload).not.toHaveProperty('managementUnitId');
  expect(payload).not.toHaveProperty('gpsImei');
});

it('rejects an invalid type or an independent machine in a legacy fleet-only import before saving it', async () => {
  vi.mocked(parseOperationalImport).mockResolvedValue([{ ...row, category: 'MPD', assetGroup: 'THIET_BI_PHU_TRO' }]);
  await expect(importVehicleProfiles(new File([], 'assets.xlsx'), true)).rejects.toThrow('mã chủng loại duy nhất');
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});

it('reports already saved rows if a later API request fails', async () => {
  vi.mocked(parseOperationalImport).mockResolvedValue([row, { ...row, code: 'XE-02' }]);
  vi.mocked(apiService.createVehicle).mockResolvedValueOnce({} as any).mockRejectedValueOnce(new Error('Mã bị trùng'));
  await expect(importVehicleProfiles(new File([], 'assets.xlsx'))).rejects.toThrow('Đã nhập 1 hồ sơ. Mã bị trùng');
});
