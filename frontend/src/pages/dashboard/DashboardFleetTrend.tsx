import { useEffect, useState } from 'react';
import { BarChart3, LineChart as TrendIcon } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getFleetReport, type FleetReport } from '../../api/fleetReportApi';
import { useAppStore } from '../../store/useAppStore';
import { reportToday } from '../../utils/dailyReportForm';

const periods = [
  { id: 'day', label: 'Ngày' },
  { id: 'month', label: 'Tháng' },
  { id: 'year', label: 'Năm' },
] as const;
type Period = typeof periods[number]['id'];
type Trend = FleetReport['trend'];

const series = [
  { key: 'repair', name: 'Sửa chữa', color: '#be123c' },
  { key: 'maintenance', name: 'Bảo dưỡng', color: '#b45309' },
  { key: 'inspection', name: 'Kiểm định', color: '#0369a1' },
  { key: 'transfer', name: 'Giao nhận xe', color: '#047857' },
] as const;

const number = new Intl.NumberFormat('vi-VN');
const dateLabel = (value: string) => value.split('-').reverse().join('/');
const minDate = '1900-01-01';
const defaultRange = () => {
  const endDate = reportToday();
  const start = new Date(endDate + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 29);
  return { startDate: start.toISOString().slice(0, 10), endDate };
};

export function DashboardFleetTrend() {
  const complex = useAppStore(state => state.selectedKLH);
  const region = useAppStore(state => state.selectedRegion);
  const unit = useAppStore(state => state.selectedManagementUnit);
  const userId = useAppStore(state => state.currentUser?.id);
  const [period, setPeriod] = useState<Period>('day');
  const [{ startDate, endDate }, setRange] = useState(defaultRange);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; trend: Trend | null } | null>(null);

  useEffect(() => {
    const refresh = (event: Event) => {
      if (!(event as CustomEvent).detail?.scopeChanged) setRevision(value => value + 1);
    };
    window.addEventListener('thaco_refresh_current_page', refresh);
    window.addEventListener('operational-data-updated', refresh);
    return () => {
      window.removeEventListener('thaco_refresh_current_page', refresh);
      window.removeEventListener('operational-data-updated', refresh);
    };
  }, []);

  const today = reportToday();
  const rangeError = !startDate || !endDate ? 'Chọn đủ Từ ngày và Đến ngày.'
    : startDate > endDate ? 'Từ ngày phải bằng hoặc trước Đến ngày.'
    : startDate < minDate || endDate > today ? 'Chọn ngày từ năm 1900 đến hôm nay.' : '';
  const requestKey = JSON.stringify([complex, region, unit, userId, startDate, endDate, period, revision]);
  const current = result?.key === requestKey ? result : null;
  const currentTrend = current?.trend;
  const failed = current?.trend === null;

  useEffect(() => {
    if (rangeError) return;
    const controller = new AbortController();
    getFleetReport('custom', endDate, complex, controller.signal, { startDate, endDate, bucket: period }, region !== 'ALL' ? region : undefined)
      .then(report => {
        if (!controller.signal.aborted) setResult({ key: requestKey, trend: report.trend });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key: requestKey, trend: null });
      });
    return () => controller.abort();
  }, [complex, region, startDate, endDate, period, rangeError, requestKey]);

  const totals = series.map(item => currentTrend?.reduce((total, point) => total + point[item.key], 0));
  const hasActivity = totals.some(total => (total ?? 0) > 0);
  const largestTotal = Math.max(1, ...totals.map(total => total ?? 0));
  const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
  const step = Math.max(1, Math.ceil(((currentTrend?.length ?? 0) - 1) / 5));
  const ticks = currentTrend?.filter((_, index) => index % step === 0 || index === currentTrend.length - 1).map(point => point.label);

  return (
    <section className="fleet-home-panel" aria-label="Phát sinh đội xe theo thời gian" aria-busy={!rangeError && !currentTrend && !failed}>
      <header className="fleet-home-panel-title flex-wrap">
        <div className="flex min-w-0 items-center gap-2">
          <TrendIcon size={18} aria-hidden="true" className="shrink-0 text-emerald-700" />
          <h2>Phát sinh đội xe theo thời gian</h2>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <div className="grid w-full grid-cols-2 gap-2 sm:w-auto" role="group" aria-label="Khoảng thời gian biểu đồ">
            {([{ key: 'startDate', label: 'Từ ngày', value: startDate }, { key: 'endDate', label: 'Đến ngày', value: endDate }] as const).map(field => (
              <label key={field.key} className="min-w-0 space-y-1 text-xs font-medium text-slate-600 sm:flex sm:items-center sm:gap-2 sm:space-y-0">
                <span className="block whitespace-nowrap">{field.label}</span>
                <input type="date" min={minDate} max={today} value={field.value} aria-invalid={!!rangeError}
                  onChange={event => { const value = event.target.value; setRange(previous => ({ ...previous, [field.key]: value })); }}
                  className="block min-h-11 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800 sm:min-h-9 sm:w-auto" />
              </label>
            ))}
          </div>
          <div role="group" aria-label="Đơn vị thời gian biểu đồ" className="inline-flex rounded-xl bg-slate-100 p-1">
            {periods.map(({ id, label }) => (
              <button type="button" key={id} aria-pressed={period === id} onClick={() => setPeriod(id)}
                className={`min-h-11 rounded-lg px-3 text-xs font-semibold sm:min-h-9 ${period === id ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>
      <div className="fleet-home-trend-grid gap-3 bg-slate-50/60 p-2.5 sm:p-3">
        <section aria-label="Xu hướng theo thời gian" className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 className="text-sm font-semibold text-slate-900">Xu hướng theo thời gian</h3>
            <span className="text-xs text-slate-600">Số lượt</span>
          </div>
          {rangeError ? <p role="alert" className="py-3 text-sm text-rose-700">{rangeError}</p>
            : failed ? <p role="alert" className="fleet-home-empty">Chưa tải được biểu đồ. Dùng nút Làm mới trên thanh đầu trang để thử lại.</p>
            : !currentTrend ? <p role="status" className="fleet-home-empty">Đang tải số liệu phát sinh…</p>
            : !hasActivity ? <p role="status" className="fleet-home-empty my-auto py-12 text-center">Kỳ này chưa ghi nhận phát sinh.</p>
            : <>
              <div className="mt-2 h-48 min-w-0 sm:h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={currentTrend} accessibilityLayer margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4" />
                    <XAxis dataKey="label" ticks={ticks} interval="preserveStartEnd" minTickGap={12}
                      tickFormatter={label => period === 'day' && sameYear ? dateLabel(label).slice(0, 5) : dateLabel(label)}
                      tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} tickMargin={7} padding={{ left: 10, right: 10 }} />
                    <YAxis allowDecimals={false} domain={[0, 'dataMax']} width={40} tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false} axisLine={false} tickFormatter={value => number.format(value)} />
                    <Tooltip labelFormatter={dateLabel} formatter={(value: number) => number.format(value)}
                      contentStyle={{ borderRadius: 12, borderColor: '#e2e8f0', fontSize: 12 }} />
                    {series.map(item => <Line key={item.key} dataKey={item.key} name={item.name} stroke={item.color}
                      strokeWidth={2} dot={currentTrend.length <= 12} activeDot={{ r: 4 }} isAnimationActive={false} />)}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-slate-700">
                {series.map(item => <li key={item.key} className="flex items-center gap-1.5">
                  <span className="h-0.5 w-3 rounded-full" aria-hidden="true" style={{ backgroundColor: item.color }} />
                  {item.name}
                </li>)}
              </ul>
            </>}
        </section>

        <section aria-label="Tổng lượt trong kỳ" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <BarChart3 size={16} aria-hidden="true" className="text-emerald-700" />
            Tổng lượt trong kỳ
          </h3>
          <dl className="mt-2 grid grid-cols-4 gap-1 sm:gap-2">
            {series.map((item, index) => {
              const total = totals[index];
              return (
                <div key={item.key} className="flex min-w-0 flex-col text-center">
                  <dt className="order-last pt-2 text-xs font-medium leading-tight text-slate-700">{item.name}</dt>
                  <dd className="flex h-32 flex-col items-center justify-end border-b border-slate-200 sm:h-40">
                    <strong className="mb-1 text-sm tabular-nums text-slate-900">{total == null ? '—' : number.format(total)}</strong>
                    <span className="w-3/5 max-w-12 rounded-t-md" aria-hidden="true"
                      style={{ height: `${(total ?? 0) / largestTotal * 80}%`, backgroundColor: item.color }} />
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      </div>
    </section>
  );
}
