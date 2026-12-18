import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
vi.mock('../../../../backend/src/common/utils/daily-diary-workflow', async original => ({ ...await original<Record<string, unknown>>(), DAILY_DIARY_WORKFLOW: { driverEntry: true, staffDirectCompletion: false } }));
import { MemoryRouter } from 'react-router-dom';
import { WorkDailyReportsPage } from './WorkDailyReportsPage';
import { dailyReportsApi, DailyAssignment, DailyEntry } from '../../api/dailyReportsApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen } from '../../store/usePermissions';
import { chooseSelect, selectedValue } from '../../test/selectText';

vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { assignments: vi.fn(), list: vi.fn(), context: vi.fn(), assignmentInputs: vi.fn(), transition: vi.fn() } }));
vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: { meters: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../store/usePermissions', async original => ({ ...await original<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));
const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const task = { id: 7, clientRequestId: 'task', managementUnitId: 10, driverEmployeeId: 5, vehicleId: 31, implementId: null, jobId: 'job', title: 'Cày đất', workLocation: 'Lô 7', startAt: date + 'T00:00:00Z', endAt: date + 'T10:00:00Z', outputUnit: 'ha', version: 1, fuelRates: { HOURS: 5, KM: null }, snapshotJson: { unitName: 'XN DP1', driverName: 'Tài xế', driverCode: 'TX-5', assetName: 'Máy kéo', assetCode: 'XE-31', jobCode: 'CV', jobName: 'Cày đất' } } as DailyAssignment;
const report = { createdAt: date + 'T00:00:00Z', updatedAt: date + 'T00:00:00Z', id: 1, clientRequestId: 'report', assignmentId: 7, reportDate: date, managementUnitId: 10, vehicleId: 31, implementId: null, jobId: 'job', meterType: 'HOURS', status: 'SUBMITTED_ON_TIME', version: 1, valuesJson: { assignmentVersion: 1, workDate: date, unitName: 'XN DP1', equipmentName: 'Máy kéo', equipmentCode: 'XE-31', operatorName: 'Tài xế', workLocation: 'Lô 7', jobCode: 'CV', jobName: 'Cày đất', meterStart: 10, meterEnd: 12, actualHours: 2, actualOutput: 0, idleHours: 0, fuelRate: 5, receivedFuel: 0, operatingTotal: 2, standardFuel: 10, outputUnit: 'ha' }, createdBy: { fullName: 'Tài xế' }, updatedBy: { fullName: 'Tài xế' } } as DailyEntry;
beforeEach(() => {
  vi.clearAllMocks(); vi.mocked(canUseScreen).mockReturnValue(true);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 300));
  useAppStore.setState({ currentUser: { id: 4, role: 'FARM_MANAGER', fullName: 'Trưởng Cơ giới' } as any });
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([task]);
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [report], total: 1 });
  vi.mocked(dailyReportsApi.context).mockResolvedValue({ units: [], jobs: [], assets: [], operators: [], workLocations: [], teamLeaders: [] });
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ teamLeaders: [], supplementalAssets: [], assets: [{ type: 'VEHICLE', id: 31, code: 'XE-31', name: 'Máy kéo', fuelRates: task.fuelRates }] } as any);
  vi.mocked(dailyReportsApi.transition).mockResolvedValue({ ...report, status: 'ACCEPTED' });
});
afterEach(cleanup);
it.each([['17:00', 2, 8], ['10:00', 0, 3], ['12:00', 1, 4]] as const)('defaults total/idle hours from a 07:00–%s schedule without interval inputs', async (end, idle, actual) => {
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([{ ...task, startAt: date + 'T07:00:00+07:00', endAt: date + 'T' + end + ':00+07:00' }]);
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [], total: 0 });
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ restPeriod: { start: '11:00', end: '13:00', enabled: true }, teamLeaders: [], supplementalAssets: [], assets: [{ type: 'VEHICLE', id: 31, code: 'XE-31', name: 'Máy kéo', fuelRates: task.fuelRates }] } as any);
  render(<MemoryRouter><WorkDailyReportsPage /></MemoryRouter>);
  fireEvent.click(within(await screen.findByRole('article')).getByRole('button', { name: 'Nhập nhật ký' }));
  await waitFor(() => expect(screen.getByLabelText('Số giờ thực tế', { exact: true })).toHaveValue(actual));
  expect(screen.getByLabelText('Giờ không hoạt động')).toHaveValue(idle);
  expect(screen.queryByLabelText('Từ giờ làm việc')).toBeNull();
  fireEvent.change(screen.getByLabelText('Giờ không hoạt động'), { target: { value: String(idle + 1) } });
  expect(screen.getByLabelText('Số giờ thực tế', { exact: true })).toHaveValue(actual - 1);
});
async function openReport() {
  render(<MemoryRouter><WorkDailyReportsPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Xem nhật ký' }));
  return within(screen.getByRole('region', { name: 'Nhật ký công việc' }));
}
it('opens the driver diary as a full table and offers approval from the list', async () => {
  const dialog = await openReport();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(dialog.getByRole('table', { name: 'Nhật ký công việc dạng bảng' })).toBeVisible();
  expect(dialog.queryByLabelText('Đồng hồ đầu')).toBeNull();
  expect(dialog.queryByRole('button', { name: 'Từ chối' })).toBeNull();
  expect(dialog.queryByRole('button', { name: 'Xác nhận và khóa sổ' })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Quay lại danh sách' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận và khóa sổ' }));
  await waitFor(() => expect(dailyReportsApi.transition).toHaveBeenCalledWith(report, 'confirm', ''));
});
it('lets a driver choose an employee leader when the assignment carried a sample leader', async () => {
  useAppStore.setState({ currentUser: { id: 5, role: 'DRIVER', fullName: 'Tài xế' } as any });
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([{ ...task, snapshotJson: { ...task.snapshotJson, teamLeaderEmployeeId: 66, teamLeaderName: '[MẪU] Đội trưởng' } }]);
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [], total: 0 });
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({
    teamLeaders: [{ id: 8, fullName: 'Nhân viên đội trưởng', empCode: 'NV-8' }],
    supplementalAssets: [],
    assets: [{ type: 'VEHICLE', id: 31, code: 'XE-31', name: 'Máy kéo', fuelRates: task.fuelRates }],
  });
  render(<MemoryRouter><WorkDailyReportsPage /></MemoryRouter>);
  const card = await screen.findByRole('article');
  fireEvent.click(within(card).getByRole('button', { name: 'Nhập nhật ký' }));
  const dialog = within(screen.getByRole('dialog'));
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Lưu nháp' })).toBeEnabled());
  const selector = dialog.getByLabelText('Đội trưởng nhật ký công việc');
  expect(selectedValue(selector)).toBe('');
  expect(dialog.queryByDisplayValue('[MẪU] Đội trưởng')).toBeNull();
  chooseSelect(selector, '8');
  expect(selectedValue(selector)).toBe('8');
});
it('keeps the table read-only when the account lacks confirmation rights', async () => {
  vi.mocked(canUseScreen).mockImplementation((_screen, action = 'view') => action === 'view');
  const dialog = await openReport();
  expect(dialog.getByRole('table', { name: 'Nhật ký công việc dạng bảng' })).toBeVisible();
  expect(dialog.queryByRole('button', { name: 'Xác nhận và khóa sổ' })).toBeNull();
  expect(dialog.queryByRole('button', { name: 'Từ chối' })).toBeNull();
});
it('opens a proxy draft as a read-only table and places Edit on the list', async () => {
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [{ ...report, status: 'DRAFT', valuesJson: { ...report.valuesJson, entryMode: 'ON_BEHALF' } }], total: 1 });
  const dialog = await openReport();
  expect(dialog.getByRole('table', { name: 'Nhật ký công việc dạng bảng' })).toBeVisible();
  expect(dialog.queryByRole('link', { name: 'Chỉnh sửa nhật ký' })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Quay lại danh sách' }));
  expect(await screen.findByRole('link', { name: 'Chỉnh sửa nhật ký' })).toHaveAttribute('href', '/nhap-bao-cao-ngay?view=assignments&reportId=1&edit=1');
});
