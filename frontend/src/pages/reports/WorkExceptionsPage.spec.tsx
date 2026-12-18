import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { exceptionExplanationsApi as explanations } from '../../api/exceptionExplanationsApi';
import { WorkExceptionsPage } from './WorkExceptionsPage';
import { workExceptionsApi, MonthlyFuelRow, WorkException } from '../../api/workExceptionsApi';
import { canUseScreen } from '../../store/usePermissions';
import { chooseSelect } from '../../test/selectText';
vi.mock('../../api/workExceptionsApi', () => ({ workExceptionsApi: { context: vi.fn(), history: vi.fn(), fuelMonth: vi.fn(), detail: vi.fn(), list: vi.fn(), reconcile: vi.fn(), settings: vi.fn() } }));
vi.mock('../../store/usePermissions', async original => ({ ...await original<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));
const config = { complexCode: 'KOUN_MOM', version: 0, effectiveFrom: null, config: { fuelPeriod: 'MONTH' as const, fuelTolerancePercent: null }, history: [], updatedBy: null, canConfigureScope: true };
const base = { id: 'VEHICLE:1', assetKey: 'VEHICLE:1', assetCode: 'XE-001', assetName: 'Máy đào', unitName: 'XN DP1', month: '2026-11', asOf: '2026-11-14', standard: 350, actual: 400, difference: -50, ratioPercent: 114.285714, excessPercent: 14.285714, differencePercent: null, limit: null, state: 'INSUFFICIENT', reason: 'Định mức tháng 350 lít − thực nhận 400 lít = -50 lít.', tolerancePercent: null, reportIds: [1], dayReportIds: [], reportCount: 1, dayReportCount: 0, managementUnitId: 1, sources: [{ id: 1, kind: 'WORK', day: '2026-11-12', jobName: 'Ủi đường', standard: 350, received: 400 }] } as MonthlyFuelRow;
const missing = { id: 1, kind: 'MISSING', title: 'Chưa báo cáo quá hạn', state: 'VIOLATION', unitName: 'XN DP1', updatedAt: '', evidence: { assetKey: 'VEHICLE:1', assetCode: 'XE-001', assetName: 'Máy đào', from: '2026-11-10', to: '2026-11-10', reason: 'Quá D+3 chưa có nhật ký đã xác nhận.', actual: 0, standard: 1, limit: 1, reportIds: [], dayReportIds: [], configVersion: null, details: { allocationBasis: 'BBBG #1' } }, history: [] } as WorkException;
beforeEach(() => {
  vi.clearAllMocks(); vi.mocked(canUseScreen).mockReturnValue(true);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1400, 500));
  vi.mocked(workExceptionsApi.context).mockResolvedValue({ units: [{ id: 1, name: 'XN DP1', complexCode: 'KOUN_MOM' }], settings: [config] });
  vi.mocked(workExceptionsApi.fuelMonth).mockResolvedValue({ month: '2026-11', asOf: '2026-11-14', items: [base, { ...base, id: 'VEHICLE:2', assetCode: 'XE-002', standard: 400, actual: 350, difference: 50, ratioPercent: 87.5, excessPercent: -12.5, state: 'REVIEW' }, { ...base, id: 'VEHICLE:3', assetCode: 'XE-003', standard: 0, actual: 0, difference: 0 }, { ...base, id: 'VEHICLE:4', assetCode: 'XE-004', standard: null, actual: null, difference: null }], total: 4, summary: { overCount: 1, underCount: 1, balancedCount: 1, unknownCount: 1, negative: -50, positive: 50, exceptionCount: 1, reviewCount: 1 } });
  vi.mocked(workExceptionsApi.history).mockResolvedValue({ assetKey: base.assetKey, assetCode: base.assetCode, assetName: base.assetName, year: 2026, items: [base] });
  const result = { items: [missing], total: 1, counts: { fuel: 0, missing: 1, insufficient: 0 } };
  vi.mocked(workExceptionsApi.reconcile).mockResolvedValue(result); vi.mocked(workExceptionsApi.list).mockResolvedValue(result);
  vi.mocked(workExceptionsApi.settings).mockResolvedValue({ version: 1, effectiveFrom: '2026-11-14', config: config.config, actorName: 'Ban Cơ giới', reason: 'Kiểm thử', savedAt: '' });
});
afterEach(cleanup);
it('shows all vehicles with negative, positive, zero and missing monthly figures', async () => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  await screen.findByText('XE-004');
  expect(screen.getAllByText('-50').length).toBeGreaterThan(0); expect(screen.getAllByText('+50').length).toBeGreaterThan(0);
  expect(screen.getAllByText('Cảnh báo hiệu quả – cần xem xét định mức').length).toBeGreaterThan(0);
  expect(screen.getAllByText('0').length).toBeGreaterThan(0); expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  expect(screen.getByLabelText('Tháng báo cáo ngoại lệ')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.queryByLabelText('Kỳ báo cáo chưa báo cáo')).toBeNull();
  expect(screen.getByLabelText('Tháng báo cáo ngoại lệ')).toHaveAttribute('type', 'month');
});
it('opens monthly evidence outside a popup and preserves the signed difference', async () => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  fireEvent.click((await screen.findAllByRole('button', { name: 'Xem căn cứ' }))[0]);
  expect(screen.queryByRole('dialog')).toBeNull();
  const evidence = within(screen.getByRole('region', { name: 'Căn cứ nhiên liệu tháng' }));
  expect(evidence.getByText('-50 lít')).toBeVisible();
  expect(evidence.getByText('Ủi đường')).toBeVisible();
});
it('opens a linked exception directly without loading monthly fuel', async () => {
  vi.mocked(workExceptionsApi.detail).mockResolvedValue({ ...missing, id: 24, kind: 'PURPOSE' });
  render(<MemoryRouter initialEntries={['/ngoai-le-van-hanh?id=24']}><WorkExceptionsPage /></MemoryRouter>);
  expect(await screen.findByRole('region', { name: 'Căn cứ ngoại lệ' })).toBeVisible();
  expect(screen.queryByRole('tablist', { name: 'Báo cáo ngoại lệ' })).toBeNull();
  expect(workExceptionsApi.detail).toHaveBeenCalledWith(24, expect.any(AbortSignal));
  expect(workExceptionsApi.fuelMonth).not.toHaveBeenCalled();
});

it('opens the matching exception tab and month from the fleet report', async () => {
  render(<MemoryRouter initialEntries={['/ngoai-le-van-hanh?tab=tai-xe&month=2026-10']}><WorkExceptionsPage /></MemoryRouter>);
  expect(screen.getByRole('tab', { name: 'Nhật ký tài xế' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByLabelText('Tháng báo cáo ngoại lệ')).toHaveValue('2026-10');
  await waitFor(() => expect(workExceptionsApi.list).toHaveBeenCalledWith(expect.objectContaining({ month: '2026-10', subject: 'DRIVER' })));
  expect(workExceptionsApi.fuelMonth).not.toHaveBeenCalled();
});

it.each([
  ['Sai mục đích bàn giao', 'PURPOSE'],
  ['Nhật ký xe/MMTB', 'MISSING'],
])('reads saved %s results on opening and refreshing without taking the reconciliation lock', async (label, kind) => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('tab', { name: label }));
  await waitFor(() => expect(workExceptionsApi.list).toHaveBeenCalledWith(expect.objectContaining({ kind })));
  expect(await screen.findByRole('row', { name: /XE-001/ })).toBeVisible();

  vi.mocked(workExceptionsApi.list).mockClear();
  act(() => window.dispatchEvent(new CustomEvent('thaco_refresh_current_page')));
  await waitFor(() => expect(workExceptionsApi.list).toHaveBeenCalledWith(expect.objectContaining({ kind })));
  expect(await screen.findByRole('row', { name: /XE-001/ })).toBeVisible();
  expect(workExceptionsApi.reconcile).not.toHaveBeenCalled();
});

it('keeps weekly filtering on the combined follow-up tab', async () => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('tab', { name: 'Nhật ký xe/MMTB' }));
  await screen.findByText('XE-001');
  const month = screen.getByLabelText('Tháng báo cáo ngoại lệ');
  expect(month).toBeVisible();
  fireEvent.change(month, { target: { value: '2025-10' } });
  await waitFor(() => expect(workExceptionsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'MISSING', subject: 'ASSET', month: '2025-10', page: 1 })));
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByLabelText('Kỳ báo cáo chưa báo cáo'), 'WEEK');
  await waitFor(() => expect(workExceptionsApi.list).toHaveBeenCalledWith(expect.objectContaining({ kind: 'MISSING', state: 'ACTIVE', from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })));
  fireEvent.click(screen.getByRole('button', { name: 'Ẩn bộ lọc' }));
  expect(screen.queryByLabelText('Tháng báo cáo ngoại lệ')).toBeNull();
  expect(screen.getByLabelText('Ngày trong tuần báo cáo')).toBeVisible();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Xem căn cứ' }))[0]);
  expect(screen.getByRole('region', { name: 'Căn cứ nhật ký quá hạn' })).toBeVisible();
});
it('shows overdue diaries and lets the user filter resolved cases', async () => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('tab', { name: 'Nhật ký xe/MMTB' }));
  const row = within(await screen.findByRole('row', { name: /XE-001/ }));
  expect(row.getByText('Chưa báo cáo quá hạn')).toBeVisible();
  expect(row.queryByText(/Chưa giao việc/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.queryByLabelText('Mức nhắc giao việc')).toBeNull();
  chooseSelect(screen.getByLabelText('Trạng thái ngoại lệ'), 'RESOLVED');
  await waitFor(() => expect(workExceptionsApi.list).toHaveBeenCalledWith(expect.objectContaining({ kind: 'MISSING', state: 'RESOLVED' })));
});
it('opens distinct vehicle and driver URLs and loads each subject through the API', async () => {
  const driver = { ...missing, id: 2, state: 'VIOLATION' as const, evidence: { ...missing.evidence, assetKey: 'DRIVER:2', assetCode: 'TX-002', assetName: 'Tài xế mẫu', details: { reportOverdue: true } } };
  vi.mocked(workExceptionsApi.list).mockImplementation(async ({ subject }) => ({
    items: subject === 'DRIVER' ? [driver] : [missing],
    total: 1,
    counts: { fuel: 0, missing: subject === 'DRIVER' ? 8 : 3, insufficient: 0 },
  }));
  function LocationControls() {
    const location = useLocation(), navigate = useNavigate();
    return <><output aria-label="Đường dẫn hiện tại">{location.search}</output><button onClick={() => navigate(-1)}>Quay lại trang trước</button></>;
  }
  render(<MemoryRouter initialEntries={['/ngoai-le-van-hanh?tab=tai-xe']}><WorkExceptionsPage /><LocationControls /></MemoryRouter>);
  const schedule = screen.getByRole('tab', { name: 'Nhật ký tài xế' });
  expect(schedule).toHaveAttribute('aria-selected', 'true');
  const driverRow = within(await screen.findByRole('row', { name: /TX-002/ }));
  expect(driverRow.getByText('Chưa báo cáo quá hạn')).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'Tài xế' })).toBeVisible();
  expect(schedule).toHaveTextContent('8');
  expect(workExceptionsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'MISSING', subject: 'DRIVER', state: 'ACTIVE', page: 1 }));
  expect(screen.queryByText('XE-001')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.queryByLabelText('Đối tượng theo dõi')).toBeNull();
  expect(screen.getByLabelText('Trạng thái ngoại lệ')).toBeVisible();
  expect(screen.queryByLabelText('Mức nhắc giao việc')).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: 'Nhật ký xe/MMTB' }));
  expect(screen.getByLabelText('Đường dẫn hiện tại')).toHaveTextContent('?tab=xe');
  expect(screen.queryByText('TX-002')).toBeNull();
  expect(await screen.findByRole('row', { name: /XE-001/ })).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'Xe / MMTB' })).toBeVisible();
  expect(workExceptionsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'MISSING', subject: 'ASSET', state: 'ACTIVE', page: 1 }));
  expect(schedule).toHaveTextContent(/^Nhật ký tài xế$/);

  fireEvent.click(screen.getByRole('button', { name: 'Quay lại trang trước' }));
  expect(screen.getByLabelText('Đường dẫn hiện tại')).toHaveTextContent('?tab=tai-xe');
  expect(await screen.findByRole('row', { name: /TX-002/ })).toBeVisible();
  expect(screen.queryByText('XE-001')).toBeNull();
});
it('saves empty tolerance as null while keeping the fixed monthly comparison', async () => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Cấu hình ngưỡng' }));
  const dialog = within(screen.getByRole('dialog')); expect(dialog.getByLabelText('Ngưỡng chênh lệch cảnh báo')).toHaveValue(null);
  expect(dialog.queryByLabelText('Kỳ so sánh nhiên liệu')).toBeNull();
  expect(dialog.queryByLabelText('Ngưỡng chênh lệch năng suất (%)')).toBeNull();
  expect(within(screen.getByRole('tablist', { name: 'Báo cáo ngoại lệ' })).getAllByRole('tab').map(node => node.textContent)).toEqual(['Nhiên liệu theo tháng', 'Nhật ký xe/MMTB', 'Nhật ký tài xế', 'Sai mục đích bàn giao']);
  expect(dialog.queryByLabelText('Ngưỡng chênh lệch GPS–nhật ký (giờ)')).toBeNull();
  fireEvent.change(dialog.getByLabelText('Lý do thay đổi cấu hình'), { target: { value: 'Chưa khai báo dung sai' } }); fireEvent.click(dialog.getByRole('button', { name: 'Lưu cấu hình' }));
  await waitFor(() => expect(workExceptionsApi.settings).toHaveBeenCalledWith(config, expect.any(String), 'Chưa khai báo dung sai', expect.objectContaining({ fuelPeriod: 'MONTH', fuelTolerancePercent: null })));
});
it('keeps explicit zero tolerance and prevents viewer configuration', async () => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Cấu hình ngưỡng' }));
  const dialog = within(screen.getByRole('dialog')); fireEvent.change(dialog.getByLabelText('Ngưỡng chênh lệch cảnh báo'), { target: { value: '0' } });
  fireEvent.change(dialog.getByLabelText('Lý do thay đổi cấu hình'), { target: { value: 'Kiểm thử 0%' } }); fireEvent.click(dialog.getByRole('button', { name: 'Lưu cấu hình' }));
  await waitFor(() => expect(workExceptionsApi.settings).toHaveBeenCalledWith(config, expect.any(String), 'Kiểm thử 0%', expect.objectContaining({ fuelPeriod: 'MONTH', fuelTolerancePercent: 0 })));
});
it('does not show configuration for a read-only account', async () => {
  vi.mocked(canUseScreen).mockImplementation((_screen, action = 'view') => action === 'view');
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>); await screen.findByText('XE-001');
  expect(screen.queryByRole('button', { name: 'Cấu hình ngưỡng' })).toBeNull();
});

it('opens a vehicle history table with exactly the five requested columns', async () => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'XE-001' }));
  const table = await screen.findByRole('table', { name: 'Lịch sử nhiên liệu từng tháng' });
  expect(within(table).getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Tháng', 'Số lít định mức', 'Số lít nhận thực tế', 'Tỷ lệ %', 'Đánh giá']);
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('filters the list when the warning count is clicked', async () => {
  render(<MemoryRouter><WorkExceptionsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'XE-001' });
  fireEvent.click(screen.getByRole('button', { name: 'Xem xe dưới ngưỡng cần xem xét định mức' }));
  await waitFor(() => expect(workExceptionsApi.fuelMonth).toHaveBeenCalledWith(expect.objectContaining({ state: 'REVIEW' })));
  expect(screen.getByRole('button', { name: 'Hiện toàn bộ xe' })).toBeVisible();
});
it('opens a unit roster and submits only uncovered days as one request', async () => {
  vi.spyOn(explanations, 'diaryPreview').mockResolvedValue([
    { key: 'VEHICLE:1', code: 'XE1', name: 'Máy 1', current: true, alerts: [{ id: 5, date: '2026-12-11' }, { id: 6, date: '2026-12-12' }] },
    { key: 'VEHICLE:2', code: 'XE2', name: 'Máy 2', current: true, alerts: [{ id: 7, date: '2026-12-11', explanationId: 18 }] },
    { key: 'VEHICLE:3', code: 'XE3', name: 'Máy 3', current: true, alerts: [] },
    { key: 'VEHICLE:4', code: 'XE4', name: 'Máy 4', current: true, alerts: [{ id: 9, date: '2026-12-12' }] },
  ]);
  const create = vi.spyOn(explanations, 'create').mockResolvedValue({ id: 43 } as never);
  render(<MemoryRouter initialEntries={['/ngoai-le-van-hanh?tab=xe']}><WorkExceptionsPage /></MemoryRouter>);
  await screen.findByText('XE-001');
  fireEvent.click(screen.getByRole('button', { name: /Lập yêu cầu giải trình D\+3/ }));
  const submit = await screen.findByRole('button', { name: 'Lập 1 phiếu cho 2 xe' });
  expect(screen.getByText('Không quá hạn')).toBeVisible();
  expect(screen.getByText('Đã lập GT-18')).toBeVisible();
  await act(async () => { fireEvent.click(submit); });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ diaryAlertIds: [5, 6, 9] }));
});
