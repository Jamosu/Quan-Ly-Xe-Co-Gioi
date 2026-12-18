import { PageSizeSelect } from '../../components/data-display/PageSizeSelect';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { SelectText } from '../../components/common/SelectText';
import { VehicleProfile } from '../../types';
import { FilterBar } from '../../components/filters/FilterBar';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { StatCard } from '../../components/data-display/StatCard';
import { KPIGrid } from '../../components/data-display/KPIGrid';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { apiService } from '../../api/client';
import { catalogsApi } from '../../api/catalogsApi';
import { FLEET_GROUP_META } from '../../config/fleetCatalogs';
import { fleetOperatingLabels, vehicleOperatingMeta } from '../../utils/fleetSummary';
import { useAppStore } from '../../store/useAppStore';
import { useFilterStore } from '../../store/useFilterStore';
import {
  History,
  Download,
  Search,
  Clock,
  ArrowRightLeft,
  UserCheck,
  Calendar,
  FileText,
  Loader2,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  RotateCcw,
  Truck,
  MapPin,
  Building2,
  ExternalLink,
} from 'lucide-react';

export interface FleetTimelineEvent {
  id: string;
  code?: string;
  title: string;
  description: string;
  meta: string;
  actionText: string;
  badgeType: 'bts' | 'driver' | 'sensor' | 'delivery' | 'diary' | 'alert';
  before?: unknown;
  after?: unknown;
  createdAt?: string;
  actorName?: string;
  vehicleId?: number;
  vehicleCode?: string;
  vehicleName?: string;
  plate?: string | null;
  unit?: string;
  complexCode?: string;
}

const eventLabels: Record<FleetTimelineEvent['badgeType'], string> = {
  bts: 'Bảo dưỡng BTSC', driver: 'Đổi tài xế', delivery: 'Bàn giao & Phân bổ',
  diary: 'Nhật ký & Ngoại lệ', alert: 'Cảnh báo', sensor: 'Biến động khác',
};

const profileId = (vehicle: VehicleProfile) => Number(String(vehicle.id).replace(/^V/, ''));

export const FleetHistoryPage: React.FC<{ singleVehicle?: boolean }> = ({ singleVehicle = false }) => {
  const [params, setParams] = useSearchParams();
  const requestedId = Number(params.get('vehicleId'));
  const vehicleId = Number.isSafeInteger(requestedId) && requestedId > 0 ? requestedId : undefined;
  const { selectedKLH, setSelectedKLH, selectedRegion, selectedManagementUnit } = useAppStore();
  const { searchTerm, setSearchTerm, selectedUnit } = useFilterStore();

  const [activeTab, setActiveTab] = useState<'timeline' | 'table'>('timeline');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('ALL');
  const [showLookupModal, setShowLookupModal] = useState(false);
  const [vinLookupInput, setVinLookupInput] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<FleetTimelineEvent | null>(null);

  const [eventsList, setEventsList] = useState<FleetTimelineEvent[]>([]);
  const [vehicles, setVehicles] = useState<VehicleProfile[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(singleVehicle);
  const [vehiclesError, setVehiclesError] = useState('');
  const [complexes, setComplexes] = useState<Array<{ code: string; name: string }>>([]);
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [vehicleQuickSearch, setVehicleQuickSearch] = useState<string>('');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [vehicleListPage, setVehicleListPage] = useState<number>(1);
  const VEHICLE_LIST_PAGE_SIZE = 10;

  const selectedVehicle = vehicles.find(vehicle => profileId(vehicle) === vehicleId);

  const unitOptions = useMemo(() => {
    const names = new Set<string>();
    for (const v of vehicles) {
      const unitName = v.teamUnit?.trim();
      if (unitName) names.add(unitName);
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
  }, [vehicles]);

  const groupOptions = useMemo(() => {
    const present = new Set(vehicles.map(v => v.assetGroup).filter(Boolean));
    return FLEET_GROUP_META.filter(g => present.size === 0 || present.has(g.code));
  }, [vehicles]);

  const filteredVehicles = useMemo(() => {
    const q = vehicleQuickSearch.trim().toLocaleLowerCase('vi-VN');
    return vehicles.filter(v => {
      if (unitFilter !== 'ALL' && (v.teamUnit || '').trim() !== unitFilter) return false;
      if (groupFilter !== 'ALL' && (v.assetGroup || '') !== groupFilter) return false;
      if (statusFilter !== 'ALL' && vehicleOperatingMeta(v).key !== statusFilter) return false;
      if (q) {
        const hay = `${v.internalCode || ''} ${v.plateNumber || ''} ${v.brandModel || ''} ${v.teamUnit || ''}`.toLocaleLowerCase('vi-VN');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [vehicles, unitFilter, groupFilter, statusFilter, vehicleQuickSearch]);

  const vehicleOptions = useMemo(() => filteredVehicles.map(vehicle => ({
    value: String(profileId(vehicle)),
    label: [vehicle.internalCode, vehicle.plateNumber && vehicle.plateNumber !== 'Chưa gắn biển' ? vehicle.plateNumber : ''].filter(Boolean).join(' · '),
    subLabel: [vehicle.brandModel, vehicle.teamUnit].filter(Boolean).join(' · '),
  })).sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true })), [filteredVehicles]);

  const activeSingleFilterCount = useMemo(() => (
    Number(selectedKLH !== 'ALL' && selectedKLH !== 'ALL_KLH') +
    Number(unitFilter !== 'ALL') +
    Number(groupFilter !== 'ALL') +
    Number(statusFilter !== 'ALL') +
    Number(Boolean(searchTerm.trim())) +
    Number(Boolean(fromDate)) +
    Number(Boolean(toDate))
  ), [selectedKLH, unitFilter, groupFilter, statusFilter, searchTerm, fromDate, toDate]);

  const requestId = useRef(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState<boolean>(!singleVehicle);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>(singleVehicle ? 'desc' : 'asc');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(30);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [stats, setStats] = useState({
    totalEvents: 0,
    btsCount: 0,
    driverCount: 0,
    deliveryCount: 0,
    diaryCount: 0,
    alertCount: 0,
  });

  useEffect(() => {
    if (!singleVehicle) return;
    let active = true;
    catalogsApi.getScopeCatalog('COMPLEX').then(items => {
      if (active) setComplexes(items.map(item => ({ code: item.code, name: item.name })));
    }).catch(() => {});
    return () => { active = false; };
  }, [singleVehicle]);

  useEffect(() => {
    if (!singleVehicle) return;
    let active = true;
    let sequence = 0;
    const loadVehicles = async () => {
      const currentRequest = ++sequence;
      setVehiclesLoading(true);
      setVehiclesError('');
      try {
        const items = await apiService.getVehicles({
          complexCode: selectedKLH === 'ALL' || selectedKLH === 'ALL_KLH' ? undefined : selectedKLH,
        });
        if (active && currentRequest === sequence) setVehicles(items);
      } catch {
        if (active && currentRequest === sequence) {
          setVehicles([]);
          setVehiclesError('Không tải được danh sách xe. Vui lòng dùng nút Làm mới trên thanh đầu trang.');
        }
      } finally { if (active && currentRequest === sequence) setVehiclesLoading(false); }
    };
    const refresh = (event: Event) => {
      if (!(event as CustomEvent).detail?.scopeChanged) void loadVehicles();
    };
    void loadVehicles();
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => { active = false; window.removeEventListener('thaco_refresh_current_page', refresh); };
  }, [singleVehicle, selectedKLH, selectedRegion, selectedManagementUnit]);

  const fetchEvents = useCallback(async () => {
    const currentRequest = ++requestId.current;
    if (singleVehicle && (vehiclesLoading || !selectedVehicle)) {
      setLoading(false);
      setEventsList([]);
      setSelectedEvent(null);
      return;
    }
    setLoading(true);
    setError('');
    setSelectedEvent(null);
    try {
      const params: Record<string, unknown> = {
        sortDirection,
        complexCode: selectedKLH === 'ALL' || selectedKLH === 'ALL_KLH' ? undefined : selectedKLH,
        unit: singleVehicle || selectedUnit === 'ALL' ? undefined : selectedUnit,
        search: searchTerm.trim() || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        vehicleId,
        type: selectedTypeFilter,
        page,
        limit: pageSize,
      };

      const res = await apiService.getFleetHistoryEvents(params);
      if (currentRequest !== requestId.current) return;
      if (res && Array.isArray(res.data)) {
        setEventsList(res.data);
        setTotalCount(res.total || 0);
        setTotalPages(res.totalPages || Math.ceil((res.total || 0) / pageSize) || 1);
        if (res.stats) {
          setStats(res.stats);
        }
      } else if (Array.isArray(res)) {
        setEventsList(res);
        setTotalCount(res.length);
        setTotalPages(1);
      } else {
        throw new Error('Dữ liệu lịch sử không hợp lệ');
      }
    } catch (err) {
      if (currentRequest !== requestId.current) return;
      console.error('Lỗi truy vấn lịch sử biến động từ API:', err);
      setEventsList([]);
      setTotalCount(0);
      setStats({ totalEvents: 0, btsCount: 0, driverCount: 0, deliveryCount: 0, diaryCount: 0, alertCount: 0 });
      setError('Không tải được lịch sử từ hệ thống. Vui lòng thử lại bằng nút Làm mới trên thanh đầu trang.');
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [selectedKLH, selectedUnit, searchTerm, fromDate, toDate, selectedTypeFilter, page, pageSize, vehicleId, sortDirection, singleVehicle, selectedVehicle, vehiclesLoading]);

  useEffect(() => {
    void fetchEvents();
    if (singleVehicle) return;
    const refresh = () => { void fetchEvents(); };
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [fetchEvents, singleVehicle]);

  const chooseVehicle = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('vehicleId', value);
    else next.delete('vehicleId');
    setPage(1);
    setSelectedTypeFilter('ALL');
    setSelectedEvent(null);
    setLoading(Boolean(value));
    setParams(next);
  };

  const resetSingleFilters = () => {
    setSelectedKLH('ALL');
    setUnitFilter('ALL');
    setGroupFilter('ALL');
    setStatusFilter('ALL');
    setVehicleQuickSearch('');
    setSearchTerm('');
    setFromDate('');
    setToDate('');
    setSortDirection('desc');
    setVehicleListPage(1);
    setPage(1);
  };

  const handleExportCSV = () => {
    if (!eventsList || eventsList.length === 0) return;

    const headers = ['Mã sự kiện', 'Tiêu đề', 'Nội dung', 'Thời gian & Đơn vị', 'Phân loại', 'Mã xe', 'Biển số'];
    const rows = eventsList.map((e) => [
      `"${e.code || e.id}"`,
      `"${e.title.replace(/"/g, '""')}"`,
      `"${e.description.replace(/"/g, '""')}"`,
      `"${e.meta.replace(/"/g, '""')}"`,
      `"${e.badgeType}"`,
      `"${e.vehicleCode || ''}"`,
      `"${e.plate || ''}"`,
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `So_Ly_Lich_Bien_Dong_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleVinLookupSubmit = () => {
    if (vinLookupInput.trim()) {
      if (vehicleId) setParams({});
      setSearchTerm(vinLookupInput.trim());
      setPage(1);
    }
    setShowLookupModal(false);
  };

  const columns: Column<FleetTimelineEvent>[] = [
    {
      key: 'code',
      title: 'MÃ SỰ KIỆN',
      width: '130px',
      render: (row) => (
        <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-bold text-slate-800">
          {row.code || row.id}
        </span>
      ),
    },
    {
      key: 'title',
      title: 'SỰ KIỆN BIẾN ĐỘNG',
      sortable: true,
      render: (row) => (
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => setSelectedEvent(row)}
            className="text-left font-bold text-slate-900 hover:text-primary transition-colors text-xs line-clamp-1"
          >
            {row.title}
          </button>
          {row.vehicleCode && (
            <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono">
              <span className="font-bold text-primary">{row.vehicleCode}</span>
              {row.plate && <span className="text-slate-400">· Biển số: {row.plate}</span>}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'description',
      title: 'NỘI DUNG CHI TIẾT',
      render: (row) => <span className="text-xs text-slate-600 line-clamp-2">{row.description}</span>,
    },
    {
      key: 'meta',
      title: 'THỜI GIAN & ĐƠN VỊ THỰC HIỆN',
      render: (row) => (
        <div className="text-xs text-slate-500 flex items-center gap-1">
          <Calendar className="w-3 h-3 text-slate-400 flex-shrink-0" />
          <span className="line-clamp-1">{row.meta}</span>
        </div>
      ),
    },
    {
      key: 'badgeType',
      title: 'PHÂN LOẠI',
      width: '140px',
      render: (row) => {
        if (row.badgeType === 'bts') return <Badge variant="red">Bảo dưỡng BTSC</Badge>;
        if (row.badgeType === 'driver') return <Badge variant="blue">Đổi tài xế</Badge>;
        if (row.badgeType === 'delivery') return <Badge variant="green">Bàn giao & Phân bổ</Badge>;
          if (row.badgeType === 'diary') return <Badge variant="blue">Nhật ký & Ngoại lệ</Badge>;
          if (row.badgeType === 'alert') return <Badge variant="red">Cảnh báo</Badge>;
        return <Badge variant="gray">Biến động khác</Badge>;
      },
    },
    {
      key: 'user',
      title: 'User',
      width: '70px',
      align: 'center',
      render: (row) => (
        <AuditUserPopover
          createdDate={row.createdAt ? new Date(row.createdAt).toLocaleDateString('vi-VN') : undefined}
          createdUser={row.actorName || 'Chưa ghi nhận'}
          title={`Thông tin sự kiện ${row.code || row.id}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      width: '90px',
      align: 'center',
      render: (row) => (
        <TableRowActions
          onView={() => setSelectedEvent(row)}
          viewTitle="Xem chi tiết sự kiện biến động"
        />
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <h1 className="sr-only">{singleVehicle ? 'Lịch sử từng xe' : 'Lịch sử biến động & Thay đổi xe'}</h1>

      {singleVehicle && (() => {
        const complexChoices = complexes.length > 0
          ? complexes
          : [...new Set(vehicles.map(v => v.complexCode).filter((c): c is string => Boolean(c)))].map(code => ({ code, name: code }));
        const totalVehiclePages = Math.max(1, Math.ceil(filteredVehicles.length / VEHICLE_LIST_PAGE_SIZE));
        const safeVehiclePage = Math.min(vehicleListPage, totalVehiclePages);
        const visibleVehicles = filteredVehicles.slice((safeVehiclePage - 1) * VEHICLE_LIST_PAGE_SIZE, safeVehiclePage * VEHICLE_LIST_PAGE_SIZE);
        const selectCls = 'mt-1 block h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800 focus:border-primary focus:bg-white focus:outline-none';
        const inputCls = 'mt-1 block h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-primary focus:bg-white focus:outline-none';

        return (
          <div className="space-y-4">
            <section aria-label="Bộ lọc và chọn xe tra cứu" className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 sm:p-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <History className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Tra cứu lịch sử từng xe</h2>
                    <p className="text-[11px] text-slate-500">
                      {vehiclesLoading ? 'Đang tải danh sách xe...' : `${filteredVehicles.length} / ${vehicles.length} xe phù hợp`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(activeSingleFilterCount > 0 || vehicleQuickSearch) && (
                    <Button type="button" variant="outline" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={resetSingleFilters}>
                      Đặt lại
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="sm:hidden"
                    icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
                    aria-expanded={mobileFiltersOpen}
                    onClick={() => setMobileFiltersOpen(prev => !prev)}
                  >
                    Bộ lọc{activeSingleFilterCount > 0 ? ` (${activeSingleFilterCount})` : ''}
                  </Button>
                </div>
              </div>

              <div>
                <label htmlFor="history-vehicle" className="mb-1 block text-xs font-semibold text-slate-700">Xe cần tra cứu</label>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <SearchableSelect
                      appearance="form"
                      inputId="history-vehicle"
                      ariaLabel="Xe cần tra cứu"
                      value={selectedVehicle ? String(vehicleId) : ''}
                      onChange={chooseVehicle}
                      options={vehicleOptions}
                      className="flex h-11 w-full items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800 transition-colors hover:border-slate-300 focus-within:bg-white"
                      placeholder="Tìm theo mã xe, biển số hoặc tên xe"
                      disabled={vehiclesLoading}
                    />
                  </div>
                  {selectedVehicle && (
                    <Button type="button" variant="outline" size="sm" className="min-h-11 shrink-0" onClick={() => chooseVehicle('')}>
                      Chọn xe khác
                    </Button>
                  )}
                </div>
              </div>

              <div className={`${mobileFiltersOpen ? 'grid' : 'hidden sm:grid'} grid-cols-1 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4`}>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Khu liên hợp
                  <SelectText
                    aria-label="Lọc khu liên hợp"
                    className={selectCls}
                    value={selectedKLH === 'ALL_KLH' ? 'ALL' : selectedKLH}
                    onChange={val => {
                      setSelectedKLH(val);
                      setUnitFilter('ALL');
                      setVehicleListPage(1);
                      setPage(1);
                    }}
                  >
                    <option value="ALL">Tất cả Khu liên hợp</option>
                    {complexChoices.map(c => (
                      <option key={c.code} value={c.code}>{c.name}</option>
                    ))}
                  </SelectText>
                </label>

                <label className="block text-[11px] font-semibold text-slate-600">
                  Đơn vị quản lý / Đội
                  <SelectText
                    aria-label="Lọc đơn vị quản lý"
                    className={selectCls}
                    value={unitFilter}
                    onChange={val => { setUnitFilter(val); setVehicleListPage(1); }}
                  >
                    <option value="ALL">Tất cả đơn vị</option>
                    {unitOptions.map(u => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </SelectText>
                </label>

                <label className="block text-[11px] font-semibold text-slate-600">
                  Nhóm Xe / MMTB
                  <SelectText
                    aria-label="Lọc nhóm xe"
                    className={selectCls}
                    value={groupFilter}
                    onChange={val => { setGroupFilter(val); setVehicleListPage(1); }}
                  >
                    <option value="ALL">Tất cả nhóm</option>
                    {groupOptions.map(g => (
                      <option key={g.code} value={g.code}>{g.name}</option>
                    ))}
                  </SelectText>
                </label>

                <label className="block text-[11px] font-semibold text-slate-600">
                  Trạng thái xe
                  <SelectText
                    aria-label="Lọc trạng thái xe"
                    className={selectCls}
                    value={statusFilter}
                    onChange={val => { setStatusFilter(val); setVehicleListPage(1); }}
                  >
                    <option value="ALL">Tất cả trạng thái</option>
                    <option value="ACTIVE">{fleetOperatingLabels.ACTIVE}</option>
                    <option value="READY">{fleetOperatingLabels.READY}</option>
                    <option value="MAINTENANCE">{fleetOperatingLabels.MAINTENANCE}</option>
                    <option value="REPAIR">{fleetOperatingLabels.REPAIR}</option>
                    <option value="WORKSHOP">{fleetOperatingLabels.WORKSHOP}</option>
                    <option value="PAUSED">{fleetOperatingLabels.PAUSED}</option>
                  </SelectText>
                </label>

                <label className="block text-[11px] font-semibold text-slate-600">
                  Tìm nội dung sự kiện
                  <input
                    type="text"
                    aria-label="Tìm nội dung sự kiện"
                    value={searchTerm}
                    onChange={e => { setSearchTerm(e.target.value); setPage(1); }}
                    placeholder="Mã phiếu, nội dung, tài xế..."
                    className={inputCls}
                  />
                </label>

                <label className="block text-[11px] font-semibold text-slate-600">
                  Từ ngày
                  <input
                    type="date"
                    aria-label="Từ ngày"
                    value={fromDate}
                    onChange={e => { setFromDate(e.target.value); setPage(1); }}
                    className={inputCls}
                  />
                </label>

                <label className="block text-[11px] font-semibold text-slate-600">
                  Đến ngày
                  <input
                    type="date"
                    aria-label="Đến ngày"
                    min={fromDate || undefined}
                    value={toDate}
                    onChange={e => { setToDate(e.target.value); setPage(1); }}
                    className={inputCls}
                  />
                </label>

                <label className="block text-[11px] font-semibold text-slate-600">
                  Thứ tự thời gian
                  <SelectText
                    aria-label="Sắp xếp thời gian"
                    className={selectCls}
                    value={sortDirection}
                    onChange={val => { setSortDirection(val as 'asc' | 'desc'); setPage(1); }}
                  >
                    <option value="desc">Mới nhất trước</option>
                    <option value="asc">Cũ nhất trước</option>
                  </SelectText>
                </label>
              </div>

              {vehiclesError ? <p role="alert" className="text-xs font-medium text-rose-700">{vehiclesError}</p>
                : vehiclesLoading ? <p role="status" className="text-xs text-slate-600">Đang tải danh sách xe…</p>
                : vehicleId && !selectedVehicle ? <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">Xe không có trong phạm vi đang lọc. Chọn lại Khu liên hợp hoặc đặt lại bộ lọc.</p>
                : vehicles.length === 0 ? <p role="status" className="text-xs text-slate-600">Không có xe trong phạm vi đang lọc.</p>
                : null}
            </section>

            {!vehiclesLoading && !selectedVehicle && filteredVehicles.length > 0 && (
              <section aria-label="Danh sách xe chọn nhanh" className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Truck className="h-4 w-4 text-emerald-700" />
                    <h3 className="text-xs font-bold text-slate-800">
                      Chọn xe để xem lịch sử ({filteredVehicles.length} xe)
                    </h3>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      aria-label="Lọc nhanh danh sách xe"
                      value={vehicleQuickSearch}
                      onChange={e => { setVehicleQuickSearch(e.target.value); setVehicleListPage(1); }}
                      placeholder="Lọc nhanh mã xe, biển số..."
                      className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                {/* Desktop table */}
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-bold uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Mã xe</th>
                        <th className="px-4 py-2.5">Biển số</th>
                        <th className="px-4 py-2.5">Tên xe / Dòng xe</th>
                        <th className="px-4 py-2.5">Đơn vị</th>
                        <th className="px-4 py-2.5">Nhóm</th>
                        <th className="px-4 py-2.5">Trạng thái</th>
                        <th className="px-4 py-2.5 text-center">Tác vụ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleVehicles.map(v => {
                        const statusInfo = vehicleOperatingMeta(v);
                        const groupLabel = FLEET_GROUP_META.find(g => g.code === v.assetGroup)?.name || v.vehicleCategory || '—';
                        return (
                          <tr
                            key={v.id}
                            onClick={() => chooseVehicle(String(profileId(v)))}
                            className="cursor-pointer transition-colors hover:bg-emerald-50/40"
                          >
                            <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{v.internalCode}</td>
                            <td className="px-4 py-2.5 font-mono text-slate-700">{v.plateNumber || '—'}</td>
                            <td className="px-4 py-2.5 font-medium text-slate-800">{v.brandModel || v.name || '—'}</td>
                            <td className="px-4 py-2.5 text-slate-600">{v.teamUnit || 'Chưa phân bổ'}</td>
                            <td className="px-4 py-2.5 text-slate-600">{groupLabel}</td>
                            <td className="px-4 py-2.5">
                              <Badge variant={statusInfo.variant} size="sm">{statusInfo.label}</Badge>
                            </td>
                            <td className="px-4 py-2.5 text-center">
                              <button
                                type="button"
                                onClick={e => { e.stopPropagation(); chooseVehicle(String(profileId(v))); }}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                Xem lịch sử
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="divide-y divide-slate-100 sm:hidden">
                  {visibleVehicles.map(v => {
                    const statusInfo = vehicleOperatingMeta(v);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => chooseVehicle(String(profileId(v)))}
                        className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-emerald-50/40"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-slate-900">{v.internalCode}</span>
                            {v.plateNumber && v.plateNumber !== 'Chưa gắn biển' && (
                              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                                {v.plateNumber}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs font-medium text-slate-800">{v.brandModel || v.name}</p>
                          <p className="text-[11px] text-slate-500">{v.teamUnit || 'Chưa phân bổ'}</p>
                        </div>
                        <Badge variant={statusInfo.variant} size="sm">{statusInfo.label}</Badge>
                      </button>
                    );
                  })}
                </div>

                {totalVehiclePages > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-2.5 text-xs text-slate-600">
                    <span>Trang {safeVehiclePage} / {totalVehiclePages}</span>
                    <div className="flex items-center gap-1.5">
                      <Button variant="outline" size="sm" disabled={safeVehiclePage <= 1} onClick={() => setVehicleListPage(p => Math.max(1, p - 1))}>
                        Trước
                      </Button>
                      <Button variant="outline" size="sm" disabled={safeVehiclePage >= totalVehiclePages} onClick={() => setVehicleListPage(p => Math.min(totalVehiclePages, p + 1))}>
                        Sau
                      </Button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {!vehiclesLoading && !selectedVehicle && vehicles.length > 0 && filteredVehicles.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center">
                <p className="text-sm font-semibold text-slate-700">Không có xe nào khớp với bộ lọc đang chọn</p>
                <p className="mt-1 text-xs text-slate-500">Thử thay đổi Khu liên hợp, Đơn vị, Nhóm xe hoặc đặt lại bộ lọc.</p>
                <div className="mt-3">
                  <Button type="button" variant="outline" size="sm" onClick={resetSingleFilters}>Đặt lại bộ lọc</Button>
                </div>
              </div>
            )}

            {selectedVehicle && (() => {
              const statusInfo = vehicleOperatingMeta(selectedVehicle);
              const groupLabel = FLEET_GROUP_META.find(g => g.code === selectedVehicle.assetGroup)?.name || selectedVehicle.vehicleCategory;
              return (
                <section aria-label="Thông tin xe đang xem" className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 sm:p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">{selectedVehicle.internalCode}</span>
                        {selectedVehicle.plateNumber && selectedVehicle.plateNumber !== 'Chưa gắn biển' && (
                          <span className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                            {selectedVehicle.plateNumber}
                          </span>
                        )}
                        <Badge variant={statusInfo.variant} size="sm">{statusInfo.label}</Badge>
                      </div>
                      <p className="text-xs font-semibold text-slate-800">
                        {selectedVehicle.brandModel} <span className="font-normal text-slate-500">· {groupLabel}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5 text-slate-400" />
                          {selectedVehicle.complexCode || '—'} · {selectedVehicle.teamUnit || 'Chưa phân bổ'}
                        </span>
                        {selectedVehicle.currentLocationName && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            {selectedVehicle.currentLocationName}
                          </span>
                        )}
                        {selectedVehicle.managerName && (
                          <span className="inline-flex items-center gap-1">
                            <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                            {selectedVehicle.managerName}
                          </span>
                        )}
                      </div>
                    </div>
                    <Link
                      to={`/doi-xe/ho-so-xe?assetId=${profileId(selectedVehicle)}`}
                      className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      <span>Mở hồ sơ xe</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </section>
              );
            })()}
          </div>
        );
      })()}

      {!singleVehicle && (vehicleId ? <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold">Lý lịch xe {eventsList[0]?.vehicleCode || `#${vehicleId}`}</span>
        <Button variant="outline" size="sm" onClick={() => { setSearchTerm(''); setPage(1); setParams({}); }}>Xem tất cả xe</Button>
      </div> : <FilterBar
        searchPlaceholder="Tìm kiếm mã xe, biển số, mã phiếu, tài xế..."
      />)}
      {(!singleVehicle || (!vehiclesLoading && !!selectedVehicle)) && <>
      <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="outline"
            size="md"
            icon={<Download className="w-4 h-4" />}
            onClick={handleExportCSV}
            disabled={loading || eventsList.length === 0}
          >
            Xuất sổ lý lịch
          </Button>
          {!singleVehicle && <Button
            variant="primary"
            size="md"
            icon={<Search className="w-4 h-4" />}
            onClick={() => setShowLookupModal(true)}
          >
            Tra cứu số VIN / Xe
          </Button>}
        </div>

      <KPIGrid cols={3}>
        <StatCard
          label="Tổng sự kiện biến động"
          value={`${stats.totalEvents} sự kiện`}
          subValue="Toàn bộ lịch sử phương tiện"
          icon={<Clock className="w-5 h-5" />}
          iconBgColor="bg-emerald-50"
          iconColor="text-primary"
        />
        <StatCard
          label="Bảo dưỡng & Sửa chữa"
          value={`${stats.btsCount} lượt`}
          subValue="Phiếu xưởng BTSC & BDC"
          icon={<ArrowRightLeft className="w-5 h-5" />}
          iconBgColor="bg-rose-50"
          iconColor="text-rose-600"
        />
        <StatCard
          label="Lịch sử người lái"
          value={`${stats.driverCount} lượt`}
          subValue="Biên bản giao quyền điều khiển"
          icon={<UserCheck className="w-5 h-5" />}
          iconBgColor="bg-sky-50"
          iconColor="text-sky-600"
        />
      </KPIGrid>

      {/* Type Filter Buttons & View Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-2">
        {/* Filter categories */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL', label: 'Tất cả', count: stats.totalEvents },
            { id: 'bts', label: 'Bảo dưỡng BTSC', count: stats.btsCount },
            { id: 'driver', label: 'Lịch sử người lái', count: stats.driverCount },
            { id: 'delivery', label: 'Bàn giao & Phân bổ', count: stats.deliveryCount },
            { id: 'diary', label: 'Nhật ký & Ngoại lệ', count: stats.diaryCount || 0 },
            { id: 'alert', label: 'Cảnh báo', count: stats.alertCount || 0 },
          ].map((cat) => (
            <button
              key={cat.id}
              onClick={() => {
                setSelectedTypeFilter(cat.id);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                selectedTypeFilter === cat.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full font-bold ${
                  selectedTypeFilter === cat.id
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {cat.count}
              </span>
            </button>
          ))}
        </div>

        {/* View Switcher: Timeline vs Table */}
        <div className="flex items-center gap-1.5 self-end sm:self-auto">
          <button
            onClick={() => setActiveTab('timeline')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'timeline'
                ? 'bg-primary text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Dòng Thời Gian (Timeline)
          </button>
          <button
            onClick={() => setActiveTab('table')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'table'
                ? 'bg-primary text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Bảng Nhật Ký (Table)
          </button>
        </div>
      </div>

      {/* Loading state */}
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
      {loading && (
        <div className="bg-white rounded-2xl p-12 border border-slate-200 shadow-card text-center">
          <Loader2 className="w-8 h-8 mx-auto animate-spin text-primary" />
          <p className="text-xs font-bold text-slate-600 mt-2">Đang truy vấn lịch sử biến động từ CSDL...</p>
        </div>
      )}

      {/* TIMELINE VIEW */}
      {!loading && !error && activeTab === 'timeline' && (
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-card">
          {eventsList.length === 0 ? (
            <div className="text-center py-12 text-slate-400">
              <Clock className="w-12 h-12 mx-auto mb-3 opacity-40 text-slate-400" />
              <p className="text-sm font-bold text-slate-600">Không tìm thấy sự kiện biến động nào phù hợp</p>
              <p className="text-xs text-slate-400 mt-1">Vui lòng kiểm tra lại bộ lọc Khu liên hợp hoặc từ khóa tìm kiếm.</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="relative border-l-2 border-primary/40 pl-6 space-y-5 ml-3">
                {eventsList.map((event) => {
                  const badgeColorClass =
                    (event.badgeType === 'bts' || event.badgeType === 'alert')
                      ? 'border-rose-300 text-rose-700 bg-rose-50'
                      : event.badgeType === 'driver'
                      ? 'border-sky-300 text-sky-700 bg-sky-50'
                      : 'border-emerald-300 text-emerald-700 bg-emerald-50';

                  const badgeLabel = eventLabels[event.badgeType];

                  return (
                    <div key={event.id} className="relative group">
                      {/* Dot Icon */}
                      <div className="absolute -left-[31px] top-1.5 w-4 h-4 rounded-full bg-white border-4 border-primary group-hover:scale-125 transition-transform" />

                      <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/90 group-hover:border-primary/50 group-hover:bg-emerald-50/30 transition-all">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-700 bg-white border border-slate-200 rounded px-1.5 py-0.5">
                              {event.code || event.id}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${badgeColorClass}`}>
                              {badgeLabel}
                            </span>
                            <h3 className="font-extrabold text-sm text-slate-900 group-hover:text-primary transition-colors">
                              {event.title}
                            </h3>
                          </div>
                          <button
                            onClick={() => setSelectedEvent(event)}
                            className="text-xs font-bold text-primary hover:underline self-start sm:self-auto flex items-center gap-1"
                          >
                            <span>{event.actionText}</span>
                            <span>→</span>
                          </button>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed mb-2.5">
                          {event.description}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 text-[11px] text-slate-500">
                          <div className="flex items-center gap-1.5 font-medium">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            <span>{event.meta}</span>
                          </div>
                          {event.vehicleCode && (
                            <div className="flex items-center gap-2 font-mono">
                              <span className="font-bold text-slate-700">{event.vehicleName || event.vehicleCode}</span>
                              {event.plate && (
                                <span className="bg-white border border-slate-200 rounded px-1.5 py-0.2 text-slate-600 font-semibold">
                                  {event.plate}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Timeline Pagination */}
              {(
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-200 text-xs text-slate-600">
                  <span>
                    Hiển thị <b>{(page - 1) * pageSize + 1}</b> - <b>{Math.min(page * pageSize, totalCount)}</b> trên <b>{totalCount}</b> sự kiện
                  </span>
                  <PageSizeSelect value={pageSize} disabled={loading} onChange={size => { setPageSize(size); setPage(1); }} />
                  <div className="flex flex-wrap items-center justify-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<ChevronLeft className="w-4 h-4" />}
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Trang trước
                    </Button>
                    <span className="px-3 font-bold text-slate-800">
                      Trang {page} / {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Trang sau
                      <ChevronRight className="w-4 h-4 ml-1 inline" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TABLE VIEW */}
      {!loading && !error && activeTab === 'table' && (
        <DataTable
          title="Nhật Ký Biến Động Lý Lịch Phương Tiện"
          subtitle={`Dữ liệu lưu vết lịch sử vận hành thực tế từ cơ sở dữ liệu (${totalCount} bản ghi)`}
          columns={columns}
          data={eventsList}
          pageSize={pageSize}
          serverSide sortDirection={sortDirection} onSortDirectionChange={setSortDirection} controlledPage={page} totalItems={totalCount} onPageChange={setPage}
          onPageSizeChange={size => { setPageSize(size); setPage(1); }}
          showSearch={false}
          showExport={false}
          actions={
            <span className="inline-flex rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-800">
              {totalCount} sự kiện
            </span>
          }
        />
      )}

      </>}

      {/* Detail Modal */}
      {selectedEvent && (!singleVehicle || !vehiclesLoading && selectedVehicle) && (
        <Modal
          isOpen={!!selectedEvent}
          onClose={() => setSelectedEvent(null)}
          title={`Hồ Sơ Chứng Từ: ${selectedEvent.code || selectedEvent.id}`}
          subtitle={selectedEvent.title}
          size="md"
          footer={
            <Button variant="primary" size="sm" onClick={() => setSelectedEvent(null)}>
              Đóng
            </Button>
          }
        >
          <div className="space-y-4 text-xs text-slate-700">
            {/* Header meta badges */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-slate-800 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-md">
                  {selectedEvent.code || selectedEvent.id}
                </span>
                {selectedEvent.badgeType === 'bts' && <Badge variant="red">Bảo dưỡng BTSC</Badge>}
                {selectedEvent.badgeType === 'driver' && <Badge variant="blue">Đổi tài xế</Badge>}
                {selectedEvent.badgeType === 'delivery' && <Badge variant="green">Bàn giao & Phân bổ</Badge>}
                {selectedEvent.badgeType === 'diary' && <Badge variant="blue">Nhật ký & Ngoại lệ</Badge>}
                {selectedEvent.badgeType === 'alert' && <Badge variant="red">Cảnh báo</Badge>}
              </div>
              <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                Bản ghi hệ thống
              </span>
            </div>

            <DetailSection title="Thông tin phương tiện & Thời gian" columns={2}>
              <DetailField label="Phương tiện" value={selectedEvent.vehicleName || selectedEvent.vehicleCode || 'Chưa định danh'} />
              <DetailField label="Mã xe" value={selectedEvent.vehicleCode || '—'} mono />
              <DetailField label="Biển số" value={selectedEvent.plate || 'Chưa có biển số'} mono />
              <DetailField label="Khu liên hợp" value={selectedEvent.complexCode || 'Chưa ghi nhận'} />
              <DetailField
                label="Thời gian & Đơn vị thực hiện"
                value={
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>{selectedEvent.createdAt ? new Date(selectedEvent.createdAt).toLocaleString('vi-VN') : 'Chưa ghi nhận thời gian'} · {selectedEvent.meta}</span>
                  </span>
                }
                className="sm:col-span-2"
              />
            </DetailSection>

            <DetailSection title="Nội dung chi tiết sự kiện" columns={2}>
              <DetailField label="Diễn biến" value={<span className="whitespace-pre-wrap">{selectedEvent.description}</span>} className="sm:col-span-2" />
            </DetailSection>

            {(selectedEvent.before != null || selectedEvent.after != null) && (
              <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
                {selectedEvent.before != null && <details><summary className="cursor-pointer font-semibold text-slate-700">Trước thay đổi</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap rounded-lg bg-white p-2.5 border border-slate-200">{JSON.stringify(selectedEvent.before, null, 2)}</pre></details>}
                {selectedEvent.after != null && <details><summary className="cursor-pointer font-semibold text-slate-700">Sau thay đổi</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap rounded-lg bg-white p-2.5 border border-slate-200">{JSON.stringify(selectedEvent.after, null, 2)}</pre></details>}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Tra cứu số VIN / Biển số Modal */}
      <Modal
        isOpen={showLookupModal}
        onClose={() => setShowLookupModal(false)}
        title="Tra Cứu Sổ Lý Lịch Theo Mã Xe / Biển Số"
        subtitle="Truy xuất dữ liệu lịch sử phương tiện từ hệ thống cơ sở dữ liệu thực tế"
        size="md"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowLookupModal(false)}>
              Hủy
            </Button>
            <Button variant="primary" size="sm" onClick={handleVinLookupSubmit}>
              Tra Cứu Ngay
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="font-bold text-slate-700 block mb-1">
              Nhập mã phương tiện, biển số hoặc từ khóa:
            </label>
            <input
              type="text"
              value={vinLookupInput}
              onChange={(e) => setVinLookupInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleVinLookupSubmit();
              }}
              placeholder="Ví dụ: CHT-MDA-002, 6140B, hoặc tên xe..."
              className="w-full p-2.5 border border-slate-300 rounded-xl bg-slate-50 font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary"
              autoFocus
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
