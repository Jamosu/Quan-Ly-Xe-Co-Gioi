import { fleetOperatingLabels } from '../../utils/fleetSummary';
import { ArrowLeftRight, ClipboardCheck, Download, LayoutDashboard, Settings, Truck, Wrench } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarRange, SlidersHorizontal } from 'lucide-react';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { ExcelExportButton } from '../../components/common/ExcelExportButton';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { FleetReportComparisonButton } from '../../components/fleet/FleetReportComparisonButton';
import { ReportExcelScope, ReportExportContext } from '../../utils/fleetReportExcel';
import { FleetTransferHistory } from '../../components/fleet/FleetTransferHistory';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, usePermissions } from '../../store/usePermissions';
import { FleetReport, FleetReportRow, getFleetReport, ReportCategory, ReportPeriod } from '../../api/fleetReportApi';
import { driverManagementApi } from '../../api/driverManagementApi';
import { currentServiceVehicles, exportFleetReport, REPORT_LABELS, reportDate, reportGroup, reportStatus } from '../../utils/fleetReportExcel';
import { ComparisonUnit, FleetComparisonCharts, FleetTimeCharts } from './FleetReportCharts';
import { FleetReportExceptions } from './FleetReportExceptions';
import { periodFor } from '../../../../backend/src/fleet-operations/work-exceptions.rules';

const categories = Object.keys(REPORT_LABELS) as ReportCategory[];
const tabs = { overview: LayoutDashboard, vehicles: Truck, repairs: Wrench, maintenance: Settings, inspections: ClipboardCheck, transfers: ArrowLeftRight };
const events = [
  { key: 'repair', category: 'repairs', label: 'Hư hỏng / Sửa chữa', unit: 'phiếu', color: '#e05265' },
  { key: 'maintenance', category: 'maintenance', label: 'Bảo dưỡng', unit: 'phiếu', color: '#e79a18' },
  { key: 'inspection', category: 'inspections', label: 'Kiểm định', unit: 'xe', color: '#0284c7' },
  { key: 'transfer', category: 'transfers', label: 'Điều chuyển', unit: 'lượt', color: '#8561ce' },
] as const;
const periodNames = { day: 'Ngày', week: 'Tuần', month: 'Tháng', year: 'Năm', custom: 'Tùy chọn' };
const uniqueVehicles = (rows: FleetReportRow[]) => new Set(rows.map(r => r.vehicleId)).size;
const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);


export const CrossKLHReportPage: React.FC = () => {
  useFleetStatusCatalog(state => state.names);
  const klh = useAppStore(s => s.selectedKLH);
  const region = useAppStore(s => s.selectedRegion);
  const unit = useAppStore(s => s.selectedManagementUnit);
  const userId = useAppStore(s => s.currentUser?.id);
  const groupId = usePermissions(s => s.access?.groupId);
  const canExport = usePermissions(() => canUsePath('/bao-cao/so-sanh-klh', 'export'));
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [anchor, setAnchor] = useState(today);
  const [startDate, setStartDate] = useState(() => `${today().slice(0, 8)}01`);
  const [endDate, setEndDate] = useState(today);
  const range = period === 'custom' ? { from: startDate, to: endDate }
    : period === 'day' ? { from: anchor, to: anchor }
    : period === 'year' ? { from: `${anchor.slice(0, 4)}-01-01`, to: `${anchor.slice(0, 4)}-12-31` }
    : periodFor(anchor, period === 'week' ? 'WEEK' : 'MONTH');
  const rangeError = !range.from || !range.to ? 'Vui lòng chọn đủ Từ ngày và Đến ngày.'
    : range.from > range.to ? 'Đến ngày phải bằng hoặc sau Từ ngày.' : '';
  const [reportTab, setReportTab] = useState<'overview' | ReportCategory>('overview');
  const [showFilters, setShowFilters] = useState(false);
  const overview = reportTab === 'overview';
  const category = overview ? 'vehicles' : reportTab;
  const [report, setReport] = useState<FleetReport | null>(null);
  const [units, setUnits] = useState<ComparisonUnit[] | null>(null);
  const [unitError, setUnitError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<FleetReportRow | null>(null);
  const [inspectionScope, setInspectionScope] = useState('all');
  const [serviceScope, setServiceScope] = useState<'current' | 'period'>('current');
  useEffect(() => {
    const controller = new AbortController();
    setUnits(null);
    setUnitError(false);
    void driverManagementApi.getUnits({ status: 'ACTIVE' }, controller.signal).then(
      rows => {
        if (!controller.signal.aborted) setUnits(rows.map(({ id, name, code }) => ({ id, name, code })));
      },
      () => { if (!controller.signal.aborted) setUnitError(true); },
    );
    return () => controller.abort();
  }, [klh, region, unit, userId, groupId, refresh]);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const overviewHeading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const selectTab = (tab: 'overview' | ReportCategory) => {
    focusHeading.current = true;
    setReportTab(tab);
    setSelected(null);
  };
  const openDetails = (tab: ReportCategory) => {
    if (tab === 'repairs' || tab === 'maintenance') setServiceScope('period');
    if (tab === 'inspections') setInspectionScope('period');
    setShowFilters(false);
    selectTab(tab);
  };
  useEffect(() => {
    if (focusHeading.current) {
      focusHeading.current = false;
      (overview ? overviewHeading : detailHeading).current?.focus();
    }
  }, [overview, reportTab]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setReport(null); setSelected(null);
    if (rangeError) {
      setError(rangeError);
      setLoading(false);
      return () => controller.abort();
    }
    getFleetReport(period, anchor, klh, controller.signal, { startDate, endDate }, region === 'ALL' ? undefined : region).then(data => { if (!controller.signal.aborted) setReport(data); })
      .catch(() => { if (!controller.signal.aborted) setError('Không tải được báo cáo. Vui lòng thử lại.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [period, anchor, startDate, endDate, klh, region, unit, userId, groupId, refresh, rangeError]);
  useEffect(() => {
    const reload = () => setRefresh(n => n + 1);
    window.addEventListener('thaco_refresh_current_page', reload);
    return () => window.removeEventListener('thaco_refresh_current_page', reload);
  }, []);
  const isService = category === 'repairs' || category === 'maintenance';
  const currentService = isService && serviceScope === 'current';
  const rows = (report ? currentService ? currentServiceVehicles(report, category) : report[category] : []).filter(r => category !== 'inspections' || inspectionScope === 'all' || r.inPeriod);
  const viewScope: ReportExcelScope = category === 'vehicles' || currentService || category === 'inspections' && inspectionScope === 'all' ? 'current' : 'period';
  const filteredRef = useRef<{ rows: FleetReportRow[]; filters: string }>({ rows: [], filters: '' });
  const captureFilteredRows = useCallback((filtered: FleetReportRow[], filters: { searchTerm: string; fieldFilters: Record<string, string> }) => {
    const active = Object.fromEntries(Object.entries(filters.fieldFilters).filter(([, value]) => value).sort(([a], [b]) => a.localeCompare(b)));
    filteredRef.current = { rows: filtered, filters: filters.searchTerm || Object.keys(active).length ? JSON.stringify({ search: filters.searchTerm, fields: active }) : '' };
  }, []);
  const exportContext = (filters = ''): ReportExportContext => ({ complexCode: klh, filters, inspectionScope: category === 'inspections' ? inspectionScope : undefined });
  const getComparisonSnapshot = () => ({ rows: filteredRef.current.rows, context: exportContext(filteredRef.current.filters) });
  const exportFullReport = (reportCategory: ReportCategory) => {
    if (report) exportFleetReport(report, reportCategory, report[reportCategory], 'all', { complexCode: klh, inspectionScope: reportCategory === 'inspections' ? 'all' : undefined });
  };
  const bucket = report?.bucket ?? (period === 'year' ? 'month' : 'day');
  const summary = report?.summary || [];
  const statusSeries = [
    { key: 'active', label: 'Sẵn sàng / Vận hành', color: '#13956f' }, { key: 'repair', label: 'Hư hỏng / Sửa chữa', color: '#e05265' },
    { key: 'maintenance', label: 'Bảo dưỡng', color: '#e79a18' }, { key: 'workshop', label: fleetOperatingLabels.WORKSHOP, color: '#0369a1' }, { key: 'stopped', label: 'Tạm dừng', color: '#64748b' }, { key: 'liquidated', label: 'Loại biên', color: '#a78bfa' },
  ] as const;
  const distribution = statusSeries.map(s => ({ name: s.label, color: s.color, value: summary.reduce((n, r) => n + (r[s.key] ?? 0), 0) }));
  const total = summary.reduce((sum, row) => sum + row.total, 0);
  const periodStats = events.filter(event => category === 'vehicles' || category === event.category)
    .map(event => ({ ...event, count: report?.trend.reduce((sum, row) => sum + row[event.key], 0) ?? 0 }));
  const emptyMessage = loading ? 'Đang tổng hợp…' : error ? 'Không có dữ liệu để hiển thị.' : 'Không có dữ liệu trong phạm vi đã chọn.';
  const periodLabel = report && [report.startDate, report.endDate].map(reportDate).join(' – ');
  const columns: Column<FleetReportRow>[] = [
    { key: 'code', title: 'Xe / MMTB', width: '26%', render: r => <div className="min-w-0 break-words"><button type="button" onClick={e => { e.stopPropagation(); setSelected(r); }} className="text-left font-bold text-emerald-800 underline underline-offset-2">{r.code}{r.plate ? ` · ${r.plate}` : ''}</button><p className="text-xs text-slate-600">{r.name}</p>{r.recordCode && <p className="text-[11px] text-slate-500">{r.recordCode} · {r.source || REPORT_LABELS[category]}</p>}</div> },
    { key: 'unitName', primaryRender: r => category === 'transfers' ? `${r.fromUnit} → ${r.toUnit}` : r.unitName, title: category === 'transfers' ? 'Khu vực / Đơn vị đi → đến' : 'Đơn vị sử dụng', width: '36%', render: r => category === 'transfers' ? <div className="text-xs break-words"><p className="font-semibold">{r.fromRegion} → {r.toRegion}</p><p>{r.fromUnit} → {r.toUnit}</p><p className="text-[11px] text-slate-500">{r.fromComplexName} → {r.toComplexName}</p></div> : <div className="text-xs break-words"><p className="font-semibold">{r.unitName}</p><p className="text-slate-500">{r.complexName} · {r.regionName}</p>{r.group && <p className="text-[11px] text-slate-500">{reportGroup(r.group, r.groupName)}</p>}</div> },
    { key: 'date', title: category === 'vehicles' || currentService ? 'Tình trạng kỹ thuật' : category === 'inspections' ? 'Kiểm định / Hạn' : 'Ngày lập / Hoàn tất', width: '20%', render: r => <div className="text-xs break-words">{category === 'vehicles' || currentService ? r.condition || 'Chưa cập nhật' : category === 'inspections' ? <><p>{reportDate(r.inspectionDate)}</p><p className="text-slate-500">Hạn: {reportDate(r.inspectionExpiryDate)}</p></> : <><p>{reportDate(category === 'transfers' ? r.requestedDate : r.date)}</p><p className="text-slate-500">{category === 'transfers' ? 'Tiếp nhận' : 'Hoàn tất'}: {reportDate(category === 'transfers' ? r.date : r.completedAt)}</p></>}</div> },
    { key: 'status', title: 'Trạng thái', width: '18%', render: r => <span className={`inline-block max-w-full break-words rounded-lg px-1 sm:px-2 py-1 text-[11px] font-semibold ${['EXPIRED', 'SUA_CHUA', 'WAITING_PARTS', 'IN_REPAIR'].includes(r.status) ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-800'}`}>{reportStatus(r)}</span> },
  ];
  return <div className="min-w-0 space-y-4 text-slate-800">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Tổng hợp</h1>
        <p className="mt-1 text-sm text-slate-600">Xe và máy móc thiết bị theo khu liên hợp · Không gồm nông cụ rời</p>
      </div>
      {report && <span className="text-xs text-slate-500">Cập nhật lúc {new Date(report.generatedAt).toLocaleString('vi-VN', { timeZone: report.timezone })}</span>}
    </header>
    <div className="rounded-2xl border border-slate-200 bg-white">
      <div className="grid grid-cols-2 gap-1 border-b border-slate-100 p-2 sm:grid-cols-3 xl:flex xl:flex-wrap" role="tablist" aria-label="Loại báo cáo">
        {(['overview', ...categories] as const).map(key => {
          const Icon = tabs[key];
          return <button type="button" role="tab" key={key} aria-selected={reportTab === key}
            onClick={() => { selectTab(key); }}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg px-2 py-2.5 text-xs font-semibold text-slate-600 hover:bg-emerald-50 aria-selected:bg-emerald-800 aria-selected:text-white sm:text-sm xl:whitespace-nowrap">
            <Icon aria-hidden className="h-4 w-4 shrink-0" />{key === 'overview' ? 'Tổng quan' : REPORT_LABELS[key]}
          </button>;
        })}
      </div>
    </div>
    <section aria-label="Kỳ và thao tác báo cáo" className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      {!overview && <Button type="button" size="sm" variant="ghost" className="-ml-2 mb-1 min-h-11 px-2 text-emerald-800" icon={<ArrowLeft size={14} aria-hidden="true" />} onClick={() => selectTab('overview')}>Về tổng quan</Button>}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 ref={overview ? overviewHeading : detailHeading} tabIndex={-1} className="scroll-mt-24 text-base font-bold text-slate-900">{overview ? 'Tổng quan đội xe' : REPORT_LABELS[category]}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600"><CalendarRange size={15} aria-hidden="true" className="text-emerald-700" />
            <span>{periodNames[period]}{!rangeError && ` · ${reportDate(range.from)}${range.from !== range.to ? ` – ${reportDate(range.to)}` : ''}`}</span>
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" className="min-h-11" aria-expanded={showFilters} aria-controls="fleet-report-period" onClick={() => setShowFilters(value => !value)} icon={<SlidersHorizontal size={15} aria-hidden="true" />}>Bộ lọc</Button>
          {canExport && overview && <details className="relative">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-white focus-visible:outline-emerald-700 [&::-webkit-details-marker]:hidden">
              <Download size={15} aria-hidden="true" /> Tải Excel
            </summary>
            <div className="absolute right-0 z-10 mt-2 grid w-60 max-w-[calc(100vw-2rem)] gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
              {categories.map(c => <ExcelExportButton key={c} variant="outline" size="sm" className="min-h-11 w-full" disabled={!report || loading} onExport={() => exportFullReport(c)}>Tải {REPORT_LABELS[c]}</ExcelExportButton>)}
            </div>
          </details>}
          {canExport && !overview && <ExcelExportButton variant="outline" size="sm" className="min-h-11" disabled={!report || loading} onExport={() => exportFullReport(category)}>Tải {REPORT_LABELS[category]}</ExcelExportButton>}
        </div>
      </div>
      <div id="fleet-report-period" hidden={!showFilters} className="mt-3 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold">Kỳ báo cáo</span>
        <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {(Object.keys(periodNames) as ReportPeriod[]).map(p => <button type="button" key={p} aria-pressed={period === p}
            onClick={() => setPeriod(p)} className="rounded-md px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 aria-pressed:bg-emerald-100 aria-pressed:text-emerald-900 sm:px-3 sm:text-sm">{periodNames[p]}</button>)}
        </div>
      {period === 'custom' ? <>
        <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">Từ ngày<input type="date" aria-label="Từ ngày" value={startDate} onChange={e => setStartDate(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm" /></label>
        <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">Đến ngày<input type="date" aria-label="Đến ngày" value={endDate} onChange={e => setEndDate(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm" /></label>
      </> : <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">{period === 'day' ? 'Ngày báo cáo' : 'Ngày trong ' + periodNames[period].toLowerCase()}<input type="date" aria-label="Ngày trong kỳ báo cáo" value={anchor} onChange={e => { if (e.target.value) setAnchor(e.target.value); }} className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm" /></label>}
        </div>
          <p className="mt-2 text-xs text-slate-600">Tuần bắt đầu thứ Hai · Giờ Việt Nam</p>
      </div>
    </section>
    {error && <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{error} Dùng nút Làm mới trên header để tải lại dữ liệu.</div>}
    {overview && unitError && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">Không tải được danh sách đơn vị. Dùng nút Làm mới trên header để tải lại.</p>}
    {overview && (loading || !units && !unitError) && <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Đang tải số liệu báo cáo…</p>}
    {report && category === 'vehicles' && <div className={overview ? 'grid gap-4 xl:grid-cols-2' : ''}>
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="font-bold">Tình trạng xe hiện tại theo KLH</h2>
        <p className="mt-1 text-xs text-slate-500">{total.toLocaleString('vi-VN')} hồ sơ xe · Không thay đổi theo kỳ báo cáo</p>
        <div className="mt-3 h-60">
          {total ? <ResponsiveContainer width="100%" height="100%">
            <BarChart data={summary} maxBarSize={64}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="complexName" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis width={42} allowDecimals={false} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: '#f1f5f9' }} />
              {!overview && <Legend wrapperStyle={{ fontSize: 12 }} />}
              {statusSeries.map(s => <Bar isAnimationActive={false} key={s.key} dataKey={s.key} name={s.label} fill={s.color} stackId="status" />)}
            </BarChart>
          </ResponsiveContainer> : <p className="pt-20 text-center text-sm text-slate-500">{emptyMessage}</p>}
        </div>
      </section>
      {overview && <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="font-bold">Cơ cấu tình trạng xe hiện tại</h2>
        <p className="mt-1 text-xs text-slate-500">Số lượng và tỷ lệ trên tổng số hồ sơ xe</p>
        {total ? <div className="mt-3 flex min-h-60 flex-wrap items-center justify-center gap-4">
          <div className="relative h-44 w-44">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie isAnimationActive={false} data={distribution.filter(r => r.value)} dataKey="value" nameKey="name" innerRadius={60} outerRadius={84}>
                  {distribution.filter(r => r.value).map(r => <Cell key={r.name} fill={r.color} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <strong className="text-2xl">{total.toLocaleString('vi-VN')}</strong><span className="text-xs text-slate-500">Tổng số xe</span>
            </div>
          </div>
          <ul className="flex-1 basis-60 divide-y divide-slate-100 text-xs tabular-nums">
            {distribution.map(r => <li key={r.name} className="flex items-center gap-2 py-3">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />{r.name}
              <strong className="ml-auto text-sm">{r.value.toLocaleString('vi-VN')}</strong>
              <span className="w-14 text-right text-slate-500">{(r.value / total).toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 1 })}</span>
            </li>)}
          </ul>
        </div> : <p className="py-20 text-center text-sm text-slate-500">{emptyMessage}</p>}
      </section>}
    </div>}
    {report && <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Phát sinh trong kỳ</h2>
        <span className="text-xs text-slate-500">{periodLabel} · Giờ Việt Nam</span>
      </div>
      <div className="my-3 flex flex-wrap gap-2">
        {periodStats.map(event => <div key={event.key} className="flex flex-auto flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: event.color }} />{event.label}
          <span className="ml-auto"><strong className="text-base">{event.count.toLocaleString('vi-VN')}</strong> {event.unit}</span>
        </div>)}
      </div>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={report.trend} maxBarSize={48}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} minTickGap={16} tickFormatter={v => bucket === 'year' ? v : bucket === 'month' ? v.split('-').reverse().join('/') : v.slice(5).split('-').reverse().join('/')} />
            <YAxis width={36} allowDecimals={false} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: '#f1f5f9' }} />
            {periodStats.map(event => <Bar key={event.key} isAnimationActive={false} dataKey={event.key} name={event.label} fill={event.color} radius={[3, 3, 0, 0]} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-xs text-slate-500">Tính theo phiếu lập hoặc tiếp nhận, lần kiểm định mới nhất của xe và lượt điều chuyển đã hoàn tất.</p>
    </section>}
    {overview && !rangeError && units && <FleetReportExceptions key={`${klh}-${region}-${unit}-${userId}-${groupId}-${range.from}-${range.to}-${refresh}`} from={range.from} to={range.to} units={units} />}
    {overview && report && units && <FleetComparisonCharts report={report} units={units} onDetails={openDetails} />}
    {overview && report && <FleetTimeCharts trend={report.trend} bucket={bucket} />}
    {!overview && <>
    {canExport && report && <div className="flex justify-end"><FleetReportComparisonButton key={`${category}-${klh}-${region}-${unit}-${period}-${anchor}-${startDate}-${endDate}-${viewScope}-${inspectionScope}-${report.generatedAt}`} report={report} category={category} scope={viewScope} getSnapshot={getComparisonSnapshot} disabled={loading} /></div>}
    {isService && <div className="flex flex-wrap gap-2"><Button variant={serviceScope === 'current' ? 'primary' : 'outline'} size="sm" onClick={() => setServiceScope('current')}>Tình trạng hiện tại ({report ? currentServiceVehicles(report, category).length : '—'} xe)</Button><Button variant={serviceScope === 'period' ? 'primary' : 'outline'} size="sm" onClick={() => setServiceScope('period')}>Phiếu trong kỳ ({report?.[category].length ?? '—'})</Button><span className="self-center text-xs text-slate-500">Excel toàn bộ gồm hai phần: phiếu trong kỳ và xe hiện tại.</span></div>}
    {category === 'inspections' && <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sky-50 p-3 text-xs text-sky-900"><label>Phạm vi kiểm định <SelectText aria-label="Phạm vi kiểm định" value={inspectionScope} onChange={value => setInspectionScope(value)} className="ml-2 rounded-lg border border-sky-200 bg-white px-2 py-1.5"><option value="all">Hạn hiện tại của tất cả xe có thông tin</option><option value="period">Xe kiểm định trong kỳ</option></SelectText></label><p>{report ? `${report.inspections.length} / ${report.vehicles.length} hồ sơ xe có thông tin kiểm định. ` : ''}Hồ sơ chỉ lưu lần kiểm định mới nhất; chưa có lịch sử các giấy kiểm định trước.</p></div>}
    {category === 'transfers' && <p className="rounded-xl bg-violet-50 p-3 text-xs text-violet-900">Chỉ tính điều chuyển đã tiếp nhận. Khu vực theo đơn vị hiện tại.</p>}
    <DataTable<FleetReportRow> key={`${category}-${period}-${anchor}-${startDate}-${endDate}-${klh}-${region}-${unit}-${inspectionScope}-${serviceScope}`} columns={columns} data={rows} title={`${REPORT_LABELS[category]} · ${rows.length} hồ sơ / ${uniqueVehicles(rows)} xe`} subtitle="Bấm mã xe hoặc dòng để xem đầy đủ thông tin và lịch sử." useGlobalFilters={false} isLoading={loading} minWidth="0" tableClassName="table-fixed" compact showExport={canExport} searchPlaceholder="Tìm mã xe, biển số, đơn vị, nội dung…" searchKeys={['code', 'plate', 'name', 'unitName', 'recordCode', 'description', 'fromUnit', 'toUnit', 'fromRegion', 'toRegion']} catalogFields={[
      { key: 'complexName', label: 'Khu liên hợp' }, { key: 'unitName', label: category === 'transfers' ? 'Đơn vị đến' : 'Đơn vị' },
      ...(category === 'transfers' ? [{ key: 'fromUnit', label: 'Đơn vị đi' }, { key: 'fromRegion', label: 'Khu vực đi' }, { key: 'toRegion', label: 'Khu vực đến' }] : [{ key: 'regionName', label: 'Khu vực' }, { key: 'group', label: 'Nhóm tài sản', value: (r: FleetReportRow) => reportGroup(r.group, r.groupName) }]),
      { key: 'status', label: 'Trạng thái', value: reportStatus },
    ]} onFilteredDataChange={captureFilteredRows} onRowClick={setSelected} exportLabel={`Excel ${REPORT_LABELS[category]} sau lọc`} onExport={filtered => report && exportFleetReport(report, category, filtered, viewScope, exportContext(filteredRef.current.filters))} />
    </>}
    <Modal isOpen={!!selected} onClose={() => setSelected(null)} title={selected ? `${selected.code} · ${selected.name}` : 'Chi tiết xe'} subtitle={selected?.plate || selected?.recordCode} size="xl" footer={<div className="flex w-full flex-wrap items-center justify-between gap-2">{selected ? <Link to={`/doi-xe/ho-so-xe?assetId=${selected.vehicleId}`} className="text-sm font-semibold text-emerald-700 underline hover:text-emerald-800">Mở hồ sơ xe đầy đủ</Link> : <span />}<Button variant="outline" onClick={() => setSelected(null)}>Đóng</Button></div>}>{selected && <div className="space-y-4"><DetailSection title="Thông tin chung & Trạng thái" columns={2}><DetailField label="Khu liên hợp" value={selected.complexName} /><DetailField label="Đơn vị" value={selected.unitName} /><DetailField label="Trạng thái" value={reportStatus(selected)} /><DetailField label="Nhóm / Loại xe" value={`${reportGroup(selected.group, selected.groupName)} · ${selected.typeName || '—'}`} /><DetailField label="Ngày lập / Đề nghị" value={reportDate(selected.requestedDate || selected.date)} /><DetailField label="Hoàn tất / Tiếp nhận" value={reportDate(selected.completedAt || (selected.fromUnit ? selected.date : null))} /></DetailSection>{category === 'transfers' && <DetailSection title="Chi tiết điều chuyển" columns={2}><DetailField label="Khu vực đi → đến" value={`${selected.fromRegion} → ${selected.toRegion}`} /><DetailField label="Đơn vị đi → đến" value={`${selected.fromUnit} → ${selected.toUnit}`} /><DetailField label="Người bàn giao → tiếp nhận" value={`${selected.handoverPerson || '—'} → ${selected.receiverPerson || '—'}`} /><DetailField label="Chứng từ" value={selected.documentRef || '—'} /></DetailSection>}<DetailSection title="Kiểm định & Xử lý kỹ thuật" columns={2}><DetailField label="Ngày kiểm định" value={reportDate(selected.inspectionDate)} /><DetailField label="Hạn kiểm định" value={reportDate(selected.inspectionExpiryDate)} /><DetailField label="Chi phí thực tế" value={selected.cost == null ? 'Chưa có dữ liệu' : `${selected.cost.toLocaleString('vi-VN')} VND`} /><DetailField label="Nội dung" value={selected.description || selected.condition || '—'} /><DetailField label="Nguyên nhân" value={selected.rootCause || '—'} /><DetailField label="Kết quả xử lý" value={selected.resolution || '—'} /></DetailSection><FleetTransferHistory vehicleId={selected.vehicleId} /></div>}</Modal>
  </div>;
};
