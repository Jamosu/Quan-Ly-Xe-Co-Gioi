import { Clock3 } from 'lucide-react';

type Change = { label: string; before?: string | number | null; after?: string | number | null };
type Entry = { id: number; title: string; createdAt: string; actor: { fullName: string }; reason?: string | null; changes: Change[] };
const localTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short' });

export function ActivityLog({ entries, error }: { entries?: Entry[]; error: string }) {
  if (error) return <p role="alert" className="text-sm text-rose-700">{error}</p>;
  if (!entries) return <p role="status" className="text-sm text-slate-600">Đang tải nhật ký hoạt động…</p>;
  if (!entries.length) return <p className="text-sm text-slate-600">Chưa ghi nhận hoạt động.</p>;
  return <ol aria-label="Nhật ký hoạt động" className="max-w-4xl space-y-3">
    {entries.map(item => <li key={item.id} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">{item.title}</h2>
        <time dateTime={item.createdAt} className="inline-flex items-center gap-1.5 text-sm text-slate-600">
          <Clock3 size={14} aria-hidden="true" />{localTime.format(new Date(item.createdAt))}
        </time>
      </div>
      <p className="mt-1 break-words text-sm text-slate-700">{item.actor.fullName}</p>
      {item.reason && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{item.reason}</p>}
      {item.changes.length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full table-fixed border-collapse text-left text-sm">
        <thead className="bg-emerald-50 text-emerald-900">
          <tr>{['Nội dung', 'Trước', 'Sau'].map(label => <th key={label} scope="col" className="border p-2 font-semibold">{label}</th>)}</tr>
        </thead>
        <tbody>{item.changes.map(change => <tr key={change.label}>
          <th scope="row" className="break-words border p-2 font-medium">{change.label}</th>
          <td className="whitespace-pre-wrap break-words border p-2 text-slate-600">{change.before ?? '—'}</td>
          <td className="whitespace-pre-wrap break-words border p-2 font-medium">{change.after ?? '—'}</td>
        </tr>)}</tbody>
      </table></div>}
    </li>)}
  </ol>;
}
