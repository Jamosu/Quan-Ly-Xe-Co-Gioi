import { apiClient } from './client';

export type GpsState = 'UNLINKED' | 'UNAVAILABLE' | 'ONLINE' | 'OFFLINE' | 'EXPIRED' | 'INACTIVE' | 'NO_FIX';
export interface GpsAssignedWork {
  id: number; title: string; plannedQuantity: number | null; outputUnit: string | null;
  workLocation: string; startAt: string; endAt: string; driverName: string;
}
export interface GpsVehicle {
  tracksolidDevice?: Record<string, unknown> | null;
  tracksolidLocation?: Record<string, unknown> | null;
  assignmentsToday?: GpsAssignedWork[];
  assignmentsTomorrow?: GpsAssignedWork[];
  id: number; code: string; name: string; plate: string | null;
  ownership?: string | null;
  category?: string | null;
  vehicleTypeId?: number | null;
  vehicleType?: { id: number; code: string; name: string; category?: string | null } | null;
  complexCode: string; complexName?: string | null; regionName?: string | null; gpsIcon?: string | null;
  regionCode?: string | null;
  managementUnit?: {
    id: number;
    code: string;
    name: string;
    managerName?: string | null;
    managerPhone?: string | null;
    parent?: { id: number; code: string; name: string } | null;
  } | null;
  assignedUnitCode?: string | null;
  assignedUnit?: string | null;
  status?: string | null;
  fuelTankCapacity?: number | null;
  fuelQuotaRate?: number | null;
  effectiveFuelQuotaRate?: number | null;
  effectiveFuelQuotaUnit?: 'L_PER_HOUR' | 'L_PER_KM' | 'L_PER_HA' | null;
  fuelQuotaUnit?: 'L_PER_HOUR' | 'L_PER_KM' | null;
  totalMachineHours?: number | null;
  odoKm?: number | null;
  manufacturer?: string | null;
  modelName?: string | null;
  managerName?: string | null;
  managerPhone?: string | null;
  defaultDriver?: { id: number; fullName: string; phone?: string | null; code?: string | null } | null;
  gpsImei: string | null;
  currentLat: number | null; currentLng: number | null; currentSpeedKmH: number | null;
  headingDegrees?: number | null;
  currentLocationName: string | null; lastGpsUpdate: string | null; connectionState: GpsState;
  heartbeatTime: string | null; accOn: boolean | null; satellites: number | null;
  offlineOver7Days?: boolean;
  deviceModel?: string | null; sim?: string | null;
}
export interface GpsVehicleIcon { code: string; name: string; imageDataUrl: string | null; enabled: boolean; createdUser?: string | null; createdAt?: string | null; updatedUser?: string | null; updatedAt?: string | null }
export interface GpsHistoryPolicy {
  historyRetentionMonths?: number;
  historyFullResolutionDays: number;
  historyReductionPercent: number;
}
export interface GpsHistoryCalendar {
  from: string;
  through: string;
  available: string[];
  pending: string[];
}
export interface GpsHistory {
  calendar?: GpsHistoryCalendar;
  points: GpsTrackPoint[];
  partial?: boolean;
  providerUnavailable?: boolean;
  reduced?: boolean;
}
export interface GpsLive extends Partial<GpsHistoryPolicy> {
  pollIntervalMs?: number; nextPollDelayMs?: number;
  rateLimited?: boolean;
  icons?: GpsVehicleIcon[];
  vehicleTypes?: { id: number; name: string }[];
  configured: boolean; lastSyncedAt: string | null; error: string | null; vehicles: GpsVehicle[];
}
export interface GpsDevice {
  source?: Record<string, unknown>;
  imei: string; deviceName: string; model: string | null; sim: string | null; expiration: string | null;
  detectedPlates: string[]; linkedVehicle: { id: number; code: string; plate: string | null } | null;
  suggestedVehicleId: number | null; ambiguous: boolean;
}
export interface GpsAddressParts { road: string | null; commune: string | null; district: string | null; province: string | null; country: string | null }
export interface GpsAddress { vehicleId: number; imei: string | null; lat: number | null; lng: number | null; gpsTime: string | null; address: string | null; parts?: GpsAddressParts | null; source: 'TRACKSOLID' | 'GOOGLE' | null; error?: string }
const unwrap = <T,>(response: { data: any }): T => response.data?.data ?? response.data;
export const gpsApi = {
  savePolling: async (intervalSeconds: number) => unwrap<{ pollIntervalMs: number; nextPollDelayMs: number }>(await apiClient.put('/gps/polling-settings', { intervalSeconds })),
  saveHistoryPolicy: async (policy: GpsHistoryPolicy) => unwrap<GpsHistoryPolicy>(await apiClient.put('/gps/polling-settings', policy)),
  live: async (complexCode?: string, regionCode?: string, linkedOnly = false, includeAssignments?: boolean) => unwrap<GpsLive>(await apiClient.get('/gps/live', { params: { complexCode, regionCode, linkedOnly, includeAssignments } })),
  address: async (id: number, complexCode?: string, regionCode?: string) => unwrap<GpsAddress>(await apiClient.get(`/gps/vehicles/${id}/address`, { params: { complexCode, regionCode } })),
  speedAlert: async (id: number, complexCode?: string, regionCode?: string) => unwrap<GpsFenceSpeedAlert>(await apiClient.get(`/gps/speed-alerts/${id}`, { params: { complexCode, regionCode } })),
  updateVehicle: async (id: number, dto: { gpsIcon: string | null }) => { await apiClient.patch(`/vehicles/${id}`, dto); },
  vehicleProfile: async (id: number) => unwrap<Record<string, unknown>>(await apiClient.get(`/vehicles/${id}`)),
  vehicleIcons: async () => unwrap<GpsVehicleIcon[]>(await apiClient.get('/gps/vehicle-icons')),
  createVehicleIcon: async (dto: { name: string; enabled: boolean; imageDataUrl: string | null }) => unwrap<GpsVehicleIcon[]>(await apiClient.post('/gps/vehicle-icons', dto)),
  deleteVehicleIcon: async (code: string) => unwrap<GpsVehicleIcon[]>(await apiClient.delete(`/gps/vehicle-icons/${encodeURIComponent(code)}`)),
  saveVehicleIcon: async (code: string, dto: { name: string; enabled: boolean; imageDataUrl?: string | null }) => unwrap<GpsVehicleIcon[]>(await apiClient.put(`/gps/vehicle-icons/${encodeURIComponent(code)}`, dto)),
  connectionHistory: async (id: number) => unwrap<Array<{ id: number; at: string; actor: string; previousImei: string | null; imei: string | null; reason: string | null }>>(await apiClient.get(`/gps/vehicles/${id}/connection-history`)),
  devices: async () => unwrap<GpsDevice[]>(await apiClient.get('/gps/devices')),
  connect: async (vehicle: GpsVehicle, imei: string | null) => unwrap<{ id: number; gpsImei: string | null; warning: string | null }>(await apiClient.put(`/gps/vehicles/${vehicle.id}/connection`, { imei, expectedImei: vehicle.gpsImei })),
  history: async (id: number, begin: string, end: string) => unwrap<GpsHistory>(await apiClient.get(`/gps/vehicles/${id}/history`, { params: { begin, end } })),
  alarms: async (vehicleId: number, begin: string, end: string, page: number) => unwrap<GpsAlarms>(await apiClient.get('/gps/alarms', { params: { vehicleId, begin, end, page } })),
  reportAlertSummary: async (from: string, to: string, signal?: AbortSignal) => unwrap<GpsReportAlertSummary>(await apiClient.get('/gps/report-alert-summary', { params: { from, to }, signal })),
  fences: async (complexCode?: string, regionCode?: string) => unwrap<GpsFence[]>(await apiClient.get('/gps/geofences', { params: { complexCode, regionCode } })),
  overlays: async (complexCode: string, regionCode: string, signal?: AbortSignal, includeInactive?: boolean) => unwrap<GpsOverlay[]>(await apiClient.get('/gps/overlays', { params: { complexCode, regionCode, includeInactive }, signal })),
  overlayLayer: async (file: string, layer: string, complexCode: string, regionCode: string, signal: AbortSignal) => unwrap<GpsOverlayGeometry>(await apiClient.get('/gps/overlays/' + encodeURIComponent(file) + '/layers/' + encodeURIComponent(layer), { params: { complexCode, regionCode }, signal })),
  originalOverlay: async (id: string) => (await apiClient.get<Blob>('/gps/overlays/' + encodeURIComponent(id) + '/original', { responseType: 'blob' })).data,
  overlayUploadScope: async (signal: AbortSignal) => unwrap<string[]>(await apiClient.get('/gps/overlays/upload-scope', { signal })),
  addOverlay: async (file: File, complexCode: string) => {
    const data = new FormData(); data.append('file', file); data.append('complexCode', complexCode); data.append('displayName', file.name);
    return unwrap<GpsOverlay>(await apiClient.post('/gps/overlays', data, { headers: { 'Content-Type': undefined } }));
  },
  deactivateOverlay: async (id: string) => { await apiClient.delete('/gps/overlays/' + encodeURIComponent(id)); },
  activateOverlay: async (id: string) => { await apiClient.put('/gps/overlays/' + encodeURIComponent(id) + '/activate'); },
  createFence: async (dto: { name: string; type: string; points: GpsPoint[]; radius?: number; color?: string; active?: boolean; vehicleIds: number[]; alerts: string[] }) => unwrap<{ id: string; warning: string | null }>(await apiClient.post('/gps/geofences', dto)),
  updateFence: async (id: string, dto: { name: string; type: string; points: GpsPoint[]; radius?: number; color?: string; active: boolean; expectedUpdatedAt: string }) => unwrap<{ id: string; warning: string | null }>(await apiClient.put(`/gps/geofences/${encodeURIComponent(id)}`, dto)),
  deleteFence: async (id: string) => unwrap<{ warning: string | null }>(await apiClient.delete(`/gps/geofences/${encodeURIComponent(id)}`)),
  mapSettings: async () => unwrap<GpsMapSettings>(await apiClient.get('/gps/map-settings')),
  saveMapSettings: async (dto: { layers: { id: GpsMapLayerId; enabled: boolean }[]; defaultLayer: GpsMapLayerId; googleApiKey?: string | null }) => unwrap<GpsMapSettings>(await apiClient.put('/gps/map-settings', dto)),
};

export type GpsMapLayerId = 'OSM' | 'GOOGLE_STREET' | 'GOOGLE_TERRAIN' | 'GOOGLE_SATELLITE' | 'GOOGLE_HYBRID' | 'GOOGLE_TRAFFIC' | 'ARCGIS_STREET' | 'ARCGIS_SATELLITE' | 'ARCGIS_HYBRID';
export interface GpsMapLayer { id: GpsMapLayerId; name: string; provider: 'OSM' | 'GOOGLE' | 'ARCGIS'; enabled: boolean; ready: boolean; createdUser: string | null; createdAt: string | null; updatedUser: string | null; updatedAt: string | null }
export interface GpsMapSettings { layers: GpsMapLayer[]; defaultLayer: GpsMapLayerId; googleApiKey: string }

export interface GpsPoint { lat: number; lng: number }
type OverlayCoordinate = [number, number];
export interface GpsOverlayGeometry { points: { position: OverlayCoordinate; name: string; description?: string }[]; lines: OverlayCoordinate[][]; polygons: OverlayCoordinate[][][] }
export interface GpsOverlay { id: string; name: string; complexCode: string; createdAt: string; createdBy: string; active?: boolean; updatedAt?: string; updatedBy?: string; skipped: number; layers: { id: string; name: string; count: number }[] }
export interface GpsTrackPoint extends GpsPoint { time: string; speed: number | null; accOn: boolean | null; retransmitted: boolean; positionType: string | null; direction?: number | null; satellite?: number | null; ignition?: string | null }
export interface GpsAlarm { id: string; vehicleId: number; code: string; plate: string | null; imei: string; time: string; positioningTime: string | null; kind: 'speed' | 'geofence' | 'offline' | 'signal' | 'other'; type: string; name: string; point: GpsPoint | null; speed: number | null; fenceId: string | null; source?: Record<string, unknown> }
export interface GpsAlarms { items: GpsAlarm[]; page: number; hasMore: boolean; limitReached: boolean; sourceCount: number }
export interface GpsReportAlertCounts { highSpeed: number; lowSpeed: number; entered: number; exited: number }
export interface GpsReportAlertSummary extends GpsReportAlertCounts { byUnit: Array<GpsReportAlertCounts & { unitId: number | null }> }
export interface GpsFence { id: string; name: string; type: string; points: GpsPoint[]; radius: number | null; color?: string; active?: boolean; description: string; alerts: string[]; vehicles: { id: number; code: string; plate: string | null }[]; canDelete: boolean; minSpeedKmH?: number | null; maxSpeedKmH?: number | null; source?: 'LOCAL'; createdUser?: string; updatedUser?: string; createdAt?: string; updatedAt?: string }
export interface GpsFenceSpeedAlert { id: number; vehicleId: number; sourceId: string; title: string; message: string; metricValue: number; thresholdValue: number; occurredAt: string; targetUrl: string; metadataJson: { fenceId: string; fenceName: string; lat: number; lng: number; sampleTime: string; violation: string } | null }

export const gpsStateLabels: Record<GpsState, string> = {
  UNLINKED: 'Chưa ghép GPS', UNAVAILABLE: 'Chưa xác minh kết nối', ONLINE: 'Online', OFFLINE: 'Offline',
  EXPIRED: 'Thiết bị hết hạn', INACTIVE: 'Chưa kích hoạt', NO_FIX: 'Chưa có vị trí hợp lệ',
};
