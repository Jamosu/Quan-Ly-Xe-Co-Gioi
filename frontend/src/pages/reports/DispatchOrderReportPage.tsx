import { PhoneDisclosure } from '../../components/common/PhoneDisclosure';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { SelectText } from '../../components/common/SelectText';
import { apiClient } from '../../api/client';
import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Loader2, Minus, Plus } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { ExcelExportElapsedTime } from '../../components/common/ExcelExportButton';
import { canUseScreen } from '../../store/usePermissions';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { DispatchComparisonModal } from './DispatchComparisonModal';
import './DispatchOrderReportPage.css';
import {
  DISPATCH_REPORT_FIELDS, DISPATCH_REPORT_SOURCES, PRODUCTION_REPORT_FIELDS, productionReportValues,
  DispatchReportSource, DispatchReportRow,
} from '../../utils/dispatchOrderReport';
import { cancelDispatchExport, createDispatchExport, DispatchExportProgress, getDispatchExport, startDispatchDownload } from '../../api/dispatchReportApi';

const textFilters = [
  { key: 'equipmentCode', label: 'Mã xe' },
  { key: 'equipmentName', label: 'Tên xe' },
  { key: 'teamLeaderName', label: 'Tên đội trưởng' },
  { key: 'operatorName', label: 'Tên người lái' },
  { key: 'workLocation', label: 'Khu vực - Vị trí làm việc' },
  { key: 'jobCode', label: 'Mã công việc' },
  { key: 'jobName', label: 'Hạng mục công việc' },
  { key: 'diaryCode', label: 'Mã nhật ký' },
] as const;
const filterKeys = ['fromDate', 'toDate', ...textFilters.map(field => field.key)];
const ZOOM_STEP = 5;
const detailFields = new Set(['implementName', 'plannedOutput', 'driverOutput']);
const productionMainColumns = [0, ...PRODUCTION_REPORT_FIELDS.flatMap(({ key }, index) => detailFields.has(key) ? [] : [index + 1]), PRODUCTION_REPORT_FIELDS.length + 1];
const transportMainColumns = [0, 1, 2, 4, 6, 8, 20];
const sheetHeadings: Record<string, string> = {
  meterStart: 'Bắt đầu', meterEnd: 'Kết thúc', actualOutput: 'Khối lượng thực tế',
  actualHours: 'Số giờ thực tế', idleHours: 'Số giờ không hoạt động',
};
const sheetColumnWidths: Record<string, number> = {
  stt: 30, workDate: 88, equipmentName: 142, equipmentCode: 106, implementName: 142, operatorName: 128,
  teamLeaderName: 128, workLocation: 144, jobCode: 82, jobName: 176, meterStart: 58, meterEnd: 58,
  operatingTotal: 80, outputUnit: 44, plannedOutput: 86, driverOutput: 92, actualOutput: 90, actualHours: 67,
  idleHours: 70, fuelRate: 82, standardFuel: 84, receivedFuel: 80, notes: 150, diaryCode: 100, enteredBy: 112,
};
const sheetColumnStyle = (field: string) => ({ '--report-column-width': `${sheetColumnWidths[field]}px` }) as React.CSSProperties;
const validReportDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const DispatchOrderReportPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const source = DISPATCH_REPORT_SOURCES.find(item => item.id === (params.get('source') || 'production')) || DISPATCH_REPORT_SOURCES[0];
  const requestedUnit = params.get('unit');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [reportRows, setReportRows] = useState<DispatchReportRow[]>([]);
  const [comparisonId, setComparisonId] = useState<string | null>(null);
  const comparison = reportRows.find(row => row.id === comparisonId);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [availableUnits, setAvailableUnits] = useState<string[] | null>(null);
  const unitChoices = availableUnits || [];
  const unit = requestedUnit && (availableUnits === null || unitChoices.includes(requestedUnit)) ? requestedUnit : 'ALL';
  const [zoom, setZoom] = useState(100);
  const sheetRef = useRef<HTMLElement>(null);
  const [exportFormat, setExportFormat] = useState<'compact' | 'full'>('compact');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportProgress, setExportProgress] = useState<DispatchExportProgress | null>(null);
  const [viewPagination, setViewPagination] = useState({ page: 1, pageSize: 30, total: 0 });
  const exportRequest = useRef<AbortController | null>(null);
  useEffect(() => () => exportRequest.current?.abort(), []);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ pane: HTMLElement; x: number; y: number; left: number; top: number } | null>(null);
  const [error, setError] = useState('');
  const production = source.id === 'production';
  const fields = production ? PRODUCTION_REPORT_FIELDS : DISPATCH_REPORT_FIELDS;
  const columnCount = fields.length + 2;
  const fromDate = params.get('fromDate') || '';
  const toDate = params.get('toDate') || '';
  const invalidDateValue = !!fromDate && !validReportDate(fromDate) || !!toDate && !validReportDate(toDate);
  const invalidDates = invalidDateValue || !!fromDate && !!toDate && fromDate > toDate;
  const hasDateRange = !!fromDate && !!toDate && !invalidDates;
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.data-table-scroll') || event.shiftKey || !event.deltaY) return;
      event.preventDefault();
      event.stopPropagation();
      setZoom(value => Math.max(25, Math.min(200, value + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP))));
    };
    // A non-passive listener also prevents Ctrl+wheel from zooming the browser.
    sheet.addEventListener('wheel', wheel, { passive: false });
    return () => sheet.removeEventListener('wheel', wheel);
  }, [hasDateRange, source.id]);
  const hasFilters = filterKeys.some(key => params.get(key));
  useEffect(() => {
    const refresh = () => setRefreshKey(value => value + 1);
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, []);
  useEffect(() => {
    if (!production) { setReportRows([]); return; }
    const controller = new AbortController(); setReportRows([]); setComparisonId(null); setReportLoading(true); setReportError('');
    const contextDate = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    apiClient.get('/unit-dispatch/sheet-import/report', { signal: controller.signal, params: { sortDirection, source: 'production', scope: 'page', fromDate: hasDateRange ? fromDate : contextDate, toDate: hasDateRange ? toDate : contextDate, unit: hasDateRange ? unit : 'ALL', page: 1, pageSize: hasDateRange ? 200 : 15, ...Object.fromEntries(textFilters.map(field => [field.key, params.get(field.key) || undefined])) } }).then(response => {
      if (!controller.signal.aborted) { const data = response.data.data ?? response.data; setReportRows(hasDateRange ? data.rows : []); setAvailableUnits(data.availableUnits || []); }
    }).catch(() => { if (!controller.signal.aborted) { setReportRows([]); setReportError('Không tải được dữ liệu báo cáo. Hãy thử lại.'); } }).finally(() => { if (!controller.signal.aborted) setReportLoading(false); });
    return () => controller.abort();
  }, [production, hasDateRange, unit, params.toString(), refreshKey, sortDirection]);
  const changeFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };
  const clearFilters = () => {
    const next = new URLSearchParams(params);
    filterKeys.forEach(key => next.delete(key));
    setParams(next, { replace: true });
  };
  const changeSource = (id: DispatchReportSource) => {
    const next = new URLSearchParams(params);
    next.set('source', id);
    next.delete('unit');
    setParams(next);
    setError('');
  };
  const changeUnit = (value: string) => {
    const next = new URLSearchParams(params);
    if (value === 'ALL') next.delete('unit'); else next.set('unit', value);
    setParams(next);
    setError('');
  };
  const download = async (scope: 'all' | 'page') => {
    if (exportBusy || !canUseScreen('reports', 'export') || !hasDateRange) return;
    const controller = new AbortController(); exportRequest.current = controller;
    setExportBusy(true); setExportProgress(null); setError('');
    try {
      const ticket = await createDispatchExport({ sortDirection, source: source.id, scope, fromDate, toDate, unit: production ? unit : 'ALL', page: viewPagination.page, pageSize: viewPagination.pageSize,
        ...(production ? { format: exportFormat } : {}),
        ...Object.fromEntries(textFilters.map(field => [field.key, params.get(field.key) || undefined])),
      }, controller.signal);
      let progress: DispatchExportProgress = ticket;
      let started = false;
      const readyDeadline = Date.now() + 60_000;
      while (!controller.signal.aborted) {
        setExportProgress(progress);
        if (progress.state === 'COMPLETED' || progress.state === 'CANCELLED') break;
        if (progress.state === 'FAILED') throw new Error(progress.error || 'Không tải được file.');
        if (progress.state === 'READY') {
          if (!started) { startDispatchDownload(ticket.id, ticket.downloadToken, ticket.filename); started = true; }
          else if (Date.now() > readyDeadline) { await cancelDispatchExport(ticket.id); throw new Error('Trình duyệt chưa bắt đầu tải. Vui lòng cho phép tải file và thử lại.'); }
        }
        await new Promise(resolve => window.setTimeout(resolve, 1000));
        if (!controller.signal.aborted) progress = await getDispatchExport(ticket.id, controller.signal);
      }
    } catch (failure: any) {
      if (!controller.signal.aborted) setError(failure?.response?.data?.message || (failure?.message?.startsWith('Trình duyệt') ? failure.message : 'Không tải được file Excel. Vui lòng thử lại.'));
    } finally {
      if (!controller.signal.aborted) setExportBusy(false);
    }
  };
  const cancelDownload = async () => {
    if (!exportProgress?.id) return;
    exportRequest.current?.abort();
    try { setExportProgress(await cancelDispatchExport(exportProgress.id)); }
    catch { setError('Không hủy được phiên tải file. Vui lòng kiểm tra trình quản lý tải xuống.'); }
    finally { setExportBusy(false); }
  };
  const fieldHeader = (index: number, rowSpan = 3) => {
    const field = fields[index];
    return <th key={field.key} scope="col" rowSpan={rowSpan} data-field={field.key} style={sheetColumnStyle(field.key)}
      aria-sort={field.key === 'workDate' && production ? sortDirection === 'asc' ? 'ascending' : 'descending' : undefined}>
      {sheetHeadings[field.key] ?? field.label}
    </th>;
  };
  const startDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.pointerType !== 'mouse') return;
    const target = event.target as HTMLElement;
    const pane = target.closest<HTMLElement>('.data-table-scroll');
    if (!pane || target.closest('button, input, select, textarea, a')) return;
    drag.current = { pane, x: event.clientX, y: event.clientY, left: pane.scrollLeft, top: pane.scrollTop };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    setDragging(true);
  };
  const moveDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    const start = drag.current;
    start.pane.scrollLeft = start.left + start.x - event.clientX;
    start.pane.scrollTop = start.top + start.y - event.clientY;
  };
  const endDrag = (event: React.PointerEvent<HTMLElement>) => {
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">Báo cáo ngày tổng hợp</h1>
    <div role="tablist" aria-label="Nguồn lệnh điều xe" className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3">
      {DISPATCH_REPORT_SOURCES.map(item => <button key={item.id} type="button" role="tab" id={`dispatch-tab-${item.id}`} aria-controls="dispatch-report-panel" aria-selected={source.id === item.id}
        onClick={() => changeSource(item.id)} className={`rounded-xl px-4 py-2.5 text-sm font-bold ${source.id === item.id ? 'bg-emerald-800 text-white' : 'bg-slate-50 text-slate-600 hover:bg-emerald-50'}`}>{item.label}</button>)}
    </div>
    <section id="dispatch-report-panel" role="tabpanel" aria-labelledby={`dispatch-tab-${source.id}`} className="min-w-0 space-y-4">
      {!production && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-bold">Chưa kết nối · {source.label}</p>
        <p className="mt-1">Chưa kết nối nguồn lệnh. Có thể tải mẫu.</p>
        {production && <p className="mt-1">Các đơn vị dùng chung danh sách lệnh sản xuất.</p>}
      </div>}
      {reportError && <p role="alert" className="text-red-700">{reportError}</p>}
      <ListToolbar
    search={<div data-work-date-range className={`grid min-w-0 grid-cols-2 gap-2 ${production ? 'lg:grid-cols-3' : ''}`}>
      <label className="min-w-0 text-xs font-semibold text-slate-600">
        Từ ngày
        <input type="date" aria-label="Từ ngày" value={fromDate} aria-invalid={invalidDates} onChange={event => changeFilter('fromDate', event.target.value)} className="mt-1 block w-full min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal" />
      </label>
      <label className="min-w-0 text-xs font-semibold text-slate-600">
        Đến ngày
        <input type="date" aria-label="Đến ngày" value={toDate} aria-invalid={invalidDates} onChange={event => changeFilter('toDate', event.target.value)} className="mt-1 block w-full min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal" />
      </label>
      {production && <label className="col-span-2 min-w-0 text-xs font-semibold text-slate-600 lg:col-span-1">
        Đơn vị
        <SelectText aria-label="Đơn vị" value={unit} onChange={changeUnit} placeholder="Tất cả đơn vị"
          className="mt-1 block w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal">
          <option value="ALL">Tất cả đơn vị</option>
          {unitChoices.map(name => <option key={name} value={name}>{name}</option>)}
        </SelectText>
      </label>}
    </div>}
    filters={<>
      {textFilters.map(field => <label key={field.key} className="min-w-0 text-xs font-semibold text-slate-600">{field.label}<input type="search" inputMode={field.key === 'diaryCode' ? 'numeric' : undefined} aria-label={field.label} value={params.get(field.key) || ''} onChange={event => changeFilter(field.key, event.target.value)} placeholder={`Nhập ${field.label.toLocaleLowerCase('vi-VN')}…`} className="mt-1 block w-full min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal" /></label>)}
      <Button type="button" size="sm" variant="ghost" disabled={!hasFilters} onClick={clearFilters}>Xóa bộ lọc</Button>
    </>}
    actions={<>
      <PhoneDisclosure label="Tải Excel">
        <div className="flex max-w-full flex-wrap items-end gap-2">
        {production && <label className="text-xs font-semibold text-slate-600">Nội dung Excel<SelectText aria-label="Nội dung Excel" value={exportFormat} disabled={exportBusy} onChange={value => setExportFormat(value as 'compact' | 'full')} className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal"><option value="compact">Bảng 23 cột</option><option value="full">Bản đầy đủ 80 cột</option></SelectText></label>}
        <Button type="button" icon={<Download className="h-4 w-4" />} disabled={!canUseScreen('reports', 'export') || !hasDateRange || exportBusy} onClick={() => void download('all')}>Tải toàn bộ</Button>
        <Button type="button" variant="outline" icon={<Download className="h-4 w-4" />} disabled={!canUseScreen('reports', 'export') || !hasDateRange || exportBusy} onClick={() => void download('page')}>Tải trang đang xem</Button>
        </div>
      </PhoneDisclosure>
    </>}
  >{invalidDates && <p role="alert" className="text-sm text-rose-700">{invalidDateValue ? 'Ngày báo cáo không hợp lệ.' : 'Đến ngày phải bằng hoặc sau Từ ngày.'}</p>}</ListToolbar>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {(exportBusy || exportProgress) && <div role="region" className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" aria-label="Tiến trình tải Excel">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="flex flex-wrap items-center gap-2 font-semibold">{exportBusy && <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}<span role="status">{exportBusy ? exportProgress?.state === 'DOWNLOADING' ? 'Đang tải file…' : 'Đang chuẩn bị file…' : exportProgress?.state === 'COMPLETED' ? 'Đã gửi file tới trình duyệt.' : exportProgress?.state === 'CANCELLED' ? 'Đã hủy tải file.' : 'Phiên tải đã kết thúc.'}</span>{exportBusy && <ExcelExportElapsedTime />}</p>{exportBusy && exportProgress?.id && <Button type="button" size="sm" variant="outline" onClick={() => void cancelDownload()}>Hủy tải</Button>}</div>
        {exportProgress && <><p className="break-words text-xs">{exportProgress.filename}</p><progress aria-label="Tiến trình tải Excel" max={100} value={exportProgress.size ? Math.min(100, exportProgress.bytes / exportProgress.size * 100) : undefined} className="h-2 w-full accent-emerald-700" /><p className="text-xs">{(exportProgress.bytes / 1024 / 1024).toFixed(2)} / {exportProgress.size ? (exportProgress.size / 1024 / 1024).toFixed(2) : '—'} MB</p>{!exportProgress.sourceConnected && <p className="text-xs">Tệp chỉ có mẫu do nguồn lệnh chưa kết nối.</p>}</>}
        <p className="text-xs">Tối đa 10 GB/file · File được tải trực tiếp qua trình quản lý tải xuống.</p>
      </div>}
      {hasDateRange ? <section ref={sheetRef} className={`dispatch-report-excel rounded-xl border border-slate-300 bg-white ${dragging ? 'dispatch-report-dragging' : ''}`} aria-label="Bảng lệnh điều xe"
        onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={() => { drag.current = null; setDragging(false); }}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300 p-4"><div><h2 className="text-sm font-bold text-slate-900">{production ? `Điều xe sản xuất · ${unit === 'ALL' ? 'Tất cả đơn vị' : unit}` : source.label}</h2>
          <p className="mt-1 text-xs text-slate-500">{production ? `${reportRows.length} lệnh / dòng kết quả · Bấm mã MMTB để xem chi tiết` : 'Chưa có dữ liệu'}.<span className="hidden md:inline"> Lăn chuột trong bảng để thu/phóng · Shift + lăn để cuộn ngang · Giữ chuột trái và kéo để lướt bảng.</span></p>
        </div><div role="group" aria-label="Thu phóng sheet" className="flex max-w-full flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" aria-label="Thu nhỏ sheet" disabled={zoom <= 25} onClick={() => setZoom(value => Math.max(25, value - ZOOM_STEP))} icon={<Minus className="h-3.5 w-3.5" />} />
          <input type="range" aria-label="Tỷ lệ thu phóng sheet" min={25} max={200} step={ZOOM_STEP} value={zoom} onChange={event => setZoom(Number(event.target.value))} className="w-24 accent-emerald-800" />
          <Button type="button" variant="outline" size="sm" aria-label="Phóng to sheet" disabled={zoom >= 200} onClick={() => setZoom(value => Math.min(200, value + ZOOM_STEP))} icon={<Plus className="h-3.5 w-3.5" />} />
          <output aria-live="polite" className="w-10 text-center text-xs font-bold text-slate-700">{zoom}%</output>
          <Button type="button" variant="ghost" size="sm" aria-label="Đặt lại thu phóng 100%" onClick={() => setZoom(100)}>100%</Button>
        </div>
        </div>
        <ResponsiveTable sortDirection={sortDirection} onSortDirectionChange={setSortDirection} key={`${source.id}-${unit}`}
          primaryColumns={production ? productionMainColumns : transportMainColumns} className="w-full text-xs"
          aria-label={`Lệnh điều xe · ${source.label}`} tabIndex={0} style={{ zoom: zoom / 100 }} onPaginationChange={setViewPagination}>
          <thead>
            <tr>
              <th scope="col" rowSpan={3} data-field="stt" style={sheetColumnStyle('stt')}>STT</th>
              {fields.slice(0, production ? 9 : 8).map((_, index) => fieldHeader(index))}
              <th scope="colgroup" colSpan={2} rowSpan={2}>Chỉ số đồng hồ giờ/km</th>
              {fieldHeader(production ? 11 : 10)}
              <th scope="colgroup" colSpan={production ? 6 : 4}>Năng suất hoạt động</th>
              <th scope="colgroup" colSpan={3}>Quản trị nhiên liệu</th>
              {fieldHeader(production ? 21 : 18)}
              {production ? <th scope="col" rowSpan={3} data-field="diaryCode" style={sheetColumnStyle('diaryCode')}>Mã nhật ký</th>
                : <th scope="col" rowSpan={3} data-field="enteredBy" style={sheetColumnStyle('enteredBy')}>User nhập</th>}
            </tr>
            <tr>
              {(production ? [12, 13, 14, 15, 16, 17] : [11, 12, 13, 14]).map(index => fieldHeader(index, 2))}
              <th scope="colgroup" colSpan={2}>Định mức nhiên liệu tiêu hao (l)</th>
              {fieldHeader(production ? 20 : 17, 2)}
            </tr>
            <tr>{(production ? [9, 10, 18, 19] : [8, 9, 15, 16]).map(index => fieldHeader(index, 1))}</tr>
            <tr className="dispatch-report-column-numbers" aria-hidden="true">{Array.from({ length: columnCount }, (_, index) => <td key={index} />)}</tr>
          </thead>
          <tbody>
            {production && reportRows.map((row, index) => {
              const values = productionReportValues(row);
              return <tr key={row.id}>
                <td data-field="stt" style={sheetColumnStyle('stt')}>{row.sequence ?? index + 1}</td>
                {fields.map(field => <td key={field.key} data-field={field.key} style={sheetColumnStyle(field.key)}>
                  {field.key === 'equipmentCode' ? <button type="button" className="font-semibold text-emerald-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-2" aria-label={`${row.fleetDiary ? 'Xem nhật ký' : 'Đối chiếu'} ${row.orderCode || row.values.equipmentCode || row.id}`} onClick={() => setComparisonId(row.id)}>{values[field.key] || row.orderCode || 'Xem chi tiết'}</button>
                    : field.key === 'workDate' && typeof values.workDate === 'string' && validReportDate(values.workDate)
                      ? <time dateTime={values.workDate}>{values.workDate.split('-').reverse().join('/')}</time> : values[field.key] ?? '—'}
                  {field.key === 'actualOutput' && values.actualOutput != null && <small className="dispatch-report-source mt-1 block text-slate-500">{row.comparison ? row.comparison.reviewedAt ? 'Đã xác nhận' : 'Chưa xác nhận' : row.source}</small>}
                </td>)}
                <td data-field="diaryCode" style={sheetColumnStyle('diaryCode')}>{row.fleetDiary?.displayCode ? <button type="button" className="font-semibold text-emerald-800 underline underline-offset-2" aria-label={`Xem mã nhật ký ${row.fleetDiary.displayCode}`} onClick={() => setComparisonId(row.id)}>{row.fleetDiary.displayCode}</button> : '—'}</td>
              </tr>;
            })}
            {!reportRows.length && <tr><td colSpan={columnCount} className="dispatch-report-empty-message">{invalidDates ? 'Vui lòng chọn lại khoảng ngày hợp lệ.' : reportLoading ? 'Đang tải dữ liệu…' : production ? 'Không có kết quả trong bộ lọc đã chọn' : 'Chưa có dữ liệu từ phần mềm kết nối'}</td></tr>}
          </tbody>
        </ResponsiveTable>
      </section> : <p className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Chọn đủ Từ ngày và Đến ngày hợp lệ để xem bảng.</p>}
    </section>
    {comparison && <DispatchComparisonModal row={comparison} onClose={() => setComparisonId(null)} />}
  </div>;
};
