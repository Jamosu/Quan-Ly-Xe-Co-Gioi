import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Boxes,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Search,
  ShieldAlert,
  ShieldCheck,
  PauseCircle,
  Settings2,
  AlertTriangle,
  Wrench,
  X,
} from 'lucide-react';
import { FleetAssetRow } from '../../utils/fleetAssets';
import {
  fleetOperatingLabels,
  matchesFleetMetric,
  summarizeFleet,
  FleetFilterId,
} from '../../utils/fleetSummary';
import { FLEET_GROUP_META, MOTORIZED_FLEET_GROUPS } from '../../config/fleetCatalogs';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { GpsOverviewMetric } from './GpsOverviewMetric';
import { DashboardFleetBreakdown } from './DashboardFleetBreakdown';
import { DashboardFleetTrend } from './DashboardFleetTrend';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { FleetSummaryCards, InspectionSummaryCards } from '../../components/fleet/FleetSummaryCards';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { inspectionDaysRemaining, inspectionStatus } from '../workshop/inspectionStatus';

const number = (value: number) => value.toLocaleString('vi-VN');
const managementId = (row: FleetAssetRow) => row.vehicle?.managementUnitId || row.implement?.managementUnitId || undefined;
const unitKey = (row: FleetAssetRow) => managementId(row) ? `ID:${managementId(row)}` : `${row.complex}:${row.assignedUnit}`;

const isWaitingMotorizedVehicle = (row: FleetAssetRow) =>
  row.assetType === 'VEHICLE' && row.operatingState === 'READY' && MOTORIZED_FLEET_GROUPS.includes(row.group);

export function FleetDashboardSummary({
  rows,
  loading,
  error,
  columns,
}: {
  rows: FleetAssetRow[];
  loading: boolean;
  error: string;
  columns: Column<FleetAssetRow>[];
}) {
  const complex = useAppStore(s => s.selectedKLH);
  const region = useAppStore(s => s.selectedRegion);
  const userId = useAppStore(s => s.currentUser?.id);
  const headerUnit = useAppStore(s => s.selectedManagementUnit);
  const isEnterpriseAccount = usePermissions(s => s.access?.groupCode) === 'A04';

  const [unit, setUnit] = useState('');
  const [detail, setDetail] = useState<FleetFilterId | 'assigned' | null>(null);
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [searchUnit, setSearchUnit] = useState('');
  const [showAllUnits, setShowAllUnits] = useState(false);

  const detailRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (detail && (!['repair', 'maintenance', 'workshop', 'paused'].includes(detail) || groupFilter !== 'ALL')) {
      detailRef.current?.scrollIntoView?.({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }
  }, [detail, unit, groupFilter]);

  useEffect(() => {
    setUnit('');
    setDetail(null);
    setGroupFilter('ALL');
    setSearchUnit('');
    setShowAllUnits(false);
  }, [complex, region, userId, headerUnit]);

  const active = useMemo(() => rows.filter(row => !row.liquidated), [rows]);
  const scoped = unit ? active.filter(row => unitKey(row) === unit) : active;
  const summary = summarizeFleet(scoped);
  const waitingVehicles = scoped.filter(isWaitingMotorizedVehicle);
  const valid = !loading && !error;

  const units = useMemo(() => {
    return [
      ...new Map(
        active
          .filter(row => !row.unassigned && row.assignedUnit)
          .map(row => [unitKey(row), { key: unitKey(row), name: row.assignedUnit, complex: row.complex }]),
      ).values(),
    ].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [active]);

  const unitName = units.find(row => row.key === unit)?.name || '';

  const groupContext = detail === 'repair' || detail === 'maintenance' || detail === 'workshop' || detail === 'paused' ? detail : null;
  const groupContextLabel = groupContext ? ({ repair: 'Hư hỏng', maintenance: 'Bảo dưỡng', workshop: 'Đang sửa chữa / Bảo dưỡng', paused: 'Tạm dừng' } as Record<string, string>)[groupContext] : '';
  const groupRows = groupContext ? scoped.filter(row => matchesFleetMetric(row, groupContext)) : scoped;

  const groups = useMemo(() => {
    return FLEET_GROUP_META.map((group, i) => ({
      ...group,
      total: groupRows.filter(row => row.group === group.code).length,
      shade: ['#047857', '#0284c7', '#d97706', '#7c3aed', '#64748b'][i] || '#047857',
    }));
  }, [groupRows]);

  const unknown = groupRows.length - groups.reduce((total, group) => total + group.total, 0);

  const allocation = useMemo(() => {
    return units
      .map(row => {
        const unitAssets = active.filter(asset => unitKey(asset) === row.key);
        const vehicles = unitAssets.filter(r => r.assetType === 'VEHICLE').length;
        const implementsCount = unitAssets.length - vehicles;
        const ready = unitAssets.filter(r => r.state === 'ready').length;
        const repair = unitAssets.filter(r => r.state === 'repair').length;
        const maintenance = unitAssets.filter(r => r.state === 'maintenance').length;
        return {
          ...row,
          total: unitAssets.length,
          groups: FLEET_GROUP_META.map((group, index) => ({ ...group, total: unitAssets.filter(asset => asset.group === group.code).length, color: ['#047857', '#0284c7', '#d97706', '#7c3aed', '#64748b'][index] })),
          unknown: unitAssets.filter(asset => !FLEET_GROUP_META.some(group => group.code === asset.group)).length,
          vehicles,
          implements: implementsCount,
          ready,
          needsCare: repair + maintenance,
        };
      })
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi'));
  }, [active, units]);

  

  const filteredAllocation = useMemo(() => {
    if (!searchUnit.trim()) return allocation;
    const q = searchUnit.trim().toLowerCase();
    return allocation.filter(item => item.name.toLowerCase().includes(q));
  }, [allocation, searchUnit]);

  const visibleAllocation = useMemo(() => {
    if (unit) return allocation.filter(row => row.key === unit);
    if (searchUnit.trim() || showAllUnits || allocation.length <= 8) return filteredAllocation;
    return filteredAllocation.slice(0, 8);
  }, [unit, searchUnit, showAllUnits, allocation, filteredAllocation]);

  const visible = useMemo(() => {
    if (!detail) return [];
    return scoped.filter(row => {
      const matchGroup = groupFilter === 'ALL' || row.group === groupFilter;
      if (!matchGroup) return false;
      if (detail === 'assigned') return !row.unassigned;
      if (detail === 'idle') return isWaitingMotorizedVehicle(row);
      return matchesFleetMetric(row, detail);
    });
  }, [detail, scoped, groupFilter]);

  const detailColumns: Column<FleetAssetRow>[] = useMemo(() => [
    ...columns.slice(0, -1),
    {
      key: 'inspectionExpiryDate',
      title: 'Hạn kiểm định',
      render: row => {
        if (!row.inspectionExpiryDate) return <span className="text-xs text-slate-400">Chưa có thời hạn</span>;
        const status = inspectionStatus(row.inspectionExpiryDate);
        const days = inspectionDaysRemaining(row.inspectionExpiryDate);
        const formatted = new Date(row.inspectionExpiryDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Bangkok' });
        return (
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-xs font-semibold text-slate-800">{formatted}</span>
            {status === 'overdue' && (
              <span className="text-[11px] font-bold text-rose-600">
                Quá hạn {days !== null ? `${Math.abs(days)} ngày` : ''}
              </span>
            )}
            {status === 'expiring' && (
              <span className="text-[11px] font-semibold text-amber-600">
                Còn {days} ngày
              </span>
            )}
            {status === 'valid' && (
              <span className="text-[11px] text-emerald-600">
                Còn hạn
              </span>
            )}
          </div>
        );
      },
    },
    ...columns.slice(-1),
  ], [columns]);


  const filterLabel = useMemo(() => {
    if (groupFilter !== 'ALL') {
      const gName = groups.find(g => g.code === groupFilter)?.name || groupFilter;
      return `${groupContextLabel ? `${groupContextLabel} · ` : ''}Nhóm: ${gName}`;
    }
    if (!detail) return '';
    const labelMap: Record<string, string> = {
      ALL: 'Tất cả phương tiện',
      assigned: 'Đã phân bổ về đơn vị',
      unassigned: 'Chưa phân bổ',
      ready: 'Có thể vận hành',
      active: 'Đang làm việc',
      idle: 'Đang chờ vận hành',
      repair: 'Hư hỏng / cần sửa chữa',
      maintenance: 'Bảo dưỡng định kỳ',
      workshop: 'Đang xử lý tại xưởng',
      paused: 'Tạm dừng / niêm cất',
      overdue: 'Tới hạn / quá hạn kiểm định',
      expiring: 'Sắp hết hạn kiểm định (30 ngày)',
      valid: 'Còn hạn kiểm định',
      inspectionUnknown: 'Chưa có thời hạn kiểm định',
      inspection: 'Xe có thời hạn kiểm định',
      gps: 'Đã gắn GPS',
    };
    return labelMap[detail] || detail;
  }, [detail, groupFilter, groups, groupContextLabel]);

  const selectDetail = (filter: Exclude<typeof detail, null>) => {
    setDetail(filter);
    setGroupFilter('ALL');
  };

  const metricNote = loading ? 'Đang tải hồ sơ…' : 'Chưa tải được dữ liệu';
  const allocationSegments = [
    { id: 'assigned' as const, label: 'Đã phân bổ', value: summary.total - summary.unassigned, color: '#147d62', onSelect: () => selectDetail('assigned') },
    { id: 'unassigned' as const, label: 'Chưa phân bổ', value: summary.unassigned, color: '#d9992d', onSelect: () => selectDetail('unassigned') },
  ];
  const allocationRate = (value: number) => (value / summary.total).toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
  const statusSegments = [
    { id: 'ACTIVE', color: '#15805c' },
    { id: 'READY', color: '#439fc7' },
    { id: 'REPAIR', shortLabel: 'Hư hỏng', color: '#dc525f' },
    { id: 'MAINTENANCE', shortLabel: 'Bảo dưỡng', color: '#d9992d' },
    { id: 'WORKSHOP', shortLabel: 'Đang ở xưởng', color: '#8961c6' },
    { id: 'PAUSED', color: '#637f95' },
    { id: 'UNKNOWN', color: '#a5b5be' },
  ] as const;
  const statusCounts = new Map<NonNullable<FleetAssetRow['operatingState']>, number>();
  for (const row of scoped) {
    const state = row.operatingState ?? 'UNKNOWN';
    statusCounts.set(state, (statusCounts.get(state) ?? 0) + 1);
  }
  const groupSegments = groups.map(group => ({
    id: group.code,
    label: group.code === 'THIET_BI_PHU_TRO' ? 'Thiết bị gắn/kéo' : group.name,
    value: group.total,
    color: group.shade,
    selected: groupFilter === group.code,
    ariaLabel: `${group.name}: ${valid ? number(group.total) : 'chưa tải được'}`,
    onSelect: () => {
      setGroupFilter(groupFilter === group.code ? 'ALL' : group.code);
      if (!groupContext) setDetail('ALL');
    },
  }));

  return (
    <div className="fleet-home">
      <header className="fleet-home-header">
        <h1>Đội xe &amp; thiết bị</h1>
        {unitName && (
          <button type="button" className="fleet-home-unit-chip" onClick={() => { setUnit(''); setDetail('ALL'); setGroupFilter('ALL'); }} aria-label={`Xóa lọc đơn vị ${unitName}`}>
            <Building2 size={15} aria-hidden="true" />
            {unitName}
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </header>

      {error && <p role="alert" className="fleet-home-error">{error}</p>}

      <section className="fleet-home-overview-metrics" aria-label="Tổng quan đội xe" aria-busy={loading}>
        {[
          { label: 'Tổng xe & MMTB', total: summary.total, note: `${number(summary.vehicles)} xe · ${number(summary.implements)} MMTB`, filter: 'ALL' as const, icon: Boxes, tone: 'green' },
          { label: 'Phân bổ', filter: 'assigned' as const, icon: Building2, tone: 'blue' },
          { label: 'Đang làm việc', total: statusCounts.get('ACTIVE') ?? 0, filter: 'active' as const, icon: CheckCircle2, tone: 'green' },
          { label: 'Đang chờ vận hành', total: waitingVehicles.length, note: 'Chỉ xe cơ giới', filter: 'idle' as const, icon: Clock, tone: 'violet' },
        ].map(row => {
          const Icon = row.icon;
          const icon = <span className={`fleet-home-metric-icon is-${row.tone}`}><Icon size={19} aria-hidden="true" /></span>;
          if (row.filter === 'assigned') {
            return (
              <div key={row.filter} className={`fleet-home-metric fleet-home-allocation-metric is-tone-${row.tone}`} role="group" aria-label="Phân bổ xe và MMTB">
                {icon}
                <div className="fleet-home-metric-body">
                  <span>Phân bổ</span>
                  <div className="fleet-home-allocation-metric-values">
                    {allocationSegments.map(item => (
                      <button key={item.id} type="button" disabled={!valid} aria-label={`${item.label}: ${valid ? number(item.value) : 'chưa tải được'}`} aria-pressed={detail === item.id && groupFilter === 'ALL'} onClick={item.onSelect}>
                        <span className="flex flex-wrap items-baseline gap-x-1">
                          <b>{valid ? number(item.value) : '—'}</b>
                          {valid && summary.total > 0 && <small>{allocationRate(item.value)}</small>}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                          {item.label}
                        </span>
                      </button>
                    ))}
                  </div>
                  {valid && summary.total > 0 && (
                    <div className="my-0.5 flex h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                      {allocationSegments.map(item => (
                        <span key={item.id} style={{ width: `${item.value / summary.total * 100}%`, backgroundColor: item.color }} />
                      ))}
                    </div>
                  )}
                  <small>{valid ? unitName || `${units.length} xí nghiệp / đơn vị` : metricNote}</small>
                </div>
              </div>
            );
          }
          return (
            <button
              key={row.filter}
              type="button"
              className={`fleet-home-metric is-tone-${row.tone}`}
              disabled={!valid}
              aria-label={`${row.label}: ${valid ? number(row.total) : 'chưa tải được'}`}
              aria-pressed={detail === row.filter && groupFilter === 'ALL'}
              onClick={() => selectDetail(row.filter)}
            >
              {icon}
              <span className="fleet-home-metric-body">
                <span>{row.label}</span>
                <b>{valid ? number(row.total) : '—'}</b>
                {(!valid || row.note) && <small>{valid ? row.note : metricNote}</small>}
              </span>
            </button>
          );
        })}
        <GpsOverviewMetric vehicleIds={scoped.filter(row => row.assetType === 'VEHICLE').map(row => row.assetId)} />
      </section>

      <div className="fleet-home-chart-grid">
        <DashboardFleetBreakdown title="Tình trạng đội xe" totalLabel="Xe & MMTB" segments={statusSegments.map(segment => ({ ...segment, label: 'shortLabel' in segment ? segment.shortLabel : fleetOperatingLabels[segment.id], value: statusCounts.get(segment.id) ?? 0 }))} loading={loading} error={error} />
        <DashboardFleetBreakdown title="Cơ cấu đội xe" totalLabel="Hồ sơ" segments={unknown ? [...groupSegments, { id: 'uncategorized', label: 'Chưa phân nhóm', value: unknown, color: '#a5b5be' }] : groupSegments} loading={loading} error={error}>
          {groupContext && (
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
              <span>{`5 nhóm · ${groupContextLabel} · ${number(groupRows.length)} hồ sơ`}</span>
              <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold text-primary hover:bg-emerald-50" onClick={() => selectDetail('ALL')}>Tất cả tình trạng<X size={13} aria-hidden="true" /></button>
            </div>
          )}
        </DashboardFleetBreakdown>
      </div>

      {!isEnterpriseAccount && (canUseScreen('dashboard') || canUsePath('/bao-cao/so-sanh-klh')) && <DashboardFleetTrend />}

      <section className="fleet-home-priorities" aria-label="Xe cần xử lý">
        <h2><ShieldAlert size={17} aria-hidden="true" /> Xe cần xử lý</h2>
        <div className="fleet-home-priority-grid">
          {[
            { label: 'Hư hỏng', value: summary.repair, filter: 'repair' as const, tone: 'rose', icon: AlertTriangle },
            { label: 'Bảo dưỡng', value: summary.maintenance, filter: 'maintenance' as const, tone: 'amber', icon: Wrench },
            { label: 'Đang sửa chữa / Bảo dưỡng', value: summary.workshop, filter: 'workshop' as const, tone: 'violet', icon: Settings2 },
            { label: 'Tạm dừng', value: summary.paused, filter: 'paused' as const, tone: 'slate', icon: PauseCircle },
          ].map(row => {
            const Icon = row.icon;
            return (
              <button
                type="button"
                key={row.filter}
                disabled={!valid}
                aria-label={`${row.label} ${valid ? number(row.value) : 'chưa tải được'}`}
                aria-pressed={detail === row.filter}
                onClick={() => selectDetail(row.filter)}
                className={`fleet-home-metric is-tone-${row.tone}`}
              >
                <span className={`fleet-home-metric-icon is-${row.tone}`}><Icon size={18} aria-hidden="true" /></span>
                <span className="fleet-home-metric-body"><span>{row.label}</span><b>{valid ? number(row.value) : '—'}</b></span>
                <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
              </button>
            );
          })}
        </div>
      </section>

        <section className="fleet-home-panel">
          <div className="fleet-home-panel-title">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-slate-500" />
              <h2>Hạn đăng kiểm / Kiểm định</h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">{valid ? `${number(summary.inspection)} xe có hạn` : '—'}</span>
              {canUsePath('/xuong-btsc/dang-kiem') && (
                <Link
                  to="/xuong-btsc/dang-kiem?section=expiry"
                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline"
                >
                  Sổ kiểm định
                  <ArrowUpRight size={12} />
                </Link>
              )}
            </div>
          </div>

          {valid ? (
            <div className="p-2.5 space-y-2">
              <div className="fleet-home-inspection-grid">
                {[
                  {
                    key: 'overdue' as const,
                    title: 'Tới hạn / Quá hạn',
                    count: summary.overdue,
                    color: 'text-rose-700',
                    bg: 'border-rose-400 bg-white',
                    activeBg: 'bg-rose-50/40 ring-2 ring-emerald-600 shadow-sm',
                    ariaLabel: `Kiểm định quá hạn: ${number(summary.overdue)} xe`,
                  },
                  {
                    key: 'expiring' as const,
                    title: 'Sắp hết hạn (30 ngày)',
                    count: summary.expiring,
                    color: 'text-amber-700',
                    bg: 'border-amber-400 bg-white',
                    activeBg: 'bg-amber-50/40 ring-2 ring-emerald-600 shadow-sm',
                    ariaLabel: `Kiểm định sắp hết hạn: ${number(summary.expiring)} xe`,
                  },
                  {
                    key: 'valid' as const,
                    title: 'Còn hạn kiểm định',
                    count: summary.valid,
                    color: 'text-emerald-800',
                    bg: 'border-emerald-500 bg-white',
                    activeBg: 'bg-emerald-50/40 ring-2 ring-emerald-600 shadow-sm',
                    ariaLabel: `Kiểm định còn hạn: ${number(summary.valid)} xe`,
                  },
                  {
                    key: 'inspectionUnknown' as const,
                    title: 'Chưa có thời hạn',
                    count: summary.inspectionUnknown,
                    color: 'text-slate-700',
                    bg: 'border-slate-300 bg-white',
                    activeBg: 'bg-slate-50 ring-2 ring-emerald-600 shadow-sm',
                    ariaLabel: `Kiểm định chưa có thời hạn: ${number(summary.inspectionUnknown)} xe`,
                  },
                ].map(item => {
                  const isSelected = detail === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-label={item.ariaLabel}
                      onClick={() => {
                        setDetail(item.key);
                        setGroupFilter('ALL');
                      }}
                      className={`fleet-home-inspection-card text-left px-2.5 py-1.5 rounded-xl border border-b-[3px] transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${item.bg} ${isSelected ? item.activeBg : ''}`}
                    >
                      <div className="flex items-start justify-between gap-1 w-full">
                        <span className="text-[11px] font-semibold text-slate-700">{item.title}</span>
                        <ChevronRight size={13} className="text-slate-400 shrink-0 mt-0.5" />
                      </div>
                      <b className={`text-base font-extrabold tabular-nums tracking-tight ${item.color}`}>
                        {number(item.count)}
                      </b>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100">
                <span>Chỉ tính xe cơ giới</span>
                <span className="font-medium text-slate-700">Tổng xe cơ giới: {number(summary.vehicles)}</span>
              </div>
            </div>
          ) : (
            <p className="fleet-home-empty">{loading ? 'Đang tải kiểm định…' : 'Chưa tải được dữ liệu'}</p>
          )}
        </section>


      {/* Phân bổ theo đơn vị dùng toàn chiều ngang. */}
      {!isEnterpriseAccount && <div className="fleet-home-allocation-section">
        {/* Panel Trái: Phân bổ theo đơn vị / Xí nghiệp (ĐẦY ĐỦ TẤT CẢ XÍ NGHIỆP) */}
        <section className="fleet-home-panel">
          <div className="fleet-home-panel-title">
            <div className="flex items-center gap-2">
              <Building2 size={16} className="text-slate-500" />
              <h2>Phân bổ theo đơn vị</h2>
            </div>
            <span>{allocation.length} đơn vị</span>
          </div>

          {valid ? (
            <div className="p-4 space-y-3">
              {/* Controls: Search & Reset */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Tìm xí nghiệp / nông trường..."
                    value={searchUnit}
                    onChange={e => setSearchUnit(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:bg-white focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  {searchUnit && (
                    <button
                      type="button"
                      onClick={() => setSearchUnit('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {unit && (
                  <button
                    type="button"
                    onClick={() => {
                      setUnit('');
                      setDetail('ALL');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline"
                  >
                    Bỏ chọn xí nghiệp
                    <X size={13} />
                  </button>
                )}
              </div>

              {unit && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2 text-xs text-emerald-800 flex items-center justify-between">
                  <span><b>{unitName}</b></span>
                  <span className="font-bold">{active.filter(asset => unitKey(asset) === unit).length} xe</span>
                </div>
              )}

              {/* Units List */}
              <div className="fleet-home-allocation">
                {visibleAllocation.map(row => {
                  const isCurrent = unit === row.key;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => {
                        setUnit(row.key);
                        setDetail('ALL');
                        setGroupFilter('ALL');
                      }}
                      className={`group transition-all rounded-lg p-2 ${isCurrent ? 'bg-primary-50/70 ring-1 ring-primary' : 'hover:bg-slate-50'}`}
                    >
                      <span
                        className="fleet-home-allocation-name font-semibold text-slate-700 group-hover:text-primary flex-1 min-w-0"
                        title={`${row.name}: ${number(row.total)} xe`}
                      >
                        {row.name}
                      </span>
                      <div className="fleet-home-allocation-bar shrink-0" aria-label={`Cơ cấu 5 nhóm của ${row.name}`}>
                        {row.groups.filter(group => group.total > 0).map(group => <span key={group.code} title={`${group.name}: ${number(group.total)}`} style={{ width: `${group.total / row.total * 100}%`, background: group.color }} />)}
                      </div>
                      <span className="fleet-home-allocation-counts">
                        {row.groups.map(group => <span key={group.code} title={group.name}><i style={{ background: group.color }} />{group.name}: <strong>{number(group.total)}</strong></span>)}
                        {row.unknown > 0 && <span>Chưa phân nhóm: {number(row.unknown)}</span>}
                      </span>
                      <b className="tabular-nums font-bold text-slate-800 shrink-0">{number(row.total)}</b>
                      <ChevronRight size={14} className="text-slate-300 group-hover:text-primary shrink-0" />
                    </button>
                  );
                })}

                {!visibleAllocation.length && (
                  <p className="fleet-home-empty py-4 text-center">
                    {searchUnit ? 'Không tìm thấy xí nghiệp phù hợp' : 'Chưa có đơn vị được phân bổ.'}
                  </p>
                )}
              </div>

              {/* Toggle to view all enterprises */}
              {!searchUnit && !unit && allocation.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllUnits(prev => !prev)}
                  className="w-full mt-2 py-2 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-primary hover:bg-slate-50 transition-colors"
                >
                  {showAllUnits
                    ? 'Thu gọn'
                    : `Xem thêm ${allocation.length - 8} đơn vị`}
                </button>
              )}
            </div>
          ) : (
            <p className="fleet-home-empty">{loading ? 'Đang tải phân bổ…' : 'Chưa tải được dữ liệu'}</p>
          )}
        </section>

      </div>}

      {/* 5. Detail Table (Mở khi bấm vào số liệu) */}
      {detail && (
        <section
          ref={detailRef}
          className="fleet-home-panel fleet-home-detail"
          aria-label="Danh sách xe Dashboard"
        >
          <div className="fleet-home-panel-title">
            <div className="flex flex-wrap items-center gap-2">
              <h2>
                Danh sách xe & MMTB{unit ? ` · ${unitName}` : ''}
              </h2>
              <Badge variant="blue">{filterLabel}</Badge>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                {number(visible.length)} phương tiện
              </span>
            </div>

            <div className="flex items-center gap-2">
              {canUsePath('/doi-xe') && (
                <Link
                  to="/doi-xe"
                  className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  Mở trang Quản lý xe
                  <ArrowUpRight size={13} />
                </Link>
              )}
              <Button
                variant="ghost"
                className="min-h-11 min-w-11"
                aria-label="Đóng danh sách xe"
                onClick={() => {
                  setDetail(null);
                  setGroupFilter('ALL');
                }}
              >
                <X size={17} />
              </Button>
            </div>
          </div>

          <div className="p-4 space-y-4">
            {/* Quick Switch Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100 text-xs">
              <span className="text-slate-400 font-medium mr-1">Chuyển nhanh:</span>
              {[
                { key: 'ALL' as const, label: 'Tất cả' },
                { key: 'active' as const, label: 'Đang làm việc' },
                { key: 'idle' as const, label: 'Đang chờ vận hành' },
                { key: 'repair' as const, label: 'Hư hỏng' },
                { key: 'maintenance' as const, label: 'Bảo dưỡng' },
                { key: 'overdue' as const, label: 'Quá hạn KĐ' },
                { key: 'expiring' as const, label: 'Sắp hết hạn KĐ' },
                { key: 'unassigned' as const, label: 'Chưa phân bổ' },
              ].map(f => (
                <button
                  type="button"
                  key={f.key}
                  onClick={() => {
                    setDetail(f.key);
                    setGroupFilter('ALL');
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${detail === f.key ? 'bg-primary text-white font-semibold' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  {f.label}
                </button>
              ))}

              {unit && (
                <button
                  type="button"
                  onClick={() => setUnit('')}
                  className="rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors ml-auto flex items-center gap-1"
                >
                  <span>Xóa lọc {unitName}</span>
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Existing summary cards toggle inside detail for seamless exploration */}
            <div className="space-y-3">
              <FleetSummaryCards
                splitOperating
                scope={unitName || 'Xe & MMTB trong phạm vi đang xem'}
                summary={{ ...summary, idle: waitingVehicles.length }}
                loading={loading}
                error={error}
                selected={detail}
                onSelect={setDetail}
              />
              <InspectionSummaryCards
                summary={summary}
                loading={loading}
                error={error}
                selected={detail}
                onSelect={value => setDetail(value === 'unknown' ? 'inspectionUnknown' : value as FleetFilterId)}
              />
            </div>

            {/* Vehicle List DataTable */}
            <DataTable
              columns={detailColumns}
              data={visible}
              useGlobalFilters={false}
              isLoading={loading}
              showExport={false}
              searchKeys={['code', 'name', 'plate', 'assignedUnit', 'location']}
              searchPlaceholder="Tìm mã xe, biển số, tên xe, xí nghiệp..."
              primaryColumns={[
                'code',
                'assignedUnit',
                ['inspection', 'overdue', 'expiring', 'valid', 'inspectionUnknown'].includes(detail)
                  ? 'inspectionExpiryDate'
                  : 'status',
                'actions',
              ]}
            />
          </div>
        </section>
      )}

      {/* 7. Footer */}
      {valid && (
        <footer className="fleet-home-footer">
          <span>
            {number(rows.filter(row => row.liquidated).length)} hồ sơ loại biên ngoài tổng đang quản lý.
          </span>
        </footer>
      )}
    </div>
  );
}
