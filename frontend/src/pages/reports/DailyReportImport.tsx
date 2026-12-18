import { showExcelImportError } from '../../utils/excelImport';
import { useState } from 'react';
import { dailyReportsApi, type DailyContext, type DailyEntry } from '../../api/dailyReportsApi';
import { matchingWorkLocations } from '../../api/workLocationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { ImportReviewTable } from '../../components/common/ImportReview';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { SelectText } from '../../components/common/SelectText';
import { dailyPayload, dateInMonth } from '../../utils/dailyReportForm';
import {
  completeDailyReportReferences, dailyImportFields, diaryReferenceSheetNames, downloadDailyReportTemplate,
  mapDailyImportRow, parseDailyReportSheet,
} from '../../utils/dailyReportImport';
import { readExcelFile } from '../../utils/excelFile';
import type { ImportReviewRow, ImportReviewSource } from '../../utils/importFeedback';

const fields = dailyImportFields.map(field => ({
  key: field.key, label: field.label,
  aliases: field.key === 'workDate' ? ['ngày'] : field.key === 'teamLeaderName' ? ['đội trưởng'] : [],
}));

export function DailyReportImport({ month, initialUnit, units, onClose, onSaved }: {
  month: string;
  initialUnit: string;
  units: DailyContext['units'];
  onClose: () => void;
  onSaved: (unitId: string, reports: DailyEntry[]) => void;
}) {
  const [unit, setUnit] = useState(units.some(item => String(item.id) === initialUnit) ? initialUnit : units.length === 1 ? String(units[0].id) : '');
  const [file, setFile] = useState<File>();
  const [sheets, setSheets] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<{ rows: ImportReviewRow[]; source: ImportReviewSource; proposalLines?: Set<number>; canConfirm?: boolean }>();

  const processSheet = async (sourceFile: File, sheet: string, approvedLines = new Set<number>()) => {
    setReview(undefined);
    const book = await readExcelFile(sourceFile, { sheets: sheet });
    const parsed = parseDailyReportSheet(book.Sheets[sheet], month, !!book.Workbook?.WBProps?.date1904, true);
    if (!parsed.rows.length) throw new Error('Tệp chưa có dòng nhật ký để nhập.');
    const contexts = new Map<string, DailyContext>();
    const dates = [...new Set(parsed.rows.filter(row => row.date.startsWith(month)).map(row => row.date))];
    let locationChoices: DailyContext['workLocationChoices'];
    for (const date of dates.length ? dates : [dateInMonth(month)]) {
      const refs = await dailyReportsApi.context(date, Number(unit), undefined, !contexts.size);
      if (!contexts.size) locationChoices = refs.workLocationChoices;
      contexts.set(date, { ...refs, workLocationChoices: locationChoices });
    }
    const result = parsed.rows.map(source => ({
      source, ...mapDailyImportRow({ ...source, date: source.date.startsWith(month) ? source.date : '' },
        contexts.get(source.date) || { units: [], assets: [], jobs: [] }, month, unit),
    }));
    const rows: ImportReviewRow[] = result.map(item => ({
      line: item.source.line, columns: parsed.columns, values: item.source.values, errors: item.issues, fieldErrors: item.fieldErrors,
    }));
    const hasBlockingErrors = rows.some(row => row.errors.length);
    let invalidLocation = false;
    const proposalLines = new Set<number>(), confirmedLines = new Set<number>();
    if (locationChoices) for (const [index, item] of result.entries()) {
      const name = item.row.workLocation;
      if (!name || !item.row.reportDate) continue;
      const matches = matchingWorkLocations(name, locationChoices);
      if (matches.length === 1) continue;
      const canPropose = matches.length === 0 && name.length <= 191;
      if (canPropose && approvedLines.has(item.source.line)) { confirmedLines.add(item.source.line); continue; }
      if (canPropose) proposalLines.add(item.source.line);
      else invalidLocation = true;
      const message = matches.length ? 'Vị trí trùng tên. Chọn đúng lô/thửa kèm tên trang trại trong sheet Vị trí.'
        : canPropose ? 'Vị trí chưa có trong danh mục. Chọn vị trí hiện có hoặc xác nhận gửi đề xuất.' : 'Tên vị trí đề xuất tối đa 191 ký tự.';
      rows[index].errors.push(message);
      (rows[index].fieldErrors!.workLocation ||= []).push(message);
    }
    const source: ImportReviewSource = { file: sourceFile, sheet, completeWorkbook: errorBook =>
      completeDailyReportReferences(errorBook, [...contexts.values()], sheet, parsed.columns, rows.map(row => row.line)) };
    if (rows.some(row => row.errors.length)) {
      setReview({ rows, source, proposalLines, canConfirm: proposalLines.size > 0 && !hasBlockingErrors && !invalidLocation });
      return;
    }

    const payload = await Promise.all(result.map(async item => {
      const { line, date, values } = item.source;
      const key = JSON.stringify({ sheet, unit, line, date, values });
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
      hash[6] = (hash[6] & 15) | 64; hash[8] = (hash[8] & 63) | 128;
      const hex = [...hash.slice(0, 16)].map(value => value.toString(16).padStart(2, '0')).join('');
      item.row.clientRequestId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      return { ...dailyPayload(item.row, false), ...(confirmedLines.has(line) ? { proposeWorkLocation: true } : {}) };
    }));
    try {
      onSaved(unit, await dailyReportsApi.saveBatch({ month, importSource: 'EXTERNAL_EXCEL', rows: payload }));
    } catch (failure) {
      const message = apiErrorMessage(failure);
      const detail = (failure as { response?: { data?: { error?: { line?: number; fieldErrors?: Record<string, string[]> } } } }).response?.data?.error;
      const failed = detail?.line ? rows[detail.line - 1] : undefined;
      if (!failed) throw failure;
      failed.errors = [message];
      failed.fieldErrors = detail?.fieldErrors;
      setReview({ rows, source });
    }
  };
  const run = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await operation(); } catch (failure) { setError(showExcelImportError(apiErrorMessage(failure))); }
    finally { setBusy(false); }
  };
  const importFile = async (next: File) => {
    setFile(undefined); setSheets([]); setReview(undefined);
    const { SheetNames } = await readExcelFile(next, { bookSheets: true });
    const available = SheetNames.filter(name => !diaryReferenceSheetNames.has(name) && !name.startsWith('_Fleet'));
    const preferred = available.includes('Nhật ký') ? 'Nhật ký' : available.length === 1 ? available[0] : undefined;
    if (preferred) await processSheet(next, preferred);
    else if (available.length) { setFile(next); setSheets(available); }
    else throw new Error('Không tìm thấy sheet nhật ký để nhập.');
  };
  const close = () => { if (!busy) onClose(); };
  const canConfirmLocations = review?.canConfirm === true;
  return <Modal isOpen onClose={close} title="Nhập báo cáo ngày từ Excel" subtitle={`Tháng ${month.slice(5)}/${month.slice(0, 4)}`} size={review ? 'xl' : 'md'}
    footer={<>
      <Button variant="outline" disabled={busy} onClick={close}>Đóng</Button>
      {canConfirmLocations && review?.source.sheet && <Button disabled={busy} onClick={() =>
        void run(() => processSheet(review.source.file, review.source.sheet!, review.proposalLines))}>Xác nhận lưu và gửi đề xuất</Button>}
    </>}>
    <div className="space-y-3">
      <Button variant="outline" disabled={busy || !unit} onClick={() => void run(async () =>
        downloadDailyReportTemplate(await dailyReportsApi.context(dateInMonth(month), Number(unit), undefined, true)))}>Tải mẫu Excel nhật ký</Button>
      <label className="block text-sm font-semibold">Đơn vị / Xí nghiệp
        <SearchableSelect ariaLabel="Đơn vị nhập Excel" appearance="form" className="mt-1" heightClass="min-h-11" value={unit} emptyValue=""
          placeholder="Chọn đơn vị / Xí nghiệp" disabled={busy || !units.length} options={units.map(item => ({ value: String(item.id), label: item.name, searchText: item.code }))}
          onChange={value => { setUnit(value); setReview(undefined); setSheets([]); setError(''); }} />
      </label>
      <label className="block text-sm font-semibold">Tệp Excel báo cáo ngày
        <input type="file" accept=".xlsx,.xls" disabled={busy || !unit} aria-describedby="daily-report-excel-formats"
          className="mt-1 block min-h-11 w-full rounded-lg border p-2 text-base font-normal"
          onChange={event => { const selected = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (selected) void run(() => importFile(selected)); }} />
      </label>
      <p id="daily-report-excel-formats" className="text-xs text-slate-600">Excel .xlsx hoặc .xls, tối đa 10 MB. Ngày dd/mm/yyyy. Chỉ tự lưu nháp dữ liệu hợp lệ, không lưu tệp.</p>
      {!!sheets.length && file && <label className="block text-sm font-semibold">Chọn sheet cần nhập
        <SelectText aria-label="Sheet báo cáo Excel" disabled={busy} className="mt-1 min-h-11 w-full rounded-lg border bg-white p-2" value=""
          onChange={name => { if (name) void run(() => processSheet(file, name)); }}>
          <option value="">Chọn sheet</option>{sheets.map(name => <option key={name}>{name}</option>)}
        </SelectText>
      </label>}
      {busy && <p role="status">Đang kiểm tra và nhập tệp…</p>}
      {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
      {canConfirmLocations && <p className="text-sm text-slate-700">Xác nhận để lưu nhật ký và gửi vị trí mới chờ duyệt.</p>}
      {review && <ImportReviewTable sources={[review.source]} rows={review.rows} expanded={!!review.proposalLines?.size} busy={busy} fields={fields} filename="Ket_qua_kiem_tra_nhat_ky.xlsx" />}
    </div>
  </Modal>;
}
