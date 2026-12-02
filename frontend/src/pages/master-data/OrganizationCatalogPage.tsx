import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Building2, Factory, Trees, Map, MapPin, Search, Plus, Upload, FileDown, Filter } from 'lucide-react';
import { apiClient } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { CatalogItem } from '../../data/catalogData';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { CountNavigationCard } from '../../components/data-display/CountNavigationCard';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { isCatalogAdmin, canEditCatalog } from '../../config/fleetCatalogs';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen } from '../../store/usePermissions';
import { OrganizationImportModal } from '../../components/catalogs/OrganizationImportModal';
import { downloadOrganizationExcel, organizationLevels, organizationParent, organizationPath, organizationIdMatches } from '../../utils/organizationExcel';

const levels = organizationLevels;
const cardStyles = [
  { icon: Building2, color: 'text-emerald-700 bg-emerald-50' },
  { icon: Factory, color: 'text-teal-700 bg-teal-50' },
  { icon: Trees, color: 'text-sky-700 bg-sky-50' },
  { icon: Map, color: 'text-indigo-700 bg-indigo-50' },
  { icon: MapPin, color: 'text-violet-700 bg-violet-50' },
];
const legacyTabs: Record<string, string> = { 'cong-ty': 'COMPANY', 'khu-lien-hop': 'COMPLEX', 'xi-nghiep': 'ENTERPRISE', 'nong-truong': 'FARM', 'danh-muc-lo': 'PLOT', 'danh-muc-thua': 'LAND_PARCEL' };
type OrganizationItem = Omit<CatalogItem, 'status' | 'metadataJson'> & {
  status?: CatalogItem['status']; updatedAt?: string; field?: string; businessLicense?: string; charterCapital?: string;
  metadataJson?: CatalogItem['metadataJson'] & { companyId?: number | null; cultivatedAreaHa?: number | null; plannedAreaHa?: number | null };
};
const inputClass = 'mt-1 w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100';
const textareaClass = 'mt-1 w-full min-h-[80px] rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100';
const area = (value?: number | null) => value == null ? 'Chưa ghi nhận' : value.toLocaleString('vi-VN', { maximumFractionDigits: 6 });

export const OrganizationCatalogPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'COMPLEX';
  const level = levels.find(item => item.type === (legacyTabs[tab] || tab)) || levels[0];
  const land = ['FARM', 'PLOT', 'LAND_PARCEL'].includes(level.type);
  const [items, setItems] = useState<OrganizationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const parentFilter = params.get('parent') || '';
  const setParentFilter = (parent: string) => setParams({ tab: level.type, ...(parent ? { parent } : {}) });
  const [importOpen, setImportOpen] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const activeFilterCount = (parentFilter ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0);
  const [form, setForm] = useState<OrganizationItem | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const user = useAppStore(state => state.currentUser);
  const canCreate = canEditCatalog(user, tab !== 'COMPANY') && canUseScreen('catalogs', 'create');
  const canEdit = canEditCatalog(user, tab !== 'COMPANY') && canUseScreen('catalogs', 'edit');
  const canDelete = isCatalogAdmin(user) && canUseScreen('catalogs', 'delete');
  const load = useCallback(async () => {
    setLoading(true); setLoadError('');
    try {
      const types: string[] = ['COMPANY', ...levels.map(item => item.type)];
      const responses = await Promise.all(types.map(type => type === 'COMPANY' ? apiClient.get('/catalogs/companies/list') : apiClient.get('/catalogs', { params: { type } })));
      setItems(responses.flatMap((response, index) => {
        const data = response.data.data ?? response.data;
        if (!Array.isArray(data)) throw new Error('Dữ liệu cơ cấu không hợp lệ.');
        return data.map(item => types[index] === 'COMPANY' ? { ...item, id: String(item.id), type: 'COMPANY' } : item);
      }));
    } catch (e) { setLoadError(`Không tải được cơ cấu công ty. ${apiErrorMessage(e)}`); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); window.addEventListener('thaco_refresh_current_page', load); return () => window.removeEventListener('thaco_refresh_current_page', load); }, [load]);
  useEffect(() => { setForm(null); setError(''); setSearch(''); setStatusFilter('ALL'); }, [level.type]);
  useEffect(() => { if (tab === 'COMPANY' || tab === 'cong-ty') setParams({ tab: 'COMPLEX' }, { replace: true }); }, [tab, setParams]);
  useEffect(() => {
    if (!parentFilter || loading) return;
    const canonical = items.find(item => item.type === level.parent && organizationIdMatches(item, parentFilter));
    if (canonical && canonical.id !== parentFilter) setParams({ tab: level.type, parent: canonical.id }, { replace: true });
  }, [items, loading, parentFilter, level.type, level.parent, setParams]);
  const parentOf = (item: OrganizationItem) => {
    return organizationParent(item, items) as OrganizationItem | undefined;
  };
  const formatParentOption = (item: OrganizationItem) => item.name || item.code;
  const parentName = (item: OrganizationItem) => item.type === 'COMPLEX' ? 'THACO AGRI (chủ sở hữu)' : parentOf(item)?.name || item.parentName || 'Chưa xác định cấp trên';
  const open = (item: OrganizationItem, view = false) => {
    const parent = !items.some(saved => saved.id === item.id) ? items.find(saved => saved.id === parentFilter && saved.type === level.parent) : undefined;
    setError(''); setReadOnly(view);
    setForm({ ...item, ...(parent ? { parentCode: parent.code, parentName: parent.name } : {}), metadataJson: { ...item.metadataJson, ...(parent ? { organizationParentId: parent.id } : {}) } });
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!form || saving) return;
    const existing = items.some(item => item.id === form.id && item.type === level.type);
    if (!(existing ? canEdit : canCreate)) return;
    const parent = parentOf(form);
    if (level.parent && !parent) { setError('Vui lòng chọn đơn vị cấp trên đúng phân cấp.'); return; }
    setSaving(true); setError('');
    try {
      const payload = { ...form, code: form.code.trim(), name: form.name.trim(), ...(level.type === 'COMPLEX' ? {} : { parentCode: parent?.code, parentName: parent?.name }), metadataJson: { ...form.metadataJson, ...(parent ? { organizationParentId: parent.id } : {}) } };
      if (existing) await apiClient.put(`/catalogs/${form.id}`, payload); else await apiClient.post('/catalogs', payload);
      setForm(null); await load();
    } catch (e) { setError(`Không lưu được danh mục. Kiểm tra quyền truy cập và thử lại. ${apiErrorMessage(e)}`); }
    finally { setSaving(false); }
  };
  const remove = async (row: OrganizationItem) => {
    if (!canDelete || !window.confirm(`Xóa danh mục “${row.name}”?`)) return;
    try { await apiClient.delete(`/catalogs/${row.id}`); await load(); }
    catch (e) { setError(apiErrorMessage(e)); }
  };
  const columns: Column<OrganizationItem>[] = [
    { key: 'code', title: 'Mã', sortable: true, render: row => <b className="text-emerald-800">{row.code}</b> },
    { key: 'name', title: 'Tên', sortable: true },
    { key: 'parentName', title: 'Trực thuộc', render: parentName },
    ...(land ? [
      { key: 'cultivatedAreaHa', title: 'DT trồng chuối (ha đông đặc)', render: (row: OrganizationItem) => area(row.metadataJson?.cultivatedAreaHa) },
      { key: 'plannedAreaHa', title: 'DT quy hoạch (ha)', render: (row: OrganizationItem) => area(row.metadataJson?.plannedAreaHa) },
      { key: 'areaHa', title: 'DT hồ sơ cũ (ha)', render: (row: OrganizationItem) => area(row.areaHa) },
      { key: 'plotStatus', title: 'Trạng thái canh tác' },
    ] : []),
    { key: 'address', title: 'Địa chỉ' },
    { key: 'managerName', title: 'Người liên hệ' }, { key: 'phone', title: 'Điện thoại' }, { key: 'description', title: 'Ghi chú' },
    { key: 'status', title: 'Trạng thái', render: row => <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${row.status === 'HOAT_DONG' ? 'border-emerald-200 bg-emerald-100 text-emerald-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{row.status === 'HOAT_DONG' ? 'Còn hoạt động' : row.status === 'TAM_DUNG' ? 'Ngưng hoạt động' : 'Chưa ghi nhận'}</span> },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdDate={row.createdDate || row.createdAt || '—'} createdUser={row.createdUser || 'Chưa ghi nhận'} updatedDate={row.updatedDate || row.updatedAt || '—'} updatedUser={row.updatedUser || 'Chưa ghi nhận'} /> },
    { key: 'actions', title: 'Tác vụ', render: row => <div className="flex flex-wrap items-center justify-end gap-2"><TableRowActions onView={() => open(row, true)} onEdit={() => open(row)} onDelete={() => void remove(row)} disabledEdit={!canEdit} disabledDelete={!canDelete} requireAdminToDelete={false} />{level.type !== 'LAND_PARCEL' && <Button variant="outline" size="sm" onClick={() => { const next = levels[levels.findIndex(item => item.type === level.type) + 1]; setParams({ tab: next.type, parent: row.id }); }}>Xem cấp dưới</Button>}</div> },
  ];
  const parentOptions = items.filter(item => item.type === level.parent);
  const rows = items.filter(item => item.type === level.type && (!parentFilter || parentOf(item)?.id === parentFilter) && (statusFilter === 'ALL' || item.status === statusFilter) && (!search.trim() || [item.code, item.name, parentName(item), item.description, ...(item.metadataJson?.organizationSourceCodes || [])].some(value => value?.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))));
  const setArea = (key: 'cultivatedAreaHa' | 'plannedAreaHa', value: string) => { if (form) setForm({ ...form, metadataJson: { ...form.metadataJson, [key]: value === '' ? null : Number(value) } }); };
  return <section className="space-y-3.5 pb-6">
    <h1 className="sr-only">Cơ cấu công ty</h1>
    <section aria-label="Các cấp cơ cấu công ty" className="grid auto-rows-fr grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 max-sm:[&>button:last-child]:col-span-2 max-sm:[&>button:last-child]:w-[calc((100%_-_0.625rem)/2)] max-sm:[&>button:last-child]:justify-self-center">
      {levels.map((item, index) => <CountNavigationCard key={item.type} label={item.name}
        value={loading || loadError ? '—' : items.filter(row => row.type === item.type).length}
        {...cardStyles[index]} selected={level.type === item.type} onClick={() => setParams({ tab: item.type })} />)}
    </section>
    {parentFilter && items.find(item => item.id === parentFilter) && <p className="text-sm text-emerald-800">Đang xem cấp dưới của: {organizationPath(items.find(item => item.id === parentFilter)!, items)}</p>}
    {loadError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{loadError} Dùng Làm mới trên header để tải lại.</p>}
    {error && !form && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {importMessage && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{importMessage}</p>}
    {!loadError && <section className="space-y-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      

      <DataTable
        filterControls={<>
          {level.parent && (
            <SearchableSelect
              ariaLabel="Lọc cấp trên"
              value={parentFilter}
              onChange={value => setParentFilter(value || '')}
              emptyValue=""
              emptyOptionLabel={`Tất cả ${levels.find(item => item.type === level.parent)?.name.toLocaleLowerCase('vi')}`}
              heightClass="h-9"
              roundedClass="rounded-xl"
              bgClass="bg-white"
              options={parentOptions.map(item => ({ value: item.id, label: `${item.code} · ${item.name}` }))}
            />
          )}
          <SearchableSelect
            ariaLabel="Lọc trạng thái cơ cấu"
            value={statusFilter}
            onChange={value => setStatusFilter(value || 'ALL')}
            emptyValue="ALL"
            emptyOptionLabel="Tất cả trạng thái"
            placeholder="Tất cả trạng thái"
            heightClass="h-9"
            roundedClass="rounded-xl"
            bgClass="bg-white"
            options={[{ value: 'HOAT_DONG', label: 'Còn hoạt động' }, { value: 'TAM_DUNG', label: 'Ngưng hoạt động' }]}
          />
        </>}
        filterSearch={<div className="relative min-w-0">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              aria-label="Tìm cơ cấu công ty"
              placeholder={`Tìm mã, tên ${level.name.toLocaleLowerCase('vi')}...`}
              value={search}
              onChange={event => setSearch(event.target.value)}
              className="h-9 w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 placeholder:text-slate-400"
            />
          </div>}
        filterCount={activeFilterCount} onResetFilters={() => { setSearch(''); setParentFilter(''); setStatusFilter('ALL'); }}
        
        key={level.type}
        title={level.name}
        data={rows}
        columns={columns}
        isLoading={loading}
        showSearch={false}
        useGlobalFilters={false}
        onExport={filtered => downloadOrganizationExcel(level.type, filtered, parentOptions).catch(e => setError(String(e)))}
        exportLabel="Xuất Excel"
        primaryColumns={['code', 'name', 'parentName']}
        searchKeys={['code', 'name', 'parentName', 'description']}
        catalogFields={[
          { key: 'code', label: 'Mã', text: true }, { key: 'name', label: 'Tên' }, { key: 'parentName', filter: false, label: 'Trực thuộc', value: parentName },
          ...(land ? [{ key: 'cultivatedAreaHa', label: 'DT trồng chuối (ha đông đặc)', value: (row: OrganizationItem) => row.metadataJson?.cultivatedAreaHa == null ? '' : String(row.metadataJson.cultivatedAreaHa) }, { key: 'plannedAreaHa', label: 'DT quy hoạch (ha)', value: (row: OrganizationItem) => row.metadataJson?.plannedAreaHa == null ? '' : String(row.metadataJson.plannedAreaHa) }, { key: 'areaHa', label: 'DT hồ sơ cũ (ha)' }, { key: 'plotStatus', label: 'Trạng thái canh tác' }] : []),
          { key: 'address', label: 'Địa chỉ' }, { key: 'managerName', label: 'Người liên hệ' }, { key: 'phone', label: 'Điện thoại' }, { key: 'description', label: 'Ghi chú' },
          { key: 'status', filter: false, label: 'Trạng thái', value: row => row.status === 'HOAT_DONG' ? 'Còn hoạt động' : row.status === 'TAM_DUNG' ? 'Ngưng hoạt động' : 'Chưa ghi nhận' },
        ]}
        actions={
          <>
            <Button variant="outline" size="sm" className="h-9 text-xs font-semibold rounded-xl" icon={<FileDown className="h-3.5 w-3.5" />} disabled={loading} onClick={() => { void downloadOrganizationExcel(level.type, [], parentOptions, true).catch(e => setError(String(e))); }}>Tải file mẫu</Button>
            {isCatalogAdmin(user) && canCreate && canEdit && <Button variant="outline" size="sm" className="h-9 text-xs font-semibold rounded-xl" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => setImportOpen(true)}>Nhập Excel</Button>}
            {canCreate && !loading && <Button size="sm" className="h-9 text-xs font-semibold rounded-xl bg-primary hover:bg-primary-dark text-white shadow-sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => open({ id: crypto.randomUUID(), type: level.type, code: '', name: '', status: 'HOAT_DONG' as const, metadataJson: {} })}>Thêm {level.name.toLocaleLowerCase('vi')}</Button>}
          </>
        }
      />
    </section>}
    <Modal hideFooter isOpen={!!form} onClose={() => { if (!saving) setForm(null); }} title={`${readOnly ? 'Chi tiết' : 'Cập nhật'} ${level.name.toLocaleLowerCase('vi')}`} size="lg">
      {form && <form onSubmit={save} className="space-y-4">
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <fieldset disabled={readOnly || saving} className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">Mã *<input required readOnly={items.some(item => item.id === form.id && item.type === level.type)} maxLength={191} className={inputClass} value={form.code} onChange={event => setForm({ ...form, code: event.target.value })} /></label>
          <label className="text-sm font-semibold">Tên *<input required maxLength={191} className={inputClass} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
          {level.parent && (
            <div className="text-sm font-semibold sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-800">
                {levels.find(item => item.type === level.parent)?.name} trực thuộc *
              </label>
              <SearchableSelect
                ariaLabel="Cấp trên trực thuộc"
                placeholder={`-- Gõ tìm kiếm hoặc chọn ${levels.find(item => item.type === level.parent)?.name.toLocaleLowerCase('vi')} --`}
                emptyValue=""
                emptyOptionLabel="-- Chọn cấp trên --"
                value={parentOf(form)?.id || ''}
                allowCustomInput={true}
                onChange={(value) => {
                  const parent = parentOptions.find(item => item.id === value || item.name === value || item.code === value);
                  setForm({
                    ...form,
                    parentCode: parent?.code,
                    parentName: parent?.name,
                    metadataJson: { ...form.metadataJson, organizationParentId: parent?.id }
                  });
                }}
                disabled={readOnly || saving}
                heightClass="h-10"
                textSizeClass="text-sm"
                paddingClass="px-3"
                roundedClass="rounded-xl"
                bgClass="bg-white"
                className="mt-1"
                options={parentOptions
                  .filter(item => item.status === 'HOAT_DONG' || item.id === parentOf(form)?.id)
                  .map(item => ({
                    value: item.id,
                    label: formatParentOption(item),
                  }))}
              />
            </div>
          )}
          {level.parent && parentOf(form) && <p className="text-xs text-slate-600 sm:col-span-2">Đường dẫn: {organizationPath(parentOf(form)!, items)} → {form.name || '(hồ sơ mới)'}</p>}
          {level.type === 'COMPLEX' && <div className="space-y-2 rounded-xl border bg-slate-50 p-3 sm:col-span-2"><label className="text-sm font-semibold">Công ty vận hành (thông tin pháp nhân)<SelectText aria-label="Công ty vận hành" className={inputClass} value={form.metadataJson?.companyId || ''} onChange={value => setForm({ ...form, metadataJson: { ...form.metadataJson, companyId: value ? Number(value) : null } })}><option value="">Chưa đối chiếu công ty</option>{items.filter(item => item.type === 'COMPANY' && item.code !== 'THACO_AGRI').map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectText></label><p className="text-xs text-slate-600">Chủ sở hữu: THACO AGRI. Công ty vận hành thuộc thông tin KLH.</p>{items.filter(item => item.type === 'COMPANY' && Number(item.id) === form.metadataJson?.companyId).map(item => <div key={item.id} className="space-y-1 text-xs"><p>{item.name}</p><p>Địa chỉ: {item.address || 'Chưa cập nhật'}</p><p>Giấy phép: {item.businessLicense || 'Chưa cập nhật'}</p><p>Lĩnh vực: {item.field || 'Chưa cập nhật'}</p></div>)}</div>}
          {land && <>{(['cultivatedAreaHa', 'plannedAreaHa'] as const).map(key => <label key={key} className="text-sm font-semibold">{key === 'cultivatedAreaHa' ? 'DT trồng chuối (ha đông đặc)' : 'DT quy hoạch (ha)'}<input aria-label={key === 'cultivatedAreaHa' ? 'Diện tích trồng chuối' : 'Diện tích quy hoạch'} type="number" min="0" step="any" className={inputClass} value={form.metadataJson?.[key] ?? ''} onChange={event => setArea(key, event.target.value)} /></label>)}{form.areaHa != null && <p className="text-sm text-slate-500 sm:col-span-2">Diện tích hồ sơ cũ: {area(form.areaHa)} ha</p>}{level.type === 'LAND_PARCEL' && <label className="text-sm font-semibold">Trạng thái canh tác<input className={inputClass} value={form.plotStatus || ''} onChange={event => setForm({ ...form, plotStatus: event.target.value })} /></label>}</>}
          <label className="text-sm font-semibold sm:col-span-2">Địa chỉ<input className={inputClass} value={form.address || ''} onChange={event => setForm({ ...form, address: event.target.value })} /></label>
          <>
            <label className="text-sm font-semibold">Người liên hệ<input className={inputClass} value={form.managerName || ''} onChange={event => setForm({ ...form, managerName: event.target.value })} /></label><label className="text-sm font-semibold">Điện thoại<input type="tel" className={inputClass} value={form.phone || ''} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
            <label className="text-sm font-semibold sm:col-span-2">Ghi chú<textarea className={textareaClass} value={form.description || ''} onChange={event => setForm({ ...form, description: event.target.value })} /></label><label className="text-sm font-semibold">Trạng thái<SelectText className={inputClass} value={form.status} onChange={value => setForm({ ...form, status: value as CatalogItem['status'] })}><option value="HOAT_DONG">Còn hoạt động</option><option value="TAM_DUNG">Ngưng hoạt động</option></SelectText></label>
          </>
        </fieldset>
        <div className="flex justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" disabled={saving} onClick={() => setForm(null)}>Đóng</Button>{!readOnly && (items.some(item => item.id === form.id && item.type === level.type) ? canEdit : canCreate) && <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu danh mục'}</Button>}</div>
      </form>}
    </Modal>
    {importOpen && <OrganizationImportModal type={level.type} items={items as CatalogItem[]} onClose={() => setImportOpen(false)} onImported={async summary => { await load(); setImportMessage(`Đã nhập thành công: tạo mới ${summary.create}, cập nhật ${summary.update}, không đổi ${summary.unchanged}.`); }} />}
  </section>;
};
