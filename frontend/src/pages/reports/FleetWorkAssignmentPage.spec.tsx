import { workLocationsApi } from '../../api/workLocationsApi';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { WorkRecordPage } from './OperationalRecordPages';
import { FleetWorkAssignmentPage } from './FleetWorkAssignmentPage';
import { UnplannedDiaryPage } from './UnplannedDiaryPage';
import { fleetWorkApi, FleetWorkEntry } from '../../api/fleetWorkApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';

vi.mock('../../api/workLocationsApi', async original => ({ ...await original<Record<string, unknown>>(), workLocationsApi: { locations: vi.fn() } }));
vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { remind: vi.fn().mockResolvedValue({ sent: 1, driverName: 'Tài xế 1' }) } }));
vi.mock('../../api/fleetWorkApi', () => ({ fleetWorkApi: { detail: vi.fn(), context: vi.fn(), list: vi.fn(), pending: vi.fn(), save: vi.fn(), history: vi.fn(), resources: vi.fn(), continuations: vi.fn(), saveOutsidePlan: vi.fn() } }));
vi.mock('../../store/usePermissions', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));
const refs = { units: [{ id: 10, code: 'DP1', name: 'XN DP1', complexCode: 'KOUN_MOM' }], jobs: [{ id: 'job-1', code: 'UI-1', name: 'Ủi đường', metadataJson: { targetUnit: 'km' } }], assets: [{ id: 31, code: 'UI-01', name: 'Máy ủi', type: 'VEHICLE', allowedJobIds: ['job-1'] }], drivers: [{ id: 5, empCode: 'TX-5', fullName: 'Tài xế 1' }], teamLeaders: [{ id: 5, empCode: 'TX-5', fullName: 'Tài xế 1' }] };
const row: FleetWorkEntry = { canAdjust: true, displayStatus: 'ASSIGNED', id: 1, clientRequestId: '55555555-5555-4555-8555-555555555555', managementUnitId: 10, driverEmployeeId: 5, vehicleId: 31, implementId: null, jobId: 'job-1', title: 'Ủi đường lô 17.5', workLocation: 'Lô 17.5', startAt: '2026-11-11T00:00:00Z', endAt: '2026-11-11T10:00:00Z', plannedQuantity: 0, outputUnit: 'km', notes: null, snapshotJson: { unitName: 'XN DP1', driverName: 'Tài xế 1', driverCode: 'TX-5', assetName: 'Máy ủi', assetCode: 'UI-01', jobName: 'Ủi đường', jobCode: 'UI-1' }, version: 1, createdAt: '2026-11-11T00:00:00Z', updatedAt: '2026-11-11T00:00:00Z', createdBy: { fullName: 'Nguyễn Văn A' }, updatedBy: { fullName: 'Nguyễn Văn A' } };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-11-11T06:00:00Z'));
  vi.clearAllMocks();
  vi.mocked(canUseScreen).mockReturnValue(true);
  vi.mocked(fleetWorkApi.context).mockResolvedValue(refs as never);
  vi.mocked(fleetWorkApi.resources).mockResolvedValue({ ...refs, assignments: [] } as never);
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [row], total: 1, statusCounts: { ASSIGNED: 1, IN_PROGRESS: 0, COMPLETED: 0 } });
  vi.mocked(fleetWorkApi.pending).mockResolvedValue({ items: [], total: 0 });
  vi.mocked(fleetWorkApi.save).mockResolvedValue(row);
  vi.mocked(fleetWorkApi.saveOutsidePlan).mockResolvedValue([row]);
  vi.mocked(workLocationsApi.locations).mockResolvedValue([{ id: 'SITE:1', code: 'VT1', name: 'Lô 1', label: 'Lô 1', farmName: 'Vị trí làm việc' }]);
  vi.mocked(fleetWorkApi.detail).mockResolvedValue({ ...row, diaries: [], acknowledgedAt: null });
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
  <Route path="/giao-cong-viec/:id/dieu-chinh-lich" element={<FleetWorkAssignmentPage key="edit" screen="edit" />} />
  <Route path="/giao-cong-viec/:id/tiep-tuc" element={<FleetWorkAssignmentPage key="continue" screen="continue" />} />
</Routes></MemoryRouter>);
it.each([['dailyReports', 'view'], ['workAssignments', 'export']])('hides the combined report export without %s %s permission', async (deniedScreen, deniedAction) => {
  vi.mocked(canUseScreen).mockImplementation((screen, action = 'view') => screen !== deniedScreen || action !== deniedAction);
  show(); await screen.findByText(row.title);
  expect(screen.queryByRole('button', { name: 'Xuất Excel' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Nhập Excel giao việc' })).toBeVisible();
});
it('keeps navigation in the sidebar and honors create/edit permission', async () => {
  vi.mocked(canUseScreen).mockImplementation((screen, action = 'view') => screen !== 'workAssignments' || action === 'view');
  show();
  await screen.findByText(row.title);
  expect(screen.queryByRole('navigation', { name: 'Công việc và báo cáo ngày' })).toBeNull();
  expect(screen.queryByRole('navigation', { name: 'Phân công và đợt công việc' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Công việc & Nhật ký tài xế' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Công việc phát sinh' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Điều chỉnh phân công' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: /Chưa phân công/ }));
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
  fireEvent.click(screen.getByText('Bộ lọc nâng cao'));
  const filters = within(screen.getByRole('region', { name: 'Tìm kiếm và bộ lọc' }));
  expect(filters.getByLabelText('Đơn vị xem lịch')).toBeVisible();
  expect(filters.queryByText(/^ID (công việc|kế hoạch)$/)).toBeNull();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tên công việc' }), { target: { value: 'Đường' } });
  await waitFor(() => expect(fleetWorkApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ workTitle: 'Đường' }), expect.anything()));
  fireEvent.click(screen.getByRole('button', { name: 'Công việc phát sinh' }));
  await waitFor(() => expect(screen.getByLabelText('Đơn vị thực hiện · dòng 1')).toHaveValue(hasLocalFilter ? '' : 'XN DP1'));
});
it('keeps pending work visible when assigned resources were filtered', async () => {
  show('/giao-cong-viec?driver=An&asset=XE1&leader=Nam&workTitle=Dao&workCode=12&planCode=34');
  await screen.findByText(row.title);
  fireEvent.click(screen.getByText('Bộ lọc nâng cao'));
  fireEvent.click(screen.getByRole('tab', { name: /Chưa phân công/ }));
  const filters = within(screen.getByRole('region', { name: 'Tìm kiếm và bộ lọc' }));
  expect(filters.queryByText(/^(Xe\/MMTB|Tài xế|Đội trưởng quản lý)$/)).toBeNull();
  const query = vi.mocked(fleetWorkApi.pending).mock.calls.at(-1)![0];
  expect(query.workTitle).toBe('Dao');
  for (const key of ['asset','driver','leader','planCode','workCode']) expect(query).not.toHaveProperty(key);
});

it('shows the assignment in the list without a detail action', async () => {
  show('/giao-cong-viec?tab=assigned');
  const title = await screen.findByText(row.title);
  expect(title.closest('tr')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Xem chi tiết' })).not.toBeInTheDocument();
  expect(fleetWorkApi.detail).not.toHaveBeenCalled();
});
it('blocks the linked diary for a late unacknowledged assignment in either column view', async () => {
  show('/giao-cong-viec?tab=late-receipt&fromDate=2026-11-01&toDate=2026-11-30');
  const work = within((await screen.findByText(row.title)).closest('tr')!);
  expect(work.getByText('Trễ nhận việc')).toBeVisible();
  expect(work.queryByRole('link', { name: 'Nhập nhật ký' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(screen.queryByRole('link', { name: 'Nhập nhật ký' })).toBeNull();
});

it('shows the stopped vehicle and blocks phone receipt and diary before start', async () => {
  const stopped = { ...row, scheduleActive: false, snapshotJson: { ...row.snapshotJson, workStop: { at: row.startAt, beforeStart: true, code: 'XE-31' } } };
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [stopped], total: 1 });
  show(); await screen.findByText(row.title);
  expect(screen.getByText(/Đã rút lịch/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Nhận việc hộ' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Nhập nhật ký' })).toBeNull();
});

it.each(['permission', 'closed batch', 'inactive schedule', 'future date'] as const)(
  'hides diary entry for unacknowledged work with %s',
  async restriction => {
    if (restriction === 'permission') {
      vi.mocked(canUseScreen).mockImplementation((screenId, action) => screenId !== 'dailyReports' || action !== 'create');
    }
    const restrictedRow = {
      ...row,
      ...(restriction === 'closed batch' ? { batch: { closedAt: row.endAt } as NonNullable<FleetWorkEntry['batch']> } : {}),
      ...(restriction === 'inactive schedule' ? { scheduleActive: false } : {}),
      ...(restriction === 'future date' ? { startAt: '2026-11-12T00:00:00Z', endAt: '2026-11-12T10:00:00Z' } : {}),
    };
    vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [restrictedRow], total: 1 });
    show();
    await screen.findByText(row.title);
    expect(screen.queryByRole('link', { name: 'Nhập nhật ký' })).toBeNull();
  },
);
it('keeps the same assignment identity and version when adjusting the schedule', async () => {
  show(); await screen.findByText(row.title);
  fireEvent.click(screen.getByRole('button', { name: 'Điều chỉnh phân công' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Vị trí công việc'), { target: { value: 'Lô 18' } });
  fireEvent.change(screen.getByLabelText('Kết thúc công việc'), { target: { value: '2026-11-11T18:00' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
  await waitFor(() => expect(fleetWorkApi.save).toHaveBeenCalledWith(expect.objectContaining({ clientRequestId: row.clientRequestId, expectedVersion: 1, workLocation: 'Lô 18', endAt: new Date('2026-11-11T18:00').toISOString(), plannedQuantity: 0, driverEmployeeId: 5, vehicleId: 31 }), 1));
  expect(screen.queryByRole('button', { name: 'Điều chỉnh lịch' })).toBeNull();
});

it.each(['IN_PROGRESS', 'COMPLETED'] as const)('hides adjustment and keeps the permitted actions for %s work', async displayStatus => {
  const locked = { ...row, displayStatus, canAdjust: false, acknowledgedAt: row.startAt };
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [locked], total: 1 });
  show(); await screen.findByText(row.title);
  expect(screen.queryByRole('button', { name: 'Xem chi tiết' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Điều chỉnh phân công' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Điều chỉnh lịch' })).toBeNull();
  expect(!!screen.queryByRole('link', { name: 'Nhập nhật ký' })).toBe(displayStatus === 'IN_PROGRESS');
});

it.each(['chinh-sua', 'dieu-chinh-lich'])('blocks direct %s URLs after receipt', async path => {
  vi.mocked(fleetWorkApi.detail).mockResolvedValue({ ...row, canAdjust: false, displayStatus: 'IN_PROGRESS', diaries: [], acknowledgedAt: row.startAt });
  show('/giao-cong-viec/1/' + path);
  expect(await screen.findByRole('alert')).toHaveTextContent('Chỉ được xem và xử lý nhật ký');
  expect(screen.queryByRole('button', { name: 'Lưu điều chỉnh' })).toBeNull();
  expect(fleetWorkApi.save).not.toHaveBeenCalled();
});

it('redirects former assignment detail URLs to the list', async () => {
  show('/giao-cong-viec/1');
  expect(await screen.findByText(row.title)).toBeVisible();
  expect(screen.queryByRole('table', { name: 'Thông tin phân công' })).toBeNull();
});

it('colors the entire row yellow then red during the assigned day and records a late receipt', async () => {
  vi.setSystemTime(new Date('2026-11-11T07:30:00+07:00'));
  show();
  const title = await screen.findByText(row.title);
  expect(title.closest('tr')).toHaveClass('work-receipt-waiting');
  expect(screen.getByText('Chờ nhận · trong 3 giờ đầu').closest('td')).toHaveAttribute('data-column', 'status');
  expect(title.closest('tr')?.querySelector('td[data-column="driver"]')).toHaveTextContent(/^Tài xế 1$/);
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(title.closest('tr')).toHaveClass('work-receipt-waiting');
  vi.setSystemTime(new Date('2026-11-11T10:00:00+07:00'));
  fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
  // Remount after advancing the clock to verify the threshold using the page's current time.
  cleanup(); show('/giao-cong-viec?tab=assigned');
  const overdueRow = (await screen.findByText(row.title)).closest('tr')!;
  expect(overdueRow).toHaveClass('work-receipt-overdue');
  expect(within(overdueRow).getByText('Trễ nhận việc').closest('td')).toHaveAttribute('data-column', 'status');
  cleanup();
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [{ ...row, canAdjust: false, acknowledgedAt: '2026-11-11T10:05:00+07:00', displayStatus: 'IN_PROGRESS' }], total: 1 });
  show();
  expect((await screen.findByText(row.title)).closest('tr')).not.toHaveClass('work-receipt-overdue');
  expect(screen.getByText(/Nhận trễ · 10:05/).closest('td')).toHaveAttribute('data-column', 'status');
  expect(screen.queryByRole('button', { name: /giải trình/i })).toBeNull();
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
  vi.mocked(fleetWorkApi.detail).mockResolvedValue({ ...row, batchId: 71, diaries: [], acknowledgedAt: null });
  show(); await screen.findByText(row.title);
  fireEvent.click(screen.getByRole('button', { name: 'Điều chỉnh phân công' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu điều chỉnh' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
  await waitFor(() => expect(fleetWorkApi.save).toHaveBeenCalledWith(expect.objectContaining({ batchId: 71 }), row.id));
});

it('saves and reopens a vehicle together with an Other asset', async () => {
  const both = { ...row, snapshotJson: { ...row.snapshotJson, supplementalAssetKey: 'VEHICLE:41', supplementalAssetCode: 'MP-41', supplementalAssetName: 'Máy phát điện' } };
  vi.mocked(fleetWorkApi.detail).mockResolvedValue({ ...both, diaries: [], acknowledgedAt: null });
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
  expect(statuses.getAllByRole('tab')).toHaveLength(6);
  fireEvent.click(statuses.getByRole('tab', { name: /^Trễ nhận việc/ }));
  await waitFor(() => expect(fleetWorkApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'LATE_RECEIPT', page: 1 }), expect.any(AbortSignal)));
  expect(screen.queryByRole('group', { name: 'Nguồn lực hôm nay' })).not.toBeInTheDocument();
  expect(screen.queryByText(/Công việc trước cần xác nhận tiếp tục/)).toBeNull();
  expect(fleetWorkApi.continuations).not.toHaveBeenCalled();
  fireEvent.click(statuses.getByRole('tab', { name: 'Hoàn thành (0)' }));
  await waitFor(() => expect(fleetWorkApi.list).toHaveBeenLastCalledWith(expect.objectContaining({
    startAt: '2026-11-09T17:00:00.000Z', endAt: '2026-11-10T17:00:00.000Z', status: 'COMPLETED', includeStatusCounts: '1', page: 1,
  }), expect.anything()));
  expect(fleetWorkApi.resources).not.toHaveBeenCalled();
});

it('opens a continuation for explicit confirmation without saving or copying the old journal', async () => {
  vi.mocked(fleetWorkApi.continuations).mockResolvedValue([{ ...row, snapshotJson: { ...row.snapshotJson, teamLeaderEmployeeId: 66, teamLeaderName: '[MẪU] Đội trưởng' }, batchId: 71, acceptedQuantity: 2, remainingQuantity: 3 }]);
  show('/giao-cong-viec/1/tiep-tuc?date=2026-11-12');
  expect(fleetWorkApi.save).not.toHaveBeenCalled();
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

it('shows the assigned work without a reminder to enter a driver diary', async () => {
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [{ ...row, hasSubmittedReport: false }], total: 1 });
  show();
  await screen.findByText(row.title);
  expect(screen.queryByRole('button', { name: 'Đôn đốc tài xế' })).toBeNull();
});

it('hiển thị bảng giao việc như Excel và không có cột ID kế hoạch hoặc ID nhật ký', async () => {
  vi.mocked(fleetWorkApi.pending).mockResolvedValue({ items: [{ id: 9, title: 'Hạng mục chờ', workLocation: 'Lô A', startDate: '2026-11-11', expectedEndDate: null, managementUnit: { name: 'XN DP1' }, plan: { id: 1, displayCode: 'KH-1' }, displayStatus: 'PENDING_ASSIGNMENT' }], total: 1 });
  show();
  await screen.findByText(row.title);
  for (const mode of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(screen.getByRole('tab', { name: mode }));
    expect(screen.getByRole('table').querySelectorAll('tbody tr')).toHaveLength(1);
    for (const heading of ['Ngày làm việc', 'Tên MMTB', 'Mã MMTB', 'Tên nhân sự vận hành', 'Tên đội trưởng quản lý', 'Khu vực - vị trí làm việc', 'Mã công việc', 'Hạng mục công việc', 'Trạng thái', 'Tác vụ']) {
      expect(screen.getByRole('columnheader', { name: heading })).toBeInTheDocument();
    }
    expect(screen.queryByRole('columnheader', { name: /ID (kế hoạch|nhật ký)/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xem chi tiết' })).toBeNull();
  }
  fireEvent.click(screen.getByRole('tab', { name: /Chưa phân công/ }));
  await screen.findByText('Hạng mục chờ');
  expect(screen.getByRole('table').querySelectorAll('tbody tr')).toHaveLength(1);
  expect(screen.queryByRole('columnheader', { name: /ID (kế hoạch|nhật ký)/i })).not.toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Trạng thái' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Giao việc' })).toBeInTheDocument();
});


it.each([
  { role: 'SUPER_ADMIN', groupCode: '', visible: true },
  { role: 'FARM_MANAGER', groupCode: 'A03', visible: true },
  { role: 'FARM_MANAGER', groupCode: 'A04', visible: false },
  { role: 'FARM_MANAGER', groupCode: 'A05', visible: false },
])('cột đơn vị theo phạm vi $role $groupCode', async ({ role, groupCode, visible }) => {
  useAppStore.setState({ currentUser: { id: 1, role, username: 'tester', fullName: 'Tester' } });
  usePermissions.setState({ userId: '1', access: { groupId: groupCode ? 1 : null, groupCode, isActive: true, permissions: {}, screens: [], actions: {} } });
  vi.mocked(fleetWorkApi.pending).mockResolvedValue({ items: [{ id: 9, title: 'Hạng mục chờ', workLocation: 'Lô A', startDate: '2026-11-11', expectedEndDate: null, managementUnit: { name: 'XN DP1' }, plan: { id: 1, displayCode: 'KH-1' }, displayStatus: 'PENDING_ASSIGNMENT' }], total: 1 });
  show(); await screen.findByText(row.title);
  for (const mode of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(screen.getByRole('tab', { name: mode }));
    expect(!!screen.queryByRole('columnheader', { name: 'Đơn vị' })).toBe(visible);
  }
  fireEvent.click(screen.getByRole('tab', { name: /Chưa phân công/ }));
  await screen.findByText('Hạng mục chờ');
  expect(!!screen.queryByRole('columnheader', { name: 'Đơn vị' })).toBe(visible);
});

it('ẩn hậu tố và mã Demo của nhân sự mẫu mà không thay dữ liệu', async () => {
  vi.mocked(fleetWorkApi.list).mockResolvedValue({ items: [{ ...row, snapshotJson: { ...row.snapshotJson, driverName: 'Nguyễn Văn An Demo', driverCode: 'DEMO-PLAN-DP1-DRIVER-1' } }], total: 1 });
  show(); await screen.findByText(row.title);
  expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument();
  expect(screen.queryByText(/DEMO-PLAN-DP1/i)).not.toBeInTheDocument();
  expect(screen.queryByText('Nguyễn Văn An Demo')).not.toBeInTheDocument();
});

it('clears the chosen site on changing the execution unit in an outside-plan assignment', async () => {
  vi.mocked(fleetWorkApi.context).mockResolvedValue({ ...refs, units: [{ id: 10, code: 'DP1', name: 'XN DP1', complexCode: 'KOUN_MOM' },
    { id: 11, code: 'DP2', name: 'XN DP2', complexCode: 'KOUN_MOM' }] } as never);
  show('/giao-cong-viec/ngoai-ke-hoach');
  const unit = await screen.findByLabelText('Đơn vị thực hiện · dòng 1');
  const location = screen.getByLabelText('Vị trí · dòng 1');
  const pick = (input: HTMLElement, value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
  };
  pick(unit, 'XN DP1');
  await waitFor(() => expect(workLocationsApi.locations).toHaveBeenCalledWith(10, expect.any(AbortSignal)));
  await waitFor(() => expect(location).toHaveAttribute('placeholder', 'Chọn khu vực, lô/thửa hoặc nhập vị trí'));
  pick(location, 'Lô 1');
  expect(location).toHaveValue('Lô 1');
  pick(unit, 'XN DP2');
  await waitFor(() => expect(workLocationsApi.locations).toHaveBeenCalledWith(11, expect.any(AbortSignal)));
  expect(unit).toHaveValue('XN DP2');
  expect(location).toHaveValue('');
});

it('opens outside-plan assignments with five rows and hides unused row numbers until scheduling starts', async () => {
  show('/giao-cong-viec/ngoai-ke-hoach');
  const table = await screen.findByRole('table', { name: 'Bảng giao việc ngoài kế hoạch' });
  await waitFor(() => expect(screen.getByLabelText('Đơn vị thực hiện · dòng 1')).toHaveValue('XN DP1'));
  const numbers = () => [...table.querySelectorAll('tbody th[scope="row"]')].map(cell => cell.textContent);
  expect(numbers()).toEqual(['1','','','','']);
  expect(table.querySelectorAll('tbody tr')).toHaveLength(5);
  expect(screen.getByLabelText('Ngày làm việc · dòng 1')).toHaveValue('2026-11-11');
  expect(screen.getByLabelText('Giờ bắt đầu · dòng 1')).toHaveValue('07:00');
  expect(screen.getByLabelText('Ngày làm việc · dòng 2')).toHaveValue('2026-11-11');
  expect(screen.getByLabelText('Giờ bắt đầu · dòng 2')).not.toBeRequired();
  fireEvent.change(screen.getByLabelText('Giờ bắt đầu · dòng 2'), { target: { value: '08:00' } });
  expect(numbers()).toEqual(['1','2','','','']);
  expect(screen.getByLabelText('Giờ bắt đầu · dòng 2')).toBeRequired();
  fireEvent.change(screen.getByLabelText('Giờ bắt đầu · dòng 2'), { target: { value: '' } });
  expect(numbers()).toEqual(['1','','','','']);
  fireEvent.click(screen.getByRole('button', { name: 'Xóa dòng 5' }));
  expect(table.querySelectorAll('tbody tr')).toHaveLength(5);
  expect(fleetWorkApi.saveOutsidePlan).not.toHaveBeenCalled();
});
it('saves just the completed assignment and leaves four empty presentation rows out of the request', async () => {
  show('/giao-cong-viec/ngoai-ke-hoach');
  const table = await screen.findByRole('table', { name: 'Bảng giao việc ngoài kế hoạch' });
  await waitFor(() => expect(screen.getByLabelText('Xe/MMTB · dòng 1')).not.toBeDisabled());
  const select = (label: string, value: string) => {
    const input = screen.getByLabelText(label + ' · dòng 1');
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: 'ArrowDown' }); fireEvent.keyDown(input, { key: 'Enter' });
  };
  select('Hạng mục công việc', 'Ủi đường');
  select('Xe/MMTB', 'UI-01'); select('Tài xế', 'Tài xế 1'); select('Đội trưởng quản lý', 'Tài xế 1');
  await waitFor(() => expect(workLocationsApi.locations).toHaveBeenCalled());
  select('Vị trí', 'Lô 1');
  fireEvent.change(screen.getByLabelText('Khối lượng giao · dòng 1'), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText('Ghi chú công việc · dòng 3'), { target: { value: 'Dòng đang nhập dở' } });
  fireEvent.submit(table.closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('Dòng 3: Điền đủ thông tin');
  expect(fleetWorkApi.saveOutsidePlan).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Ghi chú công việc · dòng 3'), { target: { value: '' } });
  fireEvent.submit(table.closest('form')!);
  await waitFor(() => expect(fleetWorkApi.saveOutsidePlan).toHaveBeenCalledTimes(1));
  expect(vi.mocked(fleetWorkApi.saveOutsidePlan).mock.calls[0][0]).toHaveLength(1);
  expect(vi.mocked(fleetWorkApi.saveOutsidePlan).mock.calls[0][0][0]).toMatchObject({ jobId: 'job-1', vehicleId: 31, driverEmployeeId: 5, plannedQuantity: 10 });
  fireEvent.click(await screen.findByRole('button', { name: 'Nhập bảng mới' }));
  expect(screen.getByRole('table', { name: 'Bảng giao việc ngoài kế hoạch' }).querySelectorAll('tbody tr')).toHaveLength(5);
});

it('counts each saved resource once per day and shows both shifts on the day cards', async () => {
  const assignment = { ...row, primaryAsset: true, schedules: [
    { startAt: row.startAt, endAt: '2026-11-11T05:00:00Z' },
    { startAt: '2026-11-11T06:00:00Z', endAt: row.endAt },
  ] };
  vi.mocked(fleetWorkApi.resources).mockImplementation(async ({ startAt }) => ({
    ...refs, assignments: startAt === '2026-11-10T17:00:00.000Z' ? [assignment] : [],
  }) as never);
  show('/giao-cong-viec/ngoai-ke-hoach');
  fireEvent.click(await screen.findByRole('button', { name: 'Xe đã giao 1' }));
  expect(screen.getByText(/07:00–12:00 · Ủi đường/)).toBeInTheDocument();
  expect(screen.getByText(/13:00–17:00 · Ủi đường/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Xe chưa giao 0' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Tài xế đã giao 1' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Tài xế chưa giao 0' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Ngày mai' }));
  expect(await screen.findByRole('button', { name: 'Xe chưa giao 1' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Tài xế chưa giao 1' }));
  expect(screen.getByText('TX-5 · Tài xế 1')).toBeInTheDocument();
  expect(screen.getByLabelText('Ngày làm việc · dòng 1')).toHaveValue('2026-11-12');
  expect(fleetWorkApi.resources).toHaveBeenCalledWith({
    managementUnitId: 10, startAt: '2026-11-11T17:00:00.000Z', endAt: '2026-11-12T17:00:00.000Z',
  }, expect.any(AbortSignal));
});

it('keeps two rows today, adds two tomorrow, rejects overlaps and saves all four in one request', async () => {
  show('/giao-cong-viec/ngoai-ke-hoach');
  const table = await screen.findByRole('table', { name: 'Bảng giao việc ngoài kế hoạch' });
  const input = (label: string, i: number) => screen.getByLabelText(label + ' · dòng ' + i);
  const type = (label: string, i: number, value: string) => fireEvent.change(input(label, i), { target: { value } });
  const select = (label: string, value: string) => {
    type(label, 1, value);
    fireEvent.keyDown(input(label, 1), { key: 'ArrowDown' });
    fireEvent.keyDown(input(label, 1), { key: 'Enter' });
  };
  const ready = (i: number) => waitFor(() => expect(input('Xe/MMTB', i)).not.toBeDisabled());
  const copy = (i: number) => fireEvent.click(screen.getByRole('button', { name: 'Sao chép dòng ' + i }));
  type('Giờ kết thúc', 1, '12:00');
  await ready(1);
  select('Hạng mục công việc', 'Ủi đường');
  select('Xe/MMTB', 'UI-01');
  select('Tài xế', 'Tài xế 1');
  select('Đội trưởng quản lý', 'Tài xế 1');
  select('Vị trí', 'Lô 1');
  type('Khối lượng giao', 1, '10');
  copy(1);
  type('Giờ bắt đầu', 2, '11:00');
  type('Giờ kết thúc', 2, '17:00');
  await ready(2);
  fireEvent.submit(table.closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('Dòng 1 và dòng 2 trùng giờ');
  expect(fleetWorkApi.saveOutsidePlan).not.toHaveBeenCalled();
  type('Giờ bắt đầu', 2, '12:00');
  await ready(2);
  fireEvent.click(screen.getByRole('button', { name: 'Ngày mai' }));
  expect([1, 2, 3, 4].map(i => (input('Ngày làm việc', i) as HTMLInputElement).value))
    .toEqual(['2026-11-11', '2026-11-11', '2026-11-12', '2026-11-12']);
  copy(2);
  type('Giờ bắt đầu', 3, '07:00');
  type('Giờ kết thúc', 3, '12:00');
  await ready(3);
  copy(3);
  type('Giờ kết thúc', 4, '17:00');
  await ready(4);
  fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));
  fireEvent.submit(table.closest('form')!);
  await waitFor(() => expect(fleetWorkApi.saveOutsidePlan).toHaveBeenCalledTimes(1));
  expect(vi.mocked(fleetWorkApi.saveOutsidePlan).mock.calls[0][0].map(work => work.startAt)).toEqual([
    '2026-11-11T07:00:00+07:00', '2026-11-11T12:00:00+07:00',
    '2026-11-12T07:00:00+07:00', '2026-11-12T12:00:00+07:00',
  ]);
});

it('opens groups before jobs and links the selected job name, code and unit', async () => {
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 180, 40));
  try {
    vi.mocked(fleetWorkApi.context).mockResolvedValue({ ...refs, jobs: [
      { ...refs.jobs[0], parentCode: 'UI', parentName: 'San ủi' },
      { id: 'job-2', code: 'CTMB01', name: 'Đào hạ cote', parentCode: 'CTMB', parentName: 'Cải tạo mặt bằng', metadataJson: { targetUnit: 'm³' } },
    ] } as never);
    show('/giao-cong-viec/ngoai-ke-hoach');
    await waitFor(() => expect(screen.getByLabelText('Xe/MMTB · dòng 1')).not.toBeDisabled());
    const title = screen.getByLabelText('Hạng mục công việc · dòng 1');
    const code = screen.getByLabelText('Mã công việc · dòng 1');
    fireEvent.focus(title);
    expect(screen.queryByRole('option', { name: /Đào hạ cote/ })).not.toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'San ủi' }));
    expect(screen.getByRole('option', { name: /Ủi đường/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cải tạo mặt bằng' }));
    expect(screen.queryByRole('option', { name: /Ủi đường/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /Đào hạ cote/ }));
    expect(title).toHaveValue('Đào hạ cote');
    expect(code).toHaveValue('CTMB01');
    expect(screen.getByLabelText('ĐVT · dòng 1')).toHaveValue('m³');
    fireEvent.change(code, { target: { value: 'UI-1' } });
    for (const key of ['ArrowDown', 'ArrowRight', 'Enter']) fireEvent.keyDown(code, { key });
    expect(title).toHaveValue('Ủi đường');
    expect(code).toHaveValue('UI-1');
  } finally { rect.mockRestore(); }
});

it('marks booked vehicles and drivers unavailable during their shift and selectable afterwards', async () => {
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 180, 40));
  try {
    vi.mocked(fleetWorkApi.resources).mockResolvedValue({
      ...refs, assignments: [{ ...row, primaryAsset: true, schedules: [{ startAt: row.startAt, endAt: '2026-11-11T05:00:00Z' }] }],
    } as never);
    vi.mocked(fleetWorkApi.context).mockImplementation(async query =>
      (query.availableOnly && query.startAt.includes('T07:00') ? { ...refs, assets: [], drivers: [] } : refs) as never);
    show('/giao-cong-viec/ngoai-ke-hoach');
    await screen.findByRole('button', { name: 'Xe đã giao 1' });
    const field = (name: string) => screen.getByLabelText(name + ' · dòng 1');
    for (const start of ['07:00', '12:00']) {
      fireEvent.change(field('Giờ bắt đầu'), { target: { value: start } });
      await waitFor(() => expect(field('Xe/MMTB')).toBeEnabled());
      for (const name of ['Xe/MMTB', 'Tài xế']) {
        fireEvent.focus(field(name));
        const item = await screen.findByRole('option', { name: /Đã giao 07:00–12:00/ });
        if (start === '07:00') expect(item).toHaveAttribute('aria-disabled', 'true');
        else expect(item).not.toHaveAttribute('aria-disabled');
        fireEvent.blur(field(name));
      }
    }
  } finally { rect.mockRestore(); }
});

it('shows matching jobs while typing without hovering, and returns to group selection when cleared', async () => {
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 180, 40));
  try {
    const parent = { parentCode: 'HTD', parentName: 'HẠ TẦNG ĐIỆN' };
    vi.mocked(fleetWorkApi.context).mockResolvedValue({ ...refs, jobs: [
      { id: 'e', code: 'CTMB22', name: 'Ủi hủy trụ chống ngã', parentCode: 'CTMB', parentName: 'Cải tạo mặt bằng' },
      { ...parent, id: 'a', code: 'HTD01', name: 'Đào hố chôn trụ điện' },
      { ...parent, id: 'b', code: 'HTD02', name: 'Kéo dây' },
      { ...parent, id: 'c', code: 'HTD03', name: 'Chôn trụ điện' },
      { id: 'd', code: 'CTMB01', name: 'Đào hạ cote', parentCode: 'CTMB', parentName: 'Cải tạo mặt bằng' },
    ] } as never);
    show('/giao-cong-viec/ngoai-ke-hoach');
    await waitFor(() => expect(screen.getByLabelText('Xe/MMTB · dòng 1')).not.toBeDisabled());
    const title = screen.getByLabelText('Hạng mục công việc · dòng 1');
    const type = (value: string) => fireEvent.change(title, { target: { value } });
    fireEvent.focus(title);
    type('chôn');
    expect(screen.getByRole('button', { name: parent.parentName })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('option').map(item => item.title)).toEqual(['Đào hố chôn trụ điện', 'Chôn trụ điện']);
    expect(screen.getByText('HTD01')).toBeVisible();
    expect(screen.getByText('HTD03')).toBeVisible();
    expect(screen.getAllByText(/^chôn$/i)).toHaveLength(2);
    expect(screen.getByLabelText('Mã công việc · dòng 1')).toHaveValue('');
    type('chon');
    expect(screen.getByRole('button', { name: parent.parentName })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('option').map(item => item.title)).toEqual(['Đào hố chôn trụ điện', 'Chôn trụ điện']);
    expect(screen.getAllByText(/^chôn$/i)).toHaveLength(2);
    type('CHON tru DIEN');
    expect(screen.getAllByText(/^chôn trụ điện$/i)).toHaveLength(2);
    type('ha tang dien');
    expect(screen.getAllByRole('option')).toHaveLength(3);
    type('Đào');
    expect(screen.getByText('HTD01')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cải tạo mặt bằng' }));
    expect(screen.getByText('CTMB01')).toBeVisible();
    type('HTD02');
    expect(screen.getByText('Kéo dây')).toBeVisible();
    type('không khớp');
    expect(screen.getByText('Không tìm thấy công việc phù hợp')).toBeVisible();
    type('');
    expect(screen.getByText('Chọn nhóm công việc bên trái')).toBeVisible();
  } finally { rect.mockRestore(); }
});
