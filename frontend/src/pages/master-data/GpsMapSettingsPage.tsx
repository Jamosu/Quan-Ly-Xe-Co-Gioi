import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { isCatalogAdmin } from '../../config/fleetCatalogs';
import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, Layers } from 'lucide-react';
import { gpsApi, GpsMapLayer, GpsMapLayerId, GpsMapSettings } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { DataTable } from '../../components/data-display/DataTable';
import { gpsTime } from '../../utils/gpsPresentation';
import { writeExcelRows } from '../../utils/excelFile';

export const GpsMapSettingsPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const Heading = embedded ? 'h2' : 'h1';
  const admin = useAppStore(state => isCatalogAdmin(state.currentUser));
  const access = usePermissions(state => state.access);
  const allowed = !!access?.groupId && access.isActive;
  const canEdit = admin || allowed && canUseScreen('gpsMapAdministration', 'edit');
  const [settings, setSettings] = useState<GpsMapSettings | null>(null), [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [layers, setLayers] = useState<GpsMapLayer[]>([]), [defaultLayer, setDefaultLayer] = useState<GpsMapLayerId>('ARCGIS_SATELLITE');
  const [keyDraft, setKeyDraft] = useState(''), [clearKey, setClearKey] = useState(false), [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<{ layer: GpsMapLayer; edit: boolean } | null>(null), [enabled, setEnabled] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try { const response = await gpsApi.mapSettings(); setSettings(response); setLayers(response.layers); setDefaultLayer(response.defaultLayer); setKeyDraft(''); setClearKey(false); setDirty(false); setError(''); }
    catch { setError('Không tải được danh mục bản đồ. Dùng Làm mới trên header để thử lại.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const refresh = () => { if (!dirty || window.confirm('Tải lại sẽ bỏ thay đổi cấu hình chưa lưu. Tiếp tục?')) void load(); }; window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [load, dirty]);
  const hasKey = !!keyDraft.trim() || (!clearKey && !!settings?.googleApiKey);
  const save = async () => {
    setError(''); setNotice('');
    if (!layers.find(layer => layer.id === defaultLayer)?.enabled || (defaultLayer.startsWith('GOOGLE_') && !hasKey)) { setError('Chọn lớp mặc định đang bật, có key nếu dùng Google.'); return; }
    setSaving(true);
    try { const response = await gpsApi.saveMapSettings({ layers: layers.map(layer => ({ id: layer.id, enabled: layer.enabled })), defaultLayer, ...(keyDraft.trim() ? { googleApiKey: keyDraft.trim() } : clearKey ? { googleApiKey: null } : {}) }); setSettings(response); setLayers(response.layers); setDefaultLayer(response.defaultLayer); setKeyDraft(''); setClearKey(false); setDirty(false); setNotice('Đã lưu cấu hình dùng chung cho các bản đồ GPS. Nếu thay key Google đã dùng, tải lại trang để nhận key mới.'); window.dispatchEvent(new Event('gps-map-settings-updated')); }
    catch (err: any) { setError(err?.response?.data?.message || 'Không lưu được cấu hình bản đồ.'); }
    finally { setSaving(false); }
  };
  const open = (layer: GpsMapLayer, edit: boolean) => { setEnabled(layer.enabled); setSelected({ layer, edit }); };
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><Heading className="text-lg font-extrabold text-slate-900">Cấu hình bản đồ GPS</Heading><p className="mt-1 text-sm text-slate-500">Chọn lớp nền mặc định và quản lý kết nối bản đồ dùng chung.</p></div>{!embedded && <Link to="/gps/realtime" className="text-sm font-semibold text-primary">Mở bản đồ xe →</Link>}</div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="grid gap-4 text-sm lg:grid-cols-2">
        <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4"><div className="mb-3 flex items-center gap-2 font-bold text-emerald-900"><Layers className="h-4 w-4" />Hiển thị mặc định</div><label className="block text-xs font-semibold text-slate-600">Lớp bản đồ mặc định<SelectText aria-label="Lớp bản đồ mặc định" value={defaultLayer} disabled={!canEdit || loading || saving} onChange={value => { setDefaultLayer(value as GpsMapLayerId); setDirty(true); }} className="mt-2 h-11 w-full rounded-xl border border-emerald-200 bg-white px-3 text-sm">{layers.filter(layer => layer.enabled && (layer.provider !== 'GOOGLE' || hasKey)).map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}</SelectText></label><p className="mt-3 text-xs leading-relaxed text-slate-500">Lớp mặc định khi mở bản đồ.</p></div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="mb-3 flex items-center gap-2 font-bold text-slate-800"><KeyRound className="h-4 w-4" />Kết nối Google Maps</div><Badge variant={settings?.googleApiKey ? 'green' : 'amber'}>{settings?.googleApiKey ? 'Đã cấu hình' : 'Chưa cấu hình'}</Badge><p className="mt-3 text-xs leading-relaxed text-slate-600">{settings?.googleApiKey ? 'Đã có browser API key' : 'Chưa có Google Maps API key · 5 lớp Google chờ cấu hình'}</p><p className="mt-2 text-xs leading-relaxed text-slate-500">OpenStreetMap và ArcGIS có thể sử dụng mà không cần khóa Google.</p></div>
      </div>
      {canEdit && <div className="space-y-2 border-t pt-3 text-xs"><label className="block font-semibold text-slate-600">Google Maps API key mới<input aria-label="Google Maps API key mới" type="password" autoComplete="off" maxLength={200} value={keyDraft} disabled={loading || saving} onChange={event => { setKeyDraft(event.target.value); setDirty(true); }} placeholder="Để trống để giữ key đang lưu" className="mt-1 h-10 w-full rounded-lg border px-3" /></label>{settings?.googleApiKey && <label className="flex items-center gap-2"><input type="checkbox" checked={clearKey} disabled={loading || saving} onChange={event => { setClearKey(event.target.checked); setDirty(true); }} />Gỡ key Google đang lưu</label>}<p className="text-slate-500">Dùng khóa trình duyệt có bật Maps JavaScript API và thanh toán. Giới hạn HTTP referrer theo tên miền. Giữ bí mật ứng dụng và mật khẩu Tracksolid ngoài trường này.</p></div>}
      <div className="flex flex-wrap items-center gap-3">{canEdit && <Button disabled={loading || saving || !dirty} onClick={save}>{saving ? 'Đang lưu…' : 'Lưu cấu hình bản đồ'}</Button>}<span className="text-xs text-slate-500">{dirty ? 'Có thay đổi chưa lưu.' : 'Cấu hình dùng chung cho các bản đồ GPS.'}</span></div>
    </section>
    <DataTable<GpsMapLayer> title="Danh mục các lớp bản đồ" data={layers} useGlobalFilters={false} isLoading={loading} primaryColumns={['name', 'provider', 'ready']} catalogFields={[{ key: 'name', label: 'Lớp bản đồ' }, { key: 'provider', label: 'Nhà cung cấp' }, { key: 'enabled', label: 'Bật / tắt', value: layer => layer.enabled ? 'Đang bật' : 'Đã tắt' }]} onRowClick={layer => open(layer, false)} onExport={rows => writeExcelRows(rows.map(layer => ({ 'Mã lớp': layer.id, 'Tên lớp': layer.name, 'Nhà cung cấp': layer.provider, 'Trạng thái': layer.enabled ? 'Bật' : 'Tắt', 'Sẵn sàng': layer.provider !== 'GOOGLE' || hasKey ? 'Có' : 'Chờ Google key', 'Mặc định': layer.id === defaultLayer ? 'Có' : 'Không' })), 'danh-muc-ban-do-gps.xlsx')} columns={[
      { key: 'id', title: 'Mã lớp' }, { key: 'name', title: 'Lớp bản đồ', sortable: true, render: layer => <span><b>{layer.name}</b>{layer.id === defaultLayer && <span className="mt-1 block text-[10px] font-semibold text-primary">Mặc định</span>}</span> },
      { key: 'provider', title: 'Nhà cung cấp', sortable: true },
      { key: 'ready', title: 'Kết nối', render: layer => layer.provider !== 'GOOGLE' || hasKey ? 'Sẵn sàng' : 'Chờ Google API key' },
      { key: 'status', title: 'Trạng thái', render: layer => <Badge variant={!layer.enabled ? 'gray' : layer.provider === 'GOOGLE' && !hasKey ? 'amber' : 'green'}>{layer.enabled ? 'Đang bật' : 'Ngưng sử dụng'}</Badge> },
      { key: 'user', title: 'User', render: layer => <AuditUserPopover createdDate={layer.createdAt ? gpsTime(layer.createdAt) : '—'} createdUser={layer.createdUser || '—'} updatedDate={layer.updatedAt ? gpsTime(layer.updatedAt) : '—'} updatedUser={layer.updatedUser || '—'} title={`Nhật ký cấu hình ${layer.name}`} /> },
      { key: 'actions', title: 'Tác vụ', render: layer => <TableRowActions onView={() => open(layer, false)} onEdit={canEdit ? () => open(layer, true) : undefined} onDelete={canEdit ? () => { setLayers(layers.map(item => item.id === layer.id ? { ...item, enabled: false } : item)); setDirty(true); } : undefined} disabledDelete={!layer.enabled || layer.id === defaultLayer} deleteTitle="Ngưng sử dụng lớp bản đồ (áp dụng khi Lưu cấu hình)" requireAdminToDelete={false} /> },
    ]} />
    {selected && <Modal isOpen title={selected.layer.name} onClose={() => setSelected(null)} footer={selected.edit ? <><Button variant="outline" onClick={() => setSelected(null)}>Hủy</Button><Button onClick={() => { setLayers(layers.map(layer => layer.id === selected.layer.id ? { ...layer, enabled } : layer)); setDirty(true); setSelected(null); }}>Áp dụng vào bản nháp</Button></> : undefined}><div className="space-y-3 text-sm"><p>Mã lớp: <b>{selected.layer.id}</b></p><p>Nhà cung cấp: {selected.layer.provider}</p><p>{selected.layer.provider === 'GOOGLE' ? 'Cần Google Maps browser API key. Bật API, thanh toán và giới hạn tên miền trong Google Cloud.' : 'Lớp nền từ dịch vụ bản đồ trực tuyến, cần kết nối Internet.'}</p>{selected.edit ? <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />Bật lớp bản đồ</label> : <p>{selected.layer.enabled ? 'Đang bật' : 'Đã tắt'}</p>}</div></Modal>}
  </div>;
};
