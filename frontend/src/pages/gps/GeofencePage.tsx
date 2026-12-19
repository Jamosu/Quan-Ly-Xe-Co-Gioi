import { GpsLiveStatus } from './GpsLiveStatus';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { gpsApi, GpsFence, GpsPoint } from '../../api/gpsApi';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { DataTable } from '../../components/data-display/DataTable';
import { FleetGpsMap, GpsMapMarker } from '../../components/maps/FleetGpsMap';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { validPoint } from '../../utils/gpsPresentation';
import { writeExcelRows } from '../../utils/excelFile';
import { fenceKindLabel, fenceShapeLabel, fencePopupHtml } from '../../utils/gpsGeofences';
import { useSearchParams } from 'react-router-dom';

export const GeofencePage: React.FC = () => {
  const [params] = useSearchParams();
  const complexCode = useAppStore(state => state.selectedKLH), regionCode = useAppStore(state => state.selectedRegion);
  const [showVehicleStatus, setShowVehicleStatus] = useState(false);
  const canViewFences = usePermissions(() => canUseScreen('menuGpsFences') && canUseScreen('gps'));
  const role = useAppStore(state => state.currentUser?.role);
  const scoped = role === 'FARM_MANAGER';
  const grouped = usePermissions(state => !!state.access?.groupId && state.access.isActive);
  const can = (action: string) => canViewFences && (role === 'SUPER_ADMIN' || role === 'DISPATCHER' || scoped && grouped && canUseScreen('gps', action));
  const [vehicleId, setVehicleId] = useState('');
  const [vehicles, setVehicles] = useState<Array<{ id: number; code: string; plate: string | null }>>([]);
  const [fences, setFences] = useState<GpsFence[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [search, setSearch] = useState(''), [typeFilter, setTypeFilter] = useState('ALL'), [statusFilter, setStatusFilter] = useState('ALL');
  const [selected, setSelected] = useState(params.get('fenceId') || ''), [drawing, setDrawing] = useState(false), [saving, setSaving] = useState(false), [deleting, setDeleting] = useState<GpsFence | null>(null);
  const [editing, setEditing] = useState<GpsFence | null>(null), [active, setActive] = useState(true);
  const [focusRegion, setFocusRegion] = useState<{ id: string; request: number }>();
  const [name, setName] = useState(''), [type, setType] = useState<'circle' | 'polygon' | 'polyline'>('polygon'), [points, setPoints] = useState<GpsPoint[]>([]), [radius, setRadius] = useState('');
  const [color, setColor] = useState('#7c3aed');
  const [hexInput, setHexInput] = useState('#7c3aed');
  useEffect(() => setHexInput(color), [color]);
  const [lat, setLat] = useState(''), [lng, setLng] = useState('');
  const version = useRef(0), mapSection = useRef<HTMLDivElement>(null), formSection = useRef<HTMLFormElement>(null);
  useEffect(() => { if (drawing) formSection.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [drawing, editing?.id]);
  const load = useCallback(async () => {
    if (!canViewFences) return;
    const request = ++version.current; setLoading(true);
    try { const response = await gpsApi.fences(complexCode, regionCode); if (request === version.current) { setFences(response); setError(''); } }
    catch (err: any) { if (request === version.current) { setFences([]); setError(err?.response?.data?.message || 'Không tải được vùng giám sát nội bộ.'); } }
    finally { if (request === version.current) setLoading(false); }
  }, [canViewFences, complexCode, regionCode]);
  useEffect(() => { setFences([]); setSelected(params.get('fenceId') || ''); setDrawing(false); void load(); const refresh = () => { void load(); }; window.addEventListener('thaco_refresh_current_page', refresh); window.addEventListener('gps-geofences-updated', refresh); return () => { ++version.current; window.removeEventListener('thaco_refresh_current_page', refresh); window.removeEventListener('gps-geofences-updated', refresh); }; }, [load]);
  useEffect(() => {
    if (!drawing || editing || !scoped) return;
    let active = true;
    setVehicleId(''); setVehicles([]);
    void gpsApi.live(complexCode, regionCode, true, false).then(data => {
      if (active) setVehicles(data.vehicles.filter(vehicle => vehicle.gpsImei));
    }).catch(() => { if (active) setError('Không tải được xe gắn GPS trong phạm vi được cấp.'); });
    return () => { active = false; };
  }, [drawing, editing, scoped, complexCode, regionCode]);
  const filtered = fences.filter(fence => (statusFilter === 'ALL' || (statusFilter === 'ACTIVE' ? fence.active !== false : fence.active === false)) && (typeFilter === 'ALL' || (typeFilter === 'ROAD' ? fence.type === 'polyline' : fence.type !== 'polyline')) && `${fence.name} ${fence.id}`.toLowerCase().includes(search.trim().toLowerCase()));
  const regions = drawing ? points.length ? [{ id: 'draft', type, color, label: name || 'Vùng đang vẽ', points, radius: type === 'circle' ? Number(radius) : null }] : [] : filtered.map(fence => ({ ...fence, label: `${fence.name}${fence.active === false ? ' (ngưng hoạt động)' : ''}`, popupHtml: fencePopupHtml(fence), radius: fence.type === 'circle' ? fence.radius : null }));
  const viewFence = (fence: GpsFence) => { setSelected(fence.id); setFocusRegion({ id: fence.id, request: Date.now() }); mapSection.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  const editFence = (fence: GpsFence) => { setEditing(fence); setName(fence.name); setColor(fence.color || '#7c3aed'); setHexInput(fence.color || '#7c3aed'); setType(fence.type as typeof type); setPoints(fence.points.map(point => ({ ...point }))); setRadius(String(fence.radius ?? '')); setActive(fence.active !== false); setError(''); setNotice(''); setDrawing(true); };
  const markers: GpsMapMarker[] = drawing ? points.map((point, index) => ({ ...point, id: -index - 1, label: `Điểm ${index + 1}`, color })) : [];
  const addPoint = (point: GpsPoint) => { if (!validPoint(point)) { setError('Nhập tọa độ hợp lệ.'); return; } setError(''); setPoints(current => type === 'circle' ? [point] : current.length < 100 ? [...current, point] : current); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (scoped && !editing && !vehicleId) { setError('Chọn xe gắn GPS trong phạm vi được cấp.'); return; }
    if (!/^#[0-9a-fA-F]{6}$/.test(hexInput)) { setError('Nhập mã màu HEX gồm # và 6 chữ số/ký tự A–F.'); return; }
    if (!name.trim() || points.some(point => !validPoint(point)) || (type === 'circle' ? points.length !== 1 || !Number.isInteger(Number(radius)) || Number(radius) < 200 || Number(radius) > 5000 : points.length < (type === 'polyline' ? 2 : 3))) { setError('Nhập tên vùng. Vùng tròn cần tâm và bán kính 200–5.000 m; khu vực đa giác cần ít nhất 3 điểm, đường cần ít nhất 2 điểm.'); return; }
    setSaving(true); setError(''); setNotice('');
    try { const geometry = { name: name.trim(), type, points, radius: type === 'circle' ? Number(radius) : undefined, color, active }; const response = editing ? await gpsApi.updateFence(editing.id, { ...geometry, expectedUpdatedAt: editing.updatedAt! }) : await gpsApi.createFence({ ...geometry, vehicleIds: scoped ? [Number(vehicleId)] : [], alerts: [] }); setDrawing(false); setEditing(null); setNotice(response.warning || `Đã lưu vùng ${name.trim()} trong hệ thống nội bộ.`); await load(); window.dispatchEvent(new Event('gps-geofences-updated')); }
    catch (err: any) { setError(err?.response?.data?.message || 'Không lưu được vùng nội bộ. Kiểm tra danh sách trước khi thử lại.'); }
    finally { setSaving(false); }
  };
  const toggleActive = async (fence: GpsFence) => {
    setSaving(true); setError('');
    try { await gpsApi.updateFence(fence.id, { name: fence.name, type: fence.type, points: fence.points, radius: fence.type === 'circle' ? fence.radius! : undefined, active: fence.active === false, expectedUpdatedAt: fence.updatedAt! }); setNotice(`Đã ${fence.active === false ? 'kích hoạt' : 'ngưng hoạt động'} vùng ${fence.name}.`); await load(); window.dispatchEvent(new Event('gps-geofences-updated')); }
    catch (err: any) { setError(err?.response?.data?.message || 'Không cập nhật được trạng thái vùng.'); }
    finally { setSaving(false); }
  };
  const remove = async () => {
    if (!deleting) return; setSaving(true); setError('');
    try { const response = await gpsApi.deleteFence(deleting.id); setDeleting(null); setSelected(''); setNotice(response.warning || 'Đã ngừng vùng giám sát nội bộ; lịch sử được giữ lại.'); await load(); }
    catch (err: any) { setError(err?.response?.data?.message || 'Không xóa được vùng giám sát nội bộ.'); }
    finally { setSaving(false); }
  };
  return <div className="space-y-4">
    <h1 className="sr-only">Vùng giám sát · Geofence</h1>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{notice}</p>}
    {canViewFences && <details onToggle={event => setShowVehicleStatus(event.currentTarget.open)}>
      <summary className="cursor-pointer text-xs font-semibold text-emerald-800">Trạng thái GPS hiện tại trong phạm vi quản lý</summary>
      {showVehicleStatus && <GpsLiveStatus />}
    </details>}
    {canViewFences && <ListToolbar
      search={canViewFences && <label>Tìm vùng<input aria-label="Tìm vùng giám sát" value={search} onChange={event => { setSearch(event.target.value); setSelected(''); }} placeholder="Tên hoặc mã vùng" className="mt-1 h-9 w-full rounded border px-2" /></label>}
      filters={canViewFences && <>
        <label>Loại vùng<SelectText aria-label="Lọc loại vùng" value={typeFilter} onChange={value => { setTypeFilter(value); setSelected(''); }} className="mt-1 h-9 w-full rounded border px-2"><option value="ALL">Tất cả</option><option value="AREA">Khu vực</option><option value="ROAD">Đường</option></SelectText></label>
        <label>Trạng thái<SelectText aria-label="Lọc trạng thái vùng" value={statusFilter} onChange={value => setStatusFilter(value)} className="mt-1 h-9 w-full rounded border px-2"><option value="ALL">Tất cả</option><option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Ngưng hoạt động</option></SelectText></label>
      </>}
      actions={<>
        {can('create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => { setEditing(null); setColor('#7c3aed'); setHexInput('#7c3aed'); setActive(true); setDrawing(true); setPoints([]); setName(''); setRadius(''); setError(''); setNotice(''); }}>Vẽ vùng Geofence mới</Button>}
      </>}
    />}
    {can(editing ? 'edit' : 'create') && drawing && <form ref={formSection} onSubmit={save} className="space-y-3 rounded-xl border border-violet-200 bg-white p-4">
      {scoped && !editing && <label className="block text-sm">Xe gắn GPS *
        <select required value={vehicleId} onChange={event => setVehicleId(event.target.value)} className="mt-1 block w-full rounded border p-2">
          <option value="">Chọn xe trong phạm vi được cấp</option>
          {vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.code} · {vehicle.plate}</option>)}
        </select>
      </label>}
      <fieldset className="rounded-lg border p-3 text-xs"><legend className="px-1 font-semibold">Màu khu vực · tự chọn toàn bộ RGB</legend><div className="flex flex-wrap items-end gap-3"><label>Bảng màu<input aria-label="Màu khu vực" type="color" value={color} onChange={event => setColor(event.target.value)} className="mt-1 block h-9 w-16 cursor-pointer rounded border" /></label>{['R', 'G', 'B'].map((channel, index) => <label key={channel}>{channel}<input aria-label={`Màu ${channel}`} type="number" min={0} max={255} step={1} value={parseInt(color.slice(1 + index * 2, 3 + index * 2), 16)} onChange={event => { if (event.target.value === '') return; const value = Number(event.target.value); if (Number.isInteger(value) && value >= 0 && value <= 255) setColor(color.slice(0, 1 + index * 2) + value.toString(16).padStart(2, '0') + color.slice(3 + index * 2)); }} className="mt-1 block h-9 w-20 rounded border px-2" /></label>)}<label>HEX<input aria-label="Mã màu HEX" value={hexInput} required pattern="#[0-9a-fA-F]{6}" maxLength={7} onChange={event => { const value = event.target.value; setHexInput(value); if (/^#[0-9a-fA-F]{6}$/.test(value)) setColor(value.toLowerCase()); }} className="mt-1 block h-9 w-28 rounded border px-2 font-mono" /></label></div><p className="mt-2 text-slate-500">Chọn màu bất kỳ hoặc nhập R, G, B từ 0–255.</p></fieldset>
      <b className="text-sm">{editing ? `Điều chỉnh hình vẽ · ${editing.name}` : 'Vẽ vùng mới'}</b>
      <div className="grid gap-3 text-xs md:grid-cols-3"><label>Tên vùng<input aria-label="Tên vùng" required maxLength={80} value={name} onChange={event => setName(event.target.value)} className="mt-1 h-9 w-full rounded border px-2" /></label><label>Loại vùng<SelectText aria-label="Loại vùng cần vẽ" value={type === 'polyline' ? 'ROAD' : 'AREA'} onChange={value => { setType(value === 'ROAD' ? 'polyline' : 'polygon'); setPoints([]); }} className="mt-1 h-9 w-full rounded border px-2"><option value="AREA">Khu vực</option>{(!scoped || editing?.type === 'polyline') && <option value="ROAD">Đường</option>}</SelectText></label>{type !== 'polyline' && <label>Hình dạng<SelectText aria-label="Hình dạng vùng" value={type} onChange={value => { setType(value as 'circle' | 'polygon'); setPoints([]); }} className="mt-1 h-9 w-full rounded border px-2"><option value="polygon">Đa giác</option><option value="circle">Hình tròn</option></SelectText></label>}{type === 'circle' && <label>Bán kính (m)<input aria-label="Bán kính vùng" type="number" min={200} max={5000} step={1} required value={radius} onChange={event => setRadius(event.target.value)} className="mt-1 h-9 w-full rounded border px-2" /></label>}</div>
      <p className="text-xs text-violet-800">{type === 'circle' ? 'Bấm bản đồ để chọn tâm vùng.' : type === 'polyline' ? 'Bấm lần lượt các điểm để vẽ đường, không khép kín.' : 'Bấm lần lượt các đỉnh trên bản đồ để vẽ khu vực khép kín.'} Có thể nhập tọa độ bên dưới. Đã chọn {points.length} điểm.</p>
      <div className="flex flex-wrap items-end gap-2 text-xs"><label>Vĩ độ<input aria-label="Vĩ độ đỉnh vùng" type="number" step="any" value={lat} onChange={event => setLat(event.target.value)} className="block h-9 w-32 rounded border px-2" /></label><label>Kinh độ<input aria-label="Kinh độ đỉnh vùng" type="number" step="any" value={lng} onChange={event => setLng(event.target.value)} className="block h-9 w-32 rounded border px-2" /></label><Button type="button" size="sm" variant="outline" disabled={!lat || !lng} onClick={() => addPoint({ lat: Number(lat), lng: Number(lng) })}>Thêm điểm</Button><Button type="button" size="sm" variant="outline" onClick={() => setPoints(points.slice(0, -1))} disabled={!points.length}>Bỏ điểm cuối</Button></div>
      <div className="max-h-52 space-y-2 overflow-y-auto">{points.map((point, index) => <div key={index} className="flex flex-wrap items-center gap-2 text-xs"><span>Điểm {index + 1}</span><input aria-label={`Vĩ độ điểm ${index + 1}`} type="number" step="any" required min={-90} max={90} value={point.lat} onChange={event => setPoints(current => current.map((item, position) => position === index ? { ...item, lat: Number(event.target.value) } : item))} className="h-9 w-36 rounded border px-2" /><input aria-label={`Kinh độ điểm ${index + 1}`} type="number" step="any" required min={-180} max={180} value={point.lng} onChange={event => setPoints(current => current.map((item, position) => position === index ? { ...item, lng: Number(event.target.value) } : item))} className="h-9 w-36 rounded border px-2" /><Button type="button" variant="outline" size="sm" onClick={() => setPoints(current => current.filter((_, position) => position !== index))}>Bỏ điểm {index + 1}</Button></div>)}</div>
      <div className="flex flex-wrap items-center gap-4 text-xs"><label className="flex items-center gap-2"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} />Hoạt động</label><Button type="button" variant="outline" size="sm" disabled={!points.length} onClick={() => setPoints([])}>Vẽ lại</Button></div>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu vùng'}</Button><Button type="button" variant="outline" disabled={saving} onClick={() => setDrawing(false)}>Hủy vẽ</Button></div>
    </form>}
    <div ref={mapSection} className="overflow-hidden rounded-xl border bg-white">
      <FleetGpsMap withKmzOverlays manageKmzOverlays allowKmzUpload regions={canViewFences ? regions : []} markers={markers} selectedRegionId={drawing ? 'draft' : selected} onRegionSelect={setSelected} focusRegion={focusRegion} fitKey={`${complexCode}:${search}:${typeFilter}:${statusFilter}`} onMapClick={can(editing ? 'edit' : 'create') && drawing ? addPoint : undefined} />
      {canViewFences && <p className="p-3 text-xs text-slate-500">{drawing ? 'Vùng nháp chỉ lưu vào hệ thống nội bộ khi bấm Lưu vùng.' : `${filtered.length} khu vực/đường phù hợp · chấm giữa và tên bên cạnh đánh dấu vùng đã lưu.`}</p>}
    </div>
    {canViewFences && <DataTable<GpsFence> showSearch={false} title="Vùng giám sát nội bộ" data={filtered} isLoading={loading} useGlobalFilters={false} primaryColumns={['name', 'type']} searchKeys={['name', 'id']} onExport={rows => writeExcelRows(rows.map(row => ({ 'Mã vùng': row.id, 'Tên vùng': row.name, 'Loại vùng': fenceKindLabel(row), 'Hình dạng': fenceShapeLabel(row), 'Bán kính m': row.radius, 'Xe được gán': row.vehicles.map(vehicle => vehicle.plate || vehicle.code).join(', '), 'Tọa độ vĩ độ,kinh độ': row.points.map(point => `${point.lat},${point.lng}`).join(';'), 'Ghi chú': row.description, 'Màu': row.color || '#7c3aed', 'Trạng thái': row.active === false ? 'Ngưng hoạt động' : 'Hoạt động' })), 'vung-giam-sat-gps.xlsx')} onRowClick={viewFence} columns={[
      { key: 'id', title: 'Mã vùng' }, { key: 'name', title: 'Tên vùng', sortable: true },
      { key: 'type', title: 'Loại vùng', render: fenceKindLabel },
      { key: 'shape', title: 'Hình dạng', render: fenceShapeLabel },
      { key: 'vehicles', title: 'Xe được gán', render: fence => fence.vehicles.map(vehicle => vehicle.plate || vehicle.code).join(', ') || 'Chỉ hiển thị ranh giới' },
      { key: 'description', title: 'Ghi chú' },
      { key: 'status', title: 'Trạng thái', render: fence => <div className="space-y-1"><Badge variant={fence.active === false ? 'gray' : 'green'}>{fence.active === false ? 'Ngưng hoạt động' : 'Hoạt động'}</Badge>{can('edit') && fence.canDelete && <button type="button" disabled={saving || drawing} onClick={event => { event.stopPropagation(); void toggleActive(fence); }} className="block text-xs font-semibold text-primary disabled:opacity-50">{fence.active === false ? 'Kích hoạt' : 'Ngưng hoạt động'}</button>}</div> },
      { key: 'user', title: 'User', render: fence => <AuditUserPopover createdDate={fence.createdAt || '—'} createdUser={fence.createdUser || '—'} updatedDate={fence.updatedAt || '—'} updatedUser={fence.updatedUser || '—'} title={`Lịch sử cập nhật vùng nội bộ ${fence.name}`} /> },
      { key: 'actions', title: 'Tác vụ', render: fence => <div className="space-y-1"><TableRowActions onView={() => viewFence(fence)} onEdit={can('edit') && fence.canDelete ? () => editFence(fence) : undefined} editTitle="Điều chỉnh hình vẽ" onDelete={can('delete') && fence.canDelete ? () => setDeleting(fence) : undefined} /></div> },
    ]} />}
    {can('delete') && deleting && <Modal isOpen onClose={() => !saving && setDeleting(null)} title="Xóa vùng giám sát nội bộ" footer={<><Button variant="outline" disabled={saving} onClick={() => setDeleting(null)}>Hủy</Button><Button variant="danger" disabled={saving} onClick={remove}>Xác nhận xóa vùng</Button></>}><p className="text-sm">Xóa vùng <b>{deleting.name}</b> sẽ gỡ vùng khỏi bản đồ và giữ lịch sử. Chọn Ngưng hoạt động để tạm ẩn.</p>{error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}</Modal>}
  </div>;
};
