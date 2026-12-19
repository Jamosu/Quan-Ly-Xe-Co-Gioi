import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { fleetOperationsApi, DayContext, DayReport, MeterChange } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { useAppStore } from '../../store/useAppStore';
import { httpsLinkError } from '../../utils/documentLinks';
import { reportToday } from '../../utils/dailyReportForm';

const input = 'mt-1 min-h-11 w-full rounded-xl border bg-white p-2 text-base sm:text-sm';
export const dayActivityLabels: Record<string, string> = { WORKING: 'Đang làm việc', DOWNTIME: 'Xe nghỉ', READY_IDLE: 'Sẵn sàng, không hoạt động', BROKEN_WAITING: 'Hỏng, chờ xử lý', IN_WORKSHOP: 'Đang sửa chữa / bảo dưỡng', UNREPORTED: 'Chưa báo cáo' };
const statusLabels: Record<string, string> = { DRAFT: 'Nháp', SUBMITTED_ON_TIME: 'Chờ Trưởng Cơ giới XN', ACCEPTED: 'Đã duyệt', REVISION_REQUESTED: 'Cần sửa' };
export function DiaryControlsPage({ embeddedMode, preset, onSaved }: { embeddedMode?: 'meters'; preset?: { reportDate: string; managementUnitId: string; assetKey: string; expectedUpdatedAt?: string }; onSaved?: () => void } = {}) {
  const path = useLocation().pathname, driver = useAppStore(state => state.currentUser?.role === 'DRIVER');
  const mode = embeddedMode || (path.endsWith('thay-dong-ho') ? 'meters' : 'activity');
  const role = useAppStore(state => state.currentUser?.role), group = usePermissions(state => state.access?.groupCode);
  const canCreate = mode === 'activity' || role === 'SUPER_ADMIN' || ['A01','A02','A03','A06'].includes(group || '');
  const screen = mode === 'meters' ? 'meterChanges' : 'vehicleDayReports';
  const [date, setDate] = useState(preset?.reportDate || reportToday()), [unit, setUnit] = useState(preset?.managementUnitId || ''), [asset, setAsset] = useState(preset?.assetKey || '');
  const [context, setContext] = useState<DayContext>({ units: [], assets: [], reports: [], windows: [] }), [meters, setMeters] = useState<MeterChange[]>([]);
  const [lateEntryReason, setLateEntryReason] = useState('');
  const [url, setUrl] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const [receivedFuel, setReceivedFuel] = useState(''), [activity, setActivity] = useState('READY_IDLE'), [reason, setReason] = useState(''), [end, setEnd] = useState(mode === 'meters' ? new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16) : `${reportToday()}T23:59`), [meterType, setMeterType] = useState('HOURS'), [oldReading, setOldReading] = useState(''), [newReading, setNewReading] = useState('');
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [editing, setEditing] = useState<DayReport | null>(null), [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => { window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [refresh]);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    fleetOperationsApi.dayContext(date, Number(unit) || undefined).then(async data => {
      if (!active) return; setContext(data);
      if (driver && !unit && data.units.length === 1) setUnit(String(data.units[0].id));
      if (mode === 'meters' && unit && asset) { const rows = await fleetOperationsApi.meters(date, Number(unit), asset); if (active) setMeters(rows); }
    }).catch(e => active && setError(apiErrorMessage(e))).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [date, unit, asset, mode, driver, revision]);
  const run = async (operation: () => Promise<unknown>, message: string) => { setBusy(true); setError(''); try { await operation(); setNotice(message); setReason(''); setEditing(null); refresh(); onSaved?.(); } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); } };
  const save = (submit: boolean) => {
    if (!unit || !asset || !reason.trim()) { setError('Chọn đơn vị, xe và nhập lý do.'); return; }
    const common = { managementUnitId: Number(unit), assetKey: asset, reportDate: date, reason };
    if (mode === 'meters') {
      if ([oldReading, newReading].some(value => value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) || !url.trim() || !!httpsLinkError(url)) { setError('Nhập chỉ số cũ/mới không âm và link HTTPS của minh chứng.'); return; }
      const data = { data: { clientRequestId: requestId, managementUnitId: Number(unit), assetKey: asset, meterType, oldReading: Number(oldReading), newReading: Number(newReading), effectiveAt: `${end}:00+07:00`, reason }, expectedUpdatedAt: preset?.expectedUpdatedAt || '', documentUrl: url.trim() };
        return void run(() => fleetOperationsApi.changeMeter(data), 'Đã ghi nhận thay đồng hồ; lịch sử nhật ký cũ được giữ nguyên.');
    }
    if (submit && (receivedFuel === '' || !Number.isFinite(Number(receivedFuel)) || Number(receivedFuel) < 0)) { setError('Nhập nhiên liệu thực nhận, kể cả 0.'); return; }
    void run(() => fleetOperationsApi.saveDay({ ...common, lateEntryReason, receivedFuel: receivedFuel === '' ? null : Number(receivedFuel), clientRequestId: editing?.clientRequestId || crypto.randomUUID(), activity, submit, expectedVersion: editing?.version }, editing?.id), submit ? 'Đã gửi Trưởng Cơ giới XN xác nhận tình trạng.' : 'Đã lưu nháp tình trạng.');
  };
  const actions = (row: DayReport) => <div className="flex flex-wrap gap-2">{['DRAFT', 'REVISION_REQUESTED'].includes(row.status) && (driver || canUseScreen(screen, 'edit')) && <Button type="button" size="sm" variant="outline" onClick={() => { setEditing(row); setAsset(row.assetKey); setUnit(String(row.managementUnitId)); setActivity(row.activity); setReceivedFuel(String(row.snapshotJson.receivedFuel ?? '')); setReason(row.reason); setLateEntryReason(String(row.snapshotJson.lateEntryReason || '')); }}>Sửa / Gửi lại</Button>}{row.status === 'SUBMITTED_ON_TIME' && !driver && canUseScreen(screen, 'confirm') && <Button type="button" size="sm" disabled={busy} onClick={() => void run(() => fleetOperationsApi.transitionDay(row, 'confirm'), 'Đã duyệt tình trạng xe-ngày.')}>Duyệt</Button>}{['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(row.status) && !driver && canUseScreen(screen, 'cancel') && <Button type="button" size="sm" variant="outline" disabled={busy || !reason.trim()} onClick={() => void run(() => fleetOperationsApi.transitionDay(row, 'reject', reason), 'Đã trả lại kèm lý do.')}>Từ chối</Button>}</div>;
  const dayColumns: Column<DayReport>[] = [
    { key: 'asset', title: 'Xe/MMTB', render: row => `${row.snapshotJson.equipmentCode} · ${row.snapshotJson.equipmentName}` },
    { key: 'activity', title: 'Tình trạng', render: row => dayActivityLabels[row.activity] },
    { key: 'reason', title: 'Lý do', render: row => <span>{row.reason}{row.snapshotJson.returnReason && <small className="block text-red-700">Trả lại: {row.snapshotJson.returnReason}</small>}</span> },
    { key: 'receivedFuel', title: 'Nhiên liệu được cấp (l)', render: row => row.snapshotJson.receivedFuel ?? '—' },
    { key: 'notes', title: 'Ghi chú', render: row => row.snapshotJson.notes || '—' },
    { key: 'status', title: 'Trạng thái', render: row => statusLabels[row.status] }, { key: 'user', title: 'User', render: row => row.createdBy?.fullName || '—' }, { key: 'actions', title: 'Thao tác', render: actions },
  ];
  return <div className="space-y-4 p-3 sm:p-0">{driver && <Link className="text-emerald-800 underline" to="/mobile/driver">← Nhật ký công việc</Link>}<h1 className="sr-only">{mode === 'meters' ? 'Ghi nhận thay đồng hồ' : 'Tình trạng xe trong ngày'}</h1>
    <div className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-3"><label>Ngày báo cáo<input aria-label="Ngày tình trạng xe" disabled={embeddedMode === 'meters'} type="date" className={input} value={date} max={reportToday()} onChange={e => { setDate(e.target.value); setAsset(''); setEditing(null); }} /></label><label>Đơn vị cơ giới<select aria-label="Đơn vị tình trạng xe" disabled={embeddedMode === 'meters'} className={input} value={unit} onChange={e => { setUnit(e.target.value); setAsset(''); setEditing(null); }}><option value="">Chọn đơn vị</option>{context.units.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Xe/MMTB<select aria-label="Xe tình trạng ngày" disabled={embeddedMode === 'meters'} className={input} value={asset} onChange={e => { setAsset(e.target.value); setEditing(null); }}><option value="">Chọn xe</option>{context.assets.filter(row => !unit || row.managementUnitId === Number(unit)).map(row => <option key={row.assetKey} value={row.assetKey}>{row.code} · {row.name}</option>)}</select></label></div>
    {(driver || canCreate && canUseScreen(screen, 'create') || mode === 'activity' && canUseScreen(screen, 'edit')) && <div className="space-y-3 rounded-xl border bg-white p-4">{mode === 'activity' ? <label>Tình trạng không hoạt động<select aria-label="Tình trạng không hoạt động" className={input} value={activity} onChange={e => setActivity(e.target.value)}>{['READY_IDLE', 'BROKEN_WAITING', 'IN_WORKSHOP'].map(value => <option key={value} value={value}>{dayActivityLabels[value]}</option>)}</select></label> : <label>Thời điểm thay đồng hồ<input aria-label="Thời điểm thay đồng hồ" type="datetime-local" className={input} value={end} onChange={e => setEnd(e.target.value)} /></label>}{mode === 'meters' && <div className="grid gap-3 sm:grid-cols-3"><label>Loại đồng hồ<select className={input} value={meterType} onChange={e => setMeterType(e.target.value)}><option value="HOURS">Giờ máy</option><option value="KM">Km</option></select></label><label>Chỉ số cũ<input aria-label="Chỉ số cũ" className={input} type="number" min="0" step="any" value={oldReading} onChange={e => setOldReading(e.target.value)} /></label><label>Chỉ số mới<input aria-label="Chỉ số mới" className={input} type="number" min="0" step="any" value={newReading} onChange={e => setNewReading(e.target.value)} /></label></div>}{mode === 'meters' && <><label className="block">Liên kết HTTPS của biên bản<input aria-label="Đường dẫn minh chứng đồng hồ MMTB" className={input} value={url} onChange={e => setUrl(e.target.value)} /></label></>}{mode === 'activity' && <label>Nhiên liệu thực nhận (lít)<input aria-label="Nhiên liệu tình trạng xe" className={input} type="number" min="0" step="any" value={receivedFuel} onChange={e => setReceivedFuel(e.target.value)} /></label>}{mode === 'activity' && <label className="block">Nguyên nhân nhập bù<textarea aria-label="Nguyên nhân nhập bù tình trạng xe" className={input} maxLength={2000} value={lateEntryReason} onChange={e => setLateEntryReason(e.target.value)} /></label>}<label className="block">Lý do / Ý kiến xử lý<textarea aria-label="Lý do tình trạng xe" className={input} maxLength={2000} rows={3} value={reason} onChange={e => setReason(e.target.value)} /></label><div className="flex flex-wrap gap-2"><Button type="button" disabled={busy || loading} onClick={() => save(true)}>{mode === 'activity' ? editing ? 'Sửa và gửi lại Trưởng Cơ giới XN' : 'Gửi Trưởng Cơ giới XN' : 'Lưu sự kiện thay đồng hồ'}</Button>{mode === 'activity' && <Button type="button" variant="outline" disabled={busy || loading} onClick={() => save(false)}>Lưu nháp</Button>}{editing && <Button type="button" variant="outline" onClick={() => { setEditing(null); setReason(''); }}>Hủy sửa</Button>}</div></div>}
    {error && <p role="alert" className="text-red-700">{error}</p>}{notice && <p role="status" className="text-emerald-800">{notice}</p>}
    {mode === 'activity' && <DataTable data={context.reports} columns={dayColumns} primaryColumns={['asset', 'activity', 'reason', 'receivedFuel', 'status', 'user', 'actions']} isLoading={loading} showExport={false} useGlobalFilters={false} />}
    {mode === 'meters' && <DataTable data={meters} columns={[{ key: 'effectiveAt', title: 'Thời điểm', render: row => new Date(row.effectiveAt).toLocaleString('vi-VN') }, { key: 'meterType', title: 'Đồng hồ' }, { key: 'oldReading', title: 'Chỉ số cũ' }, { key: 'newReading', title: 'Chỉ số mới' }, { key: 'reason', title: 'Lý do' }, { key: 'user', title: 'User', render: row => row.createdBy?.fullName || '—' }, { key: 'document', title: 'Minh chứng', render: row => row.documentUrl ? <a href={row.documentUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-800 underline">Mở biên bản</a> : row.documentName && <Button type="button" size="sm" variant="outline" onClick={() => void fleetOperationsApi.meterDocument(row).catch(e => setError(apiErrorMessage(e)))}>Tải biên bản</Button> }]} isLoading={loading} showExport={false} useGlobalFilters={false} />}
  </div>;
}
