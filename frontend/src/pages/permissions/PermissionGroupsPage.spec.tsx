import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GPS_KMZ_UPLOAD, PERMISSION_ACTIONS, PERMISSION_SCREENS } from '../../../../backend/src/permissions/permission-catalog';
import { PermissionGroupsPage } from './PermissionGroupsPage';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { apiClient } from '../../api/client';
import { chooseSelect } from '../../test/selectText';
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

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

it('saves and reopens the KMZ upload and GPS catalog controls', async () => {
  const group = { id: 12, code: 'A02', name: 'Giám đốc Ban Cơ giới', isActive: true,
    permissions: { [GPS_KMZ_UPLOAD]: ['view'], menuCatalogGps: ['view', 'delete'], kmzAdministration: ['view', 'delete'] }, _count: { users: 0 } };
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
    'Báo cáo', 'Danh mục', 'Lịch sử cảnh báo', 'Quản trị hệ thống']);
  expect(screen.getByRole('dialog').querySelectorAll('h3').length).toBeGreaterThanOrEqual(PERMISSION_SCREENS.length - 2);
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Cảnh báo tốc độ & Vùng');
  expect(screen.getByRole('dialog')).not.toHaveTextContent('Nhật ký mất kết nối');
  expect(workplace().closest('details')).toHaveAttribute('open');
  expect(workplace()).not.toBeChecked();
  fireEvent.click(workplace());
  search('Sửa');
  expect(screen.getByText(/Thêm, sửa hoặc ngừng danh mục/)).toBeVisible();
  fireEvent.click(catalogEdit());
  search('Xóa');
  expect(screen.getByText('Quản lý nhân viên và đồng bộ HRM')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: /Quản lý nhân viên và đồng bộ HRM: Xóa/ })).not.toBeChecked();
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
