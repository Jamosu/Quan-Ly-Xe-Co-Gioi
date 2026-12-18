import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FleetBorrowingPage } from './FleetBorrowingPage';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn().mockResolvedValue({ data: { data: [{ code: 'CONSTRUCTION', name: 'Máy công trình' }] } }) } }));
vi.mock('../../api/fleetBorrowingsApi', async original => ({ ...await original<typeof import('../../api/fleetBorrowingsApi')>(), fleetBorrowingsApi: { context: vi.fn(), list: vi.fn(), detail: vi.fn(), repeatCheck: vi.fn().mockResolvedValue({ assetKeys: [] }), create: vi.fn(), advance: vi.fn() } }));
const record: any = { id: 1, code: 'PM-01', assetCode: 'XE-07', assetName: 'Máy đào', vehicleId: 7, fromUnitId: 3, toUnitId: 4, fromUnitName: 'XN A', toUnitName: 'XN B', complexCode: 'KOUN_MOM', assetSnapshot: { type: 'VEHICLE', group: 'CONSTRUCTION' }, startAt: '2026-11-01T00:00:00+07:00', endAt: '2026-11-03T00:00:00+07:00', purpose: 'Thi công đường', stage: 'PENDING_CG', version: 2, createdAt: '2026-10-24T01:00:00Z', updatedAt: '2026-10-24T02:00:00Z', allowedActions: ['cg_approve', 'reject'], overdue: false, events: [{ id: 1, action: 'create', toStage: 'PENDING_LENDER', createdAt: '2026-10-24T01:00:00Z', note: 'Thi công đường', actorSnapshot: { id: 2, code: 'NV-02', username: 'unit.user', fullName: 'Nguyễn Văn A', application: 'UNIT_DISPATCH', role: 'FARM_MANAGER', actingUnitName: 'XN B' } }] };
const choose = (name: string, query: string) => {
  const trigger = screen.getByRole('button', { name });
  fireEvent.click(trigger);
  const search = screen.getByRole('combobox', { name: 'Tìm theo mã hoặc tên đơn vị' });
  expect(search).toHaveFocus();
  fireEvent.change(search, { target: { value: query } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(trigger).toHaveFocus();
};
const pickAsset = (query: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Xe mượn' }));
  const search = screen.getByRole('combobox', { name: 'Tìm theo mã hoặc tên xe' });
  fireEvent.change(search, { target: { value: query } });
  fireEvent.keyDown(search, { key: 'Enter' });
  fireEvent.keyDown(search, { key: 'Escape' });
};
beforeEach(() => {
  usePermissions.setState({ userId: '', access: null });
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-01T01:00:00Z'));
  vi.mocked(fleetBorrowingsApi.repeatCheck).mockReset().mockResolvedValue({ assetKeys: [] });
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

it('approves directly from the list and updates status, time and counters without opening details', async () => {
  const updated = { ...record, stage: 'PENDING_HANDOVER', version: 3, allowedActions: [], approvedAt: '2026-11-01T02:00:00Z' };
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue(updated);
  await show();
  expect(screen.queryByRole('tablist', { name: 'Cách xem phiếu mượn' })).toBeNull();
  expect(screen.queryByText(/\d+ \/ \d+ phiếu mượn/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt nhanh PM-01' }));
  expect(fleetBorrowingsApi.detail).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: 'Duyệt phiếu mượn' })).toHaveTextContent('XN A');
  expect(screen.queryByLabelText('Nội dung duyệt nhanh')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt phiếu' }));
  await waitFor(() => expect(fleetBorrowingsApi.advance).toHaveBeenCalledWith(record, 'cg_approve', ''));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.queryByRole('button', { name: 'Duyệt nhanh PM-01' })).not.toBeInTheDocument();
  const summary = screen.getByRole('region', { name: 'Tổng hợp phiếu mượn' });
  expect(within(summary).getByRole('button', { name: 'Lọc trạng thái: Giao nhận / Đang mượn' })).toHaveTextContent('1');
  expect(screen.getByText(/09:00:00/)).toBeVisible();
});

it('hides quick approval without server permission and before lender acceptance', async () => {
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([{ ...record, allowedActions: [] }, { ...record, id: 2, code: 'PM-02', stage: 'PENDING_LENDER' }]);
  await show();
  expect(screen.queryByRole('button', { name: /Duyệt nhanh/ })).not.toBeInTheDocument();
});

it('filters the list from summary cards, keeps other counts and restores all statuses without clearing dates or search', async () => {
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
  fireEvent.click(screen.getByRole('button', { name: 'Lọc trạng thái: Đã xác nhận hoàn trả' }));
  expect(screen.getByText('PM-02')).toBeVisible(); expect(screen.queryByText('PM-01')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Lọc trạng thái: Tổng số phiếu' }));
  expect(screen.getByText('PM-01')).toBeVisible(); expect(screen.getByText('PM-02')).toBeVisible();
  expect(screen.getByLabelText('Tìm Danh sách mượn xe')).toHaveValue('Thi công'); expect(from).toHaveValue(date);
  fireEvent.click(screen.getByRole('button', { name: 'Lọc trạng thái: Đã gửi đơn' }));
  expect(screen.queryByText('PM-01')).not.toBeInTheDocument(); expect(screen.queryByText('PM-02')).not.toBeInTheDocument();
});

it('preserves the approval dialog and status when the server rejects a stale confirmation', async () => {
  vi.mocked(fleetBorrowingsApi.advance).mockRejectedValueOnce(new Error('Phiếu đã thay đổi. Vui lòng tải lại.'));
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Duyệt nhanh PM-01' }));
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt phiếu' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Phiếu đã thay đổi');
  expect(screen.getByRole('dialog', { name: 'Duyệt phiếu mượn' })).toBeVisible();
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

it('includes a borrowing in both years when it spans New Year', async () => {
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([{
    ...record, startAt: '2025-12-31T00:00:00+07:00', endAt: '2026-01-02T00:00:00+07:00',
  }]);
  await show();
  expect(screen.getByText('PM-01')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Năm mượn'), { target: { value: '2025' } });
  expect(screen.getByText('PM-01')).toBeVisible();
});

it('filters by calendar year, resets and supports custom dates', async () => {
  vi.setSystemTime(new Date('2026-10-27T01:00:00Z'));
  await show();
  const year = screen.getByLabelText('Năm mượn');
  expect(year).toHaveValue('2026');
  expect(screen.getByLabelText('Lọc từ ngày')).toHaveValue('2026-01-01');
  expect(screen.getByLabelText('Lọc đến ngày')).toHaveValue('2026-12-31');
  expect(screen.getByText('PM-01')).toBeVisible();
  fireEvent.change(year, { target: { value: '2025' } });
  expect(screen.queryByText('PM-01')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
  expect(year).toHaveValue('2026');
  fireEvent.change(screen.getByLabelText('Lọc từ ngày'), { target: { value: '2026-11-01' } });
  fireEvent.change(screen.getByLabelText('Lọc đến ngày'), { target: { value: '2026-11-30' } });
  expect(year).toHaveValue('');
  expect(screen.getByText('PM-01')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Xử lý phiếu PM-01' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Lọc từ ngày'), { target: { value: '2026-11-03' } });
  expect(screen.queryByText('PM-01')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Lọc đến ngày'), { target: { value: '2026-11-01' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Ngày kết thúc');
});

it('lists all five business statuses and updates the row after confirmation', async () => {
  const rows = ['PENDING_LENDER', 'PENDING_CG', 'BORROWED', 'RETURN_REQUESTED', 'COMPLETED'].map((stage, index) => ({ ...record, id: index + 1, code: `PM-${index + 1}`, stage }));
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue(rows);
  vi.mocked(fleetBorrowingsApi.detail).mockResolvedValue(rows[1]);
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue({ ...rows[1], stage: 'PENDING_HANDOVER', version: 3, allowedActions: [] });
  await show();
  for (const item of rows) expect(within(screen.getByRole('table')).getByText(item.code)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết PM-2' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Duyệt hồ sơ' }));
  expect(screen.queryByLabelText('Nội dung xác nhận')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận duyệt' }));
  await waitFor(() => expect(fleetBorrowingsApi.advance).toHaveBeenCalled());
  await waitFor(() => expect(within(screen.getByRole('table')).getByText('PM-2').closest('tr')).toHaveTextContent('Giao nhận / Đang mượn'));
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

it('searches by asset name or code, toggles selections and submits the selected assets with Vietnam dates', async () => {
  const catalog = await fleetBorrowingsApi.context();
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValue({
    ...catalog,
    assets: [
      ...catalog.assets,
      { ...catalog.assets[0], key: 'IMPLEMENT:7', id: 7, assetType: 'IMPLEMENT', code: 'NC-07', name: 'Dàn cày' },
      { ...catalog.assets[0], key: 'VEHICLE:8', id: 8, code: 'XE-08', name: 'Xe tải', managementUnitId: 4 },
    ],
  });
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  expect(screen.getByRole('button', { name: 'Đơn vị mượn' })).toBeDisabled();
  choose('Đơn vị cho mượn', 'XN-A'); choose('Đơn vị mượn', 'XN B');
  expect(screen.getByRole('button', { name: 'Đơn vị cho mượn' })).toHaveTextContent('XN A');
  expect(screen.getByRole('button', { name: 'Đơn vị mượn' })).toHaveTextContent('XN B');
  const picker = screen.getByRole('button', { name: 'Xe mượn' });
  fireEvent.click(picker);
  const list = within(screen.getByRole('listbox', { name: 'Lựa chọn Xe mượn' }));
  expect(list.queryByText('Mã Xe/MMTB', { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByRole('table', { name: 'Xe/MMTB đã chọn' })).not.toBeInTheDocument();
  const search = screen.getByRole('combobox', { name: 'Tìm theo mã hoặc tên xe' });
  expect(search).toHaveFocus();
  expect(screen.queryByRole('option', { name: /XE-08/ })).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: 'dan cay' } });
  expect(screen.queryByRole('option', { name: /XE-07/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('option', { name: /NC-07/ }));
  expect(screen.getByRole('option', { name: /NC-07/, selected: true })).toBeVisible();
  const selected = within(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' }));
  expect(selected.getByRole('columnheader', { name: 'Mã Xe/MMTB' })).toBeInTheDocument();
  expect(selected.getByRole('columnheader', { name: 'Tên Xe/MMTB' })).toBeInTheDocument();
  expect(selected.getByRole('cell', { name: 'NC-07' })).toBeVisible();
  expect(selected.getByRole('cell', { name: 'Dàn cày' })).toBeVisible();
  expect(search).toHaveValue('');
  expect(picker.textContent).toBe('');
  expect(picker).not.toHaveAttribute('title', expect.stringContaining('NC-07'));
  fireEvent.change(search, { target: { value: 'XE-07' } });
  fireEvent.click(screen.getByRole('option', { name: /XE-07/ }));
  expect(search).toHaveValue('');
  expect(picker.textContent).toBe('');
  expect(selected.getByRole('cell', { name: 'XE-07' })).toBeVisible();
  fireEvent.click(screen.getByRole('option', { name: /NC-07/, selected: true }));
  expect(screen.getByRole('option', { name: /NC-07/, selected: false })).toBeVisible();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(picker).toHaveFocus();
  expect(picker.textContent).toBe('');
  expect(selected.getByRole('cell', { name: 'XE-07' })).toBeVisible();
  expect(selected.queryByRole('cell', { name: 'NC-07' })).not.toBeInTheDocument();
  fireEvent.click(selected.getByRole('button', { name: 'Bỏ chọn XE-07' }));
  expect(screen.queryByRole('table', { name: 'Xe/MMTB đã chọn' })).not.toBeInTheDocument();
  expect(picker).toHaveTextContent('Chọn xe / MMTB');
  pickAsset('XE-07');
  pickAsset('NC-07');
  expect(screen.queryByLabelText('Lý do mượn')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Từ ngày', { selector: 'input[aria-label="Từ ngày"]' }), { target: { value: '2026-11-01' } }); fireEvent.change(screen.getByLabelText('Đến ngày', { selector: 'input[aria-label="Đến ngày"]' }), { target: { value: '2026-11-02' } }); fireEvent.change(screen.getByLabelText('Mục đích và lý do mượn xe'), { target: { value: 'Thi công đường' } });
  fireEvent.change(screen.getByLabelText('Chứng từ mượn xe - Đường dẫn'), { target: { value: 'https://drive.google.com/file/d/proof/view\nhttps://drive.google.com/file/d/photo/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi đề nghị' }));
  await waitFor(() => expect(fleetBorrowingsApi.create).toHaveBeenCalledWith(expect.objectContaining({ fromUnitId: 3, toUnitId: 4, purpose: 'Thi công đường', reason: 'Thi công đường', assets: [{ assetType: 'VEHICLE', assetId: 7 }, { assetType: 'IMPLEMENT', assetId: 7 }], startAt: '2026-11-01T00:00:00+07:00', endAt: '2026-11-02T17:00:00.000Z', documentUrls: ['https://drive.google.com/file/d/proof/view', 'https://drive.google.com/file/d/photo/view'] })));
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

it('confirms lending from the footer without typing a reason', async () => {
  const pending = { ...record, term: 'LONG', stage: 'PENDING_LENDER', allowedActions: ['lender_approve', 'reject'] };
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([pending]);
  vi.mocked(fleetBorrowingsApi.detail).mockResolvedValue(pending);
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue({ ...pending, stage: 'PENDING_CG', version: 3, allowedActions: [] });
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết PM-01' }));
  const accept = await screen.findByRole('button', { name: 'Xác nhận cho mượn' });
  expect(screen.getByRole('button', { name: 'Đóng' }).compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Duyệt hồ sơ' })).toBeNull();
  fireEvent.click(accept);
  const dialog = screen.getByRole('dialog', { name: 'Xác nhận cho mượn' });
  expect(screen.queryByText('Xác nhận của tôi / đơn vị')).toBeNull();
  expect(dialog).toHaveTextContent(pending.assetCode);
  const save = within(dialog).getByRole('button', { name: 'Xác nhận' });
  expect(save).toBeEnabled();
  expect(fleetBorrowingsApi.advance).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Nội dung xác nhận')).toBeNull();
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Xác nhận cho mượn' })).toBeNull());
  expect(fleetBorrowingsApi.advance).toHaveBeenCalledTimes(1);
  expect(fleetBorrowingsApi.advance).toHaveBeenCalledWith(pending, 'lender_approve', '', {});
  expect(screen.queryByRole('button', { name: 'Xác nhận cho mượn' })).toBeNull();
});

it.each([
  ['PENDING_LENDER', 'reject', 'Từ chối', 'Lý do từ chối', 'Xác nhận từ chối'],
  ['PENDING_CG', 'return_documents', 'Trả lại hồ sơ', 'Lý do trả hồ sơ', 'Xác nhận trả hồ sơ'],
])('reviews the reason for %s in a separate dialog and allows correction or cancellation', async (stage, action, label, reason, submit) => {
  const pending = { ...record, stage, term: 'LONG', allowedActions: [action, stage === 'PENDING_CG' ? 'cg_approve' : 'lender_approve'] };
  vi.mocked(fleetBorrowingsApi.list).mockResolvedValue([pending]);
  vi.mocked(fleetBorrowingsApi.detail).mockResolvedValue(pending);
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue({ ...pending, version: 3, allowedActions: [] });
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết PM-01' }));
  const open = await screen.findByRole('button', { name: label });
  expect(open.parentElement).toBe(screen.getByRole('button', { name: 'Đóng' }).nextElementSibling);
  fireEvent.click(open);
  const input = screen.getByRole('textbox', { name: reason });
  fireEvent.change(input, { target: { value: ' ' } });
  expect(screen.getByRole('button', { name: 'Tiếp tục' })).toBeDisabled();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  fireEvent.click(open);
  fireEvent.change(screen.getByRole('textbox', { name: reason }), { target: { value: 'Thiếu thông tin' } });
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
  expect(screen.getByRole('dialog', { name: submit })).toHaveTextContent('Thiếu thông tin');
  fireEvent.click(screen.getByRole('button', { name: 'Sửa lý do' }));
  expect(screen.getByRole('textbox', { name: reason })).toHaveValue('Thiếu thông tin');
  fireEvent.change(screen.getByRole('textbox', { name: reason }), { target: { value: ' Cần kiểm tra xe ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
  expect(fleetBorrowingsApi.advance).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: submit }));
  await waitFor(() => expect(fleetBorrowingsApi.advance).toHaveBeenCalledWith(pending, action, 'Cần kiểm tra xe', {}));
});

it('confirms CG approval separately without a reason and preserves the original history', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết PM-01' }));
  await screen.findByText('Lịch sử xác nhận');
  const approve = screen.getByRole('button', { name: 'Duyệt hồ sơ' });
  fireEvent.click(approve);
  expect(screen.queryByRole('textbox', { name: 'Nội dung xác nhận' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
  expect(fleetBorrowingsApi.advance).not.toHaveBeenCalled();
  expect(screen.getByText('Nguyễn Văn A · NV-02')).toBeVisible();
  fireEvent.click(approve);
  vi.mocked(fleetBorrowingsApi.advance).mockResolvedValue({ ...record, stage: 'PENDING_HANDOVER', version: 3, allowedActions: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận duyệt' }));
  await waitFor(() => expect(fleetBorrowingsApi.advance).toHaveBeenCalledWith(record, 'cg_approve', '', {}));
});

it('combines filters and rejects reversed date ranges', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  fireEvent.change(screen.getByLabelText('Ngày lập phiếu từ'), { target: { value: '2026-12-01' } }); fireEvent.change(screen.getByLabelText('Ngày lập phiếu đến'), { target: { value: '2026-11-01' } });
  expect(screen.getByRole('alert')).toHaveTextContent('Ngày kết thúc'); expect(screen.queryByText('PM-01')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' })); expect(screen.getByText('PM-01')).toBeVisible();
});

it('excludes the current borrower from lender search when both sides are selectable', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  choose('Đơn vị cho mượn', 'XN A'); choose('Đơn vị mượn', 'XN B');
  fireEvent.click(screen.getByRole('button', { name: 'Đơn vị cho mượn' }));
  expect(screen.queryByRole('option', { name: /XN B/ })).toBeNull();
  expect(screen.getByRole('option', { name: /XN A/ })).toBeVisible();
});

it('discards an own-unit preset and only lists other lenders in the same complex', async () => {
  const catalog = await fleetBorrowingsApi.context();
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValue({ ...catalog, manageableUnitIds: [3], canApproveCg: false,
    units: [...catalog.units, { ...catalog.units[1], id: 5, name: 'XN C', complexCode: 'OTHER' }] });
  useAppStore.setState({ currentUser: { id: 3, username: 'test', fullName: 'TCG', role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 16, managementUnitIds: [3] } });
  usePermissions.setState({ userId: '3', access: { groupId: 16, groupCode: 'A04', isActive: true, screens: [], actions: {}, permissions: { borrowing: ['view','create','export'] } } });
  render(<MemoryRouter initialEntries={['/doi-xe/tiep-nhan?compose=1&assets=VEHICLE:7']}><FleetBorrowingPage /></MemoryRouter>);
  expect(await screen.findByText(/Xe đã chọn thuộc đơn vị mượn/)).toBeVisible();
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('XN A');
  const lender = screen.getByRole('button', { name: 'Đơn vị cho mượn' });
  expect(lender).toHaveTextContent('Chọn đơn vị cho mượn');
  fireEvent.click(lender);
  expect(screen.getByRole('option', { name: /XN B/ })).toBeVisible();
  expect(screen.queryByRole('option', { name: /XN A|XN C/ })).toBeNull();
  const search = screen.getByRole('combobox', { name: 'Tìm theo mã hoặc tên đơn vị' });
  fireEvent.change(search, { target: { value: 'XN-A' } });
  expect(screen.queryByRole('option', { name: /XN A/ })).toBeNull();
  expect(fleetBorrowingsApi.repeatCheck).not.toHaveBeenCalled();
});

it('does not allow opening a borrowing form or exporting after revocation', async () => {
  useAppStore.setState({ currentUser: { id: 3, username: 'test', fullName: 'TCG', role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 16 } });
  usePermissions.setState({ userId: '3', access: { groupId: 16, groupCode: 'A04', isActive: true, screens: [], actions: {}, permissions: { borrowing: ['view'] } } });
  render(<MemoryRouter initialEntries={['/doi-xe/tiep-nhan?compose=1']}><FleetBorrowingPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'Xem chi tiết PM-01' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: /Lập phiếu mượn Xe|Xuất Excel/ })).toBeNull();
});

it('prefills and locks the account unit as borrower before and after choosing the lender', async () => {
  const catalog = await fleetBorrowingsApi.context();
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValue({ ...catalog, manageableUnitIds: [4], canApproveCg: false });
  useAppStore.setState({ currentUser: { id: 4, username: 'unit.user', fullName: 'Unit user', role: 'FARM_MANAGER', application: 'UNIT_DISPATCH' } });
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('XN B');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveAttribute('readonly');
  choose('Đơn vị cho mượn', 'XN A'); pickAsset('XE-07');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('XN B');
  fireEvent.change(screen.getByLabelText('Từ ngày', { selector: 'input[aria-label="Từ ngày"]' }), { target: { value: '2026-11-01' } });
  fireEvent.change(screen.getByLabelText('Đến ngày', { selector: 'input[aria-label="Đến ngày"]' }), { target: { value: '2026-11-02' } });
  fireEvent.change(screen.getByLabelText('Mục đích và lý do mượn xe'), { target: { value: 'Thi công' } });
  fireEvent.change(screen.getByLabelText('Chứng từ mượn xe - Đường dẫn'), { target: { value: 'https://drive.google.com/file/d/proof/view\nhttps://drive.google.com/file/d/photo/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi đề nghị' }));
  await waitFor(() => expect(fleetBorrowingsApi.create).toHaveBeenCalledWith(expect.objectContaining({ fromUnitId: 3, toUnitId: 4 })));
});

it('preserves the form and reports a rejected save', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  choose('Đơn vị cho mượn', 'XN A'); choose('Đơn vị mượn', 'XN B'); pickAsset('XE-07');
  fireEvent.change(screen.getByLabelText('Từ ngày', { selector: 'input[aria-label="Từ ngày"]' }), { target: { value: '2026-11-01' } });
  fireEvent.change(screen.getByLabelText('Đến ngày', { selector: 'input[aria-label="Đến ngày"]' }), { target: { value: '2026-11-02' } });
  fireEvent.change(screen.getByLabelText('Mục đích và lý do mượn xe'), { target: { value: 'Thi công' } });
  vi.mocked(fleetBorrowingsApi.create).mockRejectedValueOnce(new Error('Xe đang được giữ chỗ'));
  fireEvent.change(screen.getByLabelText('Chứng từ mượn xe - Đường dẫn'), { target: { value: 'https://drive.google.com/file/d/proof/view\nhttps://drive.google.com/file/d/photo/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi đề nghị' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Xe đang được giữ chỗ');
  expect(screen.getByLabelText('Mục đích và lý do mượn xe')).toHaveValue('Thi công');
});

it('updates the loan term and the required handover evidence when the scheduled start date changes', async () => {
  const repeatLabel = 'Biên bản bàn giao khi mượn lại - Đường dẫn';
  vi.mocked(fleetBorrowingsApi.repeatCheck).mockImplementation(async ({ startAt }) => ({
    assetKeys: startAt === '2026-11-01T00:00:00+07:00' ? ['VEHICLE:7'] : [],
  }));
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  choose('Đơn vị cho mượn', 'XN A'); choose('Đơn vị mượn', 'XN B'); pickAsset('XE-07');
  const from = screen.getByLabelText('Từ ngày', { selector: 'input[aria-label="Từ ngày"]' });
  const to = screen.getByLabelText('Đến ngày', { selector: 'input[aria-label="Đến ngày"]' });
  fireEvent.change(from, { target: { value: '2026-11-01' } });
  fireEvent.change(to, { target: { value: '2026-11-07' } });
  expect(await screen.findByLabelText(repeatLabel)).toBeVisible();
  expect(screen.getByText(/^Dài hạn\./)).toBeVisible();

  fireEvent.change(from, { target: { value: '2026-12-01' } });
  fireEvent.change(to, { target: { value: '2026-12-07' } });
  await waitFor(() => expect(screen.queryByLabelText(repeatLabel)).not.toBeInTheDocument());
  expect(screen.getByText(/^Ngắn hạn\./)).toBeVisible();
  expect(fleetBorrowingsApi.repeatCheck).toHaveBeenLastCalledWith(expect.objectContaining({ startAt: '2026-12-01T00:00:00+07:00' }), expect.any(AbortSignal));
});

it('keeps an unfinished request when the window regains focus', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  fireEvent.change(screen.getByLabelText('Mục đích và lý do mượn xe'), { target: { value: 'Đang nhập phiếu' } });
  const calls = vi.mocked(fleetBorrowingsApi.context).mock.calls.length;
  fireEvent(window, new Event('focus'));
  expect(fleetBorrowingsApi.context).toHaveBeenCalledTimes(calls);
  expect(screen.getByLabelText('Mục đích và lý do mượn xe')).toHaveValue('Đang nhập phiếu');
});

it('opens a fresh standalone request with no vehicle or lender carried over', async () => {
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  choose('Đơn vị cho mượn', 'XN A'); pickAsset('XE-07');
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  expect(screen.getByRole('button', { name: 'Đơn vị cho mượn' })).toHaveTextContent('Chọn đơn vị cho mượn');
  expect(screen.getByRole('button', { name: 'Đơn vị mượn' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Xe mượn' })).toHaveTextContent('Chọn đơn vị cho mượn trước');
  expect(screen.getByLabelText('Mục đích và lý do mượn xe')).toHaveValue('');
});

it('uses the account unit when resource visibility also includes its child units', async () => {
  const catalog = await fleetBorrowingsApi.context();
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValue({ ...catalog, manageableUnitIds: [4, 5], canApproveCg: false, units: [...catalog.units, { id: 5, code: 'TEAM-B', name: 'Đội B', parentId: 4, level: 'TEAM', complexCode: 'KOUN_MOM' } as any] });
  useAppStore.setState({ currentUser: { id: 4, username: 'unit.user', fullName: 'Unit user', role: 'FARM_MANAGER', application: 'UNIT_DISPATCH', managementUnitIds: [4] } });
  await show(); fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu mượn Xe/MMTB' }));
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('XN B');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveAttribute('readonly');
});
