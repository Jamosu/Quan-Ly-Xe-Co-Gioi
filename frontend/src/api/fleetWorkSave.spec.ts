import { afterEach, expect, it, vi } from 'vitest';
import { apiClient, apiService } from './client';
import { importUnitManager } from '../utils/fleetImportReferences';

afterEach(() => { vi.restoreAllMocks(); });

it('reads the current unit employee and vehicle-specific depot while preserving historical fields in the response source', async () => {
  const unit = { id: 10, managerName: 'Nhân sự hiện tại', managerPhone: null,
    responsibleEmployee: { id: 12, fullName: 'Nhân sự hiện tại', phone: null },
    mainDepot: { id: 1, name: 'Bãi chính đơn vị' },
    managerAssignments: [{ manager: { id: 20, fullName: 'Tài khoản cũ', phone: '0900999999' } }] };
  const source = { id: 7, code: 'XE-7', name: 'Xe', managerName: 'Người giao nhận cũ', managerPhone: '0900123456',
    homeDepot: { id: 2, name: 'Bãi ghi trước' }, currentLocationName: 'Bãi riêng vừa chọn', managementUnit: unit };
  vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: { data: source } });
  const current = await apiService.getVehicleProfile(7);
  expect(current).toMatchObject({ managerName: 'Nhân sự hiện tại', managerPhone: '', currentLocationName: 'Bãi riêng vừa chọn' });
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: { ...source, managementUnit: { ...unit, managerName: null, responsibleEmployee: null } } } });
  expect(await apiService.getVehicleProfile(7)).toMatchObject({ managerName: '', managerPhone: '' });
  expect(source.managerName).toBe('Người giao nhận cũ');
});

it('reads replacement and changed or cleared phone for two vehicles without substituting their depots', async () => {
  const profiles = [1, 2].map(id => ({
    id, code: `TEST-XE-${id}`, name: 'Xe kiểm thử',
    homeDepotId: id + 10, homeDepot: { id: id + 10, name: `Bãi xe ${id}` }, currentLocationName: `Bãi xe ${id}`,
    managerName: 'Tên giao nhận cũ', managerPhone: '0900000001',
  }));
  const get = vi.spyOn(apiClient, 'get');
  const current = { id: 2, empCode: 'TEST-NV-2', fullName: 'Người phụ trách mới', phone: '0987654321' as string | null };
  for (const phone of ['0987654321', '0912345678', null]) {
    current.phone = phone;
    const unit = { id: 10, responsibleEmployee: current, managerName: 'Tên cũ trên đơn vị', managerPhone: '0900000001',
      currentManager: { manager: { code: 'USER-OLD', fullName: 'Tài khoản cũ', phone: '0900999999' } } };
    expect(importUnitManager(unit as any)).toEqual({ code: 'TEST-NV-2', name: current.fullName, phone: phone || '' });
    for (const profile of profiles) {
      get.mockResolvedValueOnce({ data: { data: { ...profile, managementUnit: unit } } });
      expect(await apiService.getVehicleProfile(profile.id)).toMatchObject({
        managerName: current.fullName, managerPhone: phone || '', homeDepotId: profile.homeDepotId, currentLocationName: profile.currentLocationName,
      });
    }
  }
});

it.each(['vehicle', 'implement'])('preserves %s work on the API payload and returned profile, including a cleared value', async kind => {
  const post = vi.spyOn(apiClient, 'post');
  const patch = vi.spyOn(apiClient, 'patch');
  for (const work of ['Đào đất, vét mương', '']) {
    const catalogAttributes = { work, ownership: 'KLH' };
    const response = { data: { data: { id: 90001, code: 'TEST-WORK-001', name: 'Hồ sơ kiểm thử', catalogAttributes } } };
    post.mockResolvedValueOnce(response); patch.mockResolvedValueOnce(response);
    const payload = { catalogAttributes };
    const created = kind === 'vehicle' ? await apiService.createVehicle(payload) : await apiService.createImplement(payload);
    const updated = kind === 'vehicle' ? await apiService.updateVehicle(90001, payload) : await apiService.updateImplement(90001, payload);
    expect(post).toHaveBeenLastCalledWith(kind === 'vehicle' ? '/vehicles' : '/implements', payload);
    expect(patch).toHaveBeenLastCalledWith(kind === 'vehicle' ? '/vehicles/90001' : '/implements/90001', payload);
    expect(created.catalogAttributes).toEqual(catalogAttributes);
    expect(updated.catalogAttributes).toEqual(catalogAttributes);
  }
});
