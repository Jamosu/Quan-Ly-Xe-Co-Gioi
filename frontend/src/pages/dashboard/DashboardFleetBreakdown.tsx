import type { ReactNode } from 'react';
import type { DashboardChartSegment } from './DashboardDonut';

type Props = {
  title: string;
  totalLabel: string;
  segments: DashboardChartSegment[];
  loading: boolean;
  error: string;
  children?: ReactNode;
};

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export function DashboardFleetBreakdown({ title, totalLabel, segments, loading, error, children }: Props) {
  const available = !loading && !error;
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);

  return (
    <section className="fleet-home-panel flex flex-col" aria-label={title} aria-busy={loading}>
      <header className="fleet-home-panel-title">
        <h2>{title}</h2>
        <span><strong className="tabular-nums text-slate-800">{available ? number.format(total) : '—'}</strong> {totalLabel}</span>
      </header>
      <div className="flex flex-1 flex-col gap-1 p-2 sm:px-3">
        {children}
        <ul className="grid flex-1 auto-rows-fr gap-0.5">
          {segments.map(segment => {
            const ratio = total ? segment.value / total * 100 : 0;
            const percent = ratio ? ` (${ratio < 0.1 ? '<0,1' : number.format(ratio)}%)` : '';
            const contents = (
              <>
                <span className="flex items-baseline justify-between gap-2 text-xs leading-snug">
                  <span className="min-w-0 text-slate-700">{segment.label}</span>
                  <span className="shrink-0 whitespace-nowrap font-medium tabular-nums text-slate-700">
                    {available ? `${number.format(segment.value)}${percent}` : '—'}
                  </span>
                </span>
                <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full" style={{ width: available ? `${ratio}%` : 0, backgroundColor: segment.color }} />
                </span>
              </>
            );
            const rowClass = 'grid h-full min-h-7 w-full content-center gap-1 rounded-lg px-2 py-1 text-left';
            return (
              <li key={segment.id}>
                {segment.onSelect ? (
                  <button type="button" aria-label={segment.ariaLabel} aria-pressed={segment.selected} disabled={!available}
                    onClick={segment.onSelect} className={`${rowClass} max-md:min-h-11 disabled:cursor-default enabled:hover:bg-emerald-50 ${segment.selected ? 'bg-emerald-50' : ''}`}>
                    {contents}
                  </button>
                ) : <div className={rowClass}>{contents}</div>}
              </li>
            );
          })}
        </ul>
        {(!available || !total) && (
          <p className="px-2 py-1 text-xs text-slate-600">{error ? 'Chưa tải được dữ liệu' : loading ? 'Đang tải dữ liệu…' : 'Không có hồ sơ'}</p>
        )}
      </div>
    </section>
  );
}
