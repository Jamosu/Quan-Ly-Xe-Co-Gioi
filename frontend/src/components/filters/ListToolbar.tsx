import { useId, useState, type ReactNode } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { Button } from '../common/Button';

export function ListToolbar({ criteria, search, filters, onReset, actions, children, className, defaultExpanded = false, activeCount = 0 }: {
  criteria?: ReactNode;
  search?: ReactNode;
  filters?: ReactNode;
  onReset?: () => void;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  defaultExpanded?: boolean;
  activeCount?: number;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const id = useId();
  return <div className={className ?? 'min-w-0 space-y-3 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-2xs'}>
    {criteria}
    {(search || filters || onReset) && <div className="flex min-w-0 flex-wrap items-end justify-end gap-2">
      {search && <div className="list-toolbar-search grid min-w-0 flex-[1_1_7rem] sm:basis-52">{search}</div>}
      {filters && <Button type="button" variant="outline" size="sm" className="advanced-filter-toggle h-10 shrink-0 whitespace-nowrap" aria-label={expanded ? 'Ẩn bộ lọc' : 'Bộ lọc nâng cao'} aria-expanded={expanded} aria-controls={id}
        icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setExpanded(value => !value)}>
        {expanded ? 'Ẩn bộ lọc' : 'Bộ lọc nâng cao'}
        {!!activeCount && <span className="rounded-full bg-emerald-100 px-1.5 text-xs font-semibold text-emerald-800">{activeCount}</span>}
      </Button>}
      {onReset && <Button type="button" variant="outline" size="sm" className="h-10 shrink-0" icon={<RotateCcw className="size-4" aria-hidden="true" />} onClick={onReset}>Nhập lại</Button>}
    </div>}
    {filters && <div id={id} hidden={!expanded}>
      {expanded && <div className="advanced-filter-grid items-end gap-3">{filters}</div>}
    </div>}
    {children}
    {actions && <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
  </div>;
}

