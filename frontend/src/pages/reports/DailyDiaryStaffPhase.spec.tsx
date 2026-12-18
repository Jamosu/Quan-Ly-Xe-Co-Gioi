import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DailyReportEntryPage } from './DailyReportEntryPage';
import { WorkDailyReportsPage } from './WorkDailyReportsPage';
import { DailyReportCreatePage } from './DailyReportCreatePage';
import { dailyReportsApi, type DailyEntry } from '../../api/dailyReportsApi';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions, canUseScreen } from '../../store/usePermissions';
import { DAILY_DIARY_WORKFLOW } from '../../utils/dailyReportForm';

vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { diaryList: vi.fn(), context: vi.fn(), get: vi.fn(), save: vi.fn(), transition: vi.fn(), assignments: vi.fn(), list: vi.fn(), duplicates: vi.fn(), history: vi.fn() } }));
vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: { meters: vi.fn().mockResolvedValue([]), dayContext: vi.fn().mockResolvedValue({ units: [], assets: [], reports: [], windows: [] }), windows: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../store/usePermissions', async original => ({ ...await original<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));
const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const row = { id: 1, clientRequestId: '55555555-5555-4555-8555-555555555555', reportDate: date, managementUnitId: 10, vehicleId: 31, implementId: null, jobId: 'job-1', meterType: 'HOURS', status: 'SUBMITTED_ON_TIME', version: 1,
  valuesJson: { workDate: date, equipmentName: 'Máy cày', equipmentCode: 'MCA-1', jobName: 'Cày đất', jobCode: 'CV-1', operatorName: 'Người vận hành', teamLeaderEmployeeId: 5, workLocation: 'Lô 7', outputUnit: 'Ha', meterStart: 100, meterEnd: 104, operatingTotal: 4, actualHours: 4, actualOutput: 0, idleHours: 0, fuelRate: 0, receivedFuel: 0 },
  createdBy: { fullName: 'Đơn vị' }, updatedBy: { fullName: 'Đơn vị' }, createdAt: date, updatedAt: date } as DailyEntry;
beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear();
  vi.mocked(canUseScreen).mockReturnValue(true);
  useAppStore.setState({ currentUser: { id: '1', role: 'SUPER_ADMIN', fullName: 'Admin' } as never });
  usePermissions.setState({ access: null, userId: '' });
  vi.mocked(dailyReportsApi.context).mockResolvedValue({ units: [{ id: 10, name: 'DP1', code: 'DP1', complexCode: 'KOUN_MOM' }], jobs: [{ id: 'job-1', code: 'CV-1', name: 'Cày đất' }], assets: [{ id: 31, type: 'VEHICLE', name: 'Máy cày', code: 'MCA-1' }], teamLeaders: [{ id: 5, empCode: 'TX-5', fullName: 'Đội trưởng' }] } as never);
  vi.mocked(dailyReportsApi.diaryList).mockResolvedValue({ items: [row], total: 1, statusCounts: { AWAITING_ENTRY: 1, ACCEPTED: 0 } });
  vi.mocked(dailyReportsApi.get).mockResolvedValue(row);
  vi.mocked(dailyReportsApi.save).mockResolvedValue({ ...row, status: 'ACCEPTED', version: 2 });
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([]);
  vi.mocked(dailyReportsApi.duplicates).mockResolvedValue([]);
});
afterEach(cleanup);
const show = (url = '/nhap-bao-cao-ngay') => render(<MemoryRouter initialEntries={[url]}><DailyReportEntryPage /></MemoryRouter>);

it('defaults to staff direct completion and exposes only waiting/completed states, without a review action', async () => {
  expect(DAILY_DIARY_WORKFLOW).toEqual({ driverEntry: false, staffDirectCompletion: true });
  show('/nhap-bao-cao-ngay?status=SUBMITTED_ON_TIME');
  await screen.findByText('1 dòng báo cáo · Trang 1/1');
  const table = screen.getByRole('table', { name: 'Danh sách báo cáo ngày' });
  expect(within(table).getByText('Chờ nhập nhật ký')).toBeVisible();
  expect(screen.queryByText('Chờ xác nhận')).toBeNull();
  expect(screen.queryByRole('button', { name: /Duyệt|Xác nhận và khóa sổ/ })).toBeNull();
  expect(screen.queryByText('Hoàn thành và khóa sổ')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Chỉnh sửa nhật ký' })).toBeNull();
  expect(within(table).queryByRole('columnheader', { name: 'Tác vụ' })).toBeNull();
  expect(screen.getByRole('button', { name: /^Nhập nhật ký$/ })).toBeEnabled();
  expect(dailyReportsApi.diaryList).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'AWAITING_ENTRY' }), expect.anything());
});

it('lets staff edit an existing pending report and save completion through one save call without confirmation', async () => {
  show('/nhap-bao-cao-ngay?editId=1');
  const complete = await screen.findByRole('button', { name: 'Lưu hoàn thành' });
  await waitFor(() => expect(complete).toBeEnabled());
  fireEvent.click(complete);
  await waitFor(() => expect(dailyReportsApi.save).toHaveBeenCalledWith(expect.objectContaining({ submit: true, expectedVersion: 1, actualOutput: 0, receivedFuel: 0 }), 1));
  expect(dailyReportsApi.transition).not.toHaveBeenCalled();
});

it('keeps the future driver UI code unavailable in this phase', () => {
  useAppStore.setState({ currentUser: { id: '5', role: 'DRIVER' } as never });
  render(<MemoryRouter><WorkDailyReportsPage /></MemoryRouter>);
  expect(screen.getByRole('status')).toHaveTextContent('Nhật ký hiện do đơn vị nhập');
  expect(screen.queryByRole('button', { name: /Gửi xác nhận|Lưu hoàn thành/ })).toBeNull();
  expect(dailyReportsApi.assignments).not.toHaveBeenCalled();
});

it('labels the create-page completion action directly and retains drafts', async () => {
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay/tao-moi?unit=10']}><DailyReportCreatePage /></MemoryRouter>);
  expect(await screen.findByRole('button', { name: 'Lưu hoàn thành toàn bộ' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Lưu nháp toàn bộ' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Gửi toàn bộ báo cáo' })).toBeNull();
});

it('shows A05 the draft actions without the completion action', async () => {
  useAppStore.setState({ currentUser: { id: '5', role: 'FARM_MANAGER', permissionGroupId: 5 } as never });
  usePermissions.setState({ userId: '5', access: { groupId: 5, groupCode: 'A05', isActive: true, permissions: { dailyReports: ['view', 'create', 'edit'] }, screens: [], actions: {} } });
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay/tao-moi?unit=10']}><DailyReportCreatePage /></MemoryRouter>);
  expect(await screen.findByRole('button', { name: 'Lưu nháp toàn bộ' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Lưu hoàn thành toàn bộ' })).toBeNull();
});
