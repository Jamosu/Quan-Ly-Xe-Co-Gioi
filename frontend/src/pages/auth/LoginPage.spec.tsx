import { AxiosError } from 'axios';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from './LoginPage';
import { apiClient, setSessionAuth, clearSessionAuth } from '../../api/client';

vi.mock('../../api/client', () => ({ apiClient: { post: vi.fn() }, setSessionAuth: vi.fn(), clearSessionAuth: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); });

it.each([
  ['Admin', 'admin'],
  ['Quản lý phần mềm', 'quanly.toanhe'],
  ['A01 · Lãnh đạo KLH', 'a01.km'],
  ['A02 · GĐ Ban Cơ giới', 'a02.km'],
  ['A03 · CV Ban Cơ giới', 'a03.km'],
  ['A04 · TCG XN DP1', 'a04.km'],
  ['A05 · Kế hoạch XN DP1', 'a05.km'],
  ['Tài xế', 'taixe.km'],
])('sends the saved default through normal login for %s', async (button, username) => {
  vi.mocked(apiClient.post).mockRejectedValue(new AxiosError('Unauthorized', undefined, undefined, undefined, { status: 401, data: { message: 'Sai mật khẩu' }, headers: {}, statusText: '', config: {} as never }));
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: button }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/auth/login', { username, password: 'Thaco@123' }));
  expect(await screen.findByText('Sai mật khẩu')).toBeInTheDocument();
  expect(setSessionAuth).not.toHaveBeenCalled();
});

it('stores the authenticated driver session for the standalone diary page', async () => {
  const navigation = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { accessToken: 'test-token', user: { role: 'DRIVER' } } } });
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Admin' }));
  await waitFor(() => expect(setSessionAuth).toHaveBeenCalledWith('test-token', expect.objectContaining({ role: 'DRIVER' })));
  expect(clearSessionAuth).not.toHaveBeenCalled();
  navigation.mockRestore();
});
