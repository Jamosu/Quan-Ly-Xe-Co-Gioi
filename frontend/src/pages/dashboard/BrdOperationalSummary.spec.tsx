import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { it, expect, vi } from 'vitest';
import { BrdOperationalSummary } from './BrdOperationalSummary';
import { fleetOperationsApi, type OperationalReport } from '../../api/fleetOperationsApi';
import { canUseScreen } from '../../store/usePermissions';
vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: { report: vi.fn() } }));
vi.mock('../../store/usePermissions', () => ({ usePermissions: () => null, canUseScreen: vi.fn(() => true), canUsePath: () => false }));

const compliance = {
  expectedDays: 0, dueDays: 0, dueOnTime: 0, dueUnverified: 0, unverified: 0,
  onTime: 0, late: 0, missing: 0, pending: 0, withinDeadline: 0, onTimeRate: null,
};
const emptyReport: OperationalReport = {
  from: '2026-11-18', to: '2026-11-18', states: { UNREPORTED: 7 }, unassignedDays: 99,
  officialCount: 0, pendingCount: 0, hours: 0, receivedFuel: 0, standardFuel: 0, compliance,
  units: [], unitSummary: [], daily: [], registry: [], contactCompliance: [], productivityByAsset: [],
  usage: [], productivity: [], demand: [], decisions: [], batches: [], exceptions: [], inspections: [],
  loans: [], integrations: {}, sanctions: '', note: '',
};

it('restores the daily overview with selected unit scope and counts unreported states rather than missing contacts', async () => {
 vi.mocked(fleetOperationsApi.report).mockResolvedValue({
   ...emptyReport,
   unitSummary: [{ id: 128, name: 'XN thử', complexCode: 'KOUN_MOM', total: 7, working: 0, states: { UNREPORTED: 7 }, compliance }],
 });
 render(<MemoryRouter><BrdOperationalSummary date="2026-11-18" managementUnitId={128} /></MemoryRouter>);
 expect(await screen.findByText('Chưa có nhật ký xác nhận')).toBeVisible();
 expect(await screen.findByRole('region', { name: 'Tiến độ xác nhận' })).toBeVisible();
 expect(await screen.findByRole('button', { name: /Chưa có nhật ký xác nhận.*7/ })).toBeVisible();
 const operation = within(screen.getByRole('region', { name: 'Vận hành hôm nay' }));
 expect(operation.getByText(/Chưa có tình trạng vận hành.*18\/11\/2026/)).toBeVisible();
 expect(operation.getByText('Xe chưa có nhật ký xác nhận').parentElement).toHaveTextContent(/xác nhận7$/);
 expect(operation.getByText('Hoạt động', { exact: true }).parentElement).toHaveTextContent('—');
 expect(operation.getByText('Giờ máy đã xác nhận').parentElement).toHaveTextContent('—');
 expect(operation.getByText('Nhiên liệu cấp / định mức (lít)').parentElement).toHaveTextContent('—');
 expect(operation.getByText('Chưa có xác nhận')).toBeVisible();
 expect(operation.getByText('Nhập liệu đúng hạn theo xí nghiệp', { exact: true })).toBeVisible();
 expect(screen.queryByText('99')).toBeNull();
 expect(screen.queryByText(/0% hoạt động/)).toBeNull();
 expect(screen.getByText('Tiến độ công việc')).toBeVisible();
 expect(fleetOperationsApi.report).toHaveBeenCalledWith(expect.objectContaining({ reportContext: 'WORKPLACE', managementUnitId: 128, date: '2026-11-18' }), expect.any(AbortSignal));
});

it('shows confirmed counts, including real zeros, alongside the number of vehicles without confirmation', async () => {
  vi.mocked(fleetOperationsApi.report).mockResolvedValue({
    ...emptyReport,
    officialCount: 1, pendingCount: 2, states: { WORKING: 1, READY_IDLE: 1, UNREPORTED: 3 },
    hours: 4, receivedFuel: 10, standardFuel: 12,
  });
  render(<MemoryRouter><BrdOperationalSummary date="2026-11-18" /></MemoryRouter>);

  const operation = within(await screen.findByRole('region', { name: 'Vận hành hôm nay' }));
  expect(operation.queryByText(/Chưa có tình trạng vận hành/)).not.toBeInTheDocument();
  expect(within(operation.getByText('Hoạt động', { exact: true }).parentElement!).getByText('1')).toBeVisible();
  expect(within(operation.getByText('Hỏng, chờ xử lý').parentElement!).getByText('0')).toBeVisible();
  expect(operation.getByText('Xe chưa có nhật ký xác nhận').parentElement).toHaveTextContent(/xác nhận3$/);
  expect(operation.getByText('Giờ máy đã xác nhận').parentElement).toHaveTextContent(/xác nhận4$/);
  expect(operation.getByText('Nhiên liệu cấp / định mức (lít)').parentElement).toHaveTextContent('10 / 12');
});

it('shows diary and progress for a planner and hides unrelated Workplace sections', async () => {
  vi.mocked(canUseScreen).mockImplementation(screen => ['workplace', 'dailyReports', 'workPlans'].includes(screen));
  vi.mocked(fleetOperationsApi.report).mockResolvedValue(emptyReport);
  try {
    render(<MemoryRouter><BrdOperationalSummary date="2026-11-18" /></MemoryRouter>);
    expect(await screen.findByText('Tiến độ công việc')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Nhật ký' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Ngoại lệ cần xử lý' })).toBeNull();
    expect(screen.queryByText('Nhiên liệu cấp / định mức (lít)')).toBeNull();
    expect(screen.queryByText('Đạt năng suất định mức')).toBeNull();
  } finally {
    vi.mocked(canUseScreen).mockImplementation(() => true);
  }
});
