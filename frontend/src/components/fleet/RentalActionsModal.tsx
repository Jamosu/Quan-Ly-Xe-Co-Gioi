import React, { useState } from 'react';
import { apiClient } from '../../api/client';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { RentalFields } from './RentalFields';
import { RentalFields as RentalValues, rentalDay, vietnamToday } from '../../utils/fleetRental';

export const RentalActionsModal: React.FC<{ asset: RentalValues & { assetId: number; assetType: 'VEHICLE' | 'IMPLEMENT'; code: string; updatedAt?: string }; action: 'renew' | 'pause'; onClose: () => void; onSaved: () => void }> = ({ asset, action, onClose, onSaved }) => {
  const [value, setValue] = useState<RentalValues>({ rentalContractNumber: asset.rentalContractNumber || '', rentalContractor: asset.rentalContractor || '', rentalStartDate: asset.rentalState === 'PAUSED' ? vietnamToday() : rentalDay(asset.rentalStartDate), rentalEndDate: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (action === 'renew' && (rentalDay(value.rentalEndDate) < vietnamToday() || (asset.rentalEndDate && rentalDay(value.rentalEndDate) <= rentalDay(asset.rentalEndDate)))) { setError('Ngày kết thúc mới phải lớn hơn ngày cũ và không trước hôm nay.'); return; }
    setSaving(true); setError('');
    try {
      await apiClient.patch(`/${asset.assetType === 'VEHICLE' ? 'vehicles' : 'implements'}/${asset.assetId}/rental/${action}`, { ...(action === 'renew' ? value : {}), expectedUpdatedAt: asset.updatedAt });
      onSaved(); onClose();
    } catch (err: any) { const message = err.response?.data?.message || 'Không lưu được thay đổi thuê. Tải lại hồ sơ nếu dữ liệu đã thay đổi.'; setError(Array.isArray(message) ? message.join(' · ') : message); }
    finally { setSaving(false); }
  };
  return <Modal isOpen title={`${action === 'pause' ? 'Tạm dừng thuê' : asset.rentalState === 'PAUSED' ? 'Tiếp tục thuê' : 'Gia hạn thuê'} · ${asset.code}`} onClose={() => { if (!saving) onClose(); }} hideFooter><form aria-label={`Kỳ thuê ${asset.code}`} className="space-y-4" onSubmit={save}>
    {action === 'renew' ? <RentalFields value={value} onChange={setValue} required /> : <p className="text-sm">Tạm dừng kỳ thuê hiện tại của {asset.code} và kết thúc cảnh báo hết hạn thuê.</p>}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={saving} onClick={onClose}>Hủy</Button><Button type="submit" disabled={saving || !asset.updatedAt}>{saving ? 'Đang lưu…' : action === 'pause' ? 'Tạm dừng thuê' : 'Lưu kỳ thuê'}</Button></div>
  </form></Modal>;
};
