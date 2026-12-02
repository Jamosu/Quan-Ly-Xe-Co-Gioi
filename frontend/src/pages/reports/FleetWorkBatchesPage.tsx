import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { fleetWorkApi, FleetWorkBatch, FleetWorkContext } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, useHeaderUnitFilterOnly } from '../../store/usePermissions';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Badge } from '../../components/common/Badge';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { reportToday } from '../../utils/dailyReportForm';

const input = 'mt-1 min-h-11 w-full rounded-xl border px-3 py-2 text-base sm:text-sm';
type BatchDetail = Awaited<ReturnType<typeof fleetWorkApi.batch>>;
const emptyContext: FleetWorkContext = { units: [], jobs: [], assets: [], drivers: [] };
const initial = (unit: string) => ({ clientRequestId: crypto.randomUUID(), managementUnitId: unit, title: '', planReference: '', jobId: '', workLocation: '', targetQuantity: '', outputUnit: '', startDate: reportToday(), expectedEndDate: '' });
const number = (value: number | null) => value == null ? '—' : value.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const batchDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Bangkok' });
const batchUpdatedAt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
const statuses: Record<string, string> = { DRAFT: 'Nháp', SUBMITTED_ON_TIME: 'Chờ Trưởng Cơ giới XN', ACCEPTED: 'Đã duyệt', REVISION_REQUESTED: 'Trả lại' };
const unitLabel = (name?: string, complex?: string) => name
  ? <><span className="block">{name}</span>{complex && <span className="block text-xs text-slate-600">{complex}</span>}</>
  : complex || '—';
export function FleetWorkBatchesPage() {
  const navigate = useNavigate(), [params] = useSearchParams();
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
  const [form, setForm] = useState<ReturnType<typeof initial> | null>(null), [detail, setDetail] = useState<BatchDetail | null>(null), [selectedId, setSelectedId] = useState<number | null>(null);
  const [endDate, setEndDate] = useState(reportToday()), [busy, setBusy] = useState(false), [formError, setFormError] = useState(''), [reason, setReason] = useState('');
  const refresh = useCallback((event?: Event) => { if ((event as CustomEvent)?.detail?.scopeChanged) setUnit(''); setRevision(value => value + 1); }, []);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    const start = new Date(`${reportToday()}T00:00:00`), end = new Date(start.getTime() + 86400000);
    Promise.all([fleetWorkApi.batches(Number(unit) || undefined, controller.signal), canUseScreen('workAssignments', 'view') ? fleetWorkApi.context({ startAt: start.toISOString(), endAt: end.toISOString() }, controller.signal) : fleetOperationsApi.planContext().then(context => ({ units: context.executingUnits, jobs: context.jobs, assets: [], drivers: [] }))]).then(([data, context]) => { setRows(data); setRefs(context); })
      .catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [unit, revision]);
  useEffect(() => { const id = Number(params.get('id')); if (Number.isSafeInteger(id) && id > 0) setSelectedId(id); }, [params.get('id')]);
  useEffect(() => {
    setDetail(null); setFormError(''); setReason('');
    if (!selectedId) return;
    const controller = new AbortController();
    fleetWorkApi.batch(selectedId, controller.signal).then(setDetail).catch(e => { if (!controller.signal.aborted) setFormError(apiErrorMessage(e)); });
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
    { key: 'title', title: 'Đợt công việc', render: row => <span className="font-semibold">{row.title}</span> },
    { key: 'plan', title: 'Căn cứ kế hoạch / Hạng mục', render: row => row.planReference || 'Trưởng Cơ giới XN tạo trực tiếp' },
    { key: 'sender', title: 'KLH / Xí nghiệp giao', render: senderLabel },
    { key: 'unit', title: 'Đơn vị thực hiện', render: executorLabel },
    { key: 'location', title: 'Địa điểm', render: row => row.workLocation },
    { key: 'target', title: 'Kế hoạch đợt', render: row => `${number(row.targetQuantity)} ${row.outputUnit}` },
    { key: 'accepted', title: 'Đã duyệt / Lũy kế', render: row => `${number(row.acceptedQuantity)} ${row.outputUnit}` },
    { key: 'pending', title: 'Chờ duyệt', render: row => `${number(row.pendingQuantity)} ${row.outputUnit}` },
    { key: 'remaining', title: 'Còn lại', render: row => `${number(row.remainingQuantity)} ${row.outputUnit}` },
    { key: 'progress', title: 'Tiến độ', render: row => row.progress == null ? 'Chưa tính %' : number(row.progress) + '%' },
    { key: 'hours', title: 'Giờ đã duyệt / Ngày làm việc', render: row => `${number(row.acceptedHours ?? 0)} giờ / ${row.workingDays ?? 0} ngày` },
    { key: 'productivity', title: 'Năng suất', render: row => row.productivity == null ? '—' : `${number(row.productivity)} ${row.outputUnit}/giờ` },
    { key: 'fuel', title: 'Nhiên liệu định mức / Được cấp', render: row => `${number(row.standardFuel)} / ${number(row.receivedFuel)} lít` },
    { key: 'createdAt', title: 'Ngày tạo', render: row => row.createdAt ? batchDate.format(new Date(row.createdAt)) : '—' },
    { key: 'updatedAt', title: 'Cập nhật gần nhất', render: row => row.updatedAt ? batchUpdatedAt.format(new Date(row.updatedAt)) : '—' },
    { key: 'status', title: 'Trạng thái', render: row => <Badge variant={row.closedAt ? 'gray' : 'green'}>{row.closedAt ? 'Đã kết thúc' : 'Đang thực hiện'}</Badge> },
    { key: 'actions', title: 'Tác vụ', render: row => <Button size="sm" variant="outline" onClick={() => setSelectedId(row.id)}>Chi tiết lũy kế</Button> },
  ];
  return <div className="space-y-4 pb-6">
    <h1 className="sr-only">Đợt công việc & Lũy kế</h1>
    
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
    <DataTable
        filterControls={!headerUnitOnly && <label className="block max-w-lg text-sm font-semibold">Đơn vị thực hiện<SearchableSelect ariaLabel="Đơn vị lọc đợt" value={unit} emptyValue="" placeholder="Tất cả đơn vị trong phạm vi" options={refs.units.map(row => ({ value: String(row.id), label: row.name }))} onChange={setUnit} /></label>}
        actions={canUseScreen('workAssignments', 'create') && <Button onClick={openCreate}>Tạo đợt công việc</Button>}
        filterCount={unit ? 1 : 0} onResetFilters={() => setUnit('')}
         columns={columns} primaryColumns={['title', 'sender', 'unit', 'target', 'accepted', 'pending', 'remaining', 'progress', 'createdAt', 'updatedAt', 'status', 'actions']} data={rows} isLoading={loading} showExport={false} useGlobalFilters={false} />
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
    <Modal isOpen={!!selectedId} onClose={() => { if (!busy) { setSelectedId(null); if (params.has('id')) navigate('/giao-cong-viec/dot-cong-viec', { replace: true }); } }} title={detail?.title || 'Chi tiết đợt công việc'} size="xl" footer={<Button variant="outline" disabled={busy} onClick={() => { setSelectedId(null); navigate('/giao-cong-viec/dot-cong-viec', { replace: true }); }}>Đóng</Button>}>
      <div className="space-y-4">{formError && <p role="alert" className="text-rose-800">{formError}</p>}{detail ? <>
        <DetailSection title="Tổng quan đợt công việc & Khối lượng" columns={2}>{([['KLH / Xí nghiệp giao', senderLabel(detail)], ['Đơn vị thực hiện', executorLabel(detail)], ['Kế hoạch', `${number(detail.targetQuantity)} ${detail.outputUnit}`], ['Lũy kế đã duyệt', `${number(detail.acceptedQuantity)} ${detail.outputUnit}`], ['Chờ duyệt', `${number(detail.pendingQuantity)} ${detail.outputUnit}`], ['Phần còn lại', `${number(detail.remainingQuantity)} ${detail.outputUnit}`], ['Giờ đã duyệt', `${number(detail.acceptedHours ?? 0)} giờ`], ['Ngày làm việc', String(detail.workingDays ?? 0)], ['Căn cứ', detail.planReference || 'Trưởng Cơ giới XN tạo trực tiếp'], ['Địa điểm', detail.workLocation]] as const).map(([key, value]) => <DetailField key={key} label={key} value={value} />)}</DetailSection>
        <label className="block text-sm font-semibold">Ngày kết thúc thực tế<input aria-label="Ngày kết thúc thực tế" className={input} type="date" value={endDate} max={reportToday()} min={detail.startDate.slice(0, 10)} disabled={!!detail.closedAt} onChange={e => setEndDate(e.target.value)} /></label><p className="text-sm text-slate-600">Kết thúc sẽ rút lịch chưa làm sau ngày chốt. Khi mở lại, giao lịch mới để tiếp tục.</p><p className="text-sm text-slate-600">Duyệt nhật ký và xác nhận khối lượng là hai bước. Cần chốt đợt thủ công.</p>
        <div className="space-y-3">{detail.assignments.length ? detail.assignments.map(task => <article key={task.id} className="min-w-0 rounded-xl border p-3"><h3 className="font-bold">{task.title}{task.continuationOfId ? ` · Tiếp tục việc #${task.continuationOfId}` : ''}</h3><p className="text-sm text-slate-600">{task.snapshotJson.assetCode} · {task.snapshotJson.driverName}</p>
          {task.dailyReports.length ? task.dailyReports.map(report => <div key={report.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2"><div><strong>{report.reportDate.slice(0, 10).split('-').reverse().join('/')}: {report.valuesJson.actualOutput ?? '—'} {report.valuesJson.outputUnit}</strong><p className="text-sm">{statuses[report.status] || report.status} · {report.status === 'ACCEPTED' ? 'Đã cộng lũy kế' : 'Chưa cộng lũy kế'}</p><p className="text-sm text-slate-600">Nhiên liệu định mức {report.valuesJson.standardFuel ?? '—'} / cấp {report.valuesJson.receivedFuel ?? '—'} lít</p></div>{canUseScreen('dailyReports') && <Button size="sm" variant="outline" onClick={() => navigate(`/nhap-bao-cao-ngay/theo-cong-viec?reportId=${report.id}`)}>Xem / Duyệt dòng</Button>}</div>) : <p className="mt-2 text-sm">Chưa có nhật ký.</p>}
        </article>) : <p>Chưa có phân công trong đợt.</p>}</div>
        {canUseScreen('workAssignments', 'edit') && <div className="space-y-2 border-t pt-3"><label className="block">Lý do kết thúc / Mở lại<textarea aria-label="Lý do kết thúc đợt" className={input} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label><Button disabled={busy} onClick={() => void closeBatch()}>{detail.closedAt ? 'Mở lại đợt' : 'Kết thúc đợt'}</Button></div>}
      </> : !formError && <p>Đang tải chi tiết…</p>}</div>
    </Modal>
  </div>;
}
