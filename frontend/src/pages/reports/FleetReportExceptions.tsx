import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { gpsApi, GpsReportAlertSummary } from '../../api/gpsApi';
import { ExceptionUnitCount, MonthlyFuelResult, workExceptionsApi } from '../../api/workExceptionsApi';
import { canUsePath, usePermissions } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';
import { reportDate } from '../../utils/fleetReportExcel';
import {
  addUnitCount,
  buildUnitShareItems,
  chartLink,
  ComparisonUnit,
  DonutBreakdown,
  ExtremesStrip,
  summarizeUnitTotals,
  UnitCounts,
} from './FleetReportCharts';
import { FleetViolationDistribution, ViolationSeries } from './FleetViolationDistribution';

const workPath = '/ngoai-le-van-hanh';
const tripsPath = '/bao-cao/hieu-qua-van-hanh?report=gps';
const explanationsPath = '/giai-trinh-ngoai-le';
const gpsSeries = [
  { key: 'highSpeed', label: 'Vượt tốc độ', color: '#be123c' },
  { key: 'lowSpeed', label: 'Dưới tốc độ', color: '#b45309' },
  { key: 'entered', label: 'Vào vùng', color: '#047857' },
  { key: 'exited', label: 'Ra vùng', color: '#6d28d9' },
] as const;
const workGroups = [
  { key: 'xe', label: 'Theo dõi giao việc và báo cáo xe', short: 'Theo dõi xe', color: '#0369a1', query: { kind: 'MISSING', subject: 'ASSET', state: 'ACTIVE' } },
  { key: 'tai-xe', label: 'Tài xế chưa giao việc', short: 'Tài xế chưa việc', color: '#6d28d9', query: { kind: 'MISSING', subject: 'DRIVER', state: 'ACTIVE', followUp: 'SCHEDULE' } },
  { key: 'purpose', label: 'Sai mục đích bàn giao', short: 'Sai mục đích', color: '#be123c', query: { kind: 'PURPOSE', state: 'VIOLATION' } },
  { key: 'fuel', label: 'Nhiên liệu cần xem xét', short: 'Nhiên liệu', color: '#b45309' },
] as const;
type WorkGroup = typeof workGroups[number]['key'];

export function FleetReportExceptions({ from, to, units }: { from: string; to: string; units: ComparisonUnit[] }) {
  const canViewWork = usePermissions(() => canUsePath(workPath));
  const canViewGps = usePermissions(() => canUsePath(tripsPath));
  const canViewExplanations = usePermissions(() => canUsePath(explanationsPath));
  const today = reportToday();
  const month = (to < today ? to : today).slice(0, 7);
  const [work, setWork] = useState<Partial<Record<WorkGroup, ExceptionUnitCount[] | 'error'>>>({});
  const [fuelDetail, setFuelDetail] = useState<MonthlyFuelResult | 'error' | null>(null);
  const [gps, setGps] = useState<GpsReportAlertSummary | 'error' | null>(null);

  useEffect(() => {
    if (!canViewWork) return;
    const controller = new AbortController();
    const apply = (group: WorkGroup, value: ExceptionUnitCount[] | 'error') => {
      if (!controller.signal.aborted) setWork(current => ({ ...current, [group]: value }));
    };
    for (const group of workGroups) {
      const params = { month, limit: 1, byUnit: '1' as const };
      if (group.key === 'fuel') {
        void workExceptionsApi.fuelMonth(params, controller.signal).then(
          result => {
            if (!controller.signal.aborted) setFuelDetail(result);
            apply('fuel', result.byUnit ?? 'error');
          },
          () => {
            if (!controller.signal.aborted) setFuelDetail('error');
            apply('fuel', 'error');
          },
        );
      } else {
        void workExceptionsApi.list({ ...params, ...group.query }, controller.signal).then(
          result => apply(group.key, result.byUnit ?? 'error'),
          () => apply(group.key, 'error'),
        );
      }
    }
    return () => controller.abort();
  }, [canViewWork, month]);

  useEffect(() => {
    if (!canViewGps) return;
    const controller = new AbortController();
    void gpsApi.reportAlertSummary(from, to, controller.signal).then(
      result => {
        if (!controller.signal.aborted) setGps(result);
      },
      () => {
        if (!controller.signal.aborted) setGps('error');
      },
    );
    return () => controller.abort();
  }, [canViewGps, from, to]);

  if (!canViewWork && !canViewGps && !canViewExplanations) return null;
  const monthLabel = `Tháng ${month.slice(5)}/${month.slice(0, 4)}`;
  const dateLabel = `${reportDate(from)} – ${reportDate(to)}`;
  const unitMap = new Map(units.map(u => [u.id, u]));

  const metrics: ViolationSeries[] = [];
  if (canViewWork && Array.isArray(work.purpose)) {
    metrics.push({
      key: 'purpose',
      title: 'Sai mục đích bàn giao',
      period: monthLabel,
      units: work.purpose,
      details: `${workPath}?tab=purpose&month=${month}`,
    });
  }
  if (canViewWork && Array.isArray(work.fuel)) {
    metrics.push({
      key: 'fuel',
      title: 'Vượt ngưỡng nhiên liệu',
      period: monthLabel,
      units: work.fuel.map(row => ({ unitId: row.unitId, total: row.violations ?? 0 })),
      details: `${workPath}?tab=fuel&month=${month}&state=VIOLATION`,
    });
  }
  if (canViewGps && gps && gps !== 'error') {
    metrics.push({
      key: 'speed',
      title: 'Vi phạm tốc độ GPS',
      period: dateLabel,
      units: gps.byUnit.map(row => ({ unitId: row.unitId, total: row.highSpeed + row.lowSpeed })),
      details: tripsPath,
    });
  }

  const pairCards = canViewGps && (canViewWork || metrics.length > 0);
  const workCounts: UnitCounts = new Map();
  const workUnitTotals = new Map<number | null, number>();
  const workSeries = workGroups.filter(group => Array.isArray(work[group.key]));
  const workTotalsByGroup = workSeries.map(group => {
    const rows = work[group.key] as ExceptionUnitCount[];
    let total = 0;
    for (const row of rows) {
      total += row.total;
      addUnitCount(workCounts, row.unitId, group.key, row.total);
      workUnitTotals.set(row.unitId, (workUnitTotals.get(row.unitId) ?? 0) + row.total);
    }
    return { subject: group.short, fullLabel: group.label, total };
  });
  const workExtremes = summarizeUnitTotals(units, workUnitTotals);
  const topWorkUnits = workExtremes.positive.slice(0, 6).map(u => ({
    name: u.code,
    fullName: u.name,
    ...(workCounts.get(u.id) ?? {}),
  }));

  const gpsCounts: UnitCounts = new Map();
  const gpsUnitTotals = new Map<number | null, number>();
  const gpsTotalsByType: Record<string, number> = { highSpeed: 0, lowSpeed: 0, entered: 0, exited: 0 };
  if (gps && gps !== 'error') {
    for (const row of gps.byUnit) {
      let rowTotal = 0;
      for (const metric of gpsSeries) {
        const val = row[metric.key];
        gpsTotalsByType[metric.key] += val;
        rowTotal += val;
        addUnitCount(gpsCounts, row.unitId, metric.key, val);
      }
      gpsUnitTotals.set(row.unitId, (gpsUnitTotals.get(row.unitId) ?? 0) + rowTotal);
    }
  }
  const gpsTotalAll = Object.values(gpsTotalsByType).reduce((s, v) => s + v, 0);
  const gpsExtremes = summarizeUnitTotals(units, gpsUnitTotals);
  const gpsUnitShare = buildUnitShareItems(units, gpsUnitTotals);
  const topGpsUnits = gpsExtremes.positive.slice(0, 6).map(u => ({
    name: u.code,
    fullName: u.name,
    ...(gpsCounts.get(u.id) ?? {}),
  }));

  const fuelUnitTotals = new Map<number | null, number>();
  const fuelViolationTotals = new Map<number | null, number>();
  if (fuelDetail && fuelDetail !== 'error' && Array.isArray(fuelDetail.byUnit)) {
    for (const row of fuelDetail.byUnit) {
      fuelUnitTotals.set(row.unitId, (fuelUnitTotals.get(row.unitId) ?? 0) + row.total);
      fuelViolationTotals.set(row.unitId, (fuelViolationTotals.get(row.unitId) ?? 0) + (row.violations ?? 0));
    }
  }
  const fuelExtremes = summarizeUnitTotals(units, fuelUnitTotals);
  const hasFuelViolations = Array.from(fuelViolationTotals.values()).some(v => v > 0);
  const fuelUnitShare = buildUnitShareItems(units, hasFuelViolations ? fuelViolationTotals : fuelUnitTotals);
  const topFuelUnits = fuelExtremes.positive.slice(0, 8).map(u => ({
    name: u.code,
    fullName: u.name,
    total: u.total,
    violations: fuelViolationTotals.get(u.id) ?? 0,
  }));
  const fuelSummary = fuelDetail && fuelDetail !== 'error' ? fuelDetail.summary : null;
  const fuelTotalSummary = fuelSummary
    ? fuelSummary.overCount + fuelSummary.underCount + fuelSummary.balancedCount + fuelSummary.unknownCount
    : 0;

  return (
    <section aria-labelledby="fleet-report-exceptions-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="fleet-report-exceptions-title" className="text-base font-bold text-slate-900">
          Vi phạm, ngoại lệ &amp; nhiên liệu
        </h2>
        {canViewExplanations && (
          <Link className={chartLink} to={explanationsPath}>
            Mở Giải trình ngoại lệ <ArrowRight size={14} aria-hidden="true" />
          </Link>
        )}
      </div>

      <div className={pairCards ? 'grid min-w-0 gap-3 xl:grid-cols-2' : 'grid min-w-0 gap-3'}>
        {metrics.length > 0 && (
          <div className={canViewWork ? 'min-w-0 col-span-full' : 'min-w-0'}>
            <FleetViolationDistribution metrics={metrics} units={units} />
          </div>
        )}
        {canViewWork && (
          <section aria-label="Ngoại lệ vận hành theo đơn vị" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">Các ngoại lệ vận hành</h3>
                <p className="text-xs text-slate-600">{monthLabel} · {workExtremes.total.toLocaleString('vi-VN')} ngoại lệ</p>
              </div>
            </div>

            {workGroups.some(group => !work[group.key]) && (
              <p className="mt-2 text-xs text-slate-600" role="status">Đang tải ngoại lệ vận hành…</p>
            )}
            {workGroups
              .filter(group => work[group.key] === 'error')
              .map(group => (
                <p key={group.key} className="mt-2 text-xs text-rose-700" role="alert">
                  Không tải được số liệu {group.label.toLocaleLowerCase('vi-VN')}.{' '}
                  <Link className="font-semibold underline" to={`${workPath}?tab=${group.key}&month=${month}`}>
                    Mở màn hình nguồn
                  </Link>
                </p>
              ))}

            {workSeries.length > 0 && (
              <>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="h-52 min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart data={workTotalsByGroup} outerRadius="68%">
                        <PolarGrid stroke="#e2e8f0" />
                        <PolarAngleAxis dataKey="subject" tick={{ fontSize: 10, fill: '#334155' }} />
                        <PolarRadiusAxis tick={{ fontSize: 9 }} />
                        <Tooltip
                          formatter={(value: number) => [value.toLocaleString('vi-VN'), 'Ngoại lệ']}
                          labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel || ''}
                        />
                        <Radar name="Ngoại lệ" dataKey="total" stroke="#0369a1" fill="#0369a1" fillOpacity={0.28} isAnimationActive={false} />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="h-52 min-w-0">
                    {topWorkUnits.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={topWorkUnits} layout="vertical" margin={{ left: 4, right: 8 }} accessibilityLayer>
                          <CartesianGrid horizontal={false} stroke="#e2e8f0" strokeDasharray="3 4" />
                          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} tickLine={false} />
                          <YAxis type="category" dataKey="name" width={68} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                          <Tooltip labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''} />
                          {workSeries.map(g => (
                            <Bar key={g.key} dataKey={g.key} name={g.label} stackId="work" fill={g.color} maxBarSize={18} isAnimationActive={false} />
                          ))}
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <p className="grid h-full place-content-center rounded-lg bg-slate-50 text-xs text-slate-600">0 ngoại lệ theo đơn vị</p>
                    )}
                  </div>
                </div>
                <ExtremesStrip summary={workExtremes} unitLabel="ngoại lệ" />
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-100 pt-2">
                  {workGroups.map(group => (
                    <Link
                      key={group.key}
                      className={chartLink}
                      aria-label={`Xem chi tiết ${group.label}`}
                      to={`${workPath}?tab=${group.key}&month=${month}`}
                    >
                      {group.short} <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {canViewGps && (
          <section aria-label="Cảnh báo GPS theo đơn vị" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">Các vi phạm &amp; cảnh báo GPS</h3>
                <p className="text-xs text-slate-600">Fleet đã ghi nhận · {dateLabel}</p>
              </div>
              <Link className={chartLink} to={tripsPath}>
                Mở Hành trình &amp; Cảnh báo <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {gps === 'error' ? (
              <p className="mt-3 text-sm text-rose-700" role="alert">
                Không tải được số cảnh báo GPS.{' '}
                <Link className="font-semibold underline" to={tripsPath}>
                  Mở Hành trình &amp; Cảnh báo
                </Link>
              </p>
            ) : gps ? (
              <>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  {gpsSeries.map(m => (
                    <span key={m.key} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: m.color }} />
                      {m.label}: <strong className="tabular-nums text-slate-900">{gpsTotalsByType[m.key].toLocaleString('vi-VN')}</strong>
                    </span>
                  ))}
                </div>
                {gpsTotalAll > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    <div className="min-w-0 flex-1 basis-[23rem]">
                      <DonutBreakdown
                        total={gpsUnitShare.total}
                        centerLabel="cảnh báo"
                        ariaLabel="Biểu đồ tròn tỷ trọng đơn vị vi phạm GPS"
                        items={gpsUnitShare.items}
                      />
                    </div>
                    {topGpsUnits.length > 0 && (
                      <div className="min-w-0 flex-1 basis-64" style={{ height: 40 + topGpsUnits.length * 26 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={topGpsUnits} layout="vertical" margin={{ left: 4, right: 10 }} accessibilityLayer>
                            <CartesianGrid horizontal={false} stroke="#e2e8f0" strokeDasharray="3 4" />
                            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} tickLine={false} />
                            <YAxis type="category" dataKey="name" width={72} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                            <Tooltip labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''} />
                            {gpsSeries.map(m => (
                              <Bar key={m.key} dataKey={m.key} name={m.label} stackId="gps" fill={m.color} maxBarSize={18} isAnimationActive={false} />
                            ))}
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                )}
                <ExtremesStrip summary={gpsExtremes} unitLabel="cảnh báo" zeroLabel="đơn vị 0 cảnh báo" />
                {topGpsUnits.length === 0 && (
                  <p className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-800">
                    {gpsTotalAll > 0 ? 'Chưa xác định được đơn vị cho các cảnh báo GPS trong kỳ.' : units.length ? `Cả ${units.length} đơn vị đều không có cảnh báo GPS trong kỳ.` : 'Chưa ghi nhận cảnh báo GPS trong kỳ.'}
                  </p>
                )}
              </>
            ) : (
              <p className="mt-3 text-sm text-slate-600" role="status">Đang tải cảnh báo GPS…</p>
            )}
          </section>
        )}
      </div>

      {canViewWork && fuelSummary && (
        <section aria-label="Biểu đồ nhiên liệu theo đơn vị" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">Nhiên liệu cần xem xét &amp; vượt ngưỡng</h3>
              <p className="text-xs text-slate-600">{monthLabel} · Đối chiếu định mức thực nhận</p>
            </div>
            <Link className={chartLink} to={`${workPath}?tab=fuel&month=${month}`}>
              Xem chi tiết nhiên liệu <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
            {[
              { label: 'Vượt ngưỡng', value: fuelSummary.overCount, color: '#be123c' },
              { label: 'Dưới ngưỡng', value: fuelSummary.underCount, color: '#b45309' },
              { label: 'Đạt định mức', value: fuelSummary.balancedCount, color: '#047857' },
              { label: 'Chưa đủ căn cứ', value: fuelSummary.unknownCount, color: '#64748b' },
            ].map(item => (
              <span key={item.label} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
                {item.label}: <strong className="tabular-nums text-slate-900">{item.value.toLocaleString('vi-VN')}</strong>
              </span>
            ))}
          </div>
          <div className="mt-3 grid gap-4 xl:grid-cols-[minmax(18rem,42%)_1fr] xl:items-center">
            <DonutBreakdown
              total={fuelUnitShare.total}
              centerLabel={hasFuelViolations ? 'vượt ngưỡng' : 'cần xem xét'}
              ariaLabel="Biểu đồ tròn tỷ trọng đơn vị vi phạm nhiên liệu"
              items={fuelUnitShare.items}
            />
            <div>
              <ExtremesStrip summary={fuelExtremes} unitLabel="xe cần xem xét" zeroLabel="đơn vị đạt chuẩn" />
              {topFuelUnits.length > 0 ? (
                <div className="mt-3 h-48 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={topFuelUnits} accessibilityLayer>
                      <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 4" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} tickLine={false} />
                      <YAxis width={34} allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <Tooltip labelFormatter={(_, payload) => unitMap.get(payload?.[0]?.payload?.id)?.name || payload?.[0]?.payload?.fullName || ''} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="total" name="Xe cần xem xét" fill="#b45309" maxBarSize={28} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      <Line dataKey="violations" name="Vượt ngưỡng" stroke="#be123c" strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-800">Không có đơn vị vượt/lệch ngưỡng nhiên liệu trong tháng.</p>
              )}
            </div>
          </div>
        </section>
      )}
    </section>
  );
}
