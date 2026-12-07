import { validate } from 'class-validator';
import { Role, Unit } from '@prisma/client';
import { GpsGeofenceSpeedDto } from './dto/gps-geofence-speed.dto';
import { fenceGeometry, fenceSpeedViolation, insideGpsFence, validFenceDefinition } from './gps-geofence-speed.utils';
import { GpsGeofenceSpeedService } from './gps-geofence-speed.service';
import { normalizeLocation } from './gps.utils';

const now = new Date('2026-10-21T08:00:00Z');
const imei = '351510093667296';
const fence = { id: 'zone', name: 'Vùng 1', type: 'circle', points: [{ lat: 13, lng: 106 }], radius: 200, vehicles: [{ vehicleId: 143 }], alerts: [], updatedAt: new Date('2026-10-21T00:00:00Z') };
const rule = { fenceId: 'zone', minSpeedKmH: 10, maxSpeedKmH: 30, updatedAt: new Date('2026-10-21T00:00:00Z') };
const vehicle = { id: 143, code: 'V143', plate: '2A-0490', gpsImei: imei, complexCode: 'KOUN_MOM', unit: Unit.KOUN_MOM, managementUnitId: 11, lastGpsUpdate: now };
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
beforeEach(() => jest.useFakeTimers().setSystemTime(now));
afterEach(() => jest.useRealTimers());

it('validates explicit nullable thresholds and rejects coercion, missing, negative and inverted limits', async () => {
  for (const input of [{ minSpeedKmH: null, maxSpeedKmH: 30 }, { minSpeedKmH: 10, maxSpeedKmH: null }, { minSpeedKmH: null, maxSpeedKmH: null }]) expect(await validate(Object.assign(new GpsGeofenceSpeedDto(), input))).toEqual([]);
  for (const input of [{}, { minSpeedKmH: -1, maxSpeedKmH: 30 }, { minSpeedKmH: '10', maxSpeedKmH: 30 }, { minSpeedKmH: null, maxSpeedKmH: Infinity }]) expect((await validate(Object.assign(new GpsGeofenceSpeedDto(), input))).length).toBeGreaterThan(0);
  const { service } = fixture();
  await expect(service.save('zone', { minSpeedKmH: 30, maxSpeedKmH: 20 }, actor)).rejects.toThrow('nhỏ hơn');
});
it('checks circles, concave polygons and borders, refusing incomplete local geometry', () => {
  expect(insideGpsFence({ lat: 13, lng: 106 }, fence)).toBe(true);
  expect(insideGpsFence({ lat: 13.1, lng: 106 }, fence)).toBe(false);
  const polygon = { ...fence, type: 'polygon', points: [{lat:13,lng:106},{lat:13,lng:107},{lat:14,lng:107},{lat:13.5,lng:106.5},{lat:14,lng:106}] };
  expect(insideGpsFence({ lat: 13.2, lng: 106.5 }, polygon)).toBe(true);
  expect(insideGpsFence({ lat: 13.8, lng: 106.5 }, polygon)).toBe(false);
  expect(insideGpsFence({ lat: 13, lng: 106.5 }, polygon)).toBe(true);
  expect(fenceGeometry({ ...polygon, points: [{lat:13,lng:106}, {lat:'bad',lng:106}, {lat:14,lng:107}] }).points).toEqual([]);
  expect(insideGpsFence({ lat: 13, lng: 106 }, { ...fence, radius: 0 })).toBeNull();
});
it('accepts equal boundary speeds and excludes stationary vehicles from lower limits', () => {
  expect(fenceSpeedViolation(0, rule)).toBeNull();
  expect(fenceSpeedViolation(5, rule)).toBe('LOW');
  expect(fenceSpeedViolation(10, rule)).toBeNull();
  expect(fenceSpeedViolation(30, rule)).toBeNull();
  expect(fenceSpeedViolation(31, rule)).toBe('HIGH');
  expect(fenceSpeedViolation(5, { minSpeedKmH: null, maxSpeedKmH: null })).toBeNull();
});
it('keeps roads as open display lines and never treats them as an inside/outside area', () => {
  const road = { type: 'polyline', points: [{ lat: 13, lng: 106 }, { lat: 13.01, lng: 106.01 }] };
  expect(validFenceDefinition(road)).toBe(true);
  expect(fenceGeometry(road).points).toEqual(road.points);
  expect(insideGpsFence(road.points[0], road)).toBeNull();
  expect(validFenceDefinition({ ...road, points: [road.points[0]] })).toBe(false);
  expect(validFenceDefinition({ ...road, points: [road.points[0], road.points[0]] })).toBe(false);
  expect(validFenceDefinition({ ...road, points: [road.points[0], { lat: 91, lng: 106 }] })).toBe(false);
});

it('rejects degenerate, duplicated and self-intersecting local polygons and invalid circle definitions', () => {
  const shape = (points: {lat: number; lng: number}[]) => ({ type: 'polygon', points });
  expect(validFenceDefinition(fence)).toBe(true);
  expect(validFenceDefinition({ ...fence, radius: 199 })).toBe(false);
  expect(validFenceDefinition({ ...fence, points: [{ lat: 91, lng: 106 }] })).toBe(false);
  expect(validFenceDefinition(shape([{lat:13,lng:106},{lat:13,lng:107},{lat:14,lng:107}]))).toBe(true);
  expect(validFenceDefinition(shape([{lat:13,lng:106},{lat:13,lng:107},{lat:13,lng:108}]))).toBe(false);
  expect(validFenceDefinition(shape([{lat:13,lng:106},{lat:14,lng:107},{lat:13,lng:107},{lat:14,lng:106}]))).toBe(false);
  expect(validFenceDefinition(shape([{lat:13,lng:106},{lat:13,lng:107},{lat:13,lng:106},{lat:14,lng:106}]))).toBe(false);
});

function fixture() {
  let state: Record<string, unknown> | null = null;
  let assignment: { vehicleId: number; lastInside: boolean | null; lastSampleAt: Date | null; lastGpsImei: string | null } = { vehicleId: 143, lastInside: null, lastSampleAt: null, lastGpsImei: null };
  const db = {
    gpsGeofence: { findMany: jest.fn().mockResolvedValue([fence]), findFirst: jest.fn().mockResolvedValue(fence) },
    gpsGeofenceVehicle: { findUnique: jest.fn(async () => assignment), update: jest.fn(async ({ data }) => { assignment = { ...assignment, ...data }; return assignment; }) },
    gpsGeofenceSpeedRule: { findMany: jest.fn().mockResolvedValue([rule]), findUnique: jest.fn().mockResolvedValue(rule), upsert: jest.fn().mockResolvedValue(rule), deleteMany: jest.fn() },
    gpsGeofenceSpeedState: { findUnique: jest.fn(async () => state), upsert: jest.fn(async ({ create, update }) => { state = { ...(state || create), ...update }; return state; }), deleteMany: jest.fn() },
    vehicle: { findMany: jest.fn().mockResolvedValue([vehicle]), findUnique: jest.fn().mockResolvedValue(vehicle) },
    operationalAuditLog: { create: jest.fn() }, alertEvent: { update: jest.fn(), updateMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(callback => callback(db));
  const alerts = { emit: jest.fn().mockResolvedValue({ id: 1 }), resolveByDedupeKey: jest.fn() };
  const realtime = { publish: jest.fn() };
  return { db, alerts, realtime, service: new GpsGeofenceSpeedService(db as never, alerts as never, realtime as never), getState: () => state };
}
function samples(speed: number, seconds = 0, extra: Record<string, unknown> = {}) {
  return new Map([[imei, normalizeLocation({ imei, lat: 13, lng: 106, speed, gpsTime: new Date(now.getTime() + seconds * 1000).toISOString().slice(0, 19).replace('T', ' '), status: '1', activationFlag: '1', expireFlag: '1', ...extra })]]);
}
it('emits once per continuous episode across a new service instance and resolves when normal or stopped', async () => {
  const { db, alerts, service, realtime } = fixture();
  const since = new Date(now.getTime() - 30000);
  await service.evaluate(samples(40), since);
  expect(alerts.emit).toHaveBeenCalledTimes(1);
  expect(alerts.emit.mock.calls[0][0]).toMatchObject({ sourceId: 'zone', category: 'GPS', alertType: 'GEOFENCE_SPEED_HIGH', metricValue: 40, thresholdValue: 30, vehicleId: 143, metadataJson: expect.objectContaining({ lat: 13, lng: 106 }) });
  expect(realtime.publish).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'GpsGeofenceSpeed', entityId: 1 }));
  const restarted = new GpsGeofenceSpeedService(db as never, alerts as never, realtime as never);
  jest.setSystemTime(new Date(now.getTime() + 1000)); db.vehicle.findMany.mockResolvedValue([{ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 1000) }]); db.vehicle.findUnique.mockResolvedValue({ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 1000) });
  await restarted.evaluate(samples(42, 1), since);
  expect(alerts.emit).toHaveBeenCalledTimes(1);
  jest.setSystemTime(new Date(now.getTime() + 2000)); db.vehicle.findMany.mockResolvedValue([{ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 2000) }]); db.vehicle.findUnique.mockResolvedValue({ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 2000) });
  await restarted.evaluate(samples(0, 2), since);
  expect(alerts.resolveByDedupeKey).toHaveBeenCalledTimes(1);
  expect(alerts.emit).toHaveBeenCalledTimes(1);
  jest.setSystemTime(new Date(now.getTime() + 3000)); db.vehicle.findMany.mockResolvedValue([{ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 3000) }]); db.vehicle.findUnique.mockResolvedValue({ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 3000) });
  await restarted.evaluate(samples(5, 3), since);
  expect(alerts.emit).toHaveBeenCalledTimes(2);
  expect(alerts.emit.mock.calls[1][0].alertType).toBe('GEOFENCE_SPEED_LOW');
});
it.each([{ status: '0' }, { gpsTime: '2026-10-20 08:00:00' }, { speed: null }, { lat: null }, { activationFlag: '0' }])('never emits for stale, offline, incomplete or inactive samples: %j', async extra => {
  const { service, alerts } = fixture();
  await service.evaluate(samples(50, 0, extra), new Date(now.getTime() - 30000));
  expect(alerts.emit).not.toHaveBeenCalled();
});
it('does not evaluate foreign assignments, changed IMEIs or out-of-order samples', async () => {
  const { service, alerts, db } = fixture();
  db.gpsGeofence.findMany.mockResolvedValueOnce([{ ...fence, vehicles: [{ vehicleId: 999 }] }]);
  await service.evaluate(samples(50), new Date(now.getTime() - 30000));
  expect(alerts.emit).not.toHaveBeenCalled();
  expect(db.gpsGeofence.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { deletedAt: null, active: true } }));
  db.vehicle.findUnique.mockResolvedValueOnce({ ...vehicle, gpsImei: 'other' });
  await service.evaluate(samples(50), new Date(now.getTime() - 30000));
  expect(alerts.emit).not.toHaveBeenCalled();
  expect(db.gpsGeofence.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'zone', deletedAt: null, active: true } }));
});
it('records configuration changes and closes old episodes transactionally without setting a default limit', async () => {
  const { db, service } = fixture();
  await service.save('zone', { minSpeedKmH: null, maxSpeedKmH: null }, actor);
  expect(db.gpsGeofenceSpeedRule.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: { minSpeedKmH: null, maxSpeedKmH: null } }));
  expect(db.gpsGeofenceSpeedState.deleteMany).toHaveBeenCalledWith({ where: { fenceId: 'zone' } });
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GPS_GEOFENCE_SPEED_UPDATED' }) }));
});

it('checks optional enter/exit alerts locally, learning the first position and suppressing repeat samples', async () => {
  const { db, service, alerts, realtime } = fixture();
  db.gpsGeofence.findMany.mockResolvedValue([{ ...fence, alerts: ['in', 'out'] }] as never);
  db.gpsGeofenceSpeedRule.findMany.mockResolvedValue([{ ...rule, minSpeedKmH: null, maxSpeedKmH: null }] as never);
  const since = new Date(now.getTime() - 30000);
  await service.evaluate(samples(0), since);
  expect(alerts.emit).not.toHaveBeenCalled();
  jest.setSystemTime(new Date(now.getTime() + 1000));
  db.vehicle.findMany.mockResolvedValue([{ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 1000) }]);
  db.vehicle.findUnique.mockResolvedValue({ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 1000) });
  await service.evaluate(samples(20, 1, { lat: 14 }), since);
  expect(alerts.emit).toHaveBeenCalledTimes(1);
  expect(alerts.emit.mock.calls[0][0]).toMatchObject({ sourceType: 'GpsGeofenceBoundary', alertType: 'GEOFENCE_EXIT' });
  expect(realtime.publish).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'GpsGeofenceBoundary' }));
  await service.evaluate(samples(20, 1, { lat: 14 }), since);
  expect(alerts.emit).toHaveBeenCalledTimes(1);
  jest.setSystemTime(new Date(now.getTime() + 2000));
  db.vehicle.findMany.mockResolvedValue([{ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 2000) }]);
  db.vehicle.findUnique.mockResolvedValue({ ...vehicle, lastGpsUpdate: new Date(now.getTime() + 2000) });
  await service.evaluate(samples(20, 2), since);
  expect(alerts.emit).toHaveBeenCalledTimes(2);
  expect(alerts.emit.mock.calls[1][0]).toMatchObject({ alertType: 'GEOFENCE_ENTER' });
});

it('ignores legacy provider-only rules and refuses alerts after the local zone is deleted or changed', async () => {
  const { db, service, alerts } = fixture();
  db.gpsGeofence.findMany.mockResolvedValueOnce([]);
  await service.evaluate(samples(50), new Date(now.getTime() - 30000));
  expect(alerts.emit).not.toHaveBeenCalled();
  db.gpsGeofence.findFirst.mockResolvedValueOnce(null);
  await service.evaluate(samples(50), new Date(now.getTime() - 30000));
  expect(alerts.emit).not.toHaveBeenCalled();
  db.gpsGeofence.findFirst.mockResolvedValueOnce(null);
  await expect(service.save('deleted', { minSpeedKmH: null, maxSpeedKmH: 30 }, actor)).rejects.toThrow('nội bộ');
});
