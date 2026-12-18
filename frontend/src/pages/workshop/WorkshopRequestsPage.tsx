import { ListKanbanSwitch } from '../../components/data-display/ListKanbanSwitch';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { SelectText } from '../../components/common/SelectText';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Columns, List, Plus, Search } from 'lucide-react';
import { apiClient } from '../../api/client';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { WorkshopNavigation } from '../../components/workshop/WorkshopNavigation';
import { useAppStore } from '../../store/useAppStore';

export type RequestType = 'MAINTENANCE' | 'REPAIR' | 'INSPECTION';
type Status = 'RECEIVED' | 'ASSESSED' | 'PLANNED' | 'IN_PROGRESS' | 'WAITING_PARTS' | 'WAITING_VENDOR' | 'READY_FOR_ACCEPTANCE' | 'REWORK_REQUIRED' | 'HANDED_OVER' | 'COMPLETED' | 'CANCELLED';
interface DocumentItem { id: number; type: string; status: string; documentNo?: string; notes?: string; fileUrl?: string }
interface RequestItem {
  id: number; code: string; type: RequestType; status: Status; repairRoute: string; issueDescription: string;
  rootCause?: string; resolution?: string; plannedStartAt?: string; plannedEndAt?: string;
  createdAt: string; lastProcessedAt?: string; inspectionDate?: string; inspectionExpiryDate?: string;
  vendorName?: string; vendorContact?: string; vendorSentAt?: string; vendorExpectedReturnAt?: string; vendorReturnedAt?: string;
  estimatedCostVnd?: number; actualCostVnd?: number; cancellationReason?: string;
  vehicle?: { id: number; code: string; plate?: string; name: string }; implement?: { id: number; code: string; name: string };
  documents: DocumentItem[]; reportedBy?: { fullName: string };
  history?: Array<{ id: number; action: string; reason: string; createdAt: string; oldValue?: { documents?: DocumentItem[]; rootCause?: string; resolution?: string }; newValue?: { processedAt?: string; status?: string; type?: string; notes?: string; documentNo?: string }; actor: { fullName: string; username: string } }>;
}
export const statusLabels: Record<Status, string> = {
  RECEIVED: 'Chờ tiếp nhận', ASSESSED: 'Đã đánh giá', PLANNED: 'Đã lập kế hoạch', IN_PROGRESS: 'Đang thực hiện', WAITING_PARTS: 'Chờ vật tư', WAITING_VENDOR: 'Chờ nhà cung cấp', READY_FOR_ACCEPTANCE: 'Chờ nghiệm thu', REWORK_REQUIRED: 'Cần làm lại', HANDED_OVER: 'Đã bàn giao', COMPLETED: 'Hoàn tất', CANCELLED: 'Chưa hoàn thành · cần tiếp nhận lại',
};
export const nextSteps: Record<Status, Status[]> = { RECEIVED: ['ASSESSED'], ASSESSED: ['PLANNED'], PLANNED: ['IN_PROGRESS'], IN_PROGRESS: ['READY_FOR_ACCEPTANCE', 'WAITING_PARTS', 'WAITING_VENDOR'], WAITING_PARTS: ['IN_PROGRESS'], WAITING_VENDOR: ['IN_PROGRESS'], READY_FOR_ACCEPTANCE: ['HANDED_OVER', 'REWORK_REQUIRED'], REWORK_REQUIRED: ['IN_PROGRESS'], HANDED_OVER: ['COMPLETED'], COMPLETED: [], CANCELLED: ['RECEIVED'] };
const types: Record<RequestType, string> = { REPAIR: 'Sửa chữa', MAINTENANCE: 'Bảo dưỡng', INSPECTION: 'Kiểm định' };
const documents: Record<string, string> = { BM09_REQUEST: 'BM09 · Phiếu yêu cầu', BM01_INCIDENT: 'BM01 · Biên bản sự việc', BM02_REPAIR: 'BM02 · Phiếu sửa chữa', BM03_VENDOR_FEEDBACK: 'BM03 · Phản hồi NCC', BM10_REPAIR_HISTORY: 'BM10 · Lịch sử xử lý', BM11_TECHNICAL_REPORT: 'BM11 · Báo cáo kỹ thuật / kết quả', BM12_ACCEPTANCE: 'BM12 · Biên bản nghiệm thu & bàn giao' };
const routes: Record<string, string> = { INTERNAL: 'Thực hiện nội bộ', WARRANTY_VENDOR: 'Bảo hành NCC', OUTSOURCED_VENDOR: 'Thuê ngoài' };
const stages: Array<{ title: string; statuses: Status[]; color: string }> = [
  { title: 'Tiếp nhận', statuses: ['RECEIVED', 'CANCELLED'], color: 'border-slate-300' },
  { title: 'Đánh giá & kế hoạch', statuses: ['ASSESSED', 'PLANNED'], color: 'border-sky-300' },
  { title: 'Đang thực hiện', statuses: ['IN_PROGRESS', 'WAITING_PARTS', 'WAITING_VENDOR', 'REWORK_REQUIRED'], color: 'border-amber-300' },
  { title: 'Nghiệm thu', statuses: ['READY_FOR_ACCEPTANCE'], color: 'border-violet-300' },
  { title: 'Bàn giao', statuses: ['HANDED_OVER'], color: 'border-emerald-300' },
  { title: 'Hoàn tất', statuses: ['COMPLETED'], color: 'border-green-400' },
];
const terminal = (status: Status) => status === 'COMPLETED';
const unwrap = (response: any) => response.data?.data ?? response.data;
const assetName = (item: RequestItem) => { const asset = item.vehicle || item.implement; return asset ? `${'plate' in asset && asset.plate ? `${asset.plate} · ` : ''}${asset.code} · ${asset.name}` : 'Chưa xác định tài sản'; };
const displayTime = (value?: string) => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa ghi nhận';
const localInput = (value?: string) => { if (!value) return ''; const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19); };
const input = 'mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-sm';

import { REPAIR_STAFF_GROUP } from '../../../../backend/src/permissions/permission-catalog';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
export function WorkshopRequestsPage({ domain }: { domain?: RequestType }) {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const type = domain || (location.pathname.endsWith('/sua-chua') || location.pathname.endsWith('/phieu-sua-chua') || params.get('tab') === 'repair' ? 'REPAIR' : 'MAINTENANCE');
  const view = params.get('view') === 'kanban' ? 'kanban' : 'table';
  const user = useAppStore(state => state.currentUser);
  const repairStaff = usePermissions().access?.groupCode === REPAIR_STAFF_GROUP;
  const permissionScreen = type==='REPAIR'?'repairs':type==='INSPECTION'?'inspection':'maintenance';
  const canWrite = ['SUPER_ADMIN', 'WORKSHOP_MANAGER'].includes(user?.role || '');
  const canEdit = canWrite && canUseScreen(permissionScreen,'edit');
  const canCreate = canWrite && canUseScreen(permissionScreen,'create');
  const [items, setItems] = useState<RequestItem[]>([]), [selected, setSelected] = useState<RequestItem | null>(null);
  const [loading, setLoading] = useState(false), [saving, setSaving] = useState(false);
  const [error, setError] = useState(''), [formError, setFormError] = useState('');
  const [search, setSearch] = useState(''), [assetType, setAssetType] = useState('');
  const [create, setCreate] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const [assetOptions, setAssetOptions] = useState<Array<{ id: number; code: string; plate?: string; name: string }>>([]);
  const [assetLoading, setAssetLoading] = useState(false);
  const [createForm, setCreateForm] = useState({ assetType: params.get('assetType')?.toUpperCase() || 'VEHICLE', assetId: params.get('assetId') || '', issueDescription: '' });
  const [edit, setEdit] = useState<Record<string, any>>({});
  const [target, setTarget] = useState<Status>('RECEIVED'), [note, setNote] = useState(''), [processedAt, setProcessedAt] = useState('');
  const [document, setDocument] = useState<DocumentItem | null>(null);
  const [docForm, setDocForm] = useState({ status: 'IN_PROGRESS', notes: '', documentNo: '', processedAt: '' });
  const sequence = useRef(0), detailSequence = useRef(0);
  const requestId = params.get('requestId');
  const changeParams = (changes: Record<string, string | null>) => { const next = new URLSearchParams(params); Object.entries(changes).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key)); setParams(next, { replace: true }); };
  const load = useCallback(async () => {
    const current = ++sequence.current; setLoading(true); setError('');
    try {
      const data = unwrap(await apiClient.get('/workshop/requests', { params: { type, assetType: assetType || undefined, search: search || undefined, page: 1, limit: 1000 } }));
      if (sequence.current === current) setItems(data.items || []);
    } catch (err: any) { if (sequence.current === current) { setItems([]); setError(err?.response?.data?.message || 'Không tải được phiếu.'); } }
    finally { if (sequence.current === current) setLoading(false); }
  }, [type, search, assetType]);
  const populate = (item: RequestItem) => {
    setSelected(item); setTarget(item.status); setNote(''); setProcessedAt(''); setFormError('');
    setEdit({ rootCause: item.rootCause || '', resolution: item.resolution || '', repairRoute: item.repairRoute || 'INTERNAL', plannedStartAt: localInput(item.plannedStartAt), plannedEndAt: localInput(item.plannedEndAt), vendorName: item.vendorName || '', vendorContact: item.vendorContact || '', vendorSentAt: localInput(item.vendorSentAt), vendorExpectedReturnAt: localInput(item.vendorExpectedReturnAt), vendorReturnedAt: localInput(item.vendorReturnedAt), estimatedCostVnd: item.estimatedCostVnd || 0, actualCostVnd: item.actualCostVnd || 0, cancellationReason: '', inspectionDate: item.inspectionDate?.slice(0, 10) || '', inspectionExpiryDate: item.inspectionExpiryDate?.slice(0, 10) || '' });
  };
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const handlePageRefresh = () => {
      void load();
    };
    window.addEventListener('thaco_refresh_current_page', handlePageRefresh);
    return () => window.removeEventListener('thaco_refresh_current_page', handlePageRefresh);
  }, [load]);
  useEffect(() => {
    const current = ++detailSequence.current;
    setSelected(null); setDocument(null); setCreate(false);
    if (!requestId) return;
    apiClient.get(`/workshop/requests/${requestId}`).then(response => { const data = unwrap(response); if (current === detailSequence.current && data.type === type) populate(data); }).catch(() => { if (current === detailSequence.current) setError('Không tải được chi tiết phiếu.'); });
    return () => { ++detailSequence.current; };
  }, [requestId, type]);
  const requestedAsset = params.get('assetId');
  const requestedSection = params.get('section');
  useEffect(() => {
    if (canCreate && (requestedAsset || domain === 'INSPECTION' && requestedSection === 'intake')) setCreate(true);
  }, [canCreate, domain, requestedAsset, requestedSection]);
  useEffect(() => {
    if (!create) return;
    const controller = new AbortController(); setAssetLoading(true);
    const path = type === 'INSPECTION' || createForm.assetType === 'VEHICLE' ? '/vehicles' : '/implements';
    apiClient.get(path, { params: { search: assetSearch || undefined, page: 1, limit: 50 }, signal: controller.signal }).then(async response => {
      const data = unwrap(response);
      const rows = Array.isArray(data) ? data : data.items || [];
      if (params.get('assetId') && !rows.some((row: { id: number }) => row.id === Number(params.get('assetId')))) rows.unshift(unwrap(await apiClient.get(`${path}/${params.get('assetId')}`, { signal: controller.signal })));
      if (!controller.signal.aborted) setAssetOptions(rows);
    }).catch(() => { if (!controller.signal.aborted) { setAssetOptions([]); setFormError('Không tải được tài sản. Vui lòng tìm lại.'); } }).finally(() => { if (!controller.signal.aborted) setAssetLoading(false); });
    return () => controller.abort();
  }, [create, createForm.assetType, type, assetSearch]);
  const open = (item: RequestItem) => { populate(item); changeParams({ requestId: String(item.id) }); };
  const close = () => { if (saving) return; setSelected(null); setDocument(null); changeParams({ requestId: null }); };
  const saveRequest = async (event: React.FormEvent) => {
    event.preventDefault(); if (!canEdit || !selected || saving) return;
    if (!canUseStep(target)) {setFormError('Chưa được cấp quyền thực hiện bước này.');return;}
    setSaving(true); setFormError('');
    try {
      const payload = { ...edit, status: target, explanationReason: note.trim(), processedAt: new Date(processedAt).toISOString() };
      for (const key of ['plannedStartAt', 'plannedEndAt', 'vendorSentAt', 'vendorExpectedReturnAt', 'vendorReturnedAt', 'inspectionDate', 'inspectionExpiryDate']) payload[key] = payload[key] ? new Date(payload[key]).toISOString() : undefined;
      const data = unwrap(await apiClient.patch(`/workshop/requests/${selected.id}`, payload));
      populate(data); await load();
    } catch (err: any) { setFormError(err?.response?.data?.message || 'Không lưu được lần xử lý.'); }
    finally { setSaving(false); }
  };
  const saveDocument = async (event: React.FormEvent) => {
    event.preventDefault(); if (!canEditDocument || !selected || !document || saving) return;
    setSaving(true); setFormError('');
    try {
      await apiClient.patch(`/workshop/requests/${selected.id}/documents/${document.type}`, { ...docForm, notes: docForm.notes.trim(), processedAt: new Date(docForm.processedAt).toISOString() });
      const data = unwrap(await apiClient.get(`/workshop/requests/${selected.id}`));
      setSelected(data); setDocument(null); await load();
    } catch (err: any) { setFormError(err?.response?.data?.message || 'Không lưu được biểu mẫu.'); }
    finally { setSaving(false); }
  };
  const createRequest = async (event: React.FormEvent) => {
    event.preventDefault(); if (!canCreate || saving) return;
    setSaving(true); setFormError('');
    try {
      const data = unwrap(await apiClient.post('/workshop/requests', { type, source: 'MANUAL', vehicleId: type === 'INSPECTION' || createForm.assetType === 'VEHICLE' ? Number(createForm.assetId) : undefined, implementId: type !== 'INSPECTION' && createForm.assetType === 'IMPLEMENT' ? Number(createForm.assetId) : undefined, issueDescription: createForm.issueDescription.trim() }));
      setCreate(false); setCreateForm(old => ({ ...old, issueDescription: '' })); open(data); await load();
    } catch (err: any) { setFormError(err?.response?.data?.message || 'Không lập được phiếu.'); }
    finally { setSaving(false); }
  };
  const canUseStep = (step: Status) => canUseScreen(permissionScreen,
    step === 'CANCELLED' ? 'cancel' : ['COMPLETED', 'HANDED_OVER'].includes(step) ? 'confirm' : 'edit');
  const available = selected ? nextSteps[selected.status].filter(status =>
    (!repairStaff || canUseStep(status)) && (type !== 'INSPECTION' || !['WAITING_PARTS', 'WAITING_VENDOR'].includes(status))) : [];
  const canEditProgress = canEdit && !!selected && !terminal(selected.status)
    && (!repairStaff || !['HANDED_OVER', 'CANCELLED'].includes(selected.status));
  const canEditDocument = canEdit && !!selected && !terminal(selected.status)
    && (!repairStaff || document?.type !== 'BM12_ACCEPTANCE');
  const card = (item: RequestItem) => <button key={item.id} onClick={() => open(item)} className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-primary"><b className="text-xs text-primary">{item.code}</b><div className="mt-2"><Badge size="sm" variant={item.status === 'CANCELLED' ? 'red' : item.status === 'COMPLETED' ? 'green' : 'blue'}>{statusLabels[item.status]}</Badge></div><p className="mt-2 line-clamp-2 text-xs font-semibold">{item.issueDescription}</p><p className="mt-2 truncate text-xs text-slate-500">{assetName(item)}</p><p className="mt-2 text-[11px] text-slate-500">Lập: {displayTime(item.createdAt)}</p><p className="text-[11px] text-slate-500">Xử lý: {displayTime(item.lastProcessedAt)}</p></button>;
  const field = (key: string, label: string, fieldType = 'text') => <label className="block text-xs font-semibold text-slate-600">{label}<input type={fieldType} step={fieldType === 'datetime-local' ? 1 : undefined} min={fieldType === 'number' ? 0 : undefined} disabled={!canEditProgress || saving} value={edit[key] || (fieldType === 'number' ? 0 : '')} onChange={event => setEdit({ ...edit, [key]: fieldType === 'number' ? Number(event.target.value) : event.target.value })} className={input} /></label>;
  return <div className="space-y-5">
    {!repairStaff && <WorkshopNavigation section={params.get('section') === 'intake' ? 'intake' : 'tracking'} domain={type === 'REPAIR' ? 'repair' : type === 'INSPECTION' ? 'inspection' : 'maintenance'} />}
    <div className="grid grid-cols-3 auto-rows-fr gap-2.5">{[
      { label: 'Đang xử lý', count: items.filter(item => !terminal(item.status)).length, border: 'border-sky-400', valueColor: 'text-sky-800', dot: 'bg-sky-500' },
      { label: 'Hoàn tất', count: items.filter(item => item.status === 'COMPLETED').length, border: 'border-emerald-500', valueColor: 'text-emerald-800', dot: 'bg-emerald-500' },
      { label: 'Chờ tiếp nhận', count: items.filter(item => ['RECEIVED', 'CANCELLED'].includes(item.status)).length, border: 'border-amber-400', valueColor: 'text-amber-800', dot: 'bg-amber-500' },
    ].map(({ label, count, border, valueColor, dot }) => <div key={label} className={`flex h-full flex-col justify-between gap-1 rounded-xl border border-b-[3px] bg-white px-3.5 py-2.5 shadow-2xs ${border}`}><p className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600"><span>{label}</span><span className={`h-2 w-2 rounded-full ${dot}`} /></p><b className={`text-xl font-extrabold tabular-nums ${valueColor}`}>{count}</b></div>)}</div>
    <ListToolbar
      search={<label className="relative flex-1"><Search className="absolute left-3 top-3 text-slate-400" size={16} /><input aria-label="Tìm phiếu" value={search} onChange={event => setSearch(event.target.value)} placeholder="Tìm mã phiếu, biển số, tài sản..." className="w-full rounded-xl border py-2 pl-9 text-sm" /></label>}
      filters={<>
        {type !== 'INSPECTION' && <SelectText aria-label="Loại tài sản" className="rounded-xl border px-3 text-sm" value={assetType} onChange={value => setAssetType(value)}><option value="">Tất cả tài sản</option><option value="VEHICLE">Xe</option><option value="IMPLEMENT">Thiết bị</option></SelectText>}
      </>}
      actions={<>
        <div className="flex flex-wrap gap-2">{type === 'INSPECTION' && <Link className="rounded-xl border bg-white px-3 py-2 text-sm" to="/xuong-btsc/dang-kiem?section=expiry">Tra cứu kỳ hạn</Link>}{canCreate && <Button icon={<Plus size={16} />} onClick={() => { setFormError(''); setCreate(true); }}>{type === 'INSPECTION' ? 'Lập phiếu kiểm định' : 'Tạo yêu cầu'}</Button>}</div>
      </>}
    />
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <ListKanbanSwitch view={view === 'table' ? 'list' : 'kanban'} summary={loading ? 'Đang tải phiếu…' : error ? undefined : `${items.length} phiếu`} onChange={mode => changeParams({ view: mode === 'list' ? 'table' : 'kanban' })} />
    {loading ? <p className="p-8 text-center text-slate-500">Đang tải dữ liệu...</p> : view === 'kanban' ? <>
      <div className="overflow-x-auto"><div className="grid min-w-[1200px] grid-cols-6 gap-3">{stages.map(stage => <section aria-label={stage.title} key={stage.title} className={`min-h-64 rounded-2xl border-t-4 ${stage.color} bg-slate-100 p-2`}><h3 className="mb-3 text-xs font-bold">{stage.title} · {items.filter(item => stage.statuses.includes(item.status)).length}</h3><div className="space-y-2">{items.filter(item => stage.statuses.includes(item.status)).map(card)}</div></section>)}</div></div>

    </> : <div className="rounded-2xl border bg-white overflow-hidden"><ResponsiveTable primaryColumns={[0, 2]} className="w-full table-fixed text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-3">Phiếu / tài sản</th><th className="p-3">Nội dung</th><th className="p-3">Ngày lập phiếu</th><th className="p-3">Xử lý gần nhất</th><th className="p-3">Tình trạng xử lý</th></tr></thead><tbody className="divide-y">{items.map(item => <tr key={item.id} className="hover:bg-slate-50"><td className="p-3 break-words"><button className="text-primary font-bold text-left" onClick={() => open(item)}>{item.code}</button><p className="mt-1 text-slate-500 line-clamp-2">{assetName(item)}</p></td><td className="p-3"><p className="line-clamp-2">{item.issueDescription}</p></td><td className="p-3">{displayTime(item.createdAt)}</td><td className="p-3">{displayTime(item.lastProcessedAt)}</td><td className="p-3"><Badge size="sm" variant={item.status === 'CANCELLED' ? 'red' : item.status === 'COMPLETED' ? 'green' : 'blue'}>{statusLabels[item.status]}</Badge></td></tr>)}{!items.length && <tr><td colSpan={5} className="p-10 text-center text-slate-400">Chưa có phiếu.</td></tr>}</tbody></ResponsiveTable></div>}
    {selected && <Modal isOpen onClose={() => { if (!document) close(); }} title={selected.code} subtitle={`${types[type]} · ${assetName(selected)}`} size="3xl" hideFooter><div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="inline-flex items-center rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-slate-800 ring-1 ring-slate-200">{statusLabels[selected.status]}</span><span className="text-xs text-slate-500">Xử lý gần nhất: {displayTime(selected.lastProcessedAt)}</span></div><p className="text-xs text-slate-600">Lập phiếu: {displayTime(selected.createdAt)} · {selected.reportedBy?.fullName || 'Chưa ghi nhận người lập'}</p><p className="pt-1 font-medium text-slate-800">{selected.issueDescription}</p>{selected.status === 'CANCELLED' && <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-red-700">Lý do hủy: {selected.cancellationReason}. Cần tiếp nhận lại; tài sản chưa hoàn thành xử lý.</p>}</div>
      <div className="grid gap-5 lg:grid-cols-2"><form onSubmit={saveRequest} className="space-y-3">
        {canEditProgress && <><label className="block text-xs font-semibold">Bước cần ghi nhận<SelectText aria-label="Bước cần ghi nhận" disabled={saving} className={input} value={target} onChange={value => setTarget(value as Status)}><option value={selected.status}>Ghi nhận thêm tại bước hiện tại</option>{available.map(step => <option key={step} value={step}>{statusLabels[step]}</option>)}{target === 'CANCELLED' && <option value="CANCELLED">Hủy xử lý · về tiếp nhận</option>}</SelectText></label>
        <label className="block text-xs font-semibold">Ngày giờ xử lý *<input aria-label="Ngày giờ xử lý" required type="datetime-local" step="1" min={localInput(selected.lastProcessedAt || selected.createdAt)} value={processedAt} onChange={event => setProcessedAt(event.target.value)} disabled={saving} className={input} /></label>
        <label className="block text-xs font-semibold">Nội dung xử lý / kết quả *<textarea aria-label="Nội dung xử lý / kết quả" required value={note} onChange={event => setNote(event.target.value)} disabled={saving} className={`${input} h-24`} placeholder="Nhập thông tin thực tế của lần xử lý này..." /></label></>}
        {target === 'CANCELLED' ? <><p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Phiếu sẽ về Chờ tiếp nhận. Biểu mẫu được đặt lại và bản cũ lưu trong lịch sử.</p><label className="block text-xs font-semibold text-red-700">Lý do hủy xử lý *<textarea required value={edit.cancellationReason} onChange={event => setEdit({ ...edit, cancellationReason: event.target.value })} className={`${input} h-20`} /></label></> : <>
          {field('rootCause', type === 'INSPECTION' ? 'Nội dung đánh giá kiểm định' : 'Đánh giá / nguyên nhân')}
          <label className="block text-xs font-semibold text-slate-600">Phương án / kết quả thực hiện<textarea disabled={!canEditProgress || saving} value={edit.resolution} onChange={event => setEdit({ ...edit, resolution: event.target.value })} className={`${input} h-20`} /></label>
          <div className="grid grid-cols-2 gap-3">{field('plannedStartAt', 'Bắt đầu dự kiến', 'datetime-local')}{field('plannedEndAt', 'Kết thúc dự kiến', 'datetime-local')}</div>
          {type === 'INSPECTION' ? <div className="grid grid-cols-2 gap-3">{field('inspectionDate', 'Ngày kiểm định đạt', 'date')}{field('inspectionExpiryDate', 'Hạn kiểm định mới', 'date')}</div> : <>
            <label className="block text-xs font-semibold">Phân luồng<SelectText disabled={!canEditProgress || saving} value={edit.repairRoute} onChange={value => setEdit({ ...edit, repairRoute: value })} className={input}>{Object.entries(routes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectText></label>
            <div className="grid grid-cols-2 gap-3">{field('estimatedCostVnd', 'Chi phí dự kiến', 'number')}{field('actualCostVnd', 'Chi phí thực tế', 'number')}</div>
            {edit.repairRoute !== 'INTERNAL' && <div className="rounded-xl border border-violet-200 p-3 space-y-3">{field('vendorName', 'Nhà cung cấp *')}{field('vendorContact', 'Người liên hệ')}{field('vendorSentAt', 'Ngày gửi *', 'datetime-local')}{field('vendorExpectedReturnAt', 'Hẹn trả *', 'datetime-local')}{field('vendorReturnedAt', 'Ngày nhận lại', 'datetime-local')}</div>}
          </>}
        </>}
        {formError && !document && <p role="alert" className="text-sm text-red-600">{formError}</p>}
        {canEditProgress && <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving}>{saving ? 'Đang lưu...' : target === 'CANCELLED' ? 'Xác nhận hủy xử lý · về tiếp nhận' : target === selected.status ? 'Lưu ghi nhận' : `Ghi nhận: ${statusLabels[target]}`}</Button>{!repairStaff && <Button type="button" variant="danger" disabled={saving || !canUseScreen(permissionScreen,'cancel')} onClick={() => { setTarget('CANCELLED'); setFormError(''); }}>Hủy xử lý · về tiếp nhận</Button>}</div>}
      </form><div className="space-y-4"><h3 className="text-sm font-bold">Hồ sơ biểu mẫu</h3><p className="text-xs text-slate-500">Hoàn tất biểu mẫu phù hợp trước khi chuyển bước.</p><div className="space-y-2">{selected.documents.filter(doc => selected.repairRoute !== 'INTERNAL' || doc.type !== 'BM03_VENDOR_FEEDBACK').map(doc => <button type="button" key={doc.type} disabled={saving} onClick={() => { setDocument(doc); setFormError(''); setDocForm({ status: doc.status === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS', notes: doc.notes || '', documentNo: doc.documentNo || '', processedAt: '' }); }} className="w-full rounded-xl border p-3 text-left hover:border-primary"><b className="text-xs">{documents[doc.type] || doc.type}</b><span className={`mt-1 block text-xs ${doc.status === 'COMPLETED' ? 'text-emerald-700' : 'text-slate-500'}`}>{doc.status === 'COMPLETED' ? 'Đã hoàn tất' : doc.status === 'NOT_STARTED' ? 'Chưa nhập thông tin' : 'Đang ghi nhận'}</span></button>)}</div>
        <h3 className="text-sm font-bold">Lịch sử xử lý</h3>{selected.history?.length ? <div className="max-h-80 overflow-y-auto space-y-2">{selected.history.map(event => <div key={event.id} className="rounded-xl border bg-slate-50 p-3 text-xs"><b>{event.action === 'DOCUMENT' ? documents[event.newValue?.type || ''] || 'Biểu mẫu' : event.action === 'RESET_TO_RECEIVED' ? 'Hủy xử lý · về tiếp nhận' : statusLabels[event.action as Status] || event.action}</b><p className="mt-1">{event.reason}</p>{event.newValue?.notes && <p className="mt-1 whitespace-pre-wrap">{event.newValue.notes}</p>}{event.action === 'RESET_TO_RECEIVED' && <details className="mt-2"><summary className="cursor-pointer font-semibold">Thông tin trước khi làm lại</summary><p>{event.oldValue?.rootCause}</p><p>{event.oldValue?.resolution}</p>{event.oldValue?.documents?.map(doc => <p key={doc.type} className="mt-1 whitespace-pre-wrap">{documents[doc.type]}: {doc.notes || 'Chưa ghi nội dung'}</p>)}</details>}<p className="mt-2 text-slate-500">Xử lý: {displayTime(event.newValue?.processedAt)} · {event.actor.fullName} ({event.actor.username})</p><p className="text-slate-400">Lưu trên hệ thống: {displayTime(event.createdAt)}</p></div>)}</div> : <p className="text-xs text-slate-500">Chưa ghi nhận lần xử lý nào.</p>}
      </div></div><div className="flex justify-end border-t border-slate-200/80 pt-3"><Button variant="outline" onClick={close} disabled={saving}>Đóng</Button></div>
    </div></Modal>}
    {document && selected && <Modal isOpen onClose={() => { if (!saving) setDocument(null); }} title={documents[document.type] || document.type} size="lg" hideFooter><form onSubmit={saveDocument} className="space-y-4">
      <label className="block text-xs font-semibold">Số biểu mẫu / số chứng nhận<input aria-label="Số biểu mẫu / số chứng nhận" readOnly={!canEditDocument} value={docForm.documentNo} onChange={event => setDocForm({ ...docForm, documentNo: event.target.value })} className={input} /></label>
      <label className="block text-xs font-semibold">Nội dung biểu mẫu *<textarea aria-label="Nội dung biểu mẫu" required readOnly={!canEditDocument} value={docForm.notes} onChange={event => setDocForm({ ...docForm, notes: event.target.value })} className={`${input} h-36`} placeholder="Nội dung, kết quả thực tế và người liên quan..." /></label>
      {canEditDocument && <><label className="block text-xs font-semibold">Ngày giờ ghi nhận biểu mẫu *<input aria-label="Ngày giờ ghi nhận biểu mẫu" required type="datetime-local" step="1" min={localInput(selected.lastProcessedAt || selected.createdAt)} value={docForm.processedAt} onChange={event => setDocForm({ ...docForm, processedAt: event.target.value })} className={input} /></label><label className="block text-xs font-semibold">Mức hoàn thành<SelectText aria-label="Mức hoàn thành" className={input} value={docForm.status} onChange={value => setDocForm({ ...docForm, status: value })}><option value="IN_PROGRESS">Đang ghi nhận</option><option value="COMPLETED">Hoàn tất biểu mẫu</option></SelectText></label></>}
      {formError && <p role="alert" className="text-sm text-red-600">{formError}</p>}<div className="flex flex-wrap justify-end gap-2 border-t border-slate-200/80 pt-3"><Button variant="outline" disabled={saving} onClick={() => setDocument(null)}>Đóng biểu mẫu</Button>{canEditDocument && <Button type="submit" disabled={saving}>Lưu biểu mẫu</Button>}</div>
    </form></Modal>}
    {create && canCreate && <Modal isOpen onClose={() => { if (!saving) setCreate(false); }} title={`Lập phiếu ${types[type].toLowerCase()}`} hideFooter><form onSubmit={createRequest} className="space-y-4">
      <p className="text-xs text-slate-500">Phiếu mới bắt đầu ở bước tiếp nhận. Tìm và chọn tài sản cần xử lý.</p>
      {type !== 'INSPECTION' && <label className="block text-xs font-semibold">Loại tài sản<SelectText value={createForm.assetType} onChange={value => setCreateForm({ ...createForm, assetType: value, assetId: '' })} className={input}><option value="VEHICLE">Xe</option><option value="IMPLEMENT">Thiết bị</option></SelectText></label>}
      <label className="block text-xs font-semibold">Tìm tài sản<input aria-label="Tìm tài sản" value={assetSearch} onChange={event => setAssetSearch(event.target.value)} className={input} placeholder="Nhập biển số, mã hoặc tên..." /></label>
      <label className="block text-xs font-semibold">Tài sản *<SelectText aria-label="Tài sản" required disabled={assetLoading || saving} value={createForm.assetId} onChange={value => setCreateForm({ ...createForm, assetId: value })} className={input}><option value="">{assetLoading ? 'Đang tìm...' : 'Chọn tài sản'}</option>{assetOptions.map(asset => <option key={asset.id} value={asset.id}>{asset.plate || asset.code} · {asset.name}</option>)}</SelectText></label>
      <label className="block text-xs font-semibold">Nội dung yêu cầu<textarea required value={createForm.issueDescription} onChange={event => setCreateForm({ ...createForm, issueDescription: event.target.value })} className={`${input} h-28`} /></label>
      {formError && <p role="alert" className="text-sm text-red-600">{formError}</p>}<div className="flex flex-wrap justify-end gap-2 border-t border-slate-200/80 pt-3"><Button variant="outline" disabled={saving} onClick={() => setCreate(false)}>Đóng</Button><Button type="submit" disabled={saving || !createForm.issueDescription.trim()}>Lập phiếu</Button></div>
    </form></Modal>}
  </div>;
}
export default WorkshopRequestsPage;
