import type { ReactNode } from 'react';

export type DashboardChartSegment = {
  id: string;
  label: string;
  value: number;
  color: string;
  onSelect?: () => void;
  selected?: boolean;
  ariaLabel?: string;
};

type DashboardDonutProps = {
  title: string;
  totalLabel: string;
  segments: DashboardChartSegment[];
  loading?: boolean;
  error?: boolean | string;
  children?: ReactNode;
  ariaLabel?: string;
  showZeroPercent?: boolean;
};

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export function DashboardDonut({ title, totalLabel, segments, loading, error, children, ariaLabel, showZeroPercent }: DashboardDonutProps) {
  const available = !loading && !error;
  const total = available ? segments.reduce((sum, segment) => sum + segment.value, 0) : 0;
  let end = 0;
  const stops = total > 0 ? segments.filter(segment => segment.value > 0).map(segment => {
    const start = end;
    end += segment.value / total * 100;
    return `${segment.color} ${start}% ${end}%`;
  }).join(', ') : '';

  return (
    <section aria-label={ariaLabel || title} aria-busy={loading} className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      {title && <h2 className="text-sm font-bold text-slate-800">{title}</h2>}
      {children}
      <div className="mt-2 flex grow flex-wrap items-center justify-center gap-x-3 gap-y-2">
        <div
          className="dashboard-donut grid h-[92px] w-[92px] shrink-0 place-items-center rounded-full bg-slate-100 ring-1 ring-slate-200/70"
          style={stops ? { backgroundImage: `conic-gradient(${stops})` } : undefined}
        >
          <div className="flex h-[64px] w-[64px] flex-col items-center justify-center rounded-full bg-white text-center leading-tight shadow-xs">
            <strong className="text-lg font-bold tabular-nums text-slate-900">{available ? number.format(total) : '—'}</strong>
            <span className="text-[10px] text-slate-600">{totalLabel}</span>
          </div>
        </div>
        <ul className="min-w-0 grow basis-36 space-y-0.5">
          {segments.map(segment => {
            const ratio = total ? segment.value / total * 100 : 0;
            const value = available ? number.format(segment.value) : '—';
            const percent = ratio || (total && showZeroPercent) ? ` (${ratio > 0 && ratio < 0.1 ? '<0,1' : number.format(ratio)}%)` : '';
            const contents = <>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: segment.color }} aria-hidden="true" />
              <span className="min-w-0 grow break-words text-slate-700">{segment.label}</span>
              <span className="shrink-0 whitespace-nowrap tabular-nums text-slate-600">{value}{percent}</span>
            </>;
            const rowClass = 'flex min-h-6 w-full items-center gap-1.5 px-1.5 py-1 text-left text-xs leading-snug';
            return (
              <li key={segment.id}>
                {segment.onSelect ? (
                  <button
                    type="button"
                    aria-label={segment.ariaLabel}
                    aria-pressed={segment.selected}
                    disabled={!available}
                    onClick={segment.onSelect}
                    className={`${rowClass} rounded-md hover:bg-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default disabled:hover:bg-transparent max-md:min-h-11 ${segment.selected ? 'bg-primary-50 font-semibold' : ''}`}
                  >
                    {contents}
                  </button>
                ) : <div className={rowClass}>{contents}</div>}
              </li>
            );
          })}
        </ul>
      </div>
      {(!available || !total) && (
        <p className="mt-2 text-xs text-slate-500">{error ? 'Chưa tải được dữ liệu' : loading ? 'Đang tải dữ liệu…' : 'Không có hồ sơ'}</p>
      )}
    </section>
  );
}
