import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { splitDocumentLinks } from '../../utils/documentLinks';
import { fleetProfileTechnicalStatus, useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { AllocationSelection, AllocationWorkspace } from '../../components/fleet/AllocationWorkspace';
import { FleetFileInput, fleetDocumentLinkError } from '../../components/fleet/FleetFileInput';
import { AllocationBaselineDialog } from '../../components/fleet/AllocationBaselineDialog';
import { FleetSummaryCards, FleetTechnicalStatusCards, InspectionSummaryCards } from '../../components/fleet/FleetSummaryCards';
import { FleetTransferHistory } from '../../components/fleet/FleetTransferHistory';
import { fleetState, FleetFilterId, FleetSummaryRow, matchesFleetMetric, summarizeFleet, fleetOperatingLabels, isEquipmentAttached, isFleetInspectionVehicle } from '../../utils/fleetSummary';
import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { FleetTransfer, fleetTransfersApi, isAssetUnassigned, TRANSFER_STAGES } from '../../api/fleetTransfersApi';
import { allocationState, isArchivedAllocationAsset, transferImportDate } from '../../utils/fleetAllocation';
import { FLEET_ARCHIVED_LABEL } from '../../utils/fleetAssets';
import { reportDate } from '../../utils/fleetReportExcel';
import { Navigate, useLocation } from 'react-router-dom';
import { BorrowingRequestModal } from '../../components/fleet/BorrowingRequestModal';
import { BorrowingContext, fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { AdvanceExcelExport, ExcelExportButton } from '../../components/common/ExcelExportButton';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { apiClient, apiService } from '../../api/client';
import { CatalogItem } from '../../data/catalogData';
import { fleetGroups, MISSING_FLEET_GROUP } from '../../config/fleetCatalogs';
import { useAppStore } from '../../store/useAppStore';
import { isFleetAdmin } from '../../../../backend/src/permissions/permission-catalog';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import {
  Plus,
  Boxes,
  Building2,
  Tractor,
  Truck,
  ShieldCheck,
  ChevronDown,
  ShieldAlert,
  CheckCircle2,
  ArrowRightLeft,
  X,
  Search,
  SlidersHorizontal,
  Users,
  History,
  MapPin,
  Wrench,
  RotateCcw,
  Tag,
} from 'lucide-react';


import { SearchableSelect, SelectOption } from '../../components/common/SearchableSelect';
import { driverManagementApi, DriverManagementUnit } from '../../api/driverManagementApi';
import { buildManagementFilterManagers } from '../../hooks/useManagementFilterCatalog';
import { OperationalLocation, schedulingApi } from '../../api/scheduling';
import { normalizeMasterDataKey, uniqueMasterDataOptions } from '../../utils/masterDataNormalization';
import './fleet-assets.css';

const today = () => transferImportDate(new Date());
const errorLabel = (error: any) => { const message = error?.response?.data?.message; return Array.isArray(message) ? message.join(' · ') : message || error?.message || 'Không thể lưu hồ sơ. Vui lòng thử lại.'; };

interface UnitAssignmentRecord {
  ownership?: string;
  summaryRow?: FleetSummaryRow; allocationDateRaw?: string | null; currentRegion?: string;
  vehicleTypeCode?: string; isUnassigned?: boolean; implement?: ImplementItemRecord;
  previousLocation?: string; previousManager?: string; createdAt?: string; updatedAt?: string; auditUser?: string; pendingTransfer?: FleetTransfer;
  id: string;
  code?: string;
  vehicleCode: string;
  plateNumber: string;
  vehicleName?: string;
  vehicleType: string;
  assetGroup?: string;
  complexCode?: string;
  regionCode?: string;
  unitName: string;
  oldUnitName: string;
  oldLocation: string;
  oldManager: string;
  oldManagerPhone?: string;
  driverName: string;
  driverPhone?: string;
  driverCode: string;
  assignedDate: string;
  purpose: string;
  transferHistory?: string;
  inspectionExpiry?: string | null;
  inspectionDate?: string | null;
  hasInspection?: boolean;
  status: 'active' | 'newly_assigned' | 'maintenance' | 'repair' | 'workshop' | 'unassigned' | 'paused' | 'unknown';
}

interface ImplementItemRecord {
  ownership?: string;
  summaryRow?: FleetSummaryRow; assignedDate?: string;
  isUnassigned?: boolean;
  assetGroup?: string; oldUnitName?: string; oldLocation?: string; oldManager?: string; createdAt?: string; updatedAt?: string; auditUser?: string; pendingTransfer?: FleetTransfer;
  id: number;
  code: string;
  name: string;
  category: string;
  categoryLabel?: string;
  unit: string;
  assignedUnitCode?: string | null;
  gatheringLocation?: string | null;
  managerName?: string | null;
  managerPhone?: string | null;
  status: 'ATTACHED' | 'IN_DEPOT' | 'MAINTENANCE' | 'REPAIR' | 'UNASSIGNED';
  technicalCondition?: string;
  attachedVehicleCode?: string;
  attachedVehicleName?: string;
}

const BackupAllocationPage: React.FC<{ defaultCollapsed?: boolean; onSelectAllocation: (selection: AllocationSelection) => void }> = ({ onSelectAllocation, defaultCollapsed = false }) => {
  useFleetStatusCatalog(state => state.names);
  const currentUser = useAppStore(state => state.currentUser);
  const canWrite = ['SUPER_ADMIN', 'FARM_MANAGER'].includes(currentUser?.role || '');
  const access = usePermissions(state => state.access);
  const canInitialAllocate = (currentUser?.role === 'SUPER_ADMIN' || (!!access?.groupId && canUseScreen('allocation','create'))) && currentUser?.application !== 'UNIT_DISPATCH';
  const canBorrow = canWrite && canUseScreen('borrowing', 'create');
  const [handoverMode, setHandoverMode] = useState<'borrow' | 'initial' | 'transfer'>('borrow');
  const initialAllocation = handoverMode === 'initial';
  const isTransfer = handoverMode === 'transfer';
  const [transferLinks, setTransferLinks] = useState('');
  const [transfers, setTransfers] = useState<FleetTransfer[]>([]);
  const [handoverPerson, setHandoverPerson] = useState('');
  const [receiverPerson, setReceiverPerson] = useState('');
  const [handoverError, setHandoverError] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<UnitAssignmentRecord | null>(null);
  const [operationAssets, setOperationAssets] = useState<UnitAssignmentRecord[] | null>(null);
  const [selectedImplement, setSelectedImplement] = useState<ImplementItemRecord | null>(null);
  const [showUnifiedHandoverModal, setShowUnifiedHandoverModal] = useState(false);
  const [selectedAssetKeys, setSelectedAssetKeys] = useState<string[]>([]);
  const [showSelection, setShowSelection] = useState(false);
  const [borrowingContext, setBorrowingContext] = useState<BorrowingContext | null>(null);
  const [assetSearchTerm, setAssetSearchTerm] = useState('');
  const [assetKindFilter, setAssetKindFilter] = useState<'ALL' | 'VEHICLE' | 'IMPLEMENT'>('ALL');
  const [selectedVehicleIdx, setSelectedVehicleIdx] = useState<number>(0);
  const [selectedImplementIdx, setSelectedImplementIdx] = useState<number>(0);
  const [cardFilter, setCardFilter] = useState<FleetFilterId>('ALL');
  const phone = usePhoneLayout();
  const [showMobileOverview, setShowMobileOverview] = useState(false);
  const [collapsedOverview, setCollapsedOverview] = useState({ allocation: defaultCollapsed, groups: defaultCollapsed, inspection: defaultCollapsed, maintenance: defaultCollapsed });
  const overviewToggle = (key: keyof typeof collapsedOverview, title: string) => (
    <button type="button" className="fleet-assets-overview-toggle" aria-expanded={!collapsedOverview[key]}
      aria-controls={`fleet-overview-${key}`} aria-label={`${collapsedOverview[key] ? 'Hiện' : 'Ẩn'} ${title}`}
      onClick={() => setCollapsedOverview(previous => ({ ...previous, [key]: !previous[key] }))}>
      {collapsedOverview[key] ? 'Hiện' : 'Ẩn'} <ChevronDown size={14} aria-hidden="true" />
    </button>
  );
  const resultsRef = useRef<HTMLDivElement>(null);
  const [resultPage, setResultPage] = useState(1);
  const [modalVehicleFilter, setModalVehicleFilter] = useState<'ALL' | 'UNASSIGNED' | 'WAITING'>('ALL');
  const [modalImplementFilter, setModalImplementFilter] = useState<'ALL' | 'UNASSIGNED' | 'WAITING'>('ALL');
  
  // Transfer form state linked to master data
  const [newUnit, setNewUnit] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newManager, setNewManager] = useState('');
  const [managementTeams, setManagementTeams] = useState<DriverManagementUnit[]>([]);
  const [managementLocations, setManagementLocations] = useState<OperationalLocation[]>([]);
  const [sharedFilterOptions, setSharedFilterOptions] = useState<{
    locations: string[];
    implementCategories: Array<{ code: string; count: number }>;
    vehicleTypes: Array<{ code: string; name: string; assetGroup?: string; vehicleCount: number }>;
  }>({ locations: [], implementCategories: [], vehicleTypes: [] });
  const [transferDate, setTransferDate] = useState(today);
  const [transferPurpose, setTransferPurpose] = useState('');

  const [assignmentsList, setAssignmentsList] = useState<UnitAssignmentRecord[]>([]);
  const [implementsList, setImplementsList] = useState<ImplementItemRecord[]>([]);
  const [groups, setGroups] = useState<CatalogItem[]>([]);
  const [loadError, setLoadError] = useState('');
  const request = useRef(0);
  const [loading, setLoading] = useState(true);
  const [importMessage, setImportMessage] = useState('');
  const selectedKLH = useAppStore((state) => state.selectedKLH);
  useEffect(() => { setSelectedAssetKeys([]); setOperationAssets(null); setShowSelection(false); }, [selectedKLH]);

  // Memoized options for Select-Text controls with clear category tags
  const vehicleOptions = React.useMemo<SelectOption[]>(() => {
    let list = handoverMode === 'borrow' ? assignmentsList : assignmentsList.filter(row => row.isUnassigned === initialAllocation);
    if (modalVehicleFilter === 'UNASSIGNED') {
      list = list.filter(
        (item) => item.isUnassigned
      );
    } else if (modalVehicleFilter === 'WAITING') {
      list = list.filter((item) => item.status === 'newly_assigned');
    }

    return list.slice(0, 300).map((item) => {
      const isUnassigned = item.isUnassigned;
      const tag = isUnassigned
        ? '⚠️ [Chưa phân bổ]'
        : item.status === 'newly_assigned'
        ? '⏳ [Chờ điều chuyển]'
        : `🚜 [${item.unitName}]`;

      const origIdx = assignmentsList.findIndex((a) => a.id === item.id);

      return {
        value: String(origIdx >= 0 ? origIdx : 0),
        label: `${tag} ${item.vehicleCode} — ${item.vehicleType}`,
        subLabel: `Đơn vị hiện tại: ${item.unitName} | Nơi tập kết: ${item.oldLocation} | ${item.plateNumber || ''}`,
      };
    });
  }, [assignmentsList, modalVehicleFilter, handoverMode, initialAllocation]);

  const implementOptions = React.useMemo<SelectOption[]>(() => {
    let list = implementsList;
    if (modalImplementFilter === 'UNASSIGNED') {
      list = implementsList.filter((item) => item.isUnassigned);
    } else if (modalImplementFilter === 'WAITING') {
      list = implementsList.filter((item) => item.status === 'IN_DEPOT');
    }

    return list.slice(0, 300).map((item, idx) => {
      const tag = item.status === 'ATTACHED' ? '🚜 [Đang gắn xe]' : '📦 [Tại bãi kho]';
      const origIdx = implementsList.findIndex((i) => i.id === item.id);
      return {
        value: String(origIdx >= 0 ? origIdx : idx),
        label: `${tag} ${item.code} — ${item.name}`,
        subLabel: `Chủng loại: ${item.categoryLabel} | Đơn vị: ${item.unit} | Nơi tập kết: ${item.gatheringLocation || 'Bãi kho'}`,
      };
    });
  }, [implementsList, modalImplementFilter]);

  const unitOptions = React.useMemo<SelectOption[]>(() => {
    return managementTeams.map((team) => ({
        value: String(team.id),
        label: team.name,
        subLabel: team.mainDepot?.name ? `Nơi tập kết: ${team.mainDepot.name}` : undefined,
      }));
  }, [managementTeams]);

  const locationOptions = React.useMemo<SelectOption[]>(() => {
    return managementLocations.map((location) => ({
      value: location.name,
      label: location.name,
    }));
  }, [managementLocations]);

  const managerOptions = React.useMemo<SelectOption[]>(() => {
    return managementTeams.flatMap((team) => {
      const manager = team.currentManager?.manager || (team.managerName ? { fullName: team.managerName, phone: team.managerPhone } : null);
      if (!manager) return [];
      const value = `${manager.fullName} (${manager.phone || ''})`;
      return {
        value,
        label: `${manager.fullName} - ${team.name}${manager.phone ? ` (SĐT: ${manager.phone})` : ''}`,
        subLabel: team.mainDepot?.name ? `Nơi tập kết: ${team.mainDepot.name}` : undefined,
      };
    });
  }, [managementTeams]);

  // Handle when selecting or typing a Unit
  const handleSelectNewUnit = (unitName: string) => {
    setNewUnit(unitName);
    if (!unitName || unitName === 'Chưa phân bổ' || unitName.includes('Chưa phân bổ')) {
      setNewLocation('');
      setNewManager('Chờ phân bổ đơn vị');
      return;
    }
    const matched = managementTeams.find(
      (team) => String(team.id) === unitName || team.code.toLowerCase() === unitName.toLowerCase() || team.name.toLowerCase() === unitName.toLowerCase()
    );
    if (matched) {
      if (matched.mainDepot?.name) setNewLocation(matched.mainDepot.name);
      if (matched.currentManager?.manager) {
        const manager = matched.currentManager.manager;
        setNewManager(`${manager.fullName} (${manager.phone || ''})`);
      } else {
        setNewManager(matched.managerName ? `${matched.managerName} (${matched.managerPhone || ''})` : '');
      }
    }
  };

  // Handle when selecting or typing a Location
  const handleSelectNewLocation = (locationText: string) => {
    setNewLocation(locationText);
    const matched = managementTeams.find(
      (team) => team.mainDepot?.name.toLowerCase() === locationText.toLowerCase()
    );
    if (matched) {
      setNewUnit(String(matched.id));
      if (matched.currentManager?.manager) {
        const manager = matched.currentManager.manager;
        setNewManager(`${manager.fullName} (${manager.phone || ''})`);
      }
    }
  };

  // Handle when selecting or typing a Manager
  const handleSelectNewManager = (managerText: string) => {
    setNewManager(managerText);
    const matched = managementTeams.find(
      (team) => team.currentManager?.manager &&
        (`${team.currentManager.manager.fullName} (${team.currentManager.manager.phone || ''})`.toLowerCase() === managerText.toLowerCase() ||
          team.currentManager.manager.fullName.toLowerCase() === managerText.toLowerCase())
    );
    if (matched) {
      setNewUnit(String(matched.id));
      if (matched.mainDepot?.name) setNewLocation(matched.mainDepot.name);
    }
  };

  const [submittingHandover, setSubmittingHandover] = useState(false);

  const handleSaveUnifiedHandover = async () => {
    if (!canInitialAllocate) { setHandoverError('Chỉ Admin Xe cơ giới được phân bổ ban đầu.'); return; }
    if (selectedAssets.some(asset => asset.isUnassigned === isTransfer)) {
      setHandoverError(isTransfer ? 'Chỉ điều chuyển tài sản đã phân bổ.' : 'Phân bổ ban đầu chỉ áp dụng tài sản chưa phân bổ.');
      return;
    }
    const fileError = isTransfer ? fleetDocumentLinkError(splitDocumentLinks(transferLinks)) : '';
    if (fileError) {
      setHandoverError(fileError);
      return;
    }
    if (selectedAssets.length === 0) { setHandoverError('Vui lòng chọn ít nhất một xe hoặc thiết bị để bàn giao.'); return; }
    if (!newUnit) { setHandoverError('Vui lòng chọn đơn vị tiếp nhận trong danh mục.'); return; }
    if (!receiverPerson.trim()) { setHandoverError('Vui lòng nhập người tiếp nhận.'); return; }

    setSubmittingHandover(true); setHandoverError('');
    try {
      const target = managementTeams.find((team) => String(team.id) === newUnit);
      if (!target) throw new Error('Vui lòng chọn đơn vị tiếp nhận trong danh mục.');

      const fields = {
        documentUrls: isTransfer ? splitDocumentLinks(transferLinks) : undefined,
        toUnitId: target.id,
        requestedDate: transferImportDate(transferDate),
        reason: transferPurpose.trim(),
        handoverPerson: handoverPerson.trim(),
        receiverPerson: receiverPerson.trim(),
        destination: newLocation.trim(),
        managerName: newManager.split('(')[0].trim(),
        managerPhone: newManager.split('(')[1]?.replace(')', '').trim() || '',
      };
      const assets = selectedAssets.map(asset => ({
        assetType: asset.implement ? 'IMPLEMENT' : 'VEHICLE',
        assetId: asset.implement?.id ?? Number(asset.id.replace(/[^0-9]/g, '')),
      }));
      const records = isTransfer
        ? await fleetTransfersApi.createBatch({ ...fields, assets })
        : await Promise.all(assets.map(asset => fleetTransfersApi.create({ ...fields, ...asset })));
      setShowUnifiedHandoverModal(false);
      setImportMessage(records.some(r => r.kind === 'INITIAL_ALLOCATION') ? 'Đã gửi đề xuất phân bổ; chờ quyết định, biên bản và xác nhận nhận xe.' : 'Đã lưu đề nghị điều chuyển. Mở chi tiết tài sản để kiểm tra → bàn giao → tiếp nhận.');
      await fetchAssignments();
    } catch (error) {
      setHandoverError(errorLabel(error));
    } finally {
      setSubmittingHandover(false);
    }
  };

  const fetchAssignments = React.useCallback(async () => {
    const sequence = ++request.current;
    setLoading(true); setLoadError('');
    const complexCode = selectedKLH !== 'ALL' ? selectedKLH : undefined;
    try {
      const catalog = await fleetBorrowingsApi.context(complexCode);
      const [assets, records, teams, locations, vehicleOptions, implementOptions, groupResponse] = await Promise.all([
        Promise.resolve(catalog.assets),
        canInitialAllocate ? fleetTransfersApi.list({ complexCode }) : Promise.resolve([] as FleetTransfer[]),
        Promise.resolve(catalog.units),
        schedulingApi.locations({ type: 'DEPOT', active: true, complexCode }),
        apiService.getVehicleFilterOptions({ complexCode }),
        apiService.getImplementFilterOptions({ unit: complexCode }),
        apiClient.get('/catalogs', { params: { type: 'VEHICLE_GROUP' } }),
      ]);
      if (sequence !== request.current) return;
      setGroups(groupResponse.data?.data ?? groupResponse.data);
      setBorrowingContext({ ...catalog, assets: assets.filter(asset => !isArchivedAllocationAsset(asset)) }); setTransfers(records); setManagementTeams(teams); setManagementLocations(locations);
      setSharedFilterOptions({
        locations: uniqueMasterDataOptions([...(vehicleOptions.locations || []), ...(implementOptions.locations || []), ...locations.map((location) => location.name)]),
        implementCategories: implementOptions.categories || [], vehicleTypes: vehicleOptions.vehicleTypes || [],
      });
      const mapped = assets.map((asset): UnitAssignmentRecord => {
        const history = records.filter((record) => asset.assetType === 'VEHICLE' ? record.vehicleId === asset.id : record.implementId === asset.id);
        const completed = history.find((record) => record.stage === 'COMPLETED');
        const team = teams.find((item) => item.id === asset.managementUnitId || [item.code, item.name].some((value) => normalizeMasterDataKey(value) === normalizeMasterDataKey(asset.assignedUnitCode)));
        const unassigned = isAssetUnassigned(asset);
        const archived = isArchivedAllocationAsset(asset);
        const state = archived ? 'PAUSED' : allocationState(asset);
        const unit = (unassigned ? 'Chưa phân bổ' : asset.unitName || team?.name || asset.assignedUnitCode || 'Chưa cập nhật tên đơn vị').normalize('NFC').trim();
        const manager = team?.currentManager?.manager?.fullName || asset.managerName || '';
        const phone = team?.currentManager?.manager?.phone || asset.managerPhone || '';
        const common = {
          summaryRow: { assetType: asset.assetType, group: asset.group, state: archived ? 'paused' : fleetState(asset), operatingState: state, unassigned, hasGps: !!asset.gpsImei?.trim(), inspectionExpiryDate: asset.inspectionExpiry, liquidated: asset.liquidated } as FleetSummaryRow,
          assignedDate: reportDate(asset.allocationDate || completed?.receivedAt),
          allocationDateRaw: asset.allocationDate, currentRegion: team?.parent?.name || asset.regionCode,
          assetGroup: asset.group, ownership: asset.ownership, isUnassigned: unassigned, createdAt: asset.createdAt, updatedAt: asset.updatedAt,
          oldUnitName: completed?.fromUnitName || '—', previousLocation: completed?.sourceSnapshot?.location || '—', previousManager: completed?.sourceSnapshot?.managerName || '—',
          auditUser: history[0]?.events?.slice(-1)[0]?.actorName || '—', pendingTransfer: history.find((record) => !['COMPLETED', 'RETURNED'].includes(record.stage)),
        };
        const implement: ImplementItemRecord | undefined = asset.assetType === 'IMPLEMENT' ? {
          ...common, id: asset.id, code: asset.code, name: asset.name, category: asset.typeCode || '', categoryLabel: asset.typeName,
          unit, assignedUnitCode: asset.assignedUnitCode, gatheringLocation: asset.location, oldLocation: common.previousLocation, oldManager: common.previousManager,
          managerName: manager, managerPhone: phone, technicalCondition: asset.technicalCondition,
          status: state === 'MAINTENANCE' ? 'MAINTENANCE' : state === 'REPAIR' ? 'REPAIR' : isEquipmentAttached(asset) ? 'ATTACHED' : 'IN_DEPOT',
          attachedVehicleCode: asset.attachedVehicleCode, attachedVehicleName: asset.attachedVehicleName,
        } : undefined;
        return {
          ...common, id: asset.key, code: asset.code, vehicleCode: asset.code, plateNumber: asset.plate || '—', vehicleName: asset.name,
          vehicleType: asset.typeName, vehicleTypeCode: asset.typeCode, complexCode: asset.complexCode, regionCode: asset.regionCode,
          unitName: unit, oldLocation: asset.location || team?.mainDepot?.name || '—', oldManager: manager || '—', oldManagerPhone: phone,
          driverName: manager || 'Chưa gán NS quản lý', driverPhone: phone, driverCode: asset.driverCode || '—', assignedDate: common.assignedDate,
          purpose: asset.notes || '', transferHistory: asset.legacyHistory || '', implement,
          inspectionExpiry: asset.inspectionExpiry, inspectionDate: asset.inspectionDate, hasInspection: asset.hasInspection,
          status: state === 'WORKSHOP' ? 'workshop' : state === 'MAINTENANCE' ? 'maintenance' : state === 'REPAIR' ? 'repair' : state === 'PAUSED' ? 'paused' : state === 'ACTIVE' ? 'active' : state === 'READY' ? 'newly_assigned' : 'unknown',
        };
      });
      setAssignmentsList(mapped.filter((row) => !row.implement));
      setImplementsList(mapped.flatMap((row) => row.implement ? [row.implement] : []));
    } catch (error) {
      if (sequence !== request.current) return;
      setBorrowingContext(null); setShowUnifiedHandoverModal(false); setAssignmentsList([]); setImplementsList([]); setTransfers([]); setGroups([]);
      setLoadError(errorLabel(error));
    } finally { if (sequence === request.current) setLoading(false); }
  }, [selectedKLH, canInitialAllocate]);

  useEffect(() => {
    void fetchAssignments();
  }, [fetchAssignments]);

  useEffect(() => { setSelectedRecord(previous => previous ? assignmentsList.find(row => row.id === previous.id) || previous : null); }, [assignmentsList]);
  useEffect(() => { setSelectedImplement(previous => previous ? implementsList.find(row => row.id === previous.id) || previous : null); }, [implementsList]);

  // Lắng nghe sự kiện làm mới từ nút trên Header
  useEffect(() => {
    const handlePageRefresh = () => {
      void fetchAssignments();
    };
    const refreshRoster = () => {
      setSelectedAssetKeys([]);
      setShowSelection(false);
      void fetchAssignments();
    };
    window.addEventListener('allocation-records-changed', refreshRoster);
    window.addEventListener('thaco_refresh_current_page', handlePageRefresh);
    return () => {
      window.removeEventListener('allocation-records-changed', refreshRoster);
      window.removeEventListener('thaco_refresh_current_page', handlePageRefresh);
    };
  }, [fetchAssignments]);

  useEffect(() => {
    const handleKlhChanged = () => {
      void fetchAssignments();
    };
    window.addEventListener('thaco_klh_changed', handleKlhChanged);
    return () => window.removeEventListener('thaco_klh_changed', handleKlhChanged);
  }, [fetchAssignments]);

  const [searchTerm, setSearchTerm] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selectedUnitFilter, setSelectedUnitFilter] = useState('ALL');
  const [selectedLocationFilter, setSelectedLocationFilter] = useState('ALL');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('ALL');
  const [selectedManagerFilter, setSelectedManagerFilter] = useState('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('ALL');
  const [selectedGroupFilter, setSelectedGroupFilter] = useState('ALL');
  const [ownershipFilter, setOwnershipFilter] = useState('ALL');
  const FLEET_GROUP_META = fleetGroups(groups);
  const FLEET_GROUP_ORDER = FLEET_GROUP_META.map(group => group.code);

  const allRows = React.useMemo<UnitAssignmentRecord[]>(() => [
    ...assignmentsList,
    ...implementsList.map((item): UnitAssignmentRecord => ({
      id: `IMPLEMENT:${item.id}`, code: item.code, vehicleCode: item.code, plateNumber: '—', vehicleName: item.name,
      vehicleType: item.categoryLabel || item.category, vehicleTypeCode: item.category, assetGroup: item.assetGroup, ownership: item.ownership,
      unitName: item.unit, oldUnitName: item.oldUnitName || '—', oldLocation: item.gatheringLocation || '—', previousLocation: item.oldLocation,
      oldManager: item.managerName || '—', driverName: item.managerName || 'Chưa gán NS quản lý', driverPhone: item.managerPhone || '', driverCode: '—',
      assignedDate: item.assignedDate || '—', summaryRow: item.summaryRow, purpose: '', status: item.summaryRow?.state === 'workshop' ? 'workshop' : item.summaryRow?.state === 'paused' ? 'paused' : item.summaryRow?.state === 'unknown' ? 'unknown' : item.status === 'MAINTENANCE' ? 'maintenance' : item.status === 'REPAIR' ? 'repair' : item.status === 'ATTACHED' ? 'active' : 'newly_assigned',
      isUnassigned: item.isUnassigned, createdAt: item.createdAt, updatedAt: item.updatedAt, auditUser: item.auditUser, pendingTransfer: item.pendingTransfer, implement: item,
    })),
  ], [assignmentsList, implementsList]);
  const groupName = (code?: string) => groups.find((item) => item.code === code)?.name || MISSING_FLEET_GROUP.label;
  const ownershipRows = allRows.filter(row => ownershipFilter === 'ALL' || row.ownership === ownershipFilter);
  const currentOwnershipRows = ownershipRows.filter(row => row.status !== 'paused');
  const missingGroupRows = currentOwnershipRows.filter(row => !FLEET_GROUP_ORDER.includes(row.assetGroup || ''));
  const groupRows = selectedGroupFilter === MISSING_FLEET_GROUP.value
    ? missingGroupRows
    : ownershipRows.filter(row => selectedGroupFilter === 'ALL' || row.assetGroup === selectedGroupFilter);
  const showArchived = cardFilter === 'paused';
  const selectCard = (next: FleetFilterId) => {
    setResultPage(1);
    if (next === 'paused') {
      setSelectedStatusFilter('ALL');
      setShowSelection(false);
      setSelectedAssetKeys([]);
    }
    setCardFilter(next === cardFilter ? 'ALL' : next);
  };
  const showResults = () => {
    window.requestAnimationFrame(() => resultsRef.current?.scrollIntoView?.({ block: 'start' }));
  };
  const selectSummaryCard = (next: FleetFilterId) => {
    selectCard(next);
    showResults();
  };
  const selectGroup = (code: string) => { setResultPage(1); setSelectedGroupFilter(code); setSelectedCategoryFilter('ALL'); setSelectedStatusFilter('ALL'); setCardFilter('ALL'); };

  // 1. Danh sách đơn vị sử dụng
  const unitFilterOptions = React.useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    assignmentsList.forEach((a) => {
      if (a.unitName && a.unitName !== '—') {
        const key = normalizeMasterDataKey(a.unitName);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
    implementsList.forEach((i) => {
      if (i.unit && i.unit !== '—') {
        const key = normalizeMasterDataKey(i.unit);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
    const unassignedCount = assignmentsList.filter(a => a.isUnassigned).length + implementsList.filter(i => i.isUnassigned).length;

    const list: SelectOption[] = [];
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa phân bổ đơn vị (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} tài sản`,
      });
    }

    managementTeams
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      .forEach((unit) => {
        const count = counts.get(normalizeMasterDataKey(unit.name)) || 0;
        list.push({
          value: unit.name,
          label: unit.name,
          subLabel: `${count.toLocaleString('vi-VN')} tài sản`,
        });
      });

    return list;
  }, [assignmentsList, implementsList, managementTeams]);

  // 2. Danh sách nơi tập kết
  const locationFilterOptions = React.useMemo<SelectOption[]>(() => {
    const counts = new Map<string, number>();
    assignmentsList.forEach((a) => {
      if (a.oldLocation && a.oldLocation !== '—') counts.set(a.oldLocation, (counts.get(a.oldLocation) || 0) + 1);
    });
    implementsList.forEach((i) => {
      if (i.gatheringLocation && i.gatheringLocation !== '—') counts.set(i.gatheringLocation, (counts.get(i.gatheringLocation) || 0) + 1);
    });
    const locs = new Set<string>([...sharedFilterOptions.locations, ...managementLocations.map((location) => location.name)]);
    assignmentsList.forEach((a) => {
      if (a.oldLocation && a.oldLocation !== '—') locs.add(a.oldLocation);
    });
    implementsList.forEach((i) => {
      if (i.gatheringLocation && i.gatheringLocation !== '—') locs.add(i.gatheringLocation);
    });

    const unassignedCount = assignmentsList.filter(a => !a.oldLocation || a.oldLocation === '—' || a.oldLocation.includes('Chưa')).length
      + implementsList.filter(i => !i.gatheringLocation || i.gatheringLocation === '—' || i.gatheringLocation.includes('Chưa')).length;

    const list: SelectOption[] = [];
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa có nơi tập kết (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} tài sản`,
      });
    }

    uniqueMasterDataOptions(Array.from(locs))
      .forEach((loc) => {
        list.push({
          value: loc,
          label: loc,
          subLabel: `${(counts.get(loc) || 0).toLocaleString('vi-VN')} tài sản`,
        });
      });

    return list;
  }, [assignmentsList, implementsList, managementLocations, sharedFilterOptions.locations]);

  const categoryFilterOptions = React.useMemo<SelectOption[]>(() => [
    ...sharedFilterOptions.vehicleTypes.filter((item) => selectedGroupFilter === 'ALL' || item.assetGroup === selectedGroupFilter || groupRows.some(row => !row.implement && row.vehicleTypeCode === item.code)).map((item) => ({ value: `VEHICLE:${item.code}`, label: item.name, subLabel: `${groupRows.filter((row) => !row.implement && row.vehicleTypeCode === item.code).length} hồ sơ` })),
    ...sharedFilterOptions.implementCategories.map((item) => ({ value: `IMPLEMENT:${item.code}`, label: implementsList.find((row) => row.category === item.code)?.categoryLabel || item.code, subLabel: `${groupRows.filter((row) => row.implement && row.vehicleTypeCode === item.code).length} hồ sơ` })),
  ].filter((option) => option.value.startsWith('VEHICLE:') || selectedGroupFilter === 'ALL' || groupRows.some((row) => `IMPLEMENT:${row.vehicleTypeCode}` === option.value)), [sharedFilterOptions, implementsList, allRows, selectedGroupFilter, ownershipFilter]);

  // 4. Danh sách NS quản lý cơ giới
  const managerFilterOptions = React.useMemo<SelectOption[]>(() => {
    const unassignedCount = assignmentsList.filter(a => !a.driverName || a.driverName === '—' || a.driverName.includes('Chưa')).length
      + implementsList.filter(i => !(i as any).managerName || (i as any).managerName === '—' || (i as any).managerName.includes('Chưa')).length;

    const list: SelectOption[] = [];
    if (unassignedCount > 0) {
      list.push({
        value: '__UNASSIGNED__',
        label: 'Chưa phân nhân sự quản lý (Không có dữ liệu)',
        subLabel: `${unassignedCount.toLocaleString('vi-VN')} tài sản`,
      });
    }

    const managers = buildManagementFilterManagers(managementTeams);
    managers
      .forEach((manager) => {
        const managerKey = normalizeMasterDataKey(manager.name);
        const count = assignmentsList.filter((item) => normalizeMasterDataKey(item.driverName || '') === managerKey).length
          + implementsList.filter((item) => normalizeMasterDataKey(item.managerName || '') === managerKey).length;
        list.push({
          value: String(manager.id),
          label: manager.name,
          subLabel: [manager.phone ? `SĐT: ${manager.phone}` : '', `${count.toLocaleString('vi-VN')} tài sản`].filter(Boolean).join(' · '),
        });
      });

    return list;
  }, [assignmentsList, implementsList, managementTeams]);

  const selectedManagerName = selectedManagerFilter === 'ALL'
    ? ''
    : buildManagementFilterManagers(managementTeams).find((manager) => String(manager.id) === selectedManagerFilter)?.name || '';

  const statusFilterOptions: SelectOption[] = [
    { value: 'active', label: fleetOperatingLabels.ACTIVE },
    { value: 'newly_assigned', label: fleetOperatingLabels.READY },
    { value: 'maintenance', label: fleetProfileTechnicalStatus.BAO_DUONG },
    { value: 'repair', label: fleetProfileTechnicalStatus.SUA_CHUA },
    { value: 'workshop', label: fleetProfileTechnicalStatus.DANG_XU_LY_XUONG },
    { value: 'paused', label: FLEET_ARCHIVED_LABEL },
    { value: 'UNASSIGNED', label: 'Chưa phân bổ đơn vị' },
  ];
  const groupFilterOptions: SelectOption[] = [
    ...FLEET_GROUP_ORDER.map(code => ({ value: code, label: groupName(code), subLabel: `${currentOwnershipRows.filter(row => row.assetGroup === code).length.toLocaleString('vi-VN')} hồ sơ` })),
    { ...MISSING_FLEET_GROUP, subLabel: `${missingGroupRows.length.toLocaleString('vi-VN')} hồ sơ` },
  ];

  const activeFilterCount = [
    selectedUnitFilter !== 'ALL',
    selectedLocationFilter !== 'ALL',
    selectedCategoryFilter !== 'ALL',
    selectedManagerFilter !== 'ALL',
    selectedStatusFilter !== 'ALL',
    cardFilter !== 'ALL',
    selectedGroupFilter !== 'ALL',
    ownershipFilter !== 'ALL',
  ].filter(Boolean).length;

  const resetFilters = () => {
    setResultPage(1);
    setSelectedUnitFilter('ALL');
    setSelectedLocationFilter('ALL');
    setSelectedCategoryFilter('ALL');
    setSelectedManagerFilter('ALL');
    setSelectedStatusFilter('ALL');
    setSelectedGroupFilter('ALL');
    setOwnershipFilter('ALL');
    setSearchTerm(''); setCardFilter('ALL');
  };

  const currentSelectedVehicle = assignmentsList.find((item) => item.id === selectedVehicleId) || assignmentsList[selectedVehicleIdx] || assignmentsList[0];
  useEffect(() => {
    if (!showUnifiedHandoverModal) return;
    setHandoverError(''); setTransferLinks(''); setNewUnit(''); setNewLocation(''); setNewManager(''); setReceiverPerson(''); setTransferPurpose(''); setTransferDate(today());
    if (selectedAssetKeys.length === 1) {
      const item = allRows.find(r => r.id === selectedAssetKeys[0]);
      const name = item?.driverName || item?.oldManager;
      setHandoverPerson(name && !/Chưa|Chờ/.test(name) ? name : '');
    }
  }, [showUnifiedHandoverModal, selectedAssetKeys, allRows]);
  useEffect(() => { setReceiverPerson(newManager.replace(/\s*\([^)]*\)/, '').trim()); }, [newManager]);

  const selectedAssets = React.useMemo(() => {
    return selectedAssetKeys.map(key => allRows.find(r => r.id === key)).filter(Boolean) as UnitAssignmentRecord[];
  }, [selectedAssetKeys, allRows]);

  const searchResults = React.useMemo(() => {
    if (!assetSearchTerm.trim()) return [];
    const term = normalizeMasterDataKey(assetSearchTerm);
    return allRows.filter((row) => {
      if (row.status === 'paused') return false;
      if (assetKindFilter === 'VEHICLE' && row.implement) return false;
      if (assetKindFilter === 'IMPLEMENT' && !row.implement) return false;
      const targetString = normalizeMasterDataKey([
        row.code,
        row.vehicleCode,
        row.vehicleName,
        row.plateNumber,
        row.vehicleType,
        row.unitName,
        row.oldLocation,
      ].filter(Boolean).join(' '));
      return targetString.includes(term);
    }).slice(0, 30);
  }, [allRows, assetSearchTerm, assetKindFilter]);

  const toggleSelectAsset = (assetId: string) => {
    setSelectedAssetKeys(prev => {
      const exists = prev.includes(assetId);
      if (exists) return prev.filter(id => id !== assetId);
      const next = [...prev, assetId];
      if (next.length === 1) {
        const item = allRows.find(r => r.id === assetId);
        const mgr = item?.driverName || item?.oldManager;
        if (mgr && !/Chưa|Chờ/.test(mgr)) setHandoverPerson(mgr);
      }
      return next;
    });
  };

  const removeSelectedAsset = (assetId: string) => {
    setSelectedAssetKeys(prev => prev.filter(id => id !== assetId));
  };

  const searchKey = normalizeMasterDataKey(searchTerm);
  const matchesScopeFilters = (row: UnitAssignmentRecord) => {
    if (searchKey && !normalizeMasterDataKey([row.vehicleCode, row.plateNumber, row.vehicleName, row.vehicleType, row.unitName, row.oldLocation, row.driverName, row.driverPhone, row.purpose, row.implement?.attachedVehicleCode].join(' ')).includes(searchKey)) return false;
    if (selectedUnitFilter === '__UNASSIGNED__' ? !row.isUnassigned : selectedUnitFilter !== 'ALL' && normalizeMasterDataKey(row.unitName) !== normalizeMasterDataKey(selectedUnitFilter)) return false;
    if (selectedLocationFilter === '__UNASSIGNED__' ? row.oldLocation && row.oldLocation !== '—' : selectedLocationFilter !== 'ALL' && normalizeMasterDataKey(row.oldLocation) !== normalizeMasterDataKey(selectedLocationFilter)) return false;
    if (selectedManagerFilter === '__UNASSIGNED__' ? row.driverName && !/Chưa|Chờ|^—$/.test(row.driverName) : selectedManagerFilter !== 'ALL' && normalizeMasterDataKey(row.driverName) !== normalizeMasterDataKey(selectedManagerName)) return false;
    return true;
  };
  const scopedRows = groupRows.filter(row => matchesScopeFilters(row) &&
    (selectedCategoryFilter === 'ALL' || `${row.implement ? 'IMPLEMENT' : 'VEHICLE'}:${row.vehicleTypeCode}` === selectedCategoryFilter));
  const archivedRows = scopedRows.filter(row => row.status === 'paused');
  const currentRows = scopedRows.filter(row => row.status !== 'paused' &&
    (selectedStatusFilter === 'UNASSIGNED' ? row.isUnassigned : selectedStatusFilter === 'ALL' || row.status === selectedStatusFilter));
  const summary = summarizeFleet(currentRows.flatMap(row => row.summaryRow ? [row.summaryRow] : []));
  const filteredAssignments = (showArchived ? archivedRows : currentRows).filter(row => row.summaryRow && matchesFleetMetric(row.summaryRow, cardFilter));
  const groupCounts = new Map<string | undefined, number>();
  for (const row of currentOwnershipRows.filter(matchesScopeFilters)) {
    groupCounts.set(row.assetGroup, (groupCounts.get(row.assetGroup) || 0) + 1);
  }
  const visibleCount = filteredAssignments.length.toLocaleString('vi-VN');
  const statusLabel = (row: UnitAssignmentRecord) => ({
    active: fleetOperatingLabels.ACTIVE, newly_assigned: fleetOperatingLabels.READY,
    maintenance: fleetProfileTechnicalStatus.BAO_DUONG, repair: fleetProfileTechnicalStatus.SUA_CHUA,
    workshop: fleetProfileTechnicalStatus.DANG_XU_LY_XUONG, paused: FLEET_ARCHIVED_LABEL,
    unassigned: 'Chưa phân bổ', unknown: 'Chưa xác định',
  }[row.status]);

  const handleExportExcel = async (advance: AdvanceExcelExport) => {
    const labels = ['STT', 'Mã xe / MMTB', 'Biển số', 'Nhóm Xe/MMTB', 'Chủng loại', 'Đơn vị cũ', 'Nơi tập kết cũ', 'Đơn vị hiện tại', 'NS Quản lý cơ giới', 'SĐT Quản lý', 'Mã NS', 'Ngày phân bổ', 'Thuộc', 'Trạng thái'];
    const rows = filteredAssignments.map((item, index) => [index + 1, item.vehicleCode, item.plateNumber === '—' ? '' : item.plateNumber, groupName(item.assetGroup), item.vehicleType, item.oldUnitName, item.previousLocation, item.unitName, item.driverName, item.driverPhone, item.driverCode, item.assignedDate, item.ownership || '', `${statusLabel(item)}${item.isUnassigned && item.status !== 'paused' ? ' · Chưa phân bổ' : ''}`]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([labels, ...rows]), 'Phan_xe');
    await advance('download');
    XLSX.writeFile(workbook, `Bang_Phan_Xe_MMTB_${today()}.xlsx`);
  };
  const receivingUnit = (name: string, pending?: FleetTransfer) => <div>{name === 'Chưa phân bổ' ? <span className="inline-flex items-center gap-1 font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-200 text-xs whitespace-nowrap">⚠️ Chưa phân bổ</span> : <span className="font-bold text-slate-800 block whitespace-normal leading-tight">{name}</span>}{pending && <span className="mt-1 block text-[10px] text-amber-800">Đề nghị: {pending.toUnitName} · {TRANSFER_STAGES[pending.stage]} · Xử lý trong chi tiết</span>}</div>;
  const transferTimeline = (type: 'VEHICLE' | 'IMPLEMENT', id: number) => {
    const current = assignmentsList.find(row => row.id === `VEHICLE:${id}`);
    return <FleetTransferHistory vehicleId={type === 'VEHICLE' ? id : undefined} implementId={type === 'IMPLEMENT' ? id : undefined} allocationDate={current?.allocationDateRaw} currentRegion={current?.currentRegion} currentUnit={type === 'VEHICLE' ? current?.unitName : selectedImplement?.unit} legacyHistory={current?.transferHistory} onChanged={() => void fetchAssignments()} />;
  };

  const selectedCatalogAssets = borrowingContext?.assets.filter(asset => selectedAssetKeys.includes(asset.key)) || [];
  const canTransferSelection = access?.groupCode !== 'A04' || (operationAssets || []).every(row => {
    const unitId = borrowingContext?.assets.find(asset => asset.key === row.id)?.managementUnitId;
    return unitId != null && borrowingContext?.manageableUnitIds?.includes(unitId);
  });
  const selectionIssue = selectedAssetKeys.length > 100 ? 'Mỗi phiếu được chọn tối đa 100 xe/MMTB.'
    : selectedAssets.length !== selectedAssetKeys.length ? 'Danh sách đã thay đổi. Bỏ chọn và chọn lại xe.'
    : new Set(selectedAssets.map(row => !!row.isUnassigned)).size > 1 ? 'Chọn riêng xe chưa phân bổ và xe đã có đơn vị.'
    : new Set(selectedCatalogAssets.map(asset => `${asset.complexCode}:${isAssetUnassigned(asset) ? '' : asset.managementUnitId || asset.assignedUnitCode || ''}`)).size > 1 ? 'Mỗi lô cần cùng đơn vị giao và khu liên hợp.' : '';
  const openOperations = (rows: UnitAssignmentRecord[]) => {
    if (!rows.length || rows.some(row => row.status === 'paused')) return;
    if (rows.every(row => row.isUnassigned) && canInitialAllocate) {
      onSelectAllocation({ kind: 'INITIAL_ALLOCATION', assetKeys: rows.map(row => row.id) });
      return;
    }
    setOperationAssets(rows);
  };
  const keepVisibleSelection = React.useCallback((rows: UnitAssignmentRecord[]) => {
    const visibleKeys = new Set(rows.map(row => row.id));
    setSelectedAssetKeys(previous => {
      const next = previous.filter(key => visibleKeys.has(key));
      return next.length === previous.length ? previous : next;
    });
  }, []);
  const columns: Column<UnitAssignmentRecord>[] = [
    {
      key: 'selection',
      title: 'Chọn',
      width: '64px', align: 'center',
      render: row => <label className="inline-flex h-[44px] w-[44px] items-center justify-center" onClick={event => event.stopPropagation()}><input type="checkbox" aria-label={`Chọn ${row.vehicleCode}`} checked={selectedAssetKeys.includes(row.id)} disabled={!canWrite || loading} onChange={() => toggleSelectAsset(row.id)} /></label>,
    },
    {
      key: 'vehicleCode',
      title: 'MÃ XE / MMTB',
      sortable: true,
      width: '115px',
      render: (row) => (
        <div>
          <strong className="text-primary font-bold block">{row.vehicleCode}</strong>
          <span className="text-[10px] text-slate-500 block">{row.ownership || 'Chưa rõ sở hữu'}</span><span className="text-[10px] text-slate-500 block">{row.plateNumber || '—'}</span>
          {row.inspectionExpiry && row.summaryRow && isFleetInspectionVehicle(row.summaryRow) && (
            <span className="text-[10px] font-medium text-teal-700 block" title={`Hạn kiểm định: ${reportDate(row.inspectionExpiry)}`}>
              KĐ: {reportDate(row.inspectionExpiry)}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'vehicleType',
      title: 'CHỦNG LOẠI',
      sortable: true,
      width: '190px',
      render: (row) => (
        <div>
          <span className="font-bold text-slate-900 block whitespace-normal leading-tight text-xs" title={row.vehicleType}>
            {row.vehicleType}
          </span>
          {row.vehicleName && row.vehicleName !== row.vehicleType && (
            <span className="text-[10px] text-slate-500 block truncate max-w-[180px]" title={row.vehicleName}>
              {row.vehicleName}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'assetGroup',
      title: 'NHÓM XE/MMTB',
      width: '160px',
      render: (row) => <span className="text-xs font-semibold text-slate-700">{groupName(row.assetGroup)}</span>
    },
    {
      key: 'oldUnitName',
      title: 'ĐƠN VỊ TRƯỚC (LỊCH SỬ)',
      sortable: true,
      width: '120px',
      render: (row) => (
        <div>
          <span className="font-medium text-slate-700 block whitespace-normal leading-tight">{row.oldUnitName}</span>
          <span className="text-[10px] text-slate-400 block whitespace-normal">{row.previousLocation || '—'}</span>
        </div>
      ),
    },
    {
      key: 'unitName',
      title: 'ĐƠN VỊ CHỦ QUẢN',
      sortable: true,
      width: '125px',
      render: (row) => receivingUnit(row.unitName, row.pendingTransfer),
    },
    {
      key: 'driverName',
      title: 'NS QUẢN LÝ CƠ GIỚI',
      sortable: true,
      width: '135px',
      render: (row) => (
        <div>
          <span className="font-bold text-slate-900 block whitespace-normal leading-tight">{row.driverName}</span>
          {row.driverPhone ? (
            <span className="text-[10px] font-mono text-slate-500 block" title={`SĐT: ${row.driverPhone}`}>
              📞 {row.driverPhone}
            </span>
          ) : (
            <span className="text-[10px] text-slate-400 font-mono block">
              {row.driverCode !== '—' ? row.driverCode : ''}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'assignedDate',
      title: 'NGÀY PHÂN BỔ',
      width: '110px',
      align: 'center',
      render: (row) => {
        let text = row.assignedDate || '—';
        const parts = text.split(' ');
        if (parts.length >= 2) {
          return (
            <div className="text-center font-mono whitespace-nowrap">
              <span className="font-bold text-slate-800 text-xs block">{parts[0]}</span>
              <span className="text-[10px] text-slate-500 font-medium block">{parts.slice(1).join(' ')}</span>
            </div>
          );
        }
        return <span className="font-mono text-slate-700 text-xs whitespace-nowrap">{text}</span>;
      },
    },
    {
      key: 'status',
      title: 'TRẠNG THÁI',
      width: '100px',
      align: 'center',
      render: (row) => <div className="space-y-1"><Badge variant={row.status === 'workshop' ? 'purple' : row.status === 'repair' ? 'red' : row.status === 'active' ? 'green' : row.status === 'paused' ? 'gray' : 'amber'}>{statusLabel(row)}</Badge>{row.isUnassigned && row.status !== 'paused' && <span className="block text-[10px] font-semibold text-rose-600">Chưa phân bổ</span>}</div>,
    },
    {
      key: 'user',
      title: 'User',
      width: '70px',
      align: 'center',
      render: (row) => (
        <AuditUserPopover
          createdDate={row.createdAt || '—'}
          createdUser={row.auditUser || '—'}
          updatedDate={row.updatedAt || '—'}
          updatedUser={row.auditUser || '—'}
          title={`Xem thông tin phân bổ xe ${row.vehicleCode}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      width: '120px',
      align: 'center',
      render: (row) => {
        return <div className="flex items-center justify-center gap-1">
          <TableRowActions onView={() => row.implement ? setSelectedImplement(row.implement) : setSelectedRecord(row)} viewTitle="Xem chi tiết phân bổ & lịch sử" />
          {row.status !== 'paused' && <button type="button" disabled={!canWrite || loading || (row.isUnassigned && !canInitialAllocate) || (showSelection && selectedAssetKeys.includes(row.id) && !!selectionIssue)} onClick={(event) => { event.stopPropagation(); openOperations(showSelection && selectedAssetKeys.includes(row.id) ? selectedAssets : [row]); }} className="rounded p-1 text-emerald-700 hover:bg-emerald-50 disabled:opacity-40" title={row.implement ? 'Chọn nghiệp vụ thiết bị này' : 'Chọn nghiệp vụ phương tiện này'}><ArrowRightLeft className="h-3.5 w-3.5" /></button>}
        </div>;
      },
    },
  ];

  return (
    <div className="space-y-3 sm:space-y-4">
      {loadError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">Không thể tải hồ sơ phân bổ: {loadError}. Dùng nút Làm mới trên header để thử lại.</div>}
      {!defaultCollapsed && phone && <Button type="button" variant="outline" className="w-full" aria-expanded={showMobileOverview}
        onClick={() => setShowMobileOverview(value => !value)}>Tổng quan phân bổ</Button>}
      <section aria-label="Tổng quan phân bổ" className="fleet-assets-overview" hidden={!defaultCollapsed && phone && !showMobileOverview}>
        <section className="fleet-assets-panel">
          <header className="fleet-assets-panel-heading">
            <h2><Building2 aria-hidden="true" />Tình trạng phân bổ</h2>
            {cardFilter !== 'ALL' && <button type="button" onClick={() => setCardFilter('ALL')} className="fleet-assets-clear"><X size={14} aria-hidden="true" /> Bỏ lọc thống kê</button>}
            {overviewToggle('allocation', 'Tình trạng phân bổ')}
          </header>
          <div id="fleet-overview-allocation" hidden={collapsedOverview.allocation}>
            <FleetSummaryCards summary={summary} loading={loading} error={loadError} selected={cardFilter} onSelect={selectSummaryCard} groupKindFilter="ALL" archivedCount={archivedRows.length} allocationOverview splitOperating omitInspection omitWorkshopCards ariaLabel="Thống kê phân bổ" />
          </div>
        </section>

        <section className="fleet-assets-panel">
          <header className="fleet-assets-panel-heading">
            <h2><Boxes aria-hidden="true" />Nhóm danh mục Xe & MMTB</h2>
            {selectedGroupFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => selectGroup('ALL')}
                className="fleet-assets-clear"
              >
                <X className="h-3 w-3" /> Xem tất cả nhóm
              </button>
            )}
            {overviewToggle('groups', 'Nhóm danh mục Xe & MMTB')}
          </header>
          <div id="fleet-overview-groups" hidden={collapsedOverview.groups}>
            <div aria-label="Nhóm Xe/MMTB" className="mobile-summary-grid fleet-group-grid">
              {FLEET_GROUP_META.map(({ code, icon: Icon, color, cardBorder, valueColor }) => {
                const count = loading || loadError ? '—' : (groupCounts.get(code) ?? 0).toLocaleString('vi-VN');
                const isSelected = selectedGroupFilter === code;
                return (
                <button
                  key={code}
                  type="button"
                  aria-label={`${groupName(code)} ${count} tài sản`}
                  aria-pressed={isSelected}
                  onClick={() => { selectGroup(isSelected ? 'ALL' : code); showResults(); }}
                  className={`fleet-summary-card fleet-assets-group-card rounded-xl border border-b-[3px] bg-white px-2.5 py-1.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${cardBorder} ${isSelected ? 'bg-emerald-50/40 ring-2 ring-emerald-600 shadow-sm' : ''}`}
                >
                  <div className="fleet-summary-main">
                    <div className="fleet-summary-head">
                      <span className={`fleet-assets-group-icon ${color}`}><Icon size={14} aria-hidden="true" /></span>
                      <span className="fleet-summary-label font-semibold text-slate-700">{groupName(code)}</span>
                    </div>
                    <p className={`fleet-summary-value font-extrabold tabular-nums tracking-tight ${valueColor}`}>{count}</p>
                  </div>
                </button>
                );
              })}
            </div>
          </div>
        </section>
        <div className="fleet-assets-deadlines">
          <section aria-label="Hạn đăng kiểm / Kiểm định" className="fleet-assets-panel">
            <header className="fleet-assets-panel-heading">
              <h2><ShieldCheck aria-hidden="true" />Hạn đăng kiểm / Kiểm định</h2>
              {overviewToggle('inspection', 'Hạn đăng kiểm / Kiểm định')}
            </header>
            <div id="fleet-overview-inspection" hidden={collapsedOverview.inspection}>
              <InspectionSummaryCards summary={summary} inspectionTotal={summary.inspection} loading={loading} error={loadError}
                selected={cardFilter === 'inspectionUnknown' ? 'unknown' : cardFilter}
                onSelect={key => selectSummaryCard((key === 'unknown' ? 'inspectionUnknown' : key) as FleetFilterId)} />
            </div>
          </section>
          <section aria-label="Sửa chữa / bảo dưỡng" className="fleet-assets-panel">
            <header className="fleet-assets-panel-heading">
              <h2><Wrench aria-hidden="true" />Sửa chữa / bảo dưỡng</h2>
              {overviewToggle('maintenance', 'Sửa chữa / bảo dưỡng')}
            </header>
            <div id="fleet-overview-maintenance" hidden={collapsedOverview.maintenance}>
              <FleetTechnicalStatusCards counts={summary} loading={loading} error={loadError}
                selected={cardFilter} onSelect={selectSummaryCard} />
            </div>
          </section>
        </div>
      </section>
      {!loading && missingGroupRows.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>{missingGroupRows.length.toLocaleString('vi-VN')} hồ sơ chưa có nhóm danh mục</span>
          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => {
            selectGroup(MISSING_FLEET_GROUP.value);
            setShowAdvancedFilters(true);
          }}>Xem hồ sơ chưa có nhóm</button>
        </div>
      )}

      {/* 2. THANH TÌM KIẾM & BỘ LỌC */}

      <section aria-label="Bộ lọc và thao tác phân bổ" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        {/* ROW 1: SEARCH INPUT & ADVANCED FILTER TOGGLE — đặt đầu tiên để luôn hiển thị */}
        <div className="mobile-search-row flex flex-wrap items-end justify-end gap-2">
          <div className="min-w-0 flex-[1_1_9rem] sm:basis-52">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="vehicle-assignment-search"
                aria-label="Tìm hồ sơ phân bổ"
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Nhập tên xe, máy móc thiết bị, biển số, mã tài sản..."
                className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-9 text-base font-medium text-slate-900 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15 sm:text-sm"
              />
              {searchTerm && (
                <button
                  type="button"
                  aria-label="Xóa tìm kiếm"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mobile-search-actions flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
              className={`advanced-filter-toggle inline-flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-all cursor-pointer ${
                showAdvancedFilters || activeFilterCount > 0
                  ? 'border-primary bg-primary-50 text-primary ring-2 ring-primary/20'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
              aria-expanded={showAdvancedFilters}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Bộ lọc nâng cao
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex h-10 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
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
            <div className="min-w-0">
              <label className="mb-1 flex h-5 items-center text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Nguồn sở hữu</label>
              <SearchableSelect ariaLabel="Nguồn sở hữu" value={ownershipFilter} onChange={value => setOwnershipFilter(value || 'ALL')} options={[{ value: 'KLH', label: 'Xe mua (KLH)' }, { value: 'THUÊ', label: 'Xe thuê' }]} emptyValue="ALL" placeholder="Tất cả nguồn sở hữu" emptyOptionLabel="Tất cả nguồn sở hữu" heightClass="h-9" />
            </div>
            <div className="flex flex-col">
              <div className="h-5 mb-1 flex items-center">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 truncate" title={`Đơn vị tiếp nhận / Sử dụng (${managementTeams.length})`}>
                  Đơn vị tiếp nhận ({managementTeams.length})
                </label>
              </div>
              <SearchableSelect
                value={selectedUnitFilter}
                onChange={setSelectedUnitFilter}
                options={unitFilterOptions}
                placeholder={`Tất cả đơn vị (${managementTeams.length})`}
                emptyOptionLabel={`Tất cả đơn vị (${managementTeams.length})`}
                heightClass="h-9"
                icon={<Building2 className="h-4 w-4" />}
              />
            </div>

            <div className="flex flex-col">
              <div className="h-5 mb-1 flex items-center">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 truncate" title={`Nơi tập kết / Bãi xe (${locationFilterOptions.length})`}>
                  Nơi tập kết ({locationFilterOptions.length})
                </label>
              </div>
              <SearchableSelect
                value={selectedLocationFilter}
                onChange={setSelectedLocationFilter}
                options={locationFilterOptions}
                placeholder="Tất cả nơi tập kết"
                emptyOptionLabel="Tất cả nơi tập kết"
                heightClass="h-9"
                icon={<MapPin className="h-4 w-4" />}
              />
            </div>

            <div className="flex flex-col">
              <div className="h-5 mb-1 flex items-center">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 truncate" title={`Chủng loại thiết bị (${categoryFilterOptions.length})`}>
                  Chủng loại ({categoryFilterOptions.length})
                </label>
              </div>
              <SearchableSelect
                value={selectedCategoryFilter}
                onChange={setSelectedCategoryFilter}
                options={categoryFilterOptions}
                placeholder="Tất cả chủng loại"
                emptyOptionLabel="Tất cả chủng loại"
                heightClass="h-9"
                icon={<Tractor className="h-4 w-4" />}
              />
            </div>

            <div className="flex flex-col">
              <div className="h-5 mb-1 flex items-center">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 truncate" title={`NS Quản lý cơ giới (${buildManagementFilterManagers(managementTeams).length})`}>
                  NS Quản lý ({buildManagementFilterManagers(managementTeams).length})
                </label>
              </div>
              <SearchableSelect
                value={selectedManagerFilter}
                onChange={setSelectedManagerFilter}
                options={managerFilterOptions}
                placeholder={`Tất cả quản lý (${buildManagementFilterManagers(managementTeams).length})`}
                emptyOptionLabel={`Tất cả quản lý (${buildManagementFilterManagers(managementTeams).length})`}
                heightClass="h-9"
                icon={<Users className="h-4 w-4" />}
              />
            </div>

            <div className="flex flex-col">
              <div className="h-5 mb-1 flex items-center">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 truncate">
                  Trạng thái
                </label>
              </div>
              <SearchableSelect
                value={showArchived ? 'paused' : selectedStatusFilter}
                onChange={value => {
                  if (value === 'paused') selectCard('paused');
                  else {
                    if (showArchived) setCardFilter('ALL');
                    setSelectedStatusFilter(value);
                  }
                }}
                options={statusFilterOptions}
                placeholder="Tất cả trạng thái"
                emptyOptionLabel="Tất cả trạng thái"
                heightClass="h-9"
                icon={<ShieldCheck className="h-4 w-4" />}
              />
            </div>

            <div className="flex flex-col">
              <div className="h-5 mb-1 flex items-center">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 truncate">
                  Nhóm Xe/MMTB
                </label>
              </div>
              <SearchableSelect
                ariaLabel="Nhóm Xe/MMTB"
                value={selectedGroupFilter}
                onChange={selectGroup}
                options={groupFilterOptions}
                placeholder="Tất cả nhóm"
                emptyOptionLabel="Tất cả nhóm"
                heightClass="h-9"
                icon={<Tag className="h-4 w-4" />}
              />
            </div>
          </div>
        )}

        {/* ROW 2: ACTION BUTTONS — đặt sau thanh lọc */}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-2">

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button type="button" role="switch" aria-checked={showSelection} aria-label="Chọn nhiều xe" disabled={!canWrite || loading || showArchived} onClick={() => { setShowSelection(value => !value); setSelectedAssetKeys([]); }} className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium disabled:opacity-50">
              <span aria-hidden="true" className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-colors ${showSelection ? 'bg-emerald-700' : 'bg-slate-300'}`}><span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${showSelection ? 'translate-x-5' : 'translate-x-0'}`} /></span>
              Chọn nhiều xe
            </button>
            <Button
              size="sm"
              icon={<Plus className="h-4 w-4" />}
              disabled={loading || !canWrite || (!canInitialAllocate && !canBorrow) || showArchived || currentOwnershipRows.length === 0}
              onClick={() => {
                setSelectedAssetKeys([]);
                setOperationAssets([]);
              }}
              aria-label="Lập phiếu"
            >
              Lập phiếu
            </Button>
            {currentUser?.role === 'SUPER_ADMIN' && <AllocationBaselineDialog complex={selectedKLH} />}

            <ExcelExportButton
              hasDownloadStep
              variant="outline"
              onExport={handleExportExcel}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 transition-all hover:bg-slate-100 cursor-pointer"
            >
              Xuất Excel ({visibleCount} hồ sơ)
            </ExcelExportButton>
          </div>
        </div>

        {importMessage && (
          <div className={`rounded-xl border px-3 py-2 text-xs font-semibold ${(importMessage.startsWith('Đã import') || importMessage.startsWith('Đã lưu tiếp nhận') || importMessage.startsWith('Đã lưu đề nghị')) ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
            {importMessage}
          </div>
        )}
        {showSelection && selectedAssetKeys.length > 0 && <div className="flex flex-wrap items-center justify-end gap-3 rounded-xl bg-emerald-50 p-3 text-sm">
          <span className="mr-auto">Đã chọn {selectedAssetKeys.length} xe/MMTB · Tối đa 100 xe mỗi phiếu</span>
          <Button size="sm" disabled={!canWrite || loading || !!selectionIssue || (selectedAssets.every(row => row.isUnassigned) && !canInitialAllocate)} onClick={() => openOperations(selectedAssets)}>Lập phiếu cho xe đã chọn</Button>
          <Button size="sm" variant="outline" onClick={() => setSelectedAssetKeys([])}>Bỏ chọn tất cả</Button>
          {selectionIssue && <p role="alert" className="w-full text-rose-700">{selectionIssue}</p>}
        </div>}
      </section>

      <div ref={resultsRef} aria-label="Kết quả lọc phân bổ" role="region" className="scroll-mt-44 md:scroll-mt-16">
      <DataTable
        controlledPage={resultPage}
        onPageChange={setResultPage}
        title={showArchived ? 'Hồ sơ Xe & MMTB đã loại biên' : 'Danh sách phân bổ Xe & MMTB theo đơn vị'}
        subtitle={`${visibleCount} hồ sơ · ${selectedGroupFilter === 'ALL' ? 'Tất cả nhóm' : groupName(selectedGroupFilter)}`}
        columns={showSelection ? columns : columns.filter(column => column.key !== 'selection')} primaryColumns={['vehicleCode', 'oldUnitName', 'unitName', 'driverName', 'assignedDate']} data={filteredAssignments} isLoading={loading}
        renderColumnHeader={(column, rows) => column.key === 'selection' ? <label className="inline-flex min-h-[44px] w-[44px] flex-col items-center justify-center gap-1 whitespace-nowrap" title="Chọn các xe trên trang đang xem"><input type="checkbox" aria-label="Chọn tất cả trên trang" disabled={!canWrite || loading || !rows.length} checked={rows.length > 0 && rows.every(row => selectedAssetKeys.includes(row.id))} onChange={event => setSelectedAssetKeys(event.target.checked ? rows.map(row => row.id) : [])} /><span style={{ whiteSpace: 'nowrap' }}>Chọn</span></label> : column.title}
        tableClassName={showSelection ? 'fleet-selection-table' : undefined}
        onVisibleDataChange={showSelection ? keepVisibleSelection : undefined}
        showSearch={false} showExport={false} useGlobalFilters={false} minWidth={1250}
        onRowClick={(row) => row.implement ? setSelectedImplement(row.implement) : setSelectedRecord(row)}
      />
      </div>

      {/* Implement Detail Modal */}
      {selectedImplement && (
        <Modal
          isOpen={!!selectedImplement}
          onClose={() => setSelectedImplement(null)}
          title={`Hồ Sơ & Lịch Sử Bàn Giao: ${selectedImplement.code}`}
          subtitle={`${selectedImplement.name} • Chủng loại: ${selectedImplement.categoryLabel}`}
          size="lg"
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <Button variant="outline" size="sm" onClick={() => setSelectedImplement(null)}>
                Đóng
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!canWrite || selectedImplement.summaryRow?.state === 'paused'}
                icon={<ArrowRightLeft className="w-3.5 h-3.5" />}
                onClick={() => {
                  setSelectedAssetKeys([`IMPLEMENT:${selectedImplement.id}`]);
                  const mgr = selectedImplement.managerName;
                  if (mgr && !/Chưa|Chờ/.test(mgr)) setHandoverPerson(mgr);
                  setSelectedImplement(null);
                  setHandoverMode('borrow'); setShowUnifiedHandoverModal(true);
                }}
              >
                Lập phiếu mượn thiết bị này
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-xs text-slate-700">
            {/* Top Cards: Đơn vị giao & Đơn vị nhận */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Thống tin quản lý cũ */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-black uppercase text-slate-600 tracking-wide border-b border-slate-200/80 pb-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>ĐƠN VỊ BÀN GIAO (CŨ)</span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center"><span className="text-slate-500">Đơn vị giao:</span> <b className="text-slate-800">{selectedImplement.oldUnitName || '—'}</b></div>
                  <div className="flex justify-between items-center"><span className="text-slate-500">Nơi tập kết cũ:</span> <span className="text-slate-700 font-medium">{selectedImplement.oldLocation || '—'}</span></div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Phụ trách cũ:</span>
                    <span className="text-slate-700 font-medium">{selectedImplement.oldManager || '—'}</span>
                  </div>
                </div>
              </div>

              {/* Thông tin bàn giao mới */}
              <div className="bg-emerald-50/70 p-3.5 rounded-xl border border-emerald-200 space-y-2">
                <div className="flex items-center justify-between border-b border-emerald-200/80 pb-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-black uppercase text-emerald-800 tracking-wide">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>ĐƠN VỊ CHỦ QUẢN (HIỆN TẠI)</span>
                  </div>
                  <Badge variant={selectedImplement.status === 'ATTACHED' ? 'green' : 'amber'}>
                    {selectedImplement.status === 'ATTACHED' ? 'Đang sử dụng' : 'Mới bàn giao'}
                  </Badge>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center"><span className="text-emerald-700">Đơn vị tiếp nhận:</span> <b className="text-emerald-950 font-extrabold">{selectedImplement.unit}</b></div>
                  <div className="flex justify-between items-center">
                    <span className="text-emerald-700">NS Quản lý cơ giới:</span>
                    <div className="text-right">
                      <b className="text-slate-900 block">{selectedImplement.managerName}</b>
                      {selectedImplement.managerPhone && (
                        <span className="text-[10px] text-slate-600 font-mono block">📞 {selectedImplement.managerPhone}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-between items-center"><span className="text-emerald-700">Nơi tập kết:</span> <span className="font-semibold text-slate-800">{selectedImplement.gatheringLocation || 'Chưa ghi nhận'}</span></div>
                </div>
              </div>
            </div>

            {/* LỊCH SỬ ĐIỀU CHUYỂN & BÀN GIAO */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-primary" />
                  <span className="font-extrabold text-slate-900 text-xs uppercase tracking-wide">
                    Lịch Sử Bàn Giao & Phối Ghép Nông Cụ
                  </span>
                </div>
                <span className="text-[11px] text-slate-400 font-semibold">Theo dõi vòng đời tài sản</span>
              </div>

              <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                {transferTimeline('IMPLEMENT', selectedImplement.id)}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {selectedRecord && (
        <Modal
          isOpen={!!selectedRecord}
          onClose={() => setSelectedRecord(null)}
          title={`Hồ Sơ & Lịch Sử Phân Bổ: ${selectedRecord.vehicleCode}`}
          subtitle={`${selectedRecord.vehicleType} • Biển số: ${selectedRecord.plateNumber || 'Chưa gắn biển'}`}
          size="lg"
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <Button variant="outline" size="sm" onClick={() => setSelectedRecord(null)}>
                Đóng
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!canWrite || selectedRecord.status === 'paused'}
                icon={<ArrowRightLeft className="w-3.5 h-3.5" />}
                onClick={() => {
                  setSelectedAssetKeys([selectedRecord.id]);
                  const mgr = selectedRecord.driverName || selectedRecord.oldManager;
                  if (mgr && !/Chưa|Chờ/.test(mgr)) setHandoverPerson(mgr);
                  setSelectedRecord(null);
                  setHandoverMode('borrow'); setShowUnifiedHandoverModal(true);
                }}
              >
                Lập phiếu mượn Xe/MMTB
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-xs text-slate-700">
            {/* Top Cards: Đơn vị giao & Đơn vị nhận */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Thống tin quản lý cũ */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-black uppercase text-slate-600 tracking-wide border-b border-slate-200/80 pb-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>ĐƠN VỊ BÀN GIAO (CŨ)</span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center"><span className="text-slate-500">Đơn vị:</span> <b className="text-slate-800">{selectedRecord.oldUnitName}</b></div>
                  <div className="flex justify-between items-center"><span className="text-slate-500">Nơi tập kết cũ:</span> <span className="text-slate-700 font-medium">{selectedRecord.previousLocation || '—'}</span></div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Phụ trách cũ:</span>
                    <div className="text-right">
                      <span className="text-slate-700 font-medium block">{selectedRecord.previousManager || '—'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Thông tin bàn giao mới */}
              <div className="bg-emerald-50/70 p-3.5 rounded-xl border border-emerald-200 space-y-2">
                <div className="flex items-center justify-between border-b border-emerald-200/80 pb-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-black uppercase text-emerald-800 tracking-wide">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>ĐƠN VỊ CHỦ QUẢN (HIỆN TẠI)</span>
                  </div>
                  <Badge variant={selectedRecord.status === 'active' ? 'green' : 'amber'}>
                    {statusLabel(selectedRecord)}
                  </Badge>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center"><span className="text-emerald-700">Đơn vị tiếp nhận:</span> <b className="text-emerald-950 font-extrabold">{selectedRecord.unitName}</b></div>
                  <div className="flex justify-between items-center">
                    <span className="text-emerald-700">NS Quản lý cơ giới:</span>
                    <div className="text-right">
                      <b className="text-slate-900 block">{selectedRecord.driverName}</b>
                      {selectedRecord.driverPhone && (
                        <span className="text-[10px] text-slate-600 font-mono block">📞 {selectedRecord.driverPhone}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-emerald-700">Ngày phân bổ:</span>
                    <span className="font-bold text-slate-800 font-mono text-xs">
                      🕒 {selectedRecord.assignedDate || '—'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* LỊCH SỬ ĐIỀU CHUYỂN PHƯƠNG TIỆN */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-primary" />
                  <span className="font-extrabold text-slate-900 text-xs uppercase tracking-wide">
                    Lịch Sử Điều Chuyển & Phân Bổ Phương Tiện
                  </span>
                </div>
                <span className="text-[11px] text-slate-400 font-semibold">Theo dõi vòng đời tài sản</span>
              </div>

              <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                {transferTimeline('VEHICLE', Number(selectedRecord.id.replace(/\D/g, '')))}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Phiếu Lập Bàn Giao Thống Nhất */}
      <Modal isOpen={operationAssets !== null} onClose={() => setOperationAssets(null)} title="Chọn nghiệp vụ Xe/MMTB" size="md" footer={null}>
        {operationAssets && <div className="space-y-3">
          {operationAssets.length > 0 && <p className="text-sm text-slate-700">{operationAssets.length} xe/MMTB đã chọn · {operationAssets[0].unitName}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {canInitialAllocate && !operationAssets.length && <div>
              <Button className="w-full" onClick={() => { onSelectAllocation({ kind: 'INITIAL_ALLOCATION', assetKeys: [] }); setOperationAssets(null); }}>Phân xe</Button>
              <p className="mt-1 text-xs text-slate-600">Giao xe chưa phân bổ cho một xí nghiệp.</p>
            </div>}
            {canInitialAllocate && <div>
              <Button className="w-full" disabled={!canTransferSelection} onClick={() => { onSelectAllocation({ kind: 'TRANSFER', assetKeys: operationAssets.map(row => row.id) }); setOperationAssets(null); }}>Điều chuyển</Button>
              <p className="mt-1 text-xs text-slate-600">Chuyển xe sang xí nghiệp khác.</p>
            </div>}
            {canInitialAllocate && (isFleetAdmin(currentUser) || currentUser?.role === 'FARM_MANAGER' && ['A02','A03','A06'].includes(access?.groupCode || '') && canUseScreen('menuAllocation')) && <div>
              <Button className="w-full" onClick={() => { onSelectAllocation({ kind: 'RECALL', assetKeys: operationAssets.map(row => row.id) }); setOperationAssets(null); }}>Thu hồi</Button>
              <p className="mt-1 text-xs text-slate-600">Áp dụng ngay khi xác nhận, đưa xe về bãi và rút lịch chưa thực hiện từ hôm nay.</p>
            </div>}
            {canBorrow && <div>
              <Button className="w-full" onClick={() => { setSelectedAssetKeys(operationAssets.map(row => row.id)); setHandoverMode('borrow'); setShowUnifiedHandoverModal(true); setOperationAssets(null); }}>Mượn xe</Button>
              <p className="mt-1 text-xs text-slate-600">Mượn xe từ đơn vị khác theo thời hạn.</p>
            </div>}
          </div>
        </div>}
      </Modal>
      <BorrowingRequestModal isOpen={showUnifiedHandoverModal && handoverMode === 'borrow'} context={borrowingContext} assetKeys={selectedAssetKeys} groups={groups} onClose={() => setShowUnifiedHandoverModal(false)} onCreated={fetchAssignments} />
      <Modal
        isOpen={showUnifiedHandoverModal && handoverMode !== 'borrow' && canInitialAllocate}
        onClose={() => setShowUnifiedHandoverModal(false)}
        title={
          isTransfer ? 'Lập phiếu điều chuyển Xe/MMTB' : selectedAssets.length === 1
            ? `Lập Biên Bản Bàn Giao: ${selectedAssets[0].code || selectedAssets[0].vehicleCode}`
            : selectedAssets.length > 1
            ? `Lập Biên Bản Bàn Giao (${selectedAssets.length} Xe & Thiết bị)`
            : 'Lập Biên Bản Bàn Giao Xe & MMTB'
        }
        subtitle={
          isTransfer ? 'Lập phiếu điều chuyển Xe/MMTB' : selectedAssets.length === 1
            ? `Mã: ${selectedAssets[0].code} • ${selectedAssets[0].vehicleType} • Biển số: ${selectedAssets[0].plateNumber || '—'}`
            : selectedAssets.length > 1
            ? `Chỉ định đơn vị tiếp nhận và NS quản lý cho ${selectedAssets.length} tài sản được chọn`
            : 'Tìm kiếm và chọn các xe, máy móc thiết bị, nông cụ cần bàn giao'
        }
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setShowUnifiedHandoverModal(false)} disabled={submittingHandover || !canWrite}>Hủy</Button>
            <Button variant="primary" size="sm" onClick={handleSaveUnifiedHandover} disabled={submittingHandover || !canWrite}>
              {submittingHandover ? 'Đang lưu quyết định...' : 'Lưu hồ sơ giao nhận'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          {/* 1. KHỐI TÌM KIẾM & CHỌN XE / THIẾT BỊ BÀN GIAO */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black uppercase text-slate-700 tracking-wider flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-primary" />
                1. CHỌN XE & THIẾT BỊ BÀN GIAO ({selectedAssets.length} đã chọn)
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setAssetKindFilter('ALL')}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${assetKindFilter === 'ALL' ? 'bg-primary text-white' : 'text-slate-600 bg-white border border-slate-200 hover:bg-slate-100'}`}
                >
                  Tất cả
                </button>
                <button
                  type="button"
                  onClick={() => setAssetKindFilter('VEHICLE')}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${assetKindFilter === 'VEHICLE' ? 'bg-primary text-white' : 'text-slate-600 bg-white border border-slate-200 hover:bg-slate-100'}`}
                >
                  Xe / Máy
                </button>
                <button
                  type="button"
                  onClick={() => setAssetKindFilter('IMPLEMENT')}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${assetKindFilter === 'IMPLEMENT' ? 'bg-primary text-white' : 'text-slate-600 bg-white border border-slate-200 hover:bg-slate-100'}`}
                >
                  Nông cụ
                </button>
              </div>
            </div>

            {/* Input search */}
            <div className="relative">
              <input
                type="text"
                value={assetSearchTerm}
                onChange={(e) => setAssetSearchTerm(e.target.value)}
                placeholder="Nhập mã xe (XE-...), nông cụ (NC-...), tên tài sản hoặc biển số để tìm..."
                className="w-full h-9 pl-8 pr-8 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-3" />
              {assetSearchTerm && (
                <button
                  type="button"
                  onClick={() => setAssetSearchTerm('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Dropdown danh sách kết quả tìm kiếm */}
            {assetSearchTerm.trim().length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 shadow-sm text-xs">
                {searchResults.length === 0 ? (
                  <p className="p-3 text-center text-slate-400">Không tìm thấy xe hoặc thiết bị nào phù hợp</p>
                ) : (
                  searchResults.map((asset) => {
                    if (asset.isUnassigned !== initialAllocation) return null;
                    const isSelected = selectedAssetKeys.includes(asset.id);
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => toggleSelectAsset(asset.id)}
                        className={`w-full p-2 flex items-center justify-between text-left hover:bg-slate-50 transition-colors ${isSelected ? 'bg-emerald-50/80' : ''}`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            readOnly
                            className="h-3.5 w-3.5 rounded text-primary focus:ring-primary pointer-events-none"
                          />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-primary font-mono">{asset.code}</span>
                              <span className="text-slate-300">|</span>
                              <span className="font-semibold text-slate-800">{asset.vehicleName}</span>
                              {asset.plateNumber && asset.plateNumber !== '—' && (
                                <span className="text-slate-500 font-mono text-[11px]">({asset.plateNumber})</span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {asset.vehicleType} · Đơn vị hiện tại: <b className="text-slate-700">{asset.unitName}</b> · Bãi: {asset.oldLocation}
                            </p>
                          </div>
                        </div>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${asset.implement ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                          {asset.implement ? 'Nông cụ' : 'Xe/Máy'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {/* Danh sách các tài sản đã chọn */}
            {selectedAssets.length > 0 ? (
              <div className="space-y-1.5 pt-1">
                <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">
                  Danh sách tài sản được chọn bàn giao ({selectedAssets.length}):
                </span>
                <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                  {selectedAssets.map((asset) => (
                    <div
                      key={asset.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-2 text-xs hover:border-slate-300 transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${asset.implement ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                          {asset.implement ? 'Nông cụ' : 'Xe/Máy'}
                        </span>
                        <strong className="font-mono text-primary shrink-0">{asset.code}</strong>
                        <span className="text-slate-300">|</span>
                        <span className="text-slate-800 font-medium truncate">{asset.vehicleName}</span>
                        {asset.plateNumber && asset.plateNumber !== '—' && (
                          <span className="text-slate-500 font-mono text-[11px] shrink-0">[{asset.plateNumber}]</span>
                        )}
                        <span className="text-slate-300">|</span>
                        <span className="text-slate-500 text-[11px] shrink-0">Đơn vị cũ: <b className="text-slate-700">{asset.unitName}</b></span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeSelectedAsset(asset.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                        title="Bỏ chọn tài sản này"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-amber-700 italic">
                ⚠️ Chưa chọn xe hoặc thiết bị nào. Vui lòng nhập mã hoặc tên vào ô tìm kiếm bên trên để thêm vào phiếu.
              </p>
            )}
          </div>

          {/* 2. KHỐI THÔNG TIN QUẢN LÝ CŨ (NẾU CHỌN 1 TÀI SẢN DUY NHẤT) */}
          {selectedAssets.length === 1 && (
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5 text-slate-700">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                <span className="text-[11px] font-black uppercase text-slate-500 tracking-wider">
                  📌 THÔNG TIN QUẢN LÝ CŨ (ĐƠN VỊ VÀ BÃI TẬP KẾT HIỆN TẠI)
                </span>
                <span className="text-[10px] font-bold text-slate-500 bg-slate-200/80 px-2 py-0.5 rounded-md">Tự động trích xuất</span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <span className="text-slate-500 block text-[11px]">Đơn vị quản lý cũ:</span>
                  <b className="text-slate-900">{selectedAssets[0].unitName || 'Chưa phân bổ'}</b>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Nơi tập kết cũ:</span>
                  <b className="text-slate-900">{selectedAssets[0].oldLocation || '—'}</b>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Quản lý / Phụ trách cũ:</span>
                  <b className="text-slate-900">{selectedAssets[0].driverName || selectedAssets[0].oldManager || '—'}</b>
                </div>
              </div>
            </div>
          )}

          {/* 3. KHỐI ĐIỀU CHUYỂN BÀN GIAO MỚI */}
          <div className="space-y-3 pt-1">
            <span className="text-[11px] font-black uppercase text-emerald-700 tracking-wider block">
              ✏️ THÔNG TIN BÀN GIAO & ĐIỀU CHUYỂN MỚI
            </span>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Đơn vị tiếp nhận mới: *</label>
                <SearchableSelect
                  value={newUnit}
                  onChange={handleSelectNewUnit}
                  options={unitOptions}
                  placeholder="Nhập hoặc tìm chọn đơn vị..."
                  allowCustomInput={false}
                  heightClass="h-9"
                  bgClass="bg-white"
                  emptyOptionLabel="-- Chọn đơn vị --"
                  emptyValue=""
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nơi tập kết mới (Bãi xe mới):</label>
                <SearchableSelect
                  value={newLocation}
                  onChange={handleSelectNewLocation}
                  options={locationOptions}
                  placeholder="Nhập hoặc tìm chọn bãi tập kết..."
                  allowCustomInput={true}
                  heightClass="h-9"
                  bgClass="bg-white"
                  emptyOptionLabel="-- Chọn nơi tập kết --"
                  emptyValue=""
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">NS quản lí xe cơ giới:</label>
                <SearchableSelect
                  value={newManager}
                  onChange={handleSelectNewManager}
                  options={managerOptions}
                  placeholder="Nhập hoặc tìm chọn NS quản lý..."
                  allowCustomInput={true}
                  heightClass="h-9"
                  bgClass="bg-white"
                  emptyOptionLabel="-- Chọn NS quản lý --"
                  emptyValue=""
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Ngày bàn giao hiệu lực:</label>
                <input
                  type="date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full h-9 p-2 border border-slate-200 rounded-xl bg-white font-bold text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="font-bold text-slate-700">Người bàn giao<input aria-label="Người bàn giao" value={handoverPerson} onChange={(event) => setHandoverPerson(event.target.value)} maxLength={191} className="mt-1 w-full h-9 p-2 border border-slate-200 rounded-xl bg-white font-normal text-xs" /></label>
              <label className="font-bold text-slate-700">Người tiếp nhận *<input aria-label="Người tiếp nhận *" value={receiverPerson} onChange={(event) => setReceiverPerson(event.target.value)} maxLength={191} className="mt-1 w-full h-9 p-2 border border-slate-200 rounded-xl bg-white font-normal text-xs" /></label>
            </div>
            {isTransfer
              ? <FleetFileInput links={transferLinks} onLinksChange={setTransferLinks} label="Biên bản điều chuyển" disabled={submittingHandover} />
              : <p className="text-slate-500">Phân bổ ban đầu chỉ dành cho tài sản chưa có đơn vị.</p>}
            {handoverError && <p role="alert" className="text-rose-700 font-semibold">{handoverError}</p>}
            <div>
              <label className="font-bold text-slate-700 block mb-1">Mục đích sử dụng & Lý do bàn giao:</label>
              <input
                type="text"
                value={transferPurpose}
                onChange={(e) => setTransferPurpose(e.target.value)}
                placeholder="Ví dụ: Cày lật đất sâu 35cm đất trồng chuối Lô CN-A"
                className="w-full p-2 border border-slate-200 rounded-xl bg-white text-xs"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export function UnitAssignmentPage({ defaultCollapsed }: { defaultCollapsed?: boolean }) {
 const [selection, setSelection] = useState<AllocationSelection | null>(null);
 usePermissions(s => s.access);
 const actor = useAppStore(s => s.currentUser);
 const { search } = useLocation();
 if (new URLSearchParams(search).has('transferId')) return <Navigate to={{ pathname: '/doi-xe/lich-su', search }} replace />;
 const showRoster = actor?.role === 'SUPER_ADMIN' || canUseScreen('allocation', 'create');
 return <div className="min-w-0"><AllocationWorkspace selection={selection} hideAssignmentIntro={showRoster} />{showRoster && <BackupAllocationPage defaultCollapsed={defaultCollapsed} onSelectAllocation={setSelection} />}</div>;
}
