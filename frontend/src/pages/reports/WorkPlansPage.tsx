import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { WorkDateFields } from '../../components/filters/WorkDateFields';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { WorkListSummary, workListCriteria } from '../../components/operations/WorkListSummary';
import { fleetLocalDay } from '../../../../backend/src/common/utils/fleet-record-code';
import { apiClient } from '../../api/client';
import { fleetOperationsApi, OperationUnit, PlanningUnit, RequestingEnterprise, StandardContext, WorkPlan, WorkPlanBatch } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { RecordActions } from '../../components/operations/RecordActions';
import { RecordSheet } from './OperationSheet';
import { WorkPlanGrid } from './WorkPlanGrid';
import { blankPlanItem, findPlanJob, GridItem, hasPlanContent, planDateDisplay, planRowErrors, serializeGridRow, setPlanCell, PlanField } from './workPlanGridValues';

const input = 'mt-1 min-h-11 w-full rounded-xl border bg-white p-2 text-base sm:text-sm';
const planLabels = { DRAFT: 'Bản nháp', IN_REVIEW: 'Đang kiểm tra', WORK_CREATED: 'Đã tạo công việc', COMPLETED: 'Hoàn thành' };
const planStatus = (plan: WorkPlan) => plan.displayStatus ?? (plan.extractionStatus === 'DRAFT' ? 'DRAFT' : plan.extractionStatus === 'READY' ? 'WORK_CREATED' : 'IN_REVIEW');
const planListFilters = { fromDate: '', toDate: '', unit: '', search: '', status: '' };
const stateLabels: Record<string, string> = { REQUESTED: 'Đề nghị nghiệm thu', CONFIRMED: 'XN đã xác nhận', DISPUTED: 'Chênh lệch, cần đối chiếu', RECONCILED: 'Đã đối chiếu, chờ XN thống nhất', RESOLVED: 'Hai bên đã thống nhất', STALE: 'Nhật ký đã thay đổi — cần đề nghị nghiệm thu lại' };
const plansPath = '/ke-hoach-xi-nghiep';
const planDate = (value?: string | null) => value ? planDateDisplay(value.slice(0, 10)) : '—';
const planLink = 'inline-flex min-h-10 items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50';
type PlanSource = 'file' | 'manual';
type PlanTableItem = Pick<WorkPlanBatch, 'title' | 'workLocation' | 'startDate' | 'targetQuantity' | 'outputUnit'> & {
  key: string;
  expectedEndDate?: string | null;
  notes?: string | null;
  batch?: WorkPlanBatch;
};
export function WorkPlansPage({ creating = false }: { creating?: boolean }) {
  const { id } = useParams(), navigate = useNavigate(), location = useLocation();
  const [revision, setRevision] = useState(0);
  const [listFilters, setListFilters] = useState(planListFilters);
  const [rows, setRows] = useState<WorkPlan[]>([]), [refs, setRefs] = useState<{ requestingEnterprises: RequestingEnterprise[]; requestingUnits: OperationUnit[]; planningUnits: PlanningUnit[]; jobs: StandardContext['jobs'] }>({ requestingEnterprises: [], requestingUnits: [], planningUnits: [], jobs: [] });
  const [uploading, setUploading] = useState(false), [title, setTitle] = useState(''), [unit, setUnit] = useState('');
  const [mode, setMode] = useState<PlanSource>('file');
  const [sourceFile, setSourceFile] = useState<File>();
  const [requestId] = useState(() => crypto.randomUUID());
  const [previewing, setPreviewing] = useState(false);
  const jobs = useRef<StandardContext['jobs']>([]);
  const [validation, setValidation] = useState<'hidden' | 'fields' | 'jobs'>('hidden');
  const [selected, setSelected] = useState<WorkPlan | null>(null), [items, setItems] = useState<GridItem[]>([]), [reason, setReason] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(false);
  const [accepting, setAccepting] = useState<{ row: WorkPlan['batches'][number]; action: string } | null>(null), [quantity, setQuantity] = useState('');
  const canCreate = canUseScreen('workPlans', 'create');
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [refresh]);
  useEffect(() => {
    setNotice(typeof location.state?.planNotice === 'string' ? location.state.planNotice : '');
  }, [id, location.state]);
  useEffect(() => {
    if (creating && !canCreate) return;
    const controller = new AbortController();
    setLoading(true); setSelected(null); setError('');
    const planId = Number(id);
    if (id && (!Number.isSafeInteger(planId) || planId < 1)) {
      setError('Không tìm thấy kế hoạch.'); setLoading(false); return;
    }
    const load = async () => {
      if (!id && !creating) {
        setRows([]);
        const plans = await fleetOperationsApi.plans(controller.signal);
        if (!controller.signal.aborted) setRows(plans);
        return;
      }
      const [result, context] = await Promise.all([
        creating ? null : fleetOperationsApi.plan(planId, controller.signal),
        fleetOperationsApi.planContext(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      jobs.current = context.jobs;
      setRefs(context);
      if (creating) { setUnit(current => context.planningUnits.some(row => String(row.id) === current) ? current : context.planningUnits.length === 1 ? String(context.planningUnits[0].id) : ''); }
      if (!result) return;
      setSelected(result); setReason('');
      setValidation(result.sourceFileName && result.extractionStatus !== 'READY' ? 'fields' : 'hidden');
      setItems(result.itemsJson.length ? result.itemsJson.map(item => ({ ...item,
        jobId: item.jobId || findPlanJob(item.title, context.jobs), startDate: planDateDisplay(item.startDate),
        expectedEndDate: planDateDisplay(item.expectedEndDate),
      })) : [blankPlanItem()]);
    };
    load().catch(e => {
      if (!controller.signal.aborted) setError(apiErrorMessage(e));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [id, creating, canCreate, revision]);
  const run = async <T,>(operation: () => Promise<T>, message: string) => {
    if (uploading) return;
    setUploading(true); setError('');
    try {
      const result = await operation();
      setAccepting(null); setNotice(message);
      if (id) refresh();
      return result;
    } catch (e) { setError(apiErrorMessage(e)); } finally { setUploading(false); }
  };
  useEffect(() => {
    if (!creating || !canCreate) return;
    setItems(mode === 'manual' ? [blankPlanItem()] : []);
    setValidation('hidden'); setPreviewing(false); setError('');
    if (mode !== 'file' || !sourceFile) return;
    if (!/\.xlsx$/i.test(sourceFile.name) || !sourceFile.size || sourceFile.size > 15 * 1024 * 1024) {
      setError('Chọn tệp Excel .xlsx, tối đa 15 MB.'); return;
    }
    const controller = new AbortController();
    setPreviewing(true);
    fleetOperationsApi.previewPlan(sourceFile, controller.signal).then(preview => {
      if (controller.signal.aborted) return;
      if (!preview.items.length) { setError('Tệp không có dòng hạng mục.'); return; }
      setItems(preview.items.map(item => ({ ...item, jobId: findPlanJob(item.title, jobs.current),
        startDate: planDateDisplay(item.startDate), expectedEndDate: planDateDisplay(item.expectedEndDate) })));
      setValidation('fields');
    }).catch(e => {
      if (!controller.signal.aborted) setError(apiErrorMessage(e));
    }).finally(() => {
      if (!controller.signal.aborted) setPreviewing(false);
    });
    return () => controller.abort();
  }, [creating, canCreate, mode, sourceFile]);
  const downloadTemplate = async () => {
    try {
      const response = await apiClient.get('/fleet-work-plans/template', { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = 'Mau_ke_hoach_don_vi.xlsx'; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError(apiErrorMessage(e)); }
  };
  const validItems = (requireJob: boolean) => {
    const rows = items.filter(hasPlanContent);
    setValidation(requireJob ? 'jobs' : 'fields');
    if (!rows.length) { setError('Nhập ít nhất một dòng công việc.'); return; }
    if (rows.some(item => Object.keys(planRowErrors(item, requireJob)).length)) {
      setError('Kiểm tra các ô được đánh dấu trong bảng.'); return;
    }
    return rows.map(serializeGridRow);
  };
  const saveNew = async () => {
    if (!canCreate || previewing || (mode === 'file' && !sourceFile)) return;
    if (!title.trim() || !unit) { setError('Nhập tên kế hoạch và chọn đơn vị.'); return; }
    const rows = validItems(false);
    if (!rows) return;
    const message = 'Đã lưu kế hoạch.';
    const result = await run(() => fleetOperationsApi.uploadPlan({
      mode, title, clientRequestId: requestId, managementUnitId: unit, itemsJson: JSON.stringify(rows),
    }, mode === 'file' ? sourceFile : undefined), message);
    if (result) { navigate(`${plansPath}/${result.id}`, { state: { planNotice: result.displayCode ? `Đã lưu kế hoạch ${result.displayCode}.` : message } }); }
  };
  const saveExisting = async (action: 'save' | 'send' | 'review') => {
    if (!selected) return;
    const data = validItems(action === 'review');
    if (!data) return;
    if (action === 'review') {
      await run(() => fleetOperationsApi.reviewPlan(selected, data, reason), 'Đã tạo đợt công việc.');
    } else if (action === 'send') {
      await run(() => fleetOperationsApi.sendPlan(selected, data, reason), 'Đã gửi Trưởng cơ giới kiểm tra.');
    } else {
      await run(() => fleetOperationsApi.savePlanItems(selected, data, reason), 'Đã lưu kế hoạch.');
    }
  };
  const groupCode = usePermissions(state => state.access?.groupCode);
  const useLegacyAcceptance = groupCode !== 'A04' && groupCode !== 'A05';
  const canRequestAcceptance = canUseScreen('workPlanAcceptance', 'edit') || (useLegacyAcceptance && canUseScreen('workPlans', 'edit'));
  const canConfirmAcceptance = canUseScreen('workPlanAcceptance', 'confirm') || (useLegacyAcceptance && canUseScreen('workPlans', 'confirm'));
  const requester = (row: WorkPlan) => !!row.requestingEnterpriseId && refs.requestingEnterprises.some(enterprise => enterprise.id === row.requestingEnterpriseId);
  const own = (id?: number | null) => refs.requestingUnits.some(unit => unit.id === id);
  const availableUnits = refs.planningUnits || [];
  const draftUnit = availableUnits.find(row => String(row.id) === unit);
  const canSave = !!selected && selected.extractionStatus !== 'SUBMITTED' && (requester(selected) || own(selected.requestingUnitId));
  const canReview = !!selected && (selected.isMechanicalReviewer || (own(selected.managementUnitId) || requester(selected)) &&
    (canUseScreen('workAssignments', 'create') || !['DRAFT', 'SUBMITTED'].includes(selected.extractionStatus)));
  const change = (index: number, key: PlanField, value: string) => setItems(rows => rows.map((item, i) => i === index ? setPlanCell(item, key, value, refs.jobs) : item));
  const grid = <WorkPlanGrid items={items} jobs={refs.jobs} disabled={uploading} validation={validation} onChange={setItems} changeCell={change} />;
  const columns: Column<WorkPlan>[] = [
    { key: 'planCode', title: 'ID kế hoạch', render: row => row.displayCode || '—' },
    { key: 'createdAt', title: 'Ngày lập', render: row => planDate(row.createdAt && fleetLocalDay(row.createdAt)) },
    { key: 'title', title: 'Kế hoạch' }, { key: 'sender', title: 'Đơn vị lập', render: row => row.requestingEnterprise?.name || row.requestingUnit?.name }, { key: 'executor', title: 'Đơn vị thực hiện', render: row => row.managementUnit?.name },
    { key: 'sourceFileName', title: 'File nguồn', render: row => row.sourceFileName || 'Nhập tay' }, { key: 'items', title: 'Hạng mục', render: row => `${row.itemsJson.length} mục · ${row.batches.length} đợt` },
    { key: 'status', title: 'Trạng thái', render: row => planLabels[planStatus(row)] }, { key: 'user', title: 'User', render: row => row.createdBy?.fullName },
    { key: 'actions', title: 'Thao tác', render: row => <Link className={planLink} to={`${plansPath}/${row.id}`}>Xem kế hoạch</Link> },
  ];
  const download = async () => { if (!selected) return; if (selected.sourceUrl) { window.open(selected.sourceUrl, '_blank', 'noopener,noreferrer'); return; } try { const response = await apiClient.get(`/fleet-work-plans/${selected.id}/source`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const anchor = document.createElement('a'); anchor.href = url; anchor.download = selected.sourceFileName; anchor.click(); URL.revokeObjectURL(url); } catch (e) { setError(apiErrorMessage(e)); } };
  const planItemsTable = (plan: WorkPlan) => {
    if (!plan.itemsJson.length && !plan.batches.length) return <p className="text-sm text-slate-600">Chưa có hạng mục.</p>;
    const itemsByKey = new Map(plan.itemsJson.map(item => [item.key, item]));
    const rows: PlanTableItem[] = plan.batches.length
      ? plan.batches.map(batch => ({
        ...batch, ...itemsByKey.get(batch.planItemKey || ''), title: batch.title, key: String(batch.id), batch,
      }))
      : plan.itemsJson;
    const inExecutingUnit = own(plan.managementUnitId);
    const actingForRequester = plan.requestingEnterpriseId ? requester(plan) : own(plan.requestingUnitId);
    const itemColumns: Column<PlanTableItem>[] = [
      { key: 'startDate', title: 'Ngày bắt đầu', render: row => planDate(row.startDate) },
      { key: 'expectedEndDate', title: 'Ngày hoàn thành', render: row => planDate(row.expectedEndDate) },
      { key: 'title', title: 'Hạng mục công việc' },
      { key: 'workLocation', title: 'Vị trí' },
      { key: 'outputUnit', title: 'ĐVT' },
      { key: 'targetQuantity', title: 'Khối lượng', align: 'right', render: row => row.targetQuantity ?? '—' },
      { key: 'notes', title: 'Ghi chú – Diễn giải' },
      { key: 'acceptanceDetails', title: 'Kết quả nghiệm thu', render: ({ batch }) => {
        const acceptance = batch?.acceptanceJson;
        return acceptance ? <div className="space-y-1">
          <div>Đề nghị {acceptance.quantity} {acceptance.outputUnit}</div>
          <div>XN xác nhận {acceptance.confirmedQuantity ?? '—'}</div>
          <div>Đối chiếu {acceptance.reconciledQuantity ?? '—'}</div>
          {acceptance.confirmationReason && <div>Lý do chênh lệch · {acceptance.confirmationReason}</div>}
          {acceptance.reconciliationReason && <div>Ý kiến đối chiếu · {acceptance.reconciliationReason}</div>}
        </div> : '—';
      } },
      { key: 'status', title: 'Nghiệm thu', render: ({ batch }) => batch
        ? (stateLabels[String(batch.acceptanceJson?.state)] || 'Chưa đề nghị nghiệm thu') : '—' },
      { key: 'actions', title: 'Tác vụ', render: ({ batch }) => {
        if (!batch) return '—';
        const state = batch.acceptanceJson?.state;
        const actions = [
          { action: 'request', show: inExecutingUnit && canRequestAcceptance, label: 'Đề nghị nghiệm thu' },
          { action: 'confirm', show: actingForRequester && state === 'REQUESTED' && canConfirmAcceptance, label: 'XN xác nhận khối lượng' },
          { action: 'reconcile', show: inExecutingUnit && state === 'DISPUTED' && canRequestAcceptance, label: 'Ghi kết quả đối chiếu' },
          { action: 'accept', show: actingForRequester && state === 'RECONCILED' && canConfirmAcceptance, label: 'Thống nhất đối chiếu' },
        ].filter(({ show }) => show);
        return actions.length ? actions.map(({ action, label }) => <Button key={action} size="sm" variant="outline"
          onClick={() => { setAccepting({ row: batch, action }); setReason(''); setQuantity(String(batch.acceptanceJson?.quantity ?? '')); setError(''); }}>{label}</Button>) : '—';
      } },
    ];
    return <DataTable title="Hạng mục kế hoạch" columns={itemColumns} data={rows} rowKey={row => row.key}
      primaryColumns={['startDate', 'expectedEndDate', 'title', 'workLocation', 'outputUnit', 'targetQuantity', 'status', 'actions']}
      showSearch={false} showExport={false} useGlobalFilters={false} />;
  };
  const formId = 'work-plan-create';
  if (creating) return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex items-center gap-3">
      <RecordActions back={plansPath} backLabel="Về danh sách kế hoạch"
        save={canCreate ? { label: 'Lưu kế hoạch', form: formId, disabled: uploading || previewing || loading || !items.length } : undefined} />
      <h1 className="text-xl font-bold">Tạo kế hoạch đơn vị</h1>
    </header>
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {!canCreate ? <p role="alert">Cần quyền tạo kế hoạch.</p> : <form id={formId} onSubmit={event => { event.preventDefault(); void saveNew(); }} className="min-w-0 space-y-4">
      <fieldset disabled={loading || uploading} className="grid min-w-0 items-end gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="min-w-0 text-sm font-semibold">Cách tạo
          <select aria-label="Cách tạo kế hoạch" className={input} value={mode} onChange={event => { setMode(event.target.value as PlanSource); setSourceFile(undefined); }}>
            <option value="file">Upload Excel mẫu</option>
            <option value="manual">Nhập bảng thủ công</option>
          </select>
        </label>
        <label className="min-w-0 text-sm font-semibold">Tên kế hoạch
          <input className={input} value={title} maxLength={191} required onChange={event => setTitle(event.target.value)} />
        </label>
        <label className="min-w-0 text-sm font-semibold">Đơn vị lập và thực hiện
          <select className={input} value={unit} required disabled={availableUnits.length === 1} onChange={event => setUnit(event.target.value)}>
            <option value="">Chọn đơn vị</option>
            {availableUnits.map(row => <option key={row.id} value={row.id}>{row.name} · {row.complexCode}</option>)}
          </select>
        </label>
        <div><Button type="button" variant="outline" onClick={() => void downloadTemplate()}>Tải file mẫu</Button></div>
        {mode === 'file' && <label className="min-w-0 text-sm font-semibold sm:col-span-2">Tệp kế hoạch
          <input type="file" accept=".xlsx" className={input} aria-describedby="plan-file-formats" onChange={event => setSourceFile(event.currentTarget.files?.[0])} />
          <span id="plan-file-formats" className="mt-1 block text-xs font-normal text-slate-600">Excel .xlsx, tối đa 15 MB. Sửa hoặc xóa các dòng minh họa trước khi lưu.</span>
        </label>}
        {draftUnit && <dl className="text-sm sm:col-span-2">
          <div><dt className="inline font-semibold">Trưởng cơ giới</dt><dd className="inline"> · {draftUnit.mechanicalHead?.fullName || 'Chưa phân công'}</dd></div>
          <div><dt className="inline font-semibold">Nhân sự kế hoạch</dt><dd className="inline"> · {draftUnit.planners.map(row => row.fullName).join(', ') || 'Chưa phân công'}</dd></div>
        </dl>}
      </fieldset>
      {previewing && <p role="status" className="text-sm text-slate-600">Đang đọc tệp Excel…</p>}
      {items.length > 0 && grid}
    </form>}
  </section>;
  const { fromDate, toDate, unit: listUnit, search, status } = listFilters;
  const invalidRange = !!fromDate && !!toDate && fromDate > toDate;
  const matchingPlans = invalidRange ? [] : rows.filter(row => {
    const created = row.createdAt ? fleetLocalDay(row.createdAt) : '';
    return (!fromDate || created >= fromDate) && (!toDate || !!created && created <= toDate) &&
      (!listUnit || String(row.managementUnitId) === listUnit) &&
      (!search.trim() || [row.displayCode, row.title, row.managementUnit?.name, row.requestingUnit?.name, row.requestingEnterprise?.name]
        .some(value => value?.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'))));
  });
  const units = [...new Map(rows.map(row => [row.managementUnitId, row.managementUnit?.name])).entries()]
    .filter((entry): entry is [number, string] => !!entry[1]).map(([id, label]) => ({ value: String(id), label }));
  const counts = { DRAFT: 0, IN_REVIEW: 0, WORK_CREATED: 0, COMPLETED: 0 };
  for (const row of matchingPlans) counts[planStatus(row)] += 1;
  const changeListFilter = (key: keyof typeof planListFilters, value: string) => setListFilters(previous => ({ ...previous, [key]: value }));
  return <div className="min-w-0 space-y-3 pb-6">
    {!id && <><h1 className="sr-only">Kế hoạch đơn vị & nghiệm thu</h1>
      <ListToolbar criteria={<div className={workListCriteria}>
        <WorkDateFields range={listFilters} invalid={invalidRange} clearable onChange={changeListFilter} />
        <label className="min-w-0 text-sm font-semibold sm:flex sm:items-center sm:gap-2.5">
          <span className="shrink-0">Đơn vị thực hiện</span>
          <SearchableSelect ariaLabel="Đơn vị lọc kế hoạch" className="mt-1 min-w-0 flex-1 sm:mt-0" heightClass="h-10"
            value={listUnit} onChange={value => changeListFilter('unit', value)} emptyValue="" options={units}
            placeholder="Tất cả trong phạm vi" emptyOptionLabel="Tất cả trong phạm vi" />
        </label>
      </div>} search={<label className="relative min-w-0">
        <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-500" aria-hidden="true" />
        <input type="search" aria-label="Tìm kiếm dữ liệu..." placeholder="Tìm theo mã, tên kế hoạch, đơn vị"
          className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-2 text-base sm:text-sm"
          value={search} onChange={event => changeListFilter('search', event.target.value)} />
      </label>} onReset={() => setListFilters(planListFilters)}
        actions={canCreate && <Link className="inline-flex min-h-10 items-center rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900" to={plansPath + '/tao-moi'}>Tạo kế hoạch</Link>} />
      {invalidRange && <p role="alert" className="text-sm text-rose-700">Đến ngày phải từ ngày bắt đầu.</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <WorkListSummary selected={status} onSelect={value => changeListFilter('status', value)} loading={loading} cards={[
        { id: '', label: 'Tổng kế hoạch', count: error ? undefined : matchingPlans.length, tone: 'total' },
        { id: 'DRAFT', label: planLabels.DRAFT, count: error ? undefined : counts.DRAFT, tone: 'draft' },
        { id: 'IN_REVIEW', label: planLabels.IN_REVIEW, count: error ? undefined : counts.IN_REVIEW, tone: 'pending' },
        { id: 'WORK_CREATED', label: planLabels.WORK_CREATED, count: error ? undefined : counts.WORK_CREATED, tone: 'assigned' },
        { id: 'COMPLETED', label: planLabels.COMPLETED, count: error ? undefined : counts.COMPLETED, tone: 'completed' },
      ]} />
      <DataTable title="Danh sách kế hoạch" data={status ? matchingPlans.filter(row => planStatus(row) === status) : matchingPlans} columns={columns}
        primaryColumns={['planCode', 'createdAt', 'title', 'executor', 'status', 'actions']} compact isLoading={loading} showSearch={false} showExport={false} useGlobalFilters={false} />
    </>}
    {id && <section aria-label="Chi tiết kế hoạch đơn vị" className="min-w-0 space-y-4">
      <header className="flex items-center gap-3">
        <RecordActions back={plansPath} backLabel="Về danh sách kế hoạch" />
        <h1 className="min-w-0 break-words text-xl font-extrabold">{selected?.id === Number(id) ? selected.title : 'Chi tiết kế hoạch đơn vị'}</h1>
      </header>
      {loading && <p role="status" className="rounded-xl border bg-white p-4">Đang tải kế hoạch…</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
      {error && !accepting && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error}</p>}
      {selected?.id === Number(id) && <>
        <RecordSheet label="Thông tin kế hoạch" widths={[6, 6, 6]} fields={[
          ['ID kế hoạch', selected.displayCode], ['Đơn vị thực hiện', selected.managementUnit?.name],
          ['Trạng thái', planLabels[planStatus(selected)]],
        ]} />
        {selected.extractionStatus === 'EXTRACTION_FAILED' && <p className="text-sm text-amber-800">Chưa đọc được tệp nguồn. Có thể nhập hạng mục thủ công.</p>}
        <div className="rounded-xl border bg-white p-3">
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold text-slate-700">Thông tin bổ sung</summary>
            <div className="mt-3 space-y-2">
              {selected.requestingEnterprise && <p>Xí nghiệp gửi · {selected.requestingEnterprise.name}</p>}
              <p>Trưởng cơ giới · {availableUnits.find(row => row.id === selected.managementUnitId)?.mechanicalHead?.fullName || 'Chưa phân công'}</p>
              {(selected.sourceFileName || selected.sourceUrl) && <Button variant="outline" onClick={() => void download()}>{selected.sourceUrl ? 'Mở kế hoạch / Drive' : 'Tải file nguồn'}</Button>}
              {selected.reviewNotes && <p className="whitespace-pre-wrap break-words text-slate-600">{selected.reviewNotes}</p>}
              {selected.extractedText && <details><summary className="cursor-pointer font-semibold">Xem nội dung tệp nguồn</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3">{selected.extractedText}</pre></details>}
            </div>
          </details>
        </div>
        <section className="space-y-3" aria-label="Hạng mục kế hoạch">
          <h2 className="font-bold">Hạng mục kế hoạch</h2>
          {selected.extractionStatus !== 'READY' && (canSave || canReview) && canUseScreen('workPlans', 'edit') ? <>
            {grid}
            <label className="block">Ghi chú kiểm tra<textarea className={input} value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} /></label>
            <div className="flex flex-wrap gap-2">
              {canSave && <Button variant="outline" disabled={uploading} onClick={() => void saveExisting('save')}>Lưu kế hoạch</Button>}
              {canSave && <Button disabled={uploading} onClick={() => void saveExisting('send')}>Gửi Trưởng cơ giới kiểm tra</Button>}
              {canReview && <Button disabled={uploading} onClick={() => void saveExisting('review')}>Xác nhận tạo đợt</Button>}
            </div>
          </> : planItemsTable(selected)}
        </section>
      </>}
    </section>}
    <Modal isOpen={!!accepting} onClose={() => !uploading && setAccepting(null)} title="Xử lý nghiệm thu khối lượng">{accepting && <form onSubmit={e => { e.preventDefault(); void run(() => fleetOperationsApi.acceptance(accepting.row, accepting.action, reason, ['confirm', 'reconcile'].includes(accepting.action) ? Number(quantity) : undefined), 'Đã cập nhật kết quả nghiệm thu.'); }} className="space-y-3"><p>{accepting.row.title}</p>{['confirm', 'reconcile'].includes(accepting.action) && <label>Khối lượng xác nhận<input aria-label="Khối lượng nghiệm thu" className={input} type="number" min="0" step="any" value={quantity} required onChange={e => setQuantity(e.target.value)} /></label>}<label className="block">Lý do / Ý kiến hai bên<textarea aria-label="Lý do nghiệm thu" className={input} maxLength={2000} required={['reconcile', 'accept'].includes(accepting.action)} value={reason} onChange={e => setReason(e.target.value)} /></label>{error && <p role="alert" className="text-red-700">{error}</p>}<Button type="submit" disabled={uploading}>Lưu kết quả</Button></form>}</Modal>
  </div>;
}
