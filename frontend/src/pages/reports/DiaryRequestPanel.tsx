import { useEffect, useState } from 'react';
import { ArrowLeft, Send } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { DiaryAsset, exceptionExplanationsApi as api } from '../../api/exceptionExplanationsApi';
import { ExceptionContext } from '../../api/workExceptionsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';

export function DiaryRequestPanel({ units, initialUnit, onClose }: {
  units: ExceptionContext['units']; initialUnit: string; onClose: () => void;
}) {
  const navigate = useNavigate();
  const [unit, setUnit] = useState(initialUnit || (units.length === 1 ? String(units[0].id) : ''));
  const [rows, setRows] = useState<DiaryAsset[] | null>(null);
  const [message, setMessage] = useState('Đề nghị xí nghiệp giải trình nguyên nhân quá hạn D+3 và kết quả khắc phục cho các xe trong phiếu.');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [revision, reload] = useState(0);
  const selected = units.find(u => String(u.id) === unit);
  useEffect(() => {
    const refresh = () => reload(r => r + 1);
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, []);
  useEffect(() => {
    setError(''); setRows(null);
    if (!selected) return;
    const controller = new AbortController();
    void api.diaryPreview(selected.id, controller.signal).then(data => {
      if (!controller.signal.aborted) setRows(data);
    }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); });
    return () => controller.abort();
  }, [selected?.id, revision]);
  const pending = (rows || []).filter(r => r.alerts.some(a => !a.explanationId));
  const ids = pending.flatMap(r => r.alerts.filter(a => !a.explanationId).map(a => a.id));
  const submit = async () => {
    if (busy || !ids.length || !selected || !message.trim()) return;
    setBusy(true); setError('');
    try {
      const result = await api.create({ source: 'UC19', sourceId: ids[0], diaryAlertIds: ids,
        requestText: message.trim(), dueAt: due ? new Date(due + 'T23:59:59+07:00').toISOString() : undefined });
      window.dispatchEvent(new Event('operational-data-updated'));
      navigate('/giai-trinh-ngoai-le?id=' + result.id);
    } catch (e) { setError(apiErrorMessage(e)); setBusy(false); }
  };
  return <section className="min-w-0 overflow-hidden rounded-2xl border bg-white text-sm">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
      <Button disabled={busy} variant="outline" icon={<ArrowLeft size={16} />} onClick={onClose}>Ngoại lệ vận hành</Button>
      <h2 className="text-lg font-bold">Phiếu yêu cầu giải trình D+3</h2>
      <Button disabled={busy || !ids.length || !message.trim() || !selected} icon={<Send size={16} />} onClick={submit}>
        {busy ? 'Đang lập phiếu…' : ids.length ? 'Lập 1 phiếu cho ' + pending.length + ' xe' : 'Lập phiếu giải trình'}
      </Button>
    </header>
    <div className="grid gap-4 p-4 md:grid-cols-[minmax(14rem,1fr)_2fr_auto]">
      <div><p className="mb-1 font-semibold">Xí nghiệp</p><SearchableSelect appearance="form" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base" ariaLabel="Xí nghiệp lập phiếu" value={unit} disabled={busy}
        options={units.map(u => ({ value: String(u.id), label: u.name, subLabel: u.complexCode }))} placeholder="Chọn xí nghiệp"
        onChange={value => { setRows(null); setUnit(value); }} /></div>
      <label className="font-semibold">Nội dung yêu cầu<textarea className="mt-1 block w-full rounded-xl border p-2 font-normal" rows={2} maxLength={4000} disabled={busy} value={message} onChange={e => setMessage(e.target.value)} /></label>
      <label className="font-semibold">Hạn khắc phục<input className="mt-1 block min-h-11 w-full rounded-xl border px-3 font-normal" type="date" disabled={busy} value={due} onChange={e => setDue(e.target.value)} /></label>
    </div>
    {error && <div role="alert" className="bg-red-50 p-4 text-red-800">{error} <button type="button" className="font-semibold underline" onClick={() => reload(r => r + 1)}>Kiểm tra lại</button></div>}
    {!selected ? <p className="p-4">Chọn xí nghiệp để xem tất cả xe đang vận hành.</p> : rows ? <>
      <div className="space-y-1 border-y bg-emerald-50 p-4 text-emerald-950">
        <b>{selected.name} · {rows.filter(r => r.current).length} xe đang vận hành · {pending.length} xe cần giải trình · {ids.length} lượt quá hạn</b>
        <p>{ids.length ? 'Gom tất cả lượt quá hạn chưa có phiếu của xí nghiệp, kể cả các tháng trước.' : 'Không có lượt quá hạn nào cần lập phiếu.'}</p>
      </div>
      <ResponsiveTable key={unit} aria-label="Xe của xí nghiệp" primaryColumns={[0,1,2,3]} className="w-full text-left [&_th]:bg-slate-50 [&_th]:p-3 [&_td]:border-t [&_td]:p-3">
        <thead><tr><th>Mã xe</th><th>Tên xe / MMTB</th><th>Ngày nhật ký quá hạn</th><th>Giải trình</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.key} className={row.alerts.length ? 'bg-amber-50/60' : ''}>
          <td className="font-semibold">{row.code}</td><td>{row.name}{!row.current && <p className="text-xs text-slate-600">Quá hạn từ kỳ trước, đã ra khỏi danh sách vận hành</p>}</td>
          <td>{row.alerts.map(a => a.date.split('-').reverse().join('/')).join(', ') || '—'}</td>
          <td>{!row.alerts.length && 'Không quá hạn'}{row.alerts.some(a => !a.explanationId) && <strong className="text-red-800">Quá hạn · Đưa vào phiếu</strong>}
            {[...new Set(row.alerts.map(a => a.explanationId).filter(Boolean))].map(id => <Link className="block font-semibold text-emerald-800 underline" key={id} to={'/giai-trinh-ngoai-le?id=' + id}>Đã lập GT-{id}</Link>)}</td>
        </tr>)}</tbody>
      </ResponsiveTable>
    </> : !error && <p role="status" className="p-4">Đang đối chiếu xe và nhật ký…</p>}
  </section>;
}
