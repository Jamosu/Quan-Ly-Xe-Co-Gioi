import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OrganizationCatalogPage } from './OrganizationCatalogPage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
const admin = { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' };
const rows: Record<string, unknown[]> = {
  COMPLEX: [{ id: 'km', type: 'COMPLEX', code: 'KM', name: 'Khu liên hợp KM', status: 'HOAT_DONG', metadataJson: { companyId: 1 } }],
  ENTERPRISE: [{ id: 'xn', type: 'ENTERPRISE', code: 'XN', name: 'Xí nghiệp 1', parentCode: 'KM', status: 'HOAT_DONG' }],
  FARM: [{ id: 'nt', type: 'FARM', code: 'NT', name: 'Nông trường 1', parentCode: 'XN', status: 'HOAT_DONG', areaHa: 90, metadataJson: { cultivatedAreaHa: 0, plannedAreaHa: 100 } }],
  PLOT: [{ id: 'lo', type: 'PLOT', code: 'LO', name: 'Lô 1', parentCode: 'NT', status: 'HOAT_DONG' }],
  LAND_PARCEL: [{ id: 'thua', type: 'LAND_PARCEL', code: 'THUA', name: 'Thửa 1', parentCode: 'LO', status: 'HOAT_DONG' }],
  REGION: [{ id: 'region', type: 'REGION', code: 'KM_AD', name: 'Khu vực AD', parentCode: 'KM', status: 'HOAT_DONG', metadataJson: { vehicleRegionCode: 'AD', ownerId: 10 } }],
};
beforeEach(() => {
  useAppStore.setState({ currentUser: admin });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens: [], actions: {} } });
  vi.mocked(apiClient.get).mockImplementation(async (url, options) => ({ data: { data: url === '/catalogs/companies/list' ? [{ id: 1, code: 'CT', name: 'Công ty thật', address: 'Địa chỉ', field: 'Nông nghiệp' }] : url === '/driver-management/units' ? [{ id: 10, code: 'OWNER', name: 'Chủ quản KM', complexCode: 'KM', status: 'ACTIVE' }, { id: 20, code: 'OTHER', name: 'Chủ quản KLH khác', complexCode: 'OTHER', status: 'ACTIVE' }] : rows[(options?.params as { type?: string } | undefined)?.type || ''] || [] } }));
  vi.mocked(apiClient.post).mockResolvedValue({ data: {} }); vi.mocked(apiClient.put).mockResolvedValue({ data: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const open = (tab = 'FARM') => render(<MemoryRouter initialEntries={['/danh-muc/co-cau-cong-ty?tab=' + tab]}><OrganizationCatalogPage /></MemoryRouter>);

it('shows shared regions under their KLH and preserves mechanical metadata on edit', async () => {
  open('REGION'); await screen.findByText('Khu vực AD');
  expect(screen.getByRole('columnheader', { name: 'Mã khu vực trên xe' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Xem cấp dưới' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
  expect(screen.getByLabelText('Mã khu vực trên xe')).toHaveValue('AD');
  fireEvent.change(screen.getByLabelText('Tên *'), { target: { value: 'Khu vực AD cập nhật' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/region', expect.objectContaining({ type: 'REGION', parentCode: 'KM', metadataJson: { displayCode: 'KM_AD', vehicleRegionCode: 'AD', ownerId: 10, organizationParentId: 'km' } })));
});

it('creates regions under an existing KLH and defaults the vehicle region code', async () => {
  open('REGION'); fireEvent.click(await screen.findByRole('button', { name: 'Thêm khu vực' }));
  fireEvent.change(screen.getByLabelText('Mã *'), { target: { value: 'KM_BP' } });
  fireEvent.change(screen.getByLabelText('Tên *'), { target: { value: 'Khu vực BP' } });
  fireEvent.change(screen.getByLabelText('Cấp trên trực thuộc'), { target: { value: 'km' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/catalogs', expect.objectContaining({ type: 'REGION', parentCode: 'KM', metadataJson: { vehicleRegionCode: 'KM_BP', organizationParentId: 'km' } })));
});

it('reads the hierarchy from APIs and keeps both areas and historical area separate in full view', async () => {
  open(); await screen.findByText('Nông trường 1');
  expect(screen.queryByRole('columnheader', { name: 'DT quy hoạch (ha)' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  const table = screen.getByRole('table');
  expect(within(table).getByText('0')).toBeTruthy(); expect(within(table).getByText('100')).toBeTruthy(); expect(within(table).getByText('90')).toBeTruthy();
  expect(within(table).getAllByRole('columnheader').slice(-3).map(cell => cell.textContent)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
  fireEvent(window, new Event('thaco_refresh_current_page'));
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(14));
});

it('saves a parcel under its real plot with zero cultivated area and a separate cultivation status', async () => {
  open('LAND_PARCEL'); fireEvent.click(await screen.findByRole('button', { name: 'Thêm thửa' }));
  fireEvent.change(screen.getByLabelText('Mã *'), { target: { value: 'THUA2' } });
  fireEvent.change(screen.getByLabelText('Tên *'), { target: { value: 'Thửa 2' } });
  fireEvent.change(screen.getByLabelText('Cấp trên trực thuộc'), { target: { value: 'lo' } });
  fireEvent.change(screen.getByLabelText('Diện tích trồng chuối'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Diện tích quy hoạch'), { target: { value: '4.16' } });
  fireEvent.change(screen.getByLabelText('Trạng thái canh tác'), { target: { value: 'SXKD' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/catalogs', expect.objectContaining({ type: 'LAND_PARCEL', code: 'THUA2', parentCode: 'LO', plotStatus: 'SXKD', status: 'HOAT_DONG', metadataJson: { organizationParentId: 'lo', cultivatedAreaHa: 0, plannedAreaHa: 4.16 } })));
});

it('edits existing farm codes while retaining the old area and internal references', async () => {
  open(); await screen.findByText('Nông trường 1'); fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
  fireEvent.change(screen.getByLabelText('Mã *'), { target: { value: 'NT-01' } });
  fireEvent.change(screen.getByLabelText('Tên *'), { target: { value: 'Tên mới' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/nt', expect.objectContaining({ code: 'NT', name: 'Tên mới', areaHa: 90, metadataJson: { displayCode: 'NT-01', cultivatedAreaHa: 0, plannedAreaHa: 100, organizationParentId: 'xn' } })));
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('keeps failed saves open and never falls back to a local-only success', async () => {
  vi.mocked(apiClient.put).mockRejectedValue(new Error('Không lưu được'));
  open(); await screen.findByText('Nông trường 1'); fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await screen.findByRole('alert'); expect(screen.getByRole('button', { name: 'Lưu danh mục' })).toBeVisible();
});

it('redirects the old company tab to KLH and keeps company information inside KLH details', async () => {
  open('COMPANY'); await screen.findByText('Khu liên hợp KM');
  expect(screen.queryByRole('button', { name: /^Công ty\d/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
  expect(screen.getByLabelText('Công ty vận hành')).toHaveValue('Công ty thật');
  expect(screen.getByText('Giấy phép: Chưa cập nhật')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/km', expect.objectContaining({ code: 'KM', metadataJson: { displayCode: 'KM', companyId: 1 } })));
});

it.each([['ENTERPRISE', 'Xí nghiệp 1'], ['FARM', 'Nông trường 1'], ['PLOT', 'Lô 1']])('keeps only the detail eye on %s', async (tab, name) => {
  open(tab);
  await screen.findByText(name);
  expect(screen.getByRole('button', { name: 'Xem chi tiết' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Xem cấp dưới' })).toBeNull();
});

it('opens the immediate children of a selected KLH and filters by actual parent identity', async () => {
  open('COMPLEX'); await screen.findByText('Khu liên hợp KM');
  fireEvent.click(screen.getByRole('button', { name: 'Xem cấp dưới' }));
  await screen.findByText('Xí nghiệp 1');
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.getByLabelText('Lọc cấp trên')).toHaveValue('KM · Khu liên hợp KM');
  expect(screen.getByText(/Đang xem cấp dưới của:/)).toHaveTextContent('Khu liên hợp KM');
});

it('removes the owner banner and mechanical shortcut while retaining compact filters and actions', async () => {
  open(); await screen.findByText('Nông trường 1');
  expect(screen.queryByText(/THACO AGRI · Chủ sở hữu/)).toBeNull();
  expect(screen.queryByRole('link', { name: 'Cơ cấu tổ chức cơ giới' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.getByLabelText('Lọc trạng thái cơ cấu')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Nhập Excel' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Tải file mẫu' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Tìm cơ cấu công ty'), { target: { value: 'không tồn tại' } });
  expect(screen.queryByText('Nông trường 1')).toBeNull();
  fireEvent.change(screen.getByLabelText('Tìm cơ cấu công ty'), { target: { value: 'NT' } });
  expect(screen.getByText('Nông trường 1')).toBeTruthy();
});

it('keeps enterprises separate from mechanical owner records and APIs', async () => {
  open('ENTERPRISE'); await screen.findByText('Xí nghiệp 1'); fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
  expect(screen.queryByLabelText('Phạm vi chủ quản cơ giới liên kết')).toBeNull();
  expect(apiClient.get).not.toHaveBeenCalledWith('/driver-management/units', expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/xn', expect.objectContaining({ type: 'ENTERPRISE', parentCode: 'KM', metadataJson: { displayCode: 'XN', organizationParentId: 'km' } })));
});

it('fails visibly on load errors and hides writes for users without catalog administration', async () => {
  useAppStore.setState({ currentUser: { ...admin, role: 'FARM_MANAGER' } });
  const view = open(); await screen.findByText('Nông trường 1');
  expect(screen.queryByRole('button', { name: /Thêm nông trường/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Chỉnh sửa' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Xóa' })).toBeDisabled();
  view.unmount(); vi.mocked(apiClient.get).mockRejectedValue(new Error('Mất kết nối')); open();
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được cơ cấu công ty');
  expect(screen.queryByRole('table')).toBeNull();
});

it('enables delegated land entry only when the assigned permission group is loaded', async () => {
  useAppStore.setState({ currentUser: { ...admin, id: 2, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 8 } });
  open();
  await screen.findByText('Nông trường 1');
  expect(screen.queryByRole('button', { name: /Thêm nông trường/ })).toBeNull();
  const access = { groupId: 8, isActive: true, groupCode: 'A04', screens: [], actions: {},
    permissions: { ownLandCatalogs: ['view', 'create', 'edit'], menuCatalogCompany: ['view'] } };
  act(() => usePermissions.setState({ userId: '2', access: { ...access, groupId: 9 } }));
  expect(screen.queryByRole('button', { name: /Thêm nông trường/ })).toBeNull();
  act(() => usePermissions.setState({ userId: '2', access }));
  const add = screen.getByRole('button', { name: /Thêm nông trường/ });
  fireEvent.click(add);
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Lưu danh mục' })).toBeEnabled();
});

