import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { CGManagersManagementPage } from './CGManagersManagementPage';
import { useAppStore } from '../../store/useAppStore';
import { driverManagementApi } from '../../api/driverManagementApi';
import { apiService } from '../../api/client';
import { catalogsApi } from '../../api/catalogsApi';
import { schedulingApi } from '../../api/scheduling';
import { usePermissions } from '../../store/usePermissions';
vi.mock('../../api/catalogsApi', () => ({ catalogsApi: { getCatalogs: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../api/driverManagementApi', async original => ({ ...await original<Record<string, unknown>>(), driverManagementApi: { getUnits: vi.fn().mockResolvedValue([]), unitDirectory: vi.fn().mockResolvedValue([]), assignRegionEnterprises: vi.fn().mockResolvedValue({ changed: 1 }), configureEnterprise: vi.fn(), getPersonnelHistory: vi.fn().mockResolvedValue([]), getManagers: vi.fn().mockResolvedValue([]), endManagerAssignment: vi.fn().mockResolvedValue({}), replaceManagerAssignment: vi.fn().mockResolvedValue({}), updateUnit: vi.fn().mockResolvedValue({}) } }));
vi.mock('../../api/scheduling', () => ({ schedulingApi: {
  locations: vi.fn().mockResolvedValue([]), worksiteUnits: vi.fn().mockResolvedValue([]), worksites: vi.fn().mockResolvedValue([]),
  proposeWorksite: vi.fn().mockResolvedValue({}), createLocation: vi.fn().mockResolvedValue({}), updateLocation: vi.fn().mockResolvedValue({}),
} }));
vi.mock('../../api/client', () => ({ apiClient: {}, apiService: { getEmployees: vi.fn(), createEmployee: vi.fn(), updateEmployee: vi.fn() } }));
vi.mock('../../components/data-display/DataTable', () => ({ DataTable: ({ data, columns }: { data: Array<any>; columns: Array<any> }) => <div>{data.map((item) => <div data-testid="org-row" key={item.id}>{item.name || item.fullName}{columns.find(col => col.key === 'actions')?.render?.(item)}</div>)}</div> }));
describe('Personnel visibility and account creation', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 40, x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 40, toJSON: () => ({}) });
    vi.mocked(driverManagementApi.getUnits).mockResolvedValue([]);
    vi.mocked(schedulingApi.worksiteUnits).mockResolvedValue([]);
    vi.mocked(schedulingApi.worksites).mockResolvedValue([]);
    vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([]);
    vi.mocked(driverManagementApi.getPersonnelHistory).mockResolvedValue([]);
    vi.mocked(driverManagementApi.updateUnit).mockResolvedValue({} as any);
    vi.mocked(apiService.getEmployees).mockResolvedValue([{ id: 1, empCode: 'CG-1', fullName: 'Đội trưởng thật', position: 'Đội trưởng cơ giới', complex: 'KOUN_MOM', status: 'Hoạt động' }] as any);
    vi.mocked(catalogsApi.getCatalogs).mockResolvedValue([]);
    vi.mocked(schedulingApi.locations).mockResolvedValue([]);
  });
  it('redirects the removed personnel tab to the common employee catalog', async () => {
    useAppStore.setState({ currentUser: { id: 3, username: 'manager', fullName: 'Quản lý', role: 'SUPER_ADMIN', code: 'QLTH-CG-MAU-01' } });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=personnel']}><Routes>
      <Route path="/danh-muc/co-cau-don-vi" element={<CGManagersManagementPage />} />
      <Route path="/danh-muc/nhan-vien" element={<h1>Quản lý nhân viên</h1>} />
    </Routes></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Quản lý nhân viên' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Hồ sơ nhân sự quản lý/ })).toBeNull();
  });
  it('defaults to complexes tab when entering without tab query parameter', async () => {
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'USR-001' } });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi']}><CGManagersManagementPage /></MemoryRouter>);
    expect(await screen.findByRole('button', { name: /^Khu liên hợp/, pressed: true })).toBeVisible();
  });
  it('keeps manager assignments in organization and removes the separate personnel card', async () => {
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'USR-001' } });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=managers']}><CGManagersManagementPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('button', { name: /Nhân sự có vai trò/ })).toBeVisible());
    expect(screen.queryByRole('button', { name: /Hồ sơ nhân sự quản lý/ })).toBeNull();
  });

  it.each([true, false])('uses the unique enterprise from a depot link or notes without exposing codes (link %s)', async linked => {
    const complexCode = 'KOUN_MOM';
    const enterprise = { id: 42, code: 'CG-KM-XN-CHUOI-DP1', name: 'XN Chuối DP1', complexCode, level: 'TEAM', status: 'ACTIVE', mainDepotId: linked ? 7 : null };
    useAppStore.setState({ currentUser: { id: 1, application: 'FLEET', role: 'SUPER_ADMIN' } as any, selectedKLH:'ALL' });
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async filter => (filter?.level === 'OWNER' ? [] : [enterprise]) as any);
    vi.mocked(schedulingApi.locations).mockResolvedValue([{ id: 7, type:'DEPOT', code:'LOC-KM-01', name:'Lô 21 DP1', active:true, complexCode,
      regionName:'Khu vực Daun Penh (DP)', address: 'XN Chuối Daun Penh 1, Ratanakiri' }] as any);
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=areas']}><CGManagersManagementPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button',{ name:'Chỉnh sửa' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText('Phạm vi phụ trách')).toHaveValue('XN Chuối DP1');
    expect(dialog.queryByText(/CG-KM-XN/)).toBeNull();
    fireEvent.click(dialog.getByRole('button',{ name:'Lưu Bãi xe' }));
    await waitFor(() => expect(schedulingApi.updateLocation).toHaveBeenCalledWith(7, expect.objectContaining({enterpriseCode:enterprise.code})));
  });
  it('lists enterprise worksites and sends a proposal from an enterprise without selecting a farm or region', async () => {
    const complexCode = 'KOUN_MOM';
    const owner = { id: 40, code: 'XN-KM-DP', name: 'Daun Penh', complexCode, level: 'OWNER', status: 'ACTIVE' };
    const workUnit = { id: 41, code: 'CG-KM-CGTC-DP', name: 'CGTC DP', complexCode, parentId: 40, level: 'TEAM', unitType: 'DOI', status: 'ACTIVE' };
    const enterprise = { ...workUnit, id: 42, code: 'CG-KM-XN-CHUOI-DP1', name: 'XN Chuối DP1' };
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async filter => (filter?.level === 'OWNER' ? [owner] : [workUnit, enterprise]) as any);
    vi.mocked(catalogsApi.getCatalogs).mockImplementation(async type => (type === 'COMPLEX'
      ? [{ id: 'KM', code: complexCode, name: 'Koun Mom', status: 'HOAT_DONG' }]
      : [{ id: 'DP', code: 'DP', name: 'Daun Penh', parentCode: complexCode, status: 'HOAT_DONG' }]) as any);
    vi.mocked(schedulingApi.worksiteUnits).mockResolvedValue([owner, workUnit, enterprise] as any);
    vi.mocked(schedulingApi.worksites).mockResolvedValue([
      { id: 8, code: 'LV-1', name: 'Công trường đường nội bộ', complexCode, regionName: 'DP', enterpriseCode: workUnit.code, type: 'WORKSITE', active: true },
      { id: 9, code: 'LV-2', name: 'Kho của xí nghiệp', complexCode, regionName: 'DP', enterpriseCode: enterprise.code, type: 'WORKSITE', active: true },
    ] as any);
    vi.mocked(schedulingApi.locations).mockResolvedValue([{ id: 10, code: 'B-1', name: 'Bãi của đơn vị', complexCode, type: 'DEPOT', active: true }] as any);
    useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', code: 'USR-001' } as any });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=complexes']}><CGManagersManagementPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /^Vị trí làm việc/ }));
    expect(await screen.findByText('Công trường đường nội bộ', { exact: true })).toBeVisible();
    expect(screen.getByText('Kho của xí nghiệp')).toBeVisible();
    expect(screen.queryByText('Bãi của đơn vị')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vị trí làm việc' }));
    const dialog = within(screen.getByRole('dialog'));
    const unit = dialog.getByLabelText('Đơn vị của vị trí làm việc');
    expect(unit).toBeEnabled();
    fireEvent.click(unit);
    fireEvent.click(await screen.findByText('XN Chuối DP1', { exact: true }));
    fireEvent.change(dialog.getByLabelText('Mã vị trí *'), { target: { value: 'LV-DP-TEST' } });
    fireEvent.change(dialog.getByLabelText('Tên vị trí làm việc *'), { target: { value: 'Đường từ cổng đến kho' } });
    fireEvent.change(dialog.getByLabelText('Địa chỉ / Chi tiết vị trí'), { target: { value: 'Đoạn cổng chính đến trạm trộn' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Gửi đề xuất vị trí' }));
    await waitFor(() => expect(schedulingApi.proposeWorksite).toHaveBeenCalledWith(expect.objectContaining({
      code: 'LV-DP-TEST', type: 'WORKSITE', complexCode, regionName: '', enterpriseCode: enterprise.code,
      address: 'Đoạn cổng chính đến trạm trộn',
    })));
  });
  it.each(['worksites', 'areas'])('prefills and locks the organization of an A04 on %s', async tab => {
    const complexCode = 'KOUN_MOM';
    vi.mocked(catalogsApi.getCatalogs).mockImplementation(async type => type === 'COMPLEX'
      ? [{ id: 'KM', code: complexCode, name: 'Koun Mom', status: 'HOAT_DONG' }] as never : []);
    vi.mocked(schedulingApi.worksiteUnits).mockResolvedValue([{
      id: 42, code: 'XN-DP1', name: 'XN Chuối DP1', complexCode, level: 'TEAM', unitType: 'XI_NGHIEP', status: 'ACTIVE',
      assignedToAccount: true, managementRegion: { code: 'DP', name: 'Daun Penh' },
    }]);
    const previousPermissions = usePermissions.getState();
    useAppStore.setState({ currentUser: { id: 4, username: 'head', fullName: 'A04', role: 'FARM_MANAGER' } });
    usePermissions.setState({ userId: '4', access: {
      groupId: 4, groupCode: 'A04', isActive: true, permissions: { menuCatalogUnits: ['view'], unitDepots: ['view', 'create'], worksites: ['view', 'create'] }, screens: [], actions: {},
    } });
    try {
      render(<MemoryRouter initialEntries={[`/danh-muc/co-cau-don-vi?tab=${tab}`]}><CGManagersManagementPage /></MemoryRouter>);
      await waitFor(() => expect(schedulingApi.worksiteUnits).toHaveBeenCalled());
      const depot = tab === 'areas';
      const add = screen.getByRole('button', { name: depot ? 'Thêm Nơi tập kết' : 'Thêm vị trí làm việc' });
      await waitFor(() => expect(add).toBeEnabled());
      fireEvent.click(add);
      const dialog = within(screen.getByRole('dialog'));
      for (const [label, value] of [
        [depot ? 'Khu liên hợp' : 'KLH của vị trí làm việc', 'Koun Mom'],
        [depot ? 'Khu vực quản lý' : 'Khu vực của đơn vị làm việc', 'Daun Penh'],
        [depot ? 'Phạm vi phụ trách' : 'Đơn vị của vị trí làm việc', 'XN Chuối DP1'],
      ]) {
        expect(dialog.getByLabelText(label)).toHaveValue(value);
        expect(dialog.getByLabelText(label)).toBeDisabled();
      }
      fireEvent.change(dialog.getByLabelText(depot ? 'Mã bãi *' : 'Mã vị trí *'), { target: { value: 'LV-DP1' } });
      fireEvent.change(dialog.getByLabelText(depot ? 'Tên Bãi / Nơi tập kết *' : 'Tên vị trí làm việc *'), { target: { value: 'Kho DP1' } });
      fireEvent.click(dialog.getByRole('button', { name: depot ? 'Lưu Bãi xe' : 'Lưu vị trí làm việc' }));
      await waitFor(() => expect(depot ? schedulingApi.createLocation : schedulingApi.proposeWorksite).toHaveBeenCalledWith(expect.objectContaining({ complexCode, regionName: 'DP', enterpriseCode: 'XN-DP1' })));
    } finally {
      cleanup();
      usePermissions.setState(previousPermissions);
    }
  });
  it('defaults only the shared region when two units are assigned', async () => {
    const previousPermissions = usePermissions.getState();
    const unit = { complexCode: 'KM', level: 'TEAM', unitType: 'XI_NGHIEP', status: 'ACTIVE', assignedToAccount: true,
      managementRegion: { code: 'DP', name: 'Daun Penh' } } as const;
    vi.mocked(schedulingApi.worksiteUnits).mockResolvedValueOnce([
      { ...unit, id: 1, code: 'DP1', name: 'XN DP1' }, { ...unit, id: 2, code: 'DP2', name: 'XN DP2' },
    ]);
    useAppStore.setState({ currentUser: { id: 3, username: 'manager', fullName: 'A03', role: 'FARM_MANAGER' } });
    usePermissions.setState({ userId: '3', access: {
      groupId: 3, groupCode: 'A03', isActive: true, permissions: { menuCatalogUnits: ['view'], unitDepots: ['view', 'create'], worksites: ['view'] }, screens: [], actions: {},
    } });
    try {
      render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=areas']}><CGManagersManagementPage /></MemoryRouter>);
      const add = await screen.findByRole('button', { name: 'Thêm Nơi tập kết' });
      await waitFor(() => expect(add).toBeEnabled());
      fireEvent.click(add);
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.getByLabelText('Khu vực quản lý')).toHaveValue('Daun Penh');
      expect(dialog.getByLabelText('Phạm vi phụ trách')).toHaveValue('');
      expect(dialog.getByLabelText('Phạm vi phụ trách')).toBeEnabled();
    } finally {
      cleanup();
      usePermissions.setState(previousPermissions);
    }
  });
  const showFilters = async (tab = 'managers') => {
    filterFixtures();
    render(<MemoryRouter initialEntries={[`/danh-muc/co-cau-don-vi?tab=${tab}`]}><CGManagersManagementPage /></MemoryRouter>);
    await screen.findByText('Phạm vi trống', { exact: true });
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  };
  const filterFixtures = () => {
    vi.mocked(catalogsApi.getCatalogs).mockImplementation(async type => (type === 'COMPLEX' ? [{ id: 'km', code: 'KOUN_MOM', name: 'Koun Mom', status: 'HOAT_DONG' }] : [{ id: 'LP', code: 'LP', name: 'Lumphat', parentCode: 'KOUN_MOM', status: 'HOAT_DONG' }]) as any);
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async filter => filter?.level === 'TEAM' ? [{ id: 10, code: 'LP1', name: 'XN Chuối LP1'.normalize('NFD'), complexCode: 'KOUN_MOM', level: 'TEAM', status: 'ACTIVE', regions: [{ code: 'LP', name: 'Lumphat' }], depots: [{ depotId: 3, depot: { name: 'Bãi chính', active: true } }, { depotId: 4, depot: { name: 'Bãi thứ hai', active: true } }] }] as any : []);
    vi.mocked(schedulingApi.locations).mockResolvedValue([{ id: 3, code: 'D3', name: 'Bãi chính', complexCode: 'KOUN_MOM', active: true, regionName: 'LP' }, { id: 4, code: 'D4', name: 'Bãi thứ hai', complexCode: 'KOUN_MOM', active: true, regionName: 'Lumphat', address: 'Đường nội bộ số 12'.normalize('NFD') }] as any);
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN' } as any });
  };
  const pickFilter = async (label: string, name: string) => {
    fireEvent.click(screen.getByLabelText(label));
    fireEvent.click(await screen.findByText(name, { exact: true }));
  };

  it('matches both region codes and names for depots, including the second depot of a scope', async () => {
    filterFixtures();
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=areas']}><CGManagersManagementPage /></MemoryRouter>);
    await screen.findByText('Bãi chính', { exact: true });
    expect(screen.queryByText('Bãi đã ngưng', { exact: true })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
    await pickFilter('Lọc Khu vực', 'Lumphat');
    expect(screen.getAllByTestId('org-row')).toHaveLength(2);
    await pickFilter('Lọc phạm vi phụ trách', 'XN Chuối LP1'.normalize('NFD'));
    expect(screen.getByText('Bãi thứ hai', { exact: true })).toBeVisible();
    expect(screen.queryByText('Bãi DP', { exact: true })).toBeNull();
  });

  it('provides depot-specific name/address filters instead of personnel or assignment fields', async () => {
    filterFixtures();
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=areas']}><CGManagersManagementPage /></MemoryRouter>);
    await screen.findByText('Bãi thứ hai', { exact: true });
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
    expect(screen.queryByLabelText('Lọc SĐT người phụ trách')).toBeNull();
    expect(screen.queryByLabelText('Lọc tình trạng phân công')).toBeNull();
    fireEvent.change(screen.getByLabelText('Lọc Mã / tên bãi xe'), { target: { value: 'D4' } });
    fireEvent.change(screen.getByLabelText('Lọc Địa chỉ bãi xe'), { target: { value: 'nội bộ số 12' } });
    expect(screen.getAllByTestId('org-row')).toHaveLength(1);
    expect(screen.getByText('Bãi thứ hai', { exact: true })).toBeVisible();
    fireEvent.click(screen.getByTitle('Xem chi tiết'));
    expect(within(screen.getByRole('dialog')).getByText('XN Chuối LP1'.normalize('NFD'), { exact: true })).toBeVisible();
  });
});
