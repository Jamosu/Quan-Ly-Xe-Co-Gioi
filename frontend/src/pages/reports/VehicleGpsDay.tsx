import { workExceptionsApi, WorkException } from '../../api/workExceptionsApi';
import { explanationSourceLink } from '../../components/fleet/ExplanationSourceLink';
import { useEffect, useRef, useState } from 'react';
import { gpsApi, GpsAlarm, GpsTrackPoint } from '../../api/gpsApi';
import { apiErrorMessage } from '../../api/apiError';
import { gpsRateLimitDelay } from '../../utils/errorCatalog';
import { Button } from '../../components/common/Button';
import { DataTable } from '../../components/data-display/DataTable';
import { FleetGpsMap } from '../../components/maps/FleetGpsMap';
import * as XLSX from 'xlsx';
import { canUsePath, canUseScreen } from '../../store/usePermissions';

export function VehicleGpsDay({ vehicleId, date }: { vehicleId: number; date: string }) {
  const [points, setPoints] = useState<GpsTrackPoint[]>([]), [alarms, setAlarms] = useState<GpsAlarm[] | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState('');
  const [rateLimited, setRateLimited] = useState(false);
  const [historyState, setHistoryState] = useState('');
  const [checks, setChecks] = useState<WorkException[] | null>(null), [checking, setChecking] = useState(false);
  const checkSequence = useRef(0);
  const key = `${vehicleId}:${date}`;
  useEffect(() => { checkSequence.current++; setChecking(false); setChecks(null); setPoints([]); setAlarms(null); setLoaded(''); setError(''); setNotice(''); setHistoryState(''); }, [key]);
  const load = async () => {
    setBusy(true); setError(''); setNotice(''); setRateLimited(false); setHistoryState(''); setLoaded(''); setPoints([]); setAlarms(null);
    const begin = new Date(`${date}T00:00:00+07:00`), end = new Date(Math.min(+begin + 86400000 - 1, Date.now() - 1000));
    if (+begin >= +end) { setError('Chưa có khoảng thời gian GPS hợp lệ trong ngày này.'); setBusy(false); return; }
    try {
      const history = await gpsApi.history(vehicleId, begin.toISOString(), end.toISOString());
      setPoints(history.points);
      setHistoryState([
        history.partial && 'Khoảng thời gian hành trình đang chờ cập nhật thêm.',
        history.reduced && 'Hành trình có điểm cũ đã được xử lý theo cài đặt lưu trữ.',
      ].filter(Boolean).join(' '));
      try {
        const all: GpsAlarm[] = [];
        for (let page = 1; page <= 10; page++) {
          const result = await gpsApi.alarms(vehicleId, begin.toISOString(), end.toISOString(), page); all.push(...result.items);
          if (result.limitReached) setNotice('Nguồn GPS giới hạn 1.000 cảnh báo/lượt; dữ liệu cảnh báo chưa đầy đủ.');
          if (!result.hasMore) break;
        }
        setAlarms(all);
      } catch (e) {
        const limited = gpsRateLimitDelay(e) !== null;
        setRateLimited(limited);
        setNotice(limited
          ? 'Đã tải hành trình. Dữ liệu sự kiện GPS đang chờ cập nhật.'
          : `Đã tải hành trình, chưa tải được cảnh báo: ${apiErrorMessage(e)}`);
      }
      setLoaded(key);
    } catch (e) {
      if (gpsRateLimitDelay(e) !== null) {
        setRateLimited(true);
        setNotice('Hành trình chưa tải được. Vui lòng thử lại sau.');
      }
      else setError(apiErrorMessage(e));
    } finally { setBusy(false); }
  };
  const reconcile = async () => { const version = ++checkSequence.current; setChecking(true); setError(''); try { const result = await workExceptionsApi.reconcile({ kind: 'GPS', assetKey: `VEHICLE:${vehicleId}`, from: date, to: date }); if (version === checkSequence.current) setChecks(result.items); } catch (e) { if (version === checkSequence.current) setError(apiErrorMessage(e)); } finally { if (version === checkSequence.current) setChecking(false); } };
  const exportRows = () => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(points.map(row => ({ 'Thời gian': row.time, 'Vĩ độ': row.lat, 'Kinh độ': row.lng, 'Tốc độ km/h': row.speed, 'Khóa điện': row.accOn, 'Gửi bù': row.retransmitted }))), 'Hành trình'); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((alarms || []).map(row => ({ 'Thời gian': row.time, 'Loại': row.kind, 'Cảnh báo nguồn GPS': row.name, 'Tốc độ': row.speed, 'Vùng': row.fenceId }))), 'Cảnh báo GPS'); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ 'Xe': vehicleId, 'Ngày': date, 'Phạm vi': 'Một xe/ngày đã chọn theo giờ Việt Nam', 'Lưu ý': [historyState, notice].filter(Boolean).join(' ') || 'Cảnh báo theo dữ liệu nguồn. Không tự kết luận vi phạm hoặc sửa nhật ký.', 'Đối chiếu GPS - nhật ký': checks === null ? 'Chưa tải kết quả đối chiếu.' : `${checks.length} kết quả; xem sheet Đối chiếu nhật ký.` }]), 'Pham vi'); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((checks || []).map(row => ({ 'Mã đối chiếu': row.id, 'Trạng thái': row.state, 'Căn cứ': row.evidence.reason, 'Giờ GPS': row.evidence.actual, 'Giờ nhật ký': row.evidence.standard, 'IMEI': row.evidence.details.imei, 'Tín hiệu cuối': row.evidence.details.lastSignal, 'Nhật ký': row.evidence.reportIds.join(', '), 'Phiên bản ngưỡng': row.evidence.configVersion }))), 'Đối chiếu nhật ký'); XLSX.writeFile(wb, `GPS_${vehicleId}_${date}.xlsx`); };
  const current = loaded === key;
  return <section className="space-y-3 rounded-xl border bg-white p-4"><div className="flex flex-wrap justify-between gap-3"><h2 className="text-lg font-bold">Hành trình & cảnh báo GPS trong ngày</h2><div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void load()}>{busy ? 'Đang tải GPS…' : 'Tải hành trình ngày'}</Button>{canUsePath('/bao-cao/hieu-qua-van-hanh?report=gps', 'export') && <Button variant="outline" disabled={!current || busy} onClick={exportRows}>Xuất GPS Excel</Button>}</div></div><p className="text-sm text-slate-600">Hành trình trong 3 tháng; cảnh báo trong tháng gần nhất theo giới hạn API GPS. Đối chiếu UC31 sau khi kết thúc ngày, theo ngưỡng đã cấu hình và lịch sử IMEI. Mất tín hiệu không tự kết luận vi phạm; không tự sửa nhật ký.</p>{error && <p role="alert" className="text-red-700">{error}</p>}{notice && <p role={rateLimited ? 'status' : 'alert'} className={rateLimited ? 'text-slate-600' : 'text-amber-800'}>{notice}</p>}
    {historyState && <p className="text-sm text-slate-600">{historyState}</p>}
    {canUseScreen('workExceptions') && <div className="space-y-3 border-t pt-3"><Button variant="outline" disabled={checking || date >= new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)} onClick={() => void reconcile()}>{checking ? 'Đang đối chiếu…' : 'Đối chiếu GPS–nhật ký'}</Button>{checks !== null && <DataTable title="Kết quả đối chiếu GPS–nhật ký" data={checks} showExport={false} useGlobalFilters={false} primaryColumns={['result', 'reason', 'actions']} columns={[{ key: 'result', title: 'Kết quả', render: row => ({ VIOLATION: 'Sai lệch', REVIEW: 'Cần xem xét', INSUFFICIENT: 'Chưa đủ căn cứ', RESOLVED: 'Đã đối chiếu / hết ngoại lệ' })[row.state] }, { key: 'reason', title: 'Căn cứ', render: row => row.evidence.reason }, { key: 'actions', title: 'Giải trình', render: row => explanationSourceLink('UC19', row.id) }]} />}</div>}
    {current && <><p role="status">{points.length} điểm hành trình · {alarms ? `${alarms.filter(row => row.kind === 'speed').length} cảnh báo tốc độ · ${alarms.filter(row => row.kind === 'geofence').length} cảnh báo vùng` : 'Chưa tải được dữ liệu cảnh báo'}.</p>{points.length > 0 ? <FleetGpsMap path={points} className="h-80 rounded-xl" fitKey={key} /> : <p>Không có điểm hành trình được nguồn GPS trả về trong ngày.</p>}<DataTable data={alarms || []} useGlobalFilters={false} showExport={false} columns={[{ key: 'time', title: 'Thời gian', render: row => new Date(row.time).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' }) }, { key: 'name', title: 'Cảnh báo từ GPS' }, { key: 'speed', title: 'Tốc độ (km/h)', render: row => row.speed == null ? '—' : row.speed }, { key: 'fenceId', title: 'Vùng' }]} /></>}
  </section>;
}
