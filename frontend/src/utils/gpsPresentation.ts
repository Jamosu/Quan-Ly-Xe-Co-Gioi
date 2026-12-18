import { GpsTrackPoint, GpsVehicle } from '../api/gpsApi';

export const validGpsPoint = (vehicle?: GpsVehicle) =>
  !!vehicle?.gpsImei && !!vehicle.lastGpsUpdate &&
  vehicle.currentLat != null && vehicle.currentLng != null &&
  validPoint({ lat: vehicle.currentLat, lng: vehicle.currentLng });

export const tracksolidStates = ['MOVING', 'IDLE', 'STOPPED', 'OFFLINE', 'INACTIVE'] as const;
export const gpsMotionStyles = {
  OFFLINE_LONG: { label: 'Mất kết nối hoàn toàn', color: '#64748b', variant: 'red' },
  MOVING: { label: 'Đang di chuyển', color: '#16a34a', variant: 'green' },
  IDLE: { label: 'Dừng bật ACC', color: '#d97706', variant: 'amber' },
  STOPPED: { label: 'Dừng xe', color: '#dc2626', variant: 'red' },
  OFFLINE: { label: 'Mất kết nối', color: '#64748b', variant: 'gray' },
  INACTIVE: { label: 'Chưa kích hoạt', color: '#475569', variant: 'gray' },
  EXPIRED: { label: 'Hết hạn dịch vụ', color: '#9333ea', variant: 'purple' },
  UNKNOWN: { label: 'Chưa xác định', color: '#2563eb', variant: 'blue' },
  UNLINKED: { label: 'Chưa ghép GPS', color: '#64748b', variant: 'gray' },
} as const;
export type GpsMotion = keyof typeof gpsMotionStyles;
export const gpsWarnings = {
  LONG_OFFLINE: 'Mất kết nối quá 7 ngày',
  EXPIRED: gpsMotionStyles.EXPIRED.label,
  UNLINKED: gpsMotionStyles.UNLINKED.label,
  UNKNOWN: gpsMotionStyles.UNKNOWN.label,
} as const;
export type GpsWarning = keyof typeof gpsWarnings;

export function gpsTrackMotion(vehicle: GpsVehicle): GpsMotion {
  if (!vehicle.gpsImei) return 'UNLINKED';
  const state = vehicle.connectionState;
  if (state === 'INACTIVE' || state === 'OFFLINE' || state === 'EXPIRED') return state;
  if (state !== 'ONLINE' || !vehicle.lastGpsUpdate) return 'UNKNOWN';
  // Use the speed from the same Tracksolid sample as ACC, never a cached speed when the sample lacks it.
  const raw = vehicle.tracksolidLocation ? vehicle.tracksolidLocation.speed : vehicle.currentSpeedKmH;
  const speed = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  if (typeof speed !== 'number' || !Number.isFinite(speed) || speed < 0) return 'UNKNOWN';
  if (speed > 0) return 'MOVING';
  return vehicle.accOn === true ? 'IDLE' : vehicle.accOn === false ? 'STOPPED' : 'UNKNOWN';
}
export function gpsWarning(vehicle: GpsVehicle): GpsWarning | null {
  const state = gpsTrackMotion(vehicle);
  if (state === 'OFFLINE' && vehicle.offlineOver7Days) return 'LONG_OFFLINE';
  return state === 'UNLINKED' || state === 'UNKNOWN' || state === 'EXPIRED' ? state : null;
}
export function gpsStatusText(vehicle: GpsVehicle) {
  const label = gpsMotionStyles[gpsTrackMotion(vehicle)].label;
  return gpsWarning(vehicle) === 'LONG_OFFLINE' ? label + ' · Quá 7 ngày' : label;
}
export const gpsVietnamTime = (value?: string | null) => {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có dữ liệu';
  const local = new Date(Date.parse(value) + 7 * 3600000).toISOString();
  return local.slice(0, 10).split('-').reverse().join('/') + ' ' + local.slice(11, 19);
};

export const gpsTime = (value?: string | null) => value ? new Date(value).toLocaleString('vi-VN') : 'Chưa có dữ liệu';
export const localDateInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export const validPoint = (point: { lat: number; lng: number } | null | undefined) => !!point && Number.isFinite(point.lat) && Number.isFinite(point.lng) && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180 && !(point.lat === 0 && point.lng === 0);
export const xmlEscape = (value: string) => value.replace(/[<>&"']/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[char]!));
export function trackKml(name: string, points: GpsTrackPoint[]) {
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>${xmlEscape(name)}</name><Placemark><name>${xmlEscape(name)}</name><gx:Track>${points.map(point => `<when>${new Date(point.time).toISOString()}</when>`).join('')}${points.map(point => `<gx:coord>${point.lng} ${point.lat} 0</gx:coord>`).join('')}</gx:Track></Placemark></Document></kml>`;
}
export function saveGpsFile(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function gpsMotion(vehicle: GpsVehicle): GpsMotion {
  return gpsWarning(vehicle) === 'LONG_OFFLINE' ? 'OFFLINE_LONG' : gpsTrackMotion(vehicle);
}
