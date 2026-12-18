import { vehicleReferenceTypes } from '../../../../backend/src/permissions/permission-catalog';
import { useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { SelectText } from '../../components/common/SelectText';
import { catalogDisplayCode, SHORT_CATALOG_TYPES } from '../../../../backend/src/common/utils/catalog-code';
import { fleetOwnershipStatus } from '../../utils/ownershipCatalog';
import { ContractorRentalHistory } from '../../components/fleet/ContractorRentalHistory';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Plus } from 'lucide-react';
import { apiClient } from '../../api/client';
import { CatalogItem } from '../../data/catalogData';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { FLEET_GROUP_ORDER, isCatalogAdmin, canEditCatalog } from '../../config/fleetCatalogs';
import { FLEET_ATTRIBUTE_CATALOGS } from '../../config/fleetAttributeCatalogs';
import { ownershipCatalogRows } from '../../utils/ownershipCatalog';

const metadata: Record<string, { title: string; description: string }> = {
  ...Object.fromEntries(FLEET_ATTRIBUTE_CATALOGS.map((field) => [field.type, { title: field.title, description: `Thông tin ${field.title.toLocaleLowerCase()} dùng trong hồ sơ Xe/MMTB.` }])),
  ASSET_OWNERSHIP: { title: 'Sở hữu & tình trạng', description: 'Chỉ gồm THUÊ, KLH và Loại biên. Tình trạng xe được tính riêng theo năm nhập trong hồ sơ.' },
  VEHICLE_GROUP: { title: 'Nhóm xe', description: 'Phân nhóm phương tiện, máy móc và thiết bị dùng chung.' },
  MMTB_CODE: { title: 'Mã máy móc thiết bị', description: 'Mã chung theo loại MMTB, ví dụ CHT-MĐA (máy đào), CHT-MUI (máy ủi). Ưu tiên định mức riêng của xe, sau đó định mức Excel theo đúng mã xe, cuối cùng là định mức chung tại đây.' },
  ASSET_STATUS: { title: 'Trạng thái Xe/MMTB', description: 'Tên và mô tả các trạng thái Xe/MMTB đang được hệ thống hỗ trợ.' },
  VEHICLE_CATEGORY: { title: 'Loại nông cụ lắp kèm', description: 'Danh mục phân loại nông cụ, rơ-moóc và thiết bị lắp kèm.' },
  VEHICLE_ORIGIN: { title: 'Xuất xứ', description: 'Quốc gia xuất xứ của Xe/MMTB.' },
  PURCHASE_CONDITION: { title: 'Tình trạng mua', description: 'Tình trạng mua và tiếp nhận Xe/MMTB.' },
  RENTAL_CONTRACTOR: { title: 'Nhà thầu / Đơn vị cho thuê', description: 'Các nhà thầu cho thuê Xe/MMTB. Quản lý riêng với Nhà cung cấp mua sắm.' },
  SUPPLIER: { title: 'Nhà cung cấp mua sắm', description: 'Các nhà cung cấp Xe/MMTB.' },
  COMPANY_OWNER: { title: 'Pháp nhân sở hữu', description: 'Pháp nhân sở hữu và quản lý tài sản.' },
  INSPECTION_TYPE: { title: 'Loại đăng kiểm/kiểm định', description: 'Danh mục loại đăng kiểm, kiểm định áp dụng cho Xe/MMTB.' },
};
const inputClass = 'mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm';
const fuelUnits = { L_PER_HOUR: 'Lít/giờ (L/h)', L_PER_KM: 'Lít/100km', L_PER_HA: 'Lít/ha' };

export const FleetReferenceCatalogPage: React.FC<{ type: keyof typeof metadata; hideTitle?: boolean; editor?: { item: CatalogItem; readOnly: boolean }; onEditorClose?: () => void; onEditorSaved?: () => Promise<void>; onCountChange?: (count: number | null) => void }> = ({ type, hideTitle = false, editor, onEditorClose, onEditorSaved, onCountChange }) => {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [groups, setGroups] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<CatalogItem | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const user = useAppStore((state) => state.currentUser);
  const menu = type === 'ASSET_STATUS' ? 'menuCatalogStatus' : type === 'INSPECTION_TYPE' ? 'menuCatalogInspection'
    : vehicleReferenceTypes.includes(type) ? 'menuCatalogVehicles' : '';
  const specific = (action: string) => !!menu && user?.role === 'FARM_MANAGER' && !!user.permissionGroupId && canUseScreen(menu, action);
  const canDelete = isCatalogAdmin(user) || specific('delete');
  usePermissions();
  const canEdit = specific('edit') || canEditCatalog(user, ['VEHICLE_GROUP', 'VEHICLE_CATEGORY'].includes(type)) && canUseScreen('catalogs', 'edit');
  const canCreate = specific('create') || canEditCatalog(user, ['VEHICLE_GROUP', 'VEHICLE_CATEGORY'].includes(type)) && canUseScreen('catalogs', 'create');
  const existingForm = !!editor || items.some(item => item.id === form?.id);
  const autoCode = type === 'RENTAL_CONTRACTOR' && !existingForm;
  const displayName = (item: CatalogItem) => type === 'ASSET_OWNERSHIP'
    ? item.metadataJson?.displayName ?? fleetOwnershipStatus({ ownership: item.name }) : item.name;
  const canSave = existingForm ? canEdit : canCreate;

  const load = useCallback(async () => {
    setLoading(true); setError('');
    onCountChange?.(null);
    try {
      const responses = await Promise.all((type === 'ASSET_OWNERSHIP' ? ['ASSET_OWNERSHIP', 'CONTRACT_STATUS'] : [type]).map(catalogType => apiClient.get('/catalogs', { params: { type: catalogType } })));
      const lists = responses.map(response => response.data?.data || response.data);
      if (lists.some(data => !Array.isArray(data))) throw new Error('Invalid response');
      const data = type === 'ASSET_OWNERSHIP' ? ownershipCatalogRows(lists.flat()) : lists[0];
      if (!Array.isArray(data)) throw new Error('Invalid response');
      if (type === 'ASSET_STATUS') useFleetStatusCatalog.getState().setItems(data);
      setItems(type === 'VEHICLE_GROUP' ? [...data].sort((a, b) => (FLEET_GROUP_ORDER.indexOf(a.code) < 0 ? 99 : FLEET_GROUP_ORDER.indexOf(a.code)) - (FLEET_GROUP_ORDER.indexOf(b.code) < 0 ? 99 : FLEET_GROUP_ORDER.indexOf(b.code))) : data);
      onCountChange?.(data.length);
    } catch { setError('Không tải được danh mục. Vui lòng thử lại.'); }
    finally { setLoading(false); }
  }, [type, onCountChange]);

  useEffect(() => { if (['INSPECTION_TYPE', 'VEHICLE_CATEGORY'].includes(type)) void apiClient.get('/catalogs', { params: { type: 'VEHICLE_GROUP' } }).then((response) => setGroups(response.data?.data || response.data)).catch(() => setError('Không tải được nhóm xe áp dụng.')); }, [type]);

  useEffect(() => { setItems([]); setForm(null); void load(); }, [load]);
  useEffect(() => { if (editor) { setForm({ ...editor.item }); setReadOnly(editor.readOnly); } }, [editor]);
  useEffect(() => { const refresh = () => void load(); window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [load]);

  const open = (item: CatalogItem, view = false) => { setError(''); setReadOnly(view); setForm({ ...item }); };

  const downloadReferenceDocument = (key: string, label: string) => {
    void apiClient
      .get(`/catalogs/reference-documents/${key}`, { responseType: 'blob' })
      .then((response) => {
        const url = URL.createObjectURL(response.data);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${label}.pdf`;
        link.click();
        URL.revokeObjectURL(url);
      })
      .catch(() => setError('Không tải được tài liệu tham khảo.'));
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || readOnly || saving || !canSave) return;
    const visibleCode = (form.metadataJson?.displayCode ?? catalogDisplayCode(form)).trim();
    if ((!autoCode && !visibleCode) || !displayName(form).trim()) {
      setError('Vui lòng nhập mã và tên danh mục.');
      return;
    }
    setSaving(true); setError('');
    try {
      const payload = { ...form, code: form.code.trim(), name: form.name.trim(), updatedUser: user?.username, updatedDate: new Date().toISOString().slice(0, 10) };
      if (existingForm) await apiClient.put(`/catalogs/${form.id}`, payload);
      else await apiClient.post('/catalogs', payload);
      setForm(null); await load(); if (editor) { await onEditorSaved?.(); onEditorClose?.(); }
    } catch (err: any) { setError(err.response?.data?.message || 'Không lưu được danh mục. Kiểm tra mã trùng và quyền truy cập.'); }
    finally { setSaving(false); }
  };

  const deactivate = async () => {
    if (!form || readOnly || !canEdit || saving) return;
    setSaving(true); setError('');
    try { await apiClient.post(`/catalogs/${form.id}/deactivate`); setForm(null); await load(); if (editor) { await onEditorSaved?.(); onEditorClose?.(); } }
    catch (err: any) { setError(err.response?.data?.message || 'Không ngưng hoạt động được danh mục.'); }
    finally { setSaving(false); }
  };

  const handleDelete = async (item: CatalogItem) => {
    if (!canDelete) {
      setError('Chỉ có quản trị viên (Admin) mới có quyền xóa triệt để danh mục.');
      return;
    }
    if (!window.confirm(`Xác nhận XÓA TRIỆT ĐỂ danh mục "${item.name}" (${item.code})?\nDữ liệu sẽ bị xóa hoàn toàn khỏi hệ thống.`)) {
      return;
    }
    setError('');
    try {
      await apiClient.delete(`/catalogs/${item.id}`);
      await load();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Không thể xóa danh mục.';
      setError(typeof msg === 'string' ? msg : 'Không thể xóa danh mục.');
    }
  };

  const columns: Column<CatalogItem>[] = [
    { key: 'code', title: 'Mã', sortable: true, render: (row) => <span className="font-mono text-xs font-semibold text-emerald-800">{catalogDisplayCode(row)}</span> },
    { key: 'name', title: 'Tên', sortable: true, render: displayName },
    ...(type === 'MMTB_CODE' ? [{ key: 'defaultFuelQuotaRate', title: 'Định mức chung', render: (row: CatalogItem) => row.metadataJson?.defaultFuelQuotaRate != null ? `${row.metadataJson.defaultFuelQuotaRate.toLocaleString('vi-VN')} ${fuelUnits[row.metadataJson.defaultFuelQuotaUnit!] || ''}` : 'Chưa thiết lập' }] : []),
    { key: 'description', title: type === 'VEHICLE_GROUP' ? 'Các loại tiêu biểu' : 'Mô tả', render: (row) => <p className="max-w-xl whitespace-normal text-sm text-slate-500">{row.description || '—'}</p> },
    ...(type === 'INSPECTION_TYPE' ? [
      { key: 'assetGroups', title: 'Nhóm áp dụng', render: (row: CatalogItem) => row.metadataJson?.assetGroups?.map((code) => groups.find((group) => group.code === code)?.name || code).join(', ') || 'Chưa thiết lập' },
      { key: 'validityMonths', title: 'Hiệu lực (tháng)', render: (row: CatalogItem) => row.metadataJson?.validityMonths ?? 'Chưa thiết lập' },
      { key: 'reminderDays', title: 'Nhắc trước (ngày)', render: (row: CatalogItem) => row.metadataJson?.reminderDays ?? 'Chưa thiết lập' },
      { key: 'issuingAgency', title: 'Cơ quan thực hiện', render: (row: CatalogItem) => row.metadataJson?.issuingAgency || '—' },
      { key: 'referenceDocument', title: 'Tài liệu căn cứ', render: (row: CatalogItem) => row.metadataJson?.referenceDocument || '—' },
    ] : []),
    ...(type === 'VEHICLE_CATEGORY' ? [{ key: 'assetGroup', title: 'Nhóm tài sản', render: (row: CatalogItem) => groups.find(g => g.code === row.metadataJson?.assetGroup)?.name || row.metadataJson?.assetGroup || 'Chưa phân nhóm' }, { key: 'equipmentCount', title: 'Số thiết bị', render: (row: CatalogItem) => row.equipmentCount || 0 }] : []),
    { key: 'status', title: 'Trạng thái', align: 'center', width: '130px', render: (row) => <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${row.status === 'HOAT_DONG' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{row.status === 'HOAT_DONG' ? 'Còn sử dụng' : 'Ngưng sử dụng'}</span> },
    { key: 'user', title: 'User', align: 'center', width: '70px', render: (row) => <AuditUserPopover createdDate={row.createdDate || row.createdAt || '—'} createdUser={row.createdUser || '—'} updatedDate={row.updatedDate || '—'} updatedUser={row.updatedUser || '—'} /> },
    {
      key: 'actions',
      title: 'Tác vụ',
      align: 'center',
      width: '110px',
      render: (row) => (
        <TableRowActions
          onView={() => open(row, true)}
          onEdit={() => open(row)}
          onDelete={canDelete ? () => void handleDelete(row) : undefined}
          disabledEdit={!canEdit}
          disabledDelete={!canDelete}
          deleteTitle="Xóa triệt để danh mục"
          requireAdminToDelete={false}
        />
      ),
    },
  ];

  return <div className="space-y-5">
    {!editor && <>
    {['ASSET_STATUS', 'INSPECTION_TYPE'].includes(type)
      ? !hideTitle && <h1 className="sr-only">{metadata[type].title}</h1>
      : <div className="flex flex-wrap items-start justify-between gap-3"><div>{!hideTitle && <h1 className="sr-only">{metadata[type].title}</h1>}<p className="mt-2 text-sm text-slate-500">{metadata[type].description}</p></div></div>}
    {type === 'VEHICLE_GROUP' && (
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {items
          .filter((item) => item.status === 'HOAT_DONG')
          .map((item) => (
            <Link
              key={item.id}
              to={`/danh-muc/loai-xe?group=${encodeURIComponent(item.code)}`}
              className="flex flex-col justify-between rounded-2xl border border-emerald-100 bg-white p-4 transition hover:border-emerald-500 hover:shadow-sm last:col-span-2 sm:last:col-span-1 lg:last:col-span-1"
            >
              <h2 className="font-bold text-emerald-900 text-sm sm:text-base">{item.name}</h2>
              <p className="mt-2 text-xs leading-5 text-slate-500 line-clamp-3">{item.description}</p>
              <span className="mt-3 block text-xs font-semibold text-emerald-700">Xem loại Xe/MMTB →</span>
            </Link>
          ))}
      </div>
    )}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <DataTable primaryColumns={type === 'MMTB_CODE' ? ['code', 'name', 'defaultFuelQuotaRate'] : undefined} catalogFields={[
      { key: 'code', label: 'Mã', text: true, value: (row: CatalogItem) => catalogDisplayCode(row) }, { key: 'name', label: 'Tên', value: displayName }, { key: 'description', label: type === 'VEHICLE_GROUP' ? 'Các loại tiêu biểu' : 'Mô tả', text: true },
      ...(type === 'MMTB_CODE' ? [{ key: 'defaultFuelQuotaRate', label: 'Định mức chung', value: (row: CatalogItem) => row.metadataJson?.defaultFuelQuotaRate }, { key: 'defaultFuelQuotaUnit', label: 'Đơn vị định mức', value: (row: CatalogItem) => row.metadataJson?.defaultFuelQuotaUnit ? fuelUnits[row.metadataJson.defaultFuelQuotaUnit] : '' }] : []),
      ...(type === 'INSPECTION_TYPE' ? [
        { key: 'assetGroups', label: 'Nhóm áp dụng', value: (row: CatalogItem) => row.metadataJson?.assetGroups?.map((code) => groups.find((group) => group.code === code)?.name || code) },
        { key: 'validityMonths', label: 'Hiệu lực (tháng)', value: (row: CatalogItem) => row.metadataJson?.validityMonths },
        { key: 'reminderDays', label: 'Nhắc trước (ngày)', value: (row: CatalogItem) => row.metadataJson?.reminderDays },
        { key: 'issuingAgency', label: 'Cơ quan thực hiện', value: (row: CatalogItem) => row.metadataJson?.issuingAgency },
        { key: 'referenceDocument', label: 'Tài liệu căn cứ', text: true, value: (row: CatalogItem) => row.metadataJson?.referenceDocument },
      ] : []),
      ...(type === 'VEHICLE_CATEGORY' ? [{ key: 'equipmentCount', label: 'Số thiết bị' }] : []),
      { key: 'status', label: 'Trạng thái', value: (row) => row.status === 'HOAT_DONG' ? 'Còn sử dụng' : 'Ngưng sử dụng' },
    ]} columns={columns} data={items.map(item=>({...item,displayCode:catalogDisplayCode(item)}))} title={metadata[type].title} isLoading={loading} useGlobalFilters={false} searchKeys={['displayCode','code', 'name', 'description']} actions={<div className="flex flex-wrap items-center gap-2">{type === 'INSPECTION_TYPE' && [['maintenance', 'Quy định bảo dưỡng'], ['repair', 'Quy trình sửa chữa']].map(([key, label]) => <Button key={key} size="sm" variant="outline" icon={<FileText className="h-3.5 w-3.5 text-emerald-700" />} title={`Tải tài liệu tham khảo: ${label} (PDF)`} onClick={() => downloadReferenceDocument(key, label)}>{label}</Button>)}{canCreate && type !== 'ASSET_OWNERSHIP' && <Button icon={<Plus className="h-4 w-4" />} onClick={() => open({ id: crypto.randomUUID(), type, code: '', name: '', status: 'HOAT_DONG', createdUser: user?.username, createdDate: new Date().toISOString().slice(0, 10) })}>Thêm danh mục</Button>}</div>} />
    </>}
    <Modal hideFooter isOpen={!!form} onClose={() => { if (!saving) { setForm(null); onEditorClose?.(); } }} title={`${readOnly ? 'Chi tiết' : 'Cập nhật'} ${editor ? 'chủng loại Xe/MMTB' : metadata[type].title.toLocaleLowerCase('vi')}`}>
      {form && <form onSubmit={save} className="space-y-4">
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <fieldset disabled={readOnly || !canSave || saving} className="space-y-4">

          <label className="block text-xs font-semibold">Mã *<input required={!autoCode} maxLength={SHORT_CATALOG_TYPES.includes(type) ? 8 : 100}
            disabled={autoCode} placeholder={autoCode ? 'Tự cấp khi lưu (NT-001, NT-002...)' : undefined} className={inputClass}
            value={existingForm ? form.metadataJson?.displayCode ?? catalogDisplayCode(form) : form.code}
            onChange={event => setForm(existingForm
              ? { ...form, metadataJson: { ...form.metadataJson, displayCode: event.target.value } }
              : { ...form, code: event.target.value })} /></label>
          <label className="block text-xs font-semibold">Tên *<input required maxLength={191} className={inputClass} value={displayName(form)}
            onChange={event => setForm(type === 'ASSET_OWNERSHIP'
              ? { ...form, metadataJson: { ...form.metadataJson, displayName: event.target.value } }
              : { ...form, name: event.target.value })} /></label>
          {type === 'MMTB_CODE' && <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold">Định mức nhiên liệu chung<input type="number" min="0" step="any" placeholder="Chưa thiết lập" className={inputClass} value={form.metadataJson?.defaultFuelQuotaRate ?? ''} onChange={event => setForm({ ...form, metadataJson: { ...form.metadataJson, defaultFuelQuotaRate: event.target.value === '' ? null : Number(event.target.value), defaultFuelQuotaUnit: form.metadataJson?.defaultFuelQuotaUnit || 'L_PER_HOUR' } })} /></label>
            <label className="block text-xs font-semibold">Đơn vị định mức<SelectText className={inputClass} value={form.metadataJson?.defaultFuelQuotaUnit || 'L_PER_HOUR'} onChange={value => setForm({ ...form, metadataJson: { ...form.metadataJson, defaultFuelQuotaUnit: value as keyof typeof fuelUnits } })}>{Object.entries(fuelUnits).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</SelectText></label>
            <p className="text-xs text-slate-500 sm:col-span-2">Chỉ nhập mức chung đã duyệt. Áp dụng khi xe thiếu định mức riêng và định mức trong Excel.</p>
          </div>}
          <label className="block text-xs font-semibold">Mô tả<textarea className={inputClass} value={form.description || ''} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
          {type === 'VEHICLE_CATEGORY' && <label className="block text-xs font-semibold">Nhóm tài sản<SelectText aria-label="Nhóm tài sản" className={inputClass} value={form.metadataJson?.assetGroup || ''} onChange={value => setForm({ ...form, metadataJson: { ...form.metadataJson, assetGroup: value } })}><option value="">Chưa phân nhóm</option>{groups.filter(g => g.status === 'HOAT_DONG' || g.code === form.metadataJson?.assetGroup).map(g => <option key={g.code} value={g.code}>{g.name}</option>)}</SelectText></label>}
          {type === 'INSPECTION_TYPE' && <div className="space-y-4">
            <fieldset className="rounded-xl border border-slate-200 p-3"><legend className="px-1 text-xs font-semibold">Nhóm Xe/MMTB áp dụng</legend><div className="space-y-2">{groups.map((group) => <label key={group.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.metadataJson?.assetGroups?.includes(group.code) || false} onChange={(event) => setForm({ ...form, metadataJson: { ...form.metadataJson, assetGroups: event.target.checked ? [...(form.metadataJson?.assetGroups || []), group.code] : (form.metadataJson?.assetGroups || []).filter((code) => code !== group.code) } })} />{group.name}</label>)}</div></fieldset>
            <div className="grid grid-cols-2 gap-3">{(['validityMonths', 'reminderDays'] as const).map((key) => <label key={key} className="block text-xs font-semibold">{key === 'validityMonths' ? 'Hiệu lực (tháng)' : 'Nhắc trước (ngày)'}<input type="number" min={key === 'validityMonths' ? 1 : 0} step="1" placeholder="Chưa thiết lập" className={inputClass} value={form.metadataJson?.[key] ?? ''} onChange={(event) => setForm({ ...form, metadataJson: { ...form.metadataJson, [key]: event.target.value ? Number(event.target.value) : null } })} /></label>)}</div>
            {(['issuingAgency', 'referenceDocument'] as const).map((key) => <label key={key} className="block text-xs font-semibold">{key === 'issuingAgency' ? 'Cơ quan thực hiện' : 'Tài liệu căn cứ'}<input className={inputClass} value={form.metadataJson?.[key] || ''} onChange={(event) => setForm({ ...form, metadataJson: { ...form.metadataJson, [key]: event.target.value } })} /></label>)}
          </div>}
          {type === 'RENTAL_CONTRACTOR' && <ContractorRentalHistory name={form.name} />}
          {<label className="block text-xs font-semibold">Trạng thái<SelectText className={inputClass} value={form.status} onChange={value => setForm({ ...form, status: value as CatalogItem['status'] })}><option value="HOAT_DONG">Còn sử dụng</option><option value="TAM_DUNG">Ngưng sử dụng</option></SelectText></label>}
        </fieldset>
        <div className="flex justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" disabled={saving} onClick={() => { setForm(null); onEditorClose?.(); }}>Đóng</Button>{!readOnly && canSave && <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu danh mục'}</Button>}{!readOnly && canEdit && form.status === 'HOAT_DONG' && items.some((item) => item.id === form.id) && <Button type="button" variant="outline" disabled={saving} onClick={() => void deactivate()}>Ngưng hoạt động</Button>}</div>
      </form>}
    </Modal>
  </div>;
};
