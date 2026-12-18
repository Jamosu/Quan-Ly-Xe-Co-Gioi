import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FleetBorrowingPage } from './FleetBorrowingPage';
import { useAppStore } from '../../store/useAppStore';
import { fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn().mockResolvedValue({ data: { data: [{ code: 'CONSTRUCTION', name: 'Máy công trình' }] } }) } }));
vi.mock('../../api/fleetBorrowingsApi', async original => ({ ...await original<typeof import('../../api/fleetBorrowingsApi')>(), fleetBorrowingsApi: { context: vi.fn(), list: vi.fn(), detail: vi.fn(), create: vi.fn(), advance: vi.fn() } }));
const record: any = { id: 1, code: 'PM-01', assetCode: 'XE-07', assetName: 'Máy đào', vehicleId: 7, fromUnitId: 3, toUnitId: 4, fromUnitName: 'XN A', toUnitName: 'XN B', complexCode: 'KOUN_MOM', assetSnapshot: { type: 'VEHICLE', group: 'CONSTRUCTION' }, startAt: '2026-11-01T00:00:00+07:00', endAt: '2026-11-03T00:00:00+07:00', purpose: 'Thi công đường', stage: 'PENDING_CG', version: 2, createdAt: '2026-10-24T01:00:00Z', updatedAt: '2026-10-24T02:00:00Z', allowedActions: ['cg_approve', 'reject'], overdue: false, events: [{ id: 1, action: 'create', toStage: 'PENDING_LENDER', createdAt: '2026-10-24T01:00:00Z', note: 'Thi công đường', actorSnapshot: { id: 2, code: 'NV-02', username: 'unit.user', fullName: 'Nguyễn Văn A', application: 'UNIT_DISPATCH', role: 'FARM_MANAGER', actingUnitName: 'XN B' } }] };
const choose = (name: string, label: string) => { const control = screen.getByLabelText(name); fireEvent.click(control); fireEvent.keyDown(control, { key: 'ArrowDown' }); fireEvent.change(control, { target: { value: label } }); fireEvent.keyDown(control, { key: 'Enter' }); };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-01T01:00:00Z'));
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValue({ manageableUnitIds: null, canApproveCg: true, units: [{ id: 3, code: 'XN-A', name: 'XN A', level: 'TEAM', complexCode: 'KOUN_MOM' }, { id: 4, code: 'XN-B', name: 'XN B', level: 'TEAM', complexCode: 'KOUN_MOM' }] as any, assets: [{ key: 'VEHICLE:7', id: 7, assetType: 'VEHICLE', code: 'XE-07', name: 'Máy đào', managementUnitId: 3, group: 'CONSTRUCTION', complexCode: 'KOUN_MOM' }] as any });
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([record]); vi.mocked(fleetBorrowingsApi.detail).mockResolvedValue(record); vi.mocked(fleetBorrowingsApi.create).mockResolvedValue([record]);
  useAppStore.setState({ selectedKLH: 'KOUN_MOM', currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', application: 'FLEET' } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });
const show = async () => { render(<MemoryRouter><FleetBorrowingPage /></MemoryRouter>); await waitFor(() => expect(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' })).toBeEnabled(), { timeout: 5000 }); };

it('requires delivery measurements but accepts zero values and sends structured condition', async () => {
  const delivery = { ...record, stage: 'PENDING_HANDOVER', allowedActions: ['handover'] };
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([delivery]); vi.mocked(fleetBorrowingsApi.detail).mockResolvedValue(delivery);
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue({ ...delivery, stage: 'HANDED_OVER', allowedActions: [] });
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết PM-01' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận bàn giao' }));
  fireEvent.change(screen.getByLabelText('Nội dung xác nhận'), { target: { value: 'Đã đối chiếu' } });
  const save = screen.getByRole('button', { name: 'Ghi nhận: Xác nhận bàn giao' }); expect(save).toBeDisabled();
  for (const [label, value] of [['Hiện trạng','Tốt'],['Chỉ số đồng hồ','0'],['Nhiên liệu khi giao/trả','0'],['Phụ kiện','Không có']]) fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
  expect(save).toBeEnabled(); fireEvent.click(save);
  await waitFor(() => expect(fleetBorrowingsApi.advance).toHaveBeenCalledWith(delivery,'handover','Đã đối chiếu',{condition:{description:'Tốt',meterType:'HOURS',meter:0,fuel:0,accessories:'Không có'}}));
});

it('opens a reminder deep link and requires explicit return verification before closure', async () => {
  const returning = { ...record, stage: 'RETURN_REQUESTED', allowedActions: ['receive_return'], workflow: { version: 1, handover: { description:'Tốt',meterType:'HOURS',meter:100,fuel:20,accessories:'Không có' } } };
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([returning]); vi.mocked(fleetBorrowingsApi.detail).mockResolvedValue(returning);
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue({ ...returning, stage:'COMPLETED', allowedActions:[] });
  render(<MemoryRouter initialEntries={['/doi-xe/tiep-nhan?borrowingId=1']}><FleetBorrowingPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name:'Xác nhận hoàn trả và đóng phiếu' }));
  expect(screen.getByText('Giờ máy')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Nội dung xác nhận'),{target:{value:'Đã kiểm tra'}});
  const save=screen.getByRole('button',{name:'Ghi nhận: Xác nhận hoàn trả và đóng phiếu'}); expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox',{name:'Đã kiểm tra hiện trạng, không còn sai khác chưa xử lý'}));fireEvent.click(save);
  await waitFor(()=>expect(fleetBorrowingsApi.advance).toHaveBeenCalledWith(returning,'receive_return','Đã kiểm tra',{hasDiscrepancy:false}));
});

it('reopens a closed detail when the same reminder URL is selected again', async () => {
  render(<MemoryRouter initialEntries={['/doi-xe/tiep-nhan?borrowingId=1']}><Link to="/doi-xe/tiep-nhan?borrowingId=1">Mở lại nhắc hạn</Link><FleetBorrowingPage /></MemoryRouter>);
  await screen.findByText('Lịch sử xác nhận');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Đóng'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('link',{name:'Mở lại nhắc hạn'}));
  await screen.findByText('Lịch sử xác nhận');
});

it.each(['Danh sách', 'Kanban'])('approves directly from %s and updates status, time and counters without opening details', async view => {
  const updated = { ...record, stage: 'PENDING_HANDOVER', version: 3, allowedActions: [], approvedAt: '2026-11-01T02:00:00Z' };
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue(updated);
  await show();
  fireEvent.click(screen.getByRole('tab', { name: view }));
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt nhanh PM-01' }));
  expect(fleetBorrowingsApi.detail).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: 'Duyệt phiếu mượn' })).toHaveTextContent('XN A');
  fireEvent.change(screen.getByLabelText('Nội dung duyệt nhanh'), { target: { value: ' ' } });
  expect(screen.getByRole('button', { name: 'Duyệt phiếu' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Nội dung duyệt nhanh'), { target: { value: 'Đã kiểm tra và đồng ý' } });
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt phiếu' }));
  await waitFor(() => expect(fleetBorrowingsApi.advance).toHaveBeenCalledWith(record, 'cg_approve', 'Đã kiểm tra và đồng ý'));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.queryByRole('button', { name: 'Duyệt nhanh PM-01' })).not.toBeInTheDocument();
  const summary = screen.getByRole('region', { name: 'Tổng hợp phiếu mượn' });
  expect(within(summary).getByRole('button', { name: 'Lọc trạng thái: Đã duyệt' })).toHaveTextContent('1');
  expect(screen.getByText(/09:00:00/)).toBeVisible();
  if (view === 'Kanban') expect(within(screen.getByRole('region', { name: 'Đã duyệt' })).getByText('PM-01')).toBeVisible();
});

it('hides quick approval without server permission and before lender acceptance in both views', async () => {
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([{ ...record, allowedActions: [] }, { ...record, id: 2, code: 'PM-02', stage: 'PENDING_LENDER' }]);
  await show();
  expect(screen.queryByRole('button', { name: /Duyệt nhanh/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Kanban' }));
  expect(screen.queryByRole('button', { name: /Duyệt nhanh/ })).not.toBeInTheDocument();
});

it('filters both views from summary cards, keeps other counts and restores all statuses without clearing dates or search', async () => {
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([record, { ...record, id: 2, code: 'PM-02', stage: 'COMPLETED', allowedActions: [] }]);
  await show();
  fireEvent.change(screen.getByLabelText('Tìm Danh sách mượn xe'), { target: { value: 'Thi công' } });
  const from = screen.getByLabelText('Lọc từ ngày') as HTMLInputElement;
  const date = from.value;
  const accepted = screen.getByRole('button', { name: 'Lọc trạng thái: Chấp nhận' });
  fireEvent.click(accepted);
  expect(accepted).toHaveAttribute('aria-pressed', 'true');
  expect(within(screen.getByRole('table')).getByText('PM-01')).toBeVisible();
  expect(within(screen.getByRole('table')).queryByText('PM-02')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Lọc trạng thái: Đã xác nhận hoàn trả' })).toHaveTextContent('1');
  expect(screen.getByRole('button', { name: 'Lọc trạng thái: Tổng số phiếu' })).toHaveTextContent('2');
  fireEvent.click(screen.getByRole('tab', { name: 'Kanban' }));
  expect(screen.getByText('PM-01')).toBeVisible(); expect(screen.queryByText('PM-02')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Lọc trạng thái: Đã xác nhận hoàn trả' }));
  expect(screen.getByText('PM-02')).toBeVisible(); expect(screen.queryByText('PM-01')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Lọc trạng thái: Tổng số phiếu' }));
  expect(screen.getByText('PM-01')).toBeVisible(); expect(screen.getByText('PM-02')).toBeVisible();
  expect(screen.getByLabelText('Tìm Danh sách mượn xe')).toHaveValue('Thi công'); expect(from).toHaveValue(date);
  fireEvent.click(screen.getByRole('button', { name: 'Lọc trạng thái: Đã gửi đơn' }));
  expect(screen.queryByText('PM-01')).not.toBeInTheDocument(); expect(screen.queryByText('PM-02')).not.toBeInTheDocument();
});

it('preserves the approval note and status when the server rejects a stale confirmation', async () => {
  vi.mocked(fleetBorrowingsApi.advance).mockRejectedValueOnce(new Error('Phiếu đã thay đổi. Vui lòng tải lại.'));
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Duyệt nhanh PM-01' }));
  fireEvent.change(screen.getByLabelText('Nội dung duyệt nhanh'), { target: { value: 'Đã kiểm tra phiếu' } });
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt phiếu' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Phiếu đã thay đổi');
  expect(screen.getByLabelText('Nội dung duyệt nhanh')).toHaveValue('Đã kiểm tra phiếu');
  expect(screen.getByRole('button', { name: 'Duyệt nhanh PM-01' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Duyệt phiếu' })).toBeEnabled();
});

it('refreshes the stale list from the completed detail, shows six counters and real milestone times with no edit action', async () => {
  const sent = { ...record, stage: 'PENDING_LENDER', version: 1 };
  const closed = { ...record, stage: 'COMPLETED', version: 8, allowedActions: [], completedAt: '2026-10-27T13:00:00Z', events: [...record.events, { ...record.events[0], id: 8, action: 'receive_return', toStage: 'COMPLETED', createdAt: '2026-10-27T13:00:00Z', actorSnapshot: { ...record.events[0].actorSnapshot, fullName: 'Người cho mượn' } }] };
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([sent]);
  vi.mocked(fleetBorrowingsApi.detail).mockResolvedValue(closed);
  await show();
  const summary = screen.getByRole('region', { name: 'Tổng hợp phiếu mượn' });
  expect(within(summary).getAllByRole('button')).toHaveLength(6);
  expect(screen.queryByRole('button', { name: 'Xử lý phiếu PM-01' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết PM-01' }));
  await waitFor(() => expect(within(screen.getByRole('table')).getByText('Đã xác nhận hoàn trả')).toBeVisible());
  expect(within(screen.getByRole('table')).queryByText('Đã gửi đơn')).not.toBeInTheDocument();
  expect(within(screen.getByRole('table')).getByText(/20:00:00/)).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Mốc thời gian phiếu mượn' })).getAllByRole('listitem')).toHaveLength(5);
  fireEvent.keyDown(window, { key: 'Escape' });
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([sent]);
  fireEvent(window, new Event('focus'));
  await waitFor(() => expect(fleetBorrowingsApi.list).toHaveBeenCalledTimes(2));
  expect(within(screen.getByRole('table')).getByText('Đã xác nhận hoàn trả')).toBeInTheDocument();
});

it('defaults to the current month dates and filters the same data in Kanban', async () => {
  vi.setSystemTime(new Date('2026-10-27T01:00:00Z'));
  await show();
  expect(screen.queryByLabelText('Tháng mượn xe')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Lọc từ ngày')).toHaveValue('2026-10-01');
  expect(screen.getByLabelText('Lọc đến ngày')).toHaveValue('2026-10-31');
  expect(screen.queryByText('PM-01')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Lọc từ ngày'), { target: { value: '2026-11-01' } });
  fireEvent.change(screen.getByLabelText('Lọc đến ngày'), { target: { value: '2026-11-30' } });
  expect(screen.getByText('PM-01')).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Kanban' }));
  expect(within(screen.getByRole('region', { name: 'Chấp nhận' })).getByText('PM-01')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Xử lý phiếu PM-01' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Lọc từ ngày'), { target: { value: '2026-11-03' } });
  expect(screen.queryByText('PM-01')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Lọc đến ngày'), { target: { value: '2026-11-01' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Ngày kết thúc');
});

it('groups all five business statuses in Kanban and updates the group after confirmation', async () => {
  const rows = ['PENDING_LENDER', 'PENDING_CG', 'BORROWED', 'RETURN_REQUESTED', 'COMPLETED'].map((stage, index) => ({ ...record, id: index + 1, code: `PM-${index + 1}`, stage }));
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue(rows);
  vi.mocked(fleetBorrowingsApi.detail).mockResolvedValue(rows[1]);
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue({ ...rows[1], stage: 'PENDING_HANDOVER', version: 3, allowedActions: [] });
  await show(); fireEvent.click(screen.getByRole('tab', { name: 'Kanban' }));
  for (const [index, label] of ['Đã gửi đơn', 'Chấp nhận', 'Đã duyệt', 'Đã hoàn trả', 'Đã xác nhận hoàn trả'].entries()) expect(within(screen.getByRole('region', { name: label })).getByText(`PM-${index + 1}`)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Mở phiếu PM-2' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Ban quản lý KLH xác nhận' }));
  fireEvent.change(screen.getByLabelText('Nội dung xác nhận'), { target: { value: 'Đồng ý sau khi bên cho mượn chấp nhận' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận: Ban quản lý KLH xác nhận' }));
  await waitFor(() => expect(fleetBorrowingsApi.advance).toHaveBeenCalled());
  await waitFor(() => expect(within(screen.getByRole('region', { name: 'Đã duyệt' })).getByText('PM-2')).toBeInTheDocument());
});

it('shows both lending directions in one administration list with approval actions', async () => {
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([record, { ...record, id: 2, code: 'PM-02', fromUnitId: 4, toUnitId: 3, fromUnitName: 'XN B', toUnitName: 'XN A' }]);
  await show(); expect(screen.queryByRole('tablist', { name: 'Mượn và cho mượn' })).not.toBeInTheDocument();
  expect(screen.getByText('PM-01')).toBeVisible();
  expect(screen.getByText('PM-02')).toBeVisible();
  expect(fleetBorrowingsApi.list).toHaveBeenCalledWith({ complexCode: 'KOUN_MOM' });
  expect(screen.queryByRole('button', { name: 'Xử lý phiếu PM-01' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Xử lý phiếu PM-02' })).not.toBeInTheDocument();
  expect(screen.queryByText(/Chờ kết nối phần mềm/)).not.toBeInTheDocument();
});

it('saves an actual request with full-day Vietnam dates and does not bypass approvals', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  choose('Đơn vị cho mượn', 'XN A'); choose('Đơn vị mượn', 'XN B'); choose('Xe mượn', 'XE-07');
  fireEvent.change(screen.getByLabelText('Từ ngày', { selector: 'input[aria-label="Từ ngày"]' }), { target: { value: '2026-11-01' } }); fireEvent.change(screen.getByLabelText('Đến ngày', { selector: 'input[aria-label="Đến ngày"]' }), { target: { value: '2026-11-02' } }); fireEvent.change(screen.getByLabelText('Công việc cần phục vụ'), { target: { value: 'Thi công đường' } });
  fireEvent.change(screen.getByLabelText('Lý do mượn'), { target: { value: 'Thiếu xe tại XN nhận' } });
  fireEvent.change(screen.getByLabelText('Chứng từ mượn xe - Đường dẫn'), { target: { value: 'https://drive.google.com/file/d/proof/view\nhttps://drive.google.com/file/d/photo/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi đề nghị' }));
  await waitFor(() => expect(fleetBorrowingsApi.create).toHaveBeenCalledWith(expect.objectContaining({ fromUnitId: 3, toUnitId: 4, assets: [{ assetType: 'VEHICLE', assetId: 7 }], startAt: '2026-11-01T00:00:00+07:00', endAt: '2026-11-02T17:00:00.000Z', documentUrls: ['https://drive.google.com/file/d/proof/view', 'https://drive.google.com/file/d/photo/view'] })));
});

it('keeps both sides for scoped accounts without duplicating a shared record', async () => {
  const catalog = await fleetBorrowingsApi.context();
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValue({ ...catalog, manageableUnitIds: [4], canApproveCg: false });
  const lent = { ...record, id: 2, code: 'PM-02', fromUnitId: 4, toUnitId: 3, fromUnitName: 'XN B', toUnitName: 'XN A' };
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValueOnce([record]).mockResolvedValueOnce([record, lent]);
  await show();
  expect(fleetBorrowingsApi.list).toHaveBeenLastCalledWith({ complexCode: 'KOUN_MOM', direction: 'LENT' });
  expect(screen.getAllByText('PM-01')).toHaveLength(1);
  expect(screen.getByText('PM-02')).toBeVisible();
  expect(screen.queryByRole('tablist', { name: 'Mượn và cho mượn' })).not.toBeInTheDocument();
});

it('requires a note for CG confirmation and displays immutable participant history', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết PM-01' }));
  await screen.findByText('Lịch sử xác nhận'); expect(screen.getByText('Nguyễn Văn A · NV-02')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Ban quản lý KLH xác nhận' }));
  expect(screen.getByRole('button', { name: 'Ghi nhận: Ban quản lý KLH xác nhận' })).toBeDisabled();
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue({ ...record, stage: 'PENDING_HANDOVER', version: 3, allowedActions: [] });
  fireEvent.change(screen.getByLabelText('Nội dung xác nhận'), { target: { value: 'Đã kiểm tra và đồng ý' } }); fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận: Ban quản lý KLH xác nhận' }));
  await waitFor(() => expect(fleetBorrowingsApi.advance).toHaveBeenCalledWith(record, 'cg_approve', 'Đã kiểm tra và đồng ý', {}));
});

it('combines filters and rejects reversed date ranges', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  fireEvent.change(screen.getByLabelText('Ngày lập phiếu từ'), { target: { value: '2026-12-01' } }); fireEvent.change(screen.getByLabelText('Ngày lập phiếu đến'), { target: { value: '2026-11-01' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Ngày kết thúc'); expect(screen.queryByText('PM-01')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' })); expect(screen.getByText('PM-01')).toBeVisible();
});

it('prefills and locks the account unit as borrower before and after choosing the lender', async () => {
  const catalog = await fleetBorrowingsApi.context();
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValue({ ...catalog, manageableUnitIds: [4], canApproveCg: false });
  useAppStore.setState({ currentUser: { id: 4, username: 'unit.user', fullName: 'Unit user', role: 'FARM_MANAGER', application: 'UNIT_DISPATCH' } });
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('XN B');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveAttribute('readonly');
  choose('Đơn vị cho mượn', 'XN A'); choose('Xe mượn', 'XE-07');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('XN B');
  fireEvent.change(screen.getByLabelText('Từ ngày', { selector: 'input[aria-label="Từ ngày"]' }), { target: { value: '2026-11-01' } });
  fireEvent.change(screen.getByLabelText('Đến ngày', { selector: 'input[aria-label="Đến ngày"]' }), { target: { value: '2026-11-02' } });
  fireEvent.change(screen.getByLabelText('Công việc cần phục vụ'), { target: { value: 'Thi công' } });
  fireEvent.change(screen.getByLabelText('Lý do mượn'), { target: { value: 'Thiếu xe tại XN nhận' } });
  fireEvent.change(screen.getByLabelText('Chứng từ mượn xe - Đường dẫn'), { target: { value: 'https://drive.google.com/file/d/proof/view\nhttps://drive.google.com/file/d/photo/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi đề nghị' }));
  await waitFor(() => expect(fleetBorrowingsApi.create).toHaveBeenCalledWith(expect.objectContaining({ fromUnitId: 3, toUnitId: 4 })));
});

it('preserves the form and reports a rejected save', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  choose('Đơn vị cho mượn', 'XN A'); choose('Đơn vị mượn', 'XN B'); choose('Xe mượn', 'XE-07');
  fireEvent.change(screen.getByLabelText('Từ ngày', { selector: 'input[aria-label="Từ ngày"]' }), { target: { value: '2026-11-01' } });
  fireEvent.change(screen.getByLabelText('Đến ngày', { selector: 'input[aria-label="Đến ngày"]' }), { target: { value: '2026-11-02' } });
  fireEvent.change(screen.getByLabelText('Công việc cần phục vụ'), { target: { value: 'Thi công' } });
  vi.mocked(fleetBorrowingsApi.create).mockRejectedValueOnce(new Error('Xe đang được giữ chỗ'));
  fireEvent.change(screen.getByLabelText('Lý do mượn'), { target: { value: 'Thiếu xe tại XN nhận' } });
  fireEvent.change(screen.getByLabelText('Chứng từ mượn xe - Đường dẫn'), { target: { value: 'https://drive.google.com/file/d/proof/view\nhttps://drive.google.com/file/d/photo/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi đề nghị' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Xe đang được giữ chỗ');
  expect(screen.getByLabelText('Công việc cần phục vụ')).toHaveValue('Thi công');
});

it('keeps an unfinished request when the window regains focus', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  fireEvent.change(screen.getByLabelText('Công việc cần phục vụ'), { target: { value: 'Đang nhập phiếu' } });
  const calls = vi.mocked(fleetBorrowingsApi.context).mock.calls.length;
  fireEvent(window, new Event('focus'));
  expect(fleetBorrowingsApi.context).toHaveBeenCalledTimes(calls);
  expect(screen.getByLabelText('Công việc cần phục vụ')).toHaveValue('Đang nhập phiếu');
});

it('opens a fresh standalone request with no vehicle or lender carried over', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  choose('Đơn vị cho mượn', 'XN A'); choose('Xe mượn', 'XE-07');
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  expect(screen.getByLabelText('Đơn vị cho mượn')).toHaveValue('');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('');
  expect(screen.getByLabelText('Xe mượn')).toHaveValue('');
  expect(screen.getByLabelText('Công việc cần phục vụ')).toHaveValue('');
});

it('uses the account unit when resource visibility also includes its child units', async () => {
  const catalog = await fleetBorrowingsApi.context();
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValue({ ...catalog, manageableUnitIds: [4, 5], canApproveCg: false, units: [...catalog.units, { id: 5, code: 'TEAM-B', name: 'Đội B', parentId: 4, level: 'TEAM', complexCode: 'KOUN_MOM' } as any] });
  useAppStore.setState({ currentUser: { id: 4, username: 'unit.user', fullName: 'Unit user', role: 'FARM_MANAGER', application: 'UNIT_DISPATCH', managementUnitIds: [4] } });
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('XN B');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveAttribute('readonly');
});
