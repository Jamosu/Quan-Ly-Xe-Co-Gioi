import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { FleetTransferHistory } from './FleetTransferHistory';
import { fleetTransfersApi } from '../../api/fleetTransfersApi';
import { fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../api/fleetTransfersApi', async original => ({ ...await original<any>(), fleetTransfersApi: { list: vi.fn(), advance: vi.fn(), correctHandoverDate: vi.fn(), correctAllocationDate: vi.fn() } }));
vi.mock('../../api/fleetBorrowingsApi', async original => ({ ...await original<any>(), fleetBorrowingsApi: { list: vi.fn() } }));
beforeEach(() => { vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([]); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe('Combined transfer and borrowing history', () => {
  it('preserves transfer events and shows empty borrowing history without fabricated entries', async () => {
    useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' } });
    vi.mocked(fleetTransfersApi.list).mockResolvedValue([{ id: 1, kind: 'TRANSFER', stage: 'COMPLETED', assetCode: 'XE1', assetName: 'Xe 1', toUnitId: 2, toUnitCode: 'DP2', toUnitName: 'XN DP2', fromUnitName: 'XN DP1', requestedDate: '2026-10-08', reason: 'Bố trí công việc', receiverPerson: 'Người nhận', createdAt: '2026-10-08', updatedAt: '2026-10-09', events: [{ action: 'receive', actorId: 1, actorName: 'Admin', at: '2026-10-09', note: 'Đã nhận' }] }]);
    render(<MemoryRouter><FleetTransferHistory vehicleId={1} /></MemoryRouter>);
    expect(await screen.findByText(/GN-1 · Điều chuyển/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mượn xe' }));
    expect(screen.getByText(/Chưa có dữ liệu lịch sử mượn xe/)).toBeInTheDocument();
    expect(screen.queryByText(/GN-1 · Điều chuyển/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Điều chuyển' }));
    expect(screen.getByText(/GN-1 · Điều chuyển/)).toBeInTheDocument();
  });
  it('reads scoped transfer history for managers', async () => {
    vi.mocked(fleetTransfersApi.list).mockClear();
    useAppStore.setState({ currentUser: { id: 2, username: 'manager', fullName: 'Manager', role: 'FARM_MANAGER' } });
    render(<MemoryRouter><FleetTransferHistory vehicleId={1} /></MemoryRouter>);
    vi.mocked(fleetTransfersApi.list).mockResolvedValue([]);
    await waitFor(() => expect(fleetTransfersApi.list).toHaveBeenCalledWith({ vehicleId: 1, implementId: undefined }));
  });
});

const record = { id: 12, kind: 'TRANSFER', stage: 'HANDED_OVER', vehicleId: 1, assetCode: 'XE1', assetName: 'Xe 1', fromUnitName: 'XN LP1', toUnitId: 2, toUnitCode: 'DP2', toUnitName: 'XN DP2', requestedDate: '2026-10-07T17:00:00Z', receiverPerson: 'Người nhận', reason: 'Điều chuyển', createdAt: '2026-10-07', updatedAt: '2026-10-08', events: [], fromRegion: { code: 'LP', name: 'Khu vực Lumphat', complexCode: 'KOUN_MOM', vehicleRegionCode: 'LP' }, toRegion: { code: 'DP', name: 'Khu vực Daun Penh', complexCode: 'KOUN_MOM', vehicleRegionCode: 'DP' }, regionSource: 'SNAPSHOT' } as const;
const open = async (rows: any[] = []) => {
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' } });
  vi.mocked(fleetTransfersApi.list).mockResolvedValue(rows);
  render(<MemoryRouter><FleetTransferHistory vehicleId={1} allocationDate="2020-01-03T17:00:00Z" currentRegion="Khu vực Lumphat" currentUnit="XN LP1" /></MemoryRouter>);
  await waitFor(() => expect(fleetTransfersApi.list).toHaveBeenCalled());
};

it('shows Vietnamese activity names and recovers the author of an older proposal', async () => {
  await open([{ ...record, kind: 'RECALL', workflowVersion: 1, stage: 'PROPOSED', toUnitName: 'Chưa phân bổ', createdBy: { fullName: 'Nguyễn Văn An' }, events: [{ action: 'propose', actorId: 3, at: '2026-11-09T08:00:00Z', note: 'Thu hồi theo nhu cầu' }] }]);
  expect(await screen.findByText('Lập đề xuất · Nguyễn Văn An')).toBeVisible();
  expect(screen.queryByText(/\bpropose\b/)).not.toBeInTheDocument();
});

it('shows each slip’s dates in the closed history card', async () => {
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([{
    id: 6, code: 'PM-06', assetCode: 'XE1', assetName: 'Xe 1', assetSnapshot: { type: 'VEHICLE' },
    fromUnitId: 1, toUnitId: 2, fromUnitName: 'XN LP1', toUnitName: 'XN DP2', complexCode: 'KOUN_MOM',
    createdAt: '2026-11-01T03:00:00Z', updatedAt: '2026-11-02T03:00:00Z',
    startAt: '2026-11-03T17:00:00Z', endAt: '2026-11-06T17:00:00Z',
    purpose: 'Phục vụ công việc', stage: 'COMPLETED', version: 1, allowedActions: [], overdue: false, events: [],
  }]);
  await open([{ ...record, stage: 'COMPLETED', workflowVersion: 1, createdAt: '2026-10-06T03:00:00Z', events: [{ action: 'prepare_handover', actorId: 7, actorName: 'Nguyễn Văn A', at: '2026-10-08', note: 'Lập biên bản' }] }]);
  expect(await screen.findByText('Mượn từ 4/11/2026 đến 6/11/2026')).toBeVisible();
  expect(screen.getByText('Ngày lập phiếu: 1/11/2026')).toBeVisible();
  expect(await screen.findByText('Ngày hiệu lực: 8/10/2026')).toBeVisible();
  expect(screen.getByText('Người lập biên bản').parentElement).toHaveTextContent('Người lập biên bản Nguyễn Văn A');
  expect(screen.getByText('Ngày lập phiếu: 6/10/2026')).toBeVisible();
});
it('shows frozen source/destination regions and edits the effective date without replacing receipt timestamps', async () => {
  await open([{ ...record, stage: 'COMPLETED', receivedAt: '2026-10-09T01:00:00Z' }]);
  expect(await screen.findByText('Khu vực Lumphat · KOUN_MOM')).toBeTruthy();
  expect(screen.getByText('Khu vực Daun Penh · KOUN_MOM')).toBeTruthy();
  vi.mocked(fleetTransfersApi.correctHandoverDate).mockResolvedValue({ ...record, stage: 'COMPLETED', requestedDate: '2026-10-05T17:00:00Z', receivedAt: '2026-10-09T01:00:00Z', events: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Sửa ngày bàn giao GN-12' }));
  expect(screen.getByLabelText('Ngày bàn giao')).toHaveValue('2026-10-08');
  fireEvent.change(screen.getByLabelText('Ngày bàn giao'), { target: { value: '2026-10-06' } });
  fireEvent.change(screen.getByLabelText('Lý do chỉnh sửa ngày'), { target: { value: 'Đối chiếu biên bản' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi giao nhận' }));
  await waitFor(() => expect(fleetTransfersApi.correctHandoverDate).toHaveBeenCalledWith(12, { handoverDate: '2026-10-06', note: 'Đối chiếu biên bản' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Đã lưu');
  expect(screen.getByText(/Ngày tiếp nhận ghi nhận:.*9\/10\/2026/)).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Mở hồ sơ giao nhận' })).toBeNull();
});
it('edits the imported allocation date without inventing a transfer record', async () => {
  await open();
  fireEvent.click(await screen.findByRole('button', { name: 'Sửa ngày bàn giao / phân bổ' }));
  expect(screen.getByLabelText('Ngày bàn giao')).toHaveValue('2020-01-04');
  expect(screen.getByRole('button', { name: 'Lưu thay đổi giao nhận' })).toBeDisabled();
  vi.mocked(fleetTransfersApi.correctAllocationDate).mockResolvedValue({ allocationDate: '2020-01-05T17:00:00Z' });
  fireEvent.change(screen.getByLabelText('Ngày bàn giao'), { target: { value: '2020-01-06' } });
  fireEvent.change(screen.getByLabelText('Lý do chỉnh sửa ngày'), { target: { value: 'Sửa ngày nhập' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi giao nhận' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Đã lưu');
  expect(fleetTransfersApi.correctAllocationDate).toHaveBeenCalledWith(1, { handoverDate: '2020-01-06', note: 'Sửa ngày nhập' });
  expect(screen.queryByText(/GN-/)).toBeNull();
  expect(screen.getByText('6/1/2020')).toBeTruthy();
});
it('completes receipt inside vehicle details and retains the handover route', async () => {
  await open([{ ...record }]);
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận tiếp nhận' }));
  vi.mocked(fleetTransfersApi.advance).mockResolvedValue({ ...record, stage: 'COMPLETED', receivedAt: '2026-10-09', events: [] });
  fireEvent.change(screen.getByLabelText('Nội dung xác nhận giao nhận'), { target: { value: 'Đã nhận tại xí nghiệp' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi giao nhận' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Đã lưu');
  expect(fleetTransfersApi.advance).toHaveBeenCalledWith(12, { action: 'receive', note: 'Đã nhận tại xí nghiệp', documentRef: undefined });
  expect(screen.getByText('Khu vực Daun Penh · KOUN_MOM')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Xác nhận tiếp nhận' })).toBeNull();
});
it('keeps an unsuccessful date correction open and does not show a saved date', async () => {
  await open();
  vi.mocked(fleetTransfersApi.correctAllocationDate).mockRejectedValue({ response: { data: { message: 'Không lưu được nhật ký' } } });
  fireEvent.click(await screen.findByRole('button', { name: 'Sửa ngày bàn giao / phân bổ' }));
  fireEvent.change(screen.getByLabelText('Ngày bàn giao'), { target: { value: '2020-01-06' } });
  fireEvent.change(screen.getByLabelText('Lý do chỉnh sửa ngày'), { target: { value: 'Đối chiếu ngày' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi giao nhận' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Không lưu được nhật ký');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByLabelText('Lý do chỉnh sửa ngày')).toHaveValue('Đối chiếu ngày');
  expect(screen.getByText('4/1/2020')).toBeTruthy();
});

