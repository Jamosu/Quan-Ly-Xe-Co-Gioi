import type { OperationQuery } from '../../api/fleetOperationsApi';
import { useEffect, useState } from 'react';
import { gpsApi, gpsStateLabels, GpsLive } from '../../api/gpsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { DataTable } from '../../components/data-display/DataTable';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, usePermissions } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';
import { VehicleGpsDay } from './VehicleGpsDay';
import * as XLSX from 'xlsx';

export function TripViolationReportPage({ embedded = false, filters, allowedAssetKeys }: { embedded?: boolean; filters?: OperationQuery; allowedAssetKeys?: string[] } = {}) {
  const complex = useAppStore(s => s.selectedKLH), region = useAppStore(s => s.selectedRegion), userId = useAppStore(s => s.currentUser?.id), access = usePermissions(s => s.access);
  const [data, setData] = useState<GpsLive | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false), [revision, setRevision] = useState(0), [vehicle, setVehicle] = useState<number | null>(null), [date, setDate] = useState(reportToday());
  const allowedKey = allowedAssetKeys?.join('|');
  useEffect(() => { if (filters?.to) setDate(filters.to); }, [filters?.to]);
  useEffect(() => { const refresh = () => setRevision(v => v + 1); window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, []);
  useEffect(() => { let active = true; setData(null); setVehicle(null); setError(''); setLoading(true); gpsApi.live(complex, region, true).then(row => { if (active) setData(allowedAssetKeys ? { ...row, vehicles: row.vehicles.filter(vehicle => allowedAssetKeys.includes(`VEHICLE:${vehicle.id}`)) } : row); }).catch(e => { if (active) setError(apiErrorMessage(e)); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [complex, region, userId, access, revision, allowedKey]);
  const exportRows = () => { if (!data) return; const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.vehicles.map(row => ({ 'Mã xe': row.code, 'Biển số': row.plate, 'Tên xe': row.name, 'XN': row.managementUnit?.name, 'Tín hiệu hiện tại': gpsStateLabels[row.connectionState], 'GPS gần nhất': row.lastGpsUpdate, 'Vĩ độ': row.currentLat, 'Kinh độ': row.currentLng, 'Tốc độ hiện tại km/h': row.currentSpeedKmH }))), 'Tín hiệu GPS'); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ 'KLH': complex, 'Khu vực': region, 'Thời điểm xuất': new Date().toISOString(), 'Lỗi nguồn GPS': data.error, 'Phạm vi': 'Tín hiệu hiện tại. Hành trình/cảnh báo tải và xuất riêng theo xe/ngày; không dùng số 0 thay cho dữ liệu chưa tải.', 'Từ ngày': filters?.from, 'Đến ngày': filters?.to, 'Đối chiếu GPS - nhật ký': 'Tải và xuất kết quả đối chiếu riêng theo xe/ngày được chọn.' }]), 'Pham vi'); XLSX.writeFile(wb, `Tin_hieu_GPS_${reportToday()}.xlsx`); };
  return <div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-3"><div>{!embedded && <h1 className="sr-only">Hành trình & Cảnh báo GPS</h1>}<p className="text-sm text-slate-600">Chọn xe và ngày để xem hành trình và cảnh báo.</p></div>{canUsePath('/bao-cao/hieu-qua-van-hanh?report=gps', 'export') && <Button disabled={!data || loading} onClick={exportRows}>Xuất Excel</Button>}</div>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {data?.rateLimited
      ? data.vehicles.length > 0 && <p role="status" className="text-sm text-slate-600">{data.vehicles.some(row => row.lastGpsUpdate) ? 'Đang hiển thị tín hiệu GPS gần nhất.' : 'Đang chờ dữ liệu tín hiệu GPS.'}</p>
      : data?.error && <p role="alert" className="text-amber-800">{data.error}</p>}
    {data && !data.configured && <p role="alert">Chưa cấu hình kết nối GPS; các vị trí đã lưu chỉ là dữ liệu gần nhất.</p>}
    <div className="grid grid-cols-2 auto-rows-fr gap-2.5 lg:grid-cols-4">{[
      { label: 'Xe đã ghép GPS', value: data?.vehicles.length, border: 'border-slate-300', valueColor: 'text-slate-900', dot: 'bg-slate-400' },
      { label: 'Online', value: data?.vehicles.filter(row => row.connectionState === 'ONLINE').length, border: 'border-emerald-500', valueColor: 'text-emerald-800', dot: 'bg-emerald-500' },
      { label: 'Offline', value: data?.vehicles.filter(row => row.connectionState === 'OFFLINE').length, border: 'border-rose-400', valueColor: 'text-rose-700', dot: 'bg-rose-500' },
      { label: 'Trạng thái khác / chưa xác minh', value: data?.vehicles.filter(row => !['ONLINE', 'OFFLINE'].includes(row.connectionState)).length, border: 'border-amber-400', valueColor: 'text-amber-800', dot: 'bg-amber-500' },
    ].map(({ label, value, border, valueColor, dot }) => <div key={label} className={`flex h-full flex-col justify-between gap-1 rounded-xl border border-b-[3px] bg-white px-3.5 py-2.5 shadow-2xs ${border}`}><p className="flex items-start justify-between gap-2 text-xs font-semibold text-slate-600"><span>{label}</span><span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${dot}`} /></p><b className={`text-xl font-extrabold tabular-nums ${valueColor}`}>{value ?? '—'}</b></div>)}</div>
    <DataTable title="Xe có GPS trong phạm vi" data={data?.vehicles || []} useGlobalFilters={false} showExport={false} isLoading={loading} primaryColumns={['code', 'name', 'signal', 'lastGpsUpdate', 'actions']} columns={[{ key: 'code', title: 'Mã xe' }, { key: 'plate', title: 'Biển số' }, { key: 'name', title: 'Tên xe' }, { key: 'vehicleType', title: 'Chủng loại xe', render: row => row.vehicleType?.name || 'Chưa phân loại' }, { key: 'driverName', title: 'Lái xe chính', render: row => row.defaultDriver?.fullName || 'Chưa phân công' }, { key: 'totalKm', title: 'Tổng km', render: () => 'Chưa tổng hợp kỳ' }, { key: 'loadedKm', title: 'Km có tải', render: () => 'Chưa có nguồn cảm biến tải' }, { key: 'engineHours', title: 'Giờ máy nổ GPS', render: () => 'Chưa có nguồn đo giờ máy GPS' }, { key: 'speedViolations', title: 'Cảnh báo tốc độ', render: () => 'Xem theo xe/ngày' }, { key: 'geofenceViolations', title: 'Cảnh báo vùng', render: () => 'Xem theo xe/ngày' }, { key: 'unit', title: 'Xí nghiệp', render: row => row.managementUnit?.name || 'Chưa phân bổ' }, { key: 'signal', title: 'Tín hiệu hiện tại', render: row => gpsStateLabels[row.connectionState] }, { key: 'lastGpsUpdate', title: 'Nhận gần nhất', render: row => row.lastGpsUpdate ? new Date(row.lastGpsUpdate).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' }) : 'Chưa có dữ liệu' }, { key: 'actions', title: 'Tác vụ', render: row => <Button variant="outline" onClick={() => setVehicle(row.id)}>Chọn xem hành trình</Button> }]} />
    {vehicle && <><label className="block">Ngày hành trình<input aria-label="Ngày hành trình báo cáo" className="ml-2 min-h-11 rounded-xl border p-2" type="date" max={reportToday()} value={date} onChange={e => setDate(e.target.value)} /></label><VehicleGpsDay key={`${vehicle}:${date}`} vehicleId={vehicle} date={date} /></>}
  </div>;
}
