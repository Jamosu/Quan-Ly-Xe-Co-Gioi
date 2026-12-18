import { WorkStatusBadge } from '../../components/operations/WorkStatusBadge';
import { ATTACHED_FLEET_GROUP } from '../../config/fleetCatalogs';
import { Bell, Pencil } from 'lucide-react';
import { WorkDateFields } from '../../components/filters/WorkDateFields';
import { type WorkDateRange, validWorkDate, workDateQuery, workDateRange, workMonthRange } from '../../utils/workDateRange';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { OperationalRecordIds } from '../../components/operations/OperationalRecordIds';
import { dailyReportsApi } from '../../api/dailyReportsApi';
import { fleetLocalDay, oldestFleetDay, workBackdateDays } from '../../../../backend/src/common/utils/fleet-record-code';
import { reportToday } from '../../utils/dailyReportForm';
import { fleetWorkApi, FleetWorkContext, FleetWorkEntry, PendingFleetWork, FleetWorkSave, type WorkAssignmentStatus, WorkContinuation } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, useHeaderUnitFilterOnly } from '../../store/usePermissions';
import { WorkDayAssignmentSheet } from '../../components/operations/WorkDayAssignmentSheet';
import { workListCriteria } from '../../components/operations/WorkListSummary';
import { WorkAssignmentTabs, type WorkAssignmentTab } from '../../components/operations/WorkAssignmentTabs';
import { WorkRescheduleSheet } from '../../components/operations/WorkRescheduleSheet';
import { Button } from '../../components/common/Button';
import { RecordSheet } from './OperationSheet';
import { RecordActions } from '../../components/operations/RecordActions';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { TableRowActions } from '../../components/common/TableRowActions';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { DataTable, Column } from '../../components/data-display/DataTable';

const workPath = '/giao-cong-viec';
const emptyContext: FleetWorkContext = { units: [], jobs: [], assets: [], drivers: [] };
const input = 'mt-1 h-11 min-w-0 w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-emerald-600 sm:text-sm';
const localTime = (value: string | Date) => { const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const displayTime = (value: string) => new Date(value).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
const displayQuantity = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 6 });
interface WorkForm { clientRequestId: string; managementUnitId: string; assetKey: string; otherKey: string; driverEmployeeId: string; teamLeaderEmployeeId: string; jobId: string; title: string; workLocation: string; startAt: string; endAt: string; plannedQuantity: string; outputUnit: string; notes: string }
const fromRow = (row: FleetWorkEntry): WorkForm => {
  const main = `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`;
  return { ...row, managementUnitId: String(row.managementUnitId), assetKey: main === row.snapshotJson.supplementalAssetKey ? '' : main, otherKey: row.snapshotJson.supplementalAssetKey || '', driverEmployeeId: String(row.driverEmployeeId), teamLeaderEmployeeId: String(row.snapshotJson.teamLeaderEmployeeId ?? ''), startAt: localTime(row.startAt), endAt: localTime(row.endAt), plannedQuantity: row.plannedQuantity == null ? '' : String(row.plannedQuantity), outputUnit: row.outputUnit || '', notes: row.notes || '' };
};

export function FleetWorkAssignmentPage({ screen = 'list' }: { screen?: 'list' | 'day' | 'edit' | 'continue' | 'schedule' }) {
  const [query, setQuery] = useSearchParams();
  const id = Number(useParams().id);
  const listMode = screen === 'list';
  const selectedPlan = Number(query.get('planId')) || undefined;
  const selectedBatch = Number(query.get('batchId')) || undefined;
  const editId = Number(query.get('editId')) || undefined;
  const plannedUnit = query.get('unit') || '';
  const [scheduleRow, setScheduleRow] = useState<FleetWorkEntry | null>(null);
  const navigate = useNavigate();
  const user = useAppStore(state => state.currentUser);
  const writer = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '');
  const canCreate = writer && canUseScreen('workAssignments', 'create'), canEdit = writer && canUseScreen('workAssignments', 'edit');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const headerUnitOnly = useHeaderUnitFilterOnly();
  const queryDate = query.get('date') || '';
  const currentDay = reportToday();
  const day = validWorkDate(queryDate) ? queryDate : currentDay;
  const range = workDateRange(query, queryDate && validWorkDate(queryDate) ? { fromDate: day, toDate: day } : workMonthRange(currentDay.slice(0, 7)));
  const { fromDate, toDate } = range;
  const invalidRange = fromDate > toDate;
  const search = query.get('search') || '';
  const requestedTab = query.get('tab');
  const activeTab = requestedTab === 'pending' || requestedTab === 'assigned' || requestedTab === 'completed' ? requestedTab : 'daily';
  const assignmentStatus = activeTab === 'assigned' ? 'ASSIGNED' : activeTab === 'completed' ? 'COMPLETED' : undefined;
  const [editorDate, setDate] = useState(day), [unitFilter, setUnit] = useState(plannedUnit), [page, setPage] = useState(1), [limit, setLimit] = useState(30);
  const date = listMode ? day < fromDate || day > toDate ? fromDate : day : editorDate;
  const unit = headerUnitOnly ? '' : unitFilter;
  const headerUnit = useAppStore(state => state.selectedManagementUnit);
  const [context, setContext] = useState(emptyContext), [editor, setEditor] = useState(emptyContext);
  const [rows, setRows] = useState<FleetWorkEntry[]>([]), [total, setTotal] = useState(0), [loading, setLoading] = useState(true);
  const [statusCounts, setStatusCounts] = useState<Record<WorkAssignmentStatus, number>>();
  const [pending, setPending] = useState({ items: [] as PendingFleetWork[], total: 0 });
  const [pendingPage, setPendingPage] = useState(1), [pendingLimit, setPendingLimit] = useState(30);
  const [pendingLoading, setPendingLoading] = useState(true), [pendingError, setPendingError] = useState('');
  const [continuations, setContinuations] = useState<WorkContinuation[]>([]), [continuing, setContinuing] = useState<WorkContinuation | null>(null);
  const [revision, setRevision] = useState(0), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [form, setForm] = useState<WorkForm | null>(null), [editing, setEditing] = useState<FleetWorkEntry | null>(null);
  const [busy, setBusy] = useState(false), [formError, setFormError] = useState(''), [contextLoading, setContextLoading] = useState(false);
  const [recordLoading, setRecordLoading] = useState(true);
  const workReady = !!(form?.managementUnitId && form.jobId && form.title.trim() && form.workLocation.trim());
  const scheduleReady = !!(form?.startAt && form.endAt && new Date(form.startAt) < new Date(form.endAt) &&
    localTime(form.startAt).slice(0, 10) === localTime(new Date(+new Date(form.endAt) - 1)).slice(0, 10));
  const leaders = editor.teamLeaders || [];
  const savedLeader = editing?.snapshotJson;
  const selectedLeader = form && (editing || leaders.some(row => String(row.id) === form.teamLeaderEmployeeId)) ? form.teamLeaderEmployeeId : '';
  const leaderOptions = leaders.map(row => ({ value: String(row.id), label: row.fullName, subLabel: row.empCode }));
  if (savedLeader?.teamLeaderEmployeeId && !leaders.some(row => row.id === savedLeader.teamLeaderEmployeeId)) {
    leaderOptions.push({ value: String(savedLeader.teamLeaderEmployeeId), label: savedLeader.teamLeaderName || 'Đội trưởng đã lưu', subLabel: '' });
  }
  const compatible = (asset: FleetWorkContext['assets'][number]) => !asset.allowedJobIds.length || asset.allowedJobIds.includes(form?.jobId || '');
  const inPlan = !!(editing?.planningRecord || editing?.batch?.planId || continuing?.planningRecord || continuing?.batch?.planId);
  const previous = editing?.snapshotJson.supplementalAssetKey;
  const primaryKey = editing ? (editing.vehicleId ? 'VEHICLE:' + editing.vehicleId : 'IMPLEMENT:' + editing.implementId) : '';
  const legacyPrimary = inPlan && !!editing && !form?.assetKey && form?.otherKey === primaryKey;
  const editorAssets = editor.assets.filter(asset => compatible(asset) && (!inPlan || asset.type === 'VEHICLE' || primaryKey === 'IMPLEMENT:' + asset.id));
  const selectedAsset = editorAssets.some(row => `${row.type}:${row.id}` === form?.assetKey) ? form!.assetKey : '';
  const editorOthers = (editor.otherAssets || []).filter(asset => (selectedAsset || compatible(asset))
    && (!inPlan || asset.assetGroup === ATTACHED_FLEET_GROUP || previous === asset.type + ':' + asset.id));
  const selectedOther = editorOthers.some(row => `${row.type}:${row.id}` === form?.otherKey) ? form!.otherKey : '';
  const resourcesAvailable = workReady && scheduleReady && !contextLoading;
  const resourcesReady = resourcesAvailable && !!form && !!(selectedAsset || (!inPlan || legacyPrimary) && selectedOther)
    && editor.drivers.some(row => String(row.id) === form.driverEmployeeId);
  const selectedUnit = headerUnitOnly && context.units.some(row => String(row.id) === headerUnit) ? headerUnit : '';
  const formUnit = unit || selectedUnit;
  const listSearch = new URLSearchParams({ date, fromDate, toDate });
  if (search) listSearch.set('search', search);
  const changeRange = (key: keyof WorkDateRange, value: string) => {
    const next = new URLSearchParams(query);
    next.set('fromDate', key === 'fromDate' ? value : fromDate);
    next.set('toDate', key === 'toDate' ? value : toDate);
    next.delete('date'); setQuery(next, { replace: true }); setPage(1); setPendingPage(1);
  };
  const resetFilters = () => {
    const next = new URLSearchParams(query);
    for (const key of ['date', 'fromDate', 'toDate', 'search', 'unit']) next.delete(key);
    setQuery(next, { replace: true }); setUnit(''); setPage(1); setPendingPage(1);
  };
  const changeTab = (tab: WorkAssignmentTab) => {
    const next = new URLSearchParams(query);
    if (tab === 'daily') next.delete('tab');
    else next.set('tab', tab);
    setQuery(next, { replace: true }); setPage(1);
  };
  if (unit) listSearch.set('unit', unit);
  const listBack = workPath + '?' + listSearch + (activeTab === 'daily' ? '' : '&tab=' + encodeURIComponent(activeTab));
  const backTo = query.get('from') === 'detail' && id ? workPath + '/' + id : listBack;
  const editorPath = (id: number, path: string) => workPath + '/' + id + '/' + path + '?' + listSearch;
  const canUseEditor = screen === 'day' || screen === 'continue' ? canCreate : canEdit;
  const refresh = useCallback((event?: Event) => { if ((event as CustomEvent)?.detail?.scopeChanged) { setPage(1); setPendingPage(1); setUnit(''); } setRevision(value => value + 1); }, []);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    if (!listMode) return;
    if (invalidRange) { setPending({ items: [], total: 0 }); setPendingError(''); setPendingLoading(false); return; }
    const controller = new AbortController();
    setPendingLoading(true); setPendingError('');
    fleetWorkApi.pending({ ...workDateQuery({ fromDate, toDate }), managementUnitId: Number(unit) || undefined,
      search: search.trim() || undefined, sortDirection, page: pendingPage, limit: pendingLimit }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setPending(result); })
      .catch(error => { if (!controller.signal.aborted) { setPending({ items: [], total: 0 }); setPendingError(apiErrorMessage(error)); } })
      .finally(() => { if (!controller.signal.aborted) setPendingLoading(false); });
    return () => controller.abort();
  }, [listMode, invalidRange, fromDate, toDate, unit, search, sortDirection, pendingPage, pendingLimit, revision]);
  useEffect(() => {
    if (listMode && invalidRange) { setLoading(false); setRows([]); setTotal(0); setStatusCounts(undefined); return; }
    if (!date || (!listMode && !canUseEditor)) return;
    const controller = new AbortController(); setLoading(true); setError('');
    const query = { ...workDateQuery({ fromDate: date, toDate: date }), managementUnitId: Number(unit) || undefined, sortDirection, page, limit };
    if (listMode) {
      Promise.all([fleetWorkApi.context(query, controller.signal),
        fleetWorkApi.list({ ...query, ...workDateQuery({ fromDate, toDate }), search: search.trim() || undefined,
          includeStatusCounts: '1', status: assignmentStatus }, controller.signal),
        fleetWorkApi.continuations(query, controller.signal)]).then(([refs, data, pending]) => {
        if (controller.signal.aborted) return;
        setContext(refs); setRows(data.items); setTotal(data.total); setStatusCounts(data.statusCounts); setContinuations(pending);
      }).catch(e => {
        if (!controller.signal.aborted) { setError(apiErrorMessage(e)); setRows([]); setTotal(0); setStatusCounts(undefined); setContinuations([]); }
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    } else {
      const refs = screen === 'schedule' ? Promise.resolve(emptyContext) : fleetWorkApi.context(query, controller.signal);
      const related = screen === 'schedule' && scheduleRow
        ? fleetWorkApi.list({ ...query, managementUnitId: scheduleRow.managementUnitId, limit: 100 }, controller.signal)
        : Promise.resolve({ items: [] });
      Promise.all([refs, related]).then(([refs, data]) => {
        if (!controller.signal.aborted) { setContext(refs); setRows(data.items); }
      }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }
    return () => controller.abort();
  }, [date, fromDate, toDate, invalidRange, search, unit, page, limit, revision, sortDirection, screen, listMode, canUseEditor, scheduleRow, assignmentStatus]);
  useEffect(() => {
    if (!form || !workReady || !scheduleReady) { setEditor(emptyContext); setContextLoading(false); return; }
    setEditor(emptyContext);
    if (form.startAt.slice(0, 10) < oldestFleetDay(undefined, workBackdateDays)) {
      setContextLoading(false); setFormError('Ngày giao việc chỉ được lùi tối đa 7 ngày.'); return;
    }
    const controller = new AbortController(); setContextLoading(true);
    const startAt = new Date(form.startAt), endAt = new Date(form.endAt);
    fleetWorkApi.context({ startAt: startAt.toISOString(), endAt: endAt.toISOString(), managementUnitId: Number(form.managementUnitId), availableOnly: '1', excludeAssignmentId: editing?.id }, controller.signal)
      .then(refs => { if (!controller.signal.aborted) setEditor(refs); })
      .catch(e => { if (!controller.signal.aborted) setFormError(apiErrorMessage(e)); }).finally(() => { if (!controller.signal.aborted) setContextLoading(false); });
    return () => controller.abort();
  }, [form?.managementUnitId, form?.startAt, form?.endAt, workReady, scheduleReady, editing?.id]);
  useEffect(() => {
    if (listMode || screen === 'day' || !canUseEditor) return;
    const controller = new AbortController();
    setRecordLoading(true); setFormError(''); setForm(null); setScheduleRow(null);
    if (!Number.isSafeInteger(id) || id < 1) { setFormError('Không tìm thấy công việc.'); setRecordLoading(false); return; }
    const load = async () => {
      if (screen === 'continue') {
        const candidates = await fleetWorkApi.continuations({
          startAt: day + 'T00:00:00+07:00',
          endAt: new Date(+new Date(day + 'T00:00:00+07:00') + 86400000).toISOString(),
          managementUnitId: Number(plannedUnit) || undefined,
        }, controller.signal);
        const row = candidates.find(candidate => candidate.id === id);
        if (!row) throw new Error('Công việc không còn trong danh sách cần giao tiếp.');
        if (!controller.signal.aborted) {
          setContinuing(row);
          setForm({ ...fromRow(row), clientRequestId: crypto.randomUUID(), startAt: day + 'T07:00', endAt: day + 'T17:00',
            plannedQuantity: row.remainingQuantity == null ? '' : String(row.remainingQuantity) });
        }
      } else {
        const row = await fleetWorkApi.detail(id, controller.signal);
        if (controller.signal.aborted) return;
        if (screen === 'schedule') { setDate(fleetLocalDay(row.startAt)); setScheduleRow(row); }
        else { setEditing(row); setForm(fromRow(row)); }
      }
    };
    load().catch(e => { if (!controller.signal.aborted) setFormError(apiErrorMessage(e)); })
      .finally(() => { if (!controller.signal.aborted) setRecordLoading(false); });
    return () => controller.abort();
  }, [id, listMode, screen, day, plannedUnit, canUseEditor]);
  const save = async () => {
    if (!form) return;
    if (form.startAt.slice(0, 10) < oldestFleetDay(undefined, workBackdateDays)) { setFormError('Ngày giao việc chỉ được lùi tối đa 7 ngày.'); return; }
    const startAt = new Date(form.startAt), endAt = new Date(form.endAt);
    if (!form.managementUnitId || !(form.assetKey || form.otherKey) || !form.driverEmployeeId || !form.jobId || !form.title.trim() || !form.workLocation.trim()) { setFormError('Chọn đủ đơn vị, Xe hoặc Khác xe, tài xế, công việc và nhập nội dung, vị trí.'); return; }
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || startAt >= endAt) { setFormError('Thời gian kết thúc phải sau thời gian bắt đầu.'); return; }
    if (localTime(startAt).slice(0, 10) !== localTime(new Date(+endAt - 1)).slice(0, 10)) { setFormError('Chỉ giao lịch trong một ngày. Ngày sau, chọn Tiếp tục để xác nhận lại xe và tài xế.'); return; }
    if (form.plannedQuantity !== '' && (!Number.isFinite(Number(form.plannedQuantity)) || Number(form.plannedQuantity) < 0 || !form.outputUnit.trim())) { setFormError('Khối lượng kế hoạch phải không âm và có đơn vị tính.'); return; }
    const [kind, assetId] = (selectedAsset || selectedOther).split(':');
    const payload: FleetWorkSave = { batchId: (editing || continuing)?.batchId ?? null, ...(continuing ? { continuationOfId: continuing.id, continuationVersion: continuing.version } : {}), clientRequestId: form.clientRequestId, managementUnitId: Number(form.managementUnitId), driverEmployeeId: Number(form.driverEmployeeId), vehicleId: kind === 'VEHICLE' ? Number(assetId) : null, implementId: kind === 'IMPLEMENT' ? Number(assetId) : null, jobId: form.jobId, title: form.title.trim(), workLocation: form.workLocation.trim(), startAt: startAt.toISOString(), endAt: endAt.toISOString(), plannedQuantity: form.plannedQuantity === '' ? null : Number(form.plannedQuantity), outputUnit: form.outputUnit.trim() || null, notes: form.notes, ...(editing ? { expectedVersion: editing.version } : {}) };
    setBusy(true); setFormError('');
    try {
      const saved = await fleetWorkApi.save({ ...payload, supplementalAssetKey: selectedOther || null,
        ...(selectedLeader ? { teamLeaderEmployeeId: Number(selectedLeader) } : {}) }, editing?.id);
      listSearch.set('date', fleetLocalDay(saved.startAt));
      navigate(workPath + '/' + saved.id, { replace: true, state: { workListBack: workPath + '?' + listSearch } });
    }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const canRemind = canUseScreen('workReminders', 'create');
  const remind = async (row: FleetWorkEntry) => {
    if (busy) return; setBusy(true); setError('');
    try { const result = await dailyReportsApi.remind(row.id, fleetLocalDay(row.startAt), crypto.randomUUID()); setNotice(`Đã gửi thông báo đôn đốc đến ${result.driverName}.`); refresh(); }
    catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const columns: Column<FleetWorkEntry>[] = [
    { key: 'planCode', title: 'ID kế hoạch', render: row => row.planningRecord?.displayCode || '—' },
    { key: 'code', title: 'ID công việc', render: row => row.displayCode || '—' },
    { key: 'day', title: 'Ngày làm việc', render: row => fleetLocalDay(row.startAt).split('-').reverse().join('/') },
    { key: 'title', title: 'Công việc', render: row => <span className="font-semibold">{row.title}</span> },
    { key: 'period', title: 'Lịch thực hiện', render: row => <>{displayTime(row.startAt)}<br />{displayTime(row.endAt)}</> },
    { key: 'asset', title: 'Xe/MMTB', render: row => <>{row.snapshotJson.assetCode}<br />{row.snapshotJson.assetName}{row.snapshotJson.supplementalAssetKey && row.snapshotJson.supplementalAssetKey !== `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` && <p className="mt-1 text-xs text-slate-500">Kèm {row.snapshotJson.supplementalAssetCode} · {row.snapshotJson.supplementalAssetName}</p>}</> },
    { key: 'driver', title: 'Tài xế', render: row => <><b>{row.snapshotJson.driverName}</b>{row.snapshotJson.driverCode && <p className="text-xs text-slate-500">{row.snapshotJson.driverCode}</p>}</> },
    { key: 'leader', title: 'Đội trưởng quản lý', render: row => row.snapshotJson.teamLeaderName || '—' },
    { key: 'unit', title: 'Đơn vị', render: row => row.snapshotJson.unitName },
    { key: 'location', title: 'Vị trí', render: row => row.workLocation },
    { key: 'batch', title: 'Đợt', render: row => row.batch?.title || 'Chưa gắn đợt' },
    { key: 'quantity', title: 'Khối lượng giao', render: row => row.plannedQuantity == null ? 'Chưa xác định' : `${displayQuantity(row.plannedQuantity)} ${row.outputUnit || ''}` },
    { key: 'notes', title: 'Ghi chú', render: row => row.notes || '—' },
    { key: 'status', title: 'Trạng thái', render: row => <WorkStatusBadge status={row.displayStatus} historical={row.scheduleActive === false} /> },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdUser={row.createdBy.fullName} createdDate={row.createdAt} updatedUser={row.updatedBy.fullName} updatedDate={row.updatedAt} /> },
    { key: 'actions', title: 'Tác vụ', render: row => <div className="flex flex-wrap gap-2">
      <TableRowActions onView={() => navigate(workPath + '/' + row.id, { state: { workListBack: listBack } })}
        onEdit={canEdit ? () => navigate(editorPath(row.id, 'chinh-sua')) : undefined} editTitle="Điều chỉnh phân công" />
      {canRemind && row.scheduleActive !== false && row.hasSubmittedReport === false && fleetLocalDay(row.startAt) <= currentDay &&
        <Button size="sm" variant="outline" disabled={busy} aria-label="Đôn đốc tài xế" title="Đôn đốc tài xế"
          className="w-8 p-0" onClick={() => void remind(row)} icon={<Bell size={15} aria-hidden="true" />} />}
      {canEdit && row.scheduleActive !== false && <Button variant="outline" size="sm" aria-label="Điều chỉnh lịch" title="Điều chỉnh lịch"
        className="w-8 p-0" onClick={() => navigate(editorPath(row.id, 'dieu-chinh-lich'))} icon={<Pencil size={15} aria-hidden="true" />} />}
    </div> },
  ];
  const pendingColumns: Column<PendingFleetWork>[] = [
    { key: 'planCode', title: 'ID kế hoạch', render: row => row.plan.displayCode },
    { key: 'title', title: 'Hạng mục' },
    { key: 'location', title: 'Vị trí', render: row => row.workLocation },
    { key: 'start', title: 'Ngày bắt đầu dự kiến', render: row => row.startDate.slice(0, 10).split('-').reverse().join('/') },
    { key: 'end', title: 'Ngày hoàn thành dự kiến', render: row => row.expectedEndDate?.slice(0, 10).split('-').reverse().join('/') || '—' },
    { key: 'unit', title: 'Đơn vị', render: row => row.managementUnit.name },
    { key: 'status', title: 'Trạng thái', render: row => <WorkStatusBadge status={row.displayStatus} /> },
    { key: 'actions', title: 'Tác vụ', render: row => canCreate ? <Link
      className="inline-flex min-h-9 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold"
      to={`${workPath}/tu-ke-hoach/${row.plan.id}?mode=assign&batchId=${row.id}`}
      state={{ pendingWorkBack: workPath + '?' + listSearch + '&tab=pending' }}>Giao việc</Link> : '—' },
  ];
  const createOutsidePlan = () => {
    const search = new URLSearchParams({ date });
    if (formUnit) search.set('unit', formUnit);
    navigate('/giao-cong-viec/ngoai-ke-hoach?' + search);
  };
  const close = () => { if (!busy) navigate(backTo); };
  const goToSavedDay = (startAt: string) => {
    listSearch.set('date', fleetLocalDay(startAt));
    navigate(workPath + '?' + listSearch, { replace: true });
  };
  if (listMode && editId && canEdit) return <Navigate replace to={editorPath(editId, 'chinh-sua')} />;
  if (listMode && selectedPlan) return <Navigate replace to={workPath + '/tu-ke-hoach/' + selectedPlan + '?mode=assign' + (selectedBatch ? '&batchId=' + selectedBatch : '')} />;
  if (listMode && selectedBatch && canCreate) return <Navigate replace to={workPath + '/them-trong-ngay?' + query} />;
  if (!listMode && !canUseEditor) return <p role="alert">Cần quyền {screen === 'day' || screen === 'continue' ? 'giao công việc' : 'chỉnh sửa công việc'}.</p>;
  if (screen === 'day') {
    if (loading || error) return <section className="space-y-3"><RecordActions back={listBack} /><p role={error ? 'alert' : 'status'}>{error || 'Đang tải danh mục giao việc…'}</p></section>;
    return <WorkDayAssignmentSheet date={date} unit={plannedUnit || formUnit} units={context.units}
      batchId={selectedBatch} onClose={close} onSaved={saved => goToSavedDay(saved[0].startAt)} />;
  }
  if (screen === 'schedule' && !loading && !error && scheduleRow) return <WorkRescheduleSheet
    selected={scheduleRow} rows={rows} onClose={close} onSaved={() => goToSavedDay(scheduleRow.startAt)} />;
  if (!listMode && (recordLoading || !form)) return <section className="space-y-3"><RecordActions back={backTo} />
    <p role={formError || error ? 'alert' : 'status'}>{formError || error || (recordLoading ? 'Đang tải công việc…' : 'Đang tải lịch…')}</p>
  </section>;
  if (!listMode && form) return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex flex-wrap items-center gap-3">
      <RecordActions back={close} backLabel="Quay lại" save={{
        label: editing ? 'Lưu điều chỉnh' : 'Xác nhận giao tiếp',
        disabled: busy || !workReady || !scheduleReady || !resourcesReady || (!editing && !selectedLeader),
        onClick: () => void save(),
      }} />
      <h1 className="text-xl font-bold">{editing ? 'Điều chỉnh phân công' : 'Tiếp tục công việc'}</h1>
    </header>
    {editing && <OperationalRecordIds items={[{ label: 'ID công việc', value: editing.displayCode }]} />}
    {continuing && <p className="text-sm text-slate-600">Đã xác nhận {continuing.acceptedQuantity} {continuing.outputUnit || ''} từ lần giao {displayTime(continuing.startAt)}.</p>}
    {editing?.batch && <p className="text-sm text-slate-600">Đợt {editing.batch.title}. Dùng Điều chỉnh lịch khi đã có nhật ký.</p>}
    {(formError || error) && <p role="alert" className="text-rose-800">{formError || error}</p>}
    <fieldset disabled={busy} className="min-w-0">
      <RecordSheet editable label="Chỉnh sửa thông tin giao việc" widths={[13, 13, 15, 13, 12, 17, 12, 13, 10, 5, 8, 13]} fields={[
        ['Ngày / giờ bắt đầu', <input aria-label="Bắt đầu công việc" type="datetime-local" min={oldestFleetDay(undefined, workBackdateDays) + 'T00:00'} value={form.startAt} onChange={e => setForm({ ...form, startAt: e.target.value })} />],
        ['Ngày / giờ kết thúc', <input aria-label="Kết thúc công việc" type="datetime-local" value={form.endAt} onChange={e => setForm({ ...form, endAt: e.target.value })} />],
        ['Nội dung công việc', <input aria-label="Nội dung công việc" maxLength={191} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />],
        ['Công việc danh mục', <SearchableSelect ariaLabel="Công việc danh mục" appearance="form" selectOnTab disabled={!!(continuing || editing?.batch)} value={form.jobId}
          emptyValue="" placeholder={editing?.snapshotJson.jobName || continuing?.snapshotJson.jobName || 'Chọn công việc'}
          options={context.jobs.map(row => ({ value: row.id, label: row.name, subLabel: row.code }))}
          onChange={value => { const job = context.jobs.find(row => row.id === value); setForm({ ...form, jobId: value, title: form.title || job?.name || '', outputUnit: job?.metadataJson?.targetUnit || form.outputUnit }); }} />],
        ['Vị trí làm việc', <input aria-label="Vị trí công việc" readOnly={!!(continuing || editing?.batch)} maxLength={1000} value={form.workLocation} onChange={e => setForm({ ...form, workLocation: e.target.value })} />],
        ['Xe/MMTB', <><SearchableSelect ariaLabel="Xe giao công việc" appearance="form" selectOnTab disabled={!resourcesAvailable} value={selectedAsset} emptyValue="" placeholder="Chọn xe"
          options={editorAssets.map(asset => ({ value: `${asset.type}:${asset.id}`, label: `${asset.name} · ${asset.code}` }))}
          onChange={assetKey => setForm({ ...form, assetKey, otherKey: inPlan && (!assetKey || form.otherKey === previous && !selectedOther) ? '' : form.otherKey })} />
          <div className="border-t border-slate-200"><SearchableSelect ariaLabel={inPlan ? 'Thiết bị gắn/kéo theo xe' : 'Khác xe giao công việc'} appearance="form" selectOnTab disabled={!resourcesAvailable || inPlan && !selectedAsset && !legacyPrimary} value={selectedOther} emptyValue="" placeholder={inPlan ? 'MMTB gắn/kéo (nếu có)' : 'Chọn thiết bị'}
          options={editorOthers.map(asset => ({ value: `${asset.type}:${asset.id}`, label: `${asset.name} · ${asset.code}` }))}
          onChange={otherKey => setForm({ ...form, otherKey })} /></div></>],
        ['Tài xế', <SearchableSelect ariaLabel="Tài xế nhận công việc" appearance="form" selectOnTab value={editor.drivers.some(row => String(row.id) === form.driverEmployeeId) ? form.driverEmployeeId : ''}
          emptyValue="" disabled={!resourcesAvailable} placeholder="Chọn tài xế" options={editor.drivers.map(row => ({ value: String(row.id), label: row.fullName, subLabel: row.empCode }))}
          onChange={value => setForm({ ...form, driverEmployeeId: value })} />],
        ['Đội trưởng quản lý', <SearchableSelect ariaLabel="Đội trưởng quản lý" appearance="form" selectOnTab disabled={!resourcesAvailable} value={selectedLeader} emptyValue=""
          placeholder="Chọn đội trưởng quản lý" options={leaderOptions} onChange={value => setForm({ ...form, teamLeaderEmployeeId: value })} />],
        ['Đơn vị thực hiện', <span className="operation-sheet-value block">{(editing || continuing)?.snapshotJson.unitName || '—'}</span>],
        ['ĐVT', <input aria-label="Đơn vị tính kế hoạch" readOnly={!!(continuing || editing?.batch)} maxLength={50} value={form.outputUnit} onChange={e => setForm({ ...form, outputUnit: e.target.value })} />],
        ['Khối lượng giao', <input aria-label="Khối lượng kế hoạch" type="number" min="0" step="any" value={form.plannedQuantity} onChange={e => setForm({ ...form, plannedQuantity: e.target.value })} />],
        ['Ghi chú', <input aria-label="Ghi chú giao công việc" maxLength={2000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />],
      ]} />
    </fieldset>
    {contextLoading && <p role="status" className="text-sm text-slate-600">Đang tải xe và tài xế theo lịch…</p>}
    {(!workReady || !scheduleReady) && <p className="text-sm text-slate-600">Chỉ giao lịch trong một ngày. Điền việc, vị trí và giờ để xem xe, tài xế còn trống.</p>}
  </section>;
  return <div className="space-y-4 pb-6">
    
    
    <h1 className="sr-only">Giao công việc</h1>
    <ListToolbar
      criteria={<div className={workListCriteria}>
        <WorkDateFields range={range} invalid={invalidRange} onChange={changeRange} />
        {!headerUnitOnly && <label className="min-w-0 text-sm font-semibold sm:flex sm:items-center sm:gap-2.5">
          <span className="shrink-0">Đơn vị thực hiện</span>
          <SearchableSelect ariaLabel="Đơn vị xem lịch" appearance="form" className="mt-1 min-w-0 flex-1 sm:mt-0" heightClass="h-10"
            value={unit} emptyValue="" placeholder="Tất cả đơn vị trong phạm vi" onChange={value => { setUnit(value); setPage(1); setPendingPage(1); }}
            options={context.units.map(row => ({ value: String(row.id), label: row.name, subLabel: row.code }))} />
        </label>}
      </div>}
      filters={<label className="min-w-0 text-sm font-semibold">Nội dung hoặc vị trí<input className={input} value={search} maxLength={191}
        onChange={event => { const next = new URLSearchParams(query); const value = event.target.value; if (value) next.set('search', value); else next.delete('search'); setQuery(next, { replace: true }); setPage(1); setPendingPage(1); }} /></label>}
      onReset={resetFilters}
      actions={canCreate && <Button variant="outline" onClick={createOutsidePlan}>Giao việc ngoài kế hoạch</Button>}
    />
    {invalidRange && <p role="alert" className="text-sm text-rose-700">Đến ngày phải từ ngày bắt đầu.</p>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

    <WorkAssignmentTabs counts={loading ? undefined : statusCounts} activeTab={activeTab} onTabChange={changeTab}
      pending={{ count: invalidRange || pendingLoading || pendingError ? undefined : pending.total, content: <div className="space-y-3">
        {canCreate && <Button variant="outline" onClick={() => navigate(workPath + '/them-trong-ngay?' + listSearch + '&tab=pending')}>Giao theo đợt</Button>}
        {pendingError && <p role="alert" className="text-sm text-rose-700">{pendingError}</p>}
        <DataTable compact columns={pendingColumns} primaryColumns={['planCode', 'title', 'start', 'end', 'unit', 'status', 'actions']}
          data={pending.items} isLoading={pendingLoading} showSearch={false} showExport={false} useGlobalFilters={false}
          serverSide sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); setPendingPage(1); }}
          controlledPage={pendingPage} totalItems={pending.total} pageSize={pendingLimit}
          onPageChange={setPendingPage} onPageSizeChange={value => { setPendingLimit(value); setPendingPage(1); }} />
      </div> }}>
      {!loading && !error && !invalidRange && total === 0 && <p className="px-1 pb-2 text-sm text-slate-600">Chưa có phân công trong khoảng ngày đang chọn.</p>}
      <DataTable compact columns={columns} primaryColumns={['planCode', 'code', 'day', 'title', 'asset', 'driver', 'leader', 'unit', 'status', 'actions']} data={rows} isLoading={loading} showExport={false} showSearch={false} useGlobalFilters={false} serverSide sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); setPendingPage(1); }} controlledPage={page} totalItems={total} pageSize={limit} onPageChange={setPage} onPageSizeChange={value => { setLimit(value); setPage(1); }} />
    </WorkAssignmentTabs>
    {!loading && !error && continuations.length > 0 && <details className="space-y-3 rounded-2xl border bg-white p-4">
      <summary className="cursor-pointer font-semibold text-emerald-800">Công việc trước cần xác nhận tiếp tục ({continuations.length})</summary>
      <p className="text-sm text-slate-600">Chọn Tiếp tục để kiểm tra xe, tài xế và giao cho ngày đã chọn.</p>
      <DataTable columns={[
        { key: 'title', title: 'Công việc', render: (row: WorkContinuation) => <><b>{row.title}</b><p>{row.workLocation}</p><p className="text-xs text-slate-500">Lần giao trước: {displayTime(row.startAt)}</p></> },
        { key: 'unit', title: 'Đơn vị', render: row => row.snapshotJson.unitName || '—' },
        { key: 'asset', title: 'Xe và tài xế lần trước', render: (row: WorkContinuation) => <><b>{row.snapshotJson.assetCode}</b><p>{row.snapshotJson.assetName}</p><p>{row.snapshotJson.driverCode} · {row.snapshotJson.driverName}</p></> },
        { key: 'progress', title: 'Lũy kế đã xác nhận', render: (row: WorkContinuation) => <>{displayQuantity(row.acceptedQuantity)} {row.outputUnit || ''}<p>Còn: {row.remainingQuantity == null ? 'Chưa xác định' : `${displayQuantity(row.remainingQuantity)} ${row.outputUnit || ''}`}</p>{row.batch && <p>Đợt: {row.batch.title}</p>}</> },
        { key: 'actions', title: 'Tác vụ', render: (row: WorkContinuation) => canCreate ? <Button size="sm" onClick={() => navigate(editorPath(row.id, 'tiep-tuc'))}>Tiếp tục</Button> : 'Chỉ xem' },
      ]} data={continuations} primaryColumns={['title', 'asset', 'progress', 'actions']} showExport={false} useGlobalFilters={false} pageSize={15} />
    </details>}
  </div>;
}
