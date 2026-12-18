import { catalogDisplayCode } from '../../../../backend/src/common/utils/catalog-code';
import { SelectText } from '../../components/common/SelectText';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Boxes,
  Building2,
  CheckSquare,
  Combine,
  Download,
  Edit2,
  ExternalLink,
  Filter,
  ArrowRightLeft,
  Globe,
  Layers,
  MapPin,
  Plus,
  Search,
  ShoppingCart,
  Square,
  Table,
  Tag,
  Trash2,
  Tractor,
  Truck,
  Users,
  Wand2,
} from 'lucide-react';
import { apiClient, apiService } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { TableRowActions } from '../../components/common/TableRowActions';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { VehicleTypeMaster } from '../../types';
import { schedulingApi } from '../../api/scheduling';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { catalogsApi } from '../../api/catalogsApi';
import { canEditCatalog, isCatalogAdmin, fleetGroups } from '../../config/fleetCatalogs';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { CatalogItem } from '../../data/catalogData';
import { FLEET_ATTRIBUTE_CATALOGS, FleetAttributeKey } from '../../config/fleetAttributeCatalogs';
import { FleetReferenceCatalogPage } from './FleetReferenceCatalogPage';
import { mechanicalCatalogRedirect } from '../../utils/masterDataRedirect';
import { UnifiedVehicleType, unifiedVehicleTypes } from '../../utils/unifiedVehicleTypes';
import { VehicleTypeExcelTools } from './VehicleTypeExcelTools';

interface CGManagerItem {
  id: string; assignmentId?: number; legacyCatalogId?: string; managerUserId?: number; managementUnitId?: number;
  unitName: string; enterpriseName?: string; managementArea?: string; region?: string; managerName: string; phone: string;
  location: string; klhCode?: string; roleScope?: string; notes?: string; managerType?: 'PRIMARY' | 'DEPUTY';
  effectiveFrom?: string; effectiveTo?: string | null; status?: 'ACTIVE' | 'PLANNED' | 'ENDED' | 'PENDING_LINK';
  username?: string; assignedVehicleCount?: number; assignedDriverCount?: number; responsibilities?: string[];
  createdDate?: string; createdUser?: string; updatedDate?: string; updatedUser?: string;
}
interface MasterLocationItem {
  id: string; backendId?: number; code?: string; type?: 'DEPOT' | 'WORKSITE' | 'PICKUP' | 'DELIVERY' | 'OTHER';
  name: string; complexCode: string; complexName: string; regionName?: string; address?: string;
  status?: 'HOAT_DONG' | 'TAM_DUNG'; lat?: number; lng?: number; geofenceRadiusM?: number;
}
interface ManagementAreaItem {
  id: string; code: string; name: string; region: string; complexCode: string; complexName: string;
  headOfficer?: string; phone?: string; depotLocation?: string; assignedVehiclesCount?: number;
  status?: 'HOAT_DONG' | 'TAM_DUNG'; description?: string; createdDate?: string; createdUser?: string;
  updatedDate?: string; updatedUser?: string;
}

// Legacy tabs redirect to /danh-muc/quan-ly-co-gioi; no fallback master data remains here.
const INITIAL_CG_MANAGERS: CGManagerItem[] = [];
const INITIAL_MASTER_LOCATIONS: MasterLocationItem[] = [];
const INITIAL_MANAGEMENT_AREAS: ManagementAreaItem[] = [];
import { driverManagementApi } from '../../api/driverManagementApi';
import { normalizeMasterDataKey } from '../../utils/masterDataNormalization';

type CatalogTab =
  | FleetAttributeKey
  | 'types'
  | 'implements'
  | 'manufacturers'
  | 'models'
  | 'origins'
  | 'units'
  | 'managementAreas'
  | 'locations'
  | 'cgManagers'
  | 'purchaseConditions'
  | 'rentalContractors'
  | 'mmtbCodes'
  | 'suppliers'
  | 'companyOwners';

const REFERENCE_TYPES: Partial<Record<CatalogTab, string>> = {
  origins: 'VEHICLE_ORIGIN',
  purchaseConditions: 'PURCHASE_CONDITION', suppliers: 'SUPPLIER', companyOwners: 'COMPANY_OWNER', rentalContractors: 'RENTAL_CONTRACTOR',
};
type SimpleCatalogRow = Partial<CatalogItem> & { name: string; lat?: number; lng?: number; geofenceRadiusM?: number };

const FUEL_UNIT_LABELS: Record<string, string> = {
  L_PER_HOUR: 'Lít/giờ máy (L/h)',
  L_PER_KM: 'Lít/100km',
  L_PER_HA: 'Lít/ha',
};

const EMPTY_TYPE_FORM = {
  allowedWorkIds: [] as string[],
  code: '',
  name: '',
  assetGroup: 'MAY_CONG_TRINH',
  category: '',
  defaultMaintenanceHours: '250',
  defaultFuelQuotaRate: '',
  defaultFuelQuotaUnit: 'L_PER_HOUR',
  description: '',
};

const EMPTY_MANUFACTURER_FORM = {
  name: '',
  countryName: '',
  countryCode: '',
};

const EMPTY_MODEL_FORM = {
  name: '',
  manufacturerId: 0,
  categoryHint: '',
};

const EMPTY_SIMPLE_FORM = {
  code: '',
  name: '',
  description: '',
  status: 'HOAT_DONG' as 'HOAT_DONG' | 'TAM_DUNG',
};

const inputClassName =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15';

const renderMasterDataStatusBadge = (status?: string | boolean) => {
  const isInactive = status === 'inactive' || status === 'TAM_DUNG' || status === 'NGUNG_HOAT_DONG' || status === false;
  return (
    <span
      className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
        isInactive ? 'bg-slate-100 text-slate-600' : 'bg-emerald-100 text-emerald-800'
      }`}
    >
      {isInactive ? 'Ngưng hoạt động' : 'Còn hoạt động'}
    </span>
  );
};

export const VehicleTypesPage: React.FC<{ hideTitle?: boolean; reportCatalog?: boolean }> = ({ hideTitle = false, reportCatalog = false }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [groupCatalog, setGroupCatalog] = useState<CatalogItem[]>([]);
  const GROUP_CARDS = fleetGroups(groupCatalog);
  const GROUP_LABELS = Object.fromEntries(GROUP_CARDS.map(item => [item.code, item.name]));
  useEffect(() => { let alive = true; apiClient.get('/catalogs', { params: { type: 'VEHICLE_GROUP' } }).then(response => { if (alive) setGroupCatalog(response.data?.data || response.data); }).catch(() => { if (alive) setFormError('Không tải được danh mục nhóm xe.'); }); return () => { alive = false; }; }, []);
  const requestedTab = (searchParams.get('tab') as CatalogTab) || 'types';
  const initialTab = requestedTab === 'implements' ? 'types' : ['contractStatus', 'purchaseConditions'].includes(requestedTab) ? 'ownership' : requestedTab;
  const [activeTab, setActiveTab] = useState<CatalogTab>(initialTab);
  const attributeCatalog = activeTab === 'mmtbCodes' ? { type: 'MMTB_CODE' as const } : activeTab === 'rentalContractors' ? { type: 'RENTAL_CONTRACTOR' as const } : FLEET_ATTRIBUTE_CATALOGS.find((field) => field.key !== 'work' && field.key === activeTab);
  const user = useAppStore((state) => state.currentUser);
  usePermissions();
  const canEdit = ((user?.role === 'FARM_MANAGER' && !!user.permissionGroupId && canUseScreen('menuCatalogVehicles', 'edit')) || canEditCatalog(user, activeTab === 'types') && canUseScreen('catalogs', 'edit'));
  const canCreate = ((user?.role === 'FARM_MANAGER' && !!user.permissionGroupId && canUseScreen('menuCatalogVehicles', 'create')) || canEditCatalog(user, activeTab === 'types') && canUseScreen('catalogs', 'create'));
  const canDeleteReference = isCatalogAdmin(user) || (user?.role === 'FARM_MANAGER' && !!user.permissionGroupId && canUseScreen('menuCatalogVehicles', 'delete'));
  const canImport = canEdit && canCreate && canUseScreen('menuCatalogVehicles', 'import');
  const viewTypesOnly = reportCatalog && activeTab === 'types' && !canEdit && !canCreate;
  const [readOnly, setReadOnly] = useState(false);
  const [referenceItems, setReferenceItems] = useState<CatalogItem[]>([]);
  useEffect(() => { setActiveTab(initialTab); }, [initialTab]);
  useEffect(() => {
    if (['contractStatus', 'purchaseConditions'].includes(requestedTab)) {
      const next = new URLSearchParams(searchParams);
      next.set('tab', 'ownership');
      setSearchParams(next, { replace: true });
    }
  }, [requestedTab, searchParams, setSearchParams]);

  useEffect(() => {
    const target = mechanicalCatalogRedirect(initialTab);
    if (target) navigate(target, { replace: true });
  }, [initialTab, navigate]);

  // 1. Vehicle Types Data
  const [types, setTypes] = useState<VehicleTypeMaster[]>([]);
  const [equipmentTypes, setEquipmentTypes] = useState<CatalogItem[]>([]);
  const [equipmentEditor, setEquipmentEditor] = useState<{ item: CatalogItem; readOnly: boolean } | undefined>();
  const allTypes = useMemo(() => unifiedVehicleTypes(types, equipmentTypes), [types, equipmentTypes]);
  const [typesLoading, setTypesLoading] = useState(true);
  const [showAddTypeModal, setShowAddTypeModal] = useState(false);
  const [editingType, setEditingType] = useState<VehicleTypeMaster | null>(null);
  const [typeForm, setTypeForm] = useState(EMPTY_TYPE_FORM);
  const [workItems, setWorkItems] = useState<CatalogItem[]>([]);
  useEffect(() => {
    if (viewTypesOnly) return;
    let alive = true;
    apiClient.get('/catalogs/work').then(response => {
      const data = response.data?.data || response.data;
      if (alive) setWorkItems((data.jobs || []).filter((job: CatalogItem) => job.status === 'HOAT_DONG'));
    }).catch(() => { if (alive) setFormError('Không tải được danh mục công việc theo công năng.'); });
    return () => { alive = false; };
  }, [viewTypesOnly]);
  const [typeReferenceId, setTypeReferenceId] = useState('');
  useEffect(() => { if (showAddTypeModal && !editingType) setTypeReferenceId(''); }, [showAddTypeModal, editingType]);
  const [movingType, setMovingType] = useState<VehicleTypeMaster | null>(null);
  const [moveTargetGroup, setMoveTargetGroup] = useState('');
  const [movingGroup, setMovingGroup] = useState(false);
  const movingSummary = movingType?.code.startsWith('KM_TH_');

  const [manufacturers, setManufacturers] = useState<Array<{
    id: number;
    name: string;
    countryName?: string;
    countryCode?: string;
    active: boolean;
    vehicleCount: number;
    modelCount: number;
  }>>([]);
  const [mfLoading, setMfLoading] = useState(false);
  const [showAddMfModal, setShowAddMfModal] = useState(false);
  const [editingMf, setEditingMf] = useState<{ id: number; name: string; countryName?: string; countryCode?: string; active?: boolean } | null>(null);
  const [mfForm, setMfForm] = useState(EMPTY_MANUFACTURER_FORM);

  // 3. Models Data
  const [models, setModels] = useState<Array<{
    id: number;
    name: string;
    manufacturerId: number;
    manufacturerName?: string;
    countryName?: string;
    categoryHint?: string;
    active: boolean;
    vehicleCount: number;
  }>>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [selectedMfFilter, setSelectedMfFilter] = useState<string>('ALL');
  const [showAddModelModal, setShowAddModelModal] = useState(false);
  const [editingModel, setEditingModel] = useState<{ id: number; name: string; manufacturerId: number; categoryHint?: string; active?: boolean } | null>(null);
  const [modelForm, setModelForm] = useState(EMPTY_MODEL_FORM);

  // 4. Units Data
  const [units, setUnits] = useState<string[]>([]);

  const globalKLH = useAppStore((state) => state.selectedKLH);
  const complexCatalog = useScopeCatalog('COMPLEX', ['locations', 'managementAreas', 'cgManagers'].includes(activeTab));
  const complexNames = useMemo(() => new Map(complexCatalog?.map(({ code, name }) => [code, name])), [complexCatalog]);
  const defaultComplex = complexCatalog?.find(({ code }) => code === globalKLH)
    || (complexCatalog?.length === 1 ? complexCatalog[0] : undefined);
  const [selectedLocationKlh, setSelectedLocationKlh] = useState<string>('ALL');

  const [masterLocations, setMasterLocations] = useState<MasterLocationItem[]>(INITIAL_MASTER_LOCATIONS);

  // 5. Locations Data
  const [locations, setLocations] = useState<string[]>(() => masterLocations.map((l) => l.name));

  useEffect(() => {
    if (activeTab !== 'locations') return;
    let active = true;
    schedulingApi.locations({ active: true }).then((items) => {
      if (!active || !items.length) return;
      const mapped: MasterLocationItem[] = items.map((item) => ({
        id: String(item.id), backendId: item.id, code: item.code, name: item.name, type: item.type,
        complexCode: item.complexCode || '',
        complexName: '',
        regionName: item.regionName, address: item.address, status: item.active ? 'HOAT_DONG' : 'TAM_DUNG', lat: item.lat, lng: item.lng, geofenceRadiusM: item.geofenceRadiusM,
      }));
      setMasterLocations(mapped);
      setLocations(mapped.map((item) => item.name));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [activeTab]);

  const [showLocationModal, setShowLocationModal] = useState(false);
  const [editingLocation, setEditingLocation] = useState<MasterLocationItem | null>(null);
  const [locationForm, setLocationForm] = useState<{
    name: string;
    complexCode: string;
    complexName: string;
    regionName: string;
    address: string;
    lat: string;
    lng: string;
    geofenceRadiusM: string;
  }>({
    name: '',
    complexCode: '',
    complexName: '',
    regionName: '',
    address: '',
    lat: '',
    lng: '',
    geofenceRadiusM: '300',
  });

  const openAddLocationModal = () => {
    setEditingLocation(null);
    setLocationForm({
      name: '',
      complexCode: defaultComplex?.code || '',
      complexName: defaultComplex?.name || '',
      regionName: '',
      address: '',
      lat: '',
      lng: '',
      geofenceRadiusM: '300',
    });
    setShowLocationModal(true);
  };

  const openEditLocationModal = (item: MasterLocationItem) => {
    setEditingLocation(item);
    setLocationForm({
      name: item.name,
      complexCode: item.complexCode,
      complexName: item.complexName,
      regionName: item.regionName || '',
      address: item.address || '',
      lat: item.lat?.toString() || '',
      lng: item.lng?.toString() || '',
      geofenceRadiusM: String(item.geofenceRadiusM || 300),
    });
    setShowLocationModal(true);
  };

  const handleSaveLocation = async () => {
    if (!locationForm.complexCode) {
      setFormError('Vui lòng chọn Khu liên hợp');
      return;
    }
    if (!locationForm.name.trim()) {
      setFormError('Vui lòng nhập tên Bãi / Nơi tập kết');
      return;
    }
    const val = locationForm.name.trim();
    setFormError('');
    try {
      if (editingLocation) {
        const saved = editingLocation.backendId ? await schedulingApi.updateLocation(editingLocation.backendId, { name: val, complexCode: locationForm.complexCode, regionName: locationForm.regionName, address: locationForm.address, lat: locationForm.lat ? Number(locationForm.lat) : undefined, lng: locationForm.lng ? Number(locationForm.lng) : undefined, geofenceRadiusM: Number(locationForm.geofenceRadiusM) || 300 }) : undefined;
        setMasterLocations((prev) => prev.map((item) => item.id === editingLocation.id || item.name === editingLocation.name ? { ...item, name: val, complexCode: locationForm.complexCode, complexName: locationForm.complexName, regionName: locationForm.regionName, address: locationForm.address, lat: locationForm.lat ? Number(locationForm.lat) : undefined, lng: locationForm.lng ? Number(locationForm.lng) : undefined, geofenceRadiusM: Number(locationForm.geofenceRadiusM) || 300, backendId: saved?.id ?? item.backendId, code: saved?.code ?? item.code } : item));
        setLocations((prev) => prev.map((l) => (l === editingLocation.name ? val : l)));
      } else {
        const generatedCode = `LOC-${locationForm.complexCode}-${Date.now()}`;
        const saved = await schedulingApi.createLocation({ code: generatedCode, name: val, type: 'DEPOT', complexCode: locationForm.complexCode, regionName: locationForm.regionName, address: locationForm.address, lat: locationForm.lat ? Number(locationForm.lat) : undefined, lng: locationForm.lng ? Number(locationForm.lng) : undefined, geofenceRadiusM: Number(locationForm.geofenceRadiusM) || 300 });
        const newItem: MasterLocationItem = {
          id: String(saved.id), backendId: saved.id, code: saved.code, type: saved.type,
          name: val, complexCode: locationForm.complexCode, complexName: locationForm.complexName,
          regionName: locationForm.regionName, address: locationForm.address,
          lat: locationForm.lat ? Number(locationForm.lat) : undefined,
          lng: locationForm.lng ? Number(locationForm.lng) : undefined,
          geofenceRadiusM: Number(locationForm.geofenceRadiusM) || 300,
        };
        setMasterLocations((prev) => [newItem, ...prev]);
        setLocations((prev) => (prev.includes(val) ? prev : [val, ...prev]));
      }
      setShowLocationModal(false);
      setEditingLocation(null);
    } catch {
      setFormError('Không thể lưu bãi tập kết. Vui lòng kiểm tra mã, tên và thử lại.');
    }
  };

  const handleDeleteLocation = async (name: string) => {
    if (window.confirm(`Xác nhận xóa bãi tập kết "${name}" khỏi danh mục?`)) {
      const target = masterLocations.find((item) => item.name === name);
      try {
        if (target?.backendId) await schedulingApi.deactivateLocation(target.backendId);
        setMasterLocations((prev) => prev.filter((l) => l.name !== name));
        setLocations((prev) => prev.filter((l) => l !== name));
      } catch {
        setFormError('Không thể ngưng sử dụng bãi tập kết. Vui lòng thử lại.');
      }
    }
  };

  // 6. Purchase Conditions Data
  const [origins, setOrigins] = useState<string[]>([]);
  const [purchaseConditions, setPurchaseConditions] = useState<string[]>([]);

  // 7. Suppliers & Owners Data
  const [suppliers, setSuppliers] = useState<string[]>([]);
  const [rentalContractorCount, setRentalContractorCount] = useState<number | null>(null);

  const [companyOwners, setCompanyOwners] = useState<string[]>([]);

  // 7.5. Management Areas Data (Khu vực quản lý riêng biệt với Xí nghiệp)
  const [managementAreas, setManagementAreas] = useState<ManagementAreaItem[]>(() => {
    const saved = localStorage.getItem('vehicle_management_areas');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    return INITIAL_MANAGEMENT_AREAS;
  });
  const [selectedAreaRegion, setSelectedAreaRegion] = useState<string>('ALL');
  const [showAreaModal, setShowAreaModal] = useState(false);
  const [editingArea, setEditingArea] = useState<ManagementAreaItem | null>(null);
  const [areaForm, setAreaForm] = useState({
    code: '',
    name: '',
    region: 'Khu vực Daun Penh (DP)',
    complexCode: '',
    complexName: '',
    headOfficer: '',
    phone: '',
    depotLocation: '',
    assignedVehiclesCount: 0,
    description: '',
  });

  const openAddAreaModal = () => {
    setEditingArea(null);
    setAreaForm({
      code: `MA-${Date.now().toString().slice(-4)}`,
      name: '',
      region: 'Khu vực Daun Penh (DP)',
      complexCode: defaultComplex?.code || '',
      complexName: defaultComplex?.name || '',
      headOfficer: '',
      phone: '',
      depotLocation: '',
      assignedVehiclesCount: 0,
      description: '',
    });
    setShowAreaModal(true);
  };

  const openEditAreaModal = (item: ManagementAreaItem) => {
    setEditingArea(item);
    setAreaForm({
      code: item.code,
      name: item.name,
      region: item.region,
      complexCode: item.complexCode,
      complexName: item.complexName,
      headOfficer: item.headOfficer || '',
      phone: item.phone || '',
      depotLocation: item.depotLocation || '',
      assignedVehiclesCount: item.assignedVehiclesCount || 0,
      description: item.description || '',
    });
    setShowAreaModal(true);
  };

  const handleSaveArea = () => {
    if (!areaForm.name.trim()) {
      setFormError('Vui lòng nhập tên khu vực quản lý.');
      return;
    }
    if (editingArea) {
      const updated = managementAreas.map((a) =>
        a.id === editingArea.id
          ? {
              ...a,
              code: areaForm.code,
              name: areaForm.name,
              region: areaForm.region,
              complexCode: areaForm.complexCode,
              complexName: areaForm.complexName,
              headOfficer: areaForm.headOfficer,
              phone: areaForm.phone,
              depotLocation: areaForm.depotLocation,
              assignedVehiclesCount: Number(areaForm.assignedVehiclesCount) || 0,
              description: areaForm.description,
            }
          : a
      );
      setManagementAreas(updated);
      localStorage.setItem('vehicle_management_areas', JSON.stringify(updated));
    } else {
      const newArea: ManagementAreaItem = {
        id: `MA-${Date.now()}`,
        code: areaForm.code || `MA-${Date.now().toString().slice(-4)}`,
        name: areaForm.name,
        region: areaForm.region,
        complexCode: areaForm.complexCode,
        complexName: areaForm.complexName,
        headOfficer: areaForm.headOfficer,
        phone: areaForm.phone,
        depotLocation: areaForm.depotLocation,
        assignedVehiclesCount: Number(areaForm.assignedVehiclesCount) || 0,
        status: 'HOAT_DONG',
        description: areaForm.description,
      };
      const updated = [newArea, ...managementAreas];
      setManagementAreas(updated);
      localStorage.setItem('vehicle_management_areas', JSON.stringify(updated));
    }
    setShowAreaModal(false);
    setEditingArea(null);
  };

  const handleDeleteArea = (id: string, name: string) => {
    if (window.confirm(`Xác nhận xóa khu vực quản lý "${name}"?`)) {
      const updated = managementAreas.filter((a) => a.id !== id);
      setManagementAreas(updated);
      localStorage.setItem('vehicle_management_areas', JSON.stringify(updated));
    }
  };

  // 8. CG Managers Data (Nhân sự quản lý cơ giới từ sheet NS QUẢN LÝ CG)
  const [cgManagers, setCgManagers] = useState<CGManagerItem[]>(INITIAL_CG_MANAGERS);
  const [cgManagersLoading, setCgManagersLoading] = useState(false);
  const [cgManagementUnits, setCgManagementUnits] = useState<Array<{ id: number; code: string; name: string }>>([]);
  const [farmManagerUsers, setFarmManagerUsers] = useState<Array<{ id: number; code: string; fullName: string }>>([]);

  const loadCgManagers = async () => {
    setCgManagersLoading(true);
    try {
      const [assignments, unresolved] = await Promise.all([
        driverManagementApi.getManagers({ includeHistory: true }),
        driverManagementApi.getUnresolvedManagers(),
      ]);
      const now = Date.now();
      const mappedAssignments = assignments.map((item) => {
        const legacy = INITIAL_CG_MANAGERS.find((m) => m.id === item.legacyCatalogId || m.managerName === item.manager?.fullName);
        return {
          id: item.manager?.code || `USR-${item.managerUserId}`,
          assignmentId: item.id,
          legacyCatalogId: item.legacyCatalogId || undefined,
          managerUserId: item.managerUserId,
          managementUnitId: item.managementUnitId,
          unitName: item.managementUnit?.name || legacy?.unitName || `Xí nghiệp #${item.managementUnitId}`,
          enterpriseName: legacy?.enterpriseName || item.managementUnit?.name || `Xí nghiệp #${item.managementUnitId}`,
          managementArea: legacy?.managementArea || 'Khu vực Daun Penh (DP)',
          managerName: item.manager?.fullName || legacy?.managerName || 'Chưa xác định',
          phone: item.manager?.phone || legacy?.phone || '',
          location: item.legacyCatalog?.address || legacy?.location || '',
          klhCode: item.managementUnit?.complexCode,
          managerType: item.managerType,
          effectiveFrom: item.effectiveFrom,
          effectiveTo: item.effectiveTo,
          status: new Date(item.effectiveFrom).getTime() > now ? 'PLANNED' : item.effectiveTo && new Date(item.effectiveTo).getTime() <= now ? 'ENDED' : 'ACTIVE',
          username: item.manager?.username,
          roleScope: 'Quản lý toàn bộ xe, tài xế & Lập lệnh điều xe',
        } as CGManagerItem;
      });

      if (mappedAssignments.length > 0) {
        const existingNames = new Set(mappedAssignments.map((a) => a.managerName.toLowerCase()));
        const remaining = INITIAL_CG_MANAGERS.filter((m) => !existingNames.has(m.managerName.toLowerCase()));
        setCgManagers([...mappedAssignments, ...remaining]);
      } else {
        setCgManagers(INITIAL_CG_MANAGERS);
      }
    } catch {
      setCgManagers(INITIAL_CG_MANAGERS);
    } finally {
      setCgManagersLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'cgManagers') return;
    void loadCgManagers();
    Promise.all([driverManagementApi.getUnits({ level: 'OWNER', status: 'ACTIVE' }), Promise.resolve([])])
      .then(([unitsData, usersData]: [any[], any[]]) => {
        setCgManagementUnits(unitsData.map((item) => ({ id: item.id, code: item.code, name: item.name })));
        setFarmManagerUsers(usersData.map((item) => ({ id: item.id, code: item.code, fullName: item.fullName })));
      }).catch(() => undefined);
  }, [activeTab]);
  const [showCgManagerModal, setShowCgManagerModal] = useState(false);
  const [editingCgManager, setEditingCgManager] = useState<CGManagerItem | null>(null);
  const [cgManagerForm, setCgManagerForm] = useState({
    managementUnitId: '',
    managerUserId: '',
    managerType: 'PRIMARY' as 'PRIMARY' | 'DEPUTY',
    effectiveFrom: new Date().toISOString().slice(0, 16),
    legacyCatalogId: '',
    unitName: '',
    enterpriseName: '',
    managementArea: '',
    managerName: '',
    phone: '',
    location: '',
  });

  const openAddCgManagerModal = () => {
    setEditingCgManager(null);
    setCgManagerForm({
      managementUnitId: '',
      managerUserId: '',
      managerType: 'PRIMARY',
      effectiveFrom: new Date().toISOString().slice(0, 16),
      legacyCatalogId: '',
      unitName: '',
      enterpriseName: '',
      managementArea: '',
      managerName: '',
      phone: '',
      location: '',
    });
    setShowCgManagerModal(true);
  };

  const openEditCgManagerModal = (item: CGManagerItem) => {
    setEditingCgManager(item);
    setCgManagerForm({
      managementUnitId: item.managementUnitId ? String(item.managementUnitId) : '',
      managerUserId: item.managerUserId ? String(item.managerUserId) : '',
      managerType: item.managerType || 'PRIMARY',
      effectiveFrom: item.assignmentId ? new Date().toISOString().slice(0, 16) : item.effectiveFrom?.slice(0, 16) || new Date().toISOString().slice(0, 16),
      legacyCatalogId: item.legacyCatalogId || '',
      unitName: item.enterpriseName || item.unitName,
      enterpriseName: item.enterpriseName || item.unitName,
      managementArea: item.managementArea || 'Khu vực Daun Penh (DP)',
      managerName: item.managerName,
      phone: item.phone,
      location: item.location,
    });
    setShowCgManagerModal(true);
  };

  const handleSaveCgManager = async () => {
    if (!cgManagerForm.managerName.trim() && !cgManagerForm.managerUserId) {
      setFormError('Vui lòng nhập họ tên hoặc chọn User FARM_MANAGER.');
      return;
    }
    try {
      if (cgManagerForm.managementUnitId && cgManagerForm.managerUserId) {
        const assignmentPayload = {
          managementUnitId: Number(cgManagerForm.managementUnitId),
          managerUserId: Number(cgManagerForm.managerUserId),
          managerType: cgManagerForm.managerType,
          effectiveFrom: new Date(cgManagerForm.effectiveFrom).toISOString(),
          legacyCatalogId: cgManagerForm.legacyCatalogId || undefined,
          reason: editingCgManager?.assignmentId ? 'Thay đổi người phụ trách từ danh mục' : 'Phân công từ danh mục',
        };
        if (editingCgManager?.assignmentId) await driverManagementApi.replaceManagerAssignment(editingCgManager.assignmentId, assignmentPayload);
        else await driverManagementApi.createManagerAssignment(assignmentPayload);
        await loadCgManagers();
      } else {
        // Local update for items
        if (editingCgManager) {
          setCgManagers((prev) =>
            prev.map((m) =>
              m.id === editingCgManager.id
                ? {
                    ...m,
                    unitName: cgManagerForm.enterpriseName || cgManagerForm.unitName,
                    enterpriseName: cgManagerForm.enterpriseName || cgManagerForm.unitName,
                    managementArea: cgManagerForm.managementArea || 'Khu vực Daun Penh (DP)',
                    managerName: cgManagerForm.managerName,
                    phone: cgManagerForm.phone,
                    location: cgManagerForm.location,
                  }
                : m
            )
          );
        } else {
          const newMgr: CGManagerItem = {
            id: `CGM-${Date.now().toString().slice(-4)}`,
            unitName: cgManagerForm.enterpriseName || cgManagerForm.unitName || 'Xí nghiệp mới',
            enterpriseName: cgManagerForm.enterpriseName || cgManagerForm.unitName || 'Xí nghiệp mới',
            managementArea: cgManagerForm.managementArea || 'Khu vực Daun Penh (DP)',
            managerName: cgManagerForm.managerName,
            phone: cgManagerForm.phone,
            location: cgManagerForm.location,
            klhCode: defaultComplex?.code,
            roleScope: 'Quản lý toàn bộ xe, tài xế & Lập lệnh điều xe',
            status: 'ACTIVE',
          };
          setCgManagers((prev) => [newMgr, ...prev]);
        }
      }
      setShowCgManagerModal(false);
      setEditingCgManager(null);
    } catch (error: any) {
      setFormError(error?.response?.data?.message || 'Không thể lưu nhân sự quản lý cơ giới.');
    }
  };

  const handleDeleteCgManager = async (id: string) => {
    const item = cgManagers.find((manager) => manager.id === id);
    if (!item?.assignmentId || !window.confirm('Kết thúc nhiệm kỳ này? Lịch sử sẽ được giữ nguyên.')) return;
    await driverManagementApi.endManagerAssignment(item.assignmentId, { reason: 'Kết thúc từ danh mục' });
    await loadCgManagers();
  };

  // Modals for Generic Items (Units, Locations, Conditions, Suppliers)
  const [showSimpleAddModal, setShowSimpleAddModal] = useState(false);
  const [simpleModalTitle, setSimpleModalTitle] = useState('');
  const [simpleForm, setSimpleForm] = useState(EMPTY_SIMPLE_FORM);
  const [simpleTarget, setSimpleTarget] = useState<CatalogTab>('units');
  const [editingSimpleItem, setEditingSimpleItem] = useState<{ target: CatalogTab; name: string } | null>(null);

  // Merge State
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergeTargetName, setMergeTargetName] = useState('');
  const [merging, setMerging] = useState(false);

  // Common UI State
  const [search, setSearch] = useState('');


  const [assetGroupFilter, setAssetGroupFilter] = useState(searchParams.get('group') || (requestedTab === 'implements' ? 'THIET_BI_PHU_TRO' : 'ALL'));
  useEffect(() => { setAssetGroupFilter(searchParams.get('group') || (requestedTab === 'implements' ? 'THIET_BI_PHU_TRO' : 'ALL')); }, [searchParams, requestedTab]);
  useEffect(() => { if (requestedTab === 'implements') setSearchParams({ tab: 'types', group: searchParams.get('group') || 'THIET_BI_PHU_TRO' }, { replace: true }); }, [requestedTab, searchParams, setSearchParams]);
  const [typeStatusFilter, setTypeStatusFilter] = useState('ALL');
  const [modelStatusFilter, setModelStatusFilter] = useState('ALL');
  const activeFilterCount = (
    activeTab === 'types'
      ? (assetGroupFilter !== 'ALL' ? 1 : 0) + (typeStatusFilter !== 'ALL' ? 1 : 0)
      : activeTab === 'models'
      ? (selectedMfFilter !== 'ALL' ? 1 : 0) + (modelStatusFilter !== 'ALL' ? 1 : 0)
      : 0
  );

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const handleTabChange = (tab: CatalogTab) => {
    setActiveTab(tab);
    setSearchParams({ tab });
    setSearch('');
    setSelectedItems([]);
    setTypeStatusFilter('ALL');
    setModelStatusFilter('ALL');
    setAssetGroupFilter('ALL');
  };

  const resetFilters = () => {
    handleTabChange(activeTab);
    setSelectedMfFilter('ALL');
  };

  const selectGroup = (group: string) => {
    const isCurrentlySelected = activeTab === 'types' && assetGroupFilter === group;
    const nextGroup = isCurrentlySelected ? 'ALL' : group;
    setActiveTab('types');
    setSearch('');
    setSelectedItems([]);
    setTypeStatusFilter('ALL');
    setModelStatusFilter('ALL');
    setAssetGroupFilter(nextGroup);
    setSearchParams({ tab: 'types', ...(nextGroup === 'ALL' ? {} : { group: nextGroup }) });
  };

  const toggleSelectItem = (name: string) => {
    setSelectedItems((prev) =>
      prev.includes(name) ? prev.filter((i) => i !== name) : [...prev, name]
    );
  };

  // --------------------------------------------------------------------------
  // DATA LOADERS
  // --------------------------------------------------------------------------
  const loadTypes = async () => {
    setTypesLoading(true);
    setFormError('');
    try {
      const [data, categories] = await Promise.all([
        reportCatalog ? apiService.getVehicleTypes({ catalogSource: 'LP_DP_REPORT', active: true }) : apiService.getVehicleTypes(),
        reportCatalog ? Promise.resolve(null) : apiClient.get('/catalogs', { params: { type: 'VEHICLE_CATEGORY' } }),
      ]);
      if (!Array.isArray(data)) throw new Error('Danh mục chủng loại không hợp lệ.');
      setTypes(data);
      const equipment = categories ? categories.data.data ?? categories.data : [];
      if (!Array.isArray(equipment)) throw new Error('Danh mục chủng loại không hợp lệ.');
      setEquipmentTypes(equipment);
    } catch (err) {
      console.error('Không thể tải chủng loại xe', err);
      setTypes([]);
      setEquipmentTypes([]);
      setFormError('Không tải đủ danh mục chủng loại. Dùng Làm mới trên header để thử lại.');
    } finally {
      setTypesLoading(false);
    }
  };

  const loadManufacturers = async () => {
    setMfLoading(true);
    try {
      const data = await apiService.getManufacturers();
      setManufacturers(data);
    } catch (err) {
      console.error('Không thể tải danh sách hãng sản xuất', err);
      setManufacturers([]);
    } finally {
      setMfLoading(false);
    }
  };

  const loadModels = async () => {
    setModelsLoading(true);
    try {
      const data = await apiService.getModels();
      setModels(data);
    } catch (err) {
      console.error('Không thể tải danh sách models', err);
      setModels([]);
    } finally {
      setModelsLoading(false);
    }
  };

  const loadFilterOptions = async () => {
    try {
      const opts = await apiService.getVehicleFilterOptions();
      if (opts?.assignedUnits && opts.assignedUnits.length > 0) {
        setUnits(opts.assignedUnits.map((item: any) => typeof item === 'string' ? item : item.name));
      }
      if (opts?.locations) setLocations(opts.locations.map((item: any) => typeof item === 'string' ? item : item.name));
      const referenceLists = await Promise.all(Object.values(REFERENCE_TYPES).map(async (type) => {
        const response = await apiClient.get('/catalogs', { params: { type } });
        const data = response.data?.data || response.data;
        if (!Array.isArray(data)) throw new Error('Không tải được danh mục tham chiếu.');
        return data as CatalogItem[];
      }));
      const items = referenceLists.flat();
      setReferenceItems(items);
      const names = (type: string) => items.filter((item) => item.type === type).map((item) => item.name);
      setOrigins(names('VEHICLE_ORIGIN')); setPurchaseConditions(items.filter(item => item.type === 'PURCHASE_CONDITION' && item.status === 'HOAT_DONG').map(item => item.name));
      setSuppliers(names('SUPPLIER')); setCompanyOwners(names('COMPANY_OWNER'));
      setRentalContractorCount(names('RENTAL_CONTRACTOR').length);
    } catch (err) {
      setFormError('Không tải được danh mục tham chiếu. Vui lòng thử lại.');
    }
  };

  const deactivateEditing = async (operation: () => Promise<unknown>, close: () => void, reload: () => Promise<void>) => {
    if (!canEdit || readOnly || saving) return;
    setSaving(true); setFormError('');
    try { await operation(); close(); await reload(); }
    catch (error: any) { setFormError(error.response?.data?.message || 'Không ngưng hoạt động được danh mục.'); }
    finally { setSaving(false); }
  };

  const deleteReference = async (target: CatalogTab, name: string) => {
    if (!canDeleteReference) return;
    const item = referenceItems.find((row) => row.type === REFERENCE_TYPES[target] && row.name === name);
    if (!item || !window.confirm(`Xóa "${name}"?`)) return;
    try {
      await apiClient.delete('/catalogs/' + item.id);
      await loadFilterOptions();
    } catch (error: any) { setFormError(error.response?.data?.message || 'Không cập nhật được danh mục.'); }
  };

  const loadCatalog = () => {
    void loadTypes();
    if (viewTypesOnly) return;
    void loadManufacturers();
    void loadModels();
    void loadFilterOptions();
  };
  useEffect(loadCatalog, [viewTypesOnly]);

  // --------------------------------------------------------------------------
  // ACTIONS: MERGE CATALOG ITEMS
  // --------------------------------------------------------------------------
  const handleAutoDetectDuplicates = () => {
    let currentNames: string[] = [];
    if (activeTab === 'units') currentNames = units;
    else if (activeTab === 'locations') currentNames = locations;
    else if (activeTab === 'purchaseConditions') currentNames = purchaseConditions;
    else if (activeTab === 'suppliers') currentNames = suppliers;
    else if (activeTab === 'manufacturers') currentNames = manufacturers.map((m) => m.name);
    else if (activeTab === 'models') currentNames = models.map((m) => m.name);
    else if (activeTab === 'types') currentNames = types.map((t) => t.name);
    else if (activeTab === 'origins') currentNames = origins;

    // Group names by normalized lowercase
    const groups = new Map<string, string[]>();
    currentNames.forEach((name) => {
      const key = normalizeMasterDataKey(name);
      const list = groups.get(key) || [];
      list.push(name);
      groups.set(key, list);
    });

    const dupGroup = Array.from(groups.values()).find((list) => list.length > 1);
    if (dupGroup && dupGroup.length > 1) {
      setSelectedItems(dupGroup);
      setMergeTargetName(dupGroup[0]);
      setShowMergeModal(true);
    } else {
      alert('Không phát hiện mục trùng lặp tên / viết hoa thường trong danh mục này.');
    }
  };

  const handleExecuteMerge = async () => {
    if (!isCatalogAdmin(user)) return;
    if (selectedItems.length < 2) {
      alert('Vui lòng chọn ít nhất 2 mục để gộp.');
      return;
    }
    if (!mergeTargetName.trim()) {
      alert('Vui lòng chọn hoặc nhập tên chuẩn duy nhất.');
      return;
    }

    const target = mergeTargetName.trim();
    const isConfirmed = window.confirm(
      `XÁC NHẬN GỘP DỮ LIỆU:\n\nBạn có chắc chắn muốn gộp ${selectedItems.length} mục đã chọn:\n${selectedItems.map((s) => ` • ${s}`).join('\n')}\n\nthành 1 tên chuẩn duy nhất: "${target}" không?\n\nHành động này sẽ cập nhật toàn bộ hồ sơ xe và dữ liệu liên quan!`
    );
    if (!isConfirmed) return;

    setMerging(true);
    try {
      const sources = selectedItems.filter((s) => s !== target);

      const result = await apiService.mergeCatalogItems({
        catalogType: activeTab,
        sourceNames: selectedItems,
        targetName: target,
      });

      const updateList = (list: string[]) => {
        const filtered = list.filter((item) => !sources.includes(item));
        return filtered.includes(target) ? filtered : [target, ...filtered];
      };

      if (activeTab === 'units') setUnits(updateList);
      else if (activeTab === 'locations') setLocations(updateList);
      else if (activeTab === 'purchaseConditions') setPurchaseConditions(updateList);
      else if (activeTab === 'suppliers') {
        setSuppliers(updateList);
        setCompanyOwners(updateList);
      }

      await loadTypes();
      await loadManufacturers();
      await loadModels();
      await loadFilterOptions();

      setSelectedItems([]);
      setShowMergeModal(false);
      alert(`Gộp thành công! Đã chuyển đổi ${result.updatedVehicles} hồ sơ xe liên quan về tên chuẩn "${target}".`);
    } catch (err) {
      console.error(err);
      alert('Lỗi khi thực hiện gộp danh mục.');
    } finally {
      setMerging(false);
    }
  };

  useEffect(() => {
    const refresh = () => {
      loadCatalog();
      setSelectedItems([]);
      void apiClient.get('/catalogs', { params: { type: 'VEHICLE_GROUP' } }).then(response => setGroupCatalog(response.data?.data || response.data)).catch(() => setFormError('Không tải được danh mục nhóm xe.'));
    };
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [viewTypesOnly]);

  // --------------------------------------------------------------------------
  // ACTIONS: TYPE
  // --------------------------------------------------------------------------
  const handleSaveType = async () => {
    if (!(editingType ? canEdit : canCreate) || readOnly || saving) return;
    if (!typeForm.code.trim() || !typeForm.name.trim() || (!editingType && !typeForm.category)) {
      setFormError('Mã, tên và phân loại nghiệp vụ là bắt buộc.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const payload = {
        allowedWorkIds: typeForm.allowedWorkIds,
        code: typeForm.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
        name: typeForm.name.trim(),
        assetGroup: typeForm.assetGroup,
        ...(typeForm.category.startsWith('IMPLEMENT:') ? { implementCategory: typeForm.category.slice(10) } : typeForm.category ? { category: typeForm.category } : {}),
        ...(!typeForm.category.startsWith('IMPLEMENT:') ? { defaultMaintenanceHours: Number(typeForm.defaultMaintenanceHours) } : {}),
        defaultFuelQuotaRate: typeForm.defaultFuelQuotaRate !== '' ? Number(typeForm.defaultFuelQuotaRate) : null,
        defaultFuelQuotaUnit: typeForm.defaultFuelQuotaRate !== '' ? typeForm.defaultFuelQuotaUnit : null,
        ...(typeForm.description.trim() ? { description: typeForm.description.trim() } : {}),
        active: editingType?.active ?? true,
      };

      if (editingType) {
        await apiService.updateVehicleType(editingType.id, payload);
      } else {
        await apiService.createVehicleType({ ...payload, isAssignable: !['THIET_BI_PHU_TRO', 'TAI_SAN_KHAC'].includes(payload.assetGroup) });
      }
      setShowAddTypeModal(false);
      setReadOnly(false);
      setEditingType(null);
      setTypeForm({ ...EMPTY_TYPE_FORM, assetGroup: assetGroupFilter === 'ALL' ? EMPTY_TYPE_FORM.assetGroup : assetGroupFilter });
      await loadTypes();
    } catch (err) {
      console.error(err);
      setFormError('Không thể lưu chủng loại. Kiểm tra mã không bị trùng lặp.');
    } finally {
      setSaving(false);
    }
  };

  const handleMoveTypeGroup = async () => {
    if (!movingType || !canEdit || movingGroup || !moveTargetGroup || moveTargetGroup === movingType.assetGroup) return;
    setMovingGroup(true);
    try {
      await apiService.updateVehicleType(movingType.id, {
        assetGroup: moveTargetGroup,
        ...(movingSummary ? {} : { linkedAssetMove: 'ALL_LINKED' }),
      });
      setMovingType(null);
      await loadTypes();
    } catch (error) {
      const apiError = error as { response?: { data?: { message?: string } } };
      alert(apiError.response?.data?.message || 'Không thể điều chuyển nhóm loại xe.');
    } finally {
      setMovingGroup(false);
    }
  };

  // --------------------------------------------------------------------------
  // ACTIONS: MANUFACTURER
  // --------------------------------------------------------------------------
  const handleSaveManufacturer = async () => {
    if (!canEdit || readOnly) return;
    if (!mfForm.name.trim()) {
      setFormError('Tên thương hiệu / hãng sản xuất là bắt buộc.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      if (editingMf) {
        await apiService.updateManufacturer(editingMf.id, {
          active: editingMf.active ?? true,
          name: mfForm.name.trim(),
          countryName: mfForm.countryName,
          countryCode: mfForm.countryCode,
        });
      } else {
        await apiService.createManufacturer({
          name: mfForm.name.trim(),
          countryName: mfForm.countryName,
          countryCode: mfForm.countryCode,
        });
      }
      setShowAddMfModal(false);
      setReadOnly(false);
                    setEditingMf(null);
      setMfForm(EMPTY_MANUFACTURER_FORM);
      await loadManufacturers();
    } catch (err) {
      console.error(err);
      setFormError('Lỗi khi lưu hãng sản xuất. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteManufacturer = async (id: number, name: string) => {
    if (!window.confirm(`Xác nhận xóa hãng sản xuất "${name}" khỏi danh mục?`)) return;
    try {
      await apiService.deleteManufacturer(id);
      await loadManufacturers();
    } catch (err) {
      alert('Không thể xóa hãng đang có xe hoặc model liên kết.');
    }
  };

  // --------------------------------------------------------------------------
  // ACTIONS: MODEL
  // --------------------------------------------------------------------------
  const handleSaveModel = async () => {
    if (!canEdit || readOnly) return;
    if (!modelForm.name.trim() || !modelForm.manufacturerId) {
      setFormError('Vui lòng nhập tên Model và chọn Hãng sản xuất.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      if (editingModel) {
        await apiService.updateModel(editingModel.id, {
          active: editingModel.active ?? true,
          name: modelForm.name.trim(),
          manufacturerId: modelForm.manufacturerId,
          categoryHint: modelForm.categoryHint || undefined,
        });
      } else {
        await apiService.createModel({
          name: modelForm.name.trim(),
          manufacturerId: modelForm.manufacturerId,
          categoryHint: modelForm.categoryHint || undefined,
        });
      }
      setShowAddModelModal(false);
      setReadOnly(false);
                    setEditingModel(null);
      setModelForm(EMPTY_MODEL_FORM);
      await loadModels();
    } catch (err) {
      console.error(err);
      setFormError('Lỗi khi lưu model. Model có thể đã tồn tại.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteModel = async (id: number, name: string) => {
    if (!window.confirm(`Xác nhận xóa model "${name}" khỏi danh mục?`)) return;
    try {
      await apiService.deleteModel(id);
      await loadModels();
    } catch (err) {
      alert('Không thể xóa model đang gắn với hồ sơ xe.');
    }
  };

  // --------------------------------------------------------------------------
  // ACTIONS: GENERIC SIMPLE CATALOG (Units, Locations, Conditions, Suppliers)
  // --------------------------------------------------------------------------
  const openSimpleAddModal = (target: CatalogTab, title: string) => {
    setReadOnly(false);
    setSimpleTarget(target);
    setSimpleModalTitle(title);
    setEditingSimpleItem(null);
    setSimpleForm(EMPTY_SIMPLE_FORM);
    setFormError('');
    setShowSimpleAddModal(true);
  };

  const openSimpleEditModal = (target: CatalogTab, title: string, oldName: string) => {
    setSimpleTarget(target);
    setSimpleModalTitle(title);
    setEditingSimpleItem({ target, name: oldName });
    const existing = referenceItems.find((item) => item.type === REFERENCE_TYPES[target] && item.name === oldName);
    setSimpleForm({ code: existing ? catalogDisplayCode(existing) : '', name: oldName, description: existing?.description || '', status: existing?.status || 'HOAT_DONG' });
    setFormError('');
    setShowSimpleAddModal(true);
  };

  const handleSaveSimpleItem = async () => {
    if (!canEdit || readOnly || saving) return;
    const name = simpleForm.name.trim();
    const type = REFERENCE_TYPES[simpleTarget];
    if (!name || !type) { setFormError('Vui lòng nhập tên danh mục.'); return; }
    const existing = referenceItems.find((item) => item.type === type && item.name === editingSimpleItem?.name);
    setSaving(true); setFormError('');
    try {
      const id = existing?.id || crypto.randomUUID();
      const code = simpleForm.code.trim();
      if (!code) { setFormError('Vui lòng nhập mã danh mục.'); return; }
      const payload = { ...existing, id, type, code: existing?.code ?? code, name,
        description: simpleForm.description, status: simpleForm.status };
      if (existing) {
        await apiClient.put('/catalogs/' + id, { ...payload, metadataJson: { ...existing.metadataJson, displayCode: code } });
      } else await apiClient.post('/catalogs', payload);
      await loadFilterOptions();
      setShowSimpleAddModal(false); setEditingSimpleItem(null); setSimpleForm(EMPTY_SIMPLE_FORM);
    } catch (error: any) { setFormError(error.response?.data?.message || 'Không lưu được danh mục.'); }
    finally { setSaving(false); }
  };

  const handleDeleteSimpleItem = (target: CatalogTab, val: string) => void deleteReference(target, val);

  // --------------------------------------------------------------------------
  // FILTERED DATA FOR TABLES
  // --------------------------------------------------------------------------
  const filteredTypes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTypes.filter((item) => {
      const matchSearch = !q || catalogDisplayCode(item.catalog ?? item,'VEHICLE_TYPE').toLowerCase().includes(q) || item.code.toLowerCase().includes(q) || item.name.toLowerCase().includes(q);
      const matchGroup = assetGroupFilter === 'ALL' || item.assetGroup === assetGroupFilter;
      const matchStatus = typeStatusFilter === 'ALL' || (typeStatusFilter === 'ACTIVE' ? item.active : !item.active);
      return matchSearch && matchGroup && matchStatus;
    });
  }, [allTypes, search, assetGroupFilter, typeStatusFilter]);

  const filteredManufacturers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return manufacturers.filter((item) => {
      return !q || catalogDisplayCode(item,'MANUFACTURER').toLowerCase().includes(q) || item.name.toLowerCase().includes(q) || (item.countryName || '').toLowerCase().includes(q);
    });
  }, [manufacturers, search]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((item) => {
      const matchSearch = !q || catalogDisplayCode(item,'MODEL').toLowerCase().includes(q) || item.name.toLowerCase().includes(q) || (item.manufacturerName || '').toLowerCase().includes(q);
      const matchMf = selectedMfFilter === 'ALL' || String(item.manufacturerId) === selectedMfFilter;
      const matchStatus = modelStatusFilter === 'ALL' || (modelStatusFilter === 'ACTIVE' ? item.active : !item.active);
      return matchSearch && matchMf && matchStatus;
    });
  }, [models, search, selectedMfFilter, modelStatusFilter]);

  const countryStats = useMemo(() => {
    const map = new Map<string, { code: string; mfCount: number; vehicleCount: number }>();
    origins.forEach((name) => {
      const country = manufacturers.find((item) => item.countryName === name);
      map.set(name, { code: country?.countryCode || '—', mfCount: 0, vehicleCount: 0 });
    });
    manufacturers.forEach((mf) => {
      if (!mf.countryName) return;
      const country = mf.countryName || 'Chưa xác định';
      const existing = map.get(country) || { code: mf.countryCode || '—', mfCount: 0, vehicleCount: 0 };
      existing.mfCount += 1;
      existing.vehicleCount += mf.vehicleCount;
      map.set(country, existing);
    });
    return Array.from(map.entries()).map(([name, stat]) => ({
      ...referenceItems.find((item) => item.type === 'VEHICLE_ORIGIN' && item.name === name),
      name,
      code: stat.code,
      displayCode: catalogDisplayCode(referenceItems.find(item => item.type === 'VEHICLE_ORIGIN' && item.name === name) ?? {}) || stat.code,
      mfCount: stat.mfCount,
      vehicleCount: stat.vehicleCount,
    })).sort((a, b) => b.vehicleCount - a.vehicleCount);
  }, [manufacturers, origins, referenceItems]);

  const unitRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units
      .filter((u) => !q || u.toLowerCase().includes(q))
      .map((u) => ({ name: u }));
  }, [units, search]);

  const filteredLocationItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const activeKlh = selectedLocationKlh !== 'ALL' ? selectedLocationKlh : (globalKLH !== 'ALL' ? globalKLH : 'ALL');

    return masterLocations.filter((item) => {
      const matchSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (complexNames.get(item.complexCode) || item.complexName || item.complexCode).toLowerCase().includes(q) ||
        (item.regionName && item.regionName.toLowerCase().includes(q)) ||
        (item.address && item.address.toLowerCase().includes(q));

      const matchKlh = !activeKlh || activeKlh === 'ALL' || item.complexCode === activeKlh;
      return matchSearch && matchKlh;
    });
  }, [masterLocations, search, selectedLocationKlh, globalKLH, complexNames]);

  const locationRows = useMemo(() => {
    return filteredLocationItems.map((l) => ({ name: l.name }));
  }, [filteredLocationItems]);

  const conditionRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchaseConditions
      .map((c) => ({ ...referenceItems.find((item) => item.type === REFERENCE_TYPES.purchaseConditions && item.name === c), name: c }))
      .filter(row => !q || row.name.toLowerCase().includes(q) || catalogDisplayCode(row).toLowerCase().includes(q));
  }, [purchaseConditions, search, referenceItems]);

  const supplierRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers
      .map((s) => ({ ...referenceItems.find((item) => item.type === REFERENCE_TYPES.suppliers && item.name === s), name: s }))
      .filter(row => !q || row.name.toLowerCase().includes(q) || catalogDisplayCode(row).toLowerCase().includes(q));
  }, [suppliers, search, referenceItems]);

  const companyOwnerRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companyOwners
      .map((o) => ({ ...referenceItems.find((item) => item.type === REFERENCE_TYPES.companyOwners && item.name === o), name: o }))
      .filter(row => !q || row.name.toLowerCase().includes(q) || catalogDisplayCode(row).toLowerCase().includes(q));
  }, [companyOwners, search, referenceItems]);

  // --------------------------------------------------------------------------
  // COLUMNS DEFINITIONS WITH CHECKBOX MULTI-SELECT
  // --------------------------------------------------------------------------
  const closeCatalogTypeModal = () => {
    setShowAddTypeModal(false);
    setEditingType(null);
    setReadOnly(false);
    setFormError('');
  };

  const catalogTypeFooter = (
    <>
      <Button variant="outline" size="sm" onClick={closeCatalogTypeModal}>{readOnly ? 'Đóng' : 'Hủy'}</Button>
      {!readOnly && (editingType ? canEdit : canCreate) && <Button size="sm" disabled={saving} onClick={() => void handleSaveType()}>
        {saving ? 'Đang lưu...' : editingType ? 'Cập nhật chủng loại' : 'Lưu chủng loại'}
      </Button>}
      {!readOnly && canEdit && editingType?.active && (
        <Button variant="outline" size="sm" disabled={saving} onClick={() => {
          if (editingType) {
            void deactivateEditing(() => apiClient.post(`/vehicle-types/${editingType.id}/deactivate`), closeCatalogTypeModal, loadTypes);
          }
        }}>Ngưng hoạt động</Button>
      )}
    </>
  );

  const typeColumns: Column<VehicleTypeMaster>[] = [
    {
      key: 'select',
      title: (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={filteredTypes.some(row => row.vehicleType) && filteredTypes.filter(row => row.vehicleType).every((r) => selectedItems.includes(r.name))}
          onChange={(e) => {
            if (e.target.checked) setSelectedItems(filteredTypes.filter(row => row.vehicleType).map((r) => r.name));
            else setSelectedItems([]);
          }}
        />
      ),
      width: '40px',
      align: 'center',
      render: (item) => (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={selectedItems.includes(item.name)}
          onChange={() => toggleSelectItem(item.name)}
        />
      ),
    },
    {
      key: 'code',
      title: 'Mã chủng loại',
      sortable: true,
      render: (item) => (
        <div>
          <div className="font-bold text-slate-900 font-mono text-xs">{catalogDisplayCode(item,'VEHICLE_TYPE')}</div>
        </div>
      ),
    },
    {
      key: 'name',
      title: 'Tên chủng loại xe & MMTB',
      sortable: true,
      render: (item) => <span className="font-bold text-slate-900 text-xs">{item.name}</span>,
    },
    {
      key: 'assetGroup',
      title: 'Nhóm Xe/MMTB',
      sortable: true,
      render: (item) => (
        <div className="flex flex-col items-start gap-1">
          <span className="text-xs text-slate-700">{GROUP_LABELS[item.assetGroup] || item.assetGroup || 'Chưa phân nhóm'}</span>
          <button
            type="button"
            disabled={!canEdit || movingGroup}
            className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={`Điều chuyển nhóm cho ${item.name}`}
            onClick={(event) => {
              event.stopPropagation();
              setMovingType(item);
              setMoveTargetGroup('');
            }}
          >
            <ArrowRightLeft className="h-3 w-3" /> Điều chuyển nhóm
          </button>
        </div>
      ),
    },
    {
      key: 'description',
      title: 'Mô tả / Ghi chú',
      render: (item) => <div className="max-w-[320px] whitespace-normal text-xs text-slate-600">{item.description || '—'}</div>,
    },
    {
      key: 'defaultMaintenanceHours',
      title: 'Định mức kỹ thuật',
      align: 'right',
      render: (item) => item.implementCategory ? 'Theo hồ sơ và định mức áp dụng' : (
        <div className="text-right text-xs">
          <div className="font-mono font-semibold text-slate-900">
            {item.defaultMaintenanceHours}h / bảo dưỡng
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500 font-mono">
            Định mức dầu: {item.defaultFuelQuotaRate ?? '—'} {item.defaultFuelQuotaUnit ? FUEL_UNIT_LABELS[item.defaultFuelQuotaUnit] : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      title: 'Trạng thái',
      align: 'center',
      width: '120px',
      render: (item) => renderMasterDataStatusBadge(item.active),
    },
    {
      key: 'user',
      title: 'User',
      align: 'center',
      width: '70px',
      render: (item) => (
        <AuditUserPopover
          createdDate={(item as any).createdDate || (item as any).createdAt || "—"}
          createdUser={(item as any).createdUser || "—"}
          updatedDate={(item as any).updatedAt || (item as any).updatedDate || "—"}
          updatedUser={(item as any).updatedUser || "—"}
          title={`Xem thông tin tạo/sửa của ${item.name}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      align: 'center',
      width: '110px',
      render: (item) => (
        <TableRowActions
          disabledEdit={!canEdit}
          onView={() => {
            setReadOnly(true);
            setEditingType(item);
            setTypeForm({
              allowedWorkIds: (item.allowedWorkItems || []).map(job => job.id),
              code: item.code,
              name: item.name,
              assetGroup: item.assetGroup || 'MAY_CONG_TRINH',
              category: item.implementCategory ? `IMPLEMENT:${item.implementCategory}` : item.category || '',
              defaultMaintenanceHours: String(item.defaultMaintenanceHours || 250),
              defaultFuelQuotaRate: item.defaultFuelQuotaRate != null ? String(item.defaultFuelQuotaRate) : '',
              defaultFuelQuotaUnit: item.defaultFuelQuotaUnit || 'L_PER_HOUR',
              description: item.description || '',
            });
            setShowAddTypeModal(true);
          }}
          onEdit={() => {
            setReadOnly(false);
            setEditingType(item);
            setTypeForm({
              allowedWorkIds: (item.allowedWorkItems || []).map(job => job.id),
              code: item.code,
              name: item.name,
              assetGroup: item.assetGroup || 'MAY_CONG_TRINH',
              category: item.implementCategory ? `IMPLEMENT:${item.implementCategory}` : item.category || '',
              defaultMaintenanceHours: String(item.defaultMaintenanceHours || 250),
              defaultFuelQuotaRate: item.defaultFuelQuotaRate != null ? String(item.defaultFuelQuotaRate) : '',
              defaultFuelQuotaUnit: item.defaultFuelQuotaUnit || 'L_PER_HOUR',
              description: item.description || '',
            });
            setShowAddTypeModal(true);
          }}
          onDelete={() => {
            if (window.confirm('Xóa chủng loại "' + item.name + '"?')) void apiClient.delete('/vehicle-types/' + item.id).then(loadTypes).catch((error) => alert(error.response?.data?.message || 'Không thể xóa chủng loại đang sử dụng.'));
          }}
          viewTitle="Xem chi tiết chủng loại"
          editTitle="Sửa thông tin chủng loại"
          deleteTitle="Xóa chủng loại"
          requireAdminToDelete={false}
          disabledDelete={!canDeleteReference}
        />
      ),
    },
  ];

  const unifiedTypeColumns: Column<UnifiedVehicleType>[] = typeColumns.flatMap(column => [
    ...(column.key === 'status' ? [{ key: 'assetCount', title: 'Số hồ sơ', render: (row: UnifiedVehicleType) => row.assetCount ?? row.equipmentCount ?? 0 }] : []),
    {
    ...column,
    primaryRender: undefined,
    render: row => {
      if (row.vehicleType) return column.render ? column.render(row.vehicleType) : row[column.key] ?? '—';
      const item = row.catalog!;
      switch (column.key) {
        case 'select': return '—';
        case 'code': return catalogDisplayCode(item);
        case 'assetGroup': return <div className="space-y-1"><span>{GROUP_LABELS[row.assetGroup || ''] || 'Chưa phân nhóm'}</span>{canEdit && <button type="button" className="block text-[10px] font-semibold text-blue-700" onClick={() => setEquipmentEditor({ item, readOnly: false })}>Điều chuyển nhóm</button>}</div>;
        case 'defaultMaintenanceHours': return 'Theo hồ sơ và định mức áp dụng';
        case 'status': return renderMasterDataStatusBadge(row.active);
        case 'user': return <AuditUserPopover createdDate={item.createdDate || item.createdAt || '—'} createdUser={item.createdUser || '—'} updatedDate={item.updatedDate || '—'} updatedUser={item.updatedUser || '—'} />;
        case 'actions': return <TableRowActions requireAdminToDelete={false} disabledDelete={!canDeleteReference} disabledEdit={!canEdit} onView={() => setEquipmentEditor({ item, readOnly: true })} onEdit={() => setEquipmentEditor({ item, readOnly: false })} onDelete={() => { if (window.confirm(`Xóa chủng loại “${item.name}”?`)) void apiClient.delete(`/catalogs/${item.id}`).then(loadTypes).catch(error => setFormError(error.response?.data?.message || 'Không thể xóa chủng loại đang sử dụng.')); }} />;
        default: return row[column.key] ?? '—';
      }
    },
  }]);

  // Xuất file CSV cho tab hiện tại
  const handleExportCSV = () => {
    let headers: string[] = [];
    let rows: (string | number)[][] = [];
    let filename = `danh-muc-xe-${activeTab}-${new Date().toISOString().slice(0, 10)}.csv`;

    if (activeTab === 'types') {
      headers = ['STT', 'Mã chủng loại', 'Tên chủng loại', 'Phân nhóm tài sản', 'Nhóm phương tiện', 'Bảo dưỡng định kỳ', 'Định mức dầu khoán', 'Đơn vị tính', 'Số thiết bị'];
      rows = filteredTypes.map((t, idx) => [
        idx + 1,
        t.code,
        t.name,
        GROUP_LABELS[t.assetGroup] || t.assetGroup,
        t.category || '',
        t.defaultMaintenanceHours ? `${t.defaultMaintenanceHours} giờ` : '',
        t.defaultFuelQuotaRate ?? '',
        FUEL_UNIT_LABELS[t.defaultFuelQuotaUnit] || t.defaultFuelQuotaUnit,
        t.equipmentCount ?? '',
      ]);
    } else if (activeTab === 'manufacturers') {
      headers = ['STT', 'Tên Hãng / Thương hiệu', 'Quốc gia / Xuất xứ', 'Mã QG', 'Số lượng Model', 'Số xe sử dụng'];
      rows = filteredManufacturers.map((m, idx) => [
        idx + 1,
        m.name,
        m.countryName || '',
        m.countryCode || '',
        m.modelCount,
        m.vehicleCount,
      ]);
    } else if (activeTab === 'models') {
      headers = ['STT', 'Tên Model', 'Hãng sản xuất', 'Xuất xứ Hãng', 'Số xe sử dụng'];
      rows = filteredModels.map((m, idx) => [
        idx + 1,
        m.name,
        m.manufacturerName || '',
        m.countryName || '',
        m.vehicleCount,
      ]);
    } else if (activeTab === 'origins') {
      headers = ['STT', 'Tên Quốc gia / Xuất xứ', 'Mã Quốc gia', 'Số Hãng sản xuất', 'Tổng số MMTB nhập khẩu'];
      rows = countryStats.map((c, idx) => [
        idx + 1,
        c.name,
        c.code,
        c.mfCount,
        c.vehicleCount,
      ]);
    } else if (activeTab === 'units') {
      headers = ['STT', 'Tên Xí nghiệp / Đơn vị'];
      rows = unitRows.map((u, idx) => [idx + 1, u.name]);
    } else if (activeTab === 'managementAreas') {
      headers = ['STT', 'Mã khu vực', 'Tên khu vực quản lý', 'Cụm vùng / Địa bàn', 'Khu liên hợp', 'Đội trưởng / Phụ trách', 'Số điện thoại', 'Bãi xe / Nơi tập kết', 'Số xe trực thuộc'];
      rows = filteredManagementAreas.map((a, idx) => [
        idx + 1,
        a.code,
        a.name,
        a.region,
        a.complexName,
        a.headOfficer || '',
        a.phone || '',
        a.depotLocation || '',
        a.assignedVehiclesCount || 0,
      ]);
    } else if (activeTab === 'locations') {
      headers = ['STT', 'Tên Bãi / Nơi tập kết', 'Khu liên hợp', 'Khu vực / Nông trường', 'Địa chỉ / Vị trí'];
      rows = filteredLocationItems.map((l, idx) => [
        idx + 1,
        l.name,
        l.complexName,
        l.regionName || '',
        l.address || '',
      ]);
    } else if (activeTab === 'cgManagers') {
      headers = ['STT', 'Mã NS', 'Họ & Tên NS Quản lý', 'Xí nghiệp trực thuộc', 'Khu vực quản lý', 'Số điện thoại', 'Địa chỉ / Bãi xe / Lô', 'Nhiệm vụ'];
      rows = filteredCgManagers.map((c, idx) => [
        idx + 1,
        c.id,
        c.managerName,
        c.enterpriseName || c.unitName,
        c.managementArea || 'Khu vực Daun Penh (DP)',
        c.phone,
        c.location,
        c.roleScope || 'Quản lý toàn bộ xe, tài xế & Lập lệnh điều xe',
      ]);
    } else if (activeTab === 'purchaseConditions') {
      headers = ['STT', 'Tình trạng mua xe'];
      rows = conditionRows.map((p, idx) => [idx + 1, p.name]);
    } else if (activeTab === 'suppliers') {
      headers = ['STT', 'Nhà cung cấp'];
      rows = supplierRows.map((s, idx) => [idx + 1, s.name]);
    } else if (activeTab === 'companyOwners') {
      headers = ['STT', 'Pháp nhân sở hữu'];
      rows = companyOwnerRows.map((o, idx) => [idx + 1, o.name]);
    }

    if (rows.length === 0) return;

    const csvRows = [
      headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(','),
      ...rows.map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')),
    ];
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + csvRows.join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const mfColumns: Column<any>[] = [
    {
      key: 'select',
      title: (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={filteredManufacturers.length > 0 && filteredManufacturers.every((r) => selectedItems.includes(r.name))}
          onChange={(e) => {
            if (e.target.checked) setSelectedItems(filteredManufacturers.map((r) => r.name));
            else setSelectedItems([]);
          }}
        />
      ),
      width: '40px',
      align: 'center',
      render: (item) => (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={selectedItems.includes(item.name)}
          onChange={() => toggleSelectItem(item.name)}
        />
      ),
    },
    {
      key: 'name',
      title: 'Tên Hãng sản xuất / Thương hiệu',
      sortable: true,
      render: (item) => (
        <div>
          <div className="font-bold text-slate-900 text-xs">{item.name}</div>
          <div className="text-[10px] text-slate-500 font-mono">{catalogDisplayCode(item,'MANUFACTURER')}</div>
        </div>
      ),
    },
    {
      key: 'countryName',
      title: 'Quốc gia / Xuất xứ',
      sortable: true,
      render: (item) => (
        <span className="text-xs text-slate-800">
          {item.countryName || 'Chưa cập nhật'}
        </span>
      ),
    },
    {
      key: 'modelCount',
      title: 'Số lượng Model',
      align: 'center',
      sortable: true,
      width: '140px',
      render: (item) => (
        <button
          type="button"
          className="text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline cursor-pointer"
          onClick={() => {
            setSelectedMfFilter(String(item.id));
            handleTabChange('models');
          }}
          title={`Xem các model của hãng ${item.name}`}
        >
          {item.modelCount.toLocaleString('vi-VN')} model
        </button>
      ),
    },
    {
      key: 'vehicleCount',
      title: 'Số MMTB đang dùng',
      align: 'center',
      sortable: true,
      width: '140px',
      render: (item) => (
        <button
          type="button"
          className="text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline cursor-pointer"
          onClick={() => navigate(`/doi-xe/ho-so-xe?manufacturer=${encodeURIComponent(item.name)}`)}
          title={`Xem danh sách xe thuộc hãng ${item.name}`}
        >
          {item.vehicleCount.toLocaleString('vi-VN')} xe
        </button>
      ),
    },
    {
      key: 'status',
      title: 'Trạng thái',
      align: 'center',
      width: '120px',
      render: (item) => renderMasterDataStatusBadge((item as any).active ?? item.status),
    },
    {
      key: 'user',
      title: 'User',
      align: 'center',
      width: '70px',
      render: (item) => (
        <AuditUserPopover
          createdDate={(item as any).createdDate || (item as any).createdAt || "—"}
          createdUser={(item as any).createdUser || "—"}
          updatedDate={(item as any).updatedAt || (item as any).updatedDate || "—"}
          updatedUser={(item as any).updatedUser || "—"}
          title={`Xem thông tin tạo/sửa của ${item.name}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      align: 'center',
      width: '110px',
      render: (item) => (
        <TableRowActions
          disabledEdit={!canEdit}
          onView={() => {
            setReadOnly(true);
            setEditingMf(item);
            setMfForm({
              name: item.name,
              countryName: item.countryName || '',
              countryCode: item.countryCode || '',
            });
            setShowAddMfModal(true);
          }}
          onEdit={() => {
            setReadOnly(false);
            setEditingMf(item);
            setMfForm({
              name: item.name,
              countryName: item.countryName || '',
              countryCode: item.countryCode || '',
            });
            setShowAddMfModal(true);
          }}
          requireAdminToDelete={false} disabledDelete={!canDeleteReference}
          onDelete={() => void handleDeleteManufacturer(item.id, item.name)}
          viewTitle="Xem chi tiết hãng"
          editTitle="Sửa hãng"
          deleteTitle="Xóa hãng"
        />
      ),
    },
  ];

  const modelColumns: Column<any>[] = [
    {
      key: 'select',
      title: (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={filteredModels.length > 0 && filteredModels.every((r) => selectedItems.includes(r.name))}
          onChange={(e) => {
            if (e.target.checked) setSelectedItems(filteredModels.map((r) => r.name));
            else setSelectedItems([]);
          }}
        />
      ),
      width: '40px',
      align: 'center',
      render: (item) => (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={selectedItems.includes(item.name)}
          onChange={() => toggleSelectItem(item.name)}
        />
      ),
    },
    {
      key: 'name',
      title: 'Tên Model',
      sortable: true,
      render: (item) => (
        <div className="font-mono font-bold text-xs text-slate-900">
          {item.name}<div className="text-[10px] font-normal text-slate-500">{catalogDisplayCode(item,'MODEL')}</div>
        </div>
      ),
    },
    {
      key: 'manufacturerName',
      title: 'Hãng sản xuất',
      sortable: true,
      render: (item) => (
        <span className="text-xs font-semibold text-slate-800">
          {item.manufacturerName || '—'}
        </span>
      ),
    },
    {
      key: 'countryName',
      title: 'Xuất xứ Hãng',
      render: (item) => (
        <span className="text-xs text-slate-600">
          {item.countryName || '—'}
        </span>
      ),
    },
    {
      key: 'vehicleCount',
      title: 'Số xe sử dụng',
      align: 'center',
      sortable: true,
      width: '140px',
      render: (item) => (
        <button
          type="button"
          className="text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline cursor-pointer"
          onClick={() => navigate(`/doi-xe/ho-so-xe?model=${encodeURIComponent(item.name)}`)}
          title={`Xem danh sách xe model ${item.name}`}
        >
          {item.vehicleCount.toLocaleString('vi-VN')} xe
        </button>
      ),
    },
    {
      key: 'status',
      title: 'Trạng thái',
      align: 'center',
      width: '120px',
      render: (item) => renderMasterDataStatusBadge((item as any).active ?? item.status),
    },
    {
      key: 'user',
      title: 'User',
      align: 'center',
      width: '70px',
      render: (item) => (
        <AuditUserPopover
          createdDate={(item as any).createdDate || (item as any).createdAt || "—"}
          createdUser={(item as any).createdUser || "—"}
          updatedDate={(item as any).updatedAt || (item as any).updatedDate || "—"}
          updatedUser={(item as any).updatedUser || "—"}
          title={`Xem thông tin tạo/sửa của ${item.name}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      align: 'center',
      width: '110px',
      render: (item) => (
        <TableRowActions
          disabledEdit={!canEdit}
          onView={() => {
            setReadOnly(true);
            setEditingModel(item);
            setModelForm({
              name: item.name,
              manufacturerId: item.manufacturerId,
              categoryHint: item.categoryHint || '',
            });
            setShowAddModelModal(true);
          }}
          onEdit={() => {
            setReadOnly(false);
            setEditingModel(item);
            setModelForm({
              name: item.name,
              manufacturerId: item.manufacturerId,
              categoryHint: item.categoryHint || '',
            });
            setShowAddModelModal(true);
          }}
          requireAdminToDelete={false} disabledDelete={!canDeleteReference}
          onDelete={() => void handleDeleteModel(item.id, item.name)}
          viewTitle="Xem chi tiết model"
          editTitle="Sửa model"
          deleteTitle="Xóa model"
        />
      ),
    },
  ];

  const countryColumns: Column<any>[] = [
    {
      key: 'name',
      title: 'Tên Quốc gia / Xuất xứ',
      sortable: true,
      render: (item) => (
        <div className="text-xs">
          <span className="font-bold text-slate-900">{item.name}</span>
          <span className="font-mono text-[11px] text-slate-500 ml-1.5">({item.displayCode})</span>
        </div>
      ),
    },
    {
      key: 'mfCount',
      title: 'Số Hãng sản xuất',
      align: 'center',
      sortable: true,
      width: '140px',
      render: (item) => (
        <button
          type="button"
          className="text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline cursor-pointer"
          onClick={() => {
            handleTabChange('manufacturers');
            setSearch(item.name);
          }}
          title={`Xem các hãng sản xuất từ ${item.name}`}
        >
          {item.mfCount.toLocaleString('vi-VN')} thương hiệu
        </button>
      ),
    },
    {
      key: 'vehicleCount',
      title: 'Tổng số MMTB nhập khẩu',
      align: 'center',
      sortable: true,
      width: '150px',
      render: (item) => (
        <button
          type="button"
          className="text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline cursor-pointer"
          onClick={() => navigate(`/doi-xe/ho-so-xe?origin=${encodeURIComponent(item.name)}`)}
          title={`Xem danh sách xe xuất xứ ${item.name}`}
        >
          {item.vehicleCount.toLocaleString('vi-VN')} phương tiện
        </button>
      ),
    },
  ];

  const simpleColumns = (
    target: CatalogTab,
    currentRows: SimpleCatalogRow[],
  ): Column<SimpleCatalogRow>[] => [
    {
      key: 'select',
      title: (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={currentRows.length > 0 && currentRows.every((r) => selectedItems.includes(r.name))}
          onChange={(e) => {
            if (e.target.checked) setSelectedItems(currentRows.map((r) => r.name));
            else setSelectedItems([]);
          }}
        />
      ),
      width: '40px',
      align: 'center',
      render: (item) => (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={selectedItems.includes(item.name)}
          onChange={() => toggleSelectItem(item.name)}
        />
      ),
    },
    {
      key: 'name',
      title: 'Giá trị hiển thị trong danh mục',
      sortable: true,
      render: (item) => (
        <div><span className="font-bold text-xs text-slate-900">{item.name}</span>{item.id && REFERENCE_TYPES[target] && <small className="ml-2 font-mono">{catalogDisplayCode(item)}</small>}<p className="mt-1 text-xs text-slate-500">{(item as CatalogItem).description || ''}</p></div>
      ),
    },
    {
      key: 'status',
      title: 'Trạng thái',
      width: '120px',
      align: 'center',
      render: (item: SimpleCatalogRow) => target === 'origins' && !item.id ? <span className="text-xs text-slate-500">Chưa khai báo</span> : renderMasterDataStatusBadge(item?.status),
    },
    ...(target === 'locations' ? [{
      key: 'coordinates',
      title: 'Tọa độ / vùng xác nhận',
      width: '190px',
      render: (item: { name: string; lat?: number; lng?: number; geofenceRadiusM?: number }) => item.lat !== undefined && item.lng !== undefined
        ? <span className="font-mono text-[11px] text-slate-700">{item.lat.toFixed(6)}, {item.lng.toFixed(6)}<small className="block font-sans text-slate-400">Bán kính {item.geofenceRadiusM || 300} m</small></span>
        : <span className="text-[11px] font-medium text-slate-500">Chưa khai báo tọa độ</span>,
    }] : []),
    {
      key: 'user',
      title: 'User',
      align: 'center',
      width: '70px',
      render: (item: { name: string }) => (
        <AuditUserPopover
          createdDate={(item as any).createdDate || (item as any).createdAt || "—"}
          createdUser={(item as any).createdUser || "—"}
          updatedDate={(item as any).updatedAt || (item as any).updatedDate || "—"}
          updatedUser={(item as any).updatedUser || "—"}
          title={`Xem thông tin tạo/sửa của ${item.name}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      align: 'center',
      width: '110px',
      render: (item) => (
        <TableRowActions
          disabledEdit={!canEdit || (target === 'origins' && !item.id)}
          onView={() => {
            setReadOnly(true);
            const titles: Record<string, string> = {
              units: 'Đơn vị sử dụng',
              locations: 'Bãi / Nơi tập kết',
              purchaseConditions: 'Tình trạng mua sắm',
              suppliers: 'Nhà cung cấp',
              companyOwners: 'Pháp nhân sở hữu',
            };
            openSimpleEditModal(target, titles[target] || 'Xem danh mục', item.name);
          }}
          onEdit={() => {
            setReadOnly(false);
            const titles: Record<string, string> = {
              units: 'Chỉnh sửa Đơn vị sử dụng',
              locations: 'Chỉnh sửa Bãi / Nơi tập kết',
              purchaseConditions: 'Chỉnh sửa Tình trạng mua sắm',
              suppliers: 'Chỉnh sửa Nhà cung cấp',
              companyOwners: 'Chỉnh sửa Pháp nhân sở hữu',
            };
            openSimpleEditModal(target, titles[target] || 'Chỉnh sửa danh mục', item.name);
          }}
          requireAdminToDelete={false} disabledDelete={!canDeleteReference}
          onDelete={item.id ? () => handleDeleteSimpleItem(target, item.name) : undefined}
          viewTitle="Xem chi tiết"
          editTitle="Chỉnh sửa"
          deleteTitle="Xóa lựa chọn"
        />
      ),
    },
  ];

  const locationColumns: Column<MasterLocationItem>[] = [
    {
      key: 'select',
      title: (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={filteredLocationItems.length > 0 && filteredLocationItems.every((r) => selectedItems.includes(r.name))}
          onChange={(e) => {
            if (e.target.checked) setSelectedItems(filteredLocationItems.map((r) => r.name));
            else setSelectedItems([]);
          }}
        />
      ),
      width: '40px',
      align: 'center',
      render: (item) => (
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
          checked={selectedItems.includes(item.name)}
          onChange={() => toggleSelectItem(item.name)}
        />
      ),
    },
    {
      key: 'complexName',
      title: 'Khu liên hợp',
      sortable: true,
      width: '210px',
      render: (item) => (
        <span className="text-xs font-semibold text-slate-800">
          {complexNames.get(item.complexCode) || item.complexName || item.complexCode || '—'}
        </span>
      ),
    },
    {
      key: 'name',
      title: 'Tên Bãi / Nơi tập kết phương tiện',
      sortable: true,
      render: (item) => (
        <span className="font-bold text-xs text-slate-900">{item.name}</span>
      ),
    },
    {
      key: 'regionName',
      title: 'Khu vực / Nông trường / Xí nghiệp',
      sortable: true,
      render: (item) => (
        <div>
          <span className="font-semibold text-xs text-slate-700 block">{item.regionName || 'Khu trung tâm'}</span>
          {item.address && <span className="text-[10px] text-slate-500 block">{item.address}</span>}
        </div>
      ),
    },
    {
      key: 'status',
      title: 'Trạng thái',
      width: '120px',
      align: 'center',
      render: (item: any) => renderMasterDataStatusBadge(item?.status ?? item?.active),
    },
    {
      key: 'user',
      title: 'User',
      align: 'center',
      width: '70px',
      render: (item) => (
        <AuditUserPopover
          createdDate={(item as any).createdDate || (item as any).createdAt || "—"}
          createdUser={(item as any).createdUser || "—"}
          updatedDate={(item as any).updatedAt || (item as any).updatedDate || "—"}
          updatedUser={(item as any).updatedUser || "—"}
          title={`Xem thông tin tạo/sửa của ${item.name}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      align: 'center',
      width: '110px',
      render: (item) => (
        <TableRowActions
          disabledEdit={!canEdit}
          onView={() => openEditLocationModal(item)}
          onEdit={() => openEditLocationModal(item)}
          onDelete={() => handleDeleteLocation(item.name)}
          viewTitle="Xem chi tiết bãi tập kết"
          editTitle="Sửa bãi tập kết"
          deleteTitle="Xóa bãi tập kết"
        />
      ),
    },
  ];

  const filteredManagementAreas = useMemo(() => {
    return managementAreas.filter((a) => {
      const matchKlh = selectedLocationKlh === 'ALL' || a.complexCode === selectedLocationKlh;
      const matchRegion = selectedAreaRegion === 'ALL' || a.region.includes(selectedAreaRegion) || a.code.includes(selectedAreaRegion);
      if (!matchKlh || !matchRegion) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.region.toLowerCase().includes(q) ||
        (a.headOfficer && a.headOfficer.toLowerCase().includes(q)) ||
        (a.phone && a.phone.includes(q)) ||
        (a.depotLocation && a.depotLocation.toLowerCase().includes(q))
      );
    });
  }, [managementAreas, selectedLocationKlh, selectedAreaRegion, search]);

  const managementAreaColumns: Column<ManagementAreaItem>[] = [
    {
      key: 'code',
      title: 'MÃ KHU VỰC',
      width: '110px',
      align: 'center',
      render: (item) => <span className="font-mono text-xs font-semibold text-slate-800">{item.code}</span>,
    },
    {
      key: 'name',
      title: 'TÊN KHU VỰC QUẢN LÝ',
      sortable: true,
      render: (item) => (
        <div>
          <span className="font-extrabold text-xs text-slate-900">{item.name}</span>
          {item.description && <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">{item.description}</p>}
        </div>
      ),
    },
    {
      key: 'region',
      title: 'CỤM VÙNG / ĐỊA BÀN',
      sortable: true,
      render: (item) => (
        <span className="text-xs font-medium text-slate-800">
          {item.region}
        </span>
      ),
    },
    {
      key: 'headOfficer',
      title: 'ĐỘI TRƯỞNG / PHỤ TRÁCH',
      render: (item) => (
        <div>
          <span className="font-bold text-xs text-slate-900">{item.headOfficer || 'Chưa phân công'}</span>
          {item.phone && <span className="font-mono text-[10px] text-slate-500 block">{item.phone}</span>}
        </div>
      ),
    },
    {
      key: 'depotLocation',
      title: 'BÃI XE / NƠI TẬP KẾT',
      render: (item) => (
        <span className="text-xs text-slate-700 font-medium">{item.depotLocation || '—'}</span>
      ),
    },
    {
      key: 'assignedVehiclesCount',
      title: 'SỐ XE TRỰC THUỘC',
      align: 'center',
      width: '130px',
      render: (item) => (
        <span className="text-xs font-semibold text-slate-900">
          {item.assignedVehiclesCount || 0} xe
        </span>
      ),
    },
    {
      key: 'status',
      title: 'Trạng thái',
      align: 'center',
      width: '110px',
      render: (item) => renderMasterDataStatusBadge((item as any).active ?? item.status),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      align: 'center',
      width: '100px',
      render: (item) => (
        <TableRowActions
          disabledEdit={!canEdit}
          onView={() => openEditAreaModal(item)}
          onEdit={() => openEditAreaModal(item)}
          onDelete={() => handleDeleteArea(item.id, item.name)}
          viewTitle="Xem chi tiết khu vực"
          editTitle="Sửa khu vực"
          deleteTitle="Xóa khu vực"
        />
      ),
    },
  ];

  const filteredCgManagers = useMemo(() => {
    return cgManagers.filter((m) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        m.unitName.toLowerCase().includes(q) ||
        (m.enterpriseName && m.enterpriseName.toLowerCase().includes(q)) ||
        (m.managementArea && m.managementArea.toLowerCase().includes(q)) ||
        m.managerName.toLowerCase().includes(q) ||
        m.phone.includes(q) ||
        m.location.toLowerCase().includes(q) ||
        m.klhCode?.toLowerCase().includes(q)
      );
    });
  }, [cgManagers, search]);

  const cgManagerColumns: Column<CGManagerItem>[] = [
    {
      key: 'id',
      title: 'MÃ NS',
      width: '85px',
      align: 'center',
      render: (item) => <span className="text-xs font-mono font-bold text-slate-600">{item.id}</span>,
    },
    {
      key: 'managerName',
      title: 'HỌ & TÊN NS QUẢN LÝ',
      sortable: true,
      render: (item) => (
        <div>
          <span className="font-extrabold text-xs text-slate-900">{item.managerName || '—'}</span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            Quản lý xe, tài xế & Lập lệnh điều xe
          </span>
        </div>
      ),
    },
    {
      key: 'enterpriseName',
      title: 'XÍ NGHIỆP TRỰC THUỘC',
      sortable: true,
      render: (item) => (
        <span className="font-semibold text-xs text-slate-900">{item.enterpriseName || item.unitName}</span>
      ),
    },
    {
      key: 'managementArea',
      title: 'KHU VỰC QUẢN LÝ',
      sortable: true,
      render: (item) => (
        <span className="text-xs text-slate-800 font-medium">
          {item.managementArea || 'Khu vực Daun Penh (DP)'}
        </span>
      ),
    },
    {
      key: 'phone',
      title: 'SỐ ZALO / ĐIỆN THOẠI',
      render: (item) => (
        <span className="font-mono text-xs font-semibold text-slate-800">
          {item.phone || '—'}
        </span>
      ),
    },
    {
      key: 'location',
      title: 'ĐỊA CHỈ (BÃI XE / LÔ)',
      sortable: true,
      render: (item) => (
        <span className="text-xs text-slate-700 font-medium">{item.location || '—'}</span>
      ),
    },
    {
      key: 'klhCode',
      title: 'KLH',
      width: '110px',
      align: 'center',
      render: (item) => <span className="text-xs font-semibold text-slate-700">{complexNames.get(item.klhCode || '') || item.klhCode || '—'}</span>,
    },
    {
      key: 'status',
      title: 'Trạng thái',
      width: '110px',
      align: 'center',
      render: (item: any) => renderMasterDataStatusBadge(item?.status ?? item?.active),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      align: 'center',
      width: '90px',
      render: (item) => (
        <TableRowActions
          disabledEdit={!canEdit}
          onView={() => openEditCgManagerModal(item)}
          onEdit={() => openEditCgManagerModal(item)}
          onDelete={() => handleDeleteCgManager(item.id)}
          viewTitle="Xem chi tiết nhân sự"
          editTitle="Sửa nhân sự"
          deleteTitle="Xóa nhân sự"
        />
      ),
    },
  ];

  const listSearch = <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 placeholder:text-slate-400"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  activeTab === 'models'
                    ? 'Tìm kiếm model xe & MMTB...'
                    : activeTab === 'types'
                    ? 'Tìm kiếm chủng loại xe & MMTB...'
                    : 'Tìm kiếm trong danh mục...'
                }
              />
            </div>;
  const listFilters = activeTab === "types" ? <><div className="w-full">
                <SearchableSelect
                  className="w-full"
                  heightClass="h-9"
                  roundedClass="rounded-xl"
                  bgClass="bg-white"
                  emptyOptionLabel="Tất cả nhóm tài sản"
                  emptyValue="ALL"
                  value={assetGroupFilter}
                  onChange={(val) => { setAssetGroupFilter(val || 'ALL'); setSearchParams(val && val !== 'ALL' ? { tab: 'types', group: val } : { tab: 'types' }); }}
                  options={Object.entries(GROUP_LABELS).map(([k, v]) => ({ value: k, label: v }))}
                />
              </div>
<div className="w-full">
                <SearchableSelect
                  className="w-full"
                  heightClass="h-9"
                  roundedClass="rounded-xl"
                  bgClass="bg-white"
                  emptyOptionLabel="Tất cả trạng thái"
                  emptyValue="ALL"
                  value={typeStatusFilter}
                  onChange={(val) => setTypeStatusFilter(val || 'ALL')}
                  options={[
                    { value: 'ACTIVE', label: 'Còn hoạt động' },
                    { value: 'INACTIVE', label: 'Ngưng hoạt động' },
                  ]}
                />
              </div></> : activeTab === "models" ? <><div className="w-full">
                <SearchableSelect
                  className="w-full"
                  heightClass="h-9"
                  roundedClass="rounded-xl"
                  bgClass="bg-white"
                  emptyOptionLabel={`Tất cả hãng (${manufacturers.length})`}
                  emptyValue="ALL"
                  value={selectedMfFilter}
                  onChange={(val) => setSelectedMfFilter(val || 'ALL')}
                  options={manufacturers.map((mf) => ({
                    value: String(mf.id),
                    label: `${mf.name}${mf.countryName ? ` (${mf.countryName})` : ''}`,
                  }))}
                />
              </div>
<div className="w-full">
                <SearchableSelect
                  className="w-full"
                  heightClass="h-9"
                  roundedClass="rounded-xl"
                  bgClass="bg-white"
                  emptyOptionLabel="Tất cả trạng thái"
                  emptyValue="ALL"
                  value={modelStatusFilter}
                  onChange={(val) => setModelStatusFilter(val || 'ALL')}
                  options={[
                    { value: 'ACTIVE', label: 'Còn hoạt động' },
                    { value: 'INACTIVE', label: 'Ngưng hoạt động' },
                  ]}
                />
              </div></> : undefined;
  const listActions = <div className="w-full flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100/80">
            {/* Bên trái: Thông tin chọn / Badge */}
            <div className="flex items-center gap-2">
              {selectedItems.length > 0 ? (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                  Đã chọn {selectedItems.length} mục
                </span>
              ) : (
                <span className="text-xs font-semibold text-slate-500">
                  Danh mục đang xem: <b className="text-slate-800 font-bold">{
                    activeTab === 'types'
                      ? assetGroupFilter === 'ALL' ? `Tất cả ${allTypes.length} chủng loại Xe/MMTB` : GROUP_LABELS[assetGroupFilter] || assetGroupFilter
                      : activeTab === 'manufacturers'
                      ? 'Danh mục Hãng sản xuất'
                      : activeTab === 'models'
                      ? 'Danh mục Model xe & MMTB'
                      : activeTab === 'origins'
                      ? 'Danh mục Quốc gia xuất xứ'
                      : activeTab === 'purchaseConditions'
                      ? 'Danh mục Tình trạng mua sắm'
                      : activeTab === 'suppliers'
                      ? 'Danh mục Nhà cung cấp'
                      : activeTab === 'companyOwners'
                      ? 'Danh mục Pháp nhân sở hữu'
                      : 'Danh mục dùng chung'
                  }</b>
                </span>
              )}
            </div>

            {/* Bên phải: Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 ml-auto [&>.app-button]:h-9 [&>.app-button]:text-xs [&>.app-button]:font-semibold [&>.app-button]:rounded-xl [&>button]:h-9 [&>button]:text-xs [&>button]:font-semibold [&>button]:rounded-xl [&>a]:h-9 [&>a]:text-xs [&>a]:font-semibold [&>a]:rounded-xl">
              {!(reportCatalog && activeTab === 'types') && isCatalogAdmin(user) && selectedItems.length > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  className="h-9 text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 border-none shadow-sm animate-pulse cursor-pointer"
                  icon={<Combine className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setMergeTargetName(selectedItems[0] || '');
                    setShowMergeModal(true);
                  }}
                >
                  🔀 Gộp {selectedItems.length} mục đã chọn
                </Button>
              )}



              {!['types', 'manufacturers', 'models', 'implements', 'origins', 'purchaseConditions', 'suppliers', 'companyOwners'].includes(activeTab) && (              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs font-bold border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer shadow-xs"
                icon={<Download className="h-3.5 w-3.5" />}
                onClick={handleExportCSV}
              >
                Xuất file
              </Button>)}

              {!reportCatalog && canCreate && (activeTab === 'types') && (
                <Button
                  size="sm"
                  className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setReadOnly(false);
                    setEditingType(null);
                    setFormError('');
                    setTypeForm({ ...EMPTY_TYPE_FORM, assetGroup: assetGroupFilter === 'ALL' ? EMPTY_TYPE_FORM.assetGroup : assetGroupFilter });
                    setShowAddTypeModal(true);
                  }}
                >
                  Thêm chủng loại
                </Button>
              )}

              {canEdit && activeTab === 'manufacturers' && (
                <Button
                  size="sm"
                  className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setReadOnly(false);
                    setEditingMf(null);
                    setMfForm(EMPTY_MANUFACTURER_FORM);
                    setShowAddMfModal(true);
                  }}
                >
                  Thêm hãng sản xuất
                </Button>
              )}

              {canEdit && activeTab === 'models' && (
                <Button
                  size="sm"
                  className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setReadOnly(false);
                    setEditingModel(null);
                    setModelForm(EMPTY_MODEL_FORM);
                    setShowAddModelModal(true);
                  }}
                >
                  Thêm model MMTB
                </Button>
              )}

              {canEdit && activeTab === 'origins' && (
                <Button
                  size="sm"
                  className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => openSimpleAddModal('origins', 'Thêm Quốc gia xuất xứ')}
                >
                  Thêm quốc gia xuất xứ
                </Button>
              )}

              {canEdit && activeTab === 'purchaseConditions' && (
                <Button
                  size="sm"
                  className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => openSimpleAddModal('purchaseConditions', 'Thêm Tình trạng mua')}
                >
                  Thêm tình trạng mua
                </Button>
              )}

              {canEdit && activeTab === 'suppliers' && (
                <Button
                  size="sm"
                  className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => openSimpleAddModal('suppliers', 'Thêm Nhà cung cấp')}
                >
                  Thêm nhà cung cấp
                </Button>
              )}

              {canEdit && activeTab === 'companyOwners' && (
                <Button
                  size="sm"
                  className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => openSimpleAddModal('companyOwners', 'Thêm Pháp nhân sở hữu')}
                >
                  Thêm pháp nhân
                </Button>
              )}
              {activeTab === 'units' && (
                <Button size="sm" className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => openSimpleAddModal('units', 'Thêm Xí nghiệp / Đơn vị')}>
                  Thêm xí nghiệp
                </Button>
              )}
              {activeTab === 'managementAreas' && (
                <Button size="sm" className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => openAddAreaModal()}>
                  Thêm khu vực quản lý
                </Button>
              )}
              {activeTab === 'locations' && (
                <Button size="sm" className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => openAddLocationModal()}>
                  Thêm nơi tập kết
                </Button>
              )}
              {activeTab === 'cgManagers' && (
                <Button size="sm" className="h-9 text-xs font-bold bg-[#154E2C] hover:bg-[#103d22] text-[#B8D83D] cursor-pointer shadow-xs" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => openAddCgManagerModal()}>
                  Thêm NS quản lý
                </Button>
              )}
            </div>
          </div>;
  return (
    <div className="space-y-3.5">

      <div className="flex flex-wrap items-center justify-between gap-2">{!hideTitle && <h1 className="text-base sm:text-lg font-bold text-slate-900">Danh mục Loại Xe/MMTB</h1>}{!reportCatalog && <VehicleTypeExcelTools types={types} groups={groupCatalog} canImport={canImport} onSaved={loadTypes} />}</div>
      <div className="mobile-summary-grid grid auto-rows-fr gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" aria-label="Phân cấp theo loại xe">
        {GROUP_CARDS.map((group, index) => {
          const Icon = group.icon;
          const count = allTypes.filter((item) => item.assetGroup === group.code).length;
          const selected = activeTab === 'types' && assetGroupFilter === group.code;
          return <button key={group.code} type="button" aria-pressed={selected} aria-label={GROUP_LABELS[group.code]} onClick={() => selectGroup(group.code)} className={`flex h-full flex-col justify-between gap-1 rounded-xl border border-b-[3px] px-3 py-2 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${group.cardBorder} ${selected ? 'bg-emerald-50/40 ring-2 ring-emerald-600' : 'bg-white'}`}>
            <div className="flex w-full items-start justify-between gap-1.5"><span className="text-[11px] font-semibold text-slate-700 leading-snug">{index + 1}. {GROUP_LABELS[group.code]}</span><span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${group.color}`}><Icon className="h-3.5 w-3.5" /></span></div>
            <p className={`text-base sm:text-lg font-extrabold tabular-nums ${group.valueColor}`}>{typesLoading ? '…' : count} <span className="text-[10px] font-medium text-slate-500">chủng loại</span></p>
          </button>;
        })}
      </div>
      <div aria-label="Danh mục thông tin Xe/MMTB" className="grid auto-rows-fr gap-2 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        {/* THẺ 4: HÃNG SẢN XUẤT */}
        <button
          type="button"
          onClick={() => handleTabChange('manufacturers')}
          className={`rounded-xl border border-b-[3px] px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm cursor-pointer flex h-full flex-col justify-between ${
            activeTab === 'manufacturers'
              ? 'border-sky-500 bg-sky-50/50 ring-2 ring-sky-500/30'
              : 'border-sky-400 bg-white'
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-slate-600 truncate">Hãng sản xuất</span>
              <div className="rounded-lg p-1 shrink-0 text-sky-700 bg-sky-50 border border-sky-200/70">
                <Tag className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold tabular-nums text-sky-800">
              {manufacturers.length.toLocaleString('vi-VN')}
            </div>
          </div>
          <p className="mt-1 text-[10px] text-slate-500 line-clamp-1 leading-tight">
            Kobelco, Komatsu, John Deere, Howo...
          </p>
        </button>

        {/* THẺ 5: MODEL XE & MMTB */}
        <button
          type="button"
          onClick={() => handleTabChange('models')}
          className={`rounded-xl border border-b-[3px] px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm cursor-pointer flex h-full flex-col justify-between ${
            activeTab === 'models'
              ? 'border-violet-500 bg-violet-50/50 ring-2 ring-violet-500/30'
              : 'border-violet-400 bg-white'
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-slate-600 truncate">Model MMTB</span>
              <div className="rounded-lg p-1 shrink-0 text-violet-700 bg-violet-50 border border-violet-200/70">
                <Table className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold tabular-nums text-violet-800">
              {models.length.toLocaleString('vi-VN')}
            </div>
          </div>
          <p className="mt-1 text-[10px] text-slate-500 line-clamp-1 leading-tight">
            SK200, D31P, 6140B, HD270, CG411...
          </p>
        </button>

        {/* THẺ 6: QUỐC GIA XUẤT XỨ */}
        <button
          type="button"
          onClick={() => handleTabChange('origins')}
          className={`rounded-xl border border-b-[3px] px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm cursor-pointer flex h-full flex-col justify-between ${
            activeTab === 'origins'
              ? 'border-amber-500 bg-amber-50/50 ring-2 ring-amber-500/30'
              : 'border-amber-400 bg-white'
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-slate-600 truncate">Xuất xứ</span>
              <div className="rounded-lg p-1 shrink-0 text-amber-700 bg-amber-50 border border-amber-200/70">
                <Globe className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold tabular-nums text-amber-800">
              {countryStats.length.toLocaleString('vi-VN')}
            </div>
          </div>
          <p className="mt-1 text-[10px] text-slate-500 line-clamp-1 leading-tight">
            Nhật Bản, Mỹ, Trung Quốc, Đức, VN...
          </p>
        </button>

        {/* THẺ 8: NHÀ CUNG CẤP */}
        <button
          type="button"
          onClick={() => handleTabChange('suppliers')}
          className={`rounded-xl border border-b-[3px] px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm cursor-pointer flex h-full flex-col justify-between ${
            activeTab === 'suppliers'
              ? 'border-teal-500 bg-teal-50/50 ring-2 ring-teal-500/30'
              : 'border-teal-400 bg-white'
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-slate-600 truncate">Nhà cung cấp mua sắm</span>
              <div className="rounded-lg p-1 shrink-0 text-teal-700 bg-teal-50 border border-teal-200/70">
                <Layers className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold tabular-nums text-teal-800">
              {suppliers.length.toLocaleString('vi-VN')}
            </div>
          </div>
          <p className="mt-1 text-[10px] text-slate-500 line-clamp-1 leading-tight">
            Tập đoàn Thaco, Chu Lai, đối tác...
          </p>
        </button>

        <button
          type="button"
          aria-pressed={activeTab === 'rentalContractors'}
          onClick={() => handleTabChange('rentalContractors')}
          className={`rounded-xl border border-b-[3px] px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm flex h-full flex-col justify-between ${activeTab === 'rentalContractors'
            ? 'border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/30'
            : 'border-emerald-500 bg-white'}`}
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold leading-tight text-slate-600">Nhà thầu / Đơn vị cho thuê</span>
              <div className="shrink-0 rounded-lg border border-emerald-200/70 bg-emerald-50 p-1 text-emerald-700"><Truck className="h-3.5 w-3.5" /></div>
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold tabular-nums text-emerald-800">{rentalContractorCount === null ? '—' : rentalContractorCount.toLocaleString('vi-VN')}</div>
          </div>
          <p className="mt-1 text-[10px] leading-tight text-slate-500">Nhà thầu cho thuê Xe/MMTB</p>
        </button>

        {/* THẺ 9: PHÁP NHÂN SỞ HỮU */}
        <button
          type="button"
          onClick={() => handleTabChange('companyOwners')}
          className={`rounded-xl border border-b-[3px] px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm cursor-pointer flex h-full flex-col justify-between ${
            activeTab === 'companyOwners'
              ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/30'
              : 'border-indigo-400 bg-white'
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-slate-600 truncate">Pháp nhân sở hữu</span>
              <div className="rounded-lg p-1 shrink-0 text-indigo-700 bg-indigo-50 border border-indigo-200/70">
                <Building2 className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold tabular-nums text-indigo-800">
              {companyOwners.length.toLocaleString('vi-VN')}
            </div>
          </div>
          <p className="mt-1 text-[10px] text-slate-500 line-clamp-1 leading-tight">
            THACO AGRI, DP, LP, Bò AD...
          </p>
        </button>
      </div>

      {/* 3. MAIN TABLE CONTAINER */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Danh mục bổ sung">
        <button role="tab" aria-selected={activeTab === 'mmtbCodes'} onClick={() => handleTabChange('mmtbCodes')} className={`rounded-xl border px-3 py-2 text-xs font-semibold ${activeTab === 'mmtbCodes' ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-400'}`}>Mã MMTB</button>
        {FLEET_ATTRIBUTE_CATALOGS.filter(field => !['contractStatus', 'work'].includes(field.key)).map((field) => <button key={field.key} role="tab" aria-selected={activeTab === field.key} onClick={() => handleTabChange(field.key)} className={`rounded-xl border px-3 py-2 text-xs font-semibold ${activeTab === field.key ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-400'}`}>{field.key === 'ownership' ? 'Sở hữu & tình trạng' : field.title}</button>)}
      </div>
      {attributeCatalog && <FleetReferenceCatalogPage key={attributeCatalog.type} type={attributeCatalog.type} onCountChange={attributeCatalog.type === 'RENTAL_CONTRACTOR' ? setRentalContractorCount : undefined} />}
      {!attributeCatalog && <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
        {formError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{formError}</p>}
        {/* TAB 1: VEHICLE TYPES */}
        {activeTab === 'types' && (
          <div className="overflow-x-auto">
            <h2 className="mb-3 text-sm font-bold text-slate-800">Danh mục Loại Xe/MMTB</h2>
            <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
              key={`types-${assetGroupFilter}`}
              catalogFields={[{ key: 'code', label: 'Mã chủng loại', text: true, value: row => catalogDisplayCode(row.catalog ?? row, 'VEHICLE_TYPE') }, { key: 'name', label: 'Tên chủng loại' }, { key: 'assetGroup', label: 'Nhóm xe', filter: false, value: (row) => GROUP_LABELS[row.assetGroup || ''] || row.assetGroup }, { key: 'description', label: 'Mô tả / Ghi chú', text: true }, { key: 'defaultMaintenanceHours', label: 'Chu kỳ bảo dưỡng' }, { key: 'defaultFuelQuotaRate', label: 'Định mức nhiên liệu' }, { key: 'assetCount', label: 'Số hồ sơ', value: row => row.assetCount ?? row.equipmentCount ?? 0 }, { key: 'active', label: 'Trạng thái', filter: false, value: (row) => row.active ? 'Còn hoạt động' : 'Ngưng hoạt động' }]}
              data={filteredTypes}
              columns={unifiedTypeColumns}
              primaryColumns={reportCatalog ? ['code', 'name', 'assetGroup'] : undefined}
              isLoading={typesLoading}
              showSearch={false}
              showExport={true}
              useGlobalFilters={false}
            />
          </div>
        )}

        {/* TAB 2: MANUFACTURERS */}
        {activeTab === 'manufacturers' && (
          <div className="overflow-x-auto">
            <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
              catalogFields={[{ key: 'name', label: 'Hãng sản xuất' }, { key: 'countryName', label: 'Xuất xứ' }, { key: 'modelCount', label: 'Số model' }, { key: 'vehicleCount', label: 'Số xe' }, { key: 'active', label: 'Trạng thái', value: (row) => row.active ? 'Còn hoạt động' : 'Ngưng hoạt động' }]}
              data={filteredManufacturers}
              columns={mfColumns}
              isLoading={mfLoading}
              showSearch={false}
              showExport={true}
              useGlobalFilters={false}
            />
          </div>
        )}

        {/* TAB 3: MODELS */}
        {activeTab === 'models' && (
          <div className="overflow-x-auto">
            <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
              catalogFields={[{ key: 'name', label: 'Model' }, { key: 'manufacturerName', label: 'Hãng sản xuất' }, { key: 'countryName', label: 'Xuất xứ' }, { key: 'categoryHint', label: 'Chủng loại' }, { key: 'vehicleCount', label: 'Số xe' }, { key: 'active', label: 'Trạng thái', value: (row) => row.active ? 'Còn hoạt động' : 'Ngưng hoạt động' }]}
              data={filteredModels}
              columns={modelColumns}
              isLoading={modelsLoading}
              showSearch={false}
              showExport={true}
              useGlobalFilters={false}
            />
          </div>
        )}

        {/* TAB 4: ORIGINS */}
        {activeTab === 'origins' && (
          <div className="overflow-x-auto">
            <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
              catalogFields={[{ key: 'code', label: 'Mã quốc gia', text: true, value: row => row.displayCode }, { key: 'name', label: 'Xuất xứ' }, { key: 'mfCount', label: 'Số hãng sản xuất' }, { key: 'vehicleCount', label: 'Số MMTB' }, { key: 'status', label: 'Trạng thái', value: (row) => !row.id ? 'Chưa khai báo' : row.status === 'TAM_DUNG' ? 'Ngưng hoạt động' : 'Còn hoạt động' }]}
              data={countryStats.filter((item) => !search.trim() || `${item.name} ${item.displayCode}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))}
              columns={[...countryColumns, ...simpleColumns('origins', countryStats).slice(-3)]}
              showSearch={false}
              showExport={true}
              useGlobalFilters={false}
            />
          </div>
        )}

        {/* TAB 5: UNITS (XÍ NGHIỆP & ĐƠN VỊ) */}
        {activeTab === 'units' && (
          <div className="overflow-x-auto">
            <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
              data={unitRows}
              columns={simpleColumns('units', unitRows)}
              showSearch={false}
              showExport={false}
              useGlobalFilters={false}
            />
          </div>
        )}

        {/* TAB 5.5: MANAGEMENT AREAS (KHU VỰC QUẢN LÝ RIÊNG BIỆT) */}
        {activeTab === 'managementAreas' && (
          <div className="space-y-3">
            {/* Thanh lọc Cụm vùng / Khu vực nhanh */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-700" />
                <span className="text-xs font-bold text-slate-700">Lọc theo Cụm vùng quản lý:</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { code: 'ALL', label: 'Tất cả Cụm vùng' },
                  { code: 'DP', label: 'Cụm Daun Penh (DP)' },
                  { code: 'LP', label: 'Cụm Lumphat (LP)' },
                  { code: 'AD', label: 'Cụm Andong Meas (AD)' },
                  { code: 'KLH', label: 'Khối Văn phòng KLH' },
                ].map((reg) => (
                  <button
                    key={reg.code}
                    type="button"
                    onClick={() => setSelectedAreaRegion(reg.code)}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                      selectedAreaRegion === reg.code
                        ? 'bg-emerald-800 text-white shadow-xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {reg.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-emerald-700 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-emerald-900">
                    Khu vực quản lý & Bãi xe đã có trang quản trị chuyên biệt!
                  </div>
                  <div className="text-[11px] text-emerald-700">
                    Xem phân bổ theo Cụm Daun Penh, Lumphat, Andong Meas và Văn phòng KLH.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/danh-muc/quan-ly-co-gioi?tab=areas')}
                className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-800 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-900 shadow-xs cursor-pointer"
              >
                Mở trang chuyên trách <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
                data={filteredManagementAreas}
                columns={managementAreaColumns}
                showSearch={false}
                showExport={false}
                useGlobalFilters={false}
              />
            </div>
          </div>
        )}

        {/* TAB 6: LOCATIONS */}
        {activeTab === 'locations' && (
          <div className="space-y-3">
            {/* Thanh lọc Khu liên hợp nhanh cho Bãi tập kết */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-emerald-700" />
                <span className="text-xs font-bold text-slate-700">Lọc theo Khu liên hợp:</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { code: 'ALL', label: 'Tất cả Khu liên hợp' },
                  ...(complexCatalog || []).map(({ code, name }) => ({ code, label: name })),
                ].map((klh) => (
                  <button
                    key={klh.code}
                    type="button"
                    onClick={() => setSelectedLocationKlh(klh.code)}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                      (selectedLocationKlh === klh.code || (selectedLocationKlh === 'ALL' && klh.code === 'ALL'))
                        ? 'bg-emerald-800 text-white shadow-xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {klh.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
                data={filteredLocationItems}
                columns={locationColumns}
                showSearch={false}
                showExport={false}
                useGlobalFilters={false}
              />
            </div>
          </div>
        )}

        {/* TAB 7: CG MANAGERS */}
        {activeTab === 'cgManagers' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-emerald-700 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-emerald-900">
                    Menu Quản lý Cơ giới & Khu vực phụ trách đã được tách riêng vào Menu chính!
                  </div>
                  <div className="text-[11px] text-emerald-700">
                    Bao gồm quản lý người phụ trách, khu vực bãi xe, số lượng xe, tài xế và quy trình lập lệnh điều xe.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/danh-muc/quan-ly-co-gioi?tab=managers')}
                className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-800 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-900 shadow-xs cursor-pointer"
              >
                Mở trang chuyên trách <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
                data={filteredCgManagers}
                columns={cgManagerColumns}
                isLoading={cgManagersLoading}
                showSearch={false}
                showExport={false}
                useGlobalFilters={false}
              />
            </div>
          </div>
        )}

        {/* TAB 8: PURCHASE CONDITIONS */}
        {activeTab === 'purchaseConditions' && (
          <div className="overflow-x-auto">
            <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
              catalogFields={[{ key: 'code', label: 'Mã', text: true, value: row => catalogDisplayCode(row) }, { key: 'name', label: 'Tên danh mục' }, { key: 'description', label: 'Mô tả', text: true }, { key: 'status', label: 'Trạng thái', value: (row) => row.status === 'TAM_DUNG' ? 'Ngưng hoạt động' : 'Còn hoạt động' }]}
              data={conditionRows}
              columns={simpleColumns('purchaseConditions', conditionRows)}
              showSearch={false}
              showExport={true}
              useGlobalFilters={false}
            />
          </div>
        )}

        {/* TAB 9: SUPPLIERS */}
        {activeTab === 'suppliers' && (
          <div className="overflow-x-auto">
            <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
              catalogFields={[{ key: 'code', label: 'Mã', text: true, value: row => catalogDisplayCode(row) }, { key: 'name', label: 'Tên danh mục' }, { key: 'description', label: 'Mô tả', text: true }, { key: 'status', label: 'Trạng thái', value: (row) => row.status === 'TAM_DUNG' ? 'Ngưng hoạt động' : 'Còn hoạt động' }]}
              data={supplierRows}
              columns={simpleColumns('suppliers', supplierRows)}
              showSearch={false}
              showExport={true}
              useGlobalFilters={false}
            />
          </div>
        )}

        {/* TAB 10: COMPANY OWNERS */}
        {activeTab === 'companyOwners' && (
          <div className="overflow-x-auto">
            <DataTable
              filterSearch={listSearch} filterSearchTerm={search} filterControls={listFilters} filterCount={activeFilterCount} onResetFilters={resetFilters} actions={listActions}
              catalogFields={[{ key: 'code', label: 'Mã', text: true, value: row => catalogDisplayCode(row) }, { key: 'name', label: 'Tên danh mục' }, { key: 'description', label: 'Mô tả', text: true }, { key: 'status', label: 'Trạng thái', value: (row) => row.status === 'TAM_DUNG' ? 'Ngưng hoạt động' : 'Còn hoạt động' }]}
              data={companyOwnerRows}
              columns={simpleColumns('companyOwners', companyOwnerRows)}
              showSearch={false}
              showExport={true}
              useGlobalFilters={false}
            />
          </div>
        )}
      </section>}

      {/* MODAL GỘP DANH MỤC TRÙNG LẶP */}
      <Modal
        isOpen={showMergeModal}
        onClose={() => {
          setShowMergeModal(false);
          setSelectedItems([]);
        }}
        title={`🔀 Gộp Các Mục Trùng Lặp (${selectedItems.length} mục đã chọn)`}
        size="lg"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900 space-y-1">
            <div className="font-bold flex items-center gap-1.5 text-amber-800">
              <Combine className="h-4 w-4" />
              Hướng dẫn Gộp danh mục:
            </div>
            <p>
              Tất cả các hồ sơ phương tiện đang sử dụng các tên bị gộp sẽ được <strong>tự động chuyển đổi về Tên chuẩn duy nhất</strong>.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Các mục sẽ bị Gộp / Hợp nhất:</label>
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 max-h-36 overflow-y-auto">
              {selectedItems.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-slate-800 border border-slate-200 shadow-2xs"
                >
                  {item}
                  <button
                    type="button"
                    onClick={() => toggleSelectItem(item)}
                    className="ml-1 text-slate-400 hover:text-rose-600 font-bold"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Chọn hoặc Nhập Tên Chuẩn Duy Nhất *</label>
            <SelectText
              className={`${inputClassName} mb-2`}
              value={mergeTargetName}
              onChange={value => setMergeTargetName(value)}
            >
              {selectedItems.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </SelectText>
            <input
              className={inputClassName}
              placeholder="Hoặc gõ tên chuẩn mới tại đây..."
              value={mergeTargetName}
              onChange={(e) => setMergeTargetName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block text-xs font-bold text-slate-700">Loại quản lý</label><SelectText className={inputClassName} value={cgManagerForm.managerType} onChange={value => setCgManagerForm({ ...cgManagerForm, managerType: value as 'PRIMARY' | 'DEPUTY' })}><option value="PRIMARY">Chính</option><option value="DEPUTY">Phó</option></SelectText></div>
            <div><label className="mb-1 block text-xs font-bold text-slate-700">Hiệu lực từ</label><input type="datetime-local" className={inputClassName} value={cgManagerForm.effectiveFrom} onChange={(e) => setCgManagerForm({ ...cgManagerForm, effectiveFrom: e.target.value })} /></div>
          </div>
          {cgManagerForm.legacyCatalogId && <div className="rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-800">Đang liên kết bản ghi cũ: {cgManagerForm.legacyCatalogId}</div>}
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" onClick={() => setShowMergeModal(false)}>Hủy</Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={() => void handleExecuteMerge()}
              disabled={merging}
            >
              {merging ? 'Đang xử lý gộp...' : 'Xác nhận gộp & Cập nhật xe'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL 1: THÊM / SỬA CHỦNG LOẠI */}


      {equipmentEditor && <FleetReferenceCatalogPage type="VEHICLE_CATEGORY" editor={equipmentEditor} onEditorClose={() => setEquipmentEditor(undefined)} onEditorSaved={loadTypes} />}
      <Modal
        isOpen={showAddTypeModal}
        onClose={closeCatalogTypeModal}
        title={editingType ? `${readOnly ? 'Xem' : 'Chỉnh sửa'} chủng loại: ${editingType.name}` : 'Thêm mới chủng loại Xe/MMTB'}
        size="lg"
        footer={catalogTypeFooter}
      >
        <fieldset disabled={readOnly || !(editingType ? canEdit : canCreate) || saving} className="space-y-4">
          {formError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{formError}</div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="catalog-type-code">Mã chủng loại *</label>
              <input
                className={inputClassName}
                placeholder="VD: MAY_DAO, XE_BEN..."
                id="catalog-type-code"
                value={typeForm.code}
                onChange={(e) => setTypeForm({ ...typeForm, code: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="catalog-type-name">Tên chủng loại *</label>
              <input
                className={inputClassName}
                placeholder="VD: Máy đào bánh xích..."
                id="catalog-type-name"
                value={typeForm.name}
                onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="catalog-type-group">Nhóm Xe/MMTB *</label>
              <SelectText
                className={inputClassName}
                id="catalog-type-group"
                value={typeForm.assetGroup}
                disabled={!!editingType}
                onChange={value => { setTypeReferenceId(''); setTypeForm({ ...typeForm, assetGroup: value, category: '' }); }}
              >
                {Object.entries(GROUP_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </SelectText>
              {editingType && <p className="mt-1 text-[11px] text-slate-500">Dùng tác vụ Điều chuyển nhóm để cập nhật cả các hồ sơ xe liên quan.</p>}
            </div>
              <label className="text-xs font-bold text-slate-700">Loại tham chiếu *<SelectText aria-label="Phân loại nghiệp vụ" disabled={!!editingType} className={inputClassName} value={editingType ? String(editingType.id) : typeReferenceId} onChange={value => { const reference = types.find(type => String(type.id) === value); setTypeReferenceId(value); setTypeForm({ ...typeForm, category: reference?.implementCategory ? 'IMPLEMENT:' + reference.implementCategory : reference?.category || '', defaultMaintenanceHours: String(reference?.defaultMaintenanceHours || 250), defaultFuelQuotaRate: reference?.defaultFuelQuotaRate == null ? '' : String(reference.defaultFuelQuotaRate), defaultFuelQuotaUnit: reference?.defaultFuelQuotaUnit || 'L_PER_HOUR' }); }}><option value="">Chọn loại cùng công năng</option>{types.filter(type => (type.id === editingType?.id || (type.active && type.assetGroup === typeForm.assetGroup)) && (type.category || type.implementCategory)).map(type => <option key={type.id} value={String(type.id)}>{type.name}</option>)}</SelectText></label>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-bold text-slate-700">Công việc được phép theo công năng</label>
              <SearchableSelect ariaLabel="Công việc được phép theo công năng" multiple value={typeForm.allowedWorkIds} onChange={allowedWorkIds => setTypeForm({ ...typeForm, allowedWorkIds })} options={[
                ...workItems.map(job => ({ value: job.id, label: `${job.code} · ${job.name}` })),
                ...(editingType?.allowedWorkItems || []).filter(job => !workItems.some(active => active.id === job.id)).map(job => ({ value: job.id, label: `${job.code} · ${job.name} (ngưng hoạt động)` })),
              ]} placeholder="Chọn công việc sản xuất phù hợp" />
              <p className="mt-1 text-xs text-slate-500">Chưa chọn nghĩa là chưa cấu hình công năng; không mặc định cho phép tất cả công việc.</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700" htmlFor="catalog-type-defaultMaintenanceHours">Chu kỳ bảo dưỡng chuẩn</label>
              <input
                type="number"
                className={inputClassName}
                placeholder="250"
                id="catalog-type-defaultMaintenanceHours" disabled={typeForm.category.startsWith('IMPLEMENT:')}
                value={typeForm.defaultMaintenanceHours}
                onChange={(e) => setTypeForm({ ...typeForm, defaultMaintenanceHours: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Định mức nhiên liệu chuẩn</label>
              <input
                type="number"
                step="0.1"
                className={inputClassName}
                placeholder="12.5"
                disabled={typeForm.category.startsWith('IMPLEMENT:')} value={typeForm.defaultFuelQuotaRate}
                onChange={(e) => setTypeForm({ ...typeForm, defaultFuelQuotaRate: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Đơn vị định mức</label>
              <SelectText
                className={inputClassName}
                disabled={typeForm.category.startsWith('IMPLEMENT:')} value={typeForm.defaultFuelQuotaUnit}
                onChange={value => setTypeForm({ ...typeForm, defaultFuelQuotaUnit: value })}
              >
                {Object.entries(FUEL_UNIT_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </SelectText>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Mô tả / Ghi chú</label>
            <textarea
              className={`${inputClassName} h-20 resize-none`}
              placeholder="Ghi chú về chủng loại Xe/MMTB..."
              value={typeForm.description}
              onChange={(e) => setTypeForm({ ...typeForm, description: e.target.value })}
            />
          </div>

          {editingType && <label className="block text-xs font-bold text-slate-700">Trạng thái<SelectText className={inputClassName} value={String(editingType.active ?? true)} onChange={value => setEditingType({ ...editingType, active: value === 'true' })}><option value="true">Còn hoạt động</option><option value="false">Ngưng hoạt động</option></SelectText></label>}
        </fieldset>
      </Modal>

      <Modal
        isOpen={!!movingType}
        onClose={() => { if (!movingGroup) setMovingType(null); }}
        title="Điều chuyển nhóm loại Xe/MMTB"
        subtitle={movingType?.name}
        size="md"
        footer={(
          <>
            <Button variant="outline" size="sm" disabled={movingGroup} onClick={() => setMovingType(null)}>Hủy</Button>
            <Button size="sm" disabled={movingGroup || !moveTargetGroup || moveTargetGroup === movingType?.assetGroup} onClick={() => void handleMoveTypeGroup()}>
              {movingGroup ? 'Đang điều chuyển...' : 'Xác nhận điều chuyển'}
            </Button>
          </>
        )}
      >
        {movingType && (
          <div className="space-y-4">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <div className="text-[11px] font-semibold uppercase text-slate-500">Nhóm hiện tại</div>
                <div className="mt-1 text-sm font-bold text-slate-800">{GROUP_LABELS[movingType.assetGroup || ''] || 'Chưa phân nhóm'}</div>
              </div>
              <ArrowRightLeft className="h-5 w-5 text-slate-400" />
              <div>
                <label className="text-[11px] font-semibold uppercase text-slate-500" htmlFor="move-vehicle-type-group">Nhóm đích</label>
                <SelectText
                  id="move-vehicle-type-group"
                  className={`${inputClassName} mt-1`}
                  value={moveTargetGroup}
                  disabled={movingGroup}
                  onChange={value => setMoveTargetGroup(value)}
                >
                  {GROUP_CARDS.map((group) => <option key={group.code} value={group.code}>{GROUP_LABELS[group.code]}</option>)}
                </SelectText>
              </div>
            </div>
            <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-900">
              {movingSummary ? 'Sẽ cập nhật nhóm cho chủng loại tham chiếu.' : <>
                Sẽ cập nhật nhóm cho chủng loại và <strong>toàn bộ {movingType.assetCount ?? ((movingType.vehicleCount ?? 0) + (movingType.implementCount ?? 0))} hồ sơ Xe/MMTB</strong> đang liên kết, kể cả hồ sơ đang thuộc nhóm khác.
              </>}
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL 2: THÊM / SỬA HÃNG SẢN XUẤT */}
      <Modal
        isOpen={showAddMfModal}
        onClose={() => {
          setShowAddMfModal(false);
          setReadOnly(false);
                    setEditingMf(null);
          setFormError('');
        }}
        title={editingMf ? 'Chỉnh sửa Hãng sản xuất' : 'Thêm mới Hãng sản xuất / Thương hiệu'}
        size="md"
      >
        <fieldset disabled={readOnly || !canEdit} className="space-y-4">
          {formError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{formError}</div>}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Tên Hãng sản xuất *</label>
            <input
              className={inputClassName}
              placeholder="VD: KOBELCO, KOMATSU, THACO AGRI..."
              value={mfForm.name}
              onChange={(e) => setMfForm({ ...mfForm, name: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Quốc gia xuất xứ chính</label>
            <SelectText
              className={inputClassName}
              value={mfForm.countryName}
              onChange={value => {
                const found = manufacturers.find((c) => c.countryName === value && c.countryCode);
                setMfForm({
                  ...mfForm,
                  countryName: value,
                  countryCode: found?.countryCode || '',
                });
              }}
            >
              <option value="">Chưa cập nhật xuất xứ</option>
              {countryStats.map((c) => (
                <option key={c.name} value={c.name}>{c.name}</option>
              ))}
            </SelectText>
          </div>
          {editingMf && <label className="block text-xs font-bold text-slate-700">Trạng thái<SelectText className={inputClassName} value={String(editingMf.active ?? true)} onChange={value => setEditingMf({ ...editingMf, active: value === 'true' })}><option value="true">Còn hoạt động</option><option value="false">Ngưng hoạt động</option></SelectText></label>}
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" onClick={() => setShowAddMfModal(false)}>Hủy</Button>
            <Button onClick={() => void handleSaveManufacturer()} disabled={saving || readOnly || !canEdit}>
              {saving ? 'Đang lưu...' : editingMf ? 'Cập nhật hãng' : 'Tạo hãng mới'}
            </Button>
            {!readOnly && canEdit && editingMf?.active && <Button variant="outline" disabled={saving} onClick={() => void deactivateEditing(() => apiService.updateManufacturer(editingMf.id, { active: false }), () => setShowAddMfModal(false), loadManufacturers)}>Ngưng hoạt động</Button>}
          </div>
        </fieldset>
      </Modal>

      {/* MODAL 3: THÊM / SỬA MODEL */}
      <Modal
        isOpen={showAddModelModal}
        onClose={() => {
          setShowAddModelModal(false);
          setReadOnly(false);
                    setEditingModel(null);
          setFormError('');
        }}
        title={editingModel ? `Chỉnh sửa Model: ${editingModel.name}` : 'Thêm mới Model phương tiện'}
        size="md"
      >
        <fieldset disabled={readOnly || !canEdit} className="space-y-4">
          {formError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{formError}</div>}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Tên Model *</label>
            <input
              className={inputClassName}
              placeholder="VD: SK200-08, HD270, 320D..."
              value={modelForm.name}
              onChange={(e) => setModelForm({ ...modelForm, name: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Thuộc Hãng sản xuất *</label>
            <SelectText
              className={inputClassName}
              value={modelForm.manufacturerId}
              onChange={value => setModelForm({ ...modelForm, manufacturerId: Number(value) })}
            >
              {manufacturers.map((mf) => (
                <option key={mf.id} value={mf.id}>{mf.name} ({mf.countryName || 'Chưa gán xuất xứ'})</option>
              ))}
            </SelectText>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Gợi ý Chủng loại (tùy chọn)</label>
            <SelectText
              className={inputClassName}
              value={modelForm.categoryHint}
              onChange={value => setModelForm({ ...modelForm, categoryHint: value })}
            >
              <option value="">Tất cả chủng loại</option>
              {types.map((t) => (
                <option key={t.id} value={t.code}>{t.name} ({t.code})</option>
              ))}
            </SelectText>
          </div>
          {editingModel && <label className="block text-xs font-bold text-slate-700">Trạng thái<SelectText className={inputClassName} value={String(editingModel.active ?? true)} onChange={value => setEditingModel({ ...editingModel, active: value === 'true' })}><option value="true">Còn hoạt động</option><option value="false">Ngưng hoạt động</option></SelectText></label>}
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" onClick={() => { setShowAddModelModal(false); setReadOnly(false);
                    setEditingModel(null); }}>Hủy</Button>
            <Button onClick={() => void handleSaveModel()} disabled={saving || readOnly || !canEdit}>
              {saving ? 'Đang lưu...' : editingModel ? 'Cập nhật model' : 'Tạo model mới'}
            </Button>
            {!readOnly && canEdit && editingModel?.active && <Button variant="outline" disabled={saving} onClick={() => void deactivateEditing(() => apiService.updateModel(editingModel.id, { active: false }), () => setShowAddModelModal(false), loadModels)}>Ngưng hoạt động</Button>}
          </div>
        </fieldset>
      </Modal>

      {/* MODAL 4: GENERIC MODAL CHO CÁC MỤC SELECT KHÁC */}
      <Modal
        isOpen={showSimpleAddModal}
        onClose={() => {
          setShowSimpleAddModal(false);
          setEditingSimpleItem(null);
          setFormError('');
        }}
        title={simpleModalTitle}
        size="md"
      >
        <fieldset disabled={readOnly || !canEdit || saving} className="space-y-4">
          {formError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{formError}</div>}
          <div>
            <label className="mb-2 block text-xs font-bold text-slate-700">Mã *<input className={inputClassName} required maxLength={8} value={simpleForm.code} onChange={event => setSimpleForm({ ...simpleForm, code: event.target.value })} /></label>
            <label className="mb-1 block text-xs font-bold text-slate-700">Tên / Giá trị mục danh mục *</label>
            <input
              className={inputClassName}
              placeholder="Nhập tên đơn vị, bãi tập kết, nhà cung cấp..."
              value={simpleForm.name}
              onChange={(e) => setSimpleForm({ ...simpleForm, name: e.target.value })}
            />
          </div>
          <label className="block text-xs font-bold text-slate-700">Mô tả<textarea className={inputClassName} value={simpleForm.description} onChange={(event) => setSimpleForm({ ...simpleForm, description: event.target.value })} /></label>
          <label className="block text-xs font-bold text-slate-700">Trạng thái<SelectText className={inputClassName} value={simpleForm.status} onChange={value => setSimpleForm({ ...simpleForm, status: value as 'HOAT_DONG' | 'TAM_DUNG' })}><option value="HOAT_DONG">Còn hoạt động</option><option value="TAM_DUNG">Ngưng hoạt động</option></SelectText></label>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" onClick={() => { setShowSimpleAddModal(false); setEditingSimpleItem(null); }}>Hủy</Button>
            <Button disabled={readOnly || !canEdit || saving} onClick={() => void handleSaveSimpleItem()}>
              {editingSimpleItem ? 'Cập nhật mục' : 'Thêm vào danh mục'}
            </Button>
            {!readOnly && canEdit && editingSimpleItem && simpleForm.status === 'HOAT_DONG' && <Button variant="outline" disabled={saving} onClick={() => {
              const item = referenceItems.find((row) => row.type === REFERENCE_TYPES[simpleTarget] && row.name === editingSimpleItem.name);
              if (item) void deactivateEditing(() => apiClient.post(`/catalogs/${item.id}/deactivate`), () => setShowSimpleAddModal(false), loadFilterOptions);
            }}>Ngưng hoạt động</Button>}
          </div>
        </fieldset>
      </Modal>

      {/* MODAL 4B: THÊM / SỬA BÃI TẬP KẾT THEO KHU LIÊN HỢP */}
      <Modal
        isOpen={showLocationModal}
        onClose={() => {
          setShowLocationModal(false);
          setEditingLocation(null);
          setFormError('');
        }}
        title={editingLocation ? `Chỉnh sửa Bãi / Nơi tập kết: ${editingLocation.name}` : 'Thêm mới Bãi / Nơi tập kết phương tiện'}
        subtitle="Quản lý địa điểm tập kết, bãi xe và khu vực trực thuộc theo từng Khu liên hợp"
        size="md"
      >
        <div className="space-y-4">
          {formError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{formError}</div>}

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Trực thuộc Khu liên hợp *</label>
            <SelectText
              className={inputClassName}
              value={locationForm.complexCode}
              onChange={code => setLocationForm({ ...locationForm, complexCode: code, complexName: complexNames.get(code) || '' })}
            >
              <option value="">Chọn Khu liên hợp</option>
              {locationForm.complexCode && !complexNames.has(locationForm.complexCode) && (
                <option value={locationForm.complexCode}>{locationForm.complexName || locationForm.complexCode}</option>
              )}
              {complexCatalog?.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </SelectText>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Tên Bãi / Nơi tập kết *</label>
            <input
              className={inputClassName}
              placeholder="VD: Lô 21 DP1, Bãi xe XN Cao su Snoul 1, Xưởng BTSC..."
              value={locationForm.name}
              onChange={(e) => setLocationForm({ ...locationForm, name: e.target.value })}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Khu vực / Nông trường / Xí nghiệp</label>
            <input
              className={inputClassName}
              placeholder="VD: Khu vực Daun Penh (DP), XN Bò Snoul, Nông trường 1 Attapeu..."
              value={locationForm.regionName}
              onChange={(e) => setLocationForm({ ...locationForm, regionName: e.target.value })}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Địa chỉ chi tiết / Ghi chú</label>
            <input
              className={inputClassName}
              placeholder="VD: Huyện Koun Mom, Tỉnh Ratanakiri..."
              value={locationForm.address}
              onChange={(e) => setLocationForm({ ...locationForm, address: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="text-xs font-bold text-slate-700">Vĩ độ<input className={`${inputClassName} mt-1`} type="number" step="any" placeholder="13.5678" value={locationForm.lat} onChange={(e) => setLocationForm({ ...locationForm, lat: e.target.value })} /></label>
            <label className="text-xs font-bold text-slate-700">Kinh độ<input className={`${inputClassName} mt-1`} type="number" step="any" placeholder="106.8901" value={locationForm.lng} onChange={(e) => setLocationForm({ ...locationForm, lng: e.target.value })} /></label>
            <label className="text-xs font-bold text-slate-700">Bán kính (m)<input className={`${inputClassName} mt-1`} type="number" min="1" value={locationForm.geofenceRadiusM} onChange={(e) => setLocationForm({ ...locationForm, geofenceRadiusM: e.target.value })} /></label>
          </div>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" onClick={() => { setShowLocationModal(false); setEditingLocation(null); }}>Hủy</Button>
            <Button onClick={() => handleSaveLocation()}>
              {editingLocation ? 'Cập nhật bãi tập kết' : 'Tạo nơi tập kết'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL 5: NS QUẢN LÝ CƠ GIỚI & ĐIỀU XE */}
      <Modal
        isOpen={showCgManagerModal}
        onClose={() => {
          setShowCgManagerModal(false);
          setEditingCgManager(null);
          setFormError('');
        }}
        title={editingCgManager ? 'Chỉnh sửa Người Quản lý Xe Cơ giới & Điều xe' : 'Thêm mới Người Quản lý Xe Cơ giới & Điều xe'}
        subtitle="Quản lý toàn bộ xe, tài xế và lập lệnh điều xe tại Khu liên hợp Koun Mom"
        size="md"
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowCgManagerModal(false);
                setEditingCgManager(null);
              }}
            >
              Hủy
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveCgManager}>
              {editingCgManager ? 'Cập nhật' : 'Thêm NS quản lý'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          {formError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{formError}</div>}

          {/* 1. XÍ NGHIỆP TRỰC THUỘC (TÁCH RIÊNG) */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              1. Xí nghiệp trực thuộc <span className="text-rose-500">*</span>
            </label>
            <SelectText
              className={inputClassName}
              value={cgManagerForm.enterpriseName || cgManagerForm.unitName}
              onChange={value => setCgManagerForm({ ...cgManagerForm, enterpriseName: value, unitName: value })}
            >
              <option value="">-- Chọn xí nghiệp sản xuất --</option>
              {[
                'Xí nghiệp Chuối DP1',
                'Xí nghiệp Chuối DP2',
                'Xí nghiệp Chuối DP3',
                'Xí nghiệp Chuối DP4',
                'Xí nghiệp Chuối LP1',
                'Xí nghiệp Chuối LP2',
                'Xí nghiệp Chuối LP3',
                'Xí nghiệp Bò Andong Meas',
                'Xí nghiệp Xoài Daun Penh',
                'Xí nghiệp Xoài Andong Meas',
                'Xí nghiệp Bưởi Andong Meas',
                'Nhà máy Nhựa - Xốp Daun Penh',
                'Trạm trộn Bê tông Daun Penh',
                'Xưởng BTSC Daun Penh',
                'Phòng Giao nhận Vận chuyển',
                'Ban Điện Nước KLH',
                'Tổng kho Vật tư KLH',
                'Khối Văn phòng KLH',
                'Ban Xe Cơ giới KLH',
                'Ban Điều hành Thadicons',
                'Ban Điều hành Thagricons',
              ].map((xn) => (
                <option key={xn} value={xn}>
                  {xn}
                </option>
              ))}
            </SelectText>
          </div>

          {/* 2. KHU VỰC QUẢN LÝ (TÁCH RIÊNG HOÀN TOÀN) */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              2. Khu vực quản lý (Cụm điều hành cơ giới) <span className="text-rose-500">*</span>
            </label>
            <SelectText
              className={inputClassName}
              value={cgManagerForm.managementArea}
              onChange={value => setCgManagerForm({ ...cgManagerForm, managementArea: value })}
            >
              <option value="">-- Chọn khu vực quản lý cơ giới --</option>
              {managementAreas.map((area) => (
                <option key={area.id} value={area.name}>
                  {area.code} · {area.name} ({area.region})
                </option>
              ))}
            </SelectText>
          </div>

          {/* 3. HỌ VÀ TÊN NGƯỜI QUẢN LÝ */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              3. Họ và tên người quản lý xe & điều xe <span className="text-rose-500">*</span>
            </label>
            <input
              className={inputClassName}
              placeholder="VD: Thái Cao Lưu, Nguyễn Tấn Triều..."
              value={cgManagerForm.managerName}
              onChange={(e) => setCgManagerForm({ ...cgManagerForm, managerName: e.target.value })}
            />
          </div>

          {/* 4. TÀI KHOẢN HỆ THỐNG LIÊN KẾT */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Tài khoản User (FARM_MANAGER / Đội trưởng)</label>
            <SelectText
              className={inputClassName}
              value={cgManagerForm.managerUserId}
              onChange={value => {
                const found = farmManagerUsers.find((u) => String(u.id) === value);
                setCgManagerForm({
                  ...cgManagerForm,
                  managerUserId: value,
                  managerName: found ? found.fullName : cgManagerForm.managerName,
                });
              }}
            >
              <option value="">-- Chọn tài khoản nếu có sẵn trong hệ thống --</option>
              {farmManagerUsers.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} · {item.fullName}
                </option>
              ))}
            </SelectText>
          </div>

          {/* 5. SỐ ĐIỆN THOẠI / ZALO */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Số Zalo / Điện thoại liên hệ</label>
            <input
              className={inputClassName}
              placeholder="VD: 0387783316, 05974160290..."
              value={cgManagerForm.phone}
              onChange={(e) => setCgManagerForm({ ...cgManagerForm, phone: e.target.value })}
            />
          </div>

          {/* 6. ĐỊA CHỈ (NƠI TẬP KẾT / BÃI XE / LÔ) */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Địa chỉ (Nơi tập kết / Bãi xe / Lô)</label>
            <input
              className={inputClassName}
              placeholder="VD: Lô 21 DP1, Lô 85 DP4, Tổng kho KLH..."
              value={cgManagerForm.location}
              onChange={(e) => setCgManagerForm({ ...cgManagerForm, location: e.target.value })}
            />
          </div>

          {/* NHÃN THÔNG BÁO VAI TRÒ & PHẠM VI QUYỀN HẠN */}
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 text-xs text-emerald-800">
            <div className="font-bold flex items-center gap-1.5">
              <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
              <span>Phạm vi quyền hạn & Trách nhiệm:</span>
            </div>
            <p className="mt-0.5 text-[11px] text-emerald-700">
              Quản lý toàn bộ xe cơ giới, máy nông cụ, tài xế và trực tiếp làm lệnh điều xe tại khu vực này.
            </p>
          </div>
        </div>
      </Modal>

      {/* MODAL 5.5: THÊM / SỬA KHU VỰC QUẢN LÝ */}
      <Modal
        isOpen={showAreaModal}
        onClose={() => {
          setShowAreaModal(false);
          setEditingArea(null);
          setFormError('');
        }}
        title={editingArea ? 'Chỉnh sửa Khu vực quản lý' : 'Thêm mới Khu vực quản lý'}
        subtitle="Khu vực / Cụm vận hành cơ giới độc lập theo địa bàn nông trường & nhà máy"
        size="md"
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowAreaModal(false);
                setEditingArea(null);
              }}
            >
              Hủy
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveArea}>
              {editingArea ? 'Cập nhật' : 'Tạo khu vực quản lý'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          {formError && <div className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{formError}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Mã khu vực *</label>
              <input
                className={inputClassName}
                placeholder="VD: CGLD_DP, CGTC_LP..."
                value={areaForm.code}
                onChange={(e) => setAreaForm({ ...areaForm, code: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Cụm vùng / Địa bàn *</label>
              <SelectText
                className={inputClassName}
                value={areaForm.region}
                onChange={value => setAreaForm({ ...areaForm, region: value })}
              >
                <option value="Khu vực Daun Penh (DP)">Khu vực Daun Penh (DP)</option>
                <option value="Khu vực Lumphat (LP)">Khu vực Lumphat (LP)</option>
                <option value="Khu vực Andong Meas (AD)">Khu vực Andong Meas (AD)</option>
                <option value="Văn phòng KLH">Văn phòng KLH</option>
              </SelectText>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Tên khu vực quản lý *</label>
            <input
              className={inputClassName}
              placeholder="VD: Đội Cơ giới làm đất Daun Penh (CGLĐ DP)..."
              value={areaForm.name}
              onChange={(e) => setAreaForm({ ...areaForm, name: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Đội trưởng / Người phụ trách</label>
              <input
                className={inputClassName}
                placeholder="VD: Nguyễn Tấn Triều..."
                value={areaForm.headOfficer}
                onChange={(e) => setAreaForm({ ...areaForm, headOfficer: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Số điện thoại liên hệ</label>
              <input
                className={inputClassName}
                placeholder="VD: 05974160290..."
                value={areaForm.phone}
                onChange={(e) => setAreaForm({ ...areaForm, phone: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Bãi xe / Nơi tập kết</label>
              <input
                className={inputClassName}
                placeholder="VD: Lô 85 DP4, Lô 21 DP1..."
                value={areaForm.depotLocation}
                onChange={(e) => setAreaForm({ ...areaForm, depotLocation: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Số lượng xe dự kiến</label>
              <input
                type="number"
                min="0"
                className={inputClassName}
                placeholder="42"
                value={areaForm.assignedVehiclesCount}
                onChange={(e) => setAreaForm({ ...areaForm, assignedVehiclesCount: parseInt(e.target.value, 10) || 0 })}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Mô tả / Phạm vi hoạt động</label>
            <textarea
              rows={2}
              className={inputClassName}
              placeholder="Mô tả phạm vi quản lý xe máy, thiết bị nông nghiệp..."
              value={areaForm.description}
              onChange={(e) => setAreaForm({ ...areaForm, description: e.target.value })}
            />
          </div>
        </div>
      </Modal>

    </div>
  );
};
