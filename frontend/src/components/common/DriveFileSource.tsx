import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';
import { loadDriveFile } from '../../api/driveFileApi';
import { splitDocumentLinks } from '../../utils/documentLinks';

export function DriveFileSource({ label = 'Liên kết Google Drive', disabled, multiple, kind = 'excel', onRead }: {
  label?: string; disabled?: boolean; multiple?: boolean; kind?: 'excel' | 'icon';
  onRead: (files: File[]) => void | Promise<void>;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const urls = splitDocumentLinks(value);
  const read = async () => {
    if (busy || disabled || !urls.length) return;
    if (urls.length > (multiple ? 5 : 1)) { setError(multiple ? 'Dán tối đa 5 link mỗi lượt.' : 'Dán một link tệp.'); return; }
    setBusy(true); setError('');
    try {
      const files: File[] = [];
      for (const link of urls) files.push(await loadDriveFile(link, kind));
      await onRead(files);
    } catch (e) { setError(e instanceof Error ? e.message : 'Không đọc được tệp trên Drive.'); }
    finally { setBusy(false); }
  };
  const inputClass = 'mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal';
  return <div className="space-y-2">
    <label className="block text-sm font-semibold text-slate-700">{label}
      {multiple
        ? <textarea rows={3} className={inputClass} value={value} disabled={busy || disabled} onChange={event => setValue(event.target.value)} placeholder="https://drive.google.com/..." />
        : <input type="text" inputMode="url" autoComplete="off" maxLength={2048} className={inputClass} value={value} disabled={busy || disabled} onChange={event => setValue(event.target.value)} placeholder="https://drive.google.com/..." />}
    </label>
    <p className="text-xs text-slate-600">{multiple ? 'Mỗi dòng một link. ' : ''}Fleet cần quyền đọc và tải xuống tệp từ Drive.</p>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    <Button type="button" variant="outline" disabled={!urls.length || busy || disabled} onClick={() => void read()}>
      {busy ? 'Đang đọc từ Drive…' : 'Đọc từ Drive'}
    </Button>
  </div>;
}

export function DriveFileButton({ label, disabled, multiple, onRead }: {
  label: string; disabled?: boolean; multiple?: boolean; onRead: (files: File[]) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <Button type="button" variant="outline" disabled={disabled} icon={<Link2 size={16} />} onClick={() => setOpen(true)}>{label}</Button>
    {open && <Modal isOpen title={label} onClose={() => setOpen(false)} hideFooter>
      <DriveFileSource multiple={multiple} onRead={files => { setOpen(false); void onRead(files); }} />
    </Modal>}
  </>;
}
