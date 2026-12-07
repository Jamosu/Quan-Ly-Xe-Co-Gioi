import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { gpsApi, GpsDevice, GpsVehicle } from '../../api/gpsApi';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { SearchableSelect } from '../common/SearchableSelect';

export const GpsConnectionModal: React.FC<{ vehicles: GpsVehicle[]; initialVehicleId?: number; onClose: () => void; onConnected: (id: number) => void }> = ({ vehicles, initialVehicleId, onClose, onConnected }) => {
  const [devices, setDevices] = useState<GpsDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [vehicleId, setVehicleId] = useState(String(initialVehicleId || ''));
  const [imei, setImei] = useState('');
  const [deviceSearch, setDeviceSearch] = useState('');
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  useEffect(() => {
    let active = true;
    gpsApi.devices().then(items => { if (active) setDevices(items); }).catch(err => { if (active) setError(err?.response?.data?.message || 'Không tải được thiết bị Tracksolid. Dùng Làm mới trên header rồi mở lại.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const vehicle = vehicles.find(item => String(item.id) === vehicleId);
  const device = devices.find(item => item.imei === imei);
  const selectableVehicles = vehicles.filter(item => !item.gpsImei || item.id === initialVehicleId);
  const filtered = devices.filter(item => (!item.linkedVehicle || item.linkedVehicle.id === initialVehicleId) && `${item.imei} ${item.deviceName} ${item.detectedPlates.join(' ')}`.toLowerCase().includes(deviceSearch.trim().toLowerCase()));
  const replacing = !!vehicle?.gpsImei && vehicle.gpsImei !== imei;
  const blocked = !vehicle || !device || !!device.linkedVehicle && device.linkedVehicle.id !== vehicle.id || replacing && !replaceConfirmed;
  const save = async (disconnect = false) => {
    if (!vehicle || saving || !disconnect && blocked) return;
    setSaving(true); setError('');
    try {
      const result = await gpsApi.connect(vehicle, disconnect ? null : imei);
      if (result.warning) { setError(`Đã lưu kết nối. ${result.warning}`); onConnected(vehicle.id); }
      else { onConnected(vehicle.id); onClose(); }
    } catch (err: any) { setError(err?.response?.data?.message || 'Không lưu được kết nối. Vui lòng tải lại và kiểm tra.'); }
    finally { setSaving(false); }
  };
  return <Modal isOpen onClose={() => { if (!saving) onClose(); }} title="Kết nối GPS với xe" subtitle="Chọn thiết bị chưa ghép, chọn xe rồi xác nhận kết nối" size="lg" hideFooter>
    <div className="space-y-4 text-sm">
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
      {loading ? <p>Đang lấy thiết bị từ Tracksolid…</p> : <>
        <label className="block font-semibold">Tìm thiết bị / IMEI<input aria-label="Tìm thiết bị / IMEI" value={deviceSearch} onChange={event => setDeviceSearch(event.target.value)} placeholder="Lọc theo IMEI, biển số hoặc tên thiết bị (không bắt buộc)" className="mt-1 h-10 w-full rounded-xl border px-3 font-normal" /></label>
        <div className="max-h-60 space-y-2 overflow-y-auto rounded-xl border p-2">
          {filtered.map(item => <label key={item.imei} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${imei === item.imei ? 'border-primary bg-emerald-50' : 'border-slate-100'}`}>
            <input type="radio" name="gps-imei" value={item.imei} checked={imei === item.imei} disabled={saving || !!item.linkedVehicle && item.linkedVehicle.id !== vehicle?.id} onChange={() => setImei(item.imei)} className="mt-1" />
            <span className="min-w-0 break-words text-xs"><b className="block">{item.deviceName}</b><span className="font-mono">{item.imei}</span> · {item.model || 'Chưa có model'}{item.linkedVehicle && <span className="block text-slate-500">Đã ghép: {item.linkedVehicle.plate || item.linkedVehicle.code}</span>}{item.ambiguous && <span className="block text-amber-800">Có dữ liệu trùng, cần kiểm tra thủ công</span>}</span>
          </label>)}
          {!filtered.length && <p className="p-3 text-xs text-slate-500">{deviceSearch.trim() ? 'Không tìm thấy thiết bị chưa ghép phù hợp.' : 'Không còn thiết bị chưa ghép GPS.'}</p>}
        </div>
        {device && <p className="text-xs text-slate-600">Thiết bị chọn: <b>{device.deviceName}</b> · {device.imei}</p>}
        {replacing && <label className="flex items-center gap-2 text-xs text-amber-900"><input type="checkbox" checked={replaceConfirmed} onChange={event => setReplaceConfirmed(event.target.checked)} /> Xác nhận thay thiết bị đang ghép trên xe này</label>}
      </>}
      <div><label className="mb-1 block font-semibold">Xe cần kết nối</label><SearchableSelect ariaLabel="Xe cần kết nối" emptyValue="" value={vehicleId} onChange={value => { setVehicleId(value); if (device?.linkedVehicle && device.linkedVehicle.id !== Number(value)) setImei(''); setReplaceConfirmed(false); }} options={selectableVehicles.map(item => ({ value: String(item.id), label: `${item.plate || item.code} · ${item.name}`, subLabel: item.code }))} placeholder="Tìm biển số hoặc mã xe chưa ghép GPS" /></div>
      <p className="text-xs text-slate-500">Xe mới cần có hồ sơ trước khi ghép GPS. <Link to="/doi-xe" className="font-semibold text-primary" onClick={onClose}>Mở hồ sơ Xe/MMTB</Link></p>
      {vehicle && <p className="text-xs text-slate-600">IMEI đang ghép: <b>{vehicle.gpsImei || 'Chưa ghép'}</b></p>}
      <div className="flex flex-wrap justify-end gap-2">
        {vehicle?.gpsImei && <Button variant="outline" disabled={saving || !replaceConfirmed} onClick={() => void save(true)}>Ngắt kết nối</Button>}
        <Button variant="outline" disabled={saving} onClick={onClose}>Đóng</Button>
        <Button disabled={loading || saving || blocked} onClick={() => void save()}>{saving ? 'Đang lưu…' : 'Xác nhận ghép GPS'}</Button>
      </div>
      {vehicle?.gpsImei && !replacing && <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={replaceConfirmed} onChange={event => setReplaceConfirmed(event.target.checked)} /> Xác nhận nếu muốn ngắt kết nối hiện tại</label>}
    </div>
  </Modal>;
};
