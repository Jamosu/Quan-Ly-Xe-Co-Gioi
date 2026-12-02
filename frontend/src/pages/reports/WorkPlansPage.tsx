import { driveLinkError } from '../../utils/documentLinks';
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { fleetOperationsApi, OperationUnit, RequestingEnterprise, PlanItem, StandardContext, WorkPlan } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';

const normalizeJob = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').trim().replace(/\s+/g, ' ').toLowerCase();
const input = 'mt-1 min-h-11 w-full rounded-xl border bg-white p-2 text-base sm:text-sm';
const emptyItem = (): PlanItem => ({ key: crypto.randomUUID(), title: '', jobId: '', workLocation: '', targetQuantity: null, outputUnit: '', startDate: reportToday(), expectedEndDate: '' });
const stateLabels: Record<string, string> = { NEEDS_REVIEW: 'Cần Trưởng Cơ giới XN kiểm tra', EXTRACTION_FAILED: 'Chưa đọc được file — có thể nhập tay', READY: 'Đã tạo đợt / gửi Trưởng Cơ giới XN', REQUESTED: 'Đề nghị nghiệm thu', CONFIRMED: 'XN đã xác nhận', DISPUTED: 'Chênh lệch, cần đối chiếu', RECONCILED: 'Đã đối chiếu, chờ XN thống nhất', RESOLVED: 'Hai bên đã thống nhất', STALE: 'Nhật ký đã thay đổi — cần đề nghị nghiệm thu lại' };
const plansPath = '/ke-hoach-xi-nghiep';
const planDate = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const planLink = 'inline-flex min-h-10 items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50';
export function WorkPlansPage() {
  const { id } = useParams(), navigate = useNavigate(), location = useLocation();
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<WorkPlan[]>([]), [refs, setRefs] = useState<{ requestingEnterprises: RequestingEnterprise[]; requestingUnits: OperationUnit[]; executingUnits: OperationUnit[]; jobs: StandardContext['jobs'] }>({ requestingEnterprises: [], requestingUnits: [], executingUnits: [], jobs: [] });
  const [uploading, setUploading] = useState(false), [upload, setUpload] = useState(false), [title, setTitle] = useState(''), [sender, setSender] = useState(''), [executor, setExecutor] = useState('');
  const [mode, setMode] = useState<'file' | 'manual'>('file');
  const [sourceUrl, setSourceUrl] = useState('');
  const [selected, setSelected] = useState<WorkPlan | null>(null), [items, setItems] = useState<PlanItem[]>([]), [reason, setReason] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(false);
  const [accepting, setAccepting] = useState<{ row: WorkPlan['batches'][number]; action: string } | null>(null), [quantity, setQuantity] = useState('');
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [refresh]);
  useEffect(() => {
    setNotice(typeof location.state?.planNotice === 'string' ? location.state.planNotice : '');
  }, [id, location.state]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setSelected(null); setError('');
    const planId = Number(id);
    if (id && (!Number.isSafeInteger(planId) || planId < 1)) {
      setError('Không tìm thấy kế hoạch.'); setLoading(false); return;
    }
    const plans = id ? fleetOperationsApi.plan(planId, controller.signal) : fleetOperationsApi.plans(controller.signal);
    Promise.all([plans, fleetOperationsApi.planContext(controller.signal)]).then(([result, context]) => {
      if (controller.signal.aborted) return;
      setRefs(context);
      if (Array.isArray(result)) { setRows(result); return; }
      setSelected(result); setReason('');
      setItems(result.itemsJson.length ? result.itemsJson.map(item => {
        const matches = context.jobs.filter(job => normalizeJob(job.name) === normalizeJob(item.title) || normalizeJob(job.code) === normalizeJob(item.title));
        return { ...item, jobId: item.jobId || (matches.length === 1 ? matches[0].id : ''), startDate: item.startDate || '' };
      }) : [emptyItem()]);
    }).catch(e => {
      if (!controller.signal.aborted) setError(apiErrorMessage(e));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [id, revision]);
  const run = async <T,>(operation: () => Promise<T>, message: string) => {
    if (uploading) return;
    setUploading(true); setError('');
    try {
      const result = await operation();
      setUpload(false); setAccepting(null); setNotice(message);
      if (id) refresh();
      return result;
    } catch (e) { setError(apiErrorMessage(e)); } finally { setUploading(false); }
  };
  const submit = async () => {
    if ((mode === 'file' && (!sourceUrl.trim() || driveLinkError(sourceUrl))) || !title.trim() || !sender || !executor) {
      setError('Nhập tên, chọn xí nghiệp gửi và đơn vị thực hiện. Dán link Google Drive hoặc chuyển sang Nhập tay.'); return;
    }
    const data = { mode, title, clientRequestId: crypto.randomUUID(), requestingEnterpriseId: sender,
      managementUnitId: executor, ...(mode === 'file' ? { sourceUrl: sourceUrl.trim() } : {}) };
    const message = mode === 'manual' ? 'Đã tạo kế hoạch. Điền các hạng mục bên dưới.' : 'Đã nhận kế hoạch. Kiểm tra hạng mục trước khi tạo đợt.';
    const result = await run(() => fleetOperationsApi.uploadPlan(data), message);
    if (result) navigate(`${plansPath}/${result.id}`, { state: { planNotice: message } });
  };
  const groupCode = usePermissions(state => state.access?.groupCode);
  const useLegacyAcceptance = groupCode !== 'A04' && groupCode !== 'A05';
  const canRequestAcceptance = canUseScreen('workPlanAcceptance', 'edit') || (useLegacyAcceptance && canUseScreen('workPlans', 'edit'));
  const canConfirmAcceptance = canUseScreen('workPlanAcceptance', 'confirm') || (useLegacyAcceptance && canUseScreen('workPlans', 'confirm'));
  const requester = (row: WorkPlan) => !!row.requestingEnterpriseId && refs.requestingEnterprises.some(enterprise => enterprise.id === row.requestingEnterpriseId);
  const own = (id: number) => refs.requestingUnits.some(unit => unit.id === id);
  const change = (index: number, patch: Partial<PlanItem>) => setItems(current => current.map((item, i) => i === index ? { ...item, ...patch } : item));
  const columns: Column<WorkPlan>[] = [
    { key: 'title', title: 'Kế hoạch' }, { key: 'sender', title: 'XN gửi', render: row => row.requestingEnterprise?.name || row.requestingUnit?.name }, { key: 'executor', title: 'Đơn vị thực hiện', render: row => row.managementUnit?.name },
    { key: 'sourceFileName', title: 'File nguồn', render: row => row.sourceFileName || 'Nhập tay' }, { key: 'items', title: 'Hạng mục', render: row => `${row.itemsJson.length} mục · ${row.batches.length} đợt` },
    { key: 'status', title: 'Trạng thái', render: row => stateLabels[row.extractionStatus] }, { key: 'user', title: 'User', render: row => row.createdBy?.fullName },
    { key: 'actions', title: 'Thao tác', render: row => <Link className={planLink} to={`${plansPath}/${row.id}`}>Xem / Xử lý</Link> },
  ];
  const download = async () => { if (!selected) return; if (selected.sourceUrl) { window.open(selected.sourceUrl, '_blank', 'noopener,noreferrer'); return; } try { const response = await apiClient.get(`/fleet-work-plans/${selected.id}/source`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const anchor = document.createElement('a'); anchor.href = url; anchor.download = selected.sourceFileName; anchor.click(); URL.revokeObjectURL(url); } catch (e) { setError(apiErrorMessage(e)); } };
  return <div className="min-w-0 space-y-4 pb-6">{!id && <><h1 className="sr-only">Kế hoạch xí nghiệp & nghiệm thu</h1>{error && <p role="alert" className="text-red-700">{error}</p>}{notice && <p role="status">{notice}</p>}<DataTable actions={<>{canUseScreen('workPlans', 'create') && <Button disabled={loading} onClick={() => { setUpload(true); setMode('file'); setSender(refs.requestingEnterprises.length === 1 ? refs.requestingEnterprises[0].id : ''); setExecutor(''); setError(''); }}>Tạo kế hoạch</Button>}</>} data={rows} columns={columns} primaryColumns={['title', 'sender', 'executor', 'items', 'status', 'user', 'actions']} isLoading={loading} showExport={false} useGlobalFilters={false} />
    <Modal isOpen={upload} onClose={() => !uploading && setUpload(false)} title="Tạo kế hoạch xí nghiệp"><form onSubmit={e => { e.preventDefault(); void submit(); }} className="space-y-3"><label className="block">Cách tạo<select aria-label="Cách tạo kế hoạch" className={input} value={mode} onChange={e => setMode(e.target.value as 'file' | 'manual')}><option value="file">Đính kèm liên kết Google Drive</option><option value="manual">Nhập hạng mục thủ công</option></select></label><label className="block">Tên kế hoạch<input aria-label="Tên kế hoạch" className={input} value={title} maxLength={191} required onChange={e => setTitle(e.target.value)} /></label><label className="block">XN gửi<select aria-label="XN gửi kế hoạch" disabled={refs.requestingEnterprises.length === 1} className={input} value={sender} required onChange={e => { setSender(e.target.value); setExecutor(''); }}><option value="">Chọn XN gửi</option>{refs.requestingEnterprises.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label><label className="block">Đơn vị cơ giới thực hiện<select aria-label="Đơn vị thực hiện kế hoạch" className={input} value={executor} required onChange={e => setExecutor(e.target.value)}><option value="">Chọn đơn vị thực hiện</option>{refs.executingUnits.filter(unit => unit.complexCode === refs.requestingEnterprises.find(row => row.id === sender)?.complexCode).map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>{mode === 'file' && <><label className="block">Liên kết Google Drive của kế hoạch<input aria-label="Đường dẫn kế hoạch" type="url" maxLength={2048} className={input} value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} placeholder="https://drive.google.com/..." /></label><p className="text-xs text-slate-500">Dán link tài liệu nguồn. Fleet cần quyền tải xuống để đọc hạng mục.</p></>}{mode === 'manual' && <p className="text-sm text-slate-600">Có thể tạo kế hoạch trước rồi nhập hạng mục.</p>}{error && <p role="alert">{error}</p>}<Button type="submit" disabled={uploading}>{uploading ? 'Đang xử lý…' : mode === 'manual' ? 'Tạo kế hoạch nhập tay' : 'Gửi liên kết kế hoạch'}</Button></form></Modal>
    </>}
    {id && <section aria-label="Chi tiết kế hoạch xí nghiệp" className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 flex-1 break-words text-xl font-extrabold">{selected?.id === Number(id) ? selected.title : 'Chi tiết kế hoạch xí nghiệp'}</h1>
        <Link className={planLink} to={plansPath}>Về danh sách kế hoạch</Link>
      </header>
      {loading && <p role="status" className="rounded-xl border bg-white p-4">Đang tải kế hoạch…</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
      {error && !accepting && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error}</p>}
      {selected?.id === Number(id) && <>
        <div className="space-y-3 rounded-2xl border bg-white p-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div className="min-w-0"><dt className="text-slate-600">Xí nghiệp gửi</dt><dd className="break-words font-semibold">{selected.requestingEnterprise?.name || selected.requestingUnit?.name || '—'}</dd></div>
            <div className="min-w-0"><dt className="text-slate-600">Đơn vị thực hiện</dt><dd className="break-words font-semibold">{selected.managementUnit?.name || '—'}</dd></div>
            <div className="min-w-0"><dt className="text-slate-600">Trạng thái</dt><dd className="break-words font-semibold">{stateLabels[selected.extractionStatus]}</dd></div>
          </dl>
          {(selected.sourceFileName || selected.sourceUrl) && <Button variant="outline" onClick={() => void download()}>{selected.sourceUrl ? 'Mở kế hoạch / Drive' : 'Tải file nguồn'}</Button>}
          {selected.reviewNotes && <p className="whitespace-pre-wrap break-words text-sm text-slate-600">{selected.reviewNotes}</p>}
          {selected.extractedText && <details><summary className="cursor-pointer text-sm font-semibold">Xem nội dung đọc từ file / OCR</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 text-sm">{selected.extractedText}</pre></details>}
        </div>
        <div className="space-y-3 rounded-2xl border bg-white p-4">
          <h2 className="font-bold">Hạng mục kế hoạch ({selected.itemsJson.length})</h2>
      {selected.extractionStatus !== 'READY' && (own(selected.managementUnitId) || requester(selected)) && canUseScreen('workPlans', 'edit') ? <form onSubmit={e => { e.preventDefault(); if (items.some(item => item.targetQuantity == null || !Number.isFinite(item.targetQuantity))) { setError('Nhập khối lượng kế hoạch từng hạng mục.'); return; } const review = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'review'; void run(() => review ? fleetOperationsApi.reviewPlan(selected, items.map(item => ({ ...item, expectedEndDate: item.expectedEndDate || undefined })), reason) : fleetOperationsApi.savePlanItems(selected, items.map(item => ({ ...item, expectedEndDate: item.expectedEndDate || undefined })), reason), review ? 'Đã tạo đợt và gửi thông báo đến Trưởng Cơ giới XN của đơn vị thực hiện.' : 'Đã lưu hạng mục kế hoạch. Đơn vị thực hiện kiểm tra và tạo đợt.'); }} className="space-y-4">{items.map((item, index) => <fieldset key={item.key} className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2"><legend className="px-2 font-semibold">Hạng mục {index + 1}</legend><label>Tên hạng mục<input aria-label={`Tên hạng mục ${index + 1}`} className={input} value={item.title} required onChange={e => change(index, { title: e.target.value })} /></label><label>Công việc<select aria-label={`Công việc hạng mục ${index + 1}`} className={input} value={item.jobId} required onChange={e => change(index, { jobId: e.target.value })}><option value="">Chọn danh mục</option>{refs.jobs.map(job => <option key={job.id} value={job.id}>{job.code} · {job.name}</option>)}</select></label><label>Địa điểm<input aria-label={`Địa điểm hạng mục ${index + 1}`} className={input} required value={item.workLocation} onChange={e => change(index, { workLocation: e.target.value })} /></label><label>Khối lượng kế hoạch<input aria-label={`Khối lượng hạng mục ${index + 1}`} className={input} type="number" min="0" step="any" required value={item.targetQuantity ?? ''} onChange={e => change(index, { targetQuantity: e.target.value === '' ? null : Number(e.target.value) })} /></label><label>ĐVT<input aria-label={`ĐVT hạng mục ${index + 1}`} className={input} required value={item.outputUnit} onChange={e => change(index, { outputUnit: e.target.value })} /></label><label>Ngày bắt đầu<input aria-label={`Ngày bắt đầu hạng mục ${index + 1}`} className={input} type="date" required value={item.startDate} onChange={e => change(index, { startDate: e.target.value })} /></label><label>Dự kiến kết thúc<input className={input} type="date" value={item.expectedEndDate || ''} onChange={e => change(index, { expectedEndDate: e.target.value })} /></label><Button type="button" variant="outline" disabled={items.length < 2} onClick={() => setItems(current => current.filter((_, i) => i !== index))}>Bỏ hạng mục {index + 1}</Button></fieldset>)}<Button type="button" variant="outline" disabled={items.length >= 200} onClick={() => setItems(current => [...current, emptyItem()])}>Thêm hạng mục thủ công</Button><label className="block">Ghi chú kiểm tra<textarea className={input} value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} /></label>{requester(selected) && <Button type="submit" value="save" disabled={uploading}>Lưu hạng mục kế hoạch</Button>}{(requester(selected) || own(selected.managementUnitId)) && <Button type="submit" value="review" disabled={uploading}>Tạo đợt và gửi Trưởng Cơ giới XN</Button>}</form> : selected.batches.length ? selected.batches.map(batch => {
        const item = selected.itemsJson.find(row => row.key === batch.planItemKey);
        const actingForRequester = selected.requestingEnterpriseId ? requester(selected) : own(selected.requestingUnitId);
        return <div key={batch.id} className="space-y-2 rounded-xl border p-3"><h3 className="break-words font-semibold">{batch.title}</h3>
          {item && <p className="break-words text-sm text-slate-600">{item.workLocation} · {item.targetQuantity ?? '—'} {item.outputUnit}{item.startDate && ` · ${planDate(item.startDate)}`}{item.expectedEndDate && ` – ${planDate(item.expectedEndDate)}`}</p>}<p>{stateLabels[String(batch.acceptanceJson?.state)] || 'Chưa đề nghị nghiệm thu'}</p>{batch.acceptanceJson && <p className="text-sm">Khối lượng tại lần đề nghị: {batch.acceptanceJson.quantity} {batch.acceptanceJson.outputUnit} · XN xác nhận: {batch.acceptanceJson.confirmedQuantity ?? '—'} · Đối chiếu: {batch.acceptanceJson.reconciledQuantity ?? '—'}</p>}{batch.acceptanceJson?.confirmationReason && <p>Lý do chênh lệch: {batch.acceptanceJson.confirmationReason}</p>}{batch.acceptanceJson?.reconciliationReason && <p>Đối chiếu: {batch.acceptanceJson.reconciliationReason}</p>}<div className="flex flex-wrap gap-2">{(requester(selected) || own(selected.managementUnitId)) && <Link className="rounded-xl border px-3 py-2 text-sm" to={`/giao-cong-viec/dot-cong-viec?id=${batch.id}`}>Xem đợt công việc</Link>}{[['request', own(selected.managementUnitId) && canRequestAcceptance, 'Đề nghị nghiệm thu'], ['confirm', actingForRequester && batch.acceptanceJson?.state === 'REQUESTED' && canConfirmAcceptance, 'XN xác nhận khối lượng'], ['reconcile', own(selected.managementUnitId) && batch.acceptanceJson?.state === 'DISPUTED' && canRequestAcceptance, 'Ghi kết quả đối chiếu'], ['accept', actingForRequester && batch.acceptanceJson?.state === 'RECONCILED' && canConfirmAcceptance, 'Thống nhất đối chiếu']].map(([action, show, label]) => show && <Button key={String(action)} size="sm" variant="outline" onClick={() => { setAccepting({ row: batch, action: String(action) }); setReason(''); setQuantity(String(batch.acceptanceJson?.quantity ?? '')); setError(''); }}>{label}</Button>)}</div></div>;
      }) : selected.itemsJson.length ? <ul className="space-y-2">{selected.itemsJson.map(item => <li key={item.key} className="break-words rounded-xl border p-3"><b>{item.title}</b><p className="text-sm text-slate-600">{item.workLocation} · {item.targetQuantity ?? '—'} {item.outputUnit}{item.startDate && ` · ${planDate(item.startDate)}`}</p></li>)}</ul> : <p className="text-sm text-slate-600">Chưa có hạng mục.</p>}
        </div>
      </>}
    </section>}
    <Modal isOpen={!!accepting} onClose={() => !uploading && setAccepting(null)} title="Xử lý nghiệm thu khối lượng">{accepting && <form onSubmit={e => { e.preventDefault(); void run(() => fleetOperationsApi.acceptance(accepting.row, accepting.action, reason, ['confirm', 'reconcile'].includes(accepting.action) ? Number(quantity) : undefined), 'Đã cập nhật kết quả nghiệm thu.'); }} className="space-y-3"><p>{accepting.row.title}</p>{['confirm', 'reconcile'].includes(accepting.action) && <label>Khối lượng xác nhận<input aria-label="Khối lượng nghiệm thu" className={input} type="number" min="0" step="any" value={quantity} required onChange={e => setQuantity(e.target.value)} /></label>}<label className="block">Lý do / Ý kiến hai bên<textarea aria-label="Lý do nghiệm thu" className={input} maxLength={2000} required={['reconcile', 'accept'].includes(accepting.action)} value={reason} onChange={e => setReason(e.target.value)} /></label>{error && <p role="alert" className="text-red-700">{error}</p>}<Button type="submit" disabled={uploading}>Lưu kết quả</Button></form>}</Modal>
  </div>;
}
