import { WorkStatusBadge } from '../../components/operations/WorkStatusBadge';
import { WorkDateFields } from '../../components/filters/WorkDateFields';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { OpenRecordAction, openRecordLink } from '../../components/operations/OpenRecordAction';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { type WorkDateRange, workDateRange, workMonthRange } from '../../utils/workDateRange';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiErrorMessage } from '../../api/apiError';
import { dailyReportsApi } from '../../api/dailyReportsApi';
import { fleetWorkApi, type FleetWorkEntry } from '../../api/fleetWorkApi';
import { Button } from '../../components/common/Button';
import { DataTable, type Column } from '../../components/data-display/DataTable';
import { OperationSheet, RecordSheet } from './OperationSheet';
import { assignmentFields } from './operationRecordFields';
import { DiaryProductionSheet, diaryProductionValues } from './DiaryProductionSheet';
import { canCorrectDiary, canReopenDiary, diaryRecordPath } from './DiaryRowTools';
import { RecordActions } from '../../components/operations/RecordActions';
import { WorkDayAssignmentSheet } from '../../components/operations/WorkDayAssignmentSheet';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { ActivityLog } from './ActivityLog';
import { WORK_DIARY_STATUSES as statuses, reportToday } from '../../utils/dailyReportForm';
import { fleetLocalDay, oldestFleetDay, workBackdateDays } from '../../../../backend/src/common/utils/fleet-record-code';

const workPath = '/giao-cong-viec';
const reportsPath = '/nhap-bao-cao-ngay';
const input = 'block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 p-2 text-base sm:text-sm';
const link = 'font-semibold text-emerald-800 underline';
const dayLabel = (date: string) => date.slice(0, 10).split('-').reverse().join('/');
const timeLabel = (date?: string | number | null) => date ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short' }).format(new Date(date)) : '—';
const person = (name?: string | number | null) => name || '—';

function useRecord<T>(id: number, load: (id: number, signal?: AbortSignal) => Promise<T>, revision = 0) {
  const [record, setRecord] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setRecord(null); setError('');
    if (!Number.isSafeInteger(id) || id < 1) { setError('Không tìm thấy hồ sơ.'); return; }
    load(id, controller.signal).then(value => { if (!controller.signal.aborted) setRecord(value); })
      .catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [id, load, revision]);
  return { record, error };
}

const workColumns: Column<FleetWorkEntry>[] = [
  { key: 'workCode', title: 'ID công việc', render: row => row.displayCode || '—' },
  { key: 'day', title: 'Ngày làm việc', render: row => dayLabel(fleetLocalDay(row.startAt)) },
  { key: 'title', title: 'Công việc', render: row => <b>{row.title}</b> },
  { key: 'asset', title: 'Xe/MMTB', render: row => <>{row.snapshotJson.assetCode}<br />{row.snapshotJson.assetName}
    {row.snapshotJson.supplementalAssetCode && row.snapshotJson.supplementalAssetCode !== row.snapshotJson.assetCode && <p className="text-xs text-slate-600">Kèm {row.snapshotJson.supplementalAssetCode} · {row.snapshotJson.supplementalAssetName}</p>}</> },
  { key: 'driver', title: 'Tài xế', render: row => row.snapshotJson.driverName },
  { key: 'leader', title: 'Đội trưởng quản lý', render: row => person(row.snapshotJson.teamLeaderName) },
  { key: 'unit', title: 'Đơn vị', render: row => row.snapshotJson.unitName },
  { key: 'period', title: 'Giờ bắt đầu / kết thúc', render: row => timeLabel(row.startAt) + ' – ' + timeLabel(row.endAt) },
  { key: 'status', title: 'Trạng thái', render: row => <WorkStatusBadge status={row.displayStatus} /> },
  { key: 'user', title: 'User', render: row => <AuditUserPopover createdUser={row.createdBy.fullName} updatedUser={row.updatedBy.fullName} createdDate={row.createdAt} updatedDate={row.updatedAt} /> },

];
export function PlanAssignmentsPage() {
  const id = Number(useParams().planId);
  const navigate = useNavigate();
  const { state } = useLocation();
  const pendingBack = typeof state?.pendingWorkBack === 'string' && state.pendingWorkBack.startsWith(workPath + '?') ? state.pendingWorkBack : '';
  const [query, setQuery] = useSearchParams();
  const [revision, refresh] = useState(0);
  const range = workDateRange(query, workMonthRange(reportToday().slice(0, 7)));
  const invalidRange = range.fromDate > range.toDate;
  const search = query.get('search') || '';
  const changeRange = (key: keyof WorkDateRange, value: string) => {
    const next = new URLSearchParams(query);
    next.set('fromDate', key === 'fromDate' ? value : range.fromDate);
    next.set('toDate', key === 'toDate' ? value : range.toDate);
    setQuery(next, { replace: true });
  };
  const closeAssignment = (rows: FleetWorkEntry[] = []) => {
    if (!rows.length && pendingBack) { navigate(pendingBack); return; }
    const next = new URLSearchParams(query);
    next.delete('mode'); next.delete('batchId');
    if (rows.length) {
      const days = rows.map(row => fleetLocalDay(row.startAt)).sort();
      const firstDay = days[0], lastDay = days[days.length - 1];
      if (invalidRange || firstDay < range.fromDate) next.set('fromDate', firstDay);
      if (invalidRange || lastDay > range.toDate) next.set('toDate', lastDay);
      refresh(value => value + 1);
    }
    setQuery(next, { replace: true });
  };
  const { record, error } = useRecord(id, fleetWorkApi.forPlan, revision);
  if (!record) return <p role={error ? 'alert' : 'status'}>{error || 'Đang tải bảng giao việc…'}</p>;
  const { plan, items } = record;
  const canAssign = canUseScreen('workAssignments', 'create') && plan.extractionStatus === 'READY';
  const batchId = Number(query.get('batchId')) || undefined;
  if (canAssign && (query.get('mode') === 'assign' || batchId)) return <WorkDayAssignmentSheet
    date={reportToday()} unit={String(plan.managementUnitId)} units={[{ id: plan.managementUnitId, ...plan.managementUnit }]}
    planId={id} batchId={batchId} onClose={() => closeAssignment()}
    onSaved={closeAssignment} />;
  return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <RecordActions back={workPath} backLabel="Về danh sách giao việc" />
        <div className="min-w-0">
          <h1 className="break-words text-xl font-bold">{plan.title}</h1>
          <p className="text-sm text-slate-600">{plan.managementUnit.name}</p>
        </div>
      </div>
      {canAssign && <Button className="ml-auto" onClick={() => setQuery({ ...Object.fromEntries(query), mode: 'assign' })}>Giao công việc</Button>}
    </header>
    <ListToolbar search={<WorkDateFields range={range} invalid={invalidRange} onChange={changeRange} />}
      filters={<label className="text-sm font-semibold">Nội dung giao<input className={input} value={search}
        onChange={event => { const next = new URLSearchParams(query); if (event.target.value) next.set('search', event.target.value); else next.delete('search'); setQuery(next, { replace: true }); }} /></label>} />
    {invalidRange && <p role="alert" className="text-sm text-rose-700">Đến ngày phải từ ngày bắt đầu.</p>}
    <DataTable title="Đã phân công" columns={[
      { key: 'planCode', title: 'ID kế hoạch', render: () => plan.displayCode },
      ...workColumns,
      { key: 'actions', title: 'Tác vụ', render: row =>
        openRecordLink({ kind: 'work', to: workPath + '/' + row.id, state: { workListBack: workPath + '/tu-ke-hoach/' + id + '?' + query } }) },
    ]} primaryColumns={['planCode', 'workCode', 'day', 'title', 'asset', 'driver', 'leader', 'unit', 'status', 'user', 'actions']}
      data={invalidRange ? [] : items.filter(row => {
        const day = fleetLocalDay(row.startAt);
        return day >= range.fromDate && day <= range.toDate && (!search.trim() || row.title.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
      })} showExport={false} showSearch={false} useGlobalFilters={false} />
  </section>;
}

export function WorkRecordPage() {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  const { state } = useLocation();
  const showHistory = params.get('mode') === 'history';
  const { record, error } = useRecord(id, fleetWorkApi.detail);
  const { record: history, error: historyError } = useRecord(showHistory ? id : 0, fleetWorkApi.history);
  if (!record) return <p role={error ? 'alert' : 'status'}>{error || 'Đang tải công việc…'}</p>;
  const plan = record.planningRecord;
  const detailPath = workPath + '/' + id;
  const planPath = plan ? workPath + '/tu-ke-hoach/' + plan.id : undefined;
  const back = typeof state?.workListBack === 'string' && (state.workListBack.startsWith(workPath + '?')
    || planPath && state.workListBack.startsWith(planPath + '?')) ? state.workListBack : planPath || workPath;
  const canEdit = canUseScreen('workAssignments', 'edit') && fleetLocalDay(record.startAt) >= oldestFleetDay(undefined, workBackdateDays);
  const canReport = canUseScreen('dailyReports', 'create');
  return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <RecordActions back={showHistory ? detailPath : back} backLabel={showHistory ? 'Về chi tiết công việc' : 'Về bảng giao việc'} />
        <h1 className="min-w-0 break-words text-xl font-bold">{showHistory ? 'Nhật ký hoạt động' : record.title}</h1>
      </div>
      {!showHistory && <div className="flex flex-wrap items-center gap-3">
        <Link className={link} to={detailPath + '?mode=history'} state={{ workListBack: back }}>Nhật ký hoạt động</Link>
        {canEdit && <Link className={link} to={detailPath + '/chinh-sua?from=detail&date=' + fleetLocalDay(record.startAt)}>Điều chỉnh phân công</Link>}
      </div>}
    </header>
    {showHistory ? <ActivityLog error={historyError} entries={history?.map(item => {
      const previous = item.oldValue && assignmentFields(item.oldValue);
      return { ...item, title: workEventLabels[item.action] || 'Cập nhật công việc',
        changes: previous ? assignmentFields(item.newValue).flatMap(([label, after], index) => {
          const before = previous[index]?.[1];
          return before === after ? [] : [{ label, before, after }];
        }) : [],
      };
    })} /> : <>
    <RecordSheet label="Thông tin phân công" fields={[
      ['ID công việc', record.displayCode], ...assignmentFields(record), ['Trạng thái', <WorkStatusBadge status={record.displayStatus} />],
    ]} />
    {canUseScreen('dailyReports') && (record.diaries.length ?
      <OperationSheet label="Báo cáo đã nhập" columns={['ID nhật ký', 'Ngày làm việc', 'Trạng thái', 'Tác vụ']}>
        {record.diaries.map(row => <tr key={row.id}>
          <td className="operation-sheet-value">{row.displayCode}</td>
          <td className="operation-sheet-value">{dayLabel(row.reportDate)}</td>
          <td className="operation-sheet-value">{statuses[row.status]}</td>
          <td className="operation-sheet-value"><OpenRecordAction kind="diary" to={diaryRecordPath(row.id)} /></td>
        </tr>)}
      </OperationSheet> :
      canReport && <Link className={link} to={reportsPath + '?view=assignments&assignmentId=' + id + '&date=' + fleetLocalDay(record.startAt)}>Nhập theo việc</Link>)}
    {canReport && record.diaries.length > 0 && <Link className={link}
      to={reportsPath + '/theo-cong-viec?assignmentId=' + id + '&date=' + fleetLocalDay(record.startAt)}>Nhập hộ theo việc</Link>}
    </>}
  </section>;
}

const workEventLabels: Record<string, string> = {
  FLEET_WORK_CREATE: 'Tạo công việc', FLEET_WORK_UPDATE: 'Điều chỉnh phân công', FLEET_WORK_RESCHEDULE: 'Điều chỉnh lịch',
};
const diaryFormId = 'diary-action-form';
const entries = [
  ['actualOutput', 'Khối lượng thực tế'], ['receivedFuel', 'Nhiên liệu thực nhận (lít)'],
  ['meterStart', 'Đồng hồ đầu'], ['meterEnd', 'Đồng hồ cuối'], ['actualHours', 'Giờ làm thực tế'], ['idleHours', 'Giờ ngừng'],
] as const;

export function DiaryRecordPage() {
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const mode = params.get('mode');
  const { state } = useLocation();
  const listSearch = typeof state?.dailyListSearch === 'string' ? state.dailyListSearch : undefined;
  const [revision, refresh] = useState(0);
  const { record: row, error } = useRecord(id, dailyReportsApi.get, revision);
  const group = usePermissions(state => state.access?.groupCode);
  const role = useAppStore(state => state.currentUser?.role);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  if (mode === 'history') {
    const next = new URLSearchParams(params);
    next.delete('mode');
    return <Navigate to={{ search: next.toString() }} replace state={state} />;
  }
  if (!row) return <p role={error ? 'alert' : 'status'}>{error || 'Đang tải nhật ký…'}</p>;
  const editing = mode === 'edit' && canCorrectDiary(row, role, group);
  const reopening = mode === 'reopen' && canReopenDiary(row, role, group);
  const backSearch = listSearch ?? `?month=${row.reportDate.slice(0, 7)}`;
  const back = reportsPath + (backSearch.startsWith('?') ? backSearch : '');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !editing && !reopening) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true); setFormError('');
    try {
      if (editing) {
        const values: Record<string, unknown> = { notes: String(fields.get('notes') || '') };
        for (const [key] of entries) {
          const value = fields.get(key);
          if (value != null && value !== '') values[key] = Number(value);
        }
        await dailyReportsApi.correct(row, values);
        setNotice('Đã lưu chỉnh sửa.');
      } else {
        await dailyReportsApi.transition(row, 'reopen', String(fields.get('reason') || ''));
        setNotice('Đã mở sổ. Nhật ký cần duyệt lại.');
      }
      setParams({}, { replace: true, state });
      refresh(value => value + 1);
    } catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };

  const editFields = editing ? Object.fromEntries([
    ...entries.filter(([key]) => key !== 'actualHours' || row.meterType === 'KM').map(([key, label]) =>
      [key, <input aria-label={label} name={key} required type="number" min="0" max={key === 'actualHours' || key === 'idleHours' ? 24 : undefined}
        step="any" defaultValue={row.valuesJson[key] ?? ''} />]),
    ['notes', <textarea aria-label="Ghi chú" name="notes" maxLength={2000} defaultValue={String(row.valuesJson.notes || '')} />],
  ]) : undefined;
  const sheet = <DiaryProductionSheet values={diaryProductionValues(row)} diaryCode={row.displayCode}
    unit={String(row.valuesJson.unitName || '')} title={row.valuesJson.assignmentTitle}
    editor={row.valuesJson.lastEditorName} editedAt={row.valuesJson.lastEditedAt} editFields={editFields} />;
  return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex flex-wrap items-center gap-3">
      <RecordActions back={back} backLabel="Về báo cáo ngày"
        save={editing || reopening ? { label: editing ? 'Lưu chỉnh sửa' : 'Mở sổ', form: diaryFormId, disabled: busy } : undefined} />
      <h1 className="text-xl font-bold">Nhật ký công việc</h1>
    </header>
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3">{notice}</p>}
    {formError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{formError}</p>}
    {editing || reopening ? <form id={diaryFormId} onSubmit={event => void submit(event)} className="min-w-0 space-y-3">
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {sheet}
        {reopening && <label className="block">Lý do mở sổ<textarea name="reason" className={input} required maxLength={2000} /></label>}
      </fieldset>
    </form> : sheet}
  </section>;
}

