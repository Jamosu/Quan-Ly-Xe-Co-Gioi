import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { chooseSelect } from '../../test/selectText';
import WorkshopProgress from './WorkshopProgress';
import { readProgress } from './progressModel';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
const repair = {
  id: 1,
  type: 'REPAIR' as const,
  status: 'IN_PROGRESS',
  createdAt: '2026-04-05T01:00:00Z',
  plannedEndAt: '2020-04-05T01:00:00Z',
  incidentLocation: 'Xưởng A',
  vehicle: { code: 'XE-01', name: 'Máy đào', plate: '82C-55', complexCode: 'KM', regionCode: 'R', managementUnitId: 4 },
  issueDescription:
    'SC-00001 · Sửa chữa · Xưởng A · Chờ đánh giá · Thợ chính An · Thợ hỗ trợ Bình · Ca làm Sáng\nKiểm tra bơm',
};
const waiting = {
  ...repair,
  id: 2,
  status: 'RECEIVED',
  plannedEndAt: undefined,
  vehicle: { ...repair.vehicle, code: 'XE-02', managementUnitId: 5 },
  issueDescription: 'SC-00002 · Sửa chữa · Xưởng A · Chờ tiếp nhận',
};
function open(suffix = '') {
  render(
    <MemoryRouter initialEntries={['/xuong-btsc/theo-doi' + suffix]}>
      <WorkshopProgress />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  useAppStore.setState({
    currentUser: { id: 1, username: 'test', role: 'SUPER_ADMIN', application: 'FLEET', fullName: 'Thử nghiệm' },
    selectedKLH: 'ALL',
    selectedRegion: 'ALL',
    selectedManagementUnit: 'ALL',
  });
  vi.mocked(apiClient.get).mockImplementation(async (_, config) => ({
    data: { data: (config.params as { ownership: string }).ownership === 'KLH' ? [repair, waiting] : [] },
  }));
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it('keeps filters across list, Kanban and header refresh, showing crew separately without editing', async () => {
  open();
  expect(await screen.findByText('SC-00001')).toBeVisible();
  expect(screen.getByRole('table')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByLabelText('Thợ chính hoặc hỗ trợ'), 'Bình');
  expect(screen.queryByText('SC-00002')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
  const lane = within(screen.getByRole('region', { name: 'Đánh giá & bàn giao' }));
  fireEvent.click(lane.getByText('SC-00001'));
  const dialog = within(screen.getByRole('dialog'));
  for (const label of ['Bình', 'An', 'Sáng', 'Kiểm tra bơm']) expect(dialog.getByText(label)).toBeVisible();
  fireEvent(window, new Event('thaco_refresh_current_page'));
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(4));
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(apiClient.patch).not.toHaveBeenCalled();
  expect(apiClient.post).not.toHaveBeenCalled();
});
it('supports a direct board link, zero lanes, metrics and accent-free search', async () => {
  open('?view=kanban');
  await screen.findByText('SC-00002');
  expect(within(screen.getByRole('region', { name: 'Đã bàn giao' })).getByText('0')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Chưa phân công/, pressed: false }));
  expect(screen.queryByText('SC-00001')).toBeNull();
  fireEvent.click(screen.getByText('Xóa bộ lọc'));
  fireEvent.change(screen.getByLabelText('Tìm phiếu'), { target: { value: 'binh bom' } });
  expect(screen.getByText('SC-00001')).toBeVisible();
  expect(screen.queryByText('SC-00002')).toBeNull();
});
it('respects the vehicle scope for both views', async () => {
  useAppStore.setState({ selectedKLH: 'KM', selectedRegion: 'R', selectedManagementUnit: '4' });
  open();
  await screen.findByText('SC-00001');
  expect(screen.queryByText('SC-00002')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
  expect(screen.queryByText('SC-00002')).toBeNull();
});
it('distinguishes actual stages, cancellations, legacy records and free text', () => {
  expect(readProgress({ ...repair, status: 'CANCELLED' }).lane).toBe('cancel');
  expect(readProgress({ ...repair, status: 'PLANNED' }).unassigned).toBe(false);
  expect(readProgress({ ...repair, status: 'COMPLETED' }).late).toBe(false);
  expect(
    readProgress({
      ...repair,
      issueDescription: 'SC-00001 · Sửa chữa · Xưởng A · Đang thực hiện · Thợ chính An · Dự kiến 10h · Lỗi bơm',
    }),
  ).toMatchObject({ lead: 'An', issue: 'Lỗi bơm', lane: 'work' });
  expect(
    readProgress({ ...waiting, issueDescription: waiting.issueDescription + '\nThợ chính Dũng · Chờ đánh giá' }),
  ).toMatchObject({ lead: '', lane: 'intake' });
});
it('does not present request failure as zero tickets', async () => {
  vi.mocked(apiClient.get).mockRejectedValue(new Error('offline'));
  open();
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByText('Tất cả phiếu')).toBeNull();
});
