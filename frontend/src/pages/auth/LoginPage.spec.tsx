import { AxiosError } from 'axios';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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

it('links to the separate demo and lets Admin enter their own password', async () => {
  vi.stubEnv('VITE_FLEET_PRESENTATION_DEMO', '0');
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: /Trưởng Cơ giới Demo/ })).toHaveAttribute('href', 'http://127.0.0.1:5176/login#test.a04');
  fireEvent.click(screen.getByRole('button', { name: /^Admin/ }));
  expect(screen.getByDisplayValue('admin')).toBeInTheDocument();
  expect(screen.getByPlaceholderText('••••••••••••')).toHaveFocus();
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('does not load demo accounts in the production build', () => {
  vi.stubEnv('DEV', false);
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  expect(screen.queryByRole('region', { name: 'Tài khoản Demo' })).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});
