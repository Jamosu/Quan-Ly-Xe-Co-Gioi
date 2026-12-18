import { AxiosError } from 'axios';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from './LoginPage';
import { apiClient } from '../../api/client';

vi.mock('../../api/client', () => ({ apiClient: { post: vi.fn() }, setSessionAuth: vi.fn(), clearSessionAuth: vi.fn() }));

it('displays a single support notice and accepts a retry immediately', async () => {
  const message = 'Hãy liên hệ Chuyên viên cơ giới hoặc CNTT để hỗ trợ.';
  vi.mocked(apiClient.post).mockRejectedValueOnce(new AxiosError('Unauthorized', undefined, undefined, undefined,
    { status: 401, data: { message, error: { code: 'LOGIN_HELP' } }, headers: {}, statusText: '', config: {} as never }))
    .mockResolvedValueOnce({ data: { data: { accessToken: 'test-token', user: { role: 'SUPER_ADMIN' } } } });
  render(<MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/dashboard" element={<h1>Dashboard</h1>} />
  </Routes></MemoryRouter>);
  fireEvent.change(screen.getByPlaceholderText(/^Nhập tên đăng nhập/), { target: { value: 'test' } });
  fireEvent.change(screen.getByPlaceholderText(/^•+$/), { target: { value: 'test-input' } });
  const button = screen.getByRole('button', { name: /^Đăng nhập$/ });
  fireEvent.click(button);
  expect(await screen.findByText(message)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đã hiểu' }));
  fireEvent.click(button);
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
});
