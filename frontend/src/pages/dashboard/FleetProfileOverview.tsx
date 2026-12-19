import { useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { canUsePath, usePermissions } from '../../store/usePermissions';
import { SelectText } from '../../components/common/SelectText';
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FleetReport, getFleetReport, ReportPeriod } from '../../api/fleetReportApi';
import { apiClient, apiService } from '../../api/client';
import { Badge } from '../../components/common/Badge';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { FleetSummaryCards, InspectionSummaryCards } from '../../components/fleet/FleetSummaryCards';
import { FleetAssetRow, mergeFleetAssets, withFleetStatusNames } from '../../utils/fleetAssets';
import { fleetOperatingLabels, FleetMetricId, isFleetInspectionVehicle, matchesFleetMetric, summarizeFleet } from '../../utils/fleetSummary';
import { inspectionStatus } from '../workshop/inspectionStatus';
import { useAppStore } from '../../store/useAppStore';
import { FleetDashboardSummary } from './FleetDashboardSummary';
import { FLEET_GROUP_META } from '../../config/fleetCatalogs';

const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const reportDate = (date?: string | null) => date ? new Date(date).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
const periods = { day: 'Ngày', week: 'Tuần', month: 'Tháng', year: 'Năm' };
const views = { ALL: 'Phân bổ Xe/MMTB', repair: 'Hư hỏng / Sửa chữa', maintenance: 'Bảo dưỡng / Hao mòn', inspection: 'Kiểm định' } as const;
const profileUrl = (row: FleetAssetRow) => `/doi-xe/${row.assetType === 'IMPLEMENT' ? 'mmtb?view=equipment&' : 'ho-so-xe?'}assetId=${row.assetId}`;

const dashboardProfilePath = (row: FleetAssetRow) => row.ownership === 'THUÊ'
  ? '/doi-xe/xe-thue'
  : row.assetType === 'IMPLEMENT' ? '/doi-xe/mmtb' : '/doi-xe/ho-so-xe';

export const FleetProfileOverview: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const statusNames = useFleetStatusCatalog(state => state.names);
  const groupCode = usePermissions(state => state.access?.groupCode);
  const complex = useAppStore(s => s.selectedKLH);
  const region = useAppStore(s => s.selectedRegion);
  const headerUnit = useAppStore(s => s.selectedManagementUnit);
  const user = useAppStore(s => s.currentUser);
  const [alerts, setAlerts] = useState<Awaited<ReturnType<typeof apiService.getDashboardAssets>>['driverAlerts']>();
  const [assetRows, setRows] = useState<FleetAssetRow[]>([]);
  const rows = useMemo(() => withFleetStatusNames(assetRows), [assetRows, statusNames]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState<FleetMetricId>('ALL');
  const [unit, setUnit] = useState('ALL');
  const [inspectionMode, setInspectionMode] = useState('dated');
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [anchor, setAnchor] = useState(today);
  const [report, setReport] = useState<FleetReport | null>(null);
  const [reportError, setReportError] = useState('');
  const [groups, setGroups] = useState<Array<{ code: string; name: string }>>([]);

  useEffect(() => {
    let active = true;
    setRows([]); setAlerts(undefined); setError(''); setLoading(true);
    if (compact) {
      const controller = new AbortController();
      apiService.getDashboardAssets(user?.role !== 'DRIVER', controller.signal)
        .then(data => { if (active) { setRows(mergeFleetAssets(data.vehicles, data.implements, [])); setAlerts(data.driverAlerts); } })
        .catch(() => { if (active) setError('Không tải được dữ liệu Dashboard. Vui lòng làm mới để thử lại.'); })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; controller.abort(); };
    }
    if (user?.role === 'DRIVER') { setError('Bạn không có quyền xem tổng hợp tài sản.'); setLoading(false); return () => { active = false; }; }
    Promise.all([
      apiService.getVehicles({ complexCode: complex !== 'ALL' ? complex : undefined, regionCode: region !== 'ALL' ? region : undefined }),
      apiService.getAllImplements({ unit: complex !== 'ALL' ? complex : undefined, regionCode: region !== 'ALL' ? region : undefined }),
      ['A04', 'A05'].includes(groupCode || '') ? Promise.resolve({ data: { data: [] } }) : apiClient.get('/catalogs', { params: { type: 'VEHICLE_CATEGORY' } }),
      apiClient.get('/catalogs', { params: { type: 'VEHICLE_GROUP' } }),
    ]).then(([vehicles, equipment, catalog, groupCatalog]) => {
      if (!active) return;
      setRows(mergeFleetAssets(vehicles, equipment.items, catalog.data?.data ?? catalog.data));
      setGroups(groupCatalog.data?.data ?? groupCatalog.data);
    }).catch(() => { if (active) setError('Không tải được hồ sơ Xe/MMTB. Vui lòng làm mới để thử lại.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [complex, region, headerUnit, refresh, user?.id, user?.role, groupCode, compact]);
  useEffect(() => {
    const controller = new AbortController(); setReport(null); setReportError('');
    if (compact) return () => controller.abort();
    if (!anchor) { setReportError('Vui lòng chọn ngày xem phát sinh.'); return () => controller.abort(); }
    getFleetReport(period, anchor, complex, controller.signal, undefined, region !== 'ALL' ? region : undefined)
      .then(data => { if (!controller.signal.aborted) setReport(data); })
      .catch(() => { if (!controller.signal.aborted) setReportError('Chưa tải được các phiếu phát sinh. Vui lòng làm mới để thử lại.'); });
    return () => controller.abort();
  }, [complex, region, refresh, period, anchor, compact]);
  useEffect(() => { setView('ALL'); setUnit('ALL'); setInspectionMode('dated'); }, [complex, region]);
  useEffect(() => {
    const reload = () => setRefresh(n => n + 1);
    window.addEventListener('thaco_refresh_current_page', reload); window.addEventListener('operational-data-updated', reload);
    return () => { window.removeEventListener('thaco_refresh_current_page', reload); window.removeEventListener('operational-data-updated', reload); };
  }, []);

  const summary = useMemo(() => summarizeFleet(rows), [rows]);
  const groupDistribution = FLEET_GROUP_META.map(group => ({ name: groups.find(item => item.code === group.code)?.name || group.name, value: rows.filter(row => row.group === group.code).length }));
  const missingGroup = rows.filter(row => !row.group).length;
  if (missingGroup) groupDistribution.push({ name: 'Chưa phân nhóm', value: missingGroup });
  const allocationDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    rows.filter(row => !row.liquidated).forEach(row => {
      const name = row.unassigned ? 'Chưa phân bổ' : row.assignedUnit || 'Chưa cập nhật đơn vị';
      counts.set(name, (counts.get(name) || 0) + 1);
    });
    return [...counts].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'vi'));
  }, [rows]);
  const leadingUnits = allocationDistribution.slice(0, 8);
  const remainingUnits = allocationDistribution.slice(8).reduce((sum, item) => sum + item.value, 0);
  const periodEvents = report ? [
    { name: 'Sửa chữa', value: report.trend.reduce((sum, item) => sum + item.repair, 0), color: '#e11d48' },
    { name: 'Bảo dưỡng', value: report.trend.reduce((sum, item) => sum + item.maintenance, 0), color: '#d97706' },
    { name: 'Kiểm định', value: report.trend.reduce((sum, item) => sum + item.inspection, 0), color: '#0284c7' },
    { name: 'Điều chuyển đã nhận', value: report.trend.reduce((sum, item) => sum + item.transfer, 0), color: '#7c3aed' },
  ] : [];
  const unitOptions = useMemo(() => [...new Set(rows.map(row => row.assignedUnit).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')).map(name => ({ value: name, label: name })), [rows]);
  const filtered = rows.filter(row => (unit === 'ALL' || row.assignedUnit === unit) && (view === 'inspection' ? isFleetInspectionVehicle(row) && (inspectionMode === 'dated' ? matchesFleetMetric(row, 'inspection') : inspectionMode === 'ALL' || inspectionStatus(row.inspectionExpiryDate || undefined) === inspectionMode) : matchesFleetMetric(row, view)));
  const distribution = [
    { name: `${fleetOperatingLabels.ACTIVE} / ${fleetOperatingLabels.READY}`, value: summary.ready, color: '#15803d' }, { name: fleetOperatingLabels.REPAIR, value: summary.repair, color: '#e11d48' },
    { name: fleetOperatingLabels.MAINTENANCE, value: summary.maintenance, color: '#d97706' }, { name: fleetOperatingLabels.WORKSHOP, value: summary.workshop, color: '#7e22ce' }, { name: `${fleetOperatingLabels.PAUSED} / Loại biên`, value: summary.paused, color: '#64748b' }, { name: 'Chưa xác định', value: summary.unknown, color: '#94a3b8' },
  ].filter(row => row.value > 0);
  const chooseView = (next: FleetMetricId) => { setView(next); setUnit('ALL'); if (next === 'inspection') setInspectionMode('dated'); };
  const displayStatus = (row: FleetAssetRow) => {
    if (compact && row.assetType === 'IMPLEMENT') {
      if (row.operatingState === 'ACTIVE') return 'Đang gắn xe';
      if (row.operatingState === 'READY') return 'Tại bãi / Trong kho';
    }
    return row.status;
  };
  const canOpenProfile = (row: FleetAssetRow) => !compact || user?.role !== 'DRIVER' && canUsePath(dashboardProfilePath(row));
  const assetUrl = (row: FleetAssetRow) => compact && row.ownership === 'THUÊ'
    ? `/doi-xe/xe-thue?${row.assetType === 'IMPLEMENT' ? 'view=equipment&' : ''}assetId=${row.assetId}`
    : profileUrl(row);
  const columns: Column<FleetAssetRow>[] = [
    { key: 'code', title: 'XE / MMTB', minWidth: '240px', render: row => <div>{canOpenProfile(row) ? <Link to={assetUrl(row)} className="font-mono font-bold text-primary hover:underline">{row.code}</Link> : <span className="font-mono font-bold">{row.code}</span>}{compact && <span className="ml-1.5 text-xs text-slate-500">{row.assetType === 'VEHICLE' ? 'Xe' : 'MMTB'}</span>}<p className="mt-1 text-xs text-slate-500">{row.name}{row.plate ? ` · ${row.plate}` : ''}</p></div> },
    { key: 'assignedUnit', title: 'XÍ NGHIỆP / ĐƠN VỊ SỬ DỤNG', minWidth: '220px', render: row => <div><p className="font-semibold text-slate-700">{row.assignedUnit || (row.unassigned ? 'Chưa phân bổ' : 'Chưa cập nhật đơn vị')}</p><p className="mt-1 text-xs text-slate-500">{row.complex || 'Chưa cập nhật KLH'} · {row.typeName}</p></div> },
    { key: 'location', title: view === 'inspection' ? 'HẠN KIỂM ĐỊNH' : 'NƠI TẬP KẾT', render: row => view === 'inspection' ? reportDate(row.inspectionExpiryDate) : row.location || 'Chưa cập nhật' },
    { key: 'allocationDate', title: 'NGÀY PHÂN BỔ', render: row => row.vehicle?.allocationDate || 'Chưa ghi nhận' },
    { key: 'condition', title: 'TÌNH TRẠNG KỸ THUẬT', render: row => row.vehicle?.conditionStatus || displayStatus(row) || 'Chưa cập nhật' },
    { key: 'status', title: 'TRẠNG THÁI', render: row => { const state = inspectionStatus(row.inspectionExpiryDate || undefined); return <Badge variant={view === 'inspection' ? state === 'overdue' ? 'red' : state === 'expiring' ? 'amber' : 'gray' : row.state === 'repair' ? 'red' : row.state === 'maintenance' ? 'amber' : row.state === 'ready' ? 'green' : 'gray'}>{view === 'inspection' ? ({ overdue: 'Tới hạn / Quá hạn', expiring: 'Sắp hết hạn (30 ngày)', valid: 'Còn hạn', unknown: 'Chưa có thời hạn' }[state]) : displayStatus(row)}</Badge>; } },
    { key: 'actions', title: 'CHI TIẾT', render: row => canOpenProfile(row) && <Link aria-label={`Xem hồ sơ ${row.code}`} to={assetUrl(row)} className="inline-flex rounded-lg p-2 text-primary hover:bg-primary-50 focus-visible:ring-2 focus-visible:ring-primary"><ArrowUpRight className="h-4 w-4" /></Link> },
  ];
  if (compact) return <>
    {user?.role === 'DRIVER' && alerts && <details className="rounded-xl border bg-white p-4">
      <summary className="cursor-pointer font-semibold">Cảnh báo của tôi ({alerts.length})</summary>
      {!alerts.length && <p className="mt-2 text-sm">Không có cảnh báo đang mở.</p>}
      <ul className="max-h-80 divide-y overflow-auto">{alerts.map(alert => <li key={alert.id} className="py-3 text-sm">
        <strong>{alert.title}</strong> · {new Date(alert.occurredAt).toLocaleString('vi-VN')}
        <p>{alert.message}</p>
      </li>)}</ul>
    </details>}
    <FleetDashboardSummary rows={rows} loading={loading} error={error} columns={columns} />
  </>;
  return <div className="space-y-4 pb-6">
    <header className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-xs font-bold uppercase tracking-wide text-primary">Quản lý Xe & MMTB</p><div className="mt-1 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold text-slate-900">Hồ sơ & phân bổ Xe/MMTB</h2>{canUsePath('/doi-xe/phan-xe') && <Link to="/doi-xe/phan-xe" className="rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-white hover:bg-primary-dark">Phân bổ & Điều chuyển</Link>}</div><p className="mt-2 text-sm text-slate-500">Hồ sơ, tình trạng, kiểm định và đơn vị sử dụng trong khu liên hợp{region !== 'ALL' ? ` · khu vực ${region}` : ''} đang chọn.</p>{region !== 'ALL' && <p role="status" className="mt-2 text-xs text-slate-500">Lọc khu vực theo xe và MMTB đang gắn.</p>}</header>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <FleetSummaryCards summary={summary} loading={loading} error={error} selected={view} onSelect={chooseView} ariaLabel="Thống kê quản lý xe" />
    <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-sm font-bold text-slate-900">Hạn đăng kiểm / Kiểm định</h2>{canUsePath('/xuong-btsc/dang-kiem') && <Link to="/xuong-btsc/dang-kiem?section=expiry" className="text-xs font-semibold text-primary hover:underline">Mở theo dõi kiểm định</Link>}</div><InspectionSummaryCards summary={summary} loading={loading} error={error} selected={view === 'inspection' ? inspectionMode : ''} onSelect={mode => { setView('inspection'); setInspectionMode(mode); setUnit('ALL'); }} /></section>
    <div className="grid gap-4 xl:grid-cols-2">
      <section aria-label="Cơ cấu theo nhóm" className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold text-slate-900">Cơ cấu theo nhóm Xe/MMTB</h2><p className="mt-1 text-xs text-slate-500">Toàn bộ {loading || error ? '—' : summary.total.toLocaleString('vi-VN')} hồ sơ, gồm xe đã loại biên.</p>
        {!loading && !error && rows.length > 0 ? <><div className="mt-3 h-60"><ResponsiveContainer width="100%" height="100%"><BarChart data={groupDistribution} layout="vertical" margin={{ left: 5, right: 25 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 10 }} /><Tooltip formatter={(value: number) => [value.toLocaleString('vi-VN'), 'Hồ sơ']} /><Bar dataKey="value" fill="#047857" barSize={24} isAnimationActive={false} /></BarChart></ResponsiveContainer></div><div className="grid gap-2 sm:grid-cols-2">{groupDistribution.map(item => <p key={item.name} className="flex justify-between gap-2 text-xs"><span className="text-slate-500">{item.name}</span><b>{item.value.toLocaleString('vi-VN')}</b></p>)}</div></> : <p className="py-12 text-center text-xs text-slate-400">{loading ? 'Đang tải hồ sơ…' : error ? 'Chưa tải được dữ liệu' : 'Chưa có hồ sơ'}</p>}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4"><h2 className="text-sm font-bold text-slate-900">Tình trạng Xe/MMTB hiện tại</h2>{distribution.length ? <><div className="h-44"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={distribution} dataKey="value" nameKey="name" innerRadius={48} outerRadius={68} isAnimationActive={false}>{distribution.map(row => <Cell key={row.name} fill={row.color} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div><div className="space-y-2">{distribution.map(row => <p key={row.name} className="flex justify-between gap-2 text-xs"><span className="text-slate-500">{row.name}</span><b style={{ color: row.color }}>{row.value.toLocaleString('vi-VN')}</b></p>)}</div></> : <p className="py-12 text-center text-xs text-slate-400">{loading ? 'Đang tải hồ sơ…' : error ? 'Chưa tải được dữ liệu' : 'Chưa có hồ sơ'}</p>}</section>
    </div>
    <section aria-label="Biểu đồ phân bổ" className="rounded-2xl border border-slate-200 bg-white p-4"><h2 className="text-sm font-bold text-slate-900">Phân bổ theo đơn vị sử dụng</h2><p className="mt-1 text-xs text-slate-500">8 đơn vị có nhiều Xe/MMTB nhất · {allocationDistribution.reduce((sum, item) => sum + item.value, 0).toLocaleString('vi-VN')} hồ sơ chưa loại biên. Tên đơn vị theo hồ sơ hiện tại.</p>{!loading && !error && leadingUnits.length > 0 ? <div className="mt-3 grid gap-4 xl:grid-cols-3"><div className="h-80 xl:col-span-2"><ResponsiveContainer width="100%" height="100%"><BarChart data={leadingUnits} layout="vertical" margin={{ left: 5, right: 25 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="name" width={145} tick={{ fontSize: 10 }} /><Tooltip formatter={(value: number) => [value.toLocaleString('vi-VN'), 'Xe/MMTB']} /><Bar dataKey="value" fill="#0284c7" barSize={20} isAnimationActive={false} /></BarChart></ResponsiveContainer></div><div className="space-y-2">{leadingUnits.map(item => <p key={item.name} className="flex justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="text-slate-600">{item.name}</span><b>{item.value.toLocaleString('vi-VN')}</b></p>)}{remainingUnits > 0 && <p className="text-xs text-slate-500">Các đơn vị còn lại: <b>{remainingUnits.toLocaleString('vi-VN')}</b> Xe/MMTB.</p>}</div></div> : <p className="py-12 text-center text-xs text-slate-400">{loading ? 'Đang tải hồ sơ…' : error ? 'Chưa tải được dữ liệu' : 'Chưa có hồ sơ phân bổ'}</p>}</section>
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"><h2 className="text-sm font-bold text-slate-900">Phát sinh xe/máy trong kỳ</h2><p className="text-xs text-slate-500">Đếm phiếu sửa chữa, bảo dưỡng, lần kiểm định mới nhất và lượt tiếp nhận.</p><div className="flex flex-wrap items-center gap-2">{Object.entries(periods).map(([key, name]) => <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key as ReportPeriod)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${period === key ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500'}`}>{name}</button>)}<input aria-label="Ngày xem Dashboard" type="date" value={anchor} onChange={event => setAnchor(event.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs" /></div>{reportError ? <p role="alert" className="text-xs text-rose-700">{reportError}</p> : report ? <><p className="text-xs text-slate-500">{reportDate(report.startDate)} – {reportDate(report.endDate)}</p><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{periodEvents.map(item => <div key={item.name} className="rounded-xl border border-slate-100 p-3"><p className="text-xs text-slate-500">{item.name}</p><b className="mt-1 block text-xl" style={{ color: item.color }}>{item.value.toLocaleString('vi-VN')}</b></div>)}</div>{periodEvents.some(item => item.value > 0) ? <div className="h-48"><ResponsiveContainer width="100%" height="100%"><BarChart data={periodEvents}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="value" name="Số phát sinh" barSize={40} isAnimationActive={false}>{periodEvents.map(item => <Cell key={item.name} fill={item.color} />)}</Bar></BarChart></ResponsiveContainer></div> : <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">Chưa có phát sinh trong kỳ.</p>}</> : <p className="py-12 text-center text-xs text-slate-400">Đang tải phát sinh…</p>}</section>
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-sm font-bold text-slate-900">Phân bổ Xe/MMTB theo xí nghiệp / đơn vị</h2></div>{canUsePath('/doi-xe/phan-xe') && <Link to="/doi-xe/phan-xe" className="text-xs font-semibold text-primary hover:underline">Quản lý phân bổ ↗</Link>}</div><div aria-label="Danh sách quản lý xe" className="flex flex-wrap gap-2">{Object.entries(views).map(([key, name]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => chooseView(key as FleetMetricId)} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${view === key ? 'border-primary bg-primary-50 text-primary' : 'border-slate-200 text-slate-500'}`}>{name}</button>)}</div><div className="w-full sm:w-80"><SearchableSelect ariaLabel="Xí nghiệp / Đơn vị sử dụng" value={unit} onChange={setUnit} options={unitOptions} placeholder="Tất cả xí nghiệp / đơn vị" emptyOptionLabel="Tất cả xí nghiệp / đơn vị" /></div>{view === 'inspection' && <SelectText aria-label="Phạm vi kiểm định" value={inspectionMode} onChange={value => setInspectionMode(value)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs"><option value="dated">Xe có hạn kiểm định</option><option value="ALL">Tất cả xe chưa loại biên</option><option value="overdue">Tới hạn / Quá hạn</option><option value="expiring">Sắp hết hạn (30 ngày)</option><option value="valid">Còn hạn</option><option value="unknown">Chưa có thời hạn</option></SelectText>}<DataTable key={`${view}-${unit}-${inspectionMode}`} title={views[view as keyof typeof views] || 'Hồ sơ Xe/MMTB'} subtitle="Hồ sơ trong phạm vi được cấp quyền" columns={columns} data={filtered} isLoading={loading} useGlobalFilters={false} minWidth={1100} searchKeys={['code', 'name', 'plate', 'assignedUnit']} searchPlaceholder="Tìm mã xe, tên xe, xí nghiệp..." /></section>
  </div>;
};
