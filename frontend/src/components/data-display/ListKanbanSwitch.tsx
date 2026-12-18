import { LayoutGrid, List } from 'lucide-react';

export function ListKanbanSwitch({ view, onChange, label, summary }: {
  view: 'list' | 'kanban';
  onChange: (view: 'list' | 'kanban') => void;
  label?: string;
  summary?: string;
}) {
  return <div className="flex min-w-0 items-center gap-2">
    {summary && <p role="status" className="min-w-0 break-words text-xs text-slate-600 sm:text-sm">{summary}</p>}
    <div className="ml-auto flex shrink-0 rounded-xl bg-slate-100 p-1" role={label ? 'tablist' : 'group'} aria-label={label ?? 'Chế độ hiển thị'}>
      {([{ key: 'list', text: 'Danh sách', Icon: List }, { key: 'kanban', text: 'Kanban', Icon: LayoutGrid }] as const).map(({ key, text, Icon }) =>
        <button key={key} type="button" role={label ? 'tab' : undefined}
          aria-pressed={label ? undefined : view === key} aria-selected={label ? view === key : undefined}
          onClick={() => onChange(key)}
          className={'inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 py-2 text-xs sm:gap-2 sm:px-3 sm:text-sm ' +
            (view === key ? 'bg-white font-semibold text-emerald-800 shadow-sm' : 'text-slate-500')}>
          <Icon className="h-4 w-4" aria-hidden="true" />{text}
        </button>
      )}
    </div>
  </div>;
}

