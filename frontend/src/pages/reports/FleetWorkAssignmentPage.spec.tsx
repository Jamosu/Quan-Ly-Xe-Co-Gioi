import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { dailyReportsApi } from '../../api/dailyReportsApi';
import { WorkRecordPage } from './OperationalRecordPages';
import { FleetWorkAssignmentPage } from './FleetWorkAssignmentPage';
import { UnplannedDiaryPage } from './UnplannedDiaryPage';
import { fleetWorkApi, FleetWorkEntry } from '../../api/fleetWorkApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';

vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { remind: vi.fn().mockResolvedValue({ sent: 1, driverName: 'Tài xế 1' }) } }));
vi.mock('../../api/fleetWorkApi', () => ({ fleetWorkApi: { detail: vi.fn(), context: vi.fn(), list: vi.fn(), pending: vi.fn(), save: vi.fn(), history: vi.fn(), resources: vi.fn(), continuations: vi.fn() } }));
vi.mock('../../store/usePermissions', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));
const refs = { units: [{ id: 10, code: 'DP1', name: 'XN DP1', complexCode: 'KOUN_MOM' }], jobs: [{ id: 'job-1', code: 'UI-1', name: 'Ủi đường', metadataJson: { targetUnit: 'km' } }], assets: [{ id: 31, code: 'UI-01', name: 'Máy ủi', type: 'VEHICLE', allowedJobIds: ['job-1'] }], drivers: [{ id: 5, empCode: 'TX-5', fullName: 'Tài xế 1' }], teamLeaders: [{ id: 5, empCode: 'TX-5', fullName: 'Tài xế 1' }] };
const row: FleetWorkEntry = { id: 1, clientRequestId: '55555555-5555-4555-8555-555555555555', managementUnitId: 10, driverEmployeeId: 5, vehicleId: 31, implementId: null, jobId: 'job-1', title: 'Ủi đường lô 17.5', workLocation: 'Lô 17.5', startAt: '2026-11-11T00:00:00Z', endAt: '2026-11-11T10:00:00Z', plannedQuantity: 0, outputUnit: 'km', notes: null, snapshotJson: { unitName: 'XN DP1', driverName: 'Tài xế 1', driverCode: 'TX-5', assetName: 'Máy ủi', assetCode: 'UI-01', jobName: 'Ủi đường', jobCode: 'UI-1' }, version: 1, createdAt: '2026-11-11T00:00:00Z', updatedAt: '2026-11-11T00:00:00Z', createdBy: { fullName: 'Nguyễn Văn A' }, updatedBy: { fullName: 'Nguyễn Văn A' } };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-11-11T06:00:00Z'));
  vi.clearAllMocks();
  vi.mocked(canUseScreen).mockReturnValue(true);
  vi.mocked(fleetWorkApi.context).mockResolvedValue(refs as never);
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [row], total: 1, statusCounts: { ASSIGNED: 1, COMPLETED: 0 } });
  vi.mocked(fleetWorkApi.pending).mockResolvedValue({ items: [], total: 0 });
  vi.mocked(fleetWorkApi.save).mockResolvedValue(row);
  vi.mocked(fleetWorkApi.detail).mockResolvedValue({ ...row, diaries: [] });
  vi.mocked(fleetWorkApi.history).mockResolvedValue([]);
  vi.mocked(fleetWorkApi.continuations).mockResolvedValue([]);
  useAppStore.setState({ selectedManagementUnit: 'ALL', currentUser: { id: '1', role: 'FARM_MANAGER', fullName: 'Nguyễn Văn A' } as never });
  usePermissions.setState({ access: null, userId: '' });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const show = (url = '/giao-cong-viec') => render(<MemoryRouter initialEntries={[url]}><Routes>
  <Route path="/giao-cong-viec" element={<FleetWorkAssignmentPage key="list" />} />
  <Route path="/giao-cong-viec/ngoai-ke-hoach" element={<UnplannedDiaryPage assignOnly />} />
  <Route path="/giao-cong-viec/:id" element={<WorkRecordPage />} />
  <Route path="/giao-cong-viec/:id/chinh-sua" element={<FleetWorkAssignmentPage key="edit" screen="edit" />} />
  <Route path="/giao-cong-viec/:id/tiep-tuc" element={<FleetWorkAssignmentPage key="continue" screen="continue" />} />
</Routes></MemoryRouter>);
it('keeps navigation in the sidebar and honors create/edit permission', async () => {
  vi.mocked(canUseScreen).mockImplementation((screen, action = 'view') => screen !== 'workAssignments' || action === 'view');
  show();
  await screen.findByText(row.title);
  expect(screen.queryByRole('navigation', { name: 'Công việc và báo cáo ngày' })).toBeNull();
  expect(screen.queryByRole('navigation', { name: 'Phân công và đợt công việc' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Công việc & Nhật ký tài xế' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Giao việc ngoài kế hoạch' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Điều chỉnh phân công' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: /Chờ phân công/ }));
  expect(screen.queryByRole('button', { name: 'Giao theo đợt' })).not.toBeInTheDocument();
});
it.each([
  { role: 'SUPER_ADMIN', groupCode: '', hasLocalFilter: false },
  { role: 'FARM_MANAGER', groupCode: 'A03', hasLocalFilter: false },
  { role: 'FARM_MANAGER', groupCode: 'A04', hasLocalFilter: true },
])('uses the header unit scope for $role $groupCode when applicable', async ({ role, groupCode, hasLocalFilter }) => {
  useAppStore.setState({ selectedManagementUnit: '10', currentUser: { id: 1, role, username: 'tester', fullName: 'Người dùng' } });
  usePermissions.setState({ userId: '1', access: { groupId: 1, groupCode, isActive: true, permissions: {}, screens: [], actions: {} } });
  const secondUnit = { id: 11, code: 'DP2', name: 'XN DP2', complexCode: 'KOUN_MOM' };
  vi.mocked(fleetWorkApi.context).mockResolvedValue({ ...refs, units: [...refs.units, secondUnit] } as never);

  show();
  await screen.findByText(row.title);
  expect(fleetWorkApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ managementUnitId: undefined }), expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.getByLabelText('Nội dung hoặc vị trí')).toBeVisible();
  if (hasLocalFilter) expect(screen.getByLabelText('Đơn vị xem lịch')).toBeVisible();
  else expect(screen.queryByLabelText('Đơn vị xem lịch')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Giao việc ngoài kế hoạch' }));
  await waitFor(() => expect(screen.getByLabelText('Đơn vị thực hiện · dòng 1')).toHaveValue(hasLocalFilter ? '' : 'XN DP1'));
});
it('loads detail/history and retains zero rather than showing a missing plan', async () => {
  show(); await screen.findByText(row.title);
  fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
  const detail = within(await screen.findByRole('table', { name: 'Thông tin phân công' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(detail.getByRole('cell', { name: '0' })).toBeInTheDocument();
  expect(detail.getByRole('cell', { name: 'km' })).toBeInTheDocument();
  expect(detail.queryByRole('button', { name: /Lưu/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'Nhật ký hoạt động' }));
  await screen.findByText('Chưa ghi nhận hoạt động.');
  expect(fleetWorkApi.history).toHaveBeenCalledWith(1, expect.anything());
});
it('keeps the same assignment identity and version when adjusting the schedule', async () => {
  show(); await screen.findByText(row.title);
  fireEvent.click(screen.getByRole('button', { name: 'Điều chỉnh phân công' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Vị trí công việc'), { target: { value: 'Lô 18' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
  await waitFor(() => expect(fleetWorkApi.save).toHaveBeenCalledWith(expect.objectContaining({ clientRequestId: row.clientRequestId, expectedVersion: 1, workLocation: 'Lô 18', plannedQuantity: 0, driverEmployeeId: 5, vehicleId: 31 }), 1));
});
it('keeps the form and request identity after a save error', async () => {
  vi.mocked(fleetWorkApi.save).mockRejectedValueOnce(new Error('Mất kết nối'));
  show(); await screen.findByText(row.title);
  fireEvent.click(screen.getByRole('button', { name: 'Điều chỉnh phân công' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('heading', { name: 'Điều chỉnh phân công' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
  await waitFor(() => expect(fleetWorkApi.save).toHaveBeenCalledTimes(2));
  expect(vi.mocked(fleetWorkApi.save).mock.calls[0][0]).toEqual(vi.mocked(fleetWorkApi.save).mock.calls[1][0]);
});
it('preserves the batch when editing a work assignment', async () => {
  vi.mocked(fleetWorkApi.detail).mockResolvedValue({ ...row, batchId: 71, diaries: [] });
  show(); await screen.findByText(row.title);
  fireEvent.click(screen.getByRole('button', { name: 'Điều chỉnh phân công' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
  await waitFor(() => expect(fleetWorkApi.save).toHaveBeenCalledWith(expect.objectContaining({ batchId: 71 }), row.id));
});

it('saves and reopens a vehicle together with an Other asset', async () => {
  const both = { ...row, snapshotJson: { ...row.snapshotJson, supplementalAssetKey: 'VEHICLE:41', supplementalAssetCode: 'MP-41', supplementalAssetName: 'Máy phát điện' } };
  vi.mocked(fleetWorkApi.detail).mockResolvedValue({ ...both, diaries: [] });
  vi.mocked(fleetWorkApi.context).mockResolvedValue({ ...refs, assets: refs.assets.map(asset => ({ ...asset, type: 'VEHICLE', assetGroup: 'MAY_CONG_TRINH' })), otherAssets: [{ id: 41, type: 'VEHICLE', code: 'MP-41', name: 'Máy phát điện', assetGroup: 'THIET_BI_PHU_TRO', allowedJobIds: [] }] } as never);
  show(); await screen.findByText(row.title);
  fireEvent.click(screen.getByRole('button', { name: 'Điều chỉnh phân công' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeEnabled());
  expect(screen.getByLabelText('Khác xe giao công việc')).toHaveValue('Máy phát điện · MP-41');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
  await waitFor(() => expect(fleetWorkApi.save).toHaveBeenCalledWith(expect.objectContaining({ vehicleId: 31, implementId: null, supplementalAssetKey: 'VEHICLE:41', expectedVersion: 1 }), row.id));
});

it('shows only assignment tabs, including when opened from an old resources link', async () => {
  show('/giao-cong-viec?date=2026-11-10&tab=assignedAssets');
  const statuses = within(screen.getByRole('tablist', { name: 'Tình hình giao việc' }));
  expect(await statuses.findByRole('tab', { name: 'Phân công trong kỳ (1)' })).toHaveAttribute('aria-selected', 'true');
  expect(statuses.getAllByRole('tab')).toHaveLength(4);
  expect(screen.queryByRole('group', { name: 'Nguồn lực hôm nay' })).not.toBeInTheDocument();
  fireEvent.click(statuses.getByRole('tab', { name: 'Hoàn thành (0)' }));
  await waitFor(() => expect(fleetWorkApi.list).toHaveBeenLastCalledWith(expect.objectContaining({
    startAt: '2026-11-09T17:00:00.000Z', endAt: '2026-11-10T17:00:00.000Z', status: 'COMPLETED', includeStatusCounts: '1', page: 1,
  }), expect.anything()));
  expect(fleetWorkApi.resources).not.toHaveBeenCalled();
});

it('opens a continuation for explicit confirmation without saving or copying the old journal', async () => {
  vi.mocked(fleetWorkApi.continuations).mockResolvedValue([{ ...row, snapshotJson: { ...row.snapshotJson, teamLeaderEmployeeId: 66, teamLeaderName: '[MẪU] Đội trưởng' }, batchId: 71, acceptedQuantity: 2, remainingQuantity: 3 }]);
  show(); fireEvent.click(await screen.findByText('Công việc trước cần xác nhận tiếp tục (1)')); await screen.findByRole('button', { name: 'Tiếp tục' });
  expect(fleetWorkApi.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
  const leader = await screen.findByRole('combobox', { name: 'Đội trưởng quản lý' });
  expect(leader).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Xác nhận giao tiếp' })).toBeDisabled();
  fireEvent.change(leader, { target: { value: 'TX-5' } });
  fireEvent.keyDown(leader, { key: 'Enter' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Xác nhận giao tiếp' })).toBeEnabled());
  expect(screen.getByLabelText('Khối lượng kế hoạch')).toHaveValue(3);
  expect(fleetWorkApi.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận giao tiếp' }));
  await waitFor(() => expect(fleetWorkApi.save).toHaveBeenCalledWith(expect.objectContaining({ continuationOfId: 1, continuationVersion: 1, batchId: 71, vehicleId: 31, driverEmployeeId: 5, teamLeaderEmployeeId: 5, plannedQuantity: 3 }), undefined));
  const payload = vi.mocked(fleetWorkApi.save).mock.calls[0][0];
  expect(payload.clientRequestId).not.toBe(row.clientRequestId);
  expect(payload).not.toHaveProperty('valuesJson');
});

it('rejects a new multi-day assignment before sending it', async () => {
  show(); await screen.findByText(row.title);
  fireEvent.click(screen.getByRole('button', { name: 'Điều chỉnh phân công' }));
  fireEvent.change(await screen.findByLabelText('Kết thúc công việc'), { target: { value: '2026-11-12T17:00' } });
  expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeDisabled();
  expect(screen.getByText(/Chỉ giao lịch trong một ngày/)).toBeVisible();
  expect(fleetWorkApi.save).not.toHaveBeenCalled();
});

it('reminds a driver from the assigned row and hides the action for submitted reports or missing rights', async () => {
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [{ ...row, hasSubmittedReport: false }], total: 1 });
  const view = show();
  fireEvent.click(await screen.findByRole('button', { name: 'Đôn đốc tài xế' }));
  await waitFor(() => expect(dailyReportsApi.remind).toHaveBeenCalledWith(1, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), expect.any(String)));
  expect(await screen.findByText('Đã gửi thông báo đôn đốc đến Tài xế 1.')).toBeVisible();
  view.unmount();
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [{ ...row, hasSubmittedReport: true }], total: 1 });
  const submitted = show(); await screen.findByText(row.title);
  expect(screen.queryByRole('button', { name: 'Đôn đốc tài xế' })).toBeNull(); submitted.unmount();
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [{ ...row, hasSubmittedReport: false }], total: 1 });
  vi.mocked(canUseScreen).mockImplementation((key) => key !== 'workReminders');
  show(); await screen.findByText(row.title);
  expect(screen.queryByRole('button', { name: 'Đôn đốc tài xế' })).toBeNull();
});
