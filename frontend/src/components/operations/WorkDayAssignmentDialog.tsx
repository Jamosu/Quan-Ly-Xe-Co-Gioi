import { useEffect, useState } from 'react';
import { fleetWorkApi, FleetWorkBatch, FleetWorkContext, FleetWorkEntry } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { SearchableSelect } from '../common/SearchableSelect';
import { WorkAssetPicker } from './WorkAssetPicker';

const input = 'mt-1 h-11 min-w-0 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm';
const empty: FleetWorkContext = { units: [], assets: [], drivers: [], jobs: [] };
const newItem = (startAt = '') => ({ clientRequestId: crypto.randomUUID(), batchId: '', title: '', startAt, endAt: '', plannedQuantity: '', notes: '' });
const assetKeyOf = (asset: FleetWorkContext['assets'][number]) => `${asset.type}:${asset.id}`;
const displayDate = (date: string) => date.slice(0, 10).split('-').reverse().join('/');
const peopleOptions = (rows: FleetWorkContext['drivers']) => rows.map(person => ({ value: String(person.id), label: person.fullName, subLabel: person.empCode }));

export function WorkDayAssignmentDialog({ date: initialDate, unit: initialUnit, units, onClose, onSaved }: {
  date: string; unit: string; units: FleetWorkContext['units']; onClose: () => void; onSaved: (rows: FleetWorkEntry[]) => void;
}) {
  const [date, setDate] = useState(initialDate);
  const [unit, setUnit] = useState(initialUnit || (units.length === 1 ? String(units[0].id) : ''));
  const [assetKey, setAssetKey] = useState(''), [otherKey, setOtherKey] = useState('');
  const [driver, setDriver] = useState(''), [leader, setLeader] = useState('');
  const [batches, setBatches] = useState<FleetWorkBatch[]>([]), [items, setItems] = useState([newItem()]);
  const [planLoading, setPlanLoading] = useState(false), [planError, setPlanError] = useState('');
  const [availability, setAvailability] = useState<{ key: string; refs?: FleetWorkContext; error?: string }>({ key: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');

  useEffect(() => {
    if (units.length === 1) setUnit(current => current || String(units[0].id));
  }, [units]);
  useEffect(() => {
    setBatches([]); setPlanError('');
    if (!unit) { setPlanLoading(false); return; }
    const controller = new AbortController();
    setPlanLoading(true);
    fleetWorkApi.batches(Number(unit), controller.signal).then(rows => {
      if (!controller.signal.aborted) setBatches(rows.filter(row => !row.closedAt));
    }).catch(e => {
      if (!controller.signal.aborted) setPlanError(apiErrorMessage(e));
    }).finally(() => {
      if (!controller.signal.aborted) setPlanLoading(false);
    });
    return () => controller.abort();
  }, [unit]);

  const planFor = (id: string) => batches.find(row => String(row.id) === id);
  const allWork = items.every(row => planFor(row.batchId) && row.title.trim());
  const validPeriods = items.every(row => row.startAt.slice(0, 10) === date &&
    row.endAt.slice(0, 10) === date && new Date(row.startAt) < new Date(row.endAt));
  const periods = items.flatMap(row => [row.startAt, row.endAt]).join('|');
  const sortedPeriods = [...items].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const overlap = validPeriods && sortedPeriods.some((row, i) => i > 0 && row.startAt < sortedPeriods[i - 1].endAt);
  const availabilityKey = unit && allWork && validPeriods && !overlap ? `${unit}|${periods}` : '';

  useEffect(() => {
    if (!availabilityKey) return;
    const controller = new AbortController();
    const [unitId, ...times] = availabilityKey.split('|');
    const requests = times.flatMap((time, i) => i % 2 ? [] : [fleetWorkApi.context({
      startAt: new Date(time).toISOString(), endAt: new Date(times[i + 1]).toISOString(), managementUnitId: Number(unitId), availableOnly: '1',
    }, controller.signal)]);
    Promise.all(requests).then(([first, ...rest]) => {
      if (controller.signal.aborted) return;
      setAvailability({ key: availabilityKey, refs: { ...first,
        assets: first.assets.filter(asset => rest.every(context => context.assets.some(option => assetKeyOf(option) === assetKeyOf(asset)))),
        otherAssets: (first.otherAssets || []).filter(asset => rest.every(context => context.otherAssets?.some(option => assetKeyOf(option) === assetKeyOf(asset)))),
        drivers: first.drivers.filter(person => rest.every(context => context.drivers.some(option => option.id === person.id))),
      } });
    }).catch(e => {
      if (!controller.signal.aborted) setAvailability({ key: availabilityKey, error: apiErrorMessage(e) });
    });
    return () => controller.abort();
  }, [availabilityKey]);

  const current = availability.key === availabilityKey ? availability : null;
  const refs = current?.refs;
  const jobIds = items.map(row => planFor(row.batchId)?.jobId);
  const compatible = (asset: FleetWorkContext['assets'][number]) => !asset.allowedJobIds.length ||
    jobIds.every(id => id && asset.allowedJobIds.includes(id));
  const assets = refs?.assets.filter(compatible) || [];
  const otherAssets = refs?.otherAssets || [];
  const drivers = refs?.drivers || [];
  const leaders = refs?.teamLeaders || [];
  const selectedAsset = assets.some(asset => assetKeyOf(asset) === assetKey) ? assetKey : '';
  const selectedOther = otherAssets.some(asset => assetKeyOf(asset) === otherKey &&
    (selectedAsset || compatible(asset))) ? otherKey : '';
  const selectedDriver = drivers.some(person => String(person.id) === driver) ? driver : '';
  const selectedLeader = leaders.some(person => String(person.id) === leader) ? leader : leaders.length === 1 ? String(leaders[0].id) : '';
  const quantitiesReady = items.every(row => row.plannedQuantity !== '' && Number.isFinite(Number(row.plannedQuantity)) && Number(row.plannedQuantity) >= 0);
  const ready = !!(availabilityKey && (selectedAsset || selectedOther) && selectedDriver && selectedLeader && quantitiesReady);
  const patch = (index: number, changes: Partial<typeof items[number]>) => {
    setError('');
    setItems(current => current.map((row, i) => i === index ? { ...row, ...changes } : row));
  };
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      const [type, id] = (selectedAsset || selectedOther).split(':');
      onSaved(await fleetWorkApi.saveDay(items.map(row => {
        const batch = planFor(row.batchId)!;
        return { ...row, batchId: batch.id, managementUnitId: Number(unit), vehicleId: type === 'VEHICLE' ? Number(id) : null, implementId: type === 'IMPLEMENT' ? Number(id) : null,
          driverEmployeeId: Number(selectedDriver), teamLeaderEmployeeId: Number(selectedLeader), jobId: batch.jobId, workLocation: batch.workLocation, outputUnit: batch.outputUnit,
          plannedQuantity: Number(row.plannedQuantity), startAt: new Date(row.startAt).toISOString(), endAt: new Date(row.endAt).toISOString(), supplementalAssetKey: selectedOther || null };
      })));
    } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };

  return <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Thêm công việc trong ngày" size="xl" footer={<div className="flex flex-wrap justify-end gap-2">
    <Button variant="outline" disabled={busy} onClick={onClose}>Đóng</Button>
    <Button disabled={busy || !ready} onClick={() => void save()}>{busy ? 'Đang giao…' : `Giao ${items.length} công việc`}</Button>
  </div>}>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      {(error || planError || current?.error) && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error || planError || current?.error}</p>}
      <div className="grid items-end gap-3 sm:grid-cols-2">
        <label className="min-w-0 font-semibold">Đơn vị thực hiện<SearchableSelect appearance="form" className={input} ariaLabel="Đơn vị giao nhiều việc" value={unit} emptyValue="" placeholder="Chọn đơn vị" options={units.map(row => ({ value: String(row.id), label: row.name }))} onChange={value => {
          setUnit(value); setItems([newItem()]); setAssetKey(''); setOtherKey(''); setDriver(''); setLeader(''); setError('');
        }} /></label>
        <label className="min-w-0 font-semibold">Ngày thực hiện<input aria-label="Ngày giao nhiều việc" className={input} type="date" value={date} onChange={e => { const next = e.target.value; if (next) { setDate(next); setError(''); setItems(current => current.map(row => ({ ...row, startAt: row.startAt ? next + row.startAt.slice(10) : '', endAt: row.endAt ? next + row.endAt.slice(10) : '' }))); } }} /></label>
      </div>
      {items.map((row, i) => {
        const batch = planFor(row.batchId);
        const sender = batch?.plan?.requestingEnterprise?.name || batch?.plan?.requestingUnit?.name;
        return <fieldset key={row.clientRequestId} className="min-w-0 border-t border-slate-200 pt-2">
          <legend className="pr-2 font-semibold">{items.length > 1 ? `Công việc ${i + 1}` : 'Công việc'}</legend>
          <div className="grid items-end gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm font-semibold sm:col-span-2">Kế hoạch / Đợt công việc<SearchableSelect appearance="form" className={input} ariaLabel={`Đợt việc ${i + 1}`} disabled={!unit || planLoading} value={row.batchId} emptyValue="" placeholder={planLoading ? 'Đang tải kế hoạch…' : 'Tìm hạng mục hoặc tên kế hoạch'} options={batches.map(period => ({ value: String(period.id), label: period.title, subLabel: period.plan?.title || period.planReference || period.workLocation }))} onChange={value => patch(i, { batchId: value, title: planFor(value)?.title || '', plannedQuantity: '' })} /></label>
            {batch && <dl className="grid gap-x-4 gap-y-2 rounded-lg bg-emerald-50 p-3 text-sm sm:col-span-2 sm:grid-cols-2">
              <div><dt className="text-slate-600">Kế hoạch Xí nghiệp</dt><dd className="break-words font-semibold">{[sender, batch.plan?.title].filter(Boolean).join(' · ') || batch.planReference || 'Tạo trực tiếp'}</dd></div>
              <div><dt className="text-slate-600">Hạng mục / Địa điểm</dt><dd className="break-words font-semibold">{batch.job?.name || batch.title} · {batch.workLocation}</dd></div>
              <div><dt className="text-slate-600">Thời hạn kế hoạch</dt><dd>{displayDate(batch.startDate)}{batch.expectedEndDate && ` – ${displayDate(batch.expectedEndDate)}`}</dd></div>
              <div><dt className="text-slate-600">Khối lượng đợt / Còn lại</dt><dd>{batch.targetQuantity.toLocaleString('vi-VN')} / {batch.remainingQuantity.toLocaleString('vi-VN')} {batch.outputUnit}</dd></div>
            </dl>}
            <label className="min-w-0 text-sm">Nội dung giao<input aria-label={`Nội dung việc ${i + 1}`} className={input} disabled={!batch} maxLength={191} value={row.title} onChange={e => patch(i, { title: e.target.value })} /></label>
            <label className="min-w-0 text-sm">Khối lượng giao lần này{batch && ` (${batch.outputUnit})`}<input aria-label={`Khối lượng việc ${i + 1}`} className={input} disabled={!batch} type="number" min="0" step="any" value={row.plannedQuantity} onChange={e => patch(i, { plannedQuantity: e.target.value })} /></label>
            <label className="min-w-0 text-sm">Bắt đầu<input aria-label={`Bắt đầu việc ${i + 1}`} className={input} disabled={!batch} type="datetime-local" min={`${date}T00:00`} max={`${date}T23:59`} value={row.startAt} onChange={e => patch(i, { startAt: e.target.value })} /></label>
            <label className="min-w-0 text-sm">Kết thúc<input aria-label={`Kết thúc việc ${i + 1}`} className={input} disabled={!batch} type="datetime-local" min={row.startAt || `${date}T00:00`} max={`${date}T23:59`} value={row.endAt} onChange={e => patch(i, { endAt: e.target.value })} /></label>
            <label className="min-w-0 text-sm sm:col-span-2">Ghi chú<input aria-label={`Ghi chú việc ${i + 1}`} className={input} maxLength={2000} value={row.notes} onChange={e => patch(i, { notes: e.target.value })} /></label>
          </div>
          {items.length > 1 && <Button className="mt-2" variant="outline" size="sm" onClick={() => setItems(current => current.filter(item => item.clientRequestId !== row.clientRequestId))}>Bỏ việc này</Button>}
        </fieldset>;
      })}
      <Button variant="outline" disabled={!unit || items.length >= 20} onClick={() => setItems(current => [...current, newItem(current[current.length - 1]?.endAt)])}>Thêm việc</Button>
      {overlap && <p role="alert" className="text-sm text-rose-800">Nhóm dùng chung xe, tài xế. Chỉnh giờ bị trùng.</p>}
      {!overlap && !availabilityKey && <p className="text-sm text-slate-600">Chọn hạng mục và giờ để xem xe, tài xế còn trống.</p>}
      {availabilityKey && !current && <p role="status" className="text-sm text-slate-600">Đang kiểm tra xe và tài xế theo lịch…</p>}
      {refs && <section aria-label="Xe và nhân sự phân công" className="grid items-end gap-3 sm:grid-cols-2">
        <WorkAssetPicker key={unit} context={{ ...refs, assets, otherAssets: selectedAsset ? otherAssets : otherAssets.filter(compatible) }} assetKey={selectedAsset} otherKey={selectedOther} disabled={busy} onChange={(main, other) => { setAssetKey(main); setOtherKey(other); setError(''); }} />
        <label className="min-w-0 text-sm font-semibold">Tài xế<SearchableSelect appearance="form" className={input} ariaLabel="Tài xế giao nhiều việc" value={selectedDriver} emptyValue="" placeholder={drivers.length ? 'Tìm tên hoặc mã tài xế' : 'Không có tài xế còn trống'} options={peopleOptions(drivers)} onChange={setDriver} /></label>
        <label className="min-w-0 text-sm font-semibold">Đội trưởng quản lý<SearchableSelect appearance="form" className={input} ariaLabel="Đội trưởng quản lý" value={selectedLeader} emptyValue="" placeholder={leaders.length ? 'Chọn đội trưởng quản lý' : 'Đơn vị chưa có đội trưởng quản lý'} options={peopleOptions(leaders)} onChange={setLeader} /></label>
        {!assets.length && !otherAssets.length && <p className="text-sm text-slate-600 sm:col-span-2">Không có xe/MMTB phù hợp và còn trống trong khung giờ đã chọn.</p>}
      </section>}
    </fieldset>
  </Modal>;
}
