import { DriveFileButton } from '../common/DriveFileSource';
import { SelectText } from '../common/SelectText';
import React, { useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { Upload } from 'lucide-react';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { Column, DataTable } from '../data-display/DataTable';
import { FleetReport, FleetReportRow, ReportCategory } from '../../api/fleetReportApi';
import { ReportExcelScope, ReportExportContext } from '../../utils/fleetReportExcel';
import { COMPARISON_STATES, comparisonWorkbook, readReportComparison, ReportComparison, ReportComparisonRow } from '../../utils/fleetReportComparison';

export const FleetReportComparisonButton: React.FC<{ report: FleetReport; category: ReportCategory; scope: ReportExcelScope; getSnapshot: () => { rows: FleetReportRow[]; context: ReportExportContext }; disabled: boolean }> = ({ report, category, scope, getSnapshot, disabled }) => {
  const alive = useRef(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [comparison, setComparison] = useState<ReportComparison | null>(null);
  const [stateFilter, setStateFilter] = useState('all');
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const upload = async (file?: File) => {
    if (!file || disabled) return;
    const snapshot = getSnapshot();
    setOpen(true); setBusy(true); setError(''); setComparison(null); setStateFilter('all');
    try { const result = await readReportComparison(file, report, category, scope, snapshot.rows, snapshot.context); if (alive.current) setComparison(result); }
    catch (err) { if (alive.current) setError((err as Error).message); }
    finally { if (alive.current) setBusy(false); }
  };
  const values = (row?: Record<string, unknown>) => row ? <dl className="space-y-1">{Object.entries(row).map(([field, value]) => <div key={field}><dt className="text-slate-500">{field}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl> : 'Không có dòng';
  const metadataText = (field: string, value: unknown) => {
    if (field === 'Chế độ') return ({ all: 'Toàn bộ phạm vi', current: 'Hiện tại', period: 'Trong kỳ' } as Record<string, string>)[String(value)] || String(value || 'Chưa ghi nhận');
    if (field === 'Ngày lấy dữ liệu' && value && !Number.isNaN(new Date(String(value)).getTime())) return new Date(String(value)).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    return String(value || 'Chưa ghi nhận');
  };
  const columns: Column<ReportComparisonRow>[] = [
    { key: 'key', title: 'Mã xe', minWidth: '150px' },
    { key: 'state', title: 'Kết quả', minWidth: '190px', render: row => <div><b>{COMPARISON_STATES[row.state]}</b><p>{row.message}</p></div> },
    { key: 'changes', title: 'Các trường khác', minWidth: '240px', render: row => row.changes.length ? <dl className="space-y-2">{row.changes.map(change => <div key={change.field}><dt className="font-semibold">{change.field}</dt><dd>File: {String(change.file)}</dd><dd>DB: {String(change.db)}</dd></div>)}</dl> : '—' },
    { key: 'file', title: 'Dữ liệu file', minWidth: '240px', render: row => values(row.file) },
    { key: 'db', title: 'Dữ liệu DB đang chọn', minWidth: '240px', render: row => values(row.db) },
  ];
  const fileColumns: Column<Record<string, unknown>>[] = Object.keys(comparison?.fileRows[0] || {}).map(key => ({ key, title: key, minWidth: '150px', render: row => String(row[key] ?? '') }));
  return <>
    <DriveFileButton label="Đối chiếu Excel từ Drive" disabled={disabled || busy} onRead={files => upload(files[0])} />
    <Modal isOpen={open} size="3xl" title="Đối chiếu Excel với báo cáo DB" subtitle={comparison?.filename} onClose={() => { if (!busy) setOpen(false); }}>
      <p className="mb-3 text-sm text-slate-600">Đối chiếu với toàn bộ kết quả lọc. Tệp chỉ dùng để xem.</p>
      {busy && <p role="status">Đang đọc file và đối chiếu…</p>}
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {comparison && <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">{[['Phạm vi trong file', comparison.metadata], ['Phạm vi DB đối chiếu', comparison.dbMetadata]].map(([title, metadata]) => <section key={String(title)} className="rounded-xl bg-slate-50 p-3"><h4 className="mb-2 text-sm font-semibold">{String(title)}</h4><dl className="space-y-1 text-xs">{['Báo cáo', 'Kỳ', 'Mã KLH', 'Chế độ', 'Ngày lấy dữ liệu'].map(field => <div key={field}><dt className="text-slate-500">{field}</dt><dd>{metadataText(field, (metadata as Record<string, unknown>)[field])}</dd></div>)}</dl></section>)}</div>
        {comparison.warnings.length > 0 && <div role="note" className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{comparison.warnings.map(warning => <p key={warning}>{warning}</p>)}<p>“Chỉ trong tệp/DB” là kết quả đối chiếu theo bộ lọc.</p></div>}
        <div className="flex flex-wrap gap-2 text-xs">{Object.entries(COMPARISON_STATES).map(([state, label]) => <span key={state} className="rounded-lg bg-slate-100 px-2 py-1">{label}: {comparison.rows.filter(row => row.state === state).length}</span>)}</div>
        <label className="block text-sm">Nhóm kết quả <SelectText aria-label="Nhóm kết quả đối chiếu" value={stateFilter} onChange={value => setStateFilter(value)} className="ml-2 max-w-full rounded-lg border border-slate-200 p-2"><option value="all">Tất cả</option>{Object.entries(COMPARISON_STATES).map(([state, label]) => <option key={state} value={state}>{label}</option>)}</SelectText></label>
        <DataTable tableClassName="[&_td]:align-top" columns={columns} data={comparison.rows.filter(row => stateFilter === 'all' || row.state === stateFilter)} useGlobalFilters={false} title="Kết quả đối chiếu" exportLabel="Tải kết quả đối chiếu XLSX" onExport={filtered => XLSX.writeFile(comparisonWorkbook(comparison, filtered), 'Ket_qua_doi_chieu_bao_cao.xlsx', { compression: true })} searchKeys={['key', 'message']} />
        <DataTable tableClassName="[&_td]:align-top" columns={fileColumns} data={comparison.fileRows} useGlobalFilters={false} title={`Dữ liệu trong file · ${comparison.fileRows.length} dòng`} showExport={false} />
      </div>}
    </Modal>
  </>;
};
