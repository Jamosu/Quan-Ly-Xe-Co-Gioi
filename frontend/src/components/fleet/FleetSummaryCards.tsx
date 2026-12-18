import { fleetProfileTechnicalStatus, useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import React from 'react';
import { Activity, Boxes, Building2, CalendarDays, PauseCircle, ShieldAlert, ShieldCheck, Tractor, Truck, Wrench, type LucideIcon } from 'lucide-react';
import { FleetGroupKind, FleetMetricId, FleetSummary, fleetOperatingLabels } from '../../utils/fleetSummary';
import { FLEET_ARCHIVED_LABEL, RentalContractStatus, RENTAL_CONTRACT_LABELS } from '../../utils/fleetAssets';
import './fleet-summary-cards.css';

const allocationCardKeys: readonly FleetMetricId[] = ['ALL', 'assigned', 'unassigned', 'paused'];
const inspectionTotalCard = {
  key: 'inspection', label: 'Xe có hạn kiểm định', icon: ShieldCheck, color: 'text-teal-700',
  border: 'border-teal-400', iconBg: 'bg-teal-50 border-teal-100', activeBg: 'bg-teal-50/40 ring-2 ring-emerald-600 shadow-sm',
};

export const FleetSummaryCards: React.FC<{
  summary: FleetSummary; loading: boolean; error?: string; selected: string;
  onSelect: (key: FleetMetricId) => void; scope?: string; ariaLabel?: string; splitOperating?: boolean;
  groupKindFilter?: 'ALL' | FleetGroupKind;
  archivedCount?: number;
  allocationOverview?: boolean;
  omitInspection?: boolean;
  omitWorkshopCards?: boolean;
}> = ({ summary, loading, error, selected, onSelect, scope = 'Toàn bộ Xe & MMTB', ariaLabel = 'Thống kê và lọc nhanh', splitOperating = false, groupKindFilter, archivedCount, allocationOverview = false, omitInspection = false, omitWorkshopCards = false }) => {
  useFleetStatusCatalog(state => state.names);
  const showBreakdown = groupKindFilter !== undefined;
  const format = (count: number) => count.toLocaleString('vi-VN');
  const otherGroups = summary.total - summary.vehicleGroups - summary.equipmentGroups;
  const operatingBreakdowns = {
    active: summary.activeBreakdown,
    idle: summary.idleBreakdown,
    ready: {
      vehicles: summary.readyVehicleGroups,
      equipment: summary.readyEquipmentGroups,
      other: summary.ready - summary.readyVehicleGroups - summary.readyEquipmentGroups,
    },
  };
  const cards = [
    { key: 'ALL', label: allocationOverview ? 'Tổng Xe & MMTB đang quản lý' : 'Tổng Xe/MMTB', count: summary.total, icon: Building2, color: 'text-blue-700', border: 'border-blue-400', iconBg: 'bg-blue-50 border-blue-100', activeBg: 'bg-blue-50/40 ring-2 ring-emerald-600 shadow-sm' },
    ...(showBreakdown ? [
      { key: 'vehicleGroups', label: 'Xe', count: summary.vehicleGroups, icon: Truck, color: 'text-sky-700', border: 'border-sky-400', iconBg: 'bg-sky-50 border-sky-100', activeBg: 'bg-sky-50/40 ring-2 ring-emerald-600 shadow-sm' },
      { key: 'equipmentGroups', label: 'Nông cụ & MMTB', count: summary.equipmentGroups, icon: Boxes, color: 'text-teal-700', border: 'border-teal-400', iconBg: 'bg-teal-50 border-teal-100', activeBg: 'bg-teal-50/40 ring-2 ring-emerald-600 shadow-sm' },
    ] : []),
    ...(splitOperating ? [
      { key: 'active', label: fleetOperatingLabels.ACTIVE, count: summary.active, icon: Tractor, color: 'text-emerald-700', border: 'border-emerald-500', iconBg: 'bg-emerald-50 border-emerald-100', activeBg: 'bg-emerald-50/40 ring-2 ring-emerald-600 shadow-sm' },
      { key: 'idle', label: fleetOperatingLabels.READY, count: summary.idle, icon: Tractor, color: 'text-sky-700', border: 'border-sky-400', iconBg: 'bg-sky-50 border-sky-100', activeBg: 'bg-sky-50/40 ring-2 ring-emerald-600 shadow-sm' },
    ] : [
    { key: 'ready', label: `${fleetOperatingLabels.ACTIVE} / ${fleetOperatingLabels.READY}`, count: summary.ready, icon: Tractor, color: 'text-emerald-700', border: 'border-emerald-500', iconBg: 'bg-emerald-50 border-emerald-100', activeBg: 'bg-emerald-50/40 ring-2 ring-emerald-600 shadow-sm' },
    ]),
    ...(!omitWorkshopCards ? [
      { key: 'maintenance', label: fleetOperatingLabels.MAINTENANCE, count: summary.maintenance, icon: Wrench, color: 'text-amber-700', border: 'border-amber-400', iconBg: 'bg-amber-50 border-amber-100', activeBg: 'bg-amber-50/40 ring-2 ring-emerald-600 shadow-sm' },
      { key: 'repair', label: fleetOperatingLabels.REPAIR, count: summary.repair, icon: Wrench, color: 'text-rose-700', border: 'border-rose-400', iconBg: 'bg-rose-50 border-rose-100', activeBg: 'bg-rose-50/40 ring-2 ring-emerald-600 shadow-sm' },
      { key: 'workshop', label: fleetOperatingLabels.WORKSHOP, count: summary.workshop, icon: Wrench, color: 'text-purple-700', border: 'border-purple-400', iconBg: 'bg-purple-50 border-purple-100', activeBg: 'bg-purple-50/40 ring-2 ring-emerald-600 shadow-sm' },
    ] : []),
    ...(archivedCount !== undefined ? [
      { key: 'paused', label: FLEET_ARCHIVED_LABEL, count: archivedCount, icon: PauseCircle, color: 'text-slate-700', border: 'border-slate-300', iconBg: 'bg-slate-100 border-slate-200', activeBg: 'bg-slate-50 ring-2 ring-emerald-600 shadow-sm' },
    ] : []),
    ...(!omitInspection ? [{ ...inspectionTotalCard, count: summary.inspection }] : []),
    { key: 'gps', label: 'Đã gắn GPS', count: summary.gps, icon: Truck, color: 'text-sky-700', border: 'border-sky-400', iconBg: 'bg-sky-50 border-sky-100', activeBg: 'bg-sky-50/40 ring-2 ring-emerald-600 shadow-sm' },
    { key: 'unassigned', label: 'Chưa phân bổ', count: summary.unassigned, icon: ShieldAlert, color: 'text-orange-700', border: 'border-orange-400', iconBg: 'bg-orange-50 border-orange-100', activeBg: 'bg-orange-50/40 ring-2 ring-emerald-600 shadow-sm' },
    ...(allocationOverview ? [
      { key: 'assigned', label: 'Đã phân bổ', count: summary.total - summary.unassigned, icon: Building2, color: 'text-emerald-700', border: 'border-emerald-500', iconBg: 'bg-emerald-50 border-emerald-100', activeBg: 'bg-emerald-50/40 ring-2 ring-emerald-600 shadow-sm' },
    ] : []),
  ];
  const renderCards = (items: typeof cards, label: string) => {
    const gridVariant = (allocationOverview && !omitWorkshopCards) || items.length <= 4 ? 'is-four-cards' : 'is-five-cards';
    return (
    <div aria-label={label} aria-busy={loading} className={`mobile-summary-grid fleet-summary-grid ${gridVariant}`}>{items.map(({ key, label, count, icon: Icon, color, border, iconBg, activeBg }) => {
    const breakdown = showBreakdown && (key === 'ready' || key === 'active' || key === 'idle') ? operatingBreakdowns[key] : undefined;
    const isSelected = (key === 'ALL'
      ? selected === 'ALL' && (!showBreakdown || groupKindFilter === 'ALL')
      : selected === key || groupKindFilter === key) || (key === 'ready' && (selected === 'active' || selected === 'idle'));
    return <button type="button" key={key} aria-label={`${label} ${loading || error ? '—' : count.toLocaleString('vi-VN')}`} aria-pressed={isSelected} onClick={() => onSelect(key as FleetMetricId)} className={`fleet-summary-card relative rounded-xl border border-b-[3px] bg-white px-2.5 py-1.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${border} ${isSelected ? activeBg : ''}`}>
    <div className="fleet-summary-main">
      <div className="fleet-summary-head">
        <div className={`fleet-summary-icon-badge rounded-md border shrink-0 ${iconBg}`}>
          <Icon aria-hidden="true" className={`h-3 w-3 ${color}`} />
        </div>
        <span className="fleet-summary-label font-semibold text-slate-700">{label}</span>
      </div>
      <p className={`fleet-summary-value font-extrabold tabular-nums tracking-tight ${color}`}>{loading || error ? '—' : count.toLocaleString('vi-VN')}</p>
    </div>
    {allocationOverview && key === 'ALL' && archivedCount !== undefined && !loading && !error && (
      <span className="fleet-summary-detail text-slate-500">{format(count + archivedCount)} hồ sơ − {format(archivedCount)} đã loại biên</span>
    )}
    {key === 'vehicleGroups' && <span className="fleet-summary-detail text-slate-500">Ba nhóm danh mục đầu</span>}
    {key === 'equipmentGroups' && <span className="fleet-summary-detail text-slate-500">Thiết bị gắn/kéo và tài sản khác</span>}
    {breakdown && !loading && !error && (
      <span className="fleet-summary-detail text-slate-500">{format(breakdown.vehicles)} xe · {format(breakdown.equipment)} nông cụ & MMTB{breakdown.other > 0 ? ` · ${format(breakdown.other)} ngoài năm nhóm chuẩn` : ''}</span>
    )}
    <p className="fleet-summary-scope text-[10px] text-slate-400 truncate">{scope}</p>
  </button>;
  })}</div>
    );
  };
  return <section className="fleet-summary-container">
  {allocationOverview ? (
    <>
      {renderCards(allocationCardKeys.flatMap(key => cards.filter(card => card.key === key)), ariaLabel)}
      <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-900"><Activity aria-hidden="true" size={16} /> Chỉ số vận hành</h3>
        {renderCards(cards.filter(card => !allocationCardKeys.includes(card.key as FleetMetricId)), 'Chỉ số vận hành')}
      </div>
    </>
  ) : renderCards(cards, ariaLabel)}
  {!loading && !error && !showBreakdown && <p className="mt-1.5 text-[11px] text-slate-500">{summary.vehicles.toLocaleString('vi-VN')} xe/máy · {summary.implements.toLocaleString('vi-VN')} nông cụ · {summary.paused.toLocaleString('vi-VN')} {fleetOperatingLabels.PAUSED}/loại biên{summary.unknown ? ` · ${summary.unknown} chưa xác định trạng thái` : ''}. Tình trạng tại thời điểm lấy dữ liệu.</p>}
  {showBreakdown && !loading && !error && otherGroups > 0 && <p className="mt-1.5 text-[11px] text-slate-600">{format(otherGroups)} hồ sơ ngoài năm nhóm danh mục chuẩn.</p>}
  {showBreakdown && !loading && !error && summary.unknown > 0 && <p className="mt-1.5 text-[11px] text-slate-600">{format(summary.unknown)} hồ sơ chưa xác định trạng thái.</p>}
</section>;
};

const deadlineColors = {
  configured: inspectionTotalCard,
  due: { color: 'text-rose-700', border: 'border-rose-400', iconBg: 'bg-rose-50 border-rose-100', activeBg: 'bg-rose-50/40 ring-2 ring-emerald-600 shadow-sm' },
  upcoming: { color: 'text-amber-700', border: 'border-amber-400', iconBg: 'bg-amber-50 border-amber-100', activeBg: 'bg-amber-50/40 ring-2 ring-emerald-600 shadow-sm' },
  valid: { color: 'text-emerald-700', border: 'border-emerald-500', iconBg: 'bg-emerald-50 border-emerald-100', activeBg: 'bg-emerald-50/40 ring-2 ring-emerald-600 shadow-sm' },
  unconfigured: { color: 'text-slate-700', border: 'border-slate-300', iconBg: 'bg-slate-100 border-slate-200', activeBg: 'bg-slate-50 ring-2 ring-emerald-600 shadow-sm' },
};
type DeadlineCard<Key extends string> = {
  key: Key; label: string; count: number; tone: keyof typeof deadlineColors; icon: LucideIcon;
};

function DeadlineSummaryCards<Key extends string>({ cards, label, scope, grid, loading, error, selected, onSelect }: {
  cards: readonly DeadlineCard<Key>[]; label: string; scope: string; grid: string;
  loading: boolean; error?: string; selected: string; onSelect: (key: Key) => void;
}) {
  return (
    <div className="fleet-summary-container">
      <div aria-label={label} aria-busy={loading} className={`mobile-summary-grid ${grid}`}>
        {cards.map(({ key, label, count, tone, icon: Icon }) => {
          const { color, border, iconBg, activeBg } = deadlineColors[tone];
          const value = loading || error ? '—' : count.toLocaleString('vi-VN');
          return (
            <button type="button" key={key} aria-label={`${label} ${value}`} aria-pressed={selected === key} onClick={() => onSelect(key)}
              className={`fleet-summary-card relative rounded-xl border border-b-[3px] bg-white px-2.5 py-1.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${border} ${selected === key ? activeBg : ''}`}>
              <div className="fleet-summary-main">
                <div className="fleet-summary-head">
                  <div className={`fleet-summary-icon-badge rounded-md border shrink-0 ${iconBg}`}>
                    <Icon aria-hidden="true" className={`h-3 w-3 ${color}`} />
                  </div>
                  <span className="fleet-summary-label font-semibold text-slate-700">{label}</span>
                </div>
                <p className={`fleet-summary-value font-extrabold tabular-nums tracking-tight ${color}`}>{value}</p>
              </div>
              <p className="fleet-summary-scope text-[10px] text-slate-400 truncate">{scope}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const InspectionSummaryCards: React.FC<{
  summary: Pick<FleetSummary, 'overdue' | 'expiring' | 'valid' | 'inspectionUnknown'>;
  loading: boolean; error?: string; selected: string; onSelect: (key: string) => void; windowDays?: number;
  inspectionTotal?: number;
}> = ({ summary, windowDays = 30, inspectionTotal, ...view }) => {
  const cards: DeadlineCard<string>[] = [
    { key: 'overdue', label: 'Tới hạn / Quá hạn', count: summary.overdue, tone: 'due', icon: CalendarDays },
    { key: 'expiring', label: `Sắp hết hạn (${windowDays} ngày)`, count: summary.expiring, tone: 'upcoming', icon: CalendarDays },
    { key: 'valid', label: 'Còn hạn', count: summary.valid, tone: 'valid', icon: CalendarDays },
    { key: 'unknown', label: 'Chưa có thời hạn', count: summary.inspectionUnknown, tone: 'unconfigured', icon: CalendarDays },
  ];
  if (inspectionTotal !== undefined) cards.unshift({ ...inspectionTotalCard, count: inspectionTotal, tone: 'configured' });
  return <DeadlineSummaryCards cards={cards} label="Thống kê kiểm định" scope="Xe chưa loại biên · Hạn trên hồ sơ"
    grid={inspectionTotal === undefined ? 'fleet-four-grid' : 'fleet-summary-grid fleet-inspection-grid'} {...view} />;
};

export const FleetTechnicalStatusCards: React.FC<{
  counts: Record<'maintenance' | 'repair' | 'workshop', number>;
  loading: boolean; error?: string; selected: string; onSelect: (key: 'maintenance' | 'repair' | 'workshop') => void;
}> = ({ counts, ...view }) => <DeadlineSummaryCards cards={[
  { key: 'maintenance', label: fleetProfileTechnicalStatus.BAO_DUONG, count: counts.maintenance, tone: 'upcoming', icon: Wrench },
  { key: 'repair', label: fleetProfileTechnicalStatus.SUA_CHUA, count: counts.repair, tone: 'due', icon: ShieldAlert },
  { key: 'workshop', label: fleetProfileTechnicalStatus.DANG_XU_LY_XUONG, count: counts.workshop, tone: 'configured', icon: Wrench },
]} label="Thống kê sửa chữa và bảo dưỡng" scope="Xe/MMTB chưa loại biên" grid="fleet-summary-grid fleet-workshop-grid" {...view} />;

export const RentalContractSummaryCards: React.FC<{
  summary: Record<RentalContractStatus, number>; loading: boolean; error?: string; selected: string;
  onSelect: (key: RentalContractStatus) => void;
}> = ({ summary, loading, error, selected, onSelect }) => <div aria-busy={loading} className="fleet-summary-container space-y-1">
  <div className="mobile-summary-grid fleet-four-grid">{([
    { key: 'VALID', detail: 'Còn trên 30 ngày', color: 'text-emerald-700', border: 'border-emerald-500', iconBg: 'bg-emerald-50 border-emerald-100', activeBg: 'bg-emerald-50/40 ring-2 ring-emerald-600 shadow-sm' },
    { key: 'EXPIRING', detail: 'Còn 0–30 ngày, gồm hôm nay', color: 'text-amber-700', border: 'border-amber-400', iconBg: 'bg-amber-50 border-amber-100', activeBg: 'bg-amber-50/40 ring-2 ring-emerald-600 shadow-sm' },
    { key: 'EXPIRED', detail: 'Đã qua ngày kết thúc thuê', color: 'text-rose-700', border: 'border-rose-400', iconBg: 'bg-rose-50 border-rose-100', activeBg: 'bg-rose-50/40 ring-2 ring-emerald-600 shadow-sm' },
    { key: 'RETIRED', detail: 'Theo tình trạng hồ sơ', color: 'text-slate-700', border: 'border-slate-300', iconBg: 'bg-slate-100 border-slate-200', activeBg: 'bg-slate-50 ring-2 ring-emerald-600 shadow-sm' },
  ] as const).map(({ key, detail, color, border, iconBg, activeBg }) => <button key={key} type="button" aria-label={`${RENTAL_CONTRACT_LABELS[key]} ${loading || error ? '—' : summary[key].toLocaleString('vi-VN')}`} aria-pressed={selected === key} onClick={() => onSelect(key)} className={`fleet-summary-card relative rounded-xl border border-b-[3px] bg-white px-2.5 py-1.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${border} ${selected === key ? activeBg : ''}`}>
    <div className="fleet-summary-main"><div className="fleet-summary-head"><div className={`fleet-summary-icon-badge rounded-md border shrink-0 ${iconBg}`}><CalendarDays aria-hidden="true" className={`h-3 w-3 ${color}`} /></div><span className="fleet-summary-label font-semibold text-slate-700">{RENTAL_CONTRACT_LABELS[key]}</span></div><p className={`fleet-summary-value font-extrabold tabular-nums tracking-tight ${color}`}>{loading || error ? '—' : summary[key].toLocaleString('vi-VN')}</p></div>
    <p className="fleet-summary-detail text-slate-500">{detail}</p>
  </button>)}</div>
  {!loading && !error && (summary.MISSING_DATES > 0 || summary.PAUSED > 0) && (
    <p className="mt-1 text-[11px] text-slate-600">{[
      summary.MISSING_DATES > 0 && `${summary.MISSING_DATES.toLocaleString('vi-VN')} hồ sơ chưa đủ thông tin thời hạn`,
      summary.PAUSED > 0 && `${summary.PAUSED.toLocaleString('vi-VN')} hồ sơ tạm dừng thuê chưa loại biên`,
    ].filter(Boolean).join(' · ')}</p>
  )}
</div>;
