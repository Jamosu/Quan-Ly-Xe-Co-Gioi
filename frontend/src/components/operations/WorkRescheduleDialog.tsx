import { useState } from 'react';
import { fleetWorkApi, FleetWorkEntry, FleetWorkReschedule } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
const input = 'mt-1 min-h-11 w-full rounded-xl border px-3 py-2 text-base sm:text-sm';
const local = (value: string) => { const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export function WorkRescheduleDialog({ selected, rows, onClose, onSaved }: { selected: FleetWorkEntry; rows: FleetWorkEntry[]; onClose: () => void; onSaved: () => void }) {
  const candidates = [selected, ...rows.filter(row => row.id !== selected.id && (row.driverEmployeeId === selected.driverEmployeeId || row.vehicleId != null && row.vehicleId === selected.vehicleId || row.implementId != null && row.implementId === selected.implementId))];
  const [items, setItems] = useState(candidates.map(row => ({ id: row.id, checked: row.id === selected.id, expectedVersion: row.version, clientRequestId: crypto.randomUUID(), startAt: local(row.startAt), endAt: local(row.endAt), continuation: false, continueFromAt: local(row.startAt), remainingQuantity: '' })));
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [previewed, setPreviewed] = useState(false), [busy, setBusy] = useState(false);
  const patch = (index: number, data: Partial<typeof items[number]>) => { setItems(current => current.map((row, i) => i === index ? { ...row, ...data } : row)); setPreviewed(false); };
  const submit = async (preview: boolean) => {
    if (!reason.trim() || !items.some(row => row.checked)) { setError('Chọn ít nhất một công việc và nhập lý do.'); return; }
    if (items.some(row => row.checked && (!row.startAt || !row.endAt || new Date(row.startAt) >= new Date(row.endAt) || row.continuation && (!row.continueFromAt || row.remainingQuantity === '' || Number(row.remainingQuantity) < 0)))) { setError('Kiểm tra giờ bắt đầu/kết thúc; phần tiếp tục cần mốc cắt lịch cũ và khối lượng còn lại.'); return; }
    setBusy(true); setError('');
    try {
      const payload: FleetWorkReschedule = { reason: reason.trim(), preview, items: items.filter(row => row.checked).map(row => ({ id: row.id, expectedVersion: row.expectedVersion, clientRequestId: row.clientRequestId, startAt: new Date(row.startAt).toISOString(), endAt: new Date(row.endAt).toISOString(), ...(row.continuation ? { continueFromAt: new Date(row.continueFromAt).toISOString(), remainingQuantity: Number(row.remainingQuantity) } : {}) })) };
      await fleetWorkApi.reschedule(payload);
      if (preview) setPreviewed(true); else onSaved();
    } catch (e) { setPreviewed(false); setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Điều chỉnh lịch thực hiện" size="xl" footer={<div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy} onClick={onClose}>Đóng</Button><Button variant="outline" disabled={busy} onClick={() => void submit(true)}>Kiểm tra lịch mới</Button><Button disabled={busy || !previewed} onClick={() => void submit(false)}>Lưu toàn bộ điều chỉnh</Button></div>}>
    <div className="space-y-4">{error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error}</p>}<p className="text-sm text-slate-600">Chọn việc kéo dài và việc cần dời. Phần tiếp tục vẫn cùng đợt.</p>
    {items.map((item, index) => { const old = candidates[index]; return <fieldset key={item.id} className="min-w-0 rounded-xl border p-3"><legend className="px-2"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={item.checked} onChange={e => patch(index, { checked: e.target.checked })} />{old.title}</label></legend>
      <p className="mb-2 text-sm text-slate-600">Lịch cũ: {new Date(old.startAt).toLocaleString('vi-VN')} → {new Date(old.endAt).toLocaleString('vi-VN')} · {old._count?.dailyReports ?? '—'} nhật ký</p>
      {item.checked && <div className="space-y-3"><div className="grid gap-3 sm:grid-cols-2"><label>Bắt đầu mới<input aria-label={`Bắt đầu mới việc ${item.id}`} type="datetime-local" className={input} value={item.startAt} onChange={e => patch(index, { startAt: e.target.value })} /></label><label>Kết thúc mới<input aria-label={`Kết thúc mới việc ${item.id}`} type="datetime-local" className={input} value={item.endAt} onChange={e => patch(index, { endAt: e.target.value })} /></label></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={item.continuation} onChange={e => patch(index, { continuation: e.target.checked })} />Tạo phần tiếp tục cho việc đã có nhật ký</label>
      {item.continuation && <div className="grid gap-3 sm:grid-cols-2"><label>Giữ lịch cũ đến<input aria-label={`Mốc cắt việc ${item.id}`} type="datetime-local" className={input} value={item.continueFromAt} onChange={e => patch(index, { continueFromAt: e.target.value })} /></label><label>Khối lượng phần còn lại<input aria-label={`Phần còn việc ${item.id}`} type="number" min="0" step="any" className={input} value={item.remainingQuantity} onChange={e => patch(index, { remainingQuantity: e.target.value })} /></label></div>}</div>}
    </fieldset>; })}
    <label className="block">Lý do điều chỉnh<textarea aria-label="Lý do điều chỉnh lịch" maxLength={2000} className={input} value={reason} onChange={e => { setReason(e.target.value); setPreviewed(false); }} /></label>
    {previewed && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">Lịch mới hợp lệ. Lưu để kiểm tra lại và áp dụng.</p>}
    </div>
  </Modal>;
}
