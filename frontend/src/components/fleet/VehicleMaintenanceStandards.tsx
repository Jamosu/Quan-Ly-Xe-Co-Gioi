import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { SearchableSelect } from '../common/SearchableSelect';
import { Button } from '../common/Button';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';

export interface MaintenanceStandardOption {
  id: number; name: string; code: string; version: number;
  metric: 'ENGINE_HOUR' | 'ODOMETER_KM'; status: 'DRAFT' | 'ACTIVE' | 'INACTIVE';
}
export interface VehicleMaintenanceProfile {
  hourStandardId: number | null; kmStandardId: number | null;
  totalMachineHours: number; odoKm: number;
  standards: MaintenanceStandardOption[];
  occurrences: { id: number; standardId: number; dueMeter: number; status: string; alertTier: string }[];
}

export const VehicleMaintenanceStandards: React.FC<{ vehicleId: number; profile: VehicleMaintenanceProfile; onSaved: (profile: VehicleMaintenanceProfile) => void }> = ({ vehicleId, profile, onSaved }) => {
  const role = useAppStore(state => state.currentUser?.role);
  usePermissions();
  const canEdit = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(role || '') && canUseScreen('maintenance', 'edit');
  const [options, setOptions] = useState<MaintenanceStandardOption[]>([]);
  const [hour, setHour] = useState('');
  const [km, setKm] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setHour(profile.hourStandardId ? String(profile.hourStandardId) : '');
    setKm(profile.kmStandardId ? String(profile.kmStandardId) : '');
  }, [profile.hourStandardId, profile.kmStandardId, vehicleId]);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setSaved(false);
    if (!canEdit) { setOptions([]); setLoading(false); return; }
    apiClient.get('/maintenance/standards').then(response => {
      const data = response.data?.data || response.data;
      if (!Array.isArray(data)) throw new Error('Invalid catalog response');
      if (active) setOptions(data);
    }).catch(() => { if (active) setError('Không tải được các bộ quy định. Vui lòng mở lại hồ sơ.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [vehicleId, canEdit]);
  const choices = (metric: MaintenanceStandardOption['metric']) => {
    const items = [...options.filter(item => item.status === 'ACTIVE'), ...profile.standards];
    return items.filter((item, index) => item.metric === metric && items.findIndex(other => other.id === item.id) === index)
      .map(item => ({ value: String(item.id), label: `${item.name} · v${item.version}${item.status === 'INACTIVE' ? ' · Đã ngưng' : ''}`, disabled: item.status !== 'ACTIVE' }));
  };
  const dirty = hour !== (profile.hourStandardId ? String(profile.hourStandardId) : '') || km !== (profile.kmStandardId ? String(profile.kmStandardId) : '');
  const save = async () => {
    if (!canEdit || loading || saving || !dirty) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      const response = await apiClient.patch(`/maintenance/vehicles/${vehicleId}/standards`, { hourStandardId: hour ? Number(hour) : null, kmStandardId: km ? Number(km) : null });
      onSaved(response.data?.data || response.data); setSaved(true);
    } catch (err: any) { setError(err.response?.data?.message || 'Không lưu được cấu hình bảo dưỡng. Lựa chọn đang nhập được giữ lại.'); }
    finally { setSaving(false); }
  };
  return <section aria-label="Quy định bảo dưỡng áp dụng" className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
    <h4 className="font-extrabold text-slate-900">Quy định bảo dưỡng áp dụng</h4>
    <p className="text-xs text-slate-500">Chọn tối đa một bộ giờ máy và một bộ km.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><label className="mb-1 block text-xs font-semibold">Theo giờ máy</label><SearchableSelect ariaLabel="Bộ bảo dưỡng theo giờ máy" value={hour} onChange={value => { setHour(value); setSaved(false); }} options={choices('ENGINE_HOUR')} placeholder="Tìm và chọn một bộ giờ máy" emptyOptionLabel="Không áp dụng theo giờ" disabled={!canEdit || loading || saving} /></div>
      <div><label className="mb-1 block text-xs font-semibold">Theo km</label><SearchableSelect ariaLabel="Bộ bảo dưỡng theo km" value={km} onChange={value => { setKm(value); setSaved(false); }} options={choices('ODOMETER_KM')} placeholder="Tìm và chọn một bộ km" emptyOptionLabel="Không áp dụng theo km" disabled={!canEdit || loading || saving} /></div>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {saved && <p role="status" className="text-sm text-emerald-800">Đã lưu cấu hình bảo dưỡng của xe.</p>}
    {canEdit && <div className="flex justify-end"><Button disabled={loading || saving || !dirty} onClick={() => void save()}>{saving ? 'Đang lưu…' : 'Lưu cấu hình'}</Button></div>}
    {!profile.standards.length && <p className="rounded-lg bg-slate-100 p-3 text-slate-600">Chưa cấu hình bảo dưỡng.</p>}
    <div className="grid gap-3 sm:grid-cols-2">{profile.standards.map(standard => {
      const isHour = standard.metric === 'ENGINE_HOUR';
      const next = profile.occurrences.find(item => item.standardId === standard.id && !['COMPLETED', 'CANCELLED'].includes(item.status));
      const tone = next?.alertTier === 'RED' ? 'text-red-700 bg-red-50' : next?.alertTier === 'AMBER' ? 'text-amber-700 bg-amber-50' : 'text-emerald-800 bg-white';
      return <div key={standard.id} className={`rounded-xl border border-slate-200 p-3 ${tone}`}>
        <b>{isHour ? 'Giờ máy' : 'Km'} · {standard.name} · v{standard.version}</b>
        {standard.status === 'INACTIVE' && <p className="mt-1 text-amber-700">Bộ đã ngưng cho lựa chọn mới. Xe vẫn dùng bộ đã gắn; hãy chọn bộ thay thế.</p>}
        <p className="mt-2">Hiện tại: {(isHour ? profile.totalMachineHours : profile.odoKm).toLocaleString('vi-VN')} {isHour ? 'giờ' : 'km'}</p>
        <p>Mốc kế tiếp: {next ? `${next.dueMeter.toLocaleString('vi-VN')} ${isHour ? 'giờ' : 'km'}` : 'Không còn mốc chờ'}</p>
        <p className="mt-1 font-semibold">{next?.alertTier === 'RED' ? 'Tới hạn / Quá hạn' : next?.alertTier === 'AMBER' ? 'Sắp tới hạn' : 'Chưa tới hạn'}</p>
      </div>;
    })}</div>
  </section>;
};
