import { splitDocumentLinks } from '../../utils/documentLinks';
import { useState } from 'react';
import { Download, ExternalLink, FileText, Paperclip, Plus } from 'lucide-react';
import { apiClient } from '../../api/client';
import { downloadFleetDocument, FleetDocument } from '../../api/fleetDocumentsApi';
import { FleetFileInput, fleetDocumentLinkError, fleetFileSize } from './FleetFileInput';

export function FleetDocuments({ path, documents = [], onAdded }: {
  path: string;
  documents?: FleetDocument[];
  onAdded?: () => void;
}) {
  const [links, setLinks] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 sm:p-4">
    <h5 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
      <Paperclip size={16} className="text-teal-700" aria-hidden /> Chứng từ đính kèm
      <span className="rounded-full bg-white px-2 py-0.5 text-xs text-slate-600">{documents.length}</span>
    </h5>
    {documents.length ? <ul className="space-y-2">
      {documents.map(document => <li key={document.id} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:gap-3">
        <FileText size={18} className="mt-0.5 shrink-0 text-teal-700" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="break-all text-xs font-semibold text-slate-900 sm:text-sm">{document.filename}</p>
          <p className="mt-1 text-xs text-slate-600">{document.externalUrl ? 'Đường dẫn tài liệu' : fleetFileSize(document.size)} · {new Date(document.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>
          <p className="mt-1 text-xs text-slate-600">Người gắn: {document.uploaderName} ({document.uploaderCode})</p>
          {document.externalUrl && <p className="mt-1 break-all text-xs text-slate-600">{document.externalUrl}</p>}
          {document.note && <p className="mt-1 break-words text-xs text-slate-600">Lý do bổ sung: {document.note}</p>}
        </div>
        {document.externalUrl ? <a href={document.externalUrl} target="_blank" rel="noopener noreferrer" aria-label={`Mở tài liệu ${document.filename}`} className="flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100"><ExternalLink size={16} aria-hidden /><span className="hidden sm:inline">Mở tài liệu</span></a> : <button type="button" aria-label={`Tải xuống ${document.filename}`} title="Tải xuống" className="flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100" onClick={async () => {
          setError('');
          try { await downloadFleetDocument(path, document); }
          catch { setError('Không tải được tệp. Vui lòng kiểm tra quyền hoặc thử lại.'); }
        }}><Download size={16} aria-hidden /><span className="hidden sm:inline">Tải xuống</span></button>}
      </li>)}
    </ul> : <p className="text-xs text-slate-500">Chưa có chứng từ.</p>}
    {onAdded && <details>
      <summary className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50">
        <Plus size={15} aria-hidden /> Bổ sung chứng từ
      </summary>
      <form className="mt-3 space-y-3" onSubmit={async event => {
        event.preventDefault();
        if (!note.trim() || busy) return;
        const validation = fleetDocumentLinkError(splitDocumentLinks(links));
        if (validation) { setError(validation); return; }
        setError('');
        setBusy(true);
        try {
          await apiClient.post(path, { note: note.trim(), documentUrls: splitDocumentLinks(links) });
          setLinks('');
          setNote('');
          onAdded();
        } catch { setError('Không bổ sung được chứng từ. Vui lòng kiểm tra quyền và thử lại.'); }
        finally { setBusy(false); }
      }}>
        <FleetFileInput links={links} onLinksChange={setLinks} label="Chứng từ bổ sung" disabled={busy} />
        <label className="block text-xs font-semibold text-slate-700">Lý do bổ sung<input className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm font-normal" required maxLength={2000} value={note} onChange={event => setNote(event.target.value)} /></label>
        <button type="submit" disabled={busy || !links.trim() || !note.trim()} className="rounded-lg bg-teal-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy ? 'Đang lưu…' : 'Lưu liên kết'}</button>
      </form>
    </details>}
    {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
  </section>;
}
