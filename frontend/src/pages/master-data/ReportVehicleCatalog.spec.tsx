import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient, apiService } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { VehicleCatalogManagementPage } from './VehicleCatalogManagementPage';
import { chooseSelect } from '../../test/selectText';

vi.mock('../../api/client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  apiService: { getVehicleTypes: vi.fn(), getManufacturers: vi.fn().mockResolvedValue([]), getModels: vi.fn().mockResolvedValue([]), getVehicleFilterOptions: vi.fn().mockResolvedValue({}), updateVehicleType: vi.fn().mockResolvedValue({}) },
}));
const groups = [
  ['MAY_CONG_TRINH', 'Máy công trình'], ['MAY_NONG_NGHIEP', 'Máy nông nghiệp'], ['XE_VAN_TAI_CONG_VU', 'Vận tải & công vụ'],
  ['THIET_BI_PHU_TRO', 'Thiết bị gắn/kéo theo xe'], ['TAI_SAN_KHAC', 'Tài sản khác'],
].map(([code, name]) => ({ code, name, type: 'VEHICLE_GROUP', status: 'HOAT_DONG' }));
const rows = [
  { id: 6, code: 'MAY_DAO', name: 'Máy đào', assetGroup: 'MAY_CONG_TRINH', category: 'MAY_DAO' },
  { id: 12, code: 'MAY_CAY', name: 'Máy cày', assetGroup: 'MAY_NONG_NGHIEP', category: 'MAY_CAY' },
  { id: 1, code: 'XE_TAI', name: 'Xe tải', assetGroup: 'XE_VAN_TAI_CONG_VU', category: 'XE_TAI' },
  { id: 69, code: 'DAN_CAY', name: 'Dàn cày nông nghiệp', assetGroup: 'THIET_BI_PHU_TRO', implementCategory: 'DAN_CAY' },
  { id: 17, code: 'MAY_PHAT_DIEN', name: 'Máy phát điện', assetGroup: 'TAI_SAN_KHAC', category: 'MAY_PHAT_DIEN', assetCount: 69 },
  { id: 15, code: 'MAY_CUA', name: 'Máy cưa', assetGroup: 'TAI_SAN_KHAC', category: 'MAY_CUA' },
].map(row => ({ ...row, active: true, defaultMaintenanceHours: 250, description: 'Mô tả giữ trong chi tiết' }));
beforeEach(() => {
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens: [], actions: {} } });
  vi.mocked(apiService.getVehicleTypes).mockResolvedValue(rows as any);
  vi.mocked(apiClient.get).mockImplementation(async (_url, options: any) => ({ data: { data: options?.params?.type === 'VEHICLE_GROUP' ? groups : [] } }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const show = (group = '') => render(<MemoryRouter initialEntries={[`/danh-muc/loai-xe?tab=types${group ? `&group=${group}` : ''}`]}><VehicleCatalogManagementPage /></MemoryRouter>);

it('uses the verified LP+DP catalog and keeps general type names in five groups', async () => {
  show(); await screen.findByText('Máy phát điện', { exact: true });
  expect(apiService.getVehicleTypes).toHaveBeenCalledWith({ catalogSource: 'LP_DP_REPORT', active: true });
  expect(apiService.getVehicleTypes).toHaveBeenCalledTimes(1);
  expect(apiClient.get).not.toHaveBeenCalledWith('/catalogs', { params: { type: 'VEHICLE_CATEGORY' } });
  expect(screen.queryByText('MMTB Khác', { exact: true })).toBeNull();
  expect(screen.queryByText(/KM_TH_/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Đối chiếu Excel' })).toBeNull();
  expect(screen.queryByRole('columnheader', { name: 'Mô tả / Ghi chú' })).toBeNull();
  for (const view of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(screen.getByRole('tab', { name: view }));
    expect(screen.getAllByRole('columnheader').slice(-3).map(cell => cell.textContent)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
    expect(screen.getAllByTitle('Xem chi tiết chủng loại')).toHaveLength(rows.length);
    expect(screen.getAllByTitle('Sửa thông tin chủng loại')).toHaveLength(rows.length);
  }
});

it.each([
  ['THIET_BI_PHU_TRO', ['Dàn cày nông nghiệp']],
  ['TAI_SAN_KHAC', ['Máy phát điện', 'Máy cưa']],
])('loads %s directly and switches between independent and attached equipment', async (group, names) => {
  show(group as string); await screen.findByText(names[0], { exact: true });
  expect(screen.getAllByRole('row').slice(1).map(row => (names as string[]).find(name => within(row).queryByText(name, { exact: true })))).toEqual(names);
  fireEvent.click(screen.getByRole('button', { name: group === 'TAI_SAN_KHAC' ? /Thiết bị gắn\/kéo theo xe/ : /Tài sản khác/ }));
  await screen.findByText(group === 'TAI_SAN_KHAC' ? 'Dàn cày nông nghiệp' : 'Máy phát điện', { exact: true });
  expect(screen.getAllByRole('row').length - 1).toBe(group === 'TAI_SAN_KHAC' ? 1 : 2);
});

it('does not limit real type catalogs to 28 items', async () => {
  vi.mocked(apiService.getVehicleTypes).mockResolvedValue(Array.from({ length: 35 }, (_, i) => ({ ...rows[0], id: i + 100, code: `TEST_${i}`, name: `Loại kiểm thử ${i}` })) as any);
  show();
  await screen.findByText('Tất cả 35 chủng loại Xe/MMTB');
  expect(screen.queryByText(/Không tải đủ/)).toBeNull();
});

it.each(['failure', 'invalid'])('shows %s instead of substituting the old 28-item or unverified catalog', async mode => {
  if (mode === 'failure') vi.mocked(apiService.getVehicleTypes).mockRejectedValue(new Error('Unavailable'));
  else vi.mocked(apiService.getVehicleTypes).mockResolvedValue(null as any);
  show();
  await screen.findByText('Không tải đủ danh mục chủng loại. Dùng Làm mới trên header để thử lại.');
  expect(apiService.getVehicleTypes).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Máy phát điện', { exact: true })).toBeNull();
});

it('shows the complete linked count and sends the confirmed bulk move only after confirmation', async () => {
  vi.mocked(apiService.getVehicleTypes).mockResolvedValue([
    { ...rows[4], assetCount: 69, vehicleCount: 68, implementCount: 1 },
  ] as any);
  show('TAI_SAN_KHAC'); await screen.findByText('Máy phát điện', { exact: true });
  fireEvent.click(screen.getByRole('button', { name: 'Điều chuyển nhóm cho Máy phát điện' }));
  expect(screen.getByText('toàn bộ 69 hồ sơ Xe/MMTB')).toBeVisible();
  expect(screen.getByText(/kể cả hồ sơ đang thuộc nhóm khác/)).toBeVisible();
  expect(apiService.updateVehicleType).not.toHaveBeenCalled();
  const confirm = screen.getByRole('button', { name: 'Xác nhận điều chuyển' });
  expect(confirm).toBeDisabled();
  chooseSelect(screen.getByLabelText('Nhóm đích'), 'MAY_CONG_TRINH');
  fireEvent.click(confirm);
  await waitFor(() => expect(apiService.updateVehicleType).toHaveBeenCalledWith(17, {
    assetGroup: 'MAY_CONG_TRINH', linkedAssetMove: 'ALL_LINKED',
  }));
});

it('edits the existing generator type with its real ID and keeps a failed save open', async () => {
  vi.mocked(apiService.updateVehicleType).mockRejectedValueOnce(new Error('Unavailable'));
  show('TAI_SAN_KHAC'); await screen.findByText('Máy phát điện', { exact: true });
  fireEvent.click(screen.getAllByTitle('Sửa thông tin chủng loại')[0]);
  fireEvent.change(screen.getByPlaceholderText('Ghi chú về chủng loại Xe/MMTB...'), { target: { value: 'Phát điện phục vụ sản xuất' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cập nhật chủng loại' }));
  await waitFor(() => expect(apiService.updateVehicleType).toHaveBeenCalledWith(17, expect.objectContaining({ code: 'MAY_PHAT_DIEN', name: 'Máy phát điện', description: 'Phát điện phục vụ sản xuất' })));
  expect(await screen.findByRole('button', { name: 'Cập nhật chủng loại' })).toBeVisible();
  expect(screen.getByPlaceholderText('Ghi chú về chủng loại Xe/MMTB...')).toHaveValue('Phát điện phục vụ sản xuất');
});
