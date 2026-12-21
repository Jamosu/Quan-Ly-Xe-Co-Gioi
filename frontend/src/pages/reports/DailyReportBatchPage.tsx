import { useEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent } from 'react';
import { ArrowLeft, Minus, Plus, Save } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { apiErrorMessage } from '../../api/apiError';
import { dailyReportsApi, type DiaryBatchInput, type DiaryDowntimeJob } from '../../api/dailyReportsApi';
import { Button } from '../../components/common/Button';
import { DiaryMeterInput } from '../../components/operations/DiaryMeterInput';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { dailyWorkTimeError, dailyWorkTimes } from '../../utils/dailyReportFields';
import { DAILY_DIARY_WORKFLOW, activityLabels, completeDiaryMeterPair, dailyFormComplete, dailyPayload, isSampleReportLeader, newDailyForm, reportToday, requiredDiaryMeasures, updateDailyIdle, validReportMonth, type DailyForm } from '../../utils/dailyReportForm';
import { validWorkDate, workDateRange, workMonthRange, workYearRange } from '../../utils/workDateRange';
import { readWorkRecordFilters } from '../../utils/workRecordFilters';
import { OperationSheet } from './OperationSheet';
import { clipboardTableRows } from './workPlanGridValues';
import './DailyReportBatchSheet.css';

const path = '/nhap-bao-cao-ngay';
const columns = ['STT', 'Ngày làm việc', 'Hạng mục công việc', 'Xe/MMTB', 'Tài xế', 'Vị trí', 'Đơn vị', 'Đội trưởng quản lý',
  'Giờ bắt đầu', 'Giờ kết thúc', 'Đồng hồ', 'Đồng hồ đầu', 'Đồng hồ cuối', 'Tổng giờ/km', 'Khối lượng thực tế', 'ĐVT',
  'Giờ thực tế', 'Giờ ngừng', 'Định mức', 'Nhiên liệu thực nhận (lít)', 'Ghi chú / Lý do xe ngừng', 'Nguyên nhân nhập bù'] as const;
const widths = [3.5, 7, 14, 12, 10, 10, 10, 11, 6, 6, 6, 7, 7, 7, 8, 5, 6, 6, 7, 8, 12, 12];
const sections = [
  { title: 'Giờ làm việc', start: 8, end: 10 },
  { title: 'Chỉ số đồng hồ giờ/km', start: 10, end: 14 },
  { title: 'Năng suất hoạt động', start: 14, end: 18 },
  { title: 'Quản trị nhiên liệu', start: 18, end: 20 },
];
const groups = columns.map((_, index) => sections.find(({ start, end }) => index >= start && index < end)?.title ?? '');
const sheetHead = <thead className="sheet-group-head">
  <tr>{columns.map((column, index) => {
    const group = sections.find(({ start, end }) => index >= start && index < end);
    return group ? index === group.start && <th key={group.title} colSpan={group.end - group.start}>{group.title}</th>
      : <th key={column} scope="col" rowSpan={2} className={index < 2 ? 'batch-sheet-frozen' : undefined}>{column}</th>;
  })}</tr>
  <tr>{columns.map((column, index) => groups[index] && <th key={column} scope="col">{column}</th>)}</tr>
</thead>;

type SheetInput = HTMLInputElement | HTMLTextAreaElement;
const pasteable = '[data-batch-field]:is(input,textarea):not(:read-only):not(:disabled)';
const columnOf = (cell: HTMLTableCellElement) =>
  [...(cell.parentElement as HTMLTableRowElement).cells].slice(0, cell.cellIndex).reduce((sum, item) => sum + item.colSpan, 0);
function inputAt(row: HTMLTableRowElement, column: number) {
  return [...row.cells].find(cell => columnOf(cell) === column)?.querySelector<SheetInput>(pasteable);
}
const changeZoom = (value: number, offset: number) => Math.max(50, Math.min(150, value + offset));
const displayDate = (date: string) => date.split('-').reverse().join('/');
const text = (value: string | number | null | undefined) => String(value ?? '');
const meterOrderMessage = 'Đồng hồ bắt đầu phải nhỏ hơn đồng hồ kết thúc.';
const invalidMeterOrder = (form: DailyForm) => form.meterStart !== '' && form.meterEnd !== '' && Number(form.meterStart) >= Number(form.meterEnd);
type BatchRow = { source: DiaryBatchInput; original: DailyForm; form: DailyForm; selected?: boolean; downtimeSourceAssignmentId?: number };
type SaveRequest = { rows: BatchRow[]; payload: ReturnType<typeof dailyPayload>[] };

function prepareRow(source: DiaryBatchInput): BatchRow {
  const date = source.reportDate.slice(0, 10);
  const { valuesJson: values } = source;
  const { workStartTime, workEndTime } = dailyWorkTimes(values);
  if (source.reportKind !== 'SCHEDULED') {
    const form: DailyForm = {
      ...newDailyForm(date.slice(0, 7), String(source.managementUnitId)),
      clientRequestId: source.clientRequestId, reportDate: date, workStartTime, workEndTime,
      assetKey: source.vehicleId ? 'VEHICLE:' + source.vehicleId : 'IMPLEMENT:' + source.implementId,
      activity: source.reportKind === 'ACTIVITY' ? source.activity || text(values.activity) : 'WORKING',
      activityReason: source.reason || text(values.activityReason), assignmentId: text(source.assignmentId),
      assignmentVersion: text(values.assignmentVersion), jobId: source.jobId, meterType: source.meterType,
      operatorName: text(values.operatorName), operatorEmployeeId: text(source.operatorEmployeeId),
      workLocation: text(values.workLocation), workLocationId: text(values.workLocationId), outputUnit: text(values.outputUnit),
      teamLeaderEmployeeId: isSampleReportLeader(values.teamLeaderName) ? '' : text(values.teamLeaderEmployeeId),
      supplementalAssetKey: text(values.supplementalAssetKey), workFenceId: text(values.workFenceId),
      meterChangeId: source.meterChangeId == null ? 'ORIGINAL' : String(source.meterChangeId),
      meterStart: text(values.meterStart), meterEnd: text(values.meterEnd), actualOutput: text(values.actualOutput),
      idleHours: text(values.idleHours), actualHours: text(values.actualHours), fuelRate: text(values.fuelRate),
      receivedFuel: text(values.receivedFuel), notes: text(values.notes), lateEntryReason: text(values.lateEntryReason),
    };
    return { source, original: form, form };
  }
  const { input } = source;
  const assetKey = input.vehicleId ? 'VEHICLE:' + input.vehicleId : 'IMPLEMENT:' + input.implementId;
  const form: DailyForm = {
    ...newDailyForm(date.slice(0, 7), String(source.managementUnitId)),
    workStartTime, workEndTime, reportDate: date, assignmentId: String(source.assignmentId),
    assignmentVersion: String(input.assignmentVersion), assetKey, jobId: input.jobId,
    operatorName: text(values.operatorName), workLocation: text(values.workLocation), workLocationId: text(values.workLocationId), outputUnit: text(values.outputUnit),
    teamLeaderEmployeeId: text(input.teamLeaderEmployeeId),
    supplementalAssetKey: values.supplementalAssetKey === assetKey ? '' : text(values.supplementalAssetKey),
    meterType: input.meterType, fuelRate: text(input.fuelRates[input.meterType]),
    idleHours: text(values.idleHours), actualHours: text(values.actualHours),
  };
  return { source, original: form, form };
}

const isDowntime = (row: BatchRow) => !!row.downtimeSourceAssignmentId || row.source.valuesJson.jobUsage === 'DOWNTIME';

function patchRow(row: BatchRow, fields: Partial<DailyForm>): BatchRow {
  let form = { ...row.form, ...fields };
  if (!isDowntime(row) && (fields.workStartTime !== undefined || fields.workEndTime !== undefined || fields.idleHours !== undefined))
    form = updateDailyIdle(form, form.idleHours);
  if (Object.keys(form).every(key => form[key as keyof DailyForm] === row.original[key as keyof DailyForm])) form = row.original;
  return { ...row, form, selected: undefined };
}

function entryError(row: BatchRow) {
  const { form } = row;
  if (isDowntime(row)) {
    if (!form.jobId) return 'Chọn mã xe nghỉ.';
    if (!form.teamLeaderEmployeeId) return 'Chọn đội trưởng quản lý.';
    return Number(form.idleHours) > 0 && Number(form.idleHours) <= 24 ? '' : 'Nhập số giờ không hoạt động lớn hơn 0 và không quá 24.';
  }
  if (form.activity !== 'WORKING') {
    return !dailyFormComplete(form, form.reportDate.slice(0, 7)) || form.receivedFuel === ''
      ? 'Nhập lý do xe không hoạt động và nhiên liệu thực nhận.' : '';
  }
  return (invalidMeterOrder(form) ? meterOrderMessage : '') ||
    (!completeDiaryMeterPair(form.meterStart, form.meterEnd) ? 'Để trống cả hai ô đồng hồ hoặc nhập đủ chỉ số đầu và cuối.' : '') ||
    dailyWorkTimeError(form.workStartTime, form.workEndTime) ||
    (!form.teamLeaderEmployeeId ? 'Chọn đội trưởng quản lý.' : '') ||
    (requiredDiaryMeasures.some(field => form[field] === '') ? 'Nhập đủ khối lượng, giờ ngừng và nhiên liệu thực nhận. Nhập 0 nếu thực tế bằng 0.' : '') ||
    (!dailyFormComplete(form, form.reportDate.slice(0, 7)) || Number(form.actualHours) <= 0 ? 'Kiểm tra giờ làm việc, đồng hồ, số liệu thực tế và đơn vị tính.' : '');
}

export function DailyReportBatchPage() {
  const navigate = useNavigate(), { state } = useLocation(), [params] = useSearchParams();
  const user = useAppStore(store => store.currentUser);
  const scope = useAppStore(store => [store.selectedKLH, store.selectedRegion, store.selectedManagementUnit].join(':'));
  const access = usePermissions(store => store.access);
  const draftOnly = access?.groupCode === 'A05';
  const canCreate = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '') && canUseScreen('dailyReports', 'create');
  const today = reportToday();
  const month = validReportMonth(params.get('month'));
  const day = params.get('day');
  const annual = !params.has('month') && !params.has('fromDate') && !params.has('toDate') && !validWorkDate(day);
  const { fromDate, toDate } = workDateRange(params, validWorkDate(day) ? { fromDate: day, toDate: day } : annual ? workYearRange(today) : workMonthRange(month));
  const query = params.toString();
  const backSearch = typeof state?.backSearch === 'string' && state.backSearch.startsWith('?') ? state.backSearch : query ? '?' + query : '';
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [downtimeJobs, setDowntimeJobs] = useState<DiaryDowntimeJob[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const [error, setError] = useState(''), [invalid, setInvalid] = useState(''), [saved, setSaved] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [retry, setRetry] = useState<SaveRequest | null>(null);
  const saving = useRef(false);
  const changed = rows.filter(row => row.selected ?? row.form !== row.original);
  const dirty = changed.length > 0 || busy || !!retry;

  useEffect(() => {
    if (!canCreate || fromDate > toDate) return;
    const controller = new AbortController();
    const filters = new URLSearchParams(query);
    async function load() {
      setLoading(true); setError(''); setInvalid('');
      const limit = 200;
      const loaded = new Map<string, BatchRow>();
      for (let page = 1; !controller.signal.aborted; page++) {
        const result = await dailyReportsApi.scheduledBatch({
          ...readWorkRecordFilters(filters), workCode: filters.get('workCode')?.trim() || undefined,
          fromDate, toDate, includeUnfinished: annual ? '1' : undefined,
          status: filters.get('status') === 'LATE_ENTRY' ? 'LATE_ENTRY' : undefined,
          managementUnitId: Number(filters.get('unit')) || undefined, page, limit,
        }, controller.signal);
        if (page === 1 && !controller.signal.aborted) setDowntimeJobs(result.downtimeJobs ?? []);
        for (const source of result.items) loaded.set(source.reportKind + ':' + source.id + ':' + source.reportDate, prepareRow(source));
        if (page * limit >= result.total || result.items.length < limit) break;
      }
      if (!controller.signal.aborted) setRows([...loaded.values()]);
    }
    void load().catch(cause => { if (!controller.signal.aborted) { setRows([]); setError(apiErrorMessage(cause)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [canCreate, scope, annual, fromDate, toDate, query, revision]);

  useEffect(() => {
    const refresh = () => {
      if (saving.current || retry) return;
      if (!dirty || window.confirm('Tải lại danh sách và bỏ số liệu đang nhập?')) setRevision(value => value + 1);
    };
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('thaco_refresh_current_page', refresh);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('thaco_refresh_current_page', refresh);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [dirty, retry]);

  const patch = (id: string, fields: Partial<DailyForm>) => {
    setError(''); setInvalid('');
    setRows(current => current.map(row => row.form.clientRequestId === id ? patchRow(row, fields) : row));
  };

  const onSheetKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey && ['+', '=', '-', '0'].includes(event.key)) {
      event.preventDefault();
      setZoom(value => event.key === '0' ? 100 : changeZoom(value, event.key === '-' ? -10 : 10));
      return;
    }
    const target = event.target;
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(target instanceof HTMLInputElement) || !target.matches(pasteable)) return;
    const cell = target.closest('td');
    let row = cell?.parentElement as HTMLTableRowElement | null;
    if (!cell || !row) return;
    const column = columnOf(cell);
    while (row) {
      row = (event.shiftKey ? row.previousElementSibling : row.nextElementSibling) as HTMLTableRowElement | null;
      const next = row && inputAt(row, column);
      if (!next?.getClientRects().length) continue;
      event.preventDefault();
      next.focus();
      next.select();
      break;
    }
  };

  const pasteCells = (event: ClipboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    const cell = target.closest('td');
    const row = cell?.parentElement as HTMLTableRowElement | null;
    if (!cell || !row || !target.matches(pasteable)) return;
    const block = clipboardTableRows(event.clipboardData.getData('text/plain'));
    if (block.length < 2 && (block[0]?.length ?? 0) < 2) return;
    event.preventDefault();

    const sheetRows = (row.parentElement as HTMLTableSectionElement).rows;
    const firstRow = row.sectionRowIndex;
    const firstColumn = columnOf(cell);
    if (firstRow + block.length > sheetRows.length || block.some(line => firstColumn + line.length > columns.length)) {
      setError('Vùng dán vượt ngoài bảng. Chọn lại ô bắt đầu hoặc vùng dữ liệu trong Excel.');
      return;
    }
    const edits = new Map<string, Partial<DailyForm>>();
    for (const [offset, line] of block.entries()) {
      const index = firstRow + offset;
      const fields: Partial<DailyForm> = {};
      for (const [position, raw] of line.entries()) {
        const column = firstColumn + position;
        const input = inputAt(sheetRows[index], column);
        if (!input) continue;
        const field = input.dataset.batchField as keyof DailyForm;
        let value = field === 'notes' || field === 'activityReason' || field === 'lateEntryReason' ? raw : raw.trim();
        if (input.type === 'number') value = value.replace(',', '.');
        if (field === 'workStartTime' || field === 'workEndTime') value = value.replace(/^(\d):/, '0$1:');
        const numeric = Number(value);
        if ((input.type === 'number' && value && (!/^\d*(?:\.\d+)?$/.test(value) || !Number.isFinite(numeric) || (input instanceof HTMLInputElement && input.max && numeric > Number(input.max)))) ||
          (input.maxLength >= 0 && value.length > input.maxLength) ||
          ((field === 'workStartTime' || field === 'workEndTime') && value && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))) {
          setError(`Dòng ${index + 1} · ${columns[column]}: Giá trị dán không hợp lệ.`);
          return;
        }
        if (value !== input.value) Object.assign(fields, { [field]: value });
      }
      if (Object.keys(fields).length) edits.set(rows[index].form.clientRequestId, fields);
    }
    setError(''); setInvalid('');
    setRows(current => current.map(row => {
      const fields = edits.get(row.form.clientRequestId);
      return fields ? patchRow(row, fields) : row;
    }));
  };

  const addDowntime = (row: BatchRow) => {
    const assignmentId = row.source.assignmentId;
    if (!assignmentId) return;
    const form = {
      ...newDailyForm(row.form.reportDate.slice(0, 7), row.form.managementUnitId),
      reportDate: row.form.reportDate, assignmentVersion: row.form.assignmentVersion,
      assetKey: row.original.assetKey, operatorName: row.original.operatorName, workLocation: row.original.workLocation, workLocationId: row.original.workLocationId,
      teamLeaderEmployeeId: row.form.teamLeaderEmployeeId, meterType: row.original.meterType, outputUnit: 'h',
    };
    setRows(current => current.flatMap(item => item === row
      ? [item, { source: item.source, form, original: form, downtimeSourceAssignmentId: assignmentId }] : [item]));
  };

  const flagRow = (row: BatchRow, message: string) => {
    setError(`${displayDate(row.form.reportDate)} · ${row.source.valuesJson.assignmentTitle || row.source.valuesJson.jobName} — ${message}`);
    setInvalid(row.form.clientRequestId);
  };

  const save = async () => {
    if (!canCreate || saving.current || loading || !changed.length) return;
    if (!retry) {
      const invalidRow = changed.find(row => entryError(row));
      if (invalidRow) { flagRow(invalidRow, entryError(invalidRow)); return; }
    }
    const request = retry ?? { rows: changed, payload: changed.map(({ form, source, downtimeSourceAssignmentId }) => ({
      ...dailyPayload(form, !draftOnly, source.reportKind === 'SCHEDULED' || downtimeSourceAssignmentId ? undefined : source.version),
      ...(downtimeSourceAssignmentId ? { downtimeSourceAssignmentId, assignmentVersion: Number(form.assignmentVersion) }
        : source.reportKind === 'SCHEDULED' ? {} : {
        reportId: source.id, assignmentVersion: form.assignmentVersion ? Number(form.assignmentVersion) : undefined,
      }),
    })) };
    saving.current = true; setBusy(true); setError(''); setInvalid('');
    try {
      const result = await dailyReportsApi.saveScheduledBatch(request.payload);
      const completed = new Set(request.rows.map(row => row.form.clientRequestId));
      setRows(current => current.filter(row => !completed.has(row.form.clientRequestId)));
      setSaved(count => count + result.length);
      setRetry(null);
      window.dispatchEvent(new Event('operational-data-updated'));
    } catch (cause) {
      const response = (cause as { response?: { status: number; data?: { error?: { line?: number } } } })?.response;
      const line = response?.data?.error?.line;
      const invalidRow = line ? request.rows[line - 1] : undefined;
      if (invalidRow) flagRow(invalidRow, apiErrorMessage(cause).replace(/^Dòng \d+:\s*/, ''));
      else setError(apiErrorMessage(cause));
      setRetry(!response || response.status >= 500 || response.status === 408 ? request : null);
    } finally {
      saving.current = false; setBusy(false);
    }
  };

  if (!canCreate) return <p role={access ? 'alert' : 'status'}>{access ? 'Bạn không có quyền nhập nhật ký.' : 'Đang tải quyền nhập nhật ký…'}</p>;
  const locked = busy || !!retry;
  return <div className="min-w-0 space-y-3 pb-6">
    <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-white p-2">
      <Button type="button" variant="outline" aria-label="Quay lại danh sách" className="min-h-11 min-w-11 px-2"
        icon={<ArrowLeft className="size-4" aria-hidden="true" />} disabled={busy}
        onClick={() => { if (!dirty || window.confirm('Quay lại danh sách và bỏ số liệu chưa lưu?')) navigate(path + backSearch); }} />
      <h1 className="min-w-0 flex-1 text-xl font-bold">Nhập nhật ký hàng loạt</h1>
      <Button type="button" className="min-h-11" disabled={loading || busy || !changed.length} onClick={() => void save()}
        icon={<Save className="size-4" aria-hidden="true" />}>
        {busy ? 'Đang lưu…' : retry ? 'Thử lại lượt lưu' : draftOnly ? 'Lưu nháp toàn bộ' : DAILY_DIARY_WORKFLOW.staffDirectCompletion ? 'Lưu toàn bộ' : 'Gửi toàn bộ'}
      </Button>
    </header>
    {fromDate > toDate ? <p role="alert">Đến ngày phải từ ngày bắt đầu.</p> : loading ? <p role="status">Đang tải công việc chờ nhập nhật ký…</p> : <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
        <p>{displayDate(fromDate)} – {displayDate(toDate)}{annual && ' · Gồm công việc cũ còn chờ nhập'}</p>
        <p>{rows.length} dòng chờ nhập · {changed.length} dòng sẽ lưu</p>
      </div>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {retry && <p role="status" className="text-sm text-amber-800">Chưa nhận được kết quả lưu. Bấm Thử lại lượt lưu để gửi lại cùng yêu cầu.</p>}
      {saved > 0 && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Đã lưu {saved} nhật ký.</p>}
      {!rows.length && !error && <p>Không còn nhật ký chờ nhập trong phạm vi đã chọn.</p>}
      {!!rows.length && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-600">Bấm vào ô để nhập hoặc dán vùng ô từ Excel. Tab sang ô kế tiếp, Enter xuống dòng. Có thể để trống cả hai ô đồng hồ.</p>
          <div role="group" aria-label="Thu phóng bảng" className="hidden items-center gap-1 md:flex">
            <Button variant="outline" size="sm" aria-label="Thu nhỏ bảng" disabled={zoom <= 50} onClick={() => setZoom(value => changeZoom(value, -10))} icon={<Minus className="size-3.5" />} />
            <output aria-label="Tỷ lệ thu phóng" className="w-10 text-center text-xs font-semibold">{zoom}%</output>
            <Button variant="outline" size="sm" aria-label="Phóng to bảng" disabled={zoom >= 150} onClick={() => setZoom(value => changeZoom(value, 10))} icon={<Plus className="size-3.5" />} />
            <Button variant="ghost" size="sm" onClick={() => setZoom(100)}>100%</Button>
          </div>
        </div>
        <fieldset className="daily-batch-sheet min-w-0" disabled={locked} onKeyDown={onSheetKey} onPasteCapture={pasteCells} style={{ '--batch-zoom': zoom / 100 } as CSSProperties}>
          <OperationSheet editable label="Bảng nhập nhật ký hàng loạt" columns={columns} widths={widths} head={sheetHead} groups={groups}>
            {rows.map((row, index) => {
              const { source, form, original, selected, downtimeSourceAssignmentId } = row;
              const values = source.valuesJson, label = (field: string) => `${field} dòng ${index + 1}`;
              const schedule = source.reportKind === 'SCHEDULED';
              const activity = source.reportKind === 'ACTIVITY';
              const downtime = isDowntime(row);
              const leaders = (schedule ? source.input.teamLeaders : source.teamLeaders) ?? [];
              const fuelRate = schedule ? source.input.fuelRates[form.meterType] : null;
              const edit = (fields: Partial<DailyForm>) => patch(form.clientRequestId, fields);
              const number = (key: typeof requiredDiaryMeasures[number] | 'actualHours' | 'fuelRate', field: string) =>
                <input type="number" min="0" max={key === 'idleHours' || key === 'actualHours' ? 24 : undefined} step="any"
                  data-batch-field={key} aria-label={label(field)} value={form[key]} readOnly={key === 'fuelRate' && fuelRate != null}
                  onChange={event => edit({ [key]: event.target.value })} />;
              const clock = (key: 'workStartTime' | 'workEndTime', field: string) =>
                <input data-batch-field={key} aria-label={label(field)} value={form[key]} placeholder="HH:mm" maxLength={5} onChange={event => edit({ [key]: event.target.value })} />;
              const meterTotal = form.meterStart !== '' && form.meterEnd !== '' ? Number(form.meterEnd) - Number(form.meterStart) : null;
              const isInvalid = invalid === form.clientRequestId;
              const wrongMeterOrder = invalidMeterOrder(form);
              const meterErrorId = `diary-meter-error-${form.clientRequestId}`;
              return <tr key={form.clientRequestId} aria-label={label('Nhật ký')} data-invalid={isInvalid || undefined}>
                <th scope="row" className="batch-sheet-frozen text-center" data-label="Chọn lưu"><label className="inline-flex items-center gap-1"><input type="checkbox" className="size-4 accent-emerald-700"
                  aria-label={label('Lưu nhật ký')} checked={selected ?? form !== original} onChange={event => {
                    const checked = event.target.checked;
                    setRows(current => current.map(row => row.form.clientRequestId === form.clientRequestId ? { ...row, selected: checked } : row));
                  }} />{index + 1}</label></th>
                <td className="batch-sheet-frozen operation-sheet-value">{displayDate(form.reportDate)}</td>
                <td className="operation-sheet-value">{downtimeSourceAssignmentId ? <>
                  <select aria-label={label('Mã xe nghỉ')} value={form.jobId} onChange={event => edit({ jobId: event.target.value })}>
                    <option value="">Chọn mã xe nghỉ</option>
                    {downtimeJobs.map(job => <option key={job.id} value={job.id}>{job.code} · {job.name}</option>)}
                  </select>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setRows(current => current.filter(item => item !== row))}>Bỏ dòng nghỉ</Button>
                </> : <>
                  <strong>{values.assignmentTitle || values.jobName || activityLabels[form.activity]}</strong>
                  <span className="block text-xs">{source.workCode || (!schedule && source.displayCode)}</span>
                  {!downtime && source.assignmentId && form.assignmentVersion && downtimeJobs.length > 0 &&
                    <Button type="button" variant="ghost" size="sm" onClick={() => addDowntime(row)}>Thêm dòng xe nghỉ</Button>}
                </>}</td>
                <td className="operation-sheet-value">{values.equipmentCode} · {values.equipmentName}
                  {form.supplementalAssetKey && <span className="block text-xs">Kèm {values.supplementalAssetCode} · {values.supplementalAssetName}</span>}</td>
                <td className="operation-sheet-value">{values.operatorName}</td>
                <td className="operation-sheet-value">{values.workLocation}</td>
                <td className="operation-sheet-value">{values.unitName}</td>
                {activity && <td colSpan={12} data-label="Tình trạng hoạt động" className="operation-sheet-value">Tình trạng xe không hoạt động</td>}
                {!activity && <>{original.teamLeaderEmployeeId ? <td className="operation-sheet-value">{values.teamLeaderName}</td> :
                  <td><select aria-label={label('Đội trưởng quản lý')} value={form.teamLeaderEmployeeId} onChange={event => edit({ teamLeaderEmployeeId: event.target.value })}>
                    <option value="">{leaders.length ? 'Chọn đội trưởng' : 'Chưa có đội trưởng'}</option>
                    {leaders.map(leader => <option key={leader.id} value={leader.id}>{leader.fullName}</option>)}
                  </select></td>}
                {downtime ? <><td colSpan={9} /><td data-invalid={isInvalid || undefined}>{number('idleHours', 'Số giờ không hoạt động')}</td><td /></> : <>
                <td data-invalid={isInvalid || undefined}>{clock('workStartTime', 'Giờ bắt đầu')}</td>
                <td>{clock('workEndTime', 'Giờ kết thúc')}</td>
                <td><select aria-label={label('Loại đồng hồ')} disabled={!schedule} value={form.meterType} onChange={event => {
                  const meterType = event.target.value as DailyForm['meterType'];
                  edit({ meterType, fuelRate: schedule ? text(source.input.fuelRates[meterType]) : form.fuelRate });
                }}><option value="HOURS">Giờ máy</option><option value="KM">Km</option></select></td>
                <td className={wrongMeterOrder ? 'bg-rose-50' : undefined}><DiaryMeterInput data-batch-field="meterStart" aria-label={label('Đồng hồ đầu')} value={form.meterStart}
                  aria-describedby={wrongMeterOrder ? meterErrorId : undefined}
                  onValueChange={meterStart => edit({ meterStart })} /></td>
                <td className={wrongMeterOrder ? 'bg-rose-50' : undefined}><DiaryMeterInput data-batch-field="meterEnd" aria-label={label('Đồng hồ cuối')} value={form.meterEnd}
                  aria-describedby={wrongMeterOrder ? meterErrorId : undefined}
                  onValueChange={meterEnd => edit({ meterEnd })} />
                  {wrongMeterOrder && <p id={meterErrorId} className="px-2 pb-2 text-xs text-rose-800">{meterOrderMessage}</p>}</td>
                <td className="operation-sheet-value">{meterTotal != null && meterTotal > 0 ? Number(meterTotal.toFixed(6)) : '—'}</td>
                <td>{number('actualOutput', 'Khối lượng thực tế')}</td>
                {values.outputUnit ? <td className="operation-sheet-value">{values.outputUnit}</td> : <td><input data-batch-field="outputUnit" aria-label={label('ĐVT')} maxLength={191} value={form.outputUnit} onChange={event => edit({ outputUnit: event.target.value })} /></td>}
                <td>{number('actualHours', 'Giờ thực tế')}</td>
                <td>{number('idleHours', 'Giờ ngừng')}</td>
                <td>{number('fuelRate', 'Định mức')}</td></>}</>}
                <td>{!downtime && number('receivedFuel', 'Nhiên liệu thực nhận')}</td>
                <td><textarea data-batch-field={activity ? 'activityReason' : 'notes'} aria-label={label(activity ? 'Lý do xe ngừng' : 'Ghi chú')} rows={1} maxLength={2000}
                  value={activity ? form.activityReason : form.notes} onChange={event => edit(activity ? { activityReason: event.target.value } : { notes: event.target.value })} /></td>
                <td><textarea data-batch-field="lateEntryReason" aria-label={label('Nguyên nhân nhập bù')} rows={1} maxLength={2000} value={form.lateEntryReason} onChange={event => edit({ lateEntryReason: event.target.value })} /></td>
              </tr>;
            })}
          </OperationSheet>
        </fieldset>
      </>}
    </>}
  </div>;
}
