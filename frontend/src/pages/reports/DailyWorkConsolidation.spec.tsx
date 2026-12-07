import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DailyAssignmentPicker } from './DailyAssignmentPicker';
import { DailyReportDayReview } from './DailyReportDayReview';
import { DiaryRecordPage } from './OperationalRecordPages';
import { DailyReportEntryPage } from './DailyReportEntryPage';
import { dailyReportsApi } from '../../api/dailyReportsApi';
import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { canUseScreen } from '../../store/usePermissions';
import { useAppStore } from '../../store/useAppStore';
import { chooseSelect, openSelect } from '../../test/selectText';

vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { get: vi.fn(() => new Promise(() => {})), context: vi.fn(), assignments: vi.fn(), list: vi.fn(), reviewBatch: vi.fn(), assignmentInputs: vi.fn() } }));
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
  vi.mocked(fleetOperationsApi.dayContext).mockResolvedValue({ reports: [day] } as any);
  vi.mocked(dailyReportsApi.reviewBatch).mockResolvedValue([]);
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ assets: assets.map(asset => ({ ...asset, fuelRates: task.fuelRates })), teamLeaders: [], supplementalAssets: [] } as any);
  useAppStore.setState({ currentUser: { id: 4, role: 'FARM_MANAGER', fullName: 'Trưởng Cơ giới XN' } as any });
});
afterEach(cleanup);
const Location = () => <output aria-label="Đường dẫn">{useLocation().search}</output>;

it('filters the same report table from the status strip and opens authorized tools inline', async () => {
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [], total: 0, statusCounts: { SUBMITTED_ON_TIME: 4 } });
  render(<MemoryRouter initialEntries={[`/nhap-bao-cao-ngay?view=assignments&month=${date.slice(0, 7)}`]}><DailyReportEntryPage /></MemoryRouter>);
  expect(screen.queryByRole('tablist', { name: 'Nhật ký ngày' })).toBeNull();
  expect(await within(screen.getByRole('region', { name: 'Nhập theo việc' })).findByText(task.title)).toBeVisible();
  const reportTable = screen.getByRole('table', { name: 'Danh sách báo cáo ngày' });
  const statuses = within(screen.getByRole('group', { name: 'Thống kê theo trạng thái' }));
  fireEvent.click(await statuses.findByRole('button', { name: 'Chờ xác nhận · 4' }));
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'SUBMITTED_ON_TIME' }), expect.anything()));
  expect(await statuses.findByRole('button', { name: 'Chờ xác nhận · 4' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('region', { name: 'Nhập theo việc' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt theo ngày' }));
  expect(within(screen.getByRole('region', { name: 'Duyệt theo ngày' })).getByRole('table')).toBeVisible();
  fireEvent.click(statuses.getByRole('button', { name: 'Tổng báo cáo · 4' }));
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: undefined }), expect.anything()));
  expect(screen.queryByRole('region', { name: 'Duyệt theo ngày' })).toBeNull();
  expect(screen.getByRole('table', { name: 'Danh sách báo cáo ngày' })).toBe(reportTable);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens the assigned-work editor inline and returns to its work table', async () => {
  render(<MemoryRouter initialEntries={[`/nhap-bao-cao-ngay?view=assignments&date=${date}&unit=10`]}><DailyReportEntryPage /></MemoryRouter>);
  const picker = within(screen.getByRole('region', { name: 'Nhập theo việc' }));
  fireEvent.click(await picker.findByRole('button', { name: 'Nhập theo việc' }));
  const panel = screen.getByRole('region', { name: 'Nhập theo việc' });
  expect(await within(panel).findByRole('heading', { name: 'Nhập hộ theo công việc' })).toBeVisible();
  expect(await within(panel).findByLabelText('Đồng hồ đầu')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'Quay lại danh sách công việc' }));
  expect(await within(screen.getByRole('region', { name: 'Nhập theo việc' })).findByText(task.title)).toBeVisible();
});

it('finds an assignment by vehicle code and preserves month, unit and status when opening its editor', async () => {
  render(<MemoryRouter><DailyAssignmentPicker date={date} unit="10" units={units} search="status=DRAFT" /><Location /></MemoryRouter>);
  await screen.findByText(task.title);
  fireEvent.change(screen.getByPlaceholderText('Tìm kiếm dữ liệu...'), { target: { value: 'XE-07' } });
  fireEvent.click(screen.getByRole('button', { name: 'Nhập theo việc' }));
  const query = new URLSearchParams(screen.getByLabelText('Đường dẫn').textContent!);
  expect(Object.fromEntries(query)).toMatchObject({ assignmentId: '7', date, month: date.slice(0, 7), unit: '10', status: 'DRAFT', view: 'assignments' });
});

it('keeps readers on the monthly diary without entry or bulk-review actions', async () => {
  vi.mocked(canUseScreen).mockImplementation((_key, action = 'view') => action === 'view');
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [], total: 0 });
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
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [linked], total: 1 } as any);
  vi.mocked(dailyReportsApi.get).mockResolvedValueOnce(linked as any);
  const search = '?month=' + date.slice(0, 7) + '&unit=10&status=DRAFT';
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay' + search]}><Routes>
    <Route path="/nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
    <Route path="/nhap-bao-cao-ngay/nhat-ky/:id" element={<DiaryRecordPage />} />
  </Routes><Location /></MemoryRouter>);
  const openDiary = await screen.findByRole('button', { name: 'Xem nhật ký ' + linked.displayCode });
  expect(screen.getByRole('link', { name: 'Chỉnh sửa nhật ký' })).toHaveAttribute('href', '/nhap-bao-cao-ngay' + search + '&view=assignments&reportId=12&edit=1');
  fireEvent.click(openDiary);
  const back = await screen.findByRole('link', { name: 'Về báo cáo ngày' });
  expect(back).toHaveAttribute('href', '/nhap-bao-cao-ngay' + search);
  expect(screen.queryByRole('link', { name: 'Chỉnh sửa nhật ký' })).toBeNull();
  fireEvent.click(back);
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

it('opens an old activity URL as a diary detail with a return link to its report month', async () => {
  const historical = { ...row, reportDate: '2026-10-13', planningRecord: { id: 8, displayCode: '2610130008' } };
  vi.mocked(dailyReportsApi.get).mockResolvedValueOnce(historical as any);
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay/nhat-ky/12?mode=history']}><Routes>
    <Route path="/nhap-bao-cao-ngay/nhat-ky/:id" element={<DiaryRecordPage />} />
  </Routes><Location /></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Nhật ký công việc' })).toBeVisible();
  expect(screen.getByLabelText('Đường dẫn')).toBeEmptyDOMElement();
  expect(screen.queryByRole('link', { name: 'Nhật ký hoạt động' })).not.toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'Về báo cáo ngày' })).toHaveAttribute('href', '/nhap-bao-cao-ngay?month=2026-10');
});
