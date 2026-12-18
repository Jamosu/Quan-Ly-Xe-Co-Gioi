import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { CGManagersManagementPage } from './CGManagersManagementPage';
import { useAppStore } from '../../store/useAppStore';
import { driverManagementApi } from '../../api/driverManagementApi';
import { apiService } from '../../api/client';
import { catalogsApi } from '../../api/catalogsApi';
import { schedulingApi } from '../../api/scheduling';
vi.mock('../../api/catalogsApi', () => ({ catalogsApi: { getCatalogs: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn().mockResolvedValue([]), getPersonnelHistory: vi.fn().mockResolvedValue([]), getManagers: vi.fn().mockResolvedValue([]), endManagerAssignment: vi.fn().mockResolvedValue({}), replaceManagerAssignment: vi.fn().mockResolvedValue({}), updateUnit: vi.fn().mockResolvedValue({}) } }));
vi.mock('../../api/scheduling', () => ({ schedulingApi: { locations: vi.fn().mockResolvedValue([]), createLocation: vi.fn().mockResolvedValue({}), updateLocation: vi.fn().mockResolvedValue({}) } }));
vi.mock('../../api/client', () => ({ apiClient: {}, apiService: { getEmployees: vi.fn(), createEmployee: vi.fn(), updateEmployee: vi.fn() } }));
vi.mock('../../components/data-display/DataTable', () => ({ DataTable: ({ data, columns }: { data: Array<any>; columns: Array<any> }) => <div>{data.map((item) => <div data-testid="org-row" key={item.id}>{item.name || item.fullName}{columns.find(col => col.key === 'actions')?.render?.(item)}</div>)}</div> }));
describe('Personnel visibility and account creation', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 40, x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 40, toJSON: () => ({}) });
    vi.mocked(driverManagementApi.getUnits).mockResolvedValue([]);
    vi.mocked(driverManagementApi.getPersonnelHistory).mockResolvedValue([]);
    vi.mocked(driverManagementApi.updateUnit).mockResolvedValue({} as any);
    vi.mocked(apiService.getEmployees).mockResolvedValue([{ id: 1, empCode: 'CG-1', fullName: 'Đội trưởng thật', position: 'Đội trưởng cơ giới', complex: 'KOUN_MOM', status: 'Hoạt động' }] as any);
    vi.mocked(catalogsApi.getCatalogs).mockResolvedValue([]);
    vi.mocked(schedulingApi.locations).mockResolvedValue([]);
  });
  it('clears personnel responsibility without changing account assignments, permissions or unit status', async () => {
    const unit = { id: 10, complexCode: 'KOUN_MOM', code: 'DP-2', name: 'Đơn vị DP2', level: 'TEAM', unitType: 'DOI', status: 'ACTIVE', responsibleEmployeeId: 1, responsibleEmployee: { id: 1, fullName: 'Đội trưởng thật', status: 'Đang làm việc', phone: '' }, managerName: 'Đội trưởng thật', currentManager: { id: 7, managerUserId: 8, managementUnitId: 10, managerType: 'PRIMARY', effectiveFrom: '2026-01-01T00:00:00Z', manager: { id: 8, code: 'CG-1', fullName: 'Đội trưởng thật' } } };
    let currentUnit: any = unit;
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async ({ level }: any = {}) => level === 'TEAM' ? [currentUnit] : []);
    vi.mocked(driverManagementApi.updateUnit).mockImplementationOnce(async () => { currentUnit = { ...unit, managerName: null, managerPhone: null, responsibleEmployeeId: null, responsibleEmployee: null }; return currentUnit; });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    useAppStore.setState({ currentUser: { id: 3, username: 'manager', fullName: 'Quản lý', role: 'SUPER_ADMIN', code: 'QLTH-CG-MAU-01' } });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=managers']}><CGManagersManagementPage /></MemoryRouter>);
    const end = await screen.findByTitle('Ngưng phân công');
    expect(screen.queryByTitle('Xóa')).not.toBeInTheDocument();
    fireEvent.click(end);
    await waitFor(() => expect(driverManagementApi.updateUnit).toHaveBeenCalledWith(10, { managerEmployeeId: null, expectedEmployeeId: 1, reason: 'Ngưng phân công người phụ trách' }));
    expect(driverManagementApi.endManagerAssignment).not.toHaveBeenCalled();
    expect(driverManagementApi.replaceManagerAssignment).not.toHaveBeenCalled();
    expect(driverManagementApi.getManagers).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTitle('Ngưng phân công')).toBeNull());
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
    await waitFor(() => expect(screen.getByRole('button', { name: /Nhân sự phụ trách/ })).toBeVisible());
    expect(screen.queryByRole('button', { name: /Hồ sơ nhân sự quản lý/ })).toBeNull();
  });

  it('counts a shared employee once and keeps all scopes in the personnel table', async () => {
    const units = [
      { id: 10, name: 'Phạm vi A', level: 'TEAM', complexCode: 'KOUN_MOM', status: 'ACTIVE', responsibleEmployeeId: 1, responsibleEmployee: { id: 1, fullName: 'Một nhân viên', status: 'Đang làm việc' } },
      { id: 11, name: 'Phạm vi B', level: 'TEAM', complexCode: 'KOUN_MOM', status: 'ACTIVE', responsibleEmployeeId: 1, responsibleEmployee: { id: 1, fullName: 'Một nhân viên', status: 'Đang làm việc' } },
      { id: 12, name: 'Phạm vi C', level: 'TEAM', complexCode: 'KOUN_MOM', status: 'ACTIVE', managerName: 'Tên cũ chưa có hồ sơ' },
    ];
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async ({ level }: any = {}) => level === 'TEAM' ? units as any : []);
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN', code: 'USR-001' } as any });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=managers']}><CGManagersManagementPage /></MemoryRouter>);
    const card = await screen.findByRole('button', { name: 'Nhân sự phụ trách · 1' });
    expect(card).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByTestId('org-row')).toHaveLength(3);
  });

  it('uses the selected existing employee ID and a read-only position, without creating or changing an employee title', async () => {
    const unit = { id: 10, complexCode: 'KOUN_MOM', code: 'DP-2', name: 'Đơn vị DP2', level: 'TEAM', status: 'ACTIVE' };
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async ({ level }: any = {}) => level === 'TEAM' ? [unit as any] : []);
    vi.mocked(apiService.getEmployees).mockResolvedValue([
      { id: 2, empCode: 'CG-2', fullName: 'Cùng tên', position: 'Trưởng cơ giới XN', complex: 'KOUN_MOM', phone: '0901234567', status: 'Đang làm việc' },
      { id: 3, empCode: 'TX-3', fullName: 'Cùng tên', position: 'Tài xế', complex: 'KOUN_MOM', status: 'Đang làm việc' },
      { id: 4, empCode: 'CG-4', fullName: 'Người khác KLH', position: 'Trưởng cơ giới XN', complex: 'SNOUL', status: 'Đang làm việc' },
      { id: 5, empCode: 'CG-5', fullName: 'Người đã nghỉ', position: 'Trưởng cơ giới XN', complex: 'KOUN_MOM', status: 'Đã nghỉ việc' },
      { id: 6, empCode: 'TX-6', fullName: 'Tài xế kiêm đội trưởng', position: 'Tài xế', isTeamLeader: true, complex: 'KOUN_MOM', status: 'Đang làm việc' },
    ] as any);
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN', code: 'USR-001' } as any });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=managers']}><CGManagersManagementPage /></MemoryRouter>);
    await waitFor(() => expect(driverManagementApi.getUnits).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Phân công Người phụ trách' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByText('Chức vụ / Vai trò phụ trách')).toBeNull();
    expect(dialog.getByLabelText('Chức danh người phụ trách')).toHaveAttribute('readonly');
    fireEvent.click(dialog.getByLabelText('Phạm vi phân công'));
    fireEvent.click(await screen.findByText('Đơn vị DP2 (DP-2)', { exact: true }));
    fireEvent.click(dialog.getByLabelText('Nhân viên phụ trách cơ giới'));
    expect(await screen.findByText('CG-2 · Trưởng cơ giới XN · SĐT: 0901234567')).toBeVisible();
    expect(screen.queryByText(/TX-3 ·/)).toBeNull();
    expect(screen.queryByText('TX-6 · Tài xế · Đội trưởng quản lý')).toBeNull();
    expect(screen.queryByText('Người khác KLH', { exact: true })).toBeNull();
    expect(screen.queryByText('Người đã nghỉ', { exact: true })).toBeNull();
    fireEvent.click(screen.getByText('CG-2 · Trưởng cơ giới XN · SĐT: 0901234567'));
    expect(dialog.getByLabelText('Chức danh người phụ trách')).toHaveValue('Trưởng cơ giới XN');
    expect(dialog.getByLabelText('Số điện thoại người phụ trách')).toHaveValue('0901234567');
    expect(dialog.getByLabelText('Số điện thoại người phụ trách')).toHaveAttribute('readonly');
    fireEvent.change(dialog.getByLabelText('Số điện thoại người phụ trách'), { target: { value: '0900000000' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu Phân công' }));
    await waitFor(() => expect(driverManagementApi.updateUnit).toHaveBeenCalledWith(10, expect.objectContaining({ managerEmployeeId: 2, replaceExisting: false, expectedEmployeeId: null })));
    expect(apiService.createEmployee).not.toHaveBeenCalled();
    expect(apiService.updateEmployee).not.toHaveBeenCalled();
    expect(driverManagementApi.getManagers).not.toHaveBeenCalled();
    expect(driverManagementApi.endManagerAssignment).not.toHaveBeenCalled();
    expect(driverManagementApi.replaceManagerAssignment).not.toHaveBeenCalled();
  });

  it('clears the selected person on complex change and does not fall back to people from another complex', async () => {
    vi.mocked(catalogsApi.getCatalogs).mockResolvedValue([{ code: 'KOUN_MOM', name: 'Koun Mom', status: 'HOAT_DONG' }, { code: 'SNOUL', name: 'Snoul', status: 'HOAT_DONG' }] as any);
    vi.mocked(apiService.getEmployees).mockResolvedValue([{ id: 2, empCode: 'CG-2', fullName: 'Cán bộ Koun Mom', position: 'Trưởng cơ giới XN', complex: 'KOUN_MOM', phone: '0901234567', status: 'Đang làm việc' }] as any);
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN', code: 'USR-001' } as any });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=managers']}><CGManagersManagementPage /></MemoryRouter>);
    await waitFor(() => expect(apiService.getEmployees).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Phân công Người phụ trách' }));
    fireEvent.click(screen.getByLabelText('Khu liên hợp phân công'));
    fireEvent.click(await screen.findByText('Koun Mom (KOUN_MOM)', { exact: true }));
    fireEvent.click(screen.getByLabelText('Nhân viên phụ trách cơ giới'));
    fireEvent.click(await screen.findByText('Cán bộ Koun Mom', { exact: true }));
    expect(screen.getByLabelText('Chức danh người phụ trách')).toHaveValue('Trưởng cơ giới XN');
    fireEvent.click(screen.getByLabelText('Khu liên hợp phân công'));
    fireEvent.click(await screen.findByText('Snoul (SNOUL)', { exact: true }));
    expect(screen.getByLabelText('Chức danh người phụ trách')).toHaveValue('');
    expect(screen.getByLabelText('Số điện thoại người phụ trách')).toHaveValue('');
    fireEvent.click(screen.getByLabelText('Nhân viên phụ trách cơ giới'));
    expect(screen.queryByText('Cán bộ Koun Mom', { exact: true })).toBeNull();
    expect(screen.queryByText(/Thêm mới.*Cán bộ/)).toBeNull();
  });

  it('assigns the region owner and shows all its units, even without vehicles or their own manager', async () => {
    const complexCode = 'KOUN_MOM';
    const owner = { id: 40, code: 'XN-KM-LP', name: 'Khu vực Lumphat', complexCode, level: 'OWNER', status: 'ACTIVE', depots: [{ depotId: 4, depot: { name: 'Bãi Lumphat', active: true } }] };
    const teams = [
      { id: 41, parentId: 40, code: 'LP1', name: 'XN Chuối LP1', complexCode, level: 'TEAM', status: 'ACTIVE', regions: [{ code: 'DP', name: 'Daun Penh' }] },
      { id: 42, parentId: 40, code: 'LP2', name: 'XN Chuối LP2', complexCode, level: 'TEAM', status: 'ACTIVE' },
      { id: 43, parentId: 50, code: 'DP1', name: 'XN Chuối DP1', complexCode, level: 'TEAM', status: 'ACTIVE', regions: [{ code: 'DP', name: 'Daun Penh' }] },
    ];
    vi.mocked(catalogsApi.getCatalogs).mockImplementation(async type => (type === 'REGION' ? [
      { id: 'KM_LP', code: 'LP', name: 'Lumphat', parentCode: complexCode, status: 'HOAT_DONG' },
      { id: 'KM_DP', code: 'DP', name: 'Daun Penh', parentCode: complexCode, status: 'HOAT_DONG' },
    ] : [{ id: 'KM', code: complexCode, name: 'Koun Mom', status: 'HOAT_DONG' }]) as any);
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async filter => (filter?.level === 'OWNER' ? [owner] : teams) as any);
    vi.mocked(apiService.getEmployees).mockResolvedValue([
      { id: 2, empCode: 'CG-2', fullName: 'Cán bộ khu vực', position: 'Trưởng cơ giới XN', complex: complexCode, status: 'Đang làm việc' },
    ] as any);
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN' } as any });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=managers']}><CGManagersManagementPage /></MemoryRouter>);
    await screen.findByText(owner.name, { exact: true });
    fireEvent.click(screen.getByRole('button', { name: 'Phân công Người phụ trách' }));
    fireEvent.click(screen.getByLabelText('Khu vực phân công'));
    fireEvent.click(await screen.findByText('Lumphat', { exact: true }));
    fireEvent.click(screen.getByLabelText('Phạm vi phân công'));
    expect(await screen.findByText('XN Chuối LP1 (LP1)')).toBeVisible();
    expect(screen.queryByText('XN Chuối DP1 (DP1)')).toBeNull();
    fireEvent.click(screen.getByText('Toàn khu vực Lumphat (XN-KM-LP)'));
    expect(screen.getByText('2 đơn vị / xí nghiệp trực thuộc')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Nhân viên phụ trách cơ giới'));
    fireEvent.click(await screen.findByText('Cán bộ khu vực', { exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu Phân công' }));
    await waitFor(() => expect(driverManagementApi.updateUnit).toHaveBeenCalledWith(40, expect.objectContaining({ managerEmployeeId: 2 })));
    expect(driverManagementApi.updateUnit).toHaveBeenCalledTimes(1);
    const ownerRow = screen.getByText(owner.name, { exact: true }).closest('[data-testid="org-row"]')!;
    fireEvent.click(within(ownerRow as HTMLElement).getByTitle('Xem chi tiết'));
    const members = within(await screen.findByRole('region', { name: 'Đơn vị trong khu vực' }));
    expect(members.getByText('XN Chuối LP1')).toBeVisible();
    expect(members.getByText('XN Chuối LP2')).toBeVisible();
    expect(members.queryByText('XN Chuối DP1')).toBeNull();
  });

  const filterFixtures = () => {
    const complexes = [{ id: 'KM', code: 'KOUN_MOM', name: 'Koun Mom', status: 'HOAT_DONG' }, { id: 'NL', code: 'NAM_LAO', name: 'Nam Lào', status: 'HOAT_DONG' }];
    const regions = [
      { id: 'KM_LP', code: 'LP', name: 'Lumphat', parentCode: 'KOUN_MOM', status: 'HOAT_DONG' },
      { id: 'NL_LP', code: 'LP', name: 'Nam Lào A', parentCode: 'NAM_LAO', status: 'HOAT_DONG' },
      { id: 'KM_DP', code: 'DP', name: 'Daun Penh', parentCode: 'KOUN_MOM', status: 'HOAT_DONG' },
      { id: 'OLD', code: 'OLD', name: 'Khu vực đã ngưng', parentCode: 'KOUN_MOM', status: 'TAM_DUNG' },
    ];
    const units = [
      { id: 10, code: 'LP1', name: 'XN Chuối LP1'.normalize('NFD'), level: 'TEAM', complexCode: 'KOUN_MOM', status: 'ACTIVE', regions: [{ code: 'LP', name: 'Lumphat' }], responsibleEmployeeId: 1, responsibleEmployee: { id: 1, empCode: 'NV-001', phone: '0901 234 567', fullName: 'Nhân viên A', status: 'Đang làm việc' }, depots: [{ depotId: 3, depot: { name: 'Bãi chính', active: true } }, { depotId: 4, depot: { name: 'Bãi thứ hai', active: true } }] },
      { id: 11, code: 'LP2', name: 'Phạm vi trống', level: 'TEAM', complexCode: 'KOUN_MOM', status: 'ACTIVE', regions: [{ code: 'LP', name: 'Lumphat' }] },
      { id: 12, code: 'NL1', name: 'Phạm vi Nam Lào', level: 'TEAM', complexCode: 'NAM_LAO', status: 'ACTIVE', regions: [{ code: 'LP', name: 'Nam Lào A' }] },
      { id: 13, code: 'OLD', name: 'Phạm vi đã ngưng', level: 'TEAM', complexCode: 'KOUN_MOM', status: 'INACTIVE' },
    ];
    vi.mocked(catalogsApi.getCatalogs).mockImplementation(async type => (type === 'COMPLEX' ? complexes : regions) as any);
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async ({ level }: any = {}) => level === 'TEAM' ? units as any : []);
    vi.mocked(schedulingApi.locations).mockResolvedValue([
      { id: 3, code: 'D3', name: 'Bãi chính', complexCode: 'KOUN_MOM', active: true, regionName: 'LP' },
      { id: 4, code: 'D4', name: 'Bãi thứ hai', complexCode: 'KOUN_MOM', active: true, regionName: 'Lumphat', address: 'Đường nội bộ số 12'.normalize('NFD') },
      { id: 5, code: 'D5', name: 'Bãi DP', complexCode: 'KOUN_MOM', active: true, regionName: 'DP' },
      { id: 6, code: 'D6', name: 'Bãi đã ngưng', complexCode: 'KOUN_MOM', active: false, regionName: 'LP' },
    ] as any);
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN', code: 'USR-001' } as any });
  };

  it('lists and creates work locations only for non-enterprise units in the selected region', async () => {
    const complexCode = 'KOUN_MOM';
    const owner = { id: 40, code: 'XN-KM-DP', name: 'Daun Penh', complexCode, level: 'OWNER', status: 'ACTIVE' };
    const workUnit = { id: 41, code: 'CG-KM-CGTC-DP', name: 'CGTC DP', complexCode, parentId: 40, level: 'TEAM', unitType: 'DOI', status: 'ACTIVE' };
    const enterprise = { ...workUnit, id: 42, code: 'CG-KM-XN-CHUOI-DP1', name: 'XN Chuối DP1' };
    vi.mocked(driverManagementApi.getUnits).mockImplementation(async filter => (filter?.level === 'OWNER' ? [owner] : [workUnit, enterprise]) as any);
    vi.mocked(catalogsApi.getCatalogs).mockImplementation(async type => (type === 'COMPLEX'
      ? [{ id: 'KM', code: complexCode, name: 'Koun Mom', status: 'HOAT_DONG' }]
      : [{ id: 'DP', code: 'DP', name: 'Daun Penh', parentCode: complexCode, status: 'HOAT_DONG' }]) as any);
    vi.mocked(schedulingApi.locations).mockImplementation(async filter => (filter?.type === 'WORKSITE' ? [
      { id: 8, code: 'LV-1', name: 'Công trường đường nội bộ', complexCode, regionName: 'DP', enterpriseCode: workUnit.code, type: 'WORKSITE', active: true },
      { id: 9, code: 'LV-2', name: 'Lô của xí nghiệp', complexCode, regionName: 'DP', enterpriseCode: enterprise.code, type: 'WORKSITE', active: true },
    ] : [{ id: 10, code: 'B-1', name: 'Bãi của đơn vị', complexCode, type: 'DEPOT', active: true }]) as any);
    useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', code: 'USR-001' } as any });
    render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=complexes']}><CGManagersManagementPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /^Khu vực làm việc/ }));
    expect(await screen.findByText('Công trường đường nội bộ', { exact: true })).toBeVisible();
    expect(screen.queryByText('Lô của xí nghiệp')).toBeNull();
    expect(screen.queryByText('Bãi của đơn vị')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm khu vực làm việc' }));
    const dialog = within(screen.getByRole('dialog'));
    const unit = dialog.getByLabelText('Đơn vị của khu vực làm việc');
    expect(unit).toBeDisabled();
    fireEvent.click(dialog.getByLabelText('Khu vực của đơn vị làm việc'));
    fireEvent.click(await screen.findByText('Daun Penh', { exact: true }));
    fireEvent.click(unit);
    expect(screen.queryByText(/CG-KM-XN-CHUOI-DP1 ·/)).toBeNull();
    fireEvent.click(await screen.findByText('CG-KM-CGTC-DP · CGTC DP', { exact: true }));
    fireEvent.change(dialog.getByLabelText('Mã vị trí *'), { target: { value: 'LV-DP-TEST' } });
    fireEvent.change(dialog.getByLabelText('Tên khu vực làm việc *'), { target: { value: 'Đường từ cổng đến kho' } });
    fireEvent.change(dialog.getByLabelText('Địa chỉ / Chi tiết vị trí'), { target: { value: 'Đoạn cổng chính đến trạm trộn' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu khu vực làm việc' }));
    await waitFor(() => expect(schedulingApi.createLocation).toHaveBeenCalledWith(expect.objectContaining({
      code: 'LV-DP-TEST', type: 'WORKSITE', complexCode, regionName: 'DP', enterpriseCode: workUnit.code,
      address: 'Đoạn cổng chính đến trạm trộn',
    })));
  });
  const showFilters = async (tab = 'managers') => {
    filterFixtures();
    render(<MemoryRouter initialEntries={[`/danh-muc/co-cau-don-vi?tab=${tab}`]}><CGManagersManagementPage /></MemoryRouter>);
    await screen.findByText('Phạm vi trống', { exact: true });
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  };
  const pickFilter = async (label: string, name: string) => {
    fireEvent.click(screen.getByLabelText(label));
    fireEvent.click(await screen.findByText(name, { exact: true }));
  };

  it('excludes inactive scopes even if the API returns them, with one meaningful filter toolbar', async () => {
    await showFilters();
    expect(screen.queryByText('Phạm vi đã ngưng', { exact: true })).toBeNull();
    expect(screen.queryByLabelText('Tất cả trạng thái')).toBeNull();
    expect(driverManagementApi.getUnits).toHaveBeenCalledWith({ level: 'TEAM', status: 'ACTIVE' });
    const card = screen.getByRole('button', { name: 'Nhân sự phụ trách · 1' });
    await pickFilter('Lọc tình trạng phân công', 'Chưa phân công');
    expect(screen.getAllByTestId('org-row')).toHaveLength(2);
    expect(card).toHaveAccessibleName('Nhân sự phụ trách · 1');
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    expect(screen.getAllByTestId('org-row')).toHaveLength(3);
  });

  it('uses the region ID and its complex to avoid mixing identical region codes, then resets dependent filters', async () => {
    await showFilters();
    await pickFilter('Lọc Khu vực', 'Lumphat');
    expect(screen.getAllByTestId('org-row')).toHaveLength(2);
    expect(screen.queryByText('Phạm vi Nam Lào', { exact: true })).toBeNull();
    await pickFilter('Lọc Khu liên hợp', 'Nam Lào');
    expect(screen.getAllByTestId('org-row')).toHaveLength(1);
    expect(screen.getByLabelText('Lọc Khu vực')).toHaveValue('');
    expect(screen.getByText('Phạm vi Nam Lào', { exact: true })).toBeVisible();
  });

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

  it('normalizes Vietnamese search and clears tab-specific filters while keeping geographic context', async () => {
    await showFilters();
    await pickFilter('Lọc Khu liên hợp', 'Koun Mom');
    fireEvent.change(screen.getByLabelText('Tìm kiếm cơ cấu tổ chức'), { target: { value: 'Chuối LP1' } });
    expect(screen.getAllByTestId('org-row')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Nhân sự phụ trách · 1' })).toBeVisible();
    await pickFilter('Lọc tình trạng phân công', 'Đã phân công');
    fireEvent.click(screen.getByRole('button', { name: /Khu vực & Bãi xe/ }));
    expect(screen.getByLabelText('Tìm kiếm cơ cấu tổ chức')).toHaveValue('');
    expect(screen.queryByLabelText('Lọc tình trạng phân công')).toBeNull();
    expect(screen.getByLabelText('Lọc Khu liên hợp')).toHaveValue('Koun Mom');
    expect(screen.getAllByTestId('org-row')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /^Khu liên hợp/ }));
    expect(screen.queryByLabelText('Lọc Khu liên hợp')).toBeNull();
    expect(screen.getByLabelText('Lọc Mã / tên Khu liên hợp')).toBeVisible();
    expect(screen.getByLabelText('Lọc Ghi chú')).toBeVisible();
  });

  it('filters personnel by phone, employee ID and the address of any depot, and resets every field', async () => {
    await showFilters();
    fireEvent.change(screen.getByLabelText('Lọc SĐT người phụ trách'), { target: { value: '0901.234' } });
    fireEvent.change(screen.getByLabelText('Lọc Địa chỉ / nơi tập kết'), { target: { value: 'nội bộ số 12' } });
    expect(screen.getAllByTestId('org-row')).toHaveLength(1);
    await pickFilter('Lọc nhân sự phụ trách', 'Nhân viên A');
    expect(screen.getAllByTestId('org-row')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Lọc Địa chỉ / nơi tập kết'), { target: { value: 'Địa chỉ không tồn tại' } });
    expect(screen.queryAllByTestId('org-row')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    expect(screen.getByLabelText('Lọc SĐT người phụ trách')).toHaveValue('');
    expect(screen.getByLabelText('Lọc Địa chỉ / nơi tập kết')).toHaveValue('');
    expect(screen.getByLabelText('Lọc nhân sự phụ trách')).toHaveValue('');
    expect(screen.getAllByTestId('org-row')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Tìm kiếm cơ cấu tổ chức'), { target: { value: 'nội bộ số 12' } });
    expect(screen.getAllByTestId('org-row')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Tìm kiếm cơ cấu tổ chức'), { target: { value: '0901234' } });
    expect(screen.getAllByTestId('org-row')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Tìm kiếm cơ cấu tổ chức'), { target: { value: '0901.234' } });
    expect(screen.getAllByTestId('org-row')).toHaveLength(1);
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
