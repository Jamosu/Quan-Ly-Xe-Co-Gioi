import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Cell, Pie, PieChart } from 'recharts';
import { ExceptionUnitCount } from '../../api/workExceptionsApi';
import { chartLink, ComparisonUnit, ExtremesStrip, summarizeUnitTotals } from './FleetReportCharts';

export type ViolationSeries = { key: string; title: string; period: string; details: string; units: ExceptionUnitCount[] };
const palette = ['#be123c', '#0369a1', '#047857', '#a16207', '#6d28d9', '#64748b'];
const number = new Intl.NumberFormat('vi-VN');
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });

export function FleetViolationDistribution({ metrics, units }: { metrics: ViolationSeries[]; units: ComparisonUnit[] }) {
  const byId = new Map(units.map(unit => [unit.id, unit]));
  return (
    <section aria-label="Tỷ trọng vi phạm theo đơn vị" className="flex h-full min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-bold text-slate-900">Tỷ trọng vi phạm theo đơn vị (Nhiều nhất / Ít nhất)</h3>
        <p className="text-xs text-slate-600">Tỷ trọng tính trên tổng số vi phạm cùng loại</p>
      </div>
      <div className="mt-3 flex flex-1 flex-wrap gap-3">
        {metrics.map(metric => (
          <ViolationChart key={metric.key} metric={metric} units={units} byId={byId} />
        ))}
      </div>
    </section>
  );
}

function ViolationChart({
  metric,
  units,
  byId,
}: {
  metric: ViolationSeries;
  units: ComparisonUnit[];
  byId: Map<number, ComparisonUnit>;
}) {
  const totalsMap = new Map<number | null, number>();
  for (const row of metric.units) {
    totalsMap.set(row.unitId, (totalsMap.get(row.unitId) ?? 0) + row.total);
  }
  const summary = summarizeUnitTotals(units, totalsMap);
  const ranked = metric.units
    .flatMap(row => {
      const unit = row.unitId === null ? undefined : byId.get(row.unitId);
      return unit && row.total > 0 ? [{ ...unit, total: row.total }] : [];
    })
    .sort((first, second) => second.total - first.total || first.name.localeCompare(second.name, 'vi'));
  const total = metric.units.reduce((sum, row) => sum + row.total, 0);
  const top = ranked.slice(0, 4);
  const other = total - top.reduce((sum, row) => sum + row.total, 0);
  const sectors = other > 0 ? [...top, { id: -1, name: 'Các đơn vị còn lại', code: '', total: other }] : top;
  const sliceLabel = (value: number) => `${number.format(value)} (${percent.format(value / total)})`;

  return (
    <section aria-label={metric.title} className="flex min-w-0 flex-1 basis-80 flex-col rounded-xl border border-slate-100 bg-slate-50/60 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900">{metric.title}</h4>
        <p className="text-[11px] text-slate-600">{metric.period}</p>
      </div>
      {total > 0 ? (
        <>
          <div className="mt-3 flex min-w-0 flex-wrap items-center gap-3" role="group" aria-label="Biểu đồ tròn tỷ trọng vi phạm">
            <div className="relative mx-auto h-[120px] w-[120px] shrink-0" aria-hidden="true">
              <PieChart width={120} height={120}>
                <Pie data={sectors} dataKey="total" nameKey="name" innerRadius={38} outerRadius={56} stroke="#ffffff" isAnimationActive={false}>
                  {sectors.map((item, index) => (
                    <Cell key={item.id} fill={item.id === -1 ? palette[5] : palette[index]} />
                  ))}
                </Pie>
              </PieChart>
              <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                <strong className="text-base font-extrabold text-slate-900">{number.format(total)}</strong>
                <span className="text-[10px] text-slate-600">vi phạm</span>
              </div>
            </div>
            <dl className="min-w-0 flex-1 basis-36 space-y-1 text-xs">
              {sectors.map((item, index) => (
                <div key={item.id} className="flex items-baseline justify-between gap-2">
                  <dt className="flex min-w-0 items-baseline gap-1.5 break-words text-slate-700">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-sm"
                      style={{ backgroundColor: item.id === -1 ? palette[5] : palette[index] }}
                    />
                    <span className="truncate">{item.name}</span>
                  </dt>
                  <dd className="shrink-0 font-semibold tabular-nums text-slate-900">{sliceLabel(item.total)}</dd>
                </div>
              ))}
            </dl>
          </div>
          <ExtremesStrip summary={summary} unitLabel="vi phạm" zeroLabel="đơn vị 0 vi phạm" />
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-600">0 vi phạm trong kỳ</p>
      )}
      <Link className={`${chartLink} mt-auto pt-2`} to={metric.details}>
        Xem chi tiết {metric.title.toLocaleLowerCase('vi-VN')} <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </section>
  );
}
