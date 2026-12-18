import { usePermissions } from '../../store/usePermissions';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FleetCatalogsPage } from './FleetCatalogsPage';
import { OrganizationCatalogPage } from './OrganizationCatalogPage';
import { Sidebar } from '../../layouts/Sidebar';
import { useAppStore } from '../../store/useAppStore';
import { apiClient, apiService } from '../../api/client';
import { FLEET_CATALOGS } from '../../config/fleetCatalogs';
import { PERMISSION_SCREENS } from '../../../../backend/src/permissions/permission-catalog';
import { FleetReferenceCatalogPage } from './FleetReferenceCatalogPage';
import { MaintenanceStandardsCatalogPage } from './MaintenanceStandardsCatalogPage';
import { VehicleTypesPage } from './VehicleTypesPage';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }, apiService: { getVehicleTypes: vi.fn(), getImplementFilterOptions: vi.fn(), getManufacturers: vi.fn().mockResolvedValue([]), getModels: vi.fn().mockResolvedValue([]), getAllImplements: vi.fn().mockResolvedValue({ items: [] }), getVehicleFilterOptions: vi.fn().mockResolvedValue({}) } }));
beforeEach(() => {
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens: [], actions: {} } });
});
it('shows the restored daily aggregate report under Reports at the existing route', () => {
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN', code: 'USR-001' } as any, isSidebarCollapsed: false });
  render(<MemoryRouter initialEntries={['/bao-cao/danh-sach-lenh-dieu-xe']}><Sidebar /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Báo cáo ngày tổng hợp' })).toHaveAttribute('href', '/bao-cao/danh-sach-lenh-dieu-xe');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); useAppStore.setState({ currentUser: null }); });
const admin = { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' };

describe('Mechanical fleet catalog scope', () => {
  it('opens both organization menu links after permissions finish loading on a direct URL', async () => {
    useAppStore.setState({ currentUser: admin, isSidebarCollapsed: false });
    usePermissions.setState({ userId: '1', access: null });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-cong-ty']}><Sidebar /></MemoryRouter>);
    act(() => usePermissions.setState({ access: { groupId: null, isActive: true, permissions: null, screens: [], actions: {} } }));
    expect(await screen.findByRole('link', { name: 'Cơ cấu công ty' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Cơ cấu tổ chức cơ giới' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Vị trí làm việc' })).not.toBeInTheDocument();
  });
  it('opens the worksite tab from the organization menu when only worksite access was granted', () => {
    useAppStore.setState({ currentUser: { ...admin, role: 'FARM_MANAGER' }, isSidebarCollapsed: false });
    usePermissions.setState({ userId: '1', access: {
      groupId: 44, isActive: true, permissions: { worksites: ['view'] }, actions: {},
      screens: PERMISSION_SCREENS.map(screen => ({ ...screen, paths: [...screen.paths], actions: [...screen.actions] })),
    } });
    render(<MemoryRouter initialEntries={['/danh-muc']}><Sidebar /><FleetCatalogsPage /></MemoryRouter>);
    const links = screen.getAllByRole('link', { name: /^Cơ cấu tổ chức cơ giới/ });
    expect(links).toHaveLength(2);
    links.forEach(link => expect(link).toHaveAttribute('href', '/danh-muc/co-cau-don-vi?tab=worksites'));
    expect(screen.queryByRole('link', { name: /^Vị trí làm việc/ })).not.toBeInTheDocument();
  });
  it('keeps manager references and removes operational menus for administrators', () => {
    useAppStore.setState({ currentUser: admin, isSidebarCollapsed: false });
    render(<MemoryRouter initialEntries={['/danh-muc']}><Sidebar /><Routes><Route path="/danh-muc" element={<FleetCatalogsPage />} /></Routes></MemoryRouter>);
    expect(screen.queryByText('Quản lý lái xe')).toBeNull();
    expect(screen.queryByText('Lệnh điều xe & Vận hành')).toBeNull();
    expect(screen.queryByText('Vật tư & Phụ tùng BTSC')).toBeNull();
    expect(screen.queryByRole('link', { name: /^Vị trí làm việc/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(FLEET_CATALOGS.map((item) => item.title));
    for (const item of FLEET_CATALOGS) expect(screen.getAllByRole('link').filter((link) => link.getAttribute('href') === item.path).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Tìm danh mục'), { target: { value: 'đăng kiểm' } });
    expect(screen.getByRole('heading', { name: 'Loại đăng kiểm/kiểm định' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Cơ cấu công ty' })).toBeNull();
  });


  it('toggles sub-menu items when clicking Danh mục in sidebar without navigating away', () => {
    useAppStore.setState({ currentUser: admin, isSidebarCollapsed: false });
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Sidebar />
        <Routes>
          <Route path="/dashboard" element={<p>Dashboard Page</p>} />
          <Route path="/danh-muc" element={<FleetCatalogsPage />} />
        </Routes>
      </MemoryRouter>
    );

    // Sub-items initially not visible
    expect(screen.queryByText('Nhóm xe')).toBeNull();

    // Click Danh mục
    fireEvent.click(screen.getByRole('button', { name: 'Danh mục' }));

    // Sub-items should now be visible in sidebar
    expect(screen.getByText('Quản lý nhóm/loại xe')).toBeTruthy();
    expect(screen.queryByText('Nhóm xe')).toBeNull();
    expect(screen.queryByText('Loại Xe/MMTB')).toBeNull();
    expect(screen.getByText('Cơ cấu công ty')).toBeTruthy();
    expect(screen.getByText('Cơ cấu tổ chức cơ giới')).toBeTruthy();

    // Should still be on dashboard page, not navigated to /danh-muc
    expect(screen.getByText('Dashboard Page')).toBeTruthy();
  });

  it('does not offer organization edits to the retired FARM_MANAGER persona', async () => {
    useAppStore.setState({ currentUser: { ...admin, role: 'FARM_MANAGER' } });
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [] } });
    render(<MemoryRouter><OrganizationCatalogPage /></MemoryRouter>);
    await screen.findByText('Không có bản ghi phù hợp');
    expect(apiClient.get).not.toHaveBeenCalledWith('/catalogs/companies/list');
    expect(screen.queryByRole('button', { name: 'Thêm khu liên hợp' })).toBeNull();
  });

  it('uses the corporate complex as enterprise parent without requiring a mechanical region', async () => {
    vi.mocked(apiClient.get).mockImplementation(async (_url, options: any) => ({ data: { data: options?.params?.type === 'ENTERPRISE' ? [
      { id: 'unit-1', type: 'ENTERPRISE', code: 'UNIT1', name: 'Đơn vị 1', parentCode: 'KOUN_MOM', parentName: 'KLH Koun Mom', status: 'HOAT_DONG' },
    ] : options?.params?.type === 'COMPLEX' ? [{ id: 'klh', type: 'COMPLEX', code: 'KOUN_MOM', name: 'KLH Koun Mom', status: 'HOAT_DONG' }] : [] } }));
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-to-chuc?tab=ENTERPRISE']}><OrganizationCatalogPage /></MemoryRouter>);
    expect(await screen.findByText('KLH Koun Mom')).toBeTruthy();
    expect(screen.queryByText(/Chưa xác định khu vực/)).toBeNull();
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('keeps a failed save visible and does not claim a local-only update succeeded', async () => {
    useAppStore.setState({ currentUser: admin });
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [] } });
    vi.mocked(apiClient.post).mockRejectedValue(new Error('Forbidden'));
    render(<MemoryRouter><OrganizationCatalogPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm khu liên hợp' }));
    fireEvent.change(screen.getByLabelText('Mã *'), { target: { value: 'KLH_TEST' } });
    fireEvent.change(screen.getByLabelText('Tên *'), { target: { value: 'KLH kiểm tra' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
    await waitFor(() => expect(screen.getAllByText(/Không lưu được danh mục. Kiểm tra quyền truy cập và thử lại./).length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: 'Lưu danh mục' })).toBeTruthy();
  });


  it('filters out inactive vehicle groups from top cards and permits admin to permanently delete', async () => {
    useAppStore.setState({ currentUser: admin });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const mockGroups = [
      { id: 'g1', type: 'VEHICLE_GROUP', code: 'MAY_DAO', name: 'Máy đào', description: 'Máy đào bánh xích', status: 'HOAT_DONG' },
      { id: 'g2', type: 'VEHICLE_GROUP', code: 'TXT', name: 'xtx', description: 'txt', status: 'TAM_DUNG' },
    ];
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: mockGroups } });
    vi.mocked(apiClient.delete).mockResolvedValue({ data: { success: true } });

    render(<MemoryRouter><FleetReferenceCatalogPage type="VEHICLE_GROUP" /></MemoryRouter>);
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/catalogs', { params: { type: 'VEHICLE_GROUP' } }));

    // Top cards should show active group "Máy đào" but NOT inactive group "xtx"
    const links = screen.getAllByRole('link');
    const cardLinks = links.filter((l) => l.getAttribute('href')?.includes('/danh-muc/loai-xe?group='));
    expect(cardLinks.some((l) => l.textContent?.includes('Máy đào'))).toBe(true);
    expect(cardLinks.some((l) => l.textContent?.includes('xtx'))).toBe(false);

    // Table should show both groups
    expect(screen.getAllByText('Máy đào').length).toBe(2);
    expect(screen.getAllByText('xtx').length).toBe(1);

    // Click delete on row "xtx"
    const deleteButtons = screen.getAllByTitle('Xóa triệt để danh mục');
    fireEvent.click(deleteButtons[1]);

    expect(window.confirm).toHaveBeenCalled();
    expect(apiClient.delete).toHaveBeenCalledWith('/catalogs/g2');
  });

  it('does not manufacture inspection types when the catalog is empty', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [] } });
    render(<MemoryRouter><FleetReferenceCatalogPage type="INSPECTION_TYPE" /></MemoryRouter>);
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/catalogs', { params: { type: 'INSPECTION_TYPE' } }));
    expect(screen.queryByRole('button', { name: 'Thêm danh mục' })).toBeNull();
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('lets an operator deactivate an existing reference only inside editing, without delete access', async () => {
    useAppStore.setState({ currentUser: { ...admin, code: 'QLTH-DEMO' } });
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [{ id: 'ref', type: 'FUEL_TYPE', code: 'FUEL', name: 'Dầu', status: 'HOAT_DONG' }] } });
    vi.mocked(apiClient.post).mockResolvedValue({ data: {} });
    render(<MemoryRouter><FleetReferenceCatalogPage type="FUEL_TYPE" /></MemoryRouter>);
    await screen.findByText('Dầu');
    expect(screen.queryByRole('button', { name: 'Ngưng hoạt động' })).toBeNull();
    expect(screen.queryByTitle('Xóa triệt để danh mục')).toBeNull();
    fireEvent.click(screen.getByTitle('Xem chi tiết'));
    expect(screen.queryByRole('button', { name: 'Ngưng hoạt động' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByTitle('Chỉnh sửa'));
    fireEvent.click(screen.getByRole('button', { name: 'Ngưng hoạt động' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/catalogs/ref/deactivate'));
    expect(apiClient.delete).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ngưng hoạt động' })).toBeNull());
  });

  it('deactivates the original active maintenance version from its editing dialog', async () => {
    useAppStore.setState({ currentUser: { ...admin, code: 'QLTH-DEMO' } });
    vi.mocked(apiClient.get).mockImplementation(async (url) => ({ data: { data: url === '/vehicle-types' ? [{ id: 1, name: 'Máy đào' }] : [{ id: 7, code: 'STD', name: 'Định mức máy đào', vehicleTypeId: 1, vehicleType: { id: 1, name: 'Máy đào' }, version: 1, metric: 'ENGINE_HOUR', warningPercent: 80, explanationPercent: 110, repeatAfterMax: true, status: 'ACTIVE', milestones: [{ meterValue: 250 }], updatedAt: '2026-10-06' }] } }));
    vi.mocked(apiClient.post).mockResolvedValue({ data: {} });
    render(<MemoryRouter><MaintenanceStandardsCatalogPage /></MemoryRouter>);
    await screen.findByText('Định mức máy đào');
    expect(screen.queryByRole('button', { name: 'Ngưng hoạt động' })).toBeNull();
    fireEvent.click(screen.getByTitle('Tạo phiên bản mới'));
    fireEvent.click(screen.getByRole('button', { name: 'Ngưng hoạt động' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/maintenance/standards/7/deactivate'));
    expect(apiClient.patch).not.toHaveBeenCalled();
  });

  it('preserves active maintenance versions and rejects invalid milestones before saving', async () => {
    useAppStore.setState({ currentUser: admin });
    vi.mocked(apiClient.get).mockImplementation(async (url) => ({ data: { data: url === '/vehicle-types' ? [{ id: 1, name: 'Máy đào' }] : [{ id: 7, code: 'STD', name: 'Định mức máy đào', vehicleTypeId: 1, vehicleType: { id: 1, name: 'Máy đào' }, version: 1, metric: 'ENGINE_HOUR', warningPercent: 80, explanationPercent: 110, repeatAfterMax: true, status: 'ACTIVE', milestones: [{ meterValue: 250 }], updatedAt: '2026-10-06' }] } }));
    vi.mocked(apiClient.post).mockRejectedValue(new Error('Save failed'));
    render(<MemoryRouter><MaintenanceStandardsCatalogPage /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Tạo phiên bản mới'));
    fireEvent.change(screen.getByLabelText('Mã định mức *'), { target: { value: 'STD_NEW' } });
    fireEvent.change(screen.getByLabelText('Các mốc bảo dưỡng *'), { target: { value: '250, invalid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    expect(screen.getAllByText('Các mốc phải là số dương, không trùng nhau.').length).toBeGreaterThan(0);
    expect(apiClient.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Các mốc bảo dưỡng *'), { target: { value: '250, 500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    await waitFor(() => expect(screen.getAllByText('Không lưu được định mức. Kiểm tra mã trùng và quyền truy cập.').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: 'Lưu bản nháp' })).toBeTruthy();
    expect(apiClient.patch).not.toHaveBeenCalled();
    expect(apiClient.post).toHaveBeenCalledWith('/maintenance/standards', expect.objectContaining({ code: 'STD_NEW', sourceStandardId: 7 }));
  });

  it('keeps the Excel reference catalog separate from actual implement classifiers and asset counts', async () => {
    vi.mocked(apiClient.get).mockImplementation(async (_url, options: any) => ({ data: { data: options?.params?.type === 'VEHICLE_CATEGORY' ? [{ id: 'c1', type: 'VEHICLE_CATEGORY', code: 'DAN_CAY', name: 'Dàn cày nông nghiệp', status: 'HOAT_DONG', equipmentCount: 12 }] : [] } }));
    vi.mocked(apiService.getVehicleTypes).mockResolvedValue([{ id: 25, code: 'KM_TH_25', name: 'Thiết bị cơ giới làm đất', assetGroup: 'THIET_BI_PHU_TRO', active: true, defaultMaintenanceHours: 250, vehicleCount: 0, manufacturers: [], models: [] }] as any);
    vi.mocked(apiService.getImplementFilterOptions).mockResolvedValue({ categories: [{ code: 'DAN_CAY', count: 12 }], units: [], locations: [], managers: [], statuses: [], usageModes: [] });
    render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?source=summary']}><VehicleTypesPage /></MemoryRouter>);
    const dialog = await screen.findByRole('dialog', { name: 'Đối chiếu Excel · 01. TH' });
    expect(await within(dialog).findByText('Thiết bị cơ giới làm đất')).toBeTruthy();
    expect(within(dialog).queryByText('Dàn cày nông nghiệp')).toBeNull();
    expect(within(dialog).queryByText('12 bộ')).toBeNull();
    expect(within(dialog).queryByText('Đầu máy kéo tương thích')).toBeNull();
    expect(apiService.getVehicleTypes).toHaveBeenCalledWith({ catalogSource: 'KOUN_MOM_01_TH' });
    expect(within(dialog).queryByRole('button', { name: /Thêm|Lưu|Nhập danh mục/ })).toBeNull();
    expect(apiClient.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('dialog', { name: 'Đối chiếu Excel · 01. TH' })).toBeNull();
    expect(await screen.findByText('Dàn cày nông nghiệp')).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Công việc của xe' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Công việc / Công đoạn' })).toBeNull();
  });
});

