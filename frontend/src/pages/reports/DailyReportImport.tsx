import { SelectText } from '../../components/common/SelectText';
import { useState } from 'react';
import { dailyReportsApi, type DailyContext } from '../../api/dailyReportsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import type { DailyForm, DailyReportCreateState } from '../../utils/dailyReportForm';
import { mapDailyImportRow, parseDailyReportSheet } from '../../utils/dailyReportImport';
import { readExcelFile } from '../../utils/excelFile';
import { dailyDuplicateKey } from '../../utils/dailyReportDuplicates';

export function DailyReportImport({ month, initialUnit, units, onClose, onImport }: {
  month: string;
  initialUnit: string;
  units: DailyContext['units'];
  onClose: () => void;
  onImport: (unitId: string, imported: NonNullable<DailyReportCreateState['imported']>) => void;
}) {
  const [unit, setUnit] = useState(units.some(item => String(item.id) === initialUnit) ? initialUnit : '');
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<string[]>([]), [sheet, setSheet] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [preview, setPreview] = useState<Array<{ row: DailyForm; line: number; issues: string[]; warnings?: string[] }>>([]), [outsideMonth, setOutsideMonth] = useState(0), [start, setStart] = useState(1);
  const selectFile = async (next?: File) => {
    if (!next) return; setBusy(true); setError(''); setPreview([]); setFile(next); setSheets([]); setSheet('');
    try { const book = await readExcelFile(next, { maxMegabytes: 100, bookSheets: true }); setSheets(book.SheetNames); setSheet(book.SheetNames[0] || ''); }
    catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const inspect = async () => {
    if (!file || !sheet || !unit || busy) return; setBusy(true); setError(''); setPreview([]);
    try {
      const book = await readExcelFile(file, { maxMegabytes: 100, sheets: sheet });
      const parsed = parseDailyReportSheet(book.Sheets[sheet], month, !!book.Workbook?.WBProps?.date1904);
      if (!parsed.rows.length) throw new Error(`Không có dòng báo cáo thuộc tháng ${month} trong sheet đã chọn.`);
      const contexts = new Map<string, Awaited<ReturnType<typeof dailyReportsApi.context>>>();
      const existing = new Map<string, Awaited<ReturnType<typeof dailyReportsApi.duplicates>>>();
      for (const date of [...new Set(parsed.rows.map(row => row.date).filter(Boolean))]) {
        const [refs, duplicates] = await Promise.all([dailyReportsApi.context(date, Number(unit)), dailyReportsApi.duplicates(date, Number(unit))]);
        contexts.set(date, refs); existing.set(date, duplicates);
      }
      const result = await Promise.all(parsed.rows.map(async source => {
        const mapped = mapDailyImportRow(source, contexts.get(source.date) || { units: [], assets: [], jobs: [] }, month, unit);
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ sheet, unit, line: source.line, date: source.date, values: source.values }))));
        hash[6] = (hash[6] & 15) | 64; hash[8] = (hash[8] & 63) | 128;
        const hex = [...hash.slice(0, 16)].map(value => value.toString(16).padStart(2, '0')).join('');
        mapped.row.clientRequestId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
        return { ...mapped, line: source.line };
      }));
      const groups = new Map<string, number[]>();
      for (const item of result) { const key = dailyDuplicateKey(item.row); if (key) groups.set(key, [...(groups.get(key) || []), item.line]); }
      setPreview(result.map(item => {
        const key = dailyDuplicateKey(item.row), warnings: string[] = [];
        const lines = key ? (groups.get(key) || []).filter(line => line !== item.line) : [];
        if (lines.length) warnings.push(`Cảnh báo trùng ngày, nhân sự và xe/MMTB với dòng Excel ${lines.join(', ')}.`);
        const duplicates = key ? (existing.get(item.row.reportDate) || []).filter(row => dailyDuplicateKey({ ...row, managementUnitId: unit }) === key) : [];
        if (duplicates.length) warnings.push(`Đã có ${duplicates.length} báo cáo cùng ngày, nhân sự và xe/MMTB trong dữ liệu đã lưu.`);
        return { ...item, warnings };
      })); setOutsideMonth(parsed.outsideMonth); setStart(1);
    } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const selected = preview.slice(start - 1, start + 49), problems = selected.filter(item => item.issues.length);
  const close = () => { if (!busy) onClose(); };
  const applyRows = () => onImport(unit, {
    rows: selected.map(item => item.row),
    notice: `Đã đưa ${selected.length} dòng của sheet ${sheet} vào bảng kiểm tra (${start}–${Math.min(preview.length, start + 49)}/${preview.length}). ${problems.length ? `${problems.length} dòng cần sửa trước khi lưu.` : 'Dữ liệu chưa được lưu.'}`,
  });
  return <Modal isOpen onClose={close} title="Nhập báo cáo ngày từ Excel" subtitle={`Tháng ${month.slice(5)}/${month.slice(0, 4)}`} size="xl" footer={<>
    <Button variant="outline" disabled={busy} onClick={close}>Đóng</Button>
    {!!preview.length && <Button disabled={busy || !selected.length} onClick={applyRows}>Đưa {selected.length} dòng vào bảng kiểm tra</Button>}
  </>}>
      <div className="space-y-3">
        <label className="block text-sm font-semibold">Đơn vị / Xí nghiệp
          <SearchableSelect ariaLabel="Đơn vị nhập Excel" appearance="form" className="mt-1" heightClass="min-h-11" value={unit} emptyValue="" placeholder="Chọn đơn vị / Xí nghiệp" disabled={busy || !units.length} options={units.map(item => ({ value: String(item.id), label: item.name, subLabel: item.code }))} onChange={value => { setUnit(value); setPreview([]); }} />
        </label>
        {!units.length && <p className="text-sm text-slate-600">Không có đơn vị trong phạm vi nhập báo cáo.</p>}
        <label className="block text-sm font-semibold">
          Tệp Excel báo cáo ngày
          <input
            type="file"
            accept=".xlsx,.xls"
            disabled={busy || !unit}
            aria-describedby="daily-report-excel-formats"
            className="mt-1 block min-h-11 w-full rounded-lg border p-2 font-normal file:mr-3 file:rounded-md file:border-0 file:bg-emerald-50 file:px-3 file:py-1 file:font-semibold file:text-emerald-800 disabled:opacity-50"
            onChange={event => void selectFile(event.currentTarget.files?.[0])}
          />
        </label>
        <p id="daily-report-excel-formats" className="text-sm text-slate-600">Hỗ trợ .xlsx và .xls, tối đa 100 MB.</p>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {!!sheets.length && <><label className="block text-sm font-semibold">Sheet báo cáo<SelectText aria-label="Sheet báo cáo Excel" disabled={busy} className="mt-1 min-h-11 w-full rounded-lg border bg-white p-2 text-base" value={sheet} onChange={value => { setSheet(value); setPreview([]); setError(''); }}><option value="">Chọn sheet</option>{sheets.map(name => <option key={name}>{name}</option>)}</SelectText></label>
        <Button variant="outline" disabled={busy || !sheet || !unit} onClick={() => void inspect()}>Kiểm tra Excel</Button></>}
        {busy && <p role="status" className="text-sm text-slate-600">Đang đọc và đối chiếu…</p>}
        {!!preview.length && <><p className="text-sm">{preview.length} dòng được kiểm tra{preview.some(item => !item.row.reportDate) ? ` (gồm ${preview.filter(item => !item.row.reportDate).length} dòng chưa xác định ngày)` : ' trong tháng'} · {outsideMonth} dòng ngoài tháng không được chọn. Không nhập cột Số giờ thực tế của mẫu cũ; đồng hồ và nhiên liệu định mức được tính lại khi lưu.</p>
          <label className="block text-sm font-semibold">Bắt đầu từ dòng dữ liệu<input aria-label="Bắt đầu từ dòng dữ liệu" type="number" min={1} max={preview.length} className="mt-1 min-h-11 w-full rounded-lg border p-2 text-base" value={start} onChange={event => setStart(Math.max(1, Math.min(preview.length, Number(event.target.value) || 1)))} /></label>
          <p className="text-sm">Đang chọn {start}–{Math.min(preview.length, start + 49)} · {problems.length} dòng cần kiểm tra. Ngày nhập vẫn theo thời hạn D+3; dữ liệu chưa được ghi.</p>
          <div className="max-h-64 space-y-2 overflow-auto rounded-lg border p-3 text-sm">{selected.map(item => <div key={item.row.clientRequestId} className={item.issues.length ? 'text-rose-800' : item.warnings?.length ? 'text-amber-800' : 'text-emerald-800'}><b>Dòng Excel {item.line}</b> · {item.row.reportDate || 'Thiếu ngày'} · {item.issues.length ? item.issues.join(' ') : 'Đã khớp mã xe, công việc và đội trưởng.'}{item.warnings?.map(warning => <p key={warning}>{warning}</p>)}</div>)}</div>
        </>}
      </div>
    </Modal>;
}
