import { BadRequestException } from '@nestjs/common';
import { TracksolidDevice, TracksolidLocation, TracksolidTrack } from './tracksolid.client';
import { normalizeVehiclePlate as normalizePlate } from '../common/utils/vehicle-identity';
import { tracksolidFields, tracksolidLocationFields } from './tracksolid-fields';

export { normalizePlate };

export function devicePlates(device: TracksolidDevice) {
  const plates = new Set<string>();
  if (device.vehicleNumber?.trim()) plates.add(normalizePlate(device.vehicleNumber));
  for (const match of (device.deviceName || '').toUpperCase().matchAll(/(?:^|[^A-Z0-9])(\d{1,2}[A-Z]{1,2}[-\s]\d{3,6}(?:[.-]\d{1,3})?)(?=$|[^A-Z0-9.-])/g)) plates.add(normalizePlate(match[1]));
  return [...plates].filter(Boolean);
}

export function gpsDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:Z)?$/.test(value)) return null;
  const date = new Date(value.replace(' ', 'T').replace(/Z?$/, 'Z'));
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === value.replace(' ', 'T').replace(/Z$/, '') && date.getTime() <= Date.now() + 60_000 ? date : null;
}

export const finiteNumber = (value: unknown) => !['string', 'number'].includes(typeof value) || String(value).trim() === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null;

export function gpsOfflineOver7Days(state: string, heartbeatTime: Date | null, lastGpsUpdate: Date | null, now = Date.now()) {
  if (state !== 'OFFLINE') return false;
  const times = [heartbeatTime, lastGpsUpdate].flatMap(time => time && Number.isFinite(time.getTime()) && time.getTime() <= now ? [time.getTime()] : []);
  return times.length > 0 && now - Math.max(...times) > 7 * 86400_000;
}

export function gpsPoint(latValue: unknown, lngValue: unknown) {
  const lat = finiteNumber(latValue), lng = finiteNumber(lngValue);
  return lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat, lng } : null;
}

export function gpsPeriod(begin: string, end: string, history: boolean, maxHistoryDays = 7) {
  const start = new Date(begin), finish = new Date(end), earliest = new Date();
  if (history) earliest.setUTCMonth(earliest.getUTCMonth() - 3);
  else earliest.setUTCMonth(earliest.getUTCMonth() - 1);
  if (![begin, end].every(value => /(?:Z|[+-]\d{2}:\d{2})$/.test(value)) || !Number.isFinite(start.getTime()) || !Number.isFinite(finish.getTime()) || start >= finish || finish.getTime() > Date.now() || start < earliest || (history && finish.getTime() - start.getTime() > maxHistoryDays * 86400_000)) {
    throw new BadRequestException(history ? `Chọn thời gian có múi giờ, tối đa ${maxHistoryDays} ngày/lượt trong 3 tháng gần nhất và không vượt hiện tại.` : 'Chọn thời gian có múi giờ trong tháng gần nhất và không vượt hiện tại.');
  }
  return { start, finish, begin: start.toISOString().slice(0, 19).replace('T', ' '), end: finish.toISOString().slice(0, 19).replace('T', ' ') };
}

export function normalizeTrack(rows: TracksolidTrack[], start: Date, finish: Date) {
  const byTime = new Map<number, { lat: number; lng: number; time: Date; speed: number | null; accOn: boolean | null; retransmitted: boolean; positionType: string | null; direction: number | null; satellite: number | null; ignition: string | null }>();
  for (const row of rows) {
    if (!row) continue;
    const point = gpsPoint(row.lat, row.lng), time = gpsDate(row.gpsTime), speed = finiteNumber(row.gpsSpeed);
    if (!point || !time || time < start || time > finish) continue;
    const acc = String(row.accStatus ?? row.ignition).toUpperCase();
    const direction = finiteNumber(row.direction);
    byTime.set(time.getTime(), { ...point, time, speed: speed !== null && speed >= 0 ? speed : null, accOn: ['1', 'ON'].includes(acc) ? true : ['0', 'OFF'].includes(acc) ? false : null, retransmitted: String(row.gpsMode) === '1', positionType: row.posType == null ? null : String(row.posType), direction: direction !== null && direction >= 0 && direction <= 360 ? direction % 360 : null, satellite: finiteNumber(row.satellite), ignition: typeof row.ignition === 'string' ? row.ignition : null });
  }
  return [...byTime.values()].sort((a, b) => a.time.getTime() - b.time.getTime());
}

export const gpsAlarmKind = (type: string) => ['6', '202', 'overSpeed', 'fenceOverspeed'].includes(type) ? 'speed'
  : ['4', '5', 'in', 'out', 'geozone', 'sensitiveAreasFence', 'stayTimeIn', 'stayTimeOut', '256', '257', '258', '259', 'laneshift'].includes(type) ? 'geofence'
  : ['offline', '40'].includes(type) ? 'offline' : ['10', '11', '13', '267', '268'].includes(type) ? 'signal' : type ? 'other' : null;

export function normalizeLocation(item: TracksolidLocation) {
  const lat = finiteNumber(item.lat), lng = finiteNumber(item.lng), speed = finiteNumber(item.speed);
  const direction = finiteNumber(item.direction);
  const expired = String(item.expireFlag) === '0';
  const activated = String(item.activationFlag) !== '0';
  const gpsTime = gpsDate(item.gpsTime);
  const valid = !expired && activated && gpsTime !== null && lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  return {
    source: tracksolidFields(item, tracksolidLocationFields),
    imei: String(item.imei), lat: valid ? lat : null, lng: valid ? lng : null,
    model: typeof item.mcType === 'string' ? item.mcType : null,
    gpsTime: valid ? gpsTime : null, heartbeatTime: gpsDate(item.hbTime),
    speed: speed !== null && speed >= 0 ? speed : null,
    headingDegrees: valid && direction !== null && direction >= 0 && direction <= 360 ? direction % 360 : null,
    online: String(item.status) === '1' ? true : String(item.status) === '0' ? false : null,
    expired, activated, satellites: finiteNumber(item.gpsNum),
    accOn: String(item.accStatus) === '1' ? true : String(item.accStatus) === '0' ? false : null,
    location: valid && typeof item.locDesc === 'string' ? item.locDesc.trim() || null : null,
    positionType: typeof item.posType === 'string' ? item.posType : null,
  };
}
