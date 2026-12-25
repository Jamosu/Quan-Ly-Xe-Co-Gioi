import axios from 'axios';
import { cachedGetAdapter } from './cachedGetAdapter';
import {
  VehicleGPS,
  VehicleProfile,
  ProductionPlan,
  DispatchOrder,
  MaintenancePlan,
  WorkOrder,
  DriverProfile,
  VehicleFilterOptions,
  VehicleListResponse,
  VehicleStatistics,
  VehicleTypeMaster,
} from '../types';
import { useAppStore } from '../store/useAppStore';
import type { ImplementItem } from '../pages/fleet/EquipmentPage';
import { isLiquidatedAssignedUnit } from '../utils/vehicleLifecycle';
import { gpsRateLimitDelay } from '../utils/errorCatalog';
import { apiFileErrorMessage } from './apiError';

const auditVisitEndpoint = '/audit/screen';

export function screenVisitPath(pathname: string, search: string) {
  if (pathname !== '/danh-muc/co-cau-don-vi' && pathname !== '/danh-muc/quan-ly-co-gioi') return pathname;
  const tab = new URLSearchParams(search).get('tab');
  return tab && ['units', 'managers', 'areas', 'worksites', 'drivers', 'complexes', 'regions'].includes(tab) ? pathname + '?tab=' + tab : pathname;
}

export const reportScreenVisit = (path: string) => apiClient.post(auditVisitEndpoint, { path }, { timeout: 10000 });

export const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD ? 'https://backend-qlxcg.onrender.com/api' : '/api');

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 600000,
  maxBodyLength: Infinity,
  maxContentLength: Infinity,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

const apiGetCache = cachedGetAdapter(axios.getAdapter(apiClient.defaults.adapter), config => apiClient.getUri(config));
apiClient.defaults.adapter = apiGetCache.adapter;
const clearApiGetCache = apiGetCache.clear;
if (typeof window !== 'undefined') {
  window.addEventListener('auth-session-updated', clearApiGetCache);
  window.addEventListener('thaco_refresh_current_page', clearApiGetCache);
  window.addEventListener('operational-data-updated', clearApiGetCache);
  window.addEventListener('storage', (event) => {
    if (event.key === 'thaco_fleet_catalog_changed') clearApiGetCache();
  });
}

const fleetCatalogChangeKey = 'thaco_fleet_catalog_changed';
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === fleetCatalogChangeKey && event.newValue) window.dispatchEvent(new Event('thaco_refresh_current_page'));
  });
}

export const getSessionToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  return sessionStorage.getItem('thaco_agri_jwt_token') || localStorage.getItem('thaco_agri_jwt_token');
};

export const setSessionAuth = (token: string, user: any) => {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem('thaco_agri_jwt_token', token);
  sessionStorage.setItem('thaco_auth_user', JSON.stringify(user));
  useAppStore.getState().setCurrentUser(user);
  window.dispatchEvent(new Event('auth-session-updated'));
};

export const clearSessionAuth = () => {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem('thaco_agri_jwt_token');
  sessionStorage.removeItem('thaco_auth_user');
  localStorage.removeItem('thaco_agri_jwt_token');
  useAppStore.getState().logout();
  window.dispatchEvent(new Event('auth-session-updated'));
};

// Request interceptor to attach JWT Token
apiClient.interceptors.request.use(async (config) => {
  const token = getSessionToken();

  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  const writes = ['post', 'put', 'patch', 'delete'].includes(config.method || '');
  const isExport = config.method === 'get' && /(?:^|\/)(?:export|download)(?:\/[^/]+)?$/.test(config.url || '');
  if (typeof window !== 'undefined' && (writes || isExport) && config.url !== auditVisitEndpoint) {
    config.headers.set('X-Fleet-Screen', screenVisitPath(window.location.pathname, window.location.search));
  }
  const { selectedKLH, selectedRegion, selectedManagementUnit } = useAppStore.getState();
  const reference = config.params?.headerScope === 'reference';
  if (reference) { config.params = { ...config.params }; delete config.params.headerScope; }
  const scopedRead = config.method === 'get' || config.method === 'post' && ['/dashboard/dispatch-report/exports', '/alerts/read-all'].includes(config.url || '');
  if (scopedRead && !reference && !/^\/(auth|permission-groups)(\/|$)/.test(config.url || '')) {
    if (selectedKLH !== 'ALL') config.headers.set('X-Fleet-Complex', selectedKLH);
    if (selectedRegion !== 'ALL') config.headers.set('X-Fleet-Region', selectedRegion);
    if (selectedManagementUnit !== 'ALL') config.headers.set('X-Fleet-Unit', selectedManagementUnit);
  }

  return config;
});

// Response interceptor to handle token refresh, retry network glitches during server restarts, and display header alert on error
apiClient.interceptors.response.use(
  (response) => {
    if (response.config.url === auditVisitEndpoint) return response;
    if (['post', 'put', 'patch', 'delete'].includes(response.config.method?.toLowerCase() || '') && response.config.url !== '/auth/heartbeat') {
      clearApiGetCache();
    }
    if (typeof window !== 'undefined' && ['post', 'put', 'patch', 'delete'].includes(response.config.method || '') && /^\/(catalogs|vehicle-types|permission-groups)(\/|$)/.test(response.config.url || '')) {
      window.dispatchEvent(new Event('thaco_fleet_catalog_changed'));
      try { localStorage.setItem(fleetCatalogChangeKey, crypto.randomUUID()); } catch { /* Storage may be disabled; navigation and header refresh still reload catalogs. */ }
      if (/^\/permission-groups(?:\/|$)/.test(response.config.url || ''))
        window.dispatchEvent(new Event('thaco_permissions_changed'));
    }
    // Tự động xóa thông báo lỗi kết nối nếu request đã thành công trở lại
    const currentAlert = useAppStore.getState().headerAlert;
    if (currentAlert?.source === 'connection' || (currentAlert?.source === 'gps-rate-limit' && /^\/gps(?:\/|$)/.test(response.config.url || ''))) {
      useAppStore.getState().setHeaderAlert(null);
    }
    return response;
  },
  async (error) => {
    if (axios.isCancel(error) || error.config?.url === auditVisitEndpoint || error.config?.url === '/auth/logout') return Promise.reject(error);
    const originalRequest = error.config as (typeof error.config & { _retryCount?: number }) | undefined;

    // A timed-out write may already have succeeded. Retry reads only, in the same session.
    const isNetworkGlitch = !error.response && (error.message === 'Network Error' || error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED');
    if (isNetworkGlitch && originalRequest && ['get', 'head'].includes(originalRequest.method || '') && (originalRequest._retryCount || 0) < 2) {
      const originalAuth = originalRequest.headers?.Authorization;
      originalRequest._retryCount = (originalRequest._retryCount || 0) + 1;
      const retryDelay = originalRequest._retryCount * 600;
      await new Promise((resolve) => setTimeout(resolve, retryDelay));
      const token = getSessionToken();
      if (originalRequest.signal?.aborted || originalAuth !== (token ? 'Bearer ' + token : undefined)) return Promise.reject(error);
      return apiClient(originalRequest);
    }

    // A failed Workplace exchange does not invalidate an existing Fleet session.
    if (error.config?.url === '/auth/remembered' || (error.config?.url === '/auth/sso' && error.response?.status === 401)) {
      return Promise.reject(error);
    }
    if (error.response?.status === 401) {
      clearSessionAuth();
      // The SSO page explains its own failure instead of bouncing to the password form.
      if (typeof window !== 'undefined' && !window.location.pathname.includes('/login') && !/^\/sso(?:\/|$)/.test(window.location.pathname)) {
        window.location.href = '/login';
      }
    }

    const status = error.response?.status;
    const gpsRateLimited = gpsRateLimitDelay(error) !== null;
    const message = await apiFileErrorMessage(error);
    if (axios.isAxiosError(error)) {
      error.message = message;
      const data = error.response?.data;
      if (error.response && (!Array.isArray(data?.message) || status === 402 || status === 429 || (status ?? 0) >= 500)) {
        // Các màn hình cũ đọc message trực tiếp từ phản hồi thay vì gọi apiErrorMessage.
        error.response.data = { ...(data && typeof data === 'object' && !Array.isArray(data) ? data : {}), message };
      }
    }
    if (gpsRateLimited && originalRequest?.method?.toLowerCase() === 'get' && /^\/gps(?:\/|$)/.test(originalRequest.url || '')) {
      if (useAppStore.getState().headerAlert?.source === 'gps-rate-limit') useAppStore.getState().setHeaderAlert(null);
      return Promise.reject(error);
    }
    if (status !== 409) {
      useAppStore.getState().setHeaderAlert({
        type: 'error',
        message,
        source: gpsRateLimited ? 'gps-rate-limit' : isNetworkGlitch ? 'connection' : undefined,
      });
    }

    return Promise.reject(error);
  }
);

const vehicleCategoryLabels: Record<string, string> = {
  MAY_DAO: 'Máy đào', MAY_UI: 'Máy ủi', MAY_SAN: 'Máy san / xe ban', MAY_LU: 'Máy lu',
  MAY_XUC_LAT: 'Máy xúc lật', XE_XUC: 'Xe xúc', MAY_CAY: 'Máy cày', MAY_KEO: 'Máy kéo',
  MAY_GAT_DAP: 'Máy gặt đập', XE_TAI: 'Xe tải', XE_BEN: 'Xe ben', XE_BON: 'Xe bồn / xe téc',
  XE_CONTAINER: 'Xe đầu kéo container', XE_BAN_TAI: 'Xe bán tải', XE_CHUYEN_DUNG: 'Xe / máy chuyên dùng',
  XE_CONG_VU: 'Xe công vụ', XE_CHO_NGUOI: 'Xe chở người', XE_NANG: 'Xe nâng',
  MAY_PHAT_DIEN: 'Máy phát điện', MAY_PHAT_CO: 'Máy phát cỏ', MAY_CUA: 'Máy cưa',
  MAY_BOM: 'Máy bơm', XE_MAY_2_BANH: 'Xe máy hai bánh', THIET_BI_NONG_CU: 'Thiết bị & nông cụ',
};

const assetGroupLabels: Record<string, string> = {
  MAY_CONG_TRINH: 'Máy công trình',
  MAY_NONG_NGHIEP: 'Máy nông nghiệp',
  XE_VAN_TAI_CONG_VU: 'Xe vận tải & Công vụ',
  THIET_BI_PHU_TRO: 'Thiết bị gắn/kéo theo xe',
  TAI_SAN_KHAC: 'Tài sản khác',
};

const unwrapPayload = (response: any) => response.data?.data || response.data || {};

const mapVehicleResponse = (v: any): VehicleProfile => {
  const isLiquidated = isLiquidatedAssignedUnit(v.assignedUnitCode);
  return ({
  id: `V${v.id}`,
  plateNumber: v.plate || 'Chưa gắn biển',
  internalCode: v.code,
  createdAt: v.createdAt,
  updatedAt: v.updatedAt,
  vehicleCategory: v.vehicleType?.name || vehicleCategoryLabels[v.category] || v.category || 'Phương tiện chuyên dùng',
  categoryCode: v.category,
  vehicleTypeId: v.vehicleType?.id || v.vehicleTypeId,
  vehicleTypeCode: v.vehicleType?.code,
  vehicleTypeName: v.vehicleType?.name,
  assetGroup: v.assetGroup !== undefined ? v.assetGroup : v.vehicleType?.assetGroup,
  isAssignable: v.vehicleType?.isAssignable,
  vehicleSubtype: v.vehicleSubtype,
  brandModel: v.modelName ? `${v.name} (${v.modelName})` : v.name,
  name: v.name,
  yearManufactured: v.manufactureYear || 0,
  klhName: v.complexName || v.complexCode || 'Chưa có dữ liệu',
  teamUnit: v.managementUnit?.name || v.assignedUnitCode || 'Chưa phân bổ',
  currentDriver: v.defaultDriver?.fullName || 'Chưa gán',
  status: v.dailyWorkUntil && Date.parse(v.dailyWorkUntil) > Date.now() ? 'active' :
          v.status === 'BAO_DUONG' ? 'maintenance' :
          v.status === 'SUA_CHUA' ? 'repair' :
          v.status === 'DANG_XU_LY_XUONG' ? 'workshop' :
          v.status === 'TAM_DUNG' ? 'standby' : 'idle',
  rawStatus: v.status,
  dailyWorkUntil: v.dailyWorkUntil,
  currentOdoKm: v.odoKm || 0,
  currentEngineHours: v.totalMachineHours || 0,
  gpsImei: v.gpsImei || undefined,
  hasGps: v.hasGps,
  fuelSensorImei: v.fuelSensorImei || undefined,
  inspectionExpiry: v.inspectionExpiryDate ? new Date(v.inspectionExpiryDate).toLocaleDateString('vi-VN') : undefined,
  inspectionExpiryDate: v.inspectionExpiryDate,
  insuranceExpiry: undefined,
  oldCode: v.oldCode,
  bravoCode: v.bravoCode,
  assetCode: v.assetCode,
  purchaseCondition: v.purchaseCondition,
  allocationDate: v.allocationDate ? new Date(v.allocationDate).toLocaleDateString('vi-VN') : undefined,
  allocationDateRaw: v.allocationDate,
  conditionStatus: v.conditionStatus || undefined,
  transferHistory: v.transferHistory,
  modelName: v.modelName,
  manufacturer: v.manufacturer,
  origin: v.origin,
  frameNumber: v.frameNumber,
  engineNumber: v.engineNumber,
  powerHp: v.powerHp,
  fuelQuotaRate: v.fuelQuotaRate,
  fuelQuotaUnit: v.fuelQuotaUnit,
  effectiveFuelQuotaRate: v.effectiveFuelQuotaRate ?? v.fuelQuotaRate,
  effectiveFuelQuotaUnit: v.effectiveFuelQuotaUnit ?? v.fuelQuotaUnit,
  fuelQuotaSource: v.fuelQuotaSource,
  fuelQuotaBaseline: v.fuelQuotaBaseline,
  fuelTankCapacity: v.fuelTankCapacity,
  supplier: v.supplier,
  notes: v.notes,
  imageUrl: v.imageUrl,
  contractStatus: v.contractStatus,
  catalogAttributes: v.catalogAttributes,
  rentalContractNumber: v.rentalContractNumber, rentalContractor: v.rentalContractor, rentalStartDate: v.rentalStartDate, rentalEndDate: v.rentalEndDate, rentalState: v.rentalState,
  companyOwner: v.companyOwner,
  assignedUnitCode: v.assignedUnitCode,
  isLiquidated,
  managementUnitId: v.managementUnit?.id || v.managementUnitId,
  complexCode: v.complexCode,
  regionCode: v.regionCode,
  categoryGroup: assetGroupLabels[v.assetGroup] || 'Chưa phân loại',
  maintenanceAlertTier: v.alertTier,
  maintenanceHourStandardId: v.maintenanceHourStandardId,
  maintenanceKmStandardId: v.maintenanceKmStandardId,
  activeWorkshopTypes: v.activeWorkshopTypes,
  hoursSinceLastService: v.hoursSinceLastService,
  lastGpsUpdate: v.lastGpsUpdate,
  currentLat: v.currentLat,
  currentLng: v.currentLng,
  currentSpeedKmH: v.currentSpeedKmH,
  technicalSpecs: v.technicalSpecs,
  dimensions: v.dimensions,
  productivity: v.productivity,
  inspectionDate: v.inspectionDate,
  nextInspectionDate: v.nextInspectionDate,
  roadFeeDate: v.roadFeeDate,
  roadFeeExpiryDate: v.roadFeeExpiryDate,
  nextRoadFeeDate: v.nextRoadFeeDate,
  sourceSheets: Array.isArray(v.sourceSheets) ? v.sourceSheets : undefined,
  managerName: v.managementUnit ? v.managementUnit.responsibleEmployee?.fullName ?? v.managementUnit.managerName ?? '' : '',
  managerPhone: v.managementUnit ? v.managementUnit.responsibleEmployee ? v.managementUnit.responsibleEmployee.phone ?? '' : v.managementUnit.managerPhone ?? '' : '',
  managerUserId: v.managementUnit?.managerAssignments?.[0]?.manager?.id || null,
  currentLocationName: v.currentLocationName ?? v.homeDepot?.name,
  homeDepotId: v.homeDepotId ?? v.homeDepot?.id ?? null,
  });
};

// Map database entities to Frontend React Types
export const apiService = {
  // 1. Dashboard & Live GPS
  async getDashboardOverview() {
    const res = await apiClient.get('/dashboard/overview');
    return res.data?.data || res.data;
  },

  async getDashboardAssets(applyHeaderScope: boolean, signal?: AbortSignal) {
    const response = await apiClient.get('/dashboard/assets', {
      params: applyHeaderScope ? undefined : { headerScope: 'reference' }, signal,
    });
    const data = unwrapPayload(response);
    return { vehicles: data.vehicles.map(mapVehicleResponse) as VehicleProfile[], implements: data.implements as ImplementItem[], driverAlerts: data.driverAlerts as { id: number; title: string; message: string; occurredAt: string }[] | undefined };
  },

  // 2. Vehicles
  async getVehicles(params?: Record<string, unknown>): Promise<VehicleProfile[]> {
    const { page: _page, limit: _limit, ...filters } = params || {};
    const pageSize = 1000;
    const firstResponse = await apiClient.get('/vehicles', {
      params: { ...filters, page: 1, limit: pageSize },
    });
    const firstPayload = unwrapPayload(firstResponse);
    const firstItems = Array.isArray(firstPayload) ? firstPayload : firstPayload.items || [];
    const totalPages = Array.isArray(firstPayload)
      ? 1
      : Math.max(1, Number(firstPayload.pagination?.totalPages || 1));

    let items = firstItems;
    if (totalPages > 1) {
      const remainingResponses = await Promise.all(
        Array.from({ length: totalPages - 1 }, (_, index) =>
          apiClient.get('/vehicles', {
            params: { ...filters, page: index + 2, limit: pageSize },
          })
        )
      );
      items = [
        ...firstItems,
        ...remainingResponses.flatMap((response) => {
          const payload = unwrapPayload(response);
          return Array.isArray(payload) ? payload : payload.items || [];
        }),
      ];
    }

    return items.map(mapVehicleResponse);
  },

  async getVehicleProfile(id: number): Promise<VehicleProfile> {
    return mapVehicleResponse(unwrapPayload(await apiClient.get(`/vehicles/${id}`)));
  },

  async getVehiclesPage(params?: Record<string, unknown>): Promise<VehicleListResponse> {
    const response = await apiClient.get('/vehicles', { params });
    const payload = unwrapPayload(response);
    const items = Array.isArray(payload) ? payload : payload.items || [];
    return {
      items: items.map(mapVehicleResponse),
      pagination: payload.pagination || {
        total: items.length,
        page: 1,
        limit: items.length,
        totalPages: 1,
      },
    };
  },

  async getVehicleFilterOptions(params?: Record<string, unknown>): Promise<VehicleFilterOptions> {
    const response = await apiClient.get('/vehicles/filter-options', { params });
    return unwrapPayload(response) as VehicleFilterOptions;
  },

  async getVehicleStatistics(params?: Record<string, unknown>): Promise<VehicleStatistics> {
    const response = await apiClient.get('/vehicles/statistics', { params });
    return unwrapPayload(response) as VehicleStatistics;
  },

  async getNextVehicleCode(category?: string, vehicleTypeId?: number, unit?: string): Promise<{ code: string; nextNumber: number; prefix: string }> {
    try {
      const response = await apiClient.get('/vehicles/next-code', {
        params: { category, vehicleTypeId, unit },
      });
      return unwrapPayload(response);
    } catch {
      return { code: '', nextNumber: 1, prefix: '' };
    }
  },

  async updateVehicle(id: number | string, data: Record<string, unknown>, evidence?: { documentUrl: string; reason: string; expectedUpdatedAt: string }): Promise<VehicleProfile> {
    const numericId = typeof id === 'string' ? parseInt(id.replace(/\D/g, ''), 10) : id;
    let response;
    if (evidence) {
      response = await apiClient.patch(`/vehicles/${numericId}/fuel-evidence`, { data, ...evidence });
    } else response = await apiClient.patch(`/vehicles/${numericId}`, data);
    const payload = unwrapPayload(response);
    return mapVehicleResponse(payload);
  },

  async createVehicle(data: Record<string, unknown>, importRow = false): Promise<VehicleProfile> {
    const response = await apiClient.post(importRow ? '/vehicles/import-row' : '/vehicles', data);
    const payload = unwrapPayload(response);
    return mapVehicleResponse(payload);
  },

  async archiveVehicle(id: number | string, reason: string): Promise<VehicleProfile> {
    const numericId = typeof id === 'string' ? parseInt(id.replace(/\D/g, ''), 10) : id;
    const response = await apiClient.delete(`/vehicles/${numericId}`, { data: { reason } });
    return mapVehicleResponse(unwrapPayload(response));
  },

  async getSosAlerts(): Promise<any[]> {
    const res = await apiClient.get('/vehicles/sos-alerts');
    const payload = unwrapPayload(res);
    return Array.isArray(payload) ? payload : payload.items || [];
  },

  async getVehicleTypes(params?: Record<string, unknown>): Promise<VehicleTypeMaster[]> {
    const response = await apiClient.get('/vehicle-types', { params });
    return unwrapPayload(response) as VehicleTypeMaster[];
  },

  async createVehicleType(data: Record<string, unknown>): Promise<VehicleTypeMaster> {
    const response = await apiClient.post('/vehicle-types', data);
    return unwrapPayload(response) as VehicleTypeMaster;
  },

  async updateVehicleType(id: number | string, data: Record<string, unknown>): Promise<VehicleTypeMaster> {
    const response = await apiClient.patch(`/vehicle-types/${id}`, data);
    return unwrapPayload(response) as VehicleTypeMaster;
  },

  async getManufacturers(): Promise<Array<{ id: number; name: string; countryName?: string; countryCode?: string; active: boolean; vehicleCount: number; modelCount: number }>> {
    const response = await apiClient.get('/vehicles/manufacturers/list');
    return unwrapPayload(response);
  },

  async createManufacturer(data: { name: string; countryName?: string; countryCode?: string }): Promise<any> {
    const response = await apiClient.post('/vehicles/manufacturers', data);
    return unwrapPayload(response);
  },

  async updateManufacturer(id: number, data: { name?: string; countryName?: string; countryCode?: string; active?: boolean }): Promise<any> {
    const response = await apiClient.patch(`/vehicles/manufacturers/${id}`, data);
    return unwrapPayload(response);
  },

  async deleteManufacturer(id: number): Promise<any> {
    const response = await apiClient.delete(`/vehicles/manufacturers/${id}`);
    return unwrapPayload(response);
  },

  async getModels(manufacturerId?: number): Promise<Array<{ id: number; name: string; manufacturerId: number; manufacturerName?: string; countryName?: string; categoryHint?: string; active: boolean; vehicleCount: number }>> {
    const response = await apiClient.get('/vehicles/models/list', { params: { manufacturerId } });
    return unwrapPayload(response);
  },

  async createModel(data: { name: string; manufacturerId: number; categoryHint?: string }): Promise<any> {
    const response = await apiClient.post('/vehicles/models', data);
    return unwrapPayload(response);
  },

  async updateModel(id: number, data: { name?: string; manufacturerId?: number; categoryHint?: string; active?: boolean }): Promise<any> {
    const response = await apiClient.patch(`/vehicles/models/${id}`, data);
    return unwrapPayload(response);
  },

  async deleteModel(id: number): Promise<any> {
    const response = await apiClient.delete(`/vehicles/models/${id}`);
    return unwrapPayload(response);
  },

  async mergeCatalogItems(data: { catalogType: string; sourceNames: string[]; targetName: string }): Promise<{ updatedVehicles: number; removedItems: number }> {
    const response = await apiClient.post('/vehicles/catalogs/merge', data);
    return unwrapPayload(response);
  },

  // 8. Agricultural Implements & Attachments (Hồ sơ Nông Cụ & Thiết Bị Đính Kèm)
  async getImplements(params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    category?: string;
    unit?: string;
    managementUnitId?: number;
  }) {
    const res = await apiClient.get('/implements', { params });
    return res.data?.data || res.data;
  },

  async getAllImplements(params?: { ownership?: string; rentalStatus?: string; search?: string; status?: string; category?: string; unit?: string; regionCode?: string; usageMode?: string; assetScope?: 'ALL' | 'VEHICLE_RELATED' | 'OTHER'; managerUserId?: number; managementUnitId?: number }) {
    const cleanParams = { ...params };
    if (cleanParams.assetScope === 'ALL') delete cleanParams.assetScope;
    const firstRes = await apiClient.get('/implements', { params: { ...cleanParams, page: 1, limit: 1000 } });
    const firstData = firstRes.data?.data || firstRes.data;
    const items = [...(firstData?.items || [])];
    const totalPages = firstData?.pagination?.totalPages || 1;

    if (totalPages > 1) {
      const pagePromises = [];
      for (let p = 2; p <= totalPages; p++) {
        pagePromises.push(
          apiClient.get('/implements', { params: { ...cleanParams, page: p, limit: 1000 } })
        );
      }
      const pageResults = await Promise.all(pagePromises);
      for (const pr of pageResults) {
        const d = pr.data?.data || pr.data;
        if (d?.items) {
          items.push(...d.items);
        }
      }
    }
    return {
      items,
      total: firstData?.pagination?.total || items.length,
    };
  },

  async getImplementFilterOptions(params?: { category?: string; unit?: string; usageMode?: string; assetScope?: 'ALL' | 'VEHICLE_RELATED' | 'OTHER'; managerUserId?: number; managementUnitId?: number }) {
    const response = await apiClient.get('/implements/filter-options', { params });
    return unwrapPayload(response) as {
      units: string[];
      locations: string[];
      categories: Array<{ code: string; count: number }>;
      managers: Array<{ id: number; name: string; phone?: string | null; implementCount: number }>;
      statuses: string[];
      usageModes: string[];
    };
  },

  async getImplementStatistics(params?: { unit?: string; category?: string; usageMode?: string; assetScope?: 'ALL' | 'VEHICLE_RELATED' | 'OTHER'; managerUserId?: number; managementUnitId?: number }): Promise<{
    totalImplements: number;
    attached: number;
    inDepot: number;
    maintenance: number;
    unassignedUnit?: number;
    condition?: {
      good: number;
      wornOut: number;
      needRepair: number;
    };
  }> {
    const cleanParams = { ...params };
    if (cleanParams.assetScope === 'ALL') delete cleanParams.assetScope;
    const res = await apiClient.get('/implements/statistics', { params: cleanParams });
    return res.data?.data || res.data;
  },

  async getCompatibleVehiclesForImplement(id: number, unit?: string): Promise<VehicleProfile[]> {
    const res = await apiClient.get(`/implements/${id}/compatible-vehicles`, { params: { unit } });
    const payload = res.data?.data || res.data;
    const items = Array.isArray(payload) ? payload : payload?.items || [];
    return items.map(mapVehicleResponse);
  },

  async attachImplement(id: number, vehicleId: number) {
    const res = await apiClient.post(`/implements/${id}/attach`, { vehicleId });
    return res.data?.data || res.data;
  },

  async detachImplement(id: number, notes?: string) {
    const res = await apiClient.post(`/implements/${id}/detach`, { notes });
    return res.data?.data || res.data;
  },

  async updateImplement(id: number, data: Partial<any>) {
    const res = await apiClient.patch(`/implements/${id}`, data);
    return res.data?.data || res.data;
  },

  async createImplement(data: any, importRow = false) {
    const res = await apiClient.post(importRow ? '/implements/import-row' : '/implements', data);
    return res.data?.data || res.data;
  },

  // 12. Employees & Personnel Management
  async getEmployees(params?: Record<string, unknown>) {
    const res = await apiClient.get('/catalogs/employees/list', { params });
    return res.data?.data || res.data || [];
  },

  async createEmployee(data: any) {
    const res = await apiClient.post('/catalogs/employees', data);
    return res.data?.data || res.data;
  },

  async updateEmployee(id: number, data: any) {
    const res = await apiClient.put(`/catalogs/employees/${id}`, data);
    return res.data?.data || res.data;
  },

  async deleteEmployee(id: number) {
    const res = await apiClient.delete(`/catalogs/employees/${id}`);
    return res.data?.data || res.data;
  },

  // 13. System Users
  async getUsers(params?: Record<string, unknown>) {
    const res = await apiClient.get('/users', { params });
    const payload = res.data?.data ?? res.data;
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.items)) return payload.items;
    return [];
  },

  async createUser(data: any) {
    const res = await apiClient.post('/users', data);
    return res.data?.data || res.data;
  },

  async updateUser(id: number, data: any) {
    const res = await apiClient.patch(`/users/${id}`, data);
    return res.data?.data || res.data;
  },

  async deleteUser(id: number) {
    const res = await apiClient.delete(`/users/${id}`);
    return res.data?.data || res.data;
  },

  async getDriverProfiles(params?: Record<string, unknown>) {
    const res = await apiClient.get('/users/drivers/profiles', { params });
    return res.data?.data || res.data;
  },

  async getDriverProfile(id: number) {
    const res = await apiClient.get(`/users/drivers/${id}/profile`);
    return res.data?.data || res.data;
  },

  async getDriverProfileOptions() {
    const res = await apiClient.get('/users/drivers/profile-options');
    return res.data?.data || res.data;
  },

  async createDriverProfile(data: Record<string, unknown>) {
    const res = await apiClient.post('/users/drivers/profiles', data);
    return res.data?.data || res.data;
  },

  async updateDriverProfile(id: number, data: Record<string, unknown>) {
    const res = await apiClient.patch(`/users/drivers/${id}/profile`, data);
    return res.data?.data || res.data;
  },

  // 14. Fleet History Events
  async getFleetHistoryEvents(params?: Record<string, unknown>) {
    const res = await apiClient.get('/vehicles/history/events', { params });
    return res.data?.data || res.data;
  },
};
