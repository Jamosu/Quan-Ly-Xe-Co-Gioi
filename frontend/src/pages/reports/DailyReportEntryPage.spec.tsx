import { fleetOperationsApi } from '../../api/fleetOperationsApi';
// Exercise the retained review workflow independently of the current staff-only rollout.
vi.mock('../../../../backend/src/common/utils/daily-diary-workflow', async original => ({ ...await original<Record<string, unknown>>(), DAILY_DIARY_WORKFLOW: { driverEntry: true, staffDirectCompletion: false } }));
import { cleanup, fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { DailyReportCreatePage } from './DailyReportCreatePage';
import { DailyReportBatchPage } from './DailyReportBatchPage';
import { DailyReportReopenPage } from './DailyReportReopenPage';
import { continueDailyForm } from '../../utils/dailyReportForm';
import { DailyReportEntryPage } from './DailyReportEntryPage';
import { DailyReportListTable } from './DailyReportListTable';
import { dailyReportsApi, DailyEntry, type ScheduledDiaryInput } from '../../api/dailyReportsApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';

vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { assignments: vi.fn(), assignmentInputs: vi.fn(), context: vi.fn(), duplicates: vi.fn(), list: vi.fn(), diaryList: vi.fn(), get: vi.fn(), correct: vi.fn(), exportRows: vi.fn(), save: vi.fn(), saveBatch: vi.fn(), scheduledBatch: vi.fn(), saveScheduledBatch: vi.fn(), previewReopen: vi.fn(), previewFilteredReopen: vi.fn(), reopenBatch: vi.fn(), transition: vi.fn(), history: vi.fn() } }));
vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: { meters: vi.fn().mockResolvedValue([]), dayContext: vi.fn().mockResolvedValue({ units: [], assets: [], reports: [], windows: [] }), windows: vi.fn().mockResolvedValue([]), transitionDay: vi.fn() } }));
vi.mock('../../store/usePermissions', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));
const refs = { operatorEmployees: [{ id: 6, empCode: 'TX-6', fullName: 'Người vận hành' }], teamLeaders: [{id:5, empCode:'TX-5',fullName:'Nhân viên đội trưởng'}], units: [{ id: 10, name: 'XN Chuối LP1', code: 'LP1', complexCode: 'KOUN_MOM', teamLeaderName: 'Trưởng cơ giới không được lấy' }], jobs: [{ id: 'job-1', code: 'CV-01', name: 'Cày đất', metadataJson: { targetUnit: 'ha' } }], assets: [{ id: 31, type: 'VEHICLE', code: 'MCA-01', name: 'Máy cày', fuelQuotaRate: 0, fuelQuotaUnit: 'L_PER_HOUR' }] };
const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const record = { id: 1, clientRequestId: '55555555-5555-4555-8555-555555555555', reportDate: date, managementUnitId: 10, vehicleId: 31, implementId: null, jobId: 'job-1', meterType: 'HOURS', status: 'DRAFT', version: 1, createdAt: `${date}T08:00:00Z`, updatedAt: `${date}T08:00:00Z`,
  valuesJson: { workDate: date, unitName: 'XN Chuối LP1', equipmentName: 'Máy cày', equipmentCode: 'MCA-01', jobName: 'Cày đất', jobCode: 'CV-01', operatorName: 'Người vận hành', teamLeaderEmployeeId:5, workLocation: 'Lô 7', meterStart: 100, meterEnd: 104, actualOutput: 0, actualHours: 4, idleHours: 0, receivedFuel: 0, fuelRate: 0, operatingTotal: 4, standardFuel: 0, outputUnit: 'ha' }, createdBy: { fullName: 'Người nhập' }, updatedBy: { fullName: 'Người nhập' } } as DailyEntry;
beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear();
  usePermissions.setState({ access: null, userId: '' });
  vi.mocked(fleetOperationsApi.meters).mockResolvedValue([]);
  vi.mocked(fleetOperationsApi.dayContext).mockResolvedValue({units:[],assets:[],reports:[],windows:[]});
  vi.mocked(fleetOperationsApi.windows).mockResolvedValue([]);
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([]);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 40, x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 40, toJSON: () => ({}) });
  vi.mocked(canUseScreen).mockReturnValue(true);
  vi.mocked(dailyReportsApi.context).mockResolvedValue(refs as any);
  vi.mocked(dailyReportsApi.duplicates).mockResolvedValue([]);
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [], total: 0 });
  vi.mocked(dailyReportsApi.get).mockResolvedValue(record);
  vi.mocked(dailyReportsApi.save).mockResolvedValue(record);
  vi.mocked(dailyReportsApi.saveBatch).mockResolvedValue([record]);
  vi.mocked(dailyReportsApi.transition).mockResolvedValue(record);
  vi.mocked(dailyReportsApi.history).mockResolvedValue([]);
  useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', username: 'admin', fullName: 'Người nhập' } as any });
});

it('shows exactly one report row in both column views', async () => {
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [{ ...record, valuesJson: { ...record.valuesJson, assignmentTitle: 'Vét bùn mương thoát nước M1,5' } }], total: 1 });
  render(<DailyReportEntryPage />);
  await screen.findByText('1 dòng báo cáo · Trang 1/1');
  const table = screen.getByRole('table', { name: 'Danh sách báo cáo ngày' });
  expect(table.querySelector('td[data-field="jobName"]')).toHaveTextContent('Vét bùn mương thoát nước M1,5');
  expect(table.querySelector('td[data-field="jobName"]')).not.toHaveTextContent('Cày đất');
  expect(table.querySelector('td[data-field="jobName"] .table-cell-text')).toHaveAttribute('title', 'Vét bùn mương thoát nước M1,5');
  expect(screen.queryByText(/Công việc đã giao:/)).toBeNull();
  expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
  fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
  expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
});
it.each(['A04', 'A05'])('hides diary ID and unit columns for %s while keeping completed status and actions', async groupCode => {
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [{ ...record, status: 'ACCEPTED' }], total: 1 });
  useAppStore.setState({ currentUser: { id: 4, role: 'FARM_MANAGER', fullName: 'Đơn vị' } as never });
  usePermissions.setState({ userId: '4', access: { groupCode, isActive: true } as never });
  render(<DailyReportEntryPage />);
  await screen.findByText('1 dòng báo cáo · Trang 1/1');
  const table = screen.getByRole('table', { name: 'Danh sách báo cáo ngày' });
  expect(within(table).queryByRole('columnheader', { name: 'ID nhật ký' })).toBeNull();
  expect(within(table).queryByRole('columnheader', { name: /^Đơn vị$/ })).toBeNull();
  expect(within(table).getByText('Hoàn thành')).toBeVisible();
  expect(within(table).getByRole('columnheader', { name: 'Tác vụ' })).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
  expect(within(table).queryByRole('columnheader', { name: 'Đơn vị' })).toBeNull();
});
it('shows the full diary table and keeps confirmation on the list', async () => {
  const pending = { ...record, status: 'SUBMITTED_ON_TIME', createdBy: { fullName: 'Kế hoạch XN' }, updatedBy: { fullName: 'Trưởng Cơ giới' } } as DailyEntry;
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [pending], total: 1 });
  useAppStore.setState({ currentUser: { id: 4, role: 'FARM_MANAGER', fullName: 'Trưởng Cơ giới' } as any });
  render(<DailyReportEntryPage />);
  const table = within(await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' }));
  expect(await table.findByText('MCA-01')).toBeVisible();
  expect(table.queryByRole('button', { name: 'Xem / Xử lý' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận và khóa sổ' }));
  await waitFor(() => expect(dailyReportsApi.transition).toHaveBeenCalledWith(pending, 'confirm', ''));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const render = (element: React.ReactElement, url = '/nhap-bao-cao-ngay') => rtlRender(<MemoryRouter initialEntries={[url]}>{element}</MemoryRouter>);
const reopenRoutes = () => <Routes>
  <Route path="/nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
  <Route path="/nhap-bao-cao-ngay/mo-so" element={<DailyReportReopenPage />} />
</Routes>;

it('moves a legacy single reopen URL to a page with the reason before the diary', async () => {
  vi.mocked(dailyReportsApi.previewReopen).mockResolvedValue([{ ...record, status: 'ACCEPTED' }]);
  render(reopenRoutes(), '/nhap-bao-cao-ngay?status=ACCEPTED&reportId=1&action=reopen');
  const reason = await screen.findByRole('textbox', { name: 'Lý do mở sổ' });
  const diary = await screen.findByRole('table', { name: 'Nhật ký công việc dạng bảng' });
  expect(reason.compareDocumentPosition(diary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Mở sổ' })).toBeDisabled();
  expect(dailyReportsApi.previewReopen).toHaveBeenCalledWith([1], expect.any(AbortSignal));
});

it('selects completed work diaries and reopens them in one request with the shared reason', async () => {
  const first: DailyEntry = { ...record, displayCode: 'NK-01', status: 'ACCEPTED' };
  const second: DailyEntry = { ...first, id: 2, displayCode: 'NK-02', version: 4 };
  const activity: DailyEntry = { ...first, id: 3, reportKind: 'ACTIVITY', displayCode: 'TT-01' };
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [first, second, activity], total: 3 });
  vi.mocked(dailyReportsApi.previewReopen).mockResolvedValue([first, second]);
  vi.mocked(dailyReportsApi.reopenBatch).mockResolvedValue([first, second]);
  render(reopenRoutes(), '/nhap-bao-cao-ngay?status=ACCEPTED&unit=10');
  await screen.findByRole('checkbox', { name: 'Chọn nhật ký NK-01' });
  expect(screen.queryByRole('checkbox', { name: 'Chọn nhật ký TT-01' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Chọn cả trang' }));
  expect(screen.getByRole('checkbox', { name: 'Chọn nhật ký NK-02' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Mở sổ đã chọn (2)' }));
  const reason = await screen.findByRole('textbox', { name: 'Lý do mở sổ' });
  fireEvent.change(reason, { target: { value: ' Đối chiếu đồng hồ ' } });
  const save = screen.getByRole('button', { name: 'Mở sổ các nhật ký đã chọn' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  expect(await screen.findByText(/Đã mở sổ 2 nhật ký/)).toBeVisible();
  expect(dailyReportsApi.reopenBatch).toHaveBeenCalledWith([first, second], 'Đối chiếu đồng hồ');
  expect(dailyReportsApi.reopenBatch).toHaveBeenCalledTimes(1);
});

it('lets an authorized A04 reopen the full filtered selection across pages, with individual exclusions', async () => {
  const matches: DailyEntry[] = Array.from({ length: 202 }, (_, i) => ({
    ...record, id: i + 1, displayCode: 'NK-' + (i + 1), status: 'ACCEPTED',
  }));
  useAppStore.setState({ currentUser: { id: 4, role: 'FARM_MANAGER', fullName: 'Trưởng Cơ giới' } as never });
  usePermissions.setState({ userId: '4', access: { groupCode: 'A04', isActive: true } as never });
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: matches.slice(0, 1), total: matches.length });
  vi.mocked(dailyReportsApi.previewFilteredReopen).mockResolvedValue(matches);
  vi.mocked(dailyReportsApi.reopenBatch).mockResolvedValue(matches.slice(1));
  render(reopenRoutes(), '/nhap-bao-cao-ngay?fromDate=2026-12-01&toDate=2026-12-10&unit=10&status=ACCEPTED&driver=An&workTitle=Cày+đất');
  const visible = await screen.findByRole('checkbox', { name: 'Chọn nhật ký NK-1' });
  fireEvent.click(screen.getByRole('button', { name: 'Chọn tất cả theo bộ lọc' }));
  expect(visible).toBeChecked();
  fireEvent.click(visible);
  expect(visible).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Mở sổ theo bộ lọc' }));
  expect(await screen.findByText('201 nhật ký đã chọn')).toBeVisible();
  expect(dailyReportsApi.previewFilteredReopen).toHaveBeenCalledWith({
    fromDate: '2026-12-01', toDate: '2026-12-10', managementUnitId: 10, workTitle: 'Cày đất', driver: 'An',
    sortDirection: 'asc',
  }, expect.any(AbortSignal));
  fireEvent.change(screen.getByRole('textbox', { name: 'Lý do mở sổ' }), { target: { value: 'Đối chiếu số liệu' } });
  fireEvent.click(screen.getByRole('button', { name: 'Mở sổ các nhật ký đã chọn' }));
  expect(await screen.findByText(/Đã mở sổ 201 nhật ký/)).toBeVisible();
  expect(dailyReportsApi.reopenBatch).toHaveBeenCalledTimes(1);
  expect(dailyReportsApi.reopenBatch).toHaveBeenCalledWith(matches.slice(1), 'Đối chiếu số liệu');
});

it('shows only actual total hours in the full default view, with no interval column', async () => {
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [{ ...record, valuesJson: { ...record.valuesJson, actualHours: 8, idleHours: 2, workStartTime: '07:00', workEndTime: '17:00' } }], total: 1 });
  render(<DailyReportEntryPage />);
  const table = within(await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' }));
  const cell = await table.findByRole('cell', { name: '8' });
  expect(cell).toHaveAttribute('data-field', 'actualHours');
  expect(table.queryByRole('columnheader', { name: 'Giờ làm việc' })).toBeNull();
  expect(table.queryByText('07:00 – 17:00')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Hiện tất cả' })).toHaveAttribute('aria-selected', 'true');
});

it.each([0, null])('shows a dash for missing or zero vehicle readings (%s) while retaining actual and idle hours', async reading => {
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [{ ...record, valuesJson: { ...record.valuesJson, meterStart: reading, meterEnd: reading, operatingTotal: reading, actualHours: 8, idleHours: 0 } }], total: 1 });
  render(<DailyReportEntryPage />);
  const table = await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' });
  await waitFor(() => expect(table.querySelector('td[data-field="actualHours"]')).toHaveTextContent('8'));
  for (const field of ['meterStart', 'meterEnd', 'operatingTotal']) expect(table.querySelector(`td[data-field="${field}"]`)).toHaveTextContent('-');
  expect(table.querySelector('td[data-field="idleHours"]')).toHaveTextContent('0');
  expect(screen.getByText(/Đồng hồ bắt đầu, kết thúc và Tổng giờ\/km là số liệu của xe/)).toBeVisible();
});

it('opens a separate sheet and saves every edited job together, excluding untouched jobs', async () => {
  const task: ScheduledDiaryInput = { id: 41, assignmentId: 41, managementUnitId: 10, reportKind: 'SCHEDULED', status: 'AWAITING_ENTRY',
    reportDate: date, workCode: '2607011041',
    valuesJson: { ...record.valuesJson, scheduledStartTime: '07:00', scheduledEndTime: '11:00', assignmentTitle: 'Cày đất theo kế hoạch' },
    input: { assignmentVersion: 2, vehicleId: 31, implementId: null, jobId: 'job-1', teamLeaderEmployeeId: 5, teamLeaders: [], meterType: 'HOURS', fuelRates: { HOURS: 0, KM: null } } };
  const second = { ...task, id: 42, assignmentId: 42, valuesJson: { ...task.valuesJson, assignmentTitle: 'San mặt bằng' } };
  const untouched = { ...task, id: 43, assignmentId: 43, valuesJson: { ...task.valuesJson, assignmentTitle: 'Dọn cỏ' } };
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [task, second, untouched], total: 3 });
  vi.mocked(dailyReportsApi.scheduledBatch).mockResolvedValue({
    items: [task, second, untouched], total: 3,
    downtimeJobs: [{ id: 'downtime-1', code: 'KHAC01', name: 'Nghỉ - MMTB hỏng, bảo trì' }],
  });
  vi.mocked(dailyReportsApi.saveScheduledBatch).mockResolvedValue([record, { ...record, id: 12 }, { ...record, id: 13 }]);
  render(<Routes>
    <Route path="/nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
    <Route path="/nhap-bao-cao-ngay/nhap-hang-loat" element={<DailyReportBatchPage />} />
  </Routes>, '/nhap-bao-cao-ngay?unit=10&status=LATE_ENTRY');
  expect(await screen.findByText('Cày đất theo kế hoạch')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Nhập hộ' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Nhập nhật ký' }));
  const sheet = within(await screen.findByRole('table', { name: 'Bảng nhập nhật ký hàng loạt' }));
  expect(dailyReportsApi.scheduledBatch).toHaveBeenCalledWith(expect.objectContaining({ status: 'LATE_ENTRY', managementUnitId: 10 }), expect.anything());
  expect(sheet.getAllByRole('row', { name: /^Nhật ký dòng/ })).toHaveLength(3);
  expect(screen.queryByRole('dialog')).toBeNull();
  const save = screen.getByRole('button', { name: 'Gửi toàn bộ' });
  expect(save).toBeDisabled();
  const initialMeter = sheet.getByLabelText('Đồng hồ đầu dòng 1');
  const finalMeter = sheet.getByLabelText('Đồng hồ cuối dòng 1');
  fireEvent.change(initialMeter, { target: { value: '-1' } });
  expect(initialMeter).toHaveValue(null);
  fireEvent.change(initialMeter, { target: { value: '100' } });
  fireEvent.change(finalMeter, { target: { value: '100' } });
  expect(sheet.getByText('Đồng hồ bắt đầu phải nhỏ hơn đồng hồ kết thúc.')).toBeVisible();
  fireEvent.click(save);
  expect(screen.getByRole('alert')).toHaveTextContent('Đồng hồ bắt đầu phải nhỏ hơn đồng hồ kết thúc.');
  fireEvent.change(finalMeter, { target: { value: '99' } });
  expect(sheet.getByText('Đồng hồ bắt đầu phải nhỏ hơn đồng hồ kết thúc.')).toBeVisible();
  fireEvent.change(finalMeter, { target: { value: '' } });
  fireEvent.click(save);
  expect(screen.getByRole('alert')).toHaveTextContent('Để trống cả hai ô đồng hồ hoặc nhập đủ chỉ số đầu và cuối.');
  expect(dailyReportsApi.saveScheduledBatch).not.toHaveBeenCalled();
  fireEvent.change(initialMeter, { target: { value: '' } });
  const firstOutput = sheet.getByLabelText('Khối lượng thực tế dòng 1');
  const secondOutput = sheet.getByLabelText('Khối lượng thực tế dòng 2');
  const paste = (input: HTMLElement, value: string) => fireEvent.paste(input, { clipboardData: { getData: () => value } });
  paste(firstOutput, '0\tđã có ĐVT\r\n-1\tđã có ĐVT\r\n');
  expect(screen.getByRole('alert')).toHaveTextContent('Dòng 2 · Khối lượng thực tế');
  expect(firstOutput).toHaveValue(null);
  paste(firstOutput, '0\tđã có ĐVT\r\n0\tđã có ĐVT\r\n');
  expect(firstOutput).toHaveValue(0);
  expect(secondOutput).toHaveValue(0);
  expect(sheet.getByRole('row', { name: 'Nhật ký dòng 1' })).not.toHaveTextContent('đã có ĐVT');
  paste(sheet.getByLabelText('Nhiên liệu thực nhận dòng 1'), '0\r\n1,5\r\n');
  fireEvent.change(sheet.getByLabelText('Đồng hồ đầu dòng 2'), { target: { value: '100' } });
  fireEvent.change(sheet.getByLabelText('Đồng hồ cuối dòng 2'), { target: { value: '104' } });
  fireEvent.click(within(sheet.getByRole('row', { name: 'Nhật ký dòng 2' })).getByRole('button', { name: 'Thêm dòng xe nghỉ' }));
  fireEvent.change(sheet.getByLabelText('Mã xe nghỉ dòng 3'), { target: { value: 'downtime-1' } });
  expect(sheet.queryByLabelText('Giờ thực tế dòng 3')).toBeNull();
  fireEvent.change(sheet.getByLabelText('Số giờ không hoạt động dòng 3'), { target: { value: '2' } });
  fireEvent.click(save);
  await waitFor(() => expect(dailyReportsApi.saveScheduledBatch).toHaveBeenCalledWith([
    expect.objectContaining({ assignmentId: 41, assignmentVersion: 2, meterStart: null, meterEnd: null, actualOutput: 0, receivedFuel: 0, submit: true }),
    expect.objectContaining({ assignmentId: 42, assignmentVersion: 2, meterStart: 100, meterEnd: 104, actualOutput: 0, receivedFuel: 1.5, submit: true }),
    expect.objectContaining({ downtimeSourceAssignmentId: 42, assignmentVersion: 2, jobId: 'downtime-1', idleHours: 2, meterStart: null, meterEnd: null, submit: true }),
  ]));
  expect(dailyReportsApi.saveScheduledBatch).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('Đã lưu 3 nhật ký.')).toBeVisible();
  expect(sheet.getAllByRole('row', { name: /^Nhật ký dòng/ })).toHaveLength(1);
  expect(sheet.getByText('Dọn cỏ')).toBeVisible();
});

it.each([['2026-11-13T23:59:59+07:00', false], ['2026-11-14T00:00:00+07:00', true]])('marks a 10/11 diary late at the local D+3 cutoff (%s)', async (time, late) => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date(time));
  try {
    const waiting = { id: 42, assignmentId: 42, managementUnitId: 10, reportKind: 'SCHEDULED' as const, status: 'AWAITING_ENTRY' as const,
      reportDate: '2026-11-10T00:00:00.000Z', workCode: '2611101042', valuesJson: { equipmentCode: 'XE-THIEU' } };
    const submitted = { ...record, reportDate: waiting.reportDate, status: 'SUBMITTED_ON_TIME' as const, valuesJson: { equipmentCode: 'XE-DA-GUI' } };
    vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [waiting, submitted], total: 2 });
    render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?status=AWAITING_ENTRY');
    const row = (await screen.findByText('XE-THIEU')).closest('tr')!;
    expect(within(row).getByText(late ? 'Trễ nhật ký' : 'Chờ nhập nhật ký')).toBeVisible();
    expect(within(row).queryByRole('button', { name: 'Nhập hộ' })).toBeNull();
    const submittedRow = screen.getByText('XE-DA-GUI').closest('tr')!;
    expect(within(submittedRow).queryByText('Trễ nhật ký')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it.each([false, true])('imports Excel from Create and issues a diary ID with a new location: %s', async propose => {
  vi.stubGlobal('crypto', webcrypto);
  vi.mocked(dailyReportsApi.context).mockResolvedValue({ ...refs, workLocationChoices: propose ? [] :
    [{ id: 'SITE:1', code: 'LO-7', label: 'Lô 7', name: 'Lô 7', farmName: '' }],
  } as any);
  render(<Routes>
    <Route path="/nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
    <Route path="/nhap-bao-cao-ngay/tao-moi" element={<DailyReportCreatePage />} />
  </Routes>, `/nhap-bao-cao-ngay?month=${date.slice(0, 7)}&unit=`);
  const report = { ...record, displayCode: '2612072001', valuesJson: { ...record.valuesJson, notes: 'Upload ngoài hệ thống' } };
  vi.mocked(dailyReportsApi.saveBatch).mockImplementationOnce(async () => {
    vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [report], total: 1, statusCounts: { AWAITING_ENTRY: 1 } });
    return [report];
  });
  expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Nhập theo việc' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Công việc phát sinh' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Nhập Excel' })).toBeNull();
  const create = screen.getByRole('button', { name: 'Tạo nhật ký' });
  expect(create).toBeDisabled();
  await waitFor(() => expect(create).toBeEnabled());
  fireEvent.click(create);
  await waitFor(() => expect(screen.getByLabelText('Đơn vị nhập báo cáo')).toHaveValue(refs.units[0].name));
  const importButton = await screen.findByRole('button', { name: 'Nhập Excel' });
  await waitFor(() => expect(importButton).toBeEnabled());
  fireEvent.click(importButton);
  const modal = within(await screen.findByRole('dialog', { name: 'Nhập báo cáo ngày từ Excel' }));
  const fileInput = modal.getByLabelText('Tệp Excel báo cáo ngày');
  expect(fileInput).toBeEnabled();
  fireEvent.change(fileInput, { target: { files: [new File(['mẫu'], 'bao-cao-ngay.txt')] } });
  expect(await modal.findByRole('alert')).toHaveTextContent('Chỉ hỗ trợ file Excel .xlsx hoặc .xls.');

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)],
    [1, ...DAILY_REPORT_FIELDS.map(field => field.key === 'workDate' ? date.split('-').reverse().join('/') : record.valuesJson[field.key] ?? '')],
  ]), 'Nhật ký');
  const buffer: ArrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const file = new File([buffer], 'bao-cao-ngay.xlsx');
  Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
  const badWorkbook = XLSX.read(buffer);
  const wrongDate = date.split('-').reverse().join('.');
  badWorkbook.Sheets['Nhật ký'].B2 = { t: 's', v: wrongDate };
  const badBuffer: ArrayBuffer = XLSX.write(badWorkbook, { bookType: 'xlsx', type: 'array' });
  const badFile = new File([badBuffer], 'bao-cao-ngay-sai.xlsx');
  Object.defineProperty(badFile, 'arrayBuffer', { value: async () => badBuffer });
  fireEvent.change(fileInput, { target: { files: [badFile] } });
  expect(await modal.findByRole('button', { name: 'Tải kết quả kiểm tra' })).toBeEnabled();
  modal.getByText('Xem các dòng lỗi').closest('details')!.open = true;
  expect(modal.getByText(wrongDate)).toBeVisible();
  expect(modal.queryByRole('button', { name: 'Tải lên và lưu nhật ký' })).toBeNull();
  const dialog = screen.getByRole('dialog', { name: 'Nhập báo cáo ngày từ Excel' });
  expect(dialog.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
  expect(modal.getByText(wrongDate).closest('[aria-invalid="true"]')).not.toBeNull();
  expect(dailyReportsApi.saveBatch).not.toHaveBeenCalled();
  if (propose) {
    const wrongCatalog = XLSX.read(buffer);
    const dataSheet = wrongCatalog.Sheets['Nhật ký'];
    dataSheet.E2 = { t: 's', v: 'Nhân viên chưa tạo' };
    dataSheet.H2 = { t: 's', v: 'MA-CV-KHONG-CO' };
    const invalidCatalogBuffer: ArrayBuffer = XLSX.write(wrongCatalog, { bookType: 'xlsx', type: 'array' });
    const invalidCatalogFile = new File([invalidCatalogBuffer], 'bao-cao-ngay-sai-danh-muc.xlsx');
    Object.defineProperty(invalidCatalogFile, 'arrayBuffer', { value: async () => invalidCatalogBuffer });
    fireEvent.change(fileInput, { target: { files: [invalidCatalogFile] } });
    const download = await modal.findByRole('button', { name: 'Tải kết quả kiểm tra' });
    await waitFor(() => expect(download).toBeEnabled());
    expect(modal.getByText(/liên hệ A02\/A03/i)).toBeInTheDocument();
    expect(modal.getByText(/thêm vào Danh mục nhân viên/i)).toBeInTheDocument();
    expect(modal.queryByRole('button', { name: 'Xác nhận lưu và gửi đề xuất' })).toBeNull();
  }
  fireEvent.change(fileInput, { target: { files: [file] } });
  if (propose) {
    const confirm = await modal.findByRole('button', { name: 'Xác nhận lưu và gửi đề xuất' });
    expect(modal.getByRole('button', { name: 'Tải kết quả kiểm tra' })).toBeEnabled();
    expect(modal.getByText('Lô 7').closest('[aria-invalid="true"]')).toBeVisible();
    expect(dailyReportsApi.saveBatch).not.toHaveBeenCalled();
    fireEvent.click(confirm);
  }
  expect(await screen.findByText('Đã nhập 1 nhật ký từ Excel. ID: 2612072001.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Tải kết quả kiểm tra' })).toBeNull();
  expect(dailyReportsApi.saveBatch).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'Xem nhật ký ' + report.displayCode })).toBeNull();
  expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith({
    month: date.slice(0, 7), importSource: 'EXTERNAL_EXCEL',
    rows: [expect.objectContaining({ managementUnitId: 10, jobId: 'job-1', operatorName: 'Người vận hành', submit: false, ...(propose ? { proposeWorkLocation: true } : {}) })],
  });
  expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'AWAITING_ENTRY', sortDirection: 'desc' }), expect.anything());
  expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeVisible();
});

it('shows export independently of the permission to import reports', async () => {
  vi.mocked(canUseScreen).mockImplementation((_key, action) => action !== 'create');
  render(<DailyReportEntryPage />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeEnabled());
  expect(screen.queryByRole('button', { name: 'Nhập Excel' })).not.toBeInTheDocument();
});

it('ignores obsolete ID filters in old diary URLs', async () => {
  render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?workCode=11&planCode=22&diaryCode=33&driver=An');
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenCalled());
  const filter = vi.mocked(dailyReportsApi.diaryList).mock.calls.at(-1)![0];
  expect(filter.driver).toBe('An');
  for (const key of ['planCode', 'workCode', 'diaryCode']) expect(filter).not.toHaveProperty(key);
});

it('offers correction but no return for a linked diary on its month row', async () => {
  const pending: DailyEntry = { ...record, assignmentId: 80, status: 'SUBMITTED_ON_TIME' };
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [pending], total: 1 });
  render(<DailyReportEntryPage />, `/nhap-bao-cao-ngay?month=${date.slice(0, 7)}&unit=10`);
  const row = within(await screen.findByRole('row', { name: /Máy cày/ }));
  expect(row.getByText('XN Chuối LP1')).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(row.getByText('ha', { exact: true })).toBeVisible();
  expect(row.getAllByRole('cell').find(cell => cell.getAttribute('data-field') === 'actualOutput')).toHaveTextContent('0');
  expect(row.getByRole('button', { name: 'Xác nhận và khóa sổ' })).toBeEnabled();
  expect(row.queryByRole('button', { name: 'Từ chối' })).toBeNull();
  expect(row.getByRole('link', { name: 'Chỉnh sửa nhật ký' })).toHaveAttribute('href', '/nhap-bao-cao-ngay?month=' + date.slice(0, 7) + '&unit=10&reportId=1&action=edit');
  fireEvent.click(screen.getByText('Bộ lọc nâng cao'));
  expect(screen.getByLabelText('Đơn vị lọc báo cáo')).toBeVisible();
  expect(screen.getByRole('group', { name: 'Thống kê theo trạng thái' })).toBeVisible();
  expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ managementUnitId: 10 }), expect.anything());
  const filters = within(screen.getByRole('region', { name: 'Tìm kiếm và bộ lọc' }));
  expect(filters.queryByText(/^ID (kế hoạch|công việc|nhật ký)$/)).toBeNull();
  fireEvent.change(filters.getByRole('combobox', { name: 'Xe/MMTB' }), { target: { value: 'MCA-01' } });
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ asset: 'MCA-01', managementUnitId: 10 }), expect.anything()));
});

it('keeps monthly rows read-only for a viewer without review actions', async () => {
  vi.mocked(canUseScreen).mockImplementation((_key, action) => action !== 'confirm' && action !== 'cancel');
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [{ ...record, status: 'SUBMITTED_ON_TIME' }], total: 1 });
  render(<DailyReportEntryPage />);
  const row = within(await screen.findByRole('row', { name: /Máy cày/ }));
  expect(row.queryByRole('button', { name: 'Xem / Xử lý' })).toBeNull();
  expect(row.queryByRole('button', { name: 'Duyệt' })).toBeNull();
  expect(row.queryByRole('button', { name: 'Từ chối' })).toBeNull();
});
async function openCreate() {
  render(<DailyReportCreatePage />, `/nhap-bao-cao-ngay/tao-moi?month=${date.slice(0,7)}&unit=10`);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu nháp toàn bộ' })).toBeEnabled());
  expect(screen.getAllByRole('row', { name: /Báo cáo dòng/ })).toHaveLength(10);
  expect(screen.getByRole('row', {name:'Báo cáo dòng 2'})).toHaveAttribute('aria-disabled', 'true');
}
async function fillRow() {
  fireEvent.change(screen.getByLabelText('Tên MMTB dòng 1'), {target:{value:' '}});
  fireEvent.click(await screen.findByText('MCA-01', { exact: true }));
  fireEvent.change(screen.getByLabelText('Mã công việc dòng 1'), {target:{value:' '}});
  fireEvent.click(await screen.findByText('CV-01', { exact: true }));
  fireEvent.change(screen.getByLabelText('Tên nhân sự vận hành dòng 1'), { target: { value: 'TX-6' } });
  fireEvent.click(await screen.findByText('TX-6', { exact: true }));
  fireEvent.change(screen.getByLabelText('Khu vực - Vị trí làm việc dòng 1'), { target: { value: 'Lô 7' } });
  for (const label of ['Khối lượng thực tế', 'Số giờ không hoạt động', 'Nhiên liệu thực nhận (l)']) fireEvent.change(screen.getByLabelText(`${label} dòng 1`), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ giờ/km kết thúc dòng 1'), { target: { value: '104' } });
}
it('suggests the selected unit’s lots and parcels alongside existing diary locations and saves the farm label', async () => {
  const units = [{ ...refs.units[0], code: 'DP1', name: 'XN Chuối DP1' }];
  const plot = { id: 'plot', code: 'BE01.00.04.P029', name: 'Lô 29, XNDP1', label: 'Lô 29', farmName: 'Nông trường DP1.4' };
  const parcel = { ...plot, id: 'parcel', code: plot.code + '.01', label: 'Lô 29 Thửa 01', name: 'Thửa 01, Lô 29, XNDP1' };
  vi.mocked(dailyReportsApi.context).mockImplementation(async (_, unitId, _signal, includeChoices) => ({
    ...refs, units, assets: [{ ...refs.assets[0], type: 'VEHICLE' }], workLocations: [{ name: 'Lô 21 DP1', address: 'Ratanakiri' }],
    workLocationChoices: unitId === 10 && includeChoices ? [plot, parcel] : undefined,
  }));
  await openCreate();
  await fillRow();
  const location = screen.getByLabelText('Khu vực - Vị trí làm việc dòng 1');
  fireEvent.change(location, { target: { value: ' ' } });
  expect(screen.getByText('Lô 21 DP1')).toBeVisible();
  expect(screen.getByText('Lô 29 DP1.4')).toBeVisible();
  fireEvent.change(location, { target: { value: 'lo 29 thua' } });
  expect(screen.getByText('Nông trường DP1.4 · BE01.00.04.P029.01')).toBeVisible();
  fireEvent.change(location, { target: { value: parcel.code } });
  fireEvent.click(screen.getByText('Lô 29 Thửa 01 DP1.4'));
  expect(location).toHaveValue('Lô 29 Thửa 01 DP1.4');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp toàn bộ' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith(expect.objectContaining({
    rows: [expect.objectContaining({ managementUnitId: 10, workLocation: 'Lô 29 Thửa 01 DP1.4', workLocationId: 'parcel' })],
  })));
});
it.each([false, true])('updates the saved lot reference on the diary editor (correction: %s)', async correction => {
  const entry: DailyEntry = { ...record, status: correction ? 'SUBMITTED_ON_TIME' : 'DRAFT',
    valuesJson: { ...record.valuesJson, workLocation: 'Lô 07 LP1.1', workLocationId: 'plot' } };
  vi.mocked(dailyReportsApi.get).mockResolvedValue(entry);
  vi.mocked(dailyReportsApi.correct).mockResolvedValue(entry);
  vi.mocked(dailyReportsApi.context).mockImplementation(async (_, unit, _signal, include) => ({
    ...refs, assets: [{ ...refs.assets[0], type: 'VEHICLE' }],
    workLocationChoices: unit === 10 && include ? [
      { id: 'plot', code: 'P007', name: 'Lô 7', label: 'Lô 07', farmName: 'Nông trường LP1.1' },
      { id: 'parcel', code: 'P007.02', name: 'Thửa 2', label: 'Lô 07 Thửa 02', farmName: 'Nông trường LP1.1' },
    ] : [],
  }));
  render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?unit=10&' + (correction ? 'reportId=1&action=edit' : 'editId=1'));
  const field = await screen.findByLabelText(correction ? 'Vị trí làm việc' : 'Khu vực - Vị trí làm việc');
  await waitFor(() => expect(field).toBeEnabled());
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Lô 07 Thửa 02 LP1.1'));
  fireEvent.click(screen.getByRole('button', { name: correction ? 'Lưu chỉnh sửa' : 'Lưu nháp' }));
  const selection = expect.objectContaining({ workLocation: 'Lô 07 Thửa 02 LP1.1', workLocationId: 'parcel' });
  if (correction) await waitFor(() => expect(dailyReportsApi.correct).toHaveBeenCalledWith(entry, selection));
  else await waitFor(() => expect(dailyReportsApi.save).toHaveBeenCalledWith(selection, entry.id));
});

it('replaces the land suggestions when switching diary units', async () => {
  const units = [...refs.units, { ...refs.units[0], id: 11, code: 'DP1', name: 'XN Chuối DP1' }];
  vi.mocked(dailyReportsApi.context).mockImplementation(async (_, unitId, _signal, includeChoices) => ({
    ...refs, units, assets: [],
    workLocationChoices: includeChoices ? [{ id: 'plot-' + unitId, code: 'P029', name: 'Lô 29', label: 'Lô 29',
      farmName: unitId === 10 ? 'Nông trường LP1.1' : 'Nông trường DP1.4' }] : [],
  }));
  await openCreate();
  const location = () => screen.getByLabelText('Khu vực - Vị trí làm việc dòng 1');
  fireEvent.keyDown(location(), { key: 'ArrowDown' });
  expect(screen.getByText('Lô 29 LP1.1')).toBeVisible();
  fireEvent.keyDown(location(), { key: 'Escape' });
  fireEvent.keyDown(screen.getByLabelText('Đơn vị nhập báo cáo'), { key: 'ArrowDown' });
  fireEvent.click(screen.getByText('XN Chuối DP1'));
  await waitFor(() => expect(screen.getByLabelText('Đơn vị nhập báo cáo')).toBeEnabled());
  fireEvent.keyDown(location(), { key: 'ArrowDown' });
  expect(screen.getByText('Lô 29 DP1.4')).toBeVisible();
  expect(screen.queryByText('Lô 29 LP1.1')).toBeNull();
});
it('lets staff add a catalog downtime entry when creating a diary without a scheduled job', async () => {
  vi.mocked(dailyReportsApi.context).mockResolvedValue({
    ...refs, assets: [{ ...refs.assets[0], type: 'VEHICLE' }],
    downtimeJobs: [{ id: 'downtime-1', code: 'KHAC01', name: 'Nghỉ - MMTB hỏng, bảo trì' }],
  });
  await openCreate();
  await fillRow();
  fireEvent.change(screen.getByLabelText('Mã công việc dòng 1'), { target: { value: 'KHAC01' } });
  fireEvent.click(await screen.findByText('KHAC01', { exact: true }));
  expect(screen.queryByLabelText('Số giờ thực tế dòng 1')).toBeNull();
  fireEvent.change(screen.getByLabelText('Số giờ không hoạt động dòng 1'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi toàn bộ báo cáo' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith(expect.objectContaining({
    rows: [expect.objectContaining({ jobId: 'downtime-1', idleHours: 2, meterStart: null, meterEnd: null, actualOutput: null, submit: true })],
  })));
});
it.each([['HOURS',12.5,104,50,'m3'],['KM',0.35,110,3.5,'km'],['KM',0.35,110,3.5,'m3']] as const)('saves and reopens the vehicle %s quota without a selector',async(meterType,fuelRate,meterEnd,standardFuel,savedUnit)=>{
  const dualRefs={...refs,assets:refs.assets.map(asset=>({...asset,catalogAttributes:meterType==='HOURS'?{fuelQuotaHour:'12.5',fuelQuotaKm:''}:{fuelQuotaHour:'',fuelQuotaKm:'0.35'}}))};
  vi.mocked(dailyReportsApi.context).mockResolvedValue(dualRefs as any);
  let stored:DailyEntry;
  vi.mocked(dailyReportsApi.saveBatch).mockImplementation(async input=>{
    const payload=input.rows[0];
    stored=JSON.parse(JSON.stringify({...record,clientRequestId:payload.clientRequestId,meterType:payload.meterType,valuesJson:{...record.valuesJson,meterStart:payload.meterStart,meterEnd:payload.meterEnd,fuelRate:payload.fuelRate,standardFuel}}));
    return [stored];
  });
  await openCreate();await fillRow();
  const outputUnit = screen.getByRole('combobox',{name:'ĐVT dòng 1'});
  expect(outputUnit.closest('td')).toHaveAttribute('data-field', 'outputUnit');
  expect(within(outputUnit).getAllByRole('option').map(option => option.textContent)).toEqual(['h', 'km', 'm³']);
  fireEvent.change(screen.getByLabelText('Khối lượng thực tế dòng 1'), {target:{value:'12.5'}});
  expect(screen.getByLabelText('Định mức nhiên liệu l/h hoặc l/km dòng 1')).toHaveValue(fuelRate);
  expect(screen.queryByRole('combobox',{name:'Tính nhiên liệu dòng 1'})).toBeNull();
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1'),{target:{value:'100'}});
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ giờ/km kết thúc dòng 1'),{target:{value:String(meterEnd)}});
  fireEvent.change(outputUnit, {target:{value:savedUnit}});
  expect(outputUnit).toHaveValue(savedUnit);
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1')).toHaveValue(100);
  expect(within(screen.getByRole('row',{name:'Báo cáo dòng 1'})).getByText(String(standardFuel),{exact:true})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Lưu nháp toàn bộ'}));
  await waitFor(()=>expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith({month:date.slice(0,7),rows:[expect.objectContaining({meterType,fuelRate,meterStart:100,meterEnd,actualOutput:12.5,outputUnit:savedUnit})]}));
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  cleanup();
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({items:[stored!],total:1});
  vi.mocked(dailyReportsApi.get).mockResolvedValue(stored!);
  vi.mocked(dailyReportsApi.context).mockResolvedValue({...dualRefs,assets:dualRefs.assets.map(asset=>({...asset,catalogAttributes:{fuelQuotaHour:'99',fuelQuotaKm:'9'}}))} as any);
  render(<DailyReportEntryPage />,`/nhap-bao-cao-ngay?month=${date.slice(0,7)}&unit=10`);
  fireEvent.click(await screen.findByRole('link',{name:'Chỉnh sửa nhật ký'}));
  expect(await screen.findByLabelText('Định mức nhiên liệu l/h hoặc l/km',{exact:true})).toHaveValue(fuelRate);
  expect(screen.queryByRole('combobox',{name:'Loại đồng hồ báo cáo'})).toBeNull();
  expect(within(screen.getByRole('dialog')).getByText(String(standardFuel),{exact:true})).toBeVisible();
});
it('saves only populated rows atomically, preserves zeros, and resets to new identities on save-and-continue', async () => {
  await openCreate(); await fillRow();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và tạo tiếp' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith({month: date.slice(0,7), rows: [expect.objectContaining({ managementUnitId: 10, vehicleId: 31, jobId: 'job-1', operatorEmployeeId: 6, meterStart: 100, actualOutput: 0, receivedFuel: 0, fuelRate: 0, submit: false })]}));
  expect(await screen.findByText(/Đã lưu 1 dòng/)).toBeVisible();
  expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toHaveValue('');
  expect(screen.getByLabelText('Số giờ thực tế dòng 1')).toHaveValue(null);
  const request = vi.mocked(dailyReportsApi.saveBatch).mock.calls[0][0].rows[0].clientRequestId;
  await fillRow(); fireEvent.click(screen.getByRole('button', { name: 'Lưu và tạo tiếp' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledTimes(2));
  expect(vi.mocked(dailyReportsApi.saveBatch).mock.calls[1][0].rows[0].clientRequestId).not.toBe(request);
  expect(sessionStorage.length).toBe(0);
});
it('selects supplemental equipment separately after choosing the primary machine', async () => {
  vi.mocked(dailyReportsApi.context).mockResolvedValue({
    ...refs,
    supplementalAssets: [{ id: 52, type: 'IMPLEMENT', code: 'TB-52', name: 'Gàu đào mương' }],
  } as any);
  await openCreate();
  expect(screen.queryByLabelText('Thiết bị bổ sung dòng 1')).toBeNull();
  await fillRow();
  fireEvent.change(screen.getByLabelText('Thiết bị bổ sung dòng 1'), { target: { value: ' ' } });
  fireEvent.click(await screen.findByText('TB-52', { exact: true }));
  expect(screen.getByLabelText('Mã MMTB dòng 1')).toHaveValue('MCA-01');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và tạo tiếp' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith(expect.objectContaining({
    rows: [expect.objectContaining({ vehicleId: 31, supplementalAssetKey: 'IMPLEMENT:52' })],
  })));
  expect(await screen.findByText(/Đã lưu 1 dòng/)).toBeVisible();
});

it('switches MMTB codes within the same catalog type and clears old machine readings only after confirmation', async () => {
  const first = { ...refs.assets[0], vehicleTypeId: 7 };
  vi.mocked(dailyReportsApi.context).mockResolvedValue({
    ...refs,
    assets: [
      first,
      { ...first, id: 32, code: 'MCA-02', name: 'Máy cày số 2', fuelQuotaRate: 9 },
      { ...first, id: 33, code: 'MCA-03', vehicleTypeId: 8 },
      { ...first, id: 34, code: 'MCA-04', vehicleTypeId: null },
    ],
  } as any);
  await openCreate();
  await fillRow();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const code = screen.getByLabelText('Mã MMTB dòng 1');
  const openCodes = () => {
    fireEvent.mouseDown(code);
    fireEvent.change(code, { target: { value: ' ' } });
    return within(document.querySelector('.searchable-select-menu')!);
  };
  const choices = openCodes();
  expect(choices.getByText('MCA-02', { exact: true })).toBeVisible();
  expect(choices.queryByText('MCA-03', { exact: true })).toBeNull();
  expect(choices.queryByText('MCA-04', { exact: true })).toBeNull();
  fireEvent.click(choices.getByText('MCA-02', { exact: true }));
  expect(code).toHaveValue('MCA-01');
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1')).toHaveValue(100);
  fireEvent.click(openCodes().getByText('MCA-02', { exact: true }));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(code).toHaveValue('MCA-02');
  expect(screen.getByLabelText('Tên MMTB dòng 1')).toHaveValue('Máy cày số 2');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp toàn bộ' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith(expect.objectContaining({
    rows: [expect.objectContaining({
      vehicleId: 32, jobId: 'job-1', workLocation: 'Lô 7', meterStart: null, meterEnd: null,
      idleHours: null, receivedFuel: null, fuelRate: 9,
    })],
  })));
});

it('retains a failed request across remount and retries the exact batch without duplicates', async () => {
  await openCreate(); await fillRow();
  vi.mocked(dailyReportsApi.saveBatch).mockRejectedValueOnce(new Error('Mất kết nối'));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và tạo tiếp' }));
  await screen.findByRole('alert');
  const request = vi.mocked(dailyReportsApi.saveBatch).mock.calls[0][0];
  cleanup(); render(<DailyReportCreatePage />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Thử lại lượt lưu' })).toBeEnabled());
  expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toHaveValue('Người vận hành');
  expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại lượt lưu' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledTimes(2));
  expect(vi.mocked(dailyReportsApi.saveBatch).mock.calls[1][0]).toEqual(request);
  expect(await screen.findByText(/Đã lưu 1 dòng/)).toBeVisible();
});
it('keeps validation errors editable and does not submit a partially populated second row', async () => {
  await openCreate(); await fillRow();
  fireEvent.change(screen.getByLabelText('Ghi chú dòng 2'), { target: { value: 'Chưa đủ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi toàn bộ báo cáo' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Dòng 2');
  expect(dailyReportsApi.saveBatch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Ghi chú dòng 2'), { target: { value: '' } });
  vi.mocked(dailyReportsApi.saveBatch).mockRejectedValueOnce({ response: { status: 409 }, message: 'Trùng đồng hồ' });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi toàn bộ báo cáo' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toBeEnabled());
  expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toHaveValue('Người vận hành');
});
it('continues only context and the ending meter, leaving all new actuals unknown', () => {
  const next = continueDailyForm(record, date.slice(0,7));
  expect(next).toMatchObject({ assetKey: 'VEHICLE:31', jobId: 'job-1', operatorName: 'Người vận hành', meterStart: '104', meterEnd: '', actualOutput: '', actualHours: '', idleHours: '', receivedFuel: '', notes: '' });
  expect(next.clientRequestId).not.toBe(record.clientRequestId);
});
it('opens the requested month, accepts a cross-year range and resets to the current year', async () => {
  render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?month=2026-12&unit=10');
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ month: '2026-12', managementUnitId: 10 }), expect.anything()));
  expect(vi.mocked(dailyReportsApi.diaryList).mock.calls[0][0]).not.toHaveProperty('date');
  expect(screen.queryByRole('group', { name: 'Chuyển kỳ báo cáo' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Đặt lại bộ lọc' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  fireEvent.change(screen.getByLabelText('Đến ngày', { exact: true }), { target: { value: '2027-01-31' } });
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ fromDate: '2026-12-01', toDate: '2027-01-31' }), expect.anything()));
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại bộ lọc' }));
  const year = date.slice(0, 4);
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({
    fromDate: year + '-01-01', toDate: year + '-12-31', includeUnfinished: '1', managementUnitId: undefined,
  }), expect.anything()));
});
it('omits editing and the retired activity link for confirmed records', async () => {
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [{ ...record, status: 'ACCEPTED' }], total: 1 });
  render(<DailyReportEntryPage />);
  await screen.findByText(/MCA-01/);
  expect(screen.queryByRole('link', { name: 'Chỉnh sửa nhật ký' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Nhật ký hoạt động' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Xem / Xử lý' })).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(dailyReportsApi.history).not.toHaveBeenCalled();
});

it('hides work/plan ID columns in both views and limits row actions to the diary', async () => {
  const pending: DailyEntry = { ...record, status: 'SUBMITTED_ON_TIME', assignmentId: 8, workCode: '2612061008', displayCode: '2612062008',
    planningRecord: { id: 2, displayCode: '2612060002' } };
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [pending], total: 1 });
  render(<DailyReportEntryPage />);
  const table = within(await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' }));
  const row = within(await table.findByRole('row', { name: /Máy cày/ }));
  expect(table.getAllByRole('columnheader').slice(0, 5).map(header => header.textContent))
    .toEqual(['STT', 'Ngày làm việc', 'Tên MMTB', 'Mã MMTB', 'Tên nhân sự vận hành']);
  expect(row.getAllByRole('cell')[0]).toHaveAttribute('data-compact-column', 'rowNumber');
  expect(row.queryByRole('cell', { name: /2612061008/ })).toBeNull();
  expect(table.queryByRole('columnheader', { name: 'ID công việc' })).toBeNull();
  expect(row.queryByRole('link', { name: '2612061008' })).toBeNull();
  expect(table.queryByRole('columnheader', { name: 'ID kế hoạch' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(table.getAllByRole('columnheader').slice(0, 3).map(header => header.textContent))
    .toEqual(['STT', 'Ngày làm việc', 'Tên MMTB']);
  expect(table.queryByRole('columnheader', { name: 'ID kế hoạch' })).not.toBeInTheDocument();
  expect(row.queryByRole('cell', { name: /2612060002/ })).not.toBeInTheDocument();
  expect(row.queryByRole('link', { name: 'Xem công việc' })).not.toBeInTheDocument();
  expect(row.queryByRole('link', { name: 'Xem kế hoạch' })).not.toBeInTheDocument();
  expect(row.queryByRole('button', { name: 'Xem nhật ký 2612062008' })).toBeNull();
  expect(row.getByRole('link', { name: 'Chỉnh sửa nhật ký' })).toBeDefined();
});

it('defaults the date inputs to the selected full month and applies a cross-month range', async () => {
  render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?month=2026-12&unit=10');
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.getByLabelText('Từ ngày')).toHaveValue('2026-12-01');
  expect(screen.getByLabelText('Đến ngày')).toHaveValue('2026-12-31');
  fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-29' } });
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2027-01-04' } });
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({
    fromDate: '2026-12-29', toDate: '2027-01-04', managementUnitId: 10, page: 1,
  }), expect.anything()));
});
it('defaults to ascending monthly STT across pages and supports descending numbers', () => {
  const props = { rows: [record], total: 61, limit: 30, loading: false, onPage: vi.fn(), onLimit: vi.fn(), onOpen: vi.fn() };
  const view = render(<DailyReportListTable {...props} page={1} />);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 1' })).toHaveTextContent('1');
  view.rerender(<MemoryRouter><DailyReportListTable {...props} page={2} /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 31' })).toHaveTextContent('31');
  view.rerender(<MemoryRouter><DailyReportListTable {...props} page={3} /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 61' })).toHaveTextContent('61');
  view.rerender(<MemoryRouter><DailyReportListTable {...props} page={1} sortDirection="desc" /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 61' })).toHaveTextContent('61');
  view.rerender(<MemoryRouter><DailyReportListTable {...props} page={3} sortDirection="desc" /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 1' })).toHaveTextContent('1');
});
it('requests descending monthly results from page one when toggling', async () => {
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [record], total: 61 });
  render(<DailyReportEntryPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }));
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, sortDirection: 'asc' }), expect.any(AbortSignal)));
  fireEvent.click(screen.getByRole('switch', { name: 'Sắp xếp giảm dần' }));
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sortDirection: 'desc' }), expect.any(AbortSignal)));
});
it('hides write controls for a reader and propagates API failures without inventing report rows', async () => {
  vi.mocked(canUseScreen).mockImplementation((_screen, action) => action === 'view');
  vi.mocked(dailyReportsApi.diaryList).mockRejectedValue({ isAxiosError: true, response: { status: 403, data: { message: 'Không có quyền xem đơn vị này' } } });
  render(<DailyReportEntryPage />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Không có quyền xem đơn vị này');
  expect(screen.queryByRole('button', { name: 'Tạo nhật ký' })).toBeNull();
  expect(screen.queryByText('MCA-01')).toBeNull();
});

it.each(['SUPER_ADMIN', 'FARM_MANAGER'])('lets an authorized %s approve work without offering a return', async role => {
  useAppStore.setState({ currentUser: { id: 1, role, username: 'reviewer', fullName: 'Người duyệt' } as any });
  const submitted = { ...record, status: 'SUBMITTED_ON_TIME' as const };
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [submitted], total: 1 });
  render(<DailyReportEntryPage />);
  expect(await screen.findByRole('button', { name: 'Xác nhận và khóa sổ' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Từ chối' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận và khóa sổ' }));
  await waitFor(() => expect(dailyReportsApi.transition).toHaveBeenCalledWith(submitted, 'confirm', ''));
});

it('opens a blank next row only after the current one has its actual inputs and supports wheel/keyboard zoom', async () => {
  await openCreate(); await fillRow();
  fireEvent.change(screen.getByLabelText('Nhiên liệu thực nhận (l) dòng 1'), {target:{value:''}});
  fireEvent.input(screen.getByLabelText('Hạng mục công việc dòng 1'), {target:{value:'Cày đất'}});
  expect(screen.getByRole('row', {name:'Báo cáo dòng 2'})).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByLabelText('ĐVT dòng 2')).toBeNull();
  fireEvent.change(screen.getByLabelText('Nhiên liệu thực nhận (l) dòng 1'), {target:{value:'0'}});
  expect(screen.getByRole('row', {name:'Báo cáo dòng 2'})).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByLabelText('ĐVT dòng 2')).toHaveValue('');
  expect(screen.getByLabelText('Tên đội trưởng quản lý dòng 2')).toHaveValue('');
  expect(screen.getByLabelText('Ngày làm việc dòng 2')).toHaveValue(date);
  expect(screen.getByRole('row', {name:'Báo cáo dòng 3'})).toHaveAttribute('aria-disabled', 'true');
  const table = screen.getByRole('table', {name:'Bảng nhập báo cáo ngày'});
  fireEvent.wheel(table, {ctrlKey:true,deltaY:100});
  expect(screen.getByLabelText('Tỷ lệ thu phóng')).toHaveTextContent('90%');
  fireEvent.keyDown(table, {ctrlKey:true,key:'+'});
  expect(screen.getByLabelText('Tỷ lệ thu phóng')).toHaveTextContent('100%');
  fireEvent.wheel(table, {deltaY:100});
  expect(screen.getByLabelText('Tỷ lệ thu phóng')).toHaveTextContent('100%');
  fireEvent.click(screen.getByRole('button', {name:'Tạo tiếp dòng 1'}));
  expect(screen.getAllByRole('row', {name:/Báo cáo dòng/})).toHaveLength(10);
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 2')).toHaveValue(104);
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km kết thúc dòng 2')).toHaveValue(null);
  expect(screen.getByLabelText('Số giờ thực tế dòng 2')).toHaveValue(null);
  expect(screen.getByLabelText('Khối lượng thực tế dòng 2')).toHaveValue(null);
  fireEvent.change(screen.getByLabelText('Khu vực - Vị trí làm việc dòng 1'), {target:{value:''}});
  expect(screen.getByRole('row', {name:'Báo cáo dòng 2'})).toHaveAttribute('aria-disabled', 'true');
});

it('shows the shared table empty state without record actions', async () => {
  render(<DailyReportEntryPage />);
  expect(await screen.findByText('Không có bản ghi phù hợp')).toBeVisible();
  const table = screen.getByRole('table', { name: 'Danh sách báo cáo ngày' });
  expect(table).toHaveAccessibleDescription('Không có bản ghi phù hợp');
  expect(within(table).queryByRole('button', { name: /Xem nhật ký|Xem \/ Xử lý/ })).toBeNull();
});
it('starts with an empty leader field even for one candidate and saves the employee selected', async () => {
 await openCreate();
 const leader = screen.getByLabelText('Tên đội trưởng quản lý dòng 1');
 expect(leader).toHaveValue('');
 expect(screen.queryByText('Trưởng cơ giới không được lấy')).toBeNull();
 await fillRow();
 fireEvent.change(leader, { target: { value: 'Nhân viên đội trưởng' } });
 fireEvent.click(await screen.findByText('TX-5', { exact: true }));
 expect(leader).toHaveValue('Nhân viên đội trưởng');
 fireEvent.click(screen.getByRole('button', {name:'Lưu và tạo tiếp'}));
 await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalled());
 expect(vi.mocked(dailyReportsApi.saveBatch).mock.calls[0][0].rows[0]).toMatchObject({teamLeaderEmployeeId:5});
 expect(vi.mocked(dailyReportsApi.saveBatch).mock.calls[0][0].rows[0]).not.toHaveProperty('actualHours');
});
it('opens the group menu on the first click in the diary and keeps downtime codes separate', async () => {
  vi.mocked(dailyReportsApi.context).mockResolvedValue({
    ...refs, jobs: [{ ...refs.jobs[0], parentCode: 'SX', parentName: 'Sản xuất' }],
    downtimeJobs: [{ id: 'rest', code: 'KHAC01', name: 'Xe nghỉ' }],
  } as never);
  await openCreate();
  fireEvent.click(screen.getByLabelText('Hạng mục công việc dòng 1'));
  expect(await screen.findByRole('button', { name: 'Mã xe nghỉ' })).toBeVisible();
  expect(screen.queryByRole('option', { name: /Cày đất/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Sản xuất' }));
  fireEvent.click(screen.getByRole('option', { name: /Cày đất/ }));
  expect(screen.getByLabelText('Mã công việc dòng 1')).toHaveValue('CV-01');
  expect(screen.getByLabelText('ĐVT dòng 1')).toHaveValue('ha');
});
it('selects the canonical job by name and automatically shows its original code and unit', async () => {
  await openCreate();
  fireEvent.change(screen.getByLabelText('Hạng mục công việc dòng 1'), {target:{value:'Cày'}});
  fireEvent.click(await screen.findByText('CV-01', {exact:true}));
  expect(screen.getByLabelText('Mã công việc dòng 1')).toHaveValue('CV-01');
  expect(screen.getByLabelText('Hạng mục công việc dòng 1')).toHaveValue('Cày đất');
  expect(screen.getByLabelText('ĐVT dòng 1')).toHaveValue('ha');
});
it('fills the code immediately when the typed full job name matches one catalog item', async () => {
  await openCreate();
  fireEvent.input(screen.getByLabelText('Hạng mục công việc dòng 1'), {target:{value:'Cày đất'}});
  expect(screen.getByLabelText('Mã công việc dòng 1')).toHaveValue('CV-01');
  expect(screen.getByLabelText('ĐVT dòng 1')).toHaveValue('ha');
});

it('clears the selected assignment when the report date changes', async () => {
  const task = { id: 77, version: 2, title: 'Giao cày lô 7', vehicleId: 31, managementUnitId: 10, jobId: 'job-1', workLocation: 'Lô 7', outputUnit: 'ha', snapshotJson: { driverName: 'Người được giao', assetCode: 'MCA-01' }, fuelRates: { HOURS: 0, KM: null } };
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([task] as any);
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ ...refs, assets: refs.assets.map(asset => ({ ...asset, fuelRates: task.fuelRates })) } as any);
  await openCreate();
  fireEvent.focus(screen.getByLabelText('Công việc đã giao dòng 1'));
  fireEvent.keyDown(screen.getByLabelText('Công việc đã giao dòng 1'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Giao cày lô 7', { exact: true }));
  await waitFor(() => expect(screen.getByRole('row', { name: 'Báo cáo dòng 1' })).toHaveTextContent('Người được giao'));
  const previousDay = new Date(+new Date(date) - 86400000).toISOString().slice(0,10);
  fireEvent.change(screen.getByLabelText('Ngày làm việc dòng 1'), { target: { value: previousDay } });
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Tên nhân sự vận hành dòng 1' })).toBeEnabled());
  expect(screen.getByLabelText('Công việc đã giao dòng 1')).toHaveValue('');
});

it('refreshes the diary asset choices when returning to an open tab', async () => {
  await openCreate();
  vi.mocked(dailyReportsApi.context).mockResolvedValue({ ...refs, assets: [] } as any);
  const previousCalls = vi.mocked(dailyReportsApi.context).mock.calls.length;

  fireEvent(window, new Event('focus'));
  await waitFor(() => expect(vi.mocked(dailyReportsApi.context).mock.calls.length).toBeGreaterThan(previousCalls));
  await waitFor(() => expect(screen.getByLabelText('Tên MMTB dòng 1')).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Tên MMTB dòng 1'), { target: { value: 'MCA-01' } });

  expect(screen.queryByText('MCA-01', { exact: true })).toBeNull();
});

it('rejects an assignment if its previously selected asset is no longer in scope', async () => {
  const task = { id: 77, version: 2, title: 'Việc với xe đã bàn giao', vehicleId: 31, managementUnitId: 10,
    snapshotJson: { assetCode: 'MCA-01' }, fuelRates: { HOURS: 0, KM: null } };
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([task] as any);
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ ...refs, assets: [] } as any);
  await openCreate();
  await fillRow();

  const assignment = screen.getByLabelText('Công việc đã giao dòng 1');
  fireEvent.focus(assignment);
  fireEvent.keyDown(assignment, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText(task.title, { exact: true }));

  expect(await screen.findByText(/Xe\/MMTB của công việc không còn khả dụng/)).toBeVisible();
  expect(assignment).toHaveValue('');
});

it('clears the previous asset readings when selecting an assignment for another asset', async () => {
  const task = { id: 78, version: 2, title: 'Giao xe khác', vehicleId: 32, managementUnitId: 10, jobId: 'job-1', workLocation: 'Lô 8', outputUnit: 'ha', snapshotJson: { driverName: 'Người được giao', assetCode: 'MCA-02' }, fuelRates: { HOURS: 6, KM: null } };
  const nextAsset = { ...refs.assets[0], id: 32, code: 'MCA-02', fuelQuotaRate: 6 };
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([task] as any);
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ ...refs, assets: [{ ...nextAsset, fuelRates: task.fuelRates }] } as any);
  await openCreate(); await fillRow();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.focus(screen.getByLabelText('Công việc đã giao dòng 1'));
  fireEvent.keyDown(screen.getByLabelText('Công việc đã giao dòng 1'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Giao xe khác', { exact: true }));
  await waitFor(() => expect(screen.getByRole('row', { name: 'Báo cáo dòng 1' })).toHaveTextContent('Người được giao'));
  expect(confirm).toHaveBeenCalled();
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1')).toHaveValue(null);
  expect(screen.getByLabelText('Nhiên liệu thực nhận (l) dòng 1')).toHaveValue(null);
  expect(screen.getByLabelText('Định mức nhiên liệu l/h hoặc l/km dòng 1')).toHaveValue(6);
});

it('opens the pending diary list for the Workplace day and can clear that date filter', async () => {
  render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?month=2026-11&day=2026-11-27&status=SUBMITTED_ON_TIME');
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-11-27', status: 'SUBMITTED_ON_TIME' }), expect.anything()));
  expect(vi.mocked(dailyReportsApi.diaryList).mock.lastCall?.[0]).not.toHaveProperty('month');
  fireEvent.click(screen.getByRole('button', { name: 'Xem cả tháng' }));
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ month: '2026-11' }), expect.anything()));
});

