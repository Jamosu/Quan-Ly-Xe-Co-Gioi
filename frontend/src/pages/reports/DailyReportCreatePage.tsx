import { DiaryControlsPage } from './DiaryControlsPage';
import { fleetOperationsApi, MeterChange } from '../../api/fleetOperationsApi';
import { SelectText } from '../../components/common/SelectText';
import React, { useEffect, useRef, useState } from 'react';
import { Copy, Minus, Plus, Trash2 } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { DailyAssignment, DailyAssignmentInputs, DailyContext, dailyReportsApi } from '../../api/dailyReportsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen } from '../../store/usePermissions';
import { Button } from '../../components/common/Button';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { MobileSheet } from '../../components/data-display/MobileSheet';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';

import { activityLabels, changeDailyMeter, changeDailyAsset, continueDailyForm, dailyAssetCodeOptions, dailyAssetNameOptions, dailyFormComplete, dailyFormHasData as hasData, dailyPayload, dailyReportPendingKey, isSampleReportLeader, readDailyReportPending, DailyForm, type DailyReportCreateState, type PendingDailyReport, dateInMonth, newDailyForm, numericKeys, reportToday, validReportMonth } from '../../utils/dailyReportForm';
import './DailyReportSheet.css';
import { DailyReportSheetHead } from './DailyReportSheetHead';
import { DailyReportDuplicateWarning } from './DailyReportDuplicateWarning';

const dailyEntryGroups = ['', ...DAILY_REPORT_FIELDS.map(field => field.group), 'Thông tin bổ sung', 'Thông tin bổ sung', 'Thông tin bổ sung'];
const input = 'w-full min-h-11 rounded-lg border border-slate-200 bg-white px-2 py-2 text-base text-slate-800 sm:text-sm';
const emptyContext: DailyContext = { units: [], jobs: [], assets: [] };
const fitText = (element: HTMLTextAreaElement | null) => { if (element) { element.style.height = 'auto'; element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`; } };

const readyForNextRow = (row: DailyForm, month: string) => dailyFormComplete(row, month) &&
  (row.activity !== 'WORKING' || [row.meterStart, row.meterEnd, row.actualOutput, row.idleHours, row.receivedFuel].every(value => value !== ''));

export function DailyReportCreatePage() {
  const navigate = useNavigate(), [params] = useSearchParams(), location = useLocation();
  const user = useAppStore(state => state.currentUser);
  const canCreate = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '') && canUseScreen('dailyReports', 'create');
  const storageKey = dailyReportPendingKey(user?.id);
  const [recovered] = useState(() => readDailyReportPending(user?.id));
  const { imported, continueReport } = (location.state as DailyReportCreateState | null) || {};
  const month = recovered?.payload.month || validReportMonth(params.get('month'));
  const [unit, setUnit] = useState(() => recovered ? String(recovered.payload.rows[0].managementUnitId) : params.get('unit') || '');
  const createRows = (unitId: string) => Array.from({ length: 10 }, (_, index) => ({ ...newDailyForm(month, unitId), reportDate: index === 0 ? dateInMonth(month) : '' }));
  const [rows, setRows] = useState<DailyForm[]>(() => {
    if (recovered) return recovered.forms.map(row => ({ ...newDailyForm(month, unit), ...row }));
    if (imported?.rows.length) return imported.rows;
    const initial = createRows(unit); if (continueReport) initial[0] = continueDailyForm(continueReport, month); return initial;
  });
  const [context, setContext] = useState<DailyContext>(emptyContext), [byDate, setByDate] = useState<Record<string, DailyContext>>({});
  const [selectedRow, setSelectedRow] = useState(rows[0].clientRequestId);
  const activeRow = rows.some(row => row.clientRequestId === selectedRow) ? selectedRow : rows[0].clientRequestId;
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(recovered ? '' : imported?.notice || '');
  const [pending, setPending] = useState<PendingDailyReport | null>(recovered), [revision, setRevision] = useState(0);
  const [tasksByDate, setTasksByDate] = useState<Record<string, DailyAssignment[]>>({});
  const [taskInputs, setTaskInputs] = useState<Record<string, DailyAssignmentInputs>>({});
  const [metersByAsset, setMetersByAsset] = useState<Record<string, MeterChange[]>>({});
  const [windowsOpen, setWindowsOpen] = useState(false);
  const [zoom, setZoom] = useState(100), [dragging, setDragging] = useState(false);
  const board = useRef<HTMLDivElement>(null), drag = useRef<{ pane: HTMLElement; x: number; left: number } | null>(null);
  const firstIncomplete = rows.findIndex(row => !dailyFormComplete(row, month));
  const firstUnfinished = rows.findIndex(row => !readyForNextRow(row, month));
  const isRowBlocked = (row: DailyForm, index: number) =>
    firstIncomplete >= 0 && index > firstIncomplete || !hasData(row) && firstUnfinished >= 0 && index > firstUnfinished;
  const saving = useRef(false), dirty = rows.some(hasData), locked = busy || !!pending;
  const dates = [...new Set([dateInMonth(month), ...rows.map(row => row.reportDate).filter(Boolean)])].sort().join(',');
  const listUrl = `/nhap-bao-cao-ngay?month=${month}&unit=${unit}`;
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setByDate({});
    Promise.all(dates.split(',').filter(Boolean).map(date => Promise.all([dailyReportsApi.context(date, Number(unit) || undefined, controller.signal), dailyReportsApi.assignments(date, controller.signal)]).then(([refs, tasks]) => { if (!controller.signal.aborted) setTasksByDate(current => ({ ...current, [date]: tasks.filter(task => !unit || task.managementUnitId === Number(unit)) })); return [date, refs] as const; })))
      .then(results => { setByDate(Object.fromEntries(results)); setContext(results[0]?.[1] || emptyContext); })
      .catch(e => { if (!controller.signal.aborted) { setContext(emptyContext); setError(apiErrorMessage(e)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [dates, unit, revision]);
  useEffect(() => { const refresh = () => setRevision(value => value + 1); window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, []);
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (dirty && !pending) { event.preventDefault(); event.returnValue = ''; } }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty, pending]);
  useEffect(() => {
    const element = board.current; if (!element) return;
    const wheel = (event: WheelEvent) => { if (!event.ctrlKey || !event.deltaY) return; event.preventDefault(); setZoom(value => Math.max(50, Math.min(150, value + (event.deltaY < 0 ? 10 : -10)))); };
    element.addEventListener('wheel', wheel, { passive: false }); return () => element.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    const element = board.current; if (!element) return;
    const resize = () => element.querySelectorAll('textarea').forEach(fitText);
    let previousWidth = 0;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => { const width = entries[0]?.contentRect.width || 0; if (width !== previousWidth) { previousWidth = width; resize(); } });
    observer?.observe(element); window.addEventListener('resize', resize);
    return () => { observer?.disconnect(); window.removeEventListener('resize', resize); };
  }, []);
  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.pointerType !== 'mouse') return;
    const target = event.target as HTMLElement, pane = target.closest<HTMLElement>('.data-table-scroll');
    if (!pane || target.closest('button, input, select, textarea, a, label')) return;
    drag.current = { pane, x: event.clientX, left: pane.scrollLeft }; event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); setDragging(true);
  };
  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => { drag.current = null; setDragging(false); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); };
  const patch = (id: string, values: Partial<DailyForm>) => {
    setError(''); setNotice(''); setRows(current => {
      const next = current.map(row => row.clientRequestId === id ? { ...row, ...values } : row), index = next.findIndex(row => row.clientRequestId === id);
      if (readyForNextRow(next[index], month) && next[index + 1] && !hasData(next[index + 1])) {
        next[index + 1] = { ...next[index + 1], reportDate: next[index + 1].reportDate || next[index].reportDate };
      }
      return next;
    });
  };
  const append = (source?: DailyForm) => {
    const row = source ? { ...newDailyForm(month, unit), activity: source.activity, activityReason: source.activityReason, assignmentId: source.assignmentId, assignmentVersion: source.assignmentVersion, meterChangeId: source.meterChangeId, assetKey: source.assetKey, supplementalAssetKey: source.supplementalAssetKey, jobId: source.jobId, operatorName: source.operatorName, teamLeaderEmployeeId: source.teamLeaderEmployeeId, workLocation: source.workLocation, meterType: source.meterType, outputUnit: source.outputUnit, fuelRate: source.fuelRate, meterStart: source.meterEnd } : newDailyForm(month, unit);
    if (source) {
      row.reportDate = source.reportDate;
      const index = rows.findIndex(item => item.clientRequestId === source.clientRequestId), next = rows[index + 1];
      setRows(current => next && !hasData(next) ? current.map((item, position) => position === index + 1 ? row : item) : [...current.slice(0, index + 1), row, ...current.slice(index + 1)]);
    } else setRows(current => [...current, { ...row, reportDate: current.at(-1)?.reportDate || dateInMonth(month) }]);
    setSelectedRow(row.clientRequestId);
  };
  const changeUnit = (value: string) => {
    if (value === unit || dirty && !window.confirm('Đổi đơn vị sẽ xóa các dòng chưa lưu. Tiếp tục?')) return;
    setUnit(value); setRows(createRows(value)); setError(''); setNotice('');
  };
  const selectTask = async (row: DailyForm, value: string) => {
    if (!value) { patch(row.clientRequestId, { assignmentId: '', assignmentVersion: '' }); return; }
    const task = tasksByDate[row.reportDate]?.find(task => String(task.id) === value); if (!task) return;
    try { const refs = await dailyReportsApi.assignmentInputs(task.id, row.reportDate); setTaskInputs(current => ({ ...current, [`${row.reportDate}:${task.id}`]: refs }));
      const assetKey = `${task.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${task.vehicleId || task.implementId}`;
      const change = changeDailyAsset(row, assetKey, refs.assets);
      if (row.assetKey !== assetKey && !change) return;
      const assignedLeader = isSampleReportLeader(task.snapshotJson.teamLeaderName) ? undefined : refs.teamLeaders?.find(leader => leader.id === task.snapshotJson.teamLeaderEmployeeId);
      const selectedLeader = refs.teamLeaders?.find(leader => String(leader.id) === row.teamLeaderEmployeeId);
      patch(row.clientRequestId, { ...change, assignmentId: value, assignmentVersion: String(task.version), assetKey, supplementalAssetKey: task.snapshotJson.supplementalAssetKey === assetKey ? '' : task.snapshotJson.supplementalAssetKey || '', jobId: task.jobId, operatorName: task.snapshotJson.driverName || '', workLocation: task.workLocation, outputUnit: task.outputUnit || '', teamLeaderEmployeeId: String(assignedLeader?.id ?? selectedLeader?.id ?? ''), fuelRate: String(task.fuelRates[change?.meterType || row.meterType] ?? '') });
    } catch (error) { setError(apiErrorMessage(error)); }
  };
  useEffect(() => {
    let active = true;
    const keys = [...new Map(rows.filter(row => row.assetKey && row.reportDate && unit).map(row => [`${row.reportDate}:${row.assetKey}`, row])).entries()];
    for (const [key, row] of keys) if (!metersByAsset[key]) fleetOperationsApi.meters(row.reportDate, Number(unit), row.assetKey).then(meters => { if (active) setMetersByAsset(current => ({ ...current, [key]: meters })); }).catch(error => { if (active) setError(apiErrorMessage(error)); });
    return () => { active = false; };
  }, [rows.map(row => `${row.reportDate}:${row.assetKey}`).join(','), unit, revision]);
  const save = async (submit = false, keep = false) => {
    if (!canCreate || saving.current || loading) return;
    const active = rows.filter(hasData);
    const late = active.find(row => +new Date(reportToday()) - +new Date(row.reportDate) > 3 * 86400000 && !row.lateEntryReason.trim());
    if (!pending && late) { setError('Nhập nguyên nhân nhập bù cho ngày đã quá D+3.'); return; }
    if (!pending && (!unit || !active.length)) { setError('Chọn đơn vị và nhập ít nhất một dòng báo cáo.'); return; }
    if (!pending) {
      const invalid = rows.findIndex(row => hasData(row) && !dailyFormComplete(row, month));
      if (invalid >= 0) { setError(`Dòng ${invalid + 1}: nhập ngày trong tháng, xe/MMTB, người vận hành, vị trí và công việc.`); return; }
      if (firstIncomplete >= 0 && rows.some((row, index) => index > firstIncomplete && hasData(row))) { setSelectedRow(rows[firstIncomplete].clientRequestId); setError(`Hoàn tất dòng ${firstIncomplete + 1} trước khi lưu các dòng tiếp theo.`); return; }
    }
    const request: PendingDailyReport = pending || { payload: { month, rows: active.map(row => dailyPayload({ ...row, managementUnitId: unit }, submit)) }, forms: rows, keep };
    try { sessionStorage.setItem(storageKey, JSON.stringify(request)); }
    catch { setError('Không lưu được yêu cầu dự phòng trên trình duyệt. Kiểm tra dung lượng trước khi lưu.'); return; }
    saving.current = true; setBusy(true); setPending(request); setError('');
    try {
      const saved = await dailyReportsApi.saveBatch(request.payload);
      sessionStorage.removeItem(storageKey); setPending(null);
      const codes = [...new Set(saved.map(row => row.displayCode).filter(Boolean))];
      if (!request.keep && saved.length === 1 && saved[0].displayCode && saved[0].reportKind !== 'ACTIVITY') { navigate('/nhap-bao-cao-ngay/nhat-ky/' + saved[0].id, { replace: true }); return; }
      if (request.keep) { setRows(createRows(unit)); setRevision(value => value + 1); setNotice(`Đã lưu ${saved.length} dòng. ${codes.length ? ' Mã đã lưu: ' + codes.join(', ') + '.' : ''} Có thể tiếp tục nhập báo cáo.`); }
      else navigate(listUrl, { replace: true, state: { diaryNotice: codes.length ? 'Đã lưu nhật ký ' + codes.join(', ') + '.' : '' } });
    } catch (e) {
      const status = (e as { response?: { status?: number } }).response?.status;
      if (status && status < 500 && status !== 408) { sessionStorage.removeItem(storageKey); setPending(null); }
      setError(apiErrorMessage(e));
    } finally { saving.current = false; setBusy(false); }
  };
  const fieldCell = (row: DailyForm, key: string, label: string) => {
    const baseRefs = byDate[row.reportDate] || emptyContext, inputs = taskInputs[`${row.reportDate}:${row.assignmentId}`];
    const refs = inputs ? { ...baseRefs, ...inputs } : baseRefs, index = rows.indexOf(row);
    const asset = refs.assets.find(asset => `${asset.type}:${asset.id}` === row.assetKey);
    const accessible = !!unit && !!byDate[row.reportDate] && !loading;
    const rowLocked = locked || isRowBlocked(row, index);
    const ariaLabel = `${label} dòng ${index + 1}`;
    if (row.activity !== 'WORKING' && !['workDate', 'equipmentName', 'equipmentCode', 'receivedFuel', 'notes'].includes(key)) return <span aria-label={`${label} không áp dụng`}>—</span>;
    const total = row.meterStart !== '' && row.meterEnd !== '' && Number(row.meterEnd) >= Number(row.meterStart) ? Math.round((Number(row.meterEnd) - Number(row.meterStart)) * 1e6) / 1e6 : null;
    if (key === 'workDate') return <input aria-label={ariaLabel} type="date" min={`${month}-01`} max={[`${month}-${new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()}`, reportToday()].sort()[0]} className={input} value={row.reportDate} disabled={rowLocked} onChange={event => patch(row.clientRequestId, { reportDate: event.target.value, assetKey: '', supplementalAssetKey: '', fuelRate: '', assignmentId: '', assignmentVersion: '', meterChangeId: '' })} />;
    if (key === 'equipmentName' || key === 'equipmentCode') {
      const byCode = key === 'equipmentCode';
      const options = byCode ? dailyAssetCodeOptions(refs.assets, asset) : dailyAssetNameOptions(refs.assets);
      const select = <SearchableSelect appearance="cell" ariaLabel={ariaLabel} heightClass="h-7"
        disabled={rowLocked || !accessible || (byCode && !asset)} value={row.assetKey}
        emptyValue="" clearable={!byCode} placeholder={byCode && !asset ? 'Chọn tên trước' : ''}
        title={byCode && asset ? 'Chọn mã MMTB cùng chủng loại' : undefined} options={options}
        onChange={value => {
          if (byCode && !value) return;
          const change = changeDailyAsset(row, value, refs.assets);
          if (change) patch(row.clientRequestId, change);
        }} />;
      if (byCode || !asset || !refs.supplementalAssets?.length) return select;
      return <div>{select}<div className="border-t border-slate-200">
        <SearchableSelect appearance="cell" ariaLabel={`Thiết bị bổ sung dòng ${index + 1}`} heightClass="h-7"
          disabled={rowLocked || !accessible} value={row.supplementalAssetKey || ''} emptyValue=""
          placeholder="Chọn thiết bị bổ sung" options={dailyAssetNameOptions(refs.supplementalAssets)}
          onChange={value => patch(row.clientRequestId, { supplementalAssetKey: value })} />
      </div></div>;
    }
    if (key === 'jobName' && row.assignmentId) return <span>{refs.jobs.find(job => job.id === row.jobId)?.name || tasksByDate[row.reportDate]?.find(task => String(task.id) === row.assignmentId)?.title}</span>;
    if (key === 'jobCode' && row.assignmentId) return <span>{refs.jobs.find(job => job.id === row.jobId)?.code}</span>;
    if (key === 'operatorName' && row.assignmentId) return <span>{row.operatorName}</span>;
    if (key === 'workLocation' && row.assignmentId) return <span>{row.workLocation}</span>;
    if (key === 'jobCode') return <SearchableSelect appearance="cell" ariaLabel={ariaLabel} heightClass="h-7" disabled={rowLocked || !accessible} value={row.jobId} emptyValue="" placeholder="" options={refs.jobs.map(job => ({ value: job.id, label: job.code, subLabel: job.name }))} onChange={value => patch(row.clientRequestId, { jobId: value, outputUnit: refs.jobs.find(job => job.id === value)?.metadataJson?.targetUnit || '' })} />;
    if (key === 'teamLeaderName') return <SearchableSelect appearance="cell" ariaLabel={ariaLabel} heightClass="h-7" disabled={rowLocked || !accessible} value={row.teamLeaderEmployeeId} emptyValue="" placeholder={accessible && !refs.teamLeaders?.length ? 'Đơn vị chưa có đội trưởng quản lý' : ''} options={(refs.teamLeaders || []).map(leader => ({ value: String(leader.id), label: leader.fullName, subLabel: leader.empCode }))} onChange={value => patch(row.clientRequestId, { teamLeaderEmployeeId: value })} />;
    if (key === 'operatorName' || key === 'workLocation') return <SearchableSelect appearance="cell" allowCustomInput ariaLabel={ariaLabel} heightClass="h-7" disabled={rowLocked || !unit} value={row[key]} emptyValue="" placeholder="" options={key === 'operatorName' ? (refs.operators || []).map(name => ({ value: name, label: name })) : (refs.workLocations || []).map(location => ({ value: location.name, label: location.name, subLabel: location.address || '' }))} onChange={value => patch(row.clientRequestId, { [key]: value })} />;
    if (numericKeys.includes(key)) return <input aria-label={ariaLabel} type="number" step="any" min="0" max={['actualHours', 'idleHours'].includes(key) ? 24 : undefined} disabled={rowLocked || !unit} className={input} value={String(row[key as keyof DailyForm])} onChange={event => patch(row.clientRequestId, { [key]: event.target.value })} />;
    if (key === 'operatingTotal') return <output className="block py-1">{total ?? ''}</output>;
    if (key === 'notes') return <textarea ref={fitText} aria-label={ariaLabel} rows={1} disabled={rowLocked || !unit} className={input} maxLength={2000} value={row.notes} onChange={event => patch(row.clientRequestId, { notes: event.target.value })} />;
    if (key === 'outputUnit') {
      const assignedUnit = tasksByDate[row.reportDate]?.find(task => String(task.id) === row.assignmentId)?.outputUnit;
      const selectedUnit = row.outputUnit === 'm³' ? 'm3' : row.outputUnit;
      return <select aria-label={ariaLabel} className={input} value={selectedUnit} disabled={rowLocked || !unit || !!assignedUnit}
        onChange={event => {
          const outputUnit = event.target.value;
          const meterType = outputUnit === 'h' ? 'HOURS' : outputUnit === 'km' ? 'KM' : row.meterType;
          patch(row.clientRequestId, { ...(meterType !== row.meterType ? changeDailyMeter(row, meterType, refs.assets) : {}), outputUnit });
        }}>
        <option value="" hidden>Chọn ĐVT</option>
        {!!selectedUnit && !['h', 'km', 'm3'].includes(selectedUnit) && <option value={selectedUnit} hidden>{selectedUnit}</option>}
        <option value="h">h</option>
        <option value="km">km</option>
        <option value="m3">m³</option>
      </select>;
    }
    if (key === 'jobName') return <div onInputCapture={event => { const text = (event.target as HTMLInputElement).value.normalize('NFC').trim().toLocaleLowerCase('vi-VN'); const matches = refs.jobs.filter(job => job.name.normalize('NFC').trim().toLocaleLowerCase('vi-VN') === text); if (matches.length === 1) patch(row.clientRequestId, { jobId: matches[0].id, outputUnit: matches[0].metadataJson?.targetUnit || '' }); }}><SearchableSelect appearance="cell" ariaLabel={ariaLabel} heightClass="h-7" disabled={rowLocked || !accessible} value={row.jobId} emptyValue="" placeholder="" options={refs.jobs.map(job => ({ value: job.id, label: job.name, subLabel: job.code }))} onChange={value => patch(row.clientRequestId, { jobId: value, outputUnit: refs.jobs.find(job => job.id === value)?.metadataJson?.targetUnit || '' })} /></div>;
    const value = key === 'standardFuel' && total != null && row.fuelRate !== '' ? Math.round(total * Number(row.fuelRate) * 1e6) / 1e6 : null;
    return <span className="block break-words py-1 text-slate-600">{value ?? ''}</span>;
  };
  if (!canCreate) return <p role="alert" className="p-4">Bạn không có quyền tạo báo cáo ngày.</p>;
  return <div className="space-y-4 pb-6">
    <h1 className="sr-only">Lập báo cáo hoạt động theo ngày</h1>
    <section className="grid gap-3 rounded-2xl border bg-white p-4 sm:grid-cols-3">
      <label className="text-sm font-semibold">Tháng báo cáo<input aria-label="Tháng nhập báo cáo" type="month" className={input} value={month} readOnly /></label>
      <label className="min-w-0 text-sm font-semibold sm:col-span-2">Đơn vị / Xí nghiệp<SearchableSelect ariaLabel="Đơn vị nhập báo cáo" className="mt-1" heightClass="min-h-11" value={unit} disabled={locked || loading} emptyValue="" placeholder="Chọn đơn vị / Xí nghiệp" options={context.units.map(unit => ({ value: String(unit.id), label: unit.name, subLabel: unit.code }))} onChange={changeUnit} /></label>
    </section>
    <p className="text-sm text-slate-600">Nhập đến D+3. Quá hạn cần lý do và Ban Cơ giới mở lại. Thiếu số liệu thì để trống. Nhập 0 nếu thực tế bằng 0. Tổng giờ/km và định mức được tính tự động.</p>
    {loading && <p role="status">Đang tải xe và danh mục công việc…</p>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {canUseScreen('reportWindows') && <details onToggle={event => setWindowsOpen(event.currentTarget.open)} className="rounded-xl border bg-white p-3"><summary className="cursor-pointer font-semibold text-emerald-800">Cho phép nhập bù quá D+3</summary>{windowsOpen && <DiaryControlsPage key={`${unit}:${activeRow}:${rows.find(row => row.clientRequestId === activeRow)?.reportDate}`} embeddedMode="windows" preset={rows.find(row => row.clientRequestId === activeRow)} onSaved={() => setRevision(value => value + 1)} />}</details>}
    <DailyReportDuplicateWarning rows={rows.filter(row => row.activity === 'WORKING').map(row => ({ ...row, managementUnitId: unit }))} revision={revision} />
    {pending && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{busy ? 'Đang lưu toàn bộ bảng…' : 'Lượt lưu chưa có kết quả chắc chắn. Bảng được giữ nguyên; kiểm tra và thử lại cùng yêu cầu để tránh lưu trùng.'}{!busy && <Button variant="outline" className="ml-2" disabled={loading} onClick={() => void save()}>Thử lại lượt lưu</Button>}</div>}
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">Gõ để hiện gợi ý. Nhập đủ dòng để mở dòng tiếp theo.</p><div role="group" aria-label="Thu phóng bảng" className="hidden items-center gap-1 lg:flex"><Button variant="outline" size="sm" aria-label="Thu nhỏ bảng" disabled={zoom <= 50} onClick={() => setZoom(value => Math.max(50, value - 10))} icon={<Minus className="h-3.5 w-3.5" />} /><output aria-live="polite" aria-label="Tỷ lệ thu phóng" className="w-10 text-center text-xs font-semibold">{zoom}%</output><Button variant="outline" size="sm" aria-label="Phóng to bảng" disabled={zoom >= 150} onClick={() => setZoom(value => Math.min(150, value + 10))} icon={<Plus className="h-3.5 w-3.5" />} /><Button variant="ghost" size="sm" onClick={() => setZoom(100)}>100%</Button></div></div>
    <section ref={board} className={`daily-entry-sheet min-w-0 overflow-hidden rounded-xl border bg-white ${dragging ? 'daily-entry-dragging' : ''}`} onPointerDown={startDrag} onPointerMove={event => { if (drag.current) drag.current.pane.scrollLeft = drag.current.left + drag.current.x - event.clientX; }} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={() => { drag.current = null; setDragging(false); }} onKeyDown={event => { if (!event.ctrlKey || !['+', '=', '-', '0'].includes(event.key)) return; event.preventDefault(); setZoom(value => event.key === '0' ? 100 : Math.max(50, Math.min(150, value + (event.key === '-' ? -10 : 10)))); }}>
      <label className="m-2 block text-sm font-semibold lg:hidden">Dòng đang nhập<SelectText aria-label="Dòng đang nhập" className={input} value={activeRow} onChange={value => setSelectedRow(value)}>{rows.map((row, index) => <option key={row.clientRequestId} value={row.clientRequestId} disabled={isRowBlocked(row, index)}>Dòng {index + 1}{hasData(row) ? ' · Có dữ liệu' : isRowBlocked(row, index) ? ' · Chưa mở' : ' · Trống'}</option>)}</SelectText></label>
      <MobileSheet editable externalRowSelection groups={dailyEntryGroups}><ResponsiveTable paginate={false} aria-label="Bảng nhập báo cáo ngày" tabIndex={0} style={{ zoom: zoom / 100 }}>
        <colgroup>{[44, 130, 205, 100, 180, 180, 180, 115, 210, 130, 130, 125, 70, 110, 140, 145, 145, 145, 170, 210, 210, 80].map((width, index) => <col key={index} data-compact-column={index === 0 ? 'rowNumber' : undefined} style={{ width }} />)}</colgroup>
        <DailyReportSheetHead actions diary />
        <tbody>{rows.map((row, index) => {
          const blocked = isRowBlocked(row, index);
          return <tr key={row.clientRequestId} aria-label={`Báo cáo dòng ${index + 1}`} aria-disabled={blocked} data-entry-locked={blocked} data-entry-active={row.clientRequestId === activeRow}><td>{index + 1}</td>{blocked && !hasData(row) ? Array.from({ length: 21 }, (_, position) => <td key={position} className={position === 20 ? 'daily-entry-actions' : undefined} />) : <>{DAILY_REPORT_FIELDS.map(field => <td key={field.key} data-field={field.key}>{fieldCell(row, field.key, field.label)}</td>)}<td data-field="activity"><SelectText aria-label={`Tình trạng hoạt động dòng ${index + 1}`} className={input} value={row.activity} disabled={locked || blocked} onChange={value => patch(row.clientRequestId, { activity: value })}>{Object.entries(activityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectText>{row.activity !== 'WORKING' ? <textarea aria-label={`Lý do không hoạt động dòng ${index + 1}`} placeholder="Lý do không hoạt động" maxLength={2000} className={input} value={row.activityReason} disabled={locked || blocked} onChange={e => patch(row.clientRequestId, { activityReason: e.target.value })} /> : <><SearchableSelect ariaLabel={`Công việc đã giao dòng ${index + 1}`} appearance="cell" value={row.assignmentId} emptyValue="" placeholder="Chọn việc đã giao (nếu có)" disabled={locked || blocked || !unit || loading} options={(tasksByDate[row.reportDate] || []).map(task => ({ value: String(task.id), label: task.title, subLabel: `${task.snapshotJson.assetCode} · ${task.snapshotJson.driverName}` }))} onChange={value => void selectTask(row, value)} />{!!metersByAsset[`${row.reportDate}:${row.assetKey}`]?.length && <SelectText aria-label={`Đồng hồ áp dụng dòng ${index + 1}`} className={input} value={row.meterChangeId} onChange={value => patch(row.clientRequestId, { meterChangeId: value })} disabled={locked || blocked}><option value="">Đồng hồ mới nhất</option><option value="ORIGINAL">Đồng hồ ban đầu</option>{metersByAsset[`${row.reportDate}:${row.assetKey}`].filter(meter => meter.meterType === row.meterType).map(meter => <option key={meter.id} value={String(meter.id)}>Sau thay {new Date(meter.effectiveAt).toLocaleString('vi-VN')} · {meter.newReading}</option>)}</SelectText>}</>}</td><td data-field="lateEntryReason"><textarea aria-label={`Nguyên nhân nhập bù dòng ${index + 1}`} rows={2} maxLength={2000} className={input} value={row.lateEntryReason} disabled={locked || blocked || !row.reportDate || row.reportDate >= reportToday()} onChange={e => patch(row.clientRequestId, { lateEntryReason: e.target.value })} /></td><td className="daily-entry-actions"><div className="flex justify-center gap-1"><Button type="button" size="sm" variant="ghost" aria-label={`Tạo tiếp dòng ${index + 1}`} title="Tạo tiếp thông tin, để trống kết quả mới" className="h-7 w-7 p-0" disabled={locked || blocked || !dailyFormComplete(row, month) || rows.length >= 50 && (!rows[index + 1] || hasData(rows[index + 1]))} onClick={() => append(row)} icon={<Copy className="h-3.5 w-3.5" />} /><Button type="button" size="sm" variant="ghost" aria-label={`Xóa dòng ${index + 1}`} title="Xóa dòng chưa lưu" disabled={locked || blocked} className="h-7 w-7 p-0 text-red-600" onClick={() => { if (!hasData(row) || window.confirm(`Xóa dòng ${index + 1} chưa lưu?`)) setRows(current => current.length === 1 ? createRows(unit) : current.filter(item => item.clientRequestId !== row.clientRequestId)); }} icon={<Trash2 className="h-3.5 w-3.5" />} /></div></td></>}</tr>;
        })}</tbody>
      </ResponsiveTable></MobileSheet>
    </section>
    <div className="mobile-entry-footer flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap items-center gap-2"><Button variant="outline" disabled={locked || rows.length >= 50 || firstUnfinished >= 0} onClick={() => append()}>Thêm dòng</Button><span className="text-sm text-slate-500">{rows.filter(hasData).length} dòng có dữ liệu · Tối đa 50 dòng/lượt</span></div><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={locked || loading} onClick={() => void save(false)}>Lưu nháp toàn bộ</Button><Button variant="outline" disabled={locked || loading} onClick={() => void save(false, true)}>Lưu và tạo tiếp</Button><Button disabled={locked || loading} onClick={() => void save(true)}>Gửi toàn bộ báo cáo</Button></div></div>
  </div>;
}
