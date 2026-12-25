import { httpsLinkError } from '../../utils/documentLinks';
import { GpsLiveStatus } from '../gps/GpsLiveStatus';
import { ExcelFileButton } from '../../components/common/ExcelFileButton';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { VehicleFuelHistory } from '../../components/fleet/VehicleFuelHistory';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { vehicleStatusName } from '../../store/useFleetStatusCatalog';
import { useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { fleetOperatingLabels } from '../../utils/fleetSummary';
import { fuelQuotaForMeter } from '../../../../backend/src/common/utils/fuel-quota-meter';
import { SelectText } from '../../components/common/SelectText';
import { PageSizeSelect } from '../../components/data-display/PageSizeSelect';
import { fleetGroups } from '../../config/fleetCatalogs';
import { RentalFields } from '../../components/fleet/RentalFields';
import { VehicleMaintenanceStandards } from '../../components/fleet/VehicleMaintenanceStandards';
import { FLEET_MAINTENANCE_STANDARDS_ENABLED } from '../../../../backend/src/permissions/permission-catalog';
import { fleetProfileTechnicalStatus } from '../../store/useFleetStatusCatalog';
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { AdvanceExcelExport, ExcelExportButton } from '../../components/common/ExcelExportButton';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect, SelectOption } from '../../components/common/SearchableSelect';
import { EditVehicleModal } from '../../components/fleet/EditVehicleModal';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { apiClient, apiService } from '../../api/client';
import { FleetTransferHistory } from '../../components/fleet/FleetTransferHistory';
import { FLEET_ATTRIBUTE_CATALOGS } from '../../config/fleetAttributeCatalogs';
import { ASSET_CODE_LABEL, assetCodeDisplay, RECEPTION_CONDITION_LABEL, receptionConditionLabel, vehicleCondition } from '../../utils/fleetReception';
import { fleetProfileStatus, PROFILE_STATUS_LABEL } from '../../utils/ownershipCatalog';
import { catalogsApi } from '../../api/catalogsApi';
import { importVehicleProfiles } from '../../utils/fleetAssetImport';
import { useManagementFilterCatalog } from '../../hooks/useManagementFilterCatalog';

import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import type { CatalogItem } from '../../data/catalogData';
import { AlertItem, useAppStore } from '../../store/useAppStore';
import { ALERT_PURPOSE_LABELS, groupAlertPurposes } from '../../utils/alertNavigation';
import { VehicleFilterOptions, VehicleProfile, VehicleStatistics } from '../../types';
import {
  AlertTriangle,
  Boxes,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Edit,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Gauge,
  Info,
  Layers,
  MapPin,
  RadioTower,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Table,
  Tractor,
  Truck,
  WifiOff,
  Wrench,
  X,
  Image as ImageIcon,
  Tag,
  Calendar,
  Bell,
  History,
  Fuel,
  ShieldCheck,
  RotateCcw,
  UserCheck,
  Users,
  HelpCircle,
  Phone,
  Plus,
} from 'lucide-react';

type DetailTab = 'identity' | 'technical' | 'fuel' | 'assignment' | 'maintenance' | 'alerts' | 'management' | 'gps' | 'transfers' | 'inspection';

function VehicleAlertSection({ title, alerts }: { title: string; alerts: AlertItem[] }) {
  const [expanded, setExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(10);
  const visibleAlerts = alerts.slice(0, visibleCount);
  const remaining = alerts.length - visibleAlerts.length;

  return (
    <section aria-label={title} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(prev => !prev)}
        className={`flex w-full items-center justify-between gap-2 bg-slate-50/80 px-3 py-2 text-left transition-colors hover:bg-slate-100/80 cursor-pointer ${
          expanded ? 'border-b border-slate-100' : ''
        }`}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          )}
          <h4 className="truncate text-[11px] font-bold text-slate-700">{title}</h4>
        </span>
        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
          {alerts.length}
        </span>
      </button>
      {expanded && (
        <>
          <ul className="divide-y divide-slate-100">
            {visibleAlerts.map(alert => (
              <li
                key={alert.id}
                className={`break-words border-l-2 px-3 py-1.5 ${
                  alert.severity === 'CRITICAL'
                    ? 'border-l-rose-500 bg-rose-50/50 text-rose-900'
                    : alert.severity === 'WARNING'
                      ? 'border-l-amber-500 bg-amber-50/50 text-amber-950'
                      : 'border-l-slate-300 bg-white text-slate-700'
                }`}
              >
                <p className="text-xs font-semibold leading-snug">{alert.title}</p>
                {alert.message && alert.message !== 'None' && (
                  <p className="mt-0.5 text-[11px] leading-snug opacity-90">{alert.message}</p>
                )}
              </li>
            ))}
          </ul>
          {(remaining > 0 || visibleCount > 10) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-3 py-1.5 text-[11px]">
              <span className="text-slate-500">
                Đang hiện {visibleAlerts.length}/{alerts.length} dòng
              </span>
              <div className="flex items-center gap-2">
                {visibleCount > 10 && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount(10)}
                    className="font-semibold text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                  >
                    Thu gọn
                  </button>
                )}
                {remaining > 0 && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount(prev => prev + 10)}
                    className="font-semibold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                  >
                    Xem thêm {Math.min(10, remaining)} dòng
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
type TableViewMode = 'excel_23' | 'compact';

const ALL = 'ALL';



const GROUP_META = {
  MAY_CONG_TRINH: {
    label: 'Máy công trình',
    icon: Tractor,
    iconClass: 'bg-orange-50 text-orange-700 border-orange-200',
    selectedClass: 'border-orange-400 bg-orange-50/80 ring-orange-200',
    barClass: 'bg-orange-500',
  },
  MAY_NONG_NGHIEP: {
    label: 'Máy nông nghiệp',
    icon: Layers,
    iconClass: 'bg-lime-50 text-lime-700 border-lime-200',
    selectedClass: 'border-lime-400 bg-lime-50/80 ring-lime-200',
    barClass: 'bg-lime-500',
  },
  XE_VAN_TAI_CONG_VU: {
    label: 'Vận tải & công vụ',
    icon: Truck,
    iconClass: 'bg-sky-50 text-sky-700 border-sky-200',
    selectedClass: 'border-sky-400 bg-sky-50/80 ring-sky-200',
    barClass: 'bg-sky-500',
  },
} as const;


const EMPTY_FILTER_OPTIONS: VehicleFilterOptions = {
  complexes: [], regions: [], assignedUnits: [], assetGroups: [], vehicleTypes: [],
  manufacturers: [], models: [], origins: [], manufactureYears: [], statuses: [], alertTiers: [],
};

const displayValue = (value?: React.ReactNode) => {
  if (value === null || value === undefined || value === '') return '—';
  return value;
};

const formatQuota = (vehicle: VehicleProfile) => {
  const hour=fuelQuotaForMeter(vehicle,'HOURS'),km=fuelQuotaForMeter(vehicle,'KM');
  const values=[hour!=null?hour.toLocaleString('vi-VN')+' Lít/h':'',km!=null?km.toLocaleString('vi-VN')+' Lít/km':''].filter(Boolean);
  if(values.length)return values.join(' · ');
  const rate = vehicle.effectiveFuelQuotaRate ?? vehicle.fuelQuotaRate;
  const quotaUnit = vehicle.effectiveFuelQuotaUnit ?? vehicle.fuelQuotaUnit;
  return quotaUnit==='L_PER_HA'&&rate!=null ? `${rate.toLocaleString('vi-VN')} Lít/ha` : '—';
};

const statusMeta = (vehicle: VehicleProfile) => {
  if (vehicle.isLiquidated) {
    return { label: 'Đã loại biên / Thanh lý', variant: 'gray' as const, badgeClass: 'bg-slate-200 text-slate-800 border-slate-400' };
  }
  const s = vehicle.status as string;
  if (s === 'inactive' || s === 'TAM_DUNG' || s === 'NGUNG_HOAT_DONG') {
    return { label: fleetOperatingLabels.PAUSED, variant: 'gray' as const, badgeClass: 'bg-slate-100 text-slate-700 border-slate-300' };
  }
  if (vehicle.dailyWorkUntil && Date.parse(vehicle.dailyWorkUntil) > Date.now()) return { label: fleetOperatingLabels.ACTIVE, variant: 'green' as const, badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (s === 'workshop' || s === 'DANG_XU_LY_XUONG') return { label: fleetProfileTechnicalStatus.DANG_XU_LY_XUONG, variant: 'purple' as const, badgeClass: 'bg-purple-50 text-purple-700 border-purple-200' };
  if (s === 'maintenance' || s === 'BAO_DUONG') return { label: fleetProfileTechnicalStatus.BAO_DUONG, variant: 'amber' as const, badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' };
  if (s === 'repair' || s === 'SUA_CHUA') return { label: fleetProfileTechnicalStatus.SUA_CHUA, variant: 'red' as const, badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
  return { label: fleetOperatingLabels.READY, variant: 'gray' as const, badgeClass: 'bg-slate-50 text-slate-700 border-slate-200' };
};

interface VehiclesPageProps {
  groups?: CatalogItem[];
  defaultOwnership?: string;
  assetScope?: 'FLEET' | 'OTHER';
  profileOnly?: boolean;
  profileId?: number;
  profileAction?: 'view' | 'edit' | 'create';
  onProfileClose?: () => void;
  onProfileSaved?: () => void;
}

export const VehiclesPage: React.FC<VehiclesPageProps> = ({ groups = [], assetScope = 'FLEET', profileOnly = false, profileId, profileAction = 'view', onProfileClose, onProfileSaved, defaultOwnership }) => {
  usePermissions();
  const statusNames = useFleetStatusCatalog(state => state.names);
  const isOtherAssets = assetScope === 'OTHER';
  const isAssignable = !isOtherAssets;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const categoryParam = searchParams.get('category');
  const unitParam = searchParams.get('unit');

  const [selectedVehicle, setSelectedVehicle] = useState<VehicleProfile | null>(null);
  const [editingVehicle, setEditingVehicle] = useState<VehicleProfile | null>(null);
  const [isCreatingVehicle, setIsCreatingVehicle] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>('identity');
  const [maintenanceProfile, setMaintenanceProfile] = useState<any>(null);
  const vehicleAlertGroups = useMemo(() => groupAlertPurposes((maintenanceProfile?.alerts ?? []).filter((alert: { sourceType?: string }) =>
    FLEET_MAINTENANCE_STANDARDS_ENABLED || alert.sourceType !== 'MaintenanceOccurrence')), [maintenanceProfile]);
  const [showImagePreview, setShowImagePreview] = useState<string | null>(null);
  const viewVehicleImage = (url?: string | null) => {
    if (!url) return;
    if (!httpsLinkError(url)) window.open(url, '_blank', 'noopener,noreferrer');
    else setShowImagePreview(url);
  };

  const [tableViewMode, setTableViewMode] = useState<TableViewMode>('excel_23');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [vehicles, setVehicles] = useState<VehicleProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadMessage, setLoadMessage] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [filterOptions, setFilterOptions] = useState<VehicleFilterOptions>(EMPTY_FILTER_OPTIONS);
  const [fleetStats, setFleetStats] = useState<VehicleStatistics | null>(null);
  const [otherAssetCounts, setOtherAssetCounts] = useState({ machines: 0, equipment: 0 });
  useEffect(() => {
    const assetId = profileOnly ? profileId : Number(searchParams.get('assetId'));
    if (profileOnly && profileAction === 'create') { setIsCreatingVehicle(true); return; }
    if (!Number.isInteger(assetId) || assetId < 1) return;
    let active = true;
    apiService.getVehicleProfile(assetId).then((vehicle) => { if (active) { if (profileAction === 'edit') setEditingVehicle(vehicle); else openVehicle(vehicle); } }).catch(() => { if (active) setLoadMessage('Không mở được hồ sơ Xe/MMTB.'); });
    return () => { active = false; };
  }, [searchParams, profileOnly, profileId, profileAction]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 30, totalPages: 1 });

  // Database-driven regions


  // Global KLH & Region from Header Filter
  const globalKLH = useAppStore((state) => state.selectedKLH);
  const globalRegion = useAppStore((state) => state.selectedRegion);
  const isAreaManager = useAppStore((state) => state.currentUser?.role === 'FARM_MANAGER');

  // Filter state is sent to MySQL through GET /api/vehicles.
  const [selectedComplex, setSelectedComplex] = useState(globalKLH || ALL);
  const [selectedRegion, setSelectedRegion] = useState(globalRegion || ALL);

  useEffect(() => {
    if (globalKLH !== undefined) {
      setSelectedComplex(globalKLH);
      setSelectedRegion(globalRegion || ALL);
      setSelectedUnit(ALL);
      setPage(1);
    }
  }, [globalKLH]);

  useEffect(() => {
    if (globalRegion !== undefined) {
      setSelectedRegion(globalRegion);
      setPage(1);
    }
  }, [globalRegion]);

  useEffect(() => {
    const handleKlhChanged = (e: any) => {
      const newKlh = e.detail?.klh || ALL;
      setSelectedComplex(newKlh);
      setSelectedRegion(ALL);
      setSelectedUnit(ALL);
      setPage(1);
    };
    const handleRegionChanged = (e: any) => {
      const newRegion = e.detail?.region || ALL;
      setSelectedRegion(newRegion);
      setPage(1);
    };
    window.addEventListener('thaco_klh_changed', handleKlhChanged);
    window.addEventListener('thaco_region_changed', handleRegionChanged);
    return () => {
      window.removeEventListener('thaco_klh_changed', handleKlhChanged);
      window.removeEventListener('thaco_region_changed', handleRegionChanged);
    };
  }, []);
  const [selectedGroup, setSelectedGroup] = useState(searchParams.get('group') || ALL);
  const [selectedCategory, setSelectedCategory] = useState(categoryParam || ALL);
  const [selectedStatus, setSelectedStatus] = useState(ALL);
  const [selectedUnit, setSelectedUnit] = useState(unitParam || ALL);
  const [selectedLocation, setSelectedLocation] = useState(ALL);
  const [selectedManufacturer, setSelectedManufacturer] = useState(searchParams.get('manufacturer') || ALL);
  const [selectedModel, setSelectedModel] = useState(searchParams.get('model') || ALL);
  const [selectedOrigin, setSelectedOrigin] = useState(searchParams.get('origin') || ALL);
  const [selectedYear, setSelectedYear] = useState(ALL);
  const [selectedAlertTier, setSelectedAlertTier] = useState(ALL);
  const [selectedManager, setSelectedManager] = useState(ALL);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterUnassignedDriver, setFilterUnassignedDriver] = useState(false);
  const [filterHasGps, setFilterHasGps] = useState<'ALL' | 'YES' | 'NO'>('ALL');
  const { units: managementFilterUnits, managers: managementFilterManagers } = useManagementFilterCatalog(
    selectedComplex !== ALL ? selectedComplex : undefined,
  );
  const selectedManagementUnitId = selectedUnit !== ALL && selectedUnit !== '__UNASSIGNED__'
    ? Number(selectedUnit)
    : undefined;
  const unitFilterParams = Number.isInteger(selectedManagementUnitId) && Number(selectedManagementUnitId) > 0
    ? { managementUnitId: selectedManagementUnitId }
    : selectedUnit !== ALL ? { assignedUnitCode: selectedUnit } : {};

  const loadVehicles = async () => {
    if (profileOnly) return;
    setLoading(true);
    setLoadMessage('');
    try {
      const response = await apiService.getVehiclesPage({
        page,
        limit: pageSize,
        search: debouncedSearch || undefined,
        complexCode: selectedComplex !== ALL ? selectedComplex : undefined,
        regionCode: selectedRegion !== ALL ? selectedRegion : undefined,
        ...unitFilterParams,
        currentLocationName: selectedLocation !== ALL ? selectedLocation : undefined,
        assetGroup: selectedGroup !== ALL ? selectedGroup : undefined,
        vehicleTypeCode: selectedCategory !== ALL ? selectedCategory : undefined,
        manufacturer: selectedManufacturer !== ALL ? selectedManufacturer : undefined,
        modelName: selectedModel !== ALL ? selectedModel : undefined,
        origin: selectedOrigin !== ALL ? selectedOrigin : undefined,
        manufactureYear: selectedYear === '__UNASSIGNED__' ? -1 : (selectedYear !== ALL ? Number(selectedYear) : undefined),
        status: selectedStatus !== ALL ? selectedStatus : undefined,
        alertTier: selectedAlertTier !== ALL ? selectedAlertTier : undefined,
        managerUserId: selectedManager === '__UNASSIGNED__' ? -1 : (selectedManager !== ALL ? Number(selectedManager) : undefined),
        isAssignable,
        hasDriver: (filterUnassignedDriver || selectedManager === '__UNASSIGNED__') ? false : undefined,
        hasGps: filterHasGps === 'YES' ? true : filterHasGps === 'NO' ? false : undefined,
      });
      setVehicles(response.items);
      setPagination(response.pagination);
      if (response.items.length > 0) {
        const currentAlert = useAppStore.getState().headerAlert;
        if (currentAlert?.message?.includes('bộ lọc')) {
          useAppStore.getState().setHeaderAlert(null);
        }
      } else {
        useAppStore.getState().setHeaderAlert({
          type: 'warning',
          message: isOtherAssets ? 'Không có tài sản khác nào phù hợp bộ lọc hiện tại.' : 'Không có xe cơ giới nào phù hợp bộ lọc hiện tại.',
        });
      }
    } catch (error) {
      setVehicles([]);
      setPagination({ total: 0, page: 1, limit: 30, totalPages: 1 });
      setLoadMessage('Không kết nối được API đội xe hoặc chưa có dữ liệu.');
      useAppStore.getState().setHeaderAlert({
        type: 'error',
        message: 'Lỗi kết nối máy chủ khi tải danh sách xe máy thiết bị.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (profileOnly) return;
    void apiService
      .getVehicleStatistics({
        assetGroup: selectedGroup !== ALL ? selectedGroup : undefined,
        complexCode: selectedComplex !== ALL ? selectedComplex : undefined,
        regionCode: selectedRegion !== ALL ? selectedRegion : undefined,
        ...unitFilterParams,
        managerUserId: selectedManager === '__UNASSIGNED__' ? -1 : (selectedManager !== ALL ? Number(selectedManager) : undefined),
        isAssignable,
      })
      .then(setFleetStats)
      .catch(() => setLoadMessage('Không tải được metadata bộ lọc từ database.'));
  }, [selectedGroup, selectedComplex, selectedRegion, selectedUnit, selectedManager, isOtherAssets]);

  useEffect(() => {
    if (isOtherAssets || profileOnly) return;
    const complexCode = selectedComplex !== ALL ? selectedComplex : undefined;
    void Promise.all([
      apiService.getVehicleStatistics({ isAssignable: false, complexCode }),
      apiService.getImplementStatistics({ assetScope: 'OTHER', unit: complexCode }),
    ]).then(([machineStats, equipmentStats]) => {
      setOtherAssetCounts({
        machines: Number(machineStats?.totalVehicles || 0),
        equipment: Number(equipmentStats?.totalImplements || 0),
      });
    }).catch(() => setOtherAssetCounts({ machines: 0, equipment: 0 }));
  }, [isOtherAssets, selectedComplex]);

  useEffect(() => {
    if (profileOnly) return;
    void apiService
      .getVehicleFilterOptions({
        complexCode: selectedComplex !== ALL ? selectedComplex : undefined,
        regionCode: selectedRegion !== ALL ? selectedRegion : undefined,
        ...unitFilterParams,
        currentLocationName: selectedLocation !== ALL ? selectedLocation : undefined,
        assetGroup: selectedGroup !== ALL ? selectedGroup : undefined,
        vehicleTypeCode: selectedCategory !== ALL ? selectedCategory : undefined,
        manufacturer: selectedManufacturer !== ALL ? selectedManufacturer : undefined,
        modelName: selectedModel !== ALL ? selectedModel : undefined,
        origin: selectedOrigin !== ALL ? selectedOrigin : undefined,
        manufactureYear: selectedYear === '__UNASSIGNED__' ? -1 : (selectedYear !== ALL ? Number(selectedYear) : undefined),
        status: selectedStatus !== ALL ? selectedStatus : undefined,
        alertTier: selectedAlertTier !== ALL ? selectedAlertTier : undefined,
        managerUserId: selectedManager === '__UNASSIGNED__' ? -1 : (selectedManager !== ALL ? Number(selectedManager) : undefined),
        isAssignable,
        hasDriver: (filterUnassignedDriver || selectedManager === '__UNASSIGNED__') ? false : undefined,
        hasGps: filterHasGps === 'YES' ? true : filterHasGps === 'NO' ? false : undefined,
      })
      .then(setFilterOptions)
      .catch(() => {});
  }, [
    selectedComplex,
    selectedRegion,
    selectedUnit,
    selectedLocation,
    selectedGroup,
    selectedCategory,
    selectedManufacturer,
    selectedModel,
    selectedOrigin,
    selectedYear,
    selectedStatus,
    selectedAlertTier,
    selectedManager,
    filterUnassignedDriver,
    filterHasGps,
    isOtherAssets,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [
    selectedComplex,
    selectedRegion,
    selectedUnit,
    selectedLocation,
    selectedGroup,
    selectedCategory,
    selectedManufacturer,
    selectedModel,
    selectedOrigin,
    selectedYear,
    selectedStatus,
    selectedAlertTier,
    selectedManager,
    filterUnassignedDriver,
    filterHasGps,
    isOtherAssets,
  ]);

  useEffect(() => {
    void loadVehicles();
  }, [
    page,
    pageSize,
    debouncedSearch,
    selectedComplex,
    selectedRegion,
    selectedUnit,
    selectedLocation,
    selectedGroup,
    selectedCategory,
    selectedManufacturer,
    selectedModel,
    selectedOrigin,
    selectedYear,
    selectedStatus,
    selectedAlertTier,
    selectedManager,
    filterUnassignedDriver,
    filterHasGps,
    isOtherAssets,
  ]);

  // Lắng nghe sự kiện làm mới từ nút trên Header
  useEffect(() => {
    const handlePageRefresh = () => {
      void loadVehicles();
    };
    window.addEventListener('thaco_refresh_current_page', handlePageRefresh);
    return () => window.removeEventListener('thaco_refresh_current_page', handlePageRefresh);
  }, [loadVehicles]);

  // Update filter when query param changes
  useEffect(() => {
    if (categoryParam) {
      setSelectedCategory(categoryParam);
      setPage(1);
    }
    if (unitParam) {
      setSelectedUnit(unitParam);
      setPage(1);
    }
  }, [categoryParam, unitParam]);

  const groupOptions = useMemo(() => {
    const targetGroups = fleetGroups(groups.length ? groups : filterOptions.assetGroups.map(code => ({ code, name: code })));
    return targetGroups.map(({ code: key, name }) => {
      const meta = GROUP_META[key as keyof typeof GROUP_META] || GROUP_META.MAY_CONG_TRINH;
      const typeCount = filterOptions.vehicleTypes.filter((item) => item.assetGroup === key).length;
      return { key, ...meta, label: name, description: `${typeCount} loại Xe/MMTB` };
    });
  }, [filterOptions, groups]);

  const groupCounts = useMemo(() => {
    const isFiltered =
      selectedStatus !== ALL ||
      filterUnassignedDriver ||
      filterHasGps !== 'ALL' ||
      selectedUnit === '__UNASSIGNED__';

    if (!isFiltered && fleetStats?.assetGroupCounts) {
      return fleetStats.assetGroupCounts;
    }

    const counts: Record<string, number> = {};
    filterOptions.vehicleTypes.forEach((type) => {
      if (type.assetGroup) counts[type.assetGroup] = (counts[type.assetGroup] || 0) + type.vehicleCount;
    });
    return counts;
  }, [filterOptions, fleetStats, selectedStatus, filterUnassignedDriver, filterHasGps, selectedUnit]);

  const operationalStats = useMemo(() => {
    const total = Number(fleetStats?.totalVehicles ?? pagination.total);
    const active = Number((fleetStats?.running || 0) + (fleetStats?.waitingDispatch || 0) + (fleetStats?.standby || 0));
    const maintenance = Number(fleetStats?.maintenance || 0);
    const damaged = Number(fleetStats?.repair || 0);
    const gpsAttached = Number(fleetStats?.gpsAttached || 0);
    const missing = Number(fleetStats?.unassignedUnit || 0);
    const unassignedDriver = Number(fleetStats?.unassignedDriver || 0);

    return {
      total,
      active,
      maintenance,
      damaged,
      gpsAttached,
      missing,
      unassignedDriver,
      unassignedDriverRatio: `${unassignedDriver.toLocaleString('vi-VN')} xe`,
      unassignedDriverPercent: total > 0 ? `${unassignedDriver}/${total} (${((unassignedDriver / total) * 100).toFixed(1)}%)` : '0/0 (0%)',
      missingRatio: total > 0 ? `${missing}/${total} (${((missing / total) * 100).toFixed(1)}%)` : '0/0 (0%)',
      maintenanceRatio: total > 0 ? `${maintenance}/${total} (${((maintenance / total) * 100).toFixed(1)}%)` : '0/0 (0%)',
      damagedRatio: total > 0 ? `${damaged}/${total} (${((damaged / total) * 100).toFixed(1)}%)` : '0/0 (0%)',
    };
  }, [fleetStats, pagination.total]);

  const categoryOptions = useMemo(() => {
    return filterOptions.vehicleTypes.filter(
      (item) => selectedGroup === ALL || item.assetGroup === selectedGroup,
    );
  }, [filterOptions, selectedGroup]);

  const filteredVehicles = vehicles;

  // Memoized options for SearchableSelect controls
  const unitSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = filterOptions.unassignedCounts?.assignedUnit ?? filterOptions.unitCounts?.['__UNASSIGNED__'];
    if (unassignedCount !== undefined && unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa phân bổ đơn vị (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} xe`,
      });
    }
    managementFilterUnits.forEach((unit) => {
      const count = filterOptions.unitCounts?.[unit.name] ?? 0;
      list.push({ value: String(unit.id), label: unit.name, subLabel: `${count.toLocaleString('vi-VN')} xe` });
    });
    return list;
  }, [managementFilterUnits, filterOptions.unitCounts, filterOptions.unassignedCounts]);

  const locationOptions = useMemo(() => filterOptions.locations || [], [filterOptions.locations]);
  const locationSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = filterOptions.unassignedCounts?.currentLocation ?? filterOptions.locationCounts?.['__UNASSIGNED__'];
    if (unassignedCount !== undefined && unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa có nơi tập kết (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} xe`,
      });
    }
    locationOptions.forEach((loc) => {
      const count = filterOptions.locationCounts?.[loc];
      list.push({ value: loc, label: loc, subLabel: count !== undefined ? `${count.toLocaleString('vi-VN')} xe` : undefined });
    });
    return list;
  }, [locationOptions, filterOptions.locationCounts, filterOptions.unassignedCounts]);

  const categorySelectOptions = useMemo<SelectOption[]>(() => {
    return categoryOptions.map((c) => ({
      value: c.code,
      label: c.name,
      subLabel: `${c.vehicleCount} xe`,
    }));
  }, [categoryOptions]);

  const complexSelectOptions = useMemo<SelectOption[]>(() => {
    return filterOptions.complexes.map((c) => {
      const count = filterOptions.complexCounts?.[c];
      return { value: c, label: c, subLabel: count !== undefined ? `${count} xe` : undefined };
    });
  }, [filterOptions.complexes, filterOptions.complexCounts]);

  const dbRegions = useScopeCatalog('REGION');
  const regionSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = filterOptions.unassignedCounts?.region ?? filterOptions.regionCounts?.['__UNASSIGNED__'];
    if (unassignedCount !== undefined && unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa xác định khu vực (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} xe`,
      });
    }

    const matching = selectedComplex === ALL ? [] : (dbRegions || []).filter((r) => r.status === 'HOAT_DONG' && !r.metadataJson?.retiredBy && r.parentCode === selectedComplex);

    if (matching.length > 0) {
      matching.forEach((r) => {
        const vehicleCode = r.metadataJson?.vehicleRegionCode || r.code;
        const count = filterOptions.regionCounts?.[vehicleCode] ?? (r.name ? filterOptions.regionCounts?.[r.name] : undefined);
        list.push({
          value: vehicleCode,
          label: r.name ? (r.name.includes(r.code) ? r.name : `${r.code} - ${r.name}`) : r.code,
          subLabel: count !== undefined ? `${count.toLocaleString('vi-VN')} xe` : undefined,
        });
      });
      return list;
    }

    filterOptions.regions.forEach((r) => {
      const count = filterOptions.regionCounts?.[r];
      list.push({ value: r, label: r, subLabel: count !== undefined ? `${count.toLocaleString('vi-VN')} xe` : undefined });
    });
    return list;
  }, [dbRegions, selectedComplex, filterOptions.regions, filterOptions.regionCounts, filterOptions.unassignedCounts]);

  const handleSelectComplex = (complex: string) => {
    setSelectedComplex(complex);
    setSelectedRegion(ALL);
    setSelectedUnit(ALL);
    setPage(1);
    useAppStore.getState().setSelectedKLH(complex);
  };

  const manufacturerSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = filterOptions.unassignedCounts?.manufacturer;
    if (unassignedCount !== undefined && unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa có thông tin hãng (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} xe`,
      });
    }
    filterOptions.manufacturers.forEach((mf) => {
      const isObj = typeof mf === 'object' && mf !== null;
      const name = isObj ? (mf as any).name : String(mf);
      const count = isObj && typeof (mf as any).vehicleCount === 'number' ? `${(mf as any).vehicleCount.toLocaleString('vi-VN')} xe` : undefined;
      list.push({ value: name, label: name, subLabel: count });
    });
    return list;
  }, [filterOptions.manufacturers, filterOptions.unassignedCounts]);

  const modelSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = filterOptions.unassignedCounts?.model;
    if (unassignedCount !== undefined && unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa có thông tin model (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} xe`,
      });
    }
    filterOptions.models
      .filter((m) => {
        if (selectedManufacturer === ALL) return true;
        if (typeof m === 'object' && m !== null) {
          const mObj = m as any;
          const matchingMf = filterOptions.manufacturers.find((mf: any) =>
            typeof mf === 'object' && mf !== null && mf.name === selectedManufacturer && mf.id === mObj.manufacturerId
          );
          return matchingMf !== undefined;
        }
        return true;
      })
      .forEach((m) => {
        const isObj = typeof m === 'object' && m !== null;
        const name = isObj ? (m as any).name : String(m);
        const count = isObj && typeof (m as any).vehicleCount === 'number' ? `${(m as any).vehicleCount.toLocaleString('vi-VN')} xe` : undefined;
        list.push({ value: name, label: name, subLabel: count });
      });
    return list;
  }, [filterOptions.models, filterOptions.manufacturers, selectedManufacturer, filterOptions.unassignedCounts]);

  const originSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = filterOptions.unassignedCounts?.origin;
    if (unassignedCount !== undefined && unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa rõ xuất xứ (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} xe`,
      });
    }
    filterOptions.origins.forEach((item) => {
      const isObj = typeof item === 'object' && item !== null;
      const name = isObj ? (item as any).name : String(item);
      const count = isObj && typeof (item as any).vehicleCount === 'number' ? `${(item as any).vehicleCount.toLocaleString('vi-VN')} xe` : undefined;
      list.push({ value: name, label: name, subLabel: count });
    });
    return list;
  }, [filterOptions.origins, filterOptions.unassignedCounts]);

  const yearSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = filterOptions.unassignedCounts?.manufactureYear;
    if (unassignedCount !== undefined && unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa rõ năm sản xuất (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} xe`,
      });
    }
    filterOptions.manufactureYears.forEach((item) => {
      const isObj = typeof item === 'object' && item !== null;
      const year = isObj ? String((item as any).year) : String(item);
      const count = isObj && typeof (item as any).vehicleCount === 'number' ? `${(item as any).vehicleCount.toLocaleString('vi-VN')} xe` : undefined;
      list.push({ value: year, label: `Năm ${year}`, subLabel: count });
    });
    return list;
  }, [filterOptions.manufactureYears, filterOptions.unassignedCounts]);

  const statusSelectOptions = useMemo<SelectOption[]>(() => {
    const activeCount = (fleetStats?.running ?? 0) + (fleetStats?.waitingDispatch ?? 0) + (fleetStats?.standby ?? 0);
    const statusCounts: Record<string, number> = {
      HOAT_DONG: activeCount,
      SAN_SANG: activeCount,
      BAO_DUONG: fleetStats?.maintenance ?? 0,
      SUA_CHUA: fleetStats?.repair ?? 0,
      CHO_PHAN_CONG: fleetStats?.waitingDispatch ?? 0,
      TAM_DUNG: fleetStats?.standby ?? 0,
      LIQUIDATED: fleetStats?.liquidated ?? 0,
    };
    const statuses = [...filterOptions.statuses.filter((status) => status !== 'LIQUIDATED'), 'LIQUIDATED'];
    return statuses.map((s) => {
      const count = fleetStats ? (statusCounts[s] ?? 0) : undefined;
      return {
        value: s,
        label: s === 'LIQUIDATED' ? 'Đã loại biên / Thanh lý' : vehicleStatusName(s),
        subLabel: count !== undefined ? `${count.toLocaleString('vi-VN')} xe` : undefined,
      };
    });
  }, [filterOptions.statuses, fleetStats, statusNames]);

  const alertTierSelectOptions = useMemo<SelectOption[]>(() => {
    const tierCounts: Record<string, number> = {
      RED: fleetStats?.maintenanceAlerts?.red || 0,
      AMBER: fleetStats?.maintenanceAlerts?.amber || 0,
      NORMAL: fleetStats?.maintenanceAlerts?.green || 0,
    };
    return filterOptions.alertTiers.map((t) => ({
      value: t,
      label: t === 'RED' ? 'Cảnh báo Đỏ (≤20h)' : t === 'AMBER' ? 'Cảnh báo Vàng (≤50h)' : 'Bình thường (Xanh)',
      subLabel: fleetStats ? `${tierCounts[t] ?? 0} xe` : undefined,
    }));
  }, [filterOptions.alertTiers, fleetStats]);

  const managerSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = filterOptions.unassignedCounts?.manager ?? fleetStats?.unassignedDriver;
    if (unassignedCount !== undefined && unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa phân nhân sự quản lý (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} xe`,
      });
    }
    const contextualCounts = new Map((filterOptions.managers || []).map((manager) => [manager.id, manager.vehicleCount]));
    managementFilterManagers.forEach((manager) => {
      list.push({
        value: String(manager.id),
        label: manager.name,
        subLabel: [manager.phone, `${(contextualCounts.get(manager.id) ?? 0).toLocaleString('vi-VN')} xe`].filter(Boolean).join(' · '),
      });
    });
    return list;
  }, [managementFilterManagers, filterOptions.managers, filterOptions.unassignedCounts, fleetStats?.unassignedDriver]);

  const activeFilterCount = [
    searchTerm.trim() ? 'search' : '',
    selectedComplex !== ALL ? selectedComplex : '',
    selectedGroup !== ALL ? selectedGroup : '',
    selectedRegion !== ALL ? selectedRegion : '',
    selectedCategory !== ALL ? selectedCategory : '',
    selectedStatus !== ALL ? selectedStatus : '',
    selectedUnit !== ALL ? selectedUnit : '',
    selectedLocation !== ALL ? selectedLocation : '',
    selectedManufacturer !== ALL ? selectedManufacturer : '',
    selectedModel !== ALL ? selectedModel : '',
    selectedOrigin !== ALL ? selectedOrigin : '',
    selectedYear !== ALL ? selectedYear : '',
    selectedAlertTier !== ALL ? selectedAlertTier : '',
    selectedManager !== ALL ? selectedManager : '',
    filterUnassignedDriver ? 'unassignedDriver' : '',
  ].filter(Boolean).length;

  const resetFilters = () => {
    setSelectedComplex(ALL);
    setSelectedRegion(ALL);
    setSelectedGroup(ALL);
    setSelectedCategory(ALL);
    setSelectedStatus(ALL);
    setSelectedUnit(ALL);
    setSelectedLocation(ALL);
    setSelectedManufacturer(ALL);
    setSelectedModel(ALL);
    setSelectedOrigin(ALL);
    setSelectedYear(ALL);
    setSelectedAlertTier(ALL);
    setSelectedManager(ALL);
    setSearchTerm('');
    setFilterUnassignedDriver(false);
    setPage(1);
  };

  const selectGroup = (group: string) => {
    setSelectedGroup((current) => (current === group ? ALL : group));
    setSelectedCategory(ALL);
  };


  const openVehicle = (vehicle: VehicleProfile) => {
    setDetailTab('identity');
    setMaintenanceProfile(null);
    setSelectedVehicle(vehicle);
  };

  useEffect(() => {
    const vehicleId = Number(String(selectedVehicle?.id ?? '').replace(/^V/, ''));
    if (!vehicleId) return;
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (loading || document.visibilityState === 'hidden') return;
      loading = true;
      try {
        const response = await apiClient.get(`/maintenance/vehicles/${vehicleId}/profile`);
        if (active) setMaintenanceProfile(response.data?.data || response.data);
      } catch {
        if (active) setMaintenanceProfile({ error: 'Không tải được tiến độ xưởng. Kiểm tra lại kết nối.' });
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = detailTab === 'maintenance' ? window.setInterval(refresh, 15000) : undefined;
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [selectedVehicle?.id, detailTab === 'maintenance']);

  const handleEditVehicle = (vehicle: VehicleProfile) => {
    setEditingVehicle(vehicle);
  };

  const handleDeleteVehicle = async (vehicle: VehicleProfile) => {
    if (vehicle.isLiquidated) return;
    const reason = window.prompt(`Nhập lý do loại biên ${vehicle.internalCode || vehicle.plateNumber}. Hồ sơ và lịch sử sẽ được giữ lại.`);
    if (reason === null) return;
    if (reason.trim().length < 3) {
      alert('Lý do loại biên phải có ít nhất 3 ký tự.');
      return;
    }
    try {
      const archived = await apiService.archiveVehicle(vehicle.id, reason.trim());
      setVehicles((prev) => prev.map((v) => (v.id === vehicle.id ? archived : v)));
      if (selectedVehicle?.id === vehicle.id) setSelectedVehicle(archived);
      void apiService.getVehicleStatistics({ isAssignable }).then(setFleetStats).catch(() => {});
    } catch (e: any) {
      alert(e?.response?.data?.message || 'Không thể loại biên phương tiện này');
    }
  };

  const handleEditSuccess = (updatedVehicle: VehicleProfile) => {
    setVehicles((prev) =>
      prev.map((v) => (v.id === updatedVehicle.id ? { ...v, ...updatedVehicle } : v))
    );
    if (selectedVehicle && selectedVehicle.id === updatedVehicle.id) {
      setSelectedVehicle({ ...selectedVehicle, ...updatedVehicle });
    }
    void apiService.getVehicleStatistics({ isAssignable }).then(setFleetStats).catch(() => {});
  };

  // Full 23-column Excel export
  const handleExportExcel = async (advance: AdvanceExcelExport) => {
    try {
      const exportVehicles = await apiService.getVehicles({
        search: debouncedSearch || undefined,
        complexCode: selectedComplex !== ALL ? selectedComplex : undefined,
        regionCode: selectedRegion !== ALL ? selectedRegion : undefined,
        ...unitFilterParams,
        assetGroup: selectedGroup !== ALL ? selectedGroup : undefined,
        vehicleTypeCode: selectedCategory !== ALL ? selectedCategory : undefined,
        manufacturer: selectedManufacturer !== ALL ? selectedManufacturer : undefined,
        modelName: selectedModel !== ALL ? selectedModel : undefined,
        origin: selectedOrigin !== ALL ? selectedOrigin : undefined,
        manufactureYear: selectedYear === '__UNASSIGNED__' ? -1 : (selectedYear !== ALL ? Number(selectedYear) : undefined),
        status: selectedStatus !== ALL ? selectedStatus : undefined,
        alertTier: selectedAlertTier !== ALL ? selectedAlertTier : undefined,
        isAssignable,
        managerUserId: selectedManager === '__UNASSIGNED__' ? -1 : (selectedManager !== ALL ? Number(selectedManager) : undefined),
        currentLocationName: selectedLocation !== ALL ? selectedLocation : undefined,
        hasDriver: filterUnassignedDriver ? false : undefined,
        hasGps: filterHasGps === 'YES' ? true : filterHasGps === 'NO' ? false : undefined,
      });
      await advance('build');
      const XLSX = await import('xlsx');
      const exportData = exportVehicles.map((v, index) => ({
        'TT': index + 1,
        'Mã MMTB mới': v.internalCode,
        'Mã MMTB cũ': v.oldCode || '',
        [ASSET_CODE_LABEL]: assetCodeDisplay(v),
        'Năm nhập': v.catalogAttributes?.receivedYear || '',
        'Tình trạng xe': vehicleCondition(v.purchaseCondition, v.catalogAttributes),
        'Biển số xe': v.plateNumber === 'Chưa gắn biển' ? '' : v.plateNumber,
        [RECEPTION_CONDITION_LABEL]: v.purchaseCondition || '',
        'Tên MMTB': v.brandModel || '',
        'Đơn vị sử dụng': v.teamUnit || v.assignedUnitCode || '',
        'Nhân sự quản lý': v.managerName || '',
        'Địa chỉ (Nơi tập kết)': v.currentLocationName || '',
        'Số liên lạc (zalo)': v.managerPhone || '',
        'Ngày phân bổ': v.allocationDate || '',
        'Tình trạng Hỏng': v.conditionStatus || 'Bình thường',
        'Lịch sử điều chuyển': v.transferHistory || '',
        'NHÃN HIỆU': v.manufacturer || '',
        'XUẤT XỨ': v.origin || '',
        'NĂM SX': v.yearManufactured || '',
        'MODEL': v.modelName || '',
        'CÔNG SUẤT': v.powerHp || '',
        'Số khung': v.frameNumber || '',
        'Số máy': v.engineNumber || '',
        'Định mức nhiên liệu': formatQuota(v),
        'Dung tích thùng nhiên liệu (lít)': v.fuelTankCapacity || '',
        'NHÀ CUNG CẤP': v.supplier || 'THACO AGRI',
        'Ghi chú': v.notes || '',
        'Hình ảnh MMTB': v.imageUrl || '',
        'Tài xế phụ trách': v.currentDriver || '',
        'Chủng loại hệ thống': v.vehicleCategory || '',
        'Nhóm MMTB': v.categoryGroup || '',
      }));

      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'HO_SO_MMTB_23_TRUONG');
      await advance('download');
      XLSX.writeFile(
        workbook,
        `HO_SO_MMTB_THACO_AGRI_KOUN_MOM_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (error) {
      console.error('Không thể xuất danh sách hồ sơ xe', error);
      setLoadMessage('Không thể xuất Excel từ dữ liệu đang lọc.');
    }
  };

  const handleImportExcel = async (file?: File) => {
    if (!file) return;
    setImporting(true);
    setImportMessage('');
    try {
      setImportMessage(await importVehicleProfiles(file, isAssignable));
      await loadVehicles();
    } catch (error: any) {
      setImportMessage(error?.response?.data?.message || error?.message || 'Import hồ sơ xe thất bại.');
    } finally {
      setImporting(false);
    }
  };

  // --------------------------------------------------------------------------
  // TABLE COLUMNS DEFINITION
  // --------------------------------------------------------------------------
  const renderTechnicalConditionBadge = (v: VehicleProfile) => {
    const raw = v.rawStatus || v.status;
    const cond = (v.conditionStatus || '').toLowerCase();

    if (v.isLiquidated) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-400 bg-slate-200 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-800">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
          Đã loại biên / Thanh lý
        </span>
      );
    }

    if (v.dailyWorkUntil && Date.parse(v.dailyWorkUntil) > Date.now()) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {fleetOperatingLabels.ACTIVE}
        </span>
      );
    }

    if (raw === 'DANG_XU_LY_XUONG' || raw === 'workshop') {
      return <Badge variant="purple">{fleetOperatingLabels.WORKSHOP}</Badge>;
    }
    // 2. Bảo dưỡng / Cần bảo dưỡng
    if (raw === 'BAO_DUONG' || raw === 'maintenance') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-700">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          {fleetOperatingLabels.MAINTENANCE}
        </span>
      );
    }

    // 3. Trạng thái Đang sửa chữa / Hư hỏng
    if (raw === 'SUA_CHUA' || raw === 'repair') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-700">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
          {fleetOperatingLabels.REPAIR}
        </span>
      );
    }

    // 4. Thanh lý / Tạm dừng
    if (raw === 'TAM_DUNG' || raw === 'standby') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-700">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
          {fleetOperatingLabels.PAUSED}
        </span>
      );
    }

    // 5. Chờ phân công / Sẵn sàng vận hành
    if (['CHO_PHAN_CONG', 'idle', 'HOAT_DONG', 'active'].includes(raw)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {fleetOperatingLabels.READY}
        </span>
      );
    }

    // Fallback theo chuỗi conditionStatus nếu raw không xác định
    if (cond.includes('bảo dưỡng')) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-700">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          {fleetOperatingLabels.MAINTENANCE}
        </span>
      );
    }

    if (
      cond.includes('hư hỏng') ||
      cond.includes('hỏng') ||
      cond.includes('sửa chữa') ||
      cond.includes('chờ sửa')
    ) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-700">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
          {fleetOperatingLabels.REPAIR}
        </span>
      );
    }

    if (cond.includes('thanh lý') || cond.includes('tạm dừng')) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-700">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
          Thanh lý
        </span>
      );
    }

    if (cond.includes('chờ phân công') || cond.includes('chờ')) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2.5 py-0.5 text-[10px] font-extrabold text-sky-700">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
          Chờ phân công
        </span>
      );
    }

    // Mặc định an toàn: Bình thường
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Đang hoạt động (Bình thường)
      </span>
    );
  };

  const compactColumns: Column<VehicleProfile>[] = [
    {
      key: 'internalCode',
      title: 'MÃ MMTB & ERP',
      sortable: true,
      width: '160px',
      render: (v) => (
        <div>
          <button
            type="button"
            onClick={() => openVehicle(v)}
            className="text-left font-mono text-xs font-extrabold text-[#15803d] hover:underline"
          >
            {v.internalCode}
          </button>
          <div className="flex items-center gap-1 mt-0.5">
            {assetCodeDisplay(v) ? (
              <span className="inline-flex rounded border border-emerald-200 bg-emerald-50 px-1 py-0.2 font-mono text-[9px] font-bold text-emerald-800">
                {ASSET_CODE_LABEL}: {assetCodeDisplay(v)}
              </span>
            ) : v.oldCode ? (
              <span className="font-mono text-[10px] text-slate-500">Cũ: {v.oldCode}</span>
            ) : (
              <span className="text-[10px] text-slate-400">{v.categoryGroup || '—'}</span>
            )}
          </div>
        </div>
      ),
      filterElement: (
        <div className="relative">
          <Search className="absolute left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Lọc mã/tên..."
            className="h-7 w-full rounded border border-slate-300 bg-white pl-5 pr-1 text-[11px] text-slate-800 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
          />
        </div>
      ),
    },
    {
      key: 'brandModel',
      title: 'TÊN THIẾT BỊ & CHỦNG LOẠI',
      sortable: true,
      render: (v) => (
        <div className="max-w-[280px] whitespace-normal">
          <div className="text-xs font-bold text-slate-900 leading-tight">
            {v.brandModel || `${v.manufacturer || ''} ${v.modelName || ''}`.trim() || '—'}
          </div>
          <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
            {v.vehicleCategory} {v.manufacturer ? `· ${v.manufacturer}` : ''}
          </div>
        </div>
      ),
      filterElement: (
        <SelectText
          value={selectedCategory}
          onChange={value => setSelectedCategory(value)}
          className="h-7 w-full rounded border border-slate-300 bg-white px-1 text-[11px] text-slate-800 outline-none focus:border-emerald-600"
        >
          <option value={ALL}>Tất cả loại xe</option>
          {categorySelectOptions.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </SelectText>
      ),
    },
    {
      key: 'plateNumber',
      title: 'BIỂN SỐ / NĂM SX',
      sortable: true,
      width: '140px',
      render: (v) => (
        <div>
          {v.plateNumber && v.plateNumber !== 'Chưa gắn biển' ? (
            <span className="inline-flex rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-slate-800">
              {v.plateNumber}
            </span>
          ) : (
            <span className="text-[10px] text-slate-400 italic">Chưa gắn biển</span>
          )}
          <div className="text-[10px] text-slate-500 mt-0.5">
            {v.origin || 'VN'}{v.yearManufactured ? ` · SX ${v.yearManufactured}` : ''}
          </div>
        </div>
      ),
      filterElement: (
        <SelectText
          value={selectedYear}
          onChange={value => setSelectedYear(value)}
          className="h-7 w-full rounded border border-slate-300 bg-white px-1 text-[11px] text-slate-800 outline-none focus:border-emerald-600"
        >
          <option value={ALL}>Tất cả năm</option>
          {yearSelectOptions.map((y) => (
            <option key={y.value} value={y.value}>
              {y.label}
            </option>
          ))}
        </SelectText>
      ),
    },
    {
      key: 'teamUnit',
      title: 'ĐƠN VỊ & NƠI TẬP KẾT',
      sortable: true,
      width: '190px',
      render: (v) => (
        <div>
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-800">
            <Building2 className="h-3 w-3 text-slate-500 shrink-0" />
            <span className="truncate max-w-[150px]">{v.teamUnit || v.assignedUnitCode || 'Chờ phân bổ'}</span>
          </span>
          {v.currentLocationName && (
            <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-800 mt-0.5 truncate max-w-[170px]" title={`Nơi tập kết: ${v.currentLocationName}`}>
              <MapPin className="h-3 w-3 text-emerald-600 shrink-0" />
              <span>{v.currentLocationName}</span>
            </div>
          )}
          {v.managerName && (
            <div className="flex items-center gap-1 text-[10px] text-slate-600 mt-0.5 truncate max-w-[170px]" title={`Nhân sự quản lý: ${v.managerName}${v.managerPhone ? ` - ${v.managerPhone}` : ''}`}>
              <UserCheck className="h-3 w-3 text-blue-600 shrink-0" />
              <span>{v.managerName}{v.managerPhone ? ` · ${v.managerPhone}` : ''}</span>
            </div>
          )}
        </div>
      ),
      filterElement: (
        <SelectText
          value={selectedUnit}
          onChange={value => setSelectedUnit(value)}
          className="h-7 w-full rounded border border-slate-300 bg-white px-1 text-[11px] text-slate-800 outline-none focus:border-emerald-600"
        >
          <option value={ALL}>Tất cả đơn vị</option>
          {unitSelectOptions.map((u) => (
            <option key={u.value} value={u.value}>
              {u.label}
            </option>
          ))}
        </SelectText>
      ),
    },
    {
      key: 'fuelQuotaRate',
      title: 'ĐỊNH MỨC DẦU',
      sortable: true,
      width: '130px',
      render: (v) => (
        <span className="font-mono text-xs font-extrabold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
          {formatQuota(v)}
        </span>
      ),
    },
    {
      key: 'conditionStatus',
      title: 'TÌNH TRẠNG KỸ THUẬT',
      sortable: true,
      width: '160px',
      render: (v) => renderTechnicalConditionBadge(v),
      filterElement: (
        <SelectText
          value={selectedStatus}
          onChange={value => setSelectedStatus(value)}
          className="h-7 w-full rounded border border-slate-300 bg-white px-1 text-[11px] text-slate-800 outline-none focus:border-emerald-600"
        >
          <option value={ALL}>Tất cả</option>
          {statusSelectOptions.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </SelectText>
      ),
    },
    {
      key: 'user',
      title: 'User',
      width: '70px',
      align: 'center',
      render: (v) => (
        <AuditUserPopover
          createdDate={v.createdAt || "—"}
          createdUser="—"
          updatedDate={v.updatedAt || "—"}
          updatedUser="—"
          title={`Xem thông tin tạo/sửa của xe ${v.internalCode || v.plateNumber}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      width: '110px',
      align: 'center',
      render: (v) => (
        <TableRowActions
          onView={() => openVehicle(v)}
          onEdit={() => handleEditVehicle(v)}
          onDelete={() => handleDeleteVehicle(v)}
          viewTitle="Xem chi tiết lý lịch xe"
          editTitle="Chỉnh sửa thông tin hồ sơ xe"
          deleteTitle={v.isLiquidated ? 'Đã loại biên' : 'Loại biên'}
          archive
          disabledDelete={v.isLiquidated}
        />
      ),
      filterElement: (searchTerm || selectedUnit !== ALL || selectedCategory !== ALL || selectedStatus !== ALL || selectedYear !== ALL) ? (
        <button
          type="button"
          onClick={() => {
            setSearchTerm('');
            setSelectedUnit(ALL);
            setSelectedCategory(ALL);
            setSelectedStatus(ALL);
            setSelectedYear(ALL);
            setSelectedComplex(ALL);
            setSelectedRegion(ALL);
            setSelectedManufacturer(ALL);
            setSelectedModel(ALL);
            setSelectedOrigin(ALL);
            setSelectedAlertTier(ALL);
          }}
          className="inline-flex items-center justify-center gap-1 rounded bg-rose-50 px-1.5 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 border border-rose-200 w-full transition-colors"
          title="Xóa toàn bộ lọc"
        >
          <RotateCcw className="h-3 w-3" /> Đặt lại
        </button>
      ) : null,
    },
  ];

  // Full 23-column Excel format
  const full23Columns: Column<VehicleProfile>[] = [
    {
      key: 'internalCode',
      title: 'MÃ MMTB MỚI',
      sortable: true,
      width: '145px',
      render: (v) => (
        <div>
          <button
            type="button"
            onClick={() => openVehicle(v)}
            className="text-left font-mono text-xs font-extrabold text-[#15803d] hover:underline"
          >
            {v.internalCode}
          </button>
          <div className="text-[10px] text-slate-400">{v.categoryGroup}</div>
        </div>
      ),
    },
    {
      key: 'oldCode',
      title: 'MÃ MMTB CŨ',
      sortable: true,
      width: '130px',
      render: (v) => <span className="font-mono text-xs text-slate-600">{displayValue(v.oldCode)}</span>,
    },
    {
      key: 'bravoCode',
      title: ASSET_CODE_LABEL,
      sortable: true,
      width: '130px',
      render: (v) => (
        assetCodeDisplay(v) ? (
          <span className="inline-flex rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
            {assetCodeDisplay(v)}
          </span>
        ) : <span className="text-slate-300">—</span>
      ),
    },
    {
      key: 'plateNumber',
      title: 'BIỂN SỐ XE',
      sortable: true,
      width: '120px',
      render: (v) => (
        v.plateNumber && v.plateNumber !== 'Chưa gắn biển' ? (
          <span className="inline-flex rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-extrabold text-slate-800">
            {v.plateNumber}
          </span>
        ) : <span className="text-[10px] text-slate-400 italic">Chưa gắn biển</span>
      ),
    },
    {
      key: 'purchaseCondition',
      title: 'TÌNH TRẠNG MUA',
      sortable: true,
      width: '130px',
      render: (v) => <span className="text-xs text-slate-700">{displayValue(v.purchaseCondition)}</span>,
    },
    {
      key: 'brandModel',
      title: 'TÊN MMTB',
      sortable: true,
      width: '260px',
      render: (v) => (
        <div className="min-w-[220px] max-w-[320px] whitespace-normal">
          <div className="text-xs font-bold text-slate-900">{v.brandModel || '—'}</div>
          <div className="text-[10px] font-semibold text-slate-500">{v.vehicleCategory}</div>
        </div>
      ),
    },
    {
      key: 'teamUnit',
      title: 'ĐƠN VỊ SỬ DỤNG',
      sortable: true,
      width: '180px',
      render: (v) => (
        <div className="min-w-[150px] whitespace-normal">
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs font-bold text-slate-800">
            <Building2 className="h-3 w-3 text-slate-500" />
            {v.teamUnit || v.assignedUnitCode || 'Chờ phân bổ'}
          </span>
          {v.complexCode && (
            <div className="mt-1">
              <span className="inline-block text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                KLH: {v.complexCode}
              </span>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'managerName',
      title: 'NHÂN SỰ QUẢN LÝ',
      sortable: true,
      width: '160px',
      render: (v) => {
        const mgr = v.managerName || (v as any).driverName;
        if (!mgr) {
          return (
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
              Chưa phân tài xế/QL
            </span>
          );
        }
        return (
          <div>
            <span className="text-xs font-bold text-slate-900 block">{mgr}</span>
            {v.managerPhone && (
              <span className="text-[10px] text-slate-500 font-mono flex items-center gap-0.5 mt-0.5">
                <Phone className="h-2.5 w-2.5 text-blue-500" />
                {v.managerPhone}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'currentLocationName',
      title: 'ĐỊA CHỈ (NƠI TẬP KẾT)',
      sortable: true,
      width: '180px',
      render: (v) => (
        v.currentLocationName ? (
          <div className="flex items-center gap-1 text-xs font-semibold text-emerald-800">
            <MapPin className="h-3 w-3 text-emerald-600 shrink-0" />
            <span className="truncate max-w-[155px]">{v.currentLocationName}</span>
          </div>
        ) : <span className="text-slate-300">—</span>
      ),
    },
    {
      key: 'allocationDate',
      title: 'NGÀY PHÂN BỔ',
      sortable: true,
      width: '120px',
      render: (v) => <span className="text-xs text-slate-600">{displayValue(v.allocationDate)}</span>,
    },
    {
      key: 'conditionStatus',
      title: 'TÌNH TRẠNG HỎNG',
      sortable: true,
      width: '160px',
      render: (v) => renderTechnicalConditionBadge(v),
    },
    {
      key: 'transferHistory',
      title: 'LỊCH SỬ ĐIỀU CHUYỂN',
      width: '180px',
      render: (v) => (
        <span className="line-clamp-2 text-[11px] text-slate-600 whitespace-normal">
          {displayValue(v.transferHistory)}
        </span>
      ),
    },
    {
      key: 'manufacturer',
      title: 'NHÃN HIỆU',
      sortable: true,
      width: '130px',
      render: (v) => <span className="text-xs font-bold text-slate-800">{displayValue(v.manufacturer)}</span>,
    },
    {
      key: 'origin',
      title: 'XUẤT XỨ',
      sortable: true,
      width: '110px',
      render: (v) => <span className="text-xs text-slate-700">{displayValue(v.origin)}</span>,
    },
    {
      key: 'yearManufactured',
      title: 'NĂM SX',
      sortable: true,
      width: '90px',
      align: 'center',
      render: (v) => <span className="font-mono text-xs text-slate-700">{v.yearManufactured ? v.yearManufactured : '—'}</span>,
    },
    {
      key: 'modelName',
      title: 'MODEL',
      sortable: true,
      width: '130px',
      render: (v) => <span className="font-mono text-xs font-semibold text-slate-800">{displayValue(v.modelName)}</span>,
    },
    {
      key: 'powerHp',
      title: 'CÔNG SUẤT',
      sortable: true,
      width: '110px',
      render: (v) => <span className="text-xs font-semibold text-slate-700">{displayValue(v.powerHp)}</span>,
    },
    {
      key: 'frameNumber',
      title: 'SỐ KHUNG',
      width: '140px',
      render: (v) => <span className="font-mono text-[11px] text-slate-600">{displayValue(v.frameNumber)}</span>,
    },
    {
      key: 'engineNumber',
      title: 'SỐ MÁY',
      width: '140px',
      render: (v) => <span className="font-mono text-[11px] text-slate-600">{displayValue(v.engineNumber)}</span>,
    },
    {
      key: 'fuelQuotaRate',
      title: 'ĐỊNH MỨC DẦU',
      sortable: true,
      width: '130px',
      render: (v) => (
        <span className="font-mono text-xs font-extrabold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
          {formatQuota(v)}
        </span>
      ),
    },
    {
      key: 'fuelTankCapacity',
      title: 'DUNG TÍCH BÌNH',
      sortable: true,
      width: '120px',
      align: 'right',
      render: (v) => (
        <span className="font-mono text-xs text-slate-700">
          {v.fuelTankCapacity ? `${v.fuelTankCapacity} L` : '—'}
        </span>
      ),
    },
    {
      key: 'supplier',
      title: 'NHÀ CUNG CẤP',
      width: '160px',
      render: (v) => <span className="text-xs text-slate-700 truncate">{displayValue(v.supplier)}</span>,
    },
    {
      key: 'companyOwner',
      title: 'PHÁP NHÂN SỞ HỮU',
      sortable: true,
      width: '180px',
      render: (v) => <span className="text-xs font-semibold text-slate-800 truncate">{displayValue(v.companyOwner)}</span>,
    },
    {
      key: 'notes',
      title: 'GHI CHÚ',
      width: '160px',
      render: (v) => <span className="line-clamp-2 text-[11px] text-slate-500 whitespace-normal">{displayValue(v.notes)}</span>,
    },
    {
      key: 'imageUrl',
      title: 'HÌNH ẢNH',
      width: '90px',
      align: 'center',
      render: (v) => (
        v.imageUrl ? (
          <button
            type="button"
            onClick={() => viewVehicleImage(v.imageUrl)}
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-1.5 text-xs text-slate-700 hover:bg-slate-200"
            title="Xem hình ảnh"
          >
            <ImageIcon className="h-3.5 w-3.5 text-emerald-600" />
            <span className="text-[10px] font-bold">Xem</span>
          </button>
        ) : <span className="text-[10px] text-slate-300">Không có</span>
      ),
    },
    {
      key: 'user',
      title: 'User',
      width: '70px',
      align: 'center',
      render: (v) => (
        <AuditUserPopover
          createdDate={v.createdAt || "—"}
          createdUser="—"
          updatedDate={v.updatedAt || "—"}
          updatedUser="—"
          title={`Xem thông tin tạo/sửa của xe ${v.internalCode || v.plateNumber}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      width: '110px',
      align: 'center',
      render: (v) => (
        <TableRowActions
          onView={() => openVehicle(v)}
          onEdit={() => handleEditVehicle(v)}
          onDelete={() => handleDeleteVehicle(v)}
          viewTitle="Xem chi tiết lý lịch xe"
          editTitle="Chỉnh sửa thông tin hồ sơ xe"
          deleteTitle={v.isLiquidated ? 'Đã loại biên' : 'Loại biên'}
          archive
          disabledDelete={v.isLiquidated}
        />
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div hidden={profileOnly} className="space-y-4">
      {!isOtherAssets && <section className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Quản lý Xe & MMTB</p><div className="mt-1 flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-bold text-slate-900">Danh sách Xe</h1><button onClick={() => navigate('/doi-xe/phan-xe')} className="rounded-xl border border-emerald-200 px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">Phân bổ & Điều chuyển</button></div><p className="mt-2 text-sm text-slate-500">Hồ sơ định danh, thông số kỹ thuật và đơn vị sử dụng. Tra cứu GPS, hư hỏng, bảo dưỡng, đăng kiểm và lịch sử của từng Xe/MMTB.</p></section>}
      {/* 7 TILES OPERATIONAL STATUS GRID */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 ${isAreaManager ? 'lg:grid-cols-5' : 'lg:grid-cols-6'} gap-3`}>
        {/* Row 1 - Card 1: Tổng quy mô MMTB */}
        <button
          type="button"
          onClick={() => {
            setSelectedStatus(ALL);
            setSelectedGroup(ALL);
            setFilterUnassignedDriver(false);
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedStatus === ALL && selectedGroup === ALL && !filterUnassignedDriver
              ? 'border-blue-500 bg-blue-50/40 ring-2 ring-blue-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-blue-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">{isOtherAssets ? 'Tổng tài sản dạng máy' : 'Tổng quy mô xe cơ giới'}</span>
            <div className="rounded-xl p-2 bg-blue-50 text-blue-600">
              <Database className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {loading ? '...' : operationalStats.total.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-slate-500 truncate">
            {selectedGroup !== ALL
              ? `Nhóm: ${groupOptions.find((g) => g.key === selectedGroup)?.label || selectedGroup}`
              : 'Hồ sơ Xe/MMTB trong phạm vi đang xem'}
          </div>
        </button>

        {/* Row 1 - Card 2: Sẵn sàng vận hành */}
        <button
          type="button"
          onClick={() => {
            setFilterUnassignedDriver(false);
            setPage(1);
            setSelectedStatus((curr) => (curr === 'HOAT_DONG' ? ALL : 'HOAT_DONG'));
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedStatus === 'HOAT_DONG' && !filterUnassignedDriver
              ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-emerald-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Sẵn sàng vận hành</span>
            <div className="rounded-xl p-2 bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-emerald-700">
            {loading ? '...' : operationalStats.active.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-emerald-700 truncate">
            Tình trạng kỹ thuật bình thường
          </div>
        </button>

        {/* Row 1 - Card 3: Đang bảo dưỡng */}
        <button
          type="button"
          onClick={() => {
            setFilterUnassignedDriver(false);
            setSelectedStatus((curr) => (curr === 'BAO_DUONG' ? ALL : 'BAO_DUONG'));
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedStatus === 'BAO_DUONG' && !filterUnassignedDriver
              ? 'border-amber-500 bg-amber-50/40 ring-2 ring-amber-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-amber-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-700">{fleetOperatingLabels.MAINTENANCE}</span>
            <div className="rounded-xl p-2 bg-amber-50 text-amber-600">
              <Wrench className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-amber-700">
            {loading ? '...' : operationalStats.maintenanceRatio}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-amber-600 truncate">
            Bảo dưỡng định kỳ BDC
          </div>
        </button>

        {/* Row 1 - Card 4: Đang sửa chữa (Hư hỏng) */}
        <button
          type="button"
          onClick={() => {
            setFilterUnassignedDriver(false);
            setSelectedStatus((curr) => (curr === 'SUA_CHUA' ? ALL : 'SUA_CHUA'));
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedStatus === 'SUA_CHUA' && !filterUnassignedDriver
              ? 'border-rose-500 bg-rose-50/40 ring-2 ring-rose-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-rose-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-700">{fleetOperatingLabels.REPAIR}</span>
            <div className="rounded-xl p-2 bg-rose-50 text-rose-600">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-rose-700">
            {loading ? '...' : operationalStats.damagedRatio}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-rose-600 truncate">
            Cần sửa chữa & khắc phục
          </div>
        </button>

        {/* Row 1 - Card 6: Đã gắn GPS / Giám sát */}
        <button
          type="button"
          onClick={() => navigate('/doi-xe/gps-cam-bien')}
          className="relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer border-slate-200 bg-white hover:bg-slate-50"
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-sky-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Đã gắn GPS / Giám sát</span>
            <div className="rounded-xl p-2 bg-sky-50 text-sky-600">
              <RadioTower className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-sky-700">
            {loading ? '...' : operationalStats.gpsAttached.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-sky-700 truncate">
            {operationalStats.gpsAttached === 0 ? 'Chưa có thiết bị GPS' : 'Truyền tọa độ & cảm biến dầu'} →
          </div>
        </button>

        {/* Row 1 - Card 7: Thiếu đơn vị sử dụng */}
        {!isAreaManager && (
        <button
          type="button"
          onClick={() => navigate('/doi-xe/phan-xe')}
          className="relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer border-slate-200 bg-white hover:bg-slate-50"
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-amber-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-700">Thiếu đơn vị sử dụng</span>
            <div className="rounded-xl p-2 bg-amber-50 text-amber-600">
              <HelpCircle className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-amber-700">
            {loading ? '...' : operationalStats.missingRatio}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-amber-600 truncate">
            Xe/máy và thiết bị chờ phân bổ →
          </div>
        </button>
        )}
      </div>

      {/* Nhóm theo danh mục dùng chung */}
      {!isOtherAssets && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {groupOptions.map((group) => {
          const Icon = group.icon;
          const selected = selectedGroup === group.key;
          return (
            <button
              key={group.key}
              type="button"
              onClick={() => selectGroup(group.key)}
              className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
                selected
                  ? `${group.selectedClass} ring-2 ring-emerald-500/30 scale-[1.01]`
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <span className={`absolute inset-x-0 bottom-0 h-1.5 ${group.barClass}`} />
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 truncate">{group.label}</span>
                <div className={`rounded-xl p-2 border ${group.iconClass}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-black text-slate-900">
                {(groupCounts[group.key] || 0).toLocaleString('vi-VN')}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-slate-500 truncate">
                {group.description}
              </div>
            </button>
          );
        })}
      </div>}



      {/* 3. THANH TÌM KIẾM & CHỨC NĂNG VẬN HÀNH */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        {/* ROW 1: HEADER ACTION BUTTONS */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <span className="font-heading text-sm font-extrabold text-slate-800 uppercase tracking-wide">
              {isOtherAssets ? 'Danh sách Máy & thiết bị độc lập' : 'Danh sách Xe'}
            </span>
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
              {pagination.total.toLocaleString('vi-VN')} phương tiện
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsCreatingVehicle(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-primary bg-primary px-3.5 text-xs font-black text-white shadow-xs transition-all hover:bg-primary-600 hover:scale-[1.01]"
            >
              <Plus className="h-4 w-4 stroke-[3]" />
              {isOtherAssets ? 'Thêm mới máy/thiết bị' : 'Thêm mới Xe'}
            </button>


            <button
              type="button"
              onClick={() => void catalogsApi.downloadTemplate('VEHICLE')}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 transition-all hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Tải file mẫu
            </button>

            <ExcelFileButton label="Nhập Excel" disabled={importing} onRead={files => handleImportExcel(files[0])} />

            <ExcelExportButton
              hasDataStep
              variant="outline"
              onExport={handleExportExcel}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 transition-all hover:bg-slate-100"
            >
              Xuất Excel 23 Trường ({pagination.total})
            </ExcelExportButton>
          </div>
        </div>

        {importMessage && (
          <div className={`rounded-xl border px-3 py-2 text-xs font-semibold ${importMessage.startsWith('Đã import') ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
            {importMessage}
          </div>
        )}

        {/* ROW 2: SEARCH INPUT & ADVANCED FILTER TOGGLE */}
        <div className="mobile-search-row flex flex-col gap-3 sm:flex-row sm:items-center justify-between">
          <div className="flex-1">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="vehicle-search"
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Nhập tên xe, máy móc thiết bị, biển số, mã tài sản..."
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-9 text-xs font-medium text-slate-900 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mobile-search-actions flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-all ${
                showAdvancedFilters || activeFilterCount > 0
                  ? 'border-primary bg-primary-50 text-primary'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Bộ lọc nâng cao
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-primary px-1.5 py-0.2 text-[10px] text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex h-10 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100"
                title="Xóa toàn bộ bộ lọc"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Đặt lại
              </button>
            )}
          </div>
        </div>

        {/* BỘ LỌC NÂNG CAO (KHI MỞ RỘNG) */}
        {showAdvancedFilters && (
          <div className="advanced-filter-grid gap-3 border-t border-slate-100 pt-3">
            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Đơn vị sử dụng (Xí nghiệp / Đội)
              </label>
              <SearchableSelect
                value={selectedUnit}
                onChange={setSelectedUnit}
                options={unitSelectOptions}
                placeholder={`Tất cả đơn vị (${managementFilterUnits.length})`}
                emptyOptionLabel={`Tất cả đơn vị (${managementFilterUnits.length})`}
                heightClass="h-9"
                icon={<Building2 className="h-4 w-4" />}
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Đơn vị / Nơi tập kết ({locationOptions.length} điểm)
              </label>
              <SearchableSelect
                value={selectedLocation}
                onChange={setSelectedLocation}
                options={locationSelectOptions}
                placeholder={`Tất cả nơi tập kết (${locationOptions.length})`}
                emptyOptionLabel={`Tất cả nơi tập kết (${locationOptions.length})`}
                heightClass="h-9"
                icon={<MapPin className="h-4 w-4" />}
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Chủng loại xe ({categoryOptions.length} loại)
              </label>
              <SearchableSelect
                value={selectedCategory}
                onChange={setSelectedCategory}
                options={categorySelectOptions}
                placeholder={`Tất cả chủng loại (${categoryOptions.length})`}
                emptyOptionLabel={`Tất cả chủng loại (${categoryOptions.length})`}
                heightClass="h-9"
                icon={<Tractor className="h-4 w-4" />}
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Khu liên hợp
              </label>
              <SearchableSelect
                value={selectedComplex}
                onChange={handleSelectComplex}
                options={complexSelectOptions}
                placeholder="Tất cả khu liên hợp"
                emptyOptionLabel="Tất cả khu liên hợp"
                heightClass="h-9"
                icon={<Building2 className="h-4 w-4" />}
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Khu vực địa lý
              </label>
              <SearchableSelect
                value={selectedRegion}
                onChange={(val) => {
                  setSelectedRegion(val);
                  useAppStore.getState().setSelectedRegion(val);
                }}
                options={regionSelectOptions}
                placeholder="Tất cả khu vực"
                emptyOptionLabel="Tất cả khu vực"
                heightClass="h-9"
                icon={<MapPin className="h-4 w-4" />}
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Hãng / Nhãn hiệu
              </label>
              <SearchableSelect
                value={selectedManufacturer}
                onChange={setSelectedManufacturer}
                options={manufacturerSelectOptions}
                placeholder="Tất cả hãng"
                emptyOptionLabel="Tất cả hãng"
                heightClass="h-9"
                icon={<Tag className="h-4 w-4" />}
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Model
              </label>
              <SearchableSelect
                value={selectedModel}
                onChange={setSelectedModel}
                options={modelSelectOptions}
                placeholder="Tất cả model"
                emptyOptionLabel="Tất cả model"
                heightClass="h-9"
                icon={<Table className="h-4 w-4" />}
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Xuất xứ</label>
              <SearchableSelect
                value={selectedOrigin}
                onChange={setSelectedOrigin}
                options={originSelectOptions}
                placeholder="Tất cả xuất xứ"
                emptyOptionLabel="Tất cả xuất xứ"
                heightClass="h-9"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Năm sản xuất</label>
              <SearchableSelect
                value={selectedYear}
                onChange={setSelectedYear}
                options={yearSelectOptions}
                placeholder="Tất cả năm"
                emptyOptionLabel="Tất cả năm"
                heightClass="h-9"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Trạng thái hệ thống</label>
              <SearchableSelect
                value={selectedStatus}
                onChange={setSelectedStatus}
                options={statusSelectOptions}
                placeholder="Tất cả trạng thái"
                emptyOptionLabel="Tất cả trạng thái"
                heightClass="h-9"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Cảnh báo bảo dưỡng</label>
              <SearchableSelect
                value={selectedAlertTier}
                onChange={setSelectedAlertTier}
                options={alertTierSelectOptions}
                placeholder="Tất cả cảnh báo"
                emptyOptionLabel="Tất cả cảnh báo"
                heightClass="h-9"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Nhân sự quản lý
              </label>
              <SearchableSelect
                value={selectedManager}
                onChange={setSelectedManager}
                options={managerSelectOptions}
                placeholder={`Tất cả nhân sự (${managementFilterManagers.length})`}
                emptyOptionLabel="Tất cả nhân sự quản lý"
                heightClass="h-9"
                icon={<Users className="h-4 w-4" />}
              />
            </div>
          </div>
        )}
      </section>

      {loadMessage && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {loadMessage}
        </div>
      )}

      {/* 4. BẢNG HỒ SƠ 23 CỘT EXCEL CHUẨN MỰC */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-sm text-slate-900">{isOtherAssets ? 'Danh sách Máy & thiết bị độc lập' : 'Danh sách Xe'}</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
              {pagination.total.toLocaleString('vi-VN')} bản ghi
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 text-[11px] font-semibold">Chế độ hiển thị:</span>
            <button
              type="button"
              onClick={() => setTableViewMode('excel_23')}
              className={`rounded-lg px-2.5 py-1 font-bold transition-all ${
                tableViewMode === 'excel_23'
                  ? 'bg-primary text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              Toàn bộ 23 Cột Chuẩn Excel
            </button>
            <button
              type="button"
              onClick={() => setTableViewMode('compact')}
              className={`rounded-lg px-2.5 py-1 font-bold transition-all ${
                tableViewMode === 'compact'
                  ? 'bg-primary text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              Bảng Vận Hành Thu Gọn
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <DataTable
            data={filteredVehicles}
            columns={tableViewMode === 'excel_23' ? full23Columns : compactColumns}
            isLoading={loading}
            showSearch={false}
            showExport={false}
            showPagination={false}
            useGlobalFilters={false}
          />
        </div>
        <div className="p-3 border-t border-slate-200/80 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          <div className="font-medium">
            Hiển thị <span className="font-bold text-slate-900">{pagination.total > 0 ? (pagination.page - 1) * pagination.limit + 1 : 0}</span> –{' '}
            <span className="font-bold text-slate-900">{Math.min(pagination.page * pagination.limit, pagination.total)}</span> trên{' '}
            <span className="font-bold text-slate-900">{pagination.total.toLocaleString('vi-VN')}</span> phương tiện ({pageSize} dòng/trang)
          </div>

          <PageSizeSelect value={pageSize} disabled={loading} onChange={size => { setPageSize(size); setPage(1); }} />
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Nút Trang Trước */}
            <button
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
              disabled={pagination.page <= 1 || loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              title="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Các nút số trang: 1 2 3 ... totalPages */}
            {(() => {
              const currentP = pagination.page;
              const totalP = Math.max(1, pagination.totalPages);
              let pages: (number | string)[] = [];
              if (totalP <= 7) {
                pages = Array.from({ length: totalP }, (_, i) => i + 1);
              } else if (currentP <= 4) {
                pages = [1, 2, 3, 4, 5, '...', totalP];
              } else if (currentP >= totalP - 3) {
                pages = [1, '...', totalP - 4, totalP - 3, totalP - 2, totalP - 1, totalP];
              } else {
                pages = [1, '...', currentP - 1, currentP, currentP + 1, '...', totalP];
              }

              return pages.map((pNum, index) => {
                if (pNum === '...') {
                  return (
                    <span key={`ellipsis-${index}`} className="px-1 text-slate-400 font-bold select-none">
                      ...
                    </span>
                  );
                }
                const num = Number(pNum);
                const isActive = num === currentP;
                return (
                  <button
                    key={`page-${num}`}
                    onClick={() => setPage(num)}
                    disabled={loading}
                    className={`inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-mono font-bold transition-all ${
                      isActive
                        ? 'bg-[#1B4D20] text-white shadow-sm ring-1 ring-[#1B4D20]'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {num}
                  </button>
                );
              });
            })()}

            {/* Nút Trang Sau */}
            <button
              onClick={() => setPage((p) => Math.min(p + 1, pagination.totalPages))}
              disabled={pagination.page >= pagination.totalPages || loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              title="Trang sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {/* Nút Trang Cuối */}
            {pagination.page < pagination.totalPages && pagination.totalPages > 5 && (
              <button
                onClick={() => setPage(pagination.totalPages)}
                disabled={loading}
                className="ml-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-[#1B4D20] transition-colors"
                title="Đến trang cuối cùng"
              >
                Trang cuối ({pagination.totalPages})
              </button>
            )}
          </div>
        </div>
      </section>

      </div>
      {profileOnly && loadMessage && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{loadMessage}<Button variant="outline" onClick={onProfileClose}>Đóng</Button></div>}
      {/* 5. MODAL HỒ SƠ CHI TIẾT MMTB (23 TRƯỜNG TOÀN DIỆN) */}
      {selectedVehicle && (
        <Modal
          isOpen={Boolean(selectedVehicle)}
          onClose={() => { setSelectedVehicle(null); onProfileClose?.(); }}
          title={`Hồ sơ chi tiết: ${selectedVehicle.internalCode} - ${selectedVehicle.brandModel || ''}`}
          size="xl"
        >
          <div className="space-y-4">
            {/* Modal Header Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {selectedVehicle.internalCode}
                    </span>
                    {selectedVehicle.plateNumber && selectedVehicle.plateNumber !== 'Chưa gắn biển' && (
                      <span className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                        {selectedVehicle.plateNumber}
                      </span>
                    )}
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta(selectedVehicle).badgeClass}`}>
                      {statusMeta(selectedVehicle).label}
                    </span>
                  </div>
                  <h3 className="text-[13px] font-semibold text-slate-800">
                    {selectedVehicle.brandModel}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span>{selectedVehicle.vehicleCategory} · {selectedVehicle.teamUnit || 'Chưa phân bổ'}</span>
                    {selectedVehicle.complexCode && (
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="h-3.5 w-3.5 text-slate-400" />
                        KLH: <strong className="font-semibold text-slate-800">{selectedVehicle.complexCode}</strong>
                      </span>
                    )}
                    {selectedVehicle.currentLocationName && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        Nơi tập kết: <strong className="font-semibold text-slate-800">{selectedVehicle.currentLocationName}</strong>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                      {selectedVehicle.managerName
                        ? <>Quản lý: <strong className="font-semibold text-slate-800">{selectedVehicle.managerName}{selectedVehicle.managerPhone ? ` (${selectedVehicle.managerPhone})` : ''}</strong></>
                        : 'Chưa phân quản lý'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    to={`/doi-xe/ho-so-xe/bien-dong?vehicleId=${Number(String(selectedVehicle.id).replace(/^V/, ''))}`}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <History className="h-3.5 w-3.5" />
                    Lịch sử biến động
                  </Link>
                  <button
                    type="button"
                    disabled={!['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER', 'WORKSHOP_MANAGER'].includes(useAppStore.getState().currentUser?.role || '') || !canUseScreen((selectedVehicle.catalogAttributes?.ownership || defaultOwnership) === 'THUÊ' ? 'rental' : 'fleet', 'edit')}
                    onClick={() => {
                      const v = selectedVehicle;
                      setSelectedVehicle(null);
                      handleEditVehicle(v);
                    }}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Edit className="h-3.5 w-3.5" />
                    Sửa hồ sơ
                  </button>
                  {selectedVehicle.imageUrl && (
                    <button
                      type="button"
                      onClick={() => viewVehicleImage(selectedVehicle.imageUrl)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Xem ảnh MMTB
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Modal Tabs */}
            <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 sm:flex-wrap">
              {[
                { key: 'identity', label: 'Định danh & Mua sắm', icon: Tag },
                { key: 'technical', label: 'Thông số & Động cơ', icon: Gauge },
                { key: 'fuel', label: 'Định mức & Nhiên liệu', icon: Fuel },
                { key: 'assignment', label: 'Phân bổ & Vận hành', icon: Building2 },
                { key: 'maintenance', label: 'Bảo dưỡng & Sửa chữa', icon: Wrench },
                { key: 'inspection', label: 'Đăng kiểm / Kiểm định', icon: Calendar },
                { key: 'management', label: 'Nhân sự quản lý', icon: Users },
                { key: 'gps', label: 'GPS', icon: MapPin },
                { key: 'transfers', label: 'Điều chuyển / Mượn xe', icon: History },
                { key: 'alerts', label: 'Thông báo & Cảnh báo', icon: Bell },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = detailTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDetailTab(tab.key as DetailTab)}
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Tab Contents */}
            <div className="min-h-[380px] space-y-3">
              {detailTab === 'identity' && (
                <div className="space-y-3">
                  {selectedVehicle.catalogAttributes?.ownership === 'THUÊ' && <RentalFields value={selectedVehicle} />}
                  <DetailSection title="Định danh & phân loại">
                    <DetailField label="Mã MMTB mới" value={selectedVehicle.internalCode} mono />
                    <DetailField label="Mã MMTB cũ" value={selectedVehicle.oldCode} mono />
                    <DetailField label={ASSET_CODE_LABEL} value={assetCodeDisplay(selectedVehicle)} mono />
                    <DetailField label="Biển số xe" value={selectedVehicle.plateNumber} mono />
                    <DetailField label="Nhóm tài sản" value={groups.find(group => group.code === selectedVehicle.assetGroup)?.name || selectedVehicle.assetGroup || 'Chưa phân nhóm'} />
                    <DetailField label="Mã VehicleType" value={selectedVehicle.vehicleTypeCode || selectedVehicle.categoryCode} mono />
                  </DetailSection>
                  <DetailSection title="Tiếp nhận & sở hữu">
                    <DetailField label={RECEPTION_CONDITION_LABEL} value={receptionConditionLabel(selectedVehicle.purchaseCondition)} />
                    <DetailField label="Tình trạng xe" value={vehicleCondition(selectedVehicle.purchaseCondition, selectedVehicle.catalogAttributes)} />
                    <DetailField label="Năm nhập" value={selectedVehicle.catalogAttributes?.receivedYear} mono />
                    <DetailField label="Pháp nhân sở hữu" value={selectedVehicle.companyOwner} />
                    {selectedVehicle.catalogAttributes?.ownership !== 'THUÊ' && <DetailField label="Nhà cung cấp mua sắm" value={selectedVehicle.supplier} />}
                    <DetailField label={PROFILE_STATUS_LABEL} value={fleetProfileStatus(selectedVehicle.catalogAttributes, selectedVehicle.contractStatus)} />
                  </DetailSection>
                  <DetailSection title="Thuộc tính vận hành">
                    {FLEET_ATTRIBUTE_CATALOGS.filter((field) => !['contractStatus', 'ownership'].includes(field.key)).map((field) => (
                      <DetailField key={field.key} label={field.title} value={selectedVehicle.catalogAttributes?.[field.key]} />
                    ))}
                  </DetailSection>
                </div>
              )}

              {detailTab === 'technical' && (
                <DetailSection title="Thông số kỹ thuật & động cơ">
                  <DetailField label="Nhãn hiệu" value={selectedVehicle.manufacturer} />
                  <DetailField label="Xuất xứ" value={selectedVehicle.origin} />
                  <DetailField label="Năm sản xuất" value={selectedVehicle.yearManufactured} mono />
                  <DetailField label="Model kiểu loại" value={selectedVehicle.modelName} mono />
                  <DetailField label="Công suất động cơ" value={selectedVehicle.powerHp} />
                  <DetailField label="Số khung (Chassis/VIN)" value={selectedVehicle.frameNumber} mono />
                  <DetailField label="Số máy (Engine No)" value={selectedVehicle.engineNumber} mono />
                  <DetailField label="Chủng loại MMTB" value={selectedVehicle.vehicleCategory} />
                  <DetailField label="Phân nhóm chi tiết từ Excel" value={selectedVehicle.vehicleSubtype} />
                  <DetailField label="Thông số kỹ thuật" value={selectedVehicle.technicalSpecs} />
                  <DetailField label="Kích thước" value={selectedVehicle.dimensions} mono />
                  <DetailField label="Năng suất" value={selectedVehicle.productivity} />
                </DetailSection>
              )}

              {detailTab === 'fuel' && (
                <div className="space-y-3">
                  <DetailSection title="Định mức & thiết bị đo nhiên liệu">
                    <DetailField
                      label="Định mức theo giờ (Lít/h)"
                      value={fuelQuotaForMeter(selectedVehicle, 'HOURS')?.toLocaleString('vi-VN') ?? '—'}
                      mono
                    />
                    <DetailField
                      label="Định mức theo km (Lít/km)"
                      value={fuelQuotaForMeter(selectedVehicle, 'KM')?.toLocaleString('vi-VN') ?? '—'}
                      mono
                    />
                    <DetailField
                      label="Dung tích thùng nhiên liệu"
                      value={selectedVehicle.fuelTankCapacity ? `${selectedVehicle.fuelTankCapacity} Lít` : '—'}
                      mono
                    />
                    {(selectedVehicle.effectiveFuelQuotaUnit ?? selectedVehicle.fuelQuotaUnit) === 'L_PER_HA' && (
                      <DetailField label="Định mức theo diện tích (Lít/ha)" value={selectedVehicle.effectiveFuelQuotaRate ?? selectedVehicle.fuelQuotaRate} mono />
                    )}
                    <DetailField label="Mã IMEI cảm biến dầu" value={selectedVehicle.fuelSensorImei} mono />
                    <DetailField label="Mã IMEI thiết bị GPS" value={selectedVehicle.gpsImei} mono />
                    <DetailField label="Tọa độ GPS hiện tại" value={selectedVehicle.lastGpsUpdate || 'Đã đồng bộ trạm'} />
                  </DetailSection>
                  <VehicleFuelHistory vehicleId={Number(selectedVehicle.id.replace(/\D/g, ''))} />
                </div>
              )}

              {detailTab === 'assignment' && (
                <div className="space-y-3">
                  <DetailSection title="Phân bổ & vận hành hiện tại">
                    <DetailField label="Đơn vị sử dụng (Xí nghiệp)" value={selectedVehicle.teamUnit} />
                    <DetailField label="Ngày phân bổ đưa vào SD" value={selectedVehicle.allocationDate} />
                    <DetailField label="Khu liên hợp" value={selectedVehicle.complexCode} mono />
                    <DetailField label="Khu vực" value={selectedVehicle.regionCode} mono />
                    <DetailField label="Địa chỉ (Nơi tập kết)" value={selectedVehicle.currentLocationName} />
                    <DetailField
                      label="Tình trạng hỏng kỹ thuật"
                      value={selectedVehicle.conditionStatus || 'Bình thường'}
                    />
                    <DetailField label="Người lái (chỉ tra cứu)" value={selectedVehicle.currentDriver || 'Chưa có dữ liệu người lái'} />
                    <DetailField label="Tổng giờ máy tích lũy" value={`${selectedVehicle.currentEngineHours.toLocaleString('vi-VN')} h`} mono />
                    <DetailField label="Nhân sự quản lý" value={selectedVehicle.managerName} />
                    <DetailField label="Số liên lạc (Zalo / SĐT)" value={selectedVehicle.managerPhone} mono />
                  </DetailSection>
                  <DetailSection title="Ghi chú & lịch sử nội bộ" columns={2}>
                    <DetailField label="Lịch sử điều chuyển nội bộ" value={selectedVehicle.transferHistory} />
                    <DetailField label="Ghi chú nghiệp vụ" value={selectedVehicle.notes} />
                  </DetailSection>
                </div>
              )}

              {detailTab === 'maintenance' && (
                <div className="space-y-4 text-xs">
                  {maintenanceProfile?.error ? <p role="alert" className="text-red-700">{maintenanceProfile.error}</p> : !maintenanceProfile ? (
                    <div className="py-16 text-center text-slate-400">Đang tải hồ sơ bảo dưỡng...</div>
                  ) : (
                    <>
                      {maintenanceProfile.alerts?.filter((item: { alertType: string }) => item.alertType === 'QLSC_PLAN')
                        .map((item: { id: number; message: string }) => <p key={item.id} className="rounded-lg bg-amber-50 p-3 font-semibold text-amber-900">{item.message}</p>)}
                      {maintenanceProfile.records?.filter((item: { code: string }) => item.code?.startsWith('QLSC-'))
                        .map((item: { id: number; issueDescription: string; createdAt: string; startedAt?: string; lastProcessedAt?: string; completedAt?: string; cancelledAt?: string; resolution?: string }) => (
                          <section key={item.id} className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                            <h4 className="mb-1 font-bold text-emerald-900">{item.completedAt ? 'Đã bàn giao' : item.cancelledAt ? 'Đã hủy' : 'Tiến độ tại xưởng'}</h4>
                            <p className="break-words">{item.issueDescription}</p>
                            <p className="mt-2 text-slate-600">
                              Lập phiếu {new Date(item.createdAt).toLocaleString('vi-VN')}
                              {item.startedAt && <> · Tiếp nhận {new Date(item.startedAt).toLocaleString('vi-VN')}</>}
                              {item.lastProcessedAt && <> · Cập nhật {new Date(item.lastProcessedAt).toLocaleString('vi-VN')}</>}
                            </p>
                            {item.resolution && <p className="mt-1 break-words">{item.resolution}</p>}
                          </section>
                        ))}
                      {FLEET_MAINTENANCE_STANDARDS_ENABLED && <>
                      <VehicleMaintenanceStandards vehicleId={Number(String(selectedVehicle.id).replace(/^V/, ''))} profile={maintenanceProfile} onSaved={setMaintenanceProfile} />
                      <DetailSection title="Thông tin định mức bảo dưỡng">
                        <DetailField label="Chế độ định mức" value={maintenanceProfile.mode === 'STANDARD' ? (maintenanceProfile.standards || [maintenanceProfile.standard]).map((item: any) => item.metric === 'ENGINE_HOUR' ? 'Giờ máy' : 'ODO km').join(' + ') : 'Chưa cấu hình bảo dưỡng'} />
                        <DetailField label="Phiên bản áp dụng" value={maintenanceProfile.standard ? (maintenanceProfile.standards || [maintenanceProfile.standard]).map((item: any) => `${item.name} · v${item.version}`).join(' · ') : 'Chưa được gán tiêu chuẩn'} />
                        <DetailField label="Mốc kế tiếp" value={(maintenanceProfile.standards || []).map((standard: any) => { const next = maintenanceProfile.occurrences?.find((item: any) => item.standardId === standard.id && !['COMPLETED', 'CANCELLED'].includes(item.status)); return next ? `${next.dueMeter.toLocaleString('vi-VN')} ${standard.metric === 'ENGINE_HOUR' ? 'giờ' : 'km'}` : '—'; }).join(' · ') || '—'} mono />
                      </DetailSection>
                      </>}
                      <div className="grid gap-4 lg:grid-cols-2">
                        <div className="rounded-xl border border-slate-200 p-3">
                          <h4 className="mb-2 font-extrabold">Nhật ký vận hành / BDC1</h4>
                          <div className="max-h-44 divide-y overflow-y-auto">{maintenanceProfile.bdc1Logs?.length ? maintenanceProfile.bdc1Logs.map((log: any) => <div key={log.id} className="flex justify-between gap-3 py-2"><span>{new Date(log.operatingDate).toLocaleDateString('vi-VN')} · {log.performer?.fullName || 'Chưa xác định'}</span><b className={log.submittedAt ? 'text-emerald-600' : 'text-amber-600'}>{log.submittedAt ? 'Đã nộp' : log.skippedAt ? 'Đã bỏ qua khi bắt đầu' : 'Chưa nộp'}</b></div>) : <p className="text-slate-400">Chưa có nhật ký BDC1.</p>}</div>
                        </div>
                        <div className="rounded-xl border border-slate-200 p-3">
                          <h4 className="mb-2 font-extrabold">Lịch sử BDC2 / sửa chữa</h4>
                          <div className="max-h-44 divide-y overflow-y-auto">{maintenanceProfile.history?.length ? maintenanceProfile.history.map((record: { key: string; label: string; description?: string | null; status: string; date: string }) => <div key={record.key} className="space-y-1 py-2"><div className="flex justify-between gap-3"><span>{new Date(record.date).toLocaleDateString('vi-VN')} · {record.label}</span><b>{record.status}</b></div>{record.description && <p className="text-slate-600">{record.description}</p>}</div>) : <p className="text-slate-400">Chưa có hồ sơ bảo dưỡng hoặc sửa chữa.</p>}</div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {detailTab === 'alerts' && <div className="text-xs">
                {maintenanceProfile?.error ? <p role="alert" className="text-red-700">Không tải được cảnh báo của xe. Vui lòng mở lại hồ sơ.</p> : !maintenanceProfile ? (
                  <p role="status" className="py-12 text-center text-slate-500">Đang tải thông báo của xe…</p>
                ) : vehicleAlertGroups.size ? (
                  <div className="space-y-2.5">
                    {(Object.keys(ALERT_PURPOSE_LABELS) as (keyof typeof ALERT_PURPOSE_LABELS)[]).map(purpose => {
                      const alerts = vehicleAlertGroups.get(purpose);
                      return alerts?.length ? <VehicleAlertSection key={purpose} title={ALERT_PURPOSE_LABELS[purpose]} alerts={alerts} /> : null;
                    })}
                  </div>
                ) : <p className="rounded-xl border border-slate-200 p-3 text-slate-500">Xe chưa có thông báo hoặc cảnh báo đang mở.</p>}
              </div>}

              {detailTab === 'transfers' && <FleetTransferHistory vehicleId={Number(selectedVehicle.id.replace(/\D/g, ''))} legacyHistory={selectedVehicle.transferHistory} allocationDate={selectedVehicle.allocationDateRaw} currentUnit={selectedVehicle.teamUnit} currentRegion={selectedVehicle.regionCode} onChanged={() => { void apiService.getVehicleProfile(Number(selectedVehicle.id.replace(/\D/g, ''))).then(updated => { setVehicles(rows => rows.map(row => row.id === updated.id ? updated : row)); setSelectedVehicle(previous => previous?.id === updated.id ? updated : previous); }).catch(() => setLoadMessage('Đã lưu giao nhận nhưng chưa tải lại được hồ sơ xe.')); }} />}
              {detailTab === 'gps' && (
                <div className="space-y-3">
                  <DetailSection title="Thông tin kết nối GPS & cảm biến" columns={2}>
                    {canUsePath('/gps/realtime') && <DetailField label="Trạng thái GPS hiện tại" value={selectedVehicle.gpsImei
                      ? <GpsLiveStatus vehicleId={Number(String(selectedVehicle.id).replace(/^V/, ''))} />
                      : 'Chưa ghép GPS'} />}
                    <DetailField label="Thiết bị GPS / IMEI" value={selectedVehicle.gpsImei} mono />
                    <DetailField label="Thời điểm tín hiệu gần nhất" value={selectedVehicle.gpsImei && selectedVehicle.lastGpsUpdate ? new Date(selectedVehicle.lastGpsUpdate).toLocaleString('vi-VN') : 'Chưa ghi nhận'} />
                    <DetailField label="Tọa độ gần nhất" value={selectedVehicle.gpsImei && selectedVehicle.lastGpsUpdate && selectedVehicle.currentLat != null && selectedVehicle.currentLng != null ? `${selectedVehicle.currentLat}, ${selectedVehicle.currentLng}` : 'Chưa ghi nhận'} mono />
                    <DetailField label="Tốc độ gần nhất" value={selectedVehicle.gpsImei && selectedVehicle.lastGpsUpdate && selectedVehicle.currentSpeedKmH != null ? `${selectedVehicle.currentSpeedKmH} km/h` : 'Chưa ghi nhận'} />
                    <DetailField label="Cảm biến nhiên liệu / IMEI" value={selectedVehicle.fuelSensorImei} mono />
                  </DetailSection>
                  <button type="button" onClick={() => navigate('/gps/realtime')} className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">
                    Mở giám sát GPS
                  </button>
                </div>
              )}
              {detailTab === 'inspection' && (
                <DetailSection title="Đăng kiểm, kiểm định & phí đường bộ" columns={2}>
                  <DetailField label="Ngày thực hiện gần nhất" value={selectedVehicle.inspectionDate ? new Date(selectedVehicle.inspectionDate).toLocaleDateString('vi-VN') : 'Chưa khai báo'} />
                  <DetailField label="Ngày hết hạn" value={selectedVehicle.inspectionExpiry || 'Chưa khai báo'} />
                  <DetailField label="Lịch dự kiến tiếp theo" value={selectedVehicle.nextInspectionDate ? new Date(selectedVehicle.nextInspectionDate).toLocaleDateString('vi-VN') : 'Chưa khai báo'} />
                  <DetailField label="Hạn phí đường bộ" value={selectedVehicle.roadFeeExpiryDate ? new Date(selectedVehicle.roadFeeExpiryDate).toLocaleDateString('vi-VN') : 'Chưa khai báo'} />
                </DetailSection>
              )}
              {detailTab === 'management' && (
                <div className="space-y-3 text-xs">
                  <DetailSection title="Nhân sự quản lý phương tiện (Đội cơ giới)">
                    <DetailField label="Nhân sự quản lý" value={selectedVehicle.managerName || 'Chưa phân công'} />
                    <DetailField
                      label="SĐT nhân sự quản lý"
                      value={
                        selectedVehicle.managerPhone ? (
                          <a href={`tel:${selectedVehicle.managerPhone}`} className="font-mono font-bold text-primary hover:underline">
                            {selectedVehicle.managerPhone}
                          </a>
                        ) : '—'
                      }
                    />
                    <DetailField label="Tài xế phụ trách hiện tại" value={selectedVehicle.currentDriver || 'Chưa gán tài xế'} />
                  </DetailSection>
                  <a href="/danh-muc/co-cau-don-vi?tab=managers" target="_blank" rel="noopener noreferrer" className="inline-block font-semibold text-emerald-700 underline">
                    Cập nhật nhân sự phụ trách và SĐT
                  </a>
                  <DetailSection title="Đơn vị chủ quản & khu vực hoạt động">
                    <DetailField label="Đơn vị sử dụng (Xí nghiệp)" value={selectedVehicle.teamUnit} />
                    <DetailField label="Khu liên hợp" value={selectedVehicle.complexCode} mono />
                    <DetailField label="Khu vực hoạt động" value={selectedVehicle.regionCode} mono />
                  </DetailSection>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* 6. IMAGE PREVIEW MODAL */}
      {showImagePreview && (
        <Modal
          isOpen={Boolean(showImagePreview)}
          onClose={() => setShowImagePreview(null)}
          title="Hình ảnh thực tế MMTB"
          size="md"
        >
          <div className="space-y-3">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900 flex items-center justify-center p-2 min-h-[250px]">
              <img
                src={showImagePreview}
                alt="Hình ảnh MMTB"
                className="max-h-[400px] w-auto object-contain rounded-lg"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
          </div>
        </Modal>
      )}

      {/* 7. EDIT / CREATE VEHICLE MODAL */}
      <EditVehicleModal
        defaultOwnership={defaultOwnership}
        isAssignable={isAssignable}
        isOpen={isCreatingVehicle || Boolean(editingVehicle)}
        isCreate={isCreatingVehicle}
        onClose={() => {
          setIsCreatingVehicle(false);
          setEditingVehicle(null);
          onProfileClose?.();
        }}
        vehicle={editingVehicle}
        filterOptions={filterOptions}
        onSuccess={(saved) => {
          setIsCreatingVehicle(false);
          setEditingVehicle(null);
          handleEditSuccess(saved);
          onProfileSaved?.();
        }}
      />
    </div>
  );
};
