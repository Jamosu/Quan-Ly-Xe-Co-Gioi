import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getFleetReport, type FleetReport } from '../../api/fleetReportApi';
import { useAppStore } from '../../store/useAppStore';
import { DashboardFleetTrend } from './DashboardFleetTrend';

vi.mock('../../api/fleetReportApi', () => ({ getFleetReport: vi.fn() }));
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => children,
  LineChart: ({ data }: { data: FleetReport['trend'] }) => <div data-testid="trend-data">{JSON.stringify(data)}</div>,
  CartesianGrid: () => null, Line: () => null, Tooltip: () => null, XAxis: () => null, YAxis: () => null,
}));

const points: FleetReport['trend'] = [
  { label: '2026-11-09', repair: 3, maintenance: 1, inspection: 0, transfer: 4 },
  { label: '2026-11-10', repair: 2, maintenance: 0, inspection: 1, transfer: 6 },
];

beforeEach(() => {
  useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL', selectedManagementUnit: 'ALL' });
  vi.mocked(getFleetReport).mockReset().mockResolvedValue({ trend: points } as FleetReport);
});

it('keeps the selected range when changing the trend aggregation', async () => {
  render(<DashboardFleetTrend />);
  const start = screen.getByLabelText('Từ ngày');
  const end = screen.getByLabelText('Đến ngày');
  const startDate = '2024-12-28';
  const endDate = '2025-02-10';
  fireEvent.change(start, { target: { value: startDate } });
  fireEvent.change(end, { target: { value: endDate } });
  for (const [label, bucket] of [['Ngày', 'day'], ['Tháng', 'month'], ['Năm', 'year']]) {
    const button = screen.getByRole('button', { name: label });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(start).toHaveValue(startDate);
    expect(end).toHaveValue(endDate);
    await waitFor(() => expect(getFleetReport).toHaveBeenLastCalledWith('custom', endDate, 'ALL', expect.any(AbortSignal), { startDate, endDate, bucket }, undefined));
  }
  expect(JSON.parse((await screen.findByTestId('trend-data')).textContent!)).toEqual(points);
  const totals = within(screen.getByRole('region', { name: 'Tổng lượt trong kỳ' }));
  const repair = totals.getByText('Sửa chữa').nextElementSibling!;
  const transfer = totals.getByText('Giao nhận xe').nextElementSibling!;
  expect(repair).toHaveTextContent('5');
  expect(transfer).toHaveTextContent('10');
  expect(repair.querySelector('span')).toHaveStyle({ height: '40%' });
  expect(transfer.querySelector('span')).toHaveStyle({ height: '80%' });
});

it('waits for a complete, chronological range before requesting data', async () => {
  render(<DashboardFleetTrend />);
  await screen.findByTestId('trend-data');
  vi.mocked(getFleetReport).mockClear();
  const start = screen.getByLabelText('Từ ngày');
  const end = screen.getByLabelText('Đến ngày');
  fireEvent.change(end, { target: { value: '' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Chọn đủ Từ ngày và Đến ngày.');
  fireEvent.change(start, { target: { value: '2024-12-28' } });
  fireEvent.change(end, { target: { value: '2024-12-27' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Từ ngày phải bằng hoặc trước Đến ngày.');
  expect(getFleetReport).not.toHaveBeenCalled();
  fireEvent.change(end, { target: { value: '2024-12-28' } });
  expect(await screen.findByTestId('trend-data')).toBeVisible();
  expect(getFleetReport).toHaveBeenCalledTimes(1);
});

it('reloads when the scope changes, then distinguishes an error from a successful empty period', async () => {
  render(<DashboardFleetTrend />);
  await screen.findByTestId('trend-data');
  vi.mocked(getFleetReport).mockRejectedValueOnce(new Error('API unavailable'));
  act(() => useAppStore.setState({ selectedKLH: 'SNOUL', selectedRegion: 'C5', selectedManagementUnit: '43' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Chưa tải được biểu đồ');
  expect(getFleetReport).toHaveBeenLastCalledWith('custom', expect.any(String), 'SNOUL', expect.any(AbortSignal), expect.any(Object), 'C5');
  const totals = within(screen.getByRole('region', { name: 'Tổng lượt trong kỳ' }));
  expect(totals.getByText('Sửa chữa').nextElementSibling).toHaveTextContent('—');

  vi.mocked(getFleetReport).mockResolvedValueOnce({ trend: [] } as unknown as FleetReport);
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  expect(await screen.findByText('Kỳ này chưa ghi nhận phát sinh.')).toBeVisible();
  expect(totals.getByText('Sửa chữa').nextElementSibling).toHaveTextContent('0');
  expect(screen.queryByTestId('trend-data')).not.toBeInTheDocument();
});
