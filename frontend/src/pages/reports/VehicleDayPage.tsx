import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { FileText, Printer } from 'lucide-react';
import { fleetOperationsApi, VehicleMonthBase, VehicleMonthDiary, VehicleMonthFuel, VehicleMonthQuery } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { ExcelExportPhase, ExcelExportProgressButton, paintExcelExportProgress } from '../../components/common/ExcelExportButton';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, usePermissions } from '../../store/usePermissions';
import { reportToday, validReportMonth } from '../../utils/dailyReportForm';
import { VehicleDayDetails } from './VehicleDayDetails';
import { vehicleFuelWorkbook } from '../../utils/vehicleMonthWorkbook';
import { vehicleDiaryWorkbook } from '../../utils/vehicleDiarySheet';
import { VehicleDiaryPrint, VehicleDiaryReport, VehicleFuelReport } from './VehicleDiaryReport';

const activityPath = '/bao-cao/xe-ngay';
const fuelPath = '/bao-cao/nhien-lieu-theo-xe';
const dateLabel = (date: string) => date.split('-').reverse().join('/');

export function VehicleDayPage({ fuel = false }: { fuel?: boolean }) {
  const [params, setParams] = useSearchParams();
  const currentMonth = reportToday().slice(0, 7), incomingDate = params.get('date') || '';
  const month = params.get('month') ?? (incomingDate ? incomingDate.slice(0, 7) : currentMonth);
  const validMonth = validReportMonth(month) === month && month <= currentMonth;
  const assetKey = params.get('assetKey') || '', unit = Number(params.get('unit')) || undefined;
  const complexCode = useAppStore(state => state.selectedKLH), regionCode = useAppStore(state => state.selectedRegion);
  const userId = useAppStore(state => state.currentUser?.id);
  const access = usePermissions(state => state.access);
  const [result, setResult] = useState<{ key: string; data: VehicleMonthDiary | VehicleMonthFuel } | null>(null);
  const [options, setOptions] = useState<{ key: string; assets: VehicleMonthBase['assets'] } | null>(null);
  const [error, setError] = useState(''), [exportError, setExportError] = useState('');
  const [revision, setRevision] = useState(0), [loading, setLoading] = useState(false), [exporting, setExporting] = useState<'excel' | 'word' | 'print' | null>(null);
  const [excelPhase, setExcelPhase] = useState<ExcelExportPhase | null>(null);
  const [printable, setPrintable] = useState<{ data: VehicleMonthDiary | VehicleMonthFuel; month: string } | null>(null);
  const [detail, setDetail] = useState<{ date: string; unit: number } | null>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const scopeKey = JSON.stringify([fuel, month, complexCode, regionCode, unit, userId, access?.groupId, access?.permissions]);
  const resultKey = JSON.stringify([scopeKey, assetKey, revision]);
  const active = result?.key === resultKey ? result.data : null;
  const query: VehicleMonthQuery = { month, ...(assetKey ? { assetKey } : {}), managementUnitId: unit, complexCode, regionCode };
  const load = fuel ? fleetOperationsApi.vehicleFuelMonth : fleetOperationsApi.vehicleMonth;
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, []);
  useEffect(() => {
    if (!validMonth) return;
    const controller = new AbortController();
    setDetail(null); setError(''); setExportError(''); setLoading(true);
    load(query, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setResult({ key: resultKey, data });
      if (!assetKey) setOptions({ key: scopeKey, assets: data.assets });
      if (!fuel && incomingDate.slice(0, 7) === month && 'rows' in data) {
        const row = data.rows.find(row => row.date === incomingDate);
        if (row) setDetail({ date: row.date, unit: row.unitId });
      }
    }).catch(error => { if (!controller.signal.aborted) setError(apiErrorMessage(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [resultKey, validMonth, incomingDate]);
  useEffect(() => {
    if (!validMonth || !assetKey || options?.key === scopeKey) return;
    const controller = new AbortController();
    const { assetKey: _, ...scope } = query;
    load(scope, controller.signal).then(data => {
      if (!controller.signal.aborted) setOptions({ key: scopeKey, assets: data.assets });
    }).catch(() => { /* The selected report can still be viewed if options cannot be refreshed. */ });
    return () => controller.abort();
  }, [scopeKey, validMonth, Boolean(assetKey)]);
  useEffect(() => { if (detail) detailsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [detail]);

  function change(field: 'assetKey' | 'month', value: string) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (value) next.set(field, value); else next.delete(field);
      if (!next.has('month')) next.set('month', month);
      next.delete('date');
      return next;
    });
  }

  function outputMonth(action: 'excel' | 'word' | 'print') {
    if (!assetKey || !active || exporting) return;
    setExporting(action); setExportError('');
    if (action === 'excel') setExcelPhase('fetch');
    void load(query, undefined, true).then(async data => {
      const suffix = (data.assets[0]?.code || 'MMTB') + '_' + month;
      if (action === 'print') {
        flushSync(() => setPrintable({ data, month }));
        window.print();
        return;
      }
      const diary = 'rows' in data;
      let file: Blob;
      if (action === 'word') {
        const { vehicleReportWord } = await import('../../utils/vehicleReportWord');
        file = await vehicleReportWord(data, month);
      } else {
        setExcelPhase('build');
        await paintExcelExportProgress();
        const book = diary ? await vehicleDiaryWorkbook(data, month) : await vehicleFuelWorkbook(data);
        file = new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        setExcelPhase('download');
        await paintExcelExportProgress();
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = (diary ? 'BM04_Bang_tong_hop_hoat_dong_' : 'BM05_Bang_ke_nhien_lieu_') + suffix + (action === 'word' ? '.docx' : '.xlsx');
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }).catch(error => setExportError(apiErrorMessage(error))).finally(() => {
      setExcelPhase(null);
      setExporting(null);
    });
  }

  useEffect(() => {
    const afterPrint = () => setPrintable(null);
    window.addEventListener('afterprint', afterPrint);
    return () => window.removeEventListener('afterprint', afterPrint);
  }, []);

  const selected = active?.assets.find(asset => asset.assetKey === assetKey);
  const available = options?.key === scopeKey ? options.assets : active?.assets || [];
  const assetOptions = available.map(asset => ({ value: asset.assetKey, label: `${asset.code} · ${asset.name}` }));
  const canOutput = canUsePath(fuel ? fuelPath : activityPath, 'export');
  const outputDisabled = !active || !assetKey || loading || !!exporting;
  const otherPath = fuel ? activityPath : fuelPath;
  const otherParams = new URLSearchParams({ month, ...(assetKey ? { assetKey } : {}), ...(unit ? { unit: String(unit) } : {}) });

  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">{fuel ? 'Bảng kê nhiên liệu xe' : 'Nhật ký hoạt động xe'}</h1>
    <section aria-label="Bộ lọc báo cáo theo xe" className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="min-w-0"><label htmlFor="vehicle-month-asset" className="mb-1 block text-sm font-semibold text-slate-700">Xe / MMTB</label>
          <SearchableSelect inputId="vehicle-month-asset" ariaLabel="Xe / MMTB" options={assetOptions} value={assetKey} onChange={value => change('assetKey', value)} clearable heightClass="h-11" placeholder="Tìm theo mã hoặc tên xe/MMTB" />
        </div>
        <label className="text-sm font-semibold text-slate-700">Tháng báo cáo<input aria-label="Tháng báo cáo" type="month" max={currentMonth} value={month} onChange={event => change('month', event.target.value)} className="mt-1 block h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-base" /></label>
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {canUsePath(otherPath) && <Link to={`${otherPath}?${otherParams}`} className="inline-flex min-h-10 items-center rounded-xl border border-slate-200 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">{fuel ? 'Nhật ký hoạt động xe' : 'Bảng kê nhiên liệu xe'}</Link>}
        {canOutput && <Button variant="outline" disabled={outputDisabled} icon={<Printer className="h-4 w-4" />} onClick={() => outputMonth('print')}>{exporting === 'print' ? 'Đang chuẩn bị…' : 'In chi tiết'}</Button>}
        {canOutput && <Button variant="outline" disabled={outputDisabled} icon={<FileText className="h-4 w-4" />} onClick={() => outputMonth('word')}>{exporting === 'word' ? 'Đang xuất Word…' : 'Xuất Word'}</Button>}
        {canOutput && <ExcelExportProgressButton phase={excelPhase} disabled={outputDisabled} onClick={() => outputMonth('excel')} />}
      </div>
    </section>
    {!validMonth && <p role="alert" className="text-red-700">Chọn tháng báo cáo hợp lệ, đến tháng hiện tại.</p>}
    {validMonth && (error || exportError) && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error || exportError}</p>}
    {validMonth && loading && <p role="status" className="rounded-xl border bg-white p-3 text-sm text-slate-600">Đang tải báo cáo…</p>}
    {validMonth && !assetKey && !loading && !error && <p className="rounded-xl border bg-white p-3 text-sm text-slate-600">{available.length ? 'Chọn một xe/MMTB để xem dữ liệu trong tháng.' : 'Không có xe/MMTB trong phạm vi tháng đã chọn.'}</p>}
    {selected && active && <p className="text-sm font-semibold text-slate-700">{selected.code} · {selected.name} · {dateLabel(active.from)} – {dateLabel(active.to)}</p>}
    {selected && active && 'rows' in active && <>
      <p className="text-sm text-slate-600">{new Set(active.rows.filter(row => row.official && row.kind === 'WORK').map(row => row.date)).size} ngày có công việc đã xác nhận. Bản in và file xuất chỉ gồm các dòng đã xác nhận.</p>
      <VehicleDiaryReport key={resultKey} data={active} onOpen={row => setDetail({ date: row.date, unit: row.unitId })} />
      {detail && <section ref={detailsRef} className="scroll-mt-24 space-y-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Chi tiết ngày {dateLabel(detail.date)}</h2><Button size="sm" variant="outline" onClick={() => setDetail(null)}>Đóng</Button></div>
        <VehicleDayDetails date={detail.date} assetKey={assetKey} unit={detail.unit} />
      </section>}
    </>}
    {selected && active && 'groups' in active && <VehicleFuelReport key={resultKey} data={active} />}
    {printable && ('rows' in printable.data
      ? <VehicleDiaryPrint data={printable.data} month={printable.month} />
      : <VehicleFuelReport data={printable.data} print />)}
  </div>;
}
