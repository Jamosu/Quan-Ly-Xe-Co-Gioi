import { workJobOptions } from '../../components/operations/workJobOptions';
import { WorkUnitSelect } from '../../components/operations/WorkUnitSelect';
import { DAILY_DIARY_WORKFLOW } from '../../utils/dailyReportForm';
import { BookOpen, FileSpreadsheet, Plus, Unlock } from 'lucide-react';
import { dailyReopenLimit } from '../../../../backend/src/common/utils/daily-diary-workflow';
import { WorkFilterSelect, WorkFilterStatus, WorkFilterText, WorkListToolbar } from '../../components/operations/WorkListToolbar';
import { workFilterOptions, workRecordFields } from '../../utils/workRecordFilters';
import { WorkFenceSelect } from '../../components/fleet/WorkFenceSelect';
import { DailyReportDayReview } from './DailyReportDayReview';
import { WorkDailyReportsPage } from './WorkDailyReportsPage';
import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { dailyReportsApi, DailyContext, DailyEntry, DailyListEntry, DailyStatusCounts } from '../../api/dailyReportsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, useHeaderUnitFilterOnly, usePermissions } from '../../store/usePermissions';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { TableRowActions } from '../../components/common/TableRowActions';
import { WorkListSummary } from '../../components/operations/WorkListSummary';
import type { WorkDateRange } from '../../utils/workDateRange';

import { ExcelExportPhase, ExcelExportProgressButton, paintExcelExportProgress } from '../../components/common/ExcelExportButton';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { canOpenDiaryBook, canReopenDiary, diaryRowLinks, reopenDiaryPath } from './DiaryRowTools';
import { DiaryLocationField } from './DiaryLocationField';
import { DiaryRecordAction } from './OperationalRecordPages';
import { dailyWorkTimeError, dailyWorkTimes } from '../../utils/dailyReportFields';
import { buildDailyWorkWorkbook, downloadDailyWorkWorkbook } from '../../utils/dailyWorkReportWorkbook';
import { DailyReportTodoTable } from './DailyReportListTable';
import { DailyReportDuplicateWarning } from './DailyReportDuplicateWarning';
import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';
import { updateDailyIdle, activityLabels, DAILY_STATUSES, WORK_DIARY_STATUSES, AWAITING_DIARY_ENTRY, blank, changeDailyAsset, dailyAssetCodeOptions, dailyAssetNameOptions, dailyDiaryListFilters, dailyPayload, dailySupplementalLabel, DailyForm as FormState, type DailyReportCreateState, numericKeys, reportToday as today } from '../../utils/dailyReportForm';

export { DAILY_STATUSES };
const input = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none focus:border-emerald-600 sm:text-sm';
const emptyContext: DailyContext = { units: [], jobs: [], assets: [] };
const display = (value: unknown) => value == null || value === '' ? '—' : String(value);
export function DailyReportEntryPage() {
  const user = useAppStore(state => state.currentUser);
  const { search } = useLocation();
  const [params] = useSearchParams();
  const writer = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '');
  const canCreate = writer && canUseScreen('dailyReports', 'create');
  const canEdit = writer && canUseScreen('dailyReports', 'edit');
  const canConfirm = !DAILY_DIARY_WORKFLOW.staffDirectCompletion && writer && canUseScreen('dailyReports', 'confirm');
  const canReview = !DAILY_DIARY_WORKFLOW.staffDirectCompletion && (canConfirm || writer && (canUseScreen('vehicleDayReports', 'confirm') || canUseScreen('vehicleDayReports', 'cancel')));

  const reopenId = Number(params.get('reportId'));
  if (params.get('action') === 'reopen' && Number.isSafeInteger(reopenId) && reopenId > 0)
    return <Navigate to={reopenDiaryPath([reopenId], search)} replace />;

  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">Nhập báo cáo ngày</h1>
    <DailyReportMonthPage writer={writer} canCreate={canCreate} canEdit={canEdit} canConfirm={canConfirm} canReview={canReview} />
  </div>;
}

function DailyReportMonthPage({ writer, canCreate, canEdit, canConfirm, canReview }: {
  writer: boolean; canCreate: boolean; canEdit: boolean; canConfirm: boolean; canReview: boolean;
}) {
  const headerUnitOnly = useHeaderUnitFilterOnly();
  const location = useLocation();
  const navigate = useNavigate(), [params, setParams] = useSearchParams();
  const requestedTool = params.get('view');
  const pendingOnly = canCreate && requestedTool === 'entry';
  const assignmentEditor = canEdit && requestedTool === 'assignments' && params.has('reportId') && params.get('edit') === '1';
  const action = params.get('action');
  const actionId = Number(params.get('reportId'));
  const recordAction = actionId > 0 && Number.isSafeInteger(actionId) && action === 'edit';
  const reviewOpen = canReview && requestedTool === 'review';
  const { month, unit, day, annual, range, fromDate, toDate, invalidRange, date, query } =
    useMemo(() => dailyDiaryListFilters(params), [params]);
  const rawStatus = params.get('status');
  const status = rawStatus === 'LATE_ENTRY' ? rawStatus : pendingOnly ? 'AWAITING_ENTRY' : rawStatus && DAILY_DIARY_WORKFLOW.staffDirectCompletion && rawStatus !== 'ACCEPTED' ? 'AWAITING_ENTRY' : rawStatus === 'DRAFT' || rawStatus === 'REVISION_REQUESTED' ? 'AWAITING_ENTRY' : rawStatus || (reviewOpen ? 'SUBMITTED_ON_TIME' : '');
  const changeFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (key === 'month') for (const rangeKey of ['day', 'date', 'fromDate', 'toDate']) next.delete(rangeKey);
    if (key === 'status' && !pendingOnly) next.delete('view');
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
  const toggleDayReview = () => {
    const next = new URLSearchParams(params);
    next.delete('assignmentId');
    next.delete('reportId');
    if (reviewOpen) next.delete('view');
    else next.set('view', 'review');
    if (status) next.set('status', status);
    setParams(next);
  };
  const openBatchEntry = () => {
    const next = new URLSearchParams(params);
    for (const key of ['view', 'date', 'assignmentId', 'reportId', 'action', 'edit', 'editId', 'diaryCode', 'workCode', 'planCode']) next.delete(key);
    if (status !== 'LATE_ENTRY') next.delete('status');
    navigate('/nhap-bao-cao-ngay/nhap-hang-loat?' + next, { state: { backSearch: location.search } });
  };
  const finishEntry = (message?: string) => {
    const next = new URLSearchParams(params);
    for (const key of ['assignmentId', 'reportId', 'edit', 'date', 'action']) next.delete(key);
    if (requestedTool === 'assignments') next.delete('view');
    setParams(next, { replace: true });
    if (message) { setNotice(message); setRevision(value => value + 1); }
  };
  const user = useAppStore(state => state.currentUser);
  const groupCode = usePermissions(state => state.access?.groupCode);
  const permissionUserId = usePermissions(state => state.userId);
  const bookGroup = user && permissionUserId === String(user.id) ? groupCode : undefined;
  const canSelectReopen = !pendingOnly && status === 'ACCEPTED' && canOpenDiaryBook(user?.role, bookGroup);
  const showUnitColumn = user?.role === 'SUPER_ADMIN' || !!(user && permissionUserId === String(user.id) && groupCode === 'A03');
  const showActions = !DAILY_DIARY_WORKFLOW.staffDirectCompletion || !pendingOnly && (!status || status === 'ACCEPTED') &&
    canOpenDiaryBook(user?.role, bookGroup);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>(location.state?.justImported ? 'desc' : 'asc');
  const [page, setPage] = useState(1), [limit, setLimit] = useState(location.state?.justImported ? 50 : 30);
  const [context, setContext] = useState<DailyContext>(emptyContext), [editorContext, setEditorContext] = useState<DailyContext>(emptyContext);
  const [rows, setRows] = useState<DailyListEntry[]>([]), [total, setTotal] = useState(0), [loading, setLoading] = useState(true);
  const [selectedReopen, setSelectedReopen] = useState<number[]>([]);
  const [allFiltered, setAllFiltered] = useState(false);
  const isReopenSelected = (id: number) => selectedReopen.includes(id) !== allFiltered;
  const eligibleReopen = canSelectReopen && !loading ? rows.flatMap(row => row.reportKind !== 'SCHEDULED' &&
    canReopenDiary(row, user?.role, bookGroup) ? [row.id] : []) : [];
  const allPageSelected = eligibleReopen.length > 0 && eligibleReopen.every(isReopenSelected);
  const [statusCounts, setStatusCounts] = useState<DailyStatusCounts>();
  const [revision, setRevision] = useState(0), [error, setError] = useState(''), [notice, setNotice] = useState<string>(typeof location.state?.diaryNotice === 'string' ? location.state.diaryNotice : '');
  const [form, setForm] = useState<FormState | null>(null), [editing, setEditing] = useState<DailyEntry | null>(null);
  const [busy, setBusy] = useState(false), [formError, setFormError] = useState(''), [contextLoading, setContextLoading] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [exporting, setExporting] = useState<ExcelExportPhase | null>(null);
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
      ? dailyReportsApi.diaryList({ ...query, ...(pendingOnly ? { scheduledOnly: '1' as const } : {}), status: status || undefined, sortDirection, page, limit }, controller.signal)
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
  }, [query, date, invalidRange, status, pendingOnly, page, limit, revision, sortDirection]);
  useEffect(() => {
    if (!form) return;
    const controller = new AbortController(); setContextLoading(true); setEditorContext(emptyContext);
    dailyReportsApi.context(form.reportDate, Number(form.managementUnitId) || undefined, controller.signal, !!form.managementUnitId)
      .then(refs => { if (!controller.signal.aborted) setEditorContext(refs); })
      .catch(e => { if (!controller.signal.aborted) setFormError(apiErrorMessage(e)); })
      .finally(() => { if (!controller.signal.aborted) setContextLoading(false); });
    return () => controller.abort();
  }, [form?.reportDate, form?.managementUnitId]);

  const headerUnit = useAppStore(state => state.selectedManagementUnit);
  const createUnit = unit || (headerUnitOnly && context.units.some(row => String(row.id) === headerUnit) ? headerUnit : context.units.length === 1 ? String(context.units[0].id) : '');
  const scopeKey = useAppStore(state => `${state.selectedKLH}:${state.selectedRegion}:${state.selectedManagementUnit}`);
  useEffect(() => { setAllFiltered(false); setSelectedReopen([]); }, [location.search, scopeKey, canSelectReopen]);
  const toggleReopenRows = (ids: number[], checked: boolean) => setSelectedReopen(current =>
    checked === allFiltered
      ? current.filter(id => !ids.includes(id))
      : [...new Set([...current, ...ids])].slice(0, allFiltered ? undefined : dailyReopenLimit));
  const toolUnit = unit || (context.units.some(row => String(row.id) === headerUnit) ? headerUnit : '');
  const openCreatePage = (unitId = createUnit, state?: DailyReportCreateState) => {
    navigate(`/nhap-bao-cao-ngay/tao-moi?${new URLSearchParams({ month, unit: unitId })}`, { state: { ...state, annualList: annual } });
  };
  const open = (row?: DailyEntry) => {
    setRevisionReason(String(row?.valuesJson.revisionReason || ''));
    setEditing(row || null); setFormError(''); setReturnReason('');
    const values = row?.valuesJson;
    setForm(row ? { ...blank, ...Object.fromEntries(Object.keys(blank).map(key => [key, values?.[key] == null ? '' : String(values[key])])), ...dailyWorkTimes(row.valuesJson), meterType: row.meterType, activity: row.reportKind === 'ACTIVITY' ? row.activity || 'READY_IDLE' : 'WORKING', activityReason: row.reason || String(values?.activityReason || ''),
      reportDate: row.reportDate.slice(0, 10), operatorEmployeeId: String(row.operatorEmployeeId ?? ''), managementUnitId: String(row.managementUnitId), clientRequestId: row.clientRequestId,
      assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, jobId: row.jobId } as FormState
      : { ...blank, reportDate: date, managementUnitId: unit, clientRequestId: crypto.randomUUID() });
  };
  const editId = Number(params.get('editId'));
  useEffect(() => {
    if (!canEdit || !Number.isSafeInteger(editId) || editId < 1) return;
    const controller = new AbortController();
    dailyReportsApi.get(editId, controller.signal).then(row => {
      if (!controller.signal.aborted && !row.assignmentId && (DAILY_DIARY_WORKFLOW.staffDirectCompletion ? ['DRAFT', 'REVISION_REQUESTED', 'SUBMITTED_ON_TIME'] : ['DRAFT', 'REVISION_REQUESTED']).includes(row.status)) open(row);
    }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [editId, canEdit]);
  const save = async (submit: boolean) => {
    if (!form || busy || contextLoading || !(editing ? rowCanEdit : canCreate)) return;
    if (!form.assetKey || form.activity === 'WORKING' && (!form.jobId || !form.operatorName.trim() || !form.workLocation.trim())) { setFormError('Chọn xe/MMTB, công việc, nhân sự vận hành và vị trí làm việc.'); return; }
    if (!DAILY_DIARY_WORKFLOW.staffDirectCompletion && submit && editing?.status === 'REVISION_REQUESTED' && !revisionReason.trim()) { setFormError('Nhập lý do sửa trước khi gửi lại Trưởng Cơ giới XN.'); return; }
    if (form.activity !== 'WORKING' && !form.activityReason.trim()) { setFormError('Nhập lý do xe không hoạt động.'); return; }
    const timeError = dailyWorkTimeError(form.workStartTime, form.workEndTime);
    if (timeError) { setFormError(timeError); return; }
    const payload = { ...dailyPayload(form, submit, editing?.version), revisionReason: revisionReason.trim() };
    setBusy(true); setFormError('');
    try { const saved = await dailyReportsApi.save(payload, editing?.id); setForm(null); setNotice(saved.displayCode ? 'Đã lưu nhật ký ' + saved.displayCode + '.' : submit ? DAILY_DIARY_WORKFLOW.staffDirectCompletion ? 'Đã lưu hoàn thành nhật ký.' : 'Đã gửi báo cáo, chờ xác nhận.' : 'Đã lưu nháp báo cáo ngày.'); refresh(); }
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
      setNotice(action === 'confirm' ? report.reportKind === 'ACTIVITY' ? 'Đã duyệt báo cáo.' : 'Đã xác nhận và khóa sổ nhật ký.' : action === 'reject' ? 'Đã trả lại báo cáo để chỉnh sửa.' : 'Đã gửi báo cáo.');
      refresh();
    } catch (e) {
      (inline && action === 'confirm' ? setError : setFormError)(apiErrorMessage(e));
    } finally { setBusy(false); }
  };
  const exportRows = async () => {
    if (exporting || invalidRange) return; setExporting('fetch'); setError('');
    try {
      const all = await dailyReportsApi.exportRows({ ...query, includeActivity: '1', status: status || undefined, sortDirection });
      setExporting('build');
      await paintExcelExportProgress();
      const book = await buildDailyWorkWorkbook(all.map(row => ({ values: row.valuesJson, unitId: row.managementUnitId, unitName: String(row.valuesJson.unitName || row.snapshotJson?.unitName || ''), extra: {
        unit: row.valuesJson.unitName || row.snapshotJson?.unitName,
        activity: activityLabels[row.activity || 'WORKING'], reason: row.valuesJson.activityReason || row.reason,
        lateReason: row.valuesJson.lateEntryReason, user: row.updatedBy?.fullName || row.createdBy?.fullName,
        status: row.status === 'ACCEPTED' ? 'Hoàn thành' : (row.reportKind === 'ACTIVITY' ? DAILY_STATUSES : WORK_DIARY_STATUSES)[row.status],
      } })), { title: 'NHẬT KÝ XE / MMTB', period: `Từ ngày ${fromDate.split('-').reverse().join('/')} đến ngày ${toDate.split('-').reverse().join('/')}${annual ? ' · Kèm nhật ký cũ chưa hoàn thành' : ''}`, sortDirection, splitByUnit: user?.role === 'SUPER_ADMIN',
        extraColumns: [...(showUnitColumn ? [{ key: 'unit', label: 'Đơn vị' }] : []), { key: 'activity', label: 'Tình trạng hoạt động' }, { key: 'reason', label: 'Lý do không hoạt động' }, { key: 'lateReason', label: 'Nguyên nhân nhập bù' }, { key: 'user', label: 'Người cập nhật' }, { key: 'status', label: 'Trạng thái' }],
      });
      setExporting('download');
      await paintExcelExportProgress();
      await downloadDailyWorkWorkbook(book, `Bao-cao-ngay-${fromDate}-${toDate}.xlsx`);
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
    if (key === 'equipmentName') return sameAsset ? editing!.valuesJson.equipmentName : asset?.name || '';
    if (key === 'equipmentCode') return sameAsset ? editing!.valuesJson.equipmentCode : asset?.code || '';
    if (key === 'teamLeaderName') return manager || '';
    if (key === 'jobName') return editing?.jobId === form.jobId ? editing.valuesJson.jobName : job?.name || '';
    if (key === 'operatingTotal') return meterTotal != null && meterTotal >= 0 ? Math.round(meterTotal * 1e6) / 1e6 : null;
    if (key === 'standardFuel') return meterTotal != null && meterTotal >= 0 && form.fuelRate !== '' ? Math.round(meterTotal * Number(form.fuelRate) * 1e6) / 1e6 : null;
    return form[key as keyof FormState] ?? null;
  };
  const operatorOptions = (editorContext.operatorEmployees || []).map(person => ({
    value: String(person.id), label: person.fullName, subLabel: person.empCode,
  }));
  if (form?.operatorEmployeeId && !operatorOptions.some(option => option.value === form.operatorEmployeeId))
    operatorOptions.push({ value: form.operatorEmployeeId, label: form.operatorName, subLabel: String(editing?.valuesJson.operatorCode || '') });
  const activityRow = editing?.reportKind === 'ACTIVITY';
  const rowCanEdit = activityRow ? canUseScreen('vehicleDayReports', 'edit') : canEdit;
  const reviewActions = (row: DailyEntry) => {
    if (DAILY_DIARY_WORKFLOW.staffDirectCompletion) return diaryRowLinks(row, user?.role, groupCode, location.search, false);
    const confirm = row.reportKind === 'ACTIVITY' ? canUseScreen('vehicleDayReports', 'confirm') : canConfirm;
    const reject = row.reportKind === 'ACTIVITY' && canUseScreen('vehicleDayReports', 'cancel');
    if (!writer) return null;
    return <>
      {diaryRowLinks(row, user?.role, groupCode, location.search)}
      {row.status === 'SUBMITTED_ON_TIME' && confirm && <Button size="sm" disabled={busy || loading} onClick={() => void transition('confirm', row, true)}>{row.reportKind === 'ACTIVITY' ? 'Duyệt' : 'Xác nhận và khóa sổ'}</Button>}
      {(row.status === 'SUBMITTED_ON_TIME' || row.reportKind === 'ACTIVITY' && row.status === 'ACCEPTED') && reject && <Button size="sm" variant="outline" className="text-rose-700" disabled={busy || loading} onClick={() => { setReturnReason(''); setFormError(''); setInlineReturn(row); }}>Từ chối</Button>}
    </>;
  };
  const renderRowActions = (row: DailyListEntry) => row.reportKind === 'SCHEDULED' ? null : <>
      {!DAILY_DIARY_WORKFLOW.staffDirectCompletion && row.reportKind === 'ACTIVITY' && row.status !== 'ACCEPTED' && canUseScreen('vehicleDayReports', 'edit') &&
        <TableRowActions onEdit={() => open(row)} editTitle="Sửa báo cáo ngày" />}
      {reviewActions(row)}
    </>;
  const close = () => { if (!busy) setForm(null); };
  const reportBody = form && <div className="space-y-4">
        {formError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{formError}</p>}
        {editing?.status === 'REVISION_REQUESTED' && <><p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Lý do trả lại: {editing.valuesJson.returnReason || 'Xem lịch sử báo cáo'}</p><label className="block text-sm font-semibold">Lý do sửa<textarea aria-label="Lý do sửa báo cáo" className={input} value={revisionReason} maxLength={2000} onChange={e => setRevisionReason(e.target.value)} /></label></>}
        <DailyReportDuplicateWarning rows={[form]} excludeId={editing?.id} revision={revision} />
        <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">Nhật ký quá D+3 vẫn lưu được và được ghi nhận trễ hạn. Ô thiếu số liệu để trống. Trưởng Cơ giới XN có thể chỉnh sửa số liệu sau khi gửi.</p>
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Ngày làm việc<input aria-label="Ngày làm việc" type="date" max={today()} className={input} value={form.reportDate} onChange={event => setForm({ ...form, reportDate: event.target.value, assetKey: '', supplementalAssetKey: '' })} /></label>
          <label className="min-w-0 text-sm font-semibold">Đơn vị cơ giới<SearchableSelect ariaLabel="Đơn vị nhập báo cáo" className="mt-1" heightClass="h-11" value={form.managementUnitId} disabled={busy} onChange={value => { if (value !== form.managementUnitId) setForm({ ...form, managementUnitId: value, assetKey: '', supplementalAssetKey: '', workLocation: '', workLocationId: '' }); }} emptyValue="" placeholder="Chọn đơn vị" options={(editorContext.units.length ? editorContext.units : context.units).map(unit => ({ value: String(unit.id), label: unit.name, searchText: unit.code }))} /></label>
        </fieldset>
        {contextLoading && <p role="status" className="text-sm text-slate-500">Đang tải xe và danh mục công việc…</p>}
        <fieldset disabled={busy || contextLoading} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {form.activity !== 'WORKING' && <label className="block text-sm font-semibold sm:col-span-2">Lý do không hoạt động<textarea aria-label="Lý do không hoạt động" className={input} value={form.activityReason} maxLength={2000} onChange={e => setForm({ ...form, activityReason: e.target.value })} /></label>}
          {DAILY_REPORT_FIELDS.filter(field => field.key !== 'workDate' && (form.activity === 'WORKING' || ['equipmentName', 'equipmentCode', 'receivedFuel', 'notes'].includes(field.key))).map(field => <label key={field.key} className={'min-w-0 text-sm font-semibold ' + (field.key === 'notes' ? 'sm:col-span-2 lg:col-span-3' : '')}>{field.label}
            {field.key === 'equipmentName' ? <SearchableSelect ariaLabel="Chọn xe hoặc MMTB báo cáo" className="mt-1" heightClass="h-11" value={form.assetKey} emptyValue="" disabled={busy || contextLoading || !form.managementUnitId} placeholder={sameAsset && !asset ? String(formValue('equipmentName') || '') : 'Tìm mã hoặc tên xe/MMTB'} options={dailyAssetNameOptions(editorContext.assets)}
              onChange={selectAsset} />
              : field.key === 'equipmentCode' && asset ? <SearchableSelect ariaLabel="Mã MMTB" className="mt-1" heightClass="h-11"
                value={form.assetKey} clearable={false} disabled={busy || contextLoading}
                title="Chọn mã MMTB cùng chủng loại" options={dailyAssetCodeOptions(editorContext.assets, asset)}
                onChange={selectAsset} />
              : field.key === 'teamLeaderName' ? <SearchableSelect ariaLabel="Tên đội trưởng quản lý" className="mt-1" heightClass="h-11" value={form.teamLeaderEmployeeId} emptyValue="" disabled={busy || contextLoading} placeholder="Chọn đội trưởng quản lý" options={(editorContext.teamLeaders || []).map(leader => ({ value: String(leader.id), label: leader.fullName, subLabel: leader.empCode }))} onChange={id => setForm({ ...form, teamLeaderEmployeeId: id })} />
              : field.key === 'jobName' ? <SearchableSelect ariaLabel="Hạng mục công việc" className="mt-1" heightClass="h-11" value={form.jobId} emptyValue="" disabled={busy || contextLoading} placeholder="Tìm tên công việc trong danh mục" options={workJobOptions(editorContext.jobs)} onChange={id => setForm({ ...form, jobId: id, outputUnit: editorContext.jobs.find(job => job.id === id)?.metadataJson?.targetUnit || '' })} />
              : field.key === 'jobCode' ? <SearchableSelect ariaLabel="Chọn công việc báo cáo" className="mt-1" heightClass="h-11" value={form.jobId} emptyValue="" disabled={busy || contextLoading} placeholder="Tìm mã hoặc tên công việc" options={workJobOptions(editorContext.jobs, 'code')} onChange={id => setForm({ ...form, jobId: id, outputUnit: editorContext.jobs.find(job => job.id === id)?.metadataJson?.targetUnit || '' })} />
                : field.key === 'outputUnit' ? <WorkUnitSelect label={field.label} className={input} jobs={editorContext.jobs} value={form.outputUnit} onChange={value => setForm({ ...form, outputUnit: value })} />
                : numericKeys.includes(field.key) ? <input aria-label={field.label} type="number" step="any" min="0" max={['actualHours', 'idleHours'].includes(field.key) ? 24 : undefined} className={input} value={String(form[field.key as keyof FormState])} onChange={event => setForm(field.key === 'idleHours' ? updateDailyIdle(form, event.target.value) : { ...form, [field.key]: event.target.value })} />
                  : field.key === 'operatorName' && form.operatorEmployeeId ? <SearchableSelect
                    ariaLabel={field.label} value={form.operatorEmployeeId} options={operatorOptions} clearable={false} disabled={contextLoading}
                    onChange={value => { const person = operatorOptions.find(option => option.value === value); if (person) setForm({ ...form, operatorEmployeeId: value, operatorName: person.label }); }} />
                  : field.key === 'workLocation' ? <DiaryLocationField label={field.label} disabled={busy || contextLoading || !form.managementUnitId}
                    value={form.workLocation} locationId={form.workLocationId} choices={editorContext.workLocationChoices} recent={editorContext.workLocations}
                    onChange={location => setForm({ ...form, ...location })} />
                  : ['operatorName', 'outputUnit', 'notes'].includes(field.key) ? (field.key === 'notes' ? <textarea aria-label={field.label} rows={2} maxLength={2000} className={input} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })} /> : <input aria-label={field.label} className={input} maxLength={191} value={String(form[field.key as keyof FormState])} onChange={event => setForm(field.key === 'idleHours' ? updateDailyIdle(form, event.target.value) : { ...form, [field.key]: event.target.value })} />)
                    : <span className="mt-1 flex min-h-11 break-words rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-sm font-normal">{display(formValue(field.key))}</span>}
          </label>)}
          {((asset && !!editorContext.supplementalAssets?.length) || form.supplementalAssetKey) && <label className="min-w-0 text-sm font-semibold">
              Thiết bị bổ sung<SearchableSelect ariaLabel="Thiết bị bổ sung" className="mt-1" heightClass="h-11"
                disabled={busy || contextLoading} value={form.supplementalAssetKey} emptyValue=""
                placeholder={form.supplementalAssetKey && form.supplementalAssetKey === editing?.valuesJson.supplementalAssetKey ? dailySupplementalLabel(editing.valuesJson) : 'Chọn thiết bị bổ sung'}
                options={dailyAssetNameOptions(editorContext.supplementalAssets)} onChange={value => setForm({ ...form, supplementalAssetKey: value })} />
            </label>}
        </fieldset>
        {form.activity === 'WORKING' && <WorkFenceSelect choices={editorContext.workFences} assetKey={form.assetKey} value={form.workFenceId} disabled={busy} onChange={value => setForm({ ...form, workFenceId: value })} />}
        <label className="block text-sm font-semibold">Nguyên nhân nhập bù<textarea aria-label="Nguyên nhân nhập bù" className={input} maxLength={2000} value={form.lateEntryReason} onChange={e => setForm({ ...form, lateEntryReason: e.target.value })} /></label>
        <p className="text-xs text-slate-500">Định mức đang nhập: {form.meterType === 'KM' ? 'l/km' : 'l/h'}. Tổng giờ/km = đồng hồ cuối − đầu; tiêu hao theo định mức = tổng giờ/km × định mức. Không dùng số định mức thay số nhiên liệu thực nhận.</p>
      </div>;
  const reportActions = <div className="flex flex-wrap justify-end gap-2">
    <Button variant="outline" disabled={busy} onClick={close}>Đóng</Button>
    <Button variant="outline" disabled={busy || contextLoading} onClick={() => void save(false)}>Lưu nháp</Button>
    {bookGroup !== 'A05' && <Button disabled={busy || contextLoading} onClick={() => void save(true)}>{busy ? 'Đang lưu…' : DAILY_DIARY_WORKFLOW.staffDirectCompletion ? 'Lưu hoàn thành' : 'Lưu và gửi báo cáo'}</Button>}
  </div>;
  return <div className="space-y-4 pb-6">
    
    <WorkListToolbar dates={{ range, invalid: invalidRange, onChange: changeRange }}
      search={<WorkFilterText label="Tên công việc" value={params.get('workTitle') || ''} onChange={value => changeFilter('workTitle', value)} />}
      onReset={() => { setParams(pendingOnly ? { view: 'entry' } : {}); setPage(1); }}
      fields={<>
      {workRecordFields.filter(([key]) => key !== 'workTitle').map(([key, label]) => {
        const value = params.get(key) || '';
        const onChange = (text: string) => changeFilter(key, text);
        const text = (row: DailyListEntry, field: string) => String(row.valuesJson[field] || '') || undefined;
        if (key === 'asset') return <WorkFilterSelect key={key} label={label} value={value} onChange={onChange} options={workFilterOptions(rows.flatMap(row => [[text(row, 'equipmentCode'), text(row, 'equipmentName')], [text(row, 'supplementalAssetCode'), text(row, 'supplementalAssetName')]]))} />;
        if (key === 'driver') return <WorkFilterSelect key={key} label={label} value={value} onChange={onChange} options={workFilterOptions(rows.map(row => text(row, 'operatorName')))} />;
        return <WorkFilterSelect key={key} label={label} value={value} onChange={onChange} options={workFilterOptions(rows.map(row => text(row, 'teamLeaderName')))} />;
      })}
      <WorkFilterSelect label="Xí nghiệp / đơn vị" ariaLabel="Đơn vị lọc báo cáo" value={unit} allowCustomInput={false}
        onChange={value => changeFilter('unit', value)} options={context.units.map(unit => ({ value: String(unit.id), label: unit.name, searchText: unit.code }))} />
      <WorkFilterStatus value={status} options={{ AWAITING_ENTRY: AWAITING_DIARY_ENTRY, LATE_ENTRY: 'Trễ nhật ký', ...(!pendingOnly && !DAILY_DIARY_WORKFLOW.staffDirectCompletion ? { SUBMITTED_ON_TIME: WORK_DIARY_STATUSES.SUBMITTED_ON_TIME } : {}), ...(!pendingOnly ? { ACCEPTED: WORK_DIARY_STATUSES.ACCEPTED } : {}) }} onChange={value => changeFilter('status', value)} />
      </>}
      actions={<>
        {day && <Button variant="outline" onClick={() => changeFilter('day', '')}>Xem cả tháng</Button>}
        {!pendingOnly && canUseScreen('dailyReports', 'export') && <ExcelExportProgressButton variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100" icon={<FileSpreadsheet className="h-4 w-4" />} phase={exporting} disabled={loading || invalidRange} onClick={() => void exportRows()} />}
        {canCreate && <Button icon={<Plus className="size-4" aria-hidden="true" />} disabled={loading} onClick={() => openCreatePage()}>Tạo nhật ký</Button>}
        {canCreate && <Button variant="outline" icon={<BookOpen className="size-4" aria-hidden="true" />} disabled={invalidRange} onClick={openBatchEntry}>Nhập nhật ký</Button>}
        {canSelectReopen && <>
          <Button variant="outline" disabled={!eligibleReopen.length || !allFiltered && !allPageSelected && selectedReopen.length >= dailyReopenLimit}
            onClick={() => toggleReopenRows(eligibleReopen, !allPageSelected)}>{allPageSelected ? 'Bỏ chọn trang này' : 'Chọn cả trang'}</Button>
          <Button variant="outline" disabled={!allFiltered && (loading || !total)}
            aria-pressed={allFiltered} onClick={() => { setSelectedReopen([]); setAllFiltered(!allFiltered); }}>
            {allFiltered ? 'Bỏ chọn tất cả' : 'Chọn tất cả theo bộ lọc'}
          </Button>
          <Button disabled={(!allFiltered && !selectedReopen.length) || loading} icon={<Unlock className="size-4" aria-hidden="true" />}
            onClick={() => navigate(reopenDiaryPath(allFiltered ? 'filtered' : selectedReopen, location.search, sortDirection),
              { state: allFiltered ? { excludedReopenIds: selectedReopen } : undefined })}>
            {allFiltered ? 'Mở sổ theo bộ lọc' : `Mở sổ đã chọn${selectedReopen.length > 0 ? ` (${selectedReopen.length})` : ''}`}
          </Button>
        </>}
      </>} />
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {invalidRange && <p role="alert" className="text-sm text-rose-700">Đến ngày phải từ ngày bắt đầu.</p>}
    {annual && <p className="text-xs text-slate-600">Năm {fromDate.slice(0, 4)} và nhật ký cũ chưa hoàn thành</p>}
    {pendingOnly ? <h2 className="text-base font-semibold">Công việc chờ nhập nhật ký</h2> : <WorkListSummary loading={loading} selected={status} onSelect={value => changeFilter('status', value)} cards={[
      { id: '', label: 'Tổng báo cáo', count: statusCounts ? Object.entries(statusCounts).reduce((sum, [key, count]) => key === 'LATE_ENTRY' ? sum : sum + count, 0) : undefined, tone: 'total' },
      { id: 'AWAITING_ENTRY', label: AWAITING_DIARY_ENTRY,
        count: statusCounts && (statusCounts.AWAITING_ENTRY ?? (statusCounts.DRAFT ?? 0) + (statusCounts.REVISION_REQUESTED ?? 0)) + (DAILY_DIARY_WORKFLOW.staffDirectCompletion ? statusCounts.SUBMITTED_ON_TIME ?? 0 : 0), tone: 'draft' },
      { id: 'LATE_ENTRY', label: 'Trễ nhật ký', count: statusCounts?.LATE_ENTRY, tone: 'revision' },
      ...(!DAILY_DIARY_WORKFLOW.staffDirectCompletion ? [{ id: 'SUBMITTED_ON_TIME', label: WORK_DIARY_STATUSES.SUBMITTED_ON_TIME, count: statusCounts && (statusCounts.SUBMITTED_ON_TIME ?? 0), tone: 'pending' as const }] : []),
      { id: 'ACCEPTED', label: WORK_DIARY_STATUSES.ACCEPTED, count: statusCounts && (statusCounts.ACCEPTED ?? 0), tone: 'completed' },
    ]} />}
    {canReview && (status === 'SUBMITTED_ON_TIME' || reviewOpen) && <div className="flex justify-end">
      <Button variant="outline" className="min-h-11 sm:min-h-10" aria-expanded={reviewOpen} aria-controls="diary-day-review"
        onClick={toggleDayReview}>Duyệt theo ngày</Button>
    </div>}
    {canReview && <section id="diary-day-review" aria-label="Duyệt theo ngày" hidden={!reviewOpen}>
      {reviewOpen && <DailyReportDayReview key={scopeKey + ':' + toolUnit + ':' + date} date={date} unit={toolUnit} units={context.units} onSaved={refresh} />}
    </section>}
    <DailyReportTodoTable rows={rows} page={page} limit={limit} total={total} loading={loading} showUnit={showUnitColumn} showActions={showActions}
      sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); }}
      onPage={setPage} onLimit={value => { setLimit(value); setPage(1); }} actions={renderRowActions}
      selection={canSelectReopen ? row => row.reportKind !== 'SCHEDULED' && canReopenDiary(row, user?.role, bookGroup) &&
        <input type="checkbox" className="size-4 accent-emerald-700" aria-label={`Chọn nhật ký ${row.displayCode || row.id}`}
          checked={isReopenSelected(row.id)} disabled={!allFiltered && selectedReopen.length >= dailyReopenLimit && !isReopenSelected(row.id)}
          onChange={event => toggleReopenRows([row.id], event.target.checked)} /> : undefined} />
    {assignmentEditor && <WorkDailyReportsPage key={`${params.get('assignmentId')}:${params.get('reportId')}:${params.get('date')}`} embedded onDone={finishEntry} />}
    {recordAction && <DiaryRecordAction key={actionId} id={actionId} onDone={finishEntry} />}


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
    <Modal isOpen={!!form} onClose={close} title={editing ? 'Sửa báo cáo ngày' : 'Thêm dòng báo cáo ngày'} size="3xl" closeLabel="Đóng" footer={reportActions}>{reportBody}</Modal>
  </div>;
}
