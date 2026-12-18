import { useId, useState, type FormEvent } from 'react';
import { Check, Clock3, Hammer, Loader2, PauseCircle, Settings2, Wrench } from 'lucide-react';
import { useCanPauseFleetAsset } from '../../store/usePermissions';
import { apiClient } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { fleetProfileTechnicalStatus, useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { assetOperatingState } from '../../utils/fleetSummary';
import type { FleetAssetRow } from '../../utils/fleetAssets';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

interface FleetStatusModalProps {
  asset: FleetAssetRow;
  onClose: () => void;
  onSaved: () => void;
}

const options = [
  { code: 'CHO_PHAN_CONG', icon: Clock3, color: 'bg-sky-50 text-sky-700' },
  { code: 'TAM_DUNG', icon: PauseCircle, color: 'bg-slate-100 text-slate-600' },
  { code: 'BAO_DUONG', icon: Settings2, color: 'bg-amber-50 text-amber-700' },
  { code: 'SUA_CHUA', icon: Wrench, color: 'bg-rose-50 text-rose-700' },
  { code: 'DANG_XU_LY_XUONG', icon: Hammer, color: 'bg-purple-50 text-purple-700' },
] as const;

export function FleetStatusModal({ asset, onClose, onSaved }: FleetStatusModalProps) {
  const formId = useId();
  const names = useFleetStatusCatalog(state => state.names);
  const labels = { ...names, ...fleetProfileTechnicalStatus };
  const canPause = useCanPauseFleetAsset();
  const choices = options.filter(item => item.code !== 'TAM_DUNG' || canPause);
  const currentStatus = choices.find(({ code }) => assetOperatingState({ status: code }) === asset.operatingState)?.code;
  const [status, setStatus] = useState(currentStatus);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canSave = choices.some(item => item.code === status) && status !== currentStatus && !!reason.trim() && !saving;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      const resource = asset.assetType === 'VEHICLE' ? 'vehicles' : 'implements';
      await apiClient.patch(`/${resource}/${asset.assetId}/status`, {
        status,
        statusChangeReason: reason.trim(),
      });
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      size="lg"
      title={`Đổi trạng thái · ${asset.code}`}
      subtitle={asset.name}
      onClose={() => { if (!saving) onClose(); }}
      footer={<>
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Đóng</Button>
        <Button
          type="submit"
          form={formId}
          disabled={!canSave}
          icon={saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
        >
          {saving ? 'Đang lưu…' : 'Lưu trạng thái'}
        </Button>
      </>}
    >
      <form id={formId} onSubmit={save} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <span className="font-medium text-slate-600">Trạng thái hiện tại</span>
          <Badge variant="blue" className="font-semibold">{asset.status}</Badge>
        </div>
        <fieldset disabled={saving}>
          <legend className="mb-2 font-semibold text-slate-800">
            Trạng thái mới <span aria-hidden="true" className="text-rose-600">*</span>
          </legend>
          <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
            {choices.map(({ code, icon: Icon, color }) => (
              <label
                key={code}
                className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border p-2.5 font-medium transition-colors ${choices.length % 2 ? 'last:col-span-full' : ''} focus-within:ring-2 focus-within:ring-emerald-600/30 ${status === code
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 text-slate-700 hover:border-emerald-400'}`}
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${color}`}>
                  <Icon size={16} aria-hidden="true" />
                </span>
                <span className="min-w-0 break-words">{labels[code]}</span>
                <input
                  type="radio"
                  name="status"
                  value={code}
                  required
                  checked={status === code}
                  onChange={() => setStatus(code)}
                  className="ml-auto h-4 w-4 shrink-0 accent-emerald-700"
                />
              </label>
            ))}
          </div>
        </fieldset>
        {asset.assetType === 'VEHICLE' && status !== currentStatus && ['BAO_DUONG', 'SUA_CHUA', 'DANG_XU_LY_XUONG'].includes(status || '') &&
          <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Khi lưu, hệ thống sẽ rút lịch chưa bắt đầu và dừng việc đang làm của xe này. Nhật ký đã ghi được giữ nguyên. Điều phối cần kiểm tra và giao lại phần còn lại.
          </p>}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <label htmlFor={formId + '-reason'} className="font-semibold text-slate-800">
              Lý do thay đổi <span aria-hidden="true" className="text-rose-600">*</span>
            </label>
            <span className="text-xs tabular-nums text-slate-500">{reason.length}/1000</span>
          </div>
          <textarea
            id={formId + '-reason'}
            name="reason"
            required
            disabled={saving}
            maxLength={1000}
            rows={3}
            value={reason}
            onChange={event => setReason(event.target.value)}
            placeholder="Nhập lý do thay đổi trạng thái…"
            className="block w-full resize-y rounded-xl border border-slate-200 p-3 outline-none placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </section>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-rose-800">{error}</p>}
      </form>
    </Modal>
  );
}
