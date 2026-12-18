import { useEffect, useMemo, useRef, useState } from 'react';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Boxes,
  Truck,
  Settings2,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Search,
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
import { DashboardDonut } from './DashboardDonut';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { inspectionDaysRemaining, inspectionStatus } from '../workshop/inspectionStatus';

const labelMap: Record<string, string> = {
  ALL: 'Tất cả xe & MMTB',
  VEHICLE: 'Xe',
  IMPLEMENT: 'Máy móc thiết bị',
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

const groupColors = ['#047857', '#0284c7', '#d97706', '#7c3aed', '#64748b'];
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
  const [detail, setDetail] = useState<FleetFilterId | FleetAssetRow['assetType'] | null>(null);
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [searchUnit, setSearchUnit] = useState('');
  const unitLimit = usePhoneLayout() ? 4 : 8;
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
  const vehicles = scoped.filter(row => row.assetType === 'VEHICLE');
  const waitingVehicles = vehicles.filter(isWaitingMotorizedVehicle);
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
      shade: groupColors[i] || '#047857',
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
          groups: FLEET_GROUP_META.map((group, index) => ({ ...group, total: unitAssets.filter(asset => asset.group === group.code).length, color: groupColors[index] })),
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
    if (searchUnit.trim() || showAllUnits || allocation.length <= unitLimit) return filteredAllocation;
    return filteredAllocation.slice(0, unitLimit);
  }, [unit, searchUnit, showAllUnits, allocation, filteredAllocation, unitLimit]);

  const visible = useMemo(() => {
    if (!detail) return [];
    return scoped.filter(row => {
      const matchGroup = groupFilter === 'ALL' || row.group === groupFilter;
      if (!matchGroup) return false;
      if (detail === 'VEHICLE' || detail === 'IMPLEMENT') return row.assetType === detail;
      if (detail === 'active') return row.assetType === 'VEHICLE' && row.operatingState === 'ACTIVE';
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
  for (const row of vehicles) {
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

  const priorities = [
    { id: 'repair', label: 'Hư hỏng', color: '#dc525f' },
    { id: 'maintenance', label: 'Bảo dưỡng', color: '#d9992d' },
    { id: 'workshop', label: 'Đang ở xưởng', color: '#8961c6' },
    { id: 'paused', label: 'Tạm dừng', color: '#637f95' },
  ] as const;
  const inspections = [
    { id: 'overdue', label: 'Tới hạn / Quá hạn', name: 'quá hạn', color: '#dc525f' },
    { id: 'expiring', label: 'Sắp hết hạn (30 ngày)', name: 'sắp hết hạn', color: '#d9992d' },
    { id: 'valid', label: 'Còn hạn', name: 'còn hạn', color: '#15805c' },
    { id: 'inspectionUnknown', label: 'Chưa có thời hạn', name: 'chưa có thời hạn', color: '#91a6b8' },
  ] as const;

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

      <section className="grid min-w-0 gap-3" aria-label="Tổng quan đội xe" aria-busy={loading}>
        <div className="fleet-kpi-strip">
          {[
            { label: 'Tổng xe & MMTB', total: summary.total, filter: 'ALL' as const, icon: Boxes, tone: 'green' },
            { label: 'Xe', total: summary.vehicles, filter: 'VEHICLE' as const, icon: Truck, tone: 'blue' },
            { label: 'MMTB', total: summary.implements, filter: 'IMPLEMENT' as const, icon: Settings2, tone: 'violet' },
            { label: 'Đang làm việc', note: 'Chỉ xe', total: statusCounts.get('ACTIVE') ?? 0, filter: 'active' as const, icon: CheckCircle2, tone: 'green' },
            { label: 'Đang chờ vận hành', total: waitingVehicles.length, note: 'Chỉ xe cơ giới', filter: 'idle' as const, icon: Clock, tone: 'violet' },
          ].map(row => {
            const Icon = row.icon;
            const icon = <span className={`fleet-home-metric-icon is-${row.tone}`}><Icon size={19} aria-hidden="true" /></span>;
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
          <GpsOverviewMetric vehicleIds={vehicles.map(row => row.assetId)} />
        </div>
        <div className="fleet-home-chart-grid fleet-rings">
          <DashboardDonut title="Tình trạng vận hành của xe" totalLabel="Xe" segments={statusSegments.map(segment => ({
            ...segment, label: 'shortLabel' in segment ? segment.shortLabel : fleetOperatingLabels[segment.id],
            value: statusCounts.get(segment.id) ?? 0,
          }))} loading={loading} error={error} />
          <div role="group" aria-label="Phân bổ xe và MMTB" className="grid min-w-0">
            <DashboardDonut showZeroPercent title="Phân bổ xe và MMTB" totalLabel="Hồ sơ" loading={loading} error={error}
              segments={allocationSegments.map(item => ({
                ...item, selected: item.id === detail && groupFilter === 'ALL',
                ariaLabel: `${item.label}: ${valid ? number(item.value) : 'chưa tải được'}`,
              }))}>
              {valid && <span className="text-xs text-slate-500">{unitName || `${units.length} xí nghiệp / đơn vị`}</span>}
            </DashboardDonut>
          </div>
        </div>
      </section>

      <div className="fleet-comparisons">
        <DashboardFleetBreakdown title="Cơ cấu xe & MMTB" totalLabel="Hồ sơ" segments={unknown ? [...groupSegments, { id: 'uncategorized', label: 'Chưa phân nhóm', value: unknown, color: '#a5b5be' }] : groupSegments} loading={loading} error={error}>
          {groupContext && (
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
              <span>{`5 nhóm · ${groupContextLabel} · ${number(groupRows.length)} hồ sơ`}</span>
              <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold text-primary hover:bg-emerald-50" onClick={() => selectDetail('ALL')}>Tất cả tình trạng<X size={13} aria-hidden="true" /></button>
            </div>
          )}
        </DashboardFleetBreakdown>
        <DashboardFleetBreakdown title="Xe & MMTB cần xử lý" totalLabel="hồ sơ" loading={loading} error={error}
          segments={priorities.map(item => ({
            ...item, value: summary[item.id], selected: detail === item.id, onSelect: () => selectDetail(item.id),
            ariaLabel: `${item.id === 'workshop' ? 'Đang sửa chữa / Bảo dưỡng' : item.label} ${valid ? number(summary[item.id]) : 'chưa tải được'}`,
          }))} />
        <DashboardFleetBreakdown title="Hạn đăng kiểm / Kiểm định" totalLabel="xe cơ giới" loading={loading} error={error}
          segments={inspections.map(item => ({
            ...item, value: summary[item.id], selected: detail === item.id, onSelect: () => selectDetail(item.id),
            ariaLabel: `Kiểm định ${item.name}: ${valid ? number(summary[item.id]) : 'chưa tải được'} xe`,
          }))}>
          <div className="flex flex-wrap justify-between gap-1 px-1 text-xs text-slate-500">
            <span>{valid ? `${number(summary.inspection)} xe có hạn` : '—'}</span>
            {canUsePath('/xuong-btsc/dang-kiem') && <Link to="/xuong-btsc/dang-kiem?section=expiry" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">Sổ kiểm định<ArrowUpRight size={12} /></Link>}
          </div>
        </DashboardFleetBreakdown>
      </div>

      {!isEnterpriseAccount && (canUseScreen('dashboard') || canUsePath('/bao-cao/so-sanh-klh')) && <DashboardFleetTrend />}

      {!isEnterpriseAccount && (
        <section className="fleet-home-panel fleet-unit-panel" aria-label="Phân bổ theo đơn vị">
          <header className="fleet-unit-tools">
            <h2><Building2 size={16} aria-hidden="true" />Phân bổ theo đơn vị</h2>
            <span>{allocation.length} đơn vị</span>
            {valid && <>
              <div className="fleet-unit-search">
                <Search size={14} aria-hidden="true" />
                <input type="text" aria-label="Tìm xí nghiệp / nông trường" placeholder="Tìm xí nghiệp / nông trường..."
                  value={searchUnit} onChange={event => {
                    setSearchUnit(event.target.value);
                    if (unit) { setUnit(''); setDetail(null); setGroupFilter('ALL'); }
                  }} />
                {searchUnit && <button type="button" aria-label="Xóa tìm kiếm đơn vị" onClick={() => setSearchUnit('')}><X size={14} /></button>}
              </div>
              {unit ? (
                <button type="button" onClick={() => { setUnit(''); setDetail('ALL'); setGroupFilter('ALL'); }}>
                  Bỏ chọn xí nghiệp <X size={13} />
                </button>
              ) : !searchUnit.trim() && allocation.length > unitLimit && (
                <button type="button" aria-expanded={showAllUnits} onClick={() => setShowAllUnits(prev => !prev)}>
                  {showAllUnits ? 'Thu gọn' : `Xem thêm ${allocation.length - unitLimit} đơn vị`}
                </button>
              )}
            </>}
          </header>
          {valid && visibleAllocation.length > 0 ? <>
            <div className="fleet-unit-legend">
              {groups.map(group => <span key={group.code}><i style={{ background: group.shade }} />{group.name}</span>)}
              {visibleAllocation.some(row => row.unknown > 0) && <span><i />Chưa phân nhóm</span>}
            </div>
            <div className="fleet-home-allocation">
              {visibleAllocation.map(row => (
                <button key={row.key} type="button" aria-pressed={unit === row.key}
                  onClick={() => { setUnit(row.key); setDetail('ALL'); setGroupFilter('ALL'); }}>
                  <span className="fleet-unit-name" title={row.name}>{row.name}</span>
                  <span className="fleet-unit-types">{number(row.vehicles)} xe · {number(row.implements)} MMTB</span>
                  <span className="fleet-home-allocation-bar" aria-label={`Cơ cấu 5 nhóm của ${row.name}`}>
                    {row.groups.filter(group => group.total > 0).map(group => (
                      <span key={group.code} title={`${group.name}: ${number(group.total)}`}
                        style={{ width: `${group.total / row.total * 100}%`, background: group.color }} />
                    ))}
                  </span>
                  <span className="fleet-home-allocation-counts">
                    {row.groups.map(group => (
                      <span key={group.code} title={group.name}>
                        <i style={{ background: group.color }} /><span className="sr-only">{group.name}: </span><strong>{number(group.total)}</strong>
                      </span>
                    ))}
                    {row.unknown > 0 && <span title="Chưa phân nhóm"><i /><span className="sr-only">Chưa phân nhóm: </span><strong>{number(row.unknown)}</strong></span>}
                  </span>
                  <b><span className="sr-only">Tổng </span>{number(row.total)}</b>
                  <ChevronRight size={13} aria-hidden="true" />
                </button>
              ))}
            </div>
          </> : <p className="fleet-home-empty">{!valid ? (loading ? 'Đang tải phân bổ…' : 'Chưa tải được dữ liệu')
            : searchUnit ? 'Không tìm thấy xí nghiệp phù hợp' : 'Chưa có đơn vị được phân bổ.'}</p>}
        </section>
      )}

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
                {number(visible.length)} hồ sơ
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
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-slate-600">
                Lọc danh sách
                <select className="min-h-10 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={detail} onChange={event => selectDetail(event.target.value as NonNullable<typeof detail>)}>
                  {Object.entries(labelMap).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              {groupFilter !== 'ALL' && <button type="button" className="inline-flex items-center gap-1 font-semibold text-primary" onClick={() => setGroupFilter('ALL')}>Bỏ lọc nhóm<X size={14} /></button>}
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
