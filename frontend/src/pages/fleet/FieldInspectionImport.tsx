import { excelSelectionIssue, showExcelImportError } from '../../utils/excelImport';
import { useState } from 'react';
import { fieldInspectionsApi, INSPECTION_CLASSIFICATIONS, type InspectionImportPreview } from '../../api/fieldInspectionsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { ImportReviewTable } from '../../components/common/ImportReview';

export function FieldInspectionImport({ complexCode, onSaved }: { complexCode?: string; onSaved: (message: string) => void }) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<InspectionImportPreview | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run = async () => {
    if (!file || busy) return;
    setBusy(true); setError('');
    const options = complexCode ? { complexCode } : {};
    try {
      setPreview(null);
      const checked = await fieldInspectionsApi.previewImport(file, options);
      if (checked.rows.some(row => row.errors.length)) { setPreview(checked); return; }
      if (!checked.rows.length) { setError(showExcelImportError('Tệp chưa có dòng biên bản.')); return; }
      const result = await fieldInspectionsApi.importExcel(file, options);
      onSaved(`Đã nhập ${result.created} biên bản. ${result.skipped ? `Bỏ qua ${result.skipped} dòng đã nhập.` : ''}`.trim());
    } catch (e) { setError(showExcelImportError(apiErrorMessage(e))); } finally { setBusy(false); }
  };
  return <section className="min-w-0 space-y-4 rounded-2xl border bg-white p-4" aria-label="Nhập Excel kiểm tra hiện trường">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-bold">Nhập Excel</h2>
      <div className="flex flex-wrap gap-2">
        <a className="inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-semibold text-emerald-800" href="/templates/Mau_Kiem_tra_hien_truong.xlsx" download>Tải mẫu Excel</a>
        <a className="inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-semibold text-emerald-800" href="/templates/Mau_Kiem_tra_hien_truong_3_demo.xlsx" download>Tải 3 dòng demo</a>
      </div>
    </div>
    <p className="text-sm text-slate-600">.xlsx hoặc .xls · Tối đa 10 MB và 200 dòng. Chỉ lưu dữ liệu, không lưu tệp Excel.</p>
    <div className="max-w-lg">
      <label className="block min-w-0 text-sm font-semibold">Tệp Excel kiểm tra hiện trường
        <input type="file" accept=".xlsx,.xls" disabled={busy} className="mt-1 block w-full rounded-xl border px-3 py-2 text-base"
          onChange={event => {
            const input = event.currentTarget;
            const selected = input.files?.[0];
            const issue = selected && excelSelectionIssue(selected, input.accept);
            setPreview(null);
            setFile(issue ? undefined : selected);
            setError(issue ? showExcelImportError(issue) : '');
            if (issue) input.value = '';
          }} />
      </label>
    </div>
    <details className="text-sm text-slate-600">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Hướng dẫn tệp</summary>
      <p>Dùng sheet LỊCH SỬ GHI NHẬN SV trong mẫu. Cột Tệp biên bản có thể để trống hoặc nhập mỗi liên kết HTTPS một dòng.</p>
    </details>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" disabled={!file || busy} onClick={() => void run()}>{busy ? 'Đang xử lý…' : 'Nhập Excel'}</Button>
    </div>
    {file && preview && <ImportReviewTable busy={busy} loadSources={async () => {
      if (preview.sourceHash) {
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(value => value.toString(16).padStart(2, '0')).join('');
        if (hash !== preview.sourceHash) throw new Error('Tệp đã thay đổi. Nhập lại tệp để kiểm tra phiên bản mới.');
      }
      const context = await fieldInspectionsApi.context();
      const units = context.units.filter(unit => !complexCode || unit.complexCode === complexCode);
      const unitNames = new Map(units.map(unit => [unit.id, unit.name]));
      return [{ file, sheet: preview.sheet, completeWorkbook: book => {
        if (!book.getWorksheet('Mã xe MMTB')) {
          const sheet = book.addWorksheet('Mã xe MMTB');
          sheet.addRows([['Mã MMTB', 'Tên MMTB', 'Đơn vị'], ...context.assets.filter(asset => unitNames.has(asset.managementUnitId))
            .map(asset => [asset.code, asset.name, unitNames.get(asset.managementUnitId)])]);
        }
        if (!book.getWorksheet('Đơn vị và phân loại')) {
          const sheet = book.addWorksheet('Đơn vị và phân loại');
          sheet.addRows([['Đơn vị', 'Khu liên hợp'], ...units.map(unit => [unit.name, unit.complexCode]), [], ['Mã phân loại', 'Phân loại'], ...Object.entries(INSPECTION_CLASSIFICATIONS)]);
        }
      } }];
    }} filename="Ket_qua_kiem_tra_hien_truong.xlsx" fields={[
      { key: 'assetCode', label: 'Mã MMTB' }, { key: 'assetName', label: 'Tên MMTB' }, { key: 'unitName', label: 'Đơn vị' },
      { key: 'inspectedAt', label: 'Thời gian', aliases: ['ngày', 'thời điểm'] }, { key: 'classification', label: 'Phân loại' },
      { key: 'description', label: 'Tóm tắt nội dung', aliases: ['nội dung'] }, { key: 'directResponsible', label: 'Trách nhiệm trực tiếp' },
      { key: 'indirectResponsible1', label: 'Trách nhiệm gián tiếp 1' }, { key: 'indirectResponsible2', label: 'Trách nhiệm gián tiếp 2' },
      { key: 'operationsManager', label: 'P.QLVH' }, { key: 'documentUrls', label: 'Tệp biên bản', aliases: ['Google Drive', 'link'] }, { key: 'notes', label: 'Ghi chú' },
    ]} rows={preview.rows.map(row => ({ line: row.line, values: row.values || { ...row, classification: INSPECTION_CLASSIFICATIONS[row.classification || ''] || row.classification || '', documentUrls: row.documentUrls.join('\n') }, errors: row.errors, fieldErrors: row.fieldErrors, columns: row.columns }))} />}

  </section>;
}
