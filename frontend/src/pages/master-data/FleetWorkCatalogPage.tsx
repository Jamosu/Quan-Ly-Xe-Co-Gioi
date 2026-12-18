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
import { actualWorkHours, dailyWorkTimeError, workRestPeriod } from '../../../../backend/src/common/utils/daily-work-time';
import { canonicalWorkUnit } from '../../../../backend/src/common/utils/work-unit';
import { Badge } from '../../components/common/Badge';

interface WorkItem {
  id: string; code: string; name: string; type: 'DISPATCH_JOB_GROUP' | 'DISPATCH_JOB_ITEM'; parentCode?: string; parentName?: string;
  description?: string; status: string; createdAt?: string; updatedAt?: string; createdUser?: string; updatedUser?: string;
  metadataJson?: { dailyRestPeriod?: { start: string; end: string; enabled: boolean }; targetUnit?: string; design?: string; vehicleHint?: string; usage?: 'WORK'; sourceRow?: number; sourceName?: string; nameEn?: string; nameKm?: string; nameEnSource?: string; nameKmSource?: string };
}
const workLanguages = [
  { key: 'nameEn', label: 'Tên tiếng Anh', lang: 'en', source: 'nameEnSource' },
  { key: 'nameKm', label: 'Tên tiếng Khmer', lang: 'km', source: 'nameKmSource' },
] as const;
const input = 'mt-1 w-full rounded-xl border border-slate-300 bg-white p-2 text-base md:text-sm';
interface WorkUnitRecord extends Omit<WorkItem, 'type'> { type: 'WORK_UNIT' }
interface WorkUnit { unit: string; count: number; jobs: WorkItem[]; first: WorkItem | WorkUnitRecord; last: WorkItem | WorkUnitRecord; active: boolean }
export const FleetWorkCatalogPage: React.FC = () => {
  const user = useAppStore(s => s.currentUser);
  const allowed = (action: string) => user?.permissionGroupId
    ? user.role === 'FARM_MANAGER' && (canUseScreen('catalogs', action) || canUseScreen('menuCatalogJobs', action))
    : canEditCatalog(user);
  const canCreate = allowed('create'), canEdit = allowed('edit');
  const canDelete = isCatalogAdmin(user) || (user?.role === 'FARM_MANAGER' && !!user.permissionGroupId && canUseScreen('menuCatalogJobs', 'delete'));
  const [catalog, setCatalog] = useState<{ groups: WorkItem[]; jobs: WorkItem[]; units?: WorkUnitRecord[] }>({ groups: [], jobs: [] });
  const [tab, setTab] = useState<WorkItem['type'] | 'WORK_UNIT' | 'WORK_REST'>('DISPATCH_JOB_ITEM');
  const [group, setGroup] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<WorkItem | null>(null);
  const [view, setView] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [unitForm, setUnitForm] = useState<{ row: WorkUnit | null; mode: 'create' | 'view' | 'edit' | 'delete'; target: string } | null>(null);
  const [notice, setNotice] = useState('');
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
  const groupedUnits = new Map<string, { unit: string; jobs: WorkItem[]; records: WorkUnitRecord[] }>();
  for (const job of catalog.jobs) {
    const unit = canonicalWorkUnit(job.metadataJson?.targetUnit), key = unit.toLocaleLowerCase('vi-VN');
    if (!unit) continue;
    const group = groupedUnits.get(key) || { unit, jobs: [], records: [] };
    group.jobs.push(job); groupedUnits.set(key, group);
  }
  for (const record of catalog.units || []) {
    const unit = canonicalWorkUnit(record.name), key = unit.toLocaleLowerCase('vi-VN');
    const group = groupedUnits.get(key) || { unit, jobs: [], records: [] };
    group.unit = unit; group.records.push(record); groupedUnits.set(key, group);
  }
  const unitRows: WorkUnit[] = [...groupedUnits.values()].sort((a, b) => a.unit.localeCompare(b.unit, 'vi')).map(({ unit, jobs, records }) => {
    const stamps = [...jobs, ...records];
    return { unit, jobs, count: jobs.length, active: stamps.some(row => row.status === 'HOAT_DONG'),
      first: [...stamps].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))[0],
      last: [...stamps].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0] };
  });
  const openUnit = (row: WorkUnit, mode: 'view' | 'edit' | 'delete') => { setUnitForm({ row, mode, target: row.unit }); setFormError(''); };
  const saveUnit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!unitForm || saving || unitForm.mode === 'view' || !(unitForm.mode === 'delete' ? canDelete : unitForm.mode === 'create' ? canCreate : canEdit)) return;
    setSaving(true); setFormError(''); setNotice('');
    try {
      const response = unitForm.mode === 'create' ? await apiClient.post('/catalogs/work/units', { unit: unitForm.target }) : unitForm.mode === 'delete'
        ? await apiClient.delete('/catalogs/work/units', { data: { unit: unitForm.row.unit } })
        : await apiClient.put('/catalogs/work/units', { unit: unitForm.row.unit, targetUnit: unitForm.target });
      const data = response.data.data ?? response.data;
      setNotice(unitForm.mode === 'create' ? `Đã tạo đơn vị tính ${data.name}.` : `Đã ${unitForm.mode === 'delete' ? 'bỏ đơn vị tính khỏi' : 'đổi/gộp đơn vị tính cho'} ${data.updatedCount} công việc.`);
      setUnitForm(null); await load();
    } catch (e) { setFormError(apiErrorMessage(e)); } finally { setSaving(false); }
  };
  const open = (row: WorkItem, readOnly = false) => { setForm({ ...row, metadataJson: { ...row.metadataJson } }); setView(readOnly); setFormError(''); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!form || !(form.id ? canEdit : canCreate) || saving) return;
    setSaving(true); setFormError('');
    const original = catalog.jobs.find(row => row.id === form.id);
    const translations = form.type === 'DISPATCH_JOB_ITEM' ? Object.fromEntries(workLanguages.flatMap(({ key }) => {
      const value = form.metadataJson?.[key] || '';
      return value !== (original?.metadataJson?.[key] || '') ? [[key, value]] : [];
    })) : {};
    const restDraft = form.metadataJson?.dailyRestPeriod || workRestPeriod(null);
    if (form.type === 'DISPATCH_JOB_ITEM' && dailyWorkTimeError(restDraft.start, restDraft.end)) { setSaving(false); setFormError('Điền đủ khung giờ nghỉ hợp lệ; giờ kết thúc sau giờ bắt đầu.'); return; }
    const payload = { ...translations, type: form.type, code: form.code, name: form.name, parentCode: form.parentCode, description: form.description || '', status: form.status, targetUnit: form.metadataJson?.targetUnit || '', design: form.metadataJson?.design || '', vehicleHint: form.metadataJson?.vehicleHint || '', usage: 'WORK', ...(form.type === 'DISPATCH_JOB_ITEM' ? { restStartTime: restDraft.start, restEndTime: restDraft.end } : {}) };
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
    <p>ĐVT: {row.metadataJson?.targetUnit || '—'}</p>{row.type === 'DISPATCH_JOB_ITEM' && <p>Giờ nghỉ mặc định: {workRestPeriod(row.metadataJson).start} – {workRestPeriod(row.metadataJson).end} ({actualWorkHours(workRestPeriod(row.metadataJson).start, workRestPeriod(row.metadataJson).end, { ...workRestPeriod(row.metadataJson), enabled: false })} giờ). Chỉ tính phần trùng lịch giao.</p>}<p>Thiết kế: {row.metadataJson?.design || '—'}</p><p>Loại xe gợi ý: {row.metadataJson?.vehicleHint || '—'}</p><p>Ghi chú: {row.description || '—'}</p></div>;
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
  const unitColumns: Column<WorkUnit>[] = [
    { key: 'unit', title: 'Đơn vị tính' }, { key: 'count', title: 'Số công việc' },
    { key: 'status', title: 'Trạng thái', align: 'center', render: row => <Badge variant={row.active ? 'green' : 'gray'}>{row.active ? 'Còn hoạt động' : 'Ngưng hoạt động'}</Badge> },
    { key: 'user', title: 'User', align: 'center', render: row => <AuditUserPopover createdDate={row.first.createdAt} createdUser={row.first.createdUser} updatedDate={row.last.updatedAt} updatedUser={row.last.updatedUser} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', render: row => <TableRowActions onView={() => openUnit(row, 'view')}
      onEdit={() => openUnit(row, 'edit')} onDelete={() => openUnit(row, 'delete')} disabledEdit={!canEdit} disabledDelete={!canDelete} requireAdminToDelete={false} /> },
  ];
  const restColumns: Column<WorkItem>[] = [
    { key: 'code', title: 'Mã công việc' }, { key: 'name', title: 'Hạng mục công việc' }, { key: 'parentName', title: 'Nhóm công việc' },
    { key: 'restStart', title: 'Nghỉ từ giờ', render: row => workRestPeriod(row.metadataJson).start },
    { key: 'restEnd', title: 'Nghỉ đến giờ', render: row => workRestPeriod(row.metadataJson).end },
    { key: 'restHours', title: 'Số giờ không làm việc mặc định', render: row => `${actualWorkHours(workRestPeriod(row.metadataJson).start, workRestPeriod(row.metadataJson).end, { ...workRestPeriod(row.metadataJson), enabled: false })} giờ` },
    ...columns.filter(column => ['status', 'user'].includes(column.key)),
    { key: 'actions', title: 'Tác vụ', align: 'center', render: row => <TableRowActions onView={() => open(row, true)} onEdit={() => open(row)} disabledEdit={!canEdit} /> },
  ];
  const restOnly = tab === 'WORK_REST' && form?.type === 'DISPATCH_JOB_ITEM';
  return <section className="fleet-work-catalog space-y-3 md:space-y-4 pb-6" data-catalog-tab={tab}>
    <h1 className="sr-only">Công việc</h1>
    <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap">{(['DISPATCH_JOB_ITEM', 'DISPATCH_JOB_GROUP', 'WORK_UNIT', 'WORK_REST'] as const).map(value => <Button key={value} variant={tab === value ? 'primary' : 'outline'} onClick={() => { setTab(value); setGroup(''); }}>{value === 'DISPATCH_JOB_ITEM' ? 'Công việc' : value === 'DISPATCH_JOB_GROUP' ? 'Nhóm công việc' : value === 'WORK_REST' ? 'Giờ không làm việc' : 'Đơn vị tính'}</Button>)}</div>
    
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {tab === 'WORK_REST' && !error ? <>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950"><b>Thời gian không làm việc mặc định: nghỉ trưa 2 tiếng (11:00–13:00).</b><p className="mt-1">Có thể chỉnh riêng từng công việc. Nhật ký chỉ tính phần giờ nghỉ trùng lịch giao vào Số giờ không hoạt động. Ca 07:00–10:00 không qua giờ nghỉ trưa sẽ là 0 giờ.</p></div>
      <DataTable key="work-rest" data={catalog.jobs} columns={restColumns} primaryColumns={['code', 'name', 'restStart', 'restEnd', 'restHours', 'status', 'user', 'actions']} searchKeys={['code', 'name', 'parentName']} title="Giờ không làm việc theo công việc" isLoading={loading} useGlobalFilters={false} showExport={false} />
    </> : tab === 'WORK_UNIT' && !error ? <><p className="text-sm text-slate-600">Danh sách gồm đơn vị tính đã tạo và đang dùng trong công việc. Sửa tên áp dụng cho mọi công việc đang dùng; trùng tên sẽ gộp chung. Có thể tạo đơn vị tính trước khi có công việc sử dụng.</p><DataTable key="work-units" data={unitRows} columns={unitColumns} primaryColumns={['unit', 'count', 'status', 'user', 'actions']} searchKeys={['unit']} title="Đơn vị tính theo danh mục công việc" actions={canCreate && <Button icon={<Plus size={16} />} onClick={() => { setUnitForm({ row: null, mode: 'create', target: '' }); setFormError(''); }}>Tạo đơn vị tính</Button>} isLoading={loading} useGlobalFilters={false} showExport={false} /></> : error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error} Vui lòng dùng Làm mới trên header để tải lại.</p> : <DataTable
        filterControls={<>
          {tab === 'DISPATCH_JOB_ITEM' && <label className="block md:max-w-sm text-sm font-semibold"><span className="hidden md:inline">Nhóm công việc</span><SelectText aria-label="Lọc nhóm công việc" className={input} value={group} onChange={value => setGroup(value)}><option value="">Tất cả nhóm công việc</option>{catalog.groups.map(row => <option key={row.id} value={row.code}>{row.name}</option>)}</SelectText></label>}
        </>}
        filterCount={group ? 1 : 0} onResetFilters={() => setGroup('')}
         columns={columns} data={rows} compact isLoading={loading} useGlobalFilters={false} primaryColumns={['code', 'name', 'parentName', 'targetUnit']} searchKeys={['code', 'name', 'parentName', 'description']} catalogFields={[{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'parentName', filter: false, label: 'Nhóm' }, { key: 'targetUnit', label: 'Đơn vị tính', value: row => row.metadataJson?.targetUnit || '' }, ...(tab === 'DISPATCH_JOB_ITEM' ? workLanguages.map(({ key, label }) => ({ key, label, value: (row: WorkItem) => row.metadataJson?.[key] || '' })) : []), { key: 'design', label: 'Thiết kế', value: row => row.metadataJson?.design || '' }, { key: 'vehicleHint', label: 'Loại xe gợi ý', value: row => row.metadataJson?.vehicleHint || '' }, { key: 'description', label: 'Ghi chú' }, { key: 'status', label: 'Trạng thái' }]} title={`${rows.length} danh mục`} actions={canCreate && <Button icon={<Plus className="h-4 w-4" />} onClick={() => open({ id: '', type: tab as WorkItem['type'], code: '', name: '', status: 'HOAT_DONG', parentCode: group, metadataJson: { usage: 'WORK' } })}>Thêm danh mục</Button>} />}
    <Modal isOpen={!!form} onClose={() => { if (!saving) setForm(null); }} title={restOnly ? view ? 'Chi tiết giờ không làm việc' : 'Chỉnh sửa giờ không làm việc' : view ? 'Chi tiết danh mục' : form?.id ? 'Chỉnh sửa danh mục' : 'Thêm danh mục'} size="xl" hideFooter>
      {form && <form onSubmit={save} className="space-y-4">
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        <fieldset disabled={view || !(form?.id ? canEdit : canCreate) || saving} className="grid gap-4 sm:grid-cols-2">
          {restOnly && <p className="text-sm font-semibold sm:col-span-2">{form.code} · {form.name}</p>}
          {!restOnly && <><label className="text-sm font-semibold">Mã *<input className={input} required value={form.code} readOnly={!!form.id} onChange={e => setForm({ ...form, code: e.target.value })} /></label>
          <label className="text-sm font-semibold">Tên *<input className={input} required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          {form.type === 'DISPATCH_JOB_ITEM' && workLanguages.map(({ key, label, lang, source }) =>
            <label key={key} className="text-sm font-semibold">{label}
              {form.metadataJson?.[source] === 'GOOGLE_TRANSLATE' && <span className="ml-2 text-xs font-medium text-amber-700">Google Dịch · Nháp</span>}
              <input aria-label={label} lang={lang} className={input + ' fleet-catalog-work-name'} maxLength={191} value={form.metadataJson?.[key] || ''} onChange={e => setMeta(key, e.target.value)} />
            </label>
          )}
          {form.type === 'DISPATCH_JOB_ITEM' && <><label className="text-sm font-semibold">Nhóm hạng mục *<SearchableSelect ariaLabel="Nhóm của công việc" value={form.parentCode || ''} onChange={v => setForm({ ...form, parentCode: v })} emptyValue="" options={catalog.groups.filter(g => g.status === 'HOAT_DONG').map(g => ({ value: g.code, label: g.name }))} /></label><label className="text-sm font-semibold">ĐVT<SearchableSelect ariaLabel="ĐVT" className="mt-1 w-full" heightClass="h-10" value={canonicalWorkUnit(form.metadataJson?.targetUnit)} emptyValue="" allowCustomInput options={unitRows.map(row => row.unit)} onChange={value => setMeta('targetUnit', value)} /></label><label className="text-sm font-semibold">Thiết kế<input className={input} value={form.metadataJson?.design || ''} onChange={e => setMeta('design', e.target.value)} /></label><label className="text-sm font-semibold sm:col-span-2">Loại xe gợi ý<input className={input} value={form.metadataJson?.vehicleHint || ''} onChange={e => setMeta('vehicleHint', e.target.value)} /></label></>}
          </>}
          {form.type === 'DISPATCH_JOB_ITEM' && <fieldset className="grid gap-3 rounded-xl border bg-slate-50 p-3 sm:col-span-2 sm:grid-cols-2"><legend className="px-1 text-sm font-semibold">Giờ không hoạt động mặc định</legend>{(['start', 'end'] as const).map(key => <label key={key} className="text-sm">{key === 'start' ? 'Nghỉ từ giờ' : 'Nghỉ đến giờ'}<input aria-label={key === 'start' ? 'Giờ nghỉ bắt đầu' : 'Giờ nghỉ kết thúc'} type="time" required className={input} value={(form.metadataJson?.dailyRestPeriod || workRestPeriod(null))[key]} onChange={event => setForm({ ...form, metadataJson: { ...form.metadataJson, dailyRestPeriod: { ...(form.metadataJson?.dailyRestPeriod || workRestPeriod(null)), [key]: event.target.value } } })} /></label>)}<p className="text-xs text-slate-600 sm:col-span-2">Mặc định 11:00–13:00 (2 giờ). Chỉ phần giao với lịch làm việc được điền vào Số giờ không hoạt động. Số giờ thực tế = tổng lịch giao − số giờ không hoạt động.</p></fieldset>}
          {!restOnly && <><label className="text-sm font-semibold">Trạng thái<SelectText className={input} value={form.status} onChange={value => setForm({ ...form, status: value })}><option value="HOAT_DONG">Còn hoạt động</option><option value="TAM_DUNG">Ngưng hoạt động</option></SelectText></label>
          <label className="text-sm font-semibold sm:col-span-2">Ghi chú<textarea className={input} value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} /></label>
          </>}
        </fieldset>
        <div className="flex justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" onClick={() => setForm(null)} disabled={saving}>Đóng</Button>{!view && (form.id ? canEdit : canCreate) && <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : restOnly ? 'Lưu giờ nghỉ' : 'Lưu danh mục'}</Button>}</div>
      </form>}
    </Modal>
    <Modal isOpen={!!unitForm} onClose={() => { if (!saving) setUnitForm(null); }} title={unitForm?.mode === 'create' ? 'Tạo đơn vị tính' : unitForm?.mode === 'delete' ? 'Xóa đơn vị tính' : unitForm?.mode === 'edit' ? 'Sửa đơn vị tính' : 'Chi tiết đơn vị tính'} size="lg" hideFooter>
      {unitForm && <form onSubmit={saveUnit} className="space-y-4">
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        {unitForm.mode !== 'create' && <p>Đơn vị tính <b>{unitForm.row.unit}</b> đang dùng cho <b>{unitForm.row.count}</b> công việc.</p>}
        {['create', 'edit'].includes(unitForm.mode) && <label className="block text-sm font-semibold">{unitForm.mode === 'create' ? 'Tên đơn vị tính' : 'Tên đơn vị tính mới'}<input aria-label={unitForm.mode === 'create' ? 'Tên đơn vị tính' : 'Tên đơn vị tính mới'} required maxLength={100} className={input} value={unitForm.target} disabled={saving} onChange={e => setUnitForm({ ...unitForm, target: e.target.value })} /></label>}
        {unitForm.mode === 'edit' && <p className="text-sm text-slate-600">Tất cả công việc trên sẽ dùng tên mới. Nếu tên đã tồn tại, hai nhóm được gộp lại. Nhật ký đã ghi giữ nguyên.</p>}
        {unitForm.mode === 'delete' && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Xác nhận bỏ đơn vị tính “{unitForm.row.unit}” khỏi {unitForm.row.count} công việc. Ô ĐVT của các công việc này sẽ để trống. Công việc và nhật ký đã ghi vẫn được giữ.</p>}
        {unitForm.mode !== 'create' && <ul className="max-h-56 space-y-2 overflow-auto rounded-xl border p-3 text-sm">{unitForm.row.jobs.map(job => <li key={job.id}>{job.code} · {job.name}</li>)}</ul>}
        <div className="flex flex-wrap justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" disabled={saving} onClick={() => setUnitForm(null)}>Đóng</Button>
          {unitForm.mode !== 'view' && <Button type="submit" disabled={saving || (unitForm.mode === 'delete' ? !canDelete : unitForm.mode === 'create' ? !canCreate : !canEdit)}>{saving ? 'Đang lưu…' : unitForm.mode === 'delete' ? 'Xác nhận xóa đơn vị tính' : 'Lưu đơn vị tính'}</Button>}
        </div>
      </form>}
    </Modal>
  </section>;
};
