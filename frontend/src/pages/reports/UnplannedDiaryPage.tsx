import { workJobOptions } from '../../components/operations/workJobOptions';
import { AssignmentDay, conflictingRow, dayKey, scheduleOptions, useAssignmentDays, type State as DayState } from './AssignmentDay';
import { WorkLocationField } from '../../components/operations/WorkLocationField';
import { fuelQuotaForMeter, vehicleFuelMeter } from '../../../../backend/src/common/utils/fuel-quota-meter';
import { WorkUnitSelect } from '../../components/operations/WorkUnitSelect';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiErrorMessage, apiFileErrorMessage } from '../../api/apiError';
import { Download, Upload } from 'lucide-react';
import { dailyReportsApi, type DailyContext, type DailyEntry } from '../../api/dailyReportsApi';
import { fleetWorkApi, type FleetWorkContext, type FleetWorkEntry, type FleetWorkSave, type WorkAsset } from '../../api/fleetWorkApi';
import { fleetOperationsApi, type MeterChange } from '../../api/fleetOperationsApi';
import { RecordActions } from '../../components/operations/RecordActions';
import { SheetRowActions } from '../../components/operations/SheetRowActions';
import { Button } from '../../components/common/Button';
import { SelectText } from '../../components/common/SelectText';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { canUseScreen } from '../../store/usePermissions';
import { fleetLocalDay, oldestFleetDay, workBackdateDays } from '../../../../backend/src/common/utils/fleet-record-code';
import { OperationSheet } from './OperationSheet';
import { DISPATCH_REPORT_FIELDS } from '../../utils/dispatchOrderReport';
import { assignmentFields, diaryMeasurementFields } from './operationRecordFields';
import { OutsideWorkImport } from './OutsideWorkImport';

const reportPath = '/nhap-bao-cao-ngay';
const workPath = '/giao-cong-viec';
const empty: FleetWorkContext = { units: [], jobs: [], assets: [], drivers: [] };
const maxRows = 20;
const formId = 'unplanned-work-form';
type SavedRow = { work: FleetWorkEntry; diary?: DailyEntry };
type ReportChoices = { assets?: DailyContext['assets']; key: string; meters: MeterChange[]; fences: NonNullable<DailyContext['workFences']>; error?: string };

const fieldGroups = DISPATCH_REPORT_FIELDS.map(field => field.group);
const worksheet = ['STT', ...DISPATCH_REPORT_FIELDS.map(field => field.label)];
const reportWidth = [3, 8.5, 11, 7, 10, 10, 10, 8, 12, 6, 6, 7, 4.5, 7, 6.5, 6.5, 7, 7, 7, 11];
const resultWidth = [2.5, 6.5, 8, 6.5, 7.5, 7.5, 7.5, 6.5, 8.5, 4.5, 4.5, 5, 3.5, 5, 5, 5, 5.5, 5.5, 5.5, 8];
const scheduleColumns = ['Giờ bắt đầu', 'Giờ kết thúc', 'Đơn vị'];
const directGroups = ['', fieldGroups[0], ...scheduleColumns.map(() => fieldGroups[0]), ...fieldGroups.slice(1), 'Thông tin bổ sung'];
const scheduleWidths = [7, 7, 12];
const detailsColumns = ['Khác xe', 'Loại đồng hồ', 'Đồng hồ áp dụng', 'Ranh giới vị trí làm việc', 'Nguyên nhân nhập bù', 'Ghi chú công việc'];
const detailsWidths = [13, 8, 12, 13, 14, 14];
const resultIds = ['ID công việc', 'ID nhật ký'];

function UnplannedSheetHead({ extra, editing = false }: { extra: readonly string[]; editing?: boolean }) {
  const single = (index: number) => <th key={index} scope="col" rowSpan={3}>{worksheet[index]}</th>;
  return <thead className="sheet-group-head">
    <tr>
      {single(0)}{single(1)}
      {editing && scheduleColumns.map(heading => <th key={heading} scope="col" rowSpan={3}>{heading}</th>)}
      {single(2)}{single(3)}
      {[4, 5, 6, 7, 8].map(single)}
      <th scope="colgroup" colSpan={2}>Chỉ số đồng hồ giờ/km</th>{single(11)}
      <th scope="colgroup" colSpan={4}>Năng suất hoạt động</th>
      <th scope="colgroup" colSpan={3}>Quản trị nhiên liệu</th>{single(19)}
      <th scope="colgroup" colSpan={extra.length}>Thông tin bổ sung</th>
    </tr>
    <tr>
      <th scope="col" rowSpan={2}>Bắt đầu</th><th scope="col" rowSpan={2}>Kết thúc</th>
      {[12, 13, 14, 15].map(index => <th key={index} scope="col" rowSpan={2}>{worksheet[index]}</th>)}
      <th scope="colgroup" colSpan={2}>Định mức nhiên liệu tiêu hao (l)</th>
      <th scope="col" rowSpan={2}>{worksheet[18]}</th>
      {extra.map(heading => <th key={heading} scope="col" rowSpan={2}>{heading}</th>)}
    </tr>
    <tr><th scope="col">Định mức l/h hoặc l/km</th><th scope="col">Tiêu hao theo định mức</th></tr>
  </thead>;
}

function savedReportCells(work: FleetWorkEntry, diary: DailyEntry, index: number) {
  const value = diary.valuesJson;
  const assignment = Object.fromEntries(assignmentFields(work, false));
  const measurements = Object.fromEntries(diaryMeasurementFields(diary));
  const cells = [index, String(assignment['Ngày làm việc']), value.equipmentName ?? work.snapshotJson.assetName,
    value.equipmentCode ?? work.snapshotJson.assetCode, value.operatorName ?? work.snapshotJson.driverName,
    value.teamLeaderName ?? work.snapshotJson.teamLeaderName, value.workLocation ?? work.workLocation,
    value.jobCode ?? work.snapshotJson.jobCode, value.assignmentTitle ?? work.title, value.meterStart, value.meterEnd,
    value.operatingTotal, value.outputUnit, value.actualOutput, measurements['Giờ làm thực tế'], value.idleHours, value.fuelRate,
    value.standardFuel, value.receivedFuel, value.notes, assignment['Bắt đầu'], assignment['Kết thúc'], assignment['Đơn vị'],
    assignment['Khác xe'], measurements['Loại đồng hồ'], measurements['Đồng hồ áp dụng'],
    measurements['Ranh giới vị trí làm việc'], value.lateEntryReason, work.notes, work.displayCode, diary.displayCode];
  return cells.map((cell, index) => <td className="operation-sheet-value" key={index}>{cell || cell === 0 ? cell : '—'}</td>);
}
const metrics = [
  ['actualOutput', 'Khối lượng thực tế'], ['receivedFuel', 'Nhiên liệu nhận (lít)'],
  ['meterStart', 'Đồng hồ đầu'], ['meterEnd', 'Đồng hồ cuối'],
  ['idleHours', 'Giờ ngừng'], ['actualHours', 'Giờ làm thực tế'], ['fuelRate', 'Định mức nếu chưa có'],
] as const;
type Metric = typeof metrics[number][0];

const newRow = (date: string, unit = '', assignOnly = false) => ({
  key: crypto.randomUUID(), date, unit, start: '07:00', end: assignOnly ? '17:00' : '08:00',
  title: '', location: '', workLocationId: undefined as string | undefined, proposeWorkLocation: false, outputUnit: '', job: '', asset: '', other: '', driver: '', leader: '', planned: '', notes: '',
  meterChangeId: '', workFenceId: '', lateEntryReason: '', diaryNotes: '',
  meterType: 'HOURS' as 'HOURS' | 'KM',
  actualOutput: '', receivedFuel: '', meterStart: '', meterEnd: '', idleHours: '', actualHours: '', fuelRate: '',
  availability: undefined as { key: string; refs?: FleetWorkContext; error?: string } | undefined,
});
type Row = ReturnType<typeof newRow>;
const hasWorkContent = (row: Row) => [row.title, row.location, row.outputUnit, row.job, row.asset, row.other, row.driver, row.leader, row.planned, row.notes].some(value => value.trim());
const hasWorkInput = (row: Row) => !!row.start || !!row.end || hasWorkContent(row);
const blankWorkRow = (unit: string, date: string): Row => ({ ...newRow(date, unit, true), start: '', end: '' });
const initialWorkRows = (date: string, unit: string, assignOnly: boolean) => [newRow(date, unit, assignOnly), ...(assignOnly ? Array.from({ length: 4 }, () => blankWorkRow(unit, date)) : [])];
const padWorkRows = (rows: Row[], unit: string, assignOnly: boolean, date: string) => [...rows, ...(assignOnly ? Array.from({ length: Math.max(0, 5 - rows.length) }, () => blankWorkRow(unit, date)) : [])];

type Update = (id: string, changes: Partial<Row>) => void;

const resourceKey = (row: Row) => row.unit + '|' + row.date + '|' + row.start + '|' + row.end;
const assetKey = (asset: WorkAsset) => asset.type + ':' + asset.id;
const peopleOptions = (rows: FleetWorkContext['drivers']) => rows.map(person => ({ value: String(person.id), label: person.fullName, subLabel: person.empCode }));
const assetOptions = (rows: WorkAsset[]) => rows.map(asset => ({ value: assetKey(asset), label: asset.code + ' · ' + asset.name }));
const validPeriod = (row: Row, earliest: string, latest?: string) =>
  row.date >= earliest && (!latest || row.date <= latest) && !!row.start && !!row.end && row.start < row.end;
const compatible = (asset: WorkAsset, job: string) => !job || !asset.allowedJobIds.length || asset.allowedJobIds.includes(job);

function choices(row: Row) {
  const current = row.availability?.key === resourceKey(row) ? row.availability : undefined;
  const refs = current?.refs ?? empty;
  const assets = refs.assets.filter(asset => compatible(asset, row.job));
  const main = assets.find(asset => assetKey(asset) === row.asset);
  const others = (refs.otherAssets ?? []).filter(asset => main || compatible(asset, row.job));
  const other = others.find(asset => assetKey(asset) === row.other);
  return { current, refs, assets, main, others, other };
}

function WorkEntryRow({ row, rows, dayState, revision, index, options, assignOnly, earliest, latest, columnCount, copy, remove, update }: {
  rows: Row[]; dayState?: DayState; revision: number;
  row: Row; index: number; options: FleetWorkContext; assignOnly: boolean; earliest: string; latest?: string;
  columnCount: number; copy?: () => void; remove?: () => void; update: Update;
}) {
  const { key, unit, date, start, end } = row;
  const required = !assignOnly || index === 1 || hasWorkInput(row);
  const queryKey = resourceKey(row);
  const valid = validPeriod(row, earliest, latest);
  useEffect(() => {
    if (!unit || !valid) return;
    const controller = new AbortController();
    fleetWorkApi.context({ managementUnitId: Number(unit), startAt: date + 'T' + start + ':00+07:00',
      endAt: date + 'T' + end + ':00+07:00', availableOnly: '1' }, controller.signal)
      .then(refs => { if (!controller.signal.aborted) update(key, { availability: { key: queryKey, refs } }); })
      .catch(error => { if (!controller.signal.aborted) update(key, { availability: { key: queryKey, error: apiErrorMessage(error) } }); });
    return () => controller.abort();
  }, [key, unit, date, start, end, queryKey, valid, update, revision]);

  const { current, refs, assets, main, others, other } = choices(row);
  const equipment = main ?? other;
  const selectedKey = equipment ? assetKey(equipment) : '';
  const vehicleId = equipment?.type === 'VEHICLE' ? equipment.id : undefined;
  const reportKey = unit + '|' + date + '|' + selectedKey;
  const [reportChoices, setReportChoices] = useState<ReportChoices | null>(null);
  useEffect(() => {
    if (assignOnly || !unit || !selectedKey) return;
    const controller = new AbortController();
    void Promise.allSettled([
      fleetOperationsApi.meters(date, Number(unit), selectedKey, controller.signal),
      dailyReportsApi.context(date, Number(unit), controller.signal),
    ]).then(([meters, context]) => {
      if (controller.signal.aborted) return;
      setReportChoices({
        key: reportKey, assets: context.status === 'fulfilled' ? context.value?.assets : [],
        meters: meters.status === 'fulfilled' ? meters.value : [],
        fences: vehicleId && context.status === 'fulfilled' ? (context.value?.workFences || []).filter(fence => fence.vehicleIds.includes(vehicleId)) : [],
        error: meters.status === 'rejected' ? apiErrorMessage(meters.reason) : context.status === 'rejected' ? apiErrorMessage(context.reason) : undefined,
      });
      if (context.status === 'fulfilled') {
        const asset = context.value?.assets.find(asset => `${asset.type}:${asset.id}` === selectedKey);
        const meterType = vehicleFuelMeter(asset, row.meterType);
        update(key, { meterType, fuelRate: String(fuelQuotaForMeter(asset, meterType) ?? '') });
      }
    });
    return () => controller.abort();
  }, [assignOnly, date, reportKey, selectedKey, unit, vehicleId]);
  const report = reportChoices?.key === reportKey ? reportChoices : null;
  const meters = report?.meters.filter(meter => meter.meterType === row.meterType) || [];
  const operatingTime = row.meterStart === '' || row.meterEnd === '' || Number(row.meterEnd) < Number(row.meterStart)
    ? null : Math.round((Number(row.meterEnd) - Number(row.meterStart)) * 1e6) / 1e6;
  const label = (text: string) => text + ' · dòng ' + index;
  const field = (name: keyof Pick<Row, 'title' | 'location' | 'outputUnit' | 'planned' | 'notes'> | Metric, heading: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input aria-label={label(heading)} value={row[name]}
      onChange={event => update(key, { [name]: event.target.value })} {...props} />;
  const pick = (name: 'asset' | 'other' | 'driver' | 'leader', heading: string, options: ReturnType<typeof peopleOptions> | ReturnType<typeof assetOptions>, value = row[name]) =>
    <SearchableSelect appearance="form" className="w-full px-1" menuMinWidth={assignOnly && (name === 'asset' || name === 'driver') ? 280 : undefined} placeholder="Chọn…" ariaLabel={label(heading)} selectOnTab emptyValue="" value={value}
      disabled={!valid || !current?.refs} options={assignOnly && (name === 'asset' || name === 'driver')
        ? scheduleOptions(options, name === 'driver', dayState, row, rows) : options}
      onChange={value => update(key, { [name]: value, ...(name === 'asset' || name === 'other' ? { meterChangeId: '', workFenceId: '' } : {}) })} />;
  const day = <input aria-label={label('Ngày làm việc')} type="date" required={required} value={date} min={earliest} max={latest}
    onChange={event => update(key, { date: event.target.value, availability: undefined, meterChangeId: '', workFenceId: '' })} />;
  const startTime = <input aria-label={label('Giờ bắt đầu')} type="time" required={required} value={start}
    onChange={event => update(key, { start: event.target.value, availability: undefined })} />;
  const endTime = <input aria-label={label('Giờ kết thúc')} type="time" required={required} value={end}
    onChange={event => update(key, { end: event.target.value, availability: undefined })} />;
  const unitPick = <SelectText className="w-full" aria-label={label('Đơn vị thực hiện')} required={required} value={unit}
    placeholder={assignOnly ? '' : undefined} menuMinWidth={assignOnly ? 200 : undefined}
    onChange={value => {
      if (value === unit) return;
      update(key, { unit: value, location: '', workLocationId: undefined, proposeWorkLocation: false,
        availability: undefined, asset: '', other: '', driver: '', leader: '', meterChangeId: '', workFenceId: '' });
    }}>
    {options.units.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
  </SelectText>;
  const chooseJob = (value: string) => {
    const job = options.jobs.find(item => item.id === value);
    update(key, { job: value, title: job?.name || '', outputUnit: job?.metadataJson?.targetUnit || '', meterChangeId: '', workFenceId: '' });
  };
  const jobPick = <SearchableSelect appearance="form" selectOnTab ariaLabel={label('Mã công việc')} required={required} value={row.job} emptyValue=""
    placeholder="Tìm mã công việc" options={workJobOptions(options.jobs, 'code')}
    onChange={chooseJob} />;
  const asset = pick('asset', 'Xe/MMTB', assetOptions(assets), main ? row.asset : '');
  const supplementary = pick('other', 'Khác xe', assetOptions(others), other ? row.other : '');
  const vehicleCell = <>{asset}<div className="border-t border-slate-200">{supplementary}</div></>;
  const driver = pick('driver', 'Tài xế', peopleOptions(refs.drivers));
  const leader = pick('leader', 'Đội trưởng quản lý', peopleOptions(refs.teamLeaders ?? []));
  const location = <WorkLocationField autoPropose={assignOnly} label={label('Vị trí')} unitId={Number(unit)} value={row.location} locationId={row.workLocationId} propose={row.proposeWorkLocation} onChange={(value, ref) => update(key, { location: value, workLocationId: ref.workLocationId || undefined, proposeWorkLocation: !!ref.proposeWorkLocation })} />;
  const title = <SearchableSelect appearance="form" selectOnTab ariaLabel={label('Hạng mục công việc')} required={required} value={row.job} emptyValue=""
    placeholder="Tìm tên hạng mục" options={workJobOptions(options.jobs)}
    onChange={chooseJob} />;
  const outputUnit = <WorkUnitSelect compact={assignOnly} label={label('ĐVT')} required={required} jobs={options.jobs} value={row.outputUnit} onChange={value => update(key, { outputUnit: value })} />;
  const workNotes = <textarea aria-label={label('Ghi chú công việc')} maxLength={2000} value={row.notes}
    onChange={event => update(key, { notes: event.target.value })} />;
  const measure = (name: Metric) => field(name, metrics.find(item => item[0] === name)![1], {
    type: 'number', min: 0, max: name === 'actualHours' || name === 'idleHours' ? 24 : undefined, step: 'any', required: name !== 'fuelRate',
  });
  return <>
    <tr>
      <th scope="row">{required ? index : ''}</th>
      <td>{day}</td>
      {assignOnly ? <>
        <td>{startTime}</td><td>{endTime}</td><td>{title}</td><td>{jobPick}</td><td>{location}</td>
        <td>{vehicleCell}</td><td>{driver}</td><td>{leader}</td><td>{unitPick}</td><td>{outputUnit}</td>
        <td>{field('planned', 'Khối lượng giao', { type: 'number', min: 0, step: 'any', required })}</td>
      </> : <>
        <td>{startTime}</td><td>{endTime}</td><td>{unitPick}</td>
        <td>{vehicleCell}</td>
        <td className="operation-sheet-value">{equipment?.code || '—'}</td>
        <td>{driver}</td><td>{leader}</td><td>{location}</td><td>{jobPick}</td><td>{title}</td>
        <td>{measure('meterStart')}</td><td>{measure('meterEnd')}</td>
        <td className="operation-sheet-value">{operatingTime ?? '—'}</td>
        <td>{outputUnit}</td><td>{measure('actualOutput')}</td>
        <td>{row.meterType === 'KM' ? measure('actualHours') :
          <output aria-label={label('Giờ làm thực tế')} className="operation-sheet-value block">{operatingTime ?? '—'}</output>}</td>
        <td>{measure('idleHours')}</td><td>{measure('fuelRate')}</td>
        <td className="operation-sheet-value text-slate-600">Tự tính khi lưu</td>
        <td>{measure('receivedFuel')}</td>
        <td><textarea aria-label={label('Ghi chú nhật ký')} maxLength={2000} value={row.diaryNotes}
          onChange={event => update(key, { diaryNotes: event.target.value })} /></td>
        <td className="operation-sheet-value">{row.meterType === 'KM' ? 'Km' : 'Giờ'}</td>
        <td><SelectText className="w-full" aria-label={label('Đồng hồ áp dụng')} disabled={!meters.length} value={row.meterChangeId}
          onChange={value => update(key, { meterChangeId: value, meterStart: '', meterEnd: '' })}>
          <option value="">{meters.length ? 'Đồng hồ mới nhất' : 'Đồng hồ ban đầu'}</option>
          {meters.length > 0 && <option value="ORIGINAL">Đồng hồ ban đầu</option>}
          {meters.map(meter => <option key={meter.id} value={meter.id}>Sau thay · {meter.newReading}</option>)}
        </SelectText></td>
        <td><SelectText className="w-full" aria-label={label('Ranh giới vị trí làm việc')} disabled={!report?.fences.length} value={row.workFenceId}
          onChange={value => update(key, { workFenceId: value })}>
          <option value="">Không chọn ranh giới</option>
          {report?.fences.map(fence => <option key={fence.id} value={fence.id}>{fence.name}</option>)}
        </SelectText></td>
        <td><textarea aria-label={label('Nguyên nhân nhập bù')} maxLength={2000} required={date < oldestFleetDay()}
          value={row.lateEntryReason} onChange={event => update(key, { lateEntryReason: event.target.value })} /></td>
      </>}
      <td>{workNotes}</td><td><SheetRowActions number={index} onCopy={copy} onDelete={remove}
        copyTitle={assignOnly ? 'Sao chép phân công và nhập giờ kết thúc mới' : 'Sao chép công việc để nhập số liệu mới'} /></td>
    </tr>
    {(current?.error || report?.error) && <tr><td colSpan={columnCount} className="operation-sheet-value text-rose-700">Dòng {index} · {current?.error || report?.error}</td></tr>}
  </>;
}

function payload(row: Row, assignOnly: boolean): FleetWorkSave | undefined {
  const { main, other, refs } = choices(row);
  const equipment = main ?? other;
  if (!equipment || !row.job || !row.title.trim() || !row.location.trim() || !row.outputUnit.trim() || (assignOnly && row.planned === '') ||
      !refs.drivers.some(driver => String(driver.id) === row.driver) ||
      !refs.teamLeaders?.some(leader => String(leader.id) === row.leader)) return;
  return {
    clientRequestId: row.key, managementUnitId: Number(row.unit), driverEmployeeId: Number(row.driver),
    teamLeaderEmployeeId: Number(row.leader), vehicleId: equipment.type === 'VEHICLE' ? equipment.id : null,
    implementId: equipment.type === 'IMPLEMENT' ? equipment.id : null, supplementalAssetKey: other ? assetKey(other) : null,
    jobId: row.job, title: row.title.trim(), workLocation: row.location.trim(), workLocationId: row.workLocationId, proposeWorkLocation: assignOnly ? undefined : row.proposeWorkLocation, outputUnit: row.outputUnit.trim() || null,
    startAt: row.date + 'T' + row.start + ':00+07:00', endAt: row.date + 'T' + row.end + ':00+07:00',
    plannedQuantity: assignOnly && row.planned !== '' ? Number(row.planned) : null, notes: row.notes.trim(),
  };
}

export function UnplannedDiaryPage({ assignOnly = false }: { assignOnly?: boolean }) {
  const [params] = useSearchParams();
  const today = fleetLocalDay();
  const earliest = oldestFleetDay(undefined, workBackdateDays);
  const latest = assignOnly ? undefined : today;
  const requested = params.get('date') || today;
  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(requested) && requested >= earliest && (!latest || requested <= latest) ? requested : today;
  const canCreate = canUseScreen('workAssignments', 'create') && (assignOnly || canUseScreen('dailyReports', 'create'));
  const [selectedDay, setSelectedDay] = useState(initialDate);
  const [rows, setRows] = useState(() => initialWorkRows(initialDate, '', assignOnly));
  const [options, setOptions] = useState<FleetWorkContext>(empty);
  const [referenceError, setReferenceError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [templateError, setTemplateError] = useState('');
  const [importingExcel, setImportingExcel] = useState(false);
  const [results, setResults] = useState<SavedRow[]>([]);
  const requestedUnit = params.get('unit') || '';
  const baseAsset = params.get('asset') || '';
  const baseDriver = params.get('driver') || '';
  useEffect(() => {
    if (!canCreate) return;
    const controller = new AbortController();
    fleetWorkApi.context({ startAt: today + 'T07:00:00+07:00', endAt: today + 'T08:00:00+07:00' }, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setOptions(data);
        const unit = data.units.some(unit => String(unit.id) === requestedUnit) ? requestedUnit : data.units.length === 1 ? String(data.units[0].id) : '';
        setRows(current => current.map((row, index) => row.unit || !unit ? row : { ...row, unit, ...(index === 0 || !assignOnly ? { asset: baseAsset, driver: baseDriver } : {}) }));
      })
      .catch(error => { if (!controller.signal.aborted) setReferenceError(apiErrorMessage(error)); });
    return () => controller.abort();
  }, [canCreate, today, requestedUnit, baseAsset, baseDriver, assignOnly]);
  const update = useCallback<Update>((id, changes) => setRows(current => current.map(row => row.key === id ? { ...row, ...changes } : row)), []);
  const selectedUnits = [...new Set(rows.map(row => row.unit).filter(Boolean))];
  const templateUnit = selectedUnits.length === 1 ? Number(selectedUnits[0]) : undefined;

  const dayUnit = selectedUnits.length === 1 ? selectedUnits[0] : '';
  const { states, revision } = useAssignmentDays(assignOnly && canCreate && !!options.units.length, selectedDay, dayUnit, rows, !!results.length);
  function changeDay(date: string) {
    if (date === selectedDay) return;
    setSelectedDay(date);
    setError('');
    setRows(current => current.map((row, index) => {
      const defaults = index === 0 && row.start === '07:00' && row.end === '17:00';
      if (hasWorkContent(row) || (!defaults && hasWorkInput(row))) return row;
      return { ...row, date, availability: undefined };
    }));
  }

  async function downloadTemplate() {
    setDownloadingTemplate(true);
    setTemplateError('');
    try {
      const { data } = await fleetWorkApi.outsidePlanTemplate(templateUnit);
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Mau_giao_viec_phat_sinh.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setTemplateError(await apiFileErrorMessage(failure));
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const entered = rows.map((row, index) => ({ row, index })).filter(({ row, index }) => !assignOnly || index === 0 || hasWorkInput(row));
    const works = entered.map(({ row }) => validPeriod(row, earliest, latest) ? payload(row, assignOnly) : undefined);
    const invalid = works.findIndex(work => !work);
    if (invalid >= 0) { setError(`Dòng ${entered[invalid].index + 1}: Điền đủ thông tin công việc và chọn xe/MMTB, tài xế, đội trưởng còn phù hợp.`); return; }
    if (assignOnly) {
      for (const { row, index } of entered) {
        const conflict = conflictingRow(rows, row);
        if (conflict >= 0) {
          setError('Dòng ' + (index + 1) + ' và dòng ' + (conflict + 1) + ' trùng giờ sử dụng xe/MMTB hoặc tài xế.');
          return;
        }
      }
    }
    setBusy(true); setError('');
    try {
      if (assignOnly) {
        const saved = await fleetWorkApi.saveOutsidePlan(works as FleetWorkSave[]);
        setResults(saved.map(work => ({ work })));
      } else {
        const saved = await dailyReportsApi.unplannedBatch(rows.map((row, index) => {
          const report: Record<string, unknown> = {
            meterType: row.meterType, submit: true, notes: row.diaryNotes.trim(),
            lateEntryReason: row.lateEntryReason.trim(), workFenceId: row.workFenceId || null,
            ...(row.meterChangeId ? { meterChangeId: row.meterChangeId === 'ORIGINAL' ? null : Number(row.meterChangeId) } : {}),
          };
          for (const [name] of metrics) if (row[name] !== '' && (name !== 'actualHours' || row.meterType === 'KM')) report[name] = Number(row[name]);
          return { work: works[index]!, report };
        }));
        setResults(saved);
      }
    } catch (error) { setError(apiErrorMessage(error)); } finally { setBusy(false); }
  }

  const copyRow = (row: Row, index: number) => {
    const copied = {
      ...newRow(assignOnly ? selectedDay : row.date, row.unit, assignOnly), start: row.end, end: '', title: row.title, location: row.location, workLocationId: row.workLocationId, proposeWorkLocation: row.proposeWorkLocation,
      outputUnit: row.outputUnit, job: row.job, asset: row.asset, other: row.other, driver: row.driver, leader: row.leader,
      planned: row.planned, notes: row.notes, meterType: row.meterType,
    };
    setError('');
    setRows(current => [...current.slice(0, index + 1), copied, ...current.slice(index + 1)]);
  };
  const back = assignOnly ? workPath : reportPath;
  const saveLabel = assignOnly ? 'Lưu phân công' : 'Lưu công việc và gửi nhật ký';
  const assignmentResults = assignOnly ? results.map(({ work }) => [['ID công việc', work.displayCode] as const, ...assignmentFields(work)]) : [];
  const extras = [...detailsColumns.slice(1), 'Tác vụ'];
  const resultExtras = [...scheduleColumns, ...detailsColumns, ...resultIds];
  const columns = assignOnly
    ? ['STT', 'Ngày làm việc', 'Giờ bắt đầu', 'Giờ kết thúc', 'Hạng mục công việc', 'Mã công việc', 'Vị trí', 'Xe/MMTB',
      'Tài xế', 'Đội trưởng quản lý', 'Đơn vị', 'ĐVT', 'Khối lượng giao', 'Ghi chú công việc', 'Tác vụ']
    : [...worksheet.slice(0, 2), ...scheduleColumns, ...worksheet.slice(2, 4), ...worksheet.slice(4), ...extras];
  const widths = assignOnly ? [3, 9, 7, 7, 12, 10, 11, 15, 11, 11, 10, 5, 8, 12, 6.25]
    : [...reportWidth.slice(0, 2), ...scheduleWidths, ...reportWidth.slice(2, 4), ...reportWidth.slice(4), ...detailsWidths.slice(1), 6.25];
  if (!canCreate) return <p role="alert">{assignOnly ? 'Cần quyền giao công việc.' : 'Cần quyền tạo báo cáo ngày và giao công việc.'}</p>;
  return <section className="min-w-0 space-y-4 pb-6">
    <header className="flex flex-wrap items-center gap-3">
      <RecordActions back={back} backLabel={assignOnly ? 'Về bảng giao việc' : 'Về báo cáo ngày'}
        save={results.length ? undefined : { label: saveLabel, form: formId, disabled: busy || !options.jobs.length }} />
      <h1 className="text-xl font-bold">Công việc phát sinh</h1>
      {assignOnly && <div className="flex flex-wrap gap-2 sm:ml-auto">
        <Button type="button" variant="outline" icon={<Download className="size-4" aria-hidden="true" />}
          disabled={downloadingTemplate} onClick={() => void downloadTemplate()}>{downloadingTemplate ? 'Đang tải mẫu…' : 'Tải mẫu Excel'}</Button>
        <Button type="button" variant="outline" icon={<Upload className="size-4" aria-hidden="true" />}
          disabled={busy} onClick={() => setImportingExcel(true)}>Nhập Excel</Button>
      </div>}
    </header>
    {assignOnly && <AssignmentDay date={selectedDay} earliest={earliest} disabled={busy} onChange={changeDay}
      state={states[dayKey(selectedDay, dayUnit)]} unitName={options.units.find(unit => unit.id === templateUnit)?.name || 'Tất cả đơn vị trong phạm vi'} />}
    {templateError && <p role="alert" className="text-red-700">{templateError}</p>}
    {referenceError && <p role="alert" className="text-red-700">{referenceError}</p>}
    {results.length ? <>
      <p role="status" className="text-emerald-800">Đã lưu {results.length} dòng.</p>
      {assignOnly ? <OperationSheet label="Kết quả đã lưu" columns={assignmentResults[0].map(([label]) => label)}>
        {assignmentResults.map((fields, index) => <tr key={results[index].work.id}>
          {fields.map(([label, value]) => <td key={label} className="operation-sheet-value">{value ?? '—'}</td>)}
        </tr>)}
      </OperationSheet> : <OperationSheet label="Kết quả đã lưu" columns={[...worksheet, ...resultExtras]}
        widths={[...resultWidth, ...scheduleWidths, ...detailsWidths, 9, 9]} head={<UnplannedSheetHead extra={resultExtras} />}>
        {results.map(({ work, diary }, index) => diary && <tr key={work.id}>{savedReportCells(work, diary, index + 1)}</tr>)}
      </OperationSheet>}
      <Button variant="outline" onClick={() => { setRows(initialWorkRows(assignOnly ? selectedDay : rows[0].date, rows[0].unit, assignOnly)); setResults([]); }}>Nhập bảng mới</Button>
    </> : <form id={formId} onSubmit={event => void save(event)} className="min-w-0 space-y-3">
      <fieldset disabled={busy} className="min-w-0">
        <OperationSheet editable groups={assignOnly ? undefined : directGroups} label={assignOnly ? 'Bảng giao việc ngoài kế hoạch' : 'Bảng nhập công việc phát sinh'} columns={columns} widths={widths} head={assignOnly ? undefined : <UnplannedSheetHead extra={extras} editing />}>
          {rows.map((row, index) => <WorkEntryRow key={row.key} row={row} index={index + 1} options={options} assignOnly={assignOnly}
            rows={rows} dayState={states[dayKey(row.date, row.unit)]} revision={revision}
            earliest={earliest} latest={latest} columnCount={columns.length} update={update}
            copy={rows.length < maxRows && (row.title.trim() || row.job) ? () => copyRow(row, index) : undefined} remove={rows.length > 1 ? () => setRows(current => padWorkRows(current.filter(item => item.key !== row.key), current[0].unit, assignOnly, selectedDay)) : undefined} />)}
        </OperationSheet>
      </fieldset>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" disabled={busy || rows.length >= maxRows} onClick={() => setRows(current => [...current, assignOnly ? blankWorkRow(current.at(-1)!.unit, selectedDay) : newRow(current.at(-1)!.date, current.at(-1)!.unit, assignOnly)])}>Thêm dòng</Button>
      </div>
    </form>}
    {importingExcel && <OutsideWorkImport managementUnitId={templateUnit} onClose={() => setImportingExcel(false)}
      onSaved={saved => { setResults(saved.map(work => ({ work }))); setImportingExcel(false); }} />}
  </section>;
}

