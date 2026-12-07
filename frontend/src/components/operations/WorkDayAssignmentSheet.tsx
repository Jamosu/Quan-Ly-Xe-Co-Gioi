import { useEffect, useState } from 'react';
import { PenLine } from 'lucide-react';
import { ATTACHED_FLEET_GROUP } from '../../config/fleetCatalogs';
import { oldestFleetDay, workBackdateDays } from '../../../../backend/src/common/utils/fleet-record-code';
import { fleetWorkApi, FleetWorkBatch, FleetWorkContext, FleetWorkEntry } from '../../api/fleetWorkApi';
import { apiErrorMessage } from '../../api/apiError';
import { validWorkDate } from '../../utils/workDateRange';
import { Button } from '../common/Button';
import { SearchableSelect } from '../common/SearchableSelect';
import { OperationSheet } from '../../pages/reports/OperationSheet';
import { RecordActions } from './RecordActions';
import { SheetRowActions } from './SheetRowActions';

const maxRows = 20;
const newItem = (workDate: string, startTime = '') => ({ clientRequestId: crypto.randomUUID(), batchId: '', title: '', workDate, startTime, endTime: '', plannedQuantity: '', notes: '' });
const assetKeyOf = (asset: FleetWorkContext['assets'][number]) => `${asset.type}:${asset.id}`;
const peopleOptions = (rows: FleetWorkContext['drivers']) => rows.map(person => ({ value: String(person.id), label: person.fullName, subLabel: person.empCode }));

export function WorkDayAssignmentSheet({ date: initialDate, unit: initialUnit, units, planId, batchId, onClose, onSaved }: {
  date: string; unit: string; units: FleetWorkContext['units']; planId?: number; batchId?: number; onClose: () => void; onSaved: (rows: FleetWorkEntry[]) => void;
}) {
  const earliest = oldestFleetDay(undefined, workBackdateDays);
  const [items, setItems] = useState(() => [newItem(initialDate < earliest ? earliest : initialDate)]);
  const [unit, setUnit] = useState(initialUnit || (units.length === 1 ? String(units[0].id) : ''));
  const [assetKey, setAssetKey] = useState(''), [otherKey, setOtherKey] = useState('');
  const [driver, setDriver] = useState(''), [leader, setLeader] = useState('');
  const [batches, setBatches] = useState<FleetWorkBatch[]>([]);
  const [planLoading, setPlanLoading] = useState(false), [planError, setPlanError] = useState('');
  const [availability, setAvailability] = useState<{ key: string; refs?: FleetWorkContext; error?: string }>({ key: '' });
  const [editingTitle, setEditingTitle] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');

  useEffect(() => {
    if (units.length === 1) setUnit(current => current || String(units[0].id));
  }, [units]);
  useEffect(() => {
    setBatches([]); setPlanError('');
    if (!unit) { setPlanLoading(false); return; }
    const controller = new AbortController();
    setPlanLoading(true);
    fleetWorkApi.batches(Number(unit), controller.signal, undefined, planId).then(rows => {
      if (controller.signal.aborted) return;
      const options = rows.filter(row => !row.closedAt && (!planId || row.planId === planId) && (!batchId || row.id === batchId));
      setBatches(options);
      if ((planId || batchId) && !options.length) setPlanError('Không có đợt đang mở trong phạm vi được cấp.');
      if ((planId || batchId) && options.length === 1) {
        const batch = options[0];
        setItems(current => current.map((row, index) => index === 0 && !row.batchId ? {
          ...row, batchId: String(batch.id), title: batch.title, notes: batch.notes || '',
        } : row));
      }
    }).catch(e => {
      if (!controller.signal.aborted) setPlanError(apiErrorMessage(e));
    }).finally(() => {
      if (!controller.signal.aborted) setPlanLoading(false);
    });
    return () => controller.abort();
  }, [unit, batchId, planId]);

  const planFor = (id: string) => batches.find(row => String(row.id) === id);
  const allWork = items.every(row => planFor(row.batchId) && row.title.trim());
  const dateIsInvalid = (value: string) => !!value && (!validWorkDate(value) || value < earliest);
  const dateError = items.some(row => row.workDate && !validWorkDate(row.workDate)) ? 'Nhập ngày làm việc hợp lệ.'
    : items.some(row => dateIsInvalid(row.workDate)) ? 'Ngày giao việc chỉ được lùi tối đa 7 ngày.' : '';
  const validPeriods = !dateError && items.every(row => row.workDate && row.startTime && row.endTime && row.startTime < row.endTime);
  const periods = items.map(row => ({ startAt: row.workDate + 'T' + row.startTime, endAt: row.workDate + 'T' + row.endTime }));
  const sortedPeriods = [...periods].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const overlap = validPeriods && sortedPeriods.some((row, i) => i > 0 && row.startAt < sortedPeriods[i - 1].endAt);
  const availabilityKey = unit && allWork && validPeriods && !overlap ? `${unit}|${periods.flatMap(row => [row.startAt, row.endAt]).join('|')}` : '';

  useEffect(() => {
    if (!availabilityKey) return;
    const controller = new AbortController();
    const [unitId, ...times] = availabilityKey.split('|');
    const requests = times.flatMap((time, i) => i % 2 ? [] : [fleetWorkApi.context({
      startAt: new Date(time + '+07:00').toISOString(), endAt: new Date(times[i + 1] + '+07:00').toISOString(), managementUnitId: Number(unitId), availableOnly: '1',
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
  const assets = refs?.assets.filter(asset => (!planId || asset.type === 'VEHICLE') && compatible(asset)) || [];
  const otherAssets = (refs?.otherAssets || []).filter(asset => !planId || asset.assetGroup === ATTACHED_FLEET_GROUP);
  const drivers = refs?.drivers || [];
  const leaders = refs?.teamLeaders || [];
  const selectedAsset = assets.some(asset => assetKeyOf(asset) === assetKey) ? assetKey : '';
  const selectedOther = otherAssets.some(asset => assetKeyOf(asset) === otherKey &&
    (selectedAsset || !planId && compatible(asset))) ? otherKey : '';
  const selectedDriver = drivers.some(person => String(person.id) === driver) ? driver : '';
  const selectedLeader = leaders.some(person => String(person.id) === leader) ? leader : leaders.length === 1 ? String(leaders[0].id) : '';
  const quantitiesReady = items.every(row => row.plannedQuantity !== '' && Number.isFinite(Number(row.plannedQuantity)) && Number(row.plannedQuantity) >= 0);
  const ready = !!(availabilityKey && (selectedAsset || !planId && selectedOther) && selectedDriver && selectedLeader && quantitiesReady);
  const patch = (index: number, changes: Partial<typeof items[number]>) => {
    setError('');
    setItems(current => current.map((row, i) => i === index ? { ...row, ...changes } : row));
  };
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      const [type, id] = (selectedAsset || selectedOther).split(':');
      onSaved(await fleetWorkApi.saveDay(items.map((row, index) => {
        const batch = planFor(row.batchId)!;
        const period = periods[index];
        return { clientRequestId: row.clientRequestId, notes: row.notes, title: row.title, batchId: batch.id, managementUnitId: Number(unit), vehicleId: type === 'VEHICLE' ? Number(id) : null, implementId: type === 'IMPLEMENT' ? Number(id) : null,
          driverEmployeeId: Number(selectedDriver), teamLeaderEmployeeId: Number(selectedLeader), jobId: batch.jobId, workLocation: batch.workLocation, outputUnit: batch.outputUnit,
          plannedQuantity: Number(row.plannedQuantity), startAt: new Date(period.startAt + '+07:00').toISOString(), endAt: new Date(period.endAt + '+07:00').toISOString(), supplementalAssetKey: selectedOther || null };
      })));
    } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };

  const changeDate = (index: number, workDate: string) => {
    if (planId) { patch(index, { workDate }); return; }
    setError('');
    setItems(current => current.map(row => ({ ...row, workDate })));
  };

  const columns = ['Ngày làm việc', 'Giờ bắt đầu', 'Giờ kết thúc', 'Nội dung giao', 'Xe/MMTB', 'Tài xế',
    'Đội trưởng quản lý', 'Đơn vị', 'Khối lượng', 'ĐVT', 'Ghi chú', 'Tác vụ'];
  const assetOptions = (rows: typeof assets) => rows.map(asset => ({
    value: assetKeyOf(asset), label: asset.name, subLabel: asset.code,
  }));
  return <section className="min-w-0 space-y-3">
    <header className="flex items-center gap-3">
      <RecordActions back={() => { if (!busy) onClose(); }} backLabel="Về bảng giao việc"
        save={{ label: 'Lưu phân công', disabled: !ready || busy, onClick: () => void save() }} />
      <h1 className="text-xl font-bold">{planId ? 'Giao công việc theo kế hoạch' : 'Thêm công việc trong ngày'}</h1>
    </header>
    {(error || planError || current?.error) && <p role="alert" className="text-rose-800">{error || planError || current?.error}</p>}
    <fieldset disabled={busy} className="min-w-0">
      <OperationSheet editable label="Bảng nhập giao việc" columns={columns} widths={[8, 5.5, 5.5, 15, 15, 10, 10, 7, 5, 3.5, 7, 6.25]}>
        {items.map((row, i) => {
          const batch = planFor(row.batchId);
          return <tr key={row.clientRequestId}>
            {(planId || i === 0) && <td rowSpan={planId ? undefined : items.length} data-invalid={dateIsInvalid(row.workDate)}>
              <input aria-label={planId ? `Ngày làm việc dòng ${i + 1}` : 'Ngày giao nhiều việc'} type="date" min={earliest}
                value={row.workDate} aria-invalid={dateIsInvalid(row.workDate)}
                onChange={event => changeDate(i, event.target.value)} />
            </td>}
            <td><input aria-label={`Bắt đầu việc ${i + 1}`} type="time" value={row.startTime}
              onChange={event => patch(i, { startTime: event.target.value })} /></td>
            <td><input aria-label={`Kết thúc việc ${i + 1}`} type="time" value={row.endTime}
              onChange={event => patch(i, { endTime: event.target.value })} /></td>
            <td>{editingTitle === row.clientRequestId ? <input autoFocus aria-label={'Nội dung việc ' + (i + 1)}
              maxLength={191} value={row.title} onBlur={() => setEditingTitle('')}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur(); } }}
              onChange={event => patch(i, { title: event.target.value })} /> : <div className="flex min-w-0 items-center">
              <SearchableSelect appearance="form" selectOnTab ariaLabel={'Đợt việc ' + (i + 1)} value={row.batchId} emptyValue=""
                disabled={!unit || planLoading} placeholder={planLoading ? 'Đang tải…' : 'Chọn nội dung giao'}
                options={batches.map(item => ({ value: String(item.id), label: String(item.id) === row.batchId ? row.title : item.title,
                  subLabel: planId ? item.workLocation : item.plan?.title || item.planReference || item.workLocation }))}
                onChange={value => patch(i, { batchId: value, title: planFor(value)?.title || '', notes: planFor(value)?.notes || '', plannedQuantity: '' })} />
              {batch && <Button type="button" variant="ghost" size="sm" className="mr-1 w-7 shrink-0 p-0" aria-label={'Sửa nội dung giao dòng ' + (i + 1)}
                title="Sửa nội dung giao" onClick={() => setEditingTitle(row.clientRequestId)} icon={<PenLine size={14} aria-hidden="true" />} />}
            </div>}</td>
            {i === 0 && <>
              <td rowSpan={items.length}>
                <SearchableSelect appearance="form" selectOnTab ariaLabel="Xe giao công việc" value={selectedAsset} emptyValue=""
                  disabled={!refs} placeholder="Chọn một xe" options={assetOptions(assets)} onChange={value => { setAssetKey(value); if (planId && !value) setOtherKey(''); }} />
                <div className="border-t border-slate-200">
                  <SearchableSelect appearance="form" selectOnTab ariaLabel={planId ? 'Thiết bị gắn/kéo theo xe' : 'Khác xe giao công việc'}
                    value={selectedOther} emptyValue="" disabled={!refs || !!planId && !selectedAsset}
                    placeholder={planId ? 'MMTB gắn/kéo (nếu có)' : 'Chọn thiết bị'} options={assetOptions(selectedAsset ? otherAssets : otherAssets.filter(compatible))} onChange={setOtherKey} />
                </div>
              </td>
              <td rowSpan={items.length}><SearchableSelect appearance="form" selectOnTab ariaLabel="Tài xế giao nhiều việc" value={selectedDriver} emptyValue=""
                disabled={!refs} placeholder="Chọn tài xế" options={peopleOptions(drivers)} onChange={setDriver} /></td>
              <td rowSpan={items.length}><SearchableSelect appearance="form" selectOnTab ariaLabel="Đội trưởng quản lý" value={selectedLeader} emptyValue=""
                disabled={!refs} placeholder="Chọn đội trưởng" options={peopleOptions(leaders)} onChange={setLeader} /></td>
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
    </fieldset>
    {dateError && <p role="alert" className="text-sm text-rose-800">{dateError}</p>}
    {overlap && <p role="alert" className="text-sm text-rose-800">Các dòng dùng chung xe và tài xế. Chỉnh giờ bị trùng.</p>}
    {availabilityKey && !current && <p role="status" className="text-sm text-slate-600">Đang kiểm tra xe và tài xế theo lịch…</p>}
    {!availabilityKey && !overlap && <p className="text-sm text-slate-600">Chọn hạng mục và giờ để xem xe, tài xế còn trống.</p>}
    {refs && !assets.length && !otherAssets.length && <p className="text-sm text-slate-600">Không có xe/MMTB phù hợp và còn trống trong khung giờ đã chọn.</p>}
    <Button type="button" variant="outline" disabled={busy || !unit || items.length >= maxRows}
      onClick={() => setItems(current => {
        const previous = current[current.length - 1];
        return [...current, newItem(previous.workDate, previous.endTime)];
      })}>Thêm dòng</Button>
  </section>;
}
