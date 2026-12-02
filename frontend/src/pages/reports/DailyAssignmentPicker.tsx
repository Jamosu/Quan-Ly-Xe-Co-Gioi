import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DailyAssignment, DailyContext, dailyReportsApi } from '../../api/dailyReportsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { DataTable } from '../../components/data-display/DataTable';
import { reportToday } from '../../utils/dailyReportForm';

export function DailyAssignmentPicker({ date: initialDate, unit: initialUnit, units, search, revision = 0 }: {
  date: string; unit: string; units: DailyContext['units']; search: string; revision?: number;
}) {
  const navigate = useNavigate();
  const [date, setDate] = useState(initialDate), [unit, setUnit] = useState(initialUnit);
  const [rows, setRows] = useState<DailyAssignment[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    dailyReportsApi.assignments(date, controller.signal).then(data => { if (!controller.signal.aborted) setRows(data); })
      .catch(e => { if (!controller.signal.aborted) { setRows([]); setError(apiErrorMessage(e)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [date, revision]);
  const choose = (row: DailyAssignment) => {
    const next = new URLSearchParams(search); next.set('view', 'assignments'); next.set('assignmentId', String(row.id)); next.delete('reportId');
    next.set('date', date); next.set('month', date.slice(0, 7)); next.set('unit', String(row.managementUnitId));
    navigate(`/nhap-bao-cao-ngay?${next}`);
  };
  return <div className="min-w-0 space-y-4">
    <div className="grid items-end gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 sm:p-4">
      <label className="min-w-0 text-sm font-semibold">Ngày làm việc<input aria-label="Ngày chọn công việc nhật ký" type="date" max={reportToday()} value={date} onChange={e => { if (e.target.value) setDate(e.target.value); }} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-emerald-600 sm:text-sm" /></label>
      <label className="min-w-0 text-sm font-semibold">Đơn vị / Xí nghiệp<SearchableSelect ariaLabel="Đơn vị chọn công việc nhật ký" value={unit} onChange={setUnit} emptyValue="" placeholder="Tất cả đơn vị trong phạm vi" options={units.map(row => ({ value: String(row.id), label: row.name }))} className="mt-1" heightClass="min-h-11" /></label>
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <DataTable data={rows.filter(row => !unit || String(row.managementUnitId) === unit).map(row => ({
      ...row, searchText: `${row.snapshotJson.assetCode} ${row.snapshotJson.assetName} ${row.snapshotJson.driverName}`,
    }))} isLoading={loading} useGlobalFilters={false} showExport={false} pageSize={15} searchKeys={['title', 'workLocation', 'searchText']}
      title="Công việc đã phân công" tableClassName="[&_thead]:text-xs [&_tbody_td]:text-sm [&_tbody_td]:leading-relaxed sm:[&_tbody_td]:py-3"
      primaryColumns={['title', 'unit', 'asset', 'driver', 'reportCountForDay', 'actions']} columns={[
        { key: 'title', title: 'Công việc', render: row => <span className="font-semibold">{row.title}</span> },
        { key: 'unit', title: 'Đơn vị', render: row => row.snapshotJson.unitName || '—' },
        { key: 'asset', title: 'Xe/MMTB', render: row => <><span className="font-semibold">{row.snapshotJson.assetCode}</span><p className="text-slate-500">{row.snapshotJson.assetName}</p></> },
        { key: 'driver', title: 'Tài xế', render: row => row.snapshotJson.driverName || '—' },
        { key: 'workLocation', title: 'Vị trí' },
        { key: 'reportCountForDay', title: 'Nhật ký trong ngày', render: row => row.reportCountForDay == null ? '—' : row.reportCountForDay === 0 ? 'Chưa nhập' : `${row.reportCountForDay} dòng đã lưu` },
        { key: 'actions', title: 'Tác vụ', render: row => <Button variant="outline" onClick={() => choose(row)}>Nhập theo việc</Button> },
      ]} />
  </div>;
}
