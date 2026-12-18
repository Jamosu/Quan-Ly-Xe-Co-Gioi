import { matchingWorkLocations, workLocationError } from '../../api/workLocationsApi';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Download, Play, Plus } from 'lucide-react';
import { WorkFilterSelect, WorkFilterStatus, WorkFilterText, WorkListToolbar } from '../../components/operations/WorkListToolbar';
import { WorkListSummary } from '../../components/operations/WorkListSummary';
import { fleetLocalDay } from '../../../../backend/src/common/utils/fleet-record-code';
import { apiClient } from '../../api/client';
import { fleetOperationsApi, OperationUnit, PlanLocation, PlanningUnit, RequestingEnterprise, StandardContext, WorkPlan, WorkPlanBatch } from '../../api/fleetOperationsApi';
import { apiErrorMessage, apiFileErrorMessage } from '../../api/apiError';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { planSchedule, planTimingLabel } from '../../utils/planSchedule';
import { workYearRange } from '../../utils/workDateRange';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { TableRowActions } from '../../components/common/TableRowActions';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { canUseScreen } from '../../store/usePermissions';
import { RecordActions } from '../../components/operations/RecordActions';
import { RecordSheet } from './OperationSheet';
import { WorkPlanGrid } from './WorkPlanGrid';
import { padPlanItems, catalogPlanRow, findPlanJob, GridItem, hasPlanContent, planDateDisplay, planRowErrors, serializeGridRow, setPlanCell, PlanField } from './workPlanGridValues';
import { excelFileIssue, showExcelImportError } from '../../utils/excelImport';

function planImportError(error: unknown) {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return showExcelImportError(status === 413
    ? 'Máy chủ từ chối vì dung lượng gửi lên quá lớn. Mỗi tệp Excel tối đa 10 MB. Hãy giảm dung lượng hoặc chia nhỏ dữ liệu.'
    : apiErrorMessage(error));
}

const input = 'mt-1 min-h-11 w-full rounded-xl border bg-white p-2 text-base sm:text-sm';
const planLabels = { DRAFT: 'Tạo kế hoạch', IN_REVIEW: 'Chờ xác nhận', WORK_CREATED: 'Đang thực hiện', COMPLETED: 'Hoàn thành' };
const planStatus = (plan: WorkPlan) => plan.displayStatus ?? (plan.extractionStatus === 'READY' ? 'WORK_CREATED' : plan.extractionStatus === 'SUBMITTED' ? 'IN_REVIEW' : 'DRAFT');
const planListFilters = { fromDate: '', toDate: '', unit: '', planTitle: '', status: '' };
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
  const editingDraft = new URLSearchParams(location.search).get('mode') === 'edit';
  const [revision, setRevision] = useState(0);
  const [listFilters, setListFilters] = useState(planListFilters);
  const [customRange, setCustomRange] = useState(false);
  const { unit: listUnit, planTitle, status } = listFilters;
  const range = customRange ? listFilters : workYearRange(fleetLocalDay());
  const { fromDate, toDate } = range;
  const invalidRange = !!fromDate && !!toDate && fromDate > toDate;
  const [listUnits, setListUnits] = useState<{ value: string; label: string }[]>([]);
  const [rows, setRows] = useState<WorkPlan[]>([]), [refs, setRefs] = useState<{ requestingEnterprises: RequestingEnterprise[]; requestingUnits: OperationUnit[]; planningUnits: PlanningUnit[]; jobs: StandardContext['jobs'] }>({ requestingEnterprises: [], requestingUnits: [], planningUnits: [], jobs: [] });
  const planTableRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = planTableRef.current;
    if (!container) return;
    const actions = container.querySelector<HTMLTableCellElement>('thead th[data-column="actions"]');
    const user = container.querySelector<HTMLTableCellElement>('thead th[data-column="user"]');
    if (!actions || !user) return;
    const measure = () => {
      container.style.setProperty('--plan-actions-width', `${actions.offsetWidth}px`);
      container.style.setProperty('--plan-user-width', `${user.offsetWidth}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(actions);
    observer.observe(user);
    return () => observer.disconnect();
  }, [id, creating]);
  const [uploading, setUploading] = useState(false), [title, setTitle] = useState(''), [unit, setUnit] = useState('');
  const [mode, setMode] = useState<PlanSource>('file');
  const [sourceFile, setSourceFile] = useState<File>();
  const [sourceSheet, setSourceSheet] = useState<string>();
  const [checkedFile, setCheckedFile] = useState<File>();
  const [rejectedRow, setRejectedRow] = useState<{ line: number; fieldErrors: Record<string, string[]> }>();
  const attemptedFile = useRef<File>();
  const [requestId] = useState(() => crypto.randomUUID());
  const [previewing, setPreviewing] = useState(false);
  const jobs = useRef<StandardContext['jobs']>([]);
  const [validation, setValidation] = useState<'hidden' | 'fields' | 'jobs'>('hidden');
  const [selected, setSelected] = useState<WorkPlan | null>(null), [items, setItems] = useState<GridItem[]>([]), [reason, setReason] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(false);
  const [locationOptions, setLocationOptions] = useState<{ unitId: number; items: PlanLocation[] }>();
  const [locationError, setLocationError] = useState('');
  const manual = creating ? mode === 'manual' : selected?.manualEntry === true;
  const locationUnitId = Number(creating ? unit : selected?.managementUnitId) || 0;
  const locations = locationOptions?.unitId === locationUnitId ? locationOptions.items : [];
  const locationsLoading = !!locationUnitId && locationOptions?.unitId !== locationUnitId && !locationError;
  useEffect(() => {
    setLocationError('');
    setLocationOptions(undefined);
    if (!locationUnitId) return;
    const controller = new AbortController();
    fleetOperationsApi.planLocations(locationUnitId, controller.signal)
      .then(items => { if (!controller.signal.aborted) setLocationOptions({ unitId: locationUnitId, items }); })
      .catch(error => { if (!controller.signal.aborted) setLocationError(apiErrorMessage(error)); });
    return () => controller.abort();
  }, [locationUnitId, revision]);
  const [exportingAssignments, setExportingAssignments] = useState(false);
  const [returning, setReturning] = useState(false);
  const canCreate = canUseScreen('workPlans', 'create');
  const canEdit = canUseScreen('workPlans', 'edit');
  const refresh = useCallback((event?: Event) => {
    if ((event as CustomEvent)?.detail?.scopeChanged) {
      setListUnits([]);
      setListFilters(current => ({ ...current, unit: '' }));
    }
    setRevision(value => value + 1);
  }, []);
  useEffect(() => {
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [refresh]);
  useEffect(() => {
    setNotice(typeof location.state?.planNotice === 'string' ? location.state.planNotice : '');
  }, [id, location.state]);
  useEffect(() => {
    if (id || creating) return;
    const controller = new AbortController();
    fleetOperationsApi.planContext(controller.signal).then(context => {
      if (controller.signal.aborted) return;
      jobs.current = context.jobs;
      setListUnits(context.requestingUnits.map(unit => ({ value: String(unit.id), label: unit.name }))
        .sort((left, right) => left.label.localeCompare(right.label, 'vi')));
    }).catch(() => { if (!controller.signal.aborted) { jobs.current = []; setListUnits([]); } });
    return () => controller.abort();
  }, [id, creating, revision]);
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
        if (invalidRange) return;
        const plans = await fleetOperationsApi.plans(controller.signal, {
          from: fromDate || undefined, to: toDate || undefined, executionUnitId: Number(listUnit) || undefined,
          includeUnfinished: customRange ? undefined : '1',
          planTitle: planTitle.trim() || undefined,
        });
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
      setItems(padPlanItems(result.itemsJson.length ? result.itemsJson.map(item => ({ ...item,
        jobId: item.jobId || findPlanJob(item.title, context.jobs), startDate: planDateDisplay(item.startDate),
        expectedEndDate: planDateDisplay(item.expectedEndDate),
      })) : []));
    };
    load().catch(e => {
      if (!controller.signal.aborted) setError(apiErrorMessage(e));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [id, creating, canCreate, revision, fromDate, toDate, customRange, invalidRange, listUnit, planTitle]);
  const run = async <T,>(operation: () => Promise<T>, message: string, reload = true) => {
    if (uploading) return;
    setUploading(true); setError('');
    try {
      const result = await operation();
      setNotice(message);
      if (id && reload) refresh();
      return result;
    } catch (e) { setError(apiErrorMessage(e)); } finally { setUploading(false); }
  };
  useEffect(() => {
    if (!creating || !canCreate) return;
    setItems(mode === 'manual' ? padPlanItems() : []);
    setValidation('hidden'); setPreviewing(false); setError(''); setRejectedRow(undefined);
    if (mode !== 'file' || !sourceFile) return;
    const issue = excelFileIssue(sourceFile) || (!/\.xlsx$/i.test(sourceFile.name) ? 'Kế hoạch chỉ nhận Excel .xlsx. Hãy lưu lại theo tệp mẫu.' : '');
    if (issue) { setError(showExcelImportError(issue)); return; }
    const controller = new AbortController();
    setPreviewing(true);
    fleetOperationsApi.previewPlan(sourceFile, controller.signal).then(preview => {
      if (controller.signal.aborted) return;
      if (!preview.items.length) { setError(showExcelImportError('Tệp không có dòng hạng mục.')); return; }
      setItems(preview.items.map(item => ({ ...item, jobId: item.jobId || findPlanJob(item.title, jobs.current),
        startDate: item.dateFormatErrors?.startDate ? item.startDate : planDateDisplay(item.startDate), expectedEndDate: item.dateFormatErrors?.expectedEndDate ? item.expectedEndDate : planDateDisplay(item.expectedEndDate) })));
      setValidation('fields');
      setSourceSheet(preview.sheetName);
      setCheckedFile(sourceFile);
    }).catch(e => {
      if (!controller.signal.aborted) setError(planImportError(e));
    }).finally(() => {
      if (!controller.signal.aborted) setPreviewing(false);
    });
    return () => controller.abort();
  }, [creating, canCreate, mode, sourceFile]);
  const downloadAssignments = async (plan: WorkPlan) => {
    if (exportingAssignments) return;
    setExportingAssignments(true); setError('');
    try {
      const response = await apiClient.get(`/fleet-work-plans/${plan.id}/assignment-excel`, { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `Giao_cong_viec_${plan.displayCode ?? plan.id}.xlsx`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (failure) { setError(await apiFileErrorMessage(failure)); }
    finally { setExportingAssignments(false); }
  };
  const downloadTemplate = async () => {
    if (!locationUnitId) { setError('Chọn xí nghiệp lập kế hoạch trước khi tải mẫu.'); return; }
    try {
      const response = await apiClient.get('/fleet-work-plans/template', { responseType: 'blob', params: { managementUnitId: locationUnitId } });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = 'Mau_ke_hoach_don_vi.xlsx'; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError(apiErrorMessage(e)); }
  };
  const validItems = (requireJob: boolean, sourceItems = items) => {
    const rows = sourceItems.filter(hasPlanContent).map(item => manual ? catalogPlanRow(item, refs.jobs, locations) : item);
    setValidation(requireJob || manual ? 'jobs' : 'fields');
    if (!rows.length) { setError('Nhập ít nhất một dòng công việc.'); return; }
    if (rows.some(item => Object.keys(planRowErrors(item, requireJob || manual)).length || workLocationError(item, locations, !locationsLoading && !locationError))) {
      setError('Kiểm tra các ô được đánh dấu trong bảng.'); return;
    }
    return rows.map(serializeGridRow);
  };
  const saveNew = async (sourceItems = items) => {
    if (!canCreate || previewing || (mode === 'file' && !sourceFile)) return;
    if (!title.trim() || !unit) { setError('Nhập tên kế hoạch và chọn đơn vị.'); return; }
    const rows = validItems(true, sourceItems);
    if (!rows) return;
    const message = 'Đã lưu kế hoạch.';
    const result = await run(async () => {
      try {
        return await fleetOperationsApi.uploadPlan({
          mode, title, clientRequestId: requestId, managementUnitId: unit, itemsJson: JSON.stringify(rows),
        }, mode === 'file' ? sourceFile : undefined);
      } catch (failure) {
        const detail = (failure as { response?: { data?: { error?: { line?: number; fieldErrors?: Record<string, string[]> } } } }).response?.data?.error;
        if (mode === 'file' && !detail?.line) planImportError(failure);
        if (detail?.line && detail.fieldErrors) setRejectedRow({ line: detail.line, fieldErrors: detail.fieldErrors });
        throw failure;
      }
    }, message);
    if (result) { navigate(`${plansPath}/${result.id}?mode=edit`, { state: { planNotice: result.displayCode ? `Đã lưu kế hoạch ${result.displayCode}.` : message } }); }
  };
  useEffect(() => {
    if (!creating || !canCreate || mode !== 'file' || !sourceFile || checkedFile !== sourceFile
      || attemptedFile.current === sourceFile || previewing || uploading || loading || locationsLoading || !title.trim() || !unit) return;
    if (locationError) { setError(locationError); return; }
    attemptedFile.current = sourceFile;
    void saveNew();
  }, [creating, canCreate, mode, sourceFile, checkedFile, previewing, uploading, loading, locationsLoading, locationError, title, unit]);
  const sendFromList = async (plan: WorkPlan) => {
    if (!canEdit || !plan.canEditDraft || uploading) return;
    const data = plan.itemsJson.map(item => serializeGridRow({ ...item, jobId: item.jobId || findPlanJob(item.title, jobs.current) }));
    if (!data.length || data.some(item => Object.keys(planRowErrors(item, true)).length)) {
      setError('Mở Sửa và kiểm tra hạng mục trước khi chạy kế hoạch.');
      setNotice('');
      return;
    }
    const result = await run(() => fleetOperationsApi.sendPlan(plan, data, ''), 'Đã gửi Trưởng cơ giới xác nhận.');
    if (result) refresh();
  };
  const saveExisting = async (send: boolean) => {
    if (!selected) return;
    const data = validItems(send);
    if (!data) return;
    if (send) {
      await run(() => fleetOperationsApi.sendPlan(selected, data, ''), 'Đã gửi Trưởng cơ giới xác nhận.');
    } else {
      await run(() => fleetOperationsApi.savePlanItems(selected, data, ''), 'Đã lưu kế hoạch.');
    }
  };
  const own = (id?: number | null) => refs.requestingUnits.some(unit => unit.id === id);
  const availableUnits = refs.planningUnits || [];
  const draftUnit = availableUnits.find(row => String(row.id) === unit);
  const canSave = editingDraft && selected?.canEditDraft && canEdit;
  const hasItemsToRun = (canSave ? items : selected?.itemsJson ?? []).some(hasPlanContent);
  const canReview = selected?.isMechanicalReviewer && canEdit;
  const change = (index: number, key: PlanField, value: string) => setItems(rows => padPlanItems(rows).map((item, i) => i === index ? setPlanCell(item, key, value, refs.jobs) : item));
  const grid = <>
    {manual && locationError && <p role="alert" className="text-sm text-rose-700">{locationError}</p>}
    {manual && !!locationUnitId && locationOptions?.unitId === locationUnitId && !locations.length &&
      <p role="status" className="text-sm text-slate-600">Chưa có lô/thửa đang hoạt động trong danh mục của đơn vị đã chọn.</p>}
    <WorkPlanGrid items={manual ? items.map(item => catalogPlanRow(item, refs.jobs, locations)) : items} jobs={refs.jobs}
      manual={manual} locations={locations} locationsLoading={locationsLoading} disabled={uploading} sourceFile={sourceFile} sourceSheet={sourceSheet} sourceUnitId={locationUnitId} rejectedRow={rejectedRow} validation={validation} onChange={rows => setItems(padPlanItems(rows))} changeCell={change} />
  </>;
  const columns: Column<WorkPlan>[] = [
    { key: 'createdAt', title: 'Ngày lập', render: row => planDate(row.createdAt && fleetLocalDay(row.createdAt)) },
    { key: 'planCode', title: 'ID kế hoạch', render: row => row.displayCode || '—' },
    { key: 'title', title: 'Kế hoạch', render: row => {
      const title = row.title.trim().replace(/\s+/g, ' ');
      const middle = Math.ceil(title.length / 2);
      const splitAt = title.lastIndexOf(' ', middle);
      if (title.length <= 34 || splitAt <= 0) return title;
      return <div><span className="md:block">{title.slice(0, splitAt)}</span>{' '}<span className="md:block">{title.slice(splitAt + 1)}</span></div>;
    } },
    { key: 'sender', title: 'Đơn vị lập', render: row => row.requestingEnterprise?.name || row.requestingUnit?.name },
    { key: 'executor', title: 'Đơn vị thực hiện', render: row => row.managementUnit?.name },
    { key: 'sourceFileName', title: 'File nguồn', render: row => row.sourceFileName || 'Nhập tay' },
    { key: 'items', title: 'Công việc', render: row => { const progress = planSchedule(row); return `${progress.completed}/${progress.total} hoàn thành`; } },
    { key: 'assignments', title: 'Lượt giao việc', render: row => row.batches.reduce((sum, batch) => sum + (batch.assignmentCount ?? 0), 0) },
    { key: 'timing', title: 'Thời hạn công việc', render: row => <span className={planSchedule(row).late ? 'font-semibold text-red-700' : 'text-emerald-800'}>{planTimingLabel(row)}</span> },
    { key: 'status', title: 'Trạng thái', render: row => planLabels[planStatus(row)] },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdUser={row.createdBy?.fullName}
      createdDate={row.createdAt && fleetLocalDay(row.createdAt)} updatedUser={row.updatedBy?.fullName}
      updatedDate={(row.lastEditedAt || row.updatedAt) && fleetLocalDay(row.lastEditedAt || row.updatedAt!)} /> },
    { key: 'actions', title: 'Tác vụ', render: row => {
      const detailPath = `${plansPath}/${row.id}`;
      const editable = canEdit && row.canEditDraft;
      return <>
        <TableRowActions viewTitle="Xem" onView={() => navigate(detailPath)}
          editTitle="Sửa" onEdit={editable ? () => navigate(detailPath + '?mode=edit') : undefined} />
        {editable && <Button size="sm" variant="outline" icon={<Play size={16} />} disabled={uploading || !row.itemsJson.some(hasPlanContent)}
          title={!row.itemsJson.some(hasPlanContent) ? 'Thêm ít nhất một hạng mục trước khi chạy kế hoạch.' : undefined}
          onClick={() => void sendFromList(row)}>Chạy kế hoạch</Button>}
      </>;
    } },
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
    const itemColumns: Column<PlanTableItem>[] = [
      { key: 'startDate', title: 'Ngày bắt đầu', render: row => planDate(row.startDate) },
      { key: 'expectedEndDate', title: 'Ngày hoàn thành', render: row => planDate(row.expectedEndDate) },
      { key: 'title', title: 'Hạng mục công việc' },
      { key: 'workLocation', title: 'Vị trí' },
      { key: 'outputUnit', title: 'ĐVT' },
      { key: 'targetQuantity', title: 'Khối lượng', align: 'right', render: row => row.targetQuantity ?? '—' },
      { key: 'notes', title: 'Ghi chú – Diễn giải' },
      { key: 'accepted', title: 'Lũy kế đã duyệt', align: 'right', render: ({ batch }) => batch?.acceptedQuantity ?? '—' },
      { key: 'status', title: 'Trạng thái', render: ({ batch }) => batch?.displayStatus === 'COMPLETED' ? 'Hoàn thành'
        : batch?.displayStatus === 'ASSIGNED' ? 'Đang thực hiện' : batch ? 'Chưa phân công' : '—' },
    ];
    return <DataTable title="Hạng mục kế hoạch" columns={itemColumns} data={rows} rowKey={row => row.key}
      primaryColumns={['startDate', 'expectedEndDate', 'title', 'workLocation', 'outputUnit', 'targetQuantity', 'accepted', 'status']}
      showSearch={false} showExport={false} useGlobalFilters={false} />;
  };
  const formId = 'work-plan-create';
  const pendingLocations = !manual && checkedFile && checkedFile === sourceFile && !locationsLoading && !locationError
    ? items.filter(item => hasPlanContent(item) && item.workLocation.trim() && item.workLocation.trim().length <= 191
      && !item.workLocationId && !matchingWorkLocations(item.workLocation, locations).length)
    : [];
  const proposedItems = items.map(item => pendingLocations.includes(item) ? { ...item, proposeWorkLocation: true } : item);
  const canSaveCorrections = !manual && !rejectedRow && checkedFile && checkedFile === sourceFile && !locationsLoading && !locationError
    && proposedItems.some(hasPlanContent) && proposedItems.filter(hasPlanContent)
      .every(item => !Object.keys(planRowErrors(item, true)).length && !workLocationError(item, locations, true));
  const canConfirmLocations = canSaveCorrections && pendingLocations.length > 0;
  if (creating) return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex items-center gap-3">
      <RecordActions back={plansPath} backLabel="Về danh sách kế hoạch"
        save={canCreate && manual ? { label: 'Lưu kế hoạch', form: formId, disabled: uploading || loading || !items.length } : undefined} />
      <h1 className="text-xl font-bold">Tạo kế hoạch đơn vị</h1>
    </header>
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {!canCreate ? <p role="alert">Cần quyền tạo kế hoạch.</p> : <form id={formId} onSubmit={event => { event.preventDefault(); if (manual) void saveNew(); }} className="min-w-0 space-y-4">
      <fieldset disabled={loading || uploading || previewing} className="grid min-w-0 items-end gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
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
          <select className={input} value={unit} required disabled={availableUnits.length === 1} onChange={event => {
              setUnit(event.target.value);
              if (manual) setItems(rows => rows.map(row => ({ ...row, workLocation: '', workLocationId: undefined })));
            }}>
            <option value="">Chọn đơn vị</option>
            {availableUnits.map(row => <option key={row.id} value={row.id}>{row.name} · {row.complexCode}</option>)}
          </select>
        </label>
        <div><Button type="button" variant="outline" disabled={!locationUnitId} onClick={() => void downloadTemplate()}>Tải file mẫu</Button></div>
        {mode === 'file' && <label className="min-w-0 text-sm font-semibold sm:col-span-2">Tệp kế hoạch
          <input type="file" accept=".xlsx" className={input} aria-describedby="plan-file-formats" disabled={!title.trim() || !unit}
            onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) { setCheckedFile(undefined); setSourceFile(file); } }} />
          <span id="plan-file-formats" className="mt-1 block text-xs font-normal text-slate-600">{!title.trim() || !unit ? 'Nhập tên kế hoạch và chọn đơn vị để tải lên.' : 'Excel .xlsx, tối đa 10 MB. Chỉ tự lưu nháp dữ liệu hợp lệ, không lưu tệp.'}</span>
        </label>}
        {draftUnit && <dl className="text-sm sm:col-span-2">
          <div><dt className="inline font-semibold">Trưởng cơ giới</dt><dd className="inline"> · {draftUnit.mechanicalHead?.fullName || 'Chưa phân công'}</dd></div>
          <div><dt className="inline font-semibold">Nhân sự kế hoạch</dt><dd className="inline"> · {draftUnit.planners.map(row => row.fullName).join(', ') || 'Chưa phân công'}</dd></div>
        </dl>}
      </fieldset>
      {!manual && (previewing || uploading) && <p role="status" className="text-sm text-slate-600">Đang xử lý tệp Excel…</p>}
      {items.length > 0 && (manual || !!error && checkedFile === sourceFile) && grid}
      {error && canConfirmLocations && <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-slate-700">Xác nhận để lưu kế hoạch và gửi vị trí mới chờ duyệt.</p>
        <Button type="button" disabled={uploading || previewing} onClick={() => void saveNew(proposedItems)}>Xác nhận lưu và gửi đề xuất</Button>
      </div>}
      {error && canSaveCorrections && !canConfirmLocations &&
        <Button type="button" disabled={uploading || previewing} onClick={() => void saveNew()}>Kiểm tra và lưu lại</Button>}
    </form>}
  </section>;
  const matchingPlans = invalidRange ? [] : rows;
  const counts = { DRAFT: 0, IN_REVIEW: 0, WORK_CREATED: 0, COMPLETED: 0 };
  for (const row of matchingPlans) counts[planStatus(row)] += 1;
  const changeListFilter = (key: keyof typeof planListFilters, value: string) => setListFilters(previous => ({ ...previous, [key]: value }));
  return <div className="min-w-0 space-y-3 pb-6">
    {!id && <><h1 className="sr-only">Kế hoạch đơn vị & nghiệm thu</h1>
      <WorkListToolbar dates={{ range, invalid: invalidRange, clearable: true, onChange: (key, value) => {
        setCustomRange(true);
        setListFilters(previous => ({ ...previous, fromDate, toDate, [key]: value }));
      } }}
        search={<WorkFilterText label="Tên kế hoạch" value={planTitle} onChange={value => changeListFilter('planTitle', value)} />}
        fields={<>
        <WorkFilterSelect label="Đơn vị thực hiện" ariaLabel="Đơn vị lọc kế hoạch" value={listUnit}
          options={listUnits} onChange={value => changeListFilter('unit', value)} allowCustomInput={false} />
        <WorkFilterStatus value={status} options={planLabels} onChange={value => changeListFilter('status', value)} />
        </>}
        onReset={() => { setListFilters(planListFilters); setCustomRange(false); }}
        actions={canCreate && <Link className="app-button inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white shadow-sm hover:bg-primary-dark" to={plansPath + '/tao-moi'}><Plus className="size-4" aria-hidden="true" />Tạo kế hoạch</Link>} />
      {invalidRange && <p role="alert" className="text-sm text-rose-700">Đến ngày phải từ ngày bắt đầu.</p>}
      {!customRange && <p className="text-xs text-slate-600">Năm {fromDate.slice(0, 4)} và kế hoạch cũ chưa hoàn thành</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
      <WorkListSummary selected={status} onSelect={value => changeListFilter('status', value)} loading={loading} cards={[
        { id: '', label: 'Tổng kế hoạch', count: error ? undefined : matchingPlans.length, tone: 'total' },
        { id: 'DRAFT', label: planLabels.DRAFT, count: error ? undefined : counts.DRAFT, tone: 'draft' },
        { id: 'IN_REVIEW', label: planLabels.IN_REVIEW, count: error ? undefined : counts.IN_REVIEW, tone: 'pending' },
        { id: 'WORK_CREATED', label: planLabels.WORK_CREATED, count: error ? undefined : counts.WORK_CREATED, tone: 'assigned' },
        { id: 'COMPLETED', label: planLabels.COMPLETED, count: error ? undefined : counts.COMPLETED, tone: 'completed' },
      ]} />
      <div ref={planTableRef} className="plan-excel-table"><DataTable title="Danh sách kế hoạch" data={status ? matchingPlans.filter(row => planStatus(row) === status) : matchingPlans} columns={columns}
        primaryColumns={['createdAt', 'planCode', 'title', 'executor', 'items', 'timing', 'status', 'actions']} compact isLoading={loading} showSearch={false} showExport={false} useGlobalFilters={false} /></div>
    </>}
    {id && <section aria-label="Chi tiết kế hoạch đơn vị" className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        <RecordActions back={plansPath} backLabel="Về danh sách kế hoạch" />
        <h1 className="min-w-0 break-words text-xl font-extrabold">{selected?.id === Number(id) ? selected.title : 'Chi tiết kế hoạch đơn vị'}</h1>
        {selected && selected.id === Number(id) && <div className="ml-auto flex flex-wrap gap-2">
          {selected.extractionStatus === 'READY' && own(selected.managementUnitId) && canUseScreen('workAssignments', 'create')
            && selected.batches.some(batch => !batch.closedAt && batch.displayStatus !== 'COMPLETED') &&
            <Link className={planLink} to={`/giao-cong-viec/them-trong-ngay?planId=${selected.id}`}
              state={{ assignmentBack: `${plansPath}/${selected.id}` }}>Giao việc</Link>}
          {canEdit && selected.canEditDraft && <Button variant="outline" icon={<Play size={16} />} disabled={uploading || loading || !hasItemsToRun}
            aria-describedby={!hasItemsToRun ? 'plan-empty-items' : undefined}
            onClick={() => editingDraft ? void saveExisting(true) : void sendFromList(selected)}>Chạy kế hoạch</Button>}
          {selected.extractionStatus === 'READY' && canUseScreen('workPlans') && <Button variant="outline" icon={<Download size={16} />}
            disabled={exportingAssignments} onClick={() => void downloadAssignments(selected)}>Tải dữ liệu kế hoạch</Button>}
        </div>}
      </header>
      {loading && <p role="status" className="rounded-xl border bg-white p-4">Đang tải kế hoạch…</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
      {error && !returning && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error}</p>}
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
              {(selected.hasSourceFile || selected.sourceUrl) && <Button variant="outline" onClick={() => void download()}>{selected.sourceUrl ? 'Mở kế hoạch / Drive' : 'Tải file nguồn'}</Button>}
              {selected.reviewNotes && <p className="whitespace-pre-wrap break-words text-slate-600">{selected.reviewNotes}</p>}
              {selected.extractedText && <details><summary className="cursor-pointer font-semibold">Xem nội dung tệp nguồn</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3">{selected.extractedText}</pre></details>}
            </div>
          </details>
        </div>
        <section className="space-y-3" aria-label="Hạng mục kế hoạch">
          <h2 className="font-bold">Hạng mục kế hoạch</h2>
          {canEdit && selected.canEditDraft && !hasItemsToRun && <p id="plan-empty-items" className="text-sm text-amber-800">Thêm ít nhất một hạng mục trước khi chạy kế hoạch.</p>}
          {canSave ? <>
            {selected.reviewNotes && <p className="rounded-lg bg-amber-50 p-3 text-sm">Lý do trả về: {selected.reviewNotes}</p>}
            {grid}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={uploading} onClick={() => void saveExisting(false)}>Lưu kế hoạch</Button>
            </div>
          </> : planItemsTable(selected)}
          {canReview && <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={uploading} onClick={() => { setReason(''); setError(''); setReturning(true); }}>Trả về chỉnh sửa</Button>
            <Button disabled={uploading} onClick={() => void run(() => fleetOperationsApi.reviewPlan(selected, selected.itemsJson, ''), 'Đã xác nhận kế hoạch. Các hạng mục đã sẵn sàng phân công.')}>Xác nhận kế hoạch</Button>
          </div>}
        </section>
      </>}
    </section>}
    <Modal isOpen={returning && !!selected} onClose={() => !uploading && setReturning(false)} title="Trả kế hoạch về chỉnh sửa">
      <form className="space-y-3" onSubmit={async e => {
        e.preventDefault();
        if (!selected || !reason.trim()) return;
        const message = 'Đã trả kế hoạch về người lập.';
        if (await run(() => fleetOperationsApi.returnPlan(selected, reason.trim()), message, false)) {
          setReturning(false);
          navigate(plansPath, { state: { planNotice: message } });
        }
      }}>
        <label className="block">Lý do trả về<textarea className={input} value={reason} maxLength={2000} required onChange={e => setReason(e.target.value)} /></label>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <Button type="submit" disabled={uploading || !reason.trim()}>Trả về chỉnh sửa</Button>
      </form>
    </Modal>
  </div>;
}
