import { workJobOptions } from '../../components/operations/workJobOptions';
import { WorkLocationField } from '../../components/operations/WorkLocationField';
import type { WorkLocationInput } from '../../api/workLocationsApi';
import { useTableZoom } from '../../hooks/useTableZoom';
import { useTablePan } from '../../hooks/useTablePan';
import './FleetWorkAssignmentPage.css';
import { WorkUnitSelect } from '../../components/operations/WorkUnitSelect';
import { WorkStatusBadge } from '../../components/operations/WorkStatusBadge';
import { workReceiptState } from '../../utils/workReceiptState';
import { ATTACHED_FLEET_GROUP } from '../../config/fleetCatalogs';
import { BookOpen, FileSpreadsheet, Phone, Plus } from 'lucide-react';
import { type WorkDateRange, validWorkDate, workDateQuery, workDateRange, workMonthRange, workYearRange } from '../../utils/workDateRange';
import { WorkFilterSelect, WorkFilterStatus, WorkFilterText, WorkListToolbar } from '../../components/operations/WorkListToolbar';
import { readWorkRecordFilters, workFilterOptions, workRecordFields } from '../../utils/workRecordFilters';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { OperationalRecordIds } from '../../components/operations/OperationalRecordIds';
import { fleetLocalDay, oldestFleetDay, withWorkCode, workBackdateDays } from '../../../../backend/src/common/utils/fleet-record-code';
import { reportToday } from '../../utils/dailyReportForm';
import { fleetWorkApi, FleetWorkContext, FleetWorkEntry, PendingFleetWork, FleetWorkSave, type WorkAssignmentFilterStatus, type WorkAssignmentStatusCounts, WorkContinuation } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, useHeaderUnitFilterOnly, usePermissions } from '../../store/usePermissions';
import { WorkDayAssignmentSheet } from '../../components/operations/WorkDayAssignmentSheet';
import { WorkAssignmentTabs, type WorkAssignmentTab } from '../../components/operations/WorkAssignmentTabs';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { RecordSheet } from './OperationSheet';
import { PlanAssignmentImport } from './PlanAssignmentImport';
import { RecordActions } from '../../components/operations/RecordActions';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { TableRowActions } from '../../components/common/TableRowActions';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { ExcelExportButton } from '../../components/common/ExcelExportButton';
import { assignmentReportRows, buildDailyWorkWorkbook, downloadDailyWorkWorkbook } from '../../utils/dailyWorkReportWorkbook';

const workPath = '/giao-cong-viec';
const assignmentStatuses: Partial<Record<WorkAssignmentTab, WorkAssignmentFilterStatus>> = {
  assigned: 'ASSIGNED', 'late-receipt': 'LATE_RECEIPT', 'in-progress': 'IN_PROGRESS', completed: 'COMPLETED',
};
const emptyContext: FleetWorkContext = { units: [], jobs: [], assets: [], drivers: [] };
const localTime = (value: string | Date) => { const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const displayTime = (value: string) => new Date(value).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
const displayQuantity = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const displayDriverName = (name?: string, code?: string) =>
  (/^DEMO(?:[-_]|$)/i.test(code || '') ? name?.replace(/\s+demo\s*$/i, '').trim() : name) || '—';
interface WorkForm extends WorkLocationInput { clientRequestId: string; managementUnitId: string; assetKey: string; otherKey: string; driverEmployeeId: string; teamLeaderEmployeeId: string; jobId: string; title: string; workLocation: string; startAt: string; endAt: string; plannedQuantity: string; outputUnit: string; notes: string }
const fromRow = (row: FleetWorkEntry): WorkForm => {
  const main = `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`;
  return { ...row, managementUnitId: String(row.managementUnitId), assetKey: main === row.snapshotJson.supplementalAssetKey ? '' : main, otherKey: row.snapshotJson.supplementalAssetKey || '', driverEmployeeId: String(row.driverEmployeeId), teamLeaderEmployeeId: String(row.snapshotJson.teamLeaderEmployeeId ?? ''), startAt: localTime(row.startAt), endAt: localTime(row.endAt), plannedQuantity: row.plannedQuantity == null ? '' : String(row.plannedQuantity), outputUnit: row.outputUnit || '', notes: row.notes || '' };
};

export function FleetWorkAssignmentPage({ screen = 'list' }: { screen?: 'list' | 'day' | 'edit' | 'continue' }) {
  const [query, setQuery] = useSearchParams();
  const id = Number(useParams().id);
  const listMode = screen === 'list';
  const selectedPlan = Number(query.get('planId')) || undefined;
  const selectedBatch = Number(query.get('batchId')) || undefined;
  const editId = Number(query.get('editId')) || undefined;
  const plannedUnit = query.get('unit') || '';
  const navigate = useNavigate();
  const { state } = useLocation();
  const user = useAppStore(state => state.currentUser);
  const writer = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '');
  const canCreate = writer && canUseScreen('workAssignments', 'create'), canEdit = writer && canUseScreen('workAssignments', 'edit');
  const canCreateDiary = writer && canUseScreen('dailyReports', 'create');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const { dragging, panHandlers } = useTablePan();
  const { zoomRef, zoom, zoomStyle, resetZoom } = useTableZoom();
  const headerUnitOnly = useHeaderUnitFilterOnly();
  const permissionUserId = usePermissions(state => state.userId);
  const permissionAccess = usePermissions(state => state.access);
  const canReceiveOnBehalf = user?.role === 'FARM_MANAGER' && permissionUserId === String(user.id) && permissionAccess?.isActive &&
    ['A04', 'A05'].includes(permissionAccess.groupCode || '') && canUseScreen('workAssignments', 'confirm');
  const showUnitColumn = user?.role === 'SUPER_ADMIN' || !!(user && permissionUserId === String(user.id) && permissionAccess?.isActive && permissionAccess.groupCode === 'A03');
  const queryDate = query.get('date') || '';
  const currentDay = reportToday();
  const day = validWorkDate(queryDate) ? queryDate : currentDay;
  const year = workYearRange(currentDay);
  const annual = query.get('includeUnfinished') === '1' ||
    (!validWorkDate(queryDate) && !query.has('fromDate') && !query.has('toDate'));
  const range = annual ? year : workDateRange(query, validWorkDate(queryDate) ? { fromDate: day, toDate: day } : year);
  const { fromDate, toDate } = range;
  const includeUnfinished = annual ? '1' as const : undefined;
  const invalidRange = fromDate > toDate;
  const search = query.get('search') || '';
  const requestedTab = query.get('tab');
  const activeTab = requestedTab === 'pending' || requestedTab === 'assigned' || requestedTab === 'late-receipt' || requestedTab === 'in-progress' || requestedTab === 'completed' ? requestedTab : 'daily';
  const assignmentStatus = assignmentStatuses[activeTab];
  const recordFilters = useMemo(() => {
    const filters = readWorkRecordFilters(query);
    if (activeTab !== 'pending') return filters;
    return filters.workTitle ? { workTitle: filters.workTitle } : {};
  }, [query, activeTab]);
  const [editorDate] = useState(day), [unitFilter, setUnit] = useState(plannedUnit), [page, setPage] = useState(1), [limit, setLimit] = useState(30);
  const date = listMode ? day < fromDate || day > toDate ? fromDate : day : editorDate;
  const unit = unitFilter;
  const headerUnit = useAppStore(state => state.selectedManagementUnit);
  const [context, setContext] = useState(emptyContext), [editor, setEditor] = useState(emptyContext);
  const [assignmentPlan, setAssignmentPlan] = useState<{ id: number; displayCode: string; unit: FleetWorkContext['units'][number] }>();
  const [rows, setRows] = useState<FleetWorkEntry[]>([]), [total, setTotal] = useState(0), [loading, setLoading] = useState(true);
  const [statusCounts, setStatusCounts] = useState<WorkAssignmentStatusCounts>();
  const [receiveTarget, setReceiveTarget] = useState<FleetWorkEntry | null>(null);
  const [phoneConfirmed, setPhoneConfirmed] = useState(false), [receiving, setReceiving] = useState(false);
  const [receiptError, setReceiptError] = useState(''), [receiptNotice, setReceiptNotice] = useState('');
  const [pending, setPending] = useState({ items: [] as PendingFleetWork[], total: 0 });
  const [pendingPage, setPendingPage] = useState(1), [pendingLimit, setPendingLimit] = useState(30);
  const [pendingLoading, setPendingLoading] = useState(true), [pendingError, setPendingError] = useState('');
  const [continuing, setContinuing] = useState<WorkContinuation | null>(null);
  const [importOpen, setImportOpen] = useState(false), [importNotice, setImportNotice] = useState('');
  const [revision, setRevision] = useState(0), [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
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
  if (annual) listSearch.set('includeUnfinished', '1');
  if (search) listSearch.set('search', search);
  for (const [key, value] of Object.entries(recordFilters)) listSearch.set(key, value);
  const changeRange = (key: keyof WorkDateRange, value: string) => {
    const next = new URLSearchParams(query);
    next.set('fromDate', key === 'fromDate' ? value : fromDate);
    next.set('toDate', key === 'toDate' ? value : toDate);
    next.delete('date'); next.delete('includeUnfinished'); setQuery(next, { replace: true }); setPage(1); setPendingPage(1);
  };
  const resetFilters = () => {
    const next = new URLSearchParams(query);
    for (const key of ['date', 'fromDate', 'toDate', 'includeUnfinished', 'search', 'unit', 'tab', 'planCode', 'workCode', ...workRecordFields.map(([field]) => field)]) next.delete(key);
    setQuery(next, { replace: true }); setUnit(''); setPage(1); setPendingPage(1);
  };
  const changeTab = (tab: WorkAssignmentTab) => {
    const next = new URLSearchParams(query);
    if (tab === 'daily') next.delete('tab');
    else next.set('tab', tab);
    if (tab === 'pending') for (const key of ['asset', 'driver', 'leader']) next.delete(key);
    setQuery(next, { replace: true }); setPage(1); setPendingPage(1);
  };
  const changeRecordFilter = (key: string, value: string) => {
    const next = new URLSearchParams(query);
    if (key === 'workTitle') next.delete('search');
    if (value) next.set(key, value); else next.delete(key);
    setQuery(next, { replace: true }); setPage(1); setPendingPage(1);
  };
  if (unit) listSearch.set('unit', unit);
  const listBack = workPath + '?' + listSearch + (activeTab === 'daily' ? '' : '&tab=' + encodeURIComponent(activeTab));
  const assignmentBack = typeof state?.assignmentBack === 'string' &&
    (state.assignmentBack.startsWith(workPath + '?') || /^\/giao-cong-viec\/dot-cong-viec(?:\?planId=[1-9]\d*)?$/.test(state.assignmentBack) || /^\/ke-hoach-xi-nghiep\/[1-9]\d*$/.test(state.assignmentBack)) ? state.assignmentBack : undefined;
  const backTo = screen === 'day' && assignmentBack ? assignmentBack : listBack;
  const editorPath = (id: number, path: string) => workPath + '/' + id + '/' + path + '?' + listSearch;
  const canUseEditor = screen === 'day' || screen === 'continue' ? canCreate : canEdit;
  const refresh = useCallback((event?: Event) => { if ((event as CustomEvent)?.detail?.scopeChanged) { setPage(1); setPendingPage(1); setUnit(''); } setRevision(value => value + 1); }, []);
  useEffect(() => {
    if (!listMode) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 30000);
    return () => window.clearInterval(timer);
  }, [listMode, refresh]);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    if (!listMode) return;
    if (invalidRange) { setPending({ items: [], total: 0 }); setPendingError(''); setPendingLoading(false); return; }
    const controller = new AbortController();
    setPendingLoading(true); setPendingError('');
    fleetWorkApi.pending({ ...workDateQuery({ fromDate, toDate }), includeUnfinished, managementUnitId: Number(unit) || undefined,
      workTitle: recordFilters.workTitle, search: search.trim() || undefined, sortDirection, page: pendingPage, limit: pendingLimit }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setPending(result); })
      .catch(error => { if (!controller.signal.aborted) { setPending({ items: [], total: 0 }); setPendingError(apiErrorMessage(error)); } })
      .finally(() => { if (!controller.signal.aborted) setPendingLoading(false); });
    return () => controller.abort();
  }, [listMode, invalidRange, fromDate, toDate, includeUnfinished, unit, search, recordFilters, sortDirection, pendingPage, pendingLimit, revision]);
  useEffect(() => {
    if (listMode && invalidRange) { setLoading(false); setRows([]); setTotal(0); setStatusCounts(undefined); return; }
    if (!date || (!listMode && !canUseEditor)) return;
    const controller = new AbortController(); setLoading(true); setError('');
    const query = { ...workDateQuery({ fromDate: date, toDate: date }), managementUnitId: Number(unit) || undefined, sortDirection, page, limit };
    if (listMode) {
      Promise.all([fleetWorkApi.context(query, controller.signal),
        fleetWorkApi.list({ ...query, ...workDateQuery({ fromDate, toDate }), includeUnfinished, ...recordFilters, search: search.trim() || undefined,
          includeStatusCounts: '1', status: assignmentStatus }, controller.signal)]).then(([refs, data]) => {
        if (controller.signal.aborted) return;
        setContext(refs); setRows(data.items); setTotal(data.total); setStatusCounts(data.statusCounts);
      }).catch(e => {
        if (!controller.signal.aborted) { setError(apiErrorMessage(e)); setRows([]); setTotal(0); setStatusCounts(undefined); }
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    } else if (screen === 'day' && selectedPlan) {
      setAssignmentPlan(undefined);
      fleetWorkApi.forPlan(selectedPlan, controller.signal).then(({ plan }) => {
        if (controller.signal.aborted) return;
        if (plan.extractionStatus !== 'READY') { setError('Kế hoạch chưa sẵn sàng phân công.'); return; }
        setAssignmentPlan({ id: plan.id, displayCode: plan.displayCode, unit: { ...plan.managementUnit, id: plan.managementUnitId } });
      }).catch(e => {
        if (!controller.signal.aborted) setError(apiErrorMessage(e));
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    } else {
      fleetWorkApi.context(query, controller.signal).then(refs => {
        if (!controller.signal.aborted) setContext(refs);
      }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }
    return () => controller.abort();
  }, [date, fromDate, toDate, includeUnfinished, invalidRange, search, recordFilters, unit, page, limit, revision, sortDirection, screen, listMode, canUseEditor, assignmentStatus, selectedPlan]);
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
    setRecordLoading(true); setFormError(''); setForm(null);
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
        if (!row.canAdjust) throw new Error('Công việc đã nhận, đang thực hiện, hoàn thành hoặc chỉ còn lịch sử. Chỉ được xem và xử lý nhật ký.');
        setEditing(row); setForm(fromRow(row));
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
    const payload: FleetWorkSave = { batchId: (editing || continuing)?.batchId ?? null, ...(continuing ? { continuationOfId: continuing.id, continuationVersion: continuing.version } : {}), clientRequestId: form.clientRequestId, managementUnitId: Number(form.managementUnitId), driverEmployeeId: Number(form.driverEmployeeId), vehicleId: kind === 'VEHICLE' ? Number(assetId) : null, implementId: kind === 'IMPLEMENT' ? Number(assetId) : null, jobId: form.jobId, title: form.title.trim(), workLocation: form.workLocation.trim(), workLocationId: form.workLocationId, proposeWorkLocation: form.proposeWorkLocation, startAt: startAt.toISOString(), endAt: endAt.toISOString(), plannedQuantity: form.plannedQuantity === '' ? null : Number(form.plannedQuantity), outputUnit: form.outputUnit.trim() || null, notes: form.notes, ...(editing ? { expectedVersion: editing.version } : {}) };
    setBusy(true); setFormError('');
    try {
      const saved = await fleetWorkApi.save({ ...payload, supplementalAssetKey: selectedOther || null,
        ...(selectedLeader ? { teamLeaderEmployeeId: Number(selectedLeader) } : {}) }, editing?.id);
      listSearch.set('date', fleetLocalDay(saved.startAt));
      navigate(workPath + '?' + listSearch, { replace: true });
    }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const openReceipt = (row: FleetWorkEntry) => {
    setReceiptError(''); setReceiptNotice(''); setPhoneConfirmed(false); setReceiveTarget(row);
  };
  const receiveOnBehalf = async () => {
    if (!receiveTarget || !canReceiveOnBehalf || !phoneConfirmed || receiving) return;
    setReceiving(true); setReceiptError('');
    try {
      await fleetWorkApi.acknowledgeOnBehalf(receiveTarget.id, {
        date: fleetLocalDay(receiveTarget.startAt), expectedVersion: receiveTarget.version, phoneConfirmed: true,
      });
      setReceiveTarget(null);
      setReceiptNotice('Đã ghi nhận tài xế nhận việc qua điện thoại.');
      refresh();
      window.dispatchEvent(new Event('operational-data-updated'));
    } catch (e) {
      setReceiptError(apiErrorMessage(e));
    } finally {
      setReceiving(false);
    }
  };
  const columns: Column<FleetWorkEntry>[] = [
    { key: 'day', title: 'Ngày làm việc', render: row => fleetLocalDay(row.startAt).split('-').reverse().join('/') },
    { key: 'assetName', title: 'Tên MMTB', render: row => <>{row.snapshotJson.assetName || '—'}{row.snapshotJson.supplementalAssetKey && row.snapshotJson.supplementalAssetKey !== `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` && <span className="block text-xs text-slate-500 md:inline"><span className="hidden md:inline"> · </span>Kèm {row.snapshotJson.supplementalAssetCode} · {row.snapshotJson.supplementalAssetName}</span>}</> },
    { key: 'assetCode', title: 'Mã MMTB', render: row => row.snapshotJson.assetCode || '—' },
    { key: 'driver', title: 'Tên nhân sự vận hành', render: row => displayDriverName(row.snapshotJson.driverName, row.snapshotJson.driverCode) },
    { key: 'leader', title: 'Tên đội trưởng quản lý', render: row => row.snapshotJson.teamLeaderName || '—' },
    { key: 'location', title: 'Khu vực - vị trí làm việc', render: row => row.workLocation || '—' },
    { key: 'jobCode', title: 'Mã công việc', render: row => row.snapshotJson.jobCode || '—' },
    { key: 'title', title: 'Hạng mục công việc', render: row => <span className="font-semibold">{row.title}</span> },
    { key: 'period', title: 'Lịch thực hiện', render: row => `${displayTime(row.startAt)} – ${displayTime(row.endAt)}` },
    ...(showUnitColumn ? [{ key: 'unit', title: 'Đơn vị', render: (row: FleetWorkEntry) => row.snapshotJson.unitName || '—' }] : []),
    { key: 'batch', title: 'Đợt', render: row => row.batch?.title || 'Chưa gắn đợt' },
    { key: 'quantity', title: 'Khối lượng giao', render: row => row.plannedQuantity == null ? 'Chưa xác định' : `${displayQuantity(row.plannedQuantity)} ${row.outputUnit || ''}` },
    { key: 'notes', title: 'Ghi chú', render: row => row.notes || '—' },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdUser={row.createdBy.fullName} createdDate={row.createdAt} updatedUser={row.updatedBy.fullName} updatedDate={row.updatedAt} /> },
    { key: 'status', title: 'Trạng thái', render: row => {
      const stop = row.snapshotJson.workStop;
      if (stop && row.displayStatus !== 'COMPLETED') return <span className="block text-xs font-semibold text-rose-800">
        {stop.code} · Dừng {displayTime(stop.at)}<br />
        {stop.beforeStart ? (row.canAdjust ? 'Đã rút lịch · Đổi xe' : 'Đã rút lịch · Giao lại') : 'Chốt giờ dừng · Giao lại phần còn lại'}
      </span>;
      const receipt = workReceiptState(row, now);
      return <div className="work-status-cell inline-flex flex-wrap items-center justify-center gap-1 md:flex-nowrap">
        <WorkStatusBadge status={row.displayStatus} historical={row.scheduleActive === false} overdue={row.displayStatus === 'ASSIGNED' && receipt.tone === 'overdue'}
          label={row.displayStatus === 'ASSIGNED' && !row.acknowledgedAt ? receipt.label : undefined} />
        {row.acknowledgedAt && <span className={`text-xs font-semibold ${receipt.label === 'Nhận trễ' ? 'text-red-800' : 'text-slate-700'}`}>
          {row.acknowledgedOnBehalfBy ? (receipt.label === 'Nhận trễ' ? 'Nhận hộ trễ' : 'Nhận hộ') : receipt.label}
          {' · '}{new Date(row.acknowledgedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}
          {row.acknowledgedOnBehalfBy && <span className="block font-normal">{row.acknowledgedOnBehalfBy}</span>}
        </span>}
      </div>;
    } },
    { key: 'actions', title: 'Tác vụ', render: row => {
      const workDay = fleetLocalDay(row.startAt);
      const canEnterDiary = canCreateDiary && !!row.acknowledgedAt && !row.snapshotJson.workStop?.beforeStart && workDay <= currentDay &&
        (row.displayStatus === 'IN_PROGRESS' ||
          (row.displayStatus === 'ASSIGNED' && !row.batch?.closedAt &&
            (row.scheduleActive !== false || row.schedules?.some(slot => slot.reportable))));
      return <div className="inline-flex shrink-0 items-center gap-1">
        <TableRowActions onEdit={canEdit && row.canAdjust ? () => navigate(editorPath(row.id, 'chinh-sua')) : undefined} editTitle="Điều chỉnh phân công" />
        {canReceiveOnBehalf && !row.snapshotJson.workStop && row.displayStatus === 'ASSIGNED' && row.scheduleActive !== false && !row.batch?.closedAt && !row.acknowledgedAt &&
          <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border bg-white hover:bg-emerald-50"
            aria-label="Nhận việc hộ" title="Nhận việc hộ sau khi gọi điện cho tài xế" onClick={() => openReceipt(row)}><Phone size={15} aria-hidden="true" /></button>}
        {canEnterDiary && <Link className="inline-flex h-8 w-8 items-center justify-center rounded-lg border bg-white"
          aria-label="Nhập nhật ký" title="Nhập nhật ký cho công việc này"
          to={'/nhap-bao-cao-ngay/nhap-hang-loat?' + new URLSearchParams({
            fromDate: workDay, toDate: workDay, unit: String(row.managementUnitId),
            workCode: row.displayCode ?? withWorkCode(row).displayCode,
          })}><BookOpen size={15} aria-hidden="true" /></Link>}
      </div>;
    } },
  ];
  const pendingColumns: Column<PendingFleetWork>[] = [
    { key: 'start', title: 'Ngày bắt đầu dự kiến', render: row => row.startDate.slice(0, 10).split('-').reverse().join('/') },
    { key: 'title', title: 'Hạng mục' },
    { key: 'location', title: 'Vị trí', render: row => row.workLocation },
    { key: 'end', title: 'Ngày hoàn thành dự kiến', render: row => row.expectedEndDate?.slice(0, 10).split('-').reverse().join('/') || '—' },
    ...(showUnitColumn ? [{ key: 'unit', title: 'Đơn vị', render: (row: PendingFleetWork) => row.managementUnit.name }] : []),
    { key: 'status', title: 'Trạng thái', render: row => <WorkStatusBadge status={row.displayStatus} /> },
    { key: 'actions', title: 'Tác vụ', render: row => canCreate ? <Link
      className="inline-flex min-h-9 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold"
      to={`${workPath}/them-trong-ngay?planId=${row.plan.id}`}
      state={{ assignmentBack: listBack }}>Giao việc</Link> : '—' },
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
  if (listMode && (selectedPlan || selectedBatch) && canCreate) return <Navigate replace to={workPath + '/them-trong-ngay?' + query} state={state} />;
  if (!listMode && !canUseEditor) return <p role="alert">Cần quyền {screen === 'day' || screen === 'continue' ? 'giao công việc' : 'chỉnh sửa công việc'}.</p>;
  if (screen === 'day') {
    if (loading || error || selectedPlan && assignmentPlan?.id !== selectedPlan) return <section className="space-y-3"><RecordActions back={backTo} /><p role={error ? 'alert' : 'status'}>{error || 'Đang tải danh mục giao việc…'}</p></section>;
    if (selectedPlan && assignmentPlan) return <WorkDayAssignmentSheet
      date={date} unit={String(assignmentPlan.unit.id)} units={[assignmentPlan.unit]} planId={selectedPlan} onClose={close}
      onSaved={saved => {
        const days = saved.map(row => fleetLocalDay(row.startAt)).sort();
        const range = workMonthRange(date.slice(0, 7));
        const params = new URLSearchParams({
          fromDate: days[0] < range.fromDate ? days[0] : range.fromDate,
          toDate: days[days.length - 1] > range.toDate ? days[days.length - 1] : range.toDate,
          planCode: assignmentPlan.displayCode,
        });
        navigate(workPath + '?' + params, { replace: true });
      }} />;
    return <WorkDayAssignmentSheet date={date} unit={plannedUnit || formUnit} units={context.units}
      batchId={selectedBatch} onClose={close} onSaved={saved => goToSavedDay(saved[0].startAt)} />;
  }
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
    {editing && <p className="text-sm text-slate-600">Điều chỉnh thông tin và lịch trong một ngày trước khi tài xế nhận việc. Khối lượng còn lại theo dõi tại Đợt & Lũy kế.</p>}
    {(formError || error) && <p role="alert" className="text-rose-800">{formError || error}</p>}
    <fieldset disabled={busy} className="min-w-0">
      <RecordSheet editable label="Chỉnh sửa thông tin giao việc" widths={[13, 13, 15, 13, 12, 17, 12, 13, 10, 5, 8, 13]} fields={[
        ['Ngày / giờ bắt đầu', <input aria-label="Bắt đầu công việc" type="datetime-local" min={oldestFleetDay(undefined, workBackdateDays) + 'T00:00'} value={form.startAt} onChange={e => setForm({ ...form, startAt: e.target.value })} />],
        ['Ngày / giờ kết thúc', <input aria-label="Kết thúc công việc" type="datetime-local" value={form.endAt} onChange={e => setForm({ ...form, endAt: e.target.value })} />],
        ['Nội dung công việc', inPlan ? <span className="operation-sheet-value block">{form.title}</span>
          : <input aria-label="Nội dung công việc" maxLength={191} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />],
        ['Công việc danh mục', <SearchableSelect ariaLabel="Công việc danh mục" appearance="form" selectOnTab disabled={!!(continuing || editing?.batch)} value={form.jobId}
          emptyValue="" placeholder={editing?.snapshotJson.jobName || continuing?.snapshotJson.jobName || 'Chọn công việc'}
          options={workJobOptions(context.jobs)}
          onChange={value => { const job = context.jobs.find(row => row.id === value); setForm({ ...form, jobId: value, title: form.title || job?.name || '', outputUnit: job?.metadataJson?.targetUnit || '' }); }} />],
        ['Vị trí làm việc', <WorkLocationField autoPropose label="Vị trí công việc" unitId={Number(form.managementUnitId)} value={form.workLocation} locationId={form.workLocationId} propose={form.proposeWorkLocation} readOnly={!!((continuing || editing?.batch) && form.workLocationId)} disabled={busy} onChange={(value, ref) => setForm({ ...form, workLocation: value, ...ref })} />],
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
        ['ĐVT', <WorkUnitSelect label="Đơn vị tính kế hoạch" jobs={context.jobs} disabled={!!(continuing || editing?.batch)} value={form.outputUnit} onChange={value => setForm({ ...form, outputUnit: value })} />],
        ['Khối lượng giao', <input aria-label="Khối lượng kế hoạch" type="number" min="0" step="any" value={form.plannedQuantity} onChange={e => setForm({ ...form, plannedQuantity: e.target.value })} />],
        ['Ghi chú', <input aria-label="Ghi chú giao công việc" maxLength={2000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />],
      ]} />
    </fieldset>
    {contextLoading && <p role="status" className="text-sm text-slate-600">Đang tải xe và tài xế theo lịch…</p>}
    {(!workReady || !scheduleReady) && <p className="text-sm text-slate-600">Chỉ giao lịch trong một ngày. Điền việc, vị trí và giờ để xem xe, tài xế còn trống.</p>}
  </section>;
  return <div className="space-y-4 pb-6">
    
    
    <h1 className="sr-only">Giao công việc</h1>
    <WorkListToolbar dates={{ range, invalid: invalidRange, onChange: changeRange }}
      search={<WorkFilterText label="Tên công việc" value={query.get('workTitle') ?? search} onChange={value => changeRecordFilter('workTitle', value)} />}
      fields={<>
        {activeTab !== 'pending' && workRecordFields.filter(([key]) => key !== 'workTitle').map(([key, label]) => {
          const value = query.get(key) ?? '';
          const onChange = (text: string) => changeRecordFilter(key, text);
          if (key === 'asset') return <WorkFilterSelect key={key} label={label} value={value} onChange={onChange} options={workFilterOptions(rows.flatMap(({ snapshotJson: row }) => [[row.assetCode, row.assetName], [row.supplementalAssetCode, row.supplementalAssetName]]))} />;
          if (key === 'driver') return <WorkFilterSelect key={key} label={label} value={value} onChange={onChange} options={workFilterOptions(rows.map(({ snapshotJson: row }) => [row.driverCode, row.driverName]))} />;
          return <WorkFilterSelect key={key} label={label} value={value} onChange={onChange} options={workFilterOptions(rows.map(row => row.snapshotJson.teamLeaderName))} />;
        })}
        <WorkFilterSelect label="Đơn vị thực hiện" ariaLabel="Đơn vị xem lịch" value={unit} allowCustomInput={false}
          onChange={value => { setUnit(value); setPage(1); setPendingPage(1); }}
          options={context.units.map(row => ({ value: String(row.id), label: row.name, searchText: row.code }))} />
        <WorkFilterStatus value={activeTab === 'daily' ? '' : activeTab} options={{ pending: 'Chưa phân công', assigned: 'Chờ tài xế nhận', 'late-receipt': 'Trễ nhận việc', 'in-progress': 'Đang thực hiện', completed: 'Hoàn thành' }} onChange={value => changeTab(value ? value as WorkAssignmentTab : 'daily')} />
      </>}
      onReset={resetFilters}
      actions={<>
        {activeTab !== 'pending' && canUseScreen('workAssignments', 'view') && canUseScreen('dailyReports', 'view') && canUseScreen('workAssignments', 'export') && <ExcelExportButton hasDataStep hasDownloadStep disabled={loading || invalidRange}
          variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100" icon={<FileSpreadsheet className="h-4 w-4" />}
          onExport={async advance => {
            const data = await fleetWorkApi.reportExport({ ...workDateQuery({ fromDate, toDate }), includeUnfinished, ...recordFilters, search: search.trim() || undefined,
              managementUnitId: Number(unit) || undefined, status: assignmentStatus, sortDirection });
            await advance('build');
            const book = await buildDailyWorkWorkbook(assignmentReportRows(data), { title: 'GIAO CÔNG VIỆC VÀ NHẬT KÝ XE / MMTB',
              period: `Từ ngày ${fromDate.split('-').reverse().join('/')} đến ngày ${toDate.split('-').reverse().join('/')}${annual ? ' · Kèm công việc cũ chưa hoàn thành' : ''}`, sortDirection, splitByUnit: user?.role === 'SUPER_ADMIN',
              extraColumns: [...(showUnitColumn ? [{ key: 'unit', label: 'Đơn vị' }] : []), { key: 'plannedQuantity', label: 'Khối lượng giao' }, { key: 'schedule', label: 'Lịch giao việc' },
                { key: 'batch', label: 'Đợt công việc' }, { key: 'assignmentNotes', label: 'Ghi chú phân công' }, { key: 'user', label: 'Người cập nhật' }, { key: 'status', label: 'Trạng thái công việc' }, { key: 'diaryStatus', label: 'Trạng thái nhật ký' }],
            });
            await advance('download');
            await downloadDailyWorkWorkbook(book, `Giao-cong-viec-${fromDate}-${toDate}.xlsx`);
          }}>Xuất Excel</ExcelExportButton>}
        {canCreate && <>
          <Button variant="outline" onClick={() => { setImportOpen(true); setImportNotice(''); }}>Nhập Excel giao việc</Button>
          {activeTab === 'pending' && <Button variant="outline" onClick={() => navigate(workPath + '/them-trong-ngay?' + listSearch + '&tab=pending')}>Giao theo đợt</Button>}
          <Button icon={<Plus className="size-4" aria-hidden="true" />} onClick={createOutsidePlan}>Công việc phát sinh</Button>
        </>}
      </>}
    />
    {importOpen && canCreate && <PlanAssignmentImport onClose={() => setImportOpen(false)} onSaved={items => {
      setImportOpen(false); setImportNotice('Đã lưu ' + items.length + ' phân công. ID giao việc: ' + items.map(item => item.workCode).join(', '));
      refresh();
    }} />}
    {importNotice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{importNotice}</p>}
    {receiptNotice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{receiptNotice}</p>}
    {annual && <p className="text-xs text-slate-600">Năm {fromDate.slice(0, 4)} và công việc cũ chưa hoàn thành</p>}
    {invalidRange && <p role="alert" className="text-sm text-rose-700">Đến ngày phải từ ngày bắt đầu.</p>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

    <div ref={zoomRef} style={zoomStyle} className={`fleet-work-excel ${dragging ? 'is-dragging' : ''}`} {...panHandlers}><div className="mb-2 flex flex-wrap items-center justify-end gap-2 text-xs text-slate-600"><span>Ctrl + lăn chuột trong bảng để thu phóng dữ liệu</span><output aria-label="Tỷ lệ thu phóng bảng giao việc" aria-live="polite">{zoom}%</output><Button type="button" size="sm" variant="ghost" onClick={resetZoom} aria-label="Đặt lại thu phóng bảng giao việc">100%</Button></div><WorkAssignmentTabs counts={loading ? undefined : statusCounts} activeTab={activeTab} onTabChange={changeTab}
      pending={{ count: invalidRange || pendingLoading || pendingError ? undefined : pending.total, content: <div className="space-y-3">
        {pendingError && <p role="alert" className="text-sm text-rose-700">{pendingError}</p>}
        <DataTable clampCellText compact columns={pendingColumns} primaryColumns={['start', 'title', 'location', 'end', 'unit', 'status', 'actions']}
          data={pending.items} isLoading={pendingLoading} showSearch={false} showExport={false} useGlobalFilters={false}
          serverSide sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); setPendingPage(1); }}
          controlledPage={pendingPage} totalItems={pending.total} pageSize={pendingLimit}
          onPageChange={setPendingPage} onPageSizeChange={value => { setPendingLimit(value); setPendingPage(1); }} />
      </div> }}>
      {!loading && !error && !invalidRange && total === 0 && <p className="px-1 pb-2 text-sm text-slate-600">Chưa có phân công trong khoảng ngày đang chọn.</p>}
      <p className="text-xs text-slate-600">Việc chưa nhận trong 3 giờ đầu hiện màu vàng. Đủ 3 giờ vẫn chưa nhận, dòng chuyển đỏ và hiện Trễ nhận việc.</p>
      <DataTable clampCellText compact columns={columns} rowClassName={row => { const tone = row.displayStatus === 'ASSIGNED' && workReceiptState(row, now).tone; return tone ? 'work-receipt-' + tone : ''; }} primaryColumns={['day', 'assetName', 'assetCode', 'driver', 'leader', 'location', 'jobCode', 'title', 'unit', 'status', 'actions']} data={rows} isLoading={loading} showExport={false} showSearch={false} useGlobalFilters={false} serverSide sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); setPendingPage(1); }} controlledPage={page} totalItems={total} pageSize={limit} onPageChange={setPage} onPageSizeChange={value => { setLimit(value); setPage(1); }} />
    </WorkAssignmentTabs></div>
    {receiveTarget && <Modal isOpen title="Nhận việc hộ" size="md" onClose={() => { if (!receiving) setReceiveTarget(null); }}
      footer={<><Button variant="outline" disabled={receiving} onClick={() => setReceiveTarget(null)}>Hủy</Button>
        <Button disabled={receiving || !phoneConfirmed} onClick={() => void receiveOnBehalf()}>{receiving ? 'Đang ghi nhận…' : 'Xác nhận nhận hộ'}</Button></>}>
      <div className="space-y-3 text-sm">
        <p className="font-semibold">{receiveTarget.title}</p>
        <p>Tài xế {displayDriverName(receiveTarget.snapshotJson.driverName, receiveTarget.snapshotJson.driverCode)}</p>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4" checked={phoneConfirmed} disabled={receiving} onChange={event => setPhoneConfirmed(event.target.checked)} />
          Tôi đã gọi điện và tài xế đồng ý nhận việc</label>
        {receiptError && <p role="alert" className="text-rose-700">{receiptError}</p>}
      </div>
    </Modal>}
  </div>;
}
