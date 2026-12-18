import { GpsStatusSummary } from '../../components/fleet/GpsStatusSummary';
import { SelectText } from '../../components/common/SelectText';
import { filterItems } from '../../utils/filterUtils';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { gpsApi, GpsAlarm, GpsAlarms } from '../../api/gpsApi';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { DataTable } from '../../components/data-display/DataTable';
import { TableRowActions } from '../../components/common/TableRowActions';
import { GpsPeriodFilters, GpsQuery } from '../../components/fleet/GpsPeriodFilters';
import { FleetGpsMap } from '../../components/maps/FleetGpsMap';
import { gpsTime } from '../../utils/gpsPresentation';
import { gpsRateLimitDelay } from '../../utils/errorCatalog';
import { useGpsVehicles } from './useGpsVehicles';
import { writeExcelRows } from '../../utils/excelFile';

const kindLabels = { speed: 'Tốc độ', geofence: 'Vùng giám sát / tuyến', offline: 'Mất kết nối', signal: 'Tín hiệu định vị', other: 'Cảnh báo khác từ Tracksolid' };
export const GPSAlertsPage: React.FC<{ mode: 'violations' | 'offline' }> = ({ mode }) => {
  const offline = mode === 'offline';
  const { vehicles, complexCode, loading: fleetLoading, error: fleetError } = useGpsVehicles();
  const [query, setQuery] = useState<GpsQuery | null>(null), [page, setPage] = useState(1), [result, setResult] = useState<GpsAlarms | null>(null);
  const [kind, setKind] = useState('ALL'), [error, setError] = useState(''), [loading, setLoading] = useState(false), [selected, setSelected] = useState<GpsAlarm | null>(null);
  const [waitingForGps, setWaitingForGps] = useState(false);
  useEffect(() => { setPage(1); setSelected(null); }, [query, complexCode]);
  useEffect(() => {
    let active = true, version = 0;
    const load = async () => {
      const request = ++version; setResult(null); setError(''); setWaitingForGps(false);
      if (!query) { setLoading(false); return; }
      setLoading(true);
      try { const response = await gpsApi.alarms(query.vehicleId, query.begin, query.end, page); if (active && version === request) setResult(response); }
      catch (err: any) {
        if (active && version === request) {
          if (gpsRateLimitDelay(err) !== null) setWaitingForGps(true);
          else setError(err?.response?.data?.message || 'Không tải được sự kiện GPS.');
        }
      }
      finally { if (active && version === request) setLoading(false); }
    };
    void load(); const refresh = () => { void load(); }; window.addEventListener('thaco_refresh_current_page', refresh);
    return () => { active = false; window.removeEventListener('thaco_refresh_current_page', refresh); };
  }, [query, complexCode, page]);
  const kinds = offline ? ['offline', 'signal'] as const : ['speed', 'geofence', 'other'] as const;
  const [search, setSearch] = useState('');
  const scopedAlerts = (result?.items || []).filter(item => kind === 'ALL_SOURCE' || (kind === 'ALL' ? (offline ? ['offline', 'signal'] : ['speed', 'geofence']).includes(item.kind) : kind === item.kind));
  const alerts = filterItems(scopedAlerts, { searchTerm: search, searchKeys: ['code', 'plate', 'name', 'type', 'imei'] });
  const markers = alerts.flatMap(alert => alert.point ? [{ ...alert.point, id: alert.id, label: `${alert.plate || alert.code} · ${kindLabels[alert.kind]}`, detail: `${gpsTime(alert.time)} · ${alert.name}`, color: alert.kind === 'speed' ? '#dc2626' : alert.kind === 'geofence' ? '#7c3aed' : '#64748b' }] : []);
  const active = alerts.find(alert => alert.id === selected?.id) || alerts[0];
  return <div className="space-y-4">
    <h1 className="sr-only">{offline ? 'Nhật ký mất kết nối GPS' : 'Cảnh báo tốc độ & vùng giám sát'}</h1>
    <GpsStatusSummary vehicles={vehicles} loading={fleetLoading || (!!fleetError && !vehicles.length)} />
    <GpsPeriodFilters key={complexCode} vehicles={vehicles} onApply={setQuery} loading={fleetLoading || loading} quickSearch={<input aria-label="Tìm sự kiện GPS" value={search} onChange={event => setSearch(event.target.value)} placeholder="Mã xe, biển số, sự kiện hoặc IMEI" className="mb-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" />} filters={<label>Loại sự kiện <SelectText aria-label="Lọc loại sự kiện GPS" value={kind} onChange={value => setKind(value)} className="rounded border px-3 py-2"><option value="ALL">Tất cả loại liên quan</option><option value="ALL_SOURCE">Tất cả cảnh báo Tracksolid</option>{kinds.map(value => <option key={value} value={value}>{kindLabels[value]}</option>)}</SelectText></label>} />
    {(error || fleetError) && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error || fleetError}</p>}
    {waitingForGps && <p role="status" className="px-1 text-sm text-slate-600">Sự kiện GPS chưa tải được. Vui lòng thử lại sau.</p>}
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 border-b-[3px] border-b-sky-400 bg-white px-3.5 py-2.5 text-xs shadow-2xs"><span>{alerts.length} sự kiện hiển thị · trang nguồn {page}</span></div>
    <section className="overflow-hidden rounded-xl border bg-white"><FleetGpsMap markers={markers} selectedId={active?.id} onSelect={id => setSelected(alerts.find(alert => alert.id === id) || null)} fitKey={`${query?.vehicleId}:${query?.begin}:${page}:${kind}`} className="h-[430px] sm:h-[450px]" /><p className="p-3 text-xs text-slate-500">{offline ? 'Điểm trên bản đồ là vị trí gửi kèm sự kiện. API không cung cấp số gói đệm hoặc thời gian hồi phục; không tự tính thời gian mất sóng từ vị trí cũ.' : 'Chỉ hiển thị cảnh báo do Tracksolid gửi. Ngưỡng không được API trả về sẽ không gán giá trị giả.'}</p></section>
    <DataTable<GpsAlarm> showSearch={false} title={kind === 'ALL_SOURCE' ? 'Tất cả cảnh báo Tracksolid' : offline ? 'Sự kiện mất kết nối / tín hiệu' : 'Sự kiện tốc độ / geofence'} subtitle="Xuất file áp dụng cho kết quả đang lọc trên trang nguồn hiện tại" data={alerts} isLoading={loading || fleetLoading} useGlobalFilters={false} primaryColumns={['time', 'code', 'name', 'speed']} searchKeys={['code', 'plate', 'name', 'type', 'imei']} onRowClick={setSelected} onExport={rows => writeExcelRows(rows.map(row => ({ 'Mã xe': row.code, 'Biển số': row.plate, IMEI: row.imei, 'Sự kiện': row.name, 'Mã sự kiện': row.type, 'Thời gian sự kiện': gpsTime(row.time), 'Thời gian định vị': gpsTime(row.positioningTime), 'Tốc độ km/h': row.speed, 'Vĩ độ': row.point?.lat, 'Kinh độ': row.point?.lng, 'Mã geofence': row.fenceId, 'Thiết bị nguồn': row.source?.deviceName, 'Model nguồn': row.source?.model, 'Tài khoản nguồn': row.source?.account, 'Thuộc tính nguồn (JSON)': JSON.stringify(row.source ?? null) })), 'su-kien-gps.xlsx')} columns={[
      { key: 'time', title: 'Thời gian', sortable: true, render: row => gpsTime(row.time) },
      { key: 'code', title: 'Xe / MMTB', sortable: true, render: row => <span><b className="block text-primary">{row.plate || row.code}</b><span className="text-[10px]">{row.code}</span></span> },
      { key: 'name', title: 'Sự kiện', render: row => <span><Badge variant={row.kind === 'speed' ? 'red' : 'gray'}>{kindLabels[row.kind]}</Badge><span className="mt-1 block text-xs">{row.name}</span></span> },
      { key: 'speed', title: 'Tốc độ (km/h)', sortable: true, render: row => row.speed ?? '—' },
      { key: 'positioningTime', title: 'Thời gian định vị', render: row => gpsTime(row.positioningTime) },
      { key: 'point', title: 'Vị trí', render: row => row.point ? `${row.point.lat.toFixed(6)}, ${row.point.lng.toFixed(6)}` : 'Không có tọa độ' },
      { key: 'type', title: 'Mã sự kiện' }, { key: 'fenceId', title: 'Mã geofence' },
      { key: 'deviceName', title: 'Thiết bị nguồn', render: row => String(row.source?.deviceName ?? '—') },
      { key: 'model', title: 'Model nguồn', render: row => String(row.source?.model ?? '—') },
      { key: 'account', title: 'Tài khoản nguồn', render: row => String(row.source?.account ?? '—') },
      { key: 'actions', title: 'Tác vụ', render: row => <TableRowActions onView={() => setSelected(row)} viewTitle="Xem sự kiện trên bản đồ" /> },
    ]} />
    <div className="flex flex-wrap items-center justify-end gap-3 text-xs"><span>Mỗi trang nguồn tối đa 100 sự kiện mọi loại; có thể trống sau lọc.</span><Button size="sm" variant="outline" disabled={loading || page === 1} onClick={() => setPage(page - 1)}>Trang nguồn trước</Button><Button size="sm" variant="outline" disabled={loading || !result?.hasMore} onClick={() => setPage(page + 1)}>Trang nguồn sau</Button></div>
    {result?.limitReached && <p className="text-xs text-amber-800">Nguồn giới hạn 1.000 sự kiện. Hãy rút ngắn khoảng ngày.</p>}
    {selected && <Modal isOpen title={`Sự kiện GPS · ${selected.plate || selected.code}`} onClose={() => setSelected(null)} size="lg"><div className="space-y-3 text-xs"><p><b>{selected.name}</b> · {gpsTime(selected.time)}</p><p>IMEI: {selected.imei} · Tốc độ: {selected.speed ?? '—'} km/h</p>{selected.point ? <FleetGpsMap markers={markers.filter(marker => marker.id === selected.id)} selectedId={selected.id} fitKey={selected.id} className="h-[340px]" /> : <p>Nhà cung cấp không trả tọa độ cho sự kiện này.</p>}<dl className="grid min-w-0 gap-3 rounded-xl border p-3 sm:grid-cols-2">{Object.entries(selected.source || {}).map(([key, value]) => <div key={key} className="min-w-0"><dt className="font-mono text-slate-500">{key}</dt><dd className="break-words font-semibold">{value == null || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></div>)}</dl><Link to={`/gps/playback?vehicleId=${selected.vehicleId}`} className="block font-semibold text-primary">Mở hành trình của xe →</Link></div></Modal>}
  </div>;
};
