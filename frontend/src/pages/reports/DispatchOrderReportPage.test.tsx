import { chooseSelect, openSelect } from '../../test/selectText';
import { apiClient } from '../../api/client';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { DispatchOrderReportPage } from './DispatchOrderReportPage';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { DISPATCH_REPORT_SOURCES, PRODUCTION_REPORT_FIELDS, productionReportValues, DispatchReportRow } from '../../utils/dispatchOrderReport';
import { cancelDispatchExport, createDispatchExport, getDispatchExport, startDispatchDownload } from '../../api/dispatchReportApi';
vi.mock('../../api/dispatchReportApi', () => ({ createDispatchExport: vi.fn(), getDispatchExport: vi.fn(), cancelDispatchExport: vi.fn(), startDispatchDownload: vi.fn() }));

beforeEach(() => { vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { rows: [], total: 0, sourceConnected: true, availableUnits: ['CGTC AD', 'DP1', 'Đơn vị mới trong danh mục'] } }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const Location = () => <output data-testid="location">{useLocation().search}</output>;
const showPage = (query = '') => render(<MemoryRouter initialEntries={[`/bao-cao/danh-sach-lenh-dieu-xe${query}`]}><DispatchOrderReportPage /><Location /></MemoryRouter>);
const datesQuery = 'fromDate=2026-10-01&toDate=2026-10-17';

it('offers one all-row download and applies the specialist’s current sheet, dates and filters', async () => {
  const previousUser = useAppStore.getState().currentUser, previousPermissions = usePermissions.getState();
  useAppStore.setState({ currentUser: { id: 'specialist', role: 'DISPATCHER', permissionGroupId: 15 } as never });
  usePermissions.setState({ userId: 'specialist', access: { groupId: 15, isActive: true, permissions: { reports: ['view', 'export'] }, screens: [], actions: {} } });
  vi.mocked(createDispatchExport).mockClear();
  vi.mocked(createDispatchExport).mockResolvedValue({ id: 'diary', state: 'COMPLETED', filename: 'Nhat-ky.xlsx', bytes: 100, size: 100, rows: 2, sourceConnected: true, downloadToken: 'token' });
  try {
    showPage(`?source=production&unit=DP1&equipmentCode=XE-OLD&${datesQuery}`);
    expect(screen.getAllByRole('button', { name: /^Tải toàn bộ/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tải toàn bộ' }));
    await waitFor(() => expect(createDispatchExport).toHaveBeenCalledWith(expect.objectContaining({ source: 'production', scope: 'all', format: 'compact', unit: 'DP1', equipmentCode: 'XE-OLD', fromDate: '2026-10-01', toDate: '2026-10-17' }), expect.any(AbortSignal)));
  } finally { cleanup(); useAppStore.setState({ currentUser: previousUser }); usePermissions.setState(previousPermissions); }
});

it('disables both report downloads when the saved group lacks export permission', () => {
  const previousUser = useAppStore.getState().currentUser, previousPermissions = usePermissions.getState();
  useAppStore.setState({ currentUser: { id: 'reader', permissionGroupId: 14 } as never });
  usePermissions.setState({ userId: 'reader', access: { groupId: 14, isActive: true, permissions: { reports: ['view'] }, screens: [], actions: {} } });
  try {
    showPage(`?source=production&${datesQuery}`);
    expect(screen.getByRole('button', { name: 'Tải toàn bộ' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tải trang đang xem' })).toBeDisabled();
  } finally { cleanup(); useAppStore.setState({ currentUser: previousUser }); usePermissions.setState(previousPermissions); }
});

it('loads own-unit choices for A04 before a date range is chosen', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 400, height: 36, top: 0, left: 0, bottom: 36, right: 400, x: 0, y: 0, toJSON: () => ({}) });
  const previous = useAppStore.getState().currentUser;
  useAppStore.setState({ currentUser: { id: 'a04', role: 'FARM_MANAGER' } as never });
  try {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { rows: [], total: 0, isUnitScoped: true, availableUnits: ['XN phạm vi thử'] } });
    showPage();
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/unit-dispatch/sheet-import/report', expect.objectContaining({ params: expect.objectContaining({ scope: 'page', pageSize: 15 }) })));
    const unit = screen.getByRole('combobox', { name: 'Đơn vị' });
    const menu = openSelect(unit);
    expect(await menu.findByRole('option', { name: 'XN phạm vi thử' })).toBeInTheDocument();
    expect(menu.queryByRole('option', { name: 'CGTC AD' })).not.toBeInTheDocument();
  } finally { useAppStore.setState({ currentUser: previous }); }
});

it('shows the server common sequence and approved diary details including fuel and proxy notes in both table views', async () => {
  const row: DispatchReportRow = { id: 'FLEET-DIARY-9', sequence: 31, firstEnteredAt: '2026-10-10T05:00:00.000Z', enteredBy: 'Nguyễn Văn A', source: 'Nhật ký nhập hộ đã duyệt', unitName: 'XN kiểm thử',
    values: { workDate: '2026-10-10', equipmentCode: 'XE-NHAT-KY', equipmentName: 'Máy ủi thực hiện', operatorName: 'Tài xế 1', actualOutput: 0, actualHours: 2, receivedFuel: 0, standardFuel: 25, fuelRate: 12.5, notes: 'Đã đối chiếu lại khối lượng' },
    fleetDiary: { reportId: 9, displayCode: '261010009', approvedBy: 'A04 thử nghiệm', approvedAt: '2026-10-11T05:00:00.000Z', onBehalf: true, implementName: 'TB01 · Thiết bị kéo', assignmentTitle: 'Ủi đường đã giao' } };
  vi.mocked(apiClient.get).mockResolvedValue({ data: { rows: [row], total: 1, sourceConnected: true } });
  expect(productionReportValues(row)).toMatchObject({ plannedOutput: null, driverOutput: 0, actualOutput: 0, actualHours: 2, receivedFuel: 0 });
  showPage(`?${datesQuery}`);
  const button = await screen.findByRole('button', { name: 'Xem nhật ký XE-NHAT-KY' });
  expect(within(button.closest('tr')!).getAllByRole('cell')[0]).toHaveTextContent('31');
  const lastCell = button.closest('tr')!.lastElementChild!;
  expect(lastCell).toHaveTextContent('261010009');
  expect(lastCell).toBeVisible();
  expect(button.closest('tr')!.querySelector('time[datetime="2026-10-10"]')).toHaveTextContent('10/10/2026');
  const hours = button.closest('tr')!.querySelector('td[data-field="actualHours"]');
  expect(hours).toBeVisible();
  expect(hours).toHaveTextContent('2');
  fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
  expect(button.closest('tr')!.querySelector('td[data-column="20"]')).toBeVisible();
  expect(button.closest('tr')!.querySelector('td[data-column="20"]')).toHaveTextContent('25');
  expect(button.closest('tr')!.querySelector('td[data-column="21"]')).toBeVisible();
  expect(button.closest('tr')!.querySelector('td[data-column="21"]')).toHaveTextContent('0');
  fireEvent.click(screen.getByRole('button', { name: 'Xem mã nhật ký 261010009' }));
  const detail = within(screen.getByRole('dialog'));
  expect(detail.getByRole('heading', { name: 'Nhật ký công việc' })).toBeInTheDocument();
  expect(detail.getByText(/A04 thử nghiệm/)).toBeInTheDocument();
  expect(detail.getByText('Đã đối chiếu lại khối lượng')).toBeInTheDocument();
  expect(detail.queryByText(/Nguyễn Văn A Nhập Hộ/)).not.toBeInTheDocument();
  const valueFor = (table: string, heading: string) => {
    const sheet = within(detail.getByRole('table', { name: table }));
    const index = sheet.getAllByRole('columnheader').indexOf(sheet.getByRole('columnheader', { name: heading }));
    return sheet.getAllByRole('cell')[index];
  };
  expect(valueFor('Nhật ký công việc dạng bảng', 'Nhiên liệu thực nhận (l)')).toHaveTextContent('0');
  expect(detail.getByText(/Nhập lần đầu/)).toHaveTextContent('10/10/2026');
  expect(detail.queryByText(/nguồn import/)).not.toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(screen.getByRole('table').querySelectorAll('th[data-field]')).toHaveLength(24);
  expect(within(screen.getByRole('button', { name: 'Xem nhật ký XE-NHAT-KY' }).closest('tr')!).getAllByRole('cell')[0]).toHaveTextContent('31');
});

describe('dispatch report source sheets', () => {
  it('shows three disconnected sources and combines production units by default', () => {
    const fetchSpy = vi.spyOn(window, 'fetch');
    showPage();
    expect(screen.getByRole('heading', { name: 'Báo cáo ngày tổng hợp' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Điều xe sản xuất' })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('tablist', { name: 'Nguồn lệnh điều xe' })).getAllByRole('tab')).toHaveLength(3);
    fireEvent.click(screen.getByRole('tab', { name: 'Điều xe sản xuất' }));
    expect(screen.getByRole('tab', { name: 'Điều xe sản xuất' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText(/Đã kết nối Điều phối|STT theo lần nhập đầu/)).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Đơn vị' })).toHaveValue('Tất cả đơn vị');
    expect(screen.getByTestId('location')).toHaveTextContent('?source=production');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  it('preserves the selected unit on reload and clears it when changing sources', async () => {
    showPage('?source=production&unit=CGTC%20AD');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Đơn vị' })).toHaveValue('CGTC AD'));
    fireEvent.click(screen.getByRole('tab', { name: 'Vận chuyển nội bộ' }));
    expect(screen.queryByRole('combobox', { name: 'Đơn vị' })).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('?source=internal');
  });
  it('allows both table modes and exposes all source fields without data', async () => {
    showPage(`?source=production&unit=UNKNOWN&${datesQuery}`);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Đơn vị' })).toHaveValue('Tất cả đơn vị'));
    expect(screen.getByRole('tab', { name: 'Cột chính' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('columnheader', { name: 'Năng suất hoạt động' })).toHaveAttribute('colspan', '4');
    const primaryFields = Array.from(screen.getByRole('table').querySelectorAll('thead th[data-field]:not([hidden])'))
      .map(cell => cell.getAttribute('data-field'));
    expect(primaryFields.slice(primaryFields.indexOf('actualOutput'), primaryFields.indexOf('idleHours') + 1))
      .toEqual(['actualOutput', 'actualHours', 'idleHours']);
    fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
    const headerRows = Array.from(screen.getByRole('table').querySelectorAll('thead tr')).slice(0, 3);
    const grid: string[][] = [[], [], []];
    headerRows.forEach((row, r) => {
      let column = 0;
      for (const cell of Array.from(row.querySelectorAll('th'))) {
        while (grid[r][column] !== undefined) column++;
        for (let y = r; y < r + cell.rowSpan; y++) {
          for (let x = column; x < column + cell.colSpan; x++) grid[y][x] = cell.textContent || '';
        }
        column += cell.colSpan;
      }
    });
    expect(grid.map(row => row.length)).toEqual([24, 24, 24]);
    const shortHeadings: Record<string, string> = {
      meterStart: 'Bắt đầu', meterEnd: 'Kết thúc', actualOutput: 'Khối lượng thực tế',
      actualHours: 'Số giờ thực tế', idleHours: 'Số giờ không hoạt động',
    };
    expect(grid[2]).toEqual(['STT', ...PRODUCTION_REPORT_FIELDS.map(field => shortHeadings[field.key] ?? field.label), 'Mã nhật ký']);
    expect(screen.queryByRole('columnheader', { name: 'Tác vụ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Trạng thái lệnh' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Năng suất hoạt động' })).toHaveAttribute('colspan', '6');
    expect(screen.getByRole('columnheader', { name: 'Quản trị nhiên liệu' })).toHaveAttribute('colspan', '3');
    fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
    expect(screen.getByRole('tab', { name: 'Cột chính' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('columnheader', { name: 'Quản trị nhiên liệu' })).toHaveAttribute('colspan', '3');
    expect(screen.getByRole('columnheader', { name: 'Ngày làm việc' })).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByRole('columnheader', { name: 'Tên MMTB' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Hạng mục công việc' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'ĐVT' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Tiêu hao theo định mức (l)' })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Nhiên liệu thực nhận (l)' })).toBeVisible();
  });
  it('renders the empty table with all headings on every source tab', () => {
    showPage(`?source=delivery&${datesQuery}`);
    for (const source of DISPATCH_REPORT_SOURCES) {
      fireEvent.click(screen.getByRole('tab', { name: source.label }));
      expect(screen.getByRole('table').querySelectorAll('th[data-field]')).toHaveLength(source.id === 'production' ? 24 : 21);
      expect(screen.getByRole('table')).toBeInTheDocument();
      expect(screen.getByText(source.id === 'production' ? 'Đang tải dữ liệu…' : 'Chưa có dữ liệu từ phần mềm kết nối')).toBeInTheDocument();
      expect(screen.getByRole('table').querySelectorAll('tbody tr')).toHaveLength(1);
      expect(screen.queryByText('Cấu trúc 20 cột theo sheet CGTC AD')).not.toBeInTheDocument();
    }
  });
  it('filters the report by a catalog unit in the toolbar and returns to all units', async () => {
    showPage(`?source=production&${datesQuery}`);
    const unit = screen.getByRole('combobox', { name: 'Đơn vị' });
    const menu = openSelect(unit);
    await menu.findByRole('option', { name: 'Đơn vị mới trong danh mục' });
    expect(menu.getAllByRole('option')).toHaveLength(4);
    expect(screen.queryByRole('tablist', { name: 'Sheet đơn vị' })).not.toBeInTheDocument();
    expect(unit.closest('[data-work-date-range]')).toContainElement(screen.getByLabelText('Từ ngày'));
    chooseSelect(unit, 'Đơn vị mới trong danh mục');
    expect(unit).toHaveValue('Đơn vị mới trong danh mục');
    expect(screen.getByTestId('location')).toHaveTextContent('unit=%C4%90%C6%A1n+v%E1%BB%8B+m%E1%BB%9Bi+trong+danh+m%E1%BB%A5c');
    await waitFor(() => expect(apiClient.get).toHaveBeenLastCalledWith('/unit-dispatch/sheet-import/report',
      expect.objectContaining({ params: expect.objectContaining({ unit: 'Đơn vị mới trong danh mục', fromDate: '2026-10-01', toDate: '2026-10-17' }) })));
    chooseSelect(unit, 'ALL');
    expect(screen.getByTestId('location')).toHaveTextContent(`?source=production&${datesQuery}`);
    expect(unit).toHaveValue('Tất cả đơn vị');
  });
  it('keeps all filter criteria across source tabs and resets only the criteria', () => {
    showPage('?source=production&unit=CGTC%20AD');
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
    for (const [label, value] of [['Từ ngày', '2026-10-01'], ['Đến ngày', '2026-10-17'], ['Mã xe', 'CHT-BAN-005'], ['Tên xe', 'Xe ban'], ['Tên đội trưởng', 'Nguyễn Văn A'], ['Tên người lái', 'Trần Văn B'], ['Khu vực - Vị trí làm việc', 'AD1'], ['Mã công việc', 'CTMB02'], ['Hạng mục công việc', 'San gạt'], ['Mã nhật ký', '261010009']]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    expect(screen.getByTestId('location')).toHaveTextContent('equipmentCode=CHT-BAN-005');
    fireEvent.click(screen.getByRole('tab', { name: 'Vận chuyển nội bộ' }));
    expect(screen.getByLabelText('Từ ngày')).toHaveValue('2026-10-01');
    expect(screen.getByLabelText('Đến ngày')).toHaveValue('2026-10-17');
    expect(screen.getByLabelText('Mã xe')).toHaveValue('CHT-BAN-005');
    expect(screen.getByLabelText('Tên xe')).toHaveValue('Xe ban');
    expect(screen.getByLabelText('Tên đội trưởng')).toHaveValue('Nguyễn Văn A');
    expect(screen.getByLabelText('Tên người lái')).toHaveValue('Trần Văn B');
    expect(screen.getByLabelText('Khu vực - Vị trí làm việc')).toHaveValue('AD1');
    expect(screen.getByLabelText('Mã công việc')).toHaveValue('CTMB02');
    expect(screen.getByLabelText('Hạng mục công việc')).toHaveValue('San gạt');
    expect(screen.getByLabelText('Mã nhật ký')).toHaveValue('261010009');
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    expect(screen.getByTestId('location')).toHaveTextContent('?source=internal');
    expect(screen.getByLabelText('Mã xe')).toHaveValue('');
  });
  it('validates the date range and recovers when cleared', () => {
    showPage('?source=production&unit=CGTC%20AD&fromDate=2026-10-17&toDate=2026-10-01');
    expect(screen.getByRole('alert')).toHaveTextContent('Đến ngày phải bằng hoặc sau Từ ngày.');
    expect(screen.getByLabelText('Đến ngày')).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('?source=production&unit=CGTC+AD');
  });
  it('zooms only the sheet and clamps the supported range', () => {
    showPage(`?${datesQuery}`);
    const slider = screen.getByRole('slider', { name: 'Tỷ lệ thu phóng sheet' });
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to sheet' }));
    expect(slider).toHaveValue('105');
    expect(screen.getByRole('table').style.zoom).toBe('1.05');
    fireEvent.change(slider, { target: { value: '200' } });
    expect(screen.getByRole('button', { name: 'Phóng to sheet' })).toBeDisabled();
    fireEvent.change(slider, { target: { value: '25' } });
    expect(screen.getByRole('button', { name: 'Thu nhỏ sheet' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại thu phóng 100%' }));
    expect(slider).toHaveValue('100');
    expect(screen.getByRole('table').style.zoom).toBe('1');
  });
  it('zooms with the wheel only inside the sheet, blocks browser zoom and preserves horizontal scrolling', () => {
    showPage(`?source=production&${datesQuery}`);
    const table = screen.getByRole('table');
    const slider = screen.getByRole('slider', { name: 'Tỷ lệ thu phóng sheet' });
    const wheel = (target: Element, deltaY: number, extra: WheelEventInit = {}) => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, ...extra });
      fireEvent(target, event);
      return event;
    };
    expect(wheel(table, -100).defaultPrevented).toBe(true);
    expect(slider).toHaveValue('105'); expect(table.style.zoom).toBe('1.05');
    expect(wheel(table, 100, { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(slider).toHaveValue('100');
    expect(wheel(screen.getByRole('heading', { name: 'Báo cáo ngày tổng hợp' }), -100).defaultPrevented).toBe(false);
    expect(wheel(slider, -100).defaultPrevented).toBe(false);
    expect(wheel(table, 100, { shiftKey: true }).defaultPrevented).toBe(false);
    expect(wheel(table, 0, { deltaX: 100 }).defaultPrevented).toBe(false);
    expect(slider).toHaveValue('100'); expect(document.body.style.getPropertyValue('zoom')).toBe('');
    fireEvent.change(slider, { target: { value: '200' } }); wheel(table, -100);
    expect(slider).toHaveValue('200');
    fireEvent.change(slider, { target: { value: '25' } });
    expect(wheel(table, 100).defaultPrevented).toBe(true); expect(slider).toHaveValue('25');
    fireEvent.click(screen.getByRole('tab', { name: 'Vận chuyển nội bộ' }));
    wheel(screen.getByRole('table'), -100); expect(slider).toHaveValue('30');
  });
  it('attaches wheel zoom when valid dates mount the sheet later', () => {
    showPage();
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-10-27' } });
    fireEvent.wheel(screen.getByRole('table'), { deltaY: -100 });
    expect(screen.getByRole('slider', { name: 'Tỷ lệ thu phóng sheet' })).toHaveValue('105');
  });
  it('pans the sheet with the left mouse button and keeps touch and controls native', () => {
    vi.stubGlobal('PointerEvent', class extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, init: PointerEventInit) { super(type, init); this.pointerId = init.pointerId || 1; this.pointerType = init.pointerType || 'mouse'; }
    });
    showPage(`?${datesQuery}`);
    const sheet = screen.getByRole('region', { name: 'Bảng lệnh điều xe' });
    sheet.setPointerCapture = vi.fn(); sheet.hasPointerCapture = vi.fn().mockReturnValue(true); sheet.releasePointerCapture = vi.fn();
    const pane = sheet.querySelector<HTMLElement>('.data-table-scroll')!;
    pane.scrollLeft = 100; pane.scrollTop = 100;
    fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
    fireEvent.pointerDown(screen.getByRole('columnheader', { name: 'Tên MMTB' }), { button: 0, pointerType: 'mouse', clientX: 100, clientY: 100 });
    fireEvent.pointerMove(sheet, { clientX: 50, clientY: 75 });
    expect(pane.scrollLeft).toBe(150); expect(pane.scrollTop).toBe(125);
    fireEvent.pointerUp(sheet);
    fireEvent.pointerMove(sheet, { clientX: 10, clientY: 10 });
    expect(pane.scrollLeft).toBe(150);
    fireEvent.pointerDown(screen.getByRole('columnheader', { name: 'Tên MMTB' }), { button: 0, pointerType: 'touch', clientX: 100 });
    fireEvent.pointerMove(sheet, { clientX: 0 });
    expect(pane.scrollLeft).toBe(150);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Phóng to sheet' }), { button: 0, pointerType: 'mouse' });
    expect(sheet.setPointerCapture).toHaveBeenCalledTimes(1);
  });
  it('does not mount a table before both dates are valid', () => {
    showPage();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tải trang đang xem' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-01' } });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-10-17' } });
    expect(screen.getByRole('table')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-09-30' } });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
  it('rejects impossible dates supplied through the URL before mounting the sheet', () => {
    showPage('?fromDate=2026-02-31&toDate=2026-03-10');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Ngày báo cáo không hợp lệ.');
  });
  it('exports all filtered rows in the selected date range and preserves page export size', async () => {
    const ready = { id: 'job', state: 'READY' as const, filename: 'Bao-cao.xlsx', bytes: 0, size: 100, rows: 0, sourceConnected: false, downloadToken: 'one-time-token' };
    vi.mocked(createDispatchExport).mockResolvedValue(ready);
    vi.mocked(getDispatchExport).mockResolvedValue({ ...ready, state: 'COMPLETED', bytes: 100 });
    showPage(`?source=production&unit=CGTC%20AD&${datesQuery}`);
    expect(screen.queryByLabelText('Năm tải toàn bộ')).toBeNull();
    expect(screen.getByRole('button', { name: 'Tải toàn bộ' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tải toàn bộ' }));
    await waitFor(() => expect(screen.getByText('Đã gửi file tới trình duyệt.')).toBeInTheDocument(), { timeout: 5000 });
    expect(createDispatchExport).toHaveBeenCalledWith(expect.objectContaining({ source: 'production', scope: 'all', fromDate: '2026-10-01', toDate: '2026-10-17', unit: 'CGTC AD', format: 'compact' }), expect.any(AbortSignal));
    chooseSelect(screen.getByRole('combobox', { name: 'Nội dung Excel' }), 'full');
    expect(startDispatchDownload).toHaveBeenCalledWith('job', 'one-time-token', 'Bao-cao.xlsx');
    chooseSelect(screen.getByRole('combobox', { name: 'Số dòng/trang' }), '100');
    fireEvent.click(screen.getByRole('button', { name: 'Tải trang đang xem' }));
    await waitFor(() => expect(screen.getByText('Đã gửi file tới trình duyệt.')).toBeInTheDocument(), { timeout: 5000 });
    expect(createDispatchExport).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'page', page: 1, pageSize: 100, fromDate: '2026-10-01', toDate: '2026-10-17', format: 'full' }), expect.any(AbortSignal));
  });
  it('cancels the active export and re-enables the download buttons', async () => {
    const job = { id: 'cancel-job', state: 'READY' as const, filename: 'Bao-cao.xlsx', bytes: 0, size: 100, rows: 0, sourceConnected: false, downloadToken: 'one-time-token' };
    vi.mocked(createDispatchExport).mockResolvedValue(job);
    vi.mocked(getDispatchExport).mockResolvedValue({ ...job, state: 'DOWNLOADING' });
    vi.mocked(cancelDispatchExport).mockResolvedValue({ ...job, state: 'CANCELLED' });
    showPage(`?${datesQuery}`);
    fireEvent.click(screen.getByRole('button', { name: 'Tải trang đang xem' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy tải' }));
    expect(await screen.findByText('Đã hủy tải file.')).toBeInTheDocument();
    expect(cancelDispatchExport).toHaveBeenCalledWith('cancel-job');
    expect(screen.getByRole('button', { name: 'Tải trang đang xem' })).toBeEnabled();
  });
});

it('shows connected Excel results, importer and zeros in the production sheet', async () => {
  const sourceValues = Array<string | number | null>(23).fill(null); sourceValues[0] = 'Bộ phận nguồn'; sourceValues[4] = '120 HP'; sourceValues[6] = 'Gầu'; sourceValues[7] = 'TB-01'; sourceValues[17] = 999; sourceValues[20] = 0;
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { rows: [{ id: 'EXCEL-1', enteredBy: 'Thái Cao Lưu', source: 'Import Excel', unitName: 'DP1', importSource: { format: 'BCN23', fileName: 'bcn.xlsx', sheetName: '0.BCN', rowNumber: 7, values: sourceValues }, values: { workDate: '2026-10-10', equipmentCode: 'XE-01', jobName: 'San gạt', actualOutput: 0, notes: 'Ghi chú từ file' } }] } });
  showPage(`?source=production&${datesQuery}`);
  expect(await screen.findByText('XE-01')).toBeInTheDocument();
  expect(screen.queryByText('Chưa kết nối · Điều xe sản xuất')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  const cells = within(screen.getByText('XE-01').closest('tr')!).getAllByRole('cell');
  expect(cells).toHaveLength(24);
  expect(cells[4]).toHaveTextContent('TB-01 · Gầu');
  expect(cells[14]).toHaveTextContent('—'); expect(cells[15]).toHaveTextContent('—');
  expect(cells[16]).toHaveTextContent('0');
  expect(cells[22]).toHaveTextContent('Ghi chú từ file');
  expect(cells[22]).not.toHaveTextContent('bcn.xlsx');
  fireEvent.click(screen.getByRole('button', { name: 'Đối chiếu XE-01' }));
  expect(screen.getByText('Thái Cao Lưu')).toBeInTheDocument();
  expect(screen.getByText('bcn.xlsx')).toBeInTheDocument();
  expect(screen.getByText('0.BCN · Dòng 7')).toBeInTheDocument();
  expect(screen.getByText('Bộ phận nguồn')).toBeInTheDocument();
  expect(screen.getByText('120 HP')).toBeInTheDocument();
});

it('shows new orders immediately with Vietnamese status and separate plan, driver and manager figures in both table views', async () => {
  const entry = (enteredBy: string, quantity: number, hours: number) => ({ enteredBy, enteredAt: '2026-10-27T03:00:00Z', status: 'DRAFT', values: { actualOutput: quantity, actualHours: hours, idleHours: 1, outputUnit: 'm3' } });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { rows: [{ id: 'DISPATCH-427', orderCode: 'LDX-TEST-427', status: 'ASSIGNED', workOrderStatus: 'ASSIGNED', enteredBy: '', source: 'Lệnh trên phần mềm', unitName: 'XN Chuối DP1', values: { workDate: '2026-10-27', equipmentName: 'Máy đào mẫu', operatorName: 'Tài xế 1', jobName: 'Đào đất' }, comparison: { planned: entry('Người lập', 20, 7), driver: entry('Người lái', 0, 6), manager: entry('Người quản lý', 19, 7), driverHistoryMissing: false, startAt: '2026-10-27T02:00:00Z', endAt: '2026-10-27T10:00:00Z', reviewedAt: null, reviewedBy: null } }] } });
  showPage(`?source=production&${datesQuery}`);
  expect(await screen.findByRole('button', { name: 'Đối chiếu LDX-TEST-427' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  const resultCells = within(screen.getByRole('button', { name: 'Đối chiếu LDX-TEST-427' }).closest('tr')!).getAllByRole('cell');
  expect(resultCells).toHaveLength(24);
  expect(resultCells.slice(14, 17).map(cell => cell.textContent)).toEqual(['20', '0', '19Chưa xác nhận']);
  expect(resultCells[17]).toHaveTextContent('7');
  fireEvent.click(screen.getByRole('button', { name: 'Đối chiếu LDX-TEST-427' }));
  expect(screen.getByText('Trạng thái lệnh:').closest('p')).toHaveTextContent('Đã phân công');
  const compare = within(screen.getByRole('table', { name: 'Đối chiếu dự kiến, tài xế và nhân sự quản lý' }));
  expect(compare.getByRole('columnheader', { name: 'Tài xế nhập' })).toBeInTheDocument();
  expect(compare.getByText('Người lái')).toBeInTheDocument();
  expect(compare.getByText('Người quản lý')).toBeInTheDocument();
  const quantity = compare.getByText('Khối lượng').closest('tr')!;
  expect(within(quantity).getAllByRole('cell').map(cell => cell.textContent)).toEqual(['20', '0', '19']);
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
  expect(screen.getByRole('button', { name: 'Đối chiếu LDX-TEST-427' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Khối lượng thực tế' })).toBeInTheDocument();
});

it('calculates working hours without treating driver output as manager results or inventing missing rest hours', () => {
  const row: DispatchReportRow = { id: '1', source: 'Lệnh trên phần mềm', enteredBy: '', unitName: 'DP1', values: { actualOutput: 12, notes: '' }, comparison: {
    planned: { values: { actualOutput: 20, idleHours: 2 }, enteredBy: 'Lập lệnh', enteredAt: null, status: 'PLANNED' },
    driver: { values: { actualOutput: 0, idleHours: 0 }, enteredBy: 'Tài xế', enteredAt: null, status: 'SUBMITTED_ON_TIME' }, manager: null,
    driverHistoryMissing: false, startAt: '2026-10-27T15:00:00Z', endAt: '2026-10-28T01:00:00Z', implementName: null, reviewedAt: null, reviewedBy: null,
  } };
  expect(productionReportValues(row)).toMatchObject({ plannedOutput: 20, driverOutput: 0, actualOutput: null, actualHours: 10, idleHours: 0, notes: '' });
  row.comparison!.driver = null;
  expect(productionReportValues(row).actualHours).toBe(8);
  row.comparison!.planned.values.idleHours = null;
  expect(productionReportValues(row).actualHours).toBeNull();
  row.comparison!.planned.values.idleHours = 11;
  expect(productionReportValues(row).actualHours).toBeNull();
  row.comparison!.planned.values.idleHours = 0;
  row.comparison!.endAt = row.comparison!.startAt;
  expect(productionReportValues(row).actualHours).toBe(0);
});

it('keeps dates and criteria when filtering by unit with the keyboard and requires complete dates for downloads', async () => {
  showPage('?unit=CGTC+AD&fromDate=2026-11-15&toDate=2026-11-16&equipmentCode=XE01');
  const active = screen.getByRole('combobox', { name: 'Đơn vị' });
  await waitFor(() => expect(active).toHaveValue('CGTC AD'));
  openSelect(active);
  fireEvent.change(active, { target: { value: 'Tất cả' } });
  fireEvent.keyDown(active, { key: 'Enter' });
  expect(active).toHaveValue('Tất cả đơn vị');
  expect(screen.getByTestId('location')).toHaveTextContent('fromDate=2026-11-15');
  expect(screen.getByTestId('location')).toHaveTextContent('equipmentCode=XE01');
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '' } });
  expect(screen.getByRole('button', { name: 'Tải toàn bộ' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Tải trang đang xem' })).toBeDisabled();
});
