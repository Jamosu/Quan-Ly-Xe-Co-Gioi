import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
// Exercise the retained review workflow independently of the current staff-only rollout.
vi.mock('../../../../backend/src/common/utils/daily-diary-workflow', async original => ({ ...await original<Record<string, unknown>>(), DAILY_DIARY_WORKFLOW: { driverEntry: true, staffDirectCompletion: false } }));
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DailyReportDayReview } from './DailyReportDayReview';
import { DiaryRecordPage } from './OperationalRecordPages';
import { DailyReportEntryPage } from './DailyReportEntryPage';
import { DailyReportBatchPage } from './DailyReportBatchPage';
import { dailyReportsApi, type ScheduledDiaryInput } from '../../api/dailyReportsApi';
import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { canUseScreen } from '../../store/usePermissions';
import { useAppStore } from '../../store/useAppStore';
import { chooseSelect, openSelect } from '../../test/selectText';

vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { get: vi.fn(() => new Promise(() => {})), context: vi.fn(), assignments: vi.fn(), list: vi.fn(), diaryList: vi.fn(), reviewBatch: vi.fn(), assignmentInputs: vi.fn(), scheduledBatch: vi.fn() } }));
vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: { dayContext: vi.fn(), meters: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../store/usePermissions', async original => ({ ...await original<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));
const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const units = [{ id: 10, code: 'XN1', name: 'Xí nghiệp 1', complexCode: 'KOUN_MOM' }];
const task = { id: 7, managementUnitId: 10, title: 'Ủi đường lô 7', workLocation: 'Lô 7', reportCountForDay: 0, fuelRates: { HOURS: 5, KM: null }, vehicleId: 31, version: 1, snapshotJson: { unitName: 'Xí nghiệp 1', assetCode: 'XE-07', assetName: 'Máy ủi', driverName: 'Tài xế 7' } };
const row = { id: 12, version: 3, reportDate: date, managementUnitId: 10, vehicleId: 31, implementId: null, status: 'SUBMITTED_ON_TIME', valuesJson: { equipmentCode: 'XE-07', assignmentTitle: task.title, actualOutput: 0, outputUnit: 'm³' } };
const day = { id: 13, version: 2, assetKey: 'VEHICLE:32', status: 'SUBMITTED_ON_TIME', reason: 'Xe nghỉ', snapshotJson: { equipmentCode: 'XE-08' } };
const assets = [{ id: 31, type: 'VEHICLE', code: 'XE-07', name: 'Máy ủi' }, { id: 32, type: 'VEHICLE', code: 'XE-08', name: 'Máy đào' }];
beforeEach(() => {
  vi.clearAllMocks(); vi.mocked(canUseScreen).mockReturnValue(true);
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([task] as any);
  vi.mocked(dailyReportsApi.context).mockResolvedValue({ units, jobs: [], assets } as any);
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [row], total: 1 } as any);
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [row], total: 1 } as any);
  vi.mocked(fleetOperationsApi.dayContext).mockResolvedValue({ reports: [day] } as any);
  vi.mocked(dailyReportsApi.reviewBatch).mockResolvedValue([]);
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ assets: assets.map(asset => ({ ...asset, fuelRates: task.fuelRates })), teamLeaders: [], supplementalAssets: [] } as any);
  useAppStore.setState({ currentUser: { id: 4, role: 'FARM_MANAGER', fullName: 'Trưởng Cơ giới XN' } as any });
});
afterEach(cleanup);
const Location = () => <output aria-label="Đường dẫn">{useLocation().search}</output>;

it('filters the same report table from the status strip and opens authorized tools inline', async () => {
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [], total: 0, statusCounts: { SUBMITTED_ON_TIME: 4 } });
  render(<MemoryRouter initialEntries={[`/nhap-bao-cao-ngay?view=assignments&month=${date.slice(0, 7)}`]}><DailyReportEntryPage /></MemoryRouter>);
  expect(screen.queryByRole('tablist', { name: 'Nhật ký ngày' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Nhập theo việc' })).toBeNull();
  const reportTable = screen.getByRole('table', { name: 'Danh sách báo cáo ngày' });
  const statuses = within(screen.getByRole('group', { name: 'Thống kê theo trạng thái' }));
  fireEvent.click(await statuses.findByRole('button', { name: 'Chờ xác nhận · 4' }));
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'SUBMITTED_ON_TIME' }), expect.anything()));
  expect(await statuses.findByRole('button', { name: 'Chờ xác nhận · 4' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('region', { name: 'Nhập theo việc' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt theo ngày' }));
  expect(within(screen.getByRole('region', { name: 'Duyệt theo ngày' })).getByRole('table')).toBeVisible();
  fireEvent.click(await statuses.findByRole('button', { name: 'Tổng báo cáo · 4' }));
  await waitFor(() => expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ status: undefined }), expect.anything()));
  expect(screen.queryByRole('region', { name: 'Duyệt theo ngày' })).toBeNull();
  expect(screen.getByRole('table', { name: 'Danh sách báo cáo ngày' })).toBe(reportTable);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens the batch sheet for all pending jobs in the selected unit and returns to the filtered list', async () => {
  const scheduled: ScheduledDiaryInput = {
    id: task.id, assignmentId: task.id, managementUnitId: 10, reportKind: 'SCHEDULED', status: 'AWAITING_ENTRY',
    reportDate: date, workCode: '261101001',
    valuesJson: { ...row.valuesJson, operatorName: task.snapshotJson.driverName, unitName: units[0].name,
      workLocation: task.workLocation, scheduledStartTime: '07:00', scheduledEndTime: '11:00' },
    input: { assignmentVersion: 1, vehicleId: 31, implementId: null, jobId: 'job-1',
      teamLeaderEmployeeId: 5, teamLeaders: [], meterType: 'HOURS', fuelRates: task.fuelRates },
  };
  const pending = [scheduled, { ...scheduled, id: 8, assignmentId: 8, workCode: '261101002',
    valuesJson: { ...scheduled.valuesJson, assignmentTitle: 'San mặt bằng lô 8' } }];
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: pending, total: 2 });
  vi.mocked(dailyReportsApi.scheduledBatch).mockResolvedValue({ items: pending, total: 2 });
  const month = date.slice(0, 7);
  const search = `?month=${month}&day=${date}&unit=10&status=AWAITING_ENTRY`;
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay' + search]}><Routes>
    <Route path="/nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
    <Route path="/nhap-bao-cao-ngay/nhap-hang-loat" element={<DailyReportBatchPage />} />
  </Routes><Location /></MemoryRouter>);
  await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' });
  fireEvent.click(screen.getByRole('button', { name: 'Nhập nhật ký' }));
  expect(await screen.findByRole('heading', { name: 'Nhập nhật ký hàng loạt' })).toBeVisible();
  const sheet = within(await screen.findByRole('table', { name: 'Bảng nhập nhật ký hàng loạt' }));
  expect(sheet.getAllByRole('row', { name: /^Nhật ký dòng/ })).toHaveLength(2);
  expect(sheet.getByText(task.title)).toBeVisible();
  expect(sheet.getByText('San mặt bằng lô 8')).toBeVisible();
  expect(sheet.getByLabelText('Đồng hồ đầu dòng 1')).toBeVisible();
  expect(dailyReportsApi.scheduledBatch).toHaveBeenCalledWith(expect.objectContaining({
    managementUnitId: 10, fromDate: date, toDate: date,
  }), expect.anything());
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Quay lại danh sách' }));
  expect(await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' })).toBeVisible();
  expect(screen.getByLabelText('Đường dẫn')).toHaveTextContent(search);
});

it('keeps readers on the monthly diary without entry or bulk-review actions', async () => {
  vi.mocked(canUseScreen).mockImplementation((_key, action = 'view') => action === 'view');
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [], total: 0 });
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay?view=assignments&status=SUBMITTED_ON_TIME']}><DailyReportEntryPage /></MemoryRouter>);
  await screen.findByRole('heading', { name: 'Nhập báo cáo ngày' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Nhập theo việc' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Duyệt theo ngày' })).toBeNull();
});

it('previews both report types and returns only vehicle activity with a reason', async () => {
  const saved = vi.fn();
  render(<MemoryRouter><DailyReportDayReview date={date} unit="10" units={units} onSaved={saved} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' }));
  await screen.findByText(/2 dòng chờ duyệt/);
  expect(screen.queryByLabelText('Lý do từ chối ngày')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Trả lại tình trạng xe' }));
  expect(screen.getByRole('button', { name: 'Xác nhận trả lại' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Lý do từ chối ngày'), { target: { value: 'Kiểm tra lại số liệu' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận trả lại' }));
  await waitFor(() => expect(dailyReportsApi.reviewBatch).toHaveBeenCalledWith(10, date, [], 'reject', 'Kiểm tra lại số liệu', [day]));
  expect(saved).toHaveBeenCalledOnce();
  expect(screen.getByRole('status')).toHaveTextContent('Đã trả lại 1 dòng tình trạng xe.');
  expect(screen.getByRole('table')).toBeVisible();
});

it('approves work and returns individual vehicle activity', async () => {
  render(<MemoryRouter><DailyReportDayReview date={date} unit="10" units={units} onSaved={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' }));
  await screen.findByText(/2 dòng chờ duyệt/);
  const workActions = within(screen.getByRole('group', { name: 'Tác vụ #12 · XE-07' }));
  expect(screen.queryByLabelText('Lý do từ chối ngày')).toBeNull();
  expect(workActions.queryByRole('button', { name: 'Trả lại' })).toBeNull();
  fireEvent.click(workActions.getByRole('button', { name: 'Duyệt' }));
  await waitFor(() => expect(dailyReportsApi.reviewBatch).toHaveBeenNthCalledWith(1, 10, date, [row], 'confirm', '', []));
  await screen.findByText(/1 dòng chờ duyệt/);
  const idleActions = within(screen.getByRole('group', { name: 'Tác vụ Tình trạng #13 · XE-08' }));
  fireEvent.click(idleActions.getByRole('button', { name: 'Trả lại' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Trả lại tình trạng xe' }));
  expect(dialog.getByLabelText('Lý do từ chối ngày')).toBeVisible();
  fireEvent.change(dialog.getByLabelText('Lý do từ chối ngày'), { target: { value: 'Sửa số giờ' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Xác nhận trả lại' }));
  await waitFor(() => expect(dailyReportsApi.reviewBatch).toHaveBeenNthCalledWith(2, 10, date, [], 'reject', 'Sửa số giờ', [day]));
  await screen.findByText(/0 dòng chờ duyệt/);
});

it('selects an asset before fetching so units with over 200 reports can review a vehicle', async () => {
  render(<MemoryRouter><DailyReportDayReview date={date} unit="10" units={units} onSaved={vi.fn()} /></MemoryRouter>);
  openSelect(screen.getByRole('combobox', { name: 'Xe duyệt trong ngày' }));
  await screen.findByRole('option', { name: 'XE-07' });
  chooseSelect(screen.getByRole('combobox', { name: 'Xe duyệt trong ngày' }), 'VEHICLE:31');
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' }));
  await screen.findByText(/1 dòng chờ duyệt/);
  expect(dailyReportsApi.list).toHaveBeenCalledWith(expect.objectContaining({ assetKey: 'VEHICLE:31', managementUnitId: 10, date, status: 'SUBMITTED_ON_TIME' }));
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt tất cả' }));
  await waitFor(() => expect(dailyReportsApi.reviewBatch).toHaveBeenCalledWith(10, date, [row], 'confirm', '', []));
});

it('retains the preview on a failed review and invalidates it when the date changes', async () => {
  vi.mocked(dailyReportsApi.reviewBatch).mockRejectedValue(new Error('Không thể lưu'));
  render(<MemoryRouter><DailyReportDayReview date={date} unit="10" units={units} onSaved={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' })); await screen.findByText(/2 dòng chờ duyệt/);
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt tất cả' })); await screen.findByRole('alert'); expect(screen.getByText('0 m³')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Ngày duyệt nhật ký'), { target: { value: '2026-11-01' } });
  expect(screen.queryByRole('button', { name: 'Duyệt tất cả' })).toBeNull();
});

it('preserves the month, unit and status when opening a linked report from the common list', async () => {
  const linked = { ...row, status: 'DRAFT', assignmentId: 7, reportDate: date, workCode: '261101001', displayCode: '261101001',
    planningRecord: { id: 1, displayCode: '261101001' },
    valuesJson: { workDate: date, unitName: units[0].name, ...row.valuesJson, entryMode: 'ON_BEHALF' }, createdBy: { fullName: 'Tài xế' } };
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [linked], total: 1 } as any);
  vi.mocked(dailyReportsApi.get).mockResolvedValueOnce(linked as any);
  const search = '?month=' + date.slice(0, 7) + '&unit=10&status=DRAFT';
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay' + search]}><Routes>
    <Route path="/nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
    <Route path="/nhap-bao-cao-ngay/nhat-ky/:id" element={<DiaryRecordPage />} />
  </Routes><Location /></MemoryRouter>);
  const edit = await screen.findByRole('link', { name: 'Chỉnh sửa nhật ký' });
  expect(screen.queryByRole('button', { name: 'Xem nhật ký ' + linked.displayCode })).toBeNull();
  expect(edit).toHaveAttribute('href', '/nhap-bao-cao-ngay' + search + '&view=assignments&reportId=12&edit=1');
  fireEvent.click(edit);
  const dialog = await screen.findByRole('dialog', { name: 'Sửa nhật ký công việc' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Quay lại danh sách' }));
  expect(screen.getByLabelText('Đường dẫn')).toHaveTextContent(search);
});

it('allows permitted individual approval when mixed-day approval is blocked', async () => {
  vi.mocked(canUseScreen).mockImplementation((key, action = 'view') => key !== 'vehicleDayReports' || action === 'view');
  render(<MemoryRouter><DailyReportDayReview date={date} unit="10" units={units} onSaved={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' })); await screen.findByText(/2 dòng chờ duyệt/);
  expect(screen.getByRole('button', { name: 'Duyệt tất cả' })).toBeDisabled();
  expect(screen.getAllByRole('button', { name: 'Duyệt' })).toHaveLength(1);
  expect(dailyReportsApi.reviewBatch).not.toHaveBeenCalled();
});

it('redirects old activity URLs to the report list', async () => {
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay/nhat-ky/12?mode=history']}><Routes>
    <Route path="/nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
    <Route path="/nhap-bao-cao-ngay/nhat-ky/:id" element={<DiaryRecordPage />} />
  </Routes><Location /></MemoryRouter>);
  expect(await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' })).toBeVisible();
  expect(screen.getByLabelText('Đường dẫn')).toBeEmptyDOMElement();
  expect(screen.queryByRole('dialog')).toBeNull();
});
