import { ListToolbar } from '../../components/filters/ListToolbar';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { dailyReportsApi } from '../../api/dailyReportsApi';
import { reportToday } from '../../utils/dailyReportForm';
import { fleetWorkApi, FleetWorkContext, FleetWorkEntry, FleetWorkHistory, FleetWorkSave, WorkContinuation, WorkResourceData } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, useHeaderUnitFilterOnly } from '../../store/usePermissions';
import { WorkDayAssignmentDialog } from '../../components/operations/WorkDayAssignmentDialog';
import { WorkAssetPicker } from '../../components/operations/WorkAssetPicker';
import { WorkResourceBoard } from '../../components/operations/WorkResourceBoard';
import { WorkRescheduleDialog } from '../../components/operations/WorkRescheduleDialog';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { Badge } from '../../components/common/Badge';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { TableRowActions } from '../../components/common/TableRowActions';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { DataTable, Column } from '../../components/data-display/DataTable';

const emptyContext: FleetWorkContext = { units: [], jobs: [], assets: [], drivers: [] };
const input = 'mt-1 h-11 min-w-0 w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-emerald-600 sm:text-sm';
const localTime = (value: string | Date) => { const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const today = () => localTime(new Date()).slice(0, 10);
const displayTime = (value: string) => new Date(value).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
const displayQuantity = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 6 });
interface WorkForm { clientRequestId: string; managementUnitId: string; assetKey: string; otherKey: string; driverEmployeeId: string; teamLeaderEmployeeId: string; jobId: string; title: string; workLocation: string; startAt: string; endAt: string; plannedQuantity: string; outputUnit: string; notes: string }
const fromRow = (row: FleetWorkEntry): WorkForm => {
  const main = `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`;
  return { ...row, managementUnitId: String(row.managementUnitId), assetKey: main === row.snapshotJson.supplementalAssetKey ? '' : main, otherKey: row.snapshotJson.supplementalAssetKey || '', driverEmployeeId: String(row.driverEmployeeId), teamLeaderEmployeeId: String(row.snapshotJson.teamLeaderEmployeeId ?? ''), startAt: localTime(row.startAt), endAt: localTime(row.endAt), plannedQuantity: row.plannedQuantity == null ? '' : String(row.plannedQuantity), outputUnit: row.outputUnit || '', notes: row.notes || '' };
};

export function FleetWorkAssignmentPage() {
  const [dayOpen, setDayOpen] = useState(false), [scheduleRow, setScheduleRow] = useState<FleetWorkEntry | null>(null);
  const navigate = useNavigate();
  const user = useAppStore(state => state.currentUser);
  const writer = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '');
  const canCreate = writer && canUseScreen('workAssignments', 'create'), canEdit = writer && canUseScreen('workAssignments', 'edit');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const headerUnitOnly = useHeaderUnitFilterOnly();
  const [date, setDate] = useState(today), [unitFilter, setUnit] = useState(''), [page, setPage] = useState(1), [limit, setLimit] = useState(30);
  const unit = headerUnitOnly ? '' : unitFilter;
  const headerUnit = useAppStore(state => state.selectedManagementUnit);
  const [context, setContext] = useState(emptyContext), [editor, setEditor] = useState(emptyContext);
  const [rows, setRows] = useState<FleetWorkEntry[]>([]), [total, setTotal] = useState(0), [loading, setLoading] = useState(true);
  const [resources, setResources] = useState<WorkResourceData>({ assets: [], drivers: [], assignments: [] });
  const [continuations, setContinuations] = useState<WorkContinuation[]>([]), [continuing, setContinuing] = useState<WorkContinuation | null>(null);
  const [revision, setRevision] = useState(0), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [form, setForm] = useState<WorkForm | null>(null), [editing, setEditing] = useState<FleetWorkEntry | null>(null), [readOnly, setReadOnly] = useState(false);
  const [busy, setBusy] = useState(false), [formError, setFormError] = useState(''), [contextLoading, setContextLoading] = useState(false);
  const [history, setHistory] = useState<FleetWorkHistory[]>([]), [historyError, setHistoryError] = useState('');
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
  const editorAssets = editor.assets.filter(compatible);
  const selectedAsset = editorAssets.some(row => `${row.type}:${row.id}` === form?.assetKey) ? form!.assetKey : '';
  const editorOthers = (editor.otherAssets || []).filter(asset => selectedAsset || compatible(asset));
  const selectedOther = editorOthers.some(row => `${row.type}:${row.id}` === form?.otherKey) ? form!.otherKey : '';
  const resourcesReady = !contextLoading && !!form && !!(selectedAsset || selectedOther)
    && editor.drivers.some(row => String(row.id) === form.driverEmployeeId);
  const selectedUnit = headerUnitOnly && context.units.some(row => String(row.id) === headerUnit) ? headerUnit : '';
  const formUnit = unit || selectedUnit;
  const refresh = useCallback((event?: Event) => { if ((event as CustomEvent)?.detail?.scopeChanged) { setPage(1); setUnit(''); } setRevision(value => value + 1); }, []);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    if (!date) return;
    const controller = new AbortController(); setLoading(true); setError('');
    const startAt = new Date(`${date}T00:00:00`), endAt = new Date(startAt); endAt.setDate(endAt.getDate() + 1);
    const query = { startAt: startAt.toISOString(), endAt: endAt.toISOString(), managementUnitId: Number(unit) || undefined, sortDirection, page, limit };
    Promise.all([fleetWorkApi.context(query, controller.signal), fleetWorkApi.list(query, controller.signal), fleetWorkApi.resources(query, controller.signal), fleetWorkApi.continuations(query, controller.signal)]).then(([refs, data, board, pending]) => { if (controller.signal.aborted) return; setContext(refs); setRows(data.items); setTotal(data.total); setResources(board); setContinuations(pending); })
      .catch(e => { if (!controller.signal.aborted) { setError(apiErrorMessage(e)); setRows([]); setTotal(0); setResources({ assets: [], drivers: [], assignments: [] }); setContinuations([]); } }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [date, unit, page, limit, revision, sortDirection]);
  useEffect(() => {
    if (!form || readOnly || !workReady || !scheduleReady) { setEditor(emptyContext); setContextLoading(false); return; }
    const controller = new AbortController(); setContextLoading(true); setEditor(emptyContext);
    const startAt = new Date(form.startAt), endAt = new Date(form.endAt);
    fleetWorkApi.context({ startAt: startAt.toISOString(), endAt: endAt.toISOString(), managementUnitId: Number(form.managementUnitId), availableOnly: '1', excludeAssignmentId: editing?.id }, controller.signal)
      .then(refs => { if (!controller.signal.aborted) setEditor(refs); })
      .catch(e => { if (!controller.signal.aborted) setFormError(apiErrorMessage(e)); }).finally(() => { if (!controller.signal.aborted) setContextLoading(false); });
    return () => controller.abort();
  }, [form?.managementUnitId, form?.startAt, form?.endAt, workReady, scheduleReady, readOnly, editing?.id]);
  useEffect(() => {
    setHistory([]); setHistoryError('');
    if (!editing || !readOnly) return;
    const controller = new AbortController();
    fleetWorkApi.history(editing.id, controller.signal).then(setHistory).catch(e => { if (!controller.signal.aborted) setHistoryError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [editing?.id, readOnly]);
  const open = (row?: FleetWorkEntry, view = false) => {
    setContinuing(null);
    setEditing(row || null); setReadOnly(view); setFormError('');
    setForm(row ? fromRow(row) : { clientRequestId: crypto.randomUUID(), managementUnitId: formUnit || (context.units.length === 1 ? String(context.units[0].id) : ''), assetKey: '', otherKey: '', driverEmployeeId: '', teamLeaderEmployeeId: '', jobId: '', title: '', workLocation: '', startAt: `${date}T07:00`, endAt: `${date}T17:00`, plannedQuantity: '', outputUnit: '', notes: '' });
  };
  const continueWork = (row: WorkContinuation) => {
    setEditing(null); setContinuing(row); setReadOnly(false); setFormError('');
    setForm({ ...fromRow(row), clientRequestId: crypto.randomUUID(), startAt: `${date}T07:00`, endAt: `${date}T17:00`, plannedQuantity: row.remainingQuantity == null ? '' : String(row.remainingQuantity) });
  };
  const save = async () => {
    if (!form) return;
    const startAt = new Date(form.startAt), endAt = new Date(form.endAt);
    if (!form.managementUnitId || !(form.assetKey || form.otherKey) || !form.driverEmployeeId || !form.jobId || !form.title.trim() || !form.workLocation.trim()) { setFormError('Chọn đủ đơn vị, Xe hoặc Khác xe, tài xế, công việc và nhập nội dung, vị trí.'); return; }
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || startAt >= endAt) { setFormError('Thời gian kết thúc phải sau thời gian bắt đầu.'); return; }
    if (localTime(startAt).slice(0, 10) !== localTime(new Date(+endAt - 1)).slice(0, 10)) { setFormError('Chỉ giao lịch trong một ngày. Ngày sau, chọn Tiếp tục để xác nhận lại xe và tài xế.'); return; }
    if (form.plannedQuantity !== '' && (!Number.isFinite(Number(form.plannedQuantity)) || Number(form.plannedQuantity) < 0 || !form.outputUnit.trim())) { setFormError('Khối lượng kế hoạch phải không âm và có đơn vị tính.'); return; }
    const [kind, assetId] = (selectedAsset || selectedOther).split(':');
    const payload: FleetWorkSave = { batchId: (editing || continuing)?.batchId ?? null, ...(continuing ? { continuationOfId: continuing.id, continuationVersion: continuing.version } : {}), clientRequestId: form.clientRequestId, managementUnitId: Number(form.managementUnitId), driverEmployeeId: Number(form.driverEmployeeId), vehicleId: kind === 'VEHICLE' ? Number(assetId) : null, implementId: kind === 'IMPLEMENT' ? Number(assetId) : null, jobId: form.jobId, title: form.title.trim(), workLocation: form.workLocation.trim(), startAt: startAt.toISOString(), endAt: endAt.toISOString(), plannedQuantity: form.plannedQuantity === '' ? null : Number(form.plannedQuantity), outputUnit: form.outputUnit.trim() || null, notes: form.notes, ...(editing ? { expectedVersion: editing.version } : {}) };
    setBusy(true); setFormError('');
    try { await fleetWorkApi.save({ ...payload, supplementalAssetKey: selectedOther || null, ...(selectedLeader ? { teamLeaderEmployeeId: Number(selectedLeader) } : {}) }, editing?.id); setDate(form.startAt.slice(0, 10)); setPage(1); setForm(null); setNotice(editing ? 'Đã lưu điều chỉnh phân công.' : continuing ? 'Đã giao tiếp công việc cho ngày mới; giữ nguyên nhật ký cũ.' : 'Đã lưu phân công công việc.'); refresh(); }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const canRemind = canUseScreen('workReminders', 'create');
  const remind = async (row: FleetWorkEntry) => {
    if (busy) return; setBusy(true); setError('');
    try { const result = await dailyReportsApi.remind(row.id, date, crypto.randomUUID()); setNotice(`Đã gửi thông báo đôn đốc đến ${result.driverName}.`); refresh(); }
    catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const columns: Column<FleetWorkEntry>[] = [
    { key: 'title', title: 'Công việc', render: row => <><span className="font-semibold">{row.title}</span><p className="mt-1 text-xs text-slate-600">{row.workLocation}</p><p className="text-xs text-slate-500">{row.snapshotJson.unitName}</p></> },
    { key: 'period', title: 'Lịch thực hiện', render: row => <>{displayTime(row.startAt)}<br />{displayTime(row.endAt)}</> },
    { key: 'asset', title: 'Xe / Khác xe', render: row => <>{row.snapshotJson.assetCode}<br />{row.snapshotJson.assetName}{row.snapshotJson.supplementalAssetKey && row.snapshotJson.supplementalAssetKey !== `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` && <p className="mt-1 text-xs text-slate-500">Khác xe: {row.snapshotJson.supplementalAssetCode} · {row.snapshotJson.supplementalAssetName}</p>}</> },
    { key: 'driver', title: 'Tài xế', render: row => <><b>{row.snapshotJson.driverName}</b>{row.snapshotJson.driverCode && <p className="text-xs text-slate-500">{row.snapshotJson.driverCode}</p>}</> },
    { key: 'leader', title: 'Đội trưởng quản lý', render: row => row.snapshotJson.teamLeaderName || '—' },
    { key: 'unit', title: 'Đơn vị', render: row => row.snapshotJson.unitName },
    { key: 'location', title: 'Vị trí', render: row => row.workLocation },
    { key: 'batch', title: 'Đợt', render: row => row.batch?.title || 'Chưa gắn đợt' },
    { key: 'quantity', title: 'Khối lượng giao', render: row => row.plannedQuantity == null ? 'Chưa xác định' : `${displayQuantity(row.plannedQuantity)} ${row.outputUnit || ''}` },
    { key: 'notes', title: 'Ghi chú', render: row => row.notes || '—' },
    { key: 'status', title: 'Trạng thái', render: row => <><Badge variant={row.scheduleActive === false ? 'gray' : 'blue'}>{row.scheduleActive === false ? 'Lịch sử' : 'Đã phân công'}</Badge>{row.scheduleActive !== false && row.hasSubmittedReport != null && <p className="mt-1 text-xs text-slate-500">{row.hasSubmittedReport ? 'Đã gửi nhật ký ngày' : 'Chưa gửi nhật ký ngày'}</p>}</> },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdUser={row.createdBy.fullName} createdDate={row.createdAt} updatedUser={row.updatedBy.fullName} updatedDate={row.updatedAt} /> },
    { key: 'actions', title: 'Tác vụ', render: row => <div className="flex flex-wrap gap-2"><TableRowActions onView={() => open(row, true)} onEdit={canEdit ? () => open(row) : undefined} editTitle="Điều chỉnh phân công" />{canRemind && row.scheduleActive !== false && row.hasSubmittedReport === false && date <= reportToday() && <Button size="sm" variant="outline" disabled={busy} onClick={() => void remind(row)}>Đôn đốc tài xế</Button>}{canEdit && row.scheduleActive !== false && <Button variant="outline" size="sm" onClick={() => setScheduleRow(row)}>Điều chỉnh lịch</Button>}</div> },
  ];
  const close = () => { if (!busy) setForm(null); };
  return <div className="space-y-4 pb-6">
    
    
    <h1 className="sr-only">Giao công việc</h1>
    <ListToolbar
      search={<label className="text-sm font-semibold">Ngày xem lịch<input aria-label="Ngày xem lịch" type="date" className={input} value={date} onChange={e => { if (e.target.value) { setDate(e.target.value); setPage(1); } }} /></label>}
      filters={!headerUnitOnly && <label className="min-w-0 text-sm font-semibold">Đơn vị thực hiện<SearchableSelect ariaLabel="Đơn vị xem lịch" appearance="form" className={input} value={unit} emptyValue="" placeholder="Tất cả đơn vị trong phạm vi" onChange={value => { setUnit(value); setPage(1); }} options={context.units.map(row => ({ value: String(row.id), label: row.name, subLabel: row.code }))} /></label>}
      actions={<>
        {canCreate && <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => open()}>Tạo công việc</Button><Button onClick={() => setDayOpen(true)}>Thêm công việc trong ngày</Button></div>}
      </>}
    />
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

    <WorkResourceBoard data={resources} loading={loading} dailyCount={total} onChoose={canCreate && (unit || context.units.length === 1) ? (assetKey, driverEmployeeId) => { open(); setForm(current => current ? { ...current, assetKey, driverEmployeeId } : current); } : undefined}>
      {!loading && !error && total === 0 && <p className="px-1 pb-2 text-sm text-slate-600">Chưa có phân công cho ngày và đơn vị đang chọn.</p>}
      <DataTable columns={columns} primaryColumns={['title', 'period', 'asset', 'driver', 'leader', 'batch', 'quantity', 'status', 'user', 'actions']} data={rows} isLoading={loading} showExport={false} showSearch={false} useGlobalFilters={false} serverSide sortDirection={sortDirection} onSortDirectionChange={setSortDirection} controlledPage={page} totalItems={total} pageSize={limit} onPageChange={setPage} onPageSizeChange={value => { setLimit(value); setPage(1); }} />
    </WorkResourceBoard>
    {!loading && !error && continuations.length > 0 && <details className="space-y-3 rounded-2xl border bg-white p-4">
      <summary className="cursor-pointer font-semibold text-emerald-800">Công việc trước cần xác nhận tiếp tục ({continuations.length})</summary>
      <p className="text-sm text-slate-600">Chọn Tiếp tục để kiểm tra xe, tài xế và giao cho ngày đã chọn.</p>
      <DataTable columns={[
        { key: 'title', title: 'Công việc', render: (row: WorkContinuation) => <><b>{row.title}</b><p>{row.workLocation}</p><p className="text-xs text-slate-500">Lần giao trước: {displayTime(row.startAt)}</p></> },
        { key: 'unit', title: 'Đơn vị', render: row => row.snapshotJson.unitName || '—' },
        { key: 'asset', title: 'Xe và tài xế lần trước', render: (row: WorkContinuation) => <><b>{row.snapshotJson.assetCode}</b><p>{row.snapshotJson.assetName}</p><p>{row.snapshotJson.driverCode} · {row.snapshotJson.driverName}</p></> },
        { key: 'progress', title: 'Lũy kế đã xác nhận', render: (row: WorkContinuation) => <>{displayQuantity(row.acceptedQuantity)} {row.outputUnit || ''}<p>Còn: {row.remainingQuantity == null ? 'Chưa xác định' : `${displayQuantity(row.remainingQuantity)} ${row.outputUnit || ''}`}</p>{row.batch && <p>Đợt: {row.batch.title}</p>}</> },
        { key: 'actions', title: 'Tác vụ', render: (row: WorkContinuation) => canCreate ? <Button size="sm" onClick={() => continueWork(row)}>Tiếp tục</Button> : 'Chỉ xem' },
      ]} data={continuations} primaryColumns={['title', 'asset', 'progress', 'actions']} showExport={false} useGlobalFilters={false} pageSize={15} />
    </details>}
    {dayOpen && <WorkDayAssignmentDialog date={date} unit={formUnit} units={context.units} onClose={() => setDayOpen(false)} onSaved={saved => { setDayOpen(false); setDate(localTime(saved[0].startAt).slice(0, 10)); setNotice(`Đã giao ${saved.length} công việc.`); refresh(); }} />}
    {scheduleRow && <WorkRescheduleDialog selected={scheduleRow} rows={rows} onClose={() => setScheduleRow(null)} onSaved={() => { setScheduleRow(null); setNotice('Đã lưu điều chỉnh lịch; giữ nguyên nhật ký cũ.'); refresh(); }} />}
    <Modal isOpen={!!form} onClose={close} title={readOnly ? 'Chi tiết công việc' : editing ? 'Điều chỉnh phân công' : continuing ? 'Tiếp tục công việc' : 'Tạo công việc'} size="xl" footer={<div className="flex flex-wrap justify-end gap-2">
      <Button variant="outline" disabled={busy} onClick={close}>Đóng</Button>
      {readOnly && editing && canEdit && <Button onClick={() => open(editing)}>Điều chỉnh phân công</Button>}
      {readOnly && editing && canUseScreen('dailyReports', 'create') && <Button onClick={() => navigate(`/nhap-bao-cao-ngay/theo-cong-viec?assignmentId=${editing.id}&date=${date}`)}>Nhập hộ theo việc</Button>}
      {!readOnly && <Button disabled={busy || !workReady || !scheduleReady || !resourcesReady || (!editing && !selectedLeader)} onClick={() => void save()}>{busy ? 'Đang lưu…' : editing ? 'Lưu điều chỉnh' : continuing ? 'Xác nhận giao tiếp' : 'Giao công việc'}</Button>}
    </div>}>
      {form && <div className="space-y-4">
        {continuing && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">Tiếp tục từ lần giao {displayTime(continuing.startAt)}. Đã xác nhận: {continuing.acceptedQuantity} {continuing.outputUnit || ''}. Có thể thay xe và tài xế trước khi xác nhận. Nhật ký và nhiên liệu ngày cũ được giữ riêng.</p>}
        {editing?.batch && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">Đợt: {editing.batch.title}. Giữ công việc, vị trí và ĐVT theo đợt; dùng Điều chỉnh lịch khi đã có nhật ký.</p>}
        {formError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{formError}</p>}
        {readOnly && editing ? <>
          <DetailSection title="Chi tiết phân công công việc" columns={2}>{[
            ['Nội dung', editing.title], ['Công việc danh mục', `${editing.snapshotJson.jobCode} — ${editing.snapshotJson.jobName}`], ['Đơn vị', editing.snapshotJson.unitName], ['Xe/MMTB', `${editing.snapshotJson.assetCode} — ${editing.snapshotJson.assetName}`], ['Khác xe', editing.snapshotJson.supplementalAssetKey ? `${editing.snapshotJson.supplementalAssetCode} — ${editing.snapshotJson.supplementalAssetName}` : '—'], ['Tài xế', `${editing.snapshotJson.driverCode} — ${editing.snapshotJson.driverName}`], ['Đội trưởng quản lý', editing.snapshotJson.teamLeaderName || '—'], ['Vị trí', editing.workLocation], ['Bắt đầu', displayTime(editing.startAt)], ['Kết thúc', displayTime(editing.endAt)], ['Khối lượng kế hoạch', editing.plannedQuantity == null ? 'Chưa xác định' : `${editing.plannedQuantity} ${editing.outputUnit || ''}`], ['Ghi chú', editing.notes || '—'],
          ].map(([label, value]) => <DetailField key={label} label={label} value={value} />)}</DetailSection>
          <section className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4"><h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Lịch sử phân công</h2>{historyError && <p role="alert" className="mt-2 text-sm text-rose-700">{historyError}</p>}<ul className="mt-2.5 space-y-2 text-sm">{history.map(item => <li key={item.id} className="rounded-xl border border-slate-200/80 bg-white p-3"><b>{item.actor.fullName}</b> · {displayTime(item.createdAt)} · {item.action === 'FLEET_WORK_CREATE' ? 'Tạo công việc' : 'Điều chỉnh phân công'}{item.oldValue && <p className="mt-1 text-slate-600">Trước: {item.oldValue.snapshotJson.assetCode} · {item.oldValue.snapshotJson.driverName} · {displayTime(item.oldValue.startAt)} — {displayTime(item.oldValue.endAt)}</p>}<p className="mt-1">Sau: {item.newValue.snapshotJson.assetCode} · {item.newValue.snapshotJson.driverName} · {displayTime(item.newValue.startAt)} — {displayTime(item.newValue.endAt)}</p>{item.reason && <p className="mt-1 text-slate-700">Lý do: {item.reason}</p>}</li>)}</ul></section>
        </> : <>
          <fieldset disabled={busy} className="grid items-end gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm font-semibold">Đơn vị thực hiện<SearchableSelect ariaLabel="Đơn vị giao công việc" appearance="form" className={input} disabled={!!editing || !!continuing} value={form.managementUnitId} emptyValue="" placeholder="Chọn đơn vị" options={context.units.map(row => ({ value: String(row.id), label: row.name, subLabel: row.code }))} onChange={value => setForm({ ...form, managementUnitId: value, assetKey: '', otherKey: '', driverEmployeeId: '', teamLeaderEmployeeId: '' })} /></label>
            <label className="min-w-0 text-sm font-semibold">Công việc danh mục<SearchableSelect ariaLabel="Công việc danh mục" appearance="form" className={input} disabled={!!continuing} value={form.jobId} emptyValue="" placeholder={editing?.snapshotJson.jobName || 'Chọn công việc'} options={context.jobs.map(row => ({ value: row.id, label: row.name, subLabel: row.code }))} onChange={value => { const job = context.jobs.find(row => row.id === value); setForm({ ...form, jobId: value, title: form.title || job?.name || '', outputUnit: job?.metadataJson?.targetUnit || form.outputUnit }); }} /></label>
            <label className="text-sm font-semibold">Nội dung công việc<input aria-label="Nội dung công việc" className={input} maxLength={191} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
            <label className="text-sm font-semibold">Vị trí làm việc<input aria-label="Vị trí công việc" readOnly={!!continuing} className={input} maxLength={1000} value={form.workLocation} onChange={e => setForm({ ...form, workLocation: e.target.value })} /></label>
            <label className="text-sm font-semibold">Khối lượng kế hoạch (nếu có)<input aria-label="Khối lượng kế hoạch" type="number" min="0" step="any" className={input} value={form.plannedQuantity} onChange={e => setForm({ ...form, plannedQuantity: e.target.value })} /></label>
            <label className="text-sm font-semibold">Đơn vị tính<input aria-label="Đơn vị tính kế hoạch" readOnly={!!continuing} className={input} maxLength={50} value={form.outputUnit} onChange={e => setForm({ ...form, outputUnit: e.target.value })} /></label>
            <label className="text-sm font-semibold">Bắt đầu<input aria-label="Bắt đầu công việc" type="datetime-local" className={input} value={form.startAt} onChange={e => setForm({ ...form, startAt: e.target.value })} /></label>
            <label className="text-sm font-semibold">Kết thúc<input aria-label="Kết thúc công việc" type="datetime-local" className={input} value={form.endAt} onChange={e => setForm({ ...form, endAt: e.target.value })} /></label>
          </fieldset>
          {contextLoading && <p role="status" className="text-sm text-slate-500">Đang tải xe và tài xế theo lịch…</p>}
          {!workReady || !scheduleReady ? <p className="text-sm text-slate-600">Chỉ giao lịch trong một ngày. Điền việc, vị trí và giờ để xem xe, tài xế còn trống.</p> : !contextLoading && <fieldset disabled={busy} className="grid items-end gap-3 sm:grid-cols-2">
            <WorkAssetPicker key={form.managementUnitId} context={{ ...editor, assets: editorAssets, otherAssets: editorOthers }} assetKey={selectedAsset} otherKey={selectedOther} onChange={(assetKey, otherKey) => setForm({ ...form, assetKey, otherKey })} />
            <label className="min-w-0 text-sm font-semibold">Tài xế<SearchableSelect ariaLabel="Tài xế nhận công việc" appearance="form" className={input} value={editor.drivers.some(row => String(row.id) === form.driverEmployeeId) ? form.driverEmployeeId : ''} emptyValue="" disabled={!form.managementUnitId || contextLoading} placeholder={editor.drivers.length ? 'Tìm tên hoặc mã tài xế' : 'Không có tài xế còn trống'} options={editor.drivers.map(row => ({ value: String(row.id), label: row.fullName, subLabel: row.empCode }))} onChange={value => setForm({ ...form, driverEmployeeId: value })} /></label>
            <label className="min-w-0 text-sm font-semibold">Đội trưởng quản lý<SearchableSelect ariaLabel="Đội trưởng quản lý" appearance="form" className={input} value={selectedLeader} emptyValue="" placeholder={leaderOptions.length ? 'Chọn đội trưởng quản lý' : 'Đơn vị chưa có đội trưởng quản lý'} options={leaderOptions} onChange={value => setForm({ ...form, teamLeaderEmployeeId: value })} /></label>
            <label className="text-sm font-semibold sm:col-span-2">Ghi chú<textarea aria-label="Ghi chú giao công việc" className={input+' h-auto'} rows={3} maxLength={2000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
          </fieldset>}
        </>}
      </div>}
    </Modal>
  </div>;
}
