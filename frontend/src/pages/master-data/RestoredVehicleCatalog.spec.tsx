import { chooseSelect, openSelect, selectedValue } from '../../test/selectText';
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { VehicleTypesPage } from './VehicleTypesPage';
import { useAppStore } from '../../store/useAppStore';
import { apiClient, apiService } from '../../api/client';
import { usePermissions } from '../../store/usePermissions';

vi.mock('../../api/client', () => ({ apiClient: {
  get: vi.fn().mockImplementation(async (_url, options: any) => ({ data: { data: options?.params?.type === 'VEHICLE_GROUP' ? [{ code: 'MAY_CONG_TRINH', name: 'Máy công trình & ĐTXD' }, { code: 'MAY_NONG_NGHIEP', name: 'Máy nông nghiệp & làm đất' }, { code: 'XE_VAN_TAI_CONG_VU', name: 'Phương tiện vận tải & chuyên dùng' }, { code: 'THIET_BI_PHU_TRO', name: 'Thiết bị gắn/kéo theo xe' }, { code: 'TAI_SAN_KHAC', name: 'Tài sản khác' }].map(g => ({ ...g, status: 'HOAT_DONG' })) : options?.params?.type === 'VEHICLE_CATEGORY' ? [{ id: 'CAY', code: 'DAN_CAY', name: 'Dàn cày nông nghiệp', type: 'VEHICLE_CATEGORY', status: 'HOAT_DONG', equipmentCount: 12, metadataJson: { assetGroup: 'THIET_BI_PHU_TRO' } }] : [] } })),
  post: vi.fn().mockResolvedValue({}), put: vi.fn().mockResolvedValue({}), delete: vi.fn(),
}, apiService: {
  getVehicleTypes: vi.fn().mockResolvedValue(["Máy đào", "Máy ủi", "Xe ban", "Xe lu", "Xe xúc lật", "Xe ben", "Xe tải", "Xe bồn", "Xe cẩu", "Đầu kéo", "Máy cày", "Máy bánh xích phục vụ nông nghiệp", "Xe phun thuốc", "Xe vận chuyển phục vụ chăn nuôi bò", "Xe nâng", "Xe KIA K200SD", "Xe tải Libero", "Xe cấp cứu", "Xe chở rác", "Xe đông lạnh", "Xe công vụ", "Máy kéo chuối", "MMTB Khác", "Thiết bị cơ giới thi công", "Thiết bị cơ giới làm đất", "Thiết bị phục vụ chăn nuôi bò", "Thiết bị phục vụ sản xuất chuối", "Rơ mooc, Sơ mi rơ mooc"].map((name, index) => ({
    id: 101 + index, code: `KM_TH_${String(index + 1).padStart(2, '0')}`, name,
    assetGroup: index < 5 ? 'MAY_CONG_TRINH' : [10, 11, 21].includes(index) ? 'MAY_NONG_NGHIEP' : index >= 22 ? 'THIET_BI_PHU_TRO' : 'XE_VAN_TAI_CONG_VU',
    category: 'MAY_DAO', active: true, manufacturers: [], models: [], defaultMaintenanceHours: 250, vehicleCount: 0,
  }))),
  getManufacturers: vi.fn().mockResolvedValue([]), getModels: vi.fn().mockResolvedValue([]),
  getVehicleFilterOptions: vi.fn().mockResolvedValue({}), getVehiclesPage: vi.fn(),
  createVehicleType: vi.fn().mockResolvedValue({}), updateManufacturer: vi.fn().mockResolvedValue({}), updateVehicleType: vi.fn().mockResolvedValue({}),
} }));
afterEach(() => { cleanup(); vi.clearAllMocks(); usePermissions.setState({ userId: '', access: null }); window.history.replaceState({}, '', '/'); });
const operator = { id: 133, code: 'QLTH-DEMO', role: 'SUPER_ADMIN', username: 'quanly.toanhe', fullName: 'Điều hành' };

it('loads only types and groups for a TCG viewer on open and refresh', async () => {
  window.history.replaceState({}, '', '/danh-muc/loai-xe');
  useAppStore.setState({ currentUser: { ...operator, id: 4, role: 'FARM_MANAGER', permissionGroupId: 4 } as any, selectedKLH: 'ALL' });
  usePermissions.setState({ userId: '4', access: { groupId: 4, groupCode: 'A04', isActive: true, permissions: { catalogs: ['view'], menuCatalogVehicles: ['view'] }, screens: [], actions: {} } });
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe']}><VehicleTypesPage reportCatalog /></MemoryRouter>);
  await screen.findByRole('row', { name: /Máy đào/ });
  fireEvent(window, new Event('thaco_refresh_current_page'));
  await screen.findByRole('row', { name: /Máy đào/ });
  expect(apiService.getVehicleTypes).toHaveBeenCalledTimes(2);
  expect(apiService.getVehicleTypes).toHaveBeenCalledWith({ catalogSource: 'LP_DP_REPORT', active: true });
  expect(apiClient.get).toHaveBeenCalledTimes(2);
  for (const args of vi.mocked(apiClient.get).mock.calls) expect(args).toEqual(['/catalogs', { params: { type: 'VEHICLE_GROUP' } }]);
  expect(apiService.getManufacturers).not.toHaveBeenCalled();
  expect(apiService.getModels).not.toHaveBeenCalled();
  expect(apiService.getVehicleFilterOptions).not.toHaveBeenCalled();
  expect(screen.queryByTitle('Sửa thông tin chủng loại')).toBeNull();
});

it('allows a delegated catalog editor to save selected work capabilities while keeping delete restricted', async () => {
  window.history.replaceState({}, '', '/danh-muc/loai-xe');
  useAppStore.setState({ currentUser: { ...operator, id: 3, role: 'FARM_MANAGER', permissionGroupId: 3 } as any, selectedKLH: 'ALL' });
  usePermissions.setState({ userId: '3', access: { groupId: 3, isActive: true, permissions: { catalogs: ['view', 'edit'] }, screens: [{ key: 'catalogs', group: 'Danh mục', name: 'Danh mục', paths: ['^/danh-muc'], actions: ['view', 'edit'] }], actions: {} } });
  vi.mocked(apiService.getVehicleTypes).mockResolvedValueOnce([{ id: 1, code: 'MDA', name: 'Máy đào kiểm thử', category: 'MAY_DAO', assetGroup: 'MAY_CONG_TRINH', active: true, defaultMaintenanceHours: 250, allowedWorkItems: [{ id: 'JOB1', code: 'CV01', name: 'Đào đất', status: 'HOAT_DONG' }] }] as any);
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe']}><VehicleTypesPage /></MemoryRouter>);
  const row = await screen.findByRole('row', { name: /Máy đào kiểm thử/ });
  expect(screen.queryByRole('button', { name: /^Thêm chủng loại$/ })).toBeNull();
  expect(within(row).getByTitle('Sửa thông tin chủng loại')).toBeEnabled();
  fireEvent.click(within(row).getByTitle('Sửa thông tin chủng loại'));
  expect(screen.getByText('Công việc được phép theo công năng')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cập nhật chủng loại' }));
  await waitFor(() => expect(apiService.updateVehicleType).toHaveBeenCalledWith(1, expect.objectContaining({ allowedWorkIds: ['JOB1'] })));
});



it('opens the legacy Excel link as read-only comparison inside the one operational catalog', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?source=summary']}><VehicleTypesPage /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', { name: 'Đối chiếu Excel · 01. TH' });
  expect(await within(dialog).findByText('Máy đào')).toBeTruthy();
  expect(apiService.getVehicleTypes).toHaveBeenCalledWith({ catalogSource: 'KOUN_MOM_01_TH' });
  expect(screen.queryByRole('button', { name: 'Loại đang dùng trên hồ sơ' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Tham chiếu tổng hợp Excel' })).toBeNull();
  expect(within(dialog).queryByRole('button', { name: /Thêm|Lưu|Nhập danh mục/ })).toBeNull();
  expect(apiService.getVehiclesPage).not.toHaveBeenCalled();
}, 15000);

it.each(['MAY_CONG_TRINH', 'MAY_NONG_NGHIEP', 'XE_VAN_TAI_CONG_VU', 'THIET_BI_PHU_TRO'])('uses the same add button and form for group %s and saves its group', async (group) => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={[`/danh-muc/loai-xe?group=${group}`]}><VehicleTypesPage /></MemoryRouter>);
  await screen.findByText(group === 'MAY_CONG_TRINH' ? 'Máy đào' : group === 'MAY_NONG_NGHIEP' ? 'Máy cày' : group === 'XE_VAN_TAI_CONG_VU' ? 'Xe nâng' : 'MMTB Khác');
  expect(screen.getAllByRole('button', { name: /^Thêm chủng loại/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Thêm chủng loại' }));
  expect(screen.getByText('Thêm mới chủng loại Xe/MMTB')).toBeTruthy();
  expect(selectedValue(screen.getByLabelText('Nhóm Xe/MMTB *'))).toBe(group);
  expect(screen.getAllByRole('button', { name: 'Hủy' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Đóng' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Mã chủng loại *'), { target: { value: 'LOAI_MOI' } });
  fireEvent.change(screen.getByLabelText('Tên chủng loại *'), { target: { value: 'Chủng loại mới' } });
  chooseSelect(screen.getByLabelText('Phân loại nghiệp vụ'), openSelect(screen.getByLabelText('Phân loại nghiệp vụ')).getAllByRole('option')[1].dataset.value!);
  fireEvent.click(screen.getByRole('button', { name: 'Lưu chủng loại' }));
  await waitFor(() => expect(apiService.createVehicleType).toHaveBeenCalledWith(expect.objectContaining({ code: 'LOAI_MOI', name: 'Chủng loại mới', assetGroup: group, category: 'MAY_DAO' })));
  await waitFor(() => expect(screen.queryByText('Thêm mới chủng loại Xe/MMTB')).toBeNull());
});

it('shows the actual implement classifiers at the implement catalog link', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?tab=implements']}><VehicleTypesPage /></MemoryRouter>);
  expect(await screen.findByText('Dàn cày nông nghiệp')).toBeTruthy();
  expect(screen.getByText('MMTB Khác')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Loại xe/máy' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Loại thiết bị/nông cụ' })).toBeNull();
  expect(screen.getByRole('columnheader', { name: 'Nhóm Xe/MMTB' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Làm mới' })).toBeNull();
});

it('edits a catalog-backed type from the unified group list without changing its ID or losing metadata', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?tab=types&group=THIET_BI_PHU_TRO']}><VehicleTypesPage /></MemoryRouter>);
  const name = await screen.findByText('Dàn cày nông nghiệp');
  const row = name.closest('tr')!;
  fireEvent.click(row.querySelector('button[title="Chỉnh sửa"]')!);
  expect(await screen.findByLabelText('Tên *')).toHaveValue('Dàn cày nông nghiệp');
  expect(selectedValue(screen.getByLabelText('Nhóm tài sản'))).toBe('THIET_BI_PHU_TRO');
  fireEvent.change(screen.getByLabelText('Tên *'), { target: { value: 'Dàn cày cập nhật' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/CAY', expect.objectContaining({ id: 'CAY', type: 'VEHICLE_CATEGORY', name: 'Dàn cày cập nhật', metadataJson: { assetGroup: 'THIET_BI_PHU_TRO' } })));
});

it('creates an attached-function type through the same master catalog and chosen group', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  vi.mocked(apiService.getVehicleTypes).mockResolvedValueOnce([{ id: 600, code: 'DAN_CAY', name: 'Dàn cày nông nghiệp', active: true, assetGroup: 'THIET_BI_PHU_TRO', implementCategory: 'DAN_CAY', vehicleCount: 0, implementCount: 12, assetCount: 12 }] as any);
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?group=THIET_BI_PHU_TRO']}><VehicleTypesPage /></MemoryRouter>);
  await screen.findByText('Dàn cày nông nghiệp');
  fireEvent.click(await screen.findByRole('button', { name: 'Thêm chủng loại' }));
  fireEvent.change(screen.getByLabelText('Mã chủng loại *'), { target: { value: 'NEW_TOOL' } });
  fireEvent.change(screen.getByLabelText('Tên chủng loại *'), { target: { value: 'Công năng mới' } });
  chooseSelect(screen.getByLabelText('Phân loại nghiệp vụ'), '600');
  expect(screen.getByLabelText('Chu kỳ bảo dưỡng chuẩn')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu chủng loại' }));
  await waitFor(() => expect(apiService.createVehicleType).toHaveBeenCalledWith(expect.objectContaining({ code: 'NEW_TOOL', name: 'Công năng mới', implementCategory: 'DAN_CAY', assetGroup: 'THIET_BI_PHU_TRO' })));
  expect(apiClient.post).not.toHaveBeenCalledWith('/catalogs', expect.anything());
});

it('keeps view mode read-only and editing a vehicle type on its existing ID', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  render(<MemoryRouter><VehicleTypesPage /></MemoryRouter>);
  await screen.findByText('Máy đào');
  fireEvent.click(screen.getAllByTitle('Xem chi tiết chủng loại')[0]);
  expect(screen.queryByRole('button', { name: 'Cập nhật chủng loại' })).toBeNull();
  expect(screen.getByLabelText('Mã chủng loại *').closest('fieldset')?.disabled).toBe(true);
  expect(screen.queryByText(/Thuộc tính kỹ thuật & Cơ chế quản lý thực tế/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
  fireEvent.click(screen.getAllByTitle('Sửa thông tin chủng loại')[0]);
  fireEvent.change(screen.getByLabelText('Tên chủng loại *'), { target: { value: 'Máy đào cập nhật' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cập nhật chủng loại' }));
  await waitFor(() => expect(apiService.updateVehicleType).toHaveBeenCalledWith(101, expect.objectContaining({ code: 'KM_TH_01', name: 'Máy đào cập nhật' })));
});

it('does not expose catalog creation to a role without catalog write access', async () => {
  useAppStore.setState({ currentUser: { ...operator, role: 'FARM_MANAGER' }, selectedKLH: 'ALL' });
  render(<MemoryRouter><VehicleTypesPage /></MemoryRouter>);
  await screen.findByText('Máy đào');
  expect(screen.queryByRole('button', { name: 'Thêm chủng loại' })).toBeNull();
});

it('filters only the Excel summary headings across the four existing groups', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe']}><VehicleTypesPage /></MemoryRouter>);
  await screen.findByText('Máy đào');
  fireEvent.click(screen.getByRole('button', { name: 'Máy nông nghiệp & làm đất' }));
  for (const name of ['Máy cày', 'Máy bánh xích phục vụ nông nghiệp', 'Máy kéo chuối']) expect(screen.getByText(name)).toBeTruthy();
  expect(screen.queryByText('Máy đào')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Phương tiện vận tải & chuyên dùng' }));
  for (const name of ['Xe công vụ', 'Xe phun thuốc', 'Xe KIA K200SD', 'Xe cấp cứu']) expect(screen.getByText(name)).toBeTruthy();
  expect(screen.queryByText('Xe chở người')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Thiết bị gắn/kéo theo xe' }));
  expect(screen.getByText('MMTB Khác')).toBeTruthy();
  expect(screen.getByText('Thiết bị cơ giới thi công')).toBeTruthy();
  expect(screen.queryByText('Thiết bị & nông cụ')).toBeNull();
});

it('confirms a group move for the reference type alone', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  vi.mocked(apiService.getVehicleTypes).mockResolvedValue([{
    id: 109, code: 'KM_TH_09', name: 'Xe cẩu', assetGroup: 'XE_VAN_TAI_CONG_VU',
    active: true, defaultMaintenanceHours: 250, vehicleCount: 3, childCount: 0,
    manufacturers: [], models: [], origins: [], assignedUnits: [], powerRatings: [],
  }]);
  render(<MemoryRouter><VehicleTypesPage /></MemoryRouter>);
  await screen.findByText('Xe cẩu');
  fireEvent.click(screen.getByRole('button', { name: 'Điều chuyển nhóm cho Xe cẩu' }));
  expect(screen.getByText(/Sẽ cập nhật nhóm cho/)).toBeTruthy();
  expect(screen.getByText('Sẽ cập nhật nhóm cho chủng loại tham chiếu.')).toBeTruthy();
  const target = screen.getByLabelText('Nhóm đích');
  chooseSelect(target, 'THIET_BI_PHU_TRO');
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận điều chuyển' }));
  await waitFor(() => expect(apiService.updateVehicleType).toHaveBeenCalledWith(109, { assetGroup: 'THIET_BI_PHU_TRO' }));
});

it('edits a restored supplier without creating a new ID and leaves failed saves visible', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  vi.mocked(apiClient.get).mockImplementation(async (_url, options: any) => ({ data: { data: options?.params?.type === 'SUPPLIER' ? [{ id: 'supplier-old', code: 'SUPPLIER_OLD', type: 'SUPPLIER', name: 'Nhà cung cấp cũ', description: 'Thông tin gốc', status: 'TAM_DUNG' }] : [] } }));
  vi.mocked(apiClient.put).mockRejectedValueOnce(new Error('Save failed'));
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?tab=suppliers']}><VehicleTypesPage /></MemoryRouter>);
  expect(await screen.findByText('Nhà cung cấp cũ')).toBeTruthy();
  expect(screen.getByTitle('Xóa lựa chọn')).toBeDisabled();
  fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  fireEvent.change(screen.getByLabelText('Mã *'), { target: { value: 'NCC01' } });
  fireEvent.change(screen.getByDisplayValue('Nhà cung cấp cũ'), { target: { value: 'Nhà cung cấp đã sửa' } });
  chooseSelect(screen.getByLabelText('Trạng thái'), 'HOAT_DONG');
  fireEvent.click(screen.getByRole('button', { name: 'Cập nhật mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/supplier-old', expect.objectContaining({ metadataJson: { displayCode: 'NCC01' }, id: 'supplier-old', code: 'SUPPLIER_OLD', name: 'Nhà cung cấp đã sửa', status: 'HOAT_DONG', description: 'Thông tin gốc' })));
  expect(await screen.findByRole('button', { name: 'Cập nhật mục' })).toBeTruthy();
  await waitFor(() => expect(screen.getAllByText('Không lưu được danh mục.').length).toBeGreaterThan(0));
  expect(screen.getByText('Nhà cung cấp cũ')).toBeTruthy();
});

it('manages rental contractors independently from suppliers in the vehicle catalog', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  const contractors = [{ id: 'renter', code: 'NT-001', type: 'RENTAL_CONTRACTOR', name: 'Đơn vị thuê A', status: 'HOAT_DONG' }];
  vi.mocked(apiClient.get).mockImplementation(async (_url, options: any) => ({ data: { data: options?.params?.type === 'RENTAL_CONTRACTOR' ? contractors : [] } }));
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?tab=rentalContractors']}><VehicleTypesPage /></MemoryRouter>);
  expect(await screen.findByText('Đơn vị thuê A')).toBeVisible();
  const cards = within(screen.getByLabelText('Danh mục thông tin Xe/MMTB'));
  expect(cards.getAllByRole('button')).toHaveLength(6);
  expect(cards.getByRole('button', { name: /Nhà thầu \/ Đơn vị cho thuê 1/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('tab', { name: 'Nhà thầu / Đơn vị cho thuê' })).toBeNull();
  expect(screen.getAllByRole('columnheader').slice(-3).map(cell => cell.textContent?.toLocaleLowerCase('vi'))).toEqual(['trạng thái', 'user', 'tác vụ']);
  fireEvent.click(screen.getByRole('button', { name: 'Thêm danh mục' }));
  expect(screen.getByLabelText('Mã *')).toBeDisabled();
  expect(screen.getByLabelText('Mã *')).toHaveAttribute('placeholder', 'Tự cấp khi lưu (NT-001, NT-002...)');
  fireEvent.change(screen.getByLabelText('Tên *'), { target: { value: 'Đơn vị thuê B' } });
  vi.mocked(apiClient.post).mockImplementationOnce(async () => { contractors.push({ id: 'renter-b', code: 'NT-002', type: 'RENTAL_CONTRACTOR', name: 'Đơn vị thuê B', status: 'HOAT_DONG' }); return {}; });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/catalogs', expect.objectContaining({ type: 'RENTAL_CONTRACTOR', code: '', name: 'Đơn vị thuê B' })));
  await waitFor(() => expect(cards.getByRole('button', { name: /Nhà thầu \/ Đơn vị cho thuê 2/ })).toHaveAttribute('aria-pressed', 'true'));
});

it('opens rental contractors from the six-card catalog row without mixing purchase suppliers', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  vi.mocked(apiClient.get).mockImplementation(async (_url, options: any) => ({ data: { data: options?.params?.type === 'RENTAL_CONTRACTOR'
    ? [{ id: 'r', code: 'NT-001', type: 'RENTAL_CONTRACTOR', name: 'Nhà thầu thật từ API', status: 'HOAT_DONG' }]
    : options?.params?.type === 'SUPPLIER' ? [{ id: 's', code: 'S01', type: 'SUPPLIER', name: 'Bên bán', status: 'HOAT_DONG' }] : [] } }));
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?tab=suppliers']}><VehicleTypesPage /></MemoryRouter>);
  await screen.findByText('Bên bán');
  const cards = within(screen.getByLabelText('Danh mục thông tin Xe/MMTB'));
  fireEvent.click(cards.getByRole('button', { name: /Nhà thầu \/ Đơn vị cho thuê 1/ }));
  expect(await screen.findByRole('cell', { name: 'Nhà thầu thật từ API' })).toBeVisible();
  expect(screen.queryByRole('cell', { name: 'Bên bán' })).toBeNull();
  expect(cards.getByRole('button', { name: /Nhà thầu \/ Đơn vị cho thuê 1/ })).toHaveAttribute('aria-pressed', 'true');
});

it('loads manufacturer origins from the API and keeps a missing origin blank', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL' });
  vi.mocked(apiClient.get).mockImplementation(async (_url, options: any) => ({ data: { data: options?.params?.type === 'VEHICLE_ORIGIN' ? [{ id: 'TR', code: 'ORIGIN_TR', name: 'THỔ NHĨ KỲ', type: 'VEHICLE_ORIGIN', status: 'HOAT_DONG' }] : [] } }) as any);
  vi.mocked(apiService.getManufacturers).mockResolvedValue([{ id: 777, name: 'Hãng chưa khai báo', active: true, vehicleCount: 0, modelCount: 0 }]);
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?tab=manufacturers']}><VehicleTypesPage /></MemoryRouter>);
  fireEvent.click(await screen.findByTitle('Sửa hãng'));
  const dialog = screen.getByRole('dialog', { name: 'Chỉnh sửa Hãng sản xuất' });
  const select = within(dialog).getAllByRole('combobox')[0];
  await waitFor(() => expect(openSelect(select).getByRole('option', { name: 'THỔ NHĨ KỲ' })).toBeTruthy());
  expect(selectedValue(select)).toBe('');
  expect(openSelect(select).queryByRole('option', { name: /BELARUS|CANADA|VIỆT NAM/ })).toBeNull();
  chooseSelect(select, 'THỔ NHĨ KỲ');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cập nhật hãng' }));
  await waitFor(() => expect(apiService.updateManufacturer).toHaveBeenCalledWith(777, expect.objectContaining({ countryName: 'THỔ NHĨ KỲ', countryCode: '' })));
});
