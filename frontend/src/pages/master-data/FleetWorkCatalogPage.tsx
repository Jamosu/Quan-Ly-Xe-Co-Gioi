import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiClient } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen } from '../../store/usePermissions';
import { canEditCatalog, isCatalogAdmin } from '../../config/fleetCatalogs';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { TableRowActions } from '../../components/common/TableRowActions';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { DataTable, Column } from '../../components/data-display/DataTable';
import './FleetWorkCatalogPage.css';

interface WorkItem {
  id: string; code: string; name: string; type: 'DISPATCH_JOB_GROUP' | 'DISPATCH_JOB_ITEM'; parentCode?: string; parentName?: string;
  description?: string; status: string; createdAt?: string; updatedAt?: string; createdUser?: string; updatedUser?: string;
  metadataJson?: { targetUnit?: string; design?: string; vehicleHint?: string; usage?: 'WORK'; sourceRow?: number; sourceName?: string; nameEn?: string; nameKm?: string; nameEnSource?: string; nameKmSource?: string };
}
const workLanguages = [
  { key: 'nameEn', label: 'Tên tiếng Anh', lang: 'en', source: 'nameEnSource' },
  { key: 'nameKm', label: 'Tên tiếng Khmer', lang: 'km', source: 'nameKmSource' },
] as const;
const input = 'mt-1 w-full rounded-xl border border-slate-300 bg-white p-2 text-base md:text-sm';
export const FleetWorkCatalogPage: React.FC = () => {
  const user = useAppStore(s => s.currentUser);
  const allowed = (action: string) => user?.permissionGroupId
    ? user.role === 'FARM_MANAGER' && canUseScreen('catalogs', action)
    : canEditCatalog(user);
  const canCreate = allowed('create'), canEdit = allowed('edit');
  const canDelete = !user?.permissionGroupId && isCatalogAdmin(user);
  const [catalog, setCatalog] = useState<{ groups: WorkItem[]; jobs: WorkItem[] }>({ groups: [], jobs: [] });
  const [tab, setTab] = useState<WorkItem['type']>('DISPATCH_JOB_ITEM');
  const [group, setGroup] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<WorkItem | null>(null);
  const [view, setView] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await apiClient.get('/catalogs/work');
      const data = response.data.data ?? response.data;
      if (!Array.isArray(data.groups) || !Array.isArray(data.jobs)) throw new Error('Dữ liệu công việc không hợp lệ.');
      setCatalog(data);
    }
    catch (e) { setError(apiErrorMessage(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); window.addEventListener('thaco_refresh_current_page', load); return () => window.removeEventListener('thaco_refresh_current_page', load); }, [load]);
  const rows = (tab === 'DISPATCH_JOB_GROUP' ? catalog.groups : catalog.jobs).filter(row => !group || row.type === 'DISPATCH_JOB_GROUP' || row.parentCode === group);
  const open = (row: WorkItem, readOnly = false) => { setForm({ ...row, metadataJson: { ...row.metadataJson } }); setView(readOnly); setFormError(''); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!form || !(form.id ? canEdit : canCreate) || saving) return;
    setSaving(true); setFormError('');
    const original = catalog.jobs.find(row => row.id === form.id);
    const translations = form.type === 'DISPATCH_JOB_ITEM' ? Object.fromEntries(workLanguages.flatMap(({ key }) => {
      const value = form.metadataJson?.[key] || '';
      return value !== (original?.metadataJson?.[key] || '') ? [[key, value]] : [];
    })) : {};
    const payload = { ...translations, type: form.type, code: form.code, name: form.name, parentCode: form.parentCode, description: form.description || '', status: form.status, targetUnit: form.metadataJson?.targetUnit || '', design: form.metadataJson?.design || '', vehicleHint: form.metadataJson?.vehicleHint || '', usage: 'WORK' };
    try { if (form.id) await apiClient.put(`/catalogs/work/${form.id}`, payload); else await apiClient.post('/catalogs/work', payload); setForm(null); await load(); }
    catch (e) { setFormError(apiErrorMessage(e)); } finally { setSaving(false); }
  };
  const remove = async (row: WorkItem) => {
    if (!canDelete || !window.confirm(`Xóa danh mục chưa sử dụng “${row.name}”? Danh mục đã sử dụng chỉ được ngưng hoạt động.`)) return;
    try { await apiClient.delete(`/catalogs/work/${row.id}`); await load(); } catch (e) { setError(apiErrorMessage(e)); }
  };
  const details = (row: WorkItem) => <div className="break-words">
    {row.type === 'DISPATCH_JOB_ITEM' && workLanguages.map(({ key, label, lang, source }) =>
      <p key={key}>{label} <span className="fleet-catalog-work-name" lang={lang}>{row.metadataJson?.[key] || '—'}</span>
        {row.metadataJson?.[source] === 'GOOGLE_TRANSLATE' && <span className="ml-1 text-xs text-amber-700">Google Dịch · Nháp</span>}
      </p>
    )}
    <p>ĐVT: {row.metadataJson?.targetUnit || '—'}</p><p>Thiết kế: {row.metadataJson?.design || '—'}</p><p>Loại xe gợi ý: {row.metadataJson?.vehicleHint || '—'}</p><p>Ghi chú: {row.description || '—'}</p></div>;
  const columns: Column<WorkItem>[] = [
    { key: 'code', title: 'Mã', sortable: true, render: row => <b>{row.code}</b> },
    { key: 'name', title: tab === 'DISPATCH_JOB_GROUP' ? 'Nhóm công việc' : 'Hạng mục công việc', sortable: true, render: row => <b>{row.name}</b> },
    { key: 'parentName', title: 'Nhóm hạng mục', render: row => row.parentName || '—' },
    { key: 'targetUnit', title: 'ĐVT', render: row => row.metadataJson?.targetUnit || '—' },
    { key: 'attributes', title: 'Thông tin bổ sung', render: details },
    { key: 'status', title: 'Trạng thái', align: 'center', render: row => <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${row.status === 'HOAT_DONG' ? 'border-emerald-200 bg-emerald-100 text-emerald-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{row.status === 'HOAT_DONG' ? 'Còn hoạt động' : 'Ngưng hoạt động'}</span> },
    { key: 'user', title: 'User', align: 'center', render: row => <AuditUserPopover createdDate={row.createdAt} createdUser={row.createdUser} updatedDate={row.updatedAt} updatedUser={row.updatedUser} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', render: row => <TableRowActions onView={() => open(row, true)} onEdit={() => open(row)} onDelete={() => void remove(row)} disabledEdit={!canEdit} disabledDelete={!canDelete} requireAdminToDelete={false} /> },
  ];
  const setMeta = (key: 'targetUnit' | 'design' | 'vehicleHint' | typeof workLanguages[number]['key'], value: string) => { if (form) setForm({ ...form, metadataJson: { ...form.metadataJson, [key]: value } }); };
  return <section className="fleet-work-catalog space-y-3 md:space-y-4 pb-6">
    <h1 className="sr-only">Công việc</h1>
    <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap">{(['DISPATCH_JOB_ITEM', 'DISPATCH_JOB_GROUP'] as const).map(value => <Button key={value} variant={tab === value ? 'primary' : 'outline'} onClick={() => { setTab(value); setGroup(''); }}>{value === 'DISPATCH_JOB_ITEM' ? 'Công việc' : 'Nhóm công việc'}</Button>)}</div>
    
    {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error} Vui lòng dùng Làm mới trên header để tải lại.</p> : <DataTable
        filterControls={<>
          {tab === 'DISPATCH_JOB_ITEM' && <label className="block md:max-w-sm text-sm font-semibold"><span className="hidden md:inline">Nhóm công việc</span><SelectText aria-label="Lọc nhóm công việc" className={input} value={group} onChange={value => setGroup(value)}><option value="">Tất cả nhóm công việc</option>{catalog.groups.map(row => <option key={row.id} value={row.code}>{row.name}</option>)}</SelectText></label>}
        </>}
        filterCount={group ? 1 : 0} onResetFilters={() => setGroup('')}
         columns={columns} data={rows} compact isLoading={loading} useGlobalFilters={false} primaryColumns={['code', 'name', 'parentName', 'targetUnit']} searchKeys={['code', 'name', 'parentName', 'description']} catalogFields={[{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'parentName', filter: false, label: 'Nhóm' }, { key: 'targetUnit', label: 'Đơn vị tính', value: row => row.metadataJson?.targetUnit || '' }, ...(tab === 'DISPATCH_JOB_ITEM' ? workLanguages.map(({ key, label }) => ({ key, label, value: (row: WorkItem) => row.metadataJson?.[key] || '' })) : []), { key: 'design', label: 'Thiết kế', value: row => row.metadataJson?.design || '' }, { key: 'vehicleHint', label: 'Loại xe gợi ý', value: row => row.metadataJson?.vehicleHint || '' }, { key: 'description', label: 'Ghi chú' }, { key: 'status', label: 'Trạng thái' }]} title={`${rows.length} danh mục`} actions={canCreate && <Button icon={<Plus className="h-4 w-4" />} onClick={() => open({ id: '', type: tab, code: '', name: '', status: 'HOAT_DONG', parentCode: group, metadataJson: { usage: 'WORK' } })}>Thêm danh mục</Button>} />}
    <Modal isOpen={!!form} onClose={() => { if (!saving) setForm(null); }} title={view ? 'Chi tiết danh mục' : form?.id ? 'Chỉnh sửa danh mục' : 'Thêm danh mục'} size="xl" hideFooter>
      {form && <form onSubmit={save} className="space-y-4">
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        <fieldset disabled={view || !(form?.id ? canEdit : canCreate) || saving} className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">Mã *<input className={input} required value={form.code} readOnly={!!form.id} onChange={e => setForm({ ...form, code: e.target.value })} /></label>
          <label className="text-sm font-semibold">Tên *<input className={input} required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          {form.type === 'DISPATCH_JOB_ITEM' && workLanguages.map(({ key, label, lang, source }) =>
            <label key={key} className="text-sm font-semibold">{label}
              {form.metadataJson?.[source] === 'GOOGLE_TRANSLATE' && <span className="ml-2 text-xs font-medium text-amber-700">Google Dịch · Nháp</span>}
              <input aria-label={label} lang={lang} className={input + ' fleet-catalog-work-name'} maxLength={191} value={form.metadataJson?.[key] || ''} onChange={e => setMeta(key, e.target.value)} />
            </label>
          )}
          {form.type === 'DISPATCH_JOB_ITEM' && <><label className="text-sm font-semibold">Nhóm hạng mục *<SearchableSelect ariaLabel="Nhóm của công việc" value={form.parentCode || ''} onChange={v => setForm({ ...form, parentCode: v })} emptyValue="" options={catalog.groups.filter(g => g.status === 'HOAT_DONG').map(g => ({ value: g.code, label: g.name }))} /></label><label className="text-sm font-semibold">ĐVT<input className={input} value={form.metadataJson?.targetUnit || ''} onChange={e => setMeta('targetUnit', e.target.value)} /></label><label className="text-sm font-semibold">Thiết kế<input className={input} value={form.metadataJson?.design || ''} onChange={e => setMeta('design', e.target.value)} /></label><label className="text-sm font-semibold sm:col-span-2">Loại xe gợi ý<input className={input} value={form.metadataJson?.vehicleHint || ''} onChange={e => setMeta('vehicleHint', e.target.value)} /></label></>}
          <label className="text-sm font-semibold">Trạng thái<SelectText className={input} value={form.status} onChange={value => setForm({ ...form, status: value })}><option value="HOAT_DONG">Còn hoạt động</option><option value="TAM_DUNG">Ngưng hoạt động</option></SelectText></label>
          <label className="text-sm font-semibold sm:col-span-2">Ghi chú<textarea className={input} value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} /></label>
        </fieldset>
        <div className="flex justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" onClick={() => setForm(null)} disabled={saving}>Đóng</Button>{!view && (form.id ? canEdit : canCreate) && <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu danh mục'}</Button>}</div>
      </form>}
    </Modal>
  </section>;
};
