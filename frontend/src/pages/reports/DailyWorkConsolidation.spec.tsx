import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { DailyAssignmentPicker } from './DailyAssignmentPicker';
import { DailyReportDayReview } from './DailyReportDayReview';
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
const row = { id: 12, version: 3, managementUnitId: 10, vehicleId: 31, implementId: null, status: 'SUBMITTED_ON_TIME', valuesJson: { equipmentCode: 'XE-07', assignmentTitle: task.title, actualOutput: 0, outputUnit: 'm³' } };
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

it('shows three authorized tabs and uses the legacy assignments URL for the inline work table', async () => {
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [], total: 0 });
  render(<MemoryRouter initialEntries={[`/nhap-bao-cao-ngay?view=assignments&month=${date.slice(0, 7)}`]}><DailyReportEntryPage /></MemoryRouter>);
  const tabs = within(screen.getByRole('tablist', { name: 'Nhật ký ngày' }));
  expect(tabs.getAllByRole('tab')).toHaveLength(3);
  expect(tabs.getByRole('tab', { name: 'Nhập theo việc' })).toHaveAttribute('aria-selected', 'true');
  expect(await within(screen.getByRole('tabpanel', { name: 'Nhập theo việc' })).findByText(task.title)).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.keyDown(tabs.getByRole('tab', { name: 'Nhập theo việc' }), { key: 'ArrowLeft' });
  expect(tabs.getByRole('tab', { name: 'Duyệt theo ngày' })).toHaveAttribute('aria-selected', 'true');
  expect(within(screen.getByRole('tabpanel', { name: 'Duyệt theo ngày' })).getByRole('table')).toBeVisible();
  fireEvent.click(tabs.getByRole('tab', { name: 'Báo cáo ngày' }));
  expect(await screen.findByRole('button', { name: 'Tạo báo cáo ngày' })).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens the assigned-work editor inline and returns to its work table', async () => {
  render(<MemoryRouter initialEntries={[`/nhap-bao-cao-ngay?view=assignments&date=${date}&unit=10`]}><DailyReportEntryPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Nhập theo việc' }));
  const panel = screen.getByRole('tabpanel', { name: 'Nhập theo việc' });
  expect(await within(panel).findByRole('heading', { name: 'Nhập hộ theo công việc' })).toBeVisible();
  expect(await within(panel).findByLabelText('Đồng hồ đầu')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'Quay lại danh sách công việc' }));
  expect(await within(screen.getByRole('tabpanel', { name: 'Nhập theo việc' })).findByText(task.title)).toBeVisible();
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
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay?view=assignments']}><DailyReportEntryPage /></MemoryRouter>);
  await screen.findByRole('heading', { name: 'Nhập báo cáo ngày' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Nhập theo việc' })).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Duyệt theo ngày' })).toBeNull();
});

it('previews work and idle reports, requires a return reason and submits the exact ids and versions', async () => {
  const saved = vi.fn();
  render(<DailyReportDayReview date={date} unit="10" units={units} onSaved={saved} />);
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' }));
  await screen.findByText(/2 dòng chờ duyệt/);
  expect(screen.queryByLabelText('Lý do từ chối ngày')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Trả lại tất cả' }));
  expect(screen.getByRole('button', { name: 'Xác nhận trả lại' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Lý do từ chối ngày'), { target: { value: 'Kiểm tra lại số liệu' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận trả lại' }));
  await waitFor(() => expect(dailyReportsApi.reviewBatch).toHaveBeenCalledWith(10, date, [row], 'reject', 'Kiểm tra lại số liệu', [day]));
  expect(saved).toHaveBeenCalledOnce();
  expect(screen.getByRole('status')).toHaveTextContent('Đã trả lại 2 dòng nhật ký.');
  expect(screen.getByRole('table')).toBeVisible();
});

it('reviews individual rows and opens the reason field only for the selected return', async () => {
  render(<DailyReportDayReview date={date} unit="10" units={units} onSaved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' }));
  await screen.findByText(/2 dòng chờ duyệt/);
  const workActions = within(screen.getByRole('group', { name: 'Tác vụ #12 · XE-07' }));
  expect(screen.queryByLabelText('Lý do từ chối ngày')).toBeNull();
  fireEvent.click(workActions.getByRole('button', { name: 'Trả lại' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Trả lại nhật ký' }));
  expect(dialog.getByLabelText('Lý do từ chối ngày')).toBeVisible();
  expect(dailyReportsApi.reviewBatch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Lý do từ chối ngày'), { target: { value: 'Sửa số giờ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận trả lại' }));
  await waitFor(() => expect(dailyReportsApi.reviewBatch).toHaveBeenNthCalledWith(1, 10, date, [row], 'reject', 'Sửa số giờ', []));
  await screen.findByText(/1 dòng chờ duyệt/);
  expect(screen.queryByLabelText('Lý do từ chối ngày')).toBeNull();
  const idleActions = within(screen.getByRole('group', { name: 'Tác vụ Tình trạng #13 · XE-08' }));
  fireEvent.click(idleActions.getByRole('button', { name: 'Duyệt' }));
  await waitFor(() => expect(dailyReportsApi.reviewBatch).toHaveBeenNthCalledWith(2, 10, date, [], 'confirm', '', [day]));
  await screen.findByText(/0 dòng chờ duyệt/);
});

it('selects an asset before fetching so units with over 200 reports can review a vehicle', async () => {
  render(<DailyReportDayReview date={date} unit="10" units={units} onSaved={vi.fn()} />);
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
  render(<DailyReportDayReview date={date} unit="10" units={units} onSaved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' })); await screen.findByText(/2 dòng chờ duyệt/);
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt tất cả' })); await screen.findByRole('alert'); expect(screen.getByText('0 m³')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Ngày duyệt nhật ký'), { target: { value: '2026-11-01' } });
  expect(screen.queryByRole('button', { name: 'Duyệt tất cả' })).toBeNull();
});

it('preserves the month, unit and status when opening a linked report from the common list', async () => {
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [{ ...row, assignmentId: 7, reportDate: date, valuesJson: { workDate: date, unitName: units[0].name, ...row.valuesJson }, createdBy: { fullName: 'Tài xế' } }], total: 1 } as any);
  render(<MemoryRouter initialEntries={[`/nhap-bao-cao-ngay?month=${date.slice(0, 7)}&unit=10&status=SUBMITTED_ON_TIME`]}><DailyReportEntryPage /><Location /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Xem báo cáo STT 1' }));
  await waitFor(() => expect(Object.fromEntries(new URLSearchParams(screen.getByLabelText('Đường dẫn').textContent!))).toMatchObject({ month: date.slice(0, 7), unit: '10', status: 'SUBMITTED_ON_TIME', reportId: '12', view: 'assignments' }));
});

it('allows permitted individual approval when mixed-day approval is blocked', async () => {
  vi.mocked(canUseScreen).mockImplementation((key, action = 'view') => key !== 'vehicleDayReports' || action === 'view');
  render(<DailyReportDayReview date={date} unit="10" units={units} onSaved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Xem các dòng chờ duyệt' })); await screen.findByText(/2 dòng chờ duyệt/);
  expect(screen.getByRole('button', { name: 'Duyệt tất cả' })).toBeDisabled();
  expect(screen.getAllByRole('button', { name: 'Duyệt' })).toHaveLength(1);
  expect(dailyReportsApi.reviewBatch).not.toHaveBeenCalled();
});
