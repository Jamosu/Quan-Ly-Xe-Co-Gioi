import { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FleetReport, ReportCategory } from '../../api/fleetReportApi';
import { Button } from '../../components/common/Button';
import { REPORT_LABELS } from '../../utils/fleetReportExcel';
import { fleetOperatingLabels } from '../../utils/fleetSummary';

export type ComparisonUnit = { id: number; name: string; code: string };
export type UnitCounts = Map<number | null, Record<string, number>>;
export type ChartSeries = { key: string; label: string; color: string };
const number = (value: number) => value.toLocaleString('vi-VN');
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });

export function addUnitCount(counts: UnitCounts, id: number | null, key: string, total = 1) {
  const current = counts.get(id) ?? {};
  current[key] = (current[key] ?? 0) + total;
  counts.set(id, current);
}

export interface UnitExtremeRow {
  id: number;
  name: string;
  code: string;
  total: number;
}

export function summarizeUnitTotals(
  units: ComparisonUnit[],
  totalsByUnitId: Map<number | null, number>,
) {
  const rows: UnitExtremeRow[] = units.map(unit => ({
    id: unit.id,
    name: unit.name,
    code: unit.code || unit.name,
    total: totalsByUnitId.get(unit.id) ?? 0,
  }));
  const positive = rows
    .filter(row => row.total > 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi'));
  const zeroCount = rows.length - positive.length;
  const highest = positive[0] ?? null;
  const lowestPositive = positive.length > 0 ? positive[positive.length - 1] : null;
  const total = Array.from(totalsByUnitId.values()).reduce((sum, value) => sum + value, 0);
  return { positive, zeroCount, highest, lowestPositive, total };
}

const SHARE_PALETTE = ['#be123c', '#0369a1', '#047857', '#b45309', '#6d28d9', '#64748b'];

export function buildUnitShareItems(
  units: ComparisonUnit[],
  totalsByUnitId: Map<number | null, number>,
  limit = 5,
) {
  const { positive, total } = summarizeUnitTotals(units, totalsByUnitId);
  const top = positive.slice(0, limit);
  const other = Math.max(0, total - top.reduce((sum, item) => sum + item.total, 0));
  const items = top.map((item, index) => ({
    key: String(item.id),
    label: item.name,
    value: item.total,
    color: SHARE_PALETTE[index % (SHARE_PALETTE.length - 1)],
  }));
  if (other > 0) {
    items.push({
      key: 'other',
      label: top.length > 0 ? 'Các đơn vị còn lại / chưa xác định' : 'Chưa xác định đơn vị',
      value: other,
      color: SHARE_PALETTE[SHARE_PALETTE.length - 1],
    });
  }
  return { items, total };
}

export function ExtremesStrip({
  summary,
  unitLabel = 'lượt',
  zeroLabel = 'đơn vị không phát sinh',
}: {
  summary: ReturnType<typeof summarizeUnitTotals>;
  unitLabel?: string;
  zeroLabel?: string;
}) {
  const { highest, lowestPositive, zeroCount } = summary;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-rose-800">
        <span className="font-medium">Nhiều nhất:</span>
        <strong className="font-bold">
          {highest ? `${highest.name} (${number(highest.total)} ${unitLabel})` : 'Chưa có'}
        </strong>
      </span>
      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-800">
        <span className="font-medium">Ít nhất:</span>
        <strong className="font-bold">
          {zeroCount > 0
            ? `0 ${unitLabel} (${number(zeroCount)} ${zeroLabel})`
            : lowestPositive
              ? `${lowestPositive.name} (${number(lowestPositive.total)} ${unitLabel})`
              : 'Chưa có'}
        </strong>
      </span>
      {zeroCount > 0 && lowestPositive && highest && lowestPositive.id !== highest.id && (
        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700">
          <span>Thấp nhất &gt;0:</span>
          <strong className="font-semibold">
            {lowestPositive.name} ({number(lowestPositive.total)})
          </strong>
        </span>
      )}
    </div>
  );
}

export function DonutBreakdown({
  total,
  centerLabel,
  items,
  ariaLabel,
}: {
  total: number;
  centerLabel: string;
  items: ReadonlyArray<{ key: string; label: string; value: number; color: string; action?: ReactNode }>;
  ariaLabel: string;
}) {
  const active = items.filter(item => item.value > 0);
  const pieData = active.length > 0 ? active : [{ key: 'empty', label: 'Không có dữ liệu', value: 1, color: '#e2e8f0' }];
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-4" role="group" aria-label={ariaLabel}>
      <div className="relative mx-auto h-[136px] w-[136px] shrink-0" aria-hidden="true">
        <PieChart width={136} height={136}>
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="label"
            innerRadius={44}
            outerRadius={63}
            stroke="#ffffff"
            strokeWidth={2}
            isAnimationActive={false}
          >
            {pieData.map(item => (
              <Cell key={item.key} fill={item.color} />
            ))}
          </Pie>
        </PieChart>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <strong className="text-lg font-extrabold tabular-nums text-slate-900">{number(total)}</strong>
          <span className="text-[11px] text-slate-500">{centerLabel}</span>
        </div>
      </div>
      <dl className="min-w-0 flex-1 basis-44 space-y-1.5 text-xs">
        {items.map(item => (
          <div key={item.key} className="flex items-center justify-between gap-2">
            <dt className="flex min-w-0 items-center gap-1.5 text-slate-700">
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: item.color }} />
              <span className="truncate">{item.label}</span>
            </dt>
            <dd className="flex shrink-0 items-center gap-2 font-semibold tabular-nums text-slate-900">
              <span>
                {number(item.value)}
                {total > 0 && item.value > 0 && (
                  <span className="ml-1 font-normal text-slate-500">({percent.format(item.value / total)})</span>
                )}
              </span>
              {item.action}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const activities = [
  { category: 'repairs', key: 'repairs', label: 'Hư hỏng & sửa chữa', color: '#be123c' },
  { category: 'maintenance', key: 'maintenance', label: 'Bảo dưỡng', color: '#b45309' },
  { category: 'inspections', key: 'inspections', label: 'Đăng kiểm / Kiểm định', color: '#0369a1' },
  { category: 'transfers', key: 'transfers', label: 'Điều chuyển', color: '#6d28d9' },
] as const;

export const chartLink =
  'inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline focus-visible:outline-emerald-700';

export function FleetComparisonCharts({
  report,
  units,
  onDetails,
}: {
  report: FleetReport;
  units: ComparisonUnit[];
  onDetails: (category: ReportCategory) => void;
}) {
  const statuses = [
    { key: 'HOAT_DONG', label: fleetOperatingLabels.ACTIVE, color: '#047857' },
    { key: 'CHO_PHAN_CONG', label: fleetOperatingLabels.READY, color: '#65a30d' },
    { key: 'SUA_CHUA', label: fleetOperatingLabels.REPAIR, color: '#be123c' },
    { key: 'BAO_DUONG', label: fleetOperatingLabels.MAINTENANCE, color: '#b45309' },
    { key: 'DANG_XU_LY_XUONG', label: fleetOperatingLabels.WORKSHOP, color: '#0369a1' },
    { key: 'TAM_DUNG', label: fleetOperatingLabels.PAUSED, color: '#64748b' },
    { key: 'LIQUIDATED', label: 'Loại biên', color: '#6d28d9' },
  ];

  const statusTotals: Record<string, number> = {};
  const statusCounts: UnitCounts = new Map();
  const vehicleUnitTotals = new Map<number | null, number>();
  for (const row of report.vehicles) {
    const k = row.liquidated ? 'LIQUIDATED' : row.status;
    statusTotals[k] = (statusTotals[k] ?? 0) + 1;
    addUnitCount(statusCounts, row.managementUnitId ?? null, k);
    vehicleUnitTotals.set(row.managementUnitId ?? null, (vehicleUnitTotals.get(row.managementUnitId ?? null) ?? 0) + 1);
  }
  const vehicleExtremes = summarizeUnitTotals(units, vehicleUnitTotals);
  const topVehicleUnits = vehicleExtremes.positive.slice(0, 8).map(u => ({
    name: u.code,
    fullName: u.name,
    ...(statusCounts.get(u.id) ?? {}),
  }));

  const eventCounts: UnitCounts = new Map();
  const eventUnitTotals = new Map<number | null, number>();
  const unitIds = new Set(units.map(unit => unit.id));
  const bumpEvent = (unitId: number | null, key: string) => {
    addUnitCount(eventCounts, unitId, key);
    eventUnitTotals.set(unitId, (eventUnitTotals.get(unitId) ?? 0) + 1);
  };
  for (const row of report.repairs) bumpEvent(row.managementUnitId ?? null, 'repairs');
  for (const row of report.maintenance) bumpEvent(row.managementUnitId ?? null, 'maintenance');
  for (const row of report.inspections) if (row.inPeriod) bumpEvent(row.managementUnitId ?? null, 'inspections');
  for (const row of report.transfers) {
    const unit = row.toUnitId != null && unitIds.has(row.toUnitId) ? row.toUnitId : row.fromUnitId;
    bumpEvent(unit ?? null, 'transfers');
  }
  const ticketTotals = {
    repairs: report.repairs.length,
    maintenance: report.maintenance.length,
    inspections: report.inspections.filter(r => r.inPeriod).length,
    transfers: report.transfers.length,
  };
  const totalTickets = Object.values(ticketTotals).reduce((s, v) => s + v, 0);
  const ticketExtremes = summarizeUnitTotals(units, eventUnitTotals);
  const topTicketUnits = ticketExtremes.positive.slice(0, 6).map(u => ({
    name: u.code,
    fullName: u.name,
    ...(eventCounts.get(u.id) ?? {}),
  }));

  return (
    <div className="grid min-w-0 gap-3 xl:grid-cols-2">
      <section aria-label="Tình trạng đội xe theo đơn vị" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">Tổng xe &amp; tình trạng đội xe</h2>
            <p className="mt-0.5 text-xs text-slate-600">{number(units.length)} đơn vị · Tại thời điểm xem</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11 text-emerald-800"
            onClick={() => onDetails('vehicles')}
            icon={<ArrowRight size={14} aria-hidden="true" />}
          >
            Xem chi tiết đội xe
          </Button>
        </div>

        <div className="mt-3">
          <DonutBreakdown
            total={report.vehicles.length}
            centerLabel="tổng xe"
            ariaLabel="Biểu đồ tròn tình trạng đội xe"
            items={statuses.map(s => ({ key: s.key, label: s.label, value: statusTotals[s.key] ?? 0, color: s.color }))}
          />
        </div>

        <ExtremesStrip summary={vehicleExtremes} unitLabel="xe" zeroLabel="đơn vị chưa có xe" />

        {topVehicleUnits.length > 0 && (
          <div className="mt-3 h-52 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topVehicleUnits} accessibilityLayer>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 4" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} tickLine={false} />
                <YAxis width={34} allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
                  contentStyle={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                  wrapperStyle={{ maxWidth: '100%' }}
                />
                {statuses.map(s => (
                  <Bar key={s.key} dataKey={s.key} name={s.label} stackId="fleet" fill={s.color} maxBarSize={36} isAnimationActive={false} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <section aria-label="Phát sinh trong kỳ theo đơn vị" className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">Phiếu phát sinh trong kỳ</h2>
            <p className="mt-0.5 text-xs text-slate-600">Sửa chữa, bảo dưỡng, kiểm định &amp; điều chuyển</p>
          </div>
        </div>

        <div className="mt-3">
          <DonutBreakdown
            total={totalTickets}
            centerLabel="phiếu/lượt"
            ariaLabel="Biểu đồ tròn phiếu phát sinh trong kỳ"
            items={activities.map(item => ({
              key: item.key,
              label: item.label,
              value: ticketTotals[item.key],
              color: item.color,
              action: (
                <button
                  type="button"
                  className="text-xs font-semibold text-emerald-800 hover:underline focus-visible:outline-emerald-700"
                  aria-label={`Xem chi tiết ${REPORT_LABELS[item.category]}`}
                  onClick={() => onDetails(item.category)}
                >
                  Chi tiết
                </button>
              ),
            }))}
          />
        </div>

        <ExtremesStrip summary={ticketExtremes} unitLabel="phiếu" />

        {topTicketUnits.length > 0 ? (
          <div className="mt-3 h-52 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topTicketUnits} layout="vertical" margin={{ left: 8, right: 12 }} accessibilityLayer>
                <CartesianGrid horizontal={false} stroke="#e2e8f0" strokeDasharray="3 4" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} />
                <YAxis type="category" dataKey="name" width={78} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                <Tooltip
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
                  contentStyle={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                  wrapperStyle={{ maxWidth: '100%' }}
                />
                {activities.map(item => (
                  <Bar key={item.key} dataKey={item.key} name={item.label} stackId="tickets" fill={item.color} maxBarSize={20} isAnimationActive={false} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Chưa có phiếu phát sinh trong kỳ đang chọn.</p>
        )}
      </section>
    </div>
  );
}

const temporalSeries = [
  { key: 'repair', label: 'Phiếu sửa chữa', color: '#be123c' },
  { key: 'maintenance', label: 'Phiếu bảo dưỡng', color: '#b45309' },
  { key: 'inspection', label: 'Xe kiểm định', color: '#0369a1' },
  { key: 'transfer', label: 'Lượt điều chuyển', color: '#6d28d9' },
] as const;

export function FleetTimeCharts({
  trend,
  bucket,
}: {
  trend: FleetReport['trend'];
  bucket: NonNullable<FleetReport['bucket']>;
}) {
  const timeLabel = (label: string) =>
    bucket === 'year' ? label : bucket === 'month' ? `${label.slice(5, 7)}/${label.slice(0, 4)}` : `${label.slice(8, 10)}/${label.slice(5, 7)}`;
  let repairs = 0,
    maintenance = 0;
  const cumulative = trend.map(row => ({
    label: row.label,
    repair: (repairs += row.repair),
    maintenance: (maintenance += row.maintenance),
  }));
  const x = <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={26} tickFormatter={timeLabel} tick={{ fontSize: 11 }} tickLine={false} />;
  const y = <YAxis width={36} allowDecimals={false} domain={[0, 'auto']} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />;
  const grid = <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 4" />;
  const tooltip = <Tooltip labelFormatter={timeLabel} contentStyle={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }} wrapperStyle={{ maxWidth: '100%' }} />;
  const legend = <Legend wrapperStyle={{ fontSize: 11 }} />;
  const chartClass = 'min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4';
  return (
    <div className="grid min-w-0 gap-3 xl:grid-cols-2">
      <section aria-label="Biến động phát sinh theo thời gian" className={chartClass}>
        <h2 className="text-base font-bold text-slate-900">Biến động phiếu theo thời gian (Cột &amp; Đường)</h2>
        <div className="mt-3 h-56 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={trend} accessibilityLayer>
              {grid}
              {x}
              {y}
              {tooltip}
              {legend}
              {temporalSeries.slice(0, 3).map(item => (
                <Bar key={item.key} name={item.label} dataKey={item.key} fill={item.color} maxBarSize={24} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              ))}
              <Line name={temporalSeries[3].label} dataKey={temporalSeries[3].key} stroke={temporalSeries[3].color} strokeWidth={2.5} dot={trend.length === 1} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section aria-label="Phiếu sửa chữa và bảo dưỡng lũy kế" className={chartClass}>
        <h2 className="text-base font-bold text-slate-900">Phiếu sửa chữa và bảo dưỡng lũy kế</h2>
        <div className="mt-3 h-56 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={cumulative} accessibilityLayer>
              {grid}
              {x}
              {y}
              {tooltip}
              {legend}
              {temporalSeries.slice(0, 2).map(item => (
                <Area
                  key={item.key}
                  name={item.label}
                  dataKey={item.key}
                  stackId="tickets"
                  stroke={item.color}
                  fill={item.color}
                  fillOpacity={0.32}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
