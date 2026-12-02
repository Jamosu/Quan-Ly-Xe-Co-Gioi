import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { gpsApi, GpsVehicle, GpsVehicleIcon } from '../../api/gpsApi';
import { VehicleIcon } from '../../utils/vehicleIcons';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { GpsVehicleProfileDetails } from './GpsVehicleProfileDetails';

export const GpsVehicleSettingsModal: React.FC<{ vehicle: GpsVehicle; icons: GpsVehicleIcon[]; canEditIcon: boolean; onClose: () => void; onSaved: () => void }> = ({ vehicle, icons, canEditIcon, onClose, onSaved }) => {
  const [selectedIconCode, setIconCode] = useState<string | null>(null);
  const iconCode = selectedIconCode ?? vehicle.gpsIcon ?? '';
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const save = async () => {
    setSaving(true); setError('');
    try { await gpsApi.updateVehicle(vehicle.id, { gpsIcon: iconCode || null }); }
    catch (err: any) { setError(err?.response?.data?.message || 'Không lưu được biểu tượng xe.'); setSaving(false); return; }
    onSaved();
  };
  return <Modal isOpen title={`Thông tin xe & biểu tượng · ${vehicle.code}`} onClose={() => { if (!saving) onClose(); }} size="xl" footer={<><Button variant="outline" disabled={saving} onClick={onClose}>Đóng</Button>{canEditIcon && <Button disabled={saving || iconCode === (vehicle.gpsIcon || '')} onClick={save}>{saving ? 'Đang lưu…' : 'Lưu biểu tượng'}</Button>}</>}>
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-3 text-xs font-semibold text-primary"><Link to={`${vehicle.ownership === 'THUÊ' ? '/doi-xe/xe-thue' : '/doi-xe/ho-so-xe'}?assetId=${vehicle.id}`}>Hồ sơ xe →</Link><Link to={`/doi-xe/gps-cam-bien?vehicleId=${vehicle.id}`}>Danh sách GPS →</Link><Link to="/danh-muc/bieu-tuong-gps">Danh mục biểu tượng →</Link></nav>
      <fieldset disabled={saving || !canEditIcon}>
        <legend className="mb-2 text-sm font-semibold">Biểu tượng trên bản đồ</legend>
        <div className="flex flex-wrap gap-2"><button type="button" aria-pressed={!iconCode} onClick={() => setIconCode('')} className={`rounded-lg border p-2 text-xs ${!iconCode ? 'border-primary bg-emerald-50' : ''}`}>Chưa chọn</button>{icons.filter(icon => icon.enabled || icon.code === vehicle.gpsIcon).map(icon => <button key={icon.code} type="button" aria-label={`Biểu tượng ${icon.name}`} title={`${icon.name}${!icon.enabled ? ' (ngưng sử dụng)' : ''}`} aria-pressed={iconCode === icon.code} disabled={!icon.enabled && icon.code !== vehicle.gpsIcon} onClick={() => setIconCode(icon.code)} className={`rounded-lg border p-2 ${iconCode === icon.code ? 'border-primary bg-emerald-50 text-primary' : 'text-slate-600'}`}><VehicleIcon type={icon.code} imageDataUrl={icon.imageDataUrl} color="#64748b" size={28} /></button>)}</div>
        <p className="mt-2 text-xs text-slate-500">Màu biểu tượng theo trạng thái GPS.</p>
        {!icons.length && <p className="mt-2 text-xs text-amber-700">Chưa tải được danh mục biểu tượng. Dùng Làm mới trên header để tải lại.</p>}
      </fieldset>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <GpsVehicleProfileDetails vehicle={vehicle} />
    </div>
  </Modal>;
};
