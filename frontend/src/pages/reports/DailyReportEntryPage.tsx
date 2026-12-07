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
import { canUseScreen, useHeaderUnitFilterOnly, usePermissions } from '../../store/usePermissions';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { TableRowActions } from '../../components/common/TableRowActions';
import { DataTable, type Column } from '../../components/data-display/DataTable';
import { WorkListSummary, workListCriteria } from '../../components/operations/WorkListSummary';
import { WorkDateFields } from '../../components/filters/WorkDateFields';
import { type WorkDateRange, workDateRange, workMonthRange } from '../../utils/workDateRange';

import { ExcelExportPhase, ExcelExportProgressButton, paintExcelExportProgress } from '../../components/common/ExcelExportButton';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { diaryRowLinks, diaryRecordPath } from './DiaryRowTools';
import { DiaryProductionSheet, diaryProductionValues } from './DiaryProductionSheet';
import { DailyReportListTable } from './DailyReportListTable';
import { DailyReportDuplicateWarning } from './DailyReportDuplicateWarning';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';
import { activityLabels, DAILY_STATUSES, WORK_DIARY_STATUSES, blank, changeDailyMeter, changeDailyAsset, dailyAssetCodeOptions, dailyAssetNameOptions, dailyPayload, dailySupplementalLabel, dateInMonth, DailyForm as FormState, type DailyReportCreateState, numericKeys, readDailyReportPending, reportToday as today, validReportMonth } from '../../utils/dailyReportForm';

export { DAILY_STATUSES };
const input = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none focus:border-emerald-600 sm:text-sm';
const emptyContext: DailyContext = { units: [], jobs: [], assets: [] };
const display = (value: unknown) => value == null || value === '' ? '—' : String(value);
const DailyReportImport = lazy(() => import('./DailyReportImport').then(module => ({ default: module.DailyReportImport })));

type DiaryTool = 'review' | 'assignments';

export function DailyReportEntryPage() {
  const [params] = useSearchParams();
  const user = useAppStore(state => state.currentUser);
  const writer = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '');
  const canCreate = writer && canUseScreen('dailyReports', 'create');
  const canEdit = writer && canUseScreen('dailyReports', 'edit');
  const canConfirm = writer && canUseScreen('dailyReports', 'confirm');
  const canReview = canConfirm || writer && (canUseScreen('vehicleDayReports', 'confirm') || canUseScreen('vehicleDayReports', 'cancel'));

  const { state } = useLocation();
  const assignmentView = params.get('view') === 'assignments';
  const assignmentEditor = assignmentView && (params.has('reportId') || canCreate && params.has('assignmentId'));
  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">Nhập báo cáo ngày</h1>
    {typeof state?.diaryNotice === 'string' && state.diaryNotice && <p role="status" className="rounded-xl bg-emerald-50 p-3">{state.diaryNotice}</p>}
    {assignmentEditor
      ? <section aria-label="Nhập theo việc" className="min-w-0"><WorkDailyReportsPage embedded /></section>
      : <DailyReportMonthPage writer={writer} canCreate={canCreate} canEdit={canEdit} canConfirm={canConfirm} canReview={canReview} />}
  </div>;
}

function DailyReportMonthPage({ writer, canCreate, canEdit, canConfirm, canReview }: {
  writer: boolean; canCreate: boolean; canEdit: boolean; canConfirm: boolean; canReview: boolean;
}) {
  const headerUnitOnly = useHeaderUnitFilterOnly();
  const location = useLocation();
  const navigate = useNavigate(), [params, setParams] = useSearchParams();
  const requestedTool = params.get('view');
  const reviewOpen = canReview && requestedTool === 'review';
  const assignmentsOpen = canCreate && requestedTool === 'assignments';
  const month = validReportMonth(params.get('month')), unit = params.get('unit') || '';
  const status = params.get('status') || (reviewOpen ? 'SUBMITTED_ON_TIME' : '');
  const dayParam = params.get('day') || '';
  const parsedDay = new Date(dayParam + 'T00:00:00Z');
  const day = dayParam.startsWith(month + '-') && Number.isFinite(+parsedDay) && parsedDay.toISOString().slice(0, 10) === dayParam ? dayParam : '';
  const customPeriod = params.has('fromDate') || params.has('toDate');
  const range = workDateRange(params, day ? { fromDate: day, toDate: day } : workMonthRange(month));
  const { fromDate, toDate } = range;
  const invalidRange = fromDate > toDate;
  const date = customPeriod && !invalidRange && (today() < fromDate || today() > toDate) ? fromDate : day || dateInMonth(month);
  const period = customPeriod ? range : day ? { date: day } : { month };
  const changeFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set('month', month);
    if (key === 'month') for (const rangeKey of ['day', 'date', 'fromDate', 'toDate']) next.delete(rangeKey);
    if (key === 'status') next.delete('view');
    value ? next.set(key, value) : next.delete(key);
    setParams(next, { replace: true }); setPage(1);
  };
  const changeRange = (key: keyof WorkDateRange, value: string) => {
    const next = new URLSearchParams(params);
    const first = key === 'fromDate' ? value : fromDate;
    next.set('month', first.slice(0, 7)); next.delete('day'); next.delete('date');
    next.set('fromDate', first);
    next.set('toDate', key === 'toDate' ? value : toDate);
    setParams(next, { replace: true }); setPage(1);
  };
  const resetFilters = () => {
    const next = new URLSearchParams(params);
    for (const key of ['month', 'day', 'date', 'fromDate', 'toDate', 'status', 'unit', 'view']) next.delete(key);
    setParams(next, { replace: true }); setPage(1);
  };
  const toggleTool = (tool: DiaryTool) => {
    const next = new URLSearchParams(params);
    next.delete('assignmentId');
    next.delete('reportId');
    if (requestedTool === tool) next.delete('view');
    else next.set('view', tool);
    if (status) next.set('status', status);
    setParams(next);
  };
  const moveMonth = (offset: number) => { const day = new Date(month + '-01T00:00:00Z'); day.setUTCMonth(day.getUTCMonth() + offset); changeFilter('month', day.toISOString().slice(0, 7)); };
  const user = useAppStore(state => state.currentUser);
  const groupCode = usePermissions(state => state.access?.groupCode);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [importOpen, setImportOpen] = useState(false);
  const [page, setPage] = useState(1), [limit, setLimit] = useState(30);
  const [context, setContext] = useState<DailyContext>(emptyContext), [editorContext, setEditorContext] = useState<DailyContext>(emptyContext);
  const [rows, setRows] = useState<DailyEntry[]>([]), [total, setTotal] = useState(0), [loading, setLoading] = useState(true);
  const [statusCounts, setStatusCounts] = useState<Partial<Record<DailyStatus, number>>>();
  const [revision, setRevision] = useState(0), [error, setError] = useState(''), [notice, setNotice] = useState<string>(typeof location.state?.dailyNotice === 'string' ? location.state.dailyNotice : '');
  const [form, setForm] = useState<FormState | null>(null), [editing, setEditing] = useState<DailyEntry | null>(null), [readOnly, setReadOnly] = useState(false);
  const [busy, setBusy] = useState(false), [formError, setFormError] = useState(''), [contextLoading, setContextLoading] = useState(false);
  const [history, setHistory] = useState<DailyHistory[] | null>(null), [historyLoading, setHistoryLoading] = useState(false), [returnReason, setReturnReason] = useState('');
  const [exporting, setExporting] = useState<ExcelExportPhase | null>(null);
  const [windowsOpen, setWindowsOpen] = useState(false);
  const [revisionReason, setRevisionReason] = useState('');
  const [inlineReturn, setInlineReturn] = useState<DailyEntry | null>(null);
  const refresh = useCallback((event?: Event) => { if ((event as CustomEvent)?.detail?.scopeChanged) { setPage(1); setParams(previous => { const next = new URLSearchParams(previous); next.delete('unit'); return next; }, { replace: true }); } setRevision(value => value + 1); }, [setParams]);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    const refs = dailyReportsApi.context(date, undefined, controller.signal);
    if (invalidRange) { setRows([]); setTotal(0); setStatusCounts(undefined); }
    const reports = !invalidRange
      ? dailyReportsApi.list({ includeActivity: '1', ...period, managementUnitId: unit ? Number(unit) : undefined, status: status || undefined, sortDirection, page, limit }, controller.signal)
      : undefined;
    Promise.all([refs, reports])
      .then(([options, data]) => {
        if (controller.signal.aborted) return;
        setContext(options);
        if (data) { setRows(data.items); setTotal(data.total); setStatusCounts(data.statusCounts); }
      })
      .catch(e => { if (!controller.signal.aborted) { setRows([]); setTotal(0); setStatusCounts(undefined); setError(apiErrorMessage(e)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [month, day, date, customPeriod, fromDate, toDate, invalidRange, unit, status, page, limit, revision, sortDirection]);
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
  const toolUnit = unit || (context.units.some(row => String(row.id) === headerUnit) ? headerUnit : '');
  const openCreatePage = (unitId = createUnit, state?: DailyReportCreateState) => {
    navigate(`/nhap-bao-cao-ngay/tao-moi?${new URLSearchParams({ month, unit: unitId })}`, { state });
  };
  const openImport = () => {
    if (readDailyReportPending(user?.id)) openCreatePage();
    else setImportOpen(true);
  };
  const open = (row?: DailyEntry, view = false) => {
    if (row && row.reportKind !== 'ACTIVITY' && (row.assignmentId || view && row.displayCode)) {
      navigate(diaryRecordPath(row.id), { state: { dailyListSearch: location.search } });
      return;
    }
    setRevisionReason(String(row?.valuesJson.revisionReason || ''));
    setEditing(row || null); setReadOnly(view); setFormError(''); setReturnReason(''); setHistory(null);
    const values = row?.valuesJson;
    setForm(row ? { ...blank, ...Object.fromEntries(Object.keys(blank).map(key => [key, values?.[key] == null ? '' : String(values[key])])), meterType: row.meterType, activity: row.reportKind === 'ACTIVITY' ? row.activity || 'READY_IDLE' : 'WORKING', activityReason: row.reason || String(values?.activityReason || ''),
      reportDate: row.reportDate.slice(0, 10), managementUnitId: String(row.managementUnitId), clientRequestId: row.clientRequestId,
      assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, jobId: row.jobId } as FormState
      : { ...blank, reportDate: date, managementUnitId: unit, clientRequestId: crypto.randomUUID() });
  };
  const editId = Number(params.get('editId'));
  useEffect(() => {
    if (!canEdit || !Number.isSafeInteger(editId) || editId < 1) return;
    const controller = new AbortController();
    dailyReportsApi.get(editId, controller.signal).then(row => {
      if (!controller.signal.aborted && !row.assignmentId && ['DRAFT', 'REVISION_REQUESTED'].includes(row.status)) open(row);
    }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [editId, canEdit]);
  const save = async (submit: boolean) => {
    if (!form || busy || contextLoading || !(editing ? rowCanEdit : canCreate)) return;
    if (!form.assetKey || form.activity === 'WORKING' && (!form.jobId || !form.operatorName.trim() || !form.workLocation.trim())) { setFormError('Chọn xe/MMTB, công việc, nhân sự vận hành và vị trí làm việc.'); return; }
    if (submit && editing?.status === 'REVISION_REQUESTED' && !revisionReason.trim()) { setFormError('Nhập lý do sửa trước khi gửi lại Trưởng Cơ giới XN.'); return; }
    if (form.activity !== 'WORKING' && !form.activityReason.trim()) { setFormError('Nhập lý do xe không hoạt động.'); return; }
    const payload = { ...dailyPayload(form, submit, editing?.version), revisionReason: revisionReason.trim() };
    setBusy(true); setFormError('');
    try { const saved = await dailyReportsApi.save(payload, editing?.id); setForm(null); setNotice(saved.displayCode ? 'Đã lưu nhật ký ' + saved.displayCode + '.' : submit ? 'Đã gửi báo cáo, chờ xác nhận.' : 'Đã lưu nháp báo cáo ngày.'); refresh(); }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const transition = async (action: 'submit' | 'confirm' | 'reject', report = editing, inline = false) => {
    if (!report || busy || action === 'reject' && report.reportKind !== 'ACTIVITY') return;
    if (action === 'reject' && !returnReason.trim()) { setFormError('Nhập lý do trả lại báo cáo.'); return; }
    const reason = inline && action === 'confirm' ? '' : returnReason.trim();
    setBusy(true); setFormError(''); setError(''); setNotice('');
    try {
      if (report.reportKind === 'ACTIVITY') await fleetOperationsApi.transitionDay(report, action, reason);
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
    if (exporting || invalidRange) return; setExporting('fetch'); setError('');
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
  const rowCanReturn = activityRow && canUseScreen('vehicleDayReports', 'cancel');
  const reviewActions = (row: DailyEntry) => {
    const confirm = row.reportKind === 'ACTIVITY' ? canUseScreen('vehicleDayReports', 'confirm') : canConfirm;
    const reject = row.reportKind === 'ACTIVITY' && canUseScreen('vehicleDayReports', 'cancel');
    if (!writer) return null;
    return <>
      {diaryRowLinks(row, user?.role, groupCode, location.search)}
      {row.status === 'SUBMITTED_ON_TIME' && confirm && <Button size="sm" disabled={busy || loading} onClick={() => void transition('confirm', row, true)}>Duyệt</Button>}
      {(row.status === 'SUBMITTED_ON_TIME' || row.reportKind === 'ACTIVITY' && row.status === 'ACCEPTED') && reject && <Button size="sm" variant="outline" className="text-rose-700" disabled={busy || loading} onClick={() => { setReturnReason(''); setFormError(''); setInlineReturn(row); }}>Từ chối</Button>}
    </>;
  };
  const reportColumns: Column<DailyEntry>[] = [
    { key: 'workCode', title: 'ID công việc', render: row => display(row.workCode) },
    { key: 'diaryCode', title: 'ID nhật ký', render: row => display(row.displayCode) },
    { key: 'date', title: 'Ngày làm việc', render: row => row.reportDate.slice(0, 10).split('-').reverse().join('/') },
    { key: 'title', title: 'Công việc', render: row => <b>{display(row.valuesJson.assignmentTitle || row.valuesJson.jobName || activityLabels[row.activity || ''])}</b> },
    { key: 'asset', title: 'Xe/MMTB', render: row => <>{display(row.valuesJson.equipmentCode)}<br />{row.valuesJson.equipmentName}
      {dailySupplementalLabel(row.valuesJson) && <p className="text-xs text-slate-600">Kèm {dailySupplementalLabel(row.valuesJson)}</p>}</> },
    { key: 'driver', title: 'Tài xế', render: row => <b>{display(row.valuesJson.operatorName)}</b> },
    { key: 'leader', title: 'Đội trưởng quản lý', render: row => display(row.valuesJson.teamLeaderName) },
    { key: 'unit', title: 'Đơn vị', render: row => display(row.valuesJson.unitName || row.snapshotJson?.unitName) },
    ...DAILY_REPORT_FIELDS.filter(field => !['workDate', 'equipmentName', 'equipmentCode', 'operatorName', 'teamLeaderName'].includes(field.key))
      .map(field => ({ key: field.key, title: field.label, render: (row: DailyEntry) => field.key === 'actualOutput'
        && row.valuesJson.actualOutput != null && row.valuesJson.outputUnit ? String(row.valuesJson.actualOutput) + ' ' + row.valuesJson.outputUnit : display(row.valuesJson[field.key]) })),
    { key: 'activity', title: 'Tình trạng hoạt động', render: row => display(activityLabels[row.activity || 'WORKING']) },
    { key: 'reason', title: 'Lý do không hoạt động', render: row => display(row.valuesJson.activityReason || row.reason) },
    { key: 'late', title: 'Nguyên nhân nhập bù', render: row => display(row.valuesJson.lateEntryReason) },
    { key: 'status', title: 'Trạng thái', render: row => <Badge variant={row.status === 'ACCEPTED' ? 'green' : row.status === 'SUBMITTED_ON_TIME' ? 'blue' : 'gray'}>{(row.reportKind === 'ACTIVITY' ? DAILY_STATUSES : WORK_DIARY_STATUSES)[row.status]}</Badge> },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdUser={row.createdBy?.fullName || '—'} createdDate={row.createdAt} updatedUser={row.updatedBy?.fullName || '—'} updatedDate={row.updatedAt} /> },
    { key: 'actions', title: 'Tác vụ', render: row => <>
      <TableRowActions onView={() => open(row, true)} viewTitle={row.displayCode ? 'Xem nhật ký ' + row.displayCode : 'Xem / Xử lý'} />
      {reviewActions(row)}
    </> },
  ];
  const close = () => { if (!busy) setForm(null); };
  const reportBody = form && <div className="space-y-4">
        {formError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{formError}</p>}
        {editing?.status === 'REVISION_REQUESTED' && <><p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Lý do trả lại: {editing.valuesJson.returnReason || 'Xem lịch sử báo cáo'}</p>{!readOnly && <label className="block text-sm font-semibold">Lý do sửa<textarea aria-label="Lý do sửa báo cáo" className={input} value={revisionReason} maxLength={2000} onChange={e => setRevisionReason(e.target.value)} /></label>}</>}
        {!readOnly && <DailyReportDuplicateWarning rows={[form]} excludeId={editing?.id} revision={revision} />}
        {!readOnly && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">Nhập và xác nhận đến D+3. Ô thiếu số liệu để trống. Trưởng Cơ giới XN có thể chỉnh sửa số liệu sau khi gửi.</p>}
        {readOnly && editing ? activityRow ? <DailyReportListTable rows={[editing]} detail /> : <DiaryProductionSheet
          values={diaryProductionValues(editing)} diaryCode={editing.displayCode} unit={String(editing.valuesJson.unitName || '')}
          title={editing.valuesJson.assignmentTitle} editor={editing.valuesJson.lastEditorName} editedAt={editing.valuesJson.lastEditedAt} /> : <><fieldset disabled={busy || readOnly} className="grid gap-3 sm:grid-cols-2">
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
        {readOnly && editing && activityRow && <p className="whitespace-pre-wrap text-sm">Lý do không hoạt động: {editing.valuesJson.activityReason || "—"}<br />Nguyên nhân nhập bù: {editing.valuesJson.lateEntryReason || "—"}</p>}
        {readOnly && editing && activityRow && <div className="space-y-3 border-t pt-3"><div className="flex flex-wrap items-center gap-2"><AuditUserPopover createdUser={editing.createdBy.fullName} updatedUser={editing.updatedBy.fullName} createdDate={editing.createdAt} updatedDate={editing.updatedAt} /><span className="text-sm">Đơn vị: {display(editing.valuesJson.unitName)}</span></div><p className="text-sm">{DAILY_STATUSES[editing.status]} · Người nhập: {editing.createdBy.fullName}{editing.confirmedBy ? ` · Người xác nhận: ${editing.confirmedBy.fullName}` : ''}</p>
          {['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(editing.status) && rowCanReturn && <label className="block text-sm font-semibold">Lý do trả lại<textarea aria-label="Lý do trả lại báo cáo" maxLength={2000} className={input} value={returnReason} onChange={event => setReturnReason(event.target.value)} /></label>}
          <Button variant="outline" disabled={historyLoading} onClick={() => void loadHistory()}>{historyLoading ? 'Đang tải lịch sử…' : 'Xem lịch sử chỉnh sửa'}</Button>
          {history?.map(event => <div key={event.id} className="rounded-xl border p-3 text-sm"><b>{event.actor.fullName}</b> · {new Date(event.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' })}<p>{event.oldValue ? DAILY_STATUSES[event.oldValue.status] : 'Tạo mới'} → {DAILY_STATUSES[event.newValue.status]}{event.reason ? ` · ${event.reason}` : ''}</p><details className="mt-2"><summary className="cursor-pointer text-emerald-800">Số liệu thay đổi</summary><dl className="mt-2 space-y-2">{DAILY_REPORT_FIELDS.filter(field => event.oldValue?.valuesJson[field.key] !== event.newValue.valuesJson[field.key]).map(field => <div key={field.key}><dt className="text-xs text-slate-500">{field.label}</dt><dd className="break-words">{display(event.oldValue?.valuesJson[field.key])} → {display(event.newValue.valuesJson[field.key])}</dd></div>)}{event.oldValue?.valuesJson.supplementalAssetKey !== event.newValue.valuesJson.supplementalAssetKey && <div><dt className="text-xs text-slate-500">Thiết bị bổ sung</dt><dd>{display(dailySupplementalLabel(event.oldValue?.valuesJson))} → {display(dailySupplementalLabel(event.newValue.valuesJson))}</dd></div>}</dl></details></div>)}
          {history?.length === 0 && <p className="text-sm text-slate-500">Chưa có lịch sử.</p>}
        </div>}
      </div>;
  const reportActions = <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy} onClick={close}>{readOnly ? 'Quay lại danh sách' : 'Đóng'}</Button>{readOnly && editing && activityRow && <>{rowCanEdit && ['DRAFT', 'REVISION_REQUESTED'].includes(editing.status) && <Button variant="outline" onClick={() => open(editing)}>Sửa báo cáo</Button>}{canCreate && <Button variant="outline" onClick={() => navigate(`/nhap-bao-cao-ngay/tao-moi?month=${month}&unit=${editing.managementUnitId}`, { state: { continueReport: editing } })}>Tạo tiếp</Button>}</>}{!readOnly && <><Button variant="outline" disabled={busy || contextLoading} onClick={() => void save(false)}>Lưu nháp</Button><Button disabled={busy || contextLoading} onClick={() => void save(true)}>{busy ? 'Đang lưu…' : 'Lưu và gửi báo cáo'}</Button></>}
        {readOnly && activityRow && editing?.status === 'SUBMITTED_ON_TIME' && rowCanConfirm && <Button disabled={busy} onClick={() => void transition('confirm')}>Duyệt</Button>}
        {readOnly && editing && ['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(editing.status) && rowCanReturn && <Button variant="outline" disabled={busy} onClick={() => void transition('reject')}>Từ chối</Button>}
      </div>;
  if (form && readOnly) return <section aria-label="Báo cáo ngày" className="min-w-0 space-y-4 pb-4">
    
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-extrabold">Chi tiết báo cáo ngày</h1><Button variant="outline" disabled={busy} onClick={close}>Quay lại danh sách</Button></header>
    <div className="min-w-0 rounded-2xl border bg-white p-3 sm:p-5">{reportBody}</div>
    {activityRow && <footer className="sticky bottom-0 z-20 rounded-xl border bg-white p-3 shadow-sm">{reportActions}</footer>}
  </section>;
  return <div className="space-y-4 pb-6">
    
    {canUseScreen('reportWindows') && <details onToggle={event => setWindowsOpen(event.currentTarget.open)} className="rounded-xl border bg-white p-3"><summary className="cursor-pointer font-semibold text-emerald-800">Cho phép nhập bù quá D+3</summary>{windowsOpen && <DiaryControlsPage embeddedMode="windows" onSaved={refresh} />}</details>}
    <ListToolbar criteria={<div className={workListCriteria}>
      <WorkDateFields range={range} invalid={invalidRange} onChange={changeRange} />
      {!headerUnitOnly && <label className="min-w-0 text-sm font-semibold sm:flex sm:items-center sm:gap-2.5">
        <span className="shrink-0">Xí nghiệp / đơn vị</span>
        <SearchableSelect ariaLabel="Đơn vị lọc báo cáo" className="mt-1 min-w-0 flex-1 sm:mt-0" heightClass="h-10"
          value={unit} onChange={value => changeFilter('unit', value)} emptyValue="" emptyOptionLabel="Tất cả đơn vị trong phạm vi"
          placeholder="Tất cả đơn vị trong phạm vi" options={context.units.map(unit => ({ value: String(unit.id), label: unit.name, subLabel: unit.code }))} />
      </label>}
    </div>}
      search={<div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => moveMonth(-1)}>Tháng trước</Button>
        <Button size="sm" variant="outline" onClick={() => changeFilter('month', today().slice(0, 7))}>Tháng hiện tại</Button>
        <Button size="sm" variant="outline" onClick={() => moveMonth(1)}>Tháng sau</Button>
        {day && <Button size="sm" variant="outline" onClick={() => changeFilter('day', '')}>Xem cả tháng</Button>}
      </div>}
      onReset={resetFilters}
      actions={<>
        {headerUnitOnly && unit && <Button variant="outline" onClick={() => changeFilter('unit', '')}>Bỏ lọc đơn vị từ liên kết</Button>}
        {canCreate && <Button onClick={() => openCreatePage()}>Tạo báo cáo ngày</Button>}
        {canCreate && <Button variant="outline" className="min-h-11 sm:min-h-10" aria-expanded={assignmentsOpen} aria-controls="diary-assignment-picker"
          onClick={() => toggleTool('assignments')}>Nhập theo việc</Button>}
        {canCreate && canUseScreen('workAssignments', 'create') && <Button variant="outline" onClick={() => navigate('/nhap-bao-cao-ngay/phat-sinh')}>Công việc phát sinh</Button>}
        {canCreate && <Button variant="outline" disabled={loading} onClick={openImport} icon={<Upload className="h-4 w-4" aria-hidden="true" />}>Nhập Excel</Button>}
        {canUseScreen('dailyReports', 'export') && <ExcelExportProgressButton variant="outline" phase={exporting} disabled={loading || invalidRange} onClick={() => void exportRows()} />}
      </>} />
    {canCreate && importOpen && <Suspense fallback={<p role="status">Đang mở hộp nhập Excel…</p>}>
      <DailyReportImport month={month} initialUnit={createUnit} units={context.units} onClose={() => setImportOpen(false)} onImport={(unitId, imported) => openCreatePage(unitId, { imported })} />
    </Suspense>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {invalidRange && <p role="alert" className="text-sm text-rose-700">Đến ngày phải từ ngày bắt đầu.</p>}
    <WorkListSummary loading={loading} selected={status} onSelect={value => changeFilter('status', value)} cards={[
      { id: '', label: 'Tổng báo cáo', count: statusCounts ? Object.values(statusCounts).reduce((sum, count) => sum + count, 0) : undefined, tone: 'total' },
      { id: 'DRAFT', label: WORK_DIARY_STATUSES.DRAFT, count: statusCounts && (statusCounts.DRAFT ?? 0), tone: 'draft' },
      { id: 'SUBMITTED_ON_TIME', label: WORK_DIARY_STATUSES.SUBMITTED_ON_TIME, count: statusCounts && (statusCounts.SUBMITTED_ON_TIME ?? 0), tone: 'pending' },
      { id: 'ACCEPTED', label: WORK_DIARY_STATUSES.ACCEPTED, count: statusCounts && (statusCounts.ACCEPTED ?? 0), tone: 'completed' },
      { id: 'REVISION_REQUESTED', label: WORK_DIARY_STATUSES.REVISION_REQUESTED, count: statusCounts && (statusCounts.REVISION_REQUESTED ?? 0), tone: 'revision' },
    ]} />
    {canReview && (status === 'SUBMITTED_ON_TIME' || reviewOpen) && <div className="flex justify-end">
      <Button variant="outline" className="min-h-11 sm:min-h-10" aria-expanded={reviewOpen} aria-controls="diary-day-review"
        onClick={() => toggleTool('review')}>Duyệt theo ngày</Button>
    </div>}
    {canReview && <section id="diary-day-review" aria-label="Duyệt theo ngày" hidden={!reviewOpen}>
      {reviewOpen && <DailyReportDayReview key={scopeKey + ':' + toolUnit + ':' + date} date={date} unit={toolUnit} units={context.units} onSaved={refresh} />}
    </section>}
    {canCreate && <section id="diary-assignment-picker" aria-label="Nhập theo việc" hidden={!assignmentsOpen}>
      {assignmentsOpen && <DailyAssignmentPicker key={scopeKey + ':' + toolUnit + ':' + date} date={params.get('date') || date}
        unit={toolUnit} units={context.units} search={params.toString()} revision={revision} />}
    </section>}
    <DataTable compact title="Danh sách báo cáo ngày" columns={reportColumns}
      primaryColumns={['workCode', 'diaryCode', 'date', 'title', 'asset', 'driver', 'leader', 'unit', 'status', 'user', 'actions']}
      data={rows} rowKey={row => (row.reportKind || 'WORK') + ':' + row.id} isLoading={loading}
      showSearch={false} showExport={false} useGlobalFilters={false} serverSide
      sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); }}
      controlledPage={page} totalItems={total} pageSize={limit} onPageChange={setPage} onPageSizeChange={value => { setLimit(value); setPage(1); }} />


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
