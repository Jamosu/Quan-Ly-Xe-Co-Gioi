import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Truck, Users } from 'lucide-react';
import { fleetWorkApi, type WorkResourceData } from '../../api/fleetWorkApi';
import { fleetLocalDay } from '../../../../backend/src/common/utils/fleet-record-code';
import { Button } from '../../components/common/Button';
import { DataTable } from '../../components/data-display/DataTable';
import { useAppStore } from '../../store/useAppStore';

type Slot = { start: string; end: string; title: string };
type PersonOrVehicle = { key: string; label: string; slots: Slot[]; allowedJobIds?: string[] };
type Row = { key: string; date: string; unit: string; start: string; end: string; job: string; asset: string; other: string; driver: string };
const clock = (date: string) => new Date(Date.parse(date) + 7 * 3600000).toISOString().slice(11, 16);
const driverKey = (id: number | string) => 'DRIVER:' + id;
export const dayKey = (date: string, unit: string) => date + '|' + unit;
const hours = (slot: Slot) => slot.start + '–' + slot.end;

export function dayResources(data: WorkResourceData) {
  const vehicles = new Map<string, PersonOrVehicle>();
  const drivers = new Map<string, PersonOrVehicle>();
  for (const asset of data.assets) {
    if (asset.type !== 'VEHICLE') continue;
    const key = 'VEHICLE:' + asset.id;
    vehicles.set(key, { key, label: asset.code + ' · ' + asset.name, slots: [], allowedJobIds: asset.allowedJobIds });
  }
  for (const person of data.drivers) {
    const key = driverKey(person.id);
    drivers.set(key, { key, label: person.empCode + ' · ' + person.fullName, slots: [] });
  }
  for (const assignment of data.assignments) {
    const keys = new Set([assignment.vehicleId ? 'VEHICLE:' + assignment.vehicleId : undefined,
      assignment.snapshotJson.supplementalAssetKey, driverKey(assignment.driverEmployeeId)]);
    for (const key of keys) {
      if (!key) continue;
      const item = vehicles.get(key) ?? drivers.get(key);
      if (item) for (const slot of assignment.schedules) item.slots.push({
        start: clock(slot.startAt), end: clock(slot.endAt), title: assignment.title,
      });
    }
  }
  return { vehicles, drivers };
}

type Day = ReturnType<typeof dayResources>;
export type State = { data?: Day; error?: boolean };
export function useAssignmentDays(enabled: boolean, date: string, unit: string, rows: Row[], saved: boolean) {
  const [revision, setRevision] = useState(0);
  const scope = useAppStore(s => JSON.stringify([s.currentUser?.id, s.selectedKLH, s.selectedRegion, s.selectedManagementUnit]));
  const keys = new Set<string>();
  if (enabled && date) {
    keys.add(dayKey(date, unit));
    if (!saved) for (const row of rows) if (row.unit && row.date && row.start && row.end && row.start < row.end) keys.add(dayKey(row.date, row.unit));
  }
  const signature = [...keys].sort().join(',');
  const [states, setStates] = useState<Record<string, State>>({});
  useEffect(() => {
    const refresh = () => setRevision(v => v + 1);
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, []);
  const cache = useMemo(() => new Map<string, State>(), [scope, saved, revision]);
  useEffect(() => {
    const controller = new AbortController();
    const requested = signature.split(',').filter(Boolean);
    for (const key of cache.keys()) if (!requested.includes(key)) cache.delete(key);
    setStates(Object.fromEntries(cache));
    for (const key of requested) {
      if (cache.has(key)) continue;
      const [day, id] = key.split('|');
      const start = new Date(day + 'T00:00:00+07:00');
      if (!Number.isFinite(+start)) continue;
      const publish = (state: State) => {
        if (controller.signal.aborted) return;
        if (state.data) cache.set(key, state);
        setStates(prev => ({ ...prev, [key]: state }));
      };
      fleetWorkApi.resources({ startAt: start.toISOString(), endAt: new Date(+start + 86400000).toISOString(),
        managementUnitId: id ? Number(id) : undefined }, controller.signal)
        .then(data => publish({ data: dayResources(data) })).catch(() => publish({ error: true }));
    }
    return () => controller.abort();
  }, [signature, cache]);
  return { states, revision };
}

const overlap = (a: Row, b: Row) => a.key !== b.key && a.date === b.date && a.start && a.end && b.start && b.end &&
  a.start < b.end && b.start < a.end;
function matches(row: Row, key: string) {
  return row.asset === key || row.other === key || driverKey(row.driver) === key;
}
export function conflictingRow(rows: Row[], row: Row) {
  return rows.findIndex(other => overlap(row, other) &&
    [row.asset, row.other, row.driver && driverKey(row.driver)].some(key => key && matches(other, key)));
}

type Option = { label: string; value: string; subLabel?: string };
export function scheduleOptions(options: Option[], driver: boolean, state: State | undefined, row: Row, rows: Row[]) {
  const items = driver ? state?.data?.drivers : state?.data?.vehicles;
  const available = new Set(options.map(o => o.value));
  const ordered = options.map(option => {
    const key = driver ? driverKey(option.value) : option.value;
    const drafts = rows.filter(other => other.key !== row.key && other.date === row.date && matches(other, key));
    const slots = items?.get(key)?.slots;
    const disabled = drafts.some(other => overlap(row, other));
    const label = slots?.length ? 'Đã giao ' + slots.map(hours).join(', ') : state?.error ? 'Chưa tải được lịch' :
      !items ? 'Đang tải lịch…' : items.has(key) ? 'Chưa giao' : '';
    const draft = drafts.length ? (disabled ? 'Trùng giờ' : 'Đang nhập') + ' dòng ' + drafts.map(d => rows.indexOf(d) + 1).join(', ') : '';
    return { ...option, disabled, rank: disabled ? 2 : slots?.length || drafts.length ? 1 : 0,
      subLabel: [option.subLabel, label, draft].filter(Boolean).join(' · ') };
  });
  // Only add back unavailable resources when their booking overlaps this row. Never enable a filtered choice.
  for (const item of items?.values() ?? []) {
    if (row.job && item.allowedJobIds?.length && !item.allowedJobIds.includes(row.job)) continue;
    const value = driver ? item.key.slice(7) : item.key;
    if (available.has(value) || !item.slots.some(slot => slot.start < row.end && row.start < slot.end)) continue;
    ordered.push({ label: item.label, value, disabled: true, rank: 2,
      subLabel: 'Đã giao ' + item.slots.map(hours).join(', ') + ' · Trùng giờ' });
  }
  return ordered.sort((a, b) => a.rank - b.rank);
}

export function AssignmentDay({ date, earliest, onChange, disabled, state, unitName }: {
  date: string; earliest: string; onChange: (value: string) => void; disabled: boolean; state?: State; unitName: string;
}) {
  const [expanded, setExpanded] = useState('');
  const today = fleetLocalDay();
  const tomorrow = fleetLocalDay(new Date(Date.now() + 86400000));
  const groups = [
    { key: 'assignedVehicles', title: 'Xe đã giao', icon: Truck, assigned: true, list: state?.data?.vehicles },
    { key: 'freeVehicles', title: 'Xe chưa giao', icon: Truck, assigned: false, list: state?.data?.vehicles },
    { key: 'assignedDrivers', title: 'Tài xế đã giao', icon: Users, assigned: true, list: state?.data?.drivers },
    { key: 'freeDrivers', title: 'Tài xế chưa giao', icon: Users, assigned: false, list: state?.data?.drivers },
  ].map(item => ({ ...item, rows: item.list && [...item.list.values()].filter(row => !!row.slots.length === item.assigned) }));
  const open = groups.find(item => item.key === expanded);
  return <section aria-label="Giao việc theo ngày" className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-sm font-semibold">Ngày làm việc
        <input type="date" min={earliest} disabled={disabled} value={date} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3"
          onChange={event => { if (event.target.value >= earliest) onChange(event.target.value); }} />
      </label>
      {[[today, 'Hôm nay'], [tomorrow, 'Ngày mai']].map(([day, label]) =>
        <Button key={day} type="button" variant={date === day ? 'primary' : 'outline'} disabled={disabled} onClick={() => onChange(day)}>{label}</Button>)}
      <span className="text-xs text-slate-600">{unitName} · Chỉ tính lịch đã lưu</span>
    </div>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {groups.map(({ key, title, icon: Icon, assigned, rows }) =>
        <button type="button" key={key} disabled={!rows} aria-expanded={expanded === key} onClick={() => setExpanded(expanded === key ? '' : key)}
          className={'flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition hover:shadow-sm aria-expanded:ring-2 aria-expanded:ring-current ' +
            (assigned ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900')}>
          <Icon size={18} className="hidden shrink-0 sm:block" />{title}
          <strong className="ml-auto text-xl tabular-nums">{rows?.length ?? '—'}</strong>
          <ChevronDown size={15} className={expanded === key ? 'rotate-180' : ''} />
        </button>)}
    </div>
    {state?.error && <p role="alert" className="text-sm text-red-700">Không tải được lịch ngày đã chọn. Dùng Làm mới ở đầu trang để thử lại.</p>}
    {open?.rows && <DataTable key={date + unitName + open.key} title={open.title} data={open.rows} useGlobalFilters={false} showExport={false} searchKeys={['label']} columns={[
      { key: 'label', title: open.icon === Truck ? 'Xe/MMTB' : 'Tài xế', render: row => row.label },
      ...(open.assigned ? [{ key: 'slots', title: 'Giờ và công việc', render: (row: PersonOrVehicle) =>
        <div>{row.slots.map((slot, i) => <p key={i}>{hours(slot)} · {slot.title}</p>)}</div> }] : []),
    ]} />}
  </section>;
}
