import { ListToolbar } from '../../components/filters/ListToolbar';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExplanationSourceLink } from '../../components/fleet/ExplanationSourceLink';
import { FuelExplanationLinks } from '../../components/fleet/FuelExplanationLinks';
import { DiaryRequestPanel } from './DiaryRequestPanel';
import { Eye, History, Settings, FilePlus2 } from 'lucide-react';
import { workExceptionsApi, ExceptionContext, ExceptionResult, ExceptionSetting, FuelMonthlyHistory, MonthlyFuelResult, MonthlyFuelRow, WorkException } from '../../api/workExceptionsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SelectText } from '../../components/common/SelectText';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { vehicleDayUrl } from '../dashboard/OperationalDashboard';
import { reportToday } from '../../utils/dailyReportForm';

const input = 'mt-1 min-h-11 min-w-0 w-full rounded-xl border bg-white p-2 text-base sm:text-sm';
const number = (value: number | null) => value == null ? '—' : value.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const signed = (value: number | null) => value == null ? '—' : `${value > 0 ? '+' : ''}${number(value)}`;
const balanceClass = (value: number | null) => value == null ? 'text-slate-500' : value < 0 ? 'text-red-700' : value > 0 ? 'text-emerald-700' : 'text-slate-800';
const tabs = { fuel: 'Nhiên liệu theo tháng', xe: 'Nhật ký xe/MMTB', 'tai-xe': 'Nhật ký tài xế', purpose: 'Sai mục đích bàn giao' } as const;
const fuelFilters = [
  { state: 'VIOLATION', label: 'Vượt ngưỡng', aria: 'Xem xe vượt ngưỡng', color: 'text-red-700' },
  { state: 'REVIEW', label: 'Dưới ngưỡng', aria: 'Xem xe dưới ngưỡng cần xem xét định mức', color: 'text-amber-800' },
  { state: 'NORMAL', label: 'Trong ngưỡng', aria: 'Xem xe trong ngưỡng', color: 'text-emerald-700' },
  { state: 'INSUFFICIENT', label: 'Chưa đủ dữ liệu', aria: 'Xem xe chưa đủ dữ liệu', color: 'text-slate-700' },
] as const;
const stateNames: Record<string, string> = { VIOLATION: 'Có ngoại lệ', RESOLVED: 'Đã bổ sung / Không còn ngoại lệ', EXPLANATION_CLOSED: 'Đã xử lý qua giải trình', INSUFFICIENT: 'Chưa đủ căn cứ', REVIEW: 'Cần xem xét' };
const flag = (row: MonthlyFuelRow) => row.explanationId ? 'Đã xử lý qua giải trình' : row.actual == null || row.standard == null ? 'Chưa đủ số liệu' : row.standard === 0 ? 'Định mức bằng 0: chưa tính tỷ lệ' : row.state === 'REVIEW' ? 'Cảnh báo hiệu quả – cần xem xét định mức' : row.tolerancePercent == null ? 'Chưa cấu hình ngưỡng' : row.state === 'VIOLATION' ? `Cảnh báo vượt ngưỡng ${number(row.tolerancePercent)}%` : 'Trong ngưỡng';
function followUpLabels(row: WorkException, showLastSchedule = false) {
  if (row.explanationClosedAt) return <span className="text-slate-600">Đã xử lý qua giải trình</span>;
  const { scheduleGap, reportOverdue, reportedLate } = row.evidence.details;
  const overdue = reportOverdue ?? row.state === 'VIOLATION';
  return <div className="flex flex-wrap gap-1">
    {scheduleGap?.active && (scheduleGap.level === 'ALERT'
      ? <span className="rounded-lg bg-red-50 px-2 py-1 text-red-800">Chưa giao việc từ ngày thứ 4</span>
      : <span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">Chưa giao việc từ ngày thứ 2</span>)}
    {overdue && <span className="rounded-lg bg-red-50 px-2 py-1 text-red-800">{reportedLate ? 'Đã bổ sung sau hạn' : 'Chưa báo cáo quá hạn'}</span>}
    {showLastSchedule && scheduleGap?.active && scheduleGap.lastScheduledDay && <span className="basis-full text-xs text-slate-600">
      Giao gần nhất {scheduleGap.lastScheduledDay} · {Math.floor((+new Date(reportToday()) - +new Date(scheduleGap.firstDay)) / 86400000) + 1} ngày chưa giao
    </span>}
    {row.state === 'RESOLVED' && scheduleGap && <span className="text-slate-600">Thiếu lịch đã xử lý</span>}
    {!scheduleGap?.active && !overdue && !(row.state === 'RESOLVED' && scheduleGap) && '—'}
  </div>;
}
function weekRange(day: string) {
  const start = new Date((day || reportToday()) + 'T00:00:00Z'); start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  const end = new Date(+start + 6 * 86400000), today = reportToday();
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) > today ? today : end.toISOString().slice(0, 10) };
}

export function WorkExceptionsPage() {
  const [params, setParams] = useSearchParams();
  const requestedId = Number(params.get('id'));
  const linkedId = Number.isInteger(requestedId) && requestedId > 0 ? requestedId : 0;
  const requestedTab = params.get('tab');
  const tab = requestedTab === 'xe' || requestedTab === 'tai-xe' || requestedTab === 'purpose' ? requestedTab : 'fuel';
  const today = reportToday();
  const monthParam = params.get('month') || '';
  const linkedMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) && monthParam <= today.slice(0, 7) ? monthParam : '';
  const linkedFuelFilter = tab === 'fuel' && params.get('state') === 'VIOLATION' ? 'VIOLATION' : '';
  const [previousTab, setPreviousTab] = useState(tab);
  const [detailError, setDetailError] = useState('');
  const access = usePermissions(state => state.access), permission = JSON.stringify([access?.isActive, access?.groupId, access?.permissions?.workExceptions]);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [month, setMonth] = useState(linkedMonth || today.slice(0, 7)), [mode, setMode] = useState('MONTH'), [weekDay, setWeekDay] = useState(today);
  const [followUpState, setFollowUpState] = useState('ACTIVE');
  const [unit, setUnit] = useState(''), [state, setState] = useState('VIOLATION'), [q, setQ] = useState(''), [page, setPage] = useState(1), [limit, setLimit] = useState(30), [revision, setRevision] = useState(0);
  const [context, setContext] = useState<ExceptionContext>({ units: [], settings: [] }), [fuel, setFuel] = useState<MonthlyFuelResult | null>(null), [exceptions, setExceptions] = useState<ExceptionResult | null>(null);
  const [fuelDetail, setFuelDetail] = useState<MonthlyFuelRow | null>(null), [missingDetail, setMissingDetail] = useState<WorkException | null>(null), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [fuelFilter, setFuelFilter] = useState<string>(linkedFuelFilter), [historyAsset, setHistoryAsset] = useState<MonthlyFuelRow | null>(null), [historyYear, setHistoryYear] = useState(Number(reportToday().slice(0, 4))), [history, setHistory] = useState<FuelMonthlyHistory | null>(null), [historyLoading, setHistoryLoading] = useState(false);
  const [configuring, setConfiguring] = useState(false), [complex, setComplex] = useState(''), [effective, setEffective] = useState(reportToday()), [tolerance, setTolerance] = useState(''), [reason, setReason] = useState('');
  const scheduleTab = tab === 'tai-xe';
  const [requestUnit, setRequestUnit] = useState<string | null>(null);
  const canRequest = canUseScreen('exceptionExplanations') && canUseScreen('exceptionExplanations', 'create');
  const assetTab = tab === 'xe';
  const trackingTab = scheduleTab || assetTab;
  const selectedState = trackingTab ? followUpState : state;
  const searchLabel = scheduleTab ? 'Tìm tài xế hoặc Xí nghiệp' : 'Tìm xe hoặc Xí nghiệp';
  const missing = exceptions?.items ?? [];
  const missingTotal = exceptions?.total ?? 0;
  useEffect(() => {
    if (!linkedMonth) return;
    setMonth(linkedMonth);
    setMode('MONTH');
    setPage(1);
  }, [linkedMonth]);
  useEffect(() => { if (linkedFuelFilter) setFuelFilter(linkedFuelFilter); }, [linkedFuelFilter]);
  if (previousTab !== tab) {
    setPreviousTab(tab);
    setPage(1);
    setFuelDetail(null);
    setMissingDetail(null);
    setHistoryAsset(null);
    setHistory(null);
    setExceptions(null);
    setLoading(true);
  }
  const refresh = useCallback((event?: Event) => {
    if ((event as CustomEvent | undefined)?.detail?.scopeChanged) { setPage(1); setUnit(''); }
    setRevision(value => value + 1);
  }, []);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    if (linkedId) return;
    let active = true; setLoading(true); setError('');
    const range = mode === 'WEEK' ? weekRange(weekDay) : { month };
    const shared = { sortDirection, page, limit, ...(unit ? { managementUnitId: Number(unit) } : {}), ...(q.trim() ? { q: q.trim() } : {}) };
    const request = tab === 'fuel'
      ? workExceptionsApi.fuelMonth({ ...shared, month, ...(fuelFilter ? { state: fuelFilter } : {}) })
      : workExceptionsApi.list({
        ...shared, ...range, kind: trackingTab ? 'MISSING' : 'PURPOSE',
        ...(selectedState ? { state: selectedState } : {}),
        ...(trackingTab ? { subject: scheduleTab ? 'DRIVER' : 'ASSET' } : {}),
      });
    Promise.all([workExceptionsApi.context(), request]).then(([context, result]) => {
      if (!active) return;
      setContext(context);
      if (tab === 'fuel') { const data = result as MonthlyFuelResult; setFuel(data); setFuelDetail(old => old ? data.items.find(row => row.id === old.id) || null : null); }
      else { const data = result as ExceptionResult; setExceptions(data); setMissingDetail(old => old ? data.items.find(row => row.id === old.id) || null : null); }
    }).catch(e => { if (active) { setError(apiErrorMessage(e)); setFuel(null); setExceptions(null); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [tab, month, mode, weekDay, unit, selectedState, q, page, limit, revision, permission, fuelFilter, sortDirection, scheduleTab, trackingTab, linkedId]);
  useEffect(() => {
    if (!historyAsset || !historyYear) return;
    let active = true; setHistoryLoading(true); setHistory(null); setError('');
    workExceptionsApi.history(historyAsset.assetKey, historyYear, historyAsset.managementUnitId ?? (unit ? Number(unit) : undefined)).then(data => { if (active) setHistory(data); }).catch(e => { if (active) setError(apiErrorMessage(e)); }).finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [historyAsset?.assetKey, historyYear, unit, revision, permission]);
  useEffect(() => {
    setDetailError('');
    if (linkedId < 1) return;
    const controller = new AbortController();
    setMissingDetail(null);
    void workExceptionsApi.detail(linkedId, controller.signal).then(row => {
      if (!controller.signal.aborted) setMissingDetail(row);
    }).catch(error => { if (!controller.signal.aborted) setDetailError(apiErrorMessage(error)); });
    return () => controller.abort();
  }, [linkedId, permission]);
  const closeDetail = () => {
    setMissingDetail(null);
    if (linkedId) setParams(previous => {
      const next = new URLSearchParams(previous); next.delete('id'); return next;
    }, { replace: true });
  };
  const reset = () => { setPage(1); setFuelDetail(null); closeDetail(); setHistoryAsset(null); setHistory(null); };
  const openHistory = (row: MonthlyFuelRow) => { setHistoryAsset(row); setHistoryYear(Number(month.slice(0, 4))); setFuelDetail(null); };
  const editable = context.settings.filter(row => row.canConfigureScope), setting = context.settings.find(row => row.complexCode === complex);
  const selectSetting = (row: ExceptionSetting) => {
    setComplex(row.complexCode);
    setTolerance(row.config.fuelTolerancePercent == null ? '' : String(row.config.fuelTolerancePercent));
    setEffective(row.effectiveFrom && row.effectiveFrom > reportToday() ? row.effectiveFrom : reportToday());
    setReason('');
  };
  const save = async () => {
    if (!setting || busy) return;
    if (!reason.trim()) { setError('Nhập lý do thay đổi cấu hình.'); return; }
    if (tolerance !== '' && (!Number.isFinite(Number(tolerance)) || Number(tolerance) < 0)) { setError('Ngưỡng cảnh báo phải là số không âm.'); return; }
    setBusy(true); setError('');
    try { const saved = await workExceptionsApi.settings(setting, effective, reason.trim(), { fuelPeriod: 'MONTH', fuelTolerancePercent: tolerance === '' ? null : Number(tolerance) }); setContext(current => ({ ...current, settings: current.settings.map(row => row.complexCode === setting.complexCode ? { ...row, version: saved.version, effectiveFrom: saved.effectiveFrom, config: saved.config, updatedBy: saved.actorName, history: [...row.history, saved] } : row) })); setConfiguring(false); setNotice('Đã lưu cấu hình. Kết quả cảnh báo cập nhật sau lượt đối chiếu nền.'); refresh(); }
    catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const links = (ids: number[]) => ids.length ? ids.map((id, index) => <span key={id}>{index > 0 && ', '}{canUsePath('/nhap-bao-cao-ngay/theo-cong-viec') ? <Link className="text-emerald-800 underline" to={`/nhap-bao-cao-ngay/theo-cong-viec?reportId=${id}`}>#{id}</Link> : `#${id}`}</span>) : 'Chưa có';
  const fuelColumns: Column<MonthlyFuelRow>[] = [
    { key: 'asset', title: 'Xe / MMTB', render: row => <><button className="font-semibold text-emerald-800 underline" onClick={() => openHistory(row)}>{row.assetCode}</button><div className="text-sm text-slate-600">{row.assetName}</div></> }, { key: 'unitName', title: 'Xí nghiệp / Đơn vị' },
    { key: 'standard', title: 'Tổng định mức (lít)', render: row => number(row.standard) }, { key: 'actual', title: 'Tổng thực nhận (lít)', render: row => number(row.actual) },
    { key: 'difference', title: 'Chênh lệch (lít)', render: row => <strong className={balanceClass(row.difference)}>{signed(row.difference)}</strong> },
    { key: 'ratio', title: 'Thực nhận / Định mức (%)', render: row => row.ratioPercent == null ? '—' : row.ratioPercent.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) },
    { key: 'excess', title: 'Vượt / Thiếu định mức (%)', render: row => row.excessPercent == null ? '—' : signed(row.excessPercent) },
    { key: 'differencePercent', title: 'Chênh lệch (%)', render: row => signed(row.differencePercent) },
    { key: 'limit', title: 'Giới hạn sau dung sai (lít)', render: row => number(row.limit) },
    { key: 'tolerance', title: 'Ngưỡng chênh lệch cảnh báo (%)', render: row => number(row.tolerancePercent) },
    { key: 'reportCount', title: 'Nhật ký đã xác nhận' }, { key: 'dayReportCount', title: 'Tình trạng xe đã xác nhận' }, { key: 'asOf', title: 'Lũy kế đến ngày' },
    { key: 'status', title: 'Đánh dấu ngoại lệ', render: row => <span className={`inline-block rounded-full px-2 py-1 text-xs ${row.state === 'VIOLATION' ? 'bg-red-50 text-red-800' : row.state === 'INSUFFICIENT' || row.state === 'REVIEW' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>{flag(row)}</span> },
    { key: 'user', title: 'User', render: () => 'Hệ thống' }, { key: 'actions', title: 'Thao tác', render: row => <div className="flex flex-wrap gap-1"><Button size="sm" variant="outline" onClick={() => { setFuelDetail(row); setHistoryAsset(null); }}><Eye className="mr-1 h-4 w-4" />Xem căn cứ</Button><Button size="sm" variant="outline" onClick={() => openHistory(row)}><History className="mr-1 h-4 w-4" />Lịch sử tháng</Button></div> },
  ];
  const missingColumns: Column<WorkException>[] = [
    { key: 'asset', title: scheduleTab ? 'Tài xế' : 'Xe / MMTB', render: row => <><strong>{row.evidence.assetCode}</strong><div className="text-sm text-slate-600">{row.evidence.assetName}</div></> }, { key: 'unitName', title: 'Đơn vị' },
    { key: 'date', title: 'Ngày đối chiếu', render: row => row.evidence.from },
    ...(trackingTab ? [{ key: 'warning', title: 'Cảnh báo', render: row => followUpLabels(row, false) }] : []),
    { key: 'reason', title: 'Căn cứ', render: row => row.evidence.reason },
    { key: 'status', title: 'Trạng thái', render: row => <span className={`inline-block rounded-full px-2 py-1 text-xs ${row.state === 'VIOLATION' ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-800'}`}>{row.explanationClosedAt ? 'Đã xử lý qua giải trình' : trackingTab && row.state !== 'RESOLVED' ? 'Đang theo dõi' : stateNames[row.state]}</span> },
    { key: 'user', title: 'User', render: () => 'Hệ thống' }, { key: 'actions', title: 'Thao tác', render: row => <Button size="sm" variant="outline" onClick={() => setMissingDetail(row)}><Eye className="mr-1 h-4 w-4" />Xem căn cứ</Button> },
  ];
  const thresholds = [...new Set((fuel?.thresholds || []).map(row => row.percent))], sharedThreshold = thresholds.length === 1 ? thresholds[0] : null;
  const detailGap = missingDetail?.evidence.details.scheduleGap;
  const detailIsDriver = !!missingDetail?.evidence.assetKey.startsWith('DRIVER:');
  const evidenceDetail = missingDetail && <section aria-label={missingDetail.kind === 'MISSING' ? 'Căn cứ nhật ký quá hạn' : 'Căn cứ ngoại lệ'} className="space-y-4 rounded-xl border bg-white p-4 sm:p-6">
    <Button variant="outline" onClick={closeDetail}>Quay lại danh sách</Button>
    <h2 className="text-lg font-semibold">{missingDetail.evidence.assetCode} · {missingDetail.evidence.assetName}</h2>
    <p>{missingDetail.unitName} · {missingDetail.evidence.from} · {detailIsDriver ? 'Tài xế' : 'Xe/MMTB'}</p>
    <p className="rounded-xl bg-slate-50 p-3">{missingDetail.evidence.reason}</p>
    {missingDetail.explanationClosedAt && missingDetail.kind !== 'MISSING' && <p className="text-sm font-semibold text-slate-700">Đã xử lý qua giải trình</p>}
    {missingDetail.kind === 'MISSING' && <>
      {followUpLabels(missingDetail)}
      {detailGap && !missingDetail.explanationClosedAt && <p>Thiếu lịch từ {detailGap.firstDay}{detailGap.lastScheduledDay && ` · Giao gần nhất ${detailGap.lastScheduledDay}`}
        {detailGap.active && ` · ${Math.floor((+new Date(reportToday()) - +new Date(detailGap.firstDay)) / 86400000) + 1} ngày chưa giao`}</p>}
      {!detailIsDriver && <>
        {missingDetail.evidence.details.allocationBasis && <p>Phân bổ · {missingDetail.evidence.details.allocationBasis}</p>}
        {!!missingDetail.evidence.dayReportIds.length && <p>Báo cáo tình trạng · {missingDetail.evidence.dayReportIds.map(id => `#${id}`).join(', ')}</p>}
      </>}
    </>}
    {missingDetail.kind !== 'MISSING' && <p>Công việc • {[missingDetail.evidence.details.jobCode, missingDetail.evidence.details.jobName].filter(Boolean).join(' · ') || 'Theo nhật ký'}</p>}
    {missingDetail.evidence.details.allocationEvidenceId && <p>Căn cứ bàn giao • BBBG #{missingDetail.evidence.details.allocationEvidenceId}</p>}
    {!detailIsDriver && <>
      {!!missingDetail.evidence.reportIds.length && <p>Nhật ký đã xác nhận · {links(missingDetail.evidence.reportIds)}</p>}
      <div className="flex flex-wrap items-center gap-x-4">
        {missingDetail.kind === 'MISSING' && !missingDetail.explanationId
          ? canRequest && missingDetail.evidence.details.reportOverdue && !missingDetail.explanationClosedAt &&
            <Button onClick={() => { setRequestUnit(String(missingDetail.evidence.managementUnitId || unit)); setMissingDetail(null); if (linkedId) setParams({ tab: 'xe' }); }}>Lập yêu cầu theo xí nghiệp</Button>
          : <ExplanationSourceLink source="UC19" sourceId={missingDetail.id} />}
        {canRequest && canUsePath('/kiem-tra-hien-truong', 'create') && <Link className="inline-flex min-h-11 items-center font-semibold text-emerald-800 underline" to={`/kiem-tra-hien-truong?alertEventId=${missingDetail.id}`}>Lập biên bản kiểm tra</Link>}
      </div>
    </>}
    {!!missingDetail.history.length && <details>
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Lịch sử ghi nhận</summary>
      <ol className="space-y-3">{missingDetail.history.map((row, index) => <li key={index} className="rounded-xl border p-3 text-sm"><p>{new Date(row.at).toLocaleString('vi-VN')} · {row.actor} · {stateNames[row.state] || row.state}</p><p className="mt-1 text-slate-600">{row.evidence.reason}</p></li>)}</ol>
    </details>}
  </section>;
  if (linkedId) return evidenceDetail || <section className="space-y-3 rounded-xl border bg-white p-4">
    <Button variant="outline" onClick={closeDetail}>Quay lại danh sách</Button>
    {detailError ? <p role="alert" className="text-red-800">{detailError}</p> : <p role="status">Đang tải căn cứ ngoại lệ…</p>}
  </section>;
  if (requestUnit !== null && canRequest) return <DiaryRequestPanel units={context.units} initialUnit={requestUnit} onClose={() => setRequestUnit(null)} />;
  return <div className="space-y-4">
    <h1 className="sr-only">Phát hiện ngoại lệ vận hành</h1>
    <div role="tablist" aria-label="Báo cáo ngoại lệ" className="flex flex-wrap gap-2">
      {Object.entries(tabs).map(([key, label]) => <button key={key} type="button" role="tab" aria-label={label} aria-selected={tab === key}
        className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold ${tab === key ? 'border-emerald-700 bg-emerald-700 text-white' : 'bg-white text-slate-700'}`}
        onClick={() => {
          if (tab === key) return;
          setParams(previous => {
            const next = new URLSearchParams(previous);
            next.delete('id');
            if (key === 'fuel') next.delete('tab');
            else next.set('tab', key);
            return next;
          });
        }}>
        {label}
        {key === 'tai-xe' && scheduleTab && !loading && exceptions?.counts.missing != null && <span aria-hidden="true" className="rounded-full bg-white/20 px-1.5 text-xs tabular-nums">
          {number(exceptions.counts.missing)}
        </span>}
      </button>)}
    </div>
    {tab === 'fuel' ? <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-700">
        {fuel?.asOf && <p>Lũy kế đến {fuel.asOf}</p>}
        <span>Ngưỡng {sharedThreshold != null ? `±${number(sharedThreshold)}%` : thresholds.length > 1 ? 'theo KLH' : 'chưa cấu hình'}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {fuelFilters.map(({ state, label, aria, color }, index) => {
          const summary = fuel?.summary;
          const count = [(summary?.exceptionCount || 0) - (summary?.reviewCount || 0), summary?.reviewCount, summary?.normalCount, summary?.insufficientCount][index];
          return <button key={state} aria-label={aria} aria-pressed={fuelFilter === state} type="button"
            className={`rounded-xl border bg-white p-3 text-left ${fuelFilter === state ? 'ring-2 ring-emerald-600' : ''}`}
            onClick={() => { setFuelFilter(fuelFilter === state ? '' : state); reset(); }}>
            <span className="text-sm font-medium text-slate-700">{label}</span>
            <strong className={`mt-1 block text-2xl ${color}`}>{number(count ?? 0)}</strong>
          </button>;
        })}
      </div>
    </> : trackingTab && <p className="text-sm text-slate-600">{scheduleTab
      ? 'Theo dõi nhật ký tài xế do Trưởng Cơ giới XN (A04) cập nhật. Nhật ký lưu hoàn thành sau hạn được ghi nhận là bổ sung trễ.'
      : 'Theo dõi nhật ký xe/MMTB chưa lưu hoàn thành khi quá hạn hoặc đã bổ sung trễ.'}</p>}
    {scheduleTab && !!context.driversNeedingReview?.length && <details className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm">
      <summary className="cursor-pointer font-semibold">Cần đối chiếu đơn vị của tài xế ({context.driversNeedingReview.length})</summary>
      <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto">{context.driversNeedingReview.map(driver =>
        <li key={driver.id}>{driver.code} · {driver.name}{driver.complexCode && ` · ${driver.complexCode}`}</li>)}</ul>
    </details>}
    <ListToolbar
      search={<div className="flex min-w-0 flex-wrap items-end gap-2">
        <label className="block min-w-0 flex-[1_1_12rem]">{searchLabel}
          <input className={input} value={q} placeholder={scheduleTab ? 'Mã, tên tài xế, Xí nghiệp' : 'Mã, tên xe, Xí nghiệp'} onChange={e => { setQ(e.target.value); reset(); }} />
        </label>
        {tab === 'fuel' || mode === 'MONTH' ? <label className="block min-w-0 flex-[1_1_11rem] lg:w-52 lg:flex-none">Tháng báo cáo
          <input aria-label="Tháng báo cáo ngoại lệ" type="month" className={input} max={reportToday().slice(0, 7)} value={month} onChange={e => { setMonth(e.target.value); reset(); }} />
        </label> : <label className="block min-w-0 flex-[1_1_11rem] lg:w-52 lg:flex-none">Ngày trong tuần
          <input aria-label="Ngày trong tuần báo cáo" type="date" className={input} max={reportToday()} value={weekDay} onChange={e => { setWeekDay(e.target.value); reset(); }} />
        </label>}
      </div>}
      filters={<>
        {tab !== 'fuel' && <label>Kỳ báo cáo<SelectText aria-label="Kỳ báo cáo chưa báo cáo" className={input} value={mode} onChange={value => { setMode(value); reset(); }}><option value="MONTH">Tháng</option><option value="WEEK">Tuần</option></SelectText></label>}
        <label className="col-span-2 xl:col-span-1">Đơn vị cơ giới<SelectText aria-label="Đơn vị ngoại lệ" className={input} value={unit} onChange={value => { setUnit(value); reset(); }}><option value="">Tất cả đơn vị được cấp</option>{context.units.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</SelectText></label>
        {tab !== 'fuel' && <label className="col-span-2 xl:col-span-1">Trạng thái<SelectText aria-label="Trạng thái ngoại lệ" className={input} value={selectedState} onChange={value => { (trackingTab ? setFollowUpState : setState)(value); reset(); }}>
          {trackingTab ? <><option value="ACTIVE">Đang theo dõi</option><option value="VIOLATION">Quá hạn</option></> : <><option value="VIOLATION">Có ngoại lệ</option><option value="REVIEW">Cần xem xét</option><option value="INSUFFICIENT">Chưa đủ căn cứ</option></>}
          <option value="RESOLVED">Đã xử lý</option><option value="">Tất cả, gồm lịch sử</option>
        </SelectText></label>}
      </>}
      actions={<>
        {assetTab && canRequest && <Button icon={<FilePlus2 size={17} />} onClick={() => setRequestUnit(unit)}>Lập yêu cầu giải trình D+3</Button>}
        {tab === 'fuel' && canUseScreen('workExceptions', 'edit') && editable.length > 0 && <Button variant="outline" icon={<Settings size={16} />} onClick={() => { selectSetting(editable.find(row => row.complexCode === complex) || editable[0]); setConfiguring(true); }}>Cấu hình ngưỡng</Button>}
      </>}
    />
    {tab === 'fuel' && fuelFilter && <Button size="sm" variant="outline" onClick={() => { setFuelFilter(''); reset(); }}>Hiện toàn bộ xe</Button>}

    {error && !configuring && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}{notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
    {historyAsset && tab === 'fuel' ? <section aria-label="Lịch sử nhiên liệu theo tháng" className="space-y-4 rounded-xl border bg-white p-4 sm:p-6">
      <Button variant="outline" onClick={() => { setHistoryAsset(null); setHistory(null); }}>Quay lại danh sách</Button><h2 className="text-lg font-semibold">Lịch sử theo tháng · {historyAsset.assetCode}</h2><p>{historyAsset.assetName}</p>
      <label className="block max-w-48">Năm báo cáo<input aria-label="Năm lịch sử nhiên liệu" type="number" min="1" max={Number(reportToday().slice(0, 4))} className={input} value={historyYear || ''} onChange={e => setHistoryYear(Number(e.target.value))} /></label>
      {historyLoading ? <p role="status">Đang tải lịch sử theo tháng…</p> : <ResponsiveTable aria-label="Lịch sử nhiên liệu từng tháng" primaryColumns={[0, 1, 2, 3, 4]} paginate={false} className="w-full text-sm"><thead><tr>{['Tháng', 'Số lít định mức', 'Số lít nhận thực tế', 'Tỷ lệ %', 'Đánh giá'].map(label => <th key={label} className="border-b bg-slate-50 p-3 text-left">{label}</th>)}</tr></thead><tbody>{(history?.items || []).map(row => <tr key={`${row.month}:${row.id}`}><td className="border-b p-3 font-semibold">{row.month.slice(5)}/{row.month.slice(0, 4)}{!historyAsset.managementUnitId && <span className="block text-xs text-slate-600">{row.unitName}</span>}</td><td className="border-b p-3">{number(row.standard)}</td><td className="border-b p-3">{number(row.actual)}</td><td className="border-b p-3">{row.ratioPercent == null ? '—' : row.ratioPercent.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}</td><td className={`border-b p-3 ${row.state === 'VIOLATION' ? 'text-red-700' : row.state === 'REVIEW' ? 'text-amber-800' : 'text-slate-700'}`}>{flag(row)}</td></tr>)}</tbody></ResponsiveTable>}
      <p className="text-sm text-slate-500">Tỷ lệ = Thực nhận ÷ Định mức × 100. Thiếu số liệu hoặc định mức bằng 0 hiển thị “—”.</p>
    </section> : fuelDetail && tab === 'fuel' ? <section aria-label="Căn cứ nhiên liệu tháng" className="space-y-4 rounded-xl border bg-white p-4 sm:p-6">
      <Button variant="outline" onClick={() => setFuelDetail(null)}>Quay lại danh sách</Button><h2 className="text-lg font-semibold">{fuelDetail.assetCode} · {fuelDetail.assetName}</h2><p>{fuelDetail.unitName} · Tháng {fuelDetail.month} · Lũy kế đến {fuelDetail.asOf}</p>
      <div className="grid gap-3 sm:grid-cols-3">{[['Tổng định mức', fuelDetail.standard], ['Tổng thực nhận', fuelDetail.actual], ['Chênh lệch', fuelDetail.difference]].map(([label, value], index) => <div key={String(label)} className="rounded-xl border p-3"><div className="text-sm text-slate-600">{label}</div><strong className={index === 2 ? balanceClass(value as number | null) : ''}>{index === 2 ? signed(value as number | null) : number(value as number | null)} lít</strong></div>)}</div>
      <p className="rounded-xl bg-slate-50 p-3">{fuelDetail.reason}</p>
      <DataTable title="Nhật ký dùng để tính nhiên liệu" data={(fuelDetail.sources || []).map(row => ({ ...row, id: `${row.kind}:${row.id}`, reportId: row.id }))}
        useGlobalFilters={false} showSearch={false} showExport={false} primaryColumns={['day', 'jobName', 'standard', 'received', 'actions']}
        columns={[
          { key: 'day', title: 'Ngày' },
          { key: 'jobName', title: 'Công việc', render: row => row.kind === 'WORK' ? row.jobName || 'Nhật ký công việc' : 'Báo cáo tình trạng xe' },
          { key: 'standard', title: 'Định mức (lít)', render: row => number(row.standard) },
          { key: 'received', title: 'Thực nhận (lít)', render: row => number(row.received) },
          { key: 'actions', title: 'Tác vụ', render: row => row.kind === 'WORK' ? links([row.reportId])
            : canUseScreen('operationalReports') ? <Link className="font-semibold text-emerald-800 underline" to={vehicleDayUrl(fuelDetail.assetKey, row.day, fuelDetail.managementUnitId)}>Xem xe-ngày</Link> : `#${row.reportId}` },
        ]} />
      {fuelDetail.explanationId && canUseScreen('exceptionExplanations') && <Link className="font-semibold text-emerald-800 underline" to={`/giai-trinh-ngoai-le?id=${fuelDetail.explanationId}`}>Đã xử lý qua giải trình GT-{fuelDetail.explanationId}</Link>}
      <FuelExplanationLinks assetKey={fuelDetail.assetKey} month={fuelDetail.month} managementUnitId={fuelDetail.managementUnitId ?? (unit ? Number(unit) : undefined)} />
    </section> : evidenceDetail ? evidenceDetail : tab === 'fuel' ? <DataTable data={fuel?.items || []} columns={fuelColumns} primaryColumns={['asset', 'unitName', 'standard', 'actual', 'difference', 'ratio', 'status', 'user', 'actions']} serverSide sortDirection={sortDirection} onSortDirectionChange={setSortDirection} controlledPage={page} totalItems={fuel?.total || 0} onPageChange={setPage} pageSize={limit} onPageSizeChange={value => { setLimit(value); setPage(1); }} showSearch={false} showExport={false} useGlobalFilters={false} isLoading={loading} /> : <DataTable data={missing} columns={missingColumns} primaryColumns={['asset', 'unitName', 'date', 'warning', 'status', 'user', 'actions']} serverSide sortDirection={sortDirection} onSortDirectionChange={setSortDirection} controlledPage={page} totalItems={missingTotal} onPageChange={setPage} pageSize={limit} onPageSizeChange={value => { setLimit(value); setPage(1); }} showSearch={false} showExport={false} useGlobalFilters={false} isLoading={loading} />}
    <Modal isOpen={configuring} onClose={() => !busy && setConfiguring(false)} title="Cấu hình ngưỡng cảnh báo nhiên liệu tháng" size="lg" footer={<div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setConfiguring(false)}>Hủy bỏ</Button><Button disabled={busy || loading} onClick={() => void save()}>Lưu cấu hình</Button></div>}>
      <div className="space-y-4">
        <label className="block">Khu liên hợp<SelectText aria-label="Khu liên hợp cấu hình" className={input} value={complex} onChange={value => { const row = editable.find(row => row.complexCode === value); if (row) selectSetting(row); }} disabled={busy}>{editable.map(row => <option key={row.complexCode} value={row.complexCode}>{row.complexName || row.complexCode}</option>)}</SelectText></label>
        <label className="block">Ngày hiệu lực<input aria-label="Ngày hiệu lực cấu hình" type="date" className={input} value={effective} min={setting?.version ? reportToday() : undefined} onChange={e => setEffective(e.target.value)} /></label>
        <label className="block">Ngưỡng chênh lệch (%)
          <input aria-label="Ngưỡng chênh lệch cảnh báo" aria-describedby="fuel-threshold-hint" type="number" min="0" step="any" placeholder="Chưa cấu hình" className={input} value={tolerance} onChange={e => setTolerance(e.target.value)} />
          <span id="fuel-threshold-hint" className="mt-1 block text-sm text-slate-600">Để trống nếu chỉ theo dõi số liệu.</span>
        </label>
        <label className="block">Lý do thay đổi<textarea aria-label="Lý do thay đổi cấu hình" maxLength={2000} rows={3} className={input} value={reason} onChange={e => setReason(e.target.value)} /></label>
        {error && <p role="alert" className="text-red-800">{error}</p>}
        <details className="text-sm text-slate-600">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">Cách tính</summary>
          <p>Tỷ lệ tháng = Thực nhận ÷ Định mức × 100. Cảnh báo ngoài khoảng 100% ± ngưỡng.</p>
        </details>
        {!!setting?.history.length && <details className="space-y-2">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">Lịch sử cấu hình</summary>
          {[...setting.history].reverse().map(row => <div key={row.version} className="rounded-xl border p-3 text-sm"><p>Phiên bản {row.version} · {row.effectiveFrom} · {row.actorName}</p><p>Ngưỡng {row.config.fuelTolerancePercent == null ? 'chưa cấu hình' : `${number(row.config.fuelTolerancePercent)}%`}</p><p>{row.reason}</p></div>)}
        </details>}
      </div>
    </Modal>
  </div>;
}
