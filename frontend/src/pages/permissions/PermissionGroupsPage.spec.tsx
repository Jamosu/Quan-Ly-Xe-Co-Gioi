import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GPS_KMZ_UPLOAD, PERMISSION_ACTIONS, PERMISSION_SCREENS } from '../../../../backend/src/permissions/permission-catalog';
import { PermissionGroupsPage } from './PermissionGroupsPage';
import { fleetNavigation } from '../../config/fleetNavigation';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { apiClient } from '../../api/client';
import { chooseSelect } from '../../test/selectText';
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

describe('Danh mục nhóm nhân sự và chọn quyền hàng loạt', () => {
  const codes = ['REPAIR_STAFF', 'DRIVER', 'A06', 'A05', 'A04', 'A03', 'A02', 'A01'];
  const renderGroups = (delegated = false, reports = false, fullCatalog = false) => {
    const groups = ['CUSTOM', ...codes].map((code, i) => ({
      id: i + 1, code, name: 'Nhóm ' + code, isActive: true, _count: { users: i },
      permissions: { dashboard: ['view'] },
    }));
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? groups : [] } }));
    vi.mocked(apiClient.patch).mockReset().mockImplementation(async () => ({ data: {} }));
    useAppStore.setState({ currentUser: {
      id: 1, username: 'test', fullName: 'Test', role: delegated ? 'FARM_MANAGER' : 'SUPER_ADMIN',
      code: delegated ? 'TEST' : 'ADMIN-001', permissionGroupId: delegated ? 9 : null,
    } });
    const keys = ['dashboard', 'workplace', 'catalogs', 'menuCatalogJobs', 'menuGpsOffline'];
    if (reports) keys.push('reports', 'menuReportDaily', 'operationalReports', 'diaryCompliance', 'vehicleFuelReport');
    if (delegated) keys.push('menuAdminGroups');
    const screens = PERMISSION_SCREENS.filter(item => fullCatalog || keys.includes(item.key))
      .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
    usePermissions.setState({ userId: '1', access: {
      groupId: delegated ? 9 : null, isActive: true, screens, actions: PERMISSION_ACTIONS,
      permissions: delegated ? { menuAdminGroups: ['view', 'edit'], menuCatalogJobs: ['view', 'edit'], workplace: ['view'] } : null,
    } });
    render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  };
  const editGroup = async () => fireEvent.click(within(await screen.findByRole('row', { name: /Nhóm A03/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  const selectAll = (label: string) => screen.getByRole('button', { name: 'Chọn tất cả quyền trong ' + label });

  it('keeps all menu titles in sidebar order for the repair staff group', async () => {
    renderGroups(false, false, true);
    const row = await screen.findByRole('row', { name: /Nhóm REPAIR_STAFF/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Chỉnh sửa' }));
    const menuTitles = Array.from(screen.getByRole('dialog').querySelectorAll('section[aria-label] h3'), title => title.textContent);
    const navTitles = fleetNavigation(() => true).flatMap(group => group.path ? [group.title] : (group.children ?? []).map(item => item.label));
    expect(menuTitles.filter(title => title && navTitles.includes(title))).toEqual(navTitles);
  });

  it('counts Fleet Admin with A06 and keeps its membership read-only', async () => {
    const group = { id: 18, code: 'A06', name: 'Quản trị hệ thống', isActive: true, _count: { users: 1 }, permissions: {} };
    const admin = { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001', isActive: true };
    const member = { ...admin, id: 2, username: 'tech', fullName: 'IT', role: 'FARM_MANAGER', permissionGroupId: 18, permissionGroup: group, driverManagementScopes: [] };
    vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/users'
      ? [admin, { ...admin, id: 3, code: 'QLTH-CG-01' }] : url === '/permission-groups/accounts' ? [member] : url === '/permission-groups' ? [group] : [] } }));
    useAppStore.setState({ currentUser: admin });
    render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
    expect(await screen.findByText('2 tài khoản')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Tài khoản & Nhóm quyền' }));
    const row = screen.getByText('admin').closest('tr')!;
    expect(row).toHaveTextContent('Quản trị hệ thống');
    expect(row).not.toHaveTextContent('Gán nhóm');
    expect(row).not.toHaveTextContent('Quyền cá nhân');
    expect(screen.getByText('tech').closest('tr')).toHaveTextContent('Gán nhóm');
  });

  it('shows the eight personnel groups first with live account counts and keeps other groups accessible', async () => {
    renderGroups();
    await screen.findByText('Nhóm A01');
    expect(screen.getAllByText(/^Nhóm /, { selector: 'b' }).map(row => row.textContent)).toEqual(codes.map(code => 'Nhóm ' + code));
    expect(screen.getByText('Nhóm A03').parentElement).toHaveTextContent('6 tài khoản');
    fireEvent.click(screen.getByLabelText('Hiện cả 1 nhóm khác'));
    fireEvent.click(screen.getByText('Nhóm CUSTOM'));
    expect(screen.queryByRole('button', { name: /Chọn tất cả quyền/ })).toBeNull();
    expect(screen.getByLabelText('Tìm menu hoặc thao tác')).toBeEnabled();
  });

  it('selects one folded section, undoes, then saves just the matching menu and required parent', async () => {
    renderGroups();
    await editGroup();
    fireEvent.click(selectAll('Danh mục'));
    expect(screen.getByText('9/10 quyền đã chọn')).toBeVisible();
    expect(apiClient.patch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
    expect(screen.getByText('1/10 quyền đã chọn')).toBeVisible();
    const search = screen.getByLabelText('Tìm menu hoặc thao tác');
    fireEvent.change(search, { target: { value: 'không có menu này' } });
    expect(screen.queryByRole('button', { name: /Chọn tất cả quyền/ })).toBeNull();
    const jobs = PERMISSION_SCREENS.find(item => item.key === 'menuCatalogJobs')!;
    fireEvent.change(search, { target: { value: jobs.name } });
    fireEvent.click(selectAll('Công việc'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/7', expect.objectContaining({
      permissions: { dashboard: ['view'], catalogs: ['view'], menuCatalogJobs: jobs.actions },
    })));
  });

  it('groups the compliance card under its real menu and selects no other report', async () => {
    renderGroups(false, true);
    await editGroup();
    const label = 'Hiệu quả, năng suất & nhu cầu';
    fireEvent.change(screen.getByLabelText('Tìm menu hoặc thao tác'), { target: { value: 'Báo cáo' } });
    const menu = screen.getByRole('region', { name: label });
    expect(within(menu).getByText('Tuân thủ nhập liệu')).toBeVisible();
    expect(screen.queryByText('Tuân thủ nhập liệu (BC07)')).toBeNull();
    fireEvent.click(selectAll(label));
    const actions = within(menu).getAllByRole('checkbox');
    expect(actions).toHaveLength(6);
    actions.forEach(action => expect(action).toBeChecked());
    expect(screen.getByRole('checkbox', { name: /Báo cáo ngày tổng hợp:/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/7', expect.objectContaining({
      permissions: { dashboard: ['view'], operationalReports: ['view', 'export'], diaryCompliance: ['view', 'create', 'edit', 'export'] },
    })));
  });

  it('still finds BC07 by code and leaves the general report actions unchanged when filtered', async () => {
    renderGroups(false, true);
    await editGroup();
    fireEvent.change(screen.getByLabelText('Tìm menu hoặc thao tác'), { target: { value: 'BC07' } });
    expect(screen.getByText('Hiệu quả, năng suất & nhu cầu')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Chọn tất cả quyền trong Báo cáo' })).toBeNull();
    fireEvent.click(selectAll('Hiệu quả, năng suất & nhu cầu'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/7', expect.objectContaining({
      permissions: { dashboard: ['view'], diaryCompliance: ['view', 'create', 'edit', 'export'] },
    })));
  });

  it('skips locked actions and children whose parent cannot be granted', async () => {
    const url = window.location.href;
    window.history.replaceState(null, '', '/phan-quyen/nhom-quyen');
    try {
      renderGroups(true);
      await editGroup();
      expect(selectAll('Danh mục')).toBeDisabled();
      fireEvent.click(selectAll('Workplace'));
      fireEvent.click(selectAll('Nhóm quyền & Nhân sự nhập liệu'));
      fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
      await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/7', expect.objectContaining({
        permissions: { dashboard: ['view'], workplace: ['view'], menuAdminGroups: ['view', 'edit'] },
      })));
    } finally {
      window.history.replaceState(null, '', url);
    }
  });
});

it('edits the single A05 vehicle scope through the unit tree and retains the explicit unit when saved', async () => {
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [{ id: 17, code: 'A05', name: 'Kế hoạch XN', isActive: true, permissions: {}, userCount: 1 }]
    : url === '/permission-groups/accounts' ? [{ id: 227, username: 'a05.test', fullName: 'Kế hoạch thử', role: 'FARM_MANAGER', unit: 'KOUN_MOM', isActive: true, permissionGroupId: 17, permissionGroup: { code: 'A05', name: 'Kế hoạch XN' }, enterpriseId: 'BE01', driverManagementScopes: [{ complexCode: 'KOUN_MOM', managementUnitId: 138 }] }]
    : url === '/permission-groups/enterprises' ? [{ id: 'BE01', code: 'XN_CHUOI_DP1', name: 'Xí nghiệp Chuối DP1', complexCode: 'KOUN_MOM' }]
    : url === '/driver-management/units' ? [138, 139].map(id => ({ id, code: 'DP' + id, name: 'XN ' + id, complexCode: 'KOUN_MOM', status: 'ACTIVE' })) : [] } }));
  vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: {} } });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('tab', { name: 'Tài khoản & Nhóm quyền' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Gán nhóm' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền DP139' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu phân quyền' }));
  await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/accounts/227/group', { groupId: 17, enterpriseId: 'BE01', managementUnitIds: [139] }));
});

it('keeps the vehicle report order and independent view permissions after reopening', async () => {
  const keys = ['vehicleActivityReport', 'vehicleFuelReport', 'menuFleetHistory'];
  const screens = PERMISSION_SCREENS.filter(item => keys.includes(item.key)).reverse()
    .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
  const group = { id: 12, code: 'A02', name: 'Nhóm báo cáo xe', isActive: true, permissions: {}, _count: { users: 0 } };
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_, data) => {
    group.permissions = (data as typeof group).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens, actions: PERMISSION_ACTIONS } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = async () => fireEvent.click(within(await screen.findByRole('row', { name: /Nhóm báo cáo xe/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  await edit();
  const names = ['Nhật ký hoạt động xe', 'Bảng kê nhiên liệu xe', 'Lịch sử từng xe'];
  const views = () => names.map(name => screen.getAllByRole('checkbox', { name: new RegExp(name) })[0]);
  const controls = views();
  expect(controls[0].compareDocumentPosition(controls[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(controls[1].compareDocumentPosition(controls[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(controls[1]);
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await edit();
  expect(views().map(input => (input as HTMLInputElement).checked)).toEqual([false, true, false]);
});

it('explains the hidden A01 menu and retains existing daily report access after saving', async () => {
  const group = { id: 1, code: 'A01', name: 'Ban lãnh đạo KLH', isActive: true, permissions: { dailyReports: ['view'] }, _count: { users: 1 } };
  const screens = PERMISSION_SCREENS.filter(item => item.key === 'dailyReports')
    .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_, data) => {
    group.permissions = (data as typeof group).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens, actions: PERMISSION_ACTIONS } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = async () => fireEvent.click(within(await screen.findByRole('row', { name: /Ban lãnh đạo KLH/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  await edit();
  expect(screen.getByText(/A01 không thấy mục này/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await edit();
  expect(group.permissions.dailyReports).toEqual(['view']);
  expect(screen.getByText(/A01 không thấy mục này/)).toBeVisible();
});

it('saves lender confirmation independently of borrowing approval in the group editor', async () => {
  const group = { id: 4, code: 'A04', name: 'TCG XN', isActive: true, permissions: { borrowing: ['view'] }, _count: { users: 1 } };
  const screens = PERMISSION_SCREENS.filter(item => item.key === 'borrowing')
    .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_, data) => {
    group.permissions = (data as typeof group).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens, actions: PERMISSION_ACTIONS } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = async () => fireEvent.click(within(await screen.findByRole('row', { name: /TCG XN/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  const confirm = () => screen.getByRole('checkbox', { name: /Đồng ý cho mượn/ });
  await edit();
  fireEvent.click(confirm());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await edit();
  expect(confirm()).toBeChecked();
  expect(screen.getByRole('checkbox', { name: /Duyệt hồ sơ mượn/ })).not.toBeChecked();
});

it('saves and reopens KMZ controls without changing hidden GPS grants', async () => {
  const group = { id: 12, code: 'A02', name: 'Giám đốc Ban Cơ giới', isActive: true,
    permissions: { [GPS_KMZ_UPLOAD]: ['view'], menuCatalogGps: ['view', 'delete'], kmzAdministration: ['view', 'delete'],
      menuGpsSpeed: ['view'], menuGpsOffline: ['view'] }, _count: { users: 0 } };
  const kmzScreens = PERMISSION_SCREENS.filter(item => [GPS_KMZ_UPLOAD, 'menuCatalogGps', 'kmzAdministration'].includes(item.key))
    .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_url, data) => {
    group.permissions = (data as Pick<typeof group, 'permissions'>).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens: kmzScreens, actions: PERMISSION_ACTIONS } });

  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = () => fireEvent.click(within(screen.getByRole('row', { name: /Giám đốc Ban Cơ giới/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  const upload = () => screen.getByRole('checkbox', { name: /Thêm tệp KMZ trong phạm vi KLH/ });
  const activate = () => screen.getByRole('checkbox', { name: /Kích hoạt lại lớp phủ/ });
  const deactivate = () => screen.getByRole('checkbox', { name: /Ngừng lớp phủ/ });
  await screen.findByText('Giám đốc Ban Cơ giới');
  edit();
  expect(upload()).not.toBeChecked();
  expect(activate()).not.toBeChecked();
  expect(deactivate()).toBeChecked();
  fireEvent.click(upload());
  fireEvent.click(activate());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/12', expect.objectContaining({ permissions: {
    [GPS_KMZ_UPLOAD]: ['view', 'create'], menuCatalogGps: ['view', 'delete'], kmzAdministration: ['view', 'delete', 'edit'], catalogs: ['view'],
    menuGpsSpeed: ['view'], menuGpsOffline: ['view'],
  } }));
  await screen.findByText('Giám đốc Ban Cơ giới');
  edit();
  expect(upload()).toBeChecked();
  expect(activate()).toBeChecked();
  expect(deactivate()).toBeChecked();
});

it('shows Workplace immediately and keeps shared catalog actions on their existing permission keys', async () => {
  const group = {
    id: 21, code: 'A06', name: 'Nhập liệu thử', isActive: true,
    permissions: { catalogs: ['view'], menuCatalogVehicles: ['view'] } as Record<string, string[]>,
    _count: { users: 0 },
  };
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_url, data) => {
    group.permissions = (data as Pick<typeof group, 'permissions'>).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: {
    groupId: null, isActive: true, permissions: null, actions: PERMISSION_ACTIONS,
    scopedGroupActions: { A06: { dashboard: ['view'] } },
    screens: PERMISSION_SCREENS.map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] })),
  } });

  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = async () => {
    await screen.findByText('Nhập liệu thử');
    fireEvent.click(within(screen.getByRole('row', { name: /Nhập liệu thử/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  };
  const workplace = () => screen.getByRole('checkbox', { name: /Hiển thị \/ Xem Workplace/ });
  const catalogEdit = () => screen.getByRole('checkbox', { name: /Thao tác chung của Danh mục: Sửa danh mục/ });
  const search = (value: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Tìm menu hoặc thao tác' }), { target: { value } });
  await edit();
  const saveButton = screen.getByRole('button', { name: 'Lưu nhóm quyền' });
  expect(saveButton.previousElementSibling).toBe(screen.getByRole('button', { name: 'Đóng' }));
  expect(saveButton).toHaveAttribute('form', 'permission-group-form');
  expect(PERMISSION_SCREENS.every(s => !/\bUC\d+/i.test(s.name))).toBe(true);
  expect(screen.queryByText('Ngoài phạm vi của nhóm này.')).toBeNull();
  const sections = Array.from(screen.getByRole('dialog').querySelectorAll('summary'))
    .filter(s => s.textContent !== 'Chọn theo thao tác trong phân hệ').map(s => s.firstChild?.textContent?.trim());
  expect(sections).toEqual(['Dashboard', 'Workplace', 'Quản lý Xe & MMTB', 'Quản lý Xe & MMTB thuê',
    'Phân bổ & Mượn Xe/MMTB', 'Công việc hằng ngày', 'GPS & Giám sát', 'Theo dõi trạng thái xe',
    'Báo cáo', 'Danh mục', 'Quản trị hệ thống', 'Quyền ngoài menu web']);
  expect(screen.queryByRole('button', { name: 'Chọn tất cả quyền trong Quyền ngoài menu web' })).toBeNull();
  expect(screen.getByRole('dialog').querySelectorAll('section[aria-label] fieldset')).toHaveLength(
    PERMISSION_SCREENS.filter(s => !['menuGpsSpeed', 'menuGpsOffline'].includes(s.key)).length
  );
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Cảnh báo tốc độ & Vùng');
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Nhật ký mất kết nối');
  expect(workplace().closest('details')).toHaveAttribute('open');
  expect(workplace()).not.toBeChecked();
  fireEvent.click(workplace());
  search('Sửa');
  expect(screen.getByText(/Thêm, sửa hoặc ngừng danh mục/)).toBeVisible();
  fireEvent.click(catalogEdit());
  search('Xóa');
  expect(screen.getByText('Quản lý nhân viên')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: /Thao tác quản lý nhân viên: Xóa/ })).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/21', expect.objectContaining({
    permissions: { workplace: ['view'], catalogs: ['view', 'edit'], menuCatalogVehicles: ['view'] },
  }));
  await edit();
  expect(workplace()).toBeChecked();
  search('Sửa');
  expect(catalogEdit()).toBeChecked();
  fireEvent.click(catalogEdit());
  expect(catalogEdit()).not.toBeChecked();
  search('Công việc hằng ngày');
  const batches = screen.getByRole('region', { name: 'Đợt & Lũy kế' });
  expect(batches).toHaveTextContent('Chưa có quyền Xem');
  expect(within(batches).queryByRole('checkbox')).toBeNull();
  const planView = screen.getByRole('checkbox', { name: /Kế hoạch đơn vị: Xem/ });
  fireEvent.click(planView);
  expect(batches).toHaveTextContent('Có quyền Xem');
  fireEvent.click(planView);
  expect(batches).toHaveTextContent('Chưa có quyền Xem');
  search('');
});

it('locks group rights, saves an individual admin action and reopens it', async () => {
  const account = { id: 53, username: 'test', fullName: 'Nhân viên thử', role: 'FARM_MANAGER', unit: 'KOUN_MOM', isActive: true,
    permissionGroupId: 9, permissionGroup: { code: 'CUSTOM', name: 'Thử' }, driverManagementScopes: [] };
  const personal = { code: 'CUSTOM', groupId: 9, revision: 0, permissions: {}, inherited: { workplace: ['view'] } };
  const path = '/permission-groups/accounts/53/permissions';
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === path ? personal : url === '/permission-groups/accounts' ? [account] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_url, data) => {
    personal.permissions = (data as typeof personal).permissions;
    personal.revision++;
    return { data: { data: {} } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  const screens = PERMISSION_SCREENS.filter(s => ['workplace', 'menuAdminAudit'].includes(s.key))
    .map(s => ({ ...s, paths: [...s.paths], actions: [...s.actions] }));
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens, actions: PERMISSION_ACTIONS } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('tab', { name: 'Tài khoản & Nhóm quyền' }));
  const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Quyền cá nhân' }));
  await open();
  const inherited = await screen.findByRole('checkbox', { name: /Workplace/i });
  expect(screen.queryByRole('button', { name: /Chọn tất cả quyền/ })).toBeNull();
  expect(inherited).toBeChecked();
  expect(inherited).toBeDisabled();
  const action = () => screen.findByRole('checkbox', { name: /Tải nhật ký CSV/ });
  fireEvent.click(await action());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu quyền cá nhân' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(apiClient.patch).toHaveBeenCalledWith(path, { groupId: 9, revision: 0, permissions: { menuAdminAudit: ['view', 'export'] } });
  await open();
  expect(await action()).toBeChecked();
});

it.each(['A02', 'A03'])('keeps inspection creation and read-only assignment access after saving %s', async code => {
  const group = { id: 12, code, name: 'Ban cơ giới', isActive: true,
    permissions: { exceptionExplanations: ['view'], fieldInspections: ['view'], workAssignments: [] as string[] }, _count: { users: 0 } };
  const screens = PERMISSION_SCREENS.filter(item => item.key in group.permissions)
    .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_url, data) => {
    group.permissions = (data as Pick<typeof group, 'permissions'>).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens, actions: PERMISSION_ACTIONS } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = async () => fireEvent.click(within(await screen.findByRole('row', { name: /Ban cơ giới/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  const inspect = () => screen.getByRole('checkbox', { name: /Lập biên bản kiểm tra/ });
  const jobs = () => screen.getByRole('checkbox', { name: /Xem \/ tải Excel giao việc theo đợt/ });
  const create = () => screen.getByRole('checkbox', { name: /Lập yêu cầu giải trình/ });
  const approve = () => screen.getByRole('checkbox', { name: /Xác nhận và đóng sổ/ });
  await edit();
  fireEvent.click(inspect()); fireEvent.click(jobs());
  fireEvent.click(create()); fireEvent.click(approve());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await edit();
  expect(create()).toBeChecked();
  expect(approve()).toBeChecked();
  expect(inspect()).toBeChecked();
  expect(jobs()).toBeChecked();
  expect(group.permissions.workAssignments).toEqual(['view']);
});

it('saves and reopens A04 vehicle request grants independently of approval', async () => {
  const group = { id: 16, code: 'A04', name: 'TCG XN', isActive: true,
    permissions: { vehicleRequests: ['view'] }, _count: { users: 0 } };
  const screens = PERMISSION_SCREENS.filter(item => item.key === 'vehicleRequests')
    .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_url, data) => {
    group.permissions = (data as Pick<typeof group, 'permissions'>).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens, actions: PERMISSION_ACTIONS } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = async () => fireEvent.click(within(await screen.findByRole('row', { name: /TCG XN/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  const grant = (label: string) => screen.getByRole('checkbox', { name: 'Nhu cầu bổ sung xe: ' + label });
  const actions = ['Tạo mới', 'Xuất Excel'];
  await edit();
  actions.forEach(action => fireEvent.click(grant(action)));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await edit();
  actions.forEach(action => expect(grant(action)).toBeChecked());
  for (const action of ['Sửa','Xác nhận','Duyệt']) expect(screen.queryByRole('checkbox', { name: 'Nhu cầu bổ sung xe: ' + action })).not.toBeInTheDocument();
});

it('saves and reopens the direct recall under allocation.create without explanation grants', async () => {
  const group = { id: 12, code: 'A03', name: 'Chuyên viên cơ giới', isActive: true,
    permissions: { allocation: ['view'], menuAllocation: ['view'] }, _count: { users: 0 } };
  const screens = PERMISSION_SCREENS.filter(item => ['allocation','menuAllocation'].includes(item.key))
    .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_url, data) => {
    group.permissions = (data as Pick<typeof group, 'permissions'>).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens, actions: PERMISSION_ACTIONS } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = async () => fireEvent.click(within(await screen.findByRole('row', { name: /Chuyên viên cơ giới/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  const create = () => screen.getByRole('checkbox', { name: /thu hồi ngay theo phạm vi/i });
  await edit();
  fireEvent.click(create());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await edit();
  expect(create()).toBeChecked();
  expect(group.permissions.allocation).toContain('create');
  expect(group.permissions).not.toHaveProperty('exceptionExplanations');
});

it.each(['A02','A03'])('saves and reopens regional assignment without admin menus for %s', async code => {
  const keys = ['catalogs', 'menuCatalogUnits'];
  const screens = PERMISSION_SCREENS.filter(item => keys.includes(item.key)).reverse()
    .map(item => ({ ...item, paths: [...item.paths], actions: [...item.actions] }));
  const group = { id: 12, code, name: 'Nhóm cơ giới', isActive: true, permissions: { catalogs: ['view'], menuCatalogUnits: ['view','edit'] }, _count: { users: 0 } };
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [group] : [] } }));
  vi.mocked(apiClient.patch).mockImplementation(async (_, data) => {
    group.permissions = (data as typeof group).permissions;
    return { data: { data: group } };
  });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens, actions: PERMISSION_ACTIONS } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  const edit = async () => fireEvent.click(within(await screen.findByRole('row', { name: /Nhóm cơ giới/ })).getByRole('button', { name: 'Chỉnh sửa' }));
  await edit();
  const checkbox = () => screen.getByRole('checkbox', { name: /Cấp phạm vi khu vực/ });
  expect(checkbox()).not.toBeChecked();
  fireEvent.click(checkbox());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm quyền' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await edit();
  expect(checkbox()).toBeChecked();
  expect(group.permissions.menuCatalogUnits).toContain('assign');
  expect(group.permissions).not.toHaveProperty('menuAdminUsers');
});
