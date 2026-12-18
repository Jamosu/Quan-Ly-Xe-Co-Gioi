import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ExceptionExplanationsPage } from './ExceptionExplanationsPage';
import { exceptionExplanationsApi as api, Explanation } from '../../api/exceptionExplanationsApi';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';

vi.mock('../../store/usePermissions', async original => ({
  ...await original<Record<string, unknown>>(), canUseScreen: vi.fn(() => true), canUsePath: vi.fn(() => true),
}));
afterEach(() => { usePermissions.setState({ access: null }); cleanup(); vi.restoreAllMocks(); });
function openPage(query: string) {
  render(<MemoryRouter initialEntries={['/giai-trinh-ngoai-le?' + query]}><ExceptionExplanationsPage /></MemoryRouter>);
}
function detail(status: string) {
  vi.spyOn(api, 'detail').mockResolvedValue({
    id: 3, inspectionId: 7, status, title: 'Đầu ca', assetCode: 'XE', assetName: 'Máy cày',
    events: [{ action: 'CREATE', actorName: 'Chuyên viên', at: '2026-12-15' }],
    submissions: [], sourceSnapshot: {}, documents: [],
  } as unknown as Explanation);
  openPage('id=3');
}
it('shows retry without offering creation on a failed source lookup', async () => {
  vi.spyOn(api, 'list').mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({ items: [], pagination: { total: 0 } });
  openPage('source=UC20&sourceId=7');
  const retry = await screen.findByRole('button', { name: 'Thử lại' });
  expect(screen.queryByText(/Chưa có phiếu/)).toBeNull();
  expect(screen.queryByText('Lập yêu cầu giải trình')).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByText(/Biên bản KT-7 · Chưa có phiếu/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Lập yêu cầu giải trình' })).toBeVisible();
});
it('keeps the source and timeline available after closure without mutation actions', async () => {
  detail('CLOSED');
  expect(await screen.findByRole('link', { name: 'Xem biên bản KT-7' })).toHaveAttribute('href', '/kiem-tra-hien-truong?id=7');
  expect(screen.getByText('Lập yêu cầu')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Giải trình|Đánh giá/ })).toBeNull();
});
it.each([['WAITING','Giải trình'],['SUPPLEMENT','Bổ sung giải trình'],['SUBMITTED','Xác nhận giải trình']])('opens the permitted action for %s', async (status, name) => {
  if (status === 'SUBMITTED') usePermissions.setState({ access: { groupCode: 'A03' } as never });
  detail(status);
  fireEvent.click(await screen.findByRole('button', { name }));
  expect(await screen.findByRole('dialog')).toBeVisible();
});
it('hides restricted actions and source when view only', async () => {
  vi.mocked(canUsePath).mockReturnValue(false);
  vi.mocked(canUseScreen).mockReturnValue(false);
  detail('WAITING');
  await screen.findByText('Lịch sử xử lý');
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Giải trình' })).toBeNull();
});
it('keeps the eye read-only and exposes a distinct explanation action', async () => {
  const row = { id: 54, inspectionId: 7, status: 'WAITING', title: 'Kiểm tra', assetCode: 'XE',
    submissions: [], sourceSnapshot: {}, documents: [], events: [] } as unknown as Explanation;
  vi.spyOn(api, 'list').mockResolvedValue({ items: [row], pagination: { total: 1 } });
  vi.spyOn(api, 'detail').mockResolvedValue(row);
  openPage('');
  const view = await screen.findByRole('button', { name: 'Xem phiếu GT-54' });
  expect(screen.getByRole('button', { name: 'Giải trình' })).toBeVisible();
  fireEvent.click(view);
  expect(await screen.findByText('Phiếu giải trình ngoại lệ')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('keeps specialist confirmation unavailable to the receiving unit', async () => {
  usePermissions.setState({ access: { groupCode: 'A04' } as never });
  detail('SUBMITTED');
  await screen.findByText('Phiếu giải trình ngoại lệ');
  expect(screen.queryByRole('button', { name: 'Xác nhận giải trình' })).toBeNull();
});
it('lets A03 complete the inspection through a review without standalone close permission', async () => {
  vi.mocked(canUseScreen).mockImplementation(key => key === 'exceptionExplanations');
  usePermissions.setState({ access: { groupCode: 'A03' } as never });
  detail('SUBMITTED');
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận giải trình' }));
  expect(await screen.findByRole('button', { name: 'Xác nhận và đóng sổ' })).toBeEnabled();
});
it('shows inspection details inside the unit dossier without a standalone menu link', async () => {
  vi.mocked(canUsePath).mockReturnValue(false);
  vi.mocked(canUseScreen).mockImplementation(key => key === 'exceptionExplanations');
  usePermissions.setState({ access: { groupCode: 'A04' } as never });
  vi.spyOn(api, 'detail').mockResolvedValue({
    id: 3, inspectionId: 7, status: 'WAITING', submissions: [], events: [], sourceSnapshot: {}, documents: [],
    unitInspections: [{ id: 7, status: 'OPEN', inspectedAt: '2026-12-16', classification: 'KHAC',
      detailsJson: { description: 'Kiểm tra đầu ca DP1' }, documents: [] }],
  } as unknown as Explanation);
  openPage('id=3');
  fireEvent.click(await screen.findByText(/Xem biên bản KT-7/));
  expect(screen.getByText('Kiểm tra đầu ca DP1')).toBeVisible();
  expect(screen.queryByRole('link', { name: /Xem biên bản/ })).toBeNull();
});
