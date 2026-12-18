import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkDayAssignmentSheet } from './WorkDayAssignmentSheet';
import { fleetWorkApi } from '../../api/fleetWorkApi';
import { chooseSelect } from '../../test/selectText';

vi.mock('../../api/fleetWorkApi', () => ({ fleetWorkApi: { batches: vi.fn(), context: vi.fn(), saveDay: vi.fn() } }));
const date = '2026-12-11';
const units = [{ id: 10, name: 'XN Chuối DP1', code: 'DP1', complexCode: 'KOUN_MOM' }];
const place = 'Lô E2, khu tái canh phía tây';
const drivers = [{ id: 5, empCode: 'TX-5', fullName: 'Tài xế 5' }, { id: 8, empCode: 'TX-8', fullName: 'Tài xế 8' }];
const teamLeaders = [{ id: 6, empCode: 'DT-6', fullName: 'Đội trưởng 6' }, { id: 9, empCode: 'DT-9', fullName: 'Đội trưởng 9' }];
const context = { units, jobs: [],
  assets: [{ type: 'VEHICLE', id: 31, name: 'Máy ủi D21', code: 'UI-31', allowedJobIds: ['JOB1'] },
    { type: 'VEHICLE', id: 32, name: 'Máy ủi D22', code: 'UI-32', allowedJobIds: ['JOB1'] }],
  otherAssets: [{ type: 'IMPLEMENT', id: 61, name: 'Máy xới', code: 'MX-61', assetGroup: 'THIET_BI_PHU_TRO' },
    { type: 'IMPLEMENT', id: 62, name: 'Máy xới khác', code: 'MX-62', assetGroup: 'THIET_BI_PHU_TRO' }],
  drivers, teamLeaders,
};
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date(date + 'T06:00:00Z'));
  vi.mocked(fleetWorkApi.context).mockResolvedValue(context as never);
  vi.mocked(fleetWorkApi.saveDay).mockResolvedValue([]);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('flags reversed and equal hours before a second plan row is filled', async () => {
  const batch = { planId: 3, jobId: 'JOB1', displayStatus: 'PENDING_ASSIGNMENT' };
  vi.mocked(fleetWorkApi.batches).mockResolvedValue([{ ...batch, id: 7, title: 'Di chuyển' }, { ...batch, id: 8, title: 'San ủi' }] as never);
  render(<MemoryRouter><WorkDayAssignmentSheet date={date} unit="10" units={units} planId={3} onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  const start = await screen.findByLabelText('Bắt đầu việc 1');
  const end = screen.getByLabelText('Kết thúc việc 1');
  fireEvent.change(start, { target: { value: '06:00' } });
  expect(screen.queryByRole('alert')).toBeNull();
  for (const value of ['01:00', '06:00']) {
    fireEvent.change(end, { target: { value } });
    expect(end).toBeInvalid();
    expect(screen.getByRole('alert')).toHaveTextContent('Dòng 1 cần có giờ kết thúc sau giờ bắt đầu');
    expect(screen.getByRole('button', { name: 'Lưu phân công' })).toBeDisabled();
  }
  expect(fleetWorkApi.context).not.toHaveBeenCalled();
  fireEvent.change(start, { target: { value: '05:59' } });
  expect(end).toBeValid();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('shows the selected batch totals without pre-filling the new assignment quantity', async () => {
  vi.mocked(fleetWorkApi.batches).mockResolvedValue([{ id: 7, planId: 3, jobId: 'JOB1', title: 'Đào mương',
    workLocation: place, targetQuantity: 20, acceptedQuantity: 8, remainingQuantity: 12, outputUnit: 'm' }] as never);
  render(<MemoryRouter><WorkDayAssignmentSheet date={date} unit="10" units={units} batchId={7} onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  expect(await screen.findByText('Còn lại 12 m')).toBeVisible();
  expect(screen.getByText('Tổng kế hoạch 20 m')).toBeVisible();
  expect(screen.getByText('Đã duyệt 8 m')).toBeVisible();
  expect(screen.getByLabelText('Khối lượng việc 1')).toHaveValue(null);
});

it.each([null, 'PLOT:31'])('keeps plan land in its own readonly column and sends the inherited location: %s', async workLocationId => {
  vi.mocked(fleetWorkApi.context).mockResolvedValueOnce({ ...context, drivers: [drivers[0]] } as never)
    .mockResolvedValueOnce({ ...context, drivers: [drivers[1]] } as never);
  const first = { id: 7, planId: 3, targetQuantity: 10, acceptedQuantity: 2.5, remainingQuantity: 7.5, title: 'San ủi gốc chuối sau thu hoạch',
    jobId: 'JOB1', workLocation: place, workLocationId, outputUnit: 'ha', notes: 'Gom gốc và thải', displayStatus: 'ASSIGNED' };
  const second = { ...first, id: 8, acceptedQuantity: 0, remainingQuantity: 10, title: 'San mặt bằng lô trồng mới', workLocation: 'Lô E3', displayStatus: 'PENDING_ASSIGNMENT' };
  vi.mocked(fleetWorkApi.batches).mockResolvedValue([second, { ...first, id: 9, title: 'Việc đã hoàn thành', displayStatus: 'COMPLETED' },
    { ...first, id: 10, title: 'Đợt đã đóng', closedAt: date }, { ...first, id: 11, planId: 4, title: 'Kế hoạch khác' }, first] as never);
  const onSaved = vi.fn();
  render(<MemoryRouter><WorkDayAssignmentSheet date={date} unit="10" units={units} planId={3} batchId={7} onClose={vi.fn()} onSaved={onSaved} /></MemoryRouter>);
  const table = await screen.findByRole('table', { name: 'Bảng nhập giao việc' });
  await waitFor(() => expect(table.querySelector('td[data-field="workLocation"]')).toHaveTextContent(place));
  const titles = Array.from(table.querySelectorAll('tbody tr > td:nth-child(4)'));
  expect(titles[0]).toHaveTextContent(first.title);
  expect(titles[1]).toHaveTextContent(second.title);
  expect(titles[0]).toHaveTextContent('Tổng kế hoạch 10 ha');
  expect(titles[0]).toHaveTextContent('Đã duyệt 2,5 ha');
  expect(titles[0]).toHaveTextContent('Còn lại 7,5 ha');
  expect(titles[1]).toHaveTextContent('Còn lại 10 ha');
  expect(titles.every(cell => !cell.querySelector('input, button, [role="combobox"]'))).toBe(true);
  expect(within(table).getByRole('columnheader', { name: 'Lô/thửa' })).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('combobox', { name: /Vị trí công việc/ })).toBeNull();
  expect(table.querySelector('td[data-field="workLocation"]')?.previousElementSibling).not.toHaveTextContent(place);
  fireEvent.change(screen.getByLabelText('Bắt đầu việc 1'), { target: { value: '07:00' } });
  fireEvent.change(screen.getByLabelText('Kết thúc việc 1'), { target: { value: '11:00' } });
  fireEvent.change(screen.getByLabelText('Bắt đầu việc 2'), { target: { value: '13:00' } });
  fireEvent.change(screen.getByLabelText('Kết thúc việc 2'), { target: { value: '17:00' } });
  const select = (name: string, value: string) => chooseSelect(screen.getByRole('combobox', { name }), value);
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Xe/MMTB dòng 1' })).not.toBeDisabled());
  select('Xe/MMTB dòng 1', 'VEHICLE:31');
  select('Xe/MMTB dòng 2', 'VEHICLE:31');
  select('Tài xế dòng 1', '5');
  select('Đội trưởng quản lý dòng 1', '6');
  select('Đội trưởng quản lý dòng 2', '9');
  fireEvent.change(screen.getByLabelText('Khối lượng việc 1'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Khối lượng việc 2'), { target: { value: '2' } });
  const save = screen.getByRole('button', { name: 'Lưu phân công' });
  expect(save).toBeDisabled();
  select('Tài xế dòng 2', '8');
  expect(save).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Bắt đầu việc 2'), { target: { value: '09:00' } });
  expect(await screen.findByRole('alert')).toHaveTextContent('Xe/MMTB trùng giờ giữa dòng 1 và dòng 2');
  expect(save).toBeDisabled();
  select('Xe/MMTB dòng 2', 'VEHICLE:32');
  expect(save).toBeEnabled();
  select('Tài xế dòng 2', '5');
  expect(screen.getByRole('alert')).toHaveTextContent('Tài xế trùng giờ giữa dòng 1 và dòng 2');
  expect(save).toBeDisabled();
  select('Tài xế dòng 2', '8');
  select('Thiết bị gắn/kéo dòng 1', 'IMPLEMENT:61');
  select('Thiết bị gắn/kéo dòng 2', 'IMPLEMENT:61');
  expect(screen.getByRole('alert')).toHaveTextContent('Xe/MMTB trùng giờ giữa dòng 1 và dòng 2');
  expect(save).toBeDisabled();
  select('Thiết bị gắn/kéo dòng 2', 'IMPLEMENT:62');
  expect(save).toBeEnabled(); fireEvent.click(save);
  await waitFor(() => expect(fleetWorkApi.saveDay).toHaveBeenCalledWith([expect.objectContaining({
    batchId: 7, title: first.title, jobId: 'JOB1', workLocation: place, workLocationId: workLocationId || undefined,
    proposeWorkLocation: false, plannedQuantity: 0, vehicleId: 31, driverEmployeeId: 5, teamLeaderEmployeeId: 6, supplementalAssetKey: 'IMPLEMENT:61',
  }), expect.objectContaining({ batchId: 8, title: second.title, workLocation: second.workLocation,
    plannedQuantity: 2, vehicleId: 32, driverEmployeeId: 8, teamLeaderEmployeeId: 9, supplementalAssetKey: 'IMPLEMENT:62' })]));
  expect(onSaved).toHaveBeenCalled();
});

it('loads and saves only the middle plan row while the other rows stay blank', async () => {
  vi.mocked(fleetWorkApi.batches).mockResolvedValue([7, 8, 9].map(id => ({
    id, planId: 14, title: 'Việc ' + id, jobId: 'JOB1', workLocation: place, outputUnit: 'ha',
  })) as never);
  render(<MemoryRouter><WorkDayAssignmentSheet date={date} unit="10" units={units} planId={14} onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  await screen.findByLabelText('Bắt đầu việc 2');
  const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
  const combo = (name: string) => screen.getByRole('combobox', { name });
  change('Bắt đầu việc 2', '15:00');
  expect(fleetWorkApi.context).not.toHaveBeenCalled();
  change('Kết thúc việc 2', '20:00');
  await waitFor(() => expect(combo('Xe/MMTB dòng 2')).toBeEnabled());
  expect(combo('Xe/MMTB dòng 1')).toBeDisabled();
  expect(combo('Tài xế dòng 3')).toBeDisabled();
  chooseSelect(combo('Xe/MMTB dòng 2'), 'VEHICLE:31');
  chooseSelect(combo('Tài xế dòng 2'), '5');
  chooseSelect(combo('Đội trưởng quản lý dòng 2'), '6');
  change('Khối lượng việc 2', '3');
  const save = screen.getByRole('button', { name: 'Lưu phân công' });
  expect(save).toBeEnabled();
  change('Bắt đầu việc 1', '09:00');
  expect(save).toBeDisabled();
  expect(combo('Tài xế dòng 2')).toBeEnabled();
  change('Bắt đầu việc 1', '');
  expect(fleetWorkApi.context).toHaveBeenCalledTimes(1);
  fireEvent.click(save);
  await waitFor(() => expect(fleetWorkApi.saveDay).toHaveBeenCalledWith([expect.objectContaining({
    batchId: 8, vehicleId: 31, driverEmployeeId: 5, teamLeaderEmployeeId: 6, plannedQuantity: 3,
  })]));
});

it('keeps save disabled when every plan item is completed', async () => {
  vi.mocked(fleetWorkApi.batches).mockResolvedValue([{ id: 7, planId: 3, displayStatus: 'COMPLETED' }] as never);
  render(<MemoryRouter><WorkDayAssignmentSheet date={date} unit="10" units={units} planId={3} onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  expect(await screen.findByText('Kế hoạch không còn hạng mục có thể giao việc.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Lưu phân công' })).toBeDisabled();
  expect(fleetWorkApi.context).not.toHaveBeenCalled();
});

it('saves all 21 plan items in one request', async () => {
  vi.mocked(fleetWorkApi.context).mockResolvedValue({ ...context, teamLeaders: [teamLeaders[0]] } as never);
  const batches = Array.from({ length: 21 }, (_, i) => ({
    id: i + 1, planId: 3, title: 'Hạng mục ' + (i + 1), jobId: 'JOB1', workLocation: place, outputUnit: 'ha',
  }));
  vi.mocked(fleetWorkApi.batches).mockResolvedValue(batches as never);
  render(<MemoryRouter><WorkDayAssignmentSheet date={date} unit="10" units={units} planId={3} onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  const table = await screen.findByRole('table', { name: 'Bảng nhập giao việc' });
  const rows = Array.from(table.querySelectorAll<HTMLElement>('tbody tr'), row => within(row));
  for (let i = 0; i < batches.length; i++) {
    const minute = (value: number) => '07:' + String(value).padStart(2, '0');
    fireEvent.change(rows[i].getByLabelText('Bắt đầu việc ' + (i + 1)), { target: { value: minute(i) } });
    fireEvent.change(rows[i].getByLabelText('Kết thúc việc ' + (i + 1)), { target: { value: minute(i + 1) } });
    fireEvent.change(rows[i].getByLabelText('Khối lượng việc ' + (i + 1)), { target: { value: String(i) } });
  }
  const vehicle = screen.getByRole('combobox', { name: 'Xe/MMTB dòng 21' });
  await waitFor(() => expect(vehicle).not.toBeDisabled());
  for (let i = 0; i < batches.length; i++) {
    chooseSelect(rows[i].getByRole('combobox', { name: 'Xe/MMTB dòng ' + (i + 1) }), 'VEHICLE:31');
    chooseSelect(rows[i].getByRole('combobox', { name: 'Tài xế dòng ' + (i + 1) }), '5');
  }
  const save = screen.getByRole('button', { name: 'Lưu phân công' });
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeEnabled());
  expect(fleetWorkApi.context).toHaveBeenCalledTimes(21);
  expect(fleetWorkApi.saveDay).toHaveBeenCalledTimes(1);
  expect(vi.mocked(fleetWorkApi.saveDay).mock.calls[0][0].map(row => row.batchId)).toEqual(batches.map(row => row.id));
});
