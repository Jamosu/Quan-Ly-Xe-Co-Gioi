import { useState } from 'react';
import { fieldInspectionsApi, INSPECTION_CLASSIFICATIONS, type InspectionImportPreview } from '../../api/fieldInspectionsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { FieldInspectionSheet } from './FieldInspectionSheet';

export function FieldInspectionImport({ complexCode, onSaved }: { complexCode?: string; onSaved: (message: string) => void }) {
  const [link, setLink] = useState('');
  const [preview, setPreview] = useState<InspectionImportPreview | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run = async (save: boolean) => {
    if (!link.trim() || busy) return;
    setBusy(true); setError('');
    const options = complexCode ? { complexCode } : {};
    try {
      if (save) {
        const result = await fieldInspectionsApi.importExcel(link.trim(), options);
        setPreview(null);
        onSaved(`Đã nhập ${result.created} biên bản. ${result.skipped ? `Bỏ qua ${result.skipped} dòng đã nhập.` : ''}`.trim());
      } else setPreview(await fieldInspectionsApi.previewImport(link.trim(), options));
    } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
  };
  const invalid = preview?.rows.filter(row => row.errors.length).length ?? 0;
  return <section className="min-w-0 space-y-4 rounded-2xl border bg-white p-4" aria-label="Nhập Excel kiểm tra hiện trường">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-bold">Nhập Excel</h2>
      <div className="flex flex-wrap gap-2">
        <a className="inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-semibold text-emerald-800" href="/templates/Mau_Kiem_tra_hien_truong.xlsx" download>Tải mẫu Excel</a>
        <a className="inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-semibold text-emerald-800" href="/templates/Mau_Kiem_tra_hien_truong_3_demo.xlsx" download>Tải 3 dòng demo</a>
      </div>
    </div>
    <p className="text-sm text-slate-600">.xlsx hoặc .xls · Tối đa 5 MB và 200 dòng.</p>
    <div className="max-w-lg">
      <label className="block min-w-0 text-sm font-semibold">Liên kết Excel kiểm tra hiện trường
        <input type="text" inputMode="url" maxLength={2048} placeholder="https://drive.google.com/..."
          className="mt-1 h-11 w-full rounded-xl border px-3 text-base"
          value={link} disabled={busy} onChange={event => { setLink(event.target.value); setPreview(null); setError(''); }} />
      </label>
    </div>
    <details className="text-sm text-slate-600">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Hướng dẫn tệp</summary>
      <p>Dùng sheet LỊCH SỬ GHI NHẬN SV trong mẫu. Cột Tệp biên bản có thể để trống hoặc nhập mỗi link Google Drive một dòng.</p>
    </details>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" disabled={!link.trim() || busy} onClick={() => void run(false)}>{busy ? 'Đang xử lý…' : 'Xem trước Excel'}</Button>
      {preview && <><p role="status" className="text-sm text-slate-600">{invalid ? `${invalid} dòng cần sửa` : 'Sẵn sàng nhập'}</p><Button disabled={busy || invalid > 0} onClick={() => void run(true)}>Nhập {preview.rows.length} biên bản</Button></>}
    </div>
    {preview && <FieldInspectionSheet preview rows={preview.rows.map(row => ({
      ...row, key: String(row.line), number: row.line, classification: INSPECTION_CLASSIFICATIONS[row.classification || ''] || row.classification || '—',
      documents: row.documentUrls.length ? row.documentUrls.join('\n') : '—',
      status: row.errors.length ? <ul className="space-y-1 text-rose-700">{row.errors.map((error, i) => <li key={i}>{error}</li>)}</ul> : <span>Hợp lệ</span>,
    }))} />}
  </section>;
}
