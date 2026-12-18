import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { CalendarRange, SlidersHorizontal } from 'lucide-react';
import { fleetOperationsApi, OperationalReport, ReportFilterOptions } from '../../api/fleetOperationsApi';
import { DiaryCompliancePanel } from './DiaryCompliancePage';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { ExcelExportPhase, ExcelExportProgressButton, paintExcelExportProgress } from '../../components/common/ExcelExportButton';
import { SelectText } from '../../components/common/SelectText';
import { OperationalReportCards, OperationalReportCode, operationalReportTypes } from '../../components/reports/OperationalReportCards';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { operationalReportCodes } from '../../../../backend/src/fleet-operations/operational-report-codes';
import { reportToday } from '../../utils/dailyReportForm';
import { operationalReportRange, OperationalPeriod } from '../../utils/operationalReportPeriod';
import { operationalWorkbook } from '../../utils/operationalReportExcel';
import { OperationalReportTables, operationalGroupNames } from './OperationalReportTables';

export { OperationalDashboard as ApprovedDiarySummary } from '../dashboard/OperationalDashboard';
const input = 'mt-1 min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base font-normal text-slate-800 sm:text-sm';
const filterLabel = 'min-w-0 text-xs font-semibold text-slate-600';
const dateLabel = (date: string) => date.split('-').reverse().join('/');
const emptyOptions: ReportFilterOptions = { units: [], complexes: [], types: [], groups: [], jobs: [] };
const sheetNames: Record<string, string> = { 'BC01 Ho so': 'Hồ sơ đội xe', 'BC02 Su dung': 'Sử dụng xe', 'BC03 Nang suat': 'Năng suất tổng hợp', 'BC03 Xe tai xe': 'Năng suất theo xe và tài xế', 'BC04 Nhien lieu': 'Nhiên liệu', 'BC05 Tien do': 'Tiến độ công việc', 'BC06 Ngoai le': 'Ngoại lệ vận hành', 'BC06 Kiem tra': 'Kiểm tra hiện trường', 'BC07 Tuan thu': 'Tuân thủ theo đơn vị cơ giới', 'BC07 Dau moi': 'Trách nhiệm đầu mối', 'BC08 Tong hop': 'Tổng hợp quyết định', 'BC08 Nhu cau': 'Nhu cầu và đáp ứng', 'BC08 Quyet dinh': 'Giao nhận và điều chuyển', 'BC08 Muon': 'Mượn và trả xe', 'BC09 Tong hop': 'Tổng hợp quản trị', 'BC09 Theo ngay': 'Xe theo từng ngày', 'Pham vi va dinh nghia': 'Phạm vi và định nghĩa' };

export function OperationalInsightsPage() {
  const [params, setParams] = useSearchParams();
  const canReadReports = canUseScreen('operationalReports');
  const access = usePermissions(state => state.access);
  const allowedCodes = canReadReports ? operationalReportCodes(access?.groupCode) : [];
  const canReadCompliance = canUseScreen('diaryCompliance');
  const reports = operationalReportTypes.filter(row => allowedCodes.includes(row.code) || row.code === 'BC07' && canReadCompliance);
  const selected = reports.find(report => report.id === params.get('report')) ?? reports.find(report => report.code === 'BC02') ?? reports[0] ?? operationalReportTypes[6];
  const allowed = reports.length > 0;
  const linkedDate = params.get('date');
  const linkedUnit = params.get('unit') || '';
  const [from, setFrom] = useState(linkedDate || reportToday().slice(0, 7) + '-01'), [to, setTo] = useState(linkedDate || reportToday());
  const [period, setPeriod] = useState<OperationalPeriod>(linkedDate ? 'DAY' : 'MONTH'), [anchor, setAnchor] = useState(linkedDate || reportToday()), [year, setYear] = useState(reportToday().slice(0, 4)), [periodError, setPeriodError] = useState('');
  const [unit, setUnit] = useState(linkedUnit), [group, setGroup] = useState(''), [type, setType] = useState(''), [job, setJob] = useState('');
  const [data, setData] = useState<OperationalReport | null>(null), [options, setOptions] = useState<ReportFilterOptions>(emptyOptions), [error, setError] = useState(''), [loading, setLoading] = useState(false), [revision, setRevision] = useState(0), [expanded, setExpanded] = useState(false);
  const complexCode = useAppStore(state => state.selectedKLH), regionCode = useAppStore(state => state.selectedRegion), userId = useAppStore(state => state.currentUser?.id), setComplex = useAppStore(state => state.setSelectedKLH);
  const query = useMemo(() => ({ reportCode: selected.code, from, to, complexCode, regionCode, includeAllAssets: '1' as const, managementUnitId: Number(unit) || undefined, vehicleTypeId: Number(type) || undefined, assetGroup: group || undefined, jobId: job || undefined }), [selected.code, from, to, complexCode, regionCode, unit, type, group, job]);
  const queryKey = JSON.stringify(query);
  const exportRequest = useRef<AbortController | null>(null);
  const [exporting, setExporting] = useState<ExcelExportPhase | null>(null), [exportError, setExportError] = useState('');
  useEffect(() => {
    setExporting(null); setExportError('');
    return () => exportRequest.current?.abort();
  }, [queryKey, userId, access]);
  useEffect(() => { const refresh = () => setRevision(value => value + 1); window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, []);
  useEffect(() => {
    if (linkedDate) {
      setPeriod('DAY'); setAnchor(linkedDate); setFrom(linkedDate); setTo(linkedDate); setPeriodError('');
    }
    setUnit(linkedUnit);
  }, [linkedDate, linkedUnit]);
  const previousScope = useRef(JSON.stringify([complexCode, regionCode, userId]));
  useEffect(() => { const next = JSON.stringify([complexCode, regionCode, userId]); if (next === previousScope.current) return; previousScope.current = next; setUnit(''); setType(''); setGroup(''); setJob(''); }, [complexCode, regionCode, userId]);
  useEffect(() => {
    const controller = new AbortController(); setData(null); setError('');
    if (!allowed) return;
    if (!from || !to || from > to || to > reportToday() || +new Date(to) - +new Date(from) > 366 * 86400000) { setLoading(false); setError('Chọn khoảng ngày hợp lệ, không tương lai và tối đa 367 ngày.'); return; }
    setLoading(true);
    fleetOperationsApi.report(query, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setData(result);
      if (result.filterOptions) setOptions(result.filterOptions);
      else if (!type && !group && !job) setOptions({ units: result.unitOptions || result.units, complexes: [...new Set(result.units.map(row => row.complexCode))].map(code => ({ code, name: code })), types: [...new Map(result.usage.filter(row => row.vehicleTypeId).map(row => [row.vehicleTypeId!, { id: row.vehicleTypeId!, name: row.vehicleType?.name || String(row.vehicleTypeId), assetGroup: row.assetGroup || null }])).values()], groups: [...new Set(result.registry.map(row => row.assetGroup).filter((value): value is string => !!value))].map(code => ({ code, name: operationalGroupNames[code] || code })), jobs: [...new Map(result.productivity.map(row => [row.jobId, { id: row.jobId, code: '', name: row.jobName }])).values()] });
    }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [queryKey, revision, userId, access, allowed]);
  const select = (code: OperationalReportCode) => { const report = operationalReportTypes.find(row => row.code === code)!; setParams(current => { const next = new URLSearchParams(current); next.set('report', report.id); return next; }, { replace: true }); };
  const choosePeriod = (mode: OperationalPeriod, day = anchor, yearValue = year) => {
    setPeriod(mode); setPeriodError('');
    if (mode === 'CUSTOM') return;
    try { const range = operationalReportRange(mode, mode === 'YEAR' ? `${yearValue}-01-01` : day); setFrom(range.from); setTo(range.to); }
    catch (e) { setPeriodError(e instanceof Error ? e.message : 'Chọn mốc báo cáo hợp lệ.'); }
  };
  const exportReport = async () => {
    if (!data || exporting) return;
    const request = new AbortController();
    exportRequest.current?.abort();
    exportRequest.current = request;
    setExporting('fetch'); setExportError('');
    try {
      const exported = await fleetOperationsApi.exportReport(query, request.signal);
      if (request.signal.aborted) return;
      setExporting('build');
      await paintExcelExportProgress();
      if (request.signal.aborted) return;
      const workbook = operationalWorkbook(exported, selected.code, query), names = workbook.SheetNames;
      workbook.Sheets = Object.fromEntries(names.map(name => [sheetNames[name] || name.replace(/^BC\d{2}\s+/, ''), workbook.Sheets[name]]));
      workbook.SheetNames = names.map(name => sheetNames[name] || name.replace(/^BC\d{2}\s+/, ''));
      const fileName = selected.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^a-zA-Z0-9]+/g, '_');
      setExporting('download');
      await paintExcelExportProgress();
      if (request.signal.aborted) return;
      XLSX.writeFile(workbook, `Bao_cao_${fileName}_${from}_${to}.xlsx`);
    } catch (error) {
      if (!request.signal.aborted) setExportError(apiErrorMessage(error));
    } finally {
      if (!request.signal.aborted) setExporting(null);
    }
  };
  const uniqueAssets = data ? data.uniqueAssets ?? new Set(data.registry.map(row => row.assetKey)).size : null;
  const units = options.units.filter(row => !complexCode || complexCode === 'ALL' || row.complexCode === complexCode);
  const scopeCount = [unit, group, type, job].filter(Boolean).length;
  if (!allowed) return <p role="alert">Tài khoản chưa được cấp quyền xem báo cáo theo kỳ.</p>;
  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">Hiệu quả vận hành</h1>
    <OperationalReportCards selected={selected.code} onSelect={select} reports={reports} />
    <section aria-label="Báo cáo đang chọn" className="min-w-0 space-y-4">
      <header className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900">{selected.title}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                <CalendarRange className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                {from && to ? <>
                  <time dateTime={from}>{dateLabel(from)}</time>
                  {from !== to && <>– <time dateTime={to}>{dateLabel(to)}</time></>}
                </> : 'Chưa chọn đủ ngày'}
              </span>
              {uniqueAssets != null && <span>{uniqueAssets.toLocaleString('vi-VN')} {data?.registryAsOf ? 'hồ sơ xe/MMTB có căn cứ' : 'hồ sơ xe/MMTB duy nhất'}</span>}
            </div>
          </div>
          <div className="ml-auto flex min-w-0 flex-wrap items-start justify-end gap-2">
            <Button type="button" variant="outline" className="h-11" aria-expanded={expanded} aria-controls="operational-report-filters" onClick={() => setExpanded(value => !value)} icon={<SlidersHorizontal className="h-4 w-4" aria-hidden="true" />}>
              Bộ lọc{scopeCount ? ` (${scopeCount})` : ''}
            </Button>
            {selected.code !== 'BC10' && (allowedCodes.includes(selected.code) && canUseScreen('operationalReports', 'export') || selected.code === 'BC07' && canUseScreen('diaryCompliance', 'export')) &&
              <ExcelExportProgressButton className="h-11" phase={exporting} disabled={!data || loading || !!periodError} onClick={() => void exportReport()} />}
          </div>
        </div>
        <div id="operational-report-filters" hidden={!expanded} className="mt-3 space-y-3 border-t border-slate-100 pt-3">
          <div className="grid grid-cols-1 items-end gap-3 min-[380px]:grid-cols-2 md:flex md:flex-wrap md:[&>label]:w-44">
            <label className={filterLabel}>Kỳ báo cáo<SelectText aria-label="Kỳ báo cáo" className={input} value={period} onChange={value => choosePeriod(value as OperationalPeriod)}>{[['DAY', 'Ngày'], ['WEEK', 'Tuần'], ['MONTH', 'Tháng'], ['YEAR', 'Năm'], ['CUSTOM', 'Khoảng ngày']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectText></label>
            {period !== 'CUSTOM' && <label className={filterLabel}>{period === 'MONTH' ? 'Tháng' : period === 'YEAR' ? 'Năm' : period === 'WEEK' ? 'Ngày trong tuần' : 'Ngày'}<input aria-label="Mốc kỳ báo cáo" className={input} type={period === 'MONTH' ? 'month' : period === 'YEAR' ? 'number' : 'date'} min={period === 'YEAR' ? 1900 : undefined} max={period === 'YEAR' ? Number(reportToday().slice(0, 4)) : period === 'MONTH' ? reportToday().slice(0, 7) : reportToday()} value={period === 'YEAR' ? year : period === 'MONTH' ? anchor.slice(0, 7) : anchor} onChange={e => { const value = e.target.value; if (period === 'YEAR') { setYear(value); choosePeriod('YEAR', anchor, value); } else { const day = period === 'MONTH' ? `${value}-01` : value; setAnchor(day); choosePeriod(period, day); } }} /></label>}
            {period === 'CUSTOM' && <>
              <label className={filterLabel}>Từ ngày<input aria-label="Từ ngày báo cáo" type="date" className={input} value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
              <label className={filterLabel}>Đến ngày<input aria-label="Đến ngày báo cáo" type="date" className={input} value={to} min={from} max={reportToday()} onChange={e => setTo(e.target.value)} /></label>
            </>}
            <Button type="button" size="sm" variant="outline" className="h-11 justify-self-end min-[380px]:col-start-2" onClick={() => {
              const today = reportToday();
              setAnchor(today);
              choosePeriod('DAY', today);
            }}>Hôm nay</Button>
          </div>
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2 xl:grid-cols-5">
            <label className={filterLabel}>Khu liên hợp<SelectText aria-label="Khu liên hợp báo cáo" className={input} value={complexCode || 'ALL'} onChange={setComplex}><option value="ALL">Tất cả</option>{options.complexes.map(row => <option key={row.code} value={row.code}>{row.name}</option>)}</SelectText></label>
            <label className={filterLabel}>Đơn vị cơ giới<SelectText aria-label="Đơn vị cơ giới báo cáo" className={input} value={unit} onChange={setUnit}><option value="">Tất cả</option>{units.map(row => <option key={row.id} value={row.id}>{row.name}{row.code ? ` · ${row.code}` : ''}</option>)}</SelectText></label>
            <label className={filterLabel}>Nhóm xe/MMTB<SelectText aria-label="Nhóm xe báo cáo" className={input} value={group} onChange={value => { setGroup(value); setType(''); }}><option value="">Tất cả nhóm</option>{options.groups.map(row => <option key={row.code} value={row.code}>{row.name}</option>)}</SelectText></label>
            <label className={filterLabel}>Loại xe/MMTB<SelectText aria-label="Loại xe báo cáo" className={input} value={type} onChange={setType}><option value="">Tất cả loại</option>{options.types.filter(row => !group || row.assetGroup === group).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</SelectText></label>
            <label className={filterLabel}>Công việc<SelectText aria-label="Công việc báo cáo" className={input} value={job} onChange={setJob}><option value="">Tất cả công việc</option>{options.jobs.map(row => <option key={row.id} value={row.id}>{row.code ? row.code + ' · ' : ''}{row.name}</option>)}</SelectText></label>
          </div>
        </div>
      </header>
      {(error || periodError || exportError) && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{periodError || error || exportError}</p>}
      {loading && <p role="status" className="rounded-xl border bg-white p-4 text-sm text-slate-500">Đang tải báo cáo…</p>}
      {data && !periodError && (selected.code === 'BC07' && canUseScreen('diaryCompliance') ? <DiaryCompliancePanel data={data} query={query} /> : <OperationalReportTables code={selected.code} data={data} query={query} />)}
    </section>
  </div>;
}
