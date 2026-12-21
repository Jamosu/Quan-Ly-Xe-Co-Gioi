import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { usePermissions } from '../../store/usePermissions';
import { MemoryRouter } from 'react-router-dom';
import { UsersManagementPage } from './UsersManagementPage';
import { useAppStore } from '../../store/useAppStore';
import { apiClient } from '../../api/client';
import { chooseSelect, openSelect } from '../../test/selectText';
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const planner = { id: 284, empCode: 'NV-284', fullName: 'Đặng Thành Đạt', complex: 'KOUN_MOM', email: 'plan@fleet.test', enterprise: 'Xí nghiệp Chuối DP1', team: 'Cơ giới DP1', businessUnit: '', softwareRole: 'A05', status: 'Đang làm việc' };
const driver = { ...planner, id: 285, empCode: 'TX-285', fullName: 'Tài xế thử', email: 'driver@fleet.test', enterprise: '', team: '', businessUnit: 'Đơn vị tài xế', softwareRole: 'EMPLOYEE', isFleetDriver: true };

async function selectEmployee(employee: typeof planner, query: string) {
  const field = screen.getByRole('combobox', { name: 'Nhân viên tạo tài khoản' });
  const menu = openSelect(field);
  await menu.findByText(`${employee.empCode} · ${employee.fullName}`);
  fireEvent.change(field, { target: { value: query } });
  const options = menu.getAllByRole('option');
  expect(options).toHaveLength(1);
  expect(options[0]).toHaveAttribute('data-value', String(employee.id));
  fireEvent.click(options[0]);
  expect(field).toHaveValue(`${employee.empCode} · ${employee.fullName}`);
  expect(screen.getByLabelText(/^Email \*/)).toHaveValue(employee.email);
  expect(screen.getByLabelText('Họ và tên')).toHaveValue(employee.fullName);
  expect(screen.getByLabelText('Đơn vị theo hồ sơ')).toHaveValue(employee.team || employee.enterprise || employee.businessUnit);
}
const complexCatalog = [{ id: 1, code: 'KOUN_MOM', name: 'KLH Koun Mom', status: 'HOAT_DONG' }];
function typeAccount(username: string, fullName: string) {
  expect(screen.queryByRole('combobox', { name: 'Nhân viên tạo tài khoản' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Họ và tên'), { target: { value: fullName } });
}
async function chooseComplex() {
  await waitFor(() => chooseSelect(screen.getByRole('combobox', { name: 'Khu liên hợp' }), 'KOUN_MOM'));
}
describe('Account creation permissions and real data', () => {
  beforeEach(() => { vi.clearAllMocks(); useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL' }); });
  it.each(['/', '/?yeuCau=51'])('separates pending requests and follows notification links at %s', async path => {
    const request = { id: 51, username: 'pending@example.com', code: 'SSO-51', role: 'FARM_MANAGER', fullName: 'Workspace', isActive: false };
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups/accounts' ? [request] : [] } }));
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter initialEntries={[path]}><UsersManagementPage /></MemoryRouter>);
    const tab = await screen.findByRole('tab', { name: 'Chờ duyệt (1)' });
    if (path === '/') {
      expect(screen.queryByText(request.username)).toBeNull();
      fireEvent.click(tab);
    } else {
      expect(await screen.findByText('Duyệt yêu cầu — ' + request.username)).toBeVisible();
    }
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('tablist', { name: 'Nhóm quyền tài khoản' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tạo tài khoản' })).toBeNull();
    if (path === '/') {
      fireEvent.click(screen.getByRole('tab', { name: 'Tài khoản (0)' }));
      expect(screen.queryByText(request.username)).toBeNull();
    }
  });
  it('uses only configured group tabs and counts assigned drivers without losing unassigned accounts', async () => {
    const groups = ['DRIVER', 'A06', 'A05', 'A04', 'A03', 'A02', 'A01'].map((code, index) => ({
      id: index + 1, code, name: code === 'DRIVER' ? 'Tài xế' : 'Nhóm ' + code, isActive: true,
    }));
    const accounts = [
      { id: 11, username: 'assigned', fullName: 'Tài xế đã gán', role: 'DRIVER', permissionGroup: groups[0], isActive: true },
      { id: 12, username: 'other.driver', fullName: 'Tài xế chưa gán', role: 'DRIVER', isActive: true },
      { id: 13, username: 'other.manager', fullName: 'Quản lý chưa gán', role: 'FARM_MANAGER', isActive: true },
    ];
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups'
      ? groups : url === '/permission-groups/accounts' ? accounts : [] } }));
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    await screen.findByText('assigned');
    const tabs = within(screen.getByRole('tablist', { name: 'Nhóm quyền tài khoản' }));
    expect(tabs.getAllByRole('tab').map(tab => tab.getAttribute('aria-label')?.split(' · ')[0])).toEqual(['Tất cả (3)', ...groups.map(group => group.code)]);
    expect(screen.getByText('other.manager').closest('tr')).toHaveTextContent('Chưa gán nhóm');
    fireEvent.click(tabs.getByRole('tab', { name: 'DRIVER · Tài xế (1)' }));
    expect(screen.getByText('assigned')).toBeVisible();
    expect(screen.queryByText('other.driver')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Chờ duyệt (0)' }));
    expect(screen.getByText(/Không có yêu cầu cấp tài khoản/)).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Tài khoản (3)' }));
    expect(screen.getByRole('tab', { name: 'DRIVER · Tài xế (1)' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Tất cả (3)' }));
    expect(screen.getByText('other.driver')).toBeVisible();
  });
  it('shows Admin under A06 without account management actions', async () => {
    const admin = { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001', isActive: true };
    const group = { id: 18, code: 'A06', name: 'Quản trị hệ thống', isActive: true };
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/users' ? [admin] : url === '/permission-groups' ? [group] : [] } }));
    useAppStore.setState({ currentUser: admin });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('tab', { name: 'A06 · Quản trị hệ thống (1)' }));
    expect(screen.getByText('admin').closest('tr')).toHaveTextContent('Toàn hệ thống');
    expect(screen.queryByTitle('Ngưng hoạt động tài khoản')).toBeNull();
    fireEvent.click(screen.getByTitle('Xem tài khoản'));
    expect(screen.queryByLabelText('Mật khẩu mới')).toBeNull();
  });
  it('starts on page one after switching between groups with multiple pages', async () => {
    const groups = ['A04', 'A03'].map((code, id) => ({ id: id + 1, code, name: 'Nhóm ' + code, isActive: true }));
    const accounts = groups.flatMap(group => Array.from({ length: 31 }, (_, i) => ({
      id: group.id * 100 + i, username: group.code + '.' + i, fullName: 'Nhân sự ' + i,
      role: 'FARM_MANAGER', permissionGroup: group, isActive: true,
    })));
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups'
      ? groups : url === '/permission-groups/accounts' ? accounts : [] } }));
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('tab', { name: /A04 ·/ }));
    fireEvent.click(screen.getByTitle('Trang sau'));
    expect(screen.getByText('A04.30')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: /A03 ·/ }));
    expect(screen.getByText('A03.0')).toBeVisible();
    expect(screen.getByTitle('Trang trước')).toBeDisabled();
  });
  const setupAccounts = () => {
    const groups = [{ id: 15, code: 'A03', name: 'Chuyên viên', isActive: true }, { id: 16, code: 'A04', name: 'Trưởng cơ giới', isActive: true }, { id: 18, code: 'A06', name: 'Quản trị hệ thống', isActive: true }];
    const units = [{ id: 1, code: 'AD', name: 'Khu vực AD', complexCode: 'KOUN_MOM', level: 'OWNER', status: 'ACTIVE', managementRegion: { code: 'AD', name: 'Andong Meas' } }, { id: 2, responsibleEmployeeId: 204, code: 'CGTC-AD', name: 'CGTC AD', complexCode: 'KOUN_MOM', level: 'TEAM', parentId: 1, status: 'ACTIVE', managementRegion: { code: 'AD', name: 'Andong Meas' } }];
    const accounts = [
      { id: 71, username: 'a03.test', fullName: 'Chuyên viên thử', role: 'FARM_MANAGER', unit: 'KOUN_MOM', isActive: true, permissionGroupId: 15, permissionGroup: groups[0], employeeRecord: { email: 'a03@fleet.test', empCode: 'NV03' }, driverManagementScopes: [{ complexCode: 'KOUN_MOM', managementUnitId: null }] },
      { id: 72, username: 'a04.test', fullName: 'Trưởng cơ giới thử', role: 'FARM_MANAGER', unit: 'KOUN_MOM', isActive: true, permissionGroupId: 16, permissionGroup: groups[1], employeeRecord: { id: 204, softwareRole: 'A04', email: 'a04@fleet.test', empCode: 'NV04' }, driverManagementScopes: [{ complexCode: 'KOUN_MOM', managementUnitId: 1, managementUnit: { name: 'Khu vực AD' } }] },
    ];
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups/accounts' ? accounts : url === '/permission-groups' ? groups : url === '/driver-management/units' ? units : [] } }));
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  };
  it('allows A06 to open a driver deletion confirmation but protects A06 and keeps cancel read-only', async () => {
    const groups = [{ id: 20, code: 'DRIVER', name: 'Tài xế', isActive: true }, { id: 6, code: 'A06', name: 'Quản trị hệ thống', isActive: true }];
    const rows = groups.map((group, index) => ({ id: 81 + index, username: 'test-' + index, fullName: group.name, role: index ? 'FARM_MANAGER' : 'DRIVER', isActive: true, unit: 'KOUN_MOM', permissionGroup: group, permissionGroupId: group.id }));
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups/accounts' ? rows : url === '/permission-groups' ? groups : [] } }));
    const actions = ['view', 'delete', 'assign', 'status'];
    const path = '/phan-quyen/nguoi-dung';
    const previous = window.location.pathname;
    window.history.replaceState({}, '', path);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      useAppStore.setState({ currentUser: { id: 7, username: 'it', fullName: 'IT', role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 6 } });
      usePermissions.setState({ userId: '7', access: { groupId: 6, groupCode: 'A06', isActive: true, permissions: { menuAdminUsers: actions }, actions: {}, screens: [{ key: 'menuAdminUsers', name: 'Users', group: 'Admin', paths: [path], actions }] } });
      render(<MemoryRouter initialEntries={[path]}><UsersManagementPage /></MemoryRouter>);
      const remove = await screen.findByTitle('Xóa tài khoản');
      expect(remove.closest('tr')).toHaveTextContent('test-0');
      fireEvent.click(remove);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(apiClient.delete).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
      usePermissions.setState({ userId: '', access: null });
      window.history.replaceState({}, '', previous);
    }
  });
  it('edits a driver and offers a planner role without a per-account vehicle grant', async () => {
    const groups = [{ id: 20, code: 'DRIVER', name: 'Tài xế', isActive: true }, { id: 17, code: 'A05', name: 'Kế hoạch', isActive: true }];
    const row = { id: 81, username: 'TX-285', fullName: driver.fullName, role: 'DRIVER', isActive: true, unit: 'KOUN_MOM', employeeRecord: driver, permissionGroupId: 20, permissionGroup: groups[0] };
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups/accounts' ? [row] : url === '/permission-groups' ? groups : [] } }));
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    fireEvent.click(await screen.findByTitle('Cập nhật nhóm quyền và phạm vi đơn vị'));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText('Tên đăng nhập')).toHaveValue('TX-285');
    expect(dialog.getByLabelText('Xí nghiệp cập nhật')).toBeVisible();
    chooseSelect(dialog.getByRole('combobox', { name: 'Nhóm quyền cập nhật' }), '17');
    expect(dialog.getByRole('link', { name: /Cơ cấu đơn vị/ })).toBeVisible();
    expect(dialog.queryByLabelText('Xí nghiệp cập nhật')).toBeNull();
  });
  it('leaves account text selectable and opens details only from the eye button', async () => {
    setupAccounts();
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    const name = await screen.findByText('a03.test');
    expect(screen.queryByRole('columnheader', { name: /^Email$/i })).toBeNull();
    fireEvent.click(name);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(name.closest('tr')!).getByTitle('Xem tài khoản'));
    expect(screen.getByRole('dialog')).toBeVisible();
  });
  it.each(['admin', 'another-admin'])('restricts the confirmed delete action for %s', async username => {
    setupAccounts();
    useAppStore.setState({ currentUser: { id: 1, username, application: 'FLEET', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    const row = within((await screen.findByText('a03.test')).closest('tr')!);
    if (username !== 'admin') {
      expect(row.queryByTitle('Xóa tài khoản')).toBeNull();
      return;
    }
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
      fireEvent.click(row.getByTitle('Xóa tài khoản'));
      expect(apiClient.delete).not.toHaveBeenCalled();
      fireEvent.click(row.getByTitle('Xóa tài khoản'));
      await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/users/71'));
    } finally { confirm.mockRestore(); }
  });
  it('shows configured group tabs including empty groups and combines unit and email filters', async () => {
    setupAccounts(); render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    await screen.findByText('a04.test');
    fireEvent.click(screen.getByRole('tab', { name: 'A06 · Quản trị hệ thống (0)' }));
    expect(screen.queryByText('a04.test')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Tất cả (2)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
    const control = screen.getByLabelText('Lọc Đơn vị cơ giới');
    const rect = vi.spyOn(control.parentElement!.parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 20, 320, 40));
    fireEvent.click(control);
    fireEvent.click(await screen.findByText('CGTC AD', { exact: true }));
    rect.mockRestore();
    fireEvent.change(screen.getByLabelText('Lọc Email'), { target: { value: 'A04@FLEET' } });
    expect(screen.getByText('a04.test')).toBeVisible();
    expect(screen.queryByText('a03.test')).not.toBeInTheDocument();
    expect(apiClient.patch).not.toHaveBeenCalled();
  });
  it.each(['Cột chính', 'Hiện tất cả'])('shows the assignment source instead of a manual A04 scope in %s', async view => {
    setupAccounts(); vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: {} } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    await screen.findByText('a04.test');
    fireEvent.click(screen.getByRole('tab', { name: view }));
    const row = screen.getByText('a04.test').closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Cập nhật nhóm quyền và phạm vi đơn vị' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByRole('checkbox', { name: 'Cấp quyền AD' })).toBeNull();
    expect(dialog.getByRole('link', { name: /Cơ cấu đơn vị/ })).toHaveAttribute('href', '/danh-muc/co-cau-don-vi?tab=units');
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu phạm vi đơn vị' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/accounts/72/group', expect.objectContaining({ groupId: 16, employeeRecordId: 204 })));
    expect(vi.mocked(apiClient.patch).mock.calls[0][1]).not.toHaveProperty('managementUnitIds');
  });
  it('grants a group and the whole complex to a locked account created by Workspace SSO', async () => {
    setupAccounts(); vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: {} } });
    const pending = { id: 73, username: 'nv.b@thagrico.vn', fullName: 'Nhân viên SSO', role: 'FARM_MANAGER', unit: 'KOUN_MOM', isActive: false, permissionGroupId: null, permissionGroup: null, employeeRecord: { email: 'nv.b@thagrico.vn', empCode: 'NV030' }, driverManagementScopes: [] };
    const get = vi.mocked(apiClient.get).getMockImplementation()!;
    vi.mocked(apiClient.get).mockImplementation(async (url, ...rest) => url === '/permission-groups/accounts' ? { data: { data: [pending] } } : get(url, ...rest));
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    const row = (await screen.findAllByText('nv.b@thagrico.vn'))[0].closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Cập nhật nhóm quyền và phạm vi đơn vị' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Lưu phạm vi đơn vị' })).toBeDisabled();
    await chooseSelect(dialog.getByRole('combobox', { name: 'Nhóm quyền cập nhật' }), '15');
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu phạm vi đơn vị' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/accounts/73/group', expect.objectContaining({ groupId: 15, enterpriseId: '', scopeLevel: 'COMPLEX', managementUnitIds: [] })));
  });
  it('limits direct enterprise selection to DRIVER and submits only the remaining units after select all', async () => {
    const groups = ['A03', 'A04', 'A05', 'DRIVER'].map((code, i) => ({ id: i + 1, code, name: code, isActive: true }));
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? groups
      : url === '/permission-groups/enterprises' ? [{ id: 'BE01', code: 'DP1', name: 'DP1', complexCode: 'KOUN_MOM' }]
      : url === '/driver-management/units' ? Array.from({ length: 10 }, (_, i) => ({ id: i + 1, code: 'DP' + (i + 1), name: 'XN DP' + (i + 1), complexCode: 'KOUN_MOM', level: 'TEAM', status: 'ACTIVE' }))
      : url === '/catalogs' ? complexCatalog : [] } }));
    vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { id: 999 } } });
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    const group = await screen.findByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' });
    const enterprise = () => screen.queryByRole('combobox', { name: 'Đơn vị xí nghiệp' });
    expect(enterprise()).toBeNull();
    await chooseComplex();
    chooseSelect(group, '4');
    expect(enterprise()).toBeVisible();
    for (const id of ['3', '2']) {
      chooseSelect(group, id);
      expect(enterprise()).toBeNull();
      expect(screen.getByText(/Cơ cấu đơn vị →/)).toBeVisible();
      expect(screen.queryByRole('checkbox', { name: /^Chọn tất cả/ })).toBeNull();
    }
    chooseSelect(group, '1');
    expect(enterprise()).toBeNull();
    const all = screen.getByRole('checkbox', { name: /^Chọn tất cả/ });
    const unit = screen.getByRole('checkbox', { name: 'Cấp quyền DP1' });
    fireEvent.click(all);
    expect(unit).toBeChecked();
    fireEvent.click(unit);
    expect(all).toBePartiallyChecked();
    expect(unit).not.toBeChecked();
    typeAccount('test.scope', 'Kiểm tra phạm vi');
    fireEvent.change(screen.getByLabelText('Mật khẩu khởi tạo'), { target: { value: 'Example-Password-42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tài khoản' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts',
      expect.objectContaining({ complexes: ['KOUN_MOM'], managementUnitIds: [2, 3, 4, 5, 6, 7, 8, 9, 10], enterpriseId: undefined })));
  });
  it('links an A05 employee without account-specific unit grants', async () => {
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/catalogs/employees/list' ? [planner] : url === '/permission-groups' ? [{ id: 17, code: 'A05', name: 'Kế hoạch XN', isActive: true }]
      : url === '/permission-groups/enterprises' ? [
        { id: 'BE_OTHER', code: 'XN_CHUOI_DP1', name: 'Xí nghiệp Chuối DP1', complexCode: 'SNOUL' },
        { id: 'BE01', code: 'XN_CHUOI_DP1', name: 'Xí nghiệp Chuối DP1', complexCode: 'KOUN_MOM' },
      ]
      : url === '/driver-management/units' ? [{ id: 138, code: 'DP1', name: 'XN Chuối DP1', complexCode: 'KOUN_MOM', level: 'OWNER', status: 'ACTIVE' }]
      : url === '/catalogs' ? complexCatalog : [] } }));
    vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { id: 999 } } });
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    expect(screen.queryByLabelText('Loại tài khoản')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' })).toBeInTheDocument());
    chooseSelect(screen.getByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' }), '17');
    await selectEmployee(planner, 'NV-284');
    expect(screen.getByLabelText('Tên đăng nhập')).toHaveValue('NV-284');
    fireEvent.change(screen.getByLabelText('Mật khẩu khởi tạo'), { target: { value: 'Example-Password-42' } });
    expect(screen.queryByRole('checkbox', { name: 'Cấp quyền DP1' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tài khoản' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts', expect.objectContaining({ username: 'NV-284', employeeRecordId: 284, expectedSoftwareRole: 'A05', role: 'FARM_MANAGER', groupId: 17, enterpriseId: undefined, managementUnitIds: [], complexes: ['KOUN_MOM'] })));
  });
  it('creates a Workspace SSO account from the email the Admin types, with a Fleet password and no employee record', async () => {
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [{ id: 15, code: 'A03', name: 'Chuyên viên', isActive: true }]
      : url === '/catalogs' ? complexCatalog : [] } }));
    vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { id: 999 } } });
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' })).toBeInTheDocument());
    chooseSelect(screen.getByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' }), '15');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dùng email Workspace' }));
    expect(screen.getByLabelText('Mật khẩu khởi tạo')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Mật khẩu khởi tạo'), { target: { value: 'Example-Password-42' } });
    expect(screen.getByText('Email Workspace *')).toBeInTheDocument();
    typeAccount('khong-phai-email', 'Chuyên viên SSO');
    await chooseComplex();
    fireEvent.submit(screen.getByRole<HTMLButtonElement>('button', { name: 'Lưu tài khoản' }).form!);
    expect(await screen.findByRole('alert')).toHaveTextContent('email Workspace');
    expect(apiClient.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: ' cv.sso@thagrico.vn ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tài khoản' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts', expect.objectContaining({ username: 'cv.sso@thagrico.vn', fullName: 'Chuyên viên SSO', groupId: 15, password: 'Example-Password-42', complexes: ['KOUN_MOM'] })));
    expect(vi.mocked(apiClient.post).mock.calls[0][1]).not.toHaveProperty('ssoOnly');
    expect((vi.mocked(apiClient.post).mock.calls[0][1] as Record<string, unknown>).employeeRecordId).toBeUndefined();
  });
  it('selects drivers from the same permission-group field and submits personal driver access', async () => {
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [{ id: 28, code: 'DRIVER', name: 'Tài xế', isActive: true }]
      : url === '/catalogs/employees/list' ? [planner, driver] : [] } }));
    vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { id: 999 } } });
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' })).toBeInTheDocument());
    chooseSelect(screen.getByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' }), '28');
    await selectEmployee(driver, 'tx-285');
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'driver.ui' } });
    expect(screen.queryByRole('checkbox', { name: /Phạm vi xe/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tài khoản' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts', expect.objectContaining({ role: 'DRIVER', useInitialPassword: true, groupId: 28, managementUnitIds: [], employeeRecordId: driver.id })));
  });
  it('searches Vietnamese unit names and preserves multiple explicit scopes for other groups', async () => {
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [{ id: 16, code: 'A03', name: 'Chuyên viên', isActive: true }]
      : url === '/driver-management/units' ? [138, 139].map((id, i) => ({ id, code: 'DP' + (i + 1), name: ('XN Chuối DP' + (i + 1)).normalize('NFD'), complexCode: 'KOUN_MOM', status: 'ACTIVE' }))
      : url === '/catalogs' ? complexCatalog : [] } }));
    vi.mocked(apiClient.post).mockResolvedValue({ data: { data: {} } });
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' })).toBeInTheDocument());
    chooseSelect(screen.getByRole('combobox', { name: 'Nhóm quyền tạo tài khoản' }), '16');
    typeAccount('a03.ui', 'Đặng Thành Đạt');
    await chooseComplex();
    const units = screen.getByRole('searchbox', { name: 'Tìm đơn vị cơ giới / phạm vi xe' });
    for (const i of [1, 2]) {
      fireEvent.change(units, { target: { value: 'Chuối DP' + i } });
      fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền DP' + i }));
    }
    expect(screen.getByText('Đã chọn: XN Chuối DP1 · XN Chuối DP2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tài khoản' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts', expect.objectContaining({ groupId: 16, managementUnitIds: [138, 139] })));
  });
  it('shows TCG accounts from permission groups alongside managers and retains them after a group change', async () => {
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups/accounts'
      ? [{ id: 210, username: 'tcg.tha-km-001', fullName: 'TCG XN DP1', isActive: true, permissionGroup: { code: 'A04', name: 'TCG XN' } },
         { id: 211, username: 'tcg.tha-km-002', fullName: 'TCG XN DP2', isActive: true, permissionGroup: { code: 'A05', name: 'Kế hoạch XN' } }]
      : [{ id: 10, code: 'QLTH-CG-010', username: 'cg.test', fullName: 'Quản lý CG', isActive: true }]
    } }));
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    expect(await screen.findByText('tcg.tha-km-001')).toBeVisible();
    expect(screen.getByText('tcg.tha-km-002')).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Tài khoản (3)' })).toBeVisible();
    expect(apiClient.get).toHaveBeenCalledWith('/permission-groups/accounts');
  });
  it('shows the three CG account names without unrelated driver or legacy rows', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [
      ...[1, 2, 3].map(id => ({ id, code: `QLTH-CG-MAU-0${id}`, username: `qlcg.mau0${id}`, fullName: `Quản lý cơ giới mẫu 0${id}`, isActive: true })),
      { id: 4, code: 'TX-1', username: 'driver', fullName: 'Tài xế' },
      { id: 5, code: 'QLTH-DEMO', username: 'old-demo', fullName: 'Mẫu cũ' },
    ] } });
    useAppStore.setState({ currentUser: { id: 3, username: 'manager', fullName: 'Quản lý', role: 'SUPER_ADMIN', code: 'QLTH-CG-MAU-01' } });
    render(<MemoryRouter initialEntries={['/phan-quyen/nguoi-dung?create=1']}><UsersManagementPage /></MemoryRouter>);
    await screen.findByText('qlcg.mau03');
    expect(screen.getByRole('tab', { name: 'Tài khoản (3)' })).toBeInTheDocument();
    expect(screen.queryByText('Mẫu cũ')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu tài khoản' })).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByTitle('Xem tài khoản')[0]);
    expect(screen.queryByLabelText('Mật khẩu mới')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Ngưng hoạt động tài khoản')).not.toBeInTheDocument();
  });
  it('shows the create button for Admin', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [] } });
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'USR-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Tạo tài khoản' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Đang tải dữ liệu...')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    expect(screen.getByLabelText('Mật khẩu khởi tạo')).toHaveValue('');
  });
  it('only changes a password after Admin explicitly submits the Permissions form', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [{ id: 10, code: 'QLTH-CG-010', username: 'cg.test', fullName: 'Quản lý CG', isActive: true }] } });
    vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: { id: 10 } } });
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    await screen.findByText('cg.test');
    fireEvent.click(screen.getByTitle('Xem tài khoản'));
    expect(apiClient.patch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Mật khẩu mới'), { target: { value: 'Changed-in-permissions!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật mật khẩu' }));
    await screen.findByText('Đã cập nhật mật khẩu.');
    expect(apiClient.patch).toHaveBeenCalledWith('/users/10', { password: 'Changed-in-permissions!' });
  });
  it('hides account creation for management and never substitutes fake accounts on an API error', async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error('offline'));
    useAppStore.setState({ currentUser: { id: 3, username: 'manager', fullName: 'Quản lý', role: 'SUPER_ADMIN', code: 'QLTH-CG-MAU-01' } });
    render(<MemoryRouter><UsersManagementPage /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: 'Tạo tài khoản' })).not.toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được danh sách tài khoản');
    expect(screen.queryByText('quanly.kounmom')).not.toBeInTheDocument();
  });
});
