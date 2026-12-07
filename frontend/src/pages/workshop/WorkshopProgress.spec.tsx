import { chooseSelect, openSelect } from '../../test/selectText';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkshopRequestsPage } from './WorkshopRequestsPage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
const request = { id: 7, code: 'SC-TEST-7', type: 'REPAIR', status: 'RECEIVED', createdAt: '2026-01-01T00:00:00Z', lastProcessedAt: '2026-02-01T00:00:00Z', issueDescription: 'Hỏng bơm', repairRoute: 'INTERNAL', vehicle: { id: 3, code: 'XE-03', name: 'Xe thật' }, documents: [{ id: 1, type: 'BM09_REQUEST', status: 'NOT_STARTED' }], history: [] };
function open(domain?: 'INSPECTION', row = request) {
  const actual = { ...row, type: domain || row.type };
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: String(url).endsWith('/7') ? actual : { items: [actual] } } }));
  return render(<MemoryRouter initialEntries={['/xuong-btsc/sua-chua']}><WorkshopRequestsPage domain={domain} /></MemoryRouter>);
}
beforeEach(() => { vi.clearAllMocks(); useAppStore.setState({ currentUser: { id: 1, fullName: 'Quản lý', username: 'qlcg.mau01', role: 'SUPER_ADMIN', code: 'QLTH-CG-MAU-01' } }); });
afterEach(cleanup);
it('shows creation and last processing dates and only the immediate next step', async () => {
  open();
  expect(await screen.findByText('SC-TEST-7')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Danh sách' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('table')).toBeVisible();
  expect(screen.getByText('Ngày lập phiếu')).toBeInTheDocument();
  expect(screen.getByText('Xử lý gần nhất')).not.toBeVisible();
  expect(screen.getByText('Hỏng bơm')).not.toBeVisible();
  fireEvent.click(screen.getByText('SC-TEST-7'));
  const step = await screen.findByLabelText('Bước cần ghi nhận');
  expect(openSelect(step).getAllByRole('option')).toHaveLength(2);
  expect(openSelect(step).queryByText('Hoàn tất')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Ngày giờ xử lý')).toBeRequired();
  expect(screen.getByLabelText('Nội dung xử lý / kết quả')).toBeRequired();
  expect(apiClient.patch).not.toHaveBeenCalled();
});
it('opens a real document form, requires information, and saves content with a processing time', async () => {
  open(); fireEvent.click(await screen.findByText('SC-TEST-7'));
  fireEvent.click(await screen.findByRole('button', { name: /BM09/ }));
  expect(screen.getByLabelText('Nội dung biểu mẫu')).toBeRequired();
  expect(screen.getByLabelText('Ngày giờ ghi nhận biểu mẫu')).toBeRequired();
  expect(apiClient.patch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Nội dung biểu mẫu'), { target: { value: 'Báo hỏng bơm; tiếp nhận từ DP2' } });
  fireEvent.change(screen.getByLabelText('Số biểu mẫu / số chứng nhận'), { target: { value: 'BM09-07' } });
  fireEvent.change(screen.getByLabelText('Ngày giờ ghi nhận biểu mẫu'), { target: { value: '2026-02-02T09:00:00' } });
  chooseSelect(screen.getByLabelText('Mức hoàn thành'), 'COMPLETED');
  vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: {} } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu biểu mẫu' }));
  await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/workshop/requests/7/documents/BM09_REQUEST', expect.objectContaining({ documentNo: 'BM09-07', status: 'COMPLETED', notes: 'Báo hỏng bơm; tiếp nhận từ DP2', processedAt: new Date('2026-02-02T09:00:00').toISOString() })));
  await waitFor(() => expect(screen.queryByLabelText('Nội dung biểu mẫu')).not.toBeInTheDocument());
});
it('records entered step data and shows API validation errors without moving the card', async () => {
  open(); fireEvent.click(await screen.findByText('SC-TEST-7'));
  chooseSelect(await screen.findByLabelText('Bước cần ghi nhận'), 'ASSESSED');
  fireEvent.change(screen.getByLabelText('Ngày giờ xử lý'), { target: { value: '2026-02-02T10:00:00' } });
  fireEvent.change(screen.getByLabelText('Nội dung xử lý / kết quả'), { target: { value: 'Đã kiểm tra bơm' } });
  vi.mocked(apiClient.patch).mockRejectedValue({ response: { data: { message: 'Cần hoàn tất BM09' } } });
  fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận: Đã đánh giá' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('BM09');
  expect(apiClient.patch).toHaveBeenCalledWith('/workshop/requests/7', expect.objectContaining({ status: 'ASSESSED', explanationReason: 'Đã kiểm tra bơm', processedAt: expect.any(String) }));
});
it('keeps old cancelled requests in intake rather than completed and permits receiving them again', async () => {
  open(undefined, { ...request, status: 'CANCELLED' });
  await screen.findByText('SC-TEST-7');
  fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
  expect(within(screen.getByRole('region', { name: 'Tiếp nhận' })).getByText('SC-TEST-7')).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Hoàn tất' })).queryByText('SC-TEST-7')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('SC-TEST-7'));
  expect(openSelect(await screen.findByLabelText('Bước cần ghi nhận')).getByRole('option', { name: 'Chờ tiếp nhận' })).toBeInTheDocument();
});
it('requires cancellation details and returns the same request to intake after confirmation', async () => {
  open(undefined, { ...request, status: 'IN_PROGRESS' });
  fireEvent.click(await screen.findByText('SC-TEST-7'));
  fireEvent.click(await screen.findByRole('button', { name: 'Hủy xử lý · về tiếp nhận' }));
  expect(screen.getByText(/Phiếu sẽ về Chờ tiếp nhận/)).toBeInTheDocument();
  expect(screen.getByLabelText('Lý do hủy xử lý *')).toBeRequired();
  expect(apiClient.patch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Lý do hủy xử lý *'), { target: { value: 'Làm lại phương án' } });
  fireEvent.change(screen.getByLabelText('Nội dung xử lý / kết quả'), { target: { value: 'Tiếp nhận lại phiếu' } });
  fireEvent.change(screen.getByLabelText('Ngày giờ xử lý'), { target: { value: '2026-02-02T10:00:00' } });
  vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: { ...request, status: 'RECEIVED' } } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy xử lý · về tiếp nhận' }));
  await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/workshop/requests/7', expect.objectContaining({ status: 'CANCELLED', cancellationReason: 'Làm lại phương án', explanationReason: 'Tiếp nhận lại phiếu' })));
  await waitFor(() => expect(screen.queryByLabelText('Lý do hủy xử lý *')).not.toBeInTheDocument());
  expect(openSelect(screen.getByLabelText('Bước cần ghi nhận')).getByRole('option', { name: 'Đã đánh giá' })).toBeInTheDocument();
});
it('uses an independent inspection workflow and hides editing from drivers', async () => {
  useAppStore.setState({ currentUser: { id: 2, fullName: 'Lái xe', username: 'driver', role: 'DRIVER' } });
  open('INSPECTION'); fireEvent.click(await screen.findByText('SC-TEST-7'));
  await screen.findByText('Hồ sơ biểu mẫu');
  expect(apiClient.get).toHaveBeenCalledWith('/workshop/requests', expect.objectContaining({ params: expect.objectContaining({ type: 'INSPECTION' }) }));
  expect(screen.queryByLabelText('Bước cần ghi nhận')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Lập phiếu kiểm định' })).not.toBeInTheDocument();
});
