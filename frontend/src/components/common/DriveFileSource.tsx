import { useState } from 'react';
import { Button } from './Button';
import { loadDriveFile } from '../../api/driveFileApi';
import { splitDocumentLinks } from '../../utils/documentLinks';

export function DriveFileSource({ label = 'Liên kết Google Drive', disabled, onRead }: {
  label?: string; disabled?: boolean;
  onRead: (files: File[]) => void | Promise<void>;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const urls = splitDocumentLinks(value);
  const read = async () => {
    if (busy || disabled || !urls.length) return;
    if (urls.length > 1) { setError('Dán một link ảnh.'); return; }
    setBusy(true); setError('');
    try {
      await onRead([await loadDriveFile(urls[0], 'icon')]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đọc được ảnh trên Drive.');
    }
    finally { setBusy(false); }
  };
  const inputClass = 'mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal';
  return <div className="space-y-2">
    <label className="block text-sm font-semibold text-slate-700">{label}
      <input type="text" inputMode="url" autoComplete="off" maxLength={2048} className={inputClass} value={value} disabled={busy || disabled} onChange={event => setValue(event.target.value)} placeholder="https://drive.google.com/..." />
    </label>
    <p className="text-xs text-slate-600">Fleet cần quyền đọc và tải xuống ảnh từ Drive.</p>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    <Button type="button" variant="outline" disabled={!urls.length || busy || disabled} onClick={() => void read()}>
      {busy ? 'Đang đọc từ Drive…' : 'Đọc từ Drive'}
    </Button>
  </div>;
}
