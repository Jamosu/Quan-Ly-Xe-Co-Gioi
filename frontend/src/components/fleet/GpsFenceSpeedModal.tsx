import React, { useState } from 'react';
import { gpsApi, GpsFence } from '../../api/gpsApi';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

export const GpsFenceSpeedModal: React.FC<{ fence: GpsFence; onClose: () => void; onSaved: () => void }> = ({ fence, onClose, onSaved }) => {
  const [min, setMin] = useState(fence.minSpeedKmH == null ? '' : String(fence.minSpeedKmH));
  const [max, setMax] = useState(fence.maxSpeedKmH == null ? '' : String(fence.maxSpeedKmH));
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const save = async () => {
    const lower = min.trim() ? Number(min) : null, upper = max.trim() ? Number(max) : null;
    if ([lower, upper].some(value => value !== null && (!Number.isFinite(value) || value < 0)) || lower !== null && upper !== null && lower >= upper) { setError('Nhập tốc độ không âm; giới hạn dưới phải nhỏ hơn giới hạn trên.'); return; }
    setSaving(true); setError('');
    try { await gpsApi.saveFenceSpeed(fence.id, { minSpeedKmH: lower, maxSpeedKmH: upper }); }
    catch (err: any) { setError(err?.response?.data?.message || 'Không lưu được giới hạn tốc độ.'); setSaving(false); return; }
    window.dispatchEvent(new Event('gps-geofences-updated')); onSaved();
  };
  return <Modal isOpen title={`Giới hạn tốc độ · ${fence.name}`} onClose={() => { if (!saving) onClose(); }} footer={<><Button variant="outline" disabled={saving} onClick={onClose}>Đóng</Button><Button disabled={saving} onClick={save}>{saving ? 'Đang lưu…' : 'Lưu giới hạn'}</Button></>}>
    <div className="space-y-4 text-sm">
      <p>Áp dụng cho {fence.vehicles.length} xe đã gán vùng. Thông báo ngay khi mẫu GPS mới hợp lệ xác nhận vi phạm.</p>
      <div className="grid gap-3 sm:grid-cols-2"><label>Tốc độ tối thiểu (km/h)<input aria-label="Tốc độ tối thiểu" type="number" min="0" step="any" value={min} onChange={event => setMin(event.target.value)} className="mt-1 h-10 w-full rounded-lg border px-3" /></label><label>Tốc độ tối đa (km/h)<input aria-label="Tốc độ tối đa" type="number" min="0" step="any" value={max} onChange={event => setMax(event.target.value)} className="mt-1 h-10 w-full rounded-lg border px-3" /></label></div>
      <p className="text-xs text-slate-500">Chỉ kiểm tra ngưỡng đã nhập. Ngưỡng dưới áp dụng khi xe chạy. Mỗi vùng được kiểm tra riêng.</p>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
    </div>
  </Modal>;
};
