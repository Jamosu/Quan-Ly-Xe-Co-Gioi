import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { chooseSelect } from '../../test/selectText';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { fleetOperationsApi, OperationalReport } from '../../api/fleetOperationsApi';
import { useAppStore } from '../../store/useAppStore';
import { OperationalDashboard } from '../dashboard/OperationalDashboard';
import { operationalWorkbook } from '../../utils/operationalReportExcel';
import { DiaryCompliancePage } from './DiaryCompliancePage';
import { canUseScreen } from '../../store/usePermissions';
import { OperationalInsightsPage } from './OperationalInsightsPage';

vi.mock('../../api/fleetOperationsApi', async original => ({ ...await original<typeof import('../../api/fleetOperationsApi')>(), fleetOperationsApi: { report: vi.fn(), exportReport: vi.fn(), contacts: vi.fn(), assignContact: vi.fn(), remindCompliance: vi.fn(), revokeContact: vi.fn() } }));
vi.mock('../../store/usePermissions', () => ({ canUseScreen: vi.fn(() => true), canUsePath: () => true, usePermissions: () => null }));
vi.mock('./TripViolationReportPage', () => ({ TripViolationReportPage: () => <p>Hành trình GPS được chọn</p> }));
const totals = { expectedDays: 2, dueDays: 2, dueOnTime: 1, dueUnverified: 0, unverified: 0, onTime: 1, late: 0, missing: 1, pending: 0, withinDeadline: 0, onTimeRate: 50 };
const report: OperationalReport = { productivityByAsset: [], contactCompliance: [], unassignedDays: 2, from: '2026-11-10', to: '2026-11-10', units: [{ id: 1, name: 'XN thử', complexCode: 'KOUN_MOM' }], states: { WORKING: 1, UNREPORTED: 1 }, compliance: totals, unitSummary: [{ id: 1, name: 'XN thử', complexCode: 'KOUN_MOM', total: 2, working: 1, states: { WORKING: 1, UNREPORTED: 1 }, compliance: totals }], daily: [], registry: [], officialCount: 2, pendingCount: 0, hours: 7, standardFuel: 70, receivedFuel: 80, usage: [{ id: 1, assetKey: 'VEHICLE:1', code: 'XE-THU', name: 'Xe thử', activity: 'WORKING', allocatedDays: 1, workingDays: 1, hours: 7, utilization: 100, standardFuel: 70, receivedFuel: 80, fuelDifference: 10, holds: [], reportUnitId: 1 }], productivity: [], demand: [], decisions: [], batches: [], exceptions: [], inspections: [], loans: [], integrations: { GNVC: 'Chưa kết nối', COMPANY_CAR: 'Chưa kết nối' }, sanctions: 'Chưa ban hành', note: 'Dữ liệu đã duyệt' };
beforeEach(() => { vi.mocked(fleetOperationsApi.assignContact).mockReset(); vi.mocked(canUseScreen).mockImplementation(() => true); vi.mocked(fleetOperationsApi.contacts).mockReset().mockResolvedValue({ contacts: [], users: [] }); useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL', currentUser: null }); vi.mocked(fleetOperationsApi.report).mockReset().mockResolvedValue(report); vi.mocked(fleetOperationsApi.exportReport).mockReset().mockResolvedValue(report); });
it('sends KLH/region filters and reloads on the shared refresh event', async () => {
  render(<MemoryRouter><OperationalDashboard /></MemoryRouter>);
  await screen.findByText('2 nhật ký đã duyệt');
  act(() => useAppStore.setState({ selectedKLH: 'KOUN_MOM', selectedRegion: 'DP' }));
  await waitFor(() => expect(fleetOperationsApi.report).toHaveBeenLastCalledWith(expect.objectContaining({ complexCode: 'KOUN_MOM', regionCode: 'DP' }), expect.any(AbortSignal)));
  vi.mocked(fleetOperationsApi.report).mockResolvedValue({ ...report, hours: 19 });
  fireEvent(window, new Event('thaco_refresh_current_page'));
  await screen.findByText(/19 giờ làm việc/);
});
it('requests export using the same report code, period and unit as the displayed data', async () => {
  let failExport!: (error: Error) => void;
  vi.mocked(fleetOperationsApi.exportReport).mockReturnValueOnce(new Promise((_, reject) => { failExport = reject; }));
  render(<MemoryRouter initialEntries={['/bao-cao/hieu-qua-van-hanh?report=nhien-lieu&date=2026-11-10&unit=1']}><OperationalInsightsPage /></MemoryRouter>);
  await screen.findByText('Đối chiếu nhiên liệu theo xe');
  fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));
  const running = screen.getByRole('button', { name: 'Đang xuất Excel…' });
  expect(running).toBeDisabled();
  expect(screen.getByText(/Bước 1\/3 · Đang lấy dữ liệu/)).toBeVisible();
  expect(screen.getByRole('timer', { name: 'Thời gian đã chờ' })).toHaveTextContent('00:00');
  fireEvent.click(running);
  await waitFor(() => expect(fleetOperationsApi.exportReport).toHaveBeenCalledWith(
    expect.objectContaining({ reportCode: 'BC04', from: '2026-11-10', to: '2026-11-10', managementUnitId: 1 }), expect.any(AbortSignal),
  ));
  expect(fleetOperationsApi.exportReport).toHaveBeenCalledOnce();
  failExport(new Error('Quyền xuất đã thay đổi'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Quyền xuất đã thay đổi');
  expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeEnabled();
});
it('clears previous data when loading fails after scope changes', async () => {
  render(<MemoryRouter><OperationalDashboard /></MemoryRouter>);
  await screen.findByText('2 nhật ký đã duyệt');
  vi.mocked(fleetOperationsApi.report).mockRejectedValue(new Error('Không tải được'));
  act(() => useAppStore.setState({ selectedKLH: 'SNOUL' }));
  await screen.findByRole('alert');
  expect(screen.queryByText('2 nhật ký đã duyệt')).not.toBeInTheDocument();
});
it('exports genuine XLSX report sheets with the same filtered numbers and explicit unavailable sources', () => {
  const wb = XLSX.read(XLSX.write(operationalWorkbook(report), { type: 'array', bookType: 'xlsx' }));
  for (const code of ['BC01', 'BC02', 'BC03', 'BC04', 'BC05', 'BC06', 'BC07', 'BC08', 'BC09']) expect(wb.SheetNames.some(name => name.startsWith(code))).toBe(true);
  expect(XLSX.utils.sheet_to_json(wb.Sheets['BC02 Su dung'])[0]).toMatchObject({ 'Mã xe': 'XE-THU', 'Giờ': 7 });
  expect(XLSX.utils.sheet_to_json(wb.Sheets['BC07 Tuan thu'])[0]).toMatchObject({ 'Đã hết hạn D+3': 2, 'Tỷ lệ đúng hạn (%)': 50 });
  expect(JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets['Pham vi va dinh nghia']))).toContain('Chưa kết nối');
});
it('keeps the approved usage table and drill-through action, and allows period presets', async () => {
  render(<MemoryRouter><OperationalInsightsPage /></MemoryRouter>);
  await screen.findByText('XE-THU');
  expect(screen.getByRole('link', { name: 'Xem ngày' })).toHaveAttribute('href', expect.stringContaining('assetKey=VEHICLE%3A1'));
  const filters = screen.getByRole('button', { name: 'Bộ lọc' });
  expect(filters).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('combobox', { name: 'Kỳ báo cáo' })).not.toBeInTheDocument();
  fireEvent.click(filters);
  expect(filters).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('combobox', { name: 'Kỳ báo cáo' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));
  await waitFor(() => { const query = vi.mocked(fleetOperationsApi.report).mock.calls.at(-1)![0]; expect(query.from).toBe(query.to); });
  const [query] = vi.mocked(fleetOperationsApi.report).mock.calls.at(-1)!;
  const calls = vi.mocked(fleetOperationsApi.report).mock.calls.length;
  fireEvent.click(filters);
  expect(screen.getByText(query.from.split('-').reverse().join('/'))).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Hôm nay' })).not.toBeInTheDocument();
  expect(fleetOperationsApi.report).toHaveBeenCalledTimes(calls);
});

it('shows ten named small cards and one report at a time without redundant navigation links', async () => {
  render(<MemoryRouter><OperationalInsightsPage /></MemoryRouter>);
  await screen.findByText('XE-THU');
  const cards = within(screen.getByLabelText('Chọn loại báo cáo'));
  expect(cards.getAllByRole('button')).toHaveLength(10);
  expect(cards.getByRole('button', { name: 'Sử dụng xe' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('link', { name: 'Báo cáo tổng hợp' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Báo cáo ngày tổng hợp' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Nhật ký ngày' })).not.toBeInTheDocument();
  const headings = [
    ['Hiện trạng đội xe', 'Danh sách xe/MMTB'], ['Sử dụng xe', 'Thời gian và tần suất sử dụng'],
    ['Năng suất', 'Năng suất theo loại xe, công việc và ĐVT'], ['Nhiên liệu', 'Đối chiếu nhiên liệu theo xe'],
    ['Tiến độ công việc', 'Lũy kế theo đợt công việc'], ['Ngoại lệ & kiểm tra', 'Ngoại lệ và khắc phục'],
    ['Tuân thủ nhập liệu', 'Tuân thủ D+3 theo đơn vị cơ giới'], ['Phân bổ & mượn xe', 'Nhu cầu và đáp ứng'],
    ['Báo cáo tháng', 'Tổng hợp theo xe'], ['GPS & hành trình', 'Hành trình GPS được chọn'],
  ];
  for (const [name, heading] of headings) {
    fireEvent.click(cards.getByRole('button', { name }));
    expect(screen.getByRole('heading', { name })).toBeVisible();
    expect(await screen.findByText(heading, { exact: true })).toBeVisible();
    expect(screen.getByLabelText('Báo cáo đang chọn')).not.toHaveTextContent(/BC\d{2}/);
    expect(cards.getAllByRole('button').filter(button => button.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  }
  expect(screen.queryByText('Thời gian và tần suất sử dụng')).not.toBeInTheDocument();
});
it('counts unique asset keys and sends complete period and classification filters', async () => {
  vi.mocked(fleetOperationsApi.report).mockResolvedValue({ ...report, registry: [{ assetKey: 'VEHICLE:1' }, { assetKey: 'VEHICLE:1' }, { assetKey: 'IMPLEMENT:1' }] as OperationalReport['registry'], filterOptions: { units: report.units, complexes: [{ code: 'KOUN_MOM', name: 'Koun Mom' }], types: [{ id: 2, name: 'Máy kéo', assetGroup: 'MAY_NONG_NGHIEP' }], groups: [{ code: 'MAY_NONG_NGHIEP', name: 'Máy nông nghiệp' }], jobs: [{ id: 'job-1', code: 'CV1', name: 'Cày đất' }] } });
  render(<MemoryRouter><OperationalInsightsPage /></MemoryRouter>);
  await screen.findByText(/2 hồ sơ xe\/MMTB duy nhất/);
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc' }));
  expect(screen.queryByLabelText('Xí nghiệp báo cáo')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Đơn vị cơ giới báo cáo')).toBeInTheDocument();
  chooseSelect(screen.getByLabelText('Nhóm xe báo cáo'), 'MAY_NONG_NGHIEP');
  chooseSelect(screen.getByLabelText('Loại xe báo cáo'), '2');
  chooseSelect(screen.getByLabelText('Công việc báo cáo'), 'job-1');
  chooseSelect(screen.getByLabelText('Đơn vị cơ giới báo cáo'), '1');
  await waitFor(() => expect(fleetOperationsApi.report).toHaveBeenLastCalledWith(expect.objectContaining({ includeAllAssets: '1', assetGroup: 'MAY_NONG_NGHIEP', vehicleTypeId: 2, jobId: 'job-1', managementUnitId: 1 }), expect.any(AbortSignal)));
  chooseSelect(screen.getByLabelText('Kỳ báo cáo'), 'YEAR');
  fireEvent.change(screen.getByLabelText('Mốc kỳ báo cáo'), { target: { value: '2025' } });
  await waitFor(() => expect(fleetOperationsApi.report).toHaveBeenLastCalledWith(expect.objectContaining({ from: '2025-01-01', to: '2025-12-31' }), expect.any(AbortSignal)));
  chooseSelect(screen.getByLabelText('Kỳ báo cáo'), 'CUSTOM');
  fireEvent.change(screen.getByLabelText('Từ ngày báo cáo'), { target: { value: '2025-02-01' } });
  fireEvent.change(screen.getByLabelText('Đến ngày báo cáo'), { target: { value: '2025-02-28' } });
  await waitFor(() => expect(fleetOperationsApi.report).toHaveBeenLastCalledWith(expect.objectContaining({ from: '2025-02-01', to: '2025-02-28' }), expect.any(AbortSignal)));
});
it('exports only the chosen report and common scope information', () => {
  const wb = operationalWorkbook({ ...report, fuelUsage: [{ ...report.usage[0], standardFuel: 350, receivedFuel: 400 }, { ...report.usage[0], code: 'XE-MISSING', standardFuel: null, receivedFuel: 0 }] }, 'BC04');
  expect(wb.SheetNames).toEqual(['Pham vi va dinh nghia', 'BC04 Nhien lieu']);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['BC04 Nhien lieu']);
  expect(rows[0]).toMatchObject({ 'Mã xe': 'XE-THU', 'Nhiên liệu cấp (l)': 400, 'Định mức − Thực nhận (l)': -50 });
  expect(rows[1]).toMatchObject({ 'Mã xe': 'XE-MISSING', 'Nhiên liệu cấp (l)': 0 });
  expect(rows[1]).toHaveProperty('Định mức − Thực nhận (l)', null);
});

it('redirects the removed compliance page to its report card while retaining the notification date and unit', async () => {
  function Destination() { const location = useLocation(); return <p>{location.pathname}{location.search}</p>; }
  render(<MemoryRouter initialEntries={['/bao-cao/tuan-thu-nhap-lieu?date=2026-11-10&unit=1']}><Routes><Route path="/bao-cao/tuan-thu-nhap-lieu" element={<DiaryCompliancePage />} /><Route path="/bao-cao/hieu-qua-van-hanh" element={<Destination />} /></Routes></MemoryRouter>);
  const destination = await screen.findByText(/hieu-qua-van-hanh/);
  expect(destination.textContent).toContain('report=tuan-thu');
  expect(destination.textContent).toContain('date=2026-11-10');
  expect(destination.textContent).toContain('unit=1');
});
it('puts compliance management under the report card with a single shared set of filters', async () => {
  render(<MemoryRouter initialEntries={['/?report=tuan-thu&date=2026-11-10&unit=1']}><OperationalInsightsPage /></MemoryRouter>);
  await screen.findByText('Tuân thủ D+3 theo đơn vị cơ giới');
  expect(screen.queryByRole('button', { name: 'Phân công đầu mối' })).not.toBeInTheDocument();
  await waitFor(() => expect(fleetOperationsApi.contacts).toHaveBeenCalledWith(1, expect.any(AbortSignal)));
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc (1)' }));
  expect(screen.getByRole('combobox', { name: 'Kỳ báo cáo' })).toHaveValue('Ngày');
  expect(screen.queryByLabelText('Từ ngày tuân thủ')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Mở tuân thủ chi tiết & phân công đầu mối' })).not.toBeInTheDocument();
  expect(screen.getAllByText('Tuân thủ D+3 theo đơn vị cơ giới', { exact: true })).toHaveLength(1);
  expect(fleetOperationsApi.report).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-11-10', managementUnitId: 1, includeAllAssets: '1', from: undefined, to: undefined }), expect.any(AbortSignal));
});
it('keeps report viewing separate from permission to view contact management', async () => {
  vi.mocked(canUseScreen).mockImplementation((screen: string) => screen !== 'diaryCompliance');
  render(<MemoryRouter initialEntries={['/?report=tuan-thu']}><OperationalInsightsPage /></MemoryRouter>);
  await screen.findByText('Tuân thủ D+3 theo đơn vị cơ giới');
  expect(fleetOperationsApi.contacts).not.toHaveBeenCalled();
  expect(screen.queryByText('Phân công đầu mối nhập liệu')).not.toBeInTheDocument();
});
it('keeps compliance-only access without exposing the other report cards or granting writes', async () => {
  vi.mocked(canUseScreen).mockImplementation((screen: string, action = 'view') => screen === 'diaryCompliance' && ['view', 'export'].includes(action));
  render(<MemoryRouter><OperationalInsightsPage /></MemoryRouter>);
  await screen.findByText('Tuân thủ D+3 theo đơn vị cơ giới');
  expect(within(screen.getByLabelText('Chọn loại báo cáo')).getAllByRole('button')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Phân công đầu mối' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Nhắc đầu mối đơn vị đã chọn' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeEnabled();
});
