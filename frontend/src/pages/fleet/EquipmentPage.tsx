import { FleetAssetImportButton } from '../../components/fleet/FleetAssetImportButton';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { fleetProfileOperatingLabel } from '../../utils/fleetAssets';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { assetOperatingState, fleetOperatingLabels, isEquipmentAttached } from '../../utils/fleetSummary';
import { isLiquidatedAssignedUnit } from '../../utils/vehicleLifecycle';
import { SelectText } from '../../components/common/SelectText';
import { PageSizeSelect } from '../../components/data-display/PageSizeSelect';
import type { CatalogItem } from '../../data/catalogData';
import { RentalFields } from '../../components/fleet/RentalFields';
import type { RentalFields as RentalValues } from '../../utils/fleetRental';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { AdvanceExcelExport, ExcelExportButton } from '../../components/common/ExcelExportButton';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { StatCard } from '../../components/data-display/StatCard';
import { KPIGrid } from '../../components/data-display/KPIGrid';
import { SearchableSelect, SelectOption } from '../../components/common/SearchableSelect';
import { apiClient, apiService } from '../../api/client';
import { FleetTransferHistory } from '../../components/fleet/FleetTransferHistory';
import { FLEET_ATTRIBUTE_CATALOGS } from '../../config/fleetAttributeCatalogs';
import { ASSET_CODE_LABEL, assetCodeDisplay, equipmentAssetCodes, RECEPTION_CONDITION_LABEL, receptionConditionLabel, vehicleCondition } from '../../utils/fleetReception';
import { fleetProfileStatus, PROFILE_STATUS_LABEL } from '../../utils/ownershipCatalog';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';

import { catalogsApi } from '../../api/catalogsApi';
import { useAppStore } from '../../store/useAppStore';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { useManagementFilterCatalog } from '../../hooks/useManagementFilterCatalog';
import { VehicleProfile } from '../../types';
import { parseOperationalImport } from '../../utils/operationalExcelTemplates';
import { parseEquipmentTab } from '../../utils/equipmentNavigation';
import {
  Layers,
  CheckCircle2,
  Package,
  Wrench,
  Tractor,
  Search,
  ChevronLeft,
  ChevronRight,
  Eye,
  Building2,
  MapPin,
  UserCheck,
  Phone,
  Link2,
  Unlink,
  RotateCcw,
  Tag,
  Gauge,
  SlidersHorizontal,
  Table,
  Boxes,
  FileSpreadsheet,
  AlertTriangle,
  Info,
  Edit,
  Plus,
  RadioTower,
  Sprout,
  Droplets,
  ExternalLink,
  HelpCircle,
  Users,
  History,
} from 'lucide-react';
import { EditEquipmentModal } from '../../components/fleet/EditEquipmentModal';

export interface AttachedVehicle {
  id: number;
  code: string;
  plate?: string | null;
  name: string;
  category?: string;
  assignedUnitCode?: string | null;
  status: string;
  manufacturer?: string | null;
  modelName?: string | null;
  vehicleSubtype?: string | null;
  regionCode?: string | null;
}

export interface ImplementItem extends RentalValues {
  vehicleTypeId?: number | null;
  vehicleType?: { id: number; code: string; name: string; assetGroup?: string | null; implementCategory?: string | null } | null;
  assetGroup?: string | null;
  catalogAttributes?: import('../../config/fleetAttributeCatalogs').FleetCatalogAttributes;
  id: number;
  code: string;
  name: string;
  category: 'DAN_CAY' | 'DAN_BUA' | 'DAN_XOI' | 'DAN_RAI_PHAN' | 'RO_MOOC' | 'DAN_PHUN_THUOC';
  unit: string;
  assignedUnitCode?: string | null;
  managementUnitId?: number | null;
  currentVehicleId?: number | null;
  currentVehicle?: AttachedVehicle | null;
  status: string;
  technicalCondition?: string;
  standardPurpose?: string | null;
  managerName?: string | null;
  gatheringLocation?: string | null;
  managerPhone?: string | null;
  managementUnit?: { id?: number; name?: string; managerAssignments?: Array<{ manager: { id: number; fullName: string; phone?: string | null } }> } | null;
  attachedAt?: string | null;
  usageMode?: 'ATTACHABLE' | 'STANDALONE' | 'UNCLASSIFIED';
  sourceGroup?: string | null;
  compatibleVehicleTypes?: Array<{ vehicleTypeId: number }>;
  createdAt: string;
  updatedAt: string;
  totalMachineHours?: number | null;
  odoKm?: number | null;
}

export type EquipmentDomain = 'ALL' | 'NONG_NGHIEP' | 'CONG_TRINH' | 'VAN_CHUYEN';

export const getEquipmentDomain = (item: ImplementItem): 'NONG_NGHIEP' | 'CONG_TRINH' | 'VAN_CHUYEN' => {
  const text = `${item.sourceGroup || ''} ${item.name || ''} ${item.category || ''} ${item.standardPurpose || ''}`.normalize('NFC').toLowerCase();
  if (
    text.includes('gàu') ||
    text.includes('gàu') ||
    text.includes('búa') ||
    text.includes('búa') ||
    text.includes('đầm') ||
    text.includes('đầm') ||
    text.includes('cong_trinh') ||
    text.includes('công trình')
  ) {
    return 'CONG_TRINH';
  }
  if (
    text.includes('móc') ||
    text.includes('moóc') ||
    text.includes('smrm') ||
    text.includes('kéo chuối') ||
    text.includes('kéo chuối') ||
    text.includes('xe máy') ||
    text.includes('xe máy') ||
    text.includes('van_chuyen') ||
    text.includes('vận chuyển')
  ) {
    return 'VAN_CHUYEN';
  }
  return 'NONG_NGHIEP';
};

export const DOMAIN_META: Record<'NONG_NGHIEP' | 'CONG_TRINH' | 'VAN_CHUYEN', { label: string; badge: string; iconLabel: string }> = {
  NONG_NGHIEP: {
    label: 'Nông nghiệp',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    iconLabel: 'Dàn cày, bừa, xới, rải phân, phun thuốc',
  },
  CONG_TRINH: {
    label: 'Công trình',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    iconLabel: 'Gàu định hình, búa đục, đầm taluy',
  },
  VAN_CHUYEN: {
    label: 'Vận chuyển',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
    iconLabel: 'Rơ-moóc tải/ben, SMRM, máy kéo chuối',
  },
};

type TabType = 'all' | 'in_depot' | 'attached' | 'maintenance' | 'repair';
type TableViewMode = 'excel_23' | 'compact';
type DetailTab = 'identity' | 'technical' | 'assignment' | 'operation' | 'repairs' | 'transfers';

const ALL = 'ALL';

const CATEGORY_NAMES: Record<string, { label: string; badge: string }> = {
  DAN_CAY: { label: 'Dàn cày nông nghiệp', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  DAN_BUA: { label: 'Dàn bừa đĩa', badge: 'bg-sky-100 text-sky-800 border-sky-300' },
  DAN_XOI: { label: 'Dàn xới & Làm đất', badge: 'bg-amber-100 text-amber-800 border-amber-300' },
  DAN_RAI_PHAN: { label: 'Dàn rải phân & Vôi', badge: 'bg-orange-100 text-orange-800 border-orange-300' },
  RO_MOOC: { label: 'Rơ-moóc & Moóc kéo', badge: 'bg-purple-100 text-purple-800 border-purple-300' },
  DAN_PHUN_THUOC: { label: 'Dàn phun thuốc BVTV', badge: 'bg-teal-100 text-teal-800 border-teal-300' },
};

const statusMeta = (item: ImplementItem) => {
  const state = assetOperatingState(item);
  const variant = state === 'REPAIR' ? 'rose' : state === 'MAINTENANCE' ? 'amber' : state === 'WORKSHOP' ? 'purple'
    : state === 'READY' || state === 'ACTIVE' ? 'emerald' : 'slate';
  return {
    label: isLiquidatedAssignedUnit(item.assignedUnitCode) ? 'Đã loại biên / Thanh lý' : fleetProfileOperatingLabel(state),
    badgeClass: {
      rose: 'bg-rose-50 text-rose-700 border-rose-200', amber: 'bg-amber-50 text-amber-700 border-amber-200',
      purple: 'bg-purple-50 text-purple-700 border-purple-200', emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      slate: 'bg-slate-100 text-slate-700 border-slate-300',
    }[variant],
    dotClass: { rose: 'bg-rose-500', amber: 'bg-amber-500', purple: 'bg-purple-500', emerald: 'bg-emerald-500', slate: 'bg-slate-400' }[variant],
  };
};

interface EquipmentPageProps {
  groups?: CatalogItem[];
  defaultOwnership?: string;
  assetScope?: 'ALL' | 'VEHICLE_RELATED' | 'OTHER';
  profileOnly?: boolean;
  profileId?: number;
  profileAction?: 'view' | 'edit' | 'create';
  onProfileClose?: () => void;
  onProfileSaved?: () => void;
}

export const EquipmentPage: React.FC<EquipmentPageProps> = ({ groups = [], assetScope = 'ALL', profileOnly = false, profileId, profileAction = 'view', onProfileClose, onProfileSaved, defaultOwnership }) => {
  usePermissions();
  const statusNames = useFleetStatusCatalog(state => state.names);
  const isOtherAssets = assetScope === 'OTHER';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<TabType>(parseEquipmentTab(requestedTab));
  const vehicleIdFilter = searchParams.get('vehicleId');
  const changeTab = (nextTab: TabType) => {
    setActiveTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === 'all') nextParams.delete('tab');
    else nextParams.set('tab', nextTab);
    if (nextTab !== 'attached') nextParams.delete('vehicleId');
    setSearchParams(nextParams, { replace: true });
    setPage(1);
  };
  const [tableViewMode, setTableViewMode] = useState<TableViewMode>('excel_23');
  const [equipmentList, setEquipmentList] = useState<ImplementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEquipment, setSelectedEquipment] = useState<ImplementItem | null>(null);
  const [editingEquipment, setEditingEquipment] = useState<ImplementItem | null>(null);
  const [isCreatingEquipment, setIsCreatingEquipment] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>('identity');
  const [repairHistory, setRepairHistory] = useState<any[]>([]);
  const [repairHistoryError, setRepairHistoryError] = useState('');
  const [repairHistoryLoading, setRepairHistoryLoading] = useState(false);
  const repairHistoryRequest = useRef(0);
  const [profileError, setProfileError] = useState('');

  // Attach modal state
  const [attachingItem, setAttachingItem] = useState<ImplementItem | null>(null);
  const [availableVehicles, setAvailableVehicles] = useState<VehicleProfile[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [attachingLoading, setAttachingLoading] = useState(false);
  const [attachMessage, setAttachMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const openEquipmentProfile = (item: ImplementItem) => {
    const request = ++repairHistoryRequest.current;
    setDetailTab('identity');
    setRepairHistory([]);
    setRepairHistoryError('');
    setRepairHistoryLoading(true);
    setSelectedEquipment(item);
    void apiClient.get(`/implements/${item.id}/repair-history`).then((response) => {
      if (request !== repairHistoryRequest.current) return;
      const payload = response.data?.data || response.data || {};
      if (!Array.isArray(payload.items)) throw new Error('Invalid repair history');
      setRepairHistory(payload.items);
    }).catch(() => { if (request === repairHistoryRequest.current) setRepairHistoryError('Không tải được lịch sử sửa chữa. Vui lòng thử mở lại hồ sơ.'); })
      .finally(() => { if (request === repairHistoryRequest.current) setRepairHistoryLoading(false); });
  };
  useEffect(() => {
    if (profileOnly) return;
    const assetId = Number(searchParams.get('assetId'));
    if (!Number.isInteger(assetId) || assetId < 1) return;
    const item = equipmentList.find((row) => row.id === assetId);
    if (item) openEquipmentProfile(item);
  }, [searchParams, equipmentList]);
  useEffect(() => {
    if (!profileOnly) return;
    if (profileAction === 'create') { setIsCreatingEquipment(true); return; }
    if (!profileId) return;
    let active = true;
    void apiClient.get(`/implements/${profileId}`).then((response) => {
      if (!active) return;
      const item = response.data?.data || response.data;
      if (profileAction === 'edit') setEditingEquipment(item);
      else openEquipmentProfile(item);
    }).catch(() => { if (active) setProfileError('Không mở được hồ sơ MMTB. Vui lòng thử lại.'); });
    return () => { active = false; };
  }, [profileOnly, profileId, profileAction]);

  const handleArchiveEquipment = async (item: ImplementItem) => {
    if (isLiquidatedAssignedUnit(item.assignedUnitCode)) return;
    const reason = window.prompt(`Nhập lý do loại biên ${item.code}. Hồ sơ và lịch sử sẽ được giữ lại.`)?.trim();
    if (reason === undefined) return;
    if (reason.length < 3) { alert('Lý do loại biên phải có ít nhất 3 ký tự.'); return; }
    try {
      const response = await apiClient.delete(`/implements/${item.id}`, { data: { reason } });
      const archived = response.data?.data || response.data;
      setEquipmentList((prev) => prev.map((e) => e.id === item.id ? { ...e, ...archived } : e));
    } catch (e: any) {
      alert(e?.response?.data?.message || 'Không thể loại biên MMTB này');
    }
  };

  // 1. Column-Level Quick Search States
  const [searchCode, setSearchCode] = useState('');
  const [searchName, setSearchName] = useState('');
  const [searchLocation, setSearchLocation] = useState('');

  // 2. Advanced / Header Shared Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUnit, setSelectedUnit] = useState(ALL);
  const [selectedLocation, setSelectedLocation] = useState(ALL);
  const categoryParam = searchParams.get('category');
  const [selectedCategory, setSelectedCategory] = useState(categoryParam || ALL);
  const globalKLH = useAppStore((state) => state.selectedKLH);
  const complexCatalog = useScopeCatalog('COMPLEX', !profileOnly);
  const regionCatalog = useScopeCatalog('REGION', !profileOnly);
  const globalRegion = useAppStore((state) => state.selectedRegion);
  const isAreaManager = useAppStore((state) => state.currentUser?.role === 'FARM_MANAGER');
  const [selectedComplex, setSelectedComplex] = useState(globalKLH || ALL);
  const [selectedRegion, setSelectedRegion] = useState(globalRegion || ALL);

  useEffect(() => {
    const cat = searchParams.get('category');
    if (cat) {
      setSelectedCategory(cat);
      setPage(1);
    }
  }, [searchParams]);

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
  const [selectedDomain, setSelectedDomain] = useState<EquipmentDomain>('ALL');
  const [selectedManufacturer, setSelectedManufacturer] = useState(ALL);
  const [selectedModel, setSelectedModel] = useState(ALL);
  const [selectedOrigin, setSelectedOrigin] = useState(ALL);
  const [selectedYear, setSelectedYear] = useState(ALL);
  const [selectedStatus, setSelectedStatus] = useState(ALL);
  const [selectedAlertTier, setSelectedAlertTier] = useState(ALL);
  const [selectedManager, setSelectedManager] = useState(ALL);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const { units: managementFilterUnits, managers: managementFilterManagers } = useManagementFilterCatalog(
    selectedComplex !== ALL ? selectedComplex : undefined,
  );

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);

  // Stats from backend
  const [stats, setStats] = useState({
    total: 0,
    attached: 0,
    inDepot: 0,
    maintenance: 0,
  });
  const [gpsAttached, setGpsAttached] = useState(0);
  const [implementFilterOptions, setImplementFilterOptions] = useState<{
    units: string[];
    locations: string[];
    categories: Array<{ code: string; count: number }>;
    managers: Array<{ id: number; name: string; phone?: string | null; implementCount: number }>;
  }>({ units: [], locations: [], categories: [], managers: [] });

  const loadData = async () => {
    if (profileOnly) return;
    setLoading(true);
    const unit = selectedComplex !== ALL ? selectedComplex : undefined;
    const scopeParam = assetScope === 'ALL' ? undefined : assetScope;

    // 1. Fetch statistics IMMEDIATELY (< 20ms)
    apiService
      .getImplementStatistics({ unit, assetScope: scopeParam, managerUserId: selectedManager !== ALL ? Number(selectedManager) : undefined })
      .then((statsData) => {
        if (statsData) {
          setStats({
            total: statsData.totalImplements || 0,
            attached: statsData.attached || 0,
            inDepot: statsData.inDepot || 0,
            maintenance: statsData.maintenance || 0,
          });
        }
      })
      .catch(() => null);

    apiService
      .getVehicleStatistics({ isAssignable: true, complexCode: unit })
      .then((vehicleStats) => setGpsAttached(vehicleStats?.gpsAttached || 0))
      .catch(() => setGpsAttached(0));

    apiService
      .getImplementFilterOptions({ unit, assetScope: scopeParam, managerUserId: selectedManager !== ALL ? Number(selectedManager) : undefined })
      .then(setImplementFilterOptions)
      .catch(() => setImplementFilterOptions({ units: [], locations: [], categories: [], managers: [] }));

    // 2. Fetch implements list
    try {
      const allData = await apiService.getAllImplements({ unit, assetScope: scopeParam, managerUserId: selectedManager !== ALL ? Number(selectedManager) : undefined });
      if (allData && Array.isArray(allData.items)) {
        setEquipmentList(allData.items);
        if (allData.items.length === 0) {
          useAppStore.getState().setHeaderAlert({
            type: 'warning',
            message: 'Không có nông cụ/thiết bị phụ trợ nào theo bộ lọc.',
          });
        }
      }
    } catch (err) {
      console.error('Lỗi nạp danh sách thiết bị đính kèm:', err);
      useAppStore.getState().setHeaderAlert({
        type: 'error',
        message: 'Lỗi kết nối máy chủ khi nạp danh mục nông cụ.',
      });
    } finally {
      setLoading(false);
    }
  };

  // Lắng nghe sự kiện làm mới từ nút trên Header
  useEffect(() => {
    const handlePageRefresh = () => {
      void loadData();
    };
    window.addEventListener('thaco_refresh_current_page', handlePageRefresh);
    return () => window.removeEventListener('thaco_refresh_current_page', handlePageRefresh);
  }, [selectedComplex, selectedManager, assetScope]);




  useEffect(() => {
    void loadData();
  }, [selectedComplex, selectedManager]);

  // Helper trích xuất thông tin
  const getProp = (text: string | null | undefined, prefix: string): string => {
    if (!text) return '';
    const match = text.normalize('NFC').match(new RegExp(`${prefix}:\\s*([^·]+)`));
    return match ? match[1].normalize('NFC').trim() : '';
  };

  const getItemManager = (item: ImplementItem) => item.managementUnit?.managerAssignments?.[0]?.manager?.fullName
    || (item.managerName?.normalize('NFC').trim())
    || getProp(item.standardPurpose, 'Quản lý')
    || '—';
  const getItemManagerId = (item: ImplementItem) => item.managementUnit?.managerAssignments?.[0]?.manager?.id;
  const getItemLocation = (item: ImplementItem) => (item.gatheringLocation?.normalize('NFC').trim()) || getProp(item.standardPurpose, 'Nơi tập kết') || '—';
  const getItemPhone = (item: ImplementItem) => item.managementUnit?.managerAssignments?.[0]?.manager?.phone
    || (item.managerPhone?.normalize('NFC').trim())
    || getProp(item.standardPurpose, 'Zalo/SĐT')
    || '';
  const getItemUnit = (item: ImplementItem) =>
    item.managementUnit?.name?.normalize('NFC').trim()
    || item.assignedUnitCode?.normalize('NFC').trim()
    || item.currentVehicle?.assignedUnitCode?.normalize('NFC').trim()
    || getProp(item.standardPurpose, 'Đơn vị')?.normalize('NFC').trim()
    || '';
  const getItemBrand = (item: ImplementItem) => getProp(item.standardPurpose, 'Hãng') || '—';
  const getItemModel = (item: ImplementItem) => getProp(item.standardPurpose, 'Model') || '—';
  const getItemPurchaseCondition = (item: ImplementItem) => getProp(item.standardPurpose, 'Tình trạng mua') || getProp(item.standardPurpose, 'Tình trạng mua sắm') || getProp(item.standardPurpose, 'Tình trạng khi tiếp nhận') || '—';
  const getItemYear = (item: ImplementItem) => getProp(item.standardPurpose, 'Năm SX') || '—';
  const getItemNotes = (item: ImplementItem) => getProp(item.standardPurpose, 'Ghi chú') || '—';

  // Helper so khớp đơn vị sử dụng và nơi tập kết chính xác, hỗ trợ cả Unicode composed/decomposed & casing
  const isItemInUnit = (item: ImplementItem, targetUnit: string): boolean => {
    if (targetUnit === '__UNASSIGNED__') {
      const u = getItemUnit(item);
      return !u || u === '—' || u.includes('Chưa');
    }
    const targetUnitId = Number(targetUnit);
    if (Number.isInteger(targetUnitId) && targetUnitId > 0) return item.managementUnitId === targetUnitId || item.managementUnit?.id === targetUnitId;
    const u = getItemUnit(item).normalize('NFC').toLowerCase();
    const selU = targetUnit.normalize('NFC').toLowerCase();
    const purpose = (item.standardPurpose || '').normalize('NFC').toLowerCase();
    return u === selU || (!!u && (u.includes(selU) || selU.includes(u))) || (!!purpose && purpose.includes(selU));
  };

  const isItemInLocation = (item: ImplementItem, targetLoc: string): boolean => {
    if (targetLoc === '__UNASSIGNED__') {
      const loc = getItemLocation(item);
      return !loc || loc === '—' || loc.includes('Chưa');
    }
    const loc = getItemLocation(item).normalize('NFC').toLowerCase();
    const selLoc = targetLoc.normalize('NFC').toLowerCase();
    const purpose = (item.standardPurpose || '').normalize('NFC').toLowerCase();
    return loc === selLoc || (!!loc && (loc.includes(selLoc) || selLoc.includes(loc))) || (!!purpose && purpose.includes(selLoc));
  };

  // Xác định Khu liên hợp & Khu vực địa lý thực tế
  const getItemComplex = (item: ImplementItem): string => item.unit?.normalize('NFC').trim() || '';

  const getItemRegion = (item: ImplementItem): string => {
    if (item.currentVehicle?.regionCode) return item.currentVehicle.regionCode;
    const text = (((item.standardPurpose || '') + ' ' + (item.gatheringLocation || '') + ' ' + (getItemUnit(item) || '') + ' ' + (item.unit || '') + ' ' + (item.managerName || ''))).normalize('NFC').toUpperCase();
    if (text.includes('DP')) return 'DP';
    if (text.includes('LP')) return 'LP';
    if (text.includes('AD')) return 'AD';
    return '';
  };

  // Lọc danh sách gốc theo Khu liên hợp đã chọn
  const klhEquipment = useMemo(() => {
    if (!selectedComplex || selectedComplex === ALL) return equipmentList;
    return equipmentList.filter((item) => getItemComplex(item) === selectedComplex);
  }, [equipmentList, selectedComplex]);

  // Thống kê nhanh tự động nhảy theo Khu liên hợp
  const dynamicStats = useMemo(() => {
    const list = klhEquipment;
    const total = list.length;
    const attached = list.filter((it) => isEquipmentAttached(it)).length;
    const inDepot = list.filter((it) => assetOperatingState(it) === 'READY' && !isEquipmentAttached(it)).length;
    const maintenance = list.filter((it) => assetOperatingState(it) === 'MAINTENANCE').length;
    const repair = list.filter((it) => assetOperatingState(it) === 'REPAIR').length;
    const workshop = list.filter(item => assetOperatingState(item) === 'WORKSHOP').length;
    const gpsCount = list.filter((it) => it.currentVehicleId !== null && it.currentVehicleId !== undefined).length;
    const unassignedUnit = list.filter((it) => isItemInUnit(it, '__UNASSIGNED__')).length;

    const nongNghiep = list.filter((it) => getEquipmentDomain(it) === 'NONG_NGHIEP').length;
    const congTrinh = list.filter((it) => getEquipmentDomain(it) === 'CONG_TRINH').length;
    const vanChuyen = list.filter((it) => getEquipmentDomain(it) === 'VAN_CHUYEN').length;

    const danCay = list.filter((it) => it.category === 'DAN_CAY').length;
    const danBuaXoi = list.filter((it) => it.category === 'DAN_BUA' || it.category === 'DAN_XOI').length;
    const danRaiPhan = list.filter((it) => it.category === 'DAN_RAI_PHAN').length;
    const danPhunThuoc = list.filter((it) => it.category === 'DAN_PHUN_THUOC').length;
    const roMooc = list.filter((it) => it.category === 'RO_MOOC').length;

    return {
      total,
      attached,
      inDepot,
      maintenance,
      repair,
      workshop,
      gpsCount,
      unassignedUnit,
      nongNghiep,
      congTrinh,
      vanChuyen,
      danCay,
      danBuaXoi,
      danRaiPhan,
      danPhunThuoc,
      roMooc,
    };
  }, [klhEquipment]);

  const categoryOptions = useMemo(() => {
    if (implementFilterOptions.categories.length) return implementFilterOptions.categories.map((item) => item.code);
    const s = new Set<string>();
    klhEquipment.forEach((it) => {
      if (it.category) s.add(it.category);
    });
    return Array.from(s).sort();
  }, [klhEquipment, implementFilterOptions.categories]);

  const brandOptions = useMemo(() => {
    const s = new Set<string>();
    klhEquipment.forEach((it) => {
      const b = getItemBrand(it);
      if (b && b !== '—') s.add(b);
    });
    return Array.from(s).sort();
  }, [klhEquipment]);

  const modelOptions = useMemo(() => {
    const s = new Set<string>();
    klhEquipment.forEach((it) => {
      const m = getItemModel(it);
      if (m && m !== '—') s.add(m);
    });
    return Array.from(s).sort();
  }, [klhEquipment]);

  const originOptions = useMemo(() => {
    const s = new Set<string>();
    klhEquipment.forEach((it) => {
      const o = getProp(it.standardPurpose, 'Xuất xứ');
      if (o && o !== '—') s.add(o);
    });
    return Array.from(s).sort();
  }, [klhEquipment]);

  const yearOptions = useMemo(() => {
    const s = new Set<string>();
    klhEquipment.forEach((it) => {
      const y = getItemYear(it);
      if (y && y !== '—') s.add(y);
    });
    return Array.from(s).sort((a, b) => Number(b) - Number(a));
  }, [klhEquipment]);

  // SelectOptions cho SearchableSelect (Đồng bộ nhãn chuẩn với Hồ sơ xe)
  const unitSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = klhEquipment.filter((it) => isItemInUnit(it, '__UNASSIGNED__')).length;
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa phân bổ đơn vị (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} bộ`,
      });
    }
    managementFilterUnits.forEach((unit) => {
      const count = klhEquipment.filter((it) => isItemInUnit(it, String(unit.id))).length;
      list.push({
        value: String(unit.id),
        label: unit.name,
        subLabel: `${count.toLocaleString('vi-VN')} bộ`,
      });
    });
    return list;
  }, [managementFilterUnits, klhEquipment]);

  const locationOptions = useMemo(() => {
    if (implementFilterOptions.locations.length) return implementFilterOptions.locations;
    const s = new Set<string>();
    klhEquipment.forEach((it) => {
      const l = getItemLocation(it);
      if (l && l !== '—') s.add(l);
    });
    return Array.from(s).sort();
  }, [klhEquipment, implementFilterOptions.locations]);

  const locationSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = klhEquipment.filter((it) => isItemInLocation(it, '__UNASSIGNED__')).length;
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa có nơi tập kết (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} bộ`,
      });
    }
    locationOptions.forEach((l) => {
      const count = klhEquipment.filter((it) => isItemInLocation(it, l)).length;
      list.push({
        value: l,
        label: l,
        subLabel: `${count.toLocaleString('vi-VN')} bộ`,
      });
    });
    return list;
  }, [locationOptions, klhEquipment]);

  const categoryCounts = useMemo(() => {
    if (implementFilterOptions.categories.length) {
      return Object.fromEntries(implementFilterOptions.categories.map((item) => [item.code, item.count]));
    }
    const counts: Record<string, number> = {};
    klhEquipment.forEach((it) => {
      if (it.category) counts[it.category] = (counts[it.category] || 0) + 1;
    });
    return counts;
  }, [klhEquipment, implementFilterOptions.categories]);

  const categorySelectOptions = useMemo<SelectOption[]>(() => {
    return categoryOptions.map((c) => ({
      value: c,
      label: CATEGORY_NAMES[c]?.label || c,
      subLabel: `${categoryCounts[c] || 0} bộ`,
    }));
  }, [categoryOptions, categoryCounts]);

  const complexSelectOptions: SelectOption[] = complexCatalog?.map(({ code, name }) => ({ value: code, label: name })) || [];

  const regionSelectOptions = useMemo<SelectOption[]>(() => {
    const counts: Record<string, number> = {};
    klhEquipment.forEach((it) => {
      const r = getItemRegion(it);
      counts[r] = (counts[r] || 0) + 1;
    });
    const options = (regionCatalog || [])
      .filter(row => selectedComplex === ALL || row.parentCode === selectedComplex)
      .map(row => [row.metadataJson?.vehicleRegionCode || row.code, row.name] as const);
    return [...new Map(options)].map(([value, label]) => ({ value, label, subLabel: `${counts[value] || 0} bộ` }));
  }, [klhEquipment, regionCatalog, selectedComplex]);

  const manufacturerSelectOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    let unassignedCount = 0;
    klhEquipment.forEach((it) => {
      const b = getItemBrand(it);
      if (b && b !== '—') counts.set(b, (counts.get(b) || 0) + 1);
      else unassignedCount += 1;
    });
    const list: SelectOption[] = [];
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa có thông tin hãng (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} bộ`,
      });
    }
    brandOptions.forEach((b) => {
      list.push({
        value: b,
        label: b,
        subLabel: `${(counts.get(b) || 0).toLocaleString('vi-VN')} bộ`,
      });
    });
    return list;
  }, [brandOptions, klhEquipment]);

  const modelSelectOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    let unassignedCount = 0;
    klhEquipment.forEach((it) => {
      const m = getItemModel(it);
      if (m && m !== '—') counts.set(m, (counts.get(m) || 0) + 1);
      else unassignedCount += 1;
    });
    const list: SelectOption[] = [];
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa có thông tin model (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} bộ`,
      });
    }
    modelOptions.forEach((m) => {
      list.push({
        value: m,
        label: m,
        subLabel: `${(counts.get(m) || 0).toLocaleString('vi-VN')} bộ`,
      });
    });
    return list;
  }, [modelOptions, klhEquipment]);

  const originSelectOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    let unassignedCount = 0;
    klhEquipment.forEach((it) => {
      const o = getProp(it.standardPurpose, 'Xuất xứ');
      if (o && o !== '—') counts.set(o, (counts.get(o) || 0) + 1);
      else unassignedCount += 1;
    });
    const list: SelectOption[] = [];
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa rõ xuất xứ (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} bộ`,
      });
    }
    originOptions.forEach((o) => {
      list.push({
        value: o,
        label: o,
        subLabel: `${(counts.get(o) || 0).toLocaleString('vi-VN')} bộ`,
      });
    });
    return list;
  }, [originOptions, klhEquipment]);

  const yearSelectOptions = useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    let unassignedCount = 0;
    klhEquipment.forEach((it) => {
      const y = getItemYear(it);
      if (y && y !== '—') counts.set(y, (counts.get(y) || 0) + 1);
      else unassignedCount += 1;
    });
    const list: SelectOption[] = [];
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa rõ năm sản xuất (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} bộ`,
      });
    }
    yearOptions.forEach((y) => {
      list.push({
        value: y,
        label: `Năm ${y}`,
        subLabel: `${(counts.get(y) || 0).toLocaleString('vi-VN')} bộ`,
      });
    });
    return list;
  }, [yearOptions, klhEquipment]);

  const statusSelectOptions = useMemo<SelectOption[]>(() => [
    { value: 'active', label: fleetOperatingLabels.READY, subLabel: `${dynamicStats.inDepot} bộ` },
    { value: 'ATTACHED', label: 'Đang gắn trên xe', subLabel: `${dynamicStats.attached} bộ` },
    { value: 'maintenance', label: fleetOperatingLabels.MAINTENANCE, subLabel: `${dynamicStats.maintenance} bộ` },
    { value: 'repair', label: fleetOperatingLabels.REPAIR, subLabel: `${dynamicStats.repair} bộ` },
    { value: 'workshop', label: fleetOperatingLabels.WORKSHOP, subLabel: String(dynamicStats.workshop) },
    { value: 'IN_DEPOT', label: 'Lưu tại bãi tập kết', subLabel: `${dynamicStats.inDepot} bộ` },
  ], [dynamicStats, statusNames]);

  const alertTierSelectOptions = useMemo<SelectOption[]>(() => [
    { value: 'RED', label: 'Cảnh báo Đỏ (≤20h / Hư hỏng)', subLabel: `${dynamicStats.repair} bộ` },
    { value: 'AMBER', label: 'Cảnh báo Vàng (≤50h / Mòn chảo)', subLabel: `${dynamicStats.maintenance} bộ` },
    { value: 'GREEN', label: 'Bình thường (Xanh)', subLabel: `${dynamicStats.attached + dynamicStats.inDepot} bộ` },
  ], [dynamicStats, statusNames]);

  const managerSelectOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [];
    const unassignedCount = klhEquipment.filter((it) => !getItemManagerId(it)).length;
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa phân nhân sự quản lý (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} thiết bị`,
      });
    }
    const contextualCounts = new Map(implementFilterOptions.managers.map((manager) => [manager.id, manager.implementCount]));
    managementFilterManagers.forEach((manager) => {
      list.push({
        value: String(manager.id),
        label: manager.name,
        subLabel: [manager.phone, `${(contextualCounts.get(manager.id) ?? 0).toLocaleString('vi-VN')} thiết bị`].filter(Boolean).join(' · '),
      });
    });
    return list;
  }, [managementFilterManagers, implementFilterOptions.managers, klhEquipment]);

  // Đếm số lượng bộ lọc đang active
  const activeFilterCount = [
    searchTerm.trim() ? 'search' : '',
    searchCode.trim() ? 'code' : '',
    searchName.trim() ? 'name' : '',
    searchLocation.trim() ? 'loc' : '',
    selectedUnit !== ALL ? selectedUnit : '',
    selectedLocation !== ALL ? selectedLocation : '',
    selectedCategory !== ALL ? selectedCategory : '',
    selectedComplex !== ALL ? selectedComplex : '',
    selectedRegion !== ALL ? selectedRegion : '',
    selectedManufacturer !== ALL ? selectedManufacturer : '',
    selectedModel !== ALL ? selectedModel : '',
    selectedOrigin !== ALL ? selectedOrigin : '',
    selectedYear !== ALL ? selectedYear : '',
    selectedStatus !== ALL ? selectedStatus : '',
    selectedAlertTier !== ALL ? selectedAlertTier : '',
    selectedManager !== ALL ? selectedManager : '',
  ].filter(Boolean).length;

  const resetFilters = () => {
    setSearchTerm('');
    setSearchCode('');
    setSearchName('');
    setSearchLocation('');
    setSelectedUnit(ALL);
    setSelectedLocation(ALL);
    setSelectedCategory(ALL);
    setSelectedComplex(ALL);
    setSelectedRegion(ALL);
    setSelectedManufacturer(ALL);
    setSelectedModel(ALL);
    setSelectedOrigin(ALL);
    setSelectedYear(ALL);
    setSelectedStatus(ALL);
    setSelectedAlertTier(ALL);
    setSelectedManager(ALL);
    setPage(1);
  };

  // Filtered items theo cả bộ lọc nâng cao và từng cột
  const filteredList = useMemo(() => {
    return klhEquipment.filter((item) => {
      // 1. Tab Filter
      if (activeTab === 'attached' && !isEquipmentAttached(item)) return false;
      const state = assetOperatingState(item);
      if (activeTab === 'in_depot' && (state !== 'READY' || isEquipmentAttached(item))) return false;
      if (activeTab === 'maintenance' && state !== 'MAINTENANCE') return false;
      if (activeTab === 'repair' && state !== 'REPAIR') return false;
      if (vehicleIdFilter && String(item.currentVehicleId || '') !== vehicleIdFilter) return false;

      // 3. Region Filter (Khu vực địa lý: DP, LP, AD, KLH)
      if (selectedRegion !== ALL) {
        const itemRegion = getItemRegion(item);
        if (itemRegion !== selectedRegion) return false;
      }

      // 4. Unit Filter (Đơn vị sử dụng)
      if (selectedUnit !== ALL) {
        if (!isItemInUnit(item, selectedUnit)) return false;
      }

      // 4.1. Location Filter (Đơn vị / Nơi tập kết)
      if (selectedLocation !== ALL) {
        if (!isItemInLocation(item, selectedLocation)) return false;
      }

      if (selectedManager !== ALL) {
        if (selectedManager === '__UNASSIGNED__') {
          if (getItemManagerId(item)) return false;
        } else if (getItemManagerId(item) !== Number(selectedManager)) {
          return false;
        }
      }

      // 4.5. Domain Filter (Lĩnh vực: Nông nghiệp, Công trình, Vận chuyển)
      if (selectedDomain !== 'ALL') {
        if (getEquipmentDomain(item) !== selectedDomain) return false;
      }

      // 5. Category Filter (Chủng loại)
      if (selectedCategory !== ALL) {
        if (selectedCategory === 'DAN_BUA_XOI') {
          if (item.category !== 'DAN_BUA' && item.category !== 'DAN_XOI') return false;
        } else if (item.category !== selectedCategory) {
          return false;
        }
      }

      // 6. Manufacturer Filter (Hãng / Nhãn hiệu)
      if (selectedManufacturer !== ALL) {
        if (selectedManufacturer === '__UNASSIGNED__') {
          const b = getItemBrand(item);
          if (b && b !== '—') return false;
        } else {
          const b = getItemBrand(item);
          if (b !== selectedManufacturer) return false;
        }
      }

      // 7. Model Filter
      if (selectedModel !== ALL) {
        if (selectedModel === '__UNASSIGNED__') {
          const m = getItemModel(item);
          if (m && m !== '—') return false;
        } else {
          const m = getItemModel(item);
          if (m !== selectedModel) return false;
        }
      }

      // 8. Origin Filter (Xuất xứ)
      if (selectedOrigin !== ALL) {
        if (selectedOrigin === '__UNASSIGNED__') {
          const o = getProp(item.standardPurpose, 'Xuất xứ');
          if (o && o !== '—') return false;
        } else {
          const o = getProp(item.standardPurpose, 'Xuất xứ');
          if (o !== selectedOrigin) return false;
        }
      }

      // 9. Year Filter (Năm sản xuất)
      if (selectedYear !== ALL) {
        if (selectedYear === '__UNASSIGNED__') {
          const y = getItemYear(item);
          if (y && y !== '—') return false;
        } else {
          const y = getItemYear(item);
          if (y !== selectedYear) return false;
        }
      }

      // 10. Status Filter (Trạng thái hệ thống)
      if (selectedStatus !== ALL) {
        if (selectedStatus === 'active' && (state !== 'READY' && state !== 'ACTIVE')) return false;
        if (selectedStatus === 'maintenance' && state !== 'MAINTENANCE') return false;
        if (selectedStatus === 'workshop' && state !== 'WORKSHOP') return false;
        if (selectedStatus === 'repair' && state !== 'REPAIR') return false;
        if (selectedStatus === 'ATTACHED' && !isEquipmentAttached(item)) return false;
        if (selectedStatus === 'IN_DEPOT' && (state !== 'READY' || isEquipmentAttached(item))) return false;
      }

      // 11. Condition Filter (Tình trạng kỹ thuật)

      // 12. AlertTier Filter (Cảnh báo bảo dưỡng)
      if (selectedAlertTier !== ALL) {
        if (selectedAlertTier === 'RED' && state !== 'REPAIR') return false;
        if (selectedAlertTier === 'AMBER' && state !== 'MAINTENANCE') return false;
        if (selectedAlertTier === 'GREEN' && (state !== 'READY' && state !== 'ACTIVE')) return false;
      }

      // 13. Column-Level Quick Searches
      if (searchCode.trim()) {
        const q = searchCode.toLowerCase().trim();
        if (!item.code.toLowerCase().includes(q)) return false;
      }

      if (searchName.trim()) {
        const q = searchName.toLowerCase().trim();
        const b = getItemBrand(item).toLowerCase();
        const m = getItemModel(item).toLowerCase();
        const c = (CATEGORY_NAMES[item.category]?.label || item.category).toLowerCase();
        if (!item.name.toLowerCase().includes(q) && !b.includes(q) && !m.includes(q) && !c.includes(q)) {
          return false;
        }
      }

      if (searchLocation.trim()) {
        const q = searchLocation.toLowerCase().trim();
        const loc = getItemLocation(item).toLowerCase();
        const mgr = getItemManager(item).toLowerCase();
        if (!loc.includes(q) && !mgr.includes(q)) return false;
      }

      // 14. Top General Search (nếu có nhập)
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        const matchCode = item.code.toLowerCase().includes(query);
        const matchName = item.name.toLowerCase().includes(query);
        const matchMgr = getItemManager(item).toLowerCase().includes(query);
        const matchLoc = getItemLocation(item).toLowerCase().includes(query);
        const matchVehicle = item.currentVehicle?.code?.toLowerCase().includes(query) ||
                             item.currentVehicle?.name?.toLowerCase().includes(query);
        const matchPurpose = (item.standardPurpose || '').toLowerCase().includes(query);
        if (!matchCode && !matchName && !matchMgr && !matchLoc && !matchVehicle && !matchPurpose) return false;
      }

      return true;
    });
  }, [
    equipmentList,
    activeTab,
    selectedComplex,
    selectedRegion,
    selectedUnit,
    selectedCategory,
    selectedManufacturer,
    selectedModel,
    selectedOrigin,
    selectedYear,
    selectedStatus,
    selectedAlertTier,
    selectedManager,
    searchCode,
    searchName,
    searchLocation,
    searchTerm,
    selectedDomain,
    vehicleIdFilter,
  ]);

  // Paginated slice
  const paginatedList = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredList.slice(start, start + pageSize);
  }, [filteredList, page, pageSize]);

  const totalPages = Math.ceil(filteredList.length / pageSize) || 1;

  // Handle Attach Vehicle Modal
  const openAttachModal = async (item: ImplementItem) => {
    setAttachingItem(item);
    setSelectedVehicleId('');
    setAttachMessage(null);
    try {
      const vehicles = await apiService.getCompatibleVehiclesForImplement(item.id, item.unit);
      setAvailableVehicles(vehicles);
    } catch (e) {
      console.error(e);
    }
  };

  const handleConfirmAttach = async () => {
    if (!attachingItem || !selectedVehicleId) return;
    setAttachingLoading(true);
    setAttachMessage(null);
    try {
      const vId = parseInt(selectedVehicleId.replace(/\D/g, ''), 10);
      await apiService.attachImplement(attachingItem.id, vId);
      setAttachMessage({ type: 'success', text: 'Gắn thiết bị vào xe cơ giới thành công!' });
      setTimeout(() => {
        setAttachingItem(null);
        void loadData();
        onProfileSaved?.();
      }, 700);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Không thể gắn xe.';
      setAttachMessage({ type: 'error', text: Array.isArray(msg) ? msg.join(', ') : msg });
    } finally {
      setAttachingLoading(false);
    }
  };

  const handleDetach = async (item: ImplementItem) => {
    if (!window.confirm(`Xác nhận tháo nông cụ ${item.code} - ${item.name} về lại bãi tập kết?`)) return;
    try {
      await apiService.detachImplement(item.id, 'Tháo hoàn thành ca máy');
      setSelectedEquipment(null);
      void loadData();
      onProfileSaved?.();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Lỗi khi tháo nông cụ.');
    }
  };

  // Handle Export Excel
  const handleExportExcel = async (advance: AdvanceExcelExport) => {
    try {
      const exportData = filteredList.map((item, idx) => ({
        'STT': idx + 1,
        'MÃ MMTB MỚI': item.code,
        'TÊN MMTB': item.name,
        'CHỦNG LOẠI': CATEGORY_NAMES[item.category]?.label || item.category,
        'TÌNH TRẠNG MUA': getItemPurchaseCondition(item),
        'ĐƠN VỊ QUẢN LÝ': getItemUnit(item),
        'THƯƠNG HIỆU': getItemBrand(item),
        'MODEL': getItemModel(item),
        'NĂM SX': getItemYear(item),
        'NHÂN SỰ QUẢN LÝ': getItemManager(item),
        'ĐỊA CHỈ (NƠI TẬP KẾT)': getItemLocation(item),
        'SỐ LIÊN LẠC (ZALO)': getItemPhone(item),
        'TRẠNG THÁI VẬN HÀNH': statusMeta(item).label,
        'XE ĐANG GẮN KÈM': item.currentVehicle ? `${item.currentVehicle.code} - ${item.currentVehicle.name}` : 'Chưa gắn xe',
        'GHI CHÚ TỪ EXCEL': item.standardPurpose || '',
      }));

      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'DS_NONG_CU_THIET_BI');
      await advance('download');
      XLSX.writeFile(
        workbook,
        `DS_NONG_CU_THIET_BI_THACO_AGRI${selectedComplex === ALL ? '' : `_${selectedComplex}`}_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (error) {
      console.error('Không thể xuất Excel', error);
      alert('Không thể xuất Excel từ dữ liệu đang lọc.');
    }
  };

  // --------------------------------------------------------------------------
  // TABLE COLUMNS DEFINITION
  // --------------------------------------------------------------------------
  // 1. COMPACT COLUMNS (Bảng Vận Hành Thu Gọn)
  const compactColumns: Column<ImplementItem>[] = [
    {
      key: 'code',
      title: 'MÃ NÔNG CỤ & ERP',
      sortable: true,
      width: '160px',
      render: (item) => (
        <div>
          <button
            type="button"
            onClick={() => openEquipmentProfile(item)}
            className="text-left font-mono text-xs font-extrabold text-[#15803d] hover:underline"
          >
            {item.code}
          </button>
          <div className="flex items-center gap-1 mt-0.5">
            <span className="inline-flex rounded border border-emerald-200 bg-emerald-50 px-1 py-0.2 font-mono text-[9px] font-bold text-emerald-800">
              {getItemPurchaseCondition(item)}
            </span>
          </div>
        </div>
      ),
      filterElement: (
        <div className="relative">
          <Search className="absolute left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            placeholder="Lọc mã/tên..."
            className="h-7 w-full rounded border border-slate-300 bg-white pl-5 pr-1 text-[11px] text-slate-800 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
          />
        </div>
      ),
    },
    {
      key: 'name',
      title: 'TÊN THIẾT BỊ & CHỦNG LOẠI',
      sortable: true,
      render: (item) => {
        const domain = getEquipmentDomain(item);
        const domainMeta = DOMAIN_META[domain];
        return (
          <div className="max-w-[280px] whitespace-normal">
            <div className="text-xs font-bold text-slate-900 leading-tight">
              {item.name}
            </div>
            <div className="text-[10px] font-semibold text-slate-500 mt-0.5 flex flex-wrap items-center gap-1">
              <span className={`inline-flex items-center rounded px-1.5 py-0.2 text-[9px] font-bold border ${domainMeta.badge}`}>
                {domainMeta.label}
              </span>
              <span className={`inline-flex items-center rounded px-1.5 py-0.2 text-[9px] font-bold border ${CATEGORY_NAMES[item.category]?.badge}`}>
                {CATEGORY_NAMES[item.category]?.label || item.category}
              </span>
              {getItemBrand(item) !== '—' && <span>{getItemBrand(item)}</span>}
            </div>
          </div>
        );
      },
      filterElement: (
        <SelectText
          value={selectedCategory}
          onChange={value => {
            setSelectedCategory(value);
            setPage(1);
          }}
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
      key: 'year',
      title: 'BIỂN SỐ / NĂM SX',
      sortable: true,
      width: '140px',
      render: (item) => {
        const year = getItemYear(item);
        const origin = getProp(item.standardPurpose, 'Xuất xứ') || 'VN';
        return (
          <div>
            <span className="text-[10px] text-slate-400 italic">Chưa gắn biển</span>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {origin}{year !== '—' ? ` · SX ${year}` : ''}
            </div>
          </div>
        );
      },
      filterElement: (
        <SelectText
          value={selectedYear}
          onChange={value => {
            setSelectedYear(value);
            setPage(1);
          }}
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
      key: 'unit',
      title: 'ĐƠN VỊ & NƠI TẬP KẾT',
      sortable: true,
      width: '210px',
      render: (item) => {
        const unit = getItemUnit(item);
        const isUnassigned = !unit || unit === '—' || unit.includes('Chưa');
        const unitDisplay = isUnassigned ? 'Chưa phân bổ' : unit;
        const locationName = getItemLocation(item);
        const manager = getItemManager(item);
        const phone = getItemPhone(item);
        return (
          <div>
            <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold border ${
              isUnassigned ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-100 text-slate-800 border-slate-200'
            }`}>
              <Building2 className="h-3 w-3 text-slate-500" />
              {unitDisplay}
            </span>
            {locationName && (
              <div className="mt-1 flex items-center gap-1 text-[11px] font-bold text-emerald-800">
                <MapPin className="h-3 w-3 text-emerald-600 shrink-0" />
                <span className="truncate max-w-[150px]" title={locationName}>{locationName}</span>
              </div>
            )}
            {manager && manager !== 'Ban Cơ Giới' && (
              <div className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-blue-700">
                <UserCheck className="h-2.5 w-2.5 text-blue-500 shrink-0" />
                <span>{manager}</span>
                {phone && <span className="text-slate-400 font-mono">({phone})</span>}
              </div>
            )}
          </div>
        );
      },
      filterElement: (
        <SelectText
          value={selectedLocation !== ALL ? selectedLocation : selectedUnit}
          onChange={value => {
            const val = value;
            if (val === ALL) {
              setSelectedLocation(ALL);
              setSelectedUnit(ALL);
            } else if (locationOptions.includes(val)) {
              setSelectedLocation(val);
              setSelectedUnit(ALL);
            } else {
              setSelectedUnit(val);
              setSelectedLocation(ALL);
            }
            setPage(1);
          }}
          className="h-7 w-full rounded border border-slate-300 bg-white px-1 text-[11px] text-slate-800 outline-none focus:border-emerald-600"
        >
          <option value={ALL}>Tất cả đơn vị</option>
          {unitSelectOptions.length > 0 && (
            <optgroup label="🏢 Đơn vị sử dụng">
              {unitSelectOptions.map((u) => (
                <option key={`unit-${u.value}`} value={u.value}>
                  {u.label}
                </option>
              ))}
            </optgroup>
          )}
          {locationOptions.length > 0 && (
            <optgroup label="📍 Nơi tập kết">
              {locationSelectOptions.map((l) => (
                <option key={`loc-${l.value}`} value={l.value}>
                  {l.label}
                </option>
              ))}
            </optgroup>
          )}
        </SelectText>
      ),
    },
    {
      key: 'status',
      title: 'TRẠNG THÁI & TÌNH TRẠNG KT',
      sortable: true,
      width: '200px',
      render: (item) => {
        const meta = statusMeta(item);
        return (
          <div>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
              {meta.label}
            </span>
            {item.currentVehicle && (
              <div className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                <Tractor className="h-3 w-3 text-sky-600" />
                <span>{item.currentVehicle.name}</span>
              </div>
            )}
          </div>
        );
      },
      filterElement: (
        <SelectText
          value={selectedStatus}
          onChange={value => {
            setSelectedStatus(value);
            setPage(1);
          }}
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
      render: (item) => (
        <AuditUserPopover
          createdDate="—"
          createdUser="—"
          updatedDate="—"
          updatedUser="—"
          title={`Xem thông tin tạo/sửa của ${item.name}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      width: '130px',
      align: 'center',
      render: (item) => {
        const isAttached = isEquipmentAttached(item);
        const isMaintenance = item.status === 'MAINTENANCE';
        return (
          <div className="flex items-center justify-center gap-1">
            <TableRowActions
              onView={() => openEquipmentProfile(item)}
              onEdit={() => setEditingEquipment(item)}
              onDelete={() => handleArchiveEquipment(item)}
              viewTitle="Xem chi tiết lý lịch nông cụ"
              editTitle="Chỉnh sửa nông cụ"
              deleteTitle="Loại biên MMTB"
              archive
              disabledDelete={isLiquidatedAssignedUnit(item.assignedUnitCode)}
            />
            {isAttached ? (
              <button
                type="button"
                onClick={() => void handleDetach(item)}
                className="p-1 text-slate-500 hover:text-rose-600 rounded transition-colors cursor-pointer"
                title="Tháo nông cụ khỏi xe đưa về bãi"
              >
                <Unlink className="w-3.5 h-3.5 text-rose-500" />
              </button>
            ) : !isMaintenance && item.usageMode === 'ATTACHABLE' ? (
              <button
                type="button"
                onClick={() => void openAttachModal(item)}
                className="p-1 text-slate-500 hover:text-sky-600 rounded transition-colors cursor-pointer"
                title="Gán nông cụ vào xe cơ giới"
              >
                <Link2 className="w-3.5 h-3.5 text-sky-600" />
              </button>
            ) : null}
          </div>
        );
      },
      filterElement: (searchTerm || selectedUnit !== ALL || selectedLocation !== ALL || selectedCategory !== ALL || selectedStatus !== ALL || selectedYear !== ALL) ? (
        <button
          type="button"
          onClick={() => {
            setSearchTerm('');
            setSelectedUnit(ALL);
            setSelectedLocation(ALL);
            setSelectedCategory(ALL);
            setSelectedStatus(ALL);
            setSelectedYear(ALL);
            setSelectedComplex(ALL);
            setSelectedRegion(ALL);
            setSelectedManufacturer(ALL);
            setSelectedModel(ALL);
            setSelectedOrigin(ALL);
            setSelectedAlertTier(ALL);
            setPage(1);
          }}
          className="inline-flex items-center justify-center gap-1 rounded bg-rose-50 px-1.5 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 border border-rose-200 w-full transition-colors"
          title="Xóa toàn bộ lọc"
        >
          <RotateCcw className="h-3 w-3" /> Đặt lại
        </button>
      ) : null,
    },
  ];

  // 2. FULL EXCEL COLUMNS (Toàn bộ Cột Chuẩn Excel)
  const fullExcelColumns: Column<ImplementItem>[] = [
    {
      key: 'code',
      title: 'MÃ MMTB MỚI',
      sortable: true,
      width: '145px',
      render: (item) => (
        <div>
          <button
            type="button"
            onClick={() => openEquipmentProfile(item)}
            className="text-left font-mono text-xs font-extrabold text-[#15803d] hover:underline"
          >
            {item.code}
          </button>
          <div className="text-[10px] text-slate-400">{CATEGORY_NAMES[item.category]?.label || item.category}</div>
        </div>
      ),
    },
    {
      key: 'purchaseCondition',
      title: 'TÌNH TRẠNG MUA',
      sortable: true,
      width: '130px',
      render: (item) => <span className="text-xs text-slate-700">{getItemPurchaseCondition(item)}</span>,
    },
    {
      key: 'name',
      title: 'TÊN MMTB',
      sortable: true,
      render: (item) => (
        <div className="max-w-[240px] whitespace-normal">
          <div className="text-xs font-bold text-slate-900">{item.name}</div>
          <div className="text-[10px] text-slate-500">{getItemBrand(item)} {getItemModel(item) !== '—' ? `· ${getItemModel(item)}` : ''}</div>
        </div>
      ),
    },
    {
      key: 'unit',
      title: 'ĐƠN VỊ SỬ DỤNG',
      sortable: true,
      width: '140px',
      render: (item) => <span className="font-bold text-xs text-slate-800">{getItemUnit(item)}</span>,
    },
    {
      key: 'brand',
      title: 'THƯƠNG HIỆU',
      sortable: true,
      width: '130px',
      render: (item) => <span className="text-xs text-slate-800">{getItemBrand(item)}</span>,
    },
    {
      key: 'model',
      title: 'MODEL',
      sortable: true,
      width: '120px',
      render: (item) => <span className="font-mono text-xs text-slate-700">{getItemModel(item)}</span>,
    },
    {
      key: 'year',
      title: 'NĂM SX',
      sortable: true,
      width: '90px',
      render: (item) => <span className="font-mono text-xs text-slate-600">{getItemYear(item)}</span>,
    },
    {
      key: 'managerName',
      title: 'NHÂN SỰ QUẢN LÝ',
      sortable: true,
      width: '160px',
      render: (item) => {
        const mgr = getItemManager(item);
        const phone = getItemPhone(item);
        return (
          <div>
            <div className="font-bold text-xs text-blue-900">{mgr}</div>
            {phone && (
              <div className="text-[10px] text-slate-500 font-mono flex items-center gap-0.5 mt-0.5">
                <Phone className="h-2.5 w-2.5 text-blue-500" />
                {phone}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'gatheringLocation',
      title: 'ĐỊA CHỈ (NƠI TẬP KẾT)',
      sortable: true,
      width: '160px',
      render: (item) => {
        const loc = getItemLocation(item);
        return (
          <div className="flex items-center gap-1 font-bold text-xs text-emerald-800">
            <MapPin className="h-3 w-3 text-emerald-600 shrink-0" />
            <span className="truncate max-w-[140px]" title={loc}>{loc}</span>
          </div>
        );
      },
    },
    {
      key: 'status',
      title: 'TRẠNG THÁI VẬN HÀNH',
      sortable: true,
      width: '150px',
      render: (item) => {
        const meta = statusMeta(item);
        return (
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
            {meta.label}
          </span>
        );
      },
    },
    {
      key: 'user',
      title: 'User',
      width: '70px',
      align: 'center',
      render: (item) => (
        <AuditUserPopover
          createdDate="—"
          createdUser="—"
          updatedDate="—"
          updatedUser="—"
          title={`Xem thông tin tạo/sửa của ${item.name}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      width: '130px',
      align: 'center',
      render: (item) => {
        const isAttached = isEquipmentAttached(item);
        const isMaintenance = item.status === 'MAINTENANCE';
        return (
          <div className="flex items-center justify-center gap-1">
            <TableRowActions
              onView={() => openEquipmentProfile(item)}
              onEdit={() => setEditingEquipment(item)}
              onDelete={() => handleArchiveEquipment(item)}
              viewTitle="Xem chi tiết lý lịch nông cụ"
              editTitle="Chỉnh sửa nông cụ"
              deleteTitle="Loại biên MMTB"
              archive
              disabledDelete={isLiquidatedAssignedUnit(item.assignedUnitCode)}
            />
            {isAttached ? (
              <button
                type="button"
                onClick={() => void handleDetach(item)}
                className="p-1 text-slate-500 hover:text-rose-600 rounded transition-colors cursor-pointer"
                title="Tháo nông cụ khỏi xe đưa về bãi"
              >
                <Unlink className="w-3.5 h-3.5 text-rose-500" />
              </button>
            ) : !isMaintenance && item.usageMode === 'ATTACHABLE' ? (
              <button
                type="button"
                onClick={() => void openAttachModal(item)}
                className="p-1 text-slate-500 hover:text-sky-600 rounded transition-colors cursor-pointer"
                title="Gán nông cụ vào xe cơ giới"
              >
                <Link2 className="w-3.5 h-3.5 text-sky-600" />
              </button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <div hidden={profileOnly} className="space-y-4">


      {/* ═══ ROW 1: TRẠNG THÁI VẬN HÀNH & GIÁM SÁT (6 THẺ ĐỒNG BỘ) ═══ */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isOtherAssets ? 'lg:grid-cols-4' : isAreaManager ? 'lg:grid-cols-5' : 'lg:grid-cols-6'} gap-3`}>
        {/* Row 1 - Card 1: Tất cả thiết bị & Nông cụ */}
        <button
          type="button"
          onClick={() => {
            changeTab('all');
            setSelectedCategory(ALL);
            setPage(1);
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            activeTab === 'all' && selectedCategory === ALL
              ? 'border-blue-500 bg-blue-50/40 ring-2 ring-blue-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-blue-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">{isOtherAssets ? 'Tổng tài sản khác' : 'Tổng thiết bị phụ trợ'}</span>
            <div className="rounded-xl p-2 bg-blue-50 text-blue-600 border border-blue-200">
              <Layers className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {loading ? '...' : dynamicStats.total.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-slate-500 truncate">
            {selectedCategory !== ALL
              ? `Nhóm: ${selectedCategory === 'DAN_BUA_XOI' ? 'Dàn bừa & xới làm đất' : (CATEGORY_NAMES[selectedCategory]?.label || selectedCategory)}`
              : selectedComplex !== ALL
              ? `Phân bổ tại ${complexCatalog?.find(({ code }) => code === selectedComplex)?.name || selectedComplex}`
              : 'Hồ sơ thiết bị trong phạm vi đang xem'}
          </div>
        </button>

        {/* Row 1 - Card 2: Sẵn sàng tại bãi đội */}
        <button
          type="button"
          onClick={() => {
            changeTab(activeTab === 'in_depot' ? 'all' : 'in_depot');
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            activeTab === 'in_depot'
              ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-emerald-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Sẵn sàng tại bãi đội</span>
            <div className="rounded-xl p-2 bg-emerald-50 text-emerald-600">
              <Package className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-emerald-700">
            {loading ? '...' : dynamicStats.inDepot.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-emerald-700 truncate">
            {isOtherAssets ? 'Sẵn sàng sử dụng độc lập' : 'Sẵn sàng gắn vào xe làm đất'}
          </div>
        </button>

        {!isOtherAssets && <>
        {/* Row 1 - Card 3: Đang gắn trên xe */}
        <button
          type="button"
          onClick={() => {
            changeTab(activeTab === 'attached' ? 'all' : 'attached');
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            activeTab === 'attached'
              ? 'border-sky-500 bg-sky-50/40 ring-2 ring-sky-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-sky-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Đang gắn trên xe</span>
            <div className="rounded-xl p-2 bg-sky-50 text-sky-600 border border-sky-200">
              <Tractor className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-sky-700">
            {loading ? '...' : dynamicStats.attached.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-sky-700 truncate">
            Đang theo xe làm việc ngoài đồng
          </div>
        </button>
        </>}

        {/* Row 1 - Card 4: Đang bảo dưỡng */}
        <button
          type="button"
          onClick={() => {
            changeTab(activeTab === 'maintenance' ? 'all' : 'maintenance');
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            activeTab === 'maintenance'
              ? 'border-amber-500 bg-amber-50/40 ring-2 ring-amber-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-amber-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-700">Đang bảo dưỡng</span>
            <div className="rounded-xl p-2 bg-amber-50 text-amber-600">
              <Wrench className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-amber-700">
            {loading ? '...' : dynamicStats.maintenance.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-amber-600 truncate">
            Hao mòn chảo bừa, dao phay
          </div>
        </button>

        {/* Row 1 - Card 5: Đang sửa chữa (Hư hỏng) */}
        <button
          type="button"
          onClick={() => {
            changeTab(activeTab === 'repair' ? 'all' : 'repair');
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            activeTab === 'repair'
              ? 'border-rose-500 bg-rose-50/40 ring-2 ring-rose-500/25 shadow-sm scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-rose-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-700">Đang sửa chữa (Hỏng)</span>
            <div className="rounded-xl p-2 bg-rose-50 text-rose-600">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-rose-700">
            {loading ? '...' : dynamicStats.repair.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-rose-600 truncate">
            Hư hỏng tại Xưởng BTSC
          </div>
        </button>

        {/* Row 1 - Card 6: Thiếu đơn vị sử dụng */}
        {!isOtherAssets && !isAreaManager && (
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
            {loading ? '...' : `${dynamicStats.unassignedUnit.toLocaleString('vi-VN')}/${dynamicStats.total.toLocaleString('vi-VN')} (${dynamicStats.total > 0 ? ((dynamicStats.unassignedUnit / dynamicStats.total) * 100).toFixed(1) : '0'}%)`}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-amber-600 truncate">
            Thiết bị chờ phân bổ →
          </div>
        </button>
        )}
      </div>

      {/* ═══ LĨNH VỰC PHỤ TRỢ ĐA NGÀNH: NÔNG NGHIỆP • CÔNG TRÌNH • VẬN CHUYỂN ═══ */}
      {!isOtherAssets && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Lĩnh vực phụ trợ:</span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => { setSelectedDomain('ALL'); setPage(1); }}
                className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  selectedDomain === 'ALL'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Tất cả ({dynamicStats.total.toLocaleString('vi-VN')})
              </button>
              <button
                type="button"
                onClick={() => { setSelectedDomain(selectedDomain === 'NONG_NGHIEP' ? 'ALL' : 'NONG_NGHIEP'); setPage(1); }}
                className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  selectedDomain === 'NONG_NGHIEP'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                }`}
              >
                <Sprout className="w-3.5 h-3.5" />
                Nông nghiệp ({dynamicStats.nongNghiep.toLocaleString('vi-VN')})
              </button>
              <button
                type="button"
                onClick={() => { setSelectedDomain(selectedDomain === 'CONG_TRINH' ? 'ALL' : 'CONG_TRINH'); setPage(1); }}
                className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  selectedDomain === 'CONG_TRINH'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                Công trình ({dynamicStats.congTrinh.toLocaleString('vi-VN')})
              </button>
              <button
                type="button"
                onClick={() => { setSelectedDomain(selectedDomain === 'VAN_CHUYEN' ? 'ALL' : 'VAN_CHUYEN'); setPage(1); }}
                className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  selectedDomain === 'VAN_CHUYEN'
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200'
                }`}
              >
                <Tractor className="w-3.5 h-3.5" />
                Vận chuyển ({dynamicStats.vanChuyen.toLocaleString('vi-VN')})
              </button>
            </div>
          </div>
          <div className="text-[11px] font-semibold text-slate-500">
            Quản lý {loading ? '…' : equipmentList.length.toLocaleString('vi-VN')} thiết bị phụ trợ (Nông cụ, Gàu máy đào, Rơ-moóc...)
          </div>
        </div>
      )}

      {/* ═══ ROW 2 — PHÂN LOẠI NÔNG CỤ & THIẾT BỊ ĐÍNH KÈM (5 NHÓM - TỔNG 1.026 BỘ) ═══ */}
      {!isOtherAssets && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {/* Card 1: Dàn cày nông nghiệp */}
        <button
          type="button"
          onClick={() => {
            setSelectedCategory((curr) => (curr === 'DAN_CAY' ? ALL : 'DAN_CAY'));
            setPage(1);
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedCategory === 'DAN_CAY'
              ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/30 scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-emerald-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 truncate">Dàn cày nông nghiệp</span>
            <div className="rounded-xl p-2 bg-emerald-50 text-emerald-600 border border-emerald-200">
              <Tractor className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {loading ? '...' : dynamicStats.danCay.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-slate-500 truncate">
            Cày sâu 30-45cm làm đất
          </div>
        </button>

        {/* Card 2: Dàn bừa & xới làm đất */}
        <button
          type="button"
          onClick={() => {
            setSelectedCategory((curr) => (curr === 'DAN_BUA_XOI' ? ALL : 'DAN_BUA_XOI'));
            setPage(1);
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedCategory === 'DAN_BUA_XOI' || selectedCategory === 'DAN_BUA' || selectedCategory === 'DAN_XOI'
              ? 'border-amber-500 bg-amber-50/40 ring-2 ring-amber-500/30 scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-amber-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 truncate">Dàn bừa & xới làm đất</span>
            <div className="rounded-xl p-2 bg-amber-50 text-amber-600 border border-amber-200">
              <Tractor className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {loading ? '...' : dynamicStats.danBuaXoi.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-slate-500 truncate">
            Bừa tơi xốp & lên luống
          </div>
        </button>

        {/* Card 3: Dàn rải phân & bón vôi */}
        <button
          type="button"
          onClick={() => {
            setSelectedCategory((curr) => (curr === 'DAN_RAI_PHAN' ? ALL : 'DAN_RAI_PHAN'));
            setPage(1);
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedCategory === 'DAN_RAI_PHAN'
              ? 'border-orange-500 bg-orange-50/40 ring-2 ring-orange-500/30 scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-orange-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 truncate">Dàn rải phân & bón vôi</span>
            <div className="rounded-xl p-2 bg-orange-50 text-orange-600 border border-orange-200">
              <Sprout className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {loading ? '...' : dynamicStats.danRaiPhan.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-slate-500 truncate">
            Rải phân chuồng, vôi & NPK
          </div>
        </button>

        {/* Card 4: Dàn phun thuốc BVTV */}
        <button
          type="button"
          onClick={() => {
            setSelectedCategory((curr) => (curr === 'DAN_PHUN_THUOC' ? ALL : 'DAN_PHUN_THUOC'));
            setPage(1);
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedCategory === 'DAN_PHUN_THUOC'
              ? 'border-teal-500 bg-teal-50/40 ring-2 ring-teal-500/30 scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-teal-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 truncate">Dàn phun thuốc BVTV</span>
            <div className="rounded-xl p-2 bg-teal-50 text-teal-600 border border-teal-200">
              <Droplets className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {loading ? '...' : dynamicStats.danPhunThuoc.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-slate-500 truncate">
            Phun thuốc cần gập & cao áp
          </div>
        </button>

        {/* Card 5: Rơ-moóc & Moóc kéo */}
        <button
          type="button"
          onClick={() => {
            setSelectedCategory((curr) => (curr === 'RO_MOOC' ? ALL : 'RO_MOOC'));
            setPage(1);
          }}
          className={`relative overflow-hidden p-4 rounded-2xl border text-left transition-all hover:shadow-md cursor-pointer ${
            selectedCategory === 'RO_MOOC'
              ? 'border-purple-500 bg-purple-50/40 ring-2 ring-purple-500/30 scale-[1.01]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <span className="absolute inset-x-0 bottom-0 h-1.5 bg-purple-500" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 truncate">Rơ-moóc & Moóc kéo</span>
            <div className="rounded-xl p-2 bg-purple-50 text-purple-600 border border-purple-200">
              <Tractor className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {loading ? '...' : dynamicStats.roMooc.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-slate-500 truncate">
            Vận chuyển nông sản & vật tư
          </div>
        </button>
      </div>}

      {/* 4. THANH TÌM KIẾM & CHỨC NĂNG VẬN HÀNH */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        {/* ROW 1: HEADER ACTION BUTTONS */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <span className="font-heading text-sm font-extrabold text-slate-800 uppercase tracking-wide">
              {isOtherAssets ? 'Quản lý tài sản khác' : 'Thiết bị phụ trợ xe cơ giới'}
            </span>
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
              {dynamicStats.total.toLocaleString('vi-VN')} bộ thiết bị
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsCreatingEquipment(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-primary bg-primary px-3.5 text-xs font-black text-white shadow-xs transition-all hover:bg-primary-600 hover:scale-[1.01]"
            >
              <Plus className="h-4 w-4 stroke-[3]" />
              Thêm mới thiết bị
            </button>

            <Link
              to="/danh-muc/loai-xe?tab=types&group=THIET_BI_PHU_TRO"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 transition-all hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              Danh mục chủng loại
              <ExternalLink className="h-3 w-3 text-emerald-600" />
            </Link>

            <button
              type="button"
              onClick={() => void catalogsApi.downloadTemplate('IMPLEMENT')}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 transition-all hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Tải file mẫu
            </button>

            <FleetAssetImportButton kind="IMPLEMENT" complex={selectedComplex} types={[]} categories={[]} ownership={defaultOwnership === 'THUÊ' ? 'THUÊ' : 'KLH'} disabled={loading} onSaved={loadData} />

            <ExcelExportButton
              hasDownloadStep
              variant="outline"
              onExport={handleExportExcel}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 transition-all hover:bg-slate-100"
            >
              Xuất Excel
            </ExcelExportButton>
          </div>
        </div>


        {/* ROW 2: SEARCH INPUT & ADVANCED FILTER TOGGLE */}
        <div className="mobile-search-row flex flex-col gap-3 sm:flex-row sm:items-center justify-between">
          <div className="flex-1">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
                placeholder="Nhập tên nông cụ, thiết bị, bãi tập kết, đơn vị quản lý..."
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-9 text-xs font-medium text-slate-800 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600"
                >
                  ✕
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

        {/* METADATA CỦA TOÀN BỘ BỘ LỌC NÂNG CAO (8 Ô LƯỚI CHUẨN 4 CỘT) */}
        {showAdvancedFilters && (
          <div className="advanced-filter-grid gap-3 border-t border-slate-100 pt-3">
            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Đơn vị sử dụng (Xí nghiệp / Đội)
              </label>
              <SearchableSelect
                value={selectedUnit}
                onChange={(val) => { setSelectedUnit(val); setPage(1); }}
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
                onChange={(val) => { setSelectedLocation(val); setPage(1); }}
                options={locationSelectOptions}
                placeholder={`Tất cả nơi tập kết (${locationOptions.length})`}
                emptyOptionLabel={`Tất cả nơi tập kết (${locationOptions.length})`}
                heightClass="h-9"
                icon={<MapPin className="h-4 w-4" />}
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Chủng loại nông cụ ({categoryOptions.length} loại)
              </label>
              <SearchableSelect
                value={selectedCategory}
                onChange={(val) => { setSelectedCategory(val); setPage(1); }}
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
                onChange={(val) => {
                  setSelectedComplex(val);
                  setSelectedRegion(ALL);
                  setSelectedUnit(ALL);
                  setPage(1);
                  useAppStore.getState().setSelectedKLH(val);
                }}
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
                  setPage(1);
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
                onChange={(val) => { setSelectedManufacturer(val); setPage(1); }}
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
                onChange={(val) => { setSelectedModel(val); setPage(1); }}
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
                onChange={(val) => { setSelectedOrigin(val); setPage(1); }}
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
                onChange={(val) => { setSelectedYear(val); setPage(1); }}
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
                onChange={(val) => { setSelectedStatus(val); setPage(1); }}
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
                onChange={(val) => { setSelectedAlertTier(val); setPage(1); }}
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
                onChange={(val) => { setSelectedManager(val); setPage(1); }}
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

      {/* 5. BẢNG HỒ SƠ CHUẨN MỰC: CÓ NÚT CHUYỂN ĐỔI CHẾ ĐỘ XEM */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-sm text-slate-900">Danh sách Thiết bị đính kèm & Nông cụ</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
              {filteredList.length.toLocaleString('vi-VN')} bản ghi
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
              Toàn bộ Cột Chuẩn Excel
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
            data={paginatedList}
            columns={tableViewMode === 'excel_23' ? fullExcelColumns : compactColumns}
            isLoading={loading}
            pageSize={pageSize}
            showSearch={false}
            showExport={false}
            showPagination={false}
            useGlobalFilters={false}
          />
        </div>

        {/* Phân trang chuẩn */}
        {/* Phân trang chuẩn */}
        <div className="p-3 border-t border-slate-200/80 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          <div className="font-medium">
            Hiển thị <span className="font-bold text-slate-900">{filteredList.length > 0 ? (page - 1) * pageSize + 1 : 0}</span> –{' '}
            <span className="font-bold text-slate-900">{Math.min(page * pageSize, filteredList.length)}</span> trên{' '}
            <span className="font-bold text-slate-900">{filteredList.length.toLocaleString('vi-VN')}</span> thiết bị ({pageSize} dòng/trang)
          </div>

          <PageSizeSelect value={pageSize} onChange={size => { setPageSize(size); setPage(1); }} />
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Nút Trang Trước */}
            <button
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
              disabled={page <= 1 || loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              title="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Các nút số trang: 1 2 3 ... totalPages */}
            {(() => {
              const currentP = page;
              const totalP = Math.max(1, totalPages);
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
              onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
              disabled={page >= totalPages || loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              title="Trang sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {/* Nút Trang Cuối */}
            {page < totalPages && totalPages > 5 && (
              <button
                onClick={() => setPage(totalPages)}
                disabled={loading}
                className="ml-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-[#1B4D20] transition-colors"
                title="Đến trang cuối cùng"
              >
                Trang cuối ({totalPages})
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 6. MODAL GẮN NÔNG CỤ VÀO XE CƠ GIỚI THỰC TẾ */}
      </div>
      {profileOnly && profileError && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{profileError}<Button variant="outline" onClick={onProfileClose}>Đóng</Button></div>}
      {attachingItem && (
        <Modal
          isOpen={Boolean(attachingItem)}
          onClose={() => { setAttachingItem(null); onProfileClose?.(); }}
          title={`Gắn thiết bị vào xe: ${attachingItem.code} - ${attachingItem.name}`}
          size="md"
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs text-sky-900 space-y-1">
              <div className="font-extrabold flex items-center gap-1.5">
                <Tractor className="h-4 w-4 text-sky-700" />
                <span>Nông cụ được điều động:</span>
              </div>
              <p>Mã: <b>{attachingItem.code}</b> — {attachingItem.name}</p>
              <p>Đơn vị: <b>{getItemUnit(attachingItem)}</b> · Nơi tập kết: <b>{getItemLocation(attachingItem)}</b></p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Chọn phương tiện cơ giới của đội để gắn:
              </label>
              <SearchableSelect
                value={selectedVehicleId}
                onChange={(val) => setSelectedVehicleId(val)}
                options={availableVehicles.map((v) => ({
                  value: v.id,
                  label: `${v.internalCode} - ${v.brandModel || v.vehicleCategory} (${v.teamUnit || v.assignedUnitCode})`,
                }))}
                placeholder="-- Chọn xe cơ giới nhận nông cụ --"
                emptyOptionLabel="-- Chọn xe cơ giới --"
                heightClass="h-9"
              />
              <span className="text-[10px] text-slate-500 mt-1 block">
                Hệ thống hiển thị danh sách xe cơ giới thực tế (máy kéo, máy cày, máy đào, máy ủi) thuộc cùng đơn vị.
              </span>
            </div>

            {attachMessage && (
              <div className={`p-2.5 rounded-lg text-xs font-bold ${
                attachMessage.type === 'success' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
              }`}>
                {attachMessage.text}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={() => { setAttachingItem(null); onProfileClose?.(); }}>
                Hủy bỏ
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleConfirmAttach()}
                disabled={!selectedVehicleId || attachingLoading}
                className="bg-sky-700 hover:bg-sky-800 text-white font-bold"
              >
                {attachingLoading ? 'Đang xử lý...' : 'Xác nhận gắn xe'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* 7. MODAL HỒ SƠ CHI TIẾT NÔNG CỤ (THIẾT KẾ ĐỒNG BỘ 100% VỚI HỒ SƠ XE) */}
      {selectedEquipment && (
        <Modal
          isOpen={Boolean(selectedEquipment)}
          onClose={() => { setSelectedEquipment(null); onProfileClose?.(); }}
          title={`Hồ sơ chi tiết: ${selectedEquipment.code} - ${selectedEquipment.name}`}
          size="xl"
        >
          <div className="space-y-4">
            {/* Modal Header Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {selectedEquipment.code}
                    </span>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta(selectedEquipment).badgeClass}`}>
                      {statusMeta(selectedEquipment).label}
                    </span>
                    <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${CATEGORY_NAMES[selectedEquipment.category]?.badge}`}>
                      {selectedEquipment.vehicleType?.name || CATEGORY_NAMES[selectedEquipment.category]?.label || selectedEquipment.category}
                    </span>
                  </div>
                  <h3 className="text-[13px] font-semibold text-slate-800">
                    {selectedEquipment.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span>{getItemUnit(selectedEquipment)} · {getItemBrand(selectedEquipment)}</span>
                    {getItemLocation(selectedEquipment) && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        Nơi tập kết: <strong className="font-semibold text-slate-800">{getItemLocation(selectedEquipment)}</strong>
                      </span>
                    )}
                    {getItemManager(selectedEquipment) && (
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                        Quản lý: <strong className="font-semibold text-slate-800">{getItemManager(selectedEquipment)} {getItemPhone(selectedEquipment) ? `(${getItemPhone(selectedEquipment)})` : ''}</strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(useAppStore.getState().currentUser?.role || '') || !canUseScreen((selectedEquipment.catalogAttributes?.ownership || defaultOwnership) === 'THUÊ' ? 'rental' : 'fleet', 'edit')}
                    onClick={() => {
                      const item = selectedEquipment;
                      setSelectedEquipment(null);
                      setEditingEquipment(item);
                    }}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Edit className="h-3.5 w-3.5" />
                    Sửa hồ sơ
                  </button>
                  {isEquipmentAttached(selectedEquipment) ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(useAppStore.getState().currentUser?.role || '')}
                      onClick={() => {
                        const item = selectedEquipment;
                        void handleDetach(item);
                      }}
                      className="border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 text-xs font-semibold"
                    >
                      <Unlink className="h-3.5 w-3.5 mr-1" />
                      Tháo khỏi xe
                    </Button>
                  ) : selectedEquipment.status !== 'MAINTENANCE' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(useAppStore.getState().currentUser?.role || '')}
                      onClick={() => {
                        const item = selectedEquipment;
                        setSelectedEquipment(null);
                        void openAttachModal(item);
                      }}
                      className="border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 text-xs font-semibold"
                    >
                      <Link2 className="h-3.5 w-3.5 mr-1" />
                      Gắn vào xe cơ giới
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Modal Tabs */}
            <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 sm:flex-wrap">
              {[
                { key: 'identity', label: 'Định danh & Mua sắm', icon: Tag },
                { key: 'technical', label: 'Thông số & Kỹ thuật', icon: Gauge },
                { key: 'assignment', label: 'Phân bổ & Bãi tập kết', icon: Building2 },
                { key: 'operation', label: 'Vận hành & Xe đang gắn', icon: Tractor },
                { key: 'repairs', label: 'Báo hỏng & Sửa chữa', icon: Wrench },
                { key: 'transfers', label: 'Điều chuyển / Mượn xe', icon: History },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = detailTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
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
                  {selectedEquipment.catalogAttributes?.ownership === 'THUÊ' && <RentalFields value={selectedEquipment} />}
                  <DetailSection title="Định danh & phân loại">
                    <DetailField label="Mã MMTB mới" value={selectedEquipment.code} mono />
                    <DetailField label={ASSET_CODE_LABEL} value={assetCodeDisplay(equipmentAssetCodes(selectedEquipment.standardPurpose || ''))} mono />
                    <DetailField label="Tên MMTB" value={selectedEquipment.name} />
                    <DetailField label="Loại Xe/MMTB" value={selectedEquipment.vehicleType?.name || CATEGORY_NAMES[selectedEquipment.category]?.label || selectedEquipment.category} />
                    <DetailField label="Nhóm MMTB" value={groups.find(group => group.code === selectedEquipment.assetGroup)?.name || selectedEquipment.assetGroup || 'Chưa phân nhóm'} />
                    <DetailField label="Nhóm nguồn Excel" value={selectedEquipment.sourceGroup} />
                  </DetailSection>
                  <DetailSection title="Tiếp nhận & sở hữu">
                    <DetailField label={RECEPTION_CONDITION_LABEL} value={receptionConditionLabel(getItemPurchaseCondition(selectedEquipment))} />
                    <DetailField label="Tình trạng xe" value={vehicleCondition(getItemPurchaseCondition(selectedEquipment), selectedEquipment.catalogAttributes)} />
                    <DetailField label="Năm nhập" value={selectedEquipment.catalogAttributes?.receivedYear} mono />
                    <DetailField label="Đơn vị sử dụng" value={getItemUnit(selectedEquipment)} />
                    <DetailField label="Khu liên hợp" value={getItemComplex(selectedEquipment)} mono />
                    <DetailField label="Pháp nhân sở hữu" value={getProp(selectedEquipment.standardPurpose, 'Pháp nhân sở hữu')} />
                    {selectedEquipment.catalogAttributes?.ownership !== 'THUÊ' && <DetailField label="Nhà cung cấp mua sắm" value={getProp(selectedEquipment.standardPurpose, 'Nhà cung cấp')} />}
                    <DetailField label={PROFILE_STATUS_LABEL} value={fleetProfileStatus(selectedEquipment.catalogAttributes)} />
                    {FLEET_ATTRIBUTE_CATALOGS.filter(field => !['contractStatus', 'ownership'].includes(field.key)).map((field) => (
                      <DetailField key={field.key} label={field.title} value={selectedEquipment.catalogAttributes?.[field.key]} />
                    ))}
                  </DetailSection>
                </div>
              )}

              {detailTab === 'technical' && (
                <DetailSection title="Thông số & ghi chú kỹ thuật">
                  <DetailField label="Thương hiệu (Nhãn hiệu)" value={getItemBrand(selectedEquipment)} />
                  <DetailField label="Model" value={getItemModel(selectedEquipment)} mono />
                  <DetailField label="Năm sản xuất" value={getItemYear(selectedEquipment)} mono />
                  <DetailField label="Xuất xứ" value={getProp(selectedEquipment.standardPurpose, 'Xuất xứ')} />
                  <DetailField label="Ghi chú kỹ thuật từ Excel" value={selectedEquipment.standardPurpose || 'Không có ghi chú thêm'} className="sm:col-span-2" />
                </DetailSection>
              )}

              {detailTab === 'assignment' && (
                <DetailSection title="Phân bổ, quản lý & nơi tập kết">
                  <DetailField label="Đơn vị quản lý" value={getItemUnit(selectedEquipment)} />
                  <DetailField label="Địa chỉ (Nơi tập kết)" value={getItemLocation(selectedEquipment)} />
                  <DetailField label="Nhân sự quản lý" value={getItemManager(selectedEquipment)} />
                  <DetailField label="Số liên lạc (Zalo / SĐT)" value={getItemPhone(selectedEquipment)} mono />
                  <DetailField label="Tình trạng hoạt động" value={statusMeta(selectedEquipment).label} />
                  <DetailField label="Ghi chú điều chuyển" value={getItemNotes(selectedEquipment)} />
                </DetailSection>
              )}

              {detailTab === 'operation' && (
                <div className="space-y-3">
                  <DetailSection title="Trạng thái vận hành & gắn xe">
                    <DetailField label="Trạng thái gắn xe hiện tại" value={isEquipmentAttached(selectedEquipment) ? 'Đang gắn xe' : 'Chưa gắn xe'} />
                    <DetailField label="Phương tiện cơ giới kéo/gắn" value={selectedEquipment.currentVehicle ? `${selectedEquipment.currentVehicle.code} - ${selectedEquipment.currentVehicle.name}` : 'Chưa gắn xe (Tại bãi đội)'} />
                    <DetailField label="Thời điểm gắn" value={selectedEquipment.attachedAt ? new Date(selectedEquipment.attachedAt).toLocaleString('vi-VN') : '—'} />
                  </DetailSection>

                  {selectedEquipment.currentVehicle ? (
                    <DetailSection title="Phương tiện cơ giới đang mang nông cụ">
                      <DetailField label="Mã MMTB" value={selectedEquipment.currentVehicle.code} mono />
                      <DetailField label="Tên xe" value={selectedEquipment.currentVehicle.name} />
                      <DetailField label="Biển số" value={selectedEquipment.currentVehicle.plate || 'Chưa gắn biển'} mono />
                      <DetailField label="Đơn vị" value={selectedEquipment.currentVehicle.assignedUnitCode} />
                      <DetailField label="Trạng thái xe" value={selectedEquipment.currentVehicle.status} />
                    </DetailSection>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                      <Package className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                      Nông cụ hiện đang nằm tại bãi tập kết <b>{getItemLocation(selectedEquipment)}</b> của đơn vị <b>{getItemUnit(selectedEquipment)}</b>, sẵn sàng điều động gắn vào xe cơ giới khi có lệnh làm đất.
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'transfers' && <FleetTransferHistory implementId={selectedEquipment.id} />}
              {detailTab === 'repairs' && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">Thiết bị phụ trợ không phát sinh lịch BDC1/BDC2. Hồ sơ này chỉ lưu quy trình báo hỏng – sửa chữa.</div>
                  {repairHistoryLoading ? <p role="status" className="text-sm text-slate-500">Đang tải lịch sử sửa chữa…</p> : repairHistoryError ? <p role="alert" className="text-sm text-rose-700">{repairHistoryError}</p> : repairHistory.length ? repairHistory.map((repair) => (
                    <div key={`${repair.source}:${repair.id}`} className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2"><b className="font-mono text-primary">{repair.code}</b><Badge variant={repair.status === 'COMPLETED' ? 'green' : 'amber'}>{repair.status}</Badge></div>
                      <p className="mt-2 font-semibold text-slate-800">{repair.issueDescription}</p>
                      <div className="mt-2 grid gap-2 text-slate-500 sm:grid-cols-3"><span>Báo bởi: {repair.reportedBy?.fullName || repair.reportedByDriver?.fullName || '—'}</span><span>Xe đang dùng: {selectedEquipment.currentVehicle?.plate || selectedEquipment.currentVehicle?.code || 'Không gắn xe'}</span><span>Tiếp nhận: {new Date(repair.createdAt || repair.receivedDate).toLocaleString('vi-VN')}</span></div>
                      {repair.incidentPhotoUrl && <a href={repair.incidentPhotoUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-blue-600 hover:underline">Xem ảnh hiện trường</a>}
                    </div>
                  )) : <div className="py-16 text-center text-xs text-slate-400">Chưa có lịch sử báo hỏng.</div>}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={() => { setSelectedEquipment(null); onProfileClose?.(); }}>
                Đóng
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* 8. MODAL CHỈNH SỬA / THÊM MỚI NÔNG CỤ */}
      <EditEquipmentModal
        defaultOwnership={defaultOwnership}
        isOpen={isCreatingEquipment || Boolean(editingEquipment)}
        isCreate={isCreatingEquipment}
        onClose={() => {
          setIsCreatingEquipment(false);
          setEditingEquipment(null);
          onProfileClose?.();
        }}
        equipment={editingEquipment}
        onSuccess={(saved) => {
          setIsCreatingEquipment(false);
          onProfileSaved?.();
          setEditingEquipment(null);
          setEquipmentList((prev) => {
            const idx = prev.findIndex((it) => it.id === saved.id);
            if (idx >= 0) {
              return prev.map((it) => (it.id === saved.id ? saved : it));
            }
            return [saved, ...prev];
          });
          void loadData();
        }}
      />
    </div>
  );
};
export default EquipmentPage;
