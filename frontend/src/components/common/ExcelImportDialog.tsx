import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { excelImportErrorEvent } from '../../utils/excelImport';
import { Button } from './Button';

export function ExcelImportDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const show = (event: Event) => setMessage((event as CustomEvent<string>).detail);
    window.addEventListener(excelImportErrorEvent, show);
    return () => window.removeEventListener(excelImportErrorEvent, show);
  }, []);
  useEffect(() => {
    if (message && !dialog.current?.open) dialog.current?.showModal();
  }, [message]);

  return <dialog ref={dialog} aria-labelledby="excel-error-title" aria-describedby="excel-error-message"
    onClose={() => setMessage('')} onKeyDown={event => event.stopPropagation()}
    className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-5 text-slate-800 shadow-xl backdrop:bg-slate-900/50">
    <h2 id="excel-error-title" className="flex items-center gap-2 font-bold">
      <AlertTriangle className="shrink-0 text-amber-600" size={22} />Không thể nhập Excel
    </h2>
    <p id="excel-error-message" className="my-4 break-words text-sm leading-6">{message}</p>
    <div className="flex justify-end">
      <Button type="button" onClick={() => dialog.current?.close()}>Đã hiểu</Button>
    </div>
  </dialog>;
}
