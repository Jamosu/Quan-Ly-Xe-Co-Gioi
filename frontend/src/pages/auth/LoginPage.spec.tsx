import { AxiosError } from 'axios';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../../components/auth/ProtectedRoute';
import { useAppStore } from '../../store/useAppStore';
import { LoginPage } from './LoginPage';
import { rememberAccount, rememberedAccount } from './rememberedLogin';
import { apiClient, getSessionToken, setSessionAuth } from '../../api/client';

vi.mock('../../api/client', () => ({ apiClient: { post: vi.fn() }, setSessionAuth: vi.fn(), getSessionToken: vi.fn() }));

const demoAccounts = [
  { name: 'Lãnh đạo Demo', role: 'A01', username: 'test.a01' },
  { name: 'Giám đốc Demo', role: 'A02', username: 'test.a02' },
  { name: 'Chuyên viên Demo', role: 'A03', username: 'test.a03' },
  { name: 'Trưởng Cơ giới Demo', role: 'A04', username: 'test.a04' },
  { name: 'Kế hoạch Demo', role: 'A05', username: 'test.a05' },
  { name: 'Tài xế Demo', role: 'Tài xế', username: 'test.driver', icon: 'truck' },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '1');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => demoAccounts }));
});

afterEach(() => {
  rememberAccount();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('sends the personal-device choice only when checked and stores no credential in the preference', async () => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '0');
  vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { data: { accessToken: 'fresh', user: { id: 7, role: 'FARM_MANAGER' } } } });
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  const checkbox = screen.getByLabelText('Ghi nhớ trên máy cá nhân');
  expect(checkbox).not.toBeChecked();
  fireEvent.click(checkbox);
  fireEvent.change(screen.getByLabelText('Tài khoản'), { target: { value: 'test@example.org' } });
  fireEvent.change(screen.getByLabelText('Mật khẩu', { exact: true }), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByRole('button', { name: /^Đăng nhập$/ }));
  await waitFor(() => expect(rememberedAccount()).toBe('7'));
  expect(apiClient.post).toHaveBeenCalledWith('/auth/login', { username: 'test@example.org', password: 'test-password', rememberMe: true });
});

it('opens Fleet in a new tab after the server confirms the remembered account', async () => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '0');
  rememberAccount(7);
  vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { data: { accessToken: 'fresh', user: { id: 7, role: 'FARM_MANAGER' } } } });
  render(<MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/dashboard" element={<h1>Dashboard</h1>} />
  </Routes></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeVisible();
  expect(apiClient.post).toHaveBeenCalledTimes(1);
});

it.each(demoAccounts)('starts the correct demo session for $name', async ({ name, username, icon }) => {
  const user = { fullName: name, username, role: icon === 'truck' ? 'DRIVER' : 'FARM_MANAGER' };
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { accessToken: 'test-token', user } } });
  render(<MemoryRouter initialEntries={['/login']}>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/dashboard" element={<h1>Dashboard</h1>} />
      <Route path="/mobile/driver" element={<h1>Công việc tài xế</h1>} />
    </Routes>
  </MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }));
  expect(await screen.findByRole('heading', { name: user.role === 'DRIVER' ? 'Công việc tài xế' : 'Dashboard' })).toBeInTheDocument();
  expect(apiClient.post).toHaveBeenCalledWith('/presentation-demo/login', { username });
  expect(setSessionAuth).toHaveBeenCalledWith('test-token', user);
});

it('opens driver work directly after a password login', async () => {
  const user = { username: 'test.driver', role: 'DRIVER' };
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { accessToken: 'test-token', user } } });
  render(<MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/mobile/driver" element={<h1>Công việc tài xế</h1>} />
  </Routes></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Tài khoản'), { target: { value: user.username } });
  fireEvent.change(screen.getByLabelText('Mật khẩu', { exact: true }), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByRole('button', { name: /^Đăng nhập$/ }));
  expect(await screen.findByRole('heading', { name: 'Công việc tài xế' })).toBeVisible();
  expect(setSessionAuth).toHaveBeenCalledWith('test-token', user);
});

it.each(['/dashboard', '/', '/doi-xe'])('redirects a restored driver session on %s before rendering Fleet', async path => {
  const previous = useAppStore.getState().currentUser;
  vi.mocked(getSessionToken).mockReturnValue('test-token');
  useAppStore.setState({ currentUser: { id: 7, username: 'test.driver', fullName: 'Driver', role: 'DRIVER' } });
  try {
    render(<MemoryRouter initialEntries={[path]}><Routes>
      <Route path={path} element={<ProtectedRoute><h1>Dashboard</h1></ProtectedRoute>} />
      <Route path="/mobile/driver" element={<h1>Công việc tài xế</h1>} />
    </Routes></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Công việc tài xế' })).toBeVisible();
    expect(screen.queryByText('Dashboard')).toBeNull();
  } finally {
    useAppStore.setState({ currentUser: previous });
    vi.mocked(getSessionToken).mockReset();
  }
});

it('shows the login error when the demo service rejects the account', async () => {
  vi.mocked(apiClient.post).mockRejectedValue(new AxiosError('Service unavailable', undefined, undefined, undefined,
    { status: 503, data: { message: 'Chưa kết nối được bản Fleet Demo.', error: { statusCode: 503 } }, headers: {}, statusText: '', config: {} as never }));
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: /Trưởng Cơ giới Demo/ }));
  expect(await screen.findByText('Chưa kết nối được bản Fleet Demo.')).toBeInTheDocument();
  expect(setSessionAuth).not.toHaveBeenCalled();
});

it('keeps credential sign-in available without displaying unconfigured account cards', () => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '0');
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  expect(screen.queryByRole('button', { name: /Tài xế báo cáo ngày/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Trưởng Cơ giới XN Chuối DP1/ })).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByPlaceholderText('Mã nhân viên hoặc tên đăng nhập')).toBeInTheDocument();
  expect(apiClient.post).not.toHaveBeenCalled();
});

it.each([
  { mode: 'local', dev: true, demo: '0' },
  { mode: 'demo', dev: true, demo: '1' },
  { mode: 'internal', dev: false, demo: '0' },
])('signs in as Admin through the normal API in $mode mode', async ({ dev, demo }) => {
  vi.stubEnv('DEV', dev);
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', demo);
  vi.stubEnv('VITE_FLEET_INTERNAL_LOGIN_OPTIONS', dev ? '0' : '1');
  const user = { username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' };
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { accessToken: 'test-token', user } } });
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  if (demo === '1' || !dev) await screen.findByText('Trưởng Cơ giới Demo', { exact: true });
  (screen.getByLabelText('Tài khoản') as HTMLInputElement).value = 'admin';
  (screen.getByLabelText('Mật khẩu', { exact: true }) as HTMLInputElement).value = 'test-password';

  fireEvent.click(screen.getByRole('button', { name: /^Đăng nhập$/ }));

  expect(apiClient.post).toHaveBeenCalledOnce();
  expect(apiClient.post).toHaveBeenCalledWith('/auth/login', { username: 'admin', password: 'test-password' });
  await waitFor(() => expect(setSessionAuth).toHaveBeenCalledWith('test-token', user));
});

it('does not load demo accounts in the production build', () => {
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_FLEET_INTERNAL_LOGIN_OPTIONS', '0');
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  expect(screen.queryByRole('region', { name: 'Tài khoản Demo' })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /^Tài khoản mẫu$/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Admin / })).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

it('prefills an active DP1 suggestion and requires the form to submit the password', async () => {
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_FLEET_INTERNAL_LOGIN_OPTIONS', '1');
  vi.mocked(fetch).mockResolvedValueOnce({
    ok: true,
    json: async () => [
      { name: 'Chuyên viên Cơ giới', role: 'A03', username: null, note: 'Chưa có tài khoản Fleet' },
      { name: 'Kế hoạch DP1', role: 'A05', username: 'dp1.test' },
    ],
  } as Response);
  vi.mocked(apiClient.post).mockResolvedValue({
    data: { accessToken: 'test-token', user: { username: 'dp1.test', role: 'FARM_MANAGER' } },
  });
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  const account = await screen.findByRole('button', { name: /Kế hoạch DP1/ });
  expect(screen.getByRole('region', { name: 'Gợi ý tài khoản DP1 / DP2' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Chuyên viên Cơ giới/ })).toBeDisabled();
  const username = screen.getByLabelText('Tài khoản');
  const password = screen.getByLabelText('Mật khẩu', { exact: true });
  fireEvent.change(username, { target: { value: 'another.test' } });
  fireEvent.change(password, { target: { value: 'stored-password' } });
  fireEvent.click(account);
  expect(username).toHaveValue('dp1.test');
  expect(password).toHaveValue('');
  expect(password).toHaveFocus();
  expect(apiClient.post).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledWith('/login-accounts.json', expect.objectContaining({ signal: expect.any(AbortSignal) }));

  fireEvent.click(account);
  expect(password).toHaveFocus();
  expect(apiClient.post).not.toHaveBeenCalled();

  fireEvent.change(password, { target: { value: 'test-password' } });
  fireEvent.click(account);
  expect(password).toHaveValue('test-password');
  expect(apiClient.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /^Đăng nhập$/ }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/auth/login', { username: 'dp1.test', password: 'test-password' }));
  expect(setSessionAuth).toHaveBeenCalledWith('test-token', { username: 'dp1.test', role: 'FARM_MANAGER' });
});

it('displays a single support notice and accepts a retry immediately', async () => {
  const message = 'Hãy liên hệ Chuyên viên cơ giới hoặc CNTT để hỗ trợ.';
  vi.mocked(apiClient.post).mockRejectedValueOnce(new AxiosError('Unauthorized', undefined, undefined, undefined,
    { status: 401, data: { message, error: { code: 'LOGIN_HELP' } }, headers: {}, statusText: '', config: {} as never }))
    .mockResolvedValueOnce({ data: { data: { accessToken: 'test-token', user: { role: 'SUPER_ADMIN' } } } });
  render(<MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/dashboard" element={<h1>Dashboard</h1>} />
  </Routes></MemoryRouter>);
  (screen.getByLabelText('Tài khoản') as HTMLInputElement).value = 'test';
  (screen.getByLabelText('Mật khẩu', { exact: true }) as HTMLInputElement).value = 'test-input';
  const button = screen.getByRole('button', { name: /^Đăng nhập$/ });
  fireEvent.click(button);
  expect(await screen.findByText(message)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đã hiểu' }));
  fireEvent.click(button);
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
});
