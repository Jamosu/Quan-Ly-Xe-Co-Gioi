import type { LucideIcon } from 'lucide-react';

interface CountNavigationCardProps {
  label: string;
  ariaLabel?: string;
  value: number | '—';
  icon: LucideIcon;
  color: string;
  selected: boolean;
  compact?: boolean;
  tab?: { id: string; panel: string };
  onClick: () => void;
}

export function CountNavigationCard({ label, ariaLabel, value, icon: Icon, color, selected, compact = false, tab, onClick }: CountNavigationCardProps) {
  const count = value.toLocaleString('vi-VN');

  return <button
    type="button"
    aria-label={ariaLabel || `${label} · ${count}`}
    aria-description={ariaLabel ? count : undefined}
    role={tab ? 'tab' : undefined}
    id={tab?.id}
    aria-controls={tab?.panel}
    aria-selected={tab ? selected : undefined}
    aria-pressed={tab ? undefined : selected}
    onClick={onClick}
    className={`flex min-w-0 rounded-xl border text-left shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${compact
      ? 'min-h-16 items-center gap-2 border-l-[3px] px-2.5 py-2'
      : 'min-h-24 flex-col items-stretch justify-between gap-2 p-3'} ${selected
      ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
      : 'border-slate-200 bg-white text-slate-900 hover:border-emerald-400 hover:bg-slate-50'}`}
  >
    {compact ? <>
      <span className={`grid size-8 shrink-0 place-items-center rounded-full sm:size-9 ${color}`}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block break-words text-xs font-semibold leading-tight">{label}</span>
        <span className="mt-0.5 block text-xl font-bold leading-none tabular-nums">{count}</span>
      </span>
    </> : <>
      <div className="flex items-center justify-between gap-2">
        <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${selected ? 'bg-emerald-700 text-white' : color}`}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <span className="text-2xl font-bold leading-none tabular-nums">{count}</span>
      </div>
      <span className="text-sm font-semibold leading-snug">{label}</span>
    </>}
  </button>;
}
