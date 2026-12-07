import { GpsTrackPoint, GpsVehicle } from '../api/gpsApi';

export const gpsMotionStyles = {
  MOVING: { label: 'Đang hoạt động', color: '#16a34a', variant: 'green' },
  IDLE: { label: 'Tạm dừng', color: '#d97706', variant: 'amber' },
  STOPPED: { label: 'Không hoạt động · ACC tắt', color: '#dc2626', variant: 'red' },
  OFFLINE: { label: 'Mất kết nối tạm thời', color: '#64748b', variant: 'gray' },
  OFFLINE_LONG: { label: 'Mất kết nối hoàn toàn', color: '#64748b', variant: 'red' },
  UNKNOWN: { label: 'Chưa xác định', color: '#2563eb', variant: 'blue' },
  UNLINKED: { label: 'Chưa ghép GPS', color: '#94a3b8', variant: 'gray' },
} as const;
export type GpsMotion = keyof typeof gpsMotionStyles;
export function gpsMotion(vehicle: GpsVehicle): GpsMotion {
  if (!vehicle.gpsImei) return 'UNLINKED';
  if (['OFFLINE', 'EXPIRED', 'INACTIVE'].includes(vehicle.connectionState)) return vehicle.offlineOver7Days ? 'OFFLINE_LONG' : 'OFFLINE';
  if (vehicle.connectionState !== 'ONLINE' || !vehicle.lastGpsUpdate || vehicle.currentSpeedKmH == null) return 'UNKNOWN';
  return vehicle.currentSpeedKmH > 0 ? 'MOVING' : vehicle.accOn === false ? 'STOPPED' : 'IDLE';
}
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
