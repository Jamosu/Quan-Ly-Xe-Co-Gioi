import { showExcelImportError } from '../../utils/excelImport';
import { useState } from 'react';
import { utils } from 'xlsx';
import { outsideWorkColumns, outsideWorkSheet } from '../../../../backend/src/common/utils/work-plan-excel-columns';
import { apiErrorMessage } from '../../api/apiError';
import { fleetWorkApi, type FleetWorkEntry, type OutsideWorkExcelResult, type OutsideWorkExcelRow } from '../../api/fleetWorkApi';
import { Button } from '../../components/common/Button';
import { ImportReviewTable } from '../../components/common/ImportReview';
import { Modal } from '../../components/common/Modal';
import { excelHeader, excelText, readExcelFile, strictExcelDate, worksheetRows } from '../../utils/excelFile';
import { copyImportReferenceSheets } from '../../utils/importFeedback';
import { completeAssignmentReferences, excelClock } from './planAssignmentExcel';

const fields = Object.entries(outsideWorkColumns).map(([key, label]) => ({ key: key as keyof typeof outsideWorkColumns, label }));

export async function readOutsideWork(file: File) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Chọn tệp .xlsx theo mẫu Công việc phát sinh.');
  const book = await readExcelFile(file, { sheets: outsideWorkSheet });
  const sheet = book.Sheets[outsideWorkSheet];
  if (!sheet) throw new Error('Không tìm thấy sheet Công việc phát sinh. Hãy dùng mẫu tải từ trang này.');
  const headers = new Map<string, number>();
  const range = utils.decode_range(sheet['!ref'] || 'A1');
  // Skip only the search panel on new templates. Keep original Excel line numbers.
  if (sheet.A1?.v === 'Nhóm công việc' && sheet.A3?.v === 'STT') range.s.r = 2;
  for (let column = range.s.c; column <= range.e.c; column++) {
    const header = excelHeader(sheet[utils.encode_cell({ r: range.s.r, c: column })]?.v);
    if (header) headers.set(header, column + 1);
  }
  const columns: Record<string, number> = {};
  for (const { key, label } of fields) {
    const column = headers.get(excelHeader(label));
    if (!column) throw new Error(`Tệp thiếu cột ${label}. Hãy tải lại mẫu Công việc phát sinh.`);
    columns[key] = column;
  }
  const rows: OutsideWorkExcelRow[] = [];
  const sourceRows: Record<number, Record<string, unknown>> = {};
  const localErrors: Record<number, Record<string, string[]>> = {};
  for (const { line, values } of worksheetRows({ ...sheet, '!ref': utils.encode_range(range) }, { populatedOnly: true })) {
    const cells = new Map(Object.entries(values).map(([name, value]) => [excelHeader(name), value]));
    const raw = Object.fromEntries(fields.map(({ key, label }) => [key, cells.get(excelHeader(label))]));
    if (!Object.values(raw).some(value => excelText(value))) continue;
    sourceRows[line] = raw;
    const errors: Record<string, string[]> = {};
    const parsed = Object.fromEntries(fields.map(({ key, label }) => {
      const value = raw[key];
      try {
        if (key === 'startTime' || key === 'endTime') return [key, excelClock(value, label)];
        if (key === 'date') {
          const day = typeof value === 'number' && book.Workbook?.WBProps?.date1904 ? value + 1462 : value;
          return [key, strictExcelDate(day, true) ?? ''];
        }
        const text = excelText(value), limit = key === 'notes' ? 2000 : 1000;
        if (text.length > limit) throw new Error(`${label} tối đa ${limit} ký tự.`);
        return [key, text];
      } catch (failure) {
        errors[key] = [(failure as Error).message];
        return [key, ''];
      }
    })) as Record<keyof typeof outsideWorkColumns, string>;
    localErrors[line] = errors;
    rows.push({ ...parsed, line });
  }
  if (!rows.length) throw new Error('Tệp chưa có dòng công việc phát sinh đã nhập.');
  return { rows, sourceRows, localErrors, columns };
}

export function OutsideWorkImport({ managementUnitId, onClose, onSaved }: {
  managementUnitId?: number;
  onClose: () => void;
  onSaved: (rows: FleetWorkEntry[]) => void;
}) {
  const [file, setFile] = useState<File>();
  const [input, setInput] = useState<Awaited<ReturnType<typeof readOutsideWork>>>();
  const [review, setReview] = useState<OutsideWorkExcelResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputByLine = new Map(input?.rows.map(row => [row.line, row]));
  const newLocationLines = new Set(review?.rows.filter(row => row.canProposeWorkLocation).map(row => row.line));
  const canConfirmLocations = !!input && !!review && newLocationLines.size > 0 && review.rows.length === input.rows.length
    && review.rows.every(row => !Object.keys(input.localErrors[row.line] || {}).length && (!row.error || row.canProposeWorkLocation));
  const save = async (rows: OutsideWorkExcelRow[]) => {
    try {
      onSaved((await fleetWorkApi.outsidePlanExcel(rows, false, managementUnitId)).saved);
    } catch (failure) {
      const message = apiErrorMessage(failure);
      setError(message);
      const detail = (failure as { response?: { data?: { error?: { line?: number; fieldErrors?: Record<string, string[]> } } } }).response?.data?.error;
      if (detail?.line) setReview(current => current && ({
        ...current, rows: current.rows.map(row => row.line === detail.line ? { ...row, error: message, canProposeWorkLocation: false, fieldErrors: detail.fieldErrors ?? {} } : row),
      }));
    }
  };
  async function importFile(next?: File) {
    if (!next || busy) return;
    setFile(undefined); setBusy(true); setError(''); setReview(undefined); setInput(undefined);
    try {
      const parsed = await readOutsideWork(next);
      const checked = await fleetWorkApi.outsidePlanExcel(parsed.rows, true, managementUnitId);
      setFile(next);
      setReview(checked);
      setInput(parsed);
      if (checked.rows.length !== parsed.rows.length) throw new Error('Chưa kiểm tra đủ các dòng trong tệp.');
      if (checked.rows.some(row => row.error || Object.keys(parsed.localErrors[row.line] || {}).length)) return;
      await save(parsed.rows);
    } catch (failure) {
      setError(showExcelImportError(apiErrorMessage(failure)));
    } finally { setBusy(false); }
  }
  const confirmLocations = async () => {
    if (!input || !canConfirmLocations || busy) return;
    setBusy(true); setError('');
    try {
      await save(input.rows.map(row => newLocationLines.has(row.line) ? { ...row, proposeWorkLocation: true } : row));
    } finally { setBusy(false); }
  };
  const close = () => { if (!busy) onClose(); };
  return <Modal isOpen title="Nhập Excel công việc phát sinh" size="lg" onClose={close} footer={<>
    <Button type="button" variant="outline" disabled={busy} onClick={close}>Đóng</Button>
    {canConfirmLocations && <Button disabled={busy} onClick={() => void confirmLocations()}>Xác nhận lưu và gửi đề xuất</Button>}
  </>}>
    <div className="space-y-3">
      <label className="block text-sm font-semibold">Tệp Excel công việc phát sinh
        <input type="file" accept=".xlsx" disabled={busy} className="mt-1 block min-h-11 w-full rounded-lg border p-2 font-normal"
          onChange={event => { const selected = event.currentTarget.files?.[0]; event.currentTarget.value = ''; void importFile(selected); }} />
      </label>
      <p className="text-sm text-slate-600">Excel .xlsx, tối đa 10 MB. Chỉ lưu dữ liệu hợp lệ, không lưu tệp. Giờ nhập HH:mm, ví dụ 17h hoặc 5h PM đều là 17:00.</p>
      {busy && <p role="status">Đang xử lý tệp…</p>}
      {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
      {canConfirmLocations && <p className="text-sm text-slate-700">Xác nhận để lưu công việc và gửi vị trí mới chờ duyệt.</p>}
      {review && input && <>
        <ImportReviewTable busy={busy} expanded={newLocationLines.size > 0} fields={fields} filename="Ket_qua_kiem_tra_cong_viec_phat_sinh.xlsx"
          sources={file ? [{ file, sheet: outsideWorkSheet, completeWorkbook: async book => {
            completeAssignmentReferences(book, outsideWorkSheet, review.references,
              Object.fromEntries(review.rows.map(row => [row.line, row.managementUnitId])), input.columns, false);
            const names = ['Hạng mục công việc', 'Vị trí', 'Đơn vị'];
            if (names.every(name => book.getWorksheet(name))) return;
            const { data } = await fleetWorkApi.outsidePlanTemplate(managementUnitId);
            await copyImportReferenceSheets(book, await data.arrayBuffer(), names);
          } }] : undefined}
          rows={review.rows.map(row => {
            const fieldErrors = { ...row.fieldErrors, ...input.localErrors[row.line] };
            const values = { ...input.sourceRows[row.line], ...row.values };
            const parsed = inputByLine.get(row.line);
            if (parsed) for (const field of ['startTime', 'endTime'] as const) {
              if (!fieldErrors[field]) values[field] = parsed[field];
            }
            return { line: row.line, columns: input.columns, values, fieldErrors, errors: Object.keys(fieldErrors).length ? [] : row.error ? [row.error] : [] };
          })} />
      </>}
    </div>
  </Modal>;
}
