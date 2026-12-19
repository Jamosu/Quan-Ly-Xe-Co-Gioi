import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Filter, Plus, Search, X } from 'lucide-react';
import { workLocationsApi, WorkLocationProposal, WorkLocationReviewEdits } from '../../api/workLocationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { canUseScreen, usePermissions } from '../../store/usePermissions';

const input = 'min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm';
const labels = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối' };
const colors = { PENDING: 'bg-amber-50 text-amber-800 border-amber-200', APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200', REJECTED: 'bg-rose-50 text-rose-800 border-rose-200' };
const reviewInput = (row: WorkLocationProposal) => ({
  name: row.name, code: row.detailsJson.code || '', address: row.detailsJson.address || '',
  lat: String(row.detailsJson.lat ?? ''), lng: String(row.detailsJson.lng ?? ''), geofenceRadiusM: String(row.detailsJson.geofenceRadiusM ?? ''),
});
const measurementFields = [
  { key: 'lat', label: 'Vĩ độ', min: -90, max: 90, step: 'any' },
  { key: 'lng', label: 'Kinh độ', min: -180, max: 180, step: 'any' },
  { key: 'geofenceRadiusM', label: 'Bán kính geofence (m)', min: 1, max: undefined, step: '1' },
] as const;
export function WorkLocationProposalsPage() {
  const [params, setParams] = useSearchParams();
  const proposalId = Number(params.get('proposalId')) || 0;
  const [context, setContext] = useState<{ units: { id: number; name: string; complexCode: string }[]; canReview: boolean }>({ units: [], canReview: false });
  const canApprove = usePermissions(() => canUseScreen('workLocationProposals', 'approve')) && context.canReview;
  const [rows, setRows] = useState<WorkLocationProposal[]>([]), [total, setTotal] = useState(0), [page, setPage] = useState(1), [limit, setLimit] = useState(30);
  const [search, setSearch] = useState(''), [unit, setUnit] = useState(''), [status, setStatus] = useState('PENDING'), [advanced, setAdvanced] = useState(false);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [detail, setDetail] = useState<WorkLocationProposal>(), [form, setForm] = useState<{ managementUnitId: string; name: string; code: string; address: string; row?: WorkLocationProposal }>();
  const [reviewDraft, setReviewDraft] = useState<ReturnType<typeof reviewInput>>();
  const reviewing = detail?.status === 'PENDING' && canApprove;
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => { workLocationsApi.context().then(setContext).catch(failure => setError(apiErrorMessage(failure))); }, [revision]);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    workLocationsApi.list({ search, managementUnitId: unit || undefined, status: status || undefined, page, limit, sortDirection })
      .then(result => { if (active) { setRows(result.items); setTotal(result.pagination.total); } })
      .catch(failure => { if (active) { setRows([]); setError(apiErrorMessage(failure)); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [search, unit, status, page, limit, sortDirection, revision]);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    if (!proposalId) { setDetail(undefined); return; }
    let active = true;
    workLocationsApi.detail(proposalId).then(row => { if (active) { setDetail(row); setReviewDraft(reviewInput(row)); setReason(''); } }).catch(failure => { if (active) setError(apiErrorMessage(failure)); });
    return () => { active = false; };
  }, [proposalId, revision]);
  const open = (row: WorkLocationProposal) => { setParams({ proposalId: String(row.id) }); setError(''); };
  const edit = (row: WorkLocationProposal) => setForm({ managementUnitId: String(row.managementUnitId), name: row.name, code: row.detailsJson.code || '', address: row.detailsJson.address || '', row });
  const save = async () => {
    if (!form || busy) return;
    if (!form.managementUnitId || !form.name.trim()) { setError('Chọn đơn vị và nhập tên vị trí.'); return; }
    setBusy(true); setError('');
    try {
      if (form.row) await workLocationsApi.resubmit(form.row, form.name, form.code, form.address);
      else await workLocationsApi.create({ ...form, managementUnitId: Number(form.managementUnitId) });
      setForm(undefined); setNotice('Đã gửi đề xuất vị trí. Công việc vẫn được tiếp tục trong lúc chờ duyệt.'); refresh();
    } catch (failure) { setError(apiErrorMessage(failure)); } finally { setBusy(false); }
  };
  const review = async (row: WorkLocationProposal, action: 'approve' | 'reject', comment = '', draft?: ReturnType<typeof reviewInput>) => {
    if (!canApprove || row.status !== 'PENDING' || busy) return;
    if (action === 'reject' && !comment.trim()) { setError('Nhập lý do từ chối.'); return; }
    const edits: WorkLocationReviewEdits = {};
    if (draft && action === 'approve') {
      if (!draft.name.trim()) { setError('Nhập tên vị trí.'); return; }
      const original = reviewInput(row);
      for (const key of ['name', 'code', 'address'] as const) {
        if (draft[key].trim() !== original[key]) edits[key] = draft[key].trim();
      }
      for (const { key, label, min, max, step } of measurementFields) {
        if (draft[key] === original[key]) continue;
        const value = draft[key] === '' ? null : Number(draft[key]);
        if (value !== null && (!Number.isFinite(value) || value < min || (max !== undefined && value > max) || (step === '1' && !Number.isInteger(value)))) {
          setError(`${label} không hợp lệ.`); return;
        }
        edits[key] = value;
      }
    }
    setBusy(true); setError('');
    try { await workLocationsApi.review(row, action, comment, Object.keys(edits).length ? edits : undefined); setNotice(action === 'approve' ? 'Đã duyệt và ghi nhận vị trí vào Vị trí làm việc.' : 'Đã từ chối đề xuất. Công việc đã giao vẫn thực hiện theo lịch.'); refresh(); }
    catch (failure) { setError(apiErrorMessage(failure)); } finally { setBusy(false); }
  };
  const columns: Column<WorkLocationProposal>[] = [
    { key: 'name', title: 'Vị trí đề xuất', render: row => <span className="font-semibold">{row.name}</span> },
    { key: 'unit', title: 'Đơn vị / Xí nghiệp', render: row => row.managementUnit.name },
    { key: 'source', title: 'Nguồn đề xuất', render: row => row.detailsJson.source || '—' },
    { key: 'reason', title: 'Lý do xử lý', render: row => row.reason || '—' },
    { key: 'status', title: 'Trạng thái', align: 'center', render: row => <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs ${colors[row.status]}`}>{labels[row.status]}</span> },
    { key: 'user', title: 'User', align: 'center', render: row => <AuditUserPopover createdUser={row.createdBy.fullName} createdDate={row.createdAt} updatedUser={row.reviewedBy?.fullName || row.createdBy.fullName} updatedDate={row.updatedAt} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', render: row => <div className="flex flex-wrap items-center justify-center gap-1">
      <TableRowActions onView={() => open(row)} viewTitle={canApprove && row.status === 'PENDING' ? 'Xem xét và duyệt vị trí' : 'Xem đề xuất'} onEdit={row.status === 'REJECTED' && canUseScreen('workLocationProposals', 'edit') ? () => edit(row) : undefined} editTitle="Sửa và gửi lại đề xuất" />
      {canApprove && row.status === 'PENDING' && <Button size="sm" variant="outline" disabled={busy || loading} icon={<Check size={14} />} aria-label={`Duyệt nhanh ${row.name}`} onClick={event => { event.stopPropagation(); void review(row, 'approve'); }}>Duyệt nhanh</Button>}
    </div> },
  ];
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-bold">Đề xuất vị trí làm việc</h1></div>
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex gap-2"><label className="relative flex-1"><Search className="absolute left-3 top-3.5 size-4 text-slate-400" /><input aria-label="Tìm đề xuất vị trí" className={input + ' pl-9'} placeholder="Tên vị trí, người đề xuất…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label><Button variant="outline" icon={<Filter size={16} />} onClick={() => setAdvanced(value => !value)}>Bộ lọc</Button></div>
      {advanced && <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Đơn vị / Xí nghiệp<select aria-label="Lọc đơn vị đề xuất" className={input} value={unit} onChange={e => { setUnit(e.target.value); setPage(1); }}><option value="">Tất cả trong phạm vi</option>{context.units.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label className="text-sm">Trạng thái<select aria-label="Lọc trạng thái đề xuất" className={input} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">Tất cả</option>{Object.entries(labels).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label></div>}
      {canUseScreen('workLocationProposals', 'create') && <div className="flex justify-end"><Button icon={<Plus size={16} />} onClick={() => { setError(''); setForm({ managementUnitId: unit || (context.units.length === 1 ? String(context.units[0].id) : ''), name: '', code: '', address: '' }); }}>Đề xuất vị trí</Button></div>}
    </div>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <DataTable columns={columns} primaryColumns={['name', 'unit', 'status', 'user', 'actions']} data={rows} rowKey={row => row.id} title="Danh sách đề xuất vị trí" showSearch={false} showExport={false} isLoading={loading} useGlobalFilters={false} serverSide controlledPage={page} onPageChange={setPage} pageSize={limit} onPageSizeChange={value => { setLimit(value); setPage(1); }} totalItems={total} sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); setPage(1); }} />
    {detail && <Modal isOpen title="Xem xét đề xuất vị trí" size="lg" onClose={() => { if (!busy) setParams({}); }} footer={<>
      <Button variant="outline" disabled={busy} onClick={() => setParams({})}>Đóng</Button>
      {reviewing && <><Button variant="outline" icon={<X size={16} />} disabled={busy} onClick={() => void review(detail, 'reject', reason)}>Từ chối</Button><Button icon={<Check size={16} />} disabled={busy} onClick={() => void review(detail, 'approve', reason, reviewDraft)}>Duyệt vị trí</Button></>}
    </>}><div className="space-y-4 text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">{[['Đơn vị / Xí nghiệp', detail.managementUnit.name], ['Trạng thái', labels[detail.status]], ['Người đề xuất', detail.createdBy.fullName], ['Nguồn', detail.detailsJson.source || '—'], ...(!reviewing ? [['Vị trí', detail.name], ['Mã vị trí', detail.detailsJson.code || 'Cấp khi duyệt'], ['Địa chỉ / mô tả', detail.detailsJson.address || '—'], ['Người duyệt', detail.reviewedBy?.fullName || '—']] : [])].map(([label, value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>)}</dl>
      {reviewing && reviewDraft && <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Thông tin vị trí khi duyệt</legend>
        <label className="block">Tên vị trí<input className={input} aria-label="Tên vị trí duyệt" maxLength={191} value={reviewDraft.name} onChange={event => setReviewDraft({ ...reviewDraft, name: event.target.value })} /></label>
        <label className="block">Mã vị trí<input className={input} aria-label="Mã vị trí duyệt" maxLength={191} placeholder="Cấp khi duyệt" value={reviewDraft.code} onChange={event => setReviewDraft({ ...reviewDraft, code: event.target.value })} /></label>
        <label className="block sm:col-span-2">Địa chỉ / mô tả<textarea className={input} aria-label="Mô tả vị trí duyệt" maxLength={1000} rows={2} value={reviewDraft.address} onChange={event => setReviewDraft({ ...reviewDraft, address: event.target.value })} /></label>
        {measurementFields.map(({ key, label, min, max, step }) => <label className="block" key={key}>{label}
          <input className={input} type="number" min={min} max={max} step={step} value={reviewDraft[key]} onChange={event => setReviewDraft({ ...reviewDraft, [key]: event.target.value })} />
        </label>)}
      </fieldset>}
      {detail.reason && <p className="rounded-lg bg-slate-50 p-3">Lý do: {detail.reason}</p>}
      {detail.status === 'PENDING' && canApprove && <label className="block">Ý kiến / Lý do từ chối<textarea aria-label="Lý do xử lý vị trí" className={input} rows={3} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label>}
      {!!detail.references?.length && <div><p className="font-semibold">Hồ sơ đang sử dụng vị trí</p><ul className="mt-2 space-y-2">{detail.references.map((item, index) => <li key={index} className="rounded-lg bg-slate-50 p-2"><span className="text-slate-500">{item.kind}: </span><span className="font-medium">{item.title}</span>{item.location && <span className="block text-slate-500">Vị trí đã lưu: {item.location}</span>}</li>)}</ul></div>}
      <details><summary className="cursor-pointer font-medium">Lịch sử xử lý</summary><ul className="mt-2 space-y-2">{detail.historyJson.map((item, i) => <li key={i} className="rounded-lg bg-slate-50 p-2">{new Date(item.at).toLocaleString('vi-VN')} · {({ SUBMIT: 'Gửi đề xuất', RESUBMIT: 'Gửi lại', APPROVED: item.before ? 'Đã chỉnh và duyệt' : 'Đã duyệt', REJECTED: 'Từ chối' } as Record<string, string>)[item.action] || item.action}{item.reason ? ` · ${item.reason}` : ''}{item.before && item.after && item.before.name !== item.after.name && <p>{item.before.name} → {item.after.name}</p>}</li>)}</ul></details>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
    </div></Modal>}
    {form && <Modal isOpen title={form.row ? 'Sửa và gửi lại đề xuất' : 'Đề xuất vị trí làm việc'} onClose={() => { if (!busy) setForm(undefined); }} footer={<><Button variant="outline" disabled={busy} onClick={() => setForm(undefined)}>Đóng</Button><Button disabled={busy} onClick={() => void save()}>Gửi đề xuất</Button></>}><div className="space-y-3 text-sm">
      <label className="block">Đơn vị / Xí nghiệp<select className={input} aria-label="Đơn vị đề xuất" disabled={!!form.row} value={form.managementUnitId} onChange={e => setForm({ ...form, managementUnitId: e.target.value })}><option value="">Chọn đơn vị</option>{context.units.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label className="block">Tên vị trí<input className={input} aria-label="Tên vị trí đề xuất" maxLength={191} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      <label className="block">Mã vị trí (có thể để trống)<input className={input} aria-label="Mã vị trí đề xuất" maxLength={191} value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} /></label>
      <label className="block">Địa chỉ / mô tả<textarea className={input} aria-label="Mô tả vị trí đề xuất" maxLength={1000} rows={3} value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></label>
      <p className="text-slate-500">Vị trí chỉ xuất hiện trong Vị trí làm việc sau khi người có quyền duyệt chấp thuận.</p>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
    </div></Modal>}
  </div>;
}
