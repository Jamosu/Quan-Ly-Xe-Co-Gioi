import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { NotificationProvider } from '../../hooks/NotificationContext';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, usePermissions } from '../../store/usePermissions';
import NotificationsPage from './NotificationsPage';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), patch: vi.fn() } }));
const notice = { id: 'ALLOCATION:1', sourceType: 'FLEET_ALLOCATION_NOTICE', title: 'Bàn giao xe 203', createdAt: '2026-12-15T00:00:00Z', severity: 'INFO' };
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  useAppStore.setState({ currentUser: { id: 7, username: 'demo', fullName: 'Demo', application: 'FLEET', role: 'FARM_MANAGER', permissionGroupId: 1 } });
  usePermissions.setState({ userId: '7', access: { groupId: 1, groupCode: 'A05', isActive: true, permissions: { allocation: ['view'], menuAllocationHistory: ['view'] }, screens: [], actions: {} } });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [notice, notice] } } });
});
afterEach(cleanup);
const mount = () => render(<MemoryRouter initialEntries={['/workplace?inbox=1&noticeTab=alerts&noticeId=1']}><NotificationProvider><NotificationsPage /></NotificationProvider></MemoryRouter>);

it('uses only the authorized feed and discards its rows when access changes', async () => {
  expect(canUsePath('/thong-bao')).toBe(true);
  mount();
  expect(await screen.findByText(notice.title)).toBeVisible();
  expect(apiClient.get).toHaveBeenCalledTimes(1);
  expect(apiClient.get).toHaveBeenCalledWith('/allocation-workflow/notifications', expect.anything());
  expect(screen.queryByText('Cảnh báo vận hành')).toBeNull();
  act(() => usePermissions.setState({ access: { ...usePermissions.getState().access!, permissions: {} } }));
  await waitFor(() => expect(screen.queryByText(notice.title)).toBeNull());
  expect(canUsePath('/thong-bao')).toBe(false);
});

it('retains synthetic read receipts in this session for this account only', async () => {
  const first = mount();
  fireEvent.click(await screen.findByRole('button', { name: /Đánh dấu đã xem/ }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /Đánh dấu đã xem/ })).toBeNull());
  first.unmount();
  mount();
  expect(await screen.findByText(notice.title)).toBeVisible();
  expect(screen.queryByRole('button', { name: /Đánh dấu đã xem/ })).toBeNull();
  act(() => {
    useAppStore.setState({ currentUser: { ...useAppStore.getState().currentUser!, id: 8 } });
    usePermissions.setState({ userId: '8' });
  });
  expect(await screen.findByRole('button', { name: /Đánh dấu đã xem/ })).toBeVisible();
});

it('keeps real tasks and excludes explicit sample records without loading legacy alerts', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [notice,
    { ...notice, id: 2, title: '[MẪU UC16] Bàn giao thử' },
    { ...notice, id: 3, unit: 'DEMO-TEST', title: 'Đơn vị thử nghiệm' },
  ] } } });
  mount();
  expect(await screen.findByText(notice.title)).toBeVisible();
  expect(screen.queryByText(/Bàn giao thử|Đơn vị thử nghiệm/)).toBeNull();
  expect(apiClient.get).not.toHaveBeenCalledWith('/alerts', expect.anything());
});

it('marks all loaded pages seen despite the current search, retaining failed receipts and pending tasks', async () => {
  const records = Array.from({ length: 23 }, (_, index) => ({ ...notice, id: index, title: 'Xe số ' + index }));
  const pending = { ...notice, id: 90, sourceType: 'FLEET_COMPLIANCE', title: 'Nhắc nhập nhật ký' };
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [...records, pending] } } });
  vi.mocked(apiClient.patch).mockRejectedValueOnce(new Error('Network')).mockResolvedValueOnce({ data: {} });
  mount();
  await screen.findByRole('button', { name: /Chưa xem 24/ });
  fireEvent.change(screen.getByLabelText('Tìm thông báo'), { target: { value: 'Xe số 2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Đã xem tất cả' }));
  await screen.findByRole('alert');
  fireEvent.change(screen.getByLabelText('Tìm thông báo'), { target: { value: '' } });
  expect(screen.getByRole('button', { name: /Chưa xem 1$/ })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Đã xem tất cả' }));
  await screen.findByRole('button', { name: /Đã xem 24/ });
  expect(apiClient.patch).toHaveBeenCalledWith('/fleet-insights/reminders/90/read');
  fireEvent.click(screen.getByRole('button', { name: /Chờ xử lý 1/ }));
  expect(screen.getByText(pending.title)).toBeVisible();
  expect(screen.queryByText('Xe số 2')).toBeNull();
});
