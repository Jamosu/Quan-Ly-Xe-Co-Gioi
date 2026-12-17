import { useState } from 'react';
import { apiErrorMessage } from '../../api/apiError';
import { gpsApi, GpsHistoryPolicy } from '../../api/gpsApi';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';

const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2';

export function GpsHistorySettings({ value, onSave, onClose }: { value: GpsHistoryPolicy; onSave: (policy: GpsHistoryPolicy) => void; onClose: () => void }) {
  const [days, setDays] = useState(String(value.historyFullResolutionDays));
  const [percent, setPercent] = useState(String(value.historyReductionPercent));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setSaving(true);
    setError('');
    try {
      onSave(await gpsApi.saveHistoryPolicy({ historyFullResolutionDays: Number(days), historyReductionPercent: Number(percent) }));
    } catch (failure) { setError(apiErrorMessage(failure)); }
    finally { setSaving(false); }
  }

  return <Modal isOpen title="Lưu trữ hành trình GPS" onClose={() => { if (!saving) onClose(); }}>
    <form onSubmit={event => { event.preventDefault(); void save(); }} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Số ngày giữ nguyên điểm
          <input className={input} type="number" min={1} max={365} step={1} required value={days} disabled={saving} onChange={event => setDays(event.target.value)} />
        </label>
        <label className="text-sm font-medium">Tỷ lệ giảm điểm (%)
          <input className={input} type="number" min={0} max={99} step={1} required value={percent} disabled={saving} onChange={event => setPercent(event.target.value)} />
        </label>
      </div>
      {value.historyRetentionMonths && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
        Fleet tự lưu điểm GPS mới và xóa dữ liệu quá {value.historyRetentionMonths} tháng. Sau số ngày giữ nguyên, Fleet giảm đều theo thứ tự thời gian của từng xe trong ngày, luôn giữ điểm đầu và điểm cuối.
      </p>}
      <p className="text-sm text-slate-600">Chọn 0% để không giảm điểm. Thay đổi áp dụng ở lần xử lý tiếp theo và không khôi phục các điểm đã giảm.</p>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Đóng</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu cài đặt'}</Button>
      </div>
    </form>
  </Modal>;
}
