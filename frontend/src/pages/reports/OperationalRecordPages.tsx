import { SelectText } from '../../components/common/SelectText';
import type { DailyContext } from '../../api/dailyReportsApi';
import { fuelQuotaForMeter, vehicleFuelMeter } from '../../../../backend/src/common/utils/fuel-quota-meter';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { apiErrorMessage } from '../../api/apiError';
import { dailyReportsApi } from '../../api/dailyReportsApi';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DiaryLocationField } from './DiaryLocationField';
import { DiaryProductionSheet, diaryProductionValues } from './DiaryProductionSheet';
import { canCorrectDiary, diaryRecordPath } from './DiaryRowTools';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';

const workPath = '/giao-cong-viec';
const reportsPath = '/nhap-bao-cao-ngay';
const input = 'block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 p-2 text-base sm:text-sm';

function useRecord<T>(id: number, load: (id: number, signal?: AbortSignal) => Promise<T>, revision = 0) {
  const [record, setRecord] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setRecord(null); setError('');
    if (!Number.isSafeInteger(id) || id < 1) { setError('Không tìm thấy hồ sơ.'); return; }
    load(id, controller.signal).then(value => { if (!controller.signal.aborted) setRecord(value); })
      .catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [id, load, revision]);
  return { record, error };
}

export function WorkRecordPage() {
  const { state } = useLocation();
  const back = typeof state?.workListBack === 'string' && state.workListBack.startsWith(workPath + '?') ? state.workListBack : workPath;
  return <Navigate to={back} replace />;
}

export function DiaryRecordPage() {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  const { state } = useLocation();
  const mode = params.get('mode');
  const search = typeof state?.dailyListSearch === 'string' ? state.dailyListSearch : undefined;
  return <Navigate to={mode === 'edit' || mode === 'reopen' ? diaryRecordPath(id, mode, search) : reportsPath + (search || '')} replace />;
}
const diaryFormId = 'diary-action-form';
const entries = [
  ['actualOutput', 'Khối lượng thực tế'], ['receivedFuel', 'Nhiên liệu thực nhận (lít)'],
  ['meterStart', 'Đồng hồ đầu'], ['meterEnd', 'Đồng hồ cuối'], ['actualHours', 'Giờ làm thực tế'], ['idleHours', 'Giờ ngừng'],
] as const;

export function DiaryRecordAction({ id, onDone }: {
  id: number; onDone: (message?: string) => void;
}) {
  const { record: row, error } = useRecord(id, dailyReportsApi.get);
  const group = usePermissions(state => state.access?.groupCode);
  const role = useAppStore(state => state.currentUser?.role);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [assetChoice, setAssetChoice] = useState('');
  const [editContext, setEditContext] = useState<DailyContext>();
  const [location, setLocation] = useState<{ workLocation: string; workLocationId: string }>();
  useEffect(() => { setAssetChoice(''); setLocation(undefined); setEditContext(undefined); }, [id]);
  useEffect(() => {
    if (!row) return;
    const controller = new AbortController();
    dailyReportsApi.context(row.reportDate.slice(0, 10), row.managementUnitId, controller.signal, true)
      .then(refs => { if (!controller.signal.aborted) setEditContext(refs); }).catch(error => { if (!controller.signal.aborted) setFormError(apiErrorMessage(error)); });
    return () => controller.abort();
  }, [row?.id, row?.managementUnitId, row?.reportDate]);
  const close = () => { if (!busy) onDone(); };
  const heading = 'Chỉnh sửa nhật ký';
  if (!row) return <Modal isOpen title={heading} onClose={close}><p role={error ? 'alert' : 'status'}>{error || 'Đang tải nhật ký…'}</p></Modal>;
  if (!canCorrectDiary(row, role, group)) return <Modal isOpen title={heading} onClose={close}><p role="alert">Nhật ký hiện không thể chỉnh sửa.</p></Modal>;
  const workLocation = location?.workLocation ?? String(row.valuesJson.workLocation || '');
  const workLocationId = location?.workLocationId ?? String(row.valuesJson.workLocationId || '');
  const savedAssetKey = `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`;
  const selectedAssetKey = assetChoice || savedAssetKey;
  const assetChanged = selectedAssetKey !== savedAssetKey;
  const selectedAsset = editContext?.assets.find(asset => `${asset.type}:${asset.id}` === selectedAssetKey);
  const meterType = assetChanged ? vehicleFuelMeter(selectedAsset, row.meterType) : row.meterType;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true); setFormError('');
    try {
      const [kind, assetId] = selectedAssetKey.split(':');
      const values: Record<string, unknown> = { notes: String(fields.get('notes') || ''),
        ...(kind === 'VEHICLE' ? { vehicleId: Number(assetId) } : { implementId: Number(assetId) }),
        meterType };
      values.workLocation = workLocation;
      if (workLocationId) values.workLocationId = workLocationId;
      for (const key of ['lateEntryReason', 'workStartTime', 'workEndTime']) {
        if (fields.has(key)) values[key] = String(fields.get(key) || '');
      }
      for (const key of ['fuelRate', 'teamLeaderEmployeeId', ...entries.map(([key]) => key)]) {
        const value = fields.get(key);
        if (value != null && value !== '') values[key] = Number(value);
      }
      await dailyReportsApi.correct(row, values);
      onDone('Đã lưu chỉnh sửa.');
    } catch (e) { setFormError(apiErrorMessage(e)); } finally { setBusy(false); }
  };

  const editFields = Object.fromEntries([
    ...entries.map(([key, label]) =>
      [key, <input aria-label={label} name={key} required type="number" min="0" max={key === 'actualHours' || key === 'idleHours' ? 24 : undefined}
        step="any" key={`${selectedAssetKey}:${key}`} defaultValue={assetChanged && ['meterStart', 'meterEnd'].includes(key) ? '' : row.valuesJson[key] ?? ''} />]),
    ['equipmentName', <SelectText className={input} aria-label="Xe thực hiện nhật ký" value={selectedAssetKey} onChange={setAssetChoice}>
      {!editContext?.assets.some(asset => `${asset.type}:${asset.id}` === savedAssetKey) && <option value={savedAssetKey}>{String(row.valuesJson.equipmentName || '')} · {String(row.valuesJson.equipmentCode || '')}</option>}
      {editContext?.assets.map(asset => <option key={`${asset.type}:${asset.id}`} value={`${asset.type}:${asset.id}`}>{asset.name} · {asset.code}</option>)}
    </SelectText>],
    ['equipmentCode', selectedAsset?.code || row.valuesJson.equipmentCode],
    ['workLocation', <DiaryLocationField cell label="Vị trí làm việc" value={workLocation} locationId={workLocationId}
      choices={editContext?.workLocationChoices} recent={editContext?.workLocations} disabled={busy || !editContext} onChange={setLocation} />],
    ['workStartTime', <input aria-label="Từ giờ" name="workStartTime" type="time" defaultValue={String(row.valuesJson.workStartTime || '')} />],
    ['workEndTime', <input aria-label="Đến giờ" name="workEndTime" type="time" defaultValue={String(row.valuesJson.workEndTime || '')} />],
    ['lateEntryReason', <textarea aria-label="Nguyên nhân nhập bù" name="lateEntryReason" maxLength={2000} defaultValue={String(row.valuesJson.lateEntryReason || '')} />],
    ['teamLeaderName', <SelectText className={input} aria-label="Đội trưởng quản lý nhật ký" name="teamLeaderEmployeeId" defaultValue={String(row.valuesJson.teamLeaderEmployeeId || '')}>
      <option value={String(row.valuesJson.teamLeaderEmployeeId || '')}>{String(row.valuesJson.teamLeaderName || 'Chọn đội trưởng quản lý')}</option>
      {editContext?.teamLeaders?.filter(person => person.id !== row.valuesJson.teamLeaderEmployeeId).map(person => <option key={person.id} value={person.id}>{person.fullName}</option>)}
    </SelectText>],
    ['fuelRate', <input aria-label="Định mức nhiên liệu" name="fuelRate" type="number" min="0" step="any" key={`${selectedAssetKey}:${meterType}`}
      defaultValue={assetChanged ? fuelQuotaForMeter(selectedAsset, meterType) ?? '' : row.valuesJson.fuelRate ?? ''} />],
    ['notes', <textarea aria-label="Ghi chú" name="notes" maxLength={2000} defaultValue={String(row.valuesJson.notes || '')} />],
  ]);
  const sheet = <DiaryProductionSheet values={diaryProductionValues(row)} diaryCode={row.displayCode}
    unit={String(row.valuesJson.unitName || '')} title={row.valuesJson.assignmentTitle}
    editor={row.valuesJson.lastEditorName} editedAt={row.valuesJson.lastEditedAt} editFields={editFields} />;
  return <Modal isOpen title={heading} size="3xl" onClose={close} footer={<>
    <Button type="button" variant="outline" disabled={busy} onClick={close}>Đóng</Button>
    <Button type="submit" form={diaryFormId} disabled={busy}>Lưu chỉnh sửa</Button>
  </>}>
    {formError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{formError}</p>}
    <form id={diaryFormId} onSubmit={event => void submit(event)} className="min-w-0 space-y-3">
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {sheet}
      </fieldset>
    </form>
  </Modal>;
}

