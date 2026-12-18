import { AxiosError } from 'axios';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from './LoginPage';
import { apiClient, setSessionAuth } from '../../api/client';

vi.mock('../../api/client', () => ({ apiClient: { post: vi.fn() }, setSessionAuth: vi.fn() }));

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
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each(demoAccounts)('starts the correct demo session for $name', async ({ name, username, icon }) => {
  const navigation = vi.spyOn(console, 'error').mockImplementation(() => {});
  const user = { fullName: name, username, role: icon === 'truck' ? 'DRIVER' : 'FARM_MANAGER' };
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { accessToken: 'test-token', user } } });
  try {
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/presentation-demo/login', { username }));
    expect(setSessionAuth).toHaveBeenCalledWith('test-token', user);
  } finally {
    navigation.mockRestore();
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

it('shows main sample accounts without fetching the separate demo and lets Admin enter their own password', async () => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '0');
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  expect(screen.getByRole('button', { name: /Trưởng Cơ giới XN Chuối DP1/ })).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /^Admin/ }));
  expect(screen.getByDisplayValue('admin')).toBeInTheDocument();
  expect(screen.getByPlaceholderText('••••••••••••')).toHaveFocus();
  expect(apiClient.post).not.toHaveBeenCalled();
});

it.each(['0', '1'])('signs in as admin through the normal API with demo setting %s', async demo => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', demo);
  const user = { username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' };
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { accessToken: 'test-token', user } } });
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  if (demo === '1') await screen.findByText('Trưởng Cơ giới Demo', { exact: true });
  (screen.getByLabelText('Tài khoản') as HTMLInputElement).value = 'admin';
  (screen.getByLabelText('Mật khẩu', { exact: true }) as HTMLInputElement).value = 'test-password';

  fireEvent.click(screen.getByRole('button', { name: /^Admin/ }));

  expect(apiClient.post).toHaveBeenCalledOnce();
  expect(apiClient.post).toHaveBeenCalledWith('/auth/login', { username: 'admin', password: 'test-password' });
  await waitFor(() => expect(setSessionAuth).toHaveBeenCalledWith('test-token', user));
});

it('clears the password for another account before selecting Admin', async () => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '0');
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  expect(screen.getByRole('button', { name: /Trưởng Cơ giới XN Chuối DP1/ })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Tài khoản'), { target: { value: 'quanly.toanhe' } });
  const password = screen.getByLabelText('Mật khẩu', { exact: true });
  fireEvent.change(password, { target: { value: 'other-test-password' } });

  fireEvent.click(screen.getByRole('button', { name: /^Admin/ }));
  expect(screen.getByLabelText('Tài khoản')).toHaveValue('admin');
  expect(password).toHaveValue('');
  expect(password).toHaveFocus();
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('does not load demo accounts in the production build', () => {
  vi.stubEnv('DEV', false);
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  expect(screen.queryByRole('region', { name: 'Tài khoản Demo' })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /^Tài khoản mẫu$/ })).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

const mainAccounts = [
  ['Lãnh đạo KLH', 'demo.a01'],
  ['Giám đốc Ban Cơ giới', 'demo.a02'],
  ['Chuyên viên Ban Cơ giới', 'demo.a03'],
  ['Trưởng Cơ giới XN Chuối DP1', 'demo.a04.dp1'],
  ['Kế hoạch XN Chuối DP1', 'demo.a05'],
  ['Tài xế báo cáo ngày', 'taixe.mau'],
];

it.each(mainAccounts)('selects %s on the main app and signs in through password authentication', async (name, username) => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '0');
  const user = { username, fullName: name, role: 'FARM_MANAGER' };
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { accessToken: 'test-token', user } } });
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Tài khoản'), { target: { value: 'admin' } });
  fireEvent.change(screen.getByLabelText('Mật khẩu', { exact: true }), { target: { value: 'previous-password' } });
  fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
  expect(screen.getByLabelText('Tài khoản')).toHaveValue(username);
  expect(screen.getByLabelText('Mật khẩu', { exact: true })).toHaveValue('');
  expect(screen.getByLabelText('Mật khẩu', { exact: true })).toHaveFocus();
  expect(apiClient.post).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: new RegExp(name) })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Mật khẩu', { exact: true }), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
  expect(apiClient.post).toHaveBeenCalledWith('/auth/login', { username, password: 'test-password' });
  await waitFor(() => expect(setSessionAuth).toHaveBeenCalledWith('test-token', user));
});

it('displays a single support notice and accepts a retry immediately', async () => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '0');
  const message = 'Hãy liên hệ Chuyên viên cơ giới hoặc CNTT để hỗ trợ.';
  vi.mocked(apiClient.post).mockRejectedValueOnce(new AxiosError('Unauthorized', undefined, undefined, undefined,
    { status: 401, data: { message, error: { code: 'LOGIN_HELP' } }, headers: {}, statusText: '', config: {} as never }))
    .mockResolvedValueOnce({ data: { data: { accessToken: 'test-token', user: { role: 'SUPER_ADMIN' } } } });
  render(<MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/dashboard" element={<h1>Dashboard</h1>} />
  </Routes></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Tài khoản'), { target: { value: 'test' } });
  fireEvent.change(screen.getByLabelText('Mật khẩu', { exact: true }), { target: { value: 'test-input' } });
  const button = screen.getByRole('button', { name: /^Đăng nhập$/ });
  fireEvent.click(button);
  expect(await screen.findByText(message)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đã hiểu' }));
  fireEvent.click(button);
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
});
