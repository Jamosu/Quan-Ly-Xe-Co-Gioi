import { ExcelFileButton } from '../common/ExcelFileButton';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { AssetKind, assetFieldLabel, assetImportField, buildFleetAssetTemplate } from '../../utils/fleetAssetExcel';
import { AssetImportRow, IMPORT_STATES, previewFleetAssetImport, previewUnifiedFleetAssetImport, saveFleetAssetRows } from '../../utils/fleetAssetPreview';
import { ImportReviewTable } from '../common/ImportReview';
import { copyImportReferenceSheets, type ImportReviewRow } from '../../utils/importFeedback';
import { getOperationalTemplateDefinition } from '../../utils/operationalExcelTemplates';
import { readExcelFile } from '../../utils/excelFile';
import { CatalogItem } from '../../data/catalogData';
import { VehicleTypeMaster } from '../../types';

export const FleetAssetImportButton: React.FC<{ kind: AssetKind | 'ALL'; complex: string; types: VehicleTypeMaster[]; categories: CatalogItem[]; ownership?: 'KLH' | 'THUÊ'; disabled: boolean; onSaved: () => Promise<void>; loadTemplate?: () => ReturnType<typeof buildFleetAssetTemplate> }> = ({ kind, complex, types, categories, ownership = 'KLH', disabled, onSaved, loadTemplate }) => {
  const alive = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filename, setFilename] = useState('');
  const [sourceFile, setSourceFile] = useState<File>();
  const [rows, setRows] = useState<AssetImportRow[] | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const openFile = async (file?: File) => {
    if (!file || disabled || busy) return;
    setBusy(true); setError(''); setNotice(''); setRows([]); setFilename(file.name); setSourceFile(file);
    try {
      const preview = await (kind === 'ALL' ? previewUnifiedFleetAssetImport(file, complex, types, categories, ownership, true) : previewFleetAssetImport(file, kind, complex, types, categories, ownership, false, true));
      if (!alive.current) return;
      setRows(preview);
      if (!preview.length) { setError('Tệp chưa có dòng Xe/MMTB.'); return; }
      if (preview.some(row => row.state !== 'ready')) return;
      const results = new Map(preview.map(row => [row.id, row]));
      await saveFleetAssetRows(preview, new Set(results.keys()), row => results.set(row.id, row), () => alive.current);
      if (!alive.current) return;
      const completed = [...results.values()].map(row => row.state === 'ready' ? {
        ...row, state: 'failed' as const, message: 'Chưa lưu dòng này. Kiểm tra kết nối và quyền truy cập.',
      } : row);
      setRows(completed);
      const created = completed.filter(row => row.state === 'created' || row.state === 'unallocated').length;
      if (created) {
        setNotice(`Đã tạo ${created} hồ sơ Xe/MMTB.`);
        await onSaved();
      }
      if (completed.every(row => row.state === 'created')) setRows(null);
      else if (created) {
        setError(`Đã tạo ${created} hồ sơ. Xem lỗi và bỏ các dòng đã tạo ra khỏi file trước khi nhập lại.`);
      }
    } catch (err) { if (alive.current) setError((err as Error).message); }
    finally { if (alive.current) setBusy(false); }
  };
  const review = (row: AssetImportRow): ImportReviewRow => ({ line: row.id,
    values: row.original || Object.fromEntries(Object.entries(row.source).map(([key, value]) => [assetFieldLabel(key, row.kind), value])),
    fieldErrors: row.fieldErrors ? Object.fromEntries(Object.keys(row.original || row.source).map(header => [row.original ? header : assetFieldLabel(header, row.kind), row.fieldErrors![row.original ? assetImportField(header, row.kind).sourceKey : header] || []])) : undefined,
    errors: ['invalid', 'failed', 'duplicate', 'unallocated', 'other'].includes(row.state) ? row.issues?.length ? row.issues : [row.message] : [], result: IMPORT_STATES[row.state],
  });
  const reviewRows = (rows || []).map(review);
  const reviewFields = [...new Set(reviewRows.flatMap(row => Object.keys(row.values)))].map(header => assetImportField(header, kind === 'IMPLEMENT' ? 'IMPLEMENT' : 'VEHICLE'));
  return <>
    <ExcelFileButton label={kind === 'ALL' ? 'Nhập Xe/MMTB từ Excel' : kind === 'VEHICLE' ? 'Nhập xe/máy từ Excel' : 'Nhập MMTB từ Excel'} disabled={disabled || busy} onRead={files => openFile(files[0])} />
    {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
    {createPortal(<Modal isOpen={rows !== null} size="3xl" title="Nhập Xe/MMTB" subtitle={filename} onClose={() => { if (!busy) setRows(null); }} footer={<Button variant="outline" disabled={busy} onClick={() => setRows(null)}>Đóng</Button>}>
      {busy && <p role="status">Đang xử lý tệp…</p>}
      {error && <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <ImportReviewTable busy={busy} rows={reviewRows} fields={reviewFields} filename="Ket_qua_nhap_Xe_MMTB.xlsx"
        loadSources={sourceFile ? async () => {
          const { SheetNames } = await readExcelFile(sourceFile, { bookSheets: true });
          const main = kind === 'ALL' ? 'Xe_MMTB' : getOperationalTemplateDefinition(kind).dataSheet;
          const sheet = SheetNames.includes('Xe_MMTB') ? 'Xe_MMTB' : main;
          return [{ file: sourceFile, sheet, completeWorkbook: async book => {
            const { book: template } = await (loadTemplate?.() ?? buildFleetAssetTemplate(kind, types, categories, ownership));
            await copyImportReferenceSheets(book, template, template.worksheets.map(sheet => sheet.name).filter(name => name !== main));
          } }];
        } : undefined} />
    </Modal>, document.body)}
  </>;
};
