import { useEffect, useState } from 'react';
import { apiClient, apiService } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { VehicleProfile } from '../../types';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { useAppStore } from '../../store/useAppStore';
import { httpsLinkError } from '../../utils/documentLinks';
import { Button } from '../common/Button';

interface MeterEvent { id: number; createdAt: string; actor: { fullName: string }; reason: string; newValue: { kind: string; meterType: string; oldReading: number; newReading: number; effectiveAt: string; totalMachineHours: number; odoKm: number; document: { name?: string; url?: string } } }
const input = 'mt-1 min-h-11 w-full rounded-xl border bg-white p-2 text-base sm:text-sm';
export function VehicleMeterControl({ vehicle, onSaved }: { vehicle: VehicleProfile; onSaved: (vehicle: VehicleProfile) => void }) {
  const vehicleId = Number(String(vehicle.id).replace(/^V/, ''));
  const role = useAppStore(state => state.currentUser?.role), group = usePermissions(state => state.access?.groupCode);
  const canChange = (role === 'SUPER_ADMIN' || ['A01','A02','A03','A06'].includes(group || '')) && canUseScreen('meterChanges', 'create');
  const [meterType, setMeterType] = useState<'HOURS' | 'KM'>('HOURS'), [kind, setKind] = useState('REPLACEMENT');
  const [oldReading, setOldReading] = useState(''), [newReading, setNewReading] = useState('');
  const [effectiveAt, setEffectiveAt] = useState(() => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16));
  const [reason, setReason] = useState(''), [url, setUrl] = useState('');
  const [rows, setRows] = useState<MeterEvent[]>([]), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  useEffect(() => { let active = true; apiClient.get(`/vehicles/${vehicleId}/meter-history`).then(r => { if (active) setRows(r.data.data || r.data); }).catch(e => { if (active) setError(apiErrorMessage(e)); }); return () => { active = false; }; }, [vehicleId, vehicle.updatedAt]);
  const save = async () => {
    if (!canChange || busy) return;
    if ([oldReading, newReading].some(value => value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) || !reason.trim() || !url.trim() || !!httpsLinkError(url)) { setError('Nhập đủ chỉ số cũ/mới không âm, nguyên nhân và link HTTPS của minh chứng.'); return; }
    const data = { data: { clientRequestId: requestId, meterType, kind, oldReading: Number(oldReading), newReading: Number(newReading), effectiveAt: `${effectiveAt}:00+07:00` }, reason, expectedUpdatedAt: vehicle.updatedAt || '', documentUrl: url.trim() };
    setBusy(true); setError(''); setNotice('');
    try { await apiClient.patch(`/vehicles/${vehicleId}/meter-evidence`, data); const updated = await apiService.getVehicleProfile(vehicleId); onSaved(updated); setRequestId(crypto.randomUUID()); setNotice('Đã lưu thay đổi đồng hồ và minh chứng. Lịch sử nhật ký được giữ nguyên.'); setReason(''); setUrl(''); }
    catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const download = async (row: MeterEvent) => { try { const r = await apiClient.get(`/vehicles/${vehicleId}/meter-history/${row.id}/document`, { responseType: 'blob' }); const link = URL.createObjectURL(r.data), a = document.createElement('a'); a.href = link; a.download = row.newValue.document.name || 'Minh-chung'; a.click(); URL.revokeObjectURL(link); } catch (e) { setError(apiErrorMessage(e)); } };
  return <section aria-label="Đồng hồ và minh chứng" className="space-y-3 rounded-xl border border-emerald-200 bg-white p-3 sm:col-span-3">
    <h3 className="font-bold text-emerald-900">Đồng hồ / Giờ máy</h3>
    <p className="text-sm">Lũy kế xe: {vehicle.currentEngineHours} giờ · {vehicle.currentOdoKm} km. Thay đồng hồ mới không xóa lũy kế hoặc đặt lại mốc bảo dưỡng.</p>
    {canChange && <><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Loại thay đổi<select aria-label="Loại thay đổi đồng hồ" className={input} value={kind} onChange={e => setKind(e.target.value)}><option value="REPLACEMENT">Thay đồng hồ</option><option value="CORRECTION">Hiệu chỉnh chỉ số nhập sai</option></select></label><label className="text-sm font-semibold">Loại đồng hồ<select aria-label="Loại đồng hồ cần thay" className={input} value={meterType} onChange={e => setMeterType(e.target.value as 'HOURS' | 'KM')}><option value="HOURS">Giờ máy</option><option value="KM">Km</option></select></label><label className="text-sm font-semibold">Chỉ số cũ<input aria-label="Chỉ số đồng hồ cũ" className={input} type="number" min="0" step="any" value={oldReading} onChange={e => setOldReading(e.target.value)} /></label><label className="text-sm font-semibold">Chỉ số mới<input aria-label="Chỉ số đồng hồ mới" className={input} type="number" min="0" step="any" value={newReading} onChange={e => setNewReading(e.target.value)} /></label><label className="text-sm font-semibold sm:col-span-2">Thời điểm hiệu lực<input aria-label="Thời điểm thay đổi đồng hồ" className={input} type="datetime-local" value={effectiveAt} onChange={e => setEffectiveAt(e.target.value)} /></label></div>
      <label className="block text-sm font-semibold">Nguyên nhân thay đổi đồng hồ<textarea aria-label="Nguyên nhân thay đổi đồng hồ" className={input} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label>
      
      <label className="block text-sm font-semibold">Liên kết HTTPS của biên bản<input aria-label="Đường dẫn minh chứng đồng hồ" className={input} value={url} placeholder="https://..." onChange={e => setUrl(e.target.value)} /></label>
      <Button type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Đang lưu đồng hồ…' : 'Lưu đồng hồ và minh chứng'}</Button></>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}{notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
    <h4 className="text-sm font-bold">Lịch sử thay đổi đồng hồ</h4>{!rows.length && <p className="text-sm text-slate-500">Chưa có lần thay đổi kèm minh chứng.</p>}
    {rows.map(row => <article key={row.id} className="space-y-1 rounded-lg border bg-slate-50 p-3 text-sm"><p className="font-semibold">{row.newValue.kind === 'REPLACEMENT' ? 'Thay đồng hồ' : 'Hiệu chỉnh chỉ số'} {row.newValue.meterType === 'HOURS' ? 'giờ máy' : 'km'}: {row.newValue.oldReading} → {row.newValue.newReading}</p><p>Hiệu lực {new Date(row.newValue.effectiveAt).toLocaleString('vi-VN')} · {row.actor.fullName} ghi lúc {new Date(row.createdAt).toLocaleString('vi-VN')}</p><p>Lũy kế sau thay đổi: {row.newValue.totalMachineHours} giờ · {row.newValue.odoKm} km</p><p className="whitespace-pre-wrap">{row.reason}</p>{row.newValue.document.url ? <a className="inline-flex min-h-11 items-center text-emerald-800 underline" href={row.newValue.document.url} target="_blank" rel="noopener noreferrer">Mở minh chứng đồng hồ</a> : row.newValue.document.name && <Button type="button" variant="outline" onClick={() => void download(row)}>Minh chứng: {row.newValue.document.name}</Button>}</article>)}
  </section>;
}
