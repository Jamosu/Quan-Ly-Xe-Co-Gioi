import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { SelectText } from '../../components/common/SelectText';
import React, { useEffect, useMemo, useState } from 'react';
import { Download, Pause, Play, RotateCcw } from 'lucide-react';
import { gpsApi, GpsHistory, GpsTrackPoint } from '../../api/gpsApi';
import { Button } from '../../components/common/Button';
import { DataTable } from '../../components/data-display/DataTable';
import { GpsPeriodFilters, GpsQuery } from '../../components/fleet/GpsPeriodFilters';
import { FleetGpsMap } from '../../components/maps/FleetGpsMap';
import { gpsTime, saveGpsFile, trackKml } from '../../utils/gpsPresentation';
import { useGpsVehicles } from './useGpsVehicles';
import { writeExcelRows } from '../../utils/excelFile';
import { filterItems } from '../../utils/filterUtils';
import { gpsRateLimitDelay } from '../../utils/errorCatalog';

const emptyPoints: GpsTrackPoint[] = [];

export const GPSPlaybackPage: React.FC = () => {
  const { vehicles, loading: fleetLoading, error: fleetError, scopeKey } = useGpsVehicles();
  const [selection, setSelection] = useState<{ scopeKey: string; query: GpsQuery | null } | null>(null);
  const query = selection?.scopeKey === scopeKey ? selection.query : null;
  const [result, setResult] = useState<{ query: GpsQuery; history: GpsHistory } | null>(null);
  const history = query && result?.query === query ? result.history : null;
  const points = history?.points ?? emptyPoints;
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [waitingForGps, setWaitingForGps] = useState(false);
  const [pointSearch, setPointSearch] = useState('');
  const visiblePoints = filterItems(points, { searchTerm: pointSearch, searchKeys: ['time', 'positionType'] });
  const [elapsed, setElapsed] = useState(0), [playing, setPlaying] = useState(false), [rate, setRate] = useState(32);
  const selected = vehicles.find(vehicle => vehicle.id === query?.vehicleId);
  useEffect(() => {
    let active = true, version = 0;
    const load = async () => {
      const request = ++version; setPlaying(false); setElapsed(0); setError(''); setWaitingForGps(false);
      if (!query) { setLoading(false); return; }
      setLoading(true);
      try { const loaded = await gpsApi.history(query.vehicleId, query.begin, query.end); if (active && request === version) setResult({ query, history: loaded }); }
      catch (err: any) {
        if (active && request === version) {
          if (gpsRateLimitDelay(err) !== null) setWaitingForGps(true);
          else setError(err?.response?.data?.message || 'Không tải được hành trình GPS.');
        }
      }
      finally { if (active && request === version) setLoading(false); }
    };
    void load(); const refresh = () => { void load(); }; window.addEventListener('thaco_refresh_current_page', refresh);
    return () => { active = false; window.removeEventListener('thaco_refresh_current_page', refresh); };
  }, [query, scopeKey]);
  const start = points.length ? new Date(points[0].time).getTime() : 0;
  const duration = points.length > 1 ? (new Date(points[points.length - 1].time).getTime() - start) / 1000 : 0;
  useEffect(() => {
    if (!playing || !duration) return;
    let previous = performance.now();
    const timer = window.setInterval(() => { const now = performance.now(); const advance = (now - previous) / 1000 * rate; previous = now; setElapsed(value => Math.min(duration, value + advance)); }, 250);
    return () => window.clearInterval(timer);
  }, [playing, rate, duration]);
  useEffect(() => { if (elapsed >= duration) setPlaying(false); }, [elapsed, duration]);
  const current = useMemo(() => { let point = points[0]; for (const next of points) { if (new Date(next.time).getTime() > start + elapsed * 1000) break; point = next; } return point; }, [points, start, elapsed]);
  const maxSpeed = points.reduce<number | null>((max, point) => point.speed == null ? max : Math.max(max ?? 0, point.speed), null);
  const markers = points.length ? [
    { ...points[0], id: 'start', label: 'Bắt đầu', color: '#2563eb' },
    { ...points[points.length - 1], id: 'end', label: 'Kết thúc', color: '#dc2626' },
    { ...current, id: 'current', label: `${selected?.plate || selected?.code || 'Xe'} · ${gpsTime(current.time)}`, color: current.speed != null && current.speed > 0 ? '#16a34a' : current.accOn === false ? '#dc2626' : '#d97706' },
  ] : [];
  const phone = usePhoneLayout();
  const [phoneGps, setPhoneGps] = useState<'map' | 'list'>('map');
  const gpsSwitch = phone ? <div className="gps-phone-switch" aria-label="Cách xem GPS">
    <button type="button" aria-pressed={phoneGps === 'map'} onClick={() => setPhoneGps('map')}>Bản đồ</button>
    <button type="button" aria-pressed={phoneGps === 'list'} onClick={() => setPhoneGps('list')}>Danh sách</button>
  </div> : null;
  return <div className="space-y-4" data-gps-view={phone ? phoneGps : undefined}>
    <h1 className="sr-only">Xem lại hành trình GPS</h1>
    <GpsPeriodFilters key={scopeKey} vehicles={vehicles} onApply={selectedQuery => setSelection({ query: selectedQuery, scopeKey })} loading={fleetLoading || loading} quickSearch={<input aria-label="Tìm điểm hành trình GPS" placeholder="Thời gian hoặc kiểu định vị" className="mb-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" value={pointSearch} onChange={event => setPointSearch(event.target.value)} />} actions={<Button variant="outline" icon={<Download className="h-4 w-4" />} disabled={!points.length} onClick={() => saveGpsFile(trackKml(selected?.plate || selected?.code || 'Hành trình GPS', points), `gps-${query?.vehicleId}.kml`, 'application/vnd.google-earth.kml+xml')}>Xuất KML</Button>} />
    {(fleetError || error) && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error || fleetError}</p>}
    {waitingForGps && <p role="status" className="px-1 text-sm text-slate-600">{points.length ? 'Đang hiển thị hành trình đã tải.' : 'Hành trình chưa tải được. Vui lòng thử lại sau.'}</p>}
    {history?.partial && !waitingForGps && <p role="status" className="px-1 text-sm text-slate-600">Đang chờ cập nhật. Tạm hiển thị dữ liệu đã lưu.</p>}
    {history?.reduced && <p className="px-1 text-sm text-slate-600">Hành trình có điểm cũ đã được xử lý theo cài đặt lưu trữ.</p>}
    <div className="grid grid-cols-2 auto-rows-fr gap-2.5 lg:grid-cols-4">{[
      { label: 'Mẫu định vị', value: points.length, border: 'border-sky-400', valueColor: 'text-sky-800', dot: 'bg-sky-500' },
      { label: 'Tốc độ lớn nhất', value: maxSpeed == null ? '—' : `${maxSpeed} km/h`, border: 'border-emerald-500', valueColor: 'text-emerald-800', dot: 'bg-emerald-500' },
      { label: 'Mẫu gửi bù', value: points.filter(point => point.retransmitted).length, border: 'border-amber-400', valueColor: 'text-amber-800', dot: 'bg-amber-500' },
      { label: 'Mẫu tốc độ bằng 0', value: points.filter(point => point.speed === 0).length, border: 'border-slate-300', valueColor: 'text-slate-800', dot: 'bg-slate-400' },
    ].map(({ label, value, border, valueColor, dot }) => <div key={label} className={`flex h-full flex-col justify-between gap-1 rounded-xl border border-b-[3px] bg-white px-3.5 py-2.5 shadow-2xs ${border}`}><p className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600"><span>{label}</span><span className={`h-2 w-2 rounded-full ${dot}`} /></p><b className={`block text-lg font-extrabold tabular-nums ${valueColor}`}>{loading ? '—' : value}</b></div>)}</div>
    {gpsSwitch}
    <section className="gps-phone-map overflow-hidden rounded-xl border bg-white">
      <FleetGpsMap path={points} markers={markers} selectedId="current" fitKey={`${query?.vehicleId}:${query?.begin}:${query?.end}`} />
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs"><b>{current ? `${gpsTime(current.time)} · ${current.speed ?? '—'} km/h · ${current.accOn == null ? 'Chưa rõ ACC' : current.accOn ? 'ACC bật' : 'ACC tắt'}` : loading ? 'Đang tải hành trình…' : 'Không có mẫu định vị trong khoảng thời gian đã chọn.'}</b><span>{points.length ? `${gpsTime(points[0].time)} → ${gpsTime(points[points.length - 1].time)}` : ''}</span></div>
        <input aria-label="Vị trí phát hành trình" type="range" min={0} max={duration || 1} step={1} value={elapsed} disabled={!duration} onChange={event => { setPlaying(false); setElapsed(Number(event.target.value)); }} className="w-full accent-emerald-700" />
        <div className="flex flex-wrap items-center gap-3"><Button size="sm" variant="outline" disabled={!points.length} icon={<RotateCcw className="h-4 w-4" />} onClick={() => { setElapsed(0); setPlaying(false); }}>Về đầu</Button><Button size="sm" disabled={!duration} icon={playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} onClick={() => { if (elapsed >= duration) setElapsed(0); setPlaying(!playing); }}>{playing ? 'Tạm dừng' : 'Phát hành trình'}</Button><label className="text-xs">Tốc độ phát <SelectText aria-label="Tốc độ phát" value={rate} onChange={value => setRate(Number(value))} className="rounded border px-2 py-1">{[1, 8, 32, 128].map(value => <option key={value} value={value}>{value}×</option>)}</SelectText></label></div>
        <p className="text-[11px] text-slate-500">Đường xanh nối các điểm GPS. Đoạn thiếu điểm chỉ để tham khảo. 0 km/h là tốc độ tại điểm đo.</p>
      </div>
    </section>
    <div className="gps-phone-list"><DataTable<GpsTrackPoint> title="Các điểm trong hành trình" showSearch={false} data={visiblePoints} isLoading={loading} useGlobalFilters={false} primaryColumns={['time', 'speed', 'accOn']} searchKeys={['time', 'positionType']} onExport={rows => writeExcelRows(rows.map(point => ({ 'Thời gian GPS': gpsTime(point.time), 'Vĩ độ': point.lat, 'Kinh độ': point.lng, 'Tốc độ km/h': point.speed, ACC: point.accOn, 'Kiểu định vị': point.positionType, 'Hướng (độ)': point.direction, 'Số vệ tinh': point.satellite, 'Khóa điện nguồn': point.ignition, 'Gửi bù': point.retransmitted })), 'hanh-trinh-gps.xlsx')} onRowClick={point => { setPlaying(false); setElapsed((new Date(point.time).getTime() - start) / 1000); }} columns={[
      { key: 'time', title: 'Thời gian GPS', sortable: true, render: point => gpsTime(point.time) },
      { key: 'speed', title: 'Tốc độ (km/h)', sortable: true, render: point => point.speed ?? '—' },
      { key: 'accOn', title: 'ACC', render: point => point.accOn == null ? 'Chưa rõ' : point.accOn ? 'Bật' : 'Tắt' },
      { key: 'lat', title: 'Vĩ độ' }, { key: 'lng', title: 'Kinh độ' },
      { key: 'direction', title: 'Hướng (độ)' }, { key: 'satellite', title: 'Số vệ tinh' }, { key: 'ignition', title: 'Khóa điện nguồn' },
      { key: 'positionType', title: 'Kiểu định vị', render: point => ({ '1': 'GPS', '2': 'LBS', '3': 'Wi-Fi' }[point.positionType || ''] || 'Chưa rõ') },
      { key: 'retransmitted', title: 'Nguồn bản tin', render: point => point.retransmitted ? 'Gửi bù' : 'Thời gian thực' },
    ]} /></div>
  </div>;
};
