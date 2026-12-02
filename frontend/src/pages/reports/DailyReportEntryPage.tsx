import { ListToolbar } from '../../components/filters/ListToolbar';
import { WorkFenceSelect } from '../../components/fleet/WorkFenceSelect';
import { DailyAssignmentPicker } from './DailyAssignmentPicker';
import { DailyReportDayReview } from './DailyReportDayReview';
import { WorkDailyReportsPage } from './WorkDailyReportsPage';
import { DiaryControlsPage } from './DiaryControlsPage';
import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { SelectText } from '../../components/common/SelectText';
import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { dailyReportsApi, DailyContext, DailyEntry, DailyHistory, DailyStatus } from '../../api/dailyReportsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, useHeaderUnitFilterOnly } from '../../store/usePermissions';
import { Button } from '../../components/common/Button';
import { ExcelExportPhase, ExcelExportProgressButton, paintExcelExportProgress } from '../../components/common/ExcelExportButton';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { DailyReportListTable } from './DailyReportListTable';
import { DailyReportDuplicateWarning } from './DailyReportDuplicateWarning';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';
import { DAILY_STATUSES, blank, changeDailyMeter, changeDailyAsset, dailyAssetCodeOptions, dailyAssetNameOptions, dailyPayload, dailySupplementalLabel, dateInMonth, DailyForm as FormState, type DailyReportCreateState, numericKeys, readDailyReportPending, reportToday as today, validReportMonth } from '../../utils/dailyReportForm';

export { DAILY_STATUSES };
const input = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none focus:border-emerald-600 sm:text-sm';
const emptyContext: DailyContext = { units: [], jobs: [], assets: [] };
const display = (value: unknown) => value == null || value === '' ? '—' : String(value);
const DailyReportImport = lazy(() => import('./DailyReportImport').then(module => ({ default: module.DailyReportImport })));

type DiaryTab = 'reports' | 'review' | 'assignments';

export function DailyReportEntryPage() {
  const [params, setParams] = useSearchParams();
  const user = useAppStore(state => state.currentUser);
  const writer = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '');
  const canCreate = writer && canUseScreen('dailyReports', 'create');
  const canEdit = writer && canUseScreen('dailyReports', 'edit');
  const canConfirm = writer && canUseScreen('dailyReports', 'confirm');
  const canReturn = writer && canUseScreen('dailyReports', 'cancel');
  const requestedView = params.get('view');
  const linkedReport = requestedView === 'assignments' && params.has('reportId');
  const tabs: { id: DiaryTab; label: string }[] = [{ id: 'reports', label: 'Báo cáo ngày' }];
  if (canConfirm || canReturn) tabs.push({ id: 'review', label: 'Duyệt theo ngày' });
  if (canCreate) tabs.push({ id: 'assignments', label: 'Nhập theo việc' });
  const active = (!linkedReport && tabs.find(tab => tab.id === requestedView)?.id) || 'reports';
  const openTab = (tab: DiaryTab) => {
    const next = new URLSearchParams(params);
    next.delete('assignmentId');
    next.delete('reportId');
    if (tab === 'reports') next.delete('view');
    else next.set('view', tab);
    setParams(next);
  };
  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">Nhập báo cáo ngày</h1>
    <div role="tablist" aria-label="Nhật ký ngày" className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1.5 sm:gap-2"
      onKeyDown={event => {
        const index = tabs.findIndex(tab => tab.id === active);
        const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
        openTab(tabs[next].id);
      }}>
      {tabs.map(tab => <Button key={tab.id} id={`diary-tab-${tab.id}`} type="button" role="tab" aria-selected={active === tab.id} aria-controls="diary-tab-panel"
        tabIndex={active === tab.id ? 0 : -1} variant={active === tab.id ? 'primary' : 'ghost'}
        className="min-h-11 flex-1 px-2 text-center sm:flex-none sm:px-5" onClick={() => openTab(tab.id)}>{tab.label}</Button>)}
    </div>
    <section id="diary-tab-panel" role="tabpanel" aria-labelledby={`diary-tab-${active}`} className="min-w-0">
      {linkedReport || active === 'assignments' && params.has('assignmentId')
        ? <WorkDailyReportsPage embedded />
        : <DailyReportMonthPage tab={active} writer={writer} canCreate={canCreate} canEdit={canEdit} canConfirm={canConfirm} canReturn={canReturn} />}
    </section>
  </div>;
}

function DailyReportMonthPage({ tab, writer, canCreate, canEdit, canConfirm, canReturn }: {
  tab: DiaryTab; writer: boolean; canCreate: boolean; canEdit: boolean; canConfirm: boolean; canReturn: boolean;
}) {
  const headerUnitOnly = useHeaderUnitFilterOnly();
  const location = useLocation();
  const navigate = useNavigate(), [params, setParams] = useSearchParams();
  const month = validReportMonth(params.get('month')), unit = params.get('unit') || '', status = params.get('status') || '';
  const dayParam = params.get('day') || '';
  const parsedDay = new Date(`${dayParam}T00:00:00Z`);
  const day = dayParam.startsWith(`${month}-`) && Number.isFinite(+parsedDay) && parsedDay.toISOString().slice(0, 10) === dayParam ? dayParam : '';
  const date = day || dateInMonth(month);
  const period = day ? { date: day } : { month };
  const changeFilter = (key: string, value: string) => { const next = new URLSearchParams(params); next.set('month', month); if (key === 'month') { next.delete('day'); next.delete('date'); } value ? next.set(key, value) : next.delete(key); setParams(next, { replace: true }); setPage(1); };
  const moveMonth = (offset: number) => { const day = new Date(`${month}-01T00:00:00Z`); day.setUTCMonth(day.getUTCMonth() + offset); changeFilter('month', day.toISOString().slice(0, 7)); };
  const user = useAppStore(state => state.currentUser);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [importOpen, setImportOpen] = useState(false);
  const [page, setPage] = useState(1), [limit, setLimit] = useState(30);
  const [context, setContext] = useState<DailyContext>(emptyContext), [editorContext, setEditorContext] = useState<DailyContext>(emptyContext);
  const [rows, setRows] = useState<DailyEntry[]>([]), [total, setTotal] = useState(0), [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0), [error, setError] = useState(''), [notice, setNotice] = useState<string>(typeof location.state?.dailyNotice === 'string' ? location.state.dailyNotice : '');
  const [form, setForm] = useState<FormState | null>(null), [editing, setEditing] = useState<DailyEntry | null>(null), [readOnly, setReadOnly] = useState(false);
  const [busy, setBusy] = useState(false), [formError, setFormError] = useState(''), [contextLoading, setContextLoading] = useState(false);
  const [history, setHistory] = useState<DailyHistory[] | null>(null), [historyLoading, setHistoryLoading] = useState(false), [returnReason, setReturnReason] = useState('');
  const [exporting, setExporting] = useState<ExcelExportPhase | null>(null);
  const [windowsOpen, setWindowsOpen] = useState(false);
  const [revisionReason, setRevisionReason] = useState('');
  const [incorrectAsset, setIncorrectAsset] = useState(false);
  const [inlineReturn, setInlineReturn] = useState<DailyEntry | null>(null);
  const refresh = useCallback((event?: Event) => { if ((event as CustomEvent)?.detail?.scopeChanged) { setPage(1); setParams(previous => { const next = new URLSearchParams(previous); next.delete('unit'); return next; }, { replace: true }); } setRevision(value => value + 1); }, [setParams]);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    const refs = dailyReportsApi.context(date, undefined, controller.signal);
    const reports = tab === 'reports'
      ? dailyReportsApi.list({ includeActivity: '1', ...period, managementUnitId: unit ? Number(unit) : undefined, status: status || undefined, sortDirection, page, limit }, controller.signal)
      : undefined;
    Promise.all([refs, reports])
      .then(([options, data]) => {
        if (controller.signal.aborted) return;
        setContext(options);
        if (data) { setRows(data.items); setTotal(data.total); }
      })
      .catch(e => { if (!controller.signal.aborted) { setRows([]); setTotal(0); setError(apiErrorMessage(e)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [tab, month, day, date, unit, status, page, limit, revision, sortDirection]);
  useEffect(() => {
    if (!form) return;
    const controller = new AbortController(); setContextLoading(true); setEditorContext(emptyContext);
    dailyReportsApi.context(form.reportDate, Number(form.managementUnitId) || undefined, controller.signal).then(setEditorContext)
      .catch(e => { if (!controller.signal.aborted) setFormError(apiErrorMessage(e)); })
      .finally(() => { if (!controller.signal.aborted) setContextLoading(false); });
    return () => controller.abort();
  }, [form?.reportDate, form?.managementUnitId]);

  const headerUnit = useAppStore(state => state.selectedManagementUnit);
  const createUnit = unit || (headerUnitOnly && context.units.some(row => String(row.id) === headerUnit) ? headerUnit : '');
  const scopeKey = useAppStore(state => `${state.selectedKLH}:${state.selectedRegion}:${state.selectedManagementUnit}`);
  const tabUnit = unit || (context.units.some(row => String(row.id) === headerUnit) ? headerUnit : '');
  const openCreatePage = (unitId = createUnit, state?: DailyReportCreateState) => {
    navigate(`/nhap-bao-cao-ngay/tao-moi?${new URLSearchParams({ month, unit: unitId })}`, { state });
  };
  const openImport = () => {
    if (readDailyReportPending(user?.id)) openCreatePage();
    else setImportOpen(true);
  };
  const open = (row?: DailyEntry, view = false) => {
    setIncorrectAsset(false);
    if (row?.assignmentId) { const next = new URLSearchParams(params); next.set('view', 'assignments'); next.set('reportId', String(row.id)); next.set('date', row.reportDate.slice(0, 10)); next.set('month', month); next.delete('assignmentId'); navigate(`/nhap-bao-cao-ngay?${next}`); return; }
    setRevisionReason(String(row?.valuesJson.revisionReason || ''));
    setEditing(row || null); setReadOnly(view); setFormError(''); setReturnReason(''); setHistory(null);
    const values = row?.valuesJson;
    setForm(row ? { ...blank, ...Object.fromEntries(Object.keys(blank).map(key => [key, values?.[key] == null ? '' : String(values[key])])), meterType: row.meterType, activity: row.reportKind === 'ACTIVITY' ? row.activity || 'READY_IDLE' : 'WORKING', activityReason: row.reason || String(values?.activityReason || ''),
      reportDate: row.reportDate.slice(0, 10), managementUnitId: String(row.managementUnitId), clientRequestId: row.clientRequestId,
      assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, jobId: row.jobId } as FormState
      : { ...blank, reportDate: date, managementUnitId: unit, clientRequestId: crypto.randomUUID() });
  };
  const save = async (submit: boolean) => {
    if (!form || busy || contextLoading || !(editing ? rowCanEdit : canCreate)) return;
    if (!form.assetKey || form.activity === 'WORKING' && (!form.jobId || !form.operatorName.trim() || !form.workLocation.trim())) { setFormError('Chọn xe/MMTB, công việc, nhân sự vận hành và vị trí làm việc.'); return; }
    if (submit && editing?.status === 'REVISION_REQUESTED' && !revisionReason.trim()) { setFormError('Nhập lý do sửa trước khi gửi lại Trưởng Cơ giới XN.'); return; }
    if (form.activity !== 'WORKING' && !form.activityReason.trim()) { setFormError('Nhập lý do xe không hoạt động.'); return; }
    const payload = { ...dailyPayload(form, submit, editing?.version), revisionReason: revisionReason.trim() };
    setBusy(true); setFormError('');
    try { await dailyReportsApi.save(payload, editing?.id); setForm(null); setNotice(submit ? 'Đã gửi báo cáo, chờ xác nhận.' : 'Đã lưu nháp báo cáo ngày.'); refresh(); }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const transition = async (action: 'submit' | 'confirm' | 'reject', report = editing, inline = false) => {
    if (!report || busy) return;
    if (action === 'reject' && !returnReason.trim()) { setFormError('Nhập lý do trả lại báo cáo.'); return; }
    const reason = inline && action === 'confirm' ? '' : returnReason.trim();
    setBusy(true); setFormError(''); setError(''); setNotice('');
    try {
      if (report.reportKind === 'ACTIVITY') await fleetOperationsApi.transitionDay(report, action, reason);
      else if (!inline && action === 'reject' && incorrectAsset) await dailyReportsApi.transition(report, action, reason, true);
      else await dailyReportsApi.transition(report, action, reason);
      if (inline) {
        setInlineReturn(null);
        if (status && rows.length === 1 && action !== 'submit') setPage(value => Math.max(1, value - 1));
      } else setForm(null);
      setNotice(action === 'confirm' ? 'Đã duyệt báo cáo.' : action === 'reject' ? 'Đã trả lại báo cáo để chỉnh sửa.' : 'Đã gửi báo cáo.');
      refresh();
    } catch (e) {
      (inline && action === 'confirm' ? setError : setFormError)(apiErrorMessage(e));
    } finally { setBusy(false); }
  };
  const loadHistory = async () => {
    if (!editing || historyLoading) return; setHistoryLoading(true); setFormError('');
    try { setHistory(await dailyReportsApi.history(editing.id, editing.reportKind === 'ACTIVITY')); } catch (e) { setFormError(apiErrorMessage(e)); } finally { setHistoryLoading(false); }
  };
  const exportRows = async () => {
    if (exporting) return; setExporting('fetch'); setError('');
    try {
      const all = await dailyReportsApi.exportRows({ includeActivity: '1', ...period, managementUnitId: unit ? Number(unit) : undefined, status: status || undefined, sortDirection });
      setExporting('build');
      await paintExcelExportProgress();
      const XLSX = await import('xlsx');
      const book = XLSX.utils.book_new();
      const data = [['STT', ...DAILY_REPORT_FIELDS.map(field => field.label), 'Tình trạng hoạt động', 'Lý do không hoạt động', 'Nguyên nhân nhập bù'], ...all.map((row, index) => [sortDirection === 'desc' ? all.length - index : index + 1, ...DAILY_REPORT_FIELDS.map(field => row.valuesJson[field.key] ?? ''), row.activity || 'WORKING', row.valuesJson.activityReason || '', row.valuesJson.lateEntryReason || ''])];
      const sheet = XLSX.utils.aoa_to_sheet(data); sheet['!cols'] = data[0].map(() => ({ wch: 23 }));
      XLSX.utils.book_append_sheet(book, sheet, 'Báo cáo ngày');
      setExporting('download');
      await paintExcelExportProgress();
      XLSX.writeFile(book, `Bao-cao-ngay-${month}.xlsx`);
    } catch (e) { setError(apiErrorMessage(e)); } finally { setExporting(null); }
  };
  const asset = editorContext.assets.find(asset => `${asset.type}:${asset.id}` === form?.assetKey);
  const selectAsset = (key: string) => {
    if (!form) return;
    const change = changeDailyAsset(form, key, editorContext.assets);
    if (change) setForm({ ...form, ...change });
  };
  const job = editorContext.jobs.find(job => job.id === form?.jobId);
  const manager = editorContext.teamLeaders?.find(leader => String(leader.id) === form?.teamLeaderEmployeeId)?.fullName;
  const meterTotal = form && form.meterStart !== '' && form.meterEnd !== '' ? Number(form.meterEnd) - Number(form.meterStart) : null;
  const sameAsset = !!editing && form?.assetKey === `${editing.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${editing.vehicleId || editing.implementId}`;
  const formValue = (key: string): string | number | null => {
    if (!form) return null;
    if (readOnly) return editing?.valuesJson[key] ?? null;
    if (key === 'equipmentName') return sameAsset ? editing!.valuesJson.equipmentName : asset?.name || '';
    if (key === 'equipmentCode') return sameAsset ? editing!.valuesJson.equipmentCode : asset?.code || '';
    if (key === 'teamLeaderName') return manager || '';
    if (key === 'jobName') return editing?.jobId === form.jobId ? editing.valuesJson.jobName : job?.name || '';
    if (key === 'operatingTotal') return meterTotal != null && meterTotal >= 0 ? Math.round(meterTotal * 1e6) / 1e6 : null;
    if (key === 'standardFuel') return meterTotal != null && meterTotal >= 0 && form.fuelRate !== '' ? Math.round(meterTotal * Number(form.fuelRate) * 1e6) / 1e6 : null;
    return form[key as keyof FormState] ?? null;
  };
  const activityRow = editing?.reportKind === 'ACTIVITY';
  const rowCanEdit = activityRow ? canUseScreen('vehicleDayReports', 'edit') : canEdit;
  const rowCanConfirm = activityRow ? canUseScreen('vehicleDayReports', 'confirm') : canConfirm;
  const rowCanReturn = activityRow ? canUseScreen('vehicleDayReports', 'cancel') : canReturn;
  const reviewActions = (row: DailyEntry) => {
    const confirm = row.reportKind === 'ACTIVITY' ? canUseScreen('vehicleDayReports', 'confirm') : canConfirm;
    const reject = row.reportKind === 'ACTIVITY' ? canUseScreen('vehicleDayReports', 'cancel') : canReturn;
    if (!writer) return null;
    return <>
      {row.status === 'SUBMITTED_ON_TIME' && confirm && <Button size="sm" disabled={busy || loading} onClick={() => void transition('confirm', row, true)}>Duyệt</Button>}
      {['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(row.status) && reject && <Button size="sm" variant="outline" className="text-rose-700" disabled={busy || loading} onClick={() => { setReturnReason(''); setFormError(''); setInlineReturn(row); }}>Từ chối</Button>}
    </>;
  };
  const close = () => { if (!busy) setForm(null); };
  const reportBody = form && <div className="space-y-4">
        {formError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{formError}</p>}
        {editing?.status === 'REVISION_REQUESTED' && <><p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Lý do trả lại: {editing.valuesJson.returnReason || 'Xem lịch sử báo cáo'}</p>{!readOnly && <label className="block text-sm font-semibold">Lý do sửa<textarea aria-label="Lý do sửa báo cáo" className={input} value={revisionReason} maxLength={2000} onChange={e => setRevisionReason(e.target.value)} /></label>}</>}
        {!readOnly && <DailyReportDuplicateWarning rows={[form]} excludeId={editing?.id} revision={revision} />}
        {!readOnly && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">Nhập và xác nhận đến D+3. Ô thiếu số liệu để trống. Phiếu đã gửi chỉ sửa khi được trả lại.</p>}
        {readOnly && editing ? <DailyReportListTable rows={[editing]} detail /> : <><fieldset disabled={busy || readOnly} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Ngày làm việc<input aria-label="Ngày làm việc" type="date" max={today()} className={input} value={form.reportDate} onChange={event => setForm({ ...form, reportDate: event.target.value, assetKey: '', supplementalAssetKey: '' })} /></label>
          <label className="min-w-0 text-sm font-semibold">Đơn vị cơ giới<SearchableSelect ariaLabel="Đơn vị nhập báo cáo" className="mt-1" heightClass="h-11" value={form.managementUnitId} disabled={busy || readOnly} onChange={value => setForm({ ...form, managementUnitId: value, assetKey: '', supplementalAssetKey: '' })} emptyValue="" placeholder="Chọn đơn vị" options={(editorContext.units.length ? editorContext.units : context.units).map(unit => ({ value: String(unit.id), label: unit.name, subLabel: unit.code }))} /></label>
          <label className="text-sm font-semibold">Loại đồng hồ<SelectText aria-label="Loại đồng hồ báo cáo" className={input} value={form.meterType} onChange={value => setForm({ ...form, ...changeDailyMeter(form, value as 'HOURS'|'KM', editorContext?.assets||[]) })}><option value="HOURS">Giờ máy (h)</option><option value="KM">Quãng đường (km)</option></SelectText></label>
        </fieldset>
        {contextLoading && !readOnly && <p role="status" className="text-sm text-slate-500">Đang tải xe và danh mục công việc…</p>}
        <fieldset disabled={busy || readOnly || contextLoading} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {form.activity !== 'WORKING' && <label className="block text-sm font-semibold sm:col-span-2">Lý do không hoạt động<textarea aria-label="Lý do không hoạt động" className={input} value={form.activityReason} maxLength={2000} onChange={e => setForm({ ...form, activityReason: e.target.value })} /></label>}
          {DAILY_REPORT_FIELDS.filter(field => field.key !== 'workDate' && (form.activity === 'WORKING' || ['equipmentName', 'equipmentCode', 'receivedFuel', 'notes'].includes(field.key))).map(field => <label key={field.key} className={'min-w-0 text-sm font-semibold ' + (field.key === 'notes' ? 'sm:col-span-2 lg:col-span-3' : '')}>{field.label}
            {field.key === 'equipmentName' && !readOnly ? <SearchableSelect ariaLabel="Chọn xe hoặc MMTB báo cáo" className="mt-1" heightClass="h-11" value={form.assetKey} emptyValue="" disabled={busy || contextLoading || !form.managementUnitId} placeholder={sameAsset && !asset ? String(formValue('equipmentName') || '') : 'Tìm mã hoặc tên xe/MMTB'} options={dailyAssetNameOptions(editorContext.assets)}
              onChange={selectAsset} />
              : field.key === 'equipmentCode' && !readOnly && asset ? <SearchableSelect ariaLabel="Mã MMTB" className="mt-1" heightClass="h-11"
                value={form.assetKey} clearable={false} disabled={busy || contextLoading}
                title="Chọn mã MMTB cùng chủng loại" options={dailyAssetCodeOptions(editorContext.assets, asset)}
                onChange={selectAsset} />
              : field.key === 'teamLeaderName' && !readOnly ? <SearchableSelect ariaLabel="Tên đội trưởng quản lý" className="mt-1" heightClass="h-11" value={form.teamLeaderEmployeeId} emptyValue="" disabled={busy || contextLoading} placeholder="Chọn đội trưởng quản lý" options={(editorContext.teamLeaders || []).map(leader => ({ value: String(leader.id), label: leader.fullName, subLabel: leader.empCode }))} onChange={id => setForm({ ...form, teamLeaderEmployeeId: id })} />
              : field.key === 'jobName' && !readOnly ? <SearchableSelect ariaLabel="Hạng mục công việc" className="mt-1" heightClass="h-11" value={form.jobId} emptyValue="" disabled={busy || contextLoading} placeholder="Tìm tên công việc trong danh mục" options={editorContext.jobs.map(job => ({ value: job.id, label: job.name, subLabel: job.code }))} onChange={id => setForm({ ...form, jobId: id, outputUnit: editorContext.jobs.find(job => job.id === id)?.metadataJson?.targetUnit || '' })} />
              : field.key === 'jobCode' && !readOnly ? <SearchableSelect ariaLabel="Chọn công việc báo cáo" className="mt-1" heightClass="h-11" value={form.jobId} emptyValue="" disabled={busy || contextLoading} placeholder="Tìm mã hoặc tên công việc" options={editorContext.jobs.map(job => ({ value: job.id, label: job.code, subLabel: job.name }))} onChange={id => setForm({ ...form, jobId: id, outputUnit: editorContext.jobs.find(job => job.id === id)?.metadataJson?.targetUnit || '' })} />
                : numericKeys.includes(field.key) && !readOnly ? <input aria-label={field.label} type="number" step="any" min="0" max={['actualHours', 'idleHours'].includes(field.key) ? 24 : undefined} className={input} value={String(form[field.key as keyof FormState])} onChange={event => setForm({ ...form, [field.key]: event.target.value })} />
                  : ['operatorName', 'workLocation', 'outputUnit', 'notes'].includes(field.key) && !readOnly ? (field.key === 'notes' ? <textarea aria-label={field.label} rows={2} maxLength={2000} className={input} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })} /> : <input aria-label={field.label} className={input} maxLength={field.key === 'workLocation' ? 1000 : 191} value={String(form[field.key as keyof FormState])} onChange={event => setForm({ ...form, [field.key]: event.target.value })} />)
                    : <span className="mt-1 flex min-h-11 break-words rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-sm font-normal">{display(formValue(field.key === 'jobCode' ? 'jobCode' : field.key))}</span>}
          </label>)}
          {readOnly ? dailySupplementalLabel(editing?.valuesJson) && <div className="text-sm"><b>Thiết bị bổ sung</b><p>{dailySupplementalLabel(editing?.valuesJson)}</p></div>
            : ((asset && !!editorContext.supplementalAssets?.length) || form.supplementalAssetKey) && <label className="min-w-0 text-sm font-semibold">
              Thiết bị bổ sung<SearchableSelect ariaLabel="Thiết bị bổ sung" className="mt-1" heightClass="h-11"
                disabled={busy || contextLoading} value={form.supplementalAssetKey} emptyValue=""
                placeholder={form.supplementalAssetKey && form.supplementalAssetKey === editing?.valuesJson.supplementalAssetKey ? dailySupplementalLabel(editing.valuesJson) : 'Chọn thiết bị bổ sung'}
                options={dailyAssetNameOptions(editorContext.supplementalAssets)} onChange={value => setForm({ ...form, supplementalAssetKey: value })} />
            </label>}
        </fieldset>
        {form.activity === 'WORKING' && <WorkFenceSelect choices={editorContext.workFences} assetKey={form.assetKey} value={form.workFenceId} disabled={readOnly || busy} onChange={value => setForm({ ...form, workFenceId: value })} />}
        <label className="block text-sm font-semibold">Nguyên nhân nhập bù<textarea aria-label="Nguyên nhân nhập bù" className={input} maxLength={2000} value={form.lateEntryReason} onChange={e => setForm({ ...form, lateEntryReason: e.target.value })} /></label>
        </>}
        {!readOnly && <p className="text-xs text-slate-500">Định mức đang nhập: {form.meterType === 'KM' ? 'l/km' : 'l/h'}. Tổng giờ/km = đồng hồ cuối − đầu; tiêu hao theo định mức = tổng giờ/km × định mức. Không dùng số định mức thay số nhiên liệu thực nhận.</p>}
        {readOnly && editing && <p className="whitespace-pre-wrap text-sm">Lý do không hoạt động: {editing.valuesJson.activityReason || "—"}<br />Nguyên nhân nhập bù: {editing.valuesJson.lateEntryReason || "—"}</p>}
        {readOnly && editing && <div className="space-y-3 border-t pt-3"><div className="flex flex-wrap items-center gap-2"><AuditUserPopover createdUser={editing.createdBy.fullName} updatedUser={editing.updatedBy.fullName} createdDate={editing.createdAt} updatedDate={editing.updatedAt} /><span className="text-sm">Đơn vị: {display(editing.valuesJson.unitName)}</span></div><p className="text-sm">{DAILY_STATUSES[editing.status]} · Người nhập: {editing.createdBy.fullName}{editing.confirmedBy ? ` · Người xác nhận: ${editing.confirmedBy.fullName}` : ''}</p>
          {['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(editing.status) && rowCanReturn && <label className="block text-sm font-semibold">Lý do trả lại<textarea aria-label="Lý do trả lại báo cáo" maxLength={2000} className={input} value={returnReason} onChange={event => setReturnReason(event.target.value)} /></label>}
          {['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(editing.status) && rowCanReturn && <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={incorrectAsset} onChange={event => setIncorrectAsset(event.target.checked)} />Từ chối vì chọn sai xe/MMTB</label>}
          <Button variant="outline" disabled={historyLoading} onClick={() => void loadHistory()}>{historyLoading ? 'Đang tải lịch sử…' : 'Xem lịch sử chỉnh sửa'}</Button>
          {history?.map(event => <div key={event.id} className="rounded-xl border p-3 text-sm"><b>{event.actor.fullName}</b> · {new Date(event.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' })}<p>{event.oldValue ? DAILY_STATUSES[event.oldValue.status] : 'Tạo mới'} → {DAILY_STATUSES[event.newValue.status]}{event.reason ? ` · ${event.reason}` : ''}</p><details className="mt-2"><summary className="cursor-pointer text-emerald-800">Số liệu thay đổi</summary><dl className="mt-2 space-y-2">{DAILY_REPORT_FIELDS.filter(field => event.oldValue?.valuesJson[field.key] !== event.newValue.valuesJson[field.key]).map(field => <div key={field.key}><dt className="text-xs text-slate-500">{field.label}</dt><dd className="break-words">{display(event.oldValue?.valuesJson[field.key])} → {display(event.newValue.valuesJson[field.key])}</dd></div>)}{event.oldValue?.valuesJson.supplementalAssetKey !== event.newValue.valuesJson.supplementalAssetKey && <div><dt className="text-xs text-slate-500">Thiết bị bổ sung</dt><dd>{display(dailySupplementalLabel(event.oldValue?.valuesJson))} → {display(dailySupplementalLabel(event.newValue.valuesJson))}</dd></div>}</dl></details></div>)}
          {history?.length === 0 && <p className="text-sm text-slate-500">Chưa có lịch sử.</p>}
        </div>}
      </div>;
  const reportActions = <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy} onClick={close}>{readOnly ? 'Quay lại danh sách' : 'Đóng'}</Button>{readOnly && editing && <>{rowCanEdit && ['DRAFT', 'REVISION_REQUESTED'].includes(editing.status) && <Button variant="outline" onClick={() => open(editing)}>Sửa báo cáo</Button>}{canCreate && <Button variant="outline" onClick={() => navigate(`/nhap-bao-cao-ngay/tao-moi?month=${month}&unit=${editing.managementUnitId}`, { state: { continueReport: editing } })}>Tạo tiếp</Button>}</>}{!readOnly && <><Button variant="outline" disabled={busy || contextLoading} onClick={() => void save(false)}>Lưu nháp</Button><Button disabled={busy || contextLoading} onClick={() => void save(true)}>{busy ? 'Đang lưu…' : 'Lưu và gửi báo cáo'}</Button></>}
        {readOnly && editing?.status === 'SUBMITTED_ON_TIME' && rowCanConfirm && <Button disabled={busy} onClick={() => void transition('confirm')}>Duyệt</Button>}
        {readOnly && editing && ['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(editing.status) && rowCanReturn && <Button variant="outline" disabled={busy} onClick={() => void transition('reject')}>Từ chối</Button>}
      </div>;
  if (tab !== 'reports') return <div className="min-w-0 space-y-3 pb-6">
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {tab === 'review'
      ? <DailyReportDayReview key={scopeKey + ':' + tabUnit} date={date} unit={tabUnit} units={context.units} onSaved={refresh} />
      : <DailyAssignmentPicker key={scopeKey + ':' + tabUnit} date={params.get('date') || date} unit={tabUnit} units={context.units} search={params.toString()} revision={revision} />}
  </div>;
  if (form && readOnly) return <section aria-label="Báo cáo ngày" className="min-w-0 space-y-4 pb-4">
    
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-extrabold">Chi tiết báo cáo ngày</h1><Button variant="outline" disabled={busy} onClick={close}>Quay lại danh sách</Button></header>
    <div className="min-w-0 rounded-2xl border bg-white p-3 sm:p-5">{reportBody}</div>
    <footer className="sticky bottom-0 z-20 rounded-xl border bg-white p-3 shadow-sm">{reportActions}</footer>
  </section>;
  return <div className="space-y-4 pb-6">
    
    {canUseScreen('reportWindows') && <details onToggle={event => setWindowsOpen(event.currentTarget.open)} className="rounded-xl border bg-white p-3"><summary className="cursor-pointer font-semibold text-emerald-800">Cho phép nhập bù quá D+3</summary>{windowsOpen && <DiaryControlsPage embeddedMode="windows" onSaved={refresh} />}</details>}
    <section className="rounded-2xl border bg-white p-4 space-y-4">
      <ListToolbar
      search={<label className="text-sm font-semibold">Tháng báo cáo<input aria-label="Tháng lọc báo cáo" type="month" className={input} value={month} onChange={event => { if (event.target.value) changeFilter('month', event.target.value); }} /></label>}
      filters={<>
        {!headerUnitOnly && <label className="min-w-0 text-sm font-semibold">Đơn vị cơ giới<SearchableSelect ariaLabel="Đơn vị lọc báo cáo" className="mt-1" heightClass="h-11" value={unit} onChange={value => changeFilter('unit', value)} emptyValue="" emptyOptionLabel="Tất cả đơn vị trong phạm vi" placeholder="Tất cả đơn vị trong phạm vi" options={context.units.map(unit => ({ value: String(unit.id), label: unit.name, subLabel: unit.code }))} /></label>}
        <label className="text-sm font-semibold">Trạng thái<SelectText aria-label="Trạng thái báo cáo" className={input} value={status} onChange={value => changeFilter('status', value)}><option value="">Tất cả trạng thái</option>{Object.entries(DAILY_STATUSES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</SelectText></label>
      </>}
      actions={<>
        <div className="flex flex-wrap gap-2">{headerUnitOnly && unit && <Button variant="outline" onClick={() => changeFilter('unit', '')}>Bỏ lọc đơn vị từ liên kết</Button>}{canCreate && <Button onClick={() => openCreatePage()}>Tạo báo cáo ngày</Button>}</div>
      </>}
    />
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap items-center gap-2"><Button variant="outline" onClick={() => moveMonth(-1)}>Tháng trước</Button><Button variant="outline" onClick={() => changeFilter('month', today().slice(0, 7))}>Tháng hiện tại</Button><Button variant="outline" onClick={() => moveMonth(1)}>Tháng sau</Button>{day && <Button variant="outline" onClick={() => changeFilter('day', '')}>Xem cả tháng</Button>}<span className="text-sm text-slate-500">{total} dòng báo cáo {day ? `ngày ${day.split('-').reverse().join('/')}` : `trong tháng ${month.slice(5)}/${month.slice(0, 4)}`}</span></div><div className="ml-auto flex flex-wrap items-start justify-end gap-2">
        {canCreate && <Button variant="outline" disabled={loading} onClick={openImport} icon={<Upload className="h-4 w-4" aria-hidden="true" />}>Nhập Excel</Button>}
        {canUseScreen('dailyReports', 'export') && <ExcelExportProgressButton variant="outline" phase={exporting} disabled={loading} onClick={() => void exportRows()} />}
      </div></div>
    </section>
    {canCreate && importOpen && <Suspense fallback={<p role="status">Đang mở hộp nhập Excel…</p>}>
      <DailyReportImport month={month} initialUnit={createUnit} units={context.units} onClose={() => setImportOpen(false)} onImport={(unitId, imported) => openCreatePage(unitId, { imported })} />
    </Suspense>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <DailyReportListTable diary sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); }} rows={rows} page={page} limit={limit} total={total} loading={loading} onPage={setPage} onLimit={value => { setLimit(value); setPage(1); }} onOpen={row => open(row, true)} reviewActions={reviewActions} />

    <Modal isOpen={!!inlineReturn} onClose={() => { if (!busy) setInlineReturn(null); }} title="Từ chối báo cáo ngày">
      {inlineReturn && <form className="space-y-3" onSubmit={event => { event.preventDefault(); void transition('reject', inlineReturn, true); }}>
        <p className="break-words text-sm text-slate-700">{inlineReturn.valuesJson.equipmentName || inlineReturn.valuesJson.equipmentCode} · {inlineReturn.reportDate.slice(0, 10).split('-').reverse().join('/')}</p>
        <label className="block text-sm font-semibold">Lý do trả lại<textarea aria-label="Lý do trả lại báo cáo" className={input} rows={3} maxLength={2000} required disabled={busy} value={returnReason} onChange={event => setReturnReason(event.target.value)} /></label>
        {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setInlineReturn(null)}>Hủy</Button>
          <Button type="submit" variant="danger" disabled={busy || !returnReason.trim()}>{busy ? 'Đang trả lại…' : 'Xác nhận từ chối'}</Button>
        </div>
      </form>}
    </Modal>
    <Modal isOpen={!!form && !readOnly} onClose={close} title={editing ? 'Sửa báo cáo ngày' : 'Thêm dòng báo cáo ngày'} size="3xl" closeLabel="Đóng" footer={reportActions}>{reportBody}</Modal>
  </div>;
}
