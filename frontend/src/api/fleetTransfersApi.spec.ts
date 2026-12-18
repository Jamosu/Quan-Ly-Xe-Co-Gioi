import { expect, it, vi } from 'vitest';
import { apiClient, apiService } from './client';
import { fleetTransfersApi } from './fleetTransfersApi';

vi.mock('./client', () => ({ apiClient: { get: vi.fn() }, apiService: { getAllImplements: vi.fn() } }));

it('includes every asset source and page, using the same catalog grouping as the fleet list', async () => {
  vi.mocked(apiClient.get).mockImplementation(async (url, config) => ({ data: { data: url === '/catalogs' ? [{ code: 'DAN_CAY', name: 'Dàn cày theo danh mục', metadataJson: { assetGroup: 'MAY_NONG_NGHIEP' } }] : {
    items: (config?.params as Record<string, unknown>)?.page === 2 ? [{ id: 2, code: 'MAY-02', name: 'Máy phát', status: 'HOAT_DONG', dailyWorkUntil: new Date(Date.now() + 3600000).toISOString(), vehicleType: { code: 'MAY_PHAT', name: 'Máy phát điện', assetGroup: 'THIET_BI_PHU_TRO', isAssignable: false } }] : [{ id: 1, code: 'XE-01', status: 'HOAT_DONG', assetGroup: 'MAY_NONG_NGHIEP', vehicleType: { code: 'MAY_DAO', name: 'Máy đào', assetGroup: 'MAY_CONG_TRINH' } }], pagination: { totalPages: 2 },
  } } }) as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValue({ items: [{ id: 1, code: 'NC-01', category: 'DAN_CAY', sourceGroup: 'THIET_BI_PHU_TRO' }, { id: 2, code: 'NC-02', category: 'UNKNOWN', sourceGroup: 'Máy nguồn' }] } as any);
  const rows = await fleetTransfersApi.assets('KOUN_MOM');
  expect(rows.map((row) => [row.key, row.group])).toEqual([['VEHICLE:1', 'MAY_NONG_NGHIEP'], ['VEHICLE:2', 'THIET_BI_PHU_TRO'], ['IMPLEMENT:1', 'MAY_NONG_NGHIEP'], ['IMPLEMENT:2', '']]);
  expect(rows[2].typeName).toBe('Dàn cày theo danh mục');
  expect(rows.slice(0, 2).map(row => row.status)).toEqual(['CHO_PHAN_CONG', 'HOAT_DONG']);
  expect(apiClient.get).toHaveBeenCalledWith('/vehicles/assignments', { params: { complexCode: 'KOUN_MOM', page: 2, limit: 10000 } });
  expect(apiService.getAllImplements).toHaveBeenCalledWith({ unit: 'KOUN_MOM' });
});
