import { WorkLocationField } from './WorkLocationField';
import { useEffect, useRef, useState } from 'react';
import { PenLine } from 'lucide-react';
import { ATTACHED_FLEET_GROUP } from '../../config/fleetCatalogs';
import { oldestFleetDay, workBackdateDays, workDayAssignmentRowLimit } from '../../../../backend/src/common/utils/fleet-record-code';
import { planAssignmentRowLimit } from '../../../../backend/src/common/utils/work-plan-excel-columns';
import { fleetWorkApi, FleetWorkBatch, FleetWorkContext, FleetWorkEntry } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { validWorkDate } from '../../utils/workDateRange';
import { Button } from '../common/Button';
import { SearchableSelect } from '../common/SearchableSelect';
import { OperationSheet } from '../../pages/reports/OperationSheet';
import { RecordActions } from './RecordActions';
import { SheetRowActions } from './SheetRowActions';

const availabilityConcurrency = 6;
const newItem = (workDate: string, startTime = '') => ({
  clientRequestId: crypto.randomUUID(), batchId: '', workLocationId: undefined as string | undefined, proposeWorkLocation: false,
  title: '', workDate, startTime, endTime: '', assetKey: '', otherKey: '', driverId: '', leaderId: '', plannedQuantity: '', notes: '',
});
type WorkChoices = Pick<FleetWorkContext, 'assets' | 'otherAssets' | 'drivers' | 'teamLeaders'>;
type Reservations = { assetKey: string; otherKey: string; driverId: string };
const assetKeyOf = (asset: FleetWorkContext['assets'][number]) => `${asset.type}:${asset.id}`;
const peopleOptions = (rows: FleetWorkContext['drivers']) => rows.map(person => ({ value: String(person.id), label: person.fullName, subLabel: person.empCode }));
const personId = (person: FleetWorkContext['drivers'][number]) => person.id;
function commonOptions<T>(previous: T[], current: T[], getKey: (row: T) => string | number) {
  const keys = new Set(current.map(getKey));
  return previous.filter(row => keys.has(getKey(row)));
}

function useAvailability(keys: string[]) {
  const requests = useRef(new Map<string, AbortController>());
  const [results, setResults] = useState(new Map<string, { choices?: WorkChoices; error?: string }>());
  const signature = [...new Set(keys.filter(Boolean))].join(',');
  useEffect(() => () => {
    requests.current.forEach(controller => controller.abort());
    requests.current.clear();
  }, []);
  useEffect(() => {
    const wanted = new Set(signature ? signature.split(',') : []);
    const running = requests.current;
    for (const [key, controller] of running) {
      if (!wanted.has(key)) {
        controller.abort();
        running.delete(key);
      }
    }
    if ([...results.keys()].some(key => !wanted.has(key))) {
      setResults(previous => new Map([...previous].filter(([key]) => wanted.has(key))));
    }
    for (const key of wanted) {
      if (running.size >= availabilityConcurrency) break;
      if (results.has(key) || running.has(key)) continue;
      const controller = new AbortController();
      running.set(key, controller);
      const [unitId, start, end] = key.split('|');
      const startAt = new Date(start + '+07:00').toISOString(), endAt = new Date(end + '+07:00').toISOString();
      fleetWorkApi.context({ startAt, endAt, managementUnitId: Number(unitId), availableOnly: '1' }, controller.signal)
        .then(({ assets, otherAssets, drivers, teamLeaders }) => ({ choices: { assets, otherAssets, drivers, teamLeaders } }))
        .catch(error => ({ error: apiErrorMessage(error) }))
        .then(result => {
          if (controller.signal.aborted) return;
          running.delete(key);
          setResults(previous => new Map(previous).set(key, result));
        });
    }
  }, [signature, results]);
  return results;
}

function scheduleConflict(periods: { startAt: string; endAt: string; index: number }[], resources: Reservations[]) {
  const lastByResource = new Map<string, { endAt: string; index: number }>();
  for (const { startAt, endAt, index } of periods) {
    const { assetKey, otherKey, driverId } = resources[index];
    for (const key of new Set([assetKey, otherKey, driverId && 'DRIVER:' + driverId])) {
      if (!key) continue;
      const last = lastByResource.get(key);
      if (last && startAt < last.endAt) {
        const name = key.startsWith('DRIVER:') ? 'Tài xế' : 'Xe/MMTB';
        return `${name} trùng giờ giữa dòng ${Math.min(last.index, index) + 1} và dòng ${Math.max(last.index, index) + 1}.`;
      }
      lastByResource.set(key, { endAt, index });
    }
  }
  return '';
}

function BatchProgress({ batch }: { batch: FleetWorkBatch }) {
  const quantity = (value: number) => Number.isFinite(value)
    ? value.toLocaleString('vi-VN', { maximumFractionDigits: 6 }) + ' ' + batch.outputUnit : '—';
  return <div className="mt-1 whitespace-normal rounded-md bg-emerald-50 px-2 py-1 text-xs leading-5 tabular-nums text-slate-700">
    <span className="block">Tổng kế hoạch {quantity(batch.targetQuantity)}</span>
    <span className="block">Đã duyệt {quantity(batch.acceptedQuantity)}</span>
    <strong className="block text-emerald-800">Còn lại {quantity(batch.remainingQuantity)}</strong>
  </div>;
}

export function WorkDayAssignmentSheet({ date: initialDate, unit: initialUnit, units, planId, batchId, onClose, onSaved }: {
  date: string; unit: string; units: FleetWorkContext['units']; planId?: number; batchId?: number; onClose: () => void; onSaved: (rows: FleetWorkEntry[]) => void;
}) {
  const earliest = oldestFleetDay(undefined, workBackdateDays);
  const maxRows = planId ? planAssignmentRowLimit : workDayAssignmentRowLimit;
  const defaultDate = initialDate < earliest ? earliest : initialDate;
  const [items, setItems] = useState(() => planId ? [] : [newItem(defaultDate)]);
  const [unit, setUnit] = useState(initialUnit || (units.length === 1 ? String(units[0].id) : ''));
  const [assetKey, setAssetKey] = useState(''), [otherKey, setOtherKey] = useState('');
  const [driver, setDriver] = useState(''), [leader, setLeader] = useState('');
  const [batches, setBatches] = useState<FleetWorkBatch[]>([]);
  const [planLoading, setPlanLoading] = useState(!!planId), [planError, setPlanError] = useState('');
  const [editingTitle, setEditingTitle] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');

  useEffect(() => {
    if (units.length === 1) setUnit(current => current || String(units[0].id));
  }, [units]);
  useEffect(() => {
    setBatches([]); setPlanError('');
    if (planId) setItems([]);
    if (!unit) { setPlanLoading(false); return; }
    const controller = new AbortController();
    setPlanLoading(true);
    fleetWorkApi.batches({ managementUnitId: Number(unit), planId }, controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      const options = rows.filter(row => !row.closedAt && (planId
        ? row.planId === planId && row.displayStatus !== 'COMPLETED'
        : !batchId || row.id === batchId));
      const fromBatch = (batch: FleetWorkBatch) => ({ batchId: String(batch.id), title: batch.title, notes: batch.notes || '' });
      if (planId) {
        options.sort((a, b) => a.id - b.id);
        setItems(options.map(batch => ({ ...newItem(defaultDate), ...fromBatch(batch) })));
      } else if (batchId && options.length === 1) {
        setItems(current => current.map((row, index) => index === 0 && !row.batchId ? { ...row, ...fromBatch(options[0]) } : row));
      } else if (batchId && !options.length) {
        setPlanError('Không có đợt đang mở trong phạm vi được cấp.');
      }
      setBatches(options);
    }).catch(e => {
      if (!controller.signal.aborted) setPlanError(apiErrorMessage(e));
    }).finally(() => {
      if (!controller.signal.aborted) setPlanLoading(false);
    });
    return () => controller.abort();
  }, [unit, batchId, planId, defaultDate]);

  const planFor = (id: string) => batches.find(row => String(row.id) === id);
  const allWork = items.length > 0 && items.every(row => planFor(row.batchId) && row.title.trim());
  const periods = items.map((row, index) => ({ index, startAt: row.workDate + 'T' + row.startTime, endAt: row.workDate + 'T' + row.endTime }));
  const selected = periods.filter(({ index }) => !planId || items[index].startTime || items[index].endTime || items[index].plannedQuantity);
  const tooManyRows = selected.length > maxRows;
  const dateIsInvalid = (value: string) => !!value && (!validWorkDate(value) || value < earliest);
  const dateError = selected.some(({ index }) => items[index].workDate && !validWorkDate(items[index].workDate)) ? 'Nhập ngày làm việc hợp lệ.'
    : selected.some(({ index }) => dateIsInvalid(items[index].workDate)) ? 'Ngày giao việc chỉ được lùi tối đa 7 ngày.' : '';
  const timeErrors = items.map(row => !!row.startTime && !!row.endTime && row.endTime <= row.startTime);
  const invalidRows = timeErrors.flatMap((invalid, i) => invalid ? [i + 1] : []);
  const valid = items.map((row, i) => !!row.workDate && !dateIsInvalid(row.workDate) && !!row.startTime && !!row.endTime && !timeErrors[i]);
  const validPeriods = selected.length > 0 && selected.every(({ index }) => valid[index]);
  const sortedPeriods = selected.filter(({ index }) => valid[index]).sort((a, b) => a.startAt.localeCompare(b.startAt));
  const sharedOverlap = !planId && validPeriods && sortedPeriods.some((row, i) => i > 0 && row.startAt < sortedPeriods[i - 1].endAt);
  const keys = periods.map(({ index, startAt, endAt }) => unit && valid[index] &&
    (planId ? planFor(items[index].batchId) : allWork && validPeriods && !sharedOverlap && !tooManyRows)
    ? `${unit}|${startAt}|${endAt}` : '');
  const availability = useAvailability(keys);
  const loading = keys.some(key => key && !availability.has(key));
  const availabilityError = keys.map(key => availability.get(key)?.error).find(Boolean);
  let shared: WorkChoices | undefined;
  if (!planId && !loading && !availabilityError) {
    for (const key of keys) {
      const choices = availability.get(key)?.choices;
      if (!choices) continue;
      shared = shared ? { ...shared,
        assets: commonOptions(shared.assets, choices.assets, assetKeyOf),
        otherAssets: commonOptions(shared.otherAssets || [], choices.otherAssets || [], assetKeyOf),
        drivers: commonOptions(shared.drivers, choices.drivers, personId),
      } : choices;
    }
  }
  const jobIds = items.map(row => planFor(row.batchId)?.jobId);
  const resources = items.map((row, index) => {
    const choices = planId ? availability.get(keys[index])?.choices : shared;
    const wanted = planId ? row : { assetKey, otherKey, driverId: driver, leaderId: leader };
    const jobs = planId ? [jobIds[index]] : jobIds;
    const compatible = (asset: FleetWorkContext['assets'][number]) => !asset.allowedJobIds.length ||
      jobs.every(id => id && asset.allowedJobIds.includes(id));
    const assets = choices?.assets.filter(asset => (!planId || asset.type === 'VEHICLE') && compatible(asset)) || [];
    const selectedAsset = assets.some(asset => assetKeyOf(asset) === wanted.assetKey) ? wanted.assetKey : '';
    const otherAssets = (choices?.otherAssets || []).filter(asset => planId ? asset.assetGroup === ATTACHED_FLEET_GROUP
      : !!selectedAsset || compatible(asset));
    const selectedOther = (!planId || selectedAsset) && otherAssets.some(asset => assetKeyOf(asset) === wanted.otherKey) ? wanted.otherKey : '';
    const drivers = choices?.drivers || [];
    const leaders = choices?.teamLeaders || [];
    return { loaded: !!choices, assets, otherAssets, drivers, leaders, assetKey: selectedAsset, otherKey: selectedOther,
      driverId: drivers.some(person => String(person.id) === wanted.driverId) ? wanted.driverId : '',
      leaderId: leaders.some(person => String(person.id) === wanted.leaderId) ? wanted.leaderId : leaders.length === 1 ? String(leaders[0].id) : '',
    };
  });
  const conflict = planId ? scheduleConflict(sortedPeriods, resources) : '';
  const ready = validPeriods && !tooManyRows && !conflict && selected.every(({ index }) => {
    const row = items[index], choice = resources[index];
    return row.plannedQuantity !== '' && Number.isFinite(Number(row.plannedQuantity)) && Number(row.plannedQuantity) >= 0 &&
      (choice.assetKey || !planId && choice.otherKey) && choice.driverId && choice.leaderId;
  });
  const patch = (index: number, changes: Partial<typeof items[number]>) => {
    setError('');
    setItems(current => current.map((row, i) => i === index ? { ...row, ...(changes.batchId !== undefined ? { workLocationId: undefined, proposeWorkLocation: false } : {}), ...changes } : row));
  };
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      onSaved(await fleetWorkApi.saveDay(selected.map(period => {
        const { index } = period;
        const row = items[index];
        const batch = planFor(row.batchId)!;
        const choice = resources[index];
        const [type, id] = (choice.assetKey || choice.otherKey).split(':');
        return { clientRequestId: row.clientRequestId, notes: row.notes, title: batch.planId ? batch.title : row.title, batchId: batch.id, managementUnitId: Number(unit), vehicleId: type === 'VEHICLE' ? Number(id) : null, implementId: type === 'IMPLEMENT' ? Number(id) : null,
          driverEmployeeId: Number(choice.driverId), teamLeaderEmployeeId: Number(choice.leaderId), jobId: batch.jobId, workLocation: batch.workLocation, workLocationId: row.workLocationId || batch.workLocationId || undefined, proposeWorkLocation: row.proposeWorkLocation, outputUnit: batch.outputUnit,
          plannedQuantity: Number(row.plannedQuantity), startAt: new Date(period.startAt + '+07:00').toISOString(), endAt: new Date(period.endAt + '+07:00').toISOString(), supplementalAssetKey: choice.otherKey || null };
      })));
    } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };

  const changeDate = (index: number, workDate: string) => {
    if (planId) { patch(index, { workDate }); return; }
    setError('');
    setItems(current => current.map(row => ({ ...row, workDate })));
  };

  const columns = ['Ngày làm việc', 'Giờ bắt đầu', 'Giờ kết thúc', 'Nội dung giao', 'Lô/thửa', 'Xe/MMTB', 'Tài xế',
    'Đội trưởng quản lý', 'Đơn vị', 'Khối lượng giao', 'ĐVT', 'Ghi chú', 'Tác vụ'];
  const assetOptions = (rows: WorkChoices['assets']) => rows.map(asset => ({
    value: assetKeyOf(asset), label: asset.name, subLabel: asset.code,
  }));
  return <section className="min-w-0 space-y-3">
    <header className="flex items-center gap-3">
      <RecordActions back={() => { if (!busy) onClose(); }} backLabel="Về bảng giao việc"
        save={{ label: 'Lưu phân công', disabled: !ready || busy, onClick: () => void save() }} />
      <h1 className="text-xl font-bold">{planId ? 'Giao công việc theo kế hoạch' : 'Thêm công việc trong ngày'}</h1>
    </header>
    {(error || planError || availabilityError) && <p role="alert" className="text-rose-800">{error || planError || availabilityError}</p>}
    {busy && <p role="status" className="text-sm text-slate-600">Đang lưu {selected.length} dòng phân công…</p>}
    {planId && planLoading && <p role="status" className="text-sm text-slate-600">Đang tải hạng mục kế hoạch…</p>}
    {planId && !planLoading && !planError && !items.length && <p role="status" className="text-sm text-slate-600">Kế hoạch không còn hạng mục có thể giao việc.</p>}
    {invalidRows.length > 0 && <p id="assignment-time-error" role="alert" className="text-sm text-rose-800">
      Dòng {invalidRows.join(', ')} cần có giờ kết thúc sau giờ bắt đầu trong cùng ngày.
    </p>}
    {items.length > 0 && <fieldset disabled={busy} className="min-w-0">
      <OperationSheet editable label="Bảng nhập giao việc" columns={columns} widths={[8, 5.5, 5.5, 15, 14, 15, 10, 10, 7, 5, 3.5, 7, 6.25]}>
        {items.map((row, i) => {
          const batch = planFor(row.batchId);
          const choice = resources[i];
          const resourceSpan = planId ? undefined : items.length;
          return <tr key={row.clientRequestId}>
            {(planId || i === 0) && <td rowSpan={planId ? undefined : items.length} data-invalid={dateIsInvalid(row.workDate)}>
              <input aria-label={planId ? `Ngày làm việc dòng ${i + 1}` : 'Ngày giao nhiều việc'} type="date" min={earliest}
                value={row.workDate} aria-invalid={dateIsInvalid(row.workDate)}
                onChange={event => changeDate(i, event.target.value)} />
            </td>}
            <td><input aria-label={`Bắt đầu việc ${i + 1}`} type="time" value={row.startTime}
              onChange={event => patch(i, { startTime: event.target.value })} /></td>
            <td data-invalid={timeErrors[i]}><input aria-label={`Kết thúc việc ${i + 1}`} type="time" value={row.endTime}
              aria-invalid={timeErrors[i]} aria-describedby={timeErrors[i] ? 'assignment-time-error' : undefined}
              onChange={event => patch(i, { endTime: event.target.value })} /></td>
            <td className={planId ? 'operation-sheet-value' : undefined}>
              {planId ? <span>{batch?.title}</span> : editingTitle === row.clientRequestId ? <input autoFocus aria-label={'Nội dung việc ' + (i + 1)}
              maxLength={191} value={row.title} onBlur={() => setEditingTitle('')}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur(); } }}
              onChange={event => patch(i, { title: event.target.value })} /> : <div className="flex min-w-0 items-center">
              <SearchableSelect appearance="form" selectOnTab ariaLabel={'Đợt việc ' + (i + 1)} value={row.batchId} emptyValue=""
                disabled={!unit || planLoading} placeholder={planLoading ? 'Đang tải…' : 'Chọn nội dung giao'}
                options={batches.map(item => ({ value: String(item.id), label: String(item.id) === row.batchId ? row.title : item.title,
                  subLabel: item.plan?.title || item.planReference || item.workLocation }))}
                onChange={value => patch(i, { batchId: value, title: planFor(value)?.title || '', notes: planFor(value)?.notes || '', plannedQuantity: '' })} />
              {batch && !batch.planId && <Button type="button" variant="ghost" size="sm" className="mr-1 w-7 shrink-0 p-0" aria-label={'Sửa nội dung giao dòng ' + (i + 1)}
                title="Sửa nội dung giao" onClick={() => setEditingTitle(row.clientRequestId)} icon={<PenLine size={14} aria-hidden="true" />} />}
            </div>}
              {batch && <BatchProgress batch={batch} />}
            </td>
            <td data-field="workLocation" className="operation-sheet-value">
              {batch && !planId && !batch.planId && !batch.workLocationId ? <WorkLocationField label={`Vị trí công việc dòng ${i + 1}`} unitId={Number(unit)} value={batch.workLocation} locationId={row.workLocationId} propose={row.proposeWorkLocation} disabled={busy} onChange={(_value, ref) => patch(i, { workLocationId: ref.workLocationId || undefined, proposeWorkLocation: !!ref.proposeWorkLocation })} /> : batch?.workLocation || '—'}
            </td>
            {(planId || i === 0) && <>
              <td rowSpan={resourceSpan}>
                <SearchableSelect appearance="form" selectOnTab ariaLabel={planId ? `Xe/MMTB dòng ${i + 1}` : 'Xe giao công việc'} value={choice.assetKey} emptyValue=""
                  disabled={!choice.loaded} placeholder="Chọn một xe" options={assetOptions(choice.assets)}
                  onChange={value => planId ? patch(i, { assetKey: value, otherKey: value ? row.otherKey : '' }) : setAssetKey(value)} />
                <div className="border-t border-slate-200">
                  <SearchableSelect appearance="form" selectOnTab ariaLabel={planId ? `Thiết bị gắn/kéo dòng ${i + 1}` : 'Khác xe giao công việc'}
                    value={choice.otherKey} emptyValue="" disabled={!choice.loaded || !!planId && !choice.assetKey}
                    placeholder={planId ? 'MMTB gắn/kéo (nếu có)' : 'Chọn thiết bị'} options={assetOptions(choice.otherAssets)}
                    onChange={value => planId ? patch(i, { otherKey: value }) : setOtherKey(value)} />
                </div>
              </td>
              <td rowSpan={resourceSpan}>
                <SearchableSelect appearance="form" selectOnTab ariaLabel={planId ? `Tài xế dòng ${i + 1}` : 'Tài xế giao nhiều việc'}
                  value={choice.driverId} emptyValue="" disabled={!choice.loaded} placeholder="Chọn tài xế"
                  options={peopleOptions(choice.drivers)} onChange={value => planId ? patch(i, { driverId: value }) : setDriver(value)} />
              </td>
              <td rowSpan={resourceSpan}>
                <SearchableSelect appearance="form" selectOnTab ariaLabel={planId ? `Đội trưởng quản lý dòng ${i + 1}` : 'Đội trưởng quản lý'}
                  value={choice.leaderId} emptyValue="" disabled={!choice.loaded} placeholder="Chọn đội trưởng"
                  options={peopleOptions(choice.leaders)} onChange={value => planId ? patch(i, { leaderId: value }) : setLeader(value)} />
              </td>
            </>}
            {i === 0 && <>
              {planId ? <td rowSpan={items.length} className="operation-sheet-value">{units.find(item => String(item.id) === unit)?.name || '—'}</td> :
                <td rowSpan={items.length}><SearchableSelect appearance="form" selectOnTab ariaLabel="Đơn vị giao nhiều việc" value={unit} emptyValue=""
                  placeholder="Chọn đơn vị" options={units.map(row => ({ value: String(row.id), label: row.name }))}
                  onChange={value => { setUnit(value); setItems([newItem(row.workDate || initialDate)]); setAssetKey(''); setOtherKey(''); setDriver(''); setLeader(''); setError(''); }} /></td>}
            </>}
            <td><input aria-label={`Khối lượng việc ${i + 1}`} type="number" disabled={!batch} min="0" step="any" value={row.plannedQuantity}
              onChange={event => patch(i, { plannedQuantity: event.target.value })} /></td>
            <td className="operation-sheet-value">{batch?.outputUnit || '—'}</td>
            <td><input aria-label={`Ghi chú việc ${i + 1}`} maxLength={2000} value={row.notes} onChange={event => patch(i, { notes: event.target.value })} /></td>
            <td><SheetRowActions number={i + 1} copyTitle="Sao chép dòng và nhập giờ kết thúc mới"
              onCopy={batch && items.length < maxRows ? () => {
                const copied = { ...row, clientRequestId: crypto.randomUUID(), startTime: row.endTime, endTime: '' };
                setError('');
                setItems(current => [...current.slice(0, i + 1), copied, ...current.slice(i + 1)]);
              } : undefined}
              onDelete={items.length > 1 ? () => {
                setError('');
                setItems(current => current.filter(item => item.clientRequestId !== row.clientRequestId));
              } : undefined} /></td>
          </tr>;
        })}
      </OperationSheet>
    </fieldset>}
    {dateError && <p role="alert" className="text-sm text-rose-800">{dateError}</p>}
    {tooManyRows && <p role="alert" className="text-sm text-rose-800">Mỗi lần lưu tối đa {maxRows} dòng. Bỏ các dòng chưa cần giao khỏi bảng nhập để tiếp tục.</p>}
    {(conflict || sharedOverlap) && <p role="alert" className="text-sm text-rose-800">{conflict || 'Các dòng dùng chung xe và tài xế. Chỉnh giờ bị trùng.'}</p>}
    {loading && <p role="status" className="text-sm text-slate-600">Đang kiểm tra xe và tài xế theo lịch…</p>}
    {items.length > 0 && !invalidRows.length && (planId || !keys.some(Boolean)) && !sharedOverlap && !tooManyRows && <p className="text-sm text-slate-600">
      {planId ? <>Nhập giờ bắt đầu và kết thúc từng dòng để chọn xe, tài xế. Để trống giờ và khối lượng ở dòng chưa giao.
        {selected.length > 0 && <> Đã chọn {selected.length}/{items.length} dòng.</>}
        {selected.some(({ index }) => !valid[index]) && ' Kiểm tra ngày và giờ từng dòng. Giờ kết thúc phải sau giờ bắt đầu.'}</> : 'Chọn hạng mục và giờ để xem xe, tài xế còn trống.'}
    </p>}
    {resources.some(row => row.loaded && !row.assets.length && (planId || !row.otherAssets.length)) &&
      <p className="text-sm text-slate-600">Có dòng chưa có xe/MMTB phù hợp và còn trống trong khung giờ đã chọn.</p>}
    {!planId && <Button type="button" variant="outline" disabled={busy || !unit || items.length >= maxRows}
      onClick={() => setItems(current => {
        const previous = current[current.length - 1];
        return [...current, newItem(previous.workDate, previous.endTime)];
      })}>Thêm dòng</Button>}
  </section>;
}
