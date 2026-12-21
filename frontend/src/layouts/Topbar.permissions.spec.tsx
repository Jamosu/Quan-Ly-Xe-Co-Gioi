import { NotificationProvider } from '../hooks/NotificationContext';
import { act, cleanup, fireEvent, render, waitFor, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Topbar } from './Topbar';
import { apiClient } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import { usePermissions } from '../store/usePermissions';
import { useLocation } from 'react-router-dom';

vi.mock('../api/client', () => ({ apiClient: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('../hooks/useScopeCatalog', () => ({ useScopeCatalog: () => [] }));
vi.mock('../components/filters/KlhHeaderFilter', () => ({ KlhHeaderFilter: () => null }));
vi.mock('../components/filters/RegionHeaderFilter', () => ({ RegionHeaderFilter: () => null }));
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem('thaco_notices_collapsed:207');
  useAppStore.setState({ currentUser: { id: 207, username: 'demo.a01', fullName: 'Demo', role: 'FARM_MANAGER', permissionGroupId: 13 }, systemAlerts: [] });
  usePermissions.setState({ userId: '207', access: { groupId: 13, isActive: true, permissions: { fleet: ['view'] }, screens: [], actions: {} } });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [] } } });
});
afterEach(cleanup);
it('shows Admin for the administrator even when the cached profile still has an old personal name',()=>{
  useAppStore.setState({currentUser:{id:1,username:'admin',fullName:'Tên cá nhân cũ',role:'SUPER_ADMIN',permissionGroupId:null}});
  usePermissions.setState({userId:'1',access:{groupId:null,isActive:true,permissions:null,screens:[],actions:{}}});
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  expect(screen.queryByText('Tên cá nhân cũ')).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Tài khoản Admin'})).toBeVisible();
});
it('shows the saved group name and loads scoped handover notices without alert-center access',async()=>{
  const access=usePermissions.getState().access!;
  usePermissions.setState({access:{...access,groupName:'A04 TCG XN',permissions:{allocation:['view'],menuAllocationHistory:['view']}}});
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  await waitFor(()=>expect(apiClient.get).toHaveBeenCalledWith('/allocation-workflow/notifications',expect.anything()));
  expect(screen.getByText('A04 TCG XN')).toBeVisible();
  expect(vi.mocked(apiClient.get).mock.calls.every(([url])=>url==='/allocation-workflow/notifications')).toBe(true);
});
it('drops daily work popups, inbox entries and unread counts for A01 but keeps borrowing and handover', async () => {
  const access = { ...usePermissions.getState().access!, groupCode: 'A03',
    permissions: { borrowing: ['view'], allocation: ['view'], menuAllocationHistory: ['view'], diaryCompliance: ['view'], dailyReports: ['view','confirm'] } };
  usePermissions.setState({ access });
  vi.mocked(apiClient.get).mockImplementation(async path => {
    const loan = path === '/fleet-borrowings/reminders';
    const items = loan || path === '/fleet-insights/reminders' ? [{
      id: loan ? 321 : 322, sourceType: loan ? 'FLEET_BORROWING_REMINDER' : 'FLEET_COMPLIANCE',
      title: loan ? 'Phiếu cần theo dõi' : 'Nhắc nhật ký D+3', severity: 'INFO', createdAt: '2026-12-15',
    }] : [];
    return { data: { data: { items } } };
  });
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  await screen.findByTitle('Thông báo chưa đọc (2)');
  vi.mocked(apiClient.get).mockClear();
  act(() => usePermissions.setState({ access: { ...access, groupCode: 'A01' } }));
  fireEvent.click(await screen.findByTitle('Thông báo chưa đọc (1)'));
  expect(await screen.findByText('Phiếu cần theo dõi')).toBeVisible();
  expect(screen.queryByText('Nhắc nhật ký D+3')).toBeNull();
  fireEvent.focus(window);
  expect([...new Set(vi.mocked(apiClient.get).mock.calls.map(([path]) => path))]).toEqual(['/fleet-borrowings/reminders', '/allocation-workflow/notifications']);
});

it('loads borrowing reminders without alert-center access and stops after revocation', async () => {
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { borrowing: ['view'] } } });
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/fleet-borrowings/reminders', expect.anything()));
  expect(vi.mocked(apiClient.get).mock.calls.every(([url]) => url === '/fleet-borrowings/reminders')).toBe(true);
  const count = vi.mocked(apiClient.get).mock.calls.length;
  act(() => usePermissions.setState({ access }));
  act(() => { window.dispatchEvent(new Event('thaco_alerts_refresh')); });
  expect(apiClient.get).toHaveBeenCalledTimes(count);
});
it.each(['A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'Admin'])('keeps the floating panel choice per account for %s with an eligible reminder', async groupCode => {
  const admin = groupCode === 'Admin';
  const access = usePermissions.getState().access!;
  const current = useAppStore.getState().currentUser!;
  const switchAccount = (id: number) => act(() => {
    useAppStore.setState({ currentUser: { ...current, id, role: admin ? 'SUPER_ADMIN' : 'FARM_MANAGER', permissionGroupId: admin ? null : 13 } });
    usePermissions.setState({ userId: String(id), access: { ...access, groupId: admin ? null : 13, groupCode: admin ? undefined : groupCode,
      permissions: admin ? null : { borrowing: ['view'] },
      screens: [{ key: 'borrowing', group: 'Phân bổ & Mượn', name: 'Mượn xe', paths: ['^/doi-xe/tiep-nhan'], actions: ['view'] }] } });
  });
  switchAccount(207);
  vi.mocked(apiClient.get).mockImplementation(async path => ({ data: { data: { items: path === '/fleet-borrowings/reminders' ? [{
    id: 'BORROWING:91:date:PENDING_LENDER', sourceType: 'FLEET_BORROWING_REMINDER', sourceId: '91', severity: 'INFO',
    title: 'Phiếu PM-91', message: 'DP2 → DP1', targetUrl: '/doi-xe/tiep-nhan?borrowingId=91', createdAt: '2026-12-15',
  }] : [] } } }));
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  fireEvent.click(await screen.findByTitle('Ẩn thông báo cho đến khi bấm dấu +'));
  expect(screen.queryByLabelText('Thông báo công việc')).toBeNull();
  expect(screen.getByTitle('Thông báo chưa đọc (1)')).toBeVisible();
  switchAccount(208);
  expect(await screen.findByLabelText('Thông báo công việc')).toBeVisible();
  switchAccount(207);
  fireEvent.click(await screen.findByTitle('Mở rộng thông báo'));
  expect(screen.getByText('Phiếu PM-91')).toBeVisible();
  expect(apiClient.patch).not.toHaveBeenCalled();
});

it('opens the exact new borrowing request, then shows another request without treating other stages as new', async () => {
  sessionStorage.clear();
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { borrowing: ['view', 'approve'] }, screens: [{ key: 'borrowing', group: 'Phân bổ & Mượn', name: 'Mượn / Cho mượn', paths: ['^/doi-xe/tiep-nhan'], actions: ['view', 'approve'] }] } });
  const borrowing = (id: number, stage: string) => ({
    id: `BORROWING:${id}:2026-12-17T00:00:00.000Z:${stage}`,
    sourceType: 'FLEET_BORROWING_REMINDER', sourceId: String(id), severity: 'INFO',
    title: `Phiếu PM-${id}`, message: 'DP1 → DP2', targetUrl: `/doi-xe/tiep-nhan?borrowingId=${id}`,
    createdAt: '2026-12-15T00:00:00.000Z',
  });
  const first = borrowing(81, 'PENDING_LENDER');
  const second = borrowing(82, 'PENDING_LENDER');
  const other = borrowing(83, 'RETURN_REQUESTED');
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [other] } } });
  function LocationProbe() { const { pathname, search } = useLocation(); return <output>{pathname + search}</output>; }

  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider><LocationProbe /></MemoryRouter>);
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/fleet-borrowings/reminders', expect.anything()));
  expect(screen.queryByRole('region', { name: 'Yêu cầu mượn xe mới' })).toBeNull();

  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [other, first, second] } } });
  fireEvent(window, new Event('focus'));
  const popup = await screen.findByRole('region', { name: 'Yêu cầu mượn xe mới' });
  expect(within(popup).getByText('Phiếu PM-81')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Xem tất cả thông báo (3)' })).toHaveTextContent('+ (3)');
  fireEvent.click(screen.getByTitle('Ẩn thông báo cho đến khi bấm dấu +'));
  expect(screen.queryByLabelText('Thông báo công việc')).toBeNull();
  expect(screen.getByTitle('Thông báo chưa đọc (3)')).toBeVisible();
  expect(localStorage.getItem('thaco_notices_collapsed:207')).toBe('1');
  fireEvent.click(screen.getByTitle('Mở rộng thông báo'));
  expect(localStorage.getItem('thaco_notices_collapsed:207')).toBeNull();
  const reopened = screen.getByRole('region', { name: 'Yêu cầu mượn xe mới' });
  fireEvent.click(within(reopened).getByRole('button', { name: 'Xem phiếu' }));
  expect(await screen.findByText('/doi-xe/tiep-nhan?borrowingId=81')).toBeVisible();
  expect(within(await screen.findByRole('region', { name: 'Yêu cầu mượn xe mới' })).getByText('Phiếu PM-82')).toBeVisible();
  expect(apiClient.patch).not.toHaveBeenCalled();

  fireEvent.click(within(screen.getByRole('region', { name: 'Yêu cầu mượn xe mới' })).getByRole('button', { name: 'Đóng' }));
  expect(screen.queryByRole('region', { name: 'Yêu cầu mượn xe mới' })).toBeNull();
});

it('does not request alerts for a group without alert access, including refresh events', () => {
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  act(() => { window.dispatchEvent(new Event('thaco_alerts_refresh')); });
  expect(apiClient.get).not.toHaveBeenCalled();
});
it('never polls the retired alerts feed, even after a grant or refresh', async () => {
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  const access = usePermissions.getState().access!;
  act(() => usePermissions.setState({ access: { ...access, permissions: { alerts: ['view'], menuAlertsOpen: ['view'] } } }));
  expect(apiClient.get).not.toHaveBeenCalled();
  act(() => usePermissions.setState({ access }));
  act(() => { window.dispatchEvent(new Event('thaco_alerts_refresh')); });
  expect(apiClient.get).not.toHaveBeenCalled();
  expect(useAppStore.getState().systemAlerts).toEqual([]);
});

it.each([
  ['A04', true, 'Giải trình ngay'],
  ['A05', false, 'Xem danh sách vi phạm'],
] as const)('shows the overdue diary popup with the right action for %s', async (groupCode, canExplain, action) => {
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, groupCode, permissions: canExplain ? { exceptionExplanations: ['view', 'edit'] } : { dailyReports: ['view'] } } });
  const notice = { id: 40, sourceId: '2', sourceType: 'FLEET_UC21_NOTICE', severity: 'INFO', title: 'GT-2', createdAt: '2026-12-12',
    targetUrl: '/giai-trinh-ngoai-le?id=2&mode=explain', overdueDiary: { unitName: 'XN DP1', count: 1, canExplain },
  };
  const source = { id: 10, assetCode: 'XE-001', assetName: 'Máy ủi', reportDate: '2026-12-08', status: 'OPEN', reportedLate: false };
  vi.mocked(apiClient.get).mockImplementation(async url => ({
    data: { data: url.endsWith('/reminders/40') ? { overdueSources: [source] } : { items: [notice] } },
  }));
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  const popup = await screen.findByRole('region', { name: 'Nhật ký quá D+3' });
  fireEvent.click(within(popup).getByRole('button', { name: action }));
  if (canExplain) await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/exception-explanations/reminders/40/read'));
  else {
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('XE-001')).toBeVisible();
    expect(within(dialog).queryByText('Giải trình ngay')).not.toBeInTheDocument();
  }
});

it('keeps an A04 backlog distinct from violations and removes the old bell', async () => {
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, groupCode: 'A04',
    permissions: { exceptionExplanations: ['view', 'edit'], dailyReports: ['view', 'create'] } } });
  const violation = { id: 40, sourceId: '2', sourceType: 'FLEET_UC21_NOTICE', severity: 'INFO', title: 'GT-2',
    createdAt: '2026-12-12', overdueDiary: { unitName: 'XN DP1', count: 1, canExplain: true } };
  vi.mocked(apiClient.get).mockImplementation(async url => ({
    data: { data: url === '/daily-reports/scheduled-batch' ? { total: 1, items: [] } : { items: [violation] } },
  }));
  function LocationProbe() { return <output>{useLocation().pathname}</output>; }
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider><LocationProbe /></MemoryRouter>);
  const pending = await screen.findByRole('region', { name: 'Nhật ký còn thiếu' });
  expect(within(pending).getByText('1 dòng đang chờ nhập hoàn thành.')).toBeVisible();
  expect(screen.getByRole('region', { name: 'Nhật ký quá D+3' })).toBeVisible();
  fireEvent.click(within(pending).getByRole('button', { name: 'Đóng' }));
  expect(screen.queryByRole('region', { name: 'Nhật ký còn thiếu' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Thông báo & Cảnh báo' })).not.toBeInTheDocument();
});

it('filters only the unattributed M_ID rejection and keeps Fleet errors visible', () => {
  render(<MemoryRouter><NotificationProvider><Topbar /></NotificationProvider></MemoryRouter>);
  const message = "Cannot read properties of undefined (reading 'M_ID')";
  const reject = (reason: unknown) => {
    const event = Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason });
    act(() => { window.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(false);
  };
  reject({ message, stack: 'TypeError: ' + message + '\n at chrome-extension://example/content.js:1:2' });
  reject(message);
  expect(screen.queryByText('Lỗi hệ thống: ' + message)).toBeNull();
  reject({ message, stack: 'TypeError: ' + message + '\n at ' + location.origin + '/assets/index.js:1:2' });
  expect(screen.getByText('Lỗi hệ thống: ' + message)).toBeVisible();
  reject('Không lưu được dữ liệu');
  expect(screen.getByText('Lỗi hệ thống: Không lưu được dữ liệu')).toBeVisible();
  reject(message);
  expect(screen.getByText('Lỗi hệ thống: Không lưu được dữ liệu')).toBeVisible();
  act(() => { window.dispatchEvent(new CustomEvent('thaco_header_alert', { detail: { type: 'error', message } })); });
  expect(screen.getByText(message)).toBeVisible();
});

it.each(['A02','A03'])('reminds %s of viewed reviews until the server clears them, and opens the right request', async groupCode => {
  sessionStorage.clear();
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, groupCode, permissions: { borrowing: ['view', 'approve'] },
    screens: [{ key: 'borrowing', group: 'Phân bổ & Mượn', name: 'Mượn / Cho mượn', paths: ['^/doi-xe/tiep-nhan'], actions: ['view', 'approve'] }] } });
  const review = { id: 'BORROWING:29:date:PENDING_CG', sourceId: '29', sourceType: 'FLEET_BORROWING_REMINDER', alertType: 'BORROWING_REVIEW',
    title: 'Chờ duyệt hồ sơ mượn xe', message: 'PM-29 · DP2 → DP1', severity: 'INFO', targetUrl: '/doi-xe/tiep-nhan?borrowingId=29', createdAt: '2026-12-15' };
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [review] } } });
  function LocationProbe() { const { pathname, search } = useLocation(); return <output>{pathname + search}</output>; }
  const clock = vi.spyOn(Date, 'now');
  const now = Date.now();
  try {
    const app = <MemoryRouter><NotificationProvider><Topbar /></NotificationProvider><LocationProbe /></MemoryRouter>;
    const first = render(app);
    fireEvent.click(await screen.findByTitle('Ẩn thông báo cho đến khi bấm dấu +'));
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [] } } });
    fireEvent(window, new Event('thaco_alerts_refresh'));
    await waitFor(() => expect(screen.queryByTitle('Mở rộng thông báo')).toBeNull());
    clock.mockReturnValue(now + 16 * 60000);
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [review] } } });
    fireEvent.focus(window);
    expect(await screen.findByTitle('Mở rộng thông báo')).toBeVisible();
    first.unmount();
    render(app);
    await screen.findByTitle('Mở rộng thông báo');
    expect(screen.queryByRole('button', { name: 'Nhắc lại sau 15 phút' })).toBeNull();
    expect(screen.queryByLabelText('Thông báo công việc')).toBeNull();
    const restore = screen.getByRole('button', { name: 'Mở rộng thông báo (1)' });
    const bell = screen.getByRole('button', { name: 'Thông báo' });
    expect(restore.nextElementSibling).toBe(bell);
    fireEvent.click(bell);
    fireEvent.click(await screen.findByRole('button', { name: 'Đóng biểu mẫu' }));
    expect(screen.queryByLabelText('Thông báo công việc')).toBeNull();
    fireEvent.click(restore);
    expect(screen.queryByTitle('Mở rộng thông báo')).toBeNull();
    expect(screen.getByRole('button', { name: 'Nhắc lại sau 15 phút' })).toBeVisible();
    expect(screen.getByTitle('Thông báo chưa đọc (1)')).toBeVisible();
    const inbox = await screen.findByRole('button', { name: 'Xem tất cả thông báo (1)' });
    expect(inbox).toHaveTextContent('+ (1)');
    fireEvent.click(inbox);
    fireEvent.click(await screen.findByRole('button', { name: 'Đã xem tất cả' }));
    await screen.findByRole('button', { name: /Đã xem 1/ });
    expect(screen.getByRole('button', { name: /Chờ xử lý 1/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng biểu mẫu' }));
    expect(screen.queryByRole('button', { name: 'Xem và duyệt' })).toBeNull();
    expect(screen.getByTitle('Còn việc cần xử lý')).toBeInTheDocument();
    clock.mockReturnValue(now + 32 * 60000);
    fireEvent.focus(window);
    expect(await screen.findByText('Nhắc lại')).toBeVisible();
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [] } } });
    fireEvent(window, new Event('thaco_alerts_refresh'));
    await waitFor(() => expect(screen.queryByText('Nhắc lại')).toBeNull());
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [review] } } });
    fireEvent.focus(window);
    fireEvent.click(await screen.findByRole('button', { name: 'Xem và duyệt' }));
    expect(await screen.findByText(review.targetUrl)).toBeVisible();
    expect(apiClient.patch).not.toHaveBeenCalled();
  } finally { clock.mockRestore(); }
});
