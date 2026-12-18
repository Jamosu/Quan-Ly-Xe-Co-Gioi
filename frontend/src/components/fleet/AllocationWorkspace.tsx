import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { splitDocumentLinks } from '../../utils/documentLinks';
import { AllocationDecisionsBoard } from './AllocationDecisionsBoard';
import { VehicleRequestsBoard } from './VehicleRequestsBoard';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { allocationWorkflowApi as api, AllocationContext, AllocationRecord, allocationActionLabel, allocationDocumentAuthor, ALLOCATION_KINDS, ALLOCATION_STAGES, REQUEST_STAGES, VehicleRequest } from '../../api/allocationWorkflowApi';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions, canUseScreen, canUsePath } from '../../store/usePermissions';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';
import { SelectText } from '../common/SelectText';
import type { Column } from '../data-display/DataTable';
import { FleetFileInput, fleetDriveLinkError } from './FleetFileInput';
import { FleetDocuments } from './FleetDocuments';
import { FleetSourceSuggestions } from './FleetSourceSuggestions';
import { isArchivedAllocationAsset } from '../../utils/fleetAllocation';

const input = 'mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base';
const date = (s?: string | null) => s ? new Date(s).toLocaleDateString('vi-VN', { timeZone: 'Asia/Bangkok' }) : '—';
const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const message = (e: unknown) => { const m = (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message; return Array.isArray(m) ? m.join(' · ') : m || 'Không lưu được hồ sơ. Vui lòng thử lại.'; };
const initialContext: AllocationContext = { units: [], assets: [], types: [], records: [], requests: [] };
type Compose = 'INITIAL_ALLOCATION' | 'TRANSFER' | 'RECALL' | 'REQUEST' | 'DIRECT';
export type AllocationSelection = { kind: 'INITIAL_ALLOCATION' | 'TRANSFER' | 'RECALL'; assetKeys: string[] };

interface HistoryDetail {
  record: AllocationRecord;
  units: AllocationContext['units'];
  onClose: () => void;
  onChanged: () => void;
}

export function AllocationWorkspace({ mode = 'assignment', selection, hideAssignmentIntro = false, historyDetail }: {
  mode?: 'assignment' | 'history' | 'requests' | 'decisions';
  selection?: AllocationSelection | null;
  hideAssignmentIntro?: boolean;
  historyDetail?: HistoryDetail;
}) {
  const openedSelection = useRef<AllocationSelection | null>(null);
  const requestsOnly = mode === 'requests';
  const decisions = mode === 'decisions';
  const hideIntro = mode === 'assignment' && hideAssignmentIntro;
  const openedNotice = useRef(0);
  const loadVersion = useRef(0);
  const [links, setLinks] = useState('');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const access = usePermissions(s => s.access);
  const selectedKLH = useAppStore(s => s.selectedKLH);
  const [data, setData] = useState(initialContext), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [compose, setCompose] = useState<Compose | null>(null), [detail, setDetail] = useState<AllocationRecord | null>(null), [request, setRequest] = useState<VehicleRequest | null>(null);
  const [action, setAction] = useState(''), [form, setForm] = useState<Record<string, string>>({}), [keys, setKeys] = useState<string[]>([]), [busy, setBusy] = useState(false), [formError, setFormError] = useState('');
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    try {
      const next = await (decisions ? api.decisions() : api.context());
      if (version !== loadVersion.current) return;
      if (!next || !Array.isArray(next.units) || !Array.isArray(next.records) || !Array.isArray(next.requests)) throw new Error('Dữ liệu giao nhận không hợp lệ.');
      setData(next);
      setDetail(previous => previous ? next.records.find(record => record.id === previous.id) || null : null);
      setError('');
    } catch (e) {
      if (version === loadVersion.current) { setError(message(e)); if (decisions) { setData(initialContext); setDetail(null); setAction(''); } }
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [decisions]);
  useEffect(() => { if (historyDetail) return; void load(); const refresh = () => void load(); window.addEventListener('thaco_refresh_current_page', refresh); window.addEventListener('operational-data-updated', refresh); return () => { window.removeEventListener('thaco_refresh_current_page', refresh); window.removeEventListener('operational-data-updated', refresh); }; }, [load, access, historyDetail]);
  const open = (kind: Compose, demand?: VehicleRequest) => { setCompose(kind); setRequest(demand || null); setDetail(null); setAction(''); setForm({ requestedDate: today(), startAt: today(), endAt: today(), quantity: '1', toUnitId: demand ? String(demand.managementUnitId) : kind === 'REQUEST' && data.units.filter(u => u.unitType === 'XI_NGHIEP').length === 1 ? String(data.units.find(u => u.unitType === 'XI_NGHIEP')!.id) : '', requestId: demand ? String(demand.id) : '', purpose: demand?.purpose || '', reason: demand?.reason || '' }); setKeys([]); setLinks(''); setFormError(''); };
  useEffect(() => {
    if (!selection || openedSelection.current === selection || loading || mode !== 'assignment' || !canUseScreen('allocation', 'create')) return;
    openedSelection.current = selection;
    const selected = selection.assetKeys.map(key => data.assets.find(item => item.key === key));
    if ((!selected.length && selection.kind === 'INITIAL_ALLOCATION') || selected.length > 100 || selected.some(asset => !asset || isArchivedAllocationAsset(asset) || (selectedKLH !== 'ALL' && asset.complexCode !== selectedKLH) || (!!asset.managementUnitId !== (selection.kind !== 'INITIAL_ALLOCATION')) || asset.complexCode !== selected[0]?.complexCode || asset.managementUnitId !== selected[0]?.managementUnitId)) {
      setError('Xe không còn phù hợp với nghiệp vụ đã chọn. Vui lòng tải lại danh sách.');
      return;
    }
    open(selection.kind);
    setKeys(selection.assetKeys);
  }, [selection, loading, data.assets, mode, selectedKLH, access]);
  const close = () => { if (!busy) { historyDetail?.onClose(); setCompose(null); setDetail(null); setRequest(null); setAction(''); setFormError(''); setLinks(''); } };
  const requestAction = (next: string) => { setAction(next); setForm(f => ({ ...f, plan: request?.plan || 'INITIAL_ALLOCATION', note: next === 'mark_seen' ? 'Đã xem hồ sơ nhu cầu.' : next === 'consider' ? 'Bắt đầu xem xét phương án đáp ứng.' : '' })); setFormError(''); };
  const patch = (key: string, value: string) => setForm(f => ({ ...f, [key]: value }));
  const units = (historyDetail?.units ?? data.units).filter(u => selectedKLH === 'ALL' || u.complexCode === selectedKLH);
  const complexNames = new Map(useScopeCatalog('COMPLEX')?.map(row => [row.code, row.name]));
  const unitOptions = (compose === 'REQUEST' ? units.filter(u => u.unitType === 'XI_NGHIEP') : units).map(u => ({ value: String(u.id), label: u.name, subLabel: complexNames.get(u.complexCode) || u.complexCode }));
  const selectedSource = data.assets.find(a => a.key === keys[0]);
  const derivedKind = compose === 'DIRECT' ? selectedSource?.managementUnitId ? 'TRANSFER' : 'INITIAL_ALLOCATION' : compose;
  const target = data.units.find(u => String(u.id) === form.toUnitId);
  const assets = data.assets.filter(a => !isArchivedAllocationAsset(a) && (selectedKLH === 'ALL' || a.complexCode === selectedKLH) && (!target || a.complexCode === target.complexCode) && (compose === 'DIRECT' ? !selectedSource || a.managementUnitId === selectedSource.managementUnitId && a.complexCode === selectedSource.complexCode : compose === 'INITIAL_ALLOCATION' ? !a.managementUnitId : !!a.managementUnitId) && (!request || a.vehicleTypeId === request.vehicleTypeId));
  const field = (key: string, label: string, type = 'text', required = true) => <label className="block min-w-0 text-sm font-semibold">{label}<input aria-label={label} type={type} required={required} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined} className={input} value={form[key] || ''} onChange={e => patch(key, e.target.value)} /></label>;
  const showDetail = (row: AllocationRecord) => { setDetail(row); setRequest(null); setCompose(null); setAction(''); setLinks(''); setFormError(''); setForm({ handoverDate: today(), decisionDate: today(), decision: 'AGREED', decisionBy: '', decisionRef: '', toUnitId: row.toUnitId ? String(row.toUnitId) : '', handoverPerson: row.handoverPerson || '', receiverPerson: row.receiverPerson || '', meterType: 'HOURS' }); };
  const linkedRecord = historyDetail?.record;
  useEffect(() => { if (linkedRecord) showDetail(linkedRecord); }, [linkedRecord]);
  useEffect(() => { if (!decisions) return; const id = Number(params.get('transferId')); const row = data.records.find(r => r.id === id); if (row && openedNotice.current !== id) { openedNotice.current = id; showDetail(row); } }, [data.records, params, decisions]);
  useEffect(() => { if (mode !== 'assignment' || !canUseScreen('allocation', 'create')) return; const id = Number(params.get('requestId')); const demand = data.requests.find(r => r.id === id && r.stage === 'APPROVED'); if (demand && ['INITIAL_ALLOCATION', 'TRANSFER'].includes(demand.plan || '') && openedNotice.current !== -id) { openedNotice.current = -id; open(demand.plan as Compose, demand); } }, [data.requests, mode, params]);
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setFormError('');
    try {
      if (compose === 'REQUEST') { if (links.trim() && fleetDriveLinkError(splitDocumentLinks(links))) throw new Error(fleetDriveLinkError(splitDocumentLinks(links))); await api.request({ documentUrls: splitDocumentLinks(links), managementUnitId: Number(form.toUnitId), vehicleTypeId: Number(form.vehicleTypeId), quantity: Number(form.quantity), startAt: form.startAt, endAt: form.endAt, purpose: form.purpose, reason: form.reason }); }
      else if (compose) {
        if (!keys.length) throw new Error('Chọn ít nhất một xe/MMTB.');
        const proposal = { kind: derivedKind, assets: keys.map(key => { const a = data.assets.find(a => a.key === key)!; return { assetType: a.assetType, assetId: a.id }; }), toUnitId: derivedKind === 'RECALL' ? undefined : Number(form.toUnitId), requestedDate: form.requestedDate, purpose: form.purpose, purposeJobIds: (form.purposeJobIds || '').split(',').filter(Boolean), reason: form.reason, destination: form.destination, requestId: form.requestId ? Number(form.requestId) : undefined };
        if (compose === 'DIRECT') {
          const documentUrls = splitDocumentLinks(links);
          const fileError = fleetDriveLinkError(documentUrls);
          if (fileError) throw new Error(fileError);
          const records = await api.direct({ ...proposal, documentUrls, decisionBy: form.decisionBy, decisionDate: form.decisionDate, decisionRef: form.decisionRef, decisionNote: form.decisionNote });
          window.dispatchEvent(new Event('allocation-records-changed'));
          navigate(`/doi-xe/lich-su?transferId=${records[0].id}`);
          return;
        }
        await api.propose(proposal);
      } else if (detail && action) {
        if (!detail.allowedActions?.includes(action)) throw new Error('Quyền hoặc bước xử lý đã thay đổi. Mở lại phiếu để tiếp tục.');
        if (action === 'prepare_handover' && (!detail.documents?.length || detail.workflow.decision?.result === 'DIRECT' && !detail.workflow.condition) && fleetDriveLinkError(splitDocumentLinks(links))) throw new Error(fleetDriveLinkError(splitDocumentLinks(links)));
        const { decidedJobs, ...values } = form;
        await api.advance(detail.id, { ...values, ...(action === 'decision' && form.decision === 'ADJUSTED' ? { decidedJobIds: (decidedJobs || '').split(',').filter(Boolean) } : {}), documentUrls: splitDocumentLinks(links), toUnitId: detail.kind === 'RECALL' ? undefined : Number(form.toUnitId), meter: form.meter ? Number(form.meter) : form.meter === '0' ? 0 : undefined, fuel: form.fuel ? Number(form.fuel) : form.fuel === '0' ? 0 : undefined, action, expectedVersion: detail.workflow.version, note: form.note });
      } else if (request && action) await api.plan(request.id, { action, plan: form.plan, note: form.note, expectedUpdatedAt: request.updatedAt });
      setCompose(null); setDetail(null); setRequest(null); setAction('');
      if (historyDetail) historyDetail.onChanged(); else await load();
      window.dispatchEvent(new Event('allocation-records-changed')); window.dispatchEvent(new Event('thaco_alerts_refresh'));
    } catch (e) { setFormError(e instanceof Error && !('response' in e) ? e.message : message(e)); } finally { setBusy(false); }
  };
  const recordColumns: Column<AllocationRecord>[] = [
    { key: 'assetCode', title: 'Xe / MMTB', render: r => <div><b>{r.assetCode}</b><p className="text-xs text-slate-500">{r.assetName}</p></div> },
    { key: 'kind', title: 'Hồ sơ', render: r => <div>GN-{r.id} · {ALLOCATION_KINDS[r.kind]}<p className="text-xs">{r.fromUnitName} → {r.toUnitName}</p></div> },
    { key: 'requestedDate', title: 'Ngày giao', render: r => date(r.requestedDate) },
    { key: 'stage', title: 'Trạng thái', render: r => <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-900">{ALLOCATION_STAGES[r.stage] || 'Chưa rõ trạng thái'}</span> },
    { key: 'user', title: 'Người lập', render: r => r.createdBy?.fullName || '—' },
    { key: 'actions', title: 'Tác vụ', render: r => <Button type="button" variant="outline" size="sm" onClick={() => showDetail(r)}>Xem / Xử lý</Button> },
  ];
  const openDecision = (row: AllocationRecord, nextAction?: string) => { showDetail(row); if (nextAction) setAction(nextAction); };
  const decisionColumns = recordColumns.map(column => column.key === 'stage' ? { ...column, render: (row: AllocationRecord) => row.stage === 'REVIEWED' ? 'Chờ ghi quyết định' : 'Chờ xem xét' } : column.key === 'user' ? { ...column, title: 'User', render: (row: AllocationRecord) => <span>{row.createdBy?.fullName || '—'}{row.createdBy?.username ? ' ('+row.createdBy.username+')' : ''}</span> } : column.key === 'actions' ? { ...column, render: (row: AllocationRecord) => <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => openDecision(row)}>Xem hồ sơ</Button>{row.allowedActions?.includes('decision') && <Button size="sm" onClick={() => openDecision(row,'decision')}>Ghi quyết định TGĐ</Button>}</div> } : column);
  const openRequest = (r: VehicleRequest) => { setRequest(r); setDetail(null); setCompose(null); setForm({ plan: r.plan || 'INITIAL_ALLOCATION' }); setAction(''); setFormError(''); };
  const requestColumns: Column<VehicleRequest>[] = [
    { key: 'id', title: 'Yêu cầu', render: r => <div><b>YC-{r.id} · {r.managementUnit.name}</b><p className="text-xs">{r.quantity} × {r.vehicleType.name}</p></div> },
    { key: 'purpose', title: 'Nhu cầu', render: r => <div>{r.purpose}<p className="text-xs">{date(r.startAt)} – {date(r.endAt)}</p></div> },
    { key: 'stage', title: 'Trạng thái', render: r => REQUEST_STAGES[r.stage] || 'Chưa rõ trạng thái' },
    { key: 'user', title: 'Ngày lập', render: r => date(r.createdAt) },
    { key: 'actions', title: 'Tác vụ', render: r => <Button type="button" variant="outline" size="sm" onClick={() => openRequest(r)}>Xem / Xử lý</Button> },
  ];
  const records = data.records.filter(r => (selectedKLH === 'ALL' || r.complexCode === selectedKLH));
  return <section className={hideIntro || historyDetail ? undefined : 'min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4'}>
    {!historyDetail && <h1 className="sr-only">{decisions ? 'Quyết định TGĐ' : requestsOnly ? 'Nhu cầu bổ sung xe' : 'Phân xe'}</h1>}
    {error && <p role="alert" className={hideIntro ? 'mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700' : 'text-red-700'}>{error}</p>}
    {decisions && <AllocationDecisionsBoard records={records.filter(row => ['PROPOSED','REVIEWED'].includes(row.stage))} columns={decisionColumns} loading={loading} onOpen={openDecision} onDirect={data.directAllowed ? () => { open('DIRECT'); patch('decisionDate', today()); } : undefined} />}
    {requestsOnly && <VehicleRequestsBoard actions={canUseScreen('vehicleRequests', 'create') && <Button type="button" onClick={() => open('REQUEST')}>Yêu cầu bổ sung xe</Button>} records={data.requests.filter(r => selectedKLH === 'ALL' || r.managementUnit.complexCode === selectedKLH)} columns={requestColumns} onOpen={openRequest} />}
    <Modal isOpen={!!compose || !!detail || !!request} onClose={close} size="xl" title={compose === 'REQUEST' ? 'Gửi yêu cầu bổ sung xe' : compose === 'DIRECT' ? 'Lập phiếu theo chỉ đạo TGĐ' : compose ? `Chuẩn bị ${ALLOCATION_KINDS[compose].toLowerCase()}` : detail ? `GN-${detail.id} · ${ALLOCATION_KINDS[detail.kind]} · ${detail.assetCode}` : `Yêu cầu YC-${request?.id}`} footer={null}>
      <form onSubmit={save} className="space-y-4">
        {compose === 'TRANSFER' && request && <FleetSourceSuggestions key={request.id} request={request} allowedKeys={assets.filter(asset => !keys.includes(asset.key)).map(asset => asset.key)} onChoose={key => setKeys(current => current.includes(key) ? current : [...current, key])} />}
        {request && !compose && canUseScreen('allocation', 'create') && <FleetSourceSuggestions key={request.id} request={request} />}
        {compose && <>
          {target && <p className="rounded-xl bg-slate-50 p-3 text-sm">{target.name}: {data.assets.filter(asset => asset.managementUnitId === target.id && !isArchivedAllocationAsset(asset)).length} Xe/MMTB đang phân bổ theo hồ sơ.</p>}
          {compose === 'RECALL' ? <p className="rounded-xl bg-amber-50 p-3 text-sm">Xác nhận thu hồi sẽ chuyển về Chưa phân bổ. Cần biên bản bàn giao.</p> : <label className="block text-sm font-semibold">{compose === 'REQUEST' ? 'XN yêu cầu' : 'XN nhận / XN yêu cầu'}<SearchableSelect appearance="form" className={compose === 'REQUEST' ? undefined : input} ariaLabel={compose === 'REQUEST' ? 'XN yêu cầu' : 'XN nhận hồ sơ'} disabled={compose === 'REQUEST' && unitOptions.length === 1} value={form.toUnitId || ''} required options={unitOptions} onChange={v => patch('toUnitId', v)} /></label>}
          {compose === 'REQUEST' ? <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Loại xe<SearchableSelect appearance="form" ariaLabel="Loại xe yêu cầu" required value={form.vehicleTypeId || ''} onChange={v => patch('vehicleTypeId', v)} options={data.types.map(t => ({ value: String(t.id), label: t.name, subLabel: t.code }))} /></label>{field('quantity', 'Số lượng', 'number')}{field('startAt', 'Cần từ ngày', 'date')}{field('endAt', 'Đến ngày', 'date')}</div> : <>
            <SearchableSelect appearance="form" ariaLabel="Xe lập hồ sơ giao nhận" value="" options={assets.filter(a => !keys.includes(a.key)).map(a => ({ value: a.key, label: `${a.code} · ${a.name}`, subLabel: `${a.complexCode} · ${data.units.find(u => u.id === a.managementUnitId)?.name || 'Chưa phân bổ'}` }))} placeholder="Tìm và thêm xe/MMTB" onChange={v => v && setKeys(k => [...k, v])} />
            {keys.map(k => <div key={k} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-2 text-sm"><span>{data.assets.find(a => a.key === k)?.code} · {data.assets.find(a => a.key === k)?.name}</span><Button type="button" variant="outline" size="sm" onClick={() => setKeys(old => old.filter(v => v !== k))}>Bỏ</Button></div>)}
            {field('requestedDate', 'Ngày bàn giao dự kiến', 'date')}{field('destination', 'Nơi tập kết / nơi nhận', 'text', false)}
          </>}
          {compose === 'DIRECT' && <><div className="grid gap-3 sm:grid-cols-2">{field('decisionBy', 'Người quyết định')}{field('decisionDate', 'Ngày quyết định', 'date')}{field('decisionRef', 'Số văn bản / căn cứ chỉ đạo')}{field('decisionNote', 'Nội dung chỉ đạo')}</div><FleetFileInput links={links} onLinksChange={setLinks} label="Minh chứng chỉ đạo TGĐ" disabled={busy} /></>}
          {field('purpose', 'Công việc / mục đích bàn giao')}{field('reason', 'Lý do và căn cứ')}{compose === 'REQUEST' && <FleetFileInput links={links} onLinksChange={setLinks} label="Minh chứng nhu cầu (tùy chọn)" disabled={busy} />}
          {compose !== 'REQUEST' && <fieldset className="rounded-xl border p-3"><legend className="px-1 text-sm font-semibold">Công việc được phép theo mục đích bàn giao</legend><p className="mb-2 text-xs text-slate-600">Dùng đối chiếu UC19. Để trống: chưa đủ căn cứ.</p><div className="flex flex-wrap gap-3">{[...new Map(data.types.filter(type => keys.some(key => data.assets.find(asset => asset.key === key)?.vehicleTypeId === type.id)).flatMap(type => type.allowedWorkItems || []).map(job => [job.id, job])).values()].map(job => <label key={job.id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={(form.purposeJobIds || '').split(',').includes(job.id)} onChange={e => { const ids = (form.purposeJobIds || '').split(',').filter(Boolean); patch('purposeJobIds', (e.target.checked ? [...ids, job.id] : ids.filter(id => id !== job.id)).join(',')); }} />{job.name}</label>)}</div></fieldset>}
          <div className="flex flex-wrap gap-2">{[...new Set(data.types.filter(type => compose === 'REQUEST' ? String(type.id) === form.vehicleTypeId : keys.some(key => data.assets.find(asset => asset.key === key)?.vehicleTypeId === type.id)).flatMap(type => type.allowedWorkItems?.map(item => item.name) || []))].map(name => <Button key={name} type="button" size="sm" variant="outline" onClick={() => patch('purpose', name)}>{name}</Button>)}</div>
          {request && <p className="text-sm text-emerald-800">Liên kết nhu cầu YC-{request.id}</p>}
        </>}
        {detail && <>
          <dl className="grid gap-3 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2"><div><dt>Đơn vị</dt><dd>{detail.fromUnitName} → {detail.toUnitName}</dd></div><div><dt>Trạng thái</dt><dd>{ALLOCATION_STAGES[detail.stage] || 'Chưa rõ trạng thái'}</dd></div><div><dt>Ngày lập phiếu</dt><dd>{date(detail.createdAt)}</dd></div>{detail.workflow.plannedDate && <div><dt>Ngày giao dự kiến</dt><dd>{date(detail.workflow.plannedDate)}</dd></div>}<div><dt>{detail.kind === 'ADMIN_BASELINE' ? 'Căn cứ tạm từ ngày' : 'Ngày hiệu lực'}</dt><dd>{detail.stage === 'COMPLETED' ? date(detail.requestedDate) : detail.stage === 'RETURNED' ? 'Chưa có' : 'Chờ bên nhận xác nhận'}</dd></div>{detail.stage !== 'COMPLETED' && detail.workflow.condition && <div><dt>Ngày ghi trên biên bản</dt><dd>{date(detail.requestedDate)}</dd></div>}{detail.receivedAt && <div><dt>Thời điểm xác nhận nhận</dt><dd>{new Date(detail.receivedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' })}</dd></div>}<div><dt>Mục đích</dt><dd>{detail.workflow.purpose}</dd></div><div><dt>Căn cứ</dt><dd>{detail.reason}</dd></div></dl>
          {detail.kind === 'ADMIN_BASELINE' && <div className="rounded-xl bg-amber-50 p-3 text-sm"><p>Nháp ban đầu · Căn cứ tạm từ đơn vị sử dụng đang lưu.</p><p><strong>Người cấp biên bản mặc định</strong> {allocationDocumentAuthor(detail) ?? 'Chưa ghi nhận'}</p></div>}
          {detail.workflow.proposedPurpose !== undefined && <p className="text-sm">Mục đích đề xuất: {detail.workflow.proposedPurpose}</p>}
          {(['proposedJobIds', 'purposeJobIds'] as const).map(key => {
            const jobs = detail.workflow[key];
            return jobs?.length ? <p className="text-sm" key={key}>{key === 'proposedJobIds' ? 'Công việc đề xuất' : 'Công việc được phép'}: {jobs.map(id => detail.allowedWorkItems?.find(job => job.id === id)?.name || id).join(', ')}</p> : null;
          })}
          {detail.workflow.decision && <div className="rounded-xl border p-3 text-sm"><b>Quyết định đã ghi nhận</b><p>{detail.workflow.decision.by} · {date(detail.workflow.decision.date)} · {detail.workflow.decision.reference}</p><p>{detail.workflow.decision.note}</p>{detail.workflow.decision.recordedBy && <p className="mt-2 text-emerald-800">Người ghi nhận: {detail.workflow.decision.recordedBy.fullName} ({detail.workflow.decision.recordedBy.username}) · {detail.workflow.decision.recordedByGroupCode || 'Quản trị'}{detail.workflow.decision.recordedForGroupCode === 'A02' ? ' · Ghi nhận hộ A02' : ''}</p>}{detail.workflow.decision.adjusted && <p className="text-amber-800">Điều chỉnh theo chỉ đạo TGĐ · XN đề xuất: {units.find(u => u.id === detail.workflow.proposedUnitId)?.name || 'Ban Cơ giới'}</p>}</div>}
          {detail.workflow.condition && <div className="rounded-xl border p-3 text-sm"><b>{allocationActionLabel('prepare_handover', detail.kind).replace('Lập biên bản', 'Biên bản')} {detail.workflow.condition.reference}</b><p className="mt-1"><strong>Người lập biên bản</strong> {allocationDocumentAuthor(detail) ?? 'Chưa ghi nhận'}</p><p>{detail.workflow.condition.description}</p><p>Đồng hồ: {detail.workflow.condition.meter} {detail.workflow.condition.meterType === 'KM' ? 'km' : 'giờ'} · Nhiên liệu: {detail.workflow.condition.fuel} lít</p><p>Phụ kiện: {detail.workflow.condition.accessories}</p></div>}
          <FleetDocuments path={`/fleet-transfers/${detail.id}/documents`} documents={detail.documents || []} />
          {detail.events.map((e, i) => <div key={i} className="border-l-2 border-emerald-200 pl-3 text-sm"><b>{allocationActionLabel(e.action, detail.kind)}</b> · {e.actorName || (e.action === 'propose' && detail.createdBy?.fullName) || 'Chưa ghi nhận tên'}{e.actorUsername ? ' (' + e.actorUsername + ')' : ''}{e.actorGroupCode ? ' · ' + e.actorGroupCode : ''} · {new Date(e.at).toLocaleString('vi-VN')}<p>{e.note}</p></div>)}
          <div className="flex flex-wrap gap-2">{detail.allowedActions?.map(a => <Button type="button" key={a} variant={a === action ? 'primary' : 'outline'} onClick={() => { setAction(a); setFormError(''); }}>{allocationActionLabel(a, detail.kind)}</Button>)}</div>
          {action === 'decision' && <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Kết quả<SelectText aria-label="Kết quả quyết định" className={input} value={form.decision} onChange={v => patch('decision', v)}><option value="AGREED">Đồng ý đề xuất</option><option value="ADJUSTED">Điều chỉnh XN nhận</option><option value="REJECTED">Không đồng ý</option></SelectText></label>{field('decisionBy', 'Người quyết định')}{field('decisionDate', 'Ngày quyết định', 'date')}{field('decisionRef', 'Số văn bản / căn cứ chỉ đạo')}{detail.kind !== 'RECALL' && <label className="text-sm font-semibold">XN theo quyết định<SearchableSelect appearance="form" ariaLabel="XN theo quyết định" value={form.toUnitId || ''} options={unitOptions} onChange={v => patch('toUnitId', v)} /></label>}</div>}
          {action === 'decision' && form.decision === 'ADJUSTED' && <div className="space-y-2">
            {field('decidedPurpose', 'Mục đích bàn giao tại XN nhận mới')}
            <fieldset className="rounded-xl border p-3"><legend>Công việc được phép tại XN nhận mới</legend>
              {detail.allowedWorkItems?.map(job => <label key={job.id} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" checked={(form.decidedJobs || '').split(',').includes(job.id)} onChange={event => {
                  const ids = (form.decidedJobs || '').split(',').filter(Boolean);
                  patch('decidedJobs', (event.target.checked ? [...ids, job.id] : ids.filter(id => id !== job.id)).join(','));
                }} />{job.name}</label>)}
            </fieldset>
          </div>}
          {action === 'prepare_handover' && <><div className="grid gap-3 sm:grid-cols-2">{field('handoverRef', 'Số biên bản bàn giao / thu hồi')}{field('handoverDate', 'Ngày bàn giao thực tế', 'date')}{field('handoverPerson', 'Người giao thực tế')}{field('receiverPerson', 'Người nhận thực tế')}{field('condition', 'Tình trạng khi giao')}<label className="text-sm font-semibold">Loại đồng hồ<SelectText className={input} value={form.meterType} onChange={v => patch('meterType', v)}><option value="HOURS">Giờ máy</option><option value="KM">Kilomet</option></SelectText></label>{field('meter', 'Chỉ số đồng hồ', 'number')}{field('fuel', 'Nhiên liệu khi giao (lít)', 'number')}{field('accessories', 'Phụ kiện đi kèm')}</div><FleetFileInput links={links} onLinksChange={setLinks} label="Biên bản đã ký / ảnh hiện trạng" disabled={busy} /></>}
          <Link className="block text-sm text-emerald-800 underline" to={`/doi-xe/ho-so-xe?assetType=${detail.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}&assetId=${detail.vehicleId || detail.implementId}`}>Mở hồ sơ xe và lịch sử</Link>
        </>}
        {request && !compose && <>
          <p>{request.managementUnit.name} · {request.quantity} × {request.vehicleType.name}</p><p>{date(request.startAt)} – {date(request.endAt)} · {REQUEST_STAGES[request.stage] || 'Chưa rõ trạng thái'}</p><p>{request.purpose} · {request.reason}</p>{request.proposal && <p>Đề xuất: {request.proposal}</p>}{request.decisionNote && <p>Quyết định: {request.decisionNote}</p>}
          <FleetDocuments path={`/allocation-workflow/requests/${request.id}/documents`} documents={request.documents || []} /><ol className="space-y-2">{request.events.map((event, index) => <li key={index} className="border-l-2 border-emerald-200 pl-3 text-sm"><b>{({ submit: 'Lập đơn', mark_seen: 'Đã xem', consider: 'Đang xem xét', propose: 'Đề xuất phương án', decide: 'Chốt phương án', reopen: 'Mở lại', fulfilled: 'Hoàn thành' } as Record<string,string>)[event.action] || event.action}</b> · {event.actorName || (event.actorId ? `Tài khoản #${event.actorId}` : 'Hệ thống')} · {new Date(event.at).toLocaleString('vi-VN')}<p>{event.note}</p></li>)}</ol>
          <p>Hồ sơ liên quan: {request.transfers.map(r => `GN-${r.id} (${ALLOCATION_STAGES[r.stage] || 'Chưa rõ trạng thái'})`).join(', ') || '—'} {request.borrowings.map(r => r.code).join(', ')}</p>
          {request.stage === 'APPROVED' && request.plan && request.plan !== 'BORROWING' && canUsePath('/doi-xe/phan-xe', 'create') && <Link className="text-emerald-800 underline" to={`/doi-xe/phan-xe?requestId=${request.id}`}>Lập phiếu tại Phân xe</Link>}
          {request.stage === 'APPROVED' && request.plan === 'BORROWING' && <Link to={`/doi-xe/tiep-nhan?compose=1&requestId=${request.id}`} className="text-emerald-800 underline">Lập phiếu mượn theo nhu cầu</Link>}
          <div className="flex flex-wrap gap-2">{canUseScreen('vehicleRequests', 'confirm') && <>{request.stage === 'SUBMITTED' && <Button type="button" onClick={() => requestAction('mark_seen')}>Đánh dấu đã xem</Button>}{['SUBMITTED','SEEN'].includes(request.stage) && <Button type="button" onClick={() => requestAction('consider')}>Bắt đầu xem xét</Button>}</>}{['SUBMITTED', 'SEEN', 'CONSIDERING', 'PROPOSED'].includes(request.stage) && <>{canUseScreen('vehicleRequests', 'edit') && <Button type="button" onClick={() => requestAction('propose')}>Đề xuất phương án</Button>}{canUseScreen('vehicleRequests', 'approve') && <Button type="button" onClick={() => requestAction('decide')}>Chốt phương án</Button>}</>}{request.stage === 'UNMET' && canUseScreen('vehicleRequests', 'edit') && <Button type="button" onClick={() => requestAction('reopen')}>Mở lại nhu cầu</Button>}</div>
          {action && !['mark_seen','consider'].includes(action) && <SelectText aria-label="Phương án đáp ứng" className={input} value={form.plan || ''} onChange={v => patch('plan', v)}>{Object.entries({ ...ALLOCATION_KINDS, BORROWING: 'Mượn xe', UNMET: 'Chưa đáp ứng' }).filter(([k]) => k !== 'RECALL').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectText>}
        </>}
        {action && field('note', ['receive', 'handover'].includes(action) ? 'Nội dung xác nhận hiện trạng' : 'Nội dung / lý do')}
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={close} disabled={busy}>Đóng</Button>{(compose || action) && <Button type="submit" disabled={busy}>{busy ? 'Đang lưu...' : compose ? 'Lưu và gửi đề xuất' : 'Xác nhận thao tác'}</Button>}</div>
      </form>
    </Modal>
  </section>;
}
