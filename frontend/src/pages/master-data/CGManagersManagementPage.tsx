import { matchesCatalogRegionOwner } from '../../../../backend/src/common/utils/catalog-region-owner';
import { SelectText } from '../../components/common/SelectText';
import { organizationDisplayCode } from '../../utils/organizationExcel';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Download,
  MapPin,
  Plus,
  Search,
  Users,
  BarChart3,
  Layers,
  Truck,
  Wrench,
  CheckCircle2,

  TrendingUp,
  FileSpreadsheet,
  Power,
  Filter,
} from 'lucide-react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAppStore } from '../../store/useAppStore';
import { isCatalogAdmin, canEditCatalog } from '../../config/fleetCatalogs';
import { canUseMechanicalRoleAssignment, canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { apiClient, apiService } from '../../api/client';
import {
  DriverManagementUnit, MechanicalDirectoryRow,
  DriverManagementUnitType,
  UnitPersonnelHistory,
  driverManagementApi,
  isRegionalManagementUnit,
} from '../../api/driverManagementApi';
import { OperationalLocation, schedulingApi } from '../../api/scheduling';
import { catalogsApi } from '../../api/catalogsApi';
import { CatalogItem } from '../../data/catalogData';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { TableRowActions, tableRowActionButtons } from '../../components/common/TableRowActions';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { CountNavigationCard } from '../../components/data-display/CountNavigationCard';
import { SearchableSelect } from '../../components/common/SearchableSelect';

import { isLiquidatedAssignedUnit } from '../../utils/vehicleLifecycle';
import { eligibleUnitPersonnel, isEmployeeDriver } from '../../config/employeeActors';
import { MechanicalPersonnelTable, ScopedMechanicalPersonnelTable, isMechanicalPersonnel } from './MechanicalPersonnelTable';
import { UnitRegionScope } from './UnitRegionScope';
import { planningPersonnelOptions, ProfileField } from './MechanicalUnitProfile';
import { MechanicalUnitDirectory } from './MechanicalUnitDirectory';

type TabType = 'complexes' | 'regions' | 'units' | 'areas' | 'worksites' | 'managers' | 'drivers';
type ViewItem = { title: string; values: Array<[string, React.ReactNode]> };
const emptyDetailFilters = { name: '', phone: '', address: '', notes: '' };

const inputClassName = 'w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100 disabled:text-slate-500';
const textareaClassName = 'w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100 disabled:text-slate-500';

const emptyComplexForm = {
  code: '', name: '', description: '', status: 'HOAT_DONG' as CatalogItem['status'],
};
const emptyUnitForm = {
  complexCode: '', parentId: '', code: '', name: '', unitType: 'KHAC' as DriverManagementUnitType,
  mainDepotId: '', depotIds: [] as string[], description: '', status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
};
const emptyManagerForm = {
  complexCode: '', regionId: '', unitId: '', employeeId: '', managerPhone: '',
  notes: '',
};
const emptyRegionForm = {
  complexCode: '', code: '', name: '', vehicleRegionCode: '', description: '', status: 'HOAT_DONG' as CatalogItem['status'],
};
const emptyLocationForm = {
  code: '', name: '', complexCode: '', enterpriseCode: '', regionName: '', address: '',
  lat: '', lng: '', geofenceRadiusM: '300', active: true,
};

const errorMessage = (error: unknown, fallback: string) => {
  const message = (error as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  return Array.isArray(message) ? message.join(', ') : message || fallback;
};
const scopeLabel = (name: string) => name.replace(/\s+\([A-Z0-9_-]+\)\s*$/, '').trim();
const personKey = (value?: string | null) => (value || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');

const statusBadge = (active: boolean) => (
  <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${active
    ? 'border-emerald-200 bg-emerald-100 text-emerald-800'
    : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
    {active ? 'Còn hoạt động' : 'Ngưng hoạt động'}
  </span>
);

const exportCsv = (name: string, header: string[], rows: Array<Array<string | number>>) => {
  const escape = (value: string | number) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const blob = new Blob([`\uFEFF${[header, ...rows].map((row) => row.map(escape).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};

export const CGManagersManagementPage: React.FC = () => {
  const [params] = useSearchParams();
  usePermissions(state => state.access);
  if (params.get('tab') === 'managers' && canUseMechanicalRoleAssignment('view') && !canUsePath('/danh-muc/co-cau-don-vi')) {
    return <ScopedMechanicalPersonnelTable />;
  }
  return <MechanicalOrganizationPage />;
};

const MechanicalOrganizationPage: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const { access, userId } = usePermissions();
  const canEdit = ((currentUser?.role === 'FARM_MANAGER' && !!currentUser.permissionGroupId && canUseScreen('menuCatalogUnits', 'edit')) || canEditCatalog(currentUser, true) && canUseScreen('catalogs', 'edit'));
  const canCreate = ((currentUser?.role === 'FARM_MANAGER' && !!currentUser.permissionGroupId && canUseScreen('menuCatalogUnits', 'create')) || canEditCatalog(currentUser, true) && canUseScreen('catalogs', 'create'));
  const canDelete = isCatalogAdmin(currentUser) || (currentUser?.role === 'FARM_MANAGER' && !!currentUser.permissionGroupId && canUseScreen('menuCatalogUnits', 'delete'));
  const canGrant = isCatalogAdmin(currentUser) || !!currentUser?.permissionGroupId && (canUseScreen('menuCatalogUnits', 'assign') || canUseScreen('menuAdminGroups', 'assign') || canUseScreen('menuAdminUsers', 'assign'));
  const canReadOrganization = currentUser?.role === 'SUPER_ADMIN' || canUsePath('/danh-muc/co-cau-don-vi');
  const canViewWorksites = canUseScreen('worksites');
  const canCreateWorksite = canUseScreen('worksites', 'create');
  const canEditWorksite = canUseScreen('worksites', 'edit');
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get('tab');
  const validTabs: TabType[] = ['complexes', 'regions', 'units', 'areas', 'worksites', 'managers', 'drivers'];
  const activeTab: TabType = requestedTab && validTabs.includes(requestedTab as TabType)
    ? (requestedTab as TabType)
    : 'complexes';
  const unitEditor = currentUser?.role === 'FARM_MANAGER' && ['A02', 'A03', 'A04'].includes(access?.groupCode || '');
  const canCreateDepot = unitEditor ? canUseScreen('unitDepots', 'create') : canCreate;
  const canEditDepot = unitEditor ? canUseScreen('unitDepots', 'edit') : canEdit;
  const canDeleteDepot = unitEditor ? canUseScreen('unitDepots', 'delete') : isCatalogAdmin(currentUser);

  useEffect(() => {
    if (!requestedTab || !validTabs.includes(requestedTab as TabType)) {
      if (requestedTab === 'owners' || requestedTab === 'teams') {
        setParams({ tab: 'units' }, { replace: true });
      } else if (requestedTab === 'leaders') {
        setParams({ tab: 'drivers' }, { replace: true });
      } else if (requestedTab !== 'personnel') {
        setParams({ tab: 'complexes' }, { replace: true });
      }
    }
  }, [requestedTab, setParams]);

  const [complexes, setComplexes] = useState<CatalogItem[]>([]);
  const [regions, setRegions] = useState<CatalogItem[]>([]);
  const [owners, setOwners] = useState<DriverManagementUnit[]>([]);
  const [teams, setTeams] = useState<DriverManagementUnit[]>([]);
  const [locations, setLocations] = useState<OperationalLocation[]>([]);
  const [worksites, setWorksites] = useState<OperationalLocation[]>([]);
  const [worksiteUnits, setWorksiteUnits] = useState<Awaited<ReturnType<typeof schedulingApi.worksiteUnits>>>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [directoryRows, setDirectoryRows] = useState<MechanicalDirectoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [locationNotice, setLocationNotice] = useState('');
  const [error, setError] = useState('');
  const [deactivating, setDeactivating] = useState(false);
  const headerComplex = useAppStore(state => state.selectedKLH);
  const headerRegion = useAppStore(state => state.selectedRegion);
  const [complexFilter, setComplexFilter] = useState(headerComplex);
  const [regionFilter, setRegionFilter] = useState('ALL');
  const [assignmentFilter, setAssignmentFilter] = useState('ALL');
  const [unitFilter, setUnitFilter] = useState('ALL');
  const [employeeFilter, setEmployeeFilter] = useState('ALL');
  const [detailFilters, setDetailFilters] = useState(emptyDetailFilters);
  const [search, setSearch] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const activeFilterCount = [complexFilter, regionFilter, assignmentFilter, unitFilter, employeeFilter].filter(value => value !== 'ALL').length + Object.values(detailFilters).filter(value => value.trim()).length;
  const hasRegionFilter = ['units', 'managers', 'areas', 'worksites'].includes(activeTab);
  useEffect(() => {
    setSearch(''); setAssignmentFilter('ALL'); setUnitFilter('ALL'); setEmployeeFilter('ALL'); setDetailFilters(emptyDetailFilters);
    if (!hasRegionFilter) setRegionFilter('ALL');
    if (activeTab === 'complexes') setComplexFilter('ALL');
  }, [activeTab]);
  const resetFilters = () => { setSearch(''); setComplexFilter('ALL'); setRegionFilter('ALL'); setAssignmentFilter('ALL'); setUnitFilter('ALL'); setEmployeeFilter('ALL'); setDetailFilters(emptyDetailFilters); };
  const textFilterFields: Array<{ key: keyof typeof emptyDetailFilters; label: string; placeholder: string }> = activeTab === 'managers'
    ? [{ key: 'phone', label: 'SĐT người phụ trách', placeholder: 'Nhập một phần hoặc toàn bộ SĐT' }, { key: 'address', label: 'Địa chỉ / nơi tập kết', placeholder: 'Nhập địa chỉ hoặc tên bãi' }]
    : activeTab === 'units'
      ? [{ key: 'name', label: 'Mã / tên phạm vi', placeholder: 'Nhập mã hoặc tên phạm vi' }, { key: 'address', label: 'Địa chỉ / nơi tập kết', placeholder: 'Nhập địa chỉ hoặc tên bãi' }]
      : activeTab === 'areas'
        ? [{ key: 'name', label: 'Mã / tên bãi xe', placeholder: 'Nhập mã hoặc tên bãi' }, { key: 'address', label: 'Địa chỉ bãi xe', placeholder: 'Nhập một phần địa chỉ' }]
        : activeTab === 'worksites'
          ? [{ key: 'name', label: 'Mã / tên vị trí làm việc', placeholder: 'Nhập mã hoặc tên địa điểm' }, { key: 'address', label: 'Địa chỉ / chi tiết vị trí', placeholder: 'Nhập một phần nội dung' }]
          : [{ key: 'name', label: activeTab === 'complexes' ? 'Mã / tên Khu liên hợp' : 'Mã / tên khu vực', placeholder: 'Nhập mã hoặc tên' }, { key: 'notes', label: 'Ghi chú', placeholder: 'Nhập nội dung ghi chú' }];

  // Tab 0: Complexes Modal State
  const [complexModal, setComplexModal] = useState(false);
  const [editingComplex, setEditingComplex] = useState<CatalogItem | null>(null);
  const [complexForm, setComplexForm] = useState(emptyComplexForm);
  const [complexSaving, setComplexSaving] = useState(false);

  // Tab 1: Units Modal State
  const [unitModal, setUnitModal] = useState(false);
  const [creatingRegionScope, setCreatingRegionScope] = useState<CatalogItem | null>(null);
  const [editingUnit, setEditingUnit] = useState<DriverManagementUnit | null>(null);
  const [unitForm, setUnitForm] = useState(emptyUnitForm);
  const [unitSaving, setUnitSaving] = useState(false);

  // Tab 2: Managers Modal State
  const [managerModal, setManagerModal] = useState(false);
  const [editingManagerUnit, setEditingManagerUnit] = useState<DriverManagementUnit | null>(null);
  const [managerForm, setManagerForm] = useState(emptyManagerForm);
  const [plannerIds, setPlannerIds] = useState<number[]>([]);
  const [managerSaving, setManagerSaving] = useState(false);

  // Tab 3: Regions Modal State
  const [regionModal, setRegionModal] = useState(false);
  const [regionReadOnly, setRegionReadOnly] = useState(false);
  const [editingRegion, setEditingRegion] = useState<CatalogItem | null>(null);
  const [regionForm, setRegionForm] = useState(emptyRegionForm);
  const [regionSaving, setRegionSaving] = useState(false);

  // Tab 4: Locations Modal State
  const [locationModal, setLocationModal] = useState(false);
  const [editingLocation, setEditingLocation] = useState<OperationalLocation | null>(null);
  const [locationForm, setLocationForm] = useState(emptyLocationForm);
  const [locationSaving, setLocationSaving] = useState(false);

  const [viewItem, setViewItem] = useState<ViewItem | null>(null);
  const [historyUnit, setHistoryUnit] = useState<DriverManagementUnit | null>(null);
  const [historyRows, setHistoryRows] = useState<UnitPersonnelHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const allUnits = [...owners, ...teams];
  const depotNames = (unit: DriverManagementUnit) => unit.depots?.map(link => link.depot.name).join(' · ') || unit.mainDepot?.name || 'Chưa gắn bãi';
  const depotSearchText = (unit: DriverManagementUnit) => [unit.mainDepot?.name, unit.mainDepot?.address,
    ...(unit.depots?.flatMap(link => [link.depot.name, link.depot.address || locations.find(depot => depot.id === link.depotId)?.address]) || [])].filter(Boolean).join(' · ');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [complexData, regionData, ownerData, teamData, locationData, employeesData, worksiteData, directoryData, siteUnits] = await Promise.all([
        catalogsApi.getCatalogs('COMPLEX', 'CATALOG_COMPLEX_DATA'),
        catalogsApi.getCatalogs('REGION'),
        canReadOrganization ? driverManagementApi.getUnits({ level: 'OWNER', status: 'ACTIVE' }) : [],
        canReadOrganization ? driverManagementApi.getUnits({ level: 'TEAM', status: 'ACTIVE' }) : [],
        canReadOrganization ? schedulingApi.locations({ type: 'DEPOT', active: true }) : [],
        canReadOrganization ? apiService.getEmployees() : [],
        canViewWorksites ? schedulingApi.worksites() : [],
        canReadOrganization ? driverManagementApi.unitDirectory() : [],
        canViewWorksites ? schedulingApi.worksiteUnits() : [],
      ]);
      const resolvedComplexes = Array.isArray(complexData) ? complexData.filter(item => item.status === 'HOAT_DONG') : [];
      setComplexes(resolvedComplexes);
      setRegions(Array.isArray(regionData) ? regionData.filter(region => region.status === 'HOAT_DONG' && !region.metadataJson?.retiredBy && !['loại biên', 'thanh lý'].includes(personKey(region.name))) : []);
      const withPersonnel = (rows: DriverManagementUnit[]) => rows.map(unit => ({ ...unit,
        managerName: unit.responsibleEmployee && ['Hoạt động', 'Đang làm việc'].includes(unit.responsibleEmployee.status) ? unit.responsibleEmployee.fullName : null,
        managerPhone: unit.responsibleEmployee?.phone || null,
      }));
      setOwners(Array.isArray(ownerData) ? withPersonnel(ownerData.filter(owner => owner.status === 'ACTIVE' && !isLiquidatedAssignedUnit(owner.name))) : []);
      setTeams(Array.isArray(teamData) ? withPersonnel(teamData.filter(team => team.status === 'ACTIVE' && !isLiquidatedAssignedUnit(team.name))) : []);
      setLocations(Array.isArray(locationData) ? locationData.filter(item => item.active) : []);
      setWorksites(Array.isArray(worksiteData) ? worksiteData.filter(item => item.type === 'WORKSITE') : []);
      setWorksiteUnits(Array.isArray(siteUnits) ? siteUnits : []);
      setEmployees(Array.isArray(employeesData) ? employeesData : []);
      if (!Array.isArray(directoryData)) throw new Error('Dữ liệu đơn vị cơ giới không hợp lệ.');
      setDirectoryRows(directoryData);
    } catch (loadError) {
      console.error('[CGManagersManagementPage] loadData error:', loadError);
      setError(errorMessage(loadError, 'Không tải được dữ liệu quản lý cơ giới từ hệ thống.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    const refresh = () => void loadData();
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [canReadOrganization, canViewWorksites, userId]);

  const complexName = useMemo(() => new Map(complexes.map((item) => [item.code, item.name])), [complexes]);
  const activeComplexes = complexes.filter(item => item.status === 'HOAT_DONG');
  const defaultComplex = complexFilter !== 'ALL' ? complexFilter : activeComplexes.length === 1 ? activeComplexes[0].code : '';
  const keyword = personKey(search);
  const matchText = (values: Array<string | null | undefined>) => !keyword || values.some(value => personKey(value).includes(keyword));
  const matchField = (value: string | null | undefined, field: keyof typeof emptyDetailFilters) => personKey(value).includes(personKey(detailFilters[field]));
  const phoneDigits = detailFilters.phone.replace(/\D/g, '');
  const quickPhoneDigits = /^[+\d\s().-]+$/.test(search.trim()) ? search.replace(/\D/g, '') : '';

  const availableEmployees = useMemo(() => employees.filter(employee => {
    if (employee.complex !== managerForm.complexCode || !['Hoạt động', 'Đang làm việc'].includes(employee.status)) return false;
    return eligibleUnitPersonnel(employee);
  }), [employees, owners, teams, managerForm.complexCode]);
  const selectedManagerEmployee = employees.find(employee => String(employee.id) === managerForm.employeeId);

  const regionForOwner = (owner?: DriverManagementUnit) => {
    if (!owner || owner.enterpriseCatalogId) return undefined;
    return regions.find(region => region.parentCode === owner.complexCode && matchesCatalogRegionOwner(owner, region));
  };
  const regionOwner = (region: CatalogItem) => owners.find(unit => regionForOwner(unit)?.id === region.id);
  const editedRegionOwner = editingRegion ? regionOwner(editingRegion) : undefined;
  const parentRegion = (unit: DriverManagementUnit) => {
    const declared = regions.find(region => region.parentCode === unit.complexCode &&
      (region.code === unit.managementRegion?.code || region.id === unit.regionCatalogId));
    if (declared) return declared;
    let current: DriverManagementUnit | undefined = unit;
    const visited = new Set<number>();
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      const region = regionForOwner(current);
      if (region) return region;
      current = allUnits.find(parent => parent.id === current?.parentId && parent.complexCode === unit.complexCode)
        || worksiteUnits.find(parent => parent.id === current?.parentId && parent.complexCode === unit.complexCode);
    }
    return undefined;
  };
  const unitRegions = (unit: DriverManagementUnit) => {
    const region = parentRegion(unit);
    return region ? [{ code: region.code, name: region.name }] : unit.regions || [];
  };
  const unitRegionNames = (unit: DriverManagementUnit) => unitRegions(unit).map(region => region.name).join(' / ') || 'Chưa xác định';
  const unitInRegion = (unit: DriverManagementUnit, region: CatalogItem) => {
    if (unit.complexCode !== region.parentCode) return false;
    const assignedRegion = parentRegion(unit);
    return assignedRegion ? assignedRegion.id === region.id : unitRegions(unit).some(item => item.code === region.code);
  };
  const managerRegions = regions.filter(region => region.parentCode === managerForm.complexCode);
  const managerRegion = managerRegions.find(region => region.id === managerForm.regionId);
  const regionalUnits = (owner: DriverManagementUnit) => {
    const found = new Set([owner.id]);
    for (let changed = true; changed;) {
      changed = false;
      for (const unit of allUnits) if (unit.complexCode === owner.complexCode && unit.parentId != null && found.has(unit.parentId) && !found.has(unit.id)) {
        found.add(unit.id); changed = true;
      }
    }
    return allUnits.filter(unit => unit.id !== owner.id && found.has(unit.id));
  };
  const managerUnit = allUnits.find(unit => String(unit.id) === managerForm.unitId);
  const managerUnitRegion = managerUnit && parentRegion(managerUnit);
  const assignsWholeRegion = managerUnit?.level === 'OWNER' && !!managerUnitRegion;
  const regionNeedsDepot = assignsWholeRegion && !managerUnit.depots?.some(link => link.depot.active);
  const selectedRegion = regions.find(region => region.id === regionFilter);
  const matchesRegion = (unit: DriverManagementUnit) => regionFilter === 'ALL' || !!selectedRegion && (
    activeTab === 'managers' || activeTab === 'worksites' ? unitInRegion(unit, selectedRegion) :
      unit.complexCode === selectedRegion.parentCode && unitRegions(unit).some(region => region.code === selectedRegion.code)
  );
  const scopedComplexes = complexes.filter(item => complexFilter === 'ALL' || item.code === complexFilter);
  const scopedRegions = regions.filter(region => (complexFilter === 'ALL' || region.parentCode === complexFilter) && (regionFilter === 'ALL' || region.id === regionFilter));
  const scopedUnits = allUnits.filter(unit => (complexFilter === 'ALL' || unit.complexCode === complexFilter) && matchesRegion(unit));
  const unitRows = scopedUnits.filter(unit => !regionForOwner(unit));
  useEffect(() => { setComplexFilter(headerComplex); setRegionFilter('ALL'); }, [headerComplex, headerRegion]);
  const unitsForDepot = (depot: OperationalLocation) => allUnits.filter(unit => unit.complexCode === depot.complexCode && (unit.depots?.some(link => link.depotId === depot.id) || unit.mainDepotId === depot.id || !!depot.enterpriseCode && unit.code === depot.enterpriseCode));
  const depotScopeNames = (depot: OperationalLocation) => unitsForDepot(depot).map(unit => unit.name).join(' · ') || '—';
  const depotRegionName = (depot: OperationalLocation) => regions.find(region => region.parentCode === depot.complexCode && [region.code, region.name, region.metadataJson?.vehicleRegionCode].some(value => !!value && personKey(value) === personKey(depot.regionName)))?.name || depot.regionName || '—';
  const scopedLocations = locations.filter(item => (complexFilter === 'ALL' || item.complexCode === complexFilter) && (regionFilter === 'ALL' || !!selectedRegion && item.complexCode === selectedRegion.parentCode && (
    [selectedRegion.code, selectedRegion.name, selectedRegion.metadataJson?.vehicleRegionCode].some(value => !!value && personKey(value) === personKey(item.regionName))
    || unitsForDepot(item).some(matchesRegion))));
  const filterEmployees = [...new Map(scopedUnits.filter(unit => unit.responsibleEmployee && unit.managerName).map(unit => [unit.responsibleEmployeeId, unit.responsibleEmployee!])).values()];
  const filteredComplexes = scopedComplexes.filter(item => matchField(`${item.code} ${item.name}`, 'name') && matchField(item.description, 'notes') && matchText([organizationDisplayCode(item), item.code, item.name, item.description]));
  const filteredRegions = scopedRegions.filter(region => matchField(`${region.code} ${region.name}`, 'name') && matchField(region.description, 'notes') && matchText([organizationDisplayCode(region), region.code, region.name, region.description, region.metadataJson?.vehicleRegionCode]));
  const filteredTeams = (activeTab === 'units' ? unitRows : scopedUnits).filter(item => (assignmentFilter === 'ALL' || (assignmentFilter === 'ASSIGNED') === !!item.managerName)
    && (unitFilter === 'ALL' || String(item.id) === unitFilter) && (employeeFilter === 'ALL' || String(item.responsibleEmployeeId) === employeeFilter)
    && matchField(`${item.code} ${item.name}`, 'name') && matchField(depotSearchText(item), 'address')
    && (!detailFilters.phone.trim() || !!phoneDigits && (item.managerPhone || '').replace(/\D/g, '').includes(phoneDigits))
    && (matchText([item.code, item.name, item.parent?.name, item.managerName, item.responsibleEmployee?.empCode, item.managerPhone, unitRegionNames(item), depotSearchText(item)])
      || !!quickPhoneDigits && (item.managerPhone || '').replace(/\D/g, '').includes(quickPhoneDigits)));
  const filteredLocations = scopedLocations.filter(item => (unitFilter === 'ALL' || unitsForDepot(item).some(unit => String(unit.id) === unitFilter))
    && matchField(`${item.code} ${item.name}`, 'name') && matchField(item.address, 'address')
    && matchText([item.code, item.name, item.enterpriseCode, item.regionName, item.address, ...unitsForDepot(item).flatMap(unit => [unit.name, unit.code])]));
  const worksiteUnit = (location: OperationalLocation) => worksiteUnits.find(unit =>
    unit.complexCode === location.complexCode && unit.code === location.enterpriseCode,
  );
  const scopedWorksites = worksites.filter(location => {
    const unit = worksiteUnit(location);
    return (complexFilter === 'ALL' || location.complexCode === complexFilter)
      && (regionFilter === 'ALL' || !!selectedRegion && location.complexCode === selectedRegion.parentCode
        && (unit ? unitInRegion(unit, selectedRegion) : [selectedRegion.code, selectedRegion.name].includes(location.regionName || '')));
  });
  const filteredWorksites = scopedWorksites.filter(location => {
    const unit = worksiteUnit(location);
    return (unitFilter === 'ALL' || String(unit?.id) === unitFilter)
      && matchField(`${location.code} ${location.name}`, 'name') && matchField(location.address, 'address')
      && matchText([location.code, location.name, location.address, depotRegionName(location), unit?.name, unit?.code]);
  });
  const locationIsWorksite = editingLocation ? editingLocation.type === 'WORKSITE' : activeTab === 'worksites';
  const accountUnits: typeof worksiteUnits = canViewWorksites ? worksiteUnits : allUnits;
  const hasAccountScope = unitEditor && userId === String(currentUser.id);
  const locationInAccountScope = hasAccountScope && !editingLocation;
  const worksiteRegion = (unit: DriverManagementUnit) => unit.managementRegion || parentRegion(unit);
  const worksiteComplexUnits = accountUnits.filter(unit => unit.complexCode === locationForm.complexCode);
  const locationRegions = locationInAccountScope
    ? [...new Map(worksiteComplexUnits.map(worksiteRegion).flatMap(region => region ? [[region.code, region.name] as const] : [])).entries()]
        .map(([code, name]) => ({ code, name }))
    : regions.filter(region => region.parentCode === locationForm.complexCode);
  const locationRegion = regions.find(region => region.parentCode === locationForm.complexCode && region.code === locationForm.regionName);
  const locationUnits = locationIsWorksite || unitEditor && (canViewWorksites || locationInAccountScope)
    ? worksiteComplexUnits.filter(unit => locationInAccountScope
        ? !locationForm.regionName || worksiteRegion(unit)?.code === locationForm.regionName
        : !locationRegion || unitInRegion(unit, locationRegion))
    : allUnits.filter(unit => unit.complexCode === locationForm.complexCode);
  const lockLocationUnit = locationInAccountScope && accountUnits.length === 1;
  const lockLocationRegion = locationInAccountScope && locationRegions.length === 1 && !!locationForm.regionName;

  // ==================== TAB 0: COMPLEXES HANDLERS ====================
  const openCreateComplex = () => {
    setEditingComplex(null);
    setComplexForm(emptyComplexForm);
    setError('');
    setComplexModal(true);
  };

  const openEditComplex = (complex: CatalogItem) => {
    setEditingComplex(complex);
    setComplexForm({
      code: organizationDisplayCode(complex),
      name: complex.name,
      description: complex.description || '',
      status: complex.status || 'HOAT_DONG',
    });
    setError('');
    setComplexModal(true);
  };

  const saveComplex = async () => {
    if (!(editingComplex ? canEdit : canCreate) || complexSaving || !complexForm.code.trim() || !complexForm.name.trim()) {
      setError('Vui lòng nhập mã và tên Khu liên hợp.');
      return;
    }
    setComplexSaving(true);
    setError('');
    try {
      const item = {
        ...editingComplex,
        id: editingComplex?.id || crypto.randomUUID(),
        type: 'COMPLEX',
        code: editingComplex ? (editingComplex.code.trim() ? editingComplex.code : undefined) : complexForm.code.trim(),
        ...(editingComplex ? { metadataJson: { ...editingComplex.metadataJson, displayCode: complexForm.code.trim() } } : {}),
        name: complexForm.name.trim(),
        status: complexForm.status,
        description: complexForm.description.trim(),
        createdUser: editingComplex?.createdUser || currentUser?.username,
        createdDate: editingComplex?.createdDate || new Date().toISOString().slice(0, 10),
        updatedUser: currentUser?.username,
        updatedDate: new Date().toISOString().slice(0, 10),
      };
      if (editingComplex) await apiClient.put(`/catalogs/${editingComplex.id}`, item);
      else await apiClient.post('/catalogs', item);
      setComplexModal(false);
      await loadData();
    } catch (saveError) {
      setError(errorMessage(saveError, 'Không lưu được Khu liên hợp.'));
    } finally {
      setComplexSaving(false);
    }
  };

  const deactivateComplex = async (complex: CatalogItem) => {
    if (!canEdit || deactivating) return;
    setDeactivating(true);
    setError('');
    try {
      await apiClient.post('/catalogs/' + complex.id + '/deactivate');
      setComplexModal(false);
      await loadData();
    } catch (err) {
      setError(errorMessage(err, 'Không ngưng hoạt động được Khu liên hợp.'));
    } finally {
      setDeactivating(false);
    }
  };

  const deleteComplex = async (complex: CatalogItem) => {
    if (!canDelete || !window.confirm(`Xóa Khu liên hợp "${complex.name}"?`)) return;
    try {
      await apiClient.delete('/catalogs/' + complex.id);
      await loadData();
    } catch (err) {
      setError(errorMessage(err, 'Không xóa được Khu liên hợp đang có dữ liệu tham chiếu.'));
    }
  };

  // ==================== TAB 1: UNITS HANDLERS ====================
  const openCreateUnit = () => {
    setCreatingRegionScope(null);
    setEditingUnit(null);
    setUnitForm({
      ...emptyUnitForm,
      unitType: 'KHAC',
      complexCode: defaultComplex,
      parentId: '',
    });
    setError('');
    setUnitModal(true);
  };

  const openEditUnit = (unit: DriverManagementUnit) => {
    const mainDepotId = String(unit.mainDepotId ?? unit.mainDepot?.id ?? '');
    setCreatingRegionScope(null);
    setEditingUnit(unit);
    setUnitForm({
      complexCode: unit.complexCode,
      parentId: String(unit.parentId || ''),
      code: unit.managementCode ?? unit.code,
      name: unit.name,
      unitType: unit.unitType,
      mainDepotId,
      depotIds: unit.depots?.length ? unit.depots.map(link => String(link.depotId)) : mainDepotId ? [mainDepotId] : [],
      description: unit.description || '',
      status: unit.status,
    });
    setError('');
    setUnitModal(true);
  };

  const openRegionScope = (region: CatalogItem) => {
    openCreateUnit();
    setCreatingRegionScope(region);
    const complexCode = region.parentCode || '';
    const ownerPrefix = owners.filter(owner => owner.complexCode === complexCode && regionForOwner(owner))
      .map(owner => /^XN-([^-]+)-/u.exec(owner.code)?.[1]).find(Boolean);
    const prefix = region.code.includes('_') ? region.code.split('_')[0] : ownerPrefix || complexCode.replace(/-/g, '_');
    setUnitForm({ ...emptyUnitForm, unitType: 'KHAC', complexCode, code: `XN-${prefix}-${region.code}`, name: region.name });
  };

  const saveUnit = async () => {
    if (!(editingUnit ? canEdit : canCreate) || unitSaving) return;
    if (!unitForm.complexCode || !unitForm.code.trim() || !unitForm.name.trim()) {
      setError('Vui lòng chọn KLH và nhập đầy đủ Mã, Tên phạm vi quản lý.');
      return;
    }
    if (!unitForm.depotIds.length) { setError('Gắn ít nhất một bãi giữ xe cho phạm vi trước khi lưu.'); return; }
    const mainDepotId = unitForm.depotIds.length === 1 ? unitForm.depotIds[0] : unitForm.mainDepotId;
    if (!unitForm.depotIds.includes(mainDepotId)) { setError('Chọn bãi chính trong các bãi giữ xe đã chọn.'); return; }
    setUnitSaving(true);
    setError('');
    try {
      const resolvedDepotId = Number(mainDepotId);

      if (editingUnit) {
        await driverManagementApi.updateUnit(editingUnit.id, {
          ...(unitForm.code.trim() !== (editingUnit.managementCode ?? editingUnit.code) ? { code: unitForm.code.trim() } : {}),
          ...(editingUnit.enterpriseCatalogId ? {} : { name: unitForm.name.trim() }),
          ...(unitForm.unitType !== editingUnit.unitType ? { unitType: unitForm.unitType } : {}),
          status: unitForm.status,
          description: unitForm.description.trim(),
          mainDepotId: resolvedDepotId,
          depotIds: unitForm.depotIds.map(Number),
        });
      } else {
        await driverManagementApi.createUnit({
          complexCode: unitForm.complexCode,
          code: unitForm.code.trim(),
          name: unitForm.name.trim(),
          level: 'OWNER',
          regionCatalogId: creatingRegionScope?.id,
          unitType: unitForm.unitType,
          description: unitForm.description.trim(),
          mainDepotId: resolvedDepotId || undefined,
          depotIds: unitForm.depotIds.map(Number),
        });
      }
      setUnitModal(false);
      await loadData();
    } catch (saveError) {
      setError(errorMessage(saveError, 'Không lưu được phạm vi phụ trách cơ giới.'));
    } finally {
      setUnitSaving(false);
    }
  };

  const deleteUnit = async (unit: DriverManagementUnit) => {
    if (!window.confirm(`Xóa phạm vi quản lý "${unit.name}"? Dữ liệu đã có lịch sử sẽ không được phép xóa.`)) return;
    try { await driverManagementApi.deleteUnit(unit.id); await loadData(); }
    catch (deleteError) { setError(errorMessage(deleteError, 'Không thể xóa. Hãy chuyển bản ghi sang Ngưng hoạt động.')); }
  };

  // ==================== TAB 2: MANAGERS HANDLERS ====================
  const openEditManager = (unit: DriverManagementUnit) => {
    setEditingManagerUnit(unit);
    setPlannerIds(unit.planningPersonnel?.map(person => person.id) || []);
    setManagerForm({
      complexCode: unit.complexCode,
      regionId: parentRegion(unit)?.id || '',
      unitId: String(unit.id),
      managerPhone: unit.managerPhone || '',
      employeeId: unit.responsibleEmployeeId ? String(unit.responsibleEmployeeId) : '',
      notes: '',
    });
    setError('');
    setManagerModal(true);
  };

  const saveManager = async () => {
    if (!canEdit || managerSaving || deactivating || regionNeedsDepot) return;
    const selectedUnit = managerUnit;
    if (!selectedUnit || selectedUnit.status !== 'ACTIVE' || selectedUnit.complexCode !== managerForm.complexCode
        || (managerRegion && !unitInRegion(selectedUnit, managerRegion))) {
      setError('Vui lòng chọn phạm vi phụ trách phù hợp với KLH và khu vực.');
      return;
    }
    const employee = availableEmployees.find(item => String(item.id) === managerForm.employeeId);
    if (!employee && (!editingManagerUnit || selectedUnit.level !== 'TEAM' || managerForm.employeeId)) {
      setError('Chọn Trưởng cơ giới đang làm việc thuộc Khu liên hợp đã chọn.');
      return;
    }
    setManagerSaving(true);
    setError('');
    try {
      const unitId = Number(managerForm.unitId);
      await driverManagementApi.updateUnit(unitId, {
        ...(employee && employee.id !== selectedUnit.responsibleEmployeeId ? {
          managerEmployeeId: employee.id, replaceExisting: !!editingManagerUnit,
          expectedEmployeeId: selectedUnit.responsibleEmployeeId || null,
        } : {}),
        ...(editingManagerUnit && selectedUnit.level === 'TEAM' ? {
          plannerEmployeeIds: plannerIds, expectedPlannerEmployeeIds: selectedUnit.planningPersonnel?.map(person => person.id) || [],
        } : {}),
        reason: managerForm.notes.trim() || 'Phân công người phụ trách',
      });
      setManagerModal(false);
      await loadData();
    } catch (saveError) {
      setError(errorMessage(saveError, 'Không lưu được thông tin người phụ trách.'));
    } finally {
      setManagerSaving(false);
    }
  };

  const endManager = async (unit: DriverManagementUnit) => {
    if (!canEdit) return;
    const mgrName = unit.managerName || 'Người phụ trách';
    if (!window.confirm(`Ngưng phân công "${mgrName}" tại khu vực quản lý "${unit.name}"? Hồ sơ và lịch sử nhân sự vẫn được giữ.`)) return;
    setDeactivating(true);
    try {
      await driverManagementApi.updateUnit(unit.id, { managerEmployeeId: null, expectedEmployeeId: unit.responsibleEmployeeId || null, reason: 'Ngưng phân công người phụ trách' });
      setManagerModal(false);
      await loadData();
    } catch (err) {
      setError(errorMessage(err, 'Không thể ngưng phân công người phụ trách.'));
    } finally {
      setDeactivating(false);
    }
  };

  const openPersonnelHistory = async (unit: DriverManagementUnit) => {
    setHistoryUnit(unit); setHistoryRows([]); setHistoryError(''); setHistoryLoading(true);
    try { setHistoryRows(await driverManagementApi.getPersonnelHistory(unit.id)); }
    catch { setHistoryError('Không tải được lịch sử nhân sự phụ trách.'); }
    finally { setHistoryLoading(false); }
  };

  // ==================== TAB 3: REGIONS HANDLERS ====================
  const openCreateRegion = () => {
    setRegionReadOnly(false);
    setEditingRegion(null);
    setRegionForm({
      ...emptyRegionForm,
      complexCode: defaultComplex,
    });
    setError('');
    setRegionModal(true);
  };

  const openEditRegion = (region: CatalogItem, readOnly = false) => {
    setRegionReadOnly(readOnly);
    setEditingRegion(region);
    setRegionForm({ complexCode: region.parentCode || '', code: organizationDisplayCode(region), name: region.name, vehicleRegionCode: region.metadataJson?.vehicleRegionCode || region.code, description: region.description || '', status: region.status });
    setError(''); setRegionModal(true);
  };
  const saveRegion = async () => {
    if (regionReadOnly) return;
    if (!(editingRegion ? canEdit : canCreate) || regionSaving || !regionForm.complexCode || !regionForm.code.trim() || !regionForm.name.trim()) { setError('Chọn KLH và nhập mã, tên khu vực.'); return; }
    setRegionSaving(true); setError('');
    try {
      const code = regionForm.code.trim();
      const item = {
        ...editingRegion,
        id: editingRegion?.id || crypto.randomUUID(),
        type: 'REGION',
        code: editingRegion ? (editingRegion.code.trim() ? editingRegion.code : undefined) : code,
        name: regionForm.name.trim(),
        parentCode: regionForm.complexCode,
        parentName: complexName.get(regionForm.complexCode),
        status: regionForm.status,
        description: regionForm.description.trim(),
        metadataJson: {
          ...editingRegion?.metadataJson,
          ...(editingRegion ? { displayCode: code } : {}),
          ...(!editingRegion ? { organizationVisibility: 'MECHANICAL_ONLY' as const } : {}),
          vehicleRegionCode: regionForm.vehicleRegionCode.trim() || editingRegion?.code || code,
        },
        createdUser: editingRegion?.createdUser || currentUser?.username,
        createdDate: editingRegion?.createdDate || new Date().toISOString().slice(0, 10),
        updatedUser: currentUser?.username,
        updatedDate: new Date().toISOString().slice(0, 10),
      };
      if (editingRegion) await apiClient.put(`/catalogs/${editingRegion.id}`, item);
      else await apiClient.post('/catalogs', item);
      setRegionModal(false); await loadData();
    } catch (error) { setError(errorMessage(error, 'Không lưu được khu vực.')); }
    finally { setRegionSaving(false); }
  };
  const deactivateRegion = async (region: CatalogItem) => {
    if (!canEdit || deactivating) return;
    setDeactivating(true); setError('');
    try { await apiClient.post('/catalogs/' + region.id + '/deactivate'); setRegionModal(false); await loadData(); }
    catch (error) { setError(errorMessage(error, 'Không ngưng hoạt động được khu vực.')); }
    finally { setDeactivating(false); }
  };
  const deleteRegion = async (region: CatalogItem) => {
    if (!canDelete || !window.confirm('Xóa khu vực "' + region.name + '"?')) return;
    try { await apiClient.delete('/catalogs/' + region.id); await loadData(); }
    catch (error) { setError(errorMessage(error, 'Không xóa được khu vực đang có dữ liệu tham chiếu.')); }
  };

  const openCreateLocation = () => {
    setEditingLocation(null);
    if (hasAccountScope) {
      const assigned = accountUnits.filter(unit => unit.assignedToAccount && !isRegionalManagementUnit(unit));
      const unit = assigned.length === 1 ? assigned[0] : accountUnits.length === 1 ? accountUnits[0] : undefined;
      const complexCodes = [...new Set(accountUnits.map(row => row.complexCode))];
      const regionCodes = [...new Set(accountUnits.map(row => worksiteRegion(row)?.code || ''))];
      setLocationForm({ ...emptyLocationForm, complexCode: unit?.complexCode || (complexCodes.length === 1 ? complexCodes[0] : ''),
        regionName: unit ? worksiteRegion(unit)?.code || '' : complexCodes.length === 1 && regionCodes.length === 1 ? regionCodes[0] : '',
        enterpriseCode: unit?.code || '' });
      setError('');
      setLocationModal(true);
      return;
    }
    const region = activeTab === 'worksites' ? selectedRegion : undefined;
    setLocationForm({
      ...emptyLocationForm,
      complexCode: region?.parentCode || (activeTab === 'worksites' ? worksiteUnits.find(unit => unit.complexCode === defaultComplex)?.complexCode || worksiteUnits[0]?.complexCode || '' : defaultComplex),
      regionName: region?.code || '',
    });
    setError('');
    setLocationModal(true);
  };

  const inferDepotUnit = (name: string, address: string, units: DriverManagementUnit[]) => {
    const normalize = (value: string) => personKey(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/\bxi nghiep\b/g, 'xn').replace(/\bdaun penh\s*(?=\d)/g, 'dp')
      .replace(/\blumphat\s*(?=\d)/g, 'lp').replace(/\bandong meas\b/g, 'ad').replace(/[^a-z0-9]+/g, ' ').trim();
    const notes = ' ' + normalize(address) + ' ';
    const matches = units.filter(unit => {
      const label = normalize(unit.name);
      return label.startsWith('xn ') && notes.includes(' ' + label + ' ');
    });
    if (matches.length !== 1) return;
    const suffix = normalize(matches[0].name).split(' ').pop();
    if ([...normalize(name).matchAll(/\b(?:dp|lp)\d+\b/g)].some(match => match[0] !== suffix)) return;
    return matches[0];
  };
  const suggestDepotUnit = () => {
    if (locationIsWorksite || locationForm.enterpriseCode || !locationForm.complexCode) return;
    const linked = editingLocation ? unitsForDepot(editingLocation) : [];
    const unit = inferDepotUnit(locationForm.name, locationForm.address, locationUnits);
    if (unit && (!linked.length || linked.length === 1 && linked[0].id === unit.id)) {
      setLocationForm(form => ({ ...form, enterpriseCode: unit.code, regionName: worksiteRegion(unit)?.code || form.regionName }));
    }
  };

  const openEditLocation = (location: OperationalLocation) => {
    setEditingLocation(location);
    const linked = unitsForDepot(location);
    const region = regions.find(item => item.parentCode === location.complexCode &&
      [item.code, item.name, item.metadataJson?.vehicleRegionCode].some(value => value && personKey(value) === personKey(location.regionName)));
    const unit = location.type === 'WORKSITE' ? worksiteUnit(location)
      : location.enterpriseCode ? linked.find(row => row.code === location.enterpriseCode)
      : linked.length === 1 ? linked[0]
      : linked.length ? undefined : inferDepotUnit(location.name, location.address || '', allUnits.filter(item =>
        item.complexCode === location.complexCode && (!region || unitInRegion(item,region))));
    setLocationForm({
      code: location.code, name: location.name, complexCode: location.complexCode || '',
      enterpriseCode: location.enterpriseCode || unit?.code || '', regionName: region?.code || (unit && worksiteRegion(unit)?.code) || location.regionName || '', address: location.address || '',
      lat: location.lat == null ? '' : String(location.lat), lng: location.lng == null ? '' : String(location.lng),
      geofenceRadiusM: String(location.geofenceRadiusM || 300), active: location.active,
    });
    setError('');
    setLocationModal(true);
  };

  const saveLocation = async () => {
    if (!(locationIsWorksite ? (editingLocation ? canEditWorksite : canCreateWorksite) : (editingLocation ? canEditDepot : canCreateDepot)) || locationSaving || deactivating) return;
    const lat = locationForm.lat === '' ? undefined : Number(locationForm.lat);
    const lng = locationForm.lng === '' ? undefined : Number(locationForm.lng);
    const radius = Number(locationForm.geofenceRadiusM);
    if (!locationForm.code.trim() || !locationForm.name.trim() || !locationForm.complexCode || (!locationIsWorksite && !locationForm.regionName)) {
      setError(locationIsWorksite ? 'Vui lòng nhập mã, tên và chọn KLH.' : 'Vui lòng nhập mã, tên, KLH và khu vực quản lý.'); return;
    }
    if ((locationIsWorksite || unitEditor) && !locationUnits.some(unit => unit.code === locationForm.enterpriseCode)) {
      setError('Chọn đơn vị hoặc xí nghiệp trong danh sách.');
      return;
    }
    if ((lat !== undefined && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== undefined && (!Number.isFinite(lng) || lng < -180 || lng > 180)) || !Number.isInteger(radius) || radius <= 0) {
      setError('GPS không hợp lệ: vĩ độ -90 đến 90, kinh độ -180 đến 180, bán kính lớn hơn 0.'); return;
    }
    setLocationSaving(true);
    const payload = { ...locationForm, code: locationForm.code.trim(), name: locationForm.name.trim(), address: locationForm.address.trim(), type: locationIsWorksite ? 'WORKSITE' : 'DEPOT', lat, lng, geofenceRadiusM: radius };
    try {
      if (locationIsWorksite) {
        if (editingLocation) await schedulingApi.updateWorksite(editingLocation.id, payload);
        else { await schedulingApi.proposeWorksite(payload); if (!unitEditor) setLocationNotice('Đã gửi đề xuất vị trí, chờ duyệt trước khi thêm vào Vị trí làm việc.'); }
      } else if (editingLocation) await schedulingApi.updateLocation(editingLocation.id, payload);
      else await schedulingApi.createLocation(payload);
      setLocationModal(false);
      await loadData();
    } catch (saveError) { setError(errorMessage(saveError, locationIsWorksite ? 'Không lưu được vị trí làm việc.' : 'Không lưu được bãi xe.')); }
    finally { setLocationSaving(false); }
  };

  const deleteLocation = async (location: OperationalLocation) => {
    if (!window.confirm(`Xóa ${location.type === 'WORKSITE' ? 'vị trí làm việc' : 'bãi'} "${location.name}"?`)) return;
    try { await apiClient.delete(`/operational-locations/${location.type === 'WORKSITE' ? 'worksites/' : ''}${location.id}`); await loadData(); }
    catch (deleteError) { setError(errorMessage(deleteError, 'Không xóa được địa điểm đang có dữ liệu tham chiếu.')); }
  };

  const deactivateUnit = async (row: DriverManagementUnit) => {
    if (!canEdit || deactivating || complexSaving || unitSaving || managerSaving || regionSaving) return;
    setDeactivating(true); setError('');
    try { await driverManagementApi.deactivateUnit(row.id); setUnitModal(false); setManagerModal(false); setRegionModal(false); setComplexModal(false); await loadData(); }
    catch (error) { setError(errorMessage(error, 'Không ngưng hoạt động được.')); }
    finally { setDeactivating(false); }
  };
  const deactivateLocation = async (row: OperationalLocation) => {
    if (!(row.type === 'WORKSITE' ? canEditWorksite : canEditDepot) || deactivating || complexSaving || locationSaving) return;
    setDeactivating(true); setError('');
    try {
      if (row.type === 'WORKSITE') await schedulingApi.updateWorksite(row.id, { active: false });
      else await schedulingApi.deactivateLocation(row.id);
      setLocationModal(false); await loadData();
    }
    catch (error) { setError(errorMessage(error, 'Không ngưng hoạt động được.')); }
    finally { setDeactivating(false); }
  };
  const complexColumns = (compact: boolean = false): Column<CatalogItem>[] => [
    { key: 'displayCode', title: 'Mã KLH', sortable: true, width: '140px', render: (row) => <span className="font-mono font-bold text-emerald-800">{organizationDisplayCode(row)}</span> },
    { key: 'name', title: 'Tên Khu liên hợp', sortable: true, width: '260px', render: (row) => <b>{row.name}</b> },
    ...(!compact ? [
      { key: 'regionsCount', title: 'Khu vực trực thuộc', width: '160px', render: (row: CatalogItem) => <span className="font-semibold text-slate-700">{regions.filter((r) => r.parentCode === row.code).length} khu vực</span> },
      { key: 'unitsCount', title: 'Phạm vi quản lý MMTB', width: '150px', render: (row: CatalogItem) => <span className="font-semibold text-slate-700">{teams.filter((t) => t.complexCode === row.code).length} phạm vi</span> },
      { key: 'description', title: 'Ghi chú / Địa bàn', width: '220px', render: (row: CatalogItem) => <span className="line-clamp-2" title={row.description || undefined}>{row.description || '—'}</span> },
    ] : []),
    { key: 'status', title: 'Trạng thái', align: 'center', width: '130px', render: (row) => statusBadge(row.status === 'HOAT_DONG') },
    { key: 'user', title: 'User', align: 'center', width: '70px', render: (row) => <AuditUserPopover createdDate={row.createdDate || row.createdAt || '—'} createdUser={row.createdUser || '—'} updatedDate={row.updatedDate || '—'} updatedUser={row.updatedUser || '—'} title={`Thông tin cập nhật ${row.name}`} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '110px', render: (row) => <TableRowActions requireAdminToDelete={false} onView={() => setViewItem({ title: row.name, values: [['Mã KLH', organizationDisplayCode(row)], ['Tên Khu liên hợp', row.name], ['Số khu vực', `${regions.filter((r) => r.parentCode === row.code).length} khu vực`], ['Số phạm vi quản lý', `${teams.filter((t) => t.complexCode === row.code).length} phạm vi`], ['Ghi chú', row.description || '—'], ['Trạng thái', row.status === 'HOAT_DONG' ? 'Còn hoạt động' : 'Ngưng hoạt động']] })} onEdit={() => openEditComplex(row)} onDelete={canDelete ? () => void deleteComplex(row) : undefined} disabledEdit={!canEdit} /> },
  ];

  const viewRegion = (region: CatalogItem) => openEditRegion(region, true);

  const regionColumns = (): Column<CatalogItem>[] => [
    { key: 'displayCode', title: 'Mã khu vực', sortable: true, width: '130px' },
    { key: 'name', title: 'Khu vực', sortable: true, width: '220px', render: row => <b>{row.name}</b> },
    { key: 'parentCode', title: 'KLH', width: '140px', render: row => complexName.get(row.parentCode || '') || row.parentCode || '—' },
    { key: 'manager', title: 'Phụ trách toàn khu vực', width: '240px', render: row => {
      const owner = regionOwner(row);
      return <div className="space-y-2">
        <p className={owner?.managerName ? 'font-semibold' : 'text-slate-400'}>{owner ? owner.managerName || 'Chưa phân công' : 'Chưa thiết lập phạm vi quản lý'}</p>
        {canEdit && <Button size="sm" variant="outline" disabled={!owner && !canCreate} icon={<Users size={15} />} onClick={() => owner ? openEditManager(owner) : openRegionScope(row)}>{owner?.managerName ? 'Cập nhật người phụ trách' : 'Gán phụ trách toàn khu vực'}</Button>}
      </div>;
    } },
    { key: 'sourceRegion', title: 'Mã vùng trên xe', width: '130px', render: row => row.metadataJson?.vehicleRegionCode || row.code },
    { key: 'description', title: 'Ghi chú', width: '160px', render: row => <span className="line-clamp-2" title={row.description || undefined}>{row.description || '—'}</span> },
    { key: 'status', title: 'Trạng thái', align: 'center', width: '130px', render: row => statusBadge(row.status === 'HOAT_DONG') },
    { key: 'user', title: 'User', align: 'center', width: '70px', render: row => <AuditUserPopover createdDate={row.createdDate || row.createdAt || '—'} createdUser={row.createdUser || '—'} updatedDate={row.updatedDate || '—'} updatedUser={row.updatedUser || '—'} title={'Thông tin cập nhật ' + row.name} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '110px', render: row => <TableRowActions requireAdminToDelete={false} onView={() => viewRegion(row)} onEdit={() => openEditRegion(row)} onDelete={canDelete ? () => void deleteRegion(row) : undefined} disabledEdit={!canEdit} /> },
  ];

  const areaColumns = (worksite = false): Column<OperationalLocation>[] => {
    const scopeName = worksite ? (row: OperationalLocation) => worksiteUnit(row)?.name || '—' : depotScopeNames;
    return [
      { key: 'code', title: worksite ? 'Mã vị trí' : 'Mã bãi', width: '130px', sortable: true, render: (row) => <span className="font-mono font-bold text-emerald-800">{row.code}</span> },
      { key: 'name', title: worksite ? 'Vị trí làm việc' : 'Bãi xe / Nơi tập kết', width: '220px', sortable: true, render: (row) => <span className="font-semibold">{row.name}</span> },
      ...(worksite ? [{ key: 'complexCode', title: 'KLH', width: '150px', render: (row: OperationalLocation) => complexName.get(row.complexCode || '') || row.complexCode || '—' }] : []),
      { key: 'regionName', title: 'Khu vực quản lý', width: '180px', render: depotRegionName },
      { key: 'enterpriseCode', title: worksite ? 'Đơn vị' : 'Khu vực phụ trách', width: '200px', render: scopeName },
      { key: 'address', title: worksite ? 'Địa chỉ / Chi tiết vị trí' : 'Địa chỉ / Ghi chú', width: '220px', render: (row) => row.address || '—' },
      { key: 'gps', title: 'GPS / Geofence', width: '170px', render: (row) => row.lat !== undefined && row.lng !== undefined ? `${row.lat}, ${row.lng} · ${row.geofenceRadiusM}m` : `Chưa có tọa độ · ${row.geofenceRadiusM}m` },
      { key: 'status', title: 'Trạng thái', align: 'center', width: '130px', render: (row) => statusBadge(row.active) },
      { key: 'user', title: 'User', align: 'center', width: '70px', render: (row) => <AuditUserPopover title={`Thông tin cập nhật ${row.name}`} /> },
      { key: 'actions', title: 'Tác vụ', align: 'center', width: '110px', render: (row) => <div className="table-row-actions flex items-center justify-center gap-2" onClick={event => event.stopPropagation()}>
        {tableRowActionButtons({
          onView: () => setViewItem({ title: row.name, values: [['Mã', row.code], ['Khu vực', depotRegionName(row)], [worksite ? 'Đơn vị' : 'Phạm vi phụ trách', scopeName(row)], [worksite ? 'Địa chỉ / Chi tiết vị trí' : 'Địa chỉ', row.address || '—']] }),
          onEdit: () => openEditLocation(row), onDelete: () => void deleteLocation(row), requireAdminToDelete: false,
        }, { isAdmin: isCatalogAdmin(currentUser), canEdit: worksite ? canEditWorksite : canEditDepot,
          canDelete: worksite ? canUseScreen('worksites','delete') : canDeleteDepot })}
      </div> },
    ];
  };

  const cards = [
    {
      id: 'complexes' as const,
      label: 'Khu liên hợp',
      value: scopedComplexes.length,
      icon: Building2,
      color: 'text-emerald-700 bg-emerald-50',
    },
    {
      id: 'regions' as const,
      label: 'Khu vực',
      value: scopedRegions.length,
      icon: Layers,
      color: 'text-teal-700 bg-teal-50',
    },
    {
      id: 'units' as const,
      label: 'Phạm vi quản lý cơ giới',
      value: directoryRows.filter(row => complexFilter === 'ALL' || !complexFilter || row.complexCode === complexFilter).length,
      icon: Wrench,
      color: 'text-blue-700 bg-blue-50',
    },
    {
      id: 'areas' as const,
      label: 'Khu vực & Bãi xe',
      value: scopedLocations.length,
      icon: MapPin,
      color: 'text-rose-700 bg-rose-50',
    },
    {
      id: 'worksites' as const,
      label: 'Vị trí làm việc',
      value: scopedWorksites.length,
      icon: MapPin,
      color: 'text-amber-700 bg-amber-50',
    },
    {
      id: 'managers' as const,
      label: 'Nhân sự có vai trò',
      value: new Set(employees.filter(isMechanicalPersonnel).filter(employee => complexFilter === 'ALL' || !complexFilter || employee.complex === complexFilter).map(employee => employee.id)).size,
      icon: Users,
      color: 'text-indigo-700 bg-indigo-50',
    },
    {
      id: 'drivers' as const,
      label: 'Tài xế',
      value: new Set(employees.filter(isEmployeeDriver).filter(employee => complexFilter === 'ALL' || !complexFilter || employee.complex === complexFilter).map(employee => employee.id)).size,
      icon: Truck,
      color: 'text-cyan-700 bg-cyan-50',
    },
  ];

  const exportActive = () => {
    if (activeTab === 'complexes') {
      exportCsv(
        'danh-muc-khu-lien-hop',
        ['Mã KLH', 'Tên Khu liên hợp', 'Số khu vực', 'Số phạm vi QL', 'Ghi chú', 'Trạng thái'],
        filteredComplexes.map((item) => [
          organizationDisplayCode(item),
          item.name,
          regions.filter((r) => r.parentCode === item.code).length,
          teams.filter((t) => t.complexCode === item.code).length,
          item.description || '',
          item.status === 'HOAT_DONG' ? 'Còn hoạt động' : 'Ngưng hoạt động',
        ])
      );
    } else if (activeTab === 'areas') {
      exportCsv(
        'khu-vuc-bai-xe',
        ['Mã', 'Tên', 'Khu vực', 'Phạm vi phụ trách', 'Địa chỉ'],
        filteredLocations.map((item) => [item.code, item.name, depotRegionName(item), depotScopeNames(item), item.address || ''])
      );
    } else if (activeTab === 'worksites') {
      exportCsv('khu-vuc-lam-viec',
        ['Mã vị trí', 'Vị trí làm việc', 'KLH', 'Khu vực', 'Đơn vị', 'Địa chỉ / Chi tiết vị trí', 'Trạng thái'],
        filteredWorksites.map(item => [item.code, item.name, complexName.get(item.complexCode || '') || item.complexCode || '',
          depotRegionName(item), worksiteUnit(item)?.name || '', item.address || '', item.active ? 'Còn hoạt động' : 'Ngưng hoạt động']),
      );
    } else if (activeTab === 'regions') {
      exportCsv(
        'khu-vuc-quan-ly-chung',
        ['Mã', 'Tên Khu vực', 'KLH', 'Phụ trách toàn khu vực', 'Mã vùng trên xe', 'Ghi chú'],
        filteredRegions.map(item => [organizationDisplayCode(item), item.name, complexName.get(item.parentCode || '') || item.parentCode || '', regionOwner(item)?.managerName || '', item.metadataJson?.vehicleRegionCode || item.code, item.description || ''])
      );
    }
  };

  if (requestedTab === 'personnel') return <Navigate to="/danh-muc/nhan-vien" replace />;

  return <div className="space-y-5 pb-8">
    <h1 className="sr-only">Cơ cấu tổ chức cơ giới</h1>
    <section aria-label="Các mục cơ cấu cơ giới" className="grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {cards.filter(card => card.id === 'worksites' ? canViewWorksites : canReadOrganization).map(card => <CountNavigationCard key={card.id} size="sm" label={card.label} value={card.value} icon={card.icon}
        color={card.color} selected={activeTab === card.id} onClick={() => setParams({ tab: card.id })} />)}
    </section>

    {locationNotice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{locationNotice} <a className="font-semibold underline" href="/danh-muc/de-xuat-vi-tri">Xem đề xuất vị trí</a></div>}
    {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</div>}

    {activeTab === 'managers' && canUseMechanicalRoleAssignment('view') ? <ScopedMechanicalPersonnelTable />
      : activeTab === 'drivers' ? <MechanicalPersonnelTable key="drivers" mode="drivers" units={worksiteUnits.length ? worksiteUnits : allUnits}
          onChanged={loadData} employees={employees} complexes={complexes} complex={complexFilter} loading={loading} />
      : activeTab === 'managers' ? <MechanicalPersonnelTable key={activeTab} onChanged={loadData} employees={employees} complexes={complexes} complex={complexFilter} loading={loading} />
      : activeTab === 'units' ? <MechanicalUnitDirectory units={allUnits} regions={regions} complexes={complexes} employees={employees} depots={locations}
        complex={complexFilter} initialRegion={headerRegion === 'ALL' ? '' : regions.find(region => (complexFilter === 'ALL' || region.parentCode === complexFilter) && [region.id, region.code, region.metadataJson?.vehicleRegionCode].includes(headerRegion))?.id || ''}
        canEdit={canEdit} canCreate={canCreate} canDelete={canDelete} canGrant={canGrant} onChanged={loadData} onCreate={openCreateUnit} onDeleteLegacy={deleteUnit} />
      : <section className="space-y-4 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* ACTION & CONTEXT FILTER TOOLBAR: Hàng trên là Bộ lọc xếp đều, Hàng dưới là Cụm nút tác vụ */}
      <div className="space-y-3 border-b border-slate-100 p-4 pb-3">
        {/* HÀNG TRÊN: TÌM KIẾM CHÍNH + NÚT TÌM KIẾM NÂNG CAO */}
        <div className="mobile-search-row flex flex-wrap items-end justify-end gap-2">
          <div className="relative min-w-0 flex-[1_1_9rem] sm:basis-52">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              aria-label="Tìm kiếm cơ cấu tổ chức"
              className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 placeholder:text-slate-400"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={
                activeTab === 'complexes'
                  ? 'Mã, tên, ghi chú…'
                  : activeTab === 'regions'
                  ? 'Tìm khu vực…'
                  : activeTab === 'areas'
                  ? 'Bãi xe, địa chỉ, phạm vi…'
                  : activeTab === 'worksites'
                  ? 'Địa điểm, địa chỉ, đơn vị…'
                  : 'Tên, mã nhân viên, điện thoại…'
              }
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={`advanced-filter-toggle h-9 shrink-0 whitespace-nowrap text-xs font-semibold rounded-xl border-slate-200 ${showAdvancedFilters ? 'bg-emerald-50 text-emerald-800 border-emerald-300' : 'bg-white text-slate-700'}`}
            icon={<Filter className="h-3.5 w-3.5" />}
            aria-expanded={showAdvancedFilters}
            onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
          >
            {showAdvancedFilters ? 'Ẩn bộ lọc' : 'Bộ lọc nâng cao'}
            {activeFilterCount > 0 && (
              <span className="ml-1 rounded-full bg-emerald-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
                {activeFilterCount}
              </span>
            )}
          </Button>
          {(activeFilterCount > 0 || search.trim()) && <Button variant="outline" size="sm" onClick={resetFilters}>Xóa bộ lọc</Button>}
        </div>

        {/* BỘ LỌC NÂNG CAO */}
        <div className={showAdvancedFilters ? 'advanced-filter-grid gap-3 pt-1' : 'hidden'}>
          {textFilterFields.map(field => <label key={field.key} className="min-w-0 text-xs font-semibold text-slate-600">{field.label}
            <input aria-label={`Lọc ${field.label}`} type={field.key === 'phone' ? 'tel' : 'text'} className={inputClassName + ' mt-1 text-base sm:text-xs'}
              placeholder={field.placeholder} value={detailFilters[field.key]}
              onChange={event => setDetailFilters({ ...detailFilters, [field.key]: event.target.value })} />
          </label>)}
          {(activeTab === 'areas' || activeTab === 'worksites') && <label className="min-w-0 text-xs font-semibold text-slate-600">{activeTab === 'worksites' ? 'Đơn vị' : 'Phạm vi phụ trách'}<SearchableSelect
            className="w-full" heightClass="h-10" roundedClass="rounded-xl" bgClass="bg-white"
            ariaLabel={activeTab === 'worksites' ? 'Lọc đơn vị làm việc' : 'Lọc phạm vi phụ trách'} placeholder="Tất cả phạm vi" emptyOptionLabel="Tất cả phạm vi" emptyValue="ALL"
            value={unitFilter} onChange={value => setUnitFilter(value || 'ALL')}
            options={(activeTab === 'worksites' ? worksiteUnits.filter(unit => (complexFilter === 'ALL' || unit.complexCode === complexFilter) && matchesRegion(unit)) : scopedUnits)
              .map(unit => ({ value: String(unit.id), label: scopeLabel(unit.name), searchText: unit.code }))}
          /></label>}
          {activeTab !== 'complexes' && (
            <label className="min-w-0 text-xs font-semibold text-slate-600">Khu liên hợp<SearchableSelect
              className="w-full"
              heightClass="h-9"
              roundedClass="rounded-xl"
              bgClass="bg-white"
              placeholder="Tất cả Khu liên hợp"
              ariaLabel="Lọc Khu liên hợp"
              emptyOptionLabel="Tất cả Khu liên hợp"
              emptyValue="ALL"
              value={complexFilter}
              onChange={(val) => {
                setComplexFilter(val || 'ALL');
                setUnitFilter('ALL');
                setEmployeeFilter('ALL');
                setRegionFilter('ALL');
              }}
              options={complexes.map((item) => ({
                value: item.code,
                label: item.name,
              }))}
            /></label>
          )}

          {hasRegionFilter && (
            <label className="min-w-0 text-xs font-semibold text-slate-600">Khu vực<SearchableSelect
              className="w-full"
              heightClass="h-9"
              roundedClass="rounded-xl"
              bgClass="bg-white"
              placeholder="Tất cả Khu vực"
              ariaLabel="Lọc Khu vực"
              emptyOptionLabel="Tất cả Khu vực"
              emptyValue="ALL"
              value={regionFilter}
              onChange={(value) => {
                setRegionFilter(value || 'ALL');
                setUnitFilter('ALL');
                setEmployeeFilter('ALL');
              }}
              options={regions
                .filter((region) => complexFilter === 'ALL' || region.parentCode === complexFilter)
                .map((region) => ({
                  value: region.id,
                  label: region.name,
                  subLabel: complexName.get(region.parentCode || ''),
                }))}
            /></label>
          )}

        </div>

        {/* HÀNG DƯỚI: CỤM NÚT TÁC VỤ */}
        <div className="flex justify-end pt-1">
          <div className="flex flex-wrap items-center gap-2 [&>.app-button]:h-9 [&>.app-button]:text-xs [&>.app-button]:font-semibold [&>.app-button]:rounded-xl [&>button]:h-9 [&>button]:text-xs [&>button]:font-semibold [&>button]:rounded-xl [&>a]:h-9 [&>a]:text-xs [&>a]:font-semibold [&>a]:rounded-xl">
            <Button
              variant="outline"
              size="sm"
              className="h-9 text-xs font-semibold rounded-xl border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer shadow-xs"
              onClick={exportActive}
              icon={<Download className="h-3.5 w-3.5" />}
            >
              Xuất file
            </Button>
            {canCreate && activeTab === 'complexes' && (
              <Button
                size="sm"
                className="h-9 text-xs font-semibold rounded-xl bg-primary hover:bg-primary-dark text-white cursor-pointer shadow-xs"
                onClick={openCreateComplex}
                icon={<Plus className="h-3.5 w-3.5" />}
              >
                Thêm Khu liên hợp
              </Button>
            )}
            {canCreate && activeTab === 'regions' && (
              <Button
                size="sm"
                className="h-9 text-xs font-semibold rounded-xl bg-primary hover:bg-primary-dark text-white cursor-pointer shadow-xs"
                onClick={openCreateRegion}
                icon={<Plus className="h-3.5 w-3.5" />}
              >
                Thêm Khu vực
              </Button>
            )}
            {(activeTab === 'areas' && canCreateDepot || activeTab === 'worksites' && canCreateWorksite) && (
              <Button
                size="sm"
                className="h-9 text-xs font-semibold rounded-xl bg-primary hover:bg-primary-dark text-white cursor-pointer shadow-xs"
                disabled={loading}
                onClick={openCreateLocation}
                icon={<Plus className="h-3.5 w-3.5" />}
              >
                {activeTab === 'worksites' ? 'Thêm vị trí làm việc' : 'Thêm Nơi tập kết'}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="p-4 pt-1">
        {activeTab === 'complexes' && (
          <DataTable
            title="Khu liên hợp"
            data={filteredComplexes.map(item => ({ ...item, displayCode: organizationDisplayCode(item) }))}
            columns={complexColumns(false)}
            isLoading={loading}
            showSearch={false}
            showExport={false}
            useGlobalFilters={false}
          />
        )}
        {activeTab === 'regions' && (
          <DataTable
            title="Khu vực"
            data={filteredRegions.map(item => ({ ...item, displayCode: organizationDisplayCode(item) }))}
            columns={regionColumns()}
            onRowClick={viewRegion}
            primaryColumns={['code', 'name', 'parentCode', 'manager']}
            isLoading={loading}
            showSearch={false}
            showExport={false}
            useGlobalFilters={false}
          />
        )}
        {(activeTab === 'areas' || activeTab === 'worksites') && (
          <DataTable
            key={activeTab}
            title={activeTab === 'worksites' ? 'Vị trí làm việc' : 'Khu vực & Bãi xe'}
            data={activeTab === 'worksites' ? filteredWorksites : filteredLocations}
            columns={areaColumns(activeTab === 'worksites')}
            primaryColumns={activeTab === 'worksites' ? ['code', 'name', 'complexCode', 'regionName', 'enterpriseCode'] : undefined}
            isLoading={loading}
            showSearch={false}
            showExport={false}
            useGlobalFilters={false}
          />
        )}
      </div>
    </section>

    }
    {/* MODAL 1: ĐƠN VỊ QUẢN LÝ CƠ GIỚI (TAB UNITS) */}
    <Modal
      isOpen={unitModal}
      onClose={() => setUnitModal(false)}
      title={`${editingUnit ? 'Chỉnh sửa' : 'Thêm mới'} Phạm vi quản lý cơ giới`}
      size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {error && <p role="alert" className="w-full text-sm text-rose-700">{error}</p>}
          <Button variant="outline" onClick={() => setUnitModal(false)}>Hủy</Button>
          <Button onClick={() => void saveUnit()} disabled={unitSaving || deactivating}>{unitSaving ? 'Đang lưu...' : 'Lưu phạm vi'}</Button>
          {canEdit && editingUnit?.status === 'ACTIVE' && <Button variant="outline" disabled={unitSaving || deactivating} onClick={() => void deactivateUnit(editingUnit)}>Ngưng hoạt động</Button>}
        </div>
      }
    >
      <div className="mb-3 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 flex items-center gap-2">
        <Building2 className="w-4 h-4 text-emerald-700 shrink-0" />
        <span>Quản lý theo khu vực và nơi tập kết.</span>
      </div>

      {editingUnit?.enterpriseCatalogId && <p className="mb-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Tên đơn vị lấy từ <Link to="/danh-muc/co-cau-cong-ty?tab=ENTERPRISE" className="font-semibold text-emerald-800 underline">Cơ cấu công ty</Link>. Có thể sửa thông tin quản lý, bãi và trạng thái tại đây.</p>}
      {creatingRegionScope && <p role="status" className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Khu vực này chưa có phạm vi quản lý. Chọn bãi và lưu trước khi gán phụ trách.</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold text-slate-700">
          Khu liên hợp *
          <div className="mt-1">
            <SearchableSelect
              value={unitForm.complexCode}
              disabled={!!editingUnit || !!creatingRegionScope}
              emptyValue=""
              emptyOptionLabel="-- Chọn Khu liên hợp --"
              onChange={(val) => setUnitForm({ ...unitForm, complexCode: val, parentId: '', mainDepotId: '', depotIds: [] })}
              options={complexes.map((item) => ({
                value: item.code,
                label: scopeLabel(item.name),
              }))}
              placeholder="-- Gõ tìm kiếm hoặc chọn Khu liên hợp --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>



        <label className="text-xs font-bold text-slate-700">
          Mã phạm vi phụ trách *
          <input
            type="text"
            className={`${inputClassName} mt-1 font-mono uppercase font-bold`}
            placeholder="VD: CG-KM-01"
            value={unitForm.code}
            maxLength={191}
            onChange={(event) => setUnitForm({ ...unitForm, code: event.target.value.toUpperCase() })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700">
          Tên phạm vi phụ trách *
          <input
            type="text"
            className={`${inputClassName} mt-1 font-medium`}
            placeholder="VD: Phạm vi cơ giới Koun Mom"
            readOnly={!!editingUnit?.enterpriseCatalogId} value={unitForm.name}
            disabled={!!creatingRegionScope}
            onChange={(event) => setUnitForm({ ...unitForm, name: event.target.value })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700 sm:col-span-2">
          Các bãi giữ xe của phạm vi *
          <SearchableSelect multiple ariaLabel="Các bãi giữ xe của phạm vi" value={unitForm.depotIds}
            onChange={ids => setUnitForm({ ...unitForm, depotIds: ids, mainDepotId: ids.length > 1 && ids.includes(unitForm.mainDepotId) ? unitForm.mainDepotId : '' })}
            options={locations.filter(item => item.complexCode === unitForm.complexCode && item.active).map(item => ({ value: String(item.id), label: item.name, searchText: item.code }))}
            placeholder="Chọn một hoặc nhiều bãi giữ xe" emptyOptionLabel="Bỏ chọn các bãi" />
        </label>
        {unitForm.depotIds.length === 1 && <p className="text-xs text-slate-600 sm:col-span-2">Bãi đã chọn sẽ là bãi chính của đơn vị.</p>}
        {unitForm.depotIds.length > 1 && <label className="text-xs font-bold text-slate-700">
          Bãi chính *
          <SelectText aria-label="Bãi chính" className={inputClassName + ' mt-1'} value={unitForm.mainDepotId} onChange={value => setUnitForm({ ...unitForm, mainDepotId: value })}>
            <option value="" disabled>Chọn bãi chính</option>
            {unitForm.depotIds.map(id => <option key={id} value={id}>{locations.find(item => String(item.id) === id)?.name || 'Bãi đang lưu'}</option>)}
          </SelectText>
        </label>}

        <label className="text-xs font-bold text-slate-700">
          Trạng thái
          <div className="mt-1">
            <SearchableSelect
              value={unitForm.status}
              emptyValue=""
              emptyOptionLabel="-- Chọn Trạng thái --"
              onChange={(val) => setUnitForm({ ...unitForm, status: val as 'ACTIVE' | 'INACTIVE' })}
              options={[
                { value: 'ACTIVE', label: 'Còn hoạt động' },
                { value: 'INACTIVE', label: 'Ngưng hoạt động' },
              ]}
              placeholder="-- Chọn Trạng thái --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>

        <label className="text-xs font-bold text-slate-700 sm:col-span-2">
          Mô tả / Ghi chú
          <textarea
            rows={2}
            className={`${textareaClassName} mt-1`}
            placeholder="Ghi chú thêm về khu vực quản lý..."
            value={unitForm.description}
            onChange={(event) => setUnitForm({ ...unitForm, description: event.target.value })}
          />
        </label>
      </div>
    </Modal>

    {/* PHÂN CÔNG PHỤ TRÁCH TOÀN KHU VỰC */}
    <Modal
      isOpen={managerModal}
      onClose={() => setManagerModal(false)}
      title={editingManagerUnit ? 'Thay thế / Cập nhật nhân sự quản lý cơ giới' : 'Phân công Trưởng cơ giới'}
      size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {error && <p role="alert" className="w-full text-sm text-rose-700">{error}</p>}
          <Button variant="outline" onClick={() => setManagerModal(false)}>Hủy</Button>
          <Button onClick={() => void saveManager()} disabled={managerSaving || deactivating || regionNeedsDepot}>{managerSaving ? 'Đang lưu...' : 'Lưu Phân công'}</Button>
          {canEdit && editingManagerUnit?.status === 'ACTIVE' && <Button variant="outline" disabled={managerSaving || deactivating} onClick={() => void endManager(editingManagerUnit)}>Ngưng phân công</Button>}
        </div>
      }
    >
      <div className="mb-3 rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-blue-900 flex items-center gap-2">
        <Users className="w-4 h-4 text-blue-700 shrink-0" />
        <span>Trưởng cơ giới và nhân sự kế hoạch của đơn vị.</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {/* 1. KHU LIÊN HỢP */}
        <label className="text-xs font-bold text-slate-700 sm:col-span-2">
          Khu liên hợp *
          <div className="mt-1">
            <SearchableSelect
              ariaLabel="Khu liên hợp phân công"
              value={managerForm.complexCode}
              disabled={!!editingManagerUnit}
              emptyValue=""
              emptyOptionLabel="-- Chọn Khu liên hợp --"
              onChange={(newComplex) => {
                setManagerForm({
                  ...managerForm,
                  complexCode: newComplex,
                  regionId: '',
                  unitId: '',
                  employeeId: '',
                  managerPhone: '',
                });
              }}
              options={complexes.map((item) => ({
                value: item.code,
                label: scopeLabel(item.name),
              }))}
              placeholder="-- Gõ tìm kiếm hoặc chọn Khu liên hợp --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>

        <label className="text-xs font-bold text-slate-700 sm:col-span-2">
          Khu vực
          <SearchableSelect
            ariaLabel="Khu vực phân công"
            className="mt-1"
            heightClass="h-10"
            textSizeClass="text-base sm:text-sm"
            bgClass="bg-white"
            value={managerForm.regionId}
            disabled={!managerForm.complexCode || !!editingManagerUnit}
            emptyValue=""
            emptyOptionLabel="Tất cả khu vực trong KLH"
            placeholder="Tất cả khu vực trong KLH"
            options={managerRegions.map(region => ({ value: region.id, label: region.name }))}
            onChange={regionId => setManagerForm({ ...managerForm, regionId, unitId: '' })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700 sm:col-span-2">
          Phạm vi phụ trách *
          <div className="mt-1">
            <SearchableSelect
              ariaLabel="Phạm vi phân công"
              value={managerForm.unitId} hideUnknownValue
              disabled={!!editingManagerUnit}
              emptyValue=""
              emptyOptionLabel="-- Chọn Phạm vi phụ trách cơ giới --"
              onChange={(selectedId) => {
                const u = allUnits.find((t) => String(t.id) === selectedId);
                setManagerForm({
                  ...managerForm,
                  unitId: selectedId,
                  complexCode: u?.complexCode || managerForm.complexCode,
                });
              }}
              options={allUnits
                .filter((item) => {
                  const matchComplex = !managerForm.complexCode || managerForm.complexCode === 'ALL' || item.complexCode === managerForm.complexCode;
                  const isActive = item.status === 'ACTIVE';
                  if (!matchComplex || !isActive || (managerRegion && !unitInRegion(item, managerRegion))) return false;
                  if (editingManagerUnit && item.id === editingManagerUnit.id) return true;
                  const hasManager = Boolean(item.managerName?.trim());
                  return !hasManager;
                })
                .map((item) => {
                  const region = item.level === 'OWNER' ? parentRegion(item) : undefined;
                  return {
                    value: String(item.id),
                    label: scopeLabel(region?.name || item.name), searchText: item.code,
                  };
                })}
              placeholder="-- Gõ tìm kiếm hoặc chọn Phạm vi phụ trách cơ giới --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>

        {managerUnit && (
            <div className="sm:col-span-2 rounded-xl bg-slate-100 border border-slate-200 p-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
              <span>{assignsWholeRegion ? 'Toàn khu vực: ' : 'Khu vực quản lý: '}<strong className="text-slate-900">{managerUnitRegion?.name || unitRegionNames(managerUnit)}</strong></span>
              {assignsWholeRegion && <span>{regionalUnits(managerUnit).length} đơn vị / xí nghiệp trực thuộc</span>}
              <span>Mã phạm vi: <strong className="font-mono text-emerald-800">{managerUnit.code}</strong></span>
              <span>Quy mô TB: <strong className="text-emerald-700">{managerUnit.totalEquipmentCount || 0} thiết bị</strong></span>
            </div>
        )}

        {/* Chọn hồ sơ Trưởng cơ giới hiện có */}
        <label className="text-xs font-bold text-slate-700">
          Họ và tên Trưởng cơ giới *
          <div className="mt-1">
            <SearchableSelect
              ariaLabel="Nhân viên phụ trách cơ giới"
              value={managerForm.employeeId}
              emptyValue=""
              emptyOptionLabel="-- Bỏ chọn người phụ trách --"
              onChange={(val) => {
                const matchedEmp = availableEmployees.find(employee => String(employee.id) === val);
                setManagerForm({ ...managerForm, employeeId: matchedEmp ? val : '', managerPhone: matchedEmp?.phone || '' });
              }}
              options={availableEmployees.map((emp) => ({
                value: String(emp.id),
                label: emp.fullName,
                subLabel: `${emp.empCode} · ${emp.position || 'Nhân sự'}${emp.phone ? ` · SĐT: ${emp.phone}` : ''}`,
              }))}
              placeholder="-- Gõ tìm kiếm hoặc chọn Trưởng cơ giới --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>

        <label className="text-xs font-bold text-slate-700">
          Số điện thoại / Zalo liên hệ *
          <input
            type="tel"
            aria-label="Số điện thoại người phụ trách"
            className={`${inputClassName} mt-1 font-mono font-medium`}
            placeholder="VD: 0912.345.678"
            value={managerForm.managerPhone}
            readOnly
          />
        </label>

        <label className="text-xs font-bold text-slate-700">
          Chức danh theo hồ sơ nhân viên
          <input aria-label="Chức danh người phụ trách" readOnly className={`${inputClassName} mt-1 bg-slate-50`} value={selectedManagerEmployee?.position || ''} placeholder="Chọn nhân viên để xem chức danh" />
        </label>

        <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
          <p className="font-semibold">Bãi giữ xe thuộc phạm vi</p>
          <p className="mt-1">{managerUnit ? depotNames(managerUnit) : 'Chọn phạm vi để xem bãi giữ xe.'}</p>
            {regionNeedsDepot && <div className="mt-1 space-y-2"><p className="font-semibold text-amber-800">Gắn bãi đang hoạt động cho phạm vi cấp khu vực trước khi phân công.</p><Button variant="outline" onClick={() => { setManagerModal(false); openEditUnit(managerUnit); }}>Gắn bãi cho khu vực</Button></div>}
          <p className="mt-2 text-xs text-slate-500">Quản lý bãi trong Phạm vi quản lý cơ giới.</p>
        </div>

        {editingManagerUnit?.level === 'TEAM' && <div className="space-y-2 sm:col-span-2">
          <label className="block text-xs font-bold text-slate-700">Nhân sự kế hoạch</label>
          <SearchableSelect ariaLabel="Thêm nhân sự kế hoạch" key={plannerIds.join(',')} value="" emptyValue=""
            placeholder="Tìm nhân viên để thêm" options={planningPersonnelOptions(employees, editingManagerUnit,
              [...allUnits, ...directoryRows.flatMap(row => row.unit ?? [])]).filter(option => !plannerIds.includes(Number(option.value)))}
            onChange={value => { if (value) setPlannerIds(current => [...current, Number(value)]); }} />
          {plannerIds.length > 0 && <ul className="flex flex-wrap gap-2">{plannerIds.map(id => {
            const name = employees.find(emp => emp.id === id)?.fullName || editingManagerUnit.planningPersonnel?.find(emp => emp.id === id)?.fullName || String(id);
            return <li key={id}><button type="button" className="rounded-lg border px-2 py-1 text-sm"
              aria-label={'Bỏ nhân sự kế hoạch ' + name} onClick={() => setPlannerIds(current => current.filter(value => value !== id))}>{name} ×</button></li>;
          })}</ul>}
        </div>}
        <label className="text-xs font-bold text-slate-700 sm:col-span-2">
          Ghi chú phân công
          <textarea
            rows={2}
            className={`${textareaClassName} mt-1`}
            placeholder="Ghi chú phân công, nhiệm vụ cụ thể..."
            value={managerForm.notes}
            onChange={(event) => setManagerForm({ ...managerForm, notes: event.target.value })}
          />
        </label>
      </div>
    </Modal>

    <Modal hideFooter isOpen={regionModal} onClose={() => { if (!regionSaving && !deactivating) setRegionModal(false); }}
      title={editingRegion ? `${regionReadOnly ? 'Xem' : 'Chỉnh sửa'} · ${editingRegion.name}` : 'Thêm khu vực'} size="lg">
      <div className="space-y-4">
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <section aria-label="Thông tin khu vực" className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2">
          <ProfileField label="Khu liên hợp">{regionReadOnly || editingRegion ? complexName.get(regionForm.complexCode) || regionForm.complexCode
            : <SelectText aria-label="Khu liên hợp *" required className={inputClassName} value={regionForm.complexCode} onChange={value => setRegionForm({ ...regionForm, complexCode: value })}>
              {complexes.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
            </SelectText>}</ProfileField>
          <ProfileField label="Mã khu vực">{regionReadOnly ? regionForm.code
            : <input aria-label="Mã khu vực *" required maxLength={191} className={inputClassName} value={regionForm.code} onChange={event => setRegionForm({ ...regionForm, code: event.target.value.toUpperCase() })} />}</ProfileField>
          <ProfileField label="Tên khu vực">{regionReadOnly ? regionForm.name
            : <input aria-label="Tên khu vực *" required className={inputClassName} value={regionForm.name} onChange={event => setRegionForm({ ...regionForm, name: event.target.value })} />}</ProfileField>
          <ProfileField label="Mã vùng trên hồ sơ xe">{regionReadOnly ? regionForm.vehicleRegionCode
            : <input aria-label="Mã vùng trên hồ sơ xe" className={inputClassName} value={regionForm.vehicleRegionCode} onChange={event => setRegionForm({ ...regionForm, vehicleRegionCode: event.target.value.trim() })} />}</ProfileField>
          <ProfileField label="Trạng thái">{regionReadOnly ? (regionForm.status === 'HOAT_DONG' ? 'Còn hoạt động' : 'Ngưng hoạt động')
            : <SelectText aria-label="Trạng thái khu vực" className={inputClassName} value={regionForm.status} onChange={value => setRegionForm({ ...regionForm, status: value as CatalogItem['status'] })}>
              <option value="HOAT_DONG">Còn hoạt động</option><option value="TAM_DUNG">Ngưng hoạt động</option>
            </SelectText>}</ProfileField>
          {editingRegion && <ProfileField label="Phụ trách toàn khu vực">
            {editedRegionOwner?.managerName || 'Chưa phân công'}
            {!regionReadOnly && canEdit && (editedRegionOwner || canCreate) && <div className="mt-2">
              <Button size="sm" variant="outline" onClick={() => {
                setRegionModal(false);
                if (editedRegionOwner) openEditManager(editedRegionOwner);
                else openRegionScope(editingRegion);
              }}>Cập nhật người phụ trách</Button>
            </div>}
          </ProfileField>}
          <ProfileField label="Ghi chú" wide>{regionReadOnly ? regionForm.description
            : <textarea aria-label="Ghi chú" className={textareaClassName} value={regionForm.description} onChange={event => setRegionForm({ ...regionForm, description: event.target.value })} />}</ProfileField>
        </section>
        {editedRegionOwner && canGrant && <UnitRegionScope key={editedRegionOwner.id} unitId={editedRegionOwner.id} editable={!regionReadOnly} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={regionSaving || deactivating} onClick={() => setRegionModal(false)}>Đóng</Button>
          {!regionReadOnly && (editingRegion ? canEdit : canCreate) && <Button disabled={regionSaving || deactivating} onClick={() => void saveRegion()}>Lưu khu vực</Button>}
          {!regionReadOnly && canEdit && editingRegion?.status === 'HOAT_DONG' && <Button variant="outline" disabled={regionSaving || deactivating} onClick={() => void deactivateRegion(editingRegion)}>Ngưng hoạt động</Button>}
        </div>
      </div>
    </Modal>

    {/* MODAL 4: BÃI XE / NƠI TẬP KẾT (TAB AREAS) */}
    <Modal
      isOpen={locationModal}
      onClose={() => setLocationModal(false)}
      title={locationIsWorksite ? (editingLocation ? 'Chỉnh sửa vị trí làm việc' : 'Thêm vị trí làm việc') : (editingLocation ? 'Chỉnh sửa Bãi xe / Nơi tập kết' : 'Thêm Bãi xe / Nơi tập kết')}
      size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {error && <p role="alert" className="w-full text-sm text-rose-700">{error}</p>}
          <Button variant="outline" onClick={() => setLocationModal(false)}>Hủy</Button>
          <Button onClick={() => void saveLocation()} disabled={locationSaving || deactivating}>{locationSaving ? 'Đang lưu...' : locationIsWorksite ? (editingLocation || unitEditor ? 'Lưu vị trí làm việc' : 'Gửi đề xuất vị trí') : 'Lưu Bãi xe'}</Button>
          {(locationIsWorksite ? canEditWorksite : canEditDepot) && editingLocation?.active && <Button variant="outline" disabled={locationSaving || deactivating} onClick={() => void deactivateLocation(editingLocation)}>Ngưng hoạt động</Button>}
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold text-slate-700">
          Khu liên hợp *
          <div className="mt-1">
            <SearchableSelect
              ariaLabel={locationIsWorksite ? 'KLH của vị trí làm việc' : 'Khu liên hợp'}
              disabled={locationIsWorksite && !!editingLocation || lockLocationUnit}
              value={locationForm.complexCode}
              emptyValue=""
              emptyOptionLabel="-- Chọn Khu liên hợp --"
              onChange={(val) => setLocationForm({ ...locationForm, complexCode: val, enterpriseCode: '', regionName: '' })}
              options={locationIsWorksite || locationInAccountScope ? [...new Set(accountUnits.map(unit => unit.complexCode))].map(code => ({ value: code, label: complexName.get(code) || code })) : complexes.map((item) => ({
                value: item.code,
                label: scopeLabel(item.name),
              }))}
              placeholder="-- Gõ tìm kiếm hoặc chọn Khu liên hợp --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>

        <label className="text-xs font-bold text-slate-700">
          {locationIsWorksite ? 'Khu vực quản lý (tùy chọn)' : 'Khu vực quản lý *'}
          <div className="mt-1">
            <SearchableSelect
              ariaLabel={locationIsWorksite ? 'Khu vực của đơn vị làm việc' : 'Khu vực quản lý'}
              value={locationForm.regionName}
              emptyValue=""
              emptyOptionLabel="-- Chọn khu vực --"
              disabled={locationIsWorksite && !!editingLocation || lockLocationRegion}
              onChange={(val) => setLocationForm({ ...locationForm, regionName: val, ...(locationIsWorksite || locationInAccountScope ? { enterpriseCode: '' } : {}) })}
              options={locationRegions
                .map((item) => ({
                  value: item.code,
                  label: scopeLabel(item.name),
                }))}
              placeholder="-- Gõ tìm kiếm hoặc chọn Khu vực quản lý --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>

        <label className="text-xs font-bold text-slate-700">
          {locationIsWorksite || unitEditor ? 'Đơn vị *' : 'Phạm vi phụ trách'}
          <div className="mt-1">
            <SearchableSelect
              ariaLabel={locationIsWorksite ? 'Đơn vị của vị trí làm việc' : 'Phạm vi phụ trách'}
              value={locationForm.enterpriseCode} hideUnknownValue
              disabled={locationIsWorksite && (!locationForm.complexCode || !!editingLocation) || lockLocationUnit}
              emptyValue=""
              emptyOptionLabel={locationIsWorksite || unitEditor ? 'Chọn đơn vị' : '-- Chưa gắn Xí nghiệp --'}
              onChange={(val) => {
                const unit = locationInAccountScope ? locationUnits.find(row => row.code === val) : undefined;
                setLocationForm({ ...locationForm, enterpriseCode: val, ...(unit ? { regionName: worksiteRegion(unit)?.code || '' } : {}) });
              }}
              options={locationUnits.map((item) => ({
                  value: item.code,
                  label: scopeLabel(item.name),
                }))}
              placeholder="-- Gõ tìm kiếm hoặc chọn phạm vi phụ trách --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>

        <label className="text-xs font-bold text-slate-700">
          {locationIsWorksite ? 'Mã vị trí *' : 'Mã bãi *'}
          <input
            type="text"
            className={`${inputClassName} mt-1 font-mono uppercase font-bold`}
            placeholder={locationIsWorksite ? 'VD: LV-KM-01' : 'VD: LOC-KM-01'}
            value={locationForm.code}
            maxLength={191}
            onChange={(event) => setLocationForm({ ...locationForm, code: event.target.value.toUpperCase() })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700 sm:col-span-2">
          {locationIsWorksite ? 'Tên vị trí làm việc *' : 'Tên Bãi / Nơi tập kết *'}
          <input
            type="text"
            className={`${inputClassName} mt-1 font-medium`}
            placeholder={locationIsWorksite ? 'VD: Công trường đường nội bộ' : 'VD: Lô 21 DP1'}
            value={locationForm.name}
            onChange={(event) => setLocationForm({ ...locationForm, name: event.target.value })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700 sm:col-span-2">
          {locationIsWorksite ? 'Địa chỉ / Chi tiết vị trí' : 'Địa chỉ / Ghi chú'}
          <textarea
            rows={2}
            className={`${textareaClassName} mt-1`}
            value={locationForm.address}
            onBlur={suggestDepotUnit}
            onChange={(event) => setLocationForm({ ...locationForm, address: event.target.value })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700">
          Vĩ độ
          <input
            type="number"
            step="any"
            className={`${inputClassName} mt-1`}
            value={locationForm.lat}
            onChange={(event) => setLocationForm({ ...locationForm, lat: event.target.value })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700">
          Kinh độ
          <input
            type="number"
            step="any"
            className={`${inputClassName} mt-1`}
            value={locationForm.lng}
            onChange={(event) => setLocationForm({ ...locationForm, lng: event.target.value })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700">
          Bán kính Geofence (m)
          <input
            type="number"
            min="1"
            className={`${inputClassName} mt-1`}
            value={locationForm.geofenceRadiusM}
            onChange={(event) => setLocationForm({ ...locationForm, geofenceRadiusM: event.target.value })}
          />
        </label>

        <label className="text-xs font-bold text-slate-700">
          Trạng thái
          <div className="mt-1">
            <SearchableSelect
              value={locationForm.active ? 'ACTIVE' : 'INACTIVE'}
              emptyValue=""
              emptyOptionLabel="-- Chọn Trạng thái --"
              onChange={(val) => setLocationForm({ ...locationForm, active: val === 'ACTIVE' })}
              options={[
                { value: 'ACTIVE', label: 'Còn hoạt động' },
                { value: 'INACTIVE', label: 'Ngưng hoạt động' },
              ]}
              placeholder="-- Chọn Trạng thái --"
              heightClass="h-10"
              roundedClass="rounded-xl"
              bgClass="bg-white"
            />
          </div>
        </label>
      </div>
    </Modal>

    {/* MODAL 0: KHU LIÊN HỢP (TAB COMPLEXES) */}
    <Modal hideFooter isOpen={complexModal} onClose={() => { if (!complexSaving && !deactivating) setComplexModal(false); }} title={editingComplex ? 'Chỉnh sửa Khu liên hợp' : 'Thêm Khu liên hợp'} size="lg">
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void saveComplex(); }}>
        <p className="text-xs text-slate-500">Ví dụ: Koun Mom, Snuol, Ia Puch.</p>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <fieldset disabled={complexSaving || deactivating || !canEdit} className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold">Mã Khu liên hợp *<input required maxLength={191} className={inputClassName} placeholder="Nhập mã Khu liên hợp" value={complexForm.code} onChange={event => setComplexForm({ ...complexForm, code: event.target.value.toUpperCase() })} /></label>
          <label className="text-xs font-semibold">Tên Khu liên hợp *<input required className={inputClassName} placeholder="Nhập tên Khu liên hợp" value={complexForm.name} onChange={event => setComplexForm({ ...complexForm, name: event.target.value })} /></label>
          <label className="text-xs font-semibold sm:col-span-2">Trạng thái<SelectText className={inputClassName} value={complexForm.status} onChange={value => setComplexForm({ ...complexForm, status: value as CatalogItem['status'] })}><option value="HOAT_DONG">Còn hoạt động</option><option value="TAM_DUNG">Ngưng hoạt động</option></SelectText></label>
          <label className="text-xs font-semibold sm:col-span-2">Ghi chú / Địa bàn<textarea className={textareaClassName} placeholder="Thông tin địa bàn, vị trí, ghi chú..." value={complexForm.description} onChange={event => setComplexForm({ ...complexForm, description: event.target.value })} /></label>
        </fieldset>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={complexSaving || deactivating} onClick={() => setComplexModal(false)}>Đóng</Button>{(editingComplex ? canEdit : canCreate) && <Button type="submit" disabled={complexSaving || deactivating}>Lưu Khu liên hợp</Button>}{canEdit && editingComplex?.status === 'HOAT_DONG' && <Button type="button" variant="outline" disabled={complexSaving || deactivating} onClick={() => void deactivateComplex(editingComplex)}>Ngưng hoạt động</Button>}</div>
      </form>
    </Modal>

    {viewItem && <Modal isOpen title={viewItem.title} onClose={() => setViewItem(null)} size="md" hideFooter><dl className="grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-3 text-sm">{viewItem.values.map(([label, value]) => <React.Fragment key={label}><dt className="text-slate-500">{label}</dt><dd className="font-medium text-slate-900">{value}</dd></React.Fragment>)}</dl></Modal>}
    <Modal isOpen={!!historyUnit} onClose={() => setHistoryUnit(null)} title="Nhân sự phụ trách và lịch sử" size="lg" closeLabel="Đóng" footer={<Button variant="outline" onClick={() => setHistoryUnit(null)}>Đóng</Button>}>
      {historyUnit && <div className="space-y-4 text-sm">
        <p className="font-semibold">{historyUnit.name}</p>
        <p>Người phụ trách: {historyUnit.managerName || 'Chưa phân công'}</p>
        <p>Bãi giữ xe: {depotNames(historyUnit)}</p>
        {historyUnit.level === 'OWNER' && parentRegion(historyUnit) && <section aria-label="Đơn vị trong khu vực" className="space-y-2 rounded-xl border border-slate-200 p-3">
          <h3 className="font-semibold">Đơn vị / xí nghiệp thuộc {parentRegion(historyUnit)?.name}</h3>
          {regionalUnits(historyUnit).length > 0
            ? <ul className="grid gap-2 sm:grid-cols-2">{regionalUnits(historyUnit).map(unit => <li key={unit.id} className="min-w-0 break-words">{unit.name} <span className="text-xs text-slate-500">({unit.code})</span></li>)}</ul>
            : <p>Chưa có đơn vị trực thuộc trong phạm vi đang xem.</p>}
        </section>}
        {historyLoading && <p role="status">Đang tải lịch sử…</p>}
        {historyError && <p role="alert" className="text-rose-700">{historyError}</p>}
        {!historyLoading && !historyError && !historyRows.length && <p>Chưa có lịch sử phân công nhân sự.</p>}
        {historyRows.map(row => <div key={row.id} className="rounded-xl border border-slate-200 p-3 space-y-1">
          <p className="font-semibold">{row.employeeName} · {row.employeeCode}</p>
          <p>{row.kind === 'PLANNER' ? 'Nhân sự kế hoạch' : 'Trưởng cơ giới'}</p>
          <p>{row.position || 'Chưa bổ sung'}{row.employeePhone ? ` · ${row.employeePhone}` : ''}</p>
          <p>{new Date(row.startedAt).toLocaleString('vi-VN')} → {row.endedAt ? new Date(row.endedAt).toLocaleString('vi-VN') : 'Hiện tại'}</p>
          {row.reason && <p className="text-xs text-slate-500">{row.reason}</p>}
        </div>)}
      </div>}
    </Modal>
  </div>;
};
