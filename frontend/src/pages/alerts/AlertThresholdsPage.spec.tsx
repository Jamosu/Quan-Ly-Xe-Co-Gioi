import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AlertThresholdsPage } from './AlertThresholdsPage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { ALERT_CATEGORY_LABELS } from '../../utils/alertNavigation';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn() } }));
beforeEach(() => { vi.clearAllMocks(); });
it('replaces statistic cards with distinct total, active, disabled and draft filters', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [
    { id: 1, code: 'A', name: 'Active GPS', category: 'GPS', severity: 'WARNING', status: 'ACTIVE' },
    { id: 2, code: 'D', name: 'Disabled GPS', category: 'GPS', severity: 'WARNING', status: 'DISABLED' },
    { id: 3, code: 'R', name: 'Draft GPS', category: 'GPS', severity: 'INFO', status: 'DRAFT' },
    { id: 4, code: 'F', name: 'Fuel excluded', category: 'FUEL', severity: 'INFO', status: 'ACTIVE' },
  ] } });
  const view = render(<MemoryRouter><AlertThresholdsPage fleetCatalog embedded /></MemoryRouter>);
  await screen.findByText('Active GPS');
  const group = within(screen.getByRole('group', { name: 'Lọc trạng thái quy tắc' }));
  expect(screen.queryByRole('heading', { name: 'Quy tắc cảnh báo' })).toBeNull();
  expect(screen.getByRole('group', { name: 'Lọc trạng thái quy tắc' }).closest('.data-table-filter-summary')).not.toBeNull();
  expect(group.getByRole('button', { name: /^Tổng/ })).toHaveTextContent('3');
  for (const label of ['Bật', 'Tắt', 'Nháp']) expect(group.getByRole('button', { name: new RegExp('^' + label) })).toHaveTextContent('1');
  fireEvent.click(group.getByRole('button', { name: /^Tắt/ }));
  expect(screen.getByText('Disabled GPS')).toBeInTheDocument(); expect(screen.queryByText('Draft GPS')).toBeNull(); expect(screen.queryByText('Active GPS')).toBeNull();
  fireEvent.click(group.getByRole('button', { name: /^Nháp/ }));
  expect(screen.getByText('Draft GPS')).toBeInTheDocument(); expect(screen.queryByText('Disabled GPS')).toBeNull();
  fireEvent.click(group.getByRole('button', { name: /^Bật/ }));
  expect(screen.getByText('Active GPS')).toBeInTheDocument(); expect(screen.queryByText('Draft GPS')).toBeNull();
  fireEvent.click(group.getByRole('button', { name: /^Tổng/ }));
  expect(screen.getByText('Disabled GPS')).toBeInTheDocument(); expect(screen.getByText('Draft GPS')).toBeInTheDocument();
  expect(screen.queryByText('Fuel excluded')).toBeNull(); expect(view.container.querySelector('.stat-card')).toBeNull();
  fireEvent.click(group.getByRole('button', { name: /^Nháp/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
  expect(group.getByRole('button', { name: /^Tổng/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Active GPS')).toBeInTheDocument();
});
it('keeps the fleet catalog free of fuel rules and refreshes through the shared header event', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [
    { id: 1, code: 'GPS_OFFLINE', name: 'Mất kết nối GPS', category: 'GPS', severity: 'WARNING', status: 'DRAFT' },
    { id: 2, code: 'FUEL_SUDDEN_DROP', name: 'Sụt dầu', category: 'FUEL', severity: 'WARNING', status: 'DRAFT' },
  ] } });
  render(<MemoryRouter><AlertThresholdsPage fleetCatalog /></MemoryRouter>);
  expect(await screen.findByText('Mất kết nối GPS')).toBeInTheDocument();
  expect(screen.queryByText('Sụt dầu')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));
});

it('labels rental alerts without offering unsupported rental rule creation', async () => {
  const previousUser = useAppStore.getState().currentUser;
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [] } });
  try {
    render(<MemoryRouter><AlertThresholdsPage /></MemoryRouter>);
    expect(screen.queryByText('Kênh thông báo')).toBeNull();
    expect(screen.queryByText('Thông báo Web')).toBeNull();
    expect(screen.queryByText('Chỉ kích hoạt cảnh báo khi có nguồn đo và ngưỡng áp dụng đã được xác nhận.')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm quy tắc' }));
    expect(ALERT_CATEGORY_LABELS.COMPLIANCE).toBe('Hạn thuê Xe/MMTB');
    expect(screen.queryByRole('option', { name: 'Hạn thuê Xe/MMTB' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Nhiên liệu|tài xế/ })).not.toBeInTheDocument();
  } finally { act(() => useAppStore.setState({ currentUser: previousUser })); }
});
