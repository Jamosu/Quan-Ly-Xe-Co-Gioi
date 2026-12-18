import { PhoneDisclosure } from '../../components/common/PhoneDisclosure';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { fleetProfileTechnicalStatus, useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { ASSET_CODE_LABEL, assetCodeDisplay, vehicleCondition } from '../../utils/fleetReception';
import { rentalDay, rentalDuration, vietnamToday } from '../../utils/fleetRental';
import { RentalActionsModal } from '../../components/fleet/RentalActionsModal';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Activity, ArrowRightLeft, Boxes, Building2, CalendarClock, CheckCircle2, ChevronDown, Database, FileSpreadsheet, PauseCircle, Plus, RadioTower, Search, ShieldAlert, ShieldCheck, SlidersHorizontal, Tractor, Truck, Wrench, X } from 'lucide-react';
import { apiClient, apiService } from '../../api/client';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { Badge, BadgeProps } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { AdvanceExcelExport } from '../../components/common/ExcelExportButton';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { FLEET_GROUP_META, fleetGroups, isCatalogAdmin, MISSING_FLEET_GROUP } from '../../config/fleetCatalogs';
import { CatalogItem } from '../../data/catalogData';
import { VehicleTypeMaster } from '../../types';
import { useAppStore } from '../../store/useAppStore';
import { FLEET_ARCHIVED_LABEL, mergeFleetAssets, withFleetStatusNames, FleetAssetRow, fleetDeadlineWarnings, isRentalRetired, rentalContractStatus, summarizeRentalContracts, RENTAL_CONTRACT_LABELS, RentalContractStatus } from '../../utils/fleetAssets';
import { buildFleetAssetTemplate, styledFleetAssetWorkbook, AssetKind } from '../../utils/fleetAssetExcel';
import { CreateFleetAssetModal } from '../../components/fleet/CreateFleetAssetModal';
import { FleetAssetImportButton } from '../../components/fleet/FleetAssetImportButton';
import { fleetImportUnits } from '../../utils/fleetImportReferences';
import { parseEquipmentTab } from '../../utils/equipmentNavigation';
import { VehiclesPage } from './VehiclesPage';
import { EquipmentPage } from './EquipmentPage';
import { FleetStatusModal } from '../../components/fleet/FleetStatusModal';
import { FleetSummaryCards, FleetTechnicalStatusCards, InspectionSummaryCards, RentalContractSummaryCards } from '../../components/fleet/FleetSummaryCards';
import { matchesFleetMetric, summarizeFleet, FleetFilterId, FleetGroupKind, FleetMetricId, fleetOperatingLabels, isEquipmentAttached } from '../../utils/fleetSummary';
import './fleet-assets.css';

const text = (value: unknown) => value === null || value === undefined || value === '' ? '—' : String(value);
const isArchivedAsset = (row: FleetAssetRow) => row.state === 'paused' || isRentalRetired(row);



export const FleetAssetsPage: React.FC<{ defaultCollapsed?: boolean }> = ({ defaultCollapsed }) => {
  const statusNames = useFleetStatusCatalog(state => state.names);
const FLEET_STATUS_OPTIONS: { value: FleetFilterId; label: string }[] = [
  { value: 'active', label: fleetOperatingLabels.ACTIVE },
  { value: 'idle', label: fleetOperatingLabels.READY },
  { value: 'maintenance', label: fleetProfileTechnicalStatus.BAO_DUONG },
  { value: 'repair', label: fleetProfileTechnicalStatus.SUA_CHUA },
  { value: 'workshop', label: fleetProfileTechnicalStatus.DANG_XU_LY_XUONG },
  { value: 'paused', label: FLEET_ARCHIVED_LABEL },
];
  const location = useLocation();
  const navigate = useNavigate();
  const rented = location.pathname.endsWith('/xe-thue');
  const ownership = rented ? 'THUÊ' : 'KLH';
  const [rentalFilter, setRentalFilter] = useState<Exclude<RentalContractStatus, 'RETIRED'> | 'ALL'>('ALL');
  const phone = usePhoneLayout();
  const [showMobileOverview, setShowMobileOverview] = useState(false);
  const [hiddenOverview, setHiddenOverview] = useState<string[]>(defaultCollapsed ? ['groups', 'operation', 'rental', 'inspection', 'maintenance'] : []);
  const overviewToggle = (key: string, title: string) => <button
    type="button"
    aria-label={`${hiddenOverview.includes(key) ? 'Hiện' : 'Ẩn'} ${title}`}
    aria-expanded={!hiddenOverview.includes(key)}
    aria-controls={`fleet-overview-${key}`}
    onClick={() => setHiddenOverview(previous => previous.includes(key) ? previous.filter(item => item !== key) : [...previous, key])}
    className="fleet-assets-overview-toggle"
  >{hiddenOverview.includes(key) ? 'Hiện' : 'Ẩn'} <ChevronDown aria-hidden="true" size={14} /></button>;
  const [warningDay, setWarningDay] = useState(() => vietnamToday());
  useEffect(() => { const timer = window.setInterval(() => setWarningDay(vietnamToday()), 60_000); return () => window.clearInterval(timer); }, []);
  const [statusAsset, setStatusAsset] = useState<FleetAssetRow | null>(null);
  const [rentalAction, setRentalAction] = useState<{ row: FleetAssetRow; action: 'renew' | 'pause' } | null>(null);
  const [params, setParams] = useSearchParams();
  const complex = useAppStore((state) => state.selectedKLH);
  const region = useAppStore((state) => state.selectedRegion);
  const user = useAppStore((state) => state.currentUser);
  const workshopView = params.get('list') === 'workshop';
  const group = params.get('group') || 'ALL';
  const manufacturer = params.get('manufacturer');
  const model = params.get('model');
  const origin = params.get('origin');
  const linkedUnit = params.get('unit');
  const linkedVehicle = params.get('vehicleId');
  const equipmentTab = parseEquipmentTab(params.get('tab'));
  const hasLinkedFilter = !!(manufacturer || model || origin || linkedUnit || linkedVehicle || equipmentTab !== 'all');
  const [assetRows, setAssetRows] = useState<FleetAssetRow[]>([]);
  const [groups, setGroups] = useState<CatalogItem[]>([]);
  const [categories, setCategories] = useState<CatalogItem[]>([]);
  const [vehicleTypes, setVehicleTypes] = useState<VehicleTypeMaster[]>([]);
  const request = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [groupKindFilter, setGroupKindFilter] = useState<'ALL' | FleetGroupKind>('ALL');
  const [stateFilter, setStateFilter] = useState<FleetFilterId>('ALL');
  const [gpsFilter, setGpsFilter] = useState('ALL');
  const [inspectionFilter, setInspectionFilter] = useState<FleetFilterId>('ALL');
  const [allocationFilter, setAllocationFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState(params.get('category') || 'ALL');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [unitFilter, setUnitFilter] = useState('ALL');
  const [nameSearch, setNameSearch] = useState('');
  const [colCode, setColCode] = useState('');
  const [colTechnical, setColTechnical] = useState('');
  const [colLocation, setColLocation] = useState('');
  const [colYear, setColYear] = useState('');
  const [colManager, setColManager] = useState('');
  const [colPhone, setColPhone] = useState('');
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [active, setActive] = useState<{ type: 'VEHICLE' | 'IMPLEMENT'; id?: number; scope?: 'FLEET' | 'OTHER'; action: 'view' | 'edit' | 'create' } | null>(null);
  const [creating, setCreating] = useState(false);
  const showArchived = !workshopView && stateFilter === 'paused';
  const setListView = (showWorkshop: boolean) => {
    if (showWorkshop === workshopView) return;
    const next = new URLSearchParams(params);
    if (showWorkshop) next.set('list', 'workshop');
    else next.delete('list');
    setParams(next);
  };
  const toggleWorkshopView = () => {
    setStateFilter('ALL');
    setListView(!workshopView);
  };
  const selectStateFilter = (next: FleetFilterId) => {
    setListView(false);
    setStateFilter(next);
    if (next === 'paused') setRentalFilter('ALL');
  };
  const selectRentalFilter = (next: RentalContractStatus | 'ALL') => {
    if (next === 'RETIRED') {
      selectStateFilter('paused');
    } else {
      if (showArchived) setStateFilter('ALL');
      setRentalFilter(next);
    }
  };
  const selectedRentalFilter = showArchived ? 'RETIRED' : rentalFilter;
  const resetOperationalFilters = () => {
    setGroupKindFilter('ALL'); setStateFilter('ALL'); setGpsFilter('ALL'); setInspectionFilter('ALL'); setAllocationFilter('ALL');
  };
  const selectSummary = (key: FleetMetricId) => {
    if (key === 'ALL') resetOperationalFilters();
    else if (key === 'vehicleGroups' || key === 'equipmentGroups') setGroupKindFilter(current => current === key ? 'ALL' : key);
    else if (key === 'gps') setGpsFilter(gpsFilter === 'WITH' ? 'ALL' : 'WITH');
    else if (key === 'unassigned') setAllocationFilter(allocationFilter === 'UNASSIGNED' ? 'ALL' : 'UNASSIGNED');
    else selectStateFilter(stateFilter === key ? 'ALL' : key);
  };
  const summarySelected = stateFilter !== 'ALL' ? stateFilter : gpsFilter === 'WITH' ? 'gps' : allocationFilter === 'UNASSIGNED' ? 'unassigned' : gpsFilter !== 'ALL' || inspectionFilter !== 'ALL' || workshopView || allocationFilter !== 'ALL' ? '' : 'ALL';
  usePermissions();
  const permissionScreen = rented ? 'rental' : 'fleet';
  const canReviewAllSources = location.pathname === '/doi-xe' && canUseScreen('rental');
  const namedAssetRows = useMemo(() => withFleetStatusNames(assetRows, true), [assetRows, statusNames]);
  const rows = useMemo(() => namedAssetRows.filter(row => row.ownership === ownership), [namedAssetRows, ownership]);
  const currentRows = useMemo(() => rows.filter(row => !isArchivedAsset(row)), [rows]);
  const canEditVehicle = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER', 'WORKSHOP_MANAGER'].includes(user?.role || '') && canUseScreen(permissionScreen,'edit');
  const canCreate = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '') && canUseScreen(permissionScreen,'create');
  const canEditImplement = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '') && canUseScreen(permissionScreen,'edit');
  const canDelete = isCatalogAdmin(user) || user?.role === 'FARM_MANAGER' && !!user.permissionGroupId && canUseScreen(permissionScreen, 'delete');

  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true); setError('');
    try {
      const ownershipQuery = canReviewAllSources ? {} : { ownership };
      const [vehicles, equipment, groupCatalog, categoryCatalog, types] = await Promise.all([
        apiService.getVehicles({ complexCode: complex !== 'ALL' ? complex : undefined, regionCode: region !== 'ALL' ? region : undefined, ...ownershipQuery }),
        apiService.getAllImplements({ unit: complex !== 'ALL' ? complex : undefined, regionCode: region !== 'ALL' ? region : undefined, ...ownershipQuery }),
        apiClient.get('/catalogs', { params: { type: 'VEHICLE_GROUP' } }),
        apiClient.get('/catalogs', { params: { type: 'VEHICLE_CATEGORY' } }),
        apiService.getVehicleTypes(),
      ]);
      if (current !== request.current) return;
      const catalogRows = categoryCatalog.data?.data || categoryCatalog.data;
      setGroups(groupCatalog.data?.data || groupCatalog.data);
      setCategories(Array.isArray(catalogRows) ? catalogRows : []);
      setVehicleTypes(types);
      setAssetRows(mergeFleetAssets(vehicles, equipment.items, Array.isArray(catalogRows) ? catalogRows : []));
    } catch (err: any) { if (current === request.current) { setAssetRows([]); setError(err.response?.data?.message || 'Không tải được danh sách Xe/MMTB. Vui lòng thử lại.'); } }
    finally { if (current === request.current) setLoading(false); }
  }, [complex, region, ownership, canReviewAllSources]);
  useEffect(() => { setRentalFilter('ALL'); }, [complex, region, ownership]);
  useEffect(() => { setAssetRows([]); void load(); return () => { request.current++; }; }, [load]);
  useEffect(() => { resetOperationalFilters(); setReviewOnly(false); setTypeFilter(params.get('category') || 'ALL'); setUnitFilter('ALL'); setNameSearch(''); setColCode(''); setColTechnical(''); setColLocation(''); setColYear(''); setColManager(''); setColPhone(''); setActive(null); setCreating(false); }, [complex, region, ownership]);
  useEffect(() => { const refresh = () => { void load(); }; window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [load]);
  useEffect(() => {
    const expiries = assetRows.filter(row => row.operatingState === 'ACTIVE' && row.vehicle?.dailyWorkUntil)
      .map(row => Date.parse(row.vehicle!.dailyWorkUntil!));
    if (!expiries.length) return;
    const timer = window.setTimeout(() => setAssetRows(current => current.map(row =>
      row.operatingState === 'ACTIVE' && row.vehicle?.dailyWorkUntil && Date.parse(row.vehicle.dailyWorkUntil) <= Date.now()
        ? { ...row, operatingState: 'READY' as const, status: fleetOperatingLabels.READY } : row,
    )), Math.max(0, Math.min(...expiries) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [assetRows]);
  useEffect(() => {
    const id = Number(params.get('assetId'));
    if (!id) return;
    const type = params.get('assetType') === 'IMPLEMENT' || params.get('view') === 'equipment' || location.pathname.endsWith('/thiet-bi') ? 'IMPLEMENT' : 'VEHICLE';
    const row = rows.find((item) => item.assetId === id && item.assetType === type);
    const action = params.get('rentalAction');
    if (rented && row && (row.assetType === 'VEHICLE' ? canEditVehicle : canEditImplement) && (action === 'renew' || action === 'pause')) { setActive(null); setRentalAction({ row, action }); return; }
    setActive({ type, id, scope: row?.vehicle?.isAssignable === false ? 'OTHER' : 'FLEET', action: 'view' });
  }, [params.get('assetId'), params.get('assetType'), params.get('view'), params.get('rentalAction'), rows]);

  const groupMeta = useMemo(() => fleetGroups(groups), [groups]);
  const label = (code: string) => code === MISSING_FLEET_GROUP.value
    ? MISSING_FLEET_GROUP.label
    : groups.find(item => item.code === code)?.name || code || MISSING_FLEET_GROUP.label;
  const missingGroupRows = useMemo(() => (canReviewAllSources ? namedAssetRows : rows).filter(row => !isArchivedAsset(row) && !groups.some(item => item.code === row.group)), [namedAssetRows, rows, groups, canReviewAllSources]);
  const inGroup = useMemo(() => group === MISSING_FLEET_GROUP.value ? missingGroupRows
    : rows.filter(row => group === 'ALL' || row.group === group), [rows, group, missingGroupRows]);
  const currentInGroup = useMemo(() => inGroup.filter(row => !isArchivedAsset(row)), [inGroup]);
  const archivedInGroup = useMemo(() => inGroup.filter(isArchivedAsset), [inGroup]);
  const workshopRows = useMemo(() => currentInGroup.filter(row => row.state === 'workshop'), [currentInGroup]);
  const visibleInGroup = workshopView ? workshopRows : showArchived ? archivedInGroup : currentInGroup;
  const typeOptions = useMemo(() => Array.from(new Map([
    ...vehicleTypes.filter((item) => group === 'ALL' || item.assetGroup === group).map((item) => ({ value: item.code, label: item.name })),
    ...categories.filter((item) => !vehicleTypes.some(type => type.code === item.code) && (group === 'ALL' || item.metadataJson?.assetGroup === group)).map((item) => ({ value: item.code, label: item.name })),
    ...inGroup.map(item => ({ value: item.typeCode, label: item.typeName })),
  ].filter(item => item.value).map((item) => [item.value, item])).values()), [vehicleTypes, categories, inGroup, group]);
  const selectGroup = (next: string) => { const update = new URLSearchParams(params); update.set('group', next); update.delete('category'); setParams(update); setTypeFilter('ALL'); resetOperationalFilters(); };
  const summary = useMemo(() => summarizeFleet(currentInGroup), [currentInGroup, warningDay]);
  const rentalSummary = useMemo(() => ({
    ...summarizeRentalContracts(currentInGroup),
    RETIRED: archivedInGroup.length,
  }), [currentInGroup, archivedInGroup.length, warningDay]);
  const normalizeSearch = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLocaleLowerCase('vi');
  const filtered = useMemo(() => {
    const term = normalizeSearch(nameSearch.trim());
    const codeTerm = normalizeSearch(colCode.trim());
    const techTerm = normalizeSearch(colTechnical.trim());
    const locTerm = normalizeSearch(colLocation.trim());
    const yearTerm = colYear.trim();
    const mgrTerm = normalizeSearch(colManager.trim());
    const phoneTerm = colPhone.trim().replace(/\D/g, '');

    return visibleInGroup.filter((row) =>
      (!reviewOnly || !!row.reviewNote) &&
      (!rented || rentalFilter === 'ALL' || rentalContractStatus(row) === rentalFilter) &&
      (typeFilter === 'ALL' || row.typeCode === typeFilter || row.vehicle?.categoryCode === typeFilter) &&
      (unitFilter === 'ALL' || row.assignedUnit === unitFilter) &&
      matchesFleetMetric(row, groupKindFilter) &&
      (showArchived || workshopView || matchesFleetMetric(row, stateFilter)) &&
      (gpsFilter === 'ALL' || row.hasGps === (gpsFilter === 'WITH')) &&
      matchesFleetMetric(row, inspectionFilter) &&
      (allocationFilter === 'ALL' || row.unassigned === (allocationFilter === 'UNASSIGNED')) &&
      (!codeTerm || [row.code, row.name, row.plate, row.oldCode, row.bravoCode, row.assetCode].filter(Boolean).some(v => normalizeSearch(String(v)).includes(codeTerm))) &&
      (!techTerm || [row.frame, row.engine, row.hours, row.km, row.inspection].filter(Boolean).some(v => normalizeSearch(String(v)).includes(techTerm))) &&
      (!locTerm || normalizeSearch(String(row.location || '')).includes(locTerm)) &&
      (!yearTerm || String(row.year || '').includes(yearTerm)) &&
      (!mgrTerm || normalizeSearch(String(row.manager || '')).includes(mgrTerm)) &&
      (!phoneTerm || String(row.phone || '').replace(/\D/g, '').includes(phoneTerm)) &&
      (!manufacturer || row.manufacturer?.normalize('NFC') === manufacturer.normalize('NFC')) &&
      (!model || row.modelName?.normalize('NFC') === model.normalize('NFC')) &&
      (!origin || row.origin?.normalize('NFC') === origin.normalize('NFC')) &&
      (!linkedUnit || row.assignedUnit === linkedUnit || row.vehicle?.assignedUnitCode === linkedUnit || row.implement?.assignedUnitCode === linkedUnit || String(row.vehicle?.managementUnitId || row.implement?.managementUnitId || '') === linkedUnit) &&
      (!linkedVehicle || row.implement?.currentVehicleId === Number(linkedVehicle) || row.implement?.currentVehicle?.id === Number(linkedVehicle)) &&
      (equipmentTab === 'all' || (!!row.implement && (equipmentTab === 'attached' ? isEquipmentAttached(row.implement) : equipmentTab === 'in_depot' ? row.state === 'ready' && !isEquipmentAttached(row.implement) : row.state === equipmentTab))) &&
      (!term || [row.code, row.name, row.plate, row.typeName, row.assignedUnit, row.location, row.manager, row.phone, row.oldCode, row.bravoCode].filter(Boolean).some(v => normalizeSearch(String(v)).includes(term)))
    );
  }, [visibleInGroup, reviewOnly, warningDay, typeFilter, unitFilter, groupKindFilter, showArchived, stateFilter, gpsFilter, inspectionFilter, workshopView, allocationFilter, manufacturer, model, origin, linkedUnit, linkedVehicle, equipmentTab, rented, rentalFilter, nameSearch, colCode, colTechnical, colLocation, colYear, colManager, colPhone]);
  const closeProfile = () => { setActive(null); const next = new URLSearchParams(params);['assetId', 'assetType', 'view'].forEach((key) => next.delete(key)); setParams(next, { replace: true }); };
  const openProfile = (row: FleetAssetRow, action: 'view' | 'edit') => {
    if (!rented && row.ownership === 'THUÊ') {
      navigate(`/doi-xe/xe-thue?assetType=${row.assetType}&assetId=${row.assetId}`);
      return;
    }
    setActive({ type: row.assetType, id: row.assetId, scope: row.vehicle?.isAssignable === false ? 'OTHER' : 'FLEET', action });
  };
  const archive = async (row: FleetAssetRow) => {
    if (!canDelete) return;
    const entered = window.prompt(`Nhập lý do loại biên ${row.code}. Hồ sơ và lịch sử sẽ được giữ lại.`);
    if (entered === null) return;
    const reason = entered.trim();
    if (reason.length < 3) { setError('Lý do loại biên phải có ít nhất 3 ký tự.'); return; }
    try { await apiClient.delete(`/${row.assetType === 'VEHICLE' ? 'vehicles' : 'implements'}/${row.assetId}`, { data: { reason } }); await load(); }
    catch (err: any) { setError(err.response?.data?.message || 'Không thể loại biên hồ sơ.'); }
  };
  const loadTemplate = async (kind: AssetKind | 'ALL') => {
      const referenceTypes=['VEHICLE_ORIGIN','SUPPLIER','COMPANY_OWNER','PURCHASE_CONDITION','FUEL_TYPE','METER_STATUS','COMPLEX', ...(ownership === 'THUÊ' ? ['RENTAL_CONTRACTOR'] : [])];
      const [units,manufacturers,models,...catalogs]=await Promise.all([fleetImportUnits(complex),apiClient.get('/vehicles/manufacturers/list'),apiClient.get('/vehicles/models/list'),...referenceTypes.map(type=>apiClient.get('/catalogs',{params:{type}}))]);
      const items=(response:any)=>response.data?.data||response.data;
      const references={MANUFACTURER:items(manufacturers).filter(item=>item.active!==false),MODEL:items(models).filter(item=>item.active!==false),...Object.fromEntries(referenceTypes.map((type,index)=>[type,items(catalogs[index]).filter(item=>item.status==='HOAT_DONG')]))};
      return buildFleetAssetTemplate(kind,vehicleTypes,categories,ownership,groups,units,references,rows);
  };
  const downloadTemplate = async (kind: AssetKind | 'ALL') => {
    try {
      const { book, filename } = await loadTemplate(kind);
      const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    catch { setError('Không tải được file mẫu. Vui lòng thử lại.'); }
  };

  const activeFilterCount = [
    workshopView,
    reviewOnly,
    typeFilter !== 'ALL',
    unitFilter !== 'ALL',
    groupKindFilter !== 'ALL',
    !workshopView && stateFilter !== 'ALL',
    gpsFilter !== 'ALL',
    inspectionFilter !== 'ALL',
    allocationFilter !== 'ALL',
    group !== 'ALL',
    rented && rentalFilter !== 'ALL',
    !!colCode,
    !!colTechnical,
    !!colLocation,
    !!colYear,
    !!colManager,
    !!colPhone,
  ].filter(Boolean).length;

  const resetFilters = () => {
    setReviewOnly(false);
    setTypeFilter('ALL');
    setUnitFilter('ALL');
    resetOperationalFilters();
    if (rented) setRentalFilter('ALL');
    setNameSearch('');
    setColCode('');
    setColTechnical('');
    setColLocation('');
    setColYear('');
    setColManager('');
    setColPhone('');
    if (group !== 'ALL' || workshopView || params.has('category')) {
      const next = new URLSearchParams(params);
      next.delete('group');
      next.delete('category');
      next.delete('list');
      setParams(next);
    }
  };

  const statusColumn: Column<FleetAssetRow> = {
    key: 'status',
    title: 'TRẠNG THÁI',
    width: '120px',
    render: (row) => {
      if (isArchivedAsset(row)) return <Badge variant="gray">{FLEET_ARCHIVED_LABEL}</Badge>;
      const isIdle = row.operatingState === 'READY';
      const isActive = row.operatingState === 'ACTIVE';
      const variant: BadgeProps['variant'] = row.state === 'repair'
        ? 'red'
        : row.state === 'workshop' ? 'purple' : row.state === 'maintenance'
          ? 'amber'
          : isIdle
            ? 'blue'
            : isActive || row.state === 'ready'
              ? 'green'
              : 'gray';
      return <Badge variant={variant}>{row.status}</Badge>;
    },
  };
  const deadlineColumn: Column<FleetAssetRow> = {
    key: 'deadlineWarnings', title: 'CẢNH BÁO HẠN',
    render: row => {
      const warnings = isArchivedAsset(row) ? [] : fleetDeadlineWarnings(row, new Date(`${warningDay}T00:00:00+07:00`), false);
      return warnings.length ? <div className="flex flex-wrap gap-1">{warnings.map(item => <Badge key={item.label} variant={item.variant}>{item.label}</Badge>)}</div> : '—';
    },
  };
  const ending: Column<FleetAssetRow>[] = [statusColumn,
    { key: 'user', title: 'USER', width: '50px', render: (row) => <AuditUserPopover createdDate={row.createdAt || 'Chưa có dữ liệu'} updatedDate={row.updatedAt || 'Chưa có dữ liệu'} createdUser={'Chưa có dữ liệu'} updatedUser={'Chưa có dữ liệu'} /> },
    {
      key: 'actions', title: 'TÁC VỤ', width: '100px', className: 'fleet-asset-actions', render: (row) => (
        <div className="flex items-center gap-1">
          <TableRowActions
            onView={() => openProfile(row, 'view')}
            onEdit={rented || row.ownership !== 'THUÊ' ? () => openProfile(row, 'edit') : undefined}
            disabledEdit={(row.assetType === 'VEHICLE' ? !canEditVehicle : !canEditImplement)}
            onDelete={canDelete && row.ownership === ownership ? () => void archive(row) : undefined}
            requireAdminToDelete={false}
            archive
            disabledDelete={!!row.liquidated}
            deleteTitle={row.liquidated ? 'Đã loại biên' : 'Loại biên'}
          />
          {!row.liquidated && row.ownership === ownership && canUseScreen(permissionScreen, 'status') &&
            <button
              type="button"
              className="fleet-status-action rounded p-1 transition-colors"
              onClick={() => setStatusAsset(row)}
              aria-label="Đổi trạng thái"
              title="Đổi trạng thái"
            >
              <ArrowRightLeft aria-hidden="true" className="h-4 w-4" />
            </button>}
          {rented && !isRentalRetired(row) && (row.assetType === 'VEHICLE' ? canEditVehicle : canEditImplement) && (
            <>
              <button
                type="button"
                className="rounded p-1 text-emerald-700 hover:bg-emerald-50 transition-colors"
                onClick={() => setRentalAction({ row, action: 'renew' })}
                aria-label={row.rentalState === 'PAUSED' ? 'Tiếp tục thuê' : 'Gia hạn'}
                title={row.rentalState === 'PAUSED' ? 'Tiếp tục thuê' : 'Gia hạn'}
              >
                <CalendarClock className="h-4 w-4" />
              </button>
              {row.rentalState !== 'PAUSED' && (
                <button
                  type="button"
                  className="rounded p-1 text-amber-700 hover:bg-amber-50 transition-colors"
                  onClick={() => setRentalAction({ row, action: 'pause' })}
                  aria-label="Tạm dừng thuê"
                  title="Tạm dừng thuê"
                >
                  <PauseCircle className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      )
    },
  ];
  const identity: Column<FleetAssetRow>[] = [
    { key: 'code', title: 'MÃ XE/MMTB', minWidth: '140px', sortable: true, render: (row) => <button className="whitespace-nowrap font-mono font-bold text-primary hover:underline" onClick={() => openProfile(row, 'view')}>{row.code}</button> },
    { key: 'name', title: 'TÊN XE/MMTB', minWidth: '220px', sortable: true },
    { key: 'plate', title: 'BIỂN SỐ', render: (row) => text(row.plate) },
    { key: 'group', title: 'NHÓM DANH MỤC', render: (row) => label(row.group) },
    { key: 'typeName', title: 'LOẠI XE/MMTB', render: row => <div>{row.typeName}{row.reviewNote && <span title={row.reviewNote} className="mt-1 block text-xs text-amber-800">Chờ đối chiếu phân loại</span>}</div> },
    { key: 'complex', title: 'KHU LIÊN HỢP' },
    { key: 'assignedUnit', title: 'ĐƠN VỊ SỬ DỤNG', render: (row) => text(row.assignedUnit) },
    { key: 'location', title: 'NƠI TẬP KẾT', render: (row) => text(row.location) },
    { key: 'manager', title: 'NGƯỜI PHỤ TRÁCH', render: (row) => <span>{text(row.manager)}<span className="block text-xs text-slate-500">{row.phone}</span></span> },
  ];
  const details: Column<FleetAssetRow>[] = [
    { key: 'oldCode', title: 'MÃ CŨ', render: (row) => text(row.oldCode) },
    { key: 'bravoCode', title: ASSET_CODE_LABEL, render: (row) => text(assetCodeDisplay(row)) },
    { key: 'receivedYear', title: 'NĂM NHẬP', render: row => text(row.vehicle?.catalogAttributes?.receivedYear || row.implement?.catalogAttributes?.receivedYear) },
    { key: 'vehicleCondition', title: 'TÌNH TRẠNG XE', render: row => vehicleCondition(row.vehicle?.purchaseCondition || row.implement?.standardPurpose?.match(/Tình trạng (?:mua(?: sắm)?|khi tiếp nhận):\s*([^·]*)/u)?.[1]?.trim(), row.vehicle?.catalogAttributes || row.implement?.catalogAttributes) },
    { key: 'manufacturer', title: 'NHÃN HIỆU', render: (row) => text(row.manufacturer) },
    { key: 'modelName', title: 'MODEL', render: (row) => text(row.modelName) },
    { key: 'year', title: 'NĂM SẢN XUẤT', render: (row) => text(row.year) },
    { key: 'frame', title: 'SỐ KHUNG', render: (row) => text(row.frame) },
    { key: 'engine', title: 'SỐ MÁY', render: (row) => text(row.engine) },
    { key: 'hours', title: 'GIỜ MÁY', render: (row) => text(row.hours) },
    { key: 'km', title: 'ODO KM', render: (row) => text(row.km) },
    { key: 'inspection', title: 'HẠN KIỂM ĐỊNH', render: (row) => text(row.inspection) },
  ];
  const rentalColumns: Column<FleetAssetRow>[] = rented ? [
    { key: 'rentalContractor', title: 'ĐƠN VỊ CHO THUÊ XE', sortable: true, render: row => text(row.rentalContractor) },
    { key: 'rentalContractNumber', title: 'SỐ HỢP ĐỒNG THUÊ', sortable: true, render: row => text(row.rentalContractNumber) },
    { key: 'rentalPeriod', title: 'THỜI HẠN THUÊ', render: row => <div>{text(rentalDay(row.rentalStartDate))} → {text(rentalDay(row.rentalEndDate))}<span className="block text-xs text-slate-500">{rentalDuration(row)}</span></div> },
    { key: 'rentalStatus', title: 'TRẠNG THÁI THUÊ', render: row => RENTAL_CONTRACT_LABELS[isArchivedAsset(row) ? 'RETIRED' : rentalContractStatus(row)] },
  ] : [];
  const exportExcel = async (exported: FleetAssetRow[], advance: AdvanceExcelExport) => {
    if (loading || error) return;
    try {
      const exportRows = showArchived
        ? exported.map(row => ({ ...row, operatingState: undefined, status: FLEET_ARCHIVED_LABEL }))
        : exported;
      const workbook = await styledFleetAssetWorkbook(exportRows, label, canReviewAllSources && exported.some(row => row.ownership === 'THUÊ') ? undefined : ownership, true);
      const scope = rented ? 'Thue' : exported.some(row => row.ownership === 'THUÊ') ? 'Tong_hop' : 'KLH';
      const buffer = await workbook.xlsx.writeBuffer();
      await advance('download');
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a'); link.href = url;
      link.download = `Danh_sach_Xe_MMTB_${scope}_${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date())}.xlsx`;
      link.click(); URL.revokeObjectURL(url);
    } catch { setError('Không xuất được Excel từ danh sách đang lọc.'); }
  };

  return <div className="space-y-3 sm:space-y-4">
    <h1 className="sr-only">{rented ? 'Quản lý Xe & MMTB thuê' : 'Quản lý Xe & MMTB'}</h1>
    {!defaultCollapsed && phone && <Button type="button" variant="outline" className="w-full" aria-expanded={showMobileOverview}
      onClick={() => setShowMobileOverview(value => !value)}>Tổng quan Xe/MMTB</Button>}
    <section aria-label="Tổng quan Xe/MMTB" aria-busy={loading} className="fleet-assets-overview" hidden={!defaultCollapsed && phone && !showMobileOverview}>
      <section className="fleet-assets-panel">
        <header className="fleet-assets-panel-heading">
          <h2><Boxes aria-hidden="true" />Nhóm danh mục Xe & MMTB</h2>
          {group !== 'ALL' && (
            <button
              type="button"
              onClick={() => { const next = new URLSearchParams(params); next.delete('group'); setParams(next); }}
              className="fleet-assets-clear"
            >
              <X className="h-3 w-3" /> Xem tất cả nhóm
            </button>
          )}
          {overviewToggle('groups', 'Nhóm danh mục Xe & MMTB')}
        </header>
        <div id="fleet-overview-groups" hidden={hiddenOverview.includes('groups')}>
          <div aria-label="Nhóm Xe/MMTB" className="mobile-summary-grid fleet-group-grid">
            {groupMeta.map(({ code, name, icon: Icon, color, cardBorder, valueColor }) => {
              const isSelected = group === code;
              const count = currentRows.filter(row => row.group === code).length;
              const countLabel = loading || error ? '—' : count.toLocaleString('vi-VN');
              const groupName = groups.find((item) => item.code === code)?.name || name;

              return (
                <button
                  key={code}
                  type="button"
                  aria-label={`${groupName} ${countLabel} tài sản`}
                  aria-pressed={isSelected}
                  onClick={() => selectGroup(isSelected ? 'ALL' : code)}
                  className={`fleet-summary-card fleet-assets-group-card rounded-xl border border-b-[3px] bg-white px-2.5 py-1.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${cardBorder} ${isSelected ? 'bg-emerald-50/40 ring-2 ring-emerald-600 shadow-sm' : ''}`}
                >
                  <div className="fleet-summary-main">
                    <div className="fleet-summary-head">
                      <span className={`fleet-assets-group-icon ${color}`}><Icon aria-hidden="true" size={14} /></span>
                      <span className="fleet-summary-label font-semibold text-slate-700">{groupName}</span>
                    </div>
                    <p className={`fleet-summary-value font-extrabold tabular-nums tracking-tight ${valueColor}`}>{countLabel}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section aria-label="Tình trạng vận hành" className="fleet-assets-panel">
        <header className="fleet-assets-panel-heading">
          <h2>
            <Activity aria-hidden="true" />
            Tình trạng vận hành {group !== 'ALL' ? `(${label(group)})` : ''}
          </h2>
          {stateFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setStateFilter('ALL')}
              className="fleet-assets-clear"
            >
              <X className="h-3 w-3" />
              Bỏ lọc trạng thái
            </button>
          )}
          {overviewToggle('operation', 'Tình trạng vận hành')}
        </header>
        <div id="fleet-overview-operation" hidden={hiddenOverview.includes('operation')}>
          <FleetSummaryCards summary={summary} loading={loading} error={error} selected={summarySelected} onSelect={selectSummary} groupKindFilter={groupKindFilter} archivedCount={archivedInGroup.length} omitInspection omitWorkshopCards />
        </div>
      </section>
      {rented && (
        <section aria-label="Tình trạng hợp đồng thuê" className="fleet-assets-panel">
          <header className="fleet-assets-panel-heading">
            <h2><CalendarClock aria-hidden="true" />Tình trạng hợp đồng thuê</h2>
            {overviewToggle('rental', 'Tình trạng hợp đồng thuê')}
          </header>
          <div id="fleet-overview-rental" hidden={hiddenOverview.includes('rental')}>
            <RentalContractSummaryCards summary={rentalSummary} loading={loading} error={error} selected={selectedRentalFilter} onSelect={key => selectRentalFilter(selectedRentalFilter === key ? 'ALL' : key)} />
          </div>
        </section>
      )}
      <div className="fleet-assets-deadlines">
        <section aria-label="Hạn đăng kiểm / Kiểm định" className="fleet-assets-panel">
          <header className="fleet-assets-panel-heading">
            <h2><ShieldCheck aria-hidden="true" />Hạn đăng kiểm / Kiểm định</h2>
            {overviewToggle('inspection', 'Hạn đăng kiểm / Kiểm định')}
          </header>
          <div id="fleet-overview-inspection" hidden={hiddenOverview.includes('inspection')}>
            <InspectionSummaryCards summary={summary} inspectionTotal={summary.inspection} loading={loading} error={error} selected={inspectionFilter === 'inspectionUnknown' ? 'unknown' : inspectionFilter} onSelect={key => { const next = (key === 'unknown' ? 'inspectionUnknown' : key) as FleetFilterId; setInspectionFilter(inspectionFilter === next ? 'ALL' : next); }} />
          </div>
        </section>
        <section aria-label="Sửa chữa / bảo dưỡng" className="fleet-assets-panel">
          <header className="fleet-assets-panel-heading">
            <h2><Wrench aria-hidden="true" />Sửa chữa / bảo dưỡng</h2>
            {overviewToggle('maintenance', 'Sửa chữa / bảo dưỡng')}
          </header>
          <div id="fleet-overview-maintenance" hidden={hiddenOverview.includes('maintenance')}>
            <FleetTechnicalStatusCards counts={{ maintenance: summary.maintenance, repair: summary.repair, workshop: workshopRows.length }}
              loading={loading} error={error} selected={workshopView ? 'workshop' : stateFilter}
              onSelect={key => {
                if (key === 'workshop') toggleWorkshopView();
                else selectStateFilter(stateFilter === key ? 'ALL' : key);
              }} />
          </div>
        </section>
      </div>
    </section>
    {region !== 'ALL' && <p className="text-xs text-slate-500" role="status">Lọc khu vực theo xe và MMTB đang gắn.</p>}
    {!loading && missingGroupRows.length > 0 && (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <span>{missingGroupRows.length.toLocaleString('vi-VN')} hồ sơ chưa có nhóm danh mục</span>
        <button type="button" className="font-semibold underline underline-offset-2" onClick={() => {
          selectGroup(MISSING_FLEET_GROUP.value);
          setShowAdvancedFilter(true);
        }}>Xem hồ sơ chưa có nhóm</button>
      </div>
    )}
    {hasLinkedFilter && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800"><span>Bộ lọc từ liên kết: {[manufacturer && `Hãng ${manufacturer}`, model && `Model ${model}`, origin && `Xuất xứ ${origin}`, linkedUnit && `Đơn vị ${linkedUnit}`, linkedVehicle && `Nông cụ gắn xe #${linkedVehicle}`, equipmentTab !== 'all' && `Trạng thái nông cụ: ${{ attached: 'Đang gắn xe', in_depot: 'Tại bãi', maintenance: 'Bảo dưỡng', repair: 'Hư hỏng' }[equipmentTab]}`].filter(Boolean).join(' · ')}</span><Button variant="outline" size="sm" onClick={() => { const next = new URLSearchParams(params);['manufacturer', 'model', 'origin', 'unit', 'vehicleId', 'tab'].forEach((key) => next.delete(key)); setParams(next); }}>Xóa bộ lọc liên kết</Button></div>}

    {/* === BỘ LỌC TÌM KIẾM & NÂNG CAO === */}
    <section aria-label="Bộ lọc Xe/MMTB" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Row 1: search + advanced filter toggle */}
      <div className="mobile-search-row flex flex-wrap items-end justify-end gap-2 p-3">
        <div className="relative min-w-0 flex-[1_1_9rem] sm:basis-52">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            id="fleet-assets-search"
            aria-label="Tìm Xe/MMTB"
            type="search"
            value={nameSearch}
            onChange={(e) => setNameSearch(e.target.value)}
            placeholder="Tìm tên, mã xe/MMTB, biển số, đơn vị..."
            className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-9 text-base font-medium text-slate-900 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15 sm:text-sm"
          />
          {nameSearch && (
            <button
              type="button"
              onClick={() => setNameSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label="Xóa tìm kiếm"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="mobile-search-actions flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            id="fleet-assets-advanced-filter-toggle"
            onClick={() => setShowAdvancedFilter(!showAdvancedFilter)}
            className={`advanced-filter-toggle inline-flex h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${showAdvancedFilter || activeFilterCount > 0
                ? 'border-primary bg-primary-50 text-primary ring-1 ring-primary/20'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            aria-expanded={showAdvancedFilter}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Bộ lọc nâng cao
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
          {(activeFilterCount > 0 || nameSearch) && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-11 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              title="Đặt lại tất cả bộ lọc"
            >
              <X className="h-3.5 w-3.5" />
              Đặt lại
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Advanced filter panel (expandable) */}
      {showAdvancedFilter && (
        <div className="advanced-filter-grid gap-3 border-t border-slate-100 px-3 pb-3 pt-3">
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Mã / Biển số / Tên xe</label>
              <input
                type="text"
                value={colCode}
                onChange={(e) => setColCode(e.target.value)}
                placeholder="Nhập mã xe, biển số, tên..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Nhóm Xe/MMTB</label>
              <SearchableSelect
                ariaLabel="Nhóm Xe/MMTB"
                placeholder="Tất cả nhóm"
                value={group}
                onChange={selectGroup}
                options={[...groupMeta.map(item => ({ value: item.code, label: item.name })), { ...MISSING_FLEET_GROUP, subLabel: `${missingGroupRows.length.toLocaleString('vi-VN')} hồ sơ` }]}
                emptyOptionLabel="Tất cả nhóm"
                heightClass="h-9"
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Loại Xe/MMTB</label>
              <SearchableSelect
                ariaLabel="Loại Xe/MMTB"
                placeholder="Tất cả loại Xe/MMTB"
                value={typeFilter}
                onChange={setTypeFilter}
                options={typeOptions}
                emptyValue="ALL"
                emptyOptionLabel="Tất cả loại Xe/MMTB"
                heightClass="h-9"
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Trạng thái Xe/MMTB</label>
              <SearchableSelect
                ariaLabel="Trạng thái Xe/MMTB"
                placeholder="Tất cả trạng thái"
                value={FLEET_STATUS_OPTIONS.some(option => option.value === stateFilter) ? stateFilter : 'ALL'}
                onChange={(val) => selectStateFilter((val || 'ALL') as FleetFilterId)}
                options={FLEET_STATUS_OPTIONS}
                emptyValue="ALL"
                emptyOptionLabel="Tất cả trạng thái"
                heightClass="h-9"
                icon={<ShieldCheck className="h-4 w-4" />}
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Năm sản xuất</label>
              <input
                type="text"
                value={colYear}
                onChange={(e) => setColYear(e.target.value)}
                placeholder="Nhập năm SX (ví dụ: 2018)..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <label className="flex flex-col gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">GPS
              <SearchableSelect ariaLabel="GPS" value={gpsFilter} onChange={setGpsFilter} options={[{ value: 'WITH', label: 'Đã gắn GPS' }, { value: 'WITHOUT', label: 'Chưa gắn GPS' }]} emptyValue="ALL" emptyOptionLabel="Tất cả GPS" heightClass="h-9" />
            </label>
            <label className="flex flex-col gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Kiểm định
              <SearchableSelect ariaLabel="Kiểm định" value={inspectionFilter} onChange={value => setInspectionFilter(value as FleetFilterId)} options={[{ value: 'inspection', label: 'Có hạn kiểm định' }, { value: 'overdue', label: 'Quá hạn kiểm định' }, { value: 'expiring', label: 'Sắp hết hạn kiểm định' }, { value: 'valid', label: 'Còn hạn kiểm định' }, { value: 'inspectionUnknown', label: 'Chưa có hạn kiểm định' }]} emptyValue="ALL" emptyOptionLabel="Tất cả kiểm định" heightClass="h-9" />
            </label>
            <label className="flex flex-col gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Phân bổ
              <SearchableSelect ariaLabel="Phân bổ" value={allocationFilter} onChange={setAllocationFilter} options={[{ value: 'ASSIGNED', label: 'Đã phân bổ đơn vị' }, { value: 'UNASSIGNED', label: 'Chưa phân bổ đơn vị' }]} emptyValue="ALL" emptyOptionLabel="Tất cả phân bổ" heightClass="h-9" />
            </label>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Đơn vị sử dụng</label>
              <SearchableSelect
                ariaLabel="Đơn vị sử dụng"
                placeholder="Tất cả đơn vị sử dụng"
                value={unitFilter}
                onChange={setUnitFilter}
                options={Array.from(new Set(inGroup.map((row) => row.assignedUnit).filter(Boolean))).map((unit) => ({ value: unit, label: unit }))}
                emptyValue="ALL"
                emptyOptionLabel="Tất cả đơn vị"
                heightClass="h-9"
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Nơi tập kết</label>
              <input
                type="text"
                value={colLocation}
                onChange={(e) => setColLocation(e.target.value)}
                placeholder="Nhập nơi tập kết (Lô, bãi...)..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Nhân sự phụ trách</label>
              <input
                type="text"
                value={colManager}
                onChange={(e) => setColManager(e.target.value)}
                placeholder="Nhập tên người phụ trách..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">SĐT phụ trách</label>
              <input
                type="text"
                value={colPhone}
                onChange={(e) => setColPhone(e.target.value)}
                placeholder="Nhập số điện thoại..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
            <div className="flex flex-col">
              <label className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                {rented ? 'Kỳ hạn hợp đồng thuê' : 'Số khung / Máy / Giờ / ODO'}
              </label>
              {rented ? (
                <SearchableSelect
                  ariaLabel="Kỳ hạn hợp đồng thuê"
                  emptyValue="ALL"
                  value={selectedRentalFilter}
                  onChange={value => selectRentalFilter(value as RentalContractStatus | 'ALL')}
                  options={Object.entries(RENTAL_CONTRACT_LABELS).map(([value, label]) => ({ value, label }))}
                  emptyOptionLabel="Tất cả kỳ hạn thuê"
                  heightClass="h-9"
                />
              ) : (
                <input
                  type="text"
                  value={colTechnical}
                  onChange={(e) => setColTechnical(e.target.value)}
                  placeholder="Số khung, máy, giờ, ODO..."
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              )}
            </div>
        </div>
      )}

      {/* Row 3: action buttons */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-3 py-2">
        {visibleInGroup.some(row => row.reviewNote) && <Button size="sm" variant={reviewOnly ? 'primary' : 'outline'} onClick={() => setReviewOnly(!reviewOnly)}>Chờ đối chiếu ({visibleInGroup.filter(row => row.reviewNote).length})</Button>}
        {canCreate && <Button icon={<Plus className="h-4 w-4" />} disabled={loading || !!error} onClick={() => setCreating(true)}>Thêm Xe/MMTB</Button>}
        <PhoneDisclosure label="Tệp Xe/MMTB"><div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" icon={<FileSpreadsheet className="h-4 w-4" />} disabled={loading || !!error} onClick={() => void downloadTemplate('ALL')}>File mẫu Xe/MMTB</Button>
        {canCreate && canUseScreen(permissionScreen,'import') && <FleetAssetImportButton key={`assets-${complex}-${ownership}`} kind="ALL" complex={complex} types={vehicleTypes} categories={categories} ownership={ownership} disabled={loading || !!error} onSaved={load} loadTemplate={() => loadTemplate('ALL')} />}
        </div></PhoneDisclosure>

        <span className="order-first mr-auto text-xs text-slate-500">
          {loading ? 'Đang tải...' : `${filtered.length.toLocaleString('vi-VN')} / ${visibleInGroup.length.toLocaleString('vi-VN')} hồ sơ`}
        </span>
      </div>
    </section>

    {rented && !showArchived && currentRows.some(row => rentalContractStatus(row) === 'EXPIRED') && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Có {currentRows.filter(row => rentalContractStatus(row) === 'EXPIRED').length} tài sản hết hạn thuê. Chọn Gia hạn hoặc Tạm dừng thuê ở cột Tác vụ để xử lý.</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <DataTable key={`${workshopView}-${group}-${typeFilter}-${unitFilter}-${groupKindFilter}-${stateFilter}-${gpsFilter}-${inspectionFilter}-${allocationFilter}-${rentalFilter}-${nameSearch}`} title={workshopView ? 'Xe đi sửa chữa / bảo dưỡng' : showArchived ? 'Hồ sơ Xe & MMTB đã loại biên' : group === MISSING_FLEET_GROUP.value ? "Xe & MMTB chưa có nhóm danh mục" : rented ? "Danh sách Xe & MMTB thuê ngoài" : "Danh sách Xe & MMTB KLH"} subtitle={group === 'ALL' ? 'Trong phạm vi được cấp quyền' : label(group)} columns={[...identity, ...details, ...rentalColumns, deadlineColumn, ...ending]} primaryColumns={['code', 'name', 'plate', 'assignedUnit', 'deadlineWarnings', ...(rented ? ['rentalContractor', 'rentalContractNumber', 'rentalPeriod'] : [])]} data={filtered} isLoading={loading} useGlobalFilters={false} showSearch={false} minWidth={2600} compact onExport={group === MISSING_FLEET_GROUP.value && canReviewAllSources && !canUseScreen('rental', 'export') ? undefined : exportExcel} exportHasDownloadStep exportLabel="Xuất Excel" />
    {canCreate && creating && <CreateFleetAssetModal existingAssets={namedAssetRows} groups={groups} vehicleTypes={vehicleTypes} categories={categories} defaultGroup={group === MISSING_FLEET_GROUP.value ? 'ALL' : group} ownership={ownership} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); void load(); }} />}
    {active?.type === 'VEHICLE' && <VehiclesPage key={`${active.id}-${active.action}`} profileOnly groups={groups} defaultOwnership={ownership} profileId={active.id} profileAction={active.action} assetScope={active.scope} onProfileClose={closeProfile} onProfileSaved={() => { closeProfile(); void load(); }} />}
    {active?.type === 'IMPLEMENT' && <EquipmentPage key={`${active.id}-${active.action}`} profileOnly groups={groups} defaultOwnership={ownership} profileId={active.id} profileAction={active.action} onProfileClose={closeProfile} onProfileSaved={() => { closeProfile(); void load(); }} />}
    {statusAsset && <FleetStatusModal
      asset={statusAsset}
      onClose={() => setStatusAsset(null)}
      onSaved={() => { setStatusAsset(null); void load(); }}
    />}
    {rentalAction && <RentalActionsModal asset={rentalAction.row} action={rentalAction.action} onClose={() => { setRentalAction(null); const next = new URLSearchParams(params); next.delete('rentalAction'); next.delete('assetId'); setParams(next, { replace: true }); }} onSaved={() => void load()} />}
  </div>;
};
