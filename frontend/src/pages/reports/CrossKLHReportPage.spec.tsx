import * as XLSX from 'xlsx';
import { fleetReportWorkbook } from '../../utils/fleetReportExcel';
import { useAppStore } from '../../store/useAppStore';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { CrossKLHReportPage } from './CrossKLHReportPage';
import { getFleetReport, FleetReport } from '../../api/fleetReportApi';
import { gpsApi } from '../../api/gpsApi';
import { driverManagementApi } from '../../api/driverManagementApi';
import { workExceptionsApi } from '../../api/workExceptionsApi';
import { canUsePath } from '../../store/usePermissions';

vi.mock('../../api/fleetReportApi', () => ({ getFleetReport: vi.fn() }));
vi.mock('../../api/gpsApi', () => ({ gpsApi: { reportAlertSummary: vi.fn() } }));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn() } }));
vi.mock('../../api/workExceptionsApi', () => ({ workExceptionsApi: { list: vi.fn(), fuelMonth: vi.fn() } }));
vi.mock('../../store/usePermissions', () => ({ canUsePath: vi.fn(), usePermissions: (select: (state: { access: null }) => unknown) => select({ access: null }) }));
vi.mock('../../components/fleet/FleetTransferHistory', () => ({ FleetTransferHistory: () => <p>Lịch sử điều chuyển & mượn xe</p> }));
vi.mock('recharts', async original => ({ ...await original<typeof import('recharts')>(), ResponsiveContainer: () => null }));
const report: FleetReport = {
  period: 'month', startDate: '2026-10-01', endDate: '2026-10-31', generatedAt: '2026-10-09T00:00:00Z', timezone: 'Asia/Ho_Chi_Minh',
  vehicles: [{ id: 1, vehicleId: 1, code: 'XE-01', name: 'Xe tải', plate: '70C', complexCode: 'KOUN_MOM', complexName: 'Koun Mom', managementUnitId: 1, unitName: 'DP1', status: 'SUA_CHUA' }],
  repairs: [], maintenance: [], inspections: [], transfers: [], trend: [{ label: '2026-10-04', repair: 3, maintenance: 0, inspection: 0, transfer: 0 }],
  summary: [{ id: 'KOUN_MOM', complexName: 'Koun Mom', total: 1, active: 0, repair: 1, maintenance: 0, stopped: 0, liquidated: 0, inspectionExpired: 0, transfers: 0 }],
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(canUsePath).mockImplementation((_path, action) => action === 'export');
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([
    { id: 1, code: 'DP1', name: 'DP1', complexCode: 'KOUN_MOM', level: 'TEAM', unitType: 'XI_NGHIEP', status: 'ACTIVE' },
    { id: 2, code: 'DP2', name: 'DP2', complexCode: 'KOUN_MOM', level: 'TEAM', unitType: 'XI_NGHIEP', status: 'ACTIVE' },
  ]);
  useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL', selectedManagementUnit: 'ALL' });
});
afterEach(() => { vi.restoreAllMocks(); });
describe('Report tabs', () => {
  it('shows charts without a list in the common tab and lists only in individual tabs', async () => {
    vi.mocked(getFleetReport).mockResolvedValue(report);
    render(<MemoryRouter><CrossKLHReportPage /></MemoryRouter>);
    const status = await screen.findByRole('region', { name: 'Tình trạng đội xe theo đơn vị' });
    expect(within(screen.getByRole('tablist', { name: 'Loại báo cáo' })).getAllByRole('tab')).toHaveLength(6);
    expect(screen.getByRole('tab', { name: 'Tổng quan' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(within(status).getByText(/DP1 \(1 xe\)/)).toBeInTheDocument();
    expect(within(status).getByText(/1 đơn vị chưa có xe/)).toBeInTheDocument();
    const activity = screen.getByRole('region', { name: 'Phát sinh trong kỳ theo đơn vị' });
    expect(within(activity).getByText('Hư hỏng & sửa chữa')).toBeInTheDocument();
    await userEvent.click(within(activity).getByRole('button', { name: 'Xem chi tiết Hư hỏng & sửa chữa' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Phát sinh trong kỳ theo đơn vị' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tình trạng hiện tại (1 xe)' }));
    expect(screen.getByRole('button', { name: 'XE-01 · 70C' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Phiếu trong kỳ (0)' }));
    expect(screen.queryByRole('button', { name: 'XE-01 · 70C' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Về tổng quan' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ngày' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Bộ lọc' }));
    expect(screen.getByRole('button', { name: 'Ngày' })).toBeInTheDocument();
  });
  it('opens the matching detail tab and mode without reloading the report period', async () => {
    vi.mocked(getFleetReport).mockResolvedValue(report);
    render(<MemoryRouter><CrossKLHReportPage /></MemoryRouter>);
    const checks = [
      ['đội xe', 'Tổng hợp xe'],
      ['Hư hỏng & sửa chữa', 'Hư hỏng & sửa chữa'], ['Bảo dưỡng', 'Bảo dưỡng'],
      ['Đăng kiểm / Kiểm định', 'Đăng kiểm / Kiểm định'], ['Điều chuyển', 'Điều chuyển'],
    ];
    for (const [chart, tab] of checks) {
      await userEvent.click(await screen.findByRole('button', { name: `Xem chi tiết ${chart}` }));
      expect(screen.getByRole('heading', { name: tab, level: 2 })).toHaveFocus();
      expect(screen.getByRole('table')).toBeInTheDocument();
      if (tab === 'Hư hỏng & sửa chữa' || tab === 'Bảo dưỡng') expect(screen.queryByRole('button', { name: 'XE-01 · 70C' })).not.toBeInTheDocument();
      if (tab === 'Đăng kiểm / Kiểm định') expect(screen.getByRole('combobox', { name: 'Phạm vi kiểm định' })).toHaveValue('Xe kiểm định trong kỳ');
      await userEvent.click(screen.getByRole('button', { name: 'Về tổng quan' }));
    }
    expect(getFleetReport).toHaveBeenCalledOnce();
  });
  it('sends both selected dates and rejects a reversed custom range before requesting data', async () => {
    vi.mocked(getFleetReport).mockResolvedValue(report);
    render(<MemoryRouter><CrossKLHReportPage /></MemoryRouter>);
    await screen.findByRole('region', { name: 'Tình trạng đội xe theo đơn vị' });
    await userEvent.click(screen.getByRole('button', { name: 'Bộ lọc' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tùy chọn' }));
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-10-09' } });
    await waitFor(() => expect(getFleetReport).toHaveBeenLastCalledWith('custom', expect.any(String), expect.any(String), expect.any(AbortSignal), { startDate: '2026-10-01', endDate: '2026-10-09' }, undefined));
    vi.mocked(getFleetReport).mockClear();
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-09-30' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Đến ngày phải bằng hoặc sau Từ ngày.');
    expect(getFleetReport).not.toHaveBeenCalled();
  });
});

it('loads only permitted summaries and keeps a failed GPS request separate from monthly exceptions', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(+new Date('2026-10-20T09:00:00Z'));
  vi.mocked(getFleetReport).mockRejectedValue(new Error('Fleet unavailable'));
  vi.mocked(canUsePath).mockImplementation(path => path === '/ngoai-le-van-hanh' || path === '/bao-cao/hieu-qua-van-hanh?report=gps');
  vi.mocked(workExceptionsApi.list).mockImplementation(async query => ({
    total: query.kind === 'PURPOSE' ? 28 : 21, items: [], counts: { fuel: 0, missing: 0, insufficient: 0 },
    byUnit: [{ unitId: 1, total: 21 }, ...(query.kind === 'PURPOSE' ? [{ unitId: 2, total: 7 }] : [])],
  }));
  vi.mocked(workExceptionsApi.fuelMonth).mockResolvedValue({ month: '2026-10', asOf: '2026-10-31', total: 3, items: [], byUnit: [{ unitId: 2, total: 3, violations: 2 }], summary: { overCount: 3, underCount: 1, balancedCount: 0, unknownCount: 0, negative: 0, positive: 0, exceptionCount: 3, reviewCount: 1 } });
  vi.mocked(gpsApi.reportAlertSummary).mockRejectedValue(new Error('GPS unavailable'));
  render(<MemoryRouter><CrossKLHReportPage /></MemoryRouter>);
  const work = await screen.findByRole('region', { name: 'Ngoại lệ vận hành theo đơn vị' });
  await waitFor(() => expect(within(work).getByText(/DP1 \(63 ngoại lệ\)/)).toBeInTheDocument());
  expect(within(work).getByRole('link', { name: 'Xem chi tiết Tài xế chưa giao việc' })).toHaveAttribute('href', '/ngoai-le-van-hanh?tab=tai-xe&month=2026-10');
  const fuelSection = await screen.findByRole('region', { name: 'Biểu đồ nhiên liệu theo đơn vị' });
  expect(within(fuelSection).getByText(/DP2 \(3 xe cần xem xét\)/)).toBeInTheDocument();
  const distribution = await screen.findByRole('region', { name: 'Tỷ trọng vi phạm theo đơn vị' });
  expect(within(distribution).queryByRole('combobox', { name: 'Loại vi phạm' })).not.toBeInTheDocument();
  expect(within(distribution).getByRole('heading', { name: 'Vượt ngưỡng nhiên liệu' })).toBeVisible();
  const purpose = within(distribution).getByRole('region', { name: 'Sai mục đích bàn giao' });
  const pie = within(purpose).getByRole('group', { name: 'Biểu đồ tròn tỷ trọng vi phạm' });
  expect(within(pie).getByText(/21 \(75/)).toBeInTheDocument();
  expect(within(pie).getByText(/7 \(25/)).toBeInTheDocument();
  expect(workExceptionsApi.list).toHaveBeenCalledWith(expect.objectContaining({ month: '2026-10', subject: 'DRIVER', followUp: 'SCHEDULE', state: 'ACTIVE' }), expect.any(AbortSignal));
  expect(await screen.findByText('Không tải được số cảnh báo GPS.')).toBeVisible();
  expect(gpsApi.reportAlertSummary).toHaveBeenCalledWith('2026-10-01', '2026-10-31', expect.any(AbortSignal));
  expect(await screen.findByText(/Không tải được báo cáo/)).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Mở Giải trình ngoại lệ' })).not.toBeInTheDocument();
});

it('does not request protected summaries without their menu permissions', async () => {
  vi.mocked(getFleetReport).mockResolvedValue(report);
  render(<MemoryRouter><CrossKLHReportPage /></MemoryRouter>);
  await screen.findByRole('region', { name: 'Tình trạng đội xe theo đơn vị' });
  expect(screen.queryByRole('region', { name: 'Vi phạm và ngoại lệ' })).not.toBeInTheDocument();
  expect(workExceptionsApi.list).not.toHaveBeenCalled();
  expect(workExceptionsApi.fuelMonth).not.toHaveBeenCalled();
  expect(gpsApi.reportAlertSummary).not.toHaveBeenCalled();
});

it('uploads an app report against all filtered rows and keeps the file separate from DB', async () => {
  useAppStore.setState({ selectedKLH: 'KOUN_MOM' });
  const data = { ...report, summary: [{ ...report.summary[0], total: 2 }], vehicles: [report.vehicles[0], { ...report.vehicles[0], id: 2, vehicleId: 2, code: 'XE-02' }] };
  vi.mocked(getFleetReport).mockResolvedValue(data);
  const write = vi.spyOn(XLSX, 'writeFile').mockImplementation(() => {});
  render(<MemoryRouter><CrossKLHReportPage /></MemoryRouter>);
  await screen.findByRole('region', { name: 'Tình trạng đội xe theo đơn vị' });
  await userEvent.click(screen.getByText('Tải Excel', { exact: true }));
  expect(screen.getByRole('button', { name: 'Tải Tổng hợp xe' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Làm mới' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Xem chi tiết đội xe' }));
  fireEvent.change(screen.getByPlaceholderText('Tìm mã xe, biển số, đơn vị, nội dung…'), { target: { value: 'XE-01' } });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'XE-02 · 70C' })).toBeNull());
  await userEvent.click(screen.getByRole('button', { name: 'Excel Tổng hợp xe sau lọc' }));
  await waitFor(() => expect(write).toHaveBeenCalledOnce());
  expect(XLSX.utils.sheet_to_json(write.mock.calls[0][0].Sheets['Chi tiết'])).toHaveLength(1);
  const book = fleetReportWorkbook(data, 'vehicles', data.vehicles, 'current', { complexCode: 'KOUN_MOM' });
  const file = new File(['test'], 'Bao_cao.xlsx'); Object.defineProperty(file, 'arrayBuffer', { value: async () => XLSX.write(book, { type: 'array', bookType: 'xlsx' }) });
  fireEvent.change(screen.getByLabelText('Đối chiếu Excel'), { target: { files: [file] } });
  await screen.findByText('Trùng khớp: 1');
  expect(screen.getByText('Chỉ trong file: 1')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Tải kết quả đối chiếu XLSX' })).toBeEnabled();
  expect(screen.getByText(/Tệp chỉ dùng để xem/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Lưu.*hồ sơ/ })).toBeNull();
  write.mockRestore();
});

it('keeps GPS totals and links without an empty donut when GPS is the only permitted summary', async () => {
  vi.mocked(getFleetReport).mockResolvedValue(report);
  vi.mocked(canUsePath).mockImplementation(path => path === '/bao-cao/hieu-qua-van-hanh?report=gps');
  vi.mocked(gpsApi.reportAlertSummary).mockResolvedValue({ highSpeed: 0, lowSpeed: 0, entered: 0, exited: 0, byUnit: [] });
  render(<MemoryRouter><CrossKLHReportPage /></MemoryRouter>);
  expect(await screen.findByText('0 vi phạm trong kỳ')).toBeVisible();
  const gps = screen.getByRole('region', { name: 'Cảnh báo GPS theo đơn vị' });
  expect(within(gps).getByText(/Cả 2 đơn vị/)).toBeVisible();
  expect(within(gps).queryByRole('group', { name: /Biểu đồ tròn/ })).toBeNull();
  expect(within(gps).getByRole('link')).toHaveAttribute('href', '/bao-cao/hieu-qua-van-hanh?report=gps');
  expect(screen.queryByRole('region', { name: 'Ngoại lệ vận hành theo đơn vị' })).toBeNull();
});
