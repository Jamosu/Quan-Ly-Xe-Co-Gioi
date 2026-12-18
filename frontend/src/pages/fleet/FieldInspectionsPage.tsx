import { ListToolbar } from '../../components/filters/ListToolbar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { workExceptionsApi, type WorkException } from '../../api/workExceptionsApi';
import { ClipboardCheck, Plus, Upload } from 'lucide-react';
import { explanationSourceLink } from '../../components/fleet/ExplanationSourceLink';
import { fieldInspectionsApi, FieldInspection, InspectionContext, INSPECTION_CLASSIFICATIONS } from '../../api/fieldInspectionsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { FleetAssetSelection } from '../../components/fleet/FleetAssetSelection';
import { SelectText } from '../../components/common/SelectText';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { FieldInspectionSheet } from './FieldInspectionSheet';
import { FieldInspectionImport } from './FieldInspectionImport';
import { downloadFleetDocument } from '../../api/fleetDocumentsApi';
import { FleetFileInput, fleetDocumentLinkError } from '../../components/fleet/FleetFileInput';
import { FleetDocuments } from '../../components/fleet/FleetDocuments';
import { splitDocumentLinks } from '../../utils/documentLinks';

const input = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base';
const localTime = (value: string) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const formatDate = (value?: string) => value ? new Date(value).toLocaleString('vi-VN') : '—';

export function FieldInspectionsPage() {
  const [params, setParams] = useSearchParams();
  const detailId = Number(params.get('id')) || 0, sourceId = Number(params.get('alertEventId')) || 0;
  const [source, setSource] = useState<WorkException | null>(null);
  const selectedKLH = useAppStore(state => state.selectedKLH);
  usePermissions(state => state.access);
  const navigate = useNavigate();
  const [additional, setAdditional] = useState<string[]>([]);
  const canCreate = canUseScreen('fieldInspections', 'create') && canUseScreen('exceptionExplanations') && canUseScreen('exceptionExplanations', 'create');
  const canCreateFromAlert = canCreate && canUseScreen('workExceptions');
  const [rows, setRows] = useState<FieldInspection[]>([]);
  const [context, setContext] = useState<InspectionContext>({ units: [], assets: [] });
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [formError, setFormError] = useState('');
  const [mode, setMode] = useState<'view' | 'create' | 'edit' | 'close' | null>(null);
  const [active, setActive] = useState<FieldInspection | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [links, setLinks] = useState('');
  const [search, setSearch] = useState(''), [importOpen, setImportOpen] = useState(false), [notice, setNotice] = useState('');
  const [classification, setClassification] = useState('ALL'), [status, setStatus] = useState('ALL');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [records, options] = await Promise.all([fieldInspectionsApi.list(), fieldInspectionsApi.context()]);
      setRows(records); setContext(options);
    } catch (e) { setError(apiErrorMessage(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [load]);
  const open = (next: typeof mode, row: FieldInspection | null = null) => {
    setAdditional([]); setSource(null); setActive(row); setMode(next); setLinks(''); setFormError('');
    setForm(row ? { description: row.detailsJson.description, directResponsible: row.detailsJson.directResponsible || '', indirectResponsible1: row.detailsJson.indirectResponsible1 || '', indirectResponsible2: row.detailsJson.indirectResponsible2 || '', operationsManager: row.detailsJson.operationsManager || '', notes: row.detailsJson.notes || '', assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, inspectedAt: localTime(row.inspectedAt), classification: row.classification, requiresExplanation: row.requiresExplanation ? 'yes' : '', note: '' } : { assetKey: '', inspectedAt: localTime(new Date().toISOString()), classification: 'VAN_HANH' });
  };
  useEffect(() => {
    if (!detailId && !sourceId) return;
    const controller = new AbortController();
    setActive(null); setSource(null); setMode(null); setError('');
    if (detailId > 0) {
      void fieldInspectionsApi.detail(detailId, controller.signal).then(row => {
        if (!controller.signal.aborted) { setActive(row); setMode('view'); }
      }).catch(error => { if (!controller.signal.aborted) setError(apiErrorMessage(error)); });
    } else if (sourceId > 0 && canCreateFromAlert) {
      void workExceptionsApi.detail(sourceId, controller.signal).then(row => {
        if (controller.signal.aborted) return;
        setAdditional([]); setSource(row);
        setForm({ assetKey: row.evidence.assetKey, inspectedAt: localTime(new Date().toISOString()), classification: 'VAN_HANH' });
        setLinks(''); setFormError(''); setMode('create');
      }).catch(error => { if (!controller.signal.aborted) setError(apiErrorMessage(error)); });
    }
    return () => controller.abort();
  }, [detailId, sourceId, canCreateFromAlert]);

  const clearLink = () => {
    if (detailId || sourceId) setParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('id'); next.delete('alertEventId');
      return next;
    }, { replace: true });
  };
  const patch = (key: string, value: string) => setForm(previous => ({ ...previous, [key]: value }));
  const close = () => { if (!busy) { setMode(null); clearLink(); } };
  const editable = mode === 'create' || mode === 'edit';
  const searchable = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const sortedRows = useMemo(() => [...rows].sort((a, b) => new Date(a.inspectedAt).getTime() - new Date(b.inspectedAt).getTime() || a.id - b.id), [rows]);
  const visible = sortedRows.filter(row => (!search.trim() || searchable([row.assetCode, row.assetName, row.detailsJson.assets?.map(a => a.code + ' ' + a.name).join(' '), row.unitName, row.detailsJson.description].join(' ')).includes(searchable(search.trim()))) && (selectedKLH === 'ALL' || selectedKLH === 'ALL_KLH' || row.complexCode === selectedKLH) && (classification === 'ALL' || row.classification === classification) && (status === 'ALL' || row.status === status));
  const candidates = context.assets.filter(asset => selectedKLH === 'ALL' || selectedKLH === 'ALL_KLH' || context.units.find(unit => unit.id === asset.managementUnitId)?.complexCode === selectedKLH);
  const selectedAsset = context.assets.find(asset => `${asset.assetType}:${asset.id}` === form.assetKey);
  const unitId = source?.evidence.managementUnitId || selectedAsset?.managementUnitId;
  const options = candidates.map(asset => ({ ...asset, key: asset.assetType + ':' + asset.id }))
    .filter(asset => (!unitId || asset.managementUnitId === unitId) && asset.key !== source?.evidence.assetKey);
  const selectedKeys = source ? additional : [form.assetKey, ...additional];
  const selected = selectedKeys.flatMap(key => options.filter(asset => asset.key === key));
  const selectedUnit = active?.unitName || source?.unitName || context.units.find(unit => unit.id === selectedAsset?.managementUnitId)?.name;

  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setFormError('');
    try {
      if (mode === 'close' && active) await fieldInspectionsApi.close(active, form.note || '');
      else {
        const documentUrls = splitDocumentLinks(links);
        if (documentUrls.length) {
          const fileError = fleetDocumentLinkError(documentUrls);
          if (fileError) throw new Error(fileError);
        }
        const [assetType, assetId] = (form.assetKey || '').split(':');
        if (!assetId) throw new Error('Chọn xe/MMTB được kiểm tra.');
        const { assetKey, note, requiresExplanation, ...details } = form;
        const saved = await fieldInspectionsApi.save(active?.id ?? null, { ...details, additionalAssetKeys: active ? undefined : additional,
          requiresExplanation: !active || requiresExplanation === 'yes', assetType, assetId: Number(assetId), alertEventId: source?.id, inspectedAt: new Date(form.inspectedAt).toISOString(), expectedVersion: active?.version, documentUrls });
        const gt = saved.data.data?.explanation?.id;
        if (!active && gt) {
          window.dispatchEvent(new Event('operational-data-updated'));
          navigate('/giai-trinh-ngoai-le?id=' + gt);
          return;
        }
      }
      setMode(null); clearLink(); await load();
      window.dispatchEvent(new Event('operational-data-updated'));
    } catch (e) { setFormError(e instanceof Error && !('response' in e) ? e.message : apiErrorMessage(e)); }
    finally { setBusy(false); }
  };
  const sheetRows = visible.map(row => ({
    ...row, ...row.detailsJson,
    assetCode: row.detailsJson.assets?.map(a => a.code).join(', ') || row.assetCode,
    assetName: row.detailsJson.assets?.map(a => a.name).join(', ') || row.assetName, key: String(row.id), number: sortedRows.indexOf(row) + 1,
    classification: INSPECTION_CLASSIFICATIONS[row.classification] || row.classification,
    documents: row.documents.length ? <div className="space-y-1">{row.documents.map((document, i) => document.externalUrl
      ? <a key={document.id} className="block text-emerald-800 underline" href={document.externalUrl} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>Biên bản / ảnh {i + 1}</a>
      : <button key={document.id} type="button" className="block min-h-10 text-left text-emerald-800 underline" onClick={async () => {
        try { await downloadFleetDocument(`/field-inspections/${row.id}/documents`, document); } catch (e) { setError(apiErrorMessage(e)); }
      }}>{document.filename}</button>)}</div> : '—',
    status: <span className={`inline-block rounded-full px-2 py-1 text-xs font-semibold ${row.status === 'CLOSED' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{row.status === 'CLOSED' ? 'Hoàn thành' : 'Đang theo dõi'}</span>,
    user: <AuditUserPopover createdDate={row.createdAt} createdUser={row.createdByName} updatedDate={row.updatedAt} updatedUser={row.updatedByName} />,
    actions: <div className="flex flex-wrap items-center gap-2">
      <TableRowActions onView={() => open('view', row)} onEdit={canUseScreen('fieldInspections', 'edit') && row.status === 'OPEN' ? () => open('edit', row) : undefined} />
      {explanationSourceLink('UC20', row.id)}
      {canUseScreen('fieldInspections', 'approve') && row.status === 'OPEN' && (!row.explanation || row.explanation.status === 'CLOSED') && !row.sharedExplanationId && <Button size="sm" variant="outline" icon={<ClipboardCheck size={16} />} onClick={() => open('close', row)}>Đánh giá & đóng</Button>}
    </div>,
  }));
  const responsibilities = active ? Object.entries({
    'Trực tiếp': active.detailsJson.directResponsible, 'Gián tiếp 1': active.detailsJson.indirectResponsible1,
    'Gián tiếp 2': active.detailsJson.indirectResponsible2, 'P.QLVH': active.detailsJson.operationsManager,
  }).filter(([, value]) => !!value) : [];
  const textField = (key: string, label: string, required = false, type = 'text') => <label className="block min-w-0 text-sm font-semibold">{label}<input aria-label={label} required={required} type={type} value={form[key] || ''} onChange={event => patch(key, event.target.value)} className={input} /></label>;
  const textArea = (key: string, label: string, required = false) => <label className="block min-w-0 text-sm font-semibold">{label}<textarea aria-label={label} required={required} rows={3} value={form[key] || ''} onChange={event => patch(key, event.target.value)} className={input} /></label>;
  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">Kiểm tra hiện trường</h1>
    {importOpen && <FieldInspectionImport complexCode={['ALL', 'ALL_KLH'].includes(selectedKLH) ? undefined : selectedKLH} onSaved={message => { setNotice(message); setImportOpen(false); void load(); window.dispatchEvent(new Event('operational-data-updated')); }} />}
    <ListToolbar
      search={<label className="min-w-0 text-sm">Tìm biên bản<input aria-label="Tìm biên bản" className={input} placeholder="Mã xe, tên xe, đơn vị hoặc nội dung…" value={search} onChange={event => setSearch(event.target.value)} /></label>}
      filters={<>
        <label className="min-w-0 text-sm">Phân loại<SelectText aria-label="Lọc phân loại" className={input} value={classification} onChange={setClassification}><option value="ALL">Tất cả</option>{Object.entries(INSPECTION_CLASSIFICATIONS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</SelectText></label>
        <label className="min-w-0 text-sm">Trạng thái<SelectText aria-label="Lọc trạng thái" className={input} value={status} onChange={setStatus}><option value="ALL">Tất cả</option><option value="OPEN">Đang theo dõi</option><option value="CLOSED">Hoàn thành</option></SelectText></label>
      </>}
      actions={<>
        <div className="flex flex-wrap gap-2">
        {canUseScreen('fieldInspections', 'import') && canCreate && <Button variant="outline" icon={<Upload size={16} />} onClick={() => setImportOpen(value => !value)}>{importOpen ? 'Đóng nhập Excel' : 'Nhập Excel'}</Button>}
        {canCreate && <Button icon={<Plus size={16} />} onClick={() => open('create')}>Lập biên bản kiểm tra</Button>}
      </div>
      </>}
    />
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <FieldInspectionSheet rows={sheetRows} loading={loading} />
    <Modal isOpen={mode !== null} onClose={close} size="xl" title={mode === 'create' ? 'Lập biên bản kiểm tra hiện trường' : `${mode === 'close' ? 'Đánh giá & đóng' : mode === 'edit' ? 'Cập nhật' : 'Biên bản'} KT-${active?.id} · ${active?.detailsJson.assets?.length ? active.detailsJson.assets.length + ' xe' : active?.assetCode || ''}`} footer={null}>
      <form onSubmit={save} className="space-y-4">
        {editable && <>
          {(active || source) && <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm">
            <p className="font-semibold">{active ? active.detailsJson.assets?.map(a => a.code + ' · ' + a.name).join(', ') || active.assetName : `${source!.evidence.assetCode} · ${source!.evidence.assetName}`}</p>
            <div className="flex flex-wrap gap-x-3 text-slate-600">
              {selectedUnit && <span>{selectedUnit}</span>}
              {source && <Link className="text-emerald-800 underline" to={`/ngoai-le-van-hanh?id=${source.id}`}>Ngoại lệ #{source.id}</Link>}
            </div>
          </div>}
          {!active && <>
            <div className="min-w-0 [&_#inspection-assets]:min-h-0 [&_#inspection-assets]:border-slate-200 [&_#inspection-assets]:px-3 [&_#inspection-assets]:py-2 [&_#inspection-assets]:text-base [&_#inspection-assets:focus-visible]:border-emerald-600">
            <FleetAssetSelection inputId="inspection-assets" label={source ? 'Thêm xe cùng xí nghiệp' : 'Xe/MMTB kiểm tra'}
              ariaLabel="Xe/MMTB kiểm tra" placeholder="Chọn một hoặc nhiều xe cùng xí nghiệp" options={options} selected={selected}
              disabled={busy} describe={asset => context.units.find(u => u.id === asset.managementUnitId)?.name || ''}
              onChange={keys => {
                if (!source) patch('assetKey', keys[0] || '');
                setAdditional(source ? keys : keys.slice(1));
              }} />
            </div>
            <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{selectedUnit && <b>{selectedUnit} · </b>}
              Khi lưu, hệ thống tự lập một phiếu giải trình riêng cho tất cả xe trong biên bản này.</p>
          </>}
          <div className="grid gap-3 sm:grid-cols-2">{textField('inspectedAt', 'Thời gian', true, 'datetime-local')}<label className="text-sm font-semibold">Phân loại<SelectText aria-label="Phân loại biên bản" className={input} value={form.classification} onChange={value => patch('classification', value)}>{Object.entries(INSPECTION_CLASSIFICATIONS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</SelectText></label></div>
          {textArea('description', 'Tóm tắt nội dung', true)}
          <details className="rounded-xl border border-slate-200 px-3">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Trách nhiệm</summary>
            <div className="grid gap-3 pb-3 sm:grid-cols-2">
              {textField('directResponsible', 'Trực tiếp')}{textField('indirectResponsible1', 'Gián tiếp 1')}{textField('indirectResponsible2', 'Gián tiếp 2')}{textField('operationsManager', 'P.QLVH')}
            </div>
          </details>
          <details className="rounded-xl border border-slate-200 px-3">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Tệp và ghi chú</summary>
            <div className="space-y-3 pb-3">
              <FleetFileInput label="Biên bản" links={links} onLinksChange={setLinks} disabled={busy} />
              {textArea('notes', 'Ghi chú')}
              {!!active?.documents.length && <FleetDocuments path={`/field-inspections/${active.id}/documents`} documents={active.documents} />}
            </div>
          </details>
        </>}
        {!editable && active && <>
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-slate-900">{active.detailsJson.assets?.map(a => a.code + ' · ' + a.name).join(', ') || active.assetName} · {active.unitName}</p>
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${active.status === 'CLOSED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{active.status === 'CLOSED' ? 'Hoàn thành' : 'Đang theo dõi'}</span>
            </div>
            <p className="mt-1 text-xs text-slate-600">{formatDate(active.inspectedAt)} · {INSPECTION_CLASSIFICATIONS[active.classification] || active.classification}</p>
          </div>
          <DetailSection title="Nội dung kiểm tra hiện trường" columns={2}>
            <DetailField label="Tóm tắt nội dung" value={<span className="whitespace-pre-wrap">{active.detailsJson.description}</span>} className="sm:col-span-2" />
            {responsibilities.map(([name, value]) => <DetailField key={name} label={name} value={value} />)}
            {active.detailsJson.notes && <DetailField label="Ghi chú" value={<span className="whitespace-pre-wrap">{active.detailsJson.notes}</span>} className="sm:col-span-2" />}
          </DetailSection>
          {active.alertEventId && canUseScreen('workExceptions') && <Link className="inline-block py-1 text-sm font-semibold text-emerald-800 underline" to={`/ngoai-le-van-hanh?id=${active.alertEventId}`}>Ngoại lệ #{active.alertEventId}</Link>}
          {!!active.documents.length && <FleetDocuments path={`/field-inspections/${active.id}/documents`} documents={active.documents} />}
          {mode === 'view' && (active.events.length > 0 || active.createdByName) && <details className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-slate-800">Lịch sử biên bản</summary>
            <ol className="space-y-2 pb-2 text-sm">{active.events.map((event, index) => <li key={index} className="border-l-2 border-emerald-300 pl-3"><b>{{ create: 'Lập biên bản', edit: 'Cập nhật', close: 'Hoàn thành' }[event.action] || event.action}</b> · {event.actorName} · {formatDate(event.at)}{event.note && <p className="whitespace-pre-wrap break-words text-slate-700">{event.note}</p>}</li>)}</ol>
            {!active.events.some(event => event.action === 'create') && active.createdByName && <p className="pb-2 text-sm text-slate-600">Người lập · {active.createdByName}</p>}
          </details>}
        </>}
        {mode === 'close' && textArea('note', 'Ghi chú đóng biên bản', true)}
        {formError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-3"><Button type="button" variant="outline" disabled={busy} onClick={close}>Đóng</Button>{mode !== 'view' && <Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : mode === 'close' ? 'Xác nhận đóng biên bản' : 'Lưu biên bản'}</Button>}</div>
      </form>
    </Modal>
  </div>;
}
