import { GpsFilter, GpsStatusCards } from '../../components/fleet/GpsStatusSummary';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import React, { useEffect, useMemo, useState } from 'react';
import { Clock3, Download, Gauge, Info, MapPin, Pause, Play, RotateCcw, Send, StopCircle } from 'lucide-react';
import { gpsApi, GpsHistory, GpsTrackPoint } from '../../api/gpsApi';
import { Button } from '../../components/common/Button';
import { DataTable } from '../../components/data-display/DataTable';
import { GpsPeriodFilters, GpsQuery } from '../../components/fleet/GpsPeriodFilters';
import { FleetGpsMap } from '../../components/maps/FleetGpsMap';
import { gpsStatusText, gpsMotionStyles, gpsMotion, gpsTime, gpsVietnamTime, saveGpsFile, trackKml, validGpsPoint } from '../../utils/gpsPresentation';
import { useGpsVehicles } from './useGpsVehicles';
import { writeExcelRows } from '../../utils/excelFile';
import { gpsRateLimitDelay } from '../../utils/errorCatalog';

const emptyPoints: GpsTrackPoint[] = [];

export const GPSPlaybackPage: React.FC = () => {
  const { vehicles, loading: fleetLoading, error: fleetError, scopeKey } = useGpsVehicles();
  const [selection, setSelection] = useState<{ scopeKey: string; query: GpsQuery | null } | null>(null);
  const query = selection?.scopeKey === scopeKey ? selection.query : null;
  const [result, setResult] = useState<{ query: GpsQuery; history: GpsHistory; scopeKey: string; imei?: string | null } | null>(null);
  const history = query && result?.query === query ? result.history : null;
  const points = history?.points ?? emptyPoints;
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [waitingForGps, setWaitingForGps] = useState(false);
  const [status, setStatus] = useState<GpsFilter>('ALL');
  const filteredVehicles = useMemo(() => vehicles.filter(vehicle => status === 'ALL' || gpsMotion(vehicle) === status), [vehicles, status]);
  const [elapsed, setElapsed] = useState(0), [playing, setPlaying] = useState(false), [rate, setRate] = useState(32);
  const selected = filteredVehicles.find(vehicle => vehicle.id === query?.vehicleId);
  // Keep the calendar interactive while another day of the same device loads.
  const calendar = result && result.scopeKey === scopeKey && result.query.vehicleId === selected?.id && result.imei === selected.gpsImei
    ? result.history.calendar : null;
  useEffect(() => {
    let active = true, version = 0;
    const load = async () => {
      const request = ++version; setPlaying(false); setElapsed(0); setError(''); setWaitingForGps(false);
      if (!query) { setLoading(false); return; }
      setLoading(true);
      try { const loaded = await gpsApi.history(query.vehicleId, query.begin, query.end); if (active && request === version) setResult({ query, history: loaded, scopeKey, imei: selected?.gpsImei }); }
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
  // Keep the marker and progress line on the same recorded fix, including across gaps.
  const currentIndex = useMemo(() => {
    const target = start + elapsed * 1000;
    let low = 0, high = points.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (Date.parse(points[mid].time) <= target) low = mid + 1;
      else high = mid;
    }
    return low - 1;
  }, [points, start, elapsed]);
  const current = points[currentIndex];
  const progressPath = useMemo(() => currentIndex > 0
    ? { points: points.slice(0, currentIndex + 1), color: '#f97316' }
    : undefined, [points, currentIndex]);
  const metrics = useMemo(() => {
    const maxSpeed = points.reduce<number | null>((max, point) => point.speed == null ? max : Math.max(max ?? 0, point.speed), null);
    return [
      { label: 'Mẫu định vị', value: points.length, icon: MapPin, color: 'text-sky-700 bg-sky-50' },
      { label: 'Tốc độ lớn nhất', value: maxSpeed == null ? '—' : `${maxSpeed} km/h`, icon: Gauge, color: 'text-emerald-700 bg-emerald-50' },
      { label: 'Mẫu gửi bù', value: points.filter(point => point.retransmitted).length, icon: Send, color: 'text-amber-700 bg-amber-50' },
      { label: 'Mẫu tốc độ bằng 0', value: points.filter(point => point.speed === 0).length, icon: StopCircle, color: 'text-slate-600 bg-slate-100' },
    ];
  }, [points]);
  const timestamp = current ? gpsVietnamTime(current.time) : '';
  const seek = React.useCallback((seconds: number) => { setPlaying(false); setElapsed(seconds); }, []);
  const positions = useMemo(() => {
    const targets = selected && validGpsPoint(selected) ? [selected] : filteredVehicles.filter(validGpsPoint);
    return targets.map(vehicle => ({
      id: vehicle.id, lat: vehicle.currentLat!, lng: vehicle.currentLng!,
      label: vehicle.plate || vehicle.code, detail: 'Vị trí gần nhất · ' + gpsTime(vehicle.lastGpsUpdate) + ' · Hiện tại: ' + gpsStatusText(vehicle),
      color: gpsMotionStyles[gpsMotion(vehicle)].color,
    }));
  }, [filteredVehicles, selected]);
  const markers = points.length ? [
    { ...points[0], id: 'start', label: 'Bắt đầu', color: '#2563eb' },
    { ...points[points.length - 1], id: 'end', label: 'Kết thúc', color: '#dc2626' },
    { ...current, id: 'current', label: timestamp, playbackTime: current.time, color: current.speed != null && current.speed > 0 ? '#16a34a' : current.accOn === false ? '#dc2626' : '#d97706' },
  ] : positions;
  const phone = usePhoneLayout();
  const [phoneGps, setPhoneGps] = useState<'map' | 'list'>('map');
  const gpsSwitch = phone ? <div className="gps-phone-switch" aria-label="Cách xem GPS">
    <button type="button" aria-pressed={phoneGps === 'map'} onClick={() => setPhoneGps('map')}>Bản đồ</button>
    <button type="button" aria-pressed={phoneGps === 'list'} onClick={() => setPhoneGps('list')}>Danh sách</button>
  </div> : null;
  return <div className="space-y-3" data-gps-view={phone ? phoneGps : undefined}>
    <h1 className="sr-only">Xem lại hành trình GPS</h1>
    <GpsStatusCards vehicles={vehicles} loading={fleetLoading || (!!fleetError && !vehicles.length)} active={status} onSelect={setStatus} />
    <GpsPeriodFilters playback calendar={calendar} key={scopeKey} vehicles={filteredVehicles} filtered={status !== 'ALL'}
      onApply={selectedQuery => setSelection({ query: selectedQuery, scopeKey })} loading={fleetLoading || loading}
      actions={<Button type="button" variant="outline" size="sm" className="h-[40px] !text-[13px]" icon={<Download className="h-4 w-4" />} disabled={!points.length}
        onClick={() => saveGpsFile(trackKml(selected?.plate || selected?.code || 'Hành trình GPS', points), `gps-${query?.vehicleId}.kml`, 'application/vnd.google-earth.kml+xml')}>Xuất KML</Button>} />
    {(fleetError || error) && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error || fleetError}</p>}
    {waitingForGps && <p role="status" className="px-1 text-sm text-slate-600">{points.length ? 'Đang hiển thị hành trình đã tải.' : 'Hành trình chưa tải được. Vui lòng thử lại sau.'}</p>}
    {history?.providerUnavailable && !waitingForGps && <p role="status" className="px-1 text-sm text-slate-600">Chưa cấu hình Tracksolid. Chỉ hiển thị các điểm GPS đã lưu.</p>}
    {history?.partial && !history.providerUnavailable && !waitingForGps && <p role="status" className="px-1 text-sm text-slate-600">Hành trình chưa đồng bộ đủ. Đang hiển thị các điểm đã có.</p>}
    {history?.reduced && <p className="px-1 text-sm text-slate-600">Hành trình có ngày đã giảm số điểm GPS. Điểm đầu và cuối ngày được giữ lại.</p>}
    {gpsSwitch}
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
      <dl aria-label="Thống kê hành trình" className="grid grid-cols-2 gap-y-2 px-1 py-2 sm:grid-cols-4">
        {metrics.map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="flex min-w-0 flex-wrap items-center gap-x-2 border-slate-200 px-2 even:border-l sm:[&:not(:first-child)]:border-l lg:px-3">
            <dt className="flex items-center gap-1.5 text-[12px] font-medium text-slate-600">
              <span className={`hidden rounded-lg p-1.5 md:inline-flex ${color}`}><Icon className="h-4 w-4" /></span>{label}
            </dt>
            <dd className="ml-auto text-[13px] font-bold tabular-nums text-slate-900">{loading || !history ? '—' : value}</dd>
          </div>
        ))}
      </dl>
      <section className="gps-phone-map flex flex-col border-t border-slate-200 [&>section]:order-last">
        <FleetGpsMap withKmzOverlays collapsibleKmz animateFit={false} className="h-[clamp(430px,calc(52dvh+50px),570px)] md:h-[clamp(470px,calc(100dvh-300px),730px)]" path={points} progressPath={progressPath} markers={markers} selectedId={points.length ? 'current' : undefined} fitKey={points.length ? `${query?.vehicleId}:${query?.begin}:${query?.end}` : `${scopeKey}:${selected && validGpsPoint(selected) ? selected.id : 'fleet'}`} />
        {!points.length && positions.length > 0 && <p className="bg-sky-50 px-3 py-2 text-xs text-sky-800">{selected && validGpsPoint(selected) ? 'Đang hiển thị vị trí GPS gần nhất của xe đã chọn.' : 'Đang hiển thị vị trí GPS gần nhất của các xe trong phạm vi xem.'}</p>}
        <div role="group" aria-label="Điều khiển hành trình" className="space-y-3 border-t border-slate-200 bg-white px-4 py-3 text-[13px] leading-normal text-slate-700 tabular-nums">
          {current ? <>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <time dateTime={current.time} className="inline-flex items-center gap-2">
                  <Clock3 size={16} className="text-emerald-700" />
                  <strong className="text-[16px] font-bold text-slate-900">{timestamp.slice(11)}</strong>
                  {timestamp.slice(0, 10)}
                </time>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-800">
                  <Gauge size={15} className="text-slate-500" />
                  {current.speed ?? '—'} km/h · {current.accOn == null ? 'Chưa rõ ACC' : current.accOn ? 'ACC bật' : 'ACC tắt'}
                </span>
              </div>
              <div className="flex items-center gap-4 text-[12px] font-semibold">
                <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-6 rounded-full bg-orange-500" />Đã đi</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-6 rounded-full bg-sky-500" />Chưa đi</span>
              </div>
            </div>
          </> : <p role="status" className="font-medium">{loading ? 'Đang tải hành trình…' : history?.providerUnavailable ? 'Không có điểm GPS đã lưu trong khoảng thời gian đã chọn.' : history?.partial ? 'Đang chờ đồng bộ điểm GPS.' : history ? 'Không có mẫu định vị trong khoảng thời gian đã chọn.' : ''}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" className="h-[38px] !text-[13px]" disabled={!points.length} icon={<RotateCcw size={15} />} onClick={() => seek(0)}>Về đầu</Button>
              <Button size="sm" className="h-[38px] min-w-[132px] !text-[13px]" disabled={!duration}
                icon={playing ? <Pause size={16} /> : <Play size={16} />}
                onClick={() => { if (elapsed >= duration) setElapsed(0); setPlaying(!playing); }}>{playing ? 'Tạm dừng' : 'Phát hành trình'}</Button>
            </div>
            <div className="order-first w-full min-w-0 md:order-none md:flex-1">
              <input aria-label="Vị trí phát hành trình" aria-valuetext={timestamp} type="range" min={0} max={duration || 1} step={1} value={elapsed} disabled={!duration}
                onChange={event => seek(Number(event.target.value))}
                className="block h-[22px] w-full cursor-pointer accent-emerald-700 disabled:cursor-default" />
              {!!points.length && <div className="flex flex-wrap justify-between gap-x-2 text-[12px] font-medium text-slate-600">
                <span>{gpsVietnamTime(points[0].time)}</span><span>{gpsVietnamTime(points[points.length - 1].time)}</span>
              </div>}
            </div>
            <div className="flex flex-wrap items-center gap-2 md:ml-auto">
              <span className="text-[12px] font-medium">Tốc độ phát</span>
              <div role="group" aria-label="Tốc độ phát" className="inline-flex gap-0.5 rounded-xl bg-slate-100 p-1">
                {[1, 8, 32, 128].map(value => <button key={value} type="button" aria-pressed={rate === value} onClick={() => setRate(value)}
                  className="min-h-[30px] min-w-[38px] rounded-lg px-2 font-semibold text-slate-600 hover:bg-white aria-pressed:bg-emerald-700 aria-pressed:text-white">{value}×</button>)}
              </div>
            </div>
          </div>
          {!!points.length && <p className="flex items-start gap-1.5 text-[12px] text-slate-500"><Info size={14} className="mt-0.5 shrink-0" />
            Đoạn thiếu điểm chỉ để tham khảo. Tốc độ 0 km/h được ghi nhận tại thời điểm đo.
          </p>}
        </div>
      </section>
    </div>
    <PlaybackPoints points={points} loading={loading} start={start} onSeek={seek} />
  </div>;
};

// Keep filtering and paginating the full month out of the playback timer.
const PlaybackPoints = React.memo(function PlaybackPoints({ points, loading, start, onSeek }: {
  points: GpsTrackPoint[]; loading: boolean; start: number; onSeek: (seconds: number) => void;
}) {
  return (
    <div className="gps-phone-list gps-table"><DataTable<GpsTrackPoint> compact title="Các điểm trong hành trình" searchPlaceholder="Thời gian hoặc kiểu định vị" data={points} isLoading={loading} useGlobalFilters={false} primaryColumns={['time', 'speed', 'accOn']} searchKeys={['time', 'positionType']} onExport={rows => writeExcelRows(rows.map(point => ({ 'Thời gian GPS': gpsTime(point.time), 'Vĩ độ': point.lat, 'Kinh độ': point.lng, 'Tốc độ km/h': point.speed, ACC: point.accOn, 'Kiểu định vị': point.positionType, 'Hướng (độ)': point.direction, 'Số vệ tinh': point.satellite, 'Khóa điện nguồn': point.ignition, 'Gửi bù': point.retransmitted })), 'hanh-trinh-gps.xlsx')} onRowClick={point => { onSeek((Date.parse(point.time) - start) / 1000); }} columns={[
      { key: 'time', title: 'Thời gian GPS', sortable: true, render: point => gpsTime(point.time) },
      { key: 'speed', title: 'Tốc độ (km/h)', sortable: true, render: point => point.speed ?? '—' },
      { key: 'accOn', title: 'ACC', render: point => point.accOn == null ? 'Chưa rõ' : point.accOn ? 'Bật' : 'Tắt' },
      { key: 'lat', title: 'Vĩ độ' }, { key: 'lng', title: 'Kinh độ' },
      { key: 'direction', title: 'Hướng (độ)' }, { key: 'satellite', title: 'Số vệ tinh' }, { key: 'ignition', title: 'Khóa điện nguồn' },
      { key: 'positionType', title: 'Kiểu định vị', render: point => ({ '1': 'GPS', '2': 'LBS', '3': 'Wi-Fi' }[point.positionType || ''] || 'Chưa rõ') },
      { key: 'retransmitted', title: 'Nguồn bản tin', render: point => point.retransmitted ? 'Gửi bù' : 'Thời gian thực' },
    ]} /></div>
  );
});
