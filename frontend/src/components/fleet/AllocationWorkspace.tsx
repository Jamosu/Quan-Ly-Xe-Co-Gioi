import { Building2, ChevronDown, Send } from 'lucide-react';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { splitDocumentLinks } from '../../utils/documentLinks';
import { VehicleRequestsBoard } from './VehicleRequestsBoard';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { allocationWorkflowApi as api, AllocationContext, AllocationRecord, allocationActionLabel, allocationDocumentAuthor, ALLOCATION_KINDS, ALLOCATION_STAGES, REQUEST_STAGES, VehicleRequest } from '../../api/allocationWorkflowApi';
import { isAssetUnassigned } from '../../api/fleetTransfersApi';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions, canUseScreen } from '../../store/usePermissions';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';
import { SelectText } from '../common/SelectText';
import { DataTable, type Column } from '../data-display/DataTable';
import { FleetFileInput, fleetDocumentLinkError } from './FleetFileInput';
import { FleetDocuments } from './FleetDocuments';
import { FleetSourceSuggestions } from './FleetSourceSuggestions';
import { FleetAssetSelection } from './FleetAssetSelection';
import { isArchivedAllocationAsset } from '../../utils/fleetAllocation';

function RequestTask({ label, onOpen }: { label: string; onOpen: () => void }) {
  return <Button type="button" variant={label === 'Theo dõi' ? 'outline' : 'primary'} size="sm" onClick={event => { event.stopPropagation(); onOpen(); }}>{label}</Button>;
}

const input = 'mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base';
const date = (s?: string | null) => s ? new Date(s).toLocaleDateString('vi-VN', { timeZone: 'Asia/Bangkok' }) : '—';
const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const requestContent = ({ purpose, reason }: VehicleRequest) => purpose === reason ? purpose : [purpose, reason].filter(Boolean).join(' · ');
const message = (e: unknown) => { const m = (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message; return Array.isArray(m) ? m.join(' · ') : m || 'Không lưu được hồ sơ. Vui lòng thử lại.'; };
const initialContext: AllocationContext = { units: [], assets: [], types: [], records: [], requests: [] };
type Compose = 'INITIAL_ALLOCATION' | 'TRANSFER' | 'RECALL' | 'REQUEST';
export type AllocationSelection = { kind: 'INITIAL_ALLOCATION' | 'TRANSFER' | 'RECALL'; assetKeys: string[] };

interface HistoryDetail {
  record: AllocationRecord;
  units: AllocationContext['units'];
  onClose: () => void;
  onChanged: () => void;
}

export function AllocationWorkspace({ mode = 'assignment', selection, hideAssignmentIntro = false, historyDetail }: {
  mode?: 'assignment' | 'history' | 'requests';
  selection?: AllocationSelection | null;
  hideAssignmentIntro?: boolean;
  historyDetail?: HistoryDetail;
}) {
  const openedSelection = useRef<AllocationSelection | null>(null);
  const requestsOnly = mode === 'requests';
  const hideIntro = mode === 'assignment' && hideAssignmentIntro;
  const [recallNotice, setRecallNotice] = useState('');
  const openedNotice = useRef(0);
  const loadVersion = useRef(0);
  const [links, setLinks] = useState('');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const access = usePermissions(s => s.access);
  const trackingOnly = ['A04', 'A05'].includes(access?.groupCode || '');
  const selectedKLH = useAppStore(s => s.selectedKLH);
  const [data, setData] = useState(initialContext), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [compose, setCompose] = useState<Compose | null>(null), [detail, setDetail] = useState<AllocationRecord | null>(null), [request, setRequest] = useState<VehicleRequest | null>(null);
  const [action, setAction] = useState(''), [form, setForm] = useState<Record<string, string>>({}), [keys, setKeys] = useState<string[]>([]), [busy, setBusy] = useState(false), [formError, setFormError] = useState('');
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    try {
      const next = await api.context();
      if (version !== loadVersion.current) return;
      if (!next || !Array.isArray(next.units) || !Array.isArray(next.records) || !Array.isArray(next.requests)) throw new Error('Dữ liệu giao nhận không hợp lệ.');
      setData(next);
      setDetail(previous => previous ? next.records.find(record => record.id === previous.id) || null : null);
      setError('');
    } catch (e) {
      if (version === loadVersion.current) setError(message(e));
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, []);
  useEffect(() => { if (historyDetail) return; void load(); const refresh = () => void load(); window.addEventListener('thaco_refresh_current_page', refresh); window.addEventListener('operational-data-updated', refresh); return () => { window.removeEventListener('thaco_refresh_current_page', refresh); window.removeEventListener('operational-data-updated', refresh); }; }, [load, access, historyDetail]);
  useEffect(() => {
    if (!compose || compose === 'REQUEST') return;
    const refreshDepots = () => void load();
    window.addEventListener('focus', refreshDepots);
    return () => window.removeEventListener('focus', refreshDepots);
  }, [compose, load]);
  const open = (kind: Compose, demand?: VehicleRequest) => { setCompose(kind); setRequest(demand || null); setDetail(null); setAction(''); setForm({ requestedDate: today(), startAt: today(), endAt: today(), quantity: '1', toUnitId: demand ? String(demand.managementUnitId) : '', requestId: demand ? String(demand.id) : '', purpose: demand ? requestContent(demand) : '' }); setKeys([]); setLinks(''); setFormError(''); };
  useEffect(() => {
    if (!selection || openedSelection.current === selection || loading || mode !== 'assignment' || !canUseScreen('allocation', 'create')) return;
    openedSelection.current = selection;
    const selected = selection.assetKeys.map(key => data.assets.find(item => item.key === key));
    if (selected.length > 100 || selected.some(asset => !asset || isArchivedAllocationAsset(asset) || (selectedKLH !== 'ALL' && asset.complexCode !== selectedKLH) || (selection.kind === 'INITIAL_ALLOCATION' ? !isAssetUnassigned(asset) : !asset.managementUnitId) || asset.complexCode !== selected[0]?.complexCode || asset.managementUnitId !== selected[0]?.managementUnitId)) {
      setError('Xe không còn phù hợp với nghiệp vụ đã chọn. Vui lòng tải lại danh sách.');
      return;
    }
    setRecallNotice('');
    open(selection.kind);
    if (selected[0]?.managementUnitId) patch('fromUnitId', String(selected[0].managementUnitId));
    setKeys(selection.assetKeys);
  }, [selection, loading, data.assets, mode, selectedKLH, access]);
  const close = () => { if (!busy) { historyDetail?.onClose(); setCompose(null); setDetail(null); setRequest(null); setAction(''); setFormError(''); setLinks(''); } };
  const requestAction = (next: string) => { setAction(next); setForm(f => ({ ...f, plan: request?.plan || 'INITIAL_ALLOCATION', note: next === 'mark_seen' ? 'Đã xem hồ sơ nhu cầu.' : next === 'consider' ? 'Bắt đầu xem xét phương án đáp ứng.' : '' })); setFormError(''); };
  const patch = (key: string, value: string) => setForm(f => ({ ...f, [key]: value }));
  const units = (historyDetail?.units ?? data.units).filter(u => selectedKLH === 'ALL' || u.complexCode === selectedKLH);
  const complexNames = new Map(useScopeCatalog('COMPLEX')?.map(row => [row.code, row.name]));
  const signed = compose === 'INITIAL_ALLOCATION' || compose === 'TRANSFER' || action === 'complete_signed';
  const selectedAssets = keys.flatMap(key => data.assets.find(asset => asset.key === key) ?? []);
  const selectedSource = selectedAssets[0];
  const usesSourceUnit = compose === 'TRANSFER' || compose === 'RECALL';
  const unitOption = (unit: AllocationContext['units'][number]) => ({
    value: String(unit.id), label: unit.name, searchText: unit.code, subLabel: complexNames.get(unit.complexCode),
  });
  const scopedAssets = data.assets.filter(asset => !isArchivedAllocationAsset(asset)
    && (selectedKLH === 'ALL' || asset.complexCode === selectedKLH));
  const unitsWithAssets = new Set(scopedAssets.map(asset => asset.managementUnitId));
  const sourceUnits = units.filter(unit => unitsWithAssets.has(unit.id));
  const sourceUnit = units.find(unit => String(unit.id) === form.fromUnitId);
  const batchComplex = usesSourceUnit ? sourceUnit?.complexCode : selectedSource?.complexCode;
  const destinations = compose === 'TRANSFER' ? data.destinationUnits ?? units : units;
  const availableDestinations = destinations.filter(unit => (selectedKLH === 'ALL' || unit.complexCode === selectedKLH)
    && (!batchComplex || unit.complexCode === batchComplex)
    && (!usesSourceUnit || unit.id !== sourceUnit?.id));
  const unitOptions = availableDestinations.map(unitOption);
  const target = compose === 'REQUEST' && availableDestinations.length === 1
    ? availableDestinations[0] : availableDestinations.find(unit => String(unit.id) === form.toUnitId);
  const depotOptions = (data.depots ?? []).filter(depot => compose === 'RECALL'
    ? depot.complexCode === sourceUnit?.complexCode
    : !!target && depot.unitIds.includes(target.id));
  const selectedDepot = depotOptions.find(depot => String(depot.id) === form.depotId);
  const assets = scopedAssets.filter(asset =>
    (!batchComplex || asset.complexCode === batchComplex)
    && (!target || asset.complexCode === target.complexCode && asset.managementUnitId !== target.id)
    && (compose === 'INITIAL_ALLOCATION' ? isAssetUnassigned(asset) : !!sourceUnit && asset.managementUnitId === sourceUnit.id)
    && (!request || asset.vehicleTypeId === request.vehicleTypeId));
  const suggestedAssets = sourceUnit ? assets : scopedAssets.filter(asset =>
    asset.managementUnitId && sourceUnits.some(unit => unit.id === asset.managementUnitId)
    && asset.managementUnitId !== target?.id && asset.complexCode === target?.complexCode && asset.vehicleTypeId === request?.vehicleTypeId);
  const field = (key: string, label: string, type = 'text', required = true) => <label className="block min-w-0 text-sm font-semibold">{label}<input aria-label={label} type={type} required={required} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined} className={input} value={form[key] || ''} onChange={e => patch(key, e.target.value)} /></label>;
  const showDetail = (row: AllocationRecord) => { setDetail(row); setRequest(null); setCompose(null); setAction(''); setLinks(''); setFormError(''); setForm({ handoverDate: today(), decisionDate: today(), decision: 'AGREED', decisionBy: '', decisionRef: '', toUnitId: row.toUnitId ? String(row.toUnitId) : '', handoverPerson: row.handoverPerson || '', receiverPerson: row.receiverPerson || '', meterType: 'HOURS' }); };
  const linkedRecord = historyDetail?.record;
  useEffect(() => { if (linkedRecord) showDetail(linkedRecord); }, [linkedRecord]);
  useEffect(() => { if (trackingOnly || mode !== 'assignment' || !canUseScreen('allocation', 'create')) return; const id = Number(params.get('requestId')); const demand = data.requests.find(r => r.id === id && r.stage === 'APPROVED'); if (demand && ['INITIAL_ALLOCATION', 'TRANSFER'].includes(demand.plan || '') && openedNotice.current !== -id) { openedNotice.current = -id; open(demand.plan as Compose, demand); } }, [data.requests, mode, params, trackingOnly]);
  const purposeLabel = compose === 'REQUEST' ? 'Công việc và lý do yêu cầu xe' : 'Mục đích và lý do bàn giao';
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setFormError('');
    try {
      const purpose = form.purpose?.trim();
      if (compose === 'REQUEST') {
        if (!purpose) throw new Error('Nhập công việc và lý do yêu cầu xe.');
        if (!target) throw new Error('Chọn XN yêu cầu trong phạm vi được cấp.');
        if (links.trim() && fleetDocumentLinkError(splitDocumentLinks(links))) throw new Error(fleetDocumentLinkError(splitDocumentLinks(links)));
        await api.request({ documentUrls: splitDocumentLinks(links), managementUnitId: target.id, vehicleTypeId: Number(form.vehicleTypeId), quantity: Number(form.quantity), startAt: form.startAt, endAt: form.endAt, purpose, reason: purpose });
      }
      else if (compose) {
        if (!keys.length) throw new Error('Chọn ít nhất một xe/MMTB.');
        if (compose !== 'RECALL' && !target) throw new Error('Chọn xí nghiệp nhận hợp lệ.');
        if (keys.some(key => !assets.some(asset => asset.key === key))) throw new Error('Xe đã chọn không còn phù hợp. Kiểm tra lại danh sách xe và đơn vị.');
        if (!selectedDepot) throw new Error('Chọn bãi tập kết trước khi lưu.');
        const selectedAssets = keys.map(key => { const a = data.assets.find(a => a.key === key)!; return { assetType: a.assetType, assetId: a.id }; });
        if (compose === 'RECALL') {
          if (!sourceUnit) throw new Error('Chọn xí nghiệp giao.');
          const recalled = await api.recall({ assets: selectedAssets, fromUnitId: sourceUnit.id,
            destinationDepotId: selectedDepot.id, reason: form.reason?.trim() || undefined });
          setRecallNotice('Đã thu hồi ' + recalled.length + ' xe/MMTB về ' + selectedDepot.name + ' · ' + recalled.map(row => 'GN-' + row.id).join(', '));
        } else {
          if (!purpose) throw new Error('Nhập mục đích và lý do bàn giao.');
          if (purpose.length > 2000) throw new Error('Rút gọn nội dung bàn giao còn tối đa 2.000 ký tự.');
          const proposal = { kind: compose, assets: selectedAssets, toUnitId: Number(form.toUnitId), requestedDate: form.requestedDate, purpose, reason: purpose, destinationDepotId: selectedDepot.id, requestId: form.requestId ? Number(form.requestId) : undefined };
          const documentUrls = splitDocumentLinks(links);
          const fileError = fleetDocumentLinkError(documentUrls);
          if (fileError) throw new Error(fileError);
          const records = await api.recordSigned({ ...proposal, documentUrls, handoverRef: form.handoverRef });
          setCompose(null);
          setRequest(null);
          window.dispatchEvent(new Event('allocation-records-changed'));
          navigate(`/doi-xe/lich-su?transferId=${records[0].id}`);
          return;
        }
      } else if (detail && action) {
        if (!detail.allowedActions?.includes(action)) throw new Error('Quyền hoặc bước xử lý đã thay đổi. Mở lại phiếu để tiếp tục.');
        if (action === 'prepare_handover' && (!detail.documents?.length || detail.workflow.decision?.result === 'DIRECT' && !detail.workflow.condition) && fleetDocumentLinkError(splitDocumentLinks(links))) throw new Error(fleetDocumentLinkError(splitDocumentLinks(links)));
        if (action === 'complete_signed') {
          const fileError = fleetDocumentLinkError(splitDocumentLinks(links));
          if (fileError) throw new Error(fileError);
        }
        await api.advance(detail.id, { ...form, documentUrls: splitDocumentLinks(links), toUnitId: detail.kind === 'RECALL' ? undefined : Number(form.toUnitId), meter: form.meter ? Number(form.meter) : form.meter === '0' ? 0 : undefined, fuel: form.fuel ? Number(form.fuel) : form.fuel === '0' ? 0 : undefined, action, expectedVersion: detail.workflow.version, note: action === 'complete_signed' ? form.handoverRef : form.note });
      } else if (request && action) await api.plan(request.id, { action, plan: form.plan, note: form.note, expectedUpdatedAt: request.updatedAt });
      setCompose(null); setDetail(null); setRequest(null); setAction('');
      if (historyDetail) historyDetail.onChanged(); else await load();
      window.dispatchEvent(new Event('allocation-records-changed')); window.dispatchEvent(new Event('thaco_alerts_refresh'));
    } catch (e) { setFormError(e instanceof Error && !('response' in e) ? e.message : message(e)); } finally { setBusy(false); }
  };
  const openRequest = (r: VehicleRequest) => { setRequest(r); setDetail(null); setCompose(null); setForm({ plan: r.plan || 'INITIAL_ALLOCATION' }); setAction(''); setFormError(''); };
  const requestSteps = (stage: string) => {
    const steps: { key: string; label: string }[] = [];
    if (canUseScreen('vehicleRequests', 'confirm')) {
      if (stage === 'SUBMITTED') steps.push({ key: 'mark_seen', label: 'Đánh dấu đã xem' });
      if (['SUBMITTED', 'SEEN'].includes(stage)) steps.push({ key: 'consider', label: 'Bắt đầu xem xét' });
    }
    if (['SUBMITTED', 'SEEN', 'CONSIDERING', 'PROPOSED'].includes(stage)) {
      if (stage === 'PROPOSED' && canUseScreen('vehicleRequests', 'approve')) steps.push({ key: 'decide', label: 'Chốt phương án' });
      if (canUseScreen('vehicleRequests', 'edit')) steps.push({ key: 'propose', label: stage === 'PROPOSED' ? 'Điều chỉnh đề xuất' : 'Đề xuất phương án' });
      if (stage !== 'PROPOSED' && canUseScreen('vehicleRequests', 'approve')) steps.push({ key: 'decide', label: 'Chốt phương án' });
    }
    if (stage === 'UNMET' && canUseScreen('vehicleRequests', 'edit')) steps.push({ key: 'reopen', label: 'Mở lại nhu cầu' });
    return steps;
  };
  const steps = request ? requestSteps(request.stage) : [];
  const canAssign = (r: VehicleRequest) => !trackingOnly && r.stage === 'APPROVED' && (
    r.plan === 'BORROWING' ? canUseScreen('borrowing', 'create') :
    ['INITIAL_ALLOCATION','TRANSFER'].includes(r.plan || '') && canUseScreen('menuAllocation') && canUseScreen('allocation', 'create')
  );
  const requestColumns: Column<VehicleRequest>[] = [
    { key: 'id', title: 'Yêu cầu', render: r => <div><b>YC-{r.id} · {r.managementUnit.name}</b><p className="text-xs">{r.quantity} × {r.vehicleType.name}</p></div> },
    { key: 'purpose', title: 'Nhu cầu', render: r => <div>{r.purpose}<p className="text-xs">{date(r.startAt)} – {date(r.endAt)}</p></div> },
    { key: 'stage', title: 'Trạng thái', render: r => REQUEST_STAGES[r.stage] || 'Chưa rõ trạng thái' },
    { key: 'user', title: 'Ngày lập', render: r => date(r.createdAt) },
    { key: 'actions', title: 'Tác vụ', render: r => <RequestTask label={requestSteps(r.stage).length ? 'Xử lý' : canAssign(r) ? (r.plan === 'BORROWING' ? 'Mượn xe' : 'Phân xe') : 'Theo dõi'} onOpen={() => openRequest(r)} /> },
  ];
  const creatingRequest = compose === 'REQUEST';
  const allocatedCount = compose && target
    ? data.assets.filter(asset => asset.managementUnitId === target.id && !isArchivedAllocationAsset(asset)).length : 0;
  return <section className={hideIntro || historyDetail ? undefined : 'min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4'}>
    {!historyDetail && <h1 className="sr-only">{requestsOnly ? 'Nhu cầu bổ sung xe' : 'Phân xe'}</h1>}
    {recallNotice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{recallNotice}</p>}
    {error && <p role="alert" className={hideIntro ? 'mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700' : 'text-red-700'}>{error}</p>}
    {mode === 'assignment' && !hideIntro && !error && access?.groupCode === 'A04'
      && canUseScreen('allocation') && canUseScreen('menuAllocation') && <DataTable
        title="Xe/MMTB của xí nghiệp" isLoading={loading} showExport={false} useGlobalFilters={false}
        searchPlaceholder="Tìm mã, tên xe/MMTB hoặc đơn vị" rowKey={row => row.key}
        data={scopedAssets.flatMap(asset => {
          const unit = units.find(u => u.id === asset.managementUnitId && u.complexCode === asset.complexCode);
          return unit ? [{ key: asset.key, code: asset.code, name: asset.name,
            kind: asset.assetType === 'VEHICLE' ? 'Xe' : 'MMTB', unit: unit.name }] : [];
        })}
        columns={[
          { key: 'code', title: 'Mã xe/MMTB', sortable: true },
          { key: 'name', title: 'Tên xe/MMTB', sortable: true },
          { key: 'kind', title: 'Phân loại', sortable: true },
          { key: 'unit', title: 'Đơn vị', sortable: true },
        ]}
      />}
    {requestsOnly && <VehicleRequestsBoard canExport={canUseScreen('vehicleRequests', 'export')}
      actions={canUseScreen('vehicleRequests', 'create') && <Button type="button" onClick={() => open('REQUEST')}>Yêu cầu bổ sung xe</Button>}
      records={data.requests.filter(r => selectedKLH === 'ALL' || r.managementUnit.complexCode === selectedKLH)} columns={requestColumns} onOpen={openRequest} />}
    <Modal isOpen={!!compose || !!detail || !!request} onClose={close} size={creatingRequest ? 'lg' : 'xl'} title={compose === 'REQUEST' ? 'Gửi yêu cầu bổ sung xe' : compose ? ALLOCATION_KINDS[compose] + ' xe/MMTB' : detail ? `GN-${detail.id} · ${ALLOCATION_KINDS[detail.kind]} · ${detail.assetCode}` : `Yêu cầu YC-${request?.id}`} footer={creatingRequest ? <>
      <Button type="button" variant="outline" onClick={close} disabled={busy}>Đóng</Button>
      <Button form="vehicle-request-form" type="submit" disabled={busy} icon={<Send size={16} aria-hidden />}>
        {busy ? 'Đang lưu...' : 'Lưu và gửi đề xuất'}
      </Button>
    </> : null}>
      <form id={creatingRequest ? 'vehicle-request-form' : undefined} onSubmit={save} className="space-y-4">
        {compose && <>
          {creatingRequest ? <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-slate-50 px-4 py-3">
              <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
                <Building2 className="shrink-0 text-emerald-700" size={21} aria-hidden />
                <label className="min-w-0 flex-1 text-sm font-semibold">
                  <span className="block text-xs font-medium text-slate-600">XN yêu cầu</span>
                  {unitOptions.length === 1 && target
                    ? <input aria-label="XN yêu cầu" readOnly value={target.name} title={target.name} className="block w-full truncate bg-transparent !px-0 text-base font-semibold" />
                    : <SearchableSelect appearance="form" className={input} ariaLabel="XN yêu cầu" placeholder="Chọn xí nghiệp" disabled={busy} required
                        value={target ? String(target.id) : ''} options={unitOptions} onChange={v => patch('toUnitId', v)} />}
                </label>
              </div>
                {target && <p className="text-sm text-slate-600"><strong className="text-emerald-800">{allocatedCount} xe/MMTB</strong> đang phân bổ theo hồ sơ</p>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block min-w-0 text-sm font-semibold">Loại xe
                  <span className="relative block">
                    <SearchableSelect appearance="form" className={input + ' !pr-9'} ariaLabel="Loại xe yêu cầu" placeholder="Tìm hoặc chọn loại xe" required
                      value={form.vehicleTypeId || ''} onChange={v => patch('vehicleTypeId', v)}
                      options={data.types.map(t => ({ value: String(t.id), label: t.name, subLabel: t.code }))} />
                    <ChevronDown aria-hidden size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  </span>
                </label>
                <label className="block min-w-0 text-sm font-semibold">Số lượng
                  <input className={input} type="number" required min={1} max={100} step={1} value={form.quantity} onChange={e => patch('quantity', e.target.value)} />
                </label>
                {field('startAt', 'Cần từ ngày', 'date')}
                <label className="block min-w-0 text-sm font-semibold">Đến ngày
                  <input className={input} type="date" required min={form.startAt} value={form.endAt} onChange={e => patch('endAt', e.target.value)} />
                </label>
              </div>
            </> : <>
            {target && <p className="rounded-xl bg-slate-50 p-3 text-sm">{target.name}: {allocatedCount} Xe/MMTB đang phân bổ theo hồ sơ.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {usesSourceUnit && <div>
                <label htmlFor="allocation-source-unit" className="mb-1 block text-sm font-semibold">Xí nghiệp giao</label>
                <SearchableSelect inputId="allocation-source-unit" ariaLabel="Xí nghiệp giao"
                  dropdownSearchLabel="Tìm theo mã hoặc tên đơn vị" ignoreDiacritics value={form.fromUnitId || ''}
                  options={sourceUnits.map(unitOption)}
                  placeholder="Chọn xí nghiệp giao" disabled={busy} onChange={value => {
                    if (value === form.fromUnitId) return;
                    setKeys([]);
                    setForm(previous => ({ ...previous, fromUnitId: value, toUnitId: request ? String(request.managementUnitId) : '', depotId: '' }));
                  }} />
              </div>}
              {compose === 'RECALL'
                ? <p className="self-end rounded-xl bg-amber-50 p-3 text-sm">Thu hồi ngay sẽ chuyển xe về Chưa phân bổ tại bãi đã chọn và rút lịch chưa thực hiện từ hôm nay.</p>
                : <label className="block text-sm font-semibold">Xí nghiệp nhận<SearchableSelect appearance="form" className={input} ariaLabel="XN nhận hồ sơ" disabled={busy || (compose === 'TRANSFER' && !sourceUnit)} value={target ? String(target.id) : ''} required options={unitOptions} onChange={v => setForm(f => ({ ...f, toUnitId: v, depotId: '' }))} /></label>}
            </div>
            {compose === 'TRANSFER' && request && <FleetSourceSuggestions key={request.id} request={request}
              allowedKeys={suggestedAssets.filter(asset => keys.length < 100 && !keys.includes(asset.key)).map(asset => asset.key)}
              onChoose={key => {
                const asset = suggestedAssets.find(asset => asset.key === key);
                if (!asset?.managementUnitId || keys.length >= 100 || keys.includes(key)) return;
                if (!sourceUnit) patch('fromUnitId', String(asset.managementUnitId));
                setKeys(current => [...current, key]);
              }} />}
            <FleetAssetSelection inputId="allocation-assets" ariaLabel="Xe lập hồ sơ giao nhận"
              label={compose === 'INITIAL_ALLOCATION' ? 'Xe/MMTB chưa phân bổ' : 'Xe/MMTB của xí nghiệp giao'}
              selected={selectedAssets} options={assets} disabled={busy || (usesSourceUnit && !sourceUnit)} max={100}
              placeholder={usesSourceUnit && !sourceUnit ? 'Chọn xí nghiệp giao trước' : 'Chọn xe/MMTB'}
              describe={asset => [data.types.find(type => type.id === asset.vehicleTypeId)?.name, complexNames.get(asset.complexCode) || asset.complexCode].filter(Boolean).join(' · ')}
              onChange={setKeys} />
            {compose !== 'RECALL' && field('requestedDate', 'Ngày hiệu lực theo chứng từ', 'date')}
            <div className="space-y-1">
              <div className="block min-w-0 text-sm font-semibold">
                <label htmlFor="allocation-destination-depot">{compose === 'RECALL' ? 'Bãi tiếp nhận thu hồi' : 'Bãi tập kết của xí nghiệp nhận'}</label>
                <SearchableSelect inputId="allocation-destination-depot" appearance="form" className={input} ariaLabel="Bãi tập kết"
                  required disabled={!depotOptions.length} value={selectedDepot ? String(selectedDepot.id) : ''}
                  onChange={id => patch('depotId', id)}
                  placeholder={compose === 'RECALL' ? 'Chọn bãi tiếp nhận thu hồi' : target ? 'Chọn bãi tập kết' : 'Chọn xí nghiệp nhận trước'}
                  options={depotOptions.map(depot => ({ value: String(depot.id), label: depot.name, subLabel: depot.address || undefined }))} />
              </div>
              {selectedDepot?.address && <p className="text-sm text-slate-600">{selectedDepot.address}</p>}
              {!loading && (target || compose === 'RECALL' && sourceUnit) && !depotOptions.length && <p className="text-sm text-slate-600">Chưa có bãi tập kết đang hoạt động.</p>}
            </div>
          </>}
          {compose === 'RECALL' ? <label className="block text-sm font-semibold">Ghi chú thu hồi (nếu có)
            <input className={input} maxLength={2000} value={form.reason || ''} onChange={event => patch('reason', event.target.value)} />
          </label> : <>
            <label className="block min-w-0 text-sm font-semibold">{purposeLabel}
              <textarea aria-label={purposeLabel} required rows={2} maxLength={2000} className={input + " font-normal"}
                placeholder={creatingRequest ? 'Ví dụ: Cần thêm máy đào để san nền tại lô 5.' : undefined}
                value={form.purpose || ''} onChange={event => patch('purpose', event.target.value)} />
            </label>
            {creatingRequest && <label className="block min-w-0 text-sm font-semibold">
              Minh chứng nhu cầu <span className="font-normal text-slate-500">(tùy chọn)</span>
              <textarea aria-label="Liên kết - Đường dẫn" rows={2} placeholder="https://..."
                className={input + ' block font-normal'} disabled={busy} value={links}
                onChange={event => setLinks(event.target.value)} />
              <span className="mt-1 block text-xs font-normal text-slate-600">Mỗi dòng một liên kết HTTPS, tối đa 5 liên kết. Cấp quyền xem cho người xử lý.</span>
            </label>}
          </>}
          {request && <p className="text-sm text-emerald-800">Liên kết nhu cầu YC-{request.id}</p>}
        </>}
        {detail && <>
          <dl className="grid gap-3 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2"><div><dt>Đơn vị</dt><dd>{detail.fromUnitName} → {detail.toUnitName}</dd></div><div><dt>Trạng thái</dt><dd>{ALLOCATION_STAGES[detail.stage] || 'Chưa rõ trạng thái'}</dd></div><div><dt>Ngày lập phiếu</dt><dd>{date(detail.createdAt)}</dd></div>{detail.workflow.plannedDate && <div><dt>Ngày giao dự kiến</dt><dd>{date(detail.workflow.plannedDate)}</dd></div>}<div><dt>{detail.kind === 'ADMIN_BASELINE' ? 'Căn cứ tạm từ ngày' : 'Ngày hiệu lực'}</dt><dd>{detail.stage === 'COMPLETED' ? date(detail.requestedDate) : detail.stage === 'RETURNED' ? 'Chưa có' : 'Chờ bên nhận xác nhận'}</dd></div>{detail.stage !== 'COMPLETED' && detail.workflow.condition && <div><dt>Ngày ghi trên biên bản</dt><dd>{date(detail.requestedDate)}</dd></div>}{detail.receivedAt && <div><dt>{detail.workflow.signedHandover ? 'Thời điểm ghi nhận chứng từ' : 'Thời điểm xác nhận nhận'}</dt><dd>{new Date(detail.receivedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' })}</dd></div>}
            <div><dt>{detail.workflow.purpose === detail.reason ? 'Mục đích và lý do bàn giao' : 'Mục đích'}</dt><dd className="whitespace-pre-wrap break-words">{detail.workflow.purpose}</dd></div>
            {detail.reason !== detail.workflow.purpose && <div><dt>Căn cứ</dt><dd className="whitespace-pre-wrap break-words">{detail.reason}</dd></div>}
          </dl>
          {detail.workflow.destinationDepot && <p className="text-sm"><strong>Bãi tập kết</strong> {detail.workflow.destinationDepot.name}{detail.workflow.destinationDepot.address && ` · ${detail.workflow.destinationDepot.address}`}</p>}
          {detail.kind === 'ADMIN_BASELINE' && <div className="rounded-xl bg-amber-50 p-3 text-sm"><p>Nháp ban đầu · Căn cứ tạm từ đơn vị sử dụng đang lưu.</p><p><strong>Người cấp biên bản mặc định</strong> {allocationDocumentAuthor(detail) ?? 'Chưa ghi nhận'}</p></div>}
          {detail.workflow.proposedPurpose !== undefined && <p className="text-sm">Mục đích đề xuất: {detail.workflow.proposedPurpose}</p>}
          {(['proposedJobIds', 'purposeJobIds'] as const).map(key => {
            const jobs = detail.workflow[key];
            return jobs?.length ? <details className="text-sm" key={key}>
              <summary className="cursor-pointer font-semibold">{key === 'proposedJobIds' ? 'Công việc đề xuất' : 'Công việc được phép'} ({jobs.length})</summary>
              <p className="mt-1 break-words">{jobs.map(id => detail.allowedWorkItems?.find(job => job.id === id)?.name || id).join(', ')}</p>
            </details> : null;
          })}
          {detail.workflow.signedHandover && <p className="text-sm"><strong>Chứng từ đã ký</strong> {detail.workflow.signedHandover.reference} · {allocationDocumentAuthor(detail)}</p>}
          {detail.workflow.decision && <div className="rounded-xl border p-3 text-sm"><b>Quyết định đã ghi nhận</b><p>{detail.workflow.decision.by} · {date(detail.workflow.decision.date)} · {detail.workflow.decision.reference}</p><p>{detail.workflow.decision.note}</p>{detail.workflow.decision.recordedBy && <p className="mt-2 text-emerald-800">Người ghi nhận: {detail.workflow.decision.recordedBy.fullName} ({detail.workflow.decision.recordedBy.username}) · {detail.workflow.decision.recordedByGroupCode || 'Quản trị'}{detail.workflow.decision.recordedForGroupCode === 'A02' ? ' · Ghi nhận hộ A02' : ''}</p>}{detail.workflow.decision.adjusted && <p className="text-amber-800">Điều chỉnh theo chỉ đạo TGĐ · XN đề xuất: {units.find(u => u.id === detail.workflow.proposedUnitId)?.name || 'Ban Cơ giới'}</p>}</div>}
          {detail.workflow.condition && <div className="rounded-xl border p-3 text-sm"><b>{allocationActionLabel('prepare_handover', detail.kind).replace('Lập biên bản', 'Biên bản')} {detail.workflow.condition.reference}</b><p className="mt-1"><strong>Người lập biên bản</strong> {allocationDocumentAuthor(detail) ?? 'Chưa ghi nhận'}</p><p>{detail.workflow.condition.description}</p><p>Đồng hồ: {detail.workflow.condition.meter} {detail.workflow.condition.meterType === 'KM' ? 'km' : 'giờ'} · Nhiên liệu: {detail.workflow.condition.fuel} lít</p><p>Phụ kiện: {detail.workflow.condition.accessories}</p></div>}
          <FleetDocuments path={`/fleet-transfers/${detail.id}/documents`} documents={detail.documents || []} />
          {detail.events.map((e, i) => <div key={i} className="border-l-2 border-emerald-200 pl-3 text-sm"><b>{allocationActionLabel(e.action, detail.kind)}</b> · {e.actorName || (e.action === 'propose' && detail.createdBy?.fullName) || 'Chưa ghi nhận tên'}{e.actorUsername ? ' (' + e.actorUsername + ')' : ''}{e.actorGroupCode ? ' · ' + e.actorGroupCode : ''} · {new Date(e.at).toLocaleString('vi-VN')}<p>{e.note}</p></div>)}
          <div className="flex flex-wrap gap-2">{detail.allowedActions?.map(a => <Button type="button" key={a} variant={a === action ? 'primary' : 'outline'} onClick={() => { setAction(a); setFormError(''); }}>{allocationActionLabel(a, detail.kind)}</Button>)}</div>
          {action === 'decision' && <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Kết quả<SelectText aria-label="Kết quả quyết định" className={input} value={form.decision} onChange={v => patch('decision', v)}><option value="AGREED">Đồng ý đề xuất</option><option value="ADJUSTED">Điều chỉnh XN nhận</option><option value="REJECTED">Không đồng ý</option></SelectText></label>{field('decisionBy', 'Người quyết định')}{field('decisionDate', 'Ngày quyết định', 'date')}{field('decisionRef', 'Số văn bản / căn cứ chỉ đạo')}{detail.kind !== 'RECALL' && <label className="text-sm font-semibold">XN theo quyết định<SearchableSelect appearance="form" ariaLabel="XN theo quyết định" value={form.toUnitId || ''} options={unitOptions} onChange={v => patch('toUnitId', v)} /></label>}</div>}
          {action === 'decision' && form.decision === 'ADJUSTED' && field('decidedPurpose', 'Mục đích bàn giao tại XN nhận mới')}
          {action === 'prepare_handover' && <><div className="grid gap-3 sm:grid-cols-2">{field('handoverRef', 'Số biên bản bàn giao / thu hồi')}{field('handoverDate', 'Ngày bàn giao thực tế', 'date')}{field('handoverPerson', 'Người giao thực tế')}{field('receiverPerson', 'Người nhận thực tế')}{field('condition', 'Tình trạng khi giao')}<label className="text-sm font-semibold">Loại đồng hồ<SelectText className={input} value={form.meterType} onChange={v => patch('meterType', v)}><option value="HOURS">Giờ máy</option><option value="KM">Kilomet</option></SelectText></label>{field('meter', 'Chỉ số đồng hồ', 'number')}{field('fuel', 'Nhiên liệu khi giao (lít)', 'number')}{field('accessories', 'Phụ kiện đi kèm')}</div><FleetFileInput links={links} onLinksChange={setLinks} label="Biên bản đã ký / ảnh hiện trạng" disabled={busy} /></>}
          <Link className="block text-sm text-emerald-800 underline" to={`/doi-xe/ho-so-xe?assetType=${detail.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}&assetId=${detail.vehicleId || detail.implementId}`}>Mở hồ sơ xe và lịch sử</Link>
        </>}
        {request && !compose && <>
          <section className="space-y-2 rounded-xl border bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{request.managementUnit.name}</h3>
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">{REQUEST_STAGES[request.stage] || 'Chưa rõ trạng thái'}</span>
            </div>
            <p className="text-sm"><b>{request.quantity} × {request.vehicleType.name}</b> · {date(request.startAt)} – {date(request.endAt)}</p>
            <p className="whitespace-pre-wrap break-words text-sm">{requestContent(request)}</p>
            {request.plan && <p className="text-sm font-semibold">Phương án: {ALLOCATION_KINDS[request.plan] || (request.plan === 'BORROWING' ? 'Mượn xe' : 'Chưa đáp ứng')}</p>}
            {request.proposal && <p className="break-words text-sm">Đề xuất: {request.proposal}</p>}
            {request.decisionNote && <p className="break-words text-sm">Quyết định: {request.decisionNote}</p>}
          </section>
          {!trackingOnly && (steps.length > 0 || canAssign(request)) && canUseScreen('allocation', 'create') &&
            <details><summary className="cursor-pointer text-sm font-semibold text-emerald-800">Tra cứu nguồn xe</summary>
              <FleetSourceSuggestions key={request.id} request={request} /></details>}
          <FleetDocuments path={`/allocation-workflow/requests/${request.id}/documents`} documents={request.documents || []} />
          <details open={trackingOnly}><summary className="cursor-pointer text-sm font-semibold">Lịch sử xử lý ({request.events.length})</summary><ol className="space-y-2">{request.events.map((event, index) => <li key={index} className="border-l-2 border-emerald-200 pl-3 text-sm"><b>{({ submit: 'Lập đơn', mark_seen: 'Đã xem', consider: 'Đang xem xét', propose: 'Đề xuất phương án', decide: 'Chốt phương án', reopen: 'Mở lại', fulfilled: 'Hoàn thành' } as Record<string,string>)[event.action] || event.action}</b> · {event.actorName || (event.actorId ? `Tài khoản #${event.actorId}` : 'Hệ thống')} · {new Date(event.at).toLocaleString('vi-VN')}<p>{event.note}</p></li>)}</ol></details>
          {!!(request.transfers.length || request.borrowings.length) && <p>Hồ sơ liên quan: {request.transfers.map(r => `GN-${r.id} (${ALLOCATION_STAGES[r.stage] || 'Chưa rõ trạng thái'})`).join(', ') || '—'} {request.borrowings.map(r => r.code).join(', ')}</p>}
          {!!steps.length && <section className="space-y-2">
            <h3 className="text-sm font-semibold">Xử lý yêu cầu</h3>
            <div className="flex flex-wrap gap-2">{steps.map((step, index) =>
              <Button key={step.key} type="button" disabled={busy} aria-pressed={action === step.key}
                variant={(action ? action === step.key : index === 0) ? 'primary' : 'outline'}
                onClick={() => requestAction(step.key)}>{step.label}</Button>)}</div>
          </section>}
          {['propose','decide'].includes(action) && <SelectText aria-label="Phương án đáp ứng" className={input} value={form.plan || ''} onChange={v => patch('plan', v)}>{Object.entries({ ...ALLOCATION_KINDS, BORROWING: 'Mượn xe', UNMET: 'Chưa đáp ứng' }).filter(([k]) => k !== 'RECALL').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectText>}
        </>}
        {signed && <div className="space-y-3">
          {action === 'complete_signed' && field('handoverDate', 'Ngày hiệu lực theo chứng từ', 'date')}
          {field('handoverRef', 'Số chứng từ đã ký')}
          <FleetFileInput links={links} onLinksChange={setLinks} label="Chứng từ đã ký" disabled={busy} />
        </div>}
        {action && action !== 'complete_signed' && field('note', ['receive', 'handover'].includes(action) ? 'Nội dung xác nhận hiện trạng' : 'Nội dung / lý do')}
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        {!creatingRequest && <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={close} disabled={busy}>Đóng</Button>
          {request && !compose && canAssign(request) && (
            <Button type="button" disabled={busy} onClick={() => navigate(request.plan === 'BORROWING'
              ? `/doi-xe/tiep-nhan?compose=1&requestId=${request.id}`
              : `/doi-xe/phan-xe?requestId=${request.id}`)}>
              {request.plan === 'BORROWING' ? 'Lập phiếu mượn theo nhu cầu' : 'Lập phiếu tại Phân xe'}
            </Button>
          )}
          {(compose || action) && <Button type="submit" disabled={busy}>{busy ? 'Đang lưu...' : compose === 'RECALL' ? 'Thu hồi ngay' : signed ? 'Lưu và áp dụng' : compose ? 'Lưu và gửi đề xuất' : 'Xác nhận thao tác'}</Button>}</div>}
      </form>
    </Modal>
  </section>;
}
