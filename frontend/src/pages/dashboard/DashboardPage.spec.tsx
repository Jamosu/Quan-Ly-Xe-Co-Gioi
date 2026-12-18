import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FleetProfileOverview as DashboardPage } from './FleetProfileOverview';
import { getFleetReport } from '../../api/fleetReportApi';
import { apiClient, apiService } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../api/fleetReportApi', () => ({ getFleetReport: vi.fn() }));
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn() }, apiService: { getVehicles: vi.fn(), getAllImplements: vi.fn() } }));
vi.mock('recharts', () => ({ ResponsiveContainer: ({ children }: any) => <div>{children}</div>, PieChart: () => <div />, Pie: () => null, Cell: () => null, Tooltip: () => null, BarChart: ({ data }: any) => <div data-testid="bar-data">{JSON.stringify(data)}</div>, Bar: () => null, CartesianGrid: () => null, XAxis: () => null, YAxis: () => null }));
const expiry = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const vehicles = [
  { id: 'V1', internalCode: 'XE-01', assetGroup: 'MAY_CONG_TRINH', name: 'Máy đào', brandModel: 'Tên hiển thị khác', vehicleCategory: 'Máy đào', status: 'repair', rawStatus: 'SUA_CHUA', teamUnit: 'XN A', assignedUnitCode: 'XN A', managementUnitId: 1, inspectionExpiryDate: expiry(-2), updatedAt: '2026-10-14', conditionStatus: 'Hỏng' },
  { id: 'V2', internalCode: 'XE-02', assetGroup: 'MAY_NONG_NGHIEP', brandModel: 'Máy kéo', vehicleCategory: 'Máy kéo', status: 'maintenance', rawStatus: 'BAO_DUONG', teamUnit: 'XN B', assignedUnitCode: 'XN B', managementUnitId: 2, inspectionExpiryDate: expiry(3), conditionStatus: 'Hỏng' },
  { id: 'V3', internalCode: 'XE-03', assetGroup: 'XE_VAN_TAI_CONG_VU', brandModel: 'Xe tải', status: 'active', rawStatus: 'HOAT_DONG', teamUnit: 'XN A', assignedUnitCode: 'XN A', managementUnitId: 1 },
  { id: 'V4', internalCode: 'XE-04', brandModel: 'Xe loại biên', status: 'active', rawStatus: 'HOAT_DONG', teamUnit: 'Loại biên', assignedUnitCode: 'Loại biên', isLiquidated: true },
];
const report = { period: 'month', startDate: '2026-10-01', endDate: '2026-10-31', vehicles: [], inspections: [], repairs: [], maintenance: [], transfers: [], summary: [], trend: [] };
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const openPage = async () => {
  useAppStore.setState({ selectedKLH: 'KOUN_MOM', currentUser: { id: 1, role: 'SUPER_ADMIN' } as any });
  vi.mocked(getFleetReport).mockResolvedValue(report as any);
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [{ code: 'DAN_CAY', name: 'Dàn cày', metadataJson: { assetGroup: 'THIET_BI_PHU_TRO' } }] } } as any);
  vi.mocked(apiService.getVehicles).mockResolvedValue(vehicles as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValue({ items: [{ id: 1, code: 'NC-01', name: 'Dàn cày 1', category: 'DAN_CAY', status: 'MAINTENANCE', technicalCondition: 'NEED_REPAIR', assignedUnitCode: 'XN A', managementUnitId: 1 }], total: 1 } as any);
  render(<MemoryRouter><DashboardPage /></MemoryRouter>);
  await screen.findByRole('link', { name: 'XE-01' });
};

it('uses the same database roster as the fleet list, with no simulated telemetry, names or status', async () => {
  await openPage();
  const stats = within(screen.getByLabelText('Thống kê quản lý xe'));
  expect(stats.getByRole('button', { name: 'Tổng Xe/MMTB 5' })).toBeTruthy();
  expect(stats.getByRole('button', { name: 'Hư hỏng / Cần sửa chữa 2' })).toBeTruthy();
  expect(stats.getByRole('button', { name: 'Bảo dưỡng / Cần bảo dưỡng 1' })).toBeTruthy();
  expect(stats.getByRole('button', { name: 'Xe có hạn kiểm định 2' })).toBeTruthy();
  expect(stats.getByRole('button', { name: 'Đã gắn GPS 0' })).toBeTruthy();
  expect(screen.queryByText(/Nguyễn Văn A|lái xe phụ trách|đồng bộ trực tuyến/i)).toBeNull();
  expect(apiClient.get).not.toHaveBeenCalledWith('/dashboard/live-fleet', expect.anything());
  expect(screen.queryByText('Tên hiển thị khác')).toBeNull();
  expect(screen.getByText('Máy đào')).toBeTruthy();
  expect(screen.getAllByText('Chưa ghi nhận')).toHaveLength(5);
  fireEvent.click(stats.getByRole('button', { name: 'Hư hỏng / Cần sửa chữa 2' }));
  expect(screen.getByRole('link', { name: 'NC-01' }).getAttribute('href')).toBe('/doi-xe/mmtb?view=equipment&assetId=1');
  expect(screen.queryByRole('link', { name: 'XE-04' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'XE-02' })).toBeNull();
});

it('filters by inspection deadline rather than an arbitrary count or row index', async () => {
  await openPage();
  const stats = within(screen.getByLabelText('Thống kê kiểm định'));
  fireEvent.click(stats.getByRole('button', { name: 'Tới hạn / Quá hạn 1' }));
  expect(screen.getByRole('link', { name: 'XE-01' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'XE-02' })).toBeNull();
  fireEvent.click(stats.getByRole('button', { name: 'Sắp hết hạn (30 ngày) 1' }));
  expect(screen.getByRole('link', { name: 'XE-02' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'XE-01' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
  await waitFor(() => expect(getFleetReport).toHaveBeenLastCalledWith('week', expect.any(String), 'KOUN_MOM', expect.any(AbortSignal), undefined, undefined));
});

it('filters allocations using recorded enterprise names', async () => {
  await openPage();
  const input = screen.getByRole('textbox', { name: 'Xí nghiệp / Đơn vị sử dụng' });
  fireEvent.change(input, { target: { value: 'XN B' } }); fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByRole('link', { name: 'XE-02' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'XE-01' })).toBeNull();
});

it('charts database groups and actual unit counts, excluding retired assets from allocations', async () => {
  await openPage();
  const chart = within(screen.getByLabelText('Biểu đồ phân bổ'));
  const data = JSON.parse(chart.getByTestId('bar-data').textContent!);
  expect(data).toEqual([{ name: 'XN A', value: 3 }, { name: 'XN B', value: 1 }]);
  const groups = JSON.parse(within(screen.getByLabelText('Cơ cấu theo nhóm')).getByTestId('bar-data').textContent!);
  expect(groups.reduce((sum: number, item: any) => sum + item.value, 0)).toBe(5);
  expect(groups.find((item: any) => item.name === 'Chưa phân nhóm').value).toBe(1);
  expect(screen.getByText('Chưa có phát sinh trong kỳ.')).toBeTruthy();
});

it('clears the old scope when another complex has no database records', async () => {
  await openPage();
  vi.mocked(apiService.getVehicles).mockResolvedValue([]);
  vi.mocked(apiService.getAllImplements).mockResolvedValue({ items: [], total: 0 });
  act(() => { useAppStore.setState({ selectedKLH: 'SNOUL' }); });
  await waitFor(() => expect(screen.queryByRole('link', { name: 'XE-01' })).toBeNull());
  expect(await screen.findByRole('button', { name: 'Tổng Xe/MMTB 0' })).toBeTruthy();
});

it('does not turn an inventory failure into a successful zero count', async () => {
  await openPage();
  vi.mocked(apiService.getVehicles).mockRejectedValue(new Error('Unavailable'));
  act(() => { window.dispatchEvent(new CustomEvent('thaco_refresh_current_page')); });
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Tổng Xe/MMTB —' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Làm mới' })).toBeNull();
});
