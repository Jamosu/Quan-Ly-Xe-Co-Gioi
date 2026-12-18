import { httpsLinkError } from '../../utils/documentLinks';
import { ListKanbanSwitch } from '../../components/data-display/ListKanbanSwitch';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { SelectText } from '../../components/common/SelectText';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { TableActionCell } from '../../components/data-display/TableActionCell';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, Link2, Loader2, Search } from 'lucide-react';
import { isAxiosError } from 'axios';
import { apiClient } from '../../api/client';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { inspectionDaysRemaining, inspectionStatus } from './inspectionStatus';
import { InspectionSummaryCards } from '../../components/fleet/FleetSummaryCards';
import { isLiquidatedAssignedUnit } from '../../utils/vehicleLifecycle';

interface InspectionAsset {
  id: number;
  code: string;
  plate?: string;
  name: string;
  unit?: string;
  assignedUnitCode?: string;
  assetGroup?: string | null;
  catalogAttributes?: { inspectionTypeId?: string; inspectionDocumentUrl?: string } | null;
  inspectionDate?: string;
  inspectionExpiryDate?: string;
  nextInspectionDate?: string;
}

interface InspectionType {
  id: string;
  name: string;
  status: string;
  deletedUser?: string | null;
  metadataJson?: { assetGroups?: string[] } | null;
}

const inspectionFields = {
  inspectionDate: 'Ngày kiểm định',
  inspectionExpiryDate: 'Hạn kiểm định',
  nextInspectionDate: 'Lịch dự kiến tiếp theo',
} as const;
type InspectionDateField = keyof typeof inspectionFields;
const dateFields = Object.keys(inspectionFields) as InspectionDateField[];
const inputDate = (value?: string) => value ? new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
const hasInspection = (asset: InspectionAsset) => Boolean(asset.catalogAttributes?.inspectionTypeId ||
  asset.catalogAttributes?.inspectionDocumentUrl || asset.inspectionDate || asset.inspectionExpiryDate || asset.nextInspectionDate);
const editLabel = (asset: InspectionAsset) => hasInspection(asset) ? 'Cập nhật đăng kiểm' : 'Gắn đăng kiểm';

const unwrap = (response: any) => response.data?.data ?? response.data;
const displayDate = (value?: string) => value ? new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa cập nhật';
const stages = [
  { id: 'overdue', label: 'Tới hạn / Quá hạn', border: 'border-rose-400', badge: 'red' },
  { id: 'expiring', label: 'Sắp tới hạn', border: 'border-amber-400', badge: 'amber' },
  { id: 'valid', label: 'Còn hạn', border: 'border-slate-300', badge: 'gray' },
  { id: 'unknown', label: 'Chưa có thời hạn', border: 'border-slate-300', badge: 'gray' },
] as const;

const isDocumentLink = (value: string) => !!value && !httpsLinkError(value);

function InspectionDocumentLink({ url }: { url?: string }) {
  if (!url || !isDocumentLink(url)) return null;
  return <a href={url} target="_blank" rel="noopener noreferrer"
    className="inline-flex min-h-10 w-fit items-center gap-2 rounded-lg px-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 focus-visible:outline-emerald-700">
    Mở chứng từ <ExternalLink className="h-4 w-4" aria-hidden="true" />
  </a>;
}

function InspectionEditor({ asset, onClose, onSaved }: {
  asset: InspectionAsset;
  onClose: () => void;
  onSaved: (updated: Partial<InspectionAsset>) => void;
}) {
  const originalTypeId = asset.catalogAttributes?.inspectionTypeId || '';
  const [typeId, setTypeId] = useState(originalTypeId);
  const originalDocumentUrl = asset.catalogAttributes?.inspectionDocumentUrl || '';
  const [documentUrl, setDocumentUrl] = useState(originalDocumentUrl);
  const [documentError, setDocumentError] = useState('');
  const originalDates = Object.fromEntries(dateFields.map(key => [key, inputDate(asset[key])])) as Record<InspectionDateField, string>;
  const [dates, setDates] = useState(originalDates);
  const [types, setTypes] = useState<InspectionType[]>([]);
  const [loadingTypes, setLoadingTypes] = useState(true);
  const [catalogError, setCatalogError] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const availableTypes = types.filter(type => {
    const groups = type.metadataJson?.assetGroups;
    return type.status === 'HOAT_DONG' && !type.deletedUser &&
      (!groups?.length || groups.includes(asset.assetGroup || ''));
  });
  const currentType = types.find(type => type.id === originalTypeId);
  const linkChanged = documentUrl.trim() !== originalDocumentUrl;
  const hasChanges = linkChanged || typeId !== originalTypeId || dateFields.some(key => dates[key] !== originalDates[key]);

  useEffect(() => {
    let cancelled = false;
    apiClient.get('/catalogs', { params: { type: 'INSPECTION_TYPE' } })
      .then(response => {
        const catalog = unwrap(response);
        if (!Array.isArray(catalog)) throw new Error('Invalid inspection catalog');
        if (!cancelled) setTypes(catalog);
      })
      .catch(() => { if (!cancelled) setCatalogError(true); })
      .finally(() => { if (!cancelled) setLoadingTypes(false); });
    return () => { cancelled = true; };
  }, []);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hasChanges || saving) return;
    setError('');
    if (linkChanged && documentUrl.trim() && !isDocumentLink(documentUrl.trim())) {
      setDocumentError('Dán liên kết HTTPS của chứng từ.');
      return;
    }
    if ((dates.inspectionDate !== originalDates.inspectionDate || dates.inspectionExpiryDate !== originalDates.inspectionExpiryDate) &&
        dates.inspectionDate && dates.inspectionExpiryDate && dates.inspectionExpiryDate <= dates.inspectionDate) {
      setError('Hạn kiểm định phải sau ngày kiểm định.');
      return;
    }
    const payload: Partial<Record<InspectionDateField | 'inspectionTypeId' | 'inspectionDocumentUrl', string | null>> = {};
    if (typeId !== originalTypeId) payload.inspectionTypeId = typeId || null;
    if (linkChanged) payload.inspectionDocumentUrl = documentUrl.trim() || null;
    for (const key of dateFields) if (dates[key] !== originalDates[key]) payload[key] = dates[key] || null;
    setSaving(true);
    try {
      onSaved(unwrap(await apiClient.patch(`/vehicles/${asset.id}/inspection`, payload)));
    } catch (err) {
      const message = isAxiosError(err) ? err.response?.data?.message : undefined;
      setError(Array.isArray(message) ? message.join(' · ') :
        typeof message === 'string' ? message : 'Không lưu được đăng kiểm. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'mt-1 block w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm';
  return <Modal isOpen onClose={() => { if (!saving) onClose(); }} title={`${editLabel(asset)} · ${asset.plate || asset.code}`} size="lg" hideFooter>
    <form onSubmit={save} className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
        <p className="text-sm font-semibold text-slate-800">{asset.code} · {asset.name}</p>
        {(asset.assignedUnitCode || asset.unit) && <p className="mt-0.5 text-xs text-slate-600">{asset.assignedUnitCode || asset.unit}</p>}
      </div>
      <fieldset disabled={saving} className="space-y-4">
        <label className="block text-xs font-semibold text-slate-700">Loại đăng kiểm / kiểm định
          <SelectText aria-label="Loại đăng kiểm / kiểm định" className={inputClass} value={typeId} onChange={setTypeId} disabled={loadingTypes || catalogError}>
            <option value="">Chưa gắn loại đăng kiểm</option>
            {originalTypeId && !availableTypes.some(type => type.id === originalTypeId) &&
              <option value={originalTypeId}>{currentType?.name || 'Loại đã gắn'} · Đang dùng trên hồ sơ</option>}
            {availableTypes.map(type => <option key={type.id} value={type.id}>{type.name}</option>)}
          </SelectText>
        </label>
        {loadingTypes && <p role="status" className="text-xs text-slate-500">Đang tải loại đăng kiểm…</p>}
        {catalogError && <p role="alert" className="text-xs text-red-600">Không tải được danh mục loại đăng kiểm.</p>}
        {!loadingTypes && !catalogError && !availableTypes.length &&
          <p className="text-xs text-slate-500">
            Danh mục chưa có loại đăng kiểm đang sử dụng cho nhóm Xe/MMTB này.
            {canUsePath('/danh-muc/loai-dang-kiem') && <> <Link to="/danh-muc/loai-dang-kiem" className="font-semibold text-primary underline">Mở danh mục</Link></>}
          </p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {dateFields.map(key => <label key={key} className="block text-xs font-semibold text-slate-700">
            {inspectionFields[key]}
            <input type="date" className={inputClass} value={dates[key]}
              onChange={event => setDates({ ...dates, [key]: event.target.value })} />
          </label>)}
        </div>
        <div className="min-w-0 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
          <label htmlFor="inspection-drive-url" className="flex items-center gap-2 text-sm font-semibold text-emerald-950">
            <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" /> Liên kết HTTPS của chứng từ
          </label>
          <input id="inspection-drive-url" type="text" inputMode="url" autoComplete="off" maxLength={2048}
            className="mt-2 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-base"
            placeholder="https://..." value={documentUrl} aria-invalid={!!documentError}
            aria-describedby={documentError ? 'inspection-drive-error' : 'inspection-drive-help'}
            onChange={event => { setDocumentUrl(event.target.value); setDocumentError(''); }} />
          {documentError
            ? <p id="inspection-drive-error" role="alert" className="mt-1.5 text-sm text-red-700">{documentError}</p>
            : <p id="inspection-drive-help" className="mt-1.5 text-xs text-slate-600">Dán link chứng từ đã chia sẻ quyền xem.</p>}
          {isDocumentLink(documentUrl.trim()) && <div className="mt-1"><InspectionDocumentLink url={documentUrl.trim()} /></div>}
        </div>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200/80 pt-4">
        <Button type="button" className="min-h-11" variant="outline" disabled={saving} onClick={onClose}>Đóng</Button>
        <Button type="submit" className="min-h-11" disabled={!hasChanges || saving}>{saving ? 'Đang lưu…' : 'Lưu đăng kiểm'}</Button>
      </div>
    </form>
  </Modal>;
}

const InspectionExpiryPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'kanban' ? 'kanban' : 'table';
  const complex = useAppStore((state) => state.selectedKLH);
  const role = useAppStore(state => state.currentUser?.role);
  const access = usePermissions(state => state.access);
  const groupCode = access?.groupCode;
  const canEdit = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER', 'WORKSHOP_MANAGER'].includes(role || '') &&
    !['A04', 'A06'].includes(groupCode || '') && canUseScreen('inspection', 'edit');
  const [items, setItems] = useState<InspectionAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [windowDays, setWindowDays] = useState(30);
  const [statusFilter, setStatusFilter] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(30);
  const loadSequence = useRef(0);
  const [selected, setSelected] = useState<InspectionAsset | null>(null);
  const [editing, setEditing] = useState(false);

  const openEditor = (asset: InspectionAsset) => {
    setSelected(asset);
    setEditing(true);
  };
  const closeEditor = () => { setSelected(null); setEditing(false); };

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true); setError('');
    try {
      const all: InspectionAsset[] = [];
      let pages = 1;
      for (let page = 1; page <= pages; page++) {
        const data = unwrap(await apiClient.get('/vehicles', { params: { page, limit: 500, complexCode: complex !== 'ALL' ? complex : undefined } }));
        if (sequence !== loadSequence.current) return;
        all.push(...(data.items || []));
        pages = data.pagination?.totalPages || 1;
      }
      setItems(all);
    } catch (err: any) {
      if (sequence !== loadSequence.current) return;
      setItems([]); setError(err.response?.data?.message || 'Không tải được hồ sơ đăng kiểm/kiểm định. Vui lòng thử lại.');
    } finally { if (sequence === loadSequence.current) setLoading(false); }
  }, [complex]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const handlePageRefresh = () => {
      void load();
    };
    window.addEventListener('thaco_refresh_current_page', handlePageRefresh);
    return () => window.removeEventListener('thaco_refresh_current_page', handlePageRefresh);
  }, [load]);
  useEffect(() => { setSelected(null); setEditing(false); }, [complex]);
  useEffect(() => { setVisibleLimit(30); }, [search, statusFilter, windowDays, complex]);

  const tracked = useMemo(() => items.filter(item => !isLiquidatedAssignedUnit(item.assignedUnitCode)).map((item) => ({ ...item, trackingStatus: inspectionStatus(item.inspectionExpiryDate, windowDays), remainingDays: inspectionDaysRemaining(item.inspectionExpiryDate) })), [items, windowDays]);
  const filtered = useMemo(() => tracked.filter((item) => {
    return (!statusFilter || item.trackingStatus === statusFilter) &&
      `${item.code} ${item.plate || ''} ${item.name} ${item.assignedUnitCode || item.unit || ''}`.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi'));
  }).sort((a, b) => (a.remainingDays ?? Infinity) - (b.remainingDays ?? Infinity)), [tracked, search, statusFilter]);

  const setView = (next: string) => { const nextParams = new URLSearchParams(params); nextParams.set('view', next); setParams(nextParams, { replace: true }); };
  const statusBadge = (item: InspectionAsset) => {
    const stage = stages.find((value) => value.id === inspectionStatus(item.inspectionExpiryDate, windowDays))!;
    return <Badge size="sm" variant={stage.badge}>{stage.label}</Badge>;
  };

  return <div className="space-y-5">
    <Link to="/xuong-btsc/dang-kiem" className="inline-block text-sm font-semibold text-primary underline">Theo dõi hạn kiểm định</Link>
    <h1 className="sr-only">Đăng kiểm</h1>
    <InspectionSummaryCards summary={{ overdue: tracked.filter(row => row.trackingStatus === 'overdue').length, expiring: tracked.filter(row => row.trackingStatus === 'expiring').length, valid: tracked.filter(row => row.trackingStatus === 'valid').length, inspectionUnknown: tracked.filter(row => row.trackingStatus === 'unknown').length }} loading={loading} error={error} selected={statusFilter} onSelect={key => setStatusFilter(statusFilter === key ? '' : key)} windowDays={windowDays} />
    {!loading && !error && <p className="text-xs text-slate-500">{items.length.toLocaleString('vi-VN')} hồ sơ xe/máy · {items.filter(item => isLiquidatedAssignedUnit(item.assignedUnitCode)).length} hồ sơ loại biên không tính vào hạn cần xử lý. Nông cụ chưa có trường kiểm định riêng.</p>}
    <ListToolbar
      search={<div className="relative min-w-0"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input aria-label="Tìm hồ sơ kiểm định" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm biển số, mã tài sản, đơn vị..." className="h-9 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm" /></div>}
      filters={<>
        <SelectText aria-label="Khoảng theo dõi sắp hết hạn" value={windowDays} onChange={value => setWindowDays(Number(value))} className="rounded-xl border border-slate-200 bg-white px-3 text-xs">{[30, 45, 60].map((days) => <option key={days} value={days}>Sắp hết hạn: trong {days} ngày</option>)}</SelectText>
        <SelectText aria-label="Trạng thái kiểm định" value={statusFilter} onChange={value => setStatusFilter(value)} className="rounded-xl border border-slate-200 bg-white px-3 text-xs"><option value="">Tất cả trạng thái</option>{stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.label}</option>)}</SelectText>
      </>}
    />

    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <ListKanbanSwitch view={view === 'table' ? 'list' : 'kanban'} onChange={mode => setView(mode === 'list' ? 'table' : 'kanban')} />
    {loading ? <div className="flex h-48 items-center justify-center text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" />Đang tải hồ sơ...</div> : view === 'kanban' ? <div className="pb-2"><div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{stages.map((stage) => {
      const cards = filtered.filter((item) => item.trackingStatus === stage.id);
      return <section key={stage.id} aria-label={stage.label} className={`min-h-72 rounded-2xl border-t-4 ${stage.border} bg-slate-100 p-3`}><div className="mb-3 flex items-center justify-between"><h3 className="text-xs font-extrabold text-slate-700">{stage.label}</h3><span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-slate-500">{cards.length}</span></div><div className="max-h-[60vh] space-y-2 overflow-y-auto">{cards.slice(0, visibleLimit).map((item) => <button key={item.id} onClick={() => setSelected(item)} className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-primary"><div className="flex flex-wrap items-start justify-between gap-2"><b className="text-sm text-primary">{item.plate || item.code}</b>{statusBadge(item)}</div><p className="mt-2 text-xs font-semibold text-slate-800">{item.name}</p><p className="mt-1 text-[11px] text-slate-500">{item.code} · {item.assignedUnitCode || item.unit || 'Chưa phân bổ'}</p><div className="mt-3 border-t border-slate-100 pt-2 text-xs"><p>Hạn: <b>{displayDate(item.inspectionExpiryDate)}</b></p>{item.inspectionExpiryDate && <p className={`mt-1 ${stage.id === 'overdue' ? 'text-rose-600' : 'text-slate-500'}`}>{(item.remainingDays ?? 0) < 0 ? `Quá hạn ${Math.abs(item.remainingDays!)} ngày` : `Còn ${item.remainingDays} ngày`}</p>}{item.nextInspectionDate && <p className="mt-1 text-sky-700">Lịch dự kiến: {displayDate(item.nextInspectionDate)}</p>}</div></button>)}{!cards.length && <p className="py-8 text-center text-xs text-slate-400">Không có hồ sơ</p>}</div></section>;
    })}</div></div> : <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
      <ResponsiveTable className="w-full min-w-[800px] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500">
          <tr>{['Xe/MMTB', 'Đơn vị', 'Ngày kiểm định', 'Hạn kiểm định', 'Lịch dự kiến', 'Trạng thái', 'Tác vụ']
            .map(title => <th key={title} className="px-4 py-3">{title}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {filtered.map(item => <tr key={item.id} className="hover:bg-slate-50">
            <td className="px-4 py-3">
              <button className="text-left font-bold text-primary" onClick={() => setSelected(item)}>{item.plate || item.code}</button>
              <p className="text-xs text-slate-500">{item.code} · {item.name}</p>
            </td>
            <td className="px-4 py-3 text-xs">{item.assignedUnitCode || item.unit || '—'}</td>
            <td className="px-4 py-3 text-xs">{displayDate(item.inspectionDate)}</td>
            <td className="px-4 py-3 text-xs font-semibold">{displayDate(item.inspectionExpiryDate)}</td>
            <td className="px-4 py-3 text-xs">{displayDate(item.nextInspectionDate)}</td>
            <td className="px-4 py-3">{statusBadge(item)}</td>
            <td className="px-4 py-3">
              <TableActionCell>{canEdit
                ? <Button size="sm" variant="outline" onClick={() => openEditor(item)}>{editLabel(item)}</Button>
                : <Button size="sm" variant="outline" onClick={() => setSelected(item)}>Xem hồ sơ</Button>}
              </TableActionCell>
            </td>
          </tr>)}
          {!filtered.length && <tr><td colSpan={7} className="py-12 text-center text-slate-400">Không có hồ sơ phù hợp.</td></tr>}
        </tbody>
      </ResponsiveTable>
    </div>}
    {!loading && view !== 'table' && stages.some((stage) => filtered.filter((item) => item.trackingStatus === stage.id).length > visibleLimit) && <div className="text-center"><Button variant="outline" onClick={() => setVisibleLimit((limit) => limit + 30)}>Hiển thị thêm hồ sơ</Button><p className="mt-2 text-xs text-slate-500">Tìm kiếm và thống kê áp dụng cho toàn bộ hồ sơ đã tải.</p></div>}
    <p className="text-xs text-slate-500">Theo dõi xe và máy có hồ sơ kiểm định. Chọn khoảng ngày sắp hết hạn trong bộ lọc.</p>
    {selected && editing && canEdit && <InspectionEditor key={selected.id} asset={selected} onClose={closeEditor}
      onSaved={updated => {
        setItems(current => current.map(item => item.id === selected.id ? { ...item, ...updated } : item));
        closeEditor();
      }} />}
    {selected && (!editing || !canEdit) && <Modal isOpen onClose={closeEditor} title={`Hồ sơ kiểm định · ${selected.plate || selected.code}`} footer={<>
      <Button variant="outline" onClick={closeEditor}>Đóng</Button>
      {canEdit && <Button onClick={() => openEditor(selected)}>{editLabel(selected)}</Button>}
    </>}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
          <p className="font-bold text-slate-900">{selected.code} · {selected.name}</p>
          {statusBadge(selected)}
        </div>
        <DetailSection title="Thời hạn kiểm định & bảo hiểm" columns={3}>
          {dateFields.map(key => <DetailField key={key} label={inspectionFields[key]} value={displayDate(selected[key])} />)}
        </DetailSection>
        <section aria-label="Chứng từ đăng kiểm" className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">Chứng từ đăng kiểm</h3>
          {isDocumentLink(selected.catalogAttributes?.inspectionDocumentUrl || '')
            ? <div className="mt-1.5"><InspectionDocumentLink url={selected.catalogAttributes?.inspectionDocumentUrl} /></div>
            : <p className="mt-1 text-slate-600">Chưa gắn liên kết chứng từ.</p>}
        </section>
        <Link to={`/doi-xe/ho-so-xe?assetId=${selected.id}`} className="inline-block font-semibold text-primary underline">Mở hồ sơ tài sản</Link>
      </div>
    </Modal>}

  </div>;
};

export const InspectionInsurancePage = InspectionExpiryPage;
