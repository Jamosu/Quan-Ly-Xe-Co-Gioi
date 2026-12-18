import { showExcelImportError } from '../../utils/excelImport';
import { WorkLocationField } from '../../components/operations/WorkLocationField';
import { useState } from 'react';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { apiErrorMessage } from '../../api/apiError';
import { fleetWorkApi, type PlanAssignmentInput, type PlanAssignmentResult } from '../../api/fleetWorkApi';
import { workLocationsApi } from '../../api/workLocationsApi';
import { completeAssignmentReferences, readPlanAssignments, planAssignmentReviewFields } from './planAssignmentExcel';
import { ImportReviewTable } from '../../components/common/ImportReview';
import { planAssignmentSheet } from '../../../../backend/src/common/utils/work-plan-excel-columns';
import { workLocationLabel } from '../../../../backend/src/common/utils/work-location-label';
import { addWorkPlanExcelSheet } from '../../../../backend/src/common/utils/work-plan-excel-sheets';
import type { ImportReviewSource } from '../../utils/importFeedback';

export function PlanAssignmentImport({ onClose, onSaved }: {
  onClose: () => void;
  onSaved: (rows: PlanAssignmentResult[]) => void;
}) {
  const [file, setFile] = useState<File>();
  const [input, setInput] = useState<PlanAssignmentInput[]>([]);
  const [results, setResults] = useState<PlanAssignmentResult[]>([]);
  const [sources, setSources] = useState<Record<number, Record<string, unknown>>>({});
  const [columns, setColumns] = useState<Record<string, number>>({});
  const [completeWorkbook, setCompleteWorkbook] = useState<ImportReviewSource['completeWorkbook']>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const newLocationLines = new Set(results.filter(row => row.canProposeWorkLocation && Object.keys(row.fieldErrors || {}).every(key => key === 'workLocation')).map(row => row.line));
  const canConfirmLocations = input.length === results.length && newLocationLines.size > 0
    && results.every(row => !row.error || newLocationLines.has(row.line));
  const save = async (rows: PlanAssignmentInput[], checked: PlanAssignmentResult[]) => {
    if (!rows.length || rows.length !== checked.length || checked.some(row => row.error)) return;
    try {
      onSaved((await fleetWorkApi.planExcel(rows, false)).rows);
    } catch (failure) {
      const message = apiErrorMessage(failure);
      setError(message);
      const detail = (failure as { response?: { data?: { error?: { line?: number; fieldErrors?: Record<string, string[]> } } } }).response?.data?.error;
      const line = detail?.line ?? Number(/Dòng (\d+)/u.exec(message)?.[1]);
      if (line) setResults(checked.map(row => row.line === line ? { ...row, error: message, canProposeWorkLocation: false, fieldErrors: detail?.fieldErrors } : row));
    }
  };
  const importFile = async (next?: File) => {
    if (!next || busy) return;
    setFile(undefined); setBusy(true); setError(''); setInput([]); setResults([]);
    try {
      const { rows, previewRows, issues, sourceRows, columns, batchCodes, legacy } = await readPlanAssignments(next);
      const referenceBatchCodes = [...new Set(Object.values(batchCodes).filter(Boolean))];
      const checked = previewRows.length || referenceBatchCodes.length
        ? await fleetWorkApi.planExcel(previewRows, true, referenceBatchCodes.length ? referenceBatchCodes : undefined)
        : { rows: [], references: [], referenceBatchUnits: {} };
      const reviewed = new Map(checked.rows.map(row => [row.line, row]));
      for (const issue of issues) {
        const server = reviewed.get(issue.line);
        const fieldErrors = { ...server?.fieldErrors, ...issue.fieldErrors };
        const messages = [...new Set(Object.values(fieldErrors).flat())];
        if (server?.error && !server.fieldErrors) messages.push(server.error);
        reviewed.set(issue.line, { ...issue, ...server, error: messages.join(' '), fieldErrors });
      }
      for (const row of previewRows) {
        const errors = reviewed.get(row.line)?.fieldErrors;
        for (const field of ['startTime', 'endTime'] as const) {
          if (row[field] && !errors?.[field]) sourceRows[row.line][field] = row[field];
        }
      }
      setFile(next);
      setSources(sourceRows);
      setColumns(columns);
      const rowUnits = Object.fromEntries(Object.entries(batchCodes).map(([line, code]) => [line, checked.referenceBatchUnits?.[code]]));
      setCompleteWorkbook(() => async (book: Parameters<typeof completeAssignmentReferences>[0]) => {
        completeAssignmentReferences(book, planAssignmentSheet, checked.references ?? [], rowUnits, columns, legacy);
        if (book.getWorksheet('Vị trí')) return;
        const units = (checked.references || []).filter(unit => checked.rows.some(row => row.managementUnitId === unit.id && row.fieldErrors?.workLocation?.length));
        if (!units.length) return;
        const places = (await Promise.all(units.map(async unit => (await workLocationsApi.locations(unit.id))
          .map(place => [workLocationLabel(place), place.code, place.farmName, unit.name])))).flat();
        addWorkPlanExcelSheet(book, 'Vị trí', ['Giá trị chọn', 'Mã vị trí', 'Trang trại / Nguồn', 'Đơn vị'], [58, 24, 42, 36], places);
      });
      setInput(rows);
      const results = [...reviewed.values()].sort((a, b) => a.line - b.line);
      setResults(results);
      await save(rows, results);
    } catch (failure) {
      setError(showExcelImportError(apiErrorMessage(failure)));
    } finally {
      setBusy(false);
    }
  };
  const retryLocations = async (confirm = false) => {
    if (busy || input.length !== results.length) return;
    setBusy(true); setError('');
    try {
      const request = confirm ? input.map(row => newLocationLines.has(row.line) ? { ...row, proposeWorkLocation: true } : row) : input;
      const { rows } = await fleetWorkApi.planExcel(request, true);
      setResults(rows);
      await save(request, rows);
    } catch (failure) { setError(showExcelImportError(apiErrorMessage(failure))); }
    finally { setBusy(false); }
  };
  const close = () => { if (!busy) onClose(); };
  return <Modal isOpen onClose={close} title="Nhập Excel giao việc" size="lg" footer={<>
    <Button variant="outline" disabled={busy} onClick={close}>Đóng</Button>
    {canConfirmLocations && <Button disabled={busy} onClick={() => void retryLocations(true)}>Xác nhận lưu và gửi đề xuất</Button>}
  </>}>
    <div className="space-y-3">
      <label className="block text-sm font-semibold">Tệp Excel giao việc
        <input type="file" accept=".xlsx" disabled={busy} className="mt-1 block min-h-11 w-full rounded-lg border p-2 font-normal"
          onChange={event => { const selected = event.currentTarget.files?.[0]; event.currentTarget.value = ''; void importFile(selected); }} />
      </label>
      <p className="text-sm text-slate-600">Dùng tệp tải từ kế hoạch hoặc Đợt & Lũy kế. Excel .xlsx, tối đa 10 MB. Chỉ lưu phân công hợp lệ, không lưu tệp.</p>
      {busy && <p role="status">Đang xử lý tệp…</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {canConfirmLocations && <p className="text-sm text-slate-700">Xác nhận để lưu phân công và gửi vị trí mới chờ duyệt.</p>}
      {!canConfirmLocations && input.length === results.length && results.some(row => row.fieldErrors?.workLocation && !row.canProposeWorkLocation) && <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/40 p-3">
        <p className="text-sm font-semibold">Xử lý ô vị trí trước khi nhập</p>
        {results.filter(row => row.fieldErrors?.workLocation && row.managementUnitId).map(row => {
          const item = input.find(item => item.line === row.line);
          return <div key={row.line} className="space-y-1"><span className="text-xs">Dòng {row.line} · {row.workLocation}</span>
            <WorkLocationField label={`Vị trí giao việc dòng ${row.line}`} unitId={row.managementUnitId} value={row.workLocation || ''} locationId={item?.workLocationId} propose={item?.proposeWorkLocation} disabled={busy}
              onChange={(workLocation, ref) => setInput(current => current.map(item => item.line === row.line ? { ...item, workLocation, ...ref } : item))} />
          </div>;
        })}
        <Button variant="outline" disabled={busy} onClick={() => void retryLocations()}>Kiểm tra lại vị trí</Button>
      </div>}
      {results.length > 0 && <ImportReviewTable busy={busy} expanded={newLocationLines.size > 0} sources={file ? [{ file, sheet: planAssignmentSheet, completeWorkbook }] : undefined} fields={planAssignmentReviewFields} filename="Ket_qua_kiem_tra_giao_viec.xlsx" rows={results.map(row => ({
        line: row.line, columns, values: { ...sources[row.line], ...(row.workLocation ? { workLocation: row.workLocation } : {}) }, errors: row.error && !Object.keys(row.fieldErrors || {}).length ? [row.error] : [], fieldErrors: row.fieldErrors,
        result: row.workCode ? `Đã lưu · ${row.workCode}` : 'Hợp lệ',
      }))} />}
    </div>
  </Modal>;
}
