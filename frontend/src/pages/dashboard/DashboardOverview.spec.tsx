import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DashboardPage } from './DashboardPage';
import { FleetDashboardSummary } from './FleetDashboardSummary';
import { FleetAssetRow } from '../../utils/fleetAssets';
import { Column } from '../../components/data-display/DataTable';
import { useAppStore } from '../../store/useAppStore';

vi.mock('./DashboardFleetTrend', () => ({ DashboardFleetTrend: () => <section aria-label="Phát sinh đội xe theo thời gian" /> }));
vi.mock('./GpsOverviewMetric', () => ({ GpsOverviewMetric: () => <span>GPS tổng quan</span> }));
vi.mock('./BrdOperationalSummary', () => ({ BrdOperationalSummary: ({ managementUnitId }: { managementUnitId?: number }) => <h2>Vận hành hôm nay: {managementUnitId || 'Tất cả'}</h2> }));
vi.mock('./TodayAssignmentGaps', () => ({ TodayAssignmentGaps: () => <p>Chưa giao việc hôm nay</p> }));
vi.mock('./DailyOperationsSummary', () => ({ DailyOperationsSummary: ({ managementUnitId }: { managementUnitId?: number }) => <p>Công việc hôm nay: {managementUnitId || 'Tất cả'}</p> }));
const access = vi.hoisted(() => ({ inventory: true, groupCode: 'A01' }));
vi.mock('../../store/usePermissions', () => ({ usePermissions: (select: (state: { access: { groupCode: string } }) => unknown) => select({ access: { groupCode: access.groupCode } }), canUseScreen: () => access.inventory, canUsePath: () => true }));
const row = (id: number, extra: Partial<FleetAssetRow> = {}): FleetAssetRow => ({ id: `VEHICLE:${id}`, assetId: id, assetType: 'VEHICLE', code: `XE-${id}`, name: `Xe ${id}`, plate: '', group: 'MAY_CONG_TRINH', typeCode: '', typeName: '', complex: 'KOUN_MOM', assignedUnit: 'XN A', location: '', manager: '', phone: '', status: 'Đang chờ vận hành', operatingState: 'READY', state: 'ready', hasGps: false, unassigned: false, vehicle: { managementUnitId: 1 } as FleetAssetRow['vehicle'], ...extra });
const rows = [row(1), row(2, { state: 'repair', operatingState: 'REPAIR', status: 'Hư hỏng', inspectionExpiryDate: '2000-01-01' }), row(3, { assignedUnit: '', unassigned: true, vehicle: undefined }), row(4, { liquidated: true })];
const columns: Column<FleetAssetRow>[] = [{ key: 'code', title: 'Mã xe' }, { key: 'assignedUnit', title: 'Đơn vị' }, { key: 'status', title: 'Tình trạng' }, { key: 'actions', title: 'Tác vụ', render: asset => <a href={`/doi-xe/ho-so-xe?assetId=${asset.assetId}`}>Xem hồ sơ</a> }];
const open = (error = '') => render(<MemoryRouter><FleetDashboardSummary rows={rows} loading={false} error={error} columns={columns} /></MemoryRouter>);
it('makes current fleet data primary, excludes retired assets and keeps daily operations separate', () => {
 open();
 expect(screen.queryByLabelText('Đơn vị Dashboard')).toBeNull();
 expect(screen.queryByRole('link', { name: 'Quản lý đội xe' })).toBeNull();
 const metrics = within(screen.getByLabelText('Tổng quan đội xe'));
 expect(metrics.getByRole('button', { name: 'Tổng xe & MMTB: 3' })).toBeInTheDocument();
 expect(metrics.getByRole('button', { name: 'Đã phân bổ: 2' })).toBeInTheDocument();
 expect(metrics.getByRole('button', { name: 'Chưa phân bổ: 1' })).toBeInTheDocument();
 expect(metrics.getByRole('button', { name: 'Đang làm việc: 0' })).toBeInTheDocument();
 expect(metrics.getByRole('button', { name: 'Đang chờ vận hành: 2' })).toBeInTheDocument();
 expect(screen.queryByText('Công việc hôm nay: Tất cả')).toBeNull();
 expect(screen.getByRole('region', { name: 'Phát sinh đội xe theo thời gian' })).toBeVisible();
 expect(screen.queryByRole('table')).not.toBeInTheDocument();
 expect(screen.queryByText('0%')).not.toBeInTheDocument();
});
it('opens the exact assigned or unassigned roster and preserves profile actions', () => {
 open(); fireEvent.click(screen.getByRole('button', { name: 'Đã phân bổ: 2' }));
 expect(screen.getByText('XE-1')).toBeInTheDocument(); expect(screen.getByText('XE-2')).toBeInTheDocument(); expect(screen.queryByText('XE-3')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', { name: 'Đóng danh sách xe' }));
 fireEvent.click(screen.getByRole('button', { name: 'Chưa phân bổ: 1' }));
 expect(screen.getByText('XE-3')).toBeInTheDocument(); expect(screen.queryByText('XE-1')).not.toBeInTheDocument(); expect(screen.getByRole('link', { name: 'Xem hồ sơ' })).toHaveAttribute('href', '/doi-xe/ho-so-xe?assetId=3');
});
it('filters inspection alerts by stored date and displays deadlines', () => {
 open(); fireEvent.click(screen.getByRole('button', { name: 'Kiểm định quá hạn: 1 xe' }));
 expect(screen.getByText('XE-2')).toBeInTheDocument(); expect(screen.queryByText('XE-1')).not.toBeInTheDocument();
 expect(screen.getByRole('columnheader', { name: /Hạn kiểm định/ })).toBeVisible();
 fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
 expect(screen.getByRole('link', { name: 'Xem hồ sơ' })).toBeVisible();
});
it('keeps units with the same name separate using their real IDs', () => {
 render(<MemoryRouter><FleetDashboardSummary rows={[row(1), row(2, { complex: 'SNOUL', vehicle: { managementUnitId: 2 } as FleetAssetRow['vehicle'] })]} loading={false} error="" columns={columns} /></MemoryRouter>);
 expect(screen.getByText('2 đơn vị')).toBeInTheDocument();
});
it('does not turn errors into successful zero counts', () => {
 open('Không tải được hồ sơ'); expect(screen.getByRole('alert')).toHaveTextContent('Không tải được hồ sơ');
 expect(screen.getByRole('button', { name: 'Tổng xe & MMTB: chưa tải được' })).toBeDisabled();
});
it('closes the previous roster and unit filter when KLH changes', () => {
 open(); fireEvent.click(screen.getByRole('button', { name: 'Tổng xe & MMTB: 3' })); expect(screen.getByRole('table')).toBeInTheDocument();
 act(() => useAppStore.setState({ selectedKLH: 'SNOUL' })); expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

it('keeps the Dashboard focused on fleet when a user lacks inventory rights', () => {
 access.inventory = false;
 render(<MemoryRouter><DashboardPage /></MemoryRouter>);
 expect(screen.getByText('Tài khoản chưa được cấp quyền xem hồ sơ đội xe.')).toBeInTheDocument();
 expect(screen.queryByText('Công việc hôm nay: Tất cả')).toBeNull();
 expect(screen.queryByLabelText('Tổng quan đội xe')).not.toBeInTheDocument();
 expect(screen.queryByRole('group', { name: 'Nội dung Dashboard' })).toBeNull();
 access.inventory = true;
});

it('renders the fleet dashboard by default without the operations view switcher even when view=van-hanh is passed', () => {
 render(<MemoryRouter initialEntries={['/dashboard?view=van-hanh']}><DashboardPage /></MemoryRouter>);
 expect(screen.queryByRole('group', { name: 'Nội dung Dashboard' })).toBeNull();
 expect(screen.queryByRole('button', { name: 'Vận hành' })).toBeNull();
 expect(screen.getByLabelText('Tổng quan đội xe')).toBeInTheDocument();
});
it('splits operating states in the detail cards and displays exact five-group counts per unit', () => {
 render(<MemoryRouter><FleetDashboardSummary rows={[row(10, { operatingState: 'ACTIVE' }), row(11, { group: 'MAY_NONG_NGHIEP' })]} loading={false} error="" columns={columns} /></MemoryRouter>);
 fireEvent.click(screen.getByRole('button', { name: 'Đang làm việc: 1' }));
 const detail = within(screen.getByLabelText('Danh sách xe Dashboard'));
 expect(detail.getByRole('button', { name: 'Đang làm việc 1' })).toBeVisible();
 fireEvent.click(detail.getByRole('button', { name: 'Đang chờ vận hành 1' }));
 expect(detail.getByText('XE-11')).toBeVisible();
 expect(detail.queryByText('XE-10')).toBeNull();
 expect(detail.queryByRole('button', { name: /Đang làm việc \/ Đang chờ/ })).toBeNull();
 const bar = screen.getByLabelText('Cơ cấu 5 nhóm của XN A');
 expect(bar.querySelectorAll('span')).toHaveLength(2);
 expect([...bar.querySelectorAll('span')].map(segment => segment.style.width)).toEqual(['50%', '50%']);
 const counts = bar.parentElement!.querySelector('.fleet-home-allocation-counts')!;
 expect(counts.children).toHaveLength(5);
 expect([...counts.querySelectorAll('strong')].map(node => Number(node.textContent))).toEqual([1,1,0,0,0]);
});
it('shows all five asset groups as bars and filters the roster by the chosen group', () => {
 render(<MemoryRouter><FleetDashboardSummary rows={[row(20), row(21, { group: 'MAY_NONG_NGHIEP' })]} loading={false} error="" columns={columns} /></MemoryRouter>);
 const cards = within(screen.getByLabelText('Cơ cấu đội xe'));
 expect(cards.getAllByRole('button')).toHaveLength(5);
 expect(cards.getByRole('button', { name: 'Máy công trình: 1' })).toHaveTextContent('50%');
 fireEvent.click(cards.getByRole('button', { name: 'Máy nông nghiệp: 1' }));
 const detail = within(screen.getByLabelText('Danh sách xe Dashboard'));
 expect(detail.getByText('XE-21')).toBeVisible();
 expect(detail.queryByText('XE-20')).toBeNull();
 expect(cards.getByRole('button', { name: 'Máy nông nghiệp: 1' })).toHaveAttribute('aria-pressed', 'true');
});

it('hides allocation by unit for an enterprise account while retaining the five group bars', () => {
 access.groupCode = 'A04';
 open();
 expect(screen.queryByRole('heading', { name: 'Phân bổ theo đơn vị' })).toBeNull();
 expect(within(screen.getByLabelText('Cơ cấu đội xe')).getAllByRole('button')).toHaveLength(5);
 access.groupCode = 'A01';
});

it('does not mount operational reports on the fleet dashboard and keeps inspections deduplicated', () => {
 open();
 expect(screen.queryByRole('heading', { name: 'Tình trạng hiện tại' })).toBeNull();
 expect(screen.queryByRole('heading', { name: 'Vận hành hôm nay: Tất cả' })).toBeNull();
 expect(screen.queryByText('Chưa giao việc hôm nay')).toBeNull();
 expect(screen.getAllByRole('button', { name: 'Kiểm định quá hạn: 1 xe' })).toHaveLength(1);
 expect(within(screen.getByLabelText('Xe cần xử lý')).queryByText(/Kiểm định/)).toBeNull();
});

it('keeps the waiting card and roster scoped to the three motorized vehicle groups', () => {
 const assets = [
   row(31),
   row(32, { group: 'MAY_NONG_NGHIEP' }),
   row(33, { group: 'XE_VAN_TAI_CONG_VU' }),
   row(34, { group: 'THIET_BI_PHU_TRO' }),
   row(35, { group: 'TAI_SAN_KHAC' }),
   row(36, { assetType: 'IMPLEMENT' }),
   row(37, { group: '' }),
   row(38, { liquidated: true }),
 ];
 render(<MemoryRouter><FleetDashboardSummary rows={assets} loading={false} error="" columns={columns} /></MemoryRouter>);
 fireEvent.click(screen.getByRole('button', { name: 'Đang chờ vận hành: 3' }));
 const roster = within(screen.getByLabelText('Danh sách xe Dashboard'));
 for (const id of [31, 32, 33]) expect(roster.getByText(`XE-${id}`)).toBeVisible();
 for (const id of [34, 35, 36, 37, 38]) expect(roster.queryByText(`XE-${id}`)).toBeNull();
 expect(roster.getByRole('button', { name: 'Đang chờ vận hành 3' })).toBeVisible();
});

it.each([
 ['Hư hỏng', 'repair', 'REPAIR'], ['Bảo dưỡng', 'maintenance', 'MAINTENANCE'],
 ['Đang sửa chữa / Bảo dưỡng', 'workshop', 'WORKSHOP'], ['Tạm dừng', 'paused', 'PAUSED'],
] as const)('updates the five groups for %s and retains the status when selecting a group', (label, state, operatingState) => {
 render(<MemoryRouter><FleetDashboardSummary rows={[row(40, { state, operatingState }), row(41, { state, operatingState, group: 'MAY_NONG_NGHIEP' }), row(42)]} loading={false} error="" columns={columns} /></MemoryRouter>);
 fireEvent.click(within(screen.getByLabelText('Xe cần xử lý')).getByRole('button', { name: `${label} 2` }));
 const cards = within(screen.getByLabelText('Cơ cấu đội xe'));
 expect(cards.getByText(`5 nhóm · ${label} · 2 hồ sơ`)).toBeVisible();
 expect(cards.getByRole('button', { name: 'Máy công trình: 1' })).toHaveTextContent('50%');
 fireEvent.click(cards.getByRole('button', { name: 'Máy công trình: 1' }));
 const roster = within(screen.getByLabelText('Danh sách xe Dashboard'));
 expect(roster.getByText('XE-40')).toBeVisible();
 expect(roster.queryByText('XE-41')).toBeNull();
 expect(roster.queryByText('XE-42')).toBeNull();
 fireEvent.click(cards.getByRole('button', { name: 'Tất cả tình trạng' }));
 expect(cards.getByRole('button', { name: 'Máy công trình: 2' })).toBeVisible();
});

it('places inspections immediately after priorities', () => {
 open();
 expect(screen.getByLabelText('Xe cần xử lý').nextElementSibling?.querySelector('h2')?.textContent).toBe('Hạn đăng kiểm / Kiểm định');
});

it('reconciles chart totals even when a vehicle has a work assignment and a repair record', () => {
 const assets = [
   row(1, { operatingState: 'ACTIVE', state: 'repair' }),
   row(2, { assetType: 'IMPLEMENT', group: '', operatingState: 'READY' }),
   row(3, { liquidated: true }),
 ];
 render(<MemoryRouter><FleetDashboardSummary rows={assets} loading={false} error="" columns={columns} /></MemoryRouter>);

 const status = within(screen.getByRole('region', { name: 'Tình trạng đội xe' }));
 expect(status.getByText('2')).toBeVisible();
 expect(status.getAllByText('1 (50%)')).toHaveLength(2);
 expect(within(screen.getByRole('region', { name: 'Cơ cấu đội xe' })).getByText('Chưa phân nhóm')).toBeVisible();
 const allocation = within(screen.getByRole('group', { name: 'Phân bổ xe và MMTB' }));
 expect(allocation.getByRole('button', { name: 'Đã phân bổ: 2' })).toHaveTextContent('100%');
 expect(allocation.getByRole('button', { name: 'Chưa phân bổ: 0' })).toHaveTextContent('0%');
});

