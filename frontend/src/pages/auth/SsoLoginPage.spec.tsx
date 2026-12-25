import { AxiosError } from 'axios';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SsoLoginPage } from './SsoLoginPage';
import { LoginPage } from './LoginPage';
import { rememberAccount } from './rememberedLogin';
import { apiClient, setSessionAuth } from '../../api/client';

vi.mock('../../api/client', () => ({ apiClient: { post: vi.fn() }, setSessionAuth: vi.fn() }));

const renderAt = (path: string) => render(<MemoryRouter initialEntries={[path]}>
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/sso" element={<SsoLoginPage />} />
    <Route path="/sso/:token" element={<SsoLoginPage />} />
    <Route path="/dashboard" element={<h1>Dashboard</h1>} />
  </Routes>
</MemoryRouter>);

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => rememberAccount());

it('opens the dashboard with an independently verified browser session after an invalid launch', async () => {
  rememberAccount(7);
  const user = { id: 7, role: 'FARM_MANAGER', complexCode: 'KOUN_MOM' };
  const response = { status: 401, data: { error: { code: 'SSO_INVALID' } } };
  vi.mocked(apiClient.post).mockRejectedValueOnce(new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, response as any))
    .mockResolvedValueOnce({ data: { data: { user, accessToken: 'fresh-session' } } });
  renderAt('/sso/workspace-token');
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  expect(apiClient.post).toHaveBeenNthCalledWith(2, '/auth/remembered', { workplaceToken: 'workspace-token' }, expect.any(Object));
  expect(setSessionAuth).toHaveBeenCalledWith('fresh-session', user);
});

it('does not retry without the Workplace context if the device cannot be restored', async () => {
  rememberAccount(7);
  const response = { status: 401, data: { error: { code: 'SSO_INVALID' } } };
  vi.mocked(apiClient.post).mockRejectedValueOnce(new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, response as any))
    .mockResolvedValueOnce({ data: { data: { restored: false } } });
  renderAt('/sso/other-account');
  expect(await screen.findByRole('alert')).toHaveTextContent('không xác minh được');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(apiClient.post).toHaveBeenCalledTimes(2);
  expect(setSessionAuth).not.toHaveBeenCalled();
});

it.each(['SSO_PENDING', 'SSO_REJECTED', 'SSO_INACTIVE', 'SSO_EXPIRED'])('does not use a remembered device for %s', async code => {
  rememberAccount(7);
  const response = { status: 403, data: { message: 'Đã từ chối', error: { code } } };
  vi.mocked(apiClient.post).mockRejectedValueOnce(new AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined, response as any));
  renderAt('/sso/workspace-token');
  expect(await screen.findByRole('alert')).toHaveTextContent('Đã từ chối');
  expect(apiClient.post).toHaveBeenCalledTimes(1);
  expect(setSessionAuth).not.toHaveBeenCalled();
});

it.each(['SSO_INVALID', 'SSO_CONFIG'])('stays on the SSO page for %s and offers manual login only on request', async code => {
  const response = { status: code === 'SSO_CONFIG' ? 503 : 401, data: { error: { code } } };
  vi.mocked(apiClient.post).mockRejectedValue(new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, response as any));
  renderAt('/sso/workspace-token');
  expect(await screen.findByRole('alert')).toHaveTextContent(code === 'SSO_CONFIG' ? 'chưa đầy đủ' : 'không xác minh được');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Đăng nhập bằng tài khoản Fleet' })).toHaveAttribute('href', '/login');
  expect(setSessionAuth).not.toHaveBeenCalled();
  expect(apiClient.post).toHaveBeenCalledTimes(1);
});

it('keeps the reopen instruction for an expired token', async () => {
  const response = { status: 401, data: { message: 'Mã đăng nhập đã hết hạn.', error: { code: 'SSO_EXPIRED' } } };
  vi.mocked(apiClient.post).mockRejectedValue(new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, response as any));
  renderAt('/sso/workspace-token');
  expect(await screen.findByRole('alert')).toHaveTextContent('đã hết hạn');
  expect(setSessionAuth).not.toHaveBeenCalled();
});

it('opens the dashboard directly on the first verified Workplace launch without a remembered browser', async () => {
  const user = { id: 7, username: 'nv.a', role: 'FARM_MANAGER', complexCode: 'KOUN_MOM' };
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { accessToken: 'fleet-token', user } } });
  expect(localStorage.getItem('fleet_remember_browser')).toBeNull();
  renderAt('/sso/workspace-token');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  expect(apiClient.post).toHaveBeenCalledTimes(1);
  expect(apiClient.post).toHaveBeenCalledWith('/auth/sso', { token: 'workspace-token' });
  expect(setSessionAuth).toHaveBeenCalledWith('fleet-token', user);
  expect(window.location.pathname).toBe('/sso');
});

it('explains a refused Workspace account and offers the password form', async () => {
  const response = { status: 401, data: { message: 'Tài khoản nv.b@thagrico.vn chưa được cấp quyền' } };
  vi.mocked(apiClient.post).mockRejectedValue(new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, response as any));
  renderAt('/sso/workspace-token');
  expect(await screen.findByRole('alert')).toHaveTextContent('chưa được cấp quyền');
  expect(screen.getByRole('link', { name: 'Đăng nhập bằng tài khoản Fleet' })).toHaveAttribute('href', '/login');
  expect(setSessionAuth).not.toHaveBeenCalled();
});

it('asks to reopen from Workspace when no token arrives', async () => {
  renderAt('/sso');
  expect(await screen.findByRole('alert')).toHaveTextContent('Thiếu token');
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('tells a first-time Workspace user that the account request was sent', async () => {
  const response = { status: 403, data: { message: 'Đã gửi yêu cầu cấp tài khoản cho nv.b@thagrico.vn. Admin sẽ duyệt, cấp quyền và khu vực.', error: { code: 'SSO_PENDING' } } };
  vi.mocked(apiClient.post).mockRejectedValue(new AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined, response as any));
  renderAt('/sso/workspace-token');
  expect(await screen.findByRole('heading', { name: 'Đã gửi yêu cầu cấp tài khoản' })).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Admin sẽ duyệt');
  expect(setSessionAuth).not.toHaveBeenCalled();
});
