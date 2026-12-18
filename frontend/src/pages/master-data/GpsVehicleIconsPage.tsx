import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { isCatalogAdmin } from '../../config/fleetCatalogs';
import { DriveFileSource } from '../../components/common/DriveFileSource';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { gpsApi, GpsVehicleIcon } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
import { VehicleIcon, isBuiltinVehicleIcon } from '../../utils/vehicleIcons';
import { gpsTime } from '../../utils/gpsPresentation';
import { DataTable } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { writeExcelRows } from '../../utils/excelFile';

export const GpsVehicleIconsPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const Heading = embedded ? 'h2' : 'h1';
  const admin = useAppStore(state => isCatalogAdmin(state.currentUser));
  const access = usePermissions(state => state.access);
  const allowed = !!access?.groupId && access.isActive;
  const canEdit = admin || allowed && canUseScreen('gpsIconAdministration', 'edit');
  const canCreate = admin || allowed && canUseScreen('gpsIconAdministration', 'create');
  const canDelete = admin || allowed && canUseScreen('gpsIconAdministration', 'delete');
  const [icons, setIcons] = useState<GpsVehicleIcon[]>([]), [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [reading, setReading] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<{ icon: GpsVehicleIcon | null; edit: boolean } | null>(null);
  const [name, setName] = useState(''), [enabled, setEnabled] = useState(true), [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const load = useCallback(async () => { setLoading(true); try { setIcons(await gpsApi.vehicleIcons()); setError(''); } catch { setError('Không tải được danh mục biểu tượng. Dùng Làm mới trên header để thử lại.'); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); const refresh = () => { void load(); }; window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [load]);
  const open = (icon: GpsVehicleIcon | null, edit: boolean) => { setSelected({ icon, edit }); setName(icon?.name || ''); setEnabled(icon?.enabled ?? true); setImageDataUrl(icon?.imageDataUrl || null); setError(''); setNotice(''); };
  const save = async (icon: GpsVehicleIcon | null, value: { name: string; enabled: boolean; imageDataUrl?: string | null }) => {
    setSaving(true); setError('');
    try { setIcons(icon ? await gpsApi.saveVehicleIcon(icon.code, value) : await gpsApi.createVehicleIcon({ ...value, imageDataUrl: value.imageDataUrl || null })); setSelected(null); setNotice(icon ? 'Đã lưu danh mục. Các xe dùng biểu tượng này sẽ nhận hình mới.' : 'Đã thêm biểu tượng mới. Có thể chọn cho xe trên bản đồ.'); window.dispatchEvent(new Event('gps-vehicle-icons-updated')); }
    catch (err: any) { setError(err?.response?.data?.message || 'Không lưu được biểu tượng.'); }
    finally { setSaving(false); }
  };
  const remove = async (icon: GpsVehicleIcon) => {
    if (!window.confirm(`Xóa biểu tượng ${icon.name} khỏi danh mục? Biểu tượng đang được xe sử dụng sẽ không được xóa.`)) return;
    setSaving(true); setError(''); setNotice('');
    try { setIcons(await gpsApi.deleteVehicleIcon(icon.code)); setNotice('Đã xóa biểu tượng khỏi danh mục.'); window.dispatchEvent(new Event('gps-vehicle-icons-updated')); }
    catch (err: any) { setError(err?.response?.data?.message || 'Không xóa được biểu tượng.'); }
    finally { setSaving(false); }
  };
  const upload = (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/webp'].includes(file.type) || file.size > 65536) { setError('Chọn ảnh PNG hoặc WebP không vượt 64 KB.'); return; }
    setReading(true); setError('');
    const reader = new FileReader();
    reader.onload = () => { setImageDataUrl(String(reader.result)); setReading(false); };
    reader.onerror = () => { setError('Không đọc được ảnh.'); setReading(false); };
    reader.readAsDataURL(file);
  };
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><Heading className="text-lg font-extrabold text-slate-900">Danh mục biểu tượng xe GPS</Heading><p className="mt-1 text-sm text-slate-500">Tên và hình dùng chung trên bản đồ. Chọn biểu tượng cho từng xe ngay khi giám sát.</p></div><div className="flex flex-wrap items-center gap-3">{canCreate && <Button disabled={saving} onClick={() => open(null,true)}>Thêm biểu tượng</Button>}{!embedded && <Link className="text-sm font-semibold text-primary" to="/gps/realtime">Mở bản đồ xe →</Link>}</div></div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <DataTable<GpsVehicleIcon> title="Biểu tượng xe GPS" data={icons} isLoading={loading} useGlobalFilters={false} primaryColumns={['image', 'name']} searchKeys={['code','name']} onRowClick={icon => open(icon,false)} onExport={rows => writeExcelRows(rows.map(icon => ({ 'Mã': icon.code, 'Tên biểu tượng': icon.name, 'Hình': icon.imageDataUrl ? 'Ảnh tùy chỉnh' : 'Hình gốc', 'Trạng thái': icon.enabled ? 'Còn hoạt động' : 'Ngưng hoạt động', 'Người tạo': icon.createdUser || '', 'Ngày tạo': icon.createdAt || '', 'Người sửa': icon.updatedUser || '', 'Ngày sửa': icon.updatedAt || '' })), 'bieu-tuong-xe-gps.xlsx')} columns={[
      { key: 'code', title: 'Mã biểu tượng', sortable: true },
      { key: 'image', title: 'Hình ảnh', render: icon => <span className="inline-flex h-12 w-14 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50/60"><VehicleIcon type={icon.code} imageDataUrl={icon.imageDataUrl} size={32} color="#23644c" /></span> },
      { key: 'name', title: 'Tên biểu tượng', sortable: true },
      { key: 'source', title: 'Nguồn hình', render: icon => icon.imageDataUrl ? 'Ảnh tùy chỉnh' : 'Hình gốc' },
      { key: 'status', title: 'Trạng thái', render: icon => <Badge variant={icon.enabled ? 'green' : 'gray'}>{icon.enabled ? 'Còn hoạt động' : 'Ngưng hoạt động'}</Badge> },
      { key: 'user', title: 'User', render: icon => <AuditUserPopover createdDate={icon.createdAt ? gpsTime(icon.createdAt) : '—'} createdUser={icon.createdUser || '—'} updatedDate={icon.updatedAt ? gpsTime(icon.updatedAt) : '—'} updatedUser={icon.updatedUser || '—'} title={`Nhật ký ${icon.name}`} /> },
      { key: 'actions', title: 'Tác vụ', render: icon => <TableRowActions onView={() => open(icon,false)} onEdit={canEdit ? () => open(icon,true) : undefined} onDelete={canDelete ? () => void remove(icon) : undefined} disabledEdit={saving} disabledDelete={saving} deleteTitle="Xóa biểu tượng" requireAdminToDelete={false} /> },
    ]} />
    {selected && <Modal isOpen size="lg" title={selected.icon ? `${selected.edit ? 'Sửa' : 'Xem'} biểu tượng · ${selected.icon.code}` : 'Thêm biểu tượng GPS'} onClose={() => { if (!saving && !reading) setSelected(null); }} footer={selected.edit ? <><Button variant="outline" disabled={saving || reading} onClick={() => setSelected(null)}>Hủy</Button><Button disabled={saving || reading || !name.trim() || (!selected.icon && !imageDataUrl)} onClick={() => void save(selected.icon,{name:name.trim(),enabled,imageDataUrl})}>{saving ? 'Đang lưu…' : 'Lưu biểu tượng'}</Button></> : undefined}>
      <div className="space-y-4"><div className="flex items-center gap-4"><VehicleIcon type={selected.icon?.code || 'tracker'} imageDataUrl={imageDataUrl} size={56} color="#16a34a" /><VehicleIcon type={selected.icon?.code || 'tracker'} imageDataUrl={imageDataUrl} size={56} color="#dc2626" /><span className="text-xs text-slate-500">Hình tự đổi màu theo trạng thái GPS; nên dùng ảnh nền trong suốt.</span></div>
        {selected.edit ? <fieldset disabled={saving || reading} className="space-y-3"><label className="block text-xs font-semibold">Tên biểu tượng<input aria-label="Tên biểu tượng" maxLength={191} value={name} onChange={event=>setName(event.target.value)} className="mt-1 block w-full rounded-lg border p-2 text-sm" /></label><DriveFileSource label="Liên kết ảnh biểu tượng PNG / WebP" disabled={saving || reading} onRead={files => upload(files[0])} />{selected.icon && isBuiltinVehicleIcon(selected.icon.code) && <Button size="sm" variant="outline" disabled={!imageDataUrl} onClick={()=>setImageDataUrl(null)}>Khôi phục hình gốc</Button>}<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={enabled} onChange={event=>setEnabled(event.target.checked)} />Còn hoạt động</label></fieldset> : <dl className="space-y-2 text-sm"><div>Tên: <b>{name}</b></div><div>Trạng thái: {enabled ? 'Còn hoạt động' : 'Ngưng hoạt động'}</div><div>Hình: {imageDataUrl ? 'Ảnh tùy chỉnh' : 'Hình gốc'}</div></dl>}
        {selected && error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      </div>
    </Modal>}
  </div>;
};
