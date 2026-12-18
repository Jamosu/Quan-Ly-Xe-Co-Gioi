import { OpenRecordAction } from '../../components/operations/OpenRecordAction';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { DiaryRowTools, diaryRecordPath } from './DiaryRowTools';
import { dailyReportsApi, DailyContext, DailyEntry } from '../../api/dailyReportsApi';
import { DayReport, fleetOperationsApi } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SelectText } from '../../components/common/SelectText';
import { DataTable } from '../../components/data-display/DataTable';
import { canUseScreen } from '../../store/usePermissions';
import { activityLabels, reportToday } from '../../utils/dailyReportForm';

const input = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base outline-none focus:border-emerald-600 sm:text-sm';
const value = (text: unknown) => text == null || text === '' ? '—' : String(text);
type ReviewTarget = { reports: DailyEntry[]; days: DayReport[]; label: string };

export function DailyReportDayReview({ date: initialDate, unit: initialUnit, units, onSaved }: {
  date: string; unit: string; units: DailyContext['units']; onSaved: () => void;
}) {
  const { search } = useLocation();
  const [date, setDate] = useState(initialDate), [unit, setUnit] = useState(initialUnit), [asset, setAsset] = useState('');
  const [rows, setRows] = useState<DailyEntry[] | null>(null), [activities, setActivities] = useState<DayReport[]>([]);
  const [assets, setAssets] = useState<DailyContext['assets']>([]);
  const [returnTarget, setReturnTarget] = useState<ReviewTarget | null>(null);
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController(); setAssets([]);
    if (unit) dailyReportsApi.context(date, Number(unit), controller.signal).then(data => { if (!controller.signal.aborted) setAssets(data.assets); }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [date, unit]);

  const closeReturn = () => { setReturnTarget(null); setReason(''); };
  const openReturn = (target: ReviewTarget) => {
    setReturnTarget(target); setReason(''); setError(''); setNotice('');
  };
  const resetPreview = () => { setRows(null); setActivities([]); closeReturn(); setError(''); setNotice(''); };
  const preview = async () => {
    if (!unit || busy || loading) return;
    resetPreview();
    setLoading(true);
    try {
      const [reports, context] = await Promise.all([
        dailyReportsApi.list({ date, managementUnitId: Number(unit), status: 'SUBMITTED_ON_TIME', assetKey: asset || undefined, page: 1, limit: 200 }),
        canUseScreen('vehicleDayReports') ? fleetOperationsApi.dayContext(date, Number(unit)) : Promise.resolve({ reports: [] as DayReport[] }),
      ]);
      const days = context.reports.filter(row => row.status === 'SUBMITTED_ON_TIME' && (!asset || row.assetKey === asset));
      if (reports.total > 200 || reports.total + days.length > 200) throw new Error('Có hơn 200 dòng chờ duyệt. Chọn một xe rồi xem lại các dòng chờ duyệt.');
      setRows(reports.items); setActivities(days);
    } catch (e) { setError(apiErrorMessage(e)); } finally { setLoading(false); }
  };
  const selected = (row: DailyEntry) => !asset || `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` === asset;
  const reports = (rows || []).filter(selected), days = activities.filter(row => !asset || row.assetKey === asset);
  const count = reports.length + days.length;
  const batch = { reports, days, label: `${count} dòng nhật ký chờ duyệt` };
  const canReview = (target: ReviewTarget, action: 'confirm' | 'cancel') =>
    (!target.reports.length || action === 'confirm' && canUseScreen('dailyReports', 'confirm')) && (!target.days.length || canUseScreen('vehicleDayReports', action));

  const review = async (action: 'confirm' | 'reject', target: ReviewTarget) => {
    const size = target.reports.length + target.days.length;
    if (busy || loading || !size || !canReview(target, action === 'reject' ? 'cancel' : 'confirm') || action === 'reject' && !reason.trim()) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await dailyReportsApi.reviewBatch(Number(unit), date, target.reports, action, action === 'reject' ? reason.trim() : '', target.days);
      const reviewedReports = new Set(target.reports.map(row => row.id));
      const reviewedDays = new Set(target.days.map(row => row.id));
      setRows(current => current?.filter(row => !reviewedReports.has(row.id)) ?? null);
      setActivities(current => current.filter(row => !reviewedDays.has(row.id)));
      closeReturn();
      setNotice(action === 'confirm' ? `Đã duyệt ${size} dòng nhật ký.` : `Đã trả lại ${size} dòng tình trạng xe.`);
      onSaved();
    } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };

  const assetChoices = [...new Map([...assets.map(row => [`${row.type}:${row.id}`, row.code] as const), ...(rows || []).map(row => [`${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, String(row.valuesJson.equipmentCode)] as const), ...activities.map(row => [row.assetKey, String(row.snapshotJson.equipmentCode)] as const)]).entries()];
  const unitName = units.find(row => String(row.id) === unit)?.name;
  const tableRows = [
    ...reports.map(row => ({
      id: `work-${row.id}`, reference: `#${row.id}`, equipment: row.valuesJson.equipmentCode, unit: row.valuesJson.unitName || unitName,
      title: row.valuesJson.assignmentTitle || row.valuesJson.jobName,
      output: row.valuesJson.actualOutput == null ? '—' : `${row.valuesJson.actualOutput} ${row.valuesJson.outputUnit || ''}`.trim(),
      operator: row.valuesJson.operatorName, location: row.valuesJson.workLocation,
      target: { reports: [row], days: [], label: `#${row.id} · ${value(row.valuesJson.equipmentCode)}` },
    })),
    ...days.map(row => ({
      id: `activity-${row.id}`, reference: `Tình trạng #${row.id}`, equipment: row.snapshotJson.equipmentCode, unit: row.snapshotJson.unitName || unitName,
      title: activityLabels[row.activity] || 'Tình trạng xe', output: row.reason,
      operator: row.createdBy?.fullName, location: row.snapshotJson.workLocation,
      target: { reports: [], days: [row], label: `Tình trạng #${row.id} · ${value(row.snapshotJson.equipmentCode)}` },
    })),
  ];
  return <div className="space-y-4">
    <fieldset disabled={busy || loading} className="grid items-end gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 sm:p-4 xl:grid-cols-[minmax(10rem,1fr)_minmax(0,2fr)_minmax(0,1.5fr)_auto]">
      <label className="min-w-0 text-sm font-semibold">Ngày duyệt<input aria-label="Ngày duyệt nhật ký" type="date" max={reportToday()} value={date}
        onChange={event => { if (event.target.value) { setDate(event.target.value); setAsset(''); resetPreview(); } }} className={input} /></label>
      <label className="min-w-0 text-sm font-semibold">Đơn vị<SelectText aria-label="Đơn vị duyệt ngày" value={unit}
        onChange={next => { setUnit(next); setAsset(''); resetPreview(); }} className={input}>
        <option value="">Chọn đơn vị</option>{units.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </SelectText></label>
      <label className="min-w-0 text-sm font-semibold">Xe/MMTB<SelectText aria-label="Xe duyệt trong ngày" value={asset}
        onChange={next => { setAsset(next); resetPreview(); }} className={input}>
        <option value="">Toàn bộ xe trong đơn vị</option>{assetChoices.map(([key, code]) => <option key={key} value={key}>{code}</option>)}
      </SelectText></label>
      <Button type="button" className="min-h-11 sm:justify-self-end" disabled={busy || loading || !unit} onClick={() => void preview()}>
        {loading ? 'Đang tải…' : 'Xem các dòng chờ duyệt'}
      </Button>
    </fieldset>
    {error && !returnTarget && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {!loading && rows === null && !error && <p className="text-sm text-slate-600">Chọn ngày và đơn vị để xem các dòng chờ duyệt.</p>}
    {rows !== null && <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-semibold">{count} dòng chờ duyệt ngày {date.split('-').reverse().join('/')}</p>
      {count > 0 && <div className="ml-auto flex flex-wrap justify-end gap-2">
        {days.length > 0 && canUseScreen('vehicleDayReports', 'cancel') && <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => openReturn({ reports: [], days, label: `${days.length} dòng tình trạng xe` })}>Trả lại tình trạng xe</Button>}
        {canUseScreen('dailyReports', 'confirm') && <Button type="button" className="min-h-11" disabled={busy || !canReview(batch, 'confirm')} onClick={() => void review('confirm', batch)}>Duyệt tất cả</Button>}
      </div>}
    </div>}
    <Modal isOpen={!!returnTarget} title="Trả lại tình trạng xe" subtitle={returnTarget?.label}
      onClose={() => { if (!busy) closeReturn(); }} footer={<>
        <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={closeReturn}>Hủy</Button>
        <Button type="submit" form="day-review-return" variant="danger" className="min-h-11" disabled={busy || !reason.trim()}>Xác nhận trả lại</Button>
      </>}>
      {returnTarget && <form id="day-review-return" className="space-y-3" onSubmit={event => {
        event.preventDefault(); void review('reject', returnTarget);
      }}>
        <label className="block text-sm font-semibold">Lý do trả lại
          <textarea required rows={3} aria-label="Lý do từ chối ngày" value={reason} maxLength={2000} disabled={busy}
            onChange={event => setReason(event.target.value)} className={input} />
        </label>
        {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      </form>}
    </Modal>
    <DataTable data={tableRows} isLoading={loading} showSearch={false} showExport={false} showPagination={false} useGlobalFilters={false}
      title="Nhật ký chờ duyệt" tableClassName="[&_thead]:text-xs [&_tbody_td]:text-sm [&_tbody_td]:leading-relaxed sm:[&_tbody_td]:py-3"
      primaryColumns={['equipment', 'unit', 'title', 'output', 'actions']} columns={[
        { key: 'equipment', title: 'Mã xe/MMTB', render: row => <span className="font-semibold">{value(row.equipment)}</span> },
        { key: 'unit', title: 'Đơn vị', render: row => value(row.unit) },
        { key: 'title', title: 'Công việc / Tình trạng', render: row => value(row.title) },
        { key: 'output', title: 'Khối lượng / Lý do', render: row => value(row.output) },
        { key: 'operator', title: 'Nhân sự', render: row => value(row.operator) },
        { key: 'location', title: 'Vị trí', render: row => value(row.location) },
        { key: 'reference', title: 'Mã nhật ký', render: row => row.target.reports[0]?.displayCode || row.reference },
        { key: 'actions', title: 'Tác vụ', width: '175px', render: row => (
          <fieldset aria-label={`Tác vụ ${row.target.label}`} disabled={busy} className="flex flex-wrap justify-end gap-2">
            {row.target.reports[0] && <>
              <OpenRecordAction kind="diary" to={diaryRecordPath(row.target.reports[0].id)} state={{ dailyListSearch: search }} />
              <DiaryRowTools row={row.target.reports[0]} search={search} />
            </>}
            {canReview(row.target, 'confirm') && <Button type="button" size="sm" variant="outline" className="min-h-11 text-emerald-800 sm:min-h-9"
              onClick={() => void review('confirm', row.target)}>Duyệt</Button>}
            {canReview(row.target, 'cancel') && <Button type="button" size="sm" variant="outline" className="min-h-11 sm:min-h-9"
              onClick={() => openReturn(row.target)}>Trả lại</Button>}
          </fieldset>
        ) },
      ]} />
  </div>;
}
