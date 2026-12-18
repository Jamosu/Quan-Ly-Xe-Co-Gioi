import { ListToolbar } from '../../components/filters/ListToolbar';
import { DAILY_DIARY_WORKFLOW } from '../../utils/dailyReportForm';
import { WorkFenceSelect } from '../../components/fleet/WorkFenceSelect';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { dailyReportsApi, DailyAssignment, DailyAssignmentInputs, DailyEntry, DailyHistory } from '../../api/dailyReportsApi';
import { fleetOperationsApi, MeterChange } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { updateDailyIdle, blank, changeDailyAsset, isSampleReportLeader, reportToday, WORK_DIARY_STATUSES as statuses } from '../../utils/dailyReportForm';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { SelectText } from '../../components/common/SelectText';
import { apiClient, clearSessionAuth } from '../../api/client';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { TableActionCell } from '../../components/data-display/TableActionCell';
import { defaultDiaryHours, dailyWorkTimeError, dailyWorkTimes, scheduledWorkTimes } from '../../utils/dailyReportFields';
import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';
import { RecordSheet } from './OperationSheet';
import { DiaryProductionSheet, diaryProductionValues } from './DiaryProductionSheet';
import { DiaryRowTools } from './DiaryRowTools';
import { RecordActions } from '../../components/operations/RecordActions';
import { DailyReportListTable } from './DailyReportListTable';

const input = 'mt-1 h-11 min-w-0 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base outline-none focus:border-emerald-600 disabled:bg-slate-50 sm:text-sm';
const numbers = ['meterStart', 'meterEnd', 'actualOutput', 'idleHours', 'fuelRate', 'receivedFuel'] as const;
type NumberKey = typeof numbers[number];
interface Form extends Record<NumberKey, string> { workStartTime: string; workEndTime: string; clientRequestId: string; assignmentId: string; assignmentVersion: number; meterType: 'HOURS' | 'KM'; outputUnit: string; notes: string; revisionReason: string; lateEntryReason: string; teamLeaderEmployeeId: string; supplementalAssetKey: string; assetKey: string; actualHours: string; workFenceId: string }
const labels: Record<NumberKey, string> = { meterStart: 'Đồng hồ đầu', meterEnd: 'Đồng hồ cuối', actualOutput: 'Khối lượng thực hiện ngày', idleHours: 'Giờ không hoạt động', fuelRate: 'Định mức nhiên liệu', receivedFuel: 'Nhiên liệu thực nhận (lít)' };
const formatTime = (date: string) => new Date(date).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const writable = (date: string) => date <= reportToday();
const rowForm = (row: DailyEntry): Form => ({ ...dailyWorkTimes(row.valuesJson), workFenceId: String(row.valuesJson.workFenceId || ''), clientRequestId: row.clientRequestId, assignmentId: String(row.assignmentId), assignmentVersion: Number(row.valuesJson.assignmentVersion), meterType: row.meterType, outputUnit: String(row.valuesJson.outputUnit || ''), notes: String(row.valuesJson.notes || ''), revisionReason: String(row.valuesJson.revisionReason || ''), lateEntryReason: String(row.valuesJson.lateEntryReason || ''), teamLeaderEmployeeId: isSampleReportLeader(row.valuesJson.teamLeaderName) ? '' : String(row.valuesJson.teamLeaderEmployeeId ?? ''), supplementalAssetKey: String(row.valuesJson.supplementalAssetKey || ''), assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, actualHours: row.valuesJson.actualHours == null ? '' : String(row.valuesJson.actualHours), ...Object.fromEntries(numbers.map(key => [key, row.valuesJson[key] == null ? '' : String(row.valuesJson[key])])) as Record<NumberKey, string> });

export function WorkDailyReportsPage({ embedded = false, onDone }: { embedded?: boolean; onDone?: (notice?: string) => void } = {}) {
  const user = useAppStore(state => state.currentUser);
  const driver = user?.role === 'DRIVER', navigate = useNavigate();
  const [params] = useSearchParams();
  const [date, setDate] = useState(() => /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date')! : reportToday());
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [status, setStatus] = useState(''), [page, setPage] = useState(1), [revision, setRevision] = useState(0);
  const [tasks, setTasks] = useState<DailyAssignment[]>([]), [rows, setRows] = useState<DailyEntry[]>([]), [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [form, setForm] = useState<Form | null>(null), [row, setRow] = useState<DailyEntry | null>(null), [formError, setFormError] = useState(''), [busy, setBusy] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [history, setHistory] = useState<DailyHistory[] | null>(null), [historyLoading, setHistoryLoading] = useState(false);
  const [inputs, setInputs] = useState<DailyAssignmentInputs | null>(null);
  const [meters, setMeters] = useState<MeterChange[]>([]), [meterChangeId, setMeterChangeId] = useState('');
  const [reportView, setReportView] = useState<'cards' | 'table'>('table');
  const openedTask = useRef('');
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const canCreate = driver || canUseScreen('dailyReports', 'create'), canEdit = driver || canUseScreen('dailyReports', 'edit');
  const draftOnly = usePermissions(store => store.access?.groupCode) === 'A05';
  const canConfirm = !DAILY_DIARY_WORKFLOW.staffDirectCompletion && !driver && canUseScreen('dailyReports', 'confirm');
  useEffect(() => {
    if (driver && !DAILY_DIARY_WORKFLOW.driverEntry) { setLoading(false); return; }
    const controller = new AbortController(); setLoading(true); setError('');
    Promise.all([dailyReportsApi.assignments(date, controller.signal), dailyReportsApi.list({ date, linkedOnly: '1', status: status || undefined, sortDirection, page, limit: 30 }, controller.signal)])
      .then(([work, reports]) => { setTasks(work); setRows(reports.items); setTotal(reports.total); })
      .catch(e => { if (!controller.signal.aborted) { setError(apiErrorMessage(e)); setTasks([]); setRows([]); setTotal(0); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [date, status, page, revision, sortDirection]);
  useEffect(() => {
    window.addEventListener('focus', refresh); window.addEventListener('thaco_refresh_current_page', refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('thaco_refresh_current_page', refresh); clearInterval(timer); };
  }, [refresh]);

  const openRow = (report: DailyEntry) => { setRow(report); setForm(rowForm(report)); setEditMode(!driver && params.get('edit') === '1'); setFormError(''); setHistory(null); };
  useEffect(() => {
    setInputs(null);
    if (!form) return;
    const controller = new AbortController(), requestId = form.clientRequestId;
    dailyReportsApi.assignmentInputs(Number(form.assignmentId), row?.reportDate.slice(0, 10) || date, controller.signal)
      .then(refs => { setInputs(refs); if (!row) setForm(current => { if (current?.clientRequestId !== requestId) return current; const asset = refs.assets.find(item => `${item.type}:${item.id}` === current.assetKey), norm = asset?.technicalStandard; const defaults = defaultDiaryHours(current.workStartTime, current.workEndTime, refs.restPeriod); return { ...current, ...(current.idleHours === '' && current.actualHours === '' ? { idleHours: String(defaults.idleHours), actualHours: defaults.actualHours == null ? '' : String(defaults.actualHours) } : {}), ...(norm ? { fuelRate: String(norm.fuelRate), meterType: norm.fuelBasis === 'KM' ? 'KM' : norm.fuelBasis === 'HOURS' ? 'HOURS' : current.meterType } : {}) }; }); })
      .catch(e => { if (!controller.signal.aborted) setFormError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [form?.clientRequestId, date]);
  useEffect(() => {
    const id = Number(params.get('reportId'));
    if (!Number.isSafeInteger(id) || id < 1) return;
    const controller = new AbortController();
    dailyReportsApi.get(id, controller.signal).then(report => { setDate(report.reportDate.slice(0, 10)); openRow(report); }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [params.get('reportId'), params.get('edit')]);
  const openTask = (task: DailyAssignment) => {
    setRow(null); setEditMode(true); setHistory(null); setFormError('');
    const meterType = task.fuelRates.KM != null && task.fuelRates.HOURS == null ? 'KM' : 'HOURS';
    const mainKey = `${task.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${task.vehicleId || task.implementId}`;
    setForm({ ...dailyWorkTimes(scheduledWorkTimes(task.startAt, task.endAt, date)), clientRequestId: crypto.randomUUID(), assignmentId: String(task.id), assignmentVersion: task.version, meterType, outputUnit: task.outputUnit || '', notes: '', revisionReason: '', lateEntryReason: '', meterStart: '', meterEnd: '', actualOutput: '', idleHours: '', receivedFuel: '', fuelRate: String(task.fuelRates[meterType] ?? ''), teamLeaderEmployeeId: isSampleReportLeader(task.snapshotJson.teamLeaderName) ? '' : String(task.snapshotJson.teamLeaderEmployeeId ?? ''), supplementalAssetKey: task.snapshotJson.supplementalAssetKey !== mainKey ? task.snapshotJson.supplementalAssetKey || '' : '', assetKey: mainKey, actualHours: '', workFenceId: '' });
  };
  useEffect(() => {
    const id = params.get('assignmentId'), key = `${id}:${date}`;
    const task = tasks.find(task => String(task.id) === id);
    if (!task || !canCreate || loading || openedTask.current === key) return;
    openedTask.current = key;
    const saved = rows.find(report => report.assignmentId === task.id);
    if (saved && onDone) setError('Công việc này đã có nhật ký. Quay lại danh sách để kiểm tra.');
    else if (saved) openRow(saved);
    else openTask(task);
  }, [tasks, rows, loading, params.get('assignmentId'), date, canCreate]);
  const task = tasks.find(task => String(task.id) === form?.assignmentId);
  const selectedAsset = inputs?.assets.find(asset => `${asset.type}:${asset.id}` === form?.assetKey);
  useEffect(() => {
    const sameMeterAsset = row && `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` === form?.assetKey && row.meterType === form?.meterType;
    setMeters([]); setMeterChangeId(sameMeterAsset && row.meterChangeId ? String(row.meterChangeId) : '');
    if (!form?.assetKey || !task) return;
    let active = true;
    fleetOperationsApi.meters(row?.reportDate.slice(0, 10) || date, task.managementUnitId, form.assetKey).then(data => { if (active) { setMeters(data.filter(item => item.meterType === form.meterType)); if (!sameMeterAsset) setMeterChangeId(String(data.find(item => item.meterType === form.meterType)?.id || '')); } }).catch(e => { if (active) setFormError(apiErrorMessage(e)); });
    return () => { active = false; };
  }, [form?.clientRequestId, form?.assetKey, form?.meterType, date]);
  const assignedAsset = task ? `${task.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${task.vehicleId || task.implementId}` : '';
  const savedLeaderId = isSampleReportLeader(row?.valuesJson.teamLeaderName) ? null : row?.valuesJson.teamLeaderEmployeeId;
  const assignedLeaderId = isSampleReportLeader(task?.snapshotJson.teamLeaderName) ? null : task?.snapshotJson.teamLeaderEmployeeId;
  const lockedLeaderId = driver ? savedLeaderId ?? assignedLeaderId : null;
  const lockedLeader = !!lockedLeaderId;
  const leaderName = savedLeaderId ? row?.valuesJson.teamLeaderName : task?.snapshotJson.teamLeaderName;
  const selectAsset = (key: string) => {
    if (!form || !task || !inputs) return;
    const change = changeDailyAsset({ ...blank, ...form, assignmentVersion: String(form.assignmentVersion), reportDate: row?.reportDate.slice(0, 10) || date, managementUnitId: String(task.managementUnitId) }, key, inputs.assets);
    if (change) setForm({ ...form, ...change, assignmentVersion: form.assignmentVersion });
  };
  useEffect(() => {
    if (!driver || !task || !inputs || row?.status !== 'REVISION_REQUESTED') return;
    const recordAsset = `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`;
    if (recordAsset === assignedAsset || row.valuesJson.returnAssetKey !== recordAsset) return;
    setForm(current => {
      if (!current || current.clientRequestId !== row.clientRequestId || current.assetKey !== recordAsset) return current;
      const change = changeDailyAsset({ ...blank, ...current, assignmentVersion: String(current.assignmentVersion), reportDate: row.reportDate.slice(0, 10), managementUnitId: String(task.managementUnitId) }, assignedAsset, inputs.assets);
      const other = task.snapshotJson.supplementalAssetKey;
      return change ? { ...current, ...change, assignmentVersion: current.assignmentVersion, actualHours: '',
        supplementalAssetKey: other && other !== assignedAsset ? other : '' } : current;
    });
  }, [driver, task, inputs, row, assignedAsset]);
  const changedAssignment = !!form && !row && (!task || task.version !== form.assignmentVersion);
  const editable = (!draftOnly || !row || ['DRAFT', 'REVISION_REQUESTED'].includes(row.status)) && !(driver && !DAILY_DIARY_WORKFLOW.driverEntry) && (row ? canEdit : canCreate) && writable(row?.reportDate.slice(0, 10) || date) && (!row || driver && row.driverMayEdit === true || (DAILY_DIARY_WORKFLOW.staffDirectCompletion ? ['DRAFT', 'REVISION_REQUESTED', 'SUBMITTED_ON_TIME'] : ['DRAFT', 'REVISION_REQUESTED']).includes(row.status) && (driver || canEdit));
  const showForm = !row || editable && (driver || editMode);
  const returnToReports = (notice?: string) => {
    if (onDone) { onDone(notice); return; }
    const next = new URLSearchParams(params);
    if (next.has('reportId') || !next.has('assignmentId')) { next.delete('view'); next.delete('date'); }
    next.delete('assignmentId'); next.delete('reportId'); next.delete('edit');
    if (!next.has('month')) next.set('month', date.slice(0, 7));
    if (!next.has('unit') && (task?.managementUnitId || row?.managementUnitId)) next.set('unit', String(task?.managementUnitId || row?.managementUnitId));
    navigate(`/nhap-bao-cao-ngay?${next}`, { state: notice ? { dailyNotice: notice } : null });
  };
  const close = () => { if (!busy) { setForm(null); if (embedded) returnToReports(); } };
  const save = async (submit: boolean) => {
    if (!form || !task || busy || !inputs) return;
    if (!selectedAsset) { setFormError('Chọn xe/MMTB trong xí nghiệp trước khi lưu.'); return; }
    if (changedAssignment) { setFormError('Phân công đã thay đổi. Đóng và chọn lại công việc để kiểm tra thông tin mới.'); return; }
    if (!DAILY_DIARY_WORKFLOW.staffDirectCompletion && submit && row?.status === 'REVISION_REQUESTED' && !form.revisionReason.trim()) { setFormError('Nhập lý do sửa trước khi gửi lại Trưởng Cơ giới XN.'); return; }
    if (numbers.some(key => form[key] !== '' && (!Number.isFinite(Number(form[key])) || Number(form[key]) < 0))) { setFormError('Số liệu phải là số không âm.'); return; }
    const timeError = dailyWorkTimeError(form.workStartTime, form.workEndTime);
    if (timeError) { setFormError(timeError); return; }
    const payload = { workStartTime: form.workStartTime || null, workEndTime: form.workEndTime || null, clientRequestId: form.clientRequestId, assignmentId: task.id, assignmentVersion: form.assignmentVersion, reportDate: row?.reportDate.slice(0, 10) || date,
      managementUnitId: task.managementUnitId, ...(selectedAsset.type === 'VEHICLE' ? { vehicleId: selectedAsset.id } : { implementId: selectedAsset.id }), jobId: task.jobId, operatorName: row?.valuesJson.operatorName || task.snapshotJson.driverName,
      workLocation: task.workLocation, workFenceId: form.workFenceId || null, meterType: form.meterType, outputUnit: form.outputUnit, teamLeaderEmployeeId: Number(lockedLeaderId ?? form.teamLeaderEmployeeId) || null, supplementalAssetKey: form.supplementalAssetKey || null,
      meterChangeId: meterChangeId ? Number(meterChangeId) : null, notes: form.notes, lateEntryReason: form.lateEntryReason, revisionReason: form.revisionReason.trim(), actualHours: form.actualHours === '' ? undefined : Number(form.actualHours),
      ...Object.fromEntries(numbers.map(key => [key, form[key] === '' ? null : Number(form[key])])), expectedVersion: row?.version, submit };
    setBusy(true); setFormError('');
    try { await dailyReportsApi.save(payload, row?.id); setForm(null); setNotice(submit ? DAILY_DIARY_WORKFLOW.staffDirectCompletion ? 'Đã lưu hoàn thành nhật ký.' : 'Đã gửi nhật ký cho Trưởng Cơ giới XN xác nhận.' : 'Đã lưu nháp nhật ký.'); refresh(); if (embedded) returnToReports(submit ? DAILY_DIARY_WORKFLOW.staffDirectCompletion ? 'Đã lưu hoàn thành nhật ký.' : 'Đã gửi nhật ký, chờ xác nhận.' : 'Đã lưu nháp nhật ký.'); }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const approve = async (report: DailyEntry) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await dailyReportsApi.transition(report, 'confirm', ''); setNotice('Đã duyệt nhật ký.'); refresh(); }
    catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const reportTools = (report: DailyEntry) => driver ? null : <>
    <DiaryRowTools row={report} search={params.toString() ? '?' + params : undefined} />
    {report.status === 'SUBMITTED_ON_TIME' && canConfirm &&
      <Button size="sm" variant="outline" disabled={busy || !writable(date)} onClick={() => void approve(report)}>Xác nhận và khóa sổ</Button>}
  </>;
  const loadHistory = async () => {
    if (!row || historyLoading) return;
    setHistoryLoading(true); setFormError('');
    try { setHistory(await dailyReportsApi.history(row.id)); } catch (e) { setFormError(apiErrorMessage(e)); } finally { setHistoryLoading(false); }
  };
  const operator = row?.valuesJson.operatorName || task?.snapshotJson.driverName;
  const title = row?.valuesJson.assignmentTitle || task?.title;
  const meterTotal = form && form.meterStart !== '' && form.meterEnd !== '' ? Math.round((Number(form.meterEnd) - Number(form.meterStart)) * 1e6) / 1e6 : null;
  const savedNorm = row && `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` === form?.assetKey;
  const norm = savedNorm ? row.valuesJson.technicalStandardId ? { fuelBasis: String(row.valuesJson.technicalStandardFuelBasis), fuelRate: Number(row.valuesJson.technicalStandardFuelRate) } : null : selectedAsset?.technicalStandard;
  const fixedFuel = driver && !!form && (selectedAsset?.fuelRates[form.meterType] != null || savedNorm && row?.meterType === form.meterType && row?.valuesJson.fuelRate != null);
  const fuelBasisAmount = norm?.fuelBasis === 'OUTPUT' ? form?.actualOutput === '' ? null : Number(form?.actualOutput) : meterTotal;
  const standardFuel = form && fuelBasisAmount != null && fuelBasisAmount >= 0 && (norm || form.fuelRate !== '') ? Math.round(fuelBasisAmount * Number(norm?.fuelRate ?? form.fuelRate) * 1e6) / 1e6 : null;
  const dayLines: Array<{ task?: DailyAssignment; report?: DailyEntry }> = rows.map(report => ({ report, task: tasks.find(task => task.id === report.assignmentId) }));
  if ((!status || status === 'DRAFT') && page === 1) for (const task of tasks) if (!(task.reportCountForDay ?? rows.filter(row => row.assignmentId === task.id).length)) dayLines.push({ task });
  const reportBody = form && <div className="space-y-4">
        {showForm && <RecordSheet label="Thông tin công việc" fields={[
          ['Ngày làm việc', row?.reportDate.slice(0, 10) || date], ['Hạng mục', title],
          ['Mã MMTB', selectedAsset?.code || row?.valuesJson.equipmentCode || task?.snapshotJson.assetCode],
          ['Tài xế', operator], ['Vị trí', row?.valuesJson.workLocation || task?.workLocation],
          ['Đơn vị', row?.valuesJson.unitName || task?.snapshotJson.unitName],
          ...(task ? [['Lịch thực hiện', `${formatTime(task.startAt)} — ${formatTime(task.endAt)}`] as const] : []),
          ...(lockedLeader ? [['Đội trưởng quản lý', leaderName] as const] : []),
          ...(driver && form.supplementalAssetKey ? [['Thiết bị bổ sung', row?.valuesJson.supplementalAssetName || task?.snapshotJson.supplementalAssetName] as const] : []),
        ]} />}
        {formError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{formError}</p>}{changedAssignment && <p role="alert" className="text-sm text-amber-800">Phân công đã thay đổi. Đóng và chọn lại công việc để kiểm tra.</p>}
        {row?.status === 'REVISION_REQUESTED' && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800"><b>Lý do Trưởng Cơ giới XN trả lại:</b> {row.valuesJson.returnReason}</p>}
        {row && form.assetKey !== String(row.valuesJson.assignmentAssetKey || `${task?.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${task?.vehicleId || task?.implementId}`) && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Xe báo cáo khác xe phân công: {row.valuesJson.assignmentEquipmentCode || task?.snapshotJson.assetCode} · {row.valuesJson.assignmentEquipmentName || task?.snapshotJson.assetName}. Kiểm tra trước khi duyệt.</p>}
        {showForm ? <fieldset disabled={!editable || busy || !inputs} className="min-w-0">
          <RecordSheet editable label="Bảng nhập số liệu" fields={[
          ...(!driver ? [["Xe/MMTB thực hiện trong xí nghiệp", <SelectText aria-label="Xe thực hiện nhật ký" className={input} value={form.assetKey} onChange={selectAsset}><option value="">Chọn xe/MMTB trong xí nghiệp</option>{inputs?.assets.map(asset => <option key={`${asset.type}:${asset.id}`} value={`${asset.type}:${asset.id}`}>{asset.code} · {asset.name}</option>)}</SelectText>] as const] : []),
          ...(!lockedLeader ? [["Tên đội trưởng quản lý", <SelectText aria-label="Đội trưởng nhật ký công việc" className={input} value={form.teamLeaderEmployeeId} onChange={value => setForm({ ...form, teamLeaderEmployeeId: value })}><option value="">{inputs?.teamLeaders?.length ? 'Chọn đội trưởng quản lý' : 'Đơn vị chưa có đội trưởng quản lý'}</option>{form.teamLeaderEmployeeId && !inputs?.teamLeaders?.some(leader => String(leader.id) === form.teamLeaderEmployeeId) && <option value={form.teamLeaderEmployeeId}>{row?.valuesJson.teamLeaderName || 'Đội trưởng đã lưu'}</option>}{inputs?.teamLeaders?.map(leader => <option key={leader.id} value={leader.id}>{leader.fullName} · {leader.empCode}</option>)}</SelectText>] as const] : []),
          ...(!driver ? [["Thiết bị bổ sung (nếu có)", <SelectText aria-label="Thiết bị bổ sung nhật ký" className={input} value={form.supplementalAssetKey} onChange={value => setForm({ ...form, supplementalAssetKey: value })}><option value="">Không có thiết bị bổ sung</option>{form.supplementalAssetKey && !inputs?.supplementalAssets?.some(asset => `${asset.type}:${asset.id}` === form.supplementalAssetKey) && <option value={form.supplementalAssetKey}>{row?.valuesJson.supplementalAssetName} · {row?.valuesJson.supplementalAssetCode}</option>}{inputs?.supplementalAssets?.map(asset => <option key={`${asset.type}:${asset.id}`} value={`${asset.type}:${asset.id}`}>{asset.code} · {asset.name}</option>)}</SelectText>] as const] : []),
          ...(meters.length > 0 ? [["Lần thay đồng hồ", <select aria-label="Lần thay đồng hồ" className={input} value={meterChangeId} onChange={e => setMeterChangeId(e.target.value)}><option value="">Đồng hồ ban đầu</option>{meters.map(item => <option key={item.id} value={item.id}>#{item.id} · Mới {item.newReading} · {formatTime(item.effectiveAt)}</option>)}</select>] as const] : []),
          ["Đơn vị tính khối lượng", <input aria-label="ĐVT nhật ký công việc" className={input} maxLength={50} value={form.outputUnit} readOnly={!!task?.outputUnit} onChange={e => setForm({ ...form, outputUnit: e.target.value })} />],
          ...(inputs?.workFences?.some(fence => fence.vehicleIds.includes(Number(form.assetKey.split(':')[1]))) || form.workFenceId ? [['Ranh giới vị trí làm việc', <WorkFenceSelect choices={inputs?.workFences} assetKey={form.assetKey} value={form.workFenceId} disabled={busy} onChange={value => setForm({ ...form, workFenceId: value })} />] as const] : []),
          ...([["Số giờ thực tế", <input aria-label="Số giờ thực tế" type="number" min="0" max="24" step="any" className={input} value={form.actualHours} onChange={e => setForm({ ...form, actualHours: e.target.value })} />] as const]),
          ...numbers.flatMap(key => {
            const field = [labels[key] + (key === 'fuelRate' ? norm?.fuelBasis === 'OUTPUT' ? ` (l/${form.outputUnit})` : (form.meterType === 'HOURS' ? ' (l/h)' : ' (l/km)') : ''), <input aria-label={labels[key]} className={input} type="number" min="0" step="any" max={key === 'idleHours' ? 24 : undefined} value={key === 'fuelRate' && norm ? String(norm.fuelRate) : form[key]} readOnly={key === 'fuelRate' && (!!norm || fixedFuel)} onChange={e => setForm(key === 'idleHours' ? updateDailyIdle(form, e.target.value) : { ...form, [key]: e.target.value })} />] as const;
            return key === 'meterEnd' ? [field,
              ['Tổng giờ/km hoạt động', <output aria-label="Tổng giờ/km hoạt động">{meterTotal ?? '—'}</output>] as const,
            ] : [field];
          }),
          ["Tiêu hao theo định mức (lít)", <input className={input} aria-label="Tiêu hao theo định mức" readOnly value={standardFuel ?? ''} />],
          ["Ghi chú / Lý do không hoạt động", <textarea aria-label="Ghi chú nhật ký công việc" className={input+' h-auto'} maxLength={2000} rows={3} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />],
          ["Nguyên nhân nhập bù", <textarea aria-label="Nguyên nhân nhập bù nhật ký" className={input} maxLength={2000} value={form.lateEntryReason} onChange={e => setForm({ ...form, lateEntryReason: e.target.value })} />],
          ...(row?.status === 'REVISION_REQUESTED' ? [["Lý do sửa (bắt buộc khi gửi lại)", <textarea aria-label="Lý do sửa nhật ký" className={input+' h-auto'} maxLength={2000} rows={2} value={form.revisionReason} onChange={e => setForm({ ...form, revisionReason: e.target.value })} />] as const] : []),
          ]} />
        </fieldset> : row && (driver ? <DailyReportListTable rows={[row]} detail /> :
          <DiaryProductionSheet values={diaryProductionValues(row)} diaryCode={row.displayCode} unit={String(row.valuesJson.unitName || '')}
            title={row.valuesJson.assignmentTitle} editor={row.valuesJson.lastEditorName} editedAt={row.valuesJson.lastEditedAt} />)}

        {driver && row && <details className="rounded-lg border p-3" onToggle={event => { if (event.currentTarget.open && history === null && !historyLoading) void loadHistory(); }}>
          <summary className="cursor-pointer text-sm font-semibold">Lịch sử nhật ký</summary>
          {historyLoading && <p role="status" className="mt-2 text-sm">Đang tải lịch sử…</p>}
          {history && <div className="mt-2 space-y-2 text-sm">{history.length ? history.map(item => <div key={item.id} className="rounded-lg border p-3"><p><b>{item.actor.fullName}</b> · {formatTime(item.createdAt)}</p><p>{statuses[item.newValue.status]}{item.reason ? ` · ${item.reason}` : ''}</p>{item.oldValue && <p className="text-slate-600">Khối lượng: {item.oldValue.valuesJson.actualOutput ?? '—'} → {item.newValue.valuesJson.actualOutput ?? '—'} {item.newValue.valuesJson.outputUnit}</p>}</div>) : <p>Chưa có lịch sử.</p>}</div>}
        </details>}
      </div>;
  const reportActions = showForm && <div className="flex flex-wrap justify-end gap-2">
    {!embedded && <Button variant="outline" disabled={busy} onClick={close}>Đóng</Button>}
    {editable && <>
      {(!embedded || draftOnly) && row?.status !== 'SUBMITTED_ON_TIME' && <Button variant="outline" disabled={busy || changedAssignment || !task || !inputs} onClick={() => void save(false)}>Lưu nháp</Button>}
      {!draftOnly && <Button disabled={busy || changedAssignment || !task || !inputs} onClick={() => void save(true)}>{DAILY_DIARY_WORKFLOW.staffDirectCompletion ? 'Lưu hoàn thành' : row?.status === 'SUBMITTED_ON_TIME' ? 'Lưu thay đổi' : row?.status === 'REVISION_REQUESTED' ? 'Gửi lại Trưởng Cơ giới XN' : 'Gửi xác nhận'}</Button>}
    </>}
  </div>;
  if (driver && !DAILY_DIARY_WORKFLOW.driverEntry) return <p role="status" className="p-4">Nhật ký hiện do đơn vị nhập. Tài xế xem và nhận công việc tại danh sách công việc được giao.</p>;
  if (onDone) return <Modal isOpen onClose={close} title={row ? 'Sửa nhật ký công việc' : 'Nhập nhật ký công việc'} subtitle={String(title || '')} size="3xl"
    footer={<><Button variant="outline" disabled={busy} onClick={close}>Quay lại danh sách</Button>
      {form && editable && showForm && <Button variant="outline" disabled={busy || changedAssignment || !task || !inputs} onClick={() => void save(false)}>Lưu nháp</Button>}
      {reportActions}</>}>
    {error ? <p role="alert" className="text-rose-700">{error}</p> : form && showForm ? reportBody
      : <p role="status">{loading ? 'Đang tải công việc và nhật ký…' : 'Công việc không còn chờ nhập hoặc tài khoản chưa được cấp quyền nhập.'}</p>}
  </Modal>;
  if (form && row && !showForm) return <section aria-label="Nhật ký công việc" className="min-w-0 space-y-4 pb-4">
    
    <header className="flex items-center gap-3">
      <RecordActions back={close} backLabel="Quay lại danh sách" />
      <h1 className="text-xl font-extrabold">Nhật ký công việc</h1>
    </header>
    <div className="min-w-0 rounded-2xl border bg-white p-3 sm:p-5">{reportBody}</div>
  </section>;
  if (embedded) return <section aria-labelledby="work-diary-editor-title" className="min-w-0 space-y-4 pb-4">
    <div className="flex items-center gap-3">
      <RecordActions back={close} backLabel={params.has('reportId') ? 'Quay lại danh sách báo cáo' : 'Quay lại danh sách công việc'}
        save={form && editable && showForm ? { label: 'Lưu nháp', disabled: busy || changedAssignment || !task || !inputs, onClick: () => void save(false) } : undefined} />
      <div className="min-w-0"><h2 id="work-diary-editor-title" className="text-lg font-semibold">{row ? 'Sửa nhật ký công việc' : 'Nhập nhật ký công việc'}</h2>{title && <p className="mt-0.5 break-words text-sm text-slate-600">{title}</p>}</div>
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {!form && !error && <p role="status" className="rounded-xl border bg-white p-4 text-sm">{loading ? 'Đang tải công việc và nhật ký…' : 'Công việc không có trong ngày hoặc tài khoản chưa được cấp quyền nhập.'}</p>}
    {form && showForm && <>
      <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-5">{reportBody}</div>
      <footer className="sticky bottom-0 z-10 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">{reportActions}</footer>
    </>}
  </section>;
  return <div className={driver ? 'mx-auto min-h-screen max-w-4xl space-y-4 bg-slate-50 p-3 pb-8 sm:p-6' : 'space-y-4 pb-6'}>
    {driver && <Button variant="outline" onClick={() => navigate('/mobile/driver/tinh-trang-xe')}>Báo xe không hoạt động</Button>}
    {driver && <header className="flex items-center justify-between gap-3"><div><p className="font-bold text-emerald-800">Nhật ký tài xế</p><p className="text-sm text-slate-600">{user?.fullName}</p></div><Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await apiClient.post('/auth/logout'); clearSessionAuth(); navigate('/login', { replace: true }); } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); } }}>Đăng xuất</Button></header>}
    <h1 className="sr-only">{driver ? 'Công việc & Nhật ký của tôi' : 'Việc đã giao / Đôn đốc'}</h1>
    <ListToolbar
      search={<label className="text-sm font-semibold">Ngày làm việc<input aria-label="Ngày nhật ký công việc" type="date" className={input} value={date} onChange={e => { if (e.target.value) { setDate(e.target.value); setPage(1); } }} /></label>}
      filters={<>
        <label className="text-sm font-semibold">Trạng thái nhật ký<SelectText aria-label="Lọc nhật ký công việc" className={input} value={status} onChange={value => { setStatus(value); setPage(1); }}><option value="">Tất cả</option>{Object.entries(DAILY_DIARY_WORKFLOW.staffDirectCompletion ? { DRAFT: 'Chờ nhập nhật ký', ACCEPTED: 'Hoàn thành' } : statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</SelectText></label>
      </>}
    />
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
    <section className="space-y-3"><h2 className="font-bold">Công việc đã giao</h2>{loading ? <p role="status">Đang tải công việc…</p> : !error && !tasks.length ? <p className="rounded-xl border bg-white p-4 text-sm text-slate-600">Chưa có công việc được giao trong ngày. Liên hệ Trưởng Cơ giới XN để kiểm tra phân công.</p> : <div className="grid gap-3 sm:grid-cols-2">{tasks.map(task => <article key={task.id} className="min-w-0 space-y-2 rounded-xl border bg-white p-4"><h3 className="break-words font-bold">{task.title}</h3><p className="break-words text-sm">{task.snapshotJson.assetCode} · {task.snapshotJson.assetName}</p><p className="break-words text-sm text-slate-600">{task.workLocation} · {task.snapshotJson.unitName}{!driver && <> · {task.snapshotJson.driverName}</>}</p><p className="text-xs text-slate-500">{formatTime(task.startAt)} — {formatTime(task.endAt)}</p>{canCreate && <Button disabled={!writable(date)} onClick={() => {
      const saved = rows.find(report => report.assignmentId === task.id);
      if (saved) openRow(saved);
      else openTask(task);
    }}>{task.reportCountForDay ? 'Xem nhật ký' : 'Nhập nhật ký'}</Button>}</article>)}</div>}</section>
    {!writable(date) && <p className="text-sm text-amber-800">Chỉ có thể nhập nhật ký từ ngày làm việc trở đi.</p>}
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Nhật ký ngày · {total} bản ghi</h2><div role="tablist" aria-label="Cách xem nhật ký" className="flex gap-2"><Button role="tab" aria-selected={reportView === 'cards'} aria-controls="work-diary-cards" variant={reportView === 'cards' ? 'primary' : 'outline'} onClick={() => setReportView('cards')}>Thẻ</Button><Button role="tab" aria-selected={reportView === 'table'} aria-controls="work-diary-table" variant={reportView === 'table' ? 'primary' : 'outline'} onClick={() => setReportView('table')}>Bảng</Button></div></div>
      {!loading && !error && !rows.length && <p className="rounded-xl border bg-white p-4 text-sm text-slate-600">Chưa có nhật ký theo bộ lọc.</p>}
      <div id="work-diary-cards" role="tabpanel" hidden={reportView !== 'cards'} className="space-y-3">{rows.map(report => <article key={report.id} className="space-y-2 rounded-xl border bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="break-words font-semibold">{report.valuesJson.assignmentTitle}</h3><Badge variant={report.status === 'REVISION_REQUESTED' ? 'red' : report.status === 'ACCEPTED' ? 'green' : 'amber'}>{statuses[report.status]}</Badge></div><p className="text-sm">{report.valuesJson.equipmentCode} · {report.valuesJson.operatorName} · {report.valuesJson.actualOutput ?? '—'} {report.valuesJson.outputUnit}</p>{report.status === 'REVISION_REQUESTED' && <p className="break-words rounded-lg bg-rose-50 p-2 text-sm text-rose-800">Trưởng Cơ giới XN trả lại: {report.valuesJson.returnReason}</p>}<Button variant="outline" onClick={() => openRow(report)}>{driver && report.status === 'REVISION_REQUESTED' ? 'Sửa và gửi lại' : 'Xem nhật ký'}</Button>{reportTools(report)}</article>)}</div>
      <div id="work-diary-table" role="tabpanel" hidden={reportView !== 'table'}>{reportView === 'table' && <div className="min-w-0 overflow-hidden rounded-xl border bg-white"><ResponsiveTable sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); }} primaryColumns={[0, 1, 2, 4, 5, 7, 17, 21, 23, 24]} paginate={false} aria-label="Nhật ký theo công việc dạng bảng">
        <thead><tr><th>ID công việc</th><th>ID nhật ký</th><th>Công việc đã giao</th><th>Đợt công việc</th><th>Đơn vị</th>{DAILY_REPORT_FIELDS.map(field => <th key={field.key}>{field.label}</th>)}<th>Trạng thái</th><th>Tác vụ</th></tr></thead>
        <tbody>{loading ? <tr><td colSpan={25}>Đang tải nhật ký…</td></tr> : dayLines.length ? dayLines.map(({ report, task }, index) => {
          const values = report?.valuesJson || { workDate: date, equipmentName: task?.snapshotJson.assetName, equipmentCode: task?.snapshotJson.assetCode, operatorName: task?.snapshotJson.driverName, workLocation: task?.workLocation, jobCode: task?.snapshotJson.jobCode, jobName: task?.snapshotJson.jobName, outputUnit: task?.outputUnit };
          const open = () => { if (report) openRow(report); else if (task && canCreate && writable(date)) openTask(task); };
          return <tr key={report ? `report-${report.id}` : `task-${task!.id}`} tabIndex={0} onClick={event => { if (!(event.target as HTMLElement).closest('button, a')) open(); }} onKeyDown={event => { if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) { event.preventDefault(); open(); } }}>
            <td>{report?.workCode || task?.displayCode || '—'}</td>
            <td>{report ? report.displayCode || (sortDirection === 'desc' ? total - (page - 1) * 30 - index : (page - 1) * 30 + index + 1) : '—'}</td><td>{report?.valuesJson.assignmentTitle || task?.title}</td><td>{task?.batch?.title || report?.valuesJson.workBatchTitle || 'Chưa gắn đợt'}</td><td>{report?.valuesJson.unitName || report?.snapshotJson?.unitName || task?.snapshotJson.unitName || '—'}</td>
            {DAILY_REPORT_FIELDS.map(field => <td key={field.key} className="whitespace-pre-wrap break-words">{field.key === 'workDate' ? String(values.workDate || report?.reportDate.slice(0, 10) || date).split('-').reverse().join('/') : values[field.key] ?? '—'}</td>)}
            <td><Badge variant={!report ? 'gray' : report.status === 'REVISION_REQUESTED' ? 'red' : report.status === 'ACCEPTED' ? 'green' : 'amber'}>{report ? statuses[report.status] : 'Chờ nhập nhật ký'}</Badge>{report?.status === 'DRAFT' && <p className="text-xs text-slate-600">Đã lưu nháp</p>}{report?.status === 'REVISION_REQUESTED' && report.valuesJson.returnAssetKey && <p className="text-xs text-rose-700">Sai xe/MMTB</p>}</td>
            <td><TableActionCell><Button variant="outline" disabled={!report && (!canCreate || !writable(date))} onClick={open}>{!report ? 'Nhập nhật ký' : driver && report.status === 'REVISION_REQUESTED' ? 'Sửa và gửi lại' : 'Xem nhật ký'}</Button>{report && reportTools(report)}</TableActionCell></td>
          </tr>;
        }) : <tr><td colSpan={25}>Chưa có công việc hoặc nhật ký theo bộ lọc.</td></tr>}</tbody>
      </ResponsiveTable></div>}</div>
      {total > 30 && <div className="flex items-center justify-between gap-2 text-sm"><Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</Button><span>Trang {page}/{Math.ceil(total / 30)}</span><Button variant="outline" disabled={page * 30 >= total} onClick={() => setPage(page + 1)}>Trang sau</Button></div>}
    </section>

    <Modal isOpen={!!form && showForm} onClose={close} title={row ? 'Sửa nhật ký công việc' : 'Nhập nhật ký công việc'} size="xl" footer={reportActions}>{reportBody}</Modal>
  </div>;
}
