import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { FleetBorrowing, borrowingError, fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

export const BorrowingQuickApproval: React.FC<{ record: FleetBorrowing; onChanged: (record: FleetBorrowing) => void; iconOnly?: boolean }> = ({ record, onChanged, iconOnly }) => {
  const [open, setOpen] = useState(false), [note, setNote] = useState(''), [error, setError] = useState(''), [saving, setSaving] = useState(false);
  if (record.stage !== 'PENDING_CG' || !record.allowedActions.includes('cg_approve')) return null;
  const approve = async () => {
    if (saving || !note.trim()) return;
    setSaving(true); setError('');
    try {
      const updated = await fleetBorrowingsApi.advance(record, 'cg_approve', note.trim());
      setOpen(false); onChanged(updated);
    } catch (e) { setError(borrowingError(e)); } finally { setSaving(false); }
  };
  return <div onClick={event => event.stopPropagation()}>
    <Button size="sm" variant={iconOnly ? 'ghost' : 'primary'} className={iconOnly ? 'h-7 w-7 p-0 text-emerald-700' : 'h-7 rounded-lg px-2 text-[11px] whitespace-nowrap'} title={`Duyệt nhanh ${record.code}`} aria-label={`Duyệt nhanh ${record.code}`} icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => { setNote('Đồng ý duyệt phiếu mượn.'); setError(''); setOpen(true); }}>{!iconOnly && 'Duyệt nhanh'}</Button>
    {open && <Modal isOpen={open} onClose={() => !saving && setOpen(false)} title="Duyệt phiếu mượn" subtitle={`${record.code} · Ban quản lý KLH`} size="md" footer={<><Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>Hủy</Button><Button icon={<CheckCircle2 className="h-4 w-4" />} disabled={saving || !note.trim()} onClick={() => void approve()}>{saving ? 'Đang duyệt...' : 'Duyệt phiếu'}</Button></>}>
      <div className="space-y-4 text-left text-sm">
        <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Xe / MMTB</p><p className="mt-1 break-words font-bold text-slate-900">{record.assetCode} · {record.assetName}</p><div className="mt-3 grid grid-cols-2 gap-3 border-t border-emerald-100 pt-3"><div><p className="text-xs text-slate-500">Bên cho mượn</p><p className="mt-1 font-semibold">{record.fromUnitName}</p></div><div><p className="text-xs text-slate-500">Bên mượn</p><p className="mt-1 font-semibold">{record.toUnitName}</p></div></div></div>
        <div><p className="text-xs font-semibold text-slate-500">Thời gian mượn</p><p className="mt-1 font-medium">{new Date(record.startAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} – {new Date(new Date(record.endAt).getTime() - 1).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p></div>
        <p className="break-words text-slate-600">{record.purpose}</p>
        <label className="block font-semibold text-slate-700">Nội dung duyệt *<textarea aria-label="Nội dung duyệt nhanh" rows={2} maxLength={2000} value={note} disabled={saving} onChange={event => setNote(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 p-3 font-normal focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100" /></label>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
      </div>
    </Modal>}
  </div>;
};
