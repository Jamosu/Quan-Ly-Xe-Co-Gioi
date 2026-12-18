import { useState } from 'react';
import { fleetWorkApi, FleetWorkEntry, FleetWorkReschedule } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../common/Button';
import { OperationSheet } from '../../pages/reports/OperationSheet';
import { RecordActions } from './RecordActions';
const local = (value: string) => { const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export function WorkRescheduleSheet({ selected, rows, onClose, onSaved }: { selected: FleetWorkEntry; rows: FleetWorkEntry[]; onClose: () => void; onSaved: () => void }) {
  const candidates = [selected, ...rows.filter(row => row.id !== selected.id && (row.driverEmployeeId === selected.driverEmployeeId || row.vehicleId != null && row.vehicleId === selected.vehicleId || row.implementId != null && row.implementId === selected.implementId))];
  const [items, setItems] = useState(candidates.map(row => ({ id: row.id, checked: row.id === selected.id, expectedVersion: row.version, clientRequestId: crypto.randomUUID(), startAt: local(row.startAt), endAt: local(row.endAt), continuation: false, continueFromAt: local(row.startAt), remainingQuantity: '' })));
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [previewed, setPreviewed] = useState(false), [busy, setBusy] = useState(false);
  const patch = (index: number, data: Partial<typeof items[number]>) => { setItems(current => current.map((row, i) => i === index ? { ...row, ...data } : row)); setPreviewed(false); };
  const submit = async (preview: boolean) => {
    if (busy) return;
    if (!reason.trim() || !items.some(row => row.checked)) { setError('Chọn ít nhất một công việc và nhập lý do.'); return; }
    if (items.some(row => row.checked && (!row.startAt || !row.endAt || new Date(row.startAt) >= new Date(row.endAt) || row.continuation && (!row.continueFromAt || row.remainingQuantity === '' || Number(row.remainingQuantity) < 0)))) { setError('Kiểm tra giờ bắt đầu/kết thúc; phần tiếp tục cần mốc cắt lịch cũ và khối lượng còn lại.'); return; }
    setBusy(true); setError('');
    try {
      const payload: FleetWorkReschedule = { reason: reason.trim(), preview, items: items.filter(row => row.checked).map(row => ({ id: row.id, expectedVersion: row.expectedVersion, clientRequestId: row.clientRequestId, startAt: new Date(row.startAt).toISOString(), endAt: new Date(row.endAt).toISOString(), ...(row.continuation ? { continueFromAt: new Date(row.continueFromAt).toISOString(), remainingQuantity: Number(row.remainingQuantity) } : {}) })) };
      await fleetWorkApi.reschedule(payload);
      if (preview) setPreviewed(true); else onSaved();
    } catch (e) { setPreviewed(false); setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex flex-wrap items-center gap-3">
      <RecordActions back={() => { if (!busy) onClose(); }} backLabel="Về bảng giao việc"
        save={{ label: 'Lưu toàn bộ điều chỉnh', disabled: busy || !previewed, onClick: () => void submit(false) }} />
      <h1 className="text-xl font-bold">Điều chỉnh lịch thực hiện</h1>
    </header>
    {error && <p role="alert" className="text-rose-800">{error}</p>}
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <OperationSheet editable label="Bảng điều chỉnh lịch" widths={[4, 10, 14, 13, 13, 13, 13, 9, 11, 13, 9]}
        columns={['Chọn', 'ID công việc', 'Hạng mục', 'Lịch cũ bắt đầu', 'Lịch cũ kết thúc', 'Bắt đầu mới', 'Kết thúc mới', 'Số nhật ký', 'Tạo phần tiếp tục', 'Giữ lịch cũ đến', 'Khối lượng còn lại']}>
        {items.map((item, index) => {
          const old = candidates[index];
          return <tr key={item.id}>
            <td><input type="checkbox" aria-label={'Chọn ' + old.title} checked={item.checked} onChange={e => patch(index, { checked: e.target.checked })} /></td>
            <td className="operation-sheet-value">{old.displayCode || '—'}</td>
            <td className="operation-sheet-value">{old.title}</td>
            <td className="operation-sheet-value">{new Date(old.startAt).toLocaleString('vi-VN')}</td>
            <td className="operation-sheet-value">{new Date(old.endAt).toLocaleString('vi-VN')}</td>
            <td><input aria-label={'Bắt đầu mới việc ' + item.id} disabled={!item.checked} type="datetime-local" value={item.startAt} onChange={e => patch(index, { startAt: e.target.value })} /></td>
            <td><input aria-label={'Kết thúc mới việc ' + item.id} disabled={!item.checked} type="datetime-local" value={item.endAt} onChange={e => patch(index, { endAt: e.target.value })} /></td>
            <td className="operation-sheet-value">{old._count?.dailyReports ?? '—'}</td>
            <td><input aria-label={'Tạo phần tiếp tục cho ' + old.title} disabled={!item.checked} type="checkbox" checked={item.continuation}
              onChange={e => patch(index, { continuation: e.target.checked })} /></td>
            <td><input aria-label={'Mốc cắt việc ' + item.id} disabled={!item.checked || !item.continuation} type="datetime-local"
              value={item.continuation ? item.continueFromAt : ''} onChange={e => patch(index, { continueFromAt: e.target.value })} /></td>
            <td><input aria-label={'Phần còn việc ' + item.id} disabled={!item.checked || !item.continuation} type="number" min="0" step="any"
              value={item.remainingQuantity} onChange={e => patch(index, { remainingQuantity: e.target.value })} /></td>
          </tr>;
        })}
      </OperationSheet>
      <label className="block text-sm font-semibold">Lý do điều chỉnh
        <textarea aria-label="Lý do điều chỉnh lịch" maxLength={2000} className="mt-1 block min-h-11 w-full rounded-lg border p-2"
          value={reason} onChange={e => { setReason(e.target.value); setPreviewed(false); }} />
      </label>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void submit(true)}>Kiểm tra lịch mới</Button>
    </fieldset>
    {previewed && <p role="status" className="text-sm text-emerald-800">Lịch mới hợp lệ.</p>}
  </section>;
}
