import { useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { DataTable } from '../data-display/DataTable';
import { Button } from './Button';
import { apiErrorMessage } from '../../api/apiError';
import { downloadImportReview, importFieldErrors, importReviewFields, importSuggestion, type ImportField, type ImportReviewRow, type ImportReviewSource } from '../../utils/importFeedback';

const hasErrors = (row: ImportReviewRow) => !!row.errors.length || Object.values(row.fieldErrors || {}).some(messages => messages.length);

export function ImportCell({ children, errors, warnings = [] }: { children: ReactNode; errors: string[]; warnings?: string[] }) {
  return <div aria-invalid={errors.length > 0 || undefined} className={errors.length ? 'rounded-lg border border-rose-300 bg-rose-100 p-2 text-rose-900' : undefined}>
    {children}
    {warnings.map((message, index) => <p key={'warning:' + index} className="mt-1 text-xs text-amber-800">Gợi ý kiểm tra: {message}</p>)}
    {errors.map((message, index) => <p key={index} className="mt-1 text-xs leading-relaxed text-rose-800">{message}<span className="block">Gợi ý: {importSuggestion(message)}</span></p>)}
  </div>;
}
export function ImportReviewDownload({ rows, fields = importReviewFields(rows), filename = 'Ket_qua_kiem_tra_nhap_Excel.xlsx', sources, loadSources, disabled, label = 'Tải kết quả kiểm tra' }: {
  rows: ImportReviewRow[]; fields?: ImportField[]; filename?: string; sources?: ImportReviewSource[]; loadSources?: () => Promise<ImportReviewSource[]>; disabled?: boolean; label?: string;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const download = async () => { setBusy(true); setError(''); try { await downloadImportReview(rows, fields, filename, loadSources ? await loadSources() : sources); } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); } };
  if (!rows.some(hasErrors)) return null;
  return <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" size="sm" disabled={disabled || busy || !rows.length} icon={<Download size={16} />} onClick={() => void download()}>{busy ? 'Đang tạo tệp…' : label}</Button>{error && <p role="alert" className="text-sm text-rose-800">{error}</p>}</div>;
}
export function ImportReviewTable({ rows, exportRows = rows, fields = importReviewFields(exportRows), filename, sources, loadSources, busy, expanded, title = 'Kết quả kiểm tra Excel' }: {
  rows: ImportReviewRow[]; exportRows?: ImportReviewRow[]; fields?: ImportField[]; filename?: string; sources?: ImportReviewSource[]; loadSources?: () => Promise<ImportReviewSource[]>; busy?: boolean; expanded?: boolean; title?: string;
}) {
  const problems = rows.filter(hasErrors);
  const total = exportRows.filter(hasErrors).length;
  if (!total) return null;
  return <div className="min-w-0 space-y-3">
    <p role="status" className="text-sm font-medium text-rose-800">{total} dòng cần kiểm tra. Tải tệp để xem ghi chú tại ô lỗi.</p>
    <ImportReviewDownload rows={exportRows} fields={fields} filename={filename} sources={sources} loadSources={loadSources} disabled={busy} />
    {!!problems.length && <details open={expanded || undefined} className="rounded-lg border px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium">Xem các dòng lỗi</summary>
    {problems.some(row => row.errors.some(message => !fields.some(field => importFieldErrors(row, field).includes(message)))) && <div role="alert" className="rounded-xl border p-3 text-sm text-rose-800">{problems.flatMap(row => row.errors.filter(message => !fields.some(field => importFieldErrors(row, field).includes(message))).map((message, index) => <p key={String(row.line) + ':' + index}>Dòng {row.line}: {message}</p>))}</div>}
    <DataTable title={title} data={problems} rowKey={row => [row.source, row.sheet, row.line].join(':')} useGlobalFilters={false} showExport={false}
      primaryColumns={['line', ...fields.map(field => field.key)]} searchKeys={['line']} columns={[
        { key: 'line', title: 'Dòng Excel' },
        ...fields.map(field => ({ key: field.key, title: field.label, render: (row: ImportReviewRow) => <ImportCell errors={importFieldErrors(row, field)}>{String(row.values[field.key] ?? '—')}</ImportCell> })),
      ]} />
    </details>}
  </div>;
}
