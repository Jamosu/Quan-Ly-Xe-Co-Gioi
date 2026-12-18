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

  const maximum = Math.max(1, ...segments.map(segment => segment.value));

  return (
    <section className="fleet-home-panel flex flex-col" aria-label={title} aria-busy={loading}>
      <header className="fleet-home-panel-title">
        <h2>{title}</h2>
        <span><strong className="tabular-nums text-slate-800">{available ? number.format(total) : '—'}</strong> {totalLabel}</span>
      </header>
      <div className="flex flex-1 flex-col justify-end gap-2 p-3">
        {children}
        <div className="fleet-columns">
          {segments.map(segment => {
            const ratio = total ? segment.value / total * 100 : 0;
            const percent = ratio > 0 && ratio < 0.1 ? '<0,1' : number.format(ratio);
            const contents = <>
              <span className="fleet-column-plot">
                <strong>{available ? number.format(segment.value) : '—'}</strong>
                <span className="fleet-column-fill" style={{
                  height: available && segment.value ? 'max(3px, ' + segment.value / maximum * 100 + '%)' : 0,
                  backgroundColor: segment.color,
                }} />
              </span>
              <span className="fleet-column-label">{segment.label}</span>
              <span className="text-xs tabular-nums text-slate-500">{available && total ? percent + '%' : '—'}</span>
            </>;
            return segment.onSelect ? (
              <button key={segment.id} type="button" aria-label={segment.ariaLabel} aria-pressed={segment.selected}
                disabled={!available} onClick={segment.onSelect}>{contents}</button>
            ) : <div key={segment.id}>{contents}</div>;
          })}
        </div>
        {!available && <p className="text-xs text-slate-600">{error ? 'Chưa tải được dữ liệu' : 'Đang tải dữ liệu…'}</p>}
      </div>
    </section>
  );
}
