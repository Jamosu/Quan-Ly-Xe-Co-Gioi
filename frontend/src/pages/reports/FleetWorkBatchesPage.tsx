import { OpenRecordAction } from '../../components/operations/OpenRecordAction';
import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fleetWorkApi, FleetWorkBatch, FleetWorkContext } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, useHeaderUnitFilterOnly } from '../../store/usePermissions';
import { Button } from '../../components/common/Button';
import { RecordActions } from '../../components/operations/RecordActions';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Badge } from '../../components/common/Badge';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { OperationSheet } from './OperationSheet';
import { reportToday, WORK_DIARY_STATUSES as statuses } from '../../utils/dailyReportForm';

const batchesPath = '/giao-cong-viec/dot-cong-viec';
const plansPath = '/ke-hoach-xi-nghiep';
const link = 'font-semibold text-emerald-800 underline underline-offset-2';
const positiveId = (value: string | null) => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
};
const input = 'mt-1 min-h-11 w-full rounded-xl border px-3 py-2 text-base sm:text-sm';
type BatchDetail = Awaited<ReturnType<typeof fleetWorkApi.batch>>;
const emptyContext: FleetWorkContext = { units: [], jobs: [], assets: [], drivers: [] };
const initial = (unit: string) => ({ clientRequestId: crypto.randomUUID(), managementUnitId: unit, title: '', planReference: '', jobId: '', workLocation: '', targetQuantity: '', outputUnit: '', startDate: reportToday(), expectedEndDate: '' });
const number = (value: number | null) => value == null ? '—' : value.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const batchDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Bangkok' });
const batchUpdatedAt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
const completionPercent = (value: number | null) => value == null ? '—'
  : new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 2 }).format(value / 100);
const unitLabel = (name?: string, complex?: string) => name
  ? <><span className="block">{name}</span>{complex && <span className="block text-xs text-slate-600">{complex}</span>}</>
  : complex || '—';
export function FleetWorkBatchesPage() {
  const navigate = useNavigate(), [params, setParams] = useSearchParams();
  const planId = positiveId(params.get('planId'));
  const selectedId = positiveId(params.get('id'));
  const canViewPlans = canUseScreen('workPlans');
  const selectBatch = (id?: number) => {
    const next = new URLSearchParams(params);
    if (id) next.set('id', String(id)); else next.delete('id');
    setParams(next, { replace: true });
  };
  const complexNames = new Map(useScopeCatalog('COMPLEX')?.map(item => [item.code, item.name]));
  const complexName = (code?: string | null) => code ? complexNames.get(code) || code : undefined;
  const senderLabel = (row: FleetWorkBatch) => {
    if (!row.plan) return 'Tạo trực tiếp';
    const { requestingEnterprise: enterprise, requestingUnit: unit } = row.plan;
    return enterprise ? unitLabel(enterprise.name, complexNames.get(enterprise.parentCode || '') || enterprise.parentName || enterprise.parentCode || undefined)
      : unitLabel(unit?.name, complexName(unit?.complexCode));
  };
  const executorLabel = (row: FleetWorkBatch) => unitLabel(row.managementUnit?.name, complexName(row.managementUnit?.complexCode));
  const headerUnitOnly = useHeaderUnitFilterOnly();
  const [unitFilter, setUnit] = useState(''), [rows, setRows] = useState<FleetWorkBatch[]>([]), [refs, setRefs] = useState(emptyContext);
  const unit = headerUnitOnly ? '' : unitFilter;
  const [revision, setRevision] = useState(0), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [form, setForm] = useState<ReturnType<typeof initial> | null>(null), [detail, setDetail] = useState<BatchDetail | null>(null);
  const [endDate, setEndDate] = useState(reportToday()), [busy, setBusy] = useState(false), [formError, setFormError] = useState(''), [reason, setReason] = useState('');
  const refresh = useCallback((event?: Event) => { if ((event as CustomEvent)?.detail?.scopeChanged) setUnit(''); setRevision(value => value + 1); }, []);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(''); setRows([]);
    const start = new Date(`${reportToday()}T00:00:00`), end = new Date(start.getTime() + 86400000);
    Promise.all([fleetWorkApi.batches(Number(unit) || undefined, controller.signal, undefined, planId), canUseScreen('workAssignments', 'view') ? fleetWorkApi.context({ startAt: start.toISOString(), endAt: end.toISOString() }, controller.signal) : fleetOperationsApi.planContext().then(context => ({ units: context.executingUnits, jobs: context.jobs, assets: [], drivers: [] }))]).then(([data, context]) => { if (!controller.signal.aborted) { setRows(data); setRefs(context); } })
      .catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [unit, revision, planId]);
  useEffect(() => {
    setDetail(null); setFormError(''); setReason('');
    if (!selectedId) return;
    const controller = new AbortController();
    fleetWorkApi.batch(selectedId, controller.signal).then(row => { if (!controller.signal.aborted) setDetail(row); }).catch(e => { if (!controller.signal.aborted) setFormError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [selectedId, revision]);
  const openCreate = () => {
    const headerUnit = useAppStore.getState().selectedManagementUnit;
    const selectedUnit = headerUnitOnly && refs.units.some(row => String(row.id) === headerUnit) ? headerUnit : '';
    setForm(initial(unit || selectedUnit || (refs.units.length === 1 ? String(refs.units[0].id) : '')));
    setFormError('');
  };
  const create = async () => {
    if (!form) return;
    if (!form.managementUnitId || !form.title.trim() || !form.jobId || !form.workLocation.trim() || !form.outputUnit.trim() || form.targetQuantity === '' || Number(form.targetQuantity) < 0 || !Number.isFinite(Number(form.targetQuantity))) { setFormError('Nhập đủ đơn vị, tên đợt, công việc, địa điểm, khối lượng kế hoạch và ĐVT.'); return; }
    setBusy(true); setFormError('');
    try { await fleetWorkApi.createBatch({ ...form, managementUnitId: Number(form.managementUnitId), targetQuantity: Number(form.targetQuantity), expectedEndDate: form.expectedEndDate || undefined }); setForm(null); setNotice('Đã tạo đợt. Giao nhiều việc từ tab Phân công trong ngày.'); refresh(); }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const closeBatch = async () => {
    if (!detail || !reason.trim()) { setFormError('Nhập lý do kết thúc hoặc mở lại đợt.'); return; }
    setBusy(true); setFormError('');
    try { await fleetWorkApi.closeBatch(detail, !detail.closedAt, reason.trim(), detail.closedAt ? undefined : endDate); refresh(); setNotice(detail.closedAt ? 'Đã mở lại đợt.' : 'Đã kết thúc đợt.'); }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const columns: Column<FleetWorkBatch>[] = [
    { key: 'planCode', title: 'ID kế hoạch', render: row => row.plan?.displayCode || '—' },
    { key: 'batchCode', title: 'ID đợt', render: row => row.displayCode || '—' },
    { key: 'title', title: 'Đợt công việc', render: row => <span className="font-semibold">{row.title}</span> },
    { key: 'plan', title: 'Căn cứ kế hoạch / Hạng mục', render: row => row.planReference || 'Trưởng Cơ giới XN tạo trực tiếp' },
    { key: 'sender', title: 'KLH / Xí nghiệp giao', render: senderLabel },
    { key: 'unit', title: 'Đơn vị thực hiện', render: executorLabel },
    { key: 'location', title: 'Địa điểm', render: row => row.workLocation },
    { key: 'target', title: 'Kế hoạch đợt', render: row => `${number(row.targetQuantity)} ${row.outputUnit}` },
    { key: 'accepted', title: 'Đã duyệt / Lũy kế', render: row => `${number(row.acceptedQuantity)} ${row.outputUnit}` },
    { key: 'progress', title: '% hoàn thành', render: row => <strong className="tabular-nums text-emerald-800">{completionPercent(row.progress)}</strong> },
    { key: 'pending', title: 'Chờ duyệt', render: row => `${number(row.pendingQuantity)} ${row.outputUnit}` },
    { key: 'remaining', title: 'Còn lại', render: row => `${number(row.remainingQuantity)} ${row.outputUnit}` },
    { key: 'hours', title: 'Giờ đã duyệt / Ngày làm việc', render: row => `${number(row.acceptedHours ?? 0)} giờ / ${row.workingDays ?? 0} ngày` },
    { key: 'productivity', title: 'Năng suất', render: row => row.productivity == null ? '—' : `${number(row.productivity)} ${row.outputUnit}/giờ` },
    { key: 'fuel', title: 'Nhiên liệu định mức / Được cấp', render: row => `${number(row.standardFuel)} / ${number(row.receivedFuel)} lít` },
    { key: 'createdAt', title: 'Ngày tạo', render: row => row.createdAt ? batchDate.format(new Date(row.createdAt)) : '—' },
    { key: 'updatedAt', title: 'Cập nhật gần nhất', render: row => row.updatedAt ? batchUpdatedAt.format(new Date(row.updatedAt)) : '—' },
    { key: 'status', title: 'Trạng thái', render: row => <Badge variant={row.closedAt ? 'gray' : 'green'}>{row.closedAt ? 'Đã kết thúc' : 'Đang thực hiện'}</Badge> },
    { key: 'actions', title: 'Tác vụ', render: row => <>
      <Button size="sm" variant="outline" onClick={() => selectBatch(row.id)}>Chi tiết lũy kế</Button>
      {row.planId && canViewPlans && <OpenRecordAction kind="plan" to={plansPath + '/' + row.planId} />}
    </> },
  ];
  const summaryFields: ReadonlyArray<readonly [string, ReactNode]> = detail ? [
    ['ID kế hoạch', detail.plan?.displayCode], ['ID đợt', detail.displayCode],
    ['Kế hoạch', `${number(detail.targetQuantity)} ${detail.outputUnit}`],
    ['Lũy kế đã duyệt', `${number(detail.acceptedQuantity)} ${detail.outputUnit}`], ['% hoàn thành', completionPercent(detail.progress)],
    ['Chờ duyệt', `${number(detail.pendingQuantity)} ${detail.outputUnit}`],
    ['Phần còn lại', `${number(detail.remainingQuantity)} ${detail.outputUnit}`],
    ...(detail.planId && canViewPlans
      ? [['Tác vụ', <OpenRecordAction kind="plan" to={plansPath + '/' + detail.planId} />] as const] : []),
  ] : [];
  if (selectedId) return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex flex-wrap items-center gap-3">
      <RecordActions back={() => { if (!busy) selectBatch(); }} backLabel="Về danh sách đợt" />
      <h1 className="min-w-0 break-words text-xl font-bold">{detail?.title || 'Chi tiết đợt công việc'}</h1>
    </header>
      <div className="space-y-4">{formError && <p role="alert" className="text-rose-800">{formError}</p>}{detail ? <>
        <ResponsiveTable aria-label="Khối lượng của đợt" paginate={false} sortable={false} showColumnTabs={false}
          primaryColumns={summaryFields.map((_, index) => index)}>
          <thead><tr>{summaryFields.map(([label]) => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody><tr>{summaryFields.map(([label, value]) => <td key={label}>{value ?? '—'}</td>)}</tr></tbody>
        </ResponsiveTable>
        <details className="rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer font-semibold">Thông tin bổ sung</summary>
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">{([
            ['KLH / Xí nghiệp giao', senderLabel(detail)], ['Đơn vị thực hiện', executorLabel(detail)], ['Địa điểm', detail.workLocation],
            ['Căn cứ', detail.planReference || 'Trưởng Cơ giới XN tạo trực tiếp'], ['Giờ đã duyệt', `${number(detail.acceptedHours ?? 0)} giờ`],
            ['Ngày làm việc', String(detail.workingDays ?? 0)], ['Nhiên liệu định mức / Được cấp', `${number(detail.standardFuel)} / ${number(detail.receivedFuel)} lít`],
            ['Ghi chú – Diễn giải', detail.notes || '—'],
          ] as const).map(([key, value]) => <div key={key} className="break-words"><dt className="text-slate-600">{key}</dt><dd>{value}</dd></div>)}</dl>
        </details>
        <details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">Công việc và nhật ký ({detail.assignments.length})</summary>
          <div className="mt-3">{detail.assignments.length ?
            <OperationSheet label="Công việc và nhật ký của đợt" columns={[
              'ID công việc', 'ID nhật ký', 'Ngày làm việc', 'Hạng mục', 'Xe/MMTB', 'Tài xế',
              'Khối lượng', 'Nhiên liệu định mức / cấp (lít)', 'Trạng thái', 'Lũy kế', 'Tác vụ',
            ]}>
              {detail.assignments.flatMap(task => (task.dailyReports.length ? task.dailyReports : [null]).map(report => <tr key={task.id + ':' + (report?.id ?? 0)}>
                {[
                  task.displayCode, report?.displayCode,
                  batchDate.format(new Date(report?.reportDate ?? task.startAt)), task.title + (task.continuationOfId ? ' · Tiếp tục công việc' : ''),
                  task.snapshotJson.assetCode, task.snapshotJson.driverName,
                  report && [report.valuesJson.actualOutput ?? '—', report.valuesJson.outputUnit].join(' '),
                  report && `${report.valuesJson.standardFuel ?? '—'} / ${report.valuesJson.receivedFuel ?? '—'}`,
                  report ? statuses[report.status] || report.status : 'Chưa nhập',
                  report ? report.status === 'ACCEPTED' ? 'Đã cộng' : 'Chưa cộng' : '—',
                  <div className="flex items-center gap-1">
                    {canUseScreen('workAssignments') && <OpenRecordAction kind="work" to={'/giao-cong-viec/' + task.id} />}
                    {report && canUseScreen('dailyReports') && <OpenRecordAction kind="diary" to={'/nhap-bao-cao-ngay/nhat-ky/' + report.id} />}
                  </div>,
                ].map((value, index) => <td key={index} className="operation-sheet-value">{value ?? '—'}</td>)}
              </tr>))}
            </OperationSheet> : <p className="text-sm">Chưa có phân công trong đợt.</p>}</div>
        </details>
        {canUseScreen('workAssignments', 'edit') && <div className="space-y-2 border-t pt-3">{!detail.closedAt && <><label className="block text-sm font-semibold">Ngày kết thúc thực tế<input aria-label="Ngày kết thúc thực tế" className={input} type="date" value={endDate} max={reportToday()} min={detail.startDate.slice(0, 10)} onChange={e => setEndDate(e.target.value)} /></label><p className="text-sm text-slate-600">Kết thúc sẽ rút lịch chưa làm sau ngày chốt.</p></>}<label className="block">Lý do kết thúc / Mở lại<textarea aria-label="Lý do kết thúc đợt" className={input} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label><Button disabled={busy} onClick={() => void closeBatch()}>{detail.closedAt ? 'Mở lại đợt' : 'Kết thúc đợt'}</Button></div>}
      </> : !formError && <p>Đang tải chi tiết…</p>}</div>
  </section>;
  return <div className="min-w-0 space-y-4 pb-6">
    <h1 className="sr-only">Đợt công việc & Lũy kế</h1>
    {planId && <header className="flex flex-wrap items-center gap-3">
      <Link className={link} to={batchesPath}>Tất cả đợt công việc</Link>
    </header>}
    
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
    <DataTable
        filterControls={!headerUnitOnly && <label className="block max-w-lg text-sm font-semibold">Đơn vị thực hiện<SearchableSelect ariaLabel="Đơn vị lọc đợt" value={unit} emptyValue="" placeholder="Tất cả đơn vị trong phạm vi" options={refs.units.map(row => ({ value: String(row.id), label: row.name }))} onChange={setUnit} /></label>}
        actions={<>
          {canUseScreen('workPlans') && canUseScreen('workPlans', 'create') && <Link to="/ke-hoach-xi-nghiep" className="inline-flex min-h-11 items-center justify-center rounded-xl border px-3 text-sm font-semibold hover:bg-slate-50">Nhập từ kế hoạch</Link>}
          {canUseScreen('workAssignments', 'create') && <Button onClick={openCreate}>Tạo đợt công việc</Button>}
        </>}
        filterCount={unit ? 1 : 0} onResetFilters={() => setUnit('')}
         columns={columns} primaryColumns={['planCode', 'batchCode', 'title', 'unit', 'target', 'accepted', 'progress', 'pending', 'remaining', 'status', 'actions']} data={rows} isLoading={loading} showExport={false} useGlobalFilters={false} />
    <Modal isOpen={!!form} onClose={() => { if (!busy) setForm(null); }} title="Tạo đợt công việc" size="xl" footer={<div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setForm(null)}>Đóng</Button><Button disabled={busy} onClick={() => void create()}>Lưu đợt công việc</Button></div>}>
      {form && <div className="space-y-3">{formError && <p role="alert" className="text-rose-800">{formError}</p>}<div className="grid gap-3 sm:grid-cols-2">
        <label>Đơn vị thực hiện<SearchableSelect ariaLabel="Đơn vị tạo đợt" value={form.managementUnitId} emptyValue="" options={refs.units.map(row => ({ value: String(row.id), label: row.name }))} onChange={value => setForm({ ...form, managementUnitId: value })} /></label>
        <label>Tên đợt<input aria-label="Tên đợt" className={input} maxLength={191} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
        <label>Căn cứ kế hoạch / Hạng mục<input aria-label="Căn cứ kế hoạch" className={input} maxLength={500} placeholder="Số kế hoạch, tên hạng mục; bỏ trống nếu tạo trực tiếp" value={form.planReference} onChange={e => setForm({ ...form, planReference: e.target.value })} /></label>
        <label>Công việc danh mục<SearchableSelect ariaLabel="Công việc của đợt" value={form.jobId} emptyValue="" options={refs.jobs.map(row => ({ value: row.id, label: `${row.code} — ${row.name}` }))} onChange={value => { const job = refs.jobs.find(row => row.id === value); setForm({ ...form, jobId: value, outputUnit: job?.metadataJson?.targetUnit || form.outputUnit }); }} /></label>
        <label>Địa điểm thực hiện<input aria-label="Địa điểm đợt" className={input} maxLength={1000} value={form.workLocation} onChange={e => setForm({ ...form, workLocation: e.target.value })} /></label>
        <label>Khối lượng kế hoạch của đợt<input aria-label="Khối lượng kế hoạch đợt" type="number" min="0" step="any" className={input} value={form.targetQuantity} onChange={e => setForm({ ...form, targetQuantity: e.target.value })} /></label>
        <label>Đơn vị tính<input aria-label="Đơn vị tính đợt" className={input} maxLength={50} value={form.outputUnit} onChange={e => setForm({ ...form, outputUnit: e.target.value })} /></label>
        <label>Ngày bắt đầu<input aria-label="Ngày bắt đầu đợt" type="date" className={input} value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} /></label>
        <label>Ngày kết thúc dự kiến<input aria-label="Ngày kết thúc đợt" type="date" className={input} value={form.expectedEndDate} onChange={e => setForm({ ...form, expectedEndDate: e.target.value })} /></label>
      </div><p className="text-sm text-slate-600">Khối lượng tính một lần cho cả đợt. Hạn dự kiến chỉ để theo dõi.</p></div>}
    </Modal>
  </div>;
}
