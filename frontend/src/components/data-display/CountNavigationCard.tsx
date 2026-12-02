import type { LucideIcon } from 'lucide-react';

interface CountNavigationCardProps {
  label: string;
  ariaLabel?: string;
  value: number | '—';
  icon: LucideIcon;
  color: string;
  selected: boolean;
  onClick: () => void;
}

export function CountNavigationCard({ label, ariaLabel, value, icon: Icon, color, selected, onClick }: CountNavigationCardProps) {
  const count = value.toLocaleString('vi-VN');

  return <button
    type="button"
    aria-label={ariaLabel || `${label} · ${count}`}
    aria-description={ariaLabel ? count : undefined}
    aria-pressed={selected}
    onClick={onClick}
    className={`flex min-h-24 min-w-0 flex-col items-stretch justify-between gap-2 rounded-xl border p-3 text-left shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${selected
      ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
      : 'border-slate-200 bg-white text-slate-900 hover:border-emerald-400 hover:bg-slate-50'}`}
  >
    <div className="flex items-center justify-between gap-2">
      <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${selected ? 'bg-emerald-700 text-white' : color}`}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="text-2xl font-bold leading-none tabular-nums">{count}</span>
    </div>
    <span className="text-sm font-semibold leading-snug">{label}</span>
  </button>;
}
