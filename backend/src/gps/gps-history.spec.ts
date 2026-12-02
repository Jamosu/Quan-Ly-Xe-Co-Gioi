import 'reflect-metadata';
import { Application, Role, Unit } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GpsFenceDto, GpsReportAlertSummaryDto, UpdateGpsFenceDto } from './dto/gps-query.dto';
import { GpsService } from './gps.service';
import { GpsTrackHistoryService } from './gps-track-history.service';
import { gpsAlarmKind, gpsPeriod, gpsPoint, normalizeTrack } from './gps.utils';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const imei = '351510093667296';
const vehicle = { id: 143, gpsImei: imei, code: 'V143', plate: '2A-0490' };
const period = { begin: '2026-10-20T00:00:00Z', end: '2026-10-20T05:00:00Z' };
beforeEach(() => { jest.useFakeTimers().setSystemTime(new Date('2026-10-20T08:00:00Z')); });
afterEach(() => jest.useRealTimers());

it('rejects future, inverted, timezone-less and excessive history windows', () => {
  expect(gpsPeriod(period.begin, period.end, true).end).toBe('2026-10-20 05:00:00');
  for (const [begin, end] of [[period.end, period.begin], ['2026-10-20T00:00:00', period.end], [period.begin, '2026-10-21T00:00:00Z'], ['2026-10-01T00:00:00Z', period.end], ['2026-01-01T00:00:00Z', period.end]]) expect(() => gpsPeriod(begin, end, true)).toThrow();
  expect(() => gpsPeriod('2026-09-01T00:00:00Z', period.end, false)).toThrow();
});
it('validates coordinates without coercing booleans or empty values into a fix', () => {
  for (const pair of [[null, 106], [true, 106], ['', 106], [0, 0], [91, 106], [13, Infinity]]) expect(gpsPoint(pair[0], pair[1])).toBeNull();
  expect(gpsPoint('13', '106')).toEqual({ lat: 13, lng: 106 });
});
it('orders and deduplicates track times, keeps zero speeds and source metadata, discards bad/outside samples', () => {
  const rows = [{ lat: 13, lng: 106, gpsTime: '2026-10-20 02:00:00', gpsSpeed: 0, accStatus: 'OFF', gpsMode: 1 }, { lat: 13.1, lng: 106.1, gpsTime: '2026-10-20 01:00:00', gpsSpeed: 20, ignition: 'ON' }];
  const points = normalizeTrack([...rows, rows[0], { ...rows[0], lat: 0, lng: 0 }, { ...rows[0], gpsTime: '2026-10-19 23:59:59' }], new Date(period.begin), new Date(period.end));
  expect(points).toHaveLength(2); expect(points[0].accOn).toBe(true);
  expect(points[1]).toMatchObject({ speed: 0, accOn: false, retransmitted: true, time: new Date('2026-10-20T02:00:00Z') });
});
it('classifies documented provider alerts without inventing speed limits or fuel events', () => {
  expect(gpsAlarmKind('6')).toBe('speed'); expect(gpsAlarmKind('overSpeed')).toBe('speed');
  expect(gpsAlarmKind('out')).toBe('geofence'); expect(gpsAlarmKind('offline')).toBe('offline');
  expect(gpsAlarmKind('11')).toBe('signal'); expect(gpsAlarmKind('83')).toBe('other'); expect(gpsAlarmKind('')).toBeNull();
});

function fixture() {
  const localFence = { id: 'local-zone', name: 'Vùng nội bộ', type: 'circle', points: [{ lat: 13, lng: 106 }], radius: 200, active: true, color: '#7c3aed', alerts: [], description: '', vehicles: [{ vehicleId: 143 }], createdUser: 'User #1', updatedUser: 'User #1', createdAt: new Date(), updatedAt: new Date() };
  const db = { vehicle: { findFirst: jest.fn().mockResolvedValue(vehicle), findMany: jest.fn().mockResolvedValue([vehicle]) }, gpsGeofence: { findFirst: jest.fn().mockResolvedValue(localFence), findMany: jest.fn().mockResolvedValue([]), create: jest.fn().mockResolvedValue(localFence), updateMany: jest.fn().mockResolvedValue({ count: 1 }) }, gpsGeofenceSpeedRule: { create: jest.fn() }, gpsGeofenceSpeedState: { deleteMany: jest.fn() }, gpsGeofenceVehicle: { updateMany: jest.fn() }, alertEvent: { updateMany: jest.fn(), groupBy: jest.fn() }, operationalAuditLog: { create: jest.fn() }, driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) }, $transaction: jest.fn(), gpsTrackPoint: { findMany: jest.fn().mockResolvedValue([]) }, gpsTrackCoverage: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn() } };
  db.$transaction.mockImplementation(callback => callback(db));
  const provider = { listDevices: jest.fn().mockResolvedValue([{ imei }]), track: jest.fn().mockResolvedValue([]), alarms: jest.fn().mockResolvedValue([]), fences: jest.fn().mockResolvedValue([]), createFence: jest.fn().mockResolvedValue('fence-1'), bindFence: jest.fn(), deleteFence: jest.fn() };
  const speed = { rules: jest.fn().mockResolvedValue([]), remove: jest.fn().mockResolvedValue(undefined), save: jest.fn(), detail: jest.fn() };
  const track = new GpsTrackHistoryService(db as never, provider as never);
  return { db, provider, speed, localFence, service: new GpsService(db as never, provider as never, speed as never, track) };
}
it('counts scoped Fleet GPS events using Vietnam calendar boundaries without querying the provider', async () => {
  const { db, provider, service } = fixture();
  const dto = { from: '2026-10-20', to: '2026-10-20' };
  expect(await validate(plainToInstance(GpsReportAlertSummaryDto, { ...dto, from: '2026-02-30' }))).not.toHaveLength(0);
  db.alertEvent.groupBy.mockResolvedValue([{ managementUnitId: 3, alertType: 'GEOFENCE_ENTER', _count: { _all: 7 } }, { managementUnitId: 4, alertType: 'GEOFENCE_SPEED_HIGH', _count: { _all: 2 } }]);
  await expect(service.reportAlertSummary(dto, actor)).resolves.toEqual({ entered: 7, exited: 0, highSpeed: 2, lowSpeed: 0, byUnit: [
    { unitId: 3, entered: 7, exited: 0, highSpeed: 0, lowSpeed: 0 }, { unitId: 4, entered: 0, exited: 0, highSpeed: 2, lowSpeed: 0 },
  ] });
  expect(db.alertEvent.groupBy).toHaveBeenLastCalledWith(expect.objectContaining({ where: {
    category: 'GPS', occurredAt: { gte: new Date('2026-10-19T17:00:00Z'), lt: new Date('2026-10-20T17:00:00Z') },
    OR: [
      { sourceType: 'GpsGeofenceSpeed', alertType: { in: ['GEOFENCE_SPEED_HIGH', 'GEOFENCE_SPEED_LOW'] } },
      { sourceType: 'GpsGeofenceBoundary', alertType: { in: ['GEOFENCE_ENTER', 'GEOFENCE_EXIT'] } },
    ],
  } }));
  db.alertEvent.groupBy.mockResolvedValue([]);
  await expect(service.reportAlertSummary(dto, { ...actor, role: Role.FARM_MANAGER })).resolves.toEqual({ entered: 0, exited: 0, highSpeed: 0, lowSpeed: 0, byUnit: [] });
  expect(db.alertEvent.groupBy).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ managementUnitId: { in: [] } }) }));
  await expect(service.reportAlertSummary(dto, { ...actor, role: Role.DRIVER })).rejects.toThrow('Tài xế');
  await expect(service.reportAlertSummary({ ...dto, to: '2026-10-19' }, actor)).rejects.toThrow('Đến ngày');
  expect(provider.alarms).not.toHaveBeenCalled();
});
it('checks vehicle scope and account ownership before requesting history', async () => {
  const { db, provider, service } = fixture();
  db.vehicle.findFirst.mockResolvedValueOnce(null);
  await expect(service.history(143, period, actor)).rejects.toThrow('phạm vi'); expect(provider.track).not.toHaveBeenCalled();
  provider.listDevices.mockResolvedValueOnce([]);
  await expect(service.history(143, period, actor)).rejects.toThrow('tài khoản'); expect(provider.track).not.toHaveBeenCalled();
  await service.history(143, period, actor);
  expect(provider.track).toHaveBeenCalledWith(imei, '2026-10-20 00:00:00', '2026-10-20 05:00:00');
});
it('filters unrelated/outside alarm samples and preserves missing coordinates and zero speed', async () => {
  const { provider, service } = fixture();
  provider.alarms.mockResolvedValue([{ imei, alertTypeId: '6', alertTime: '2026-10-20 01:00:00', speed: '0' }, { imei, alertTypeId: '83', alertTime: '2026-10-20 01:00:00' }, { imei, alertTypeId: '6', alertTime: '2026-10-19 01:00:00' }]);
  const result = await service.alarms({ ...period, vehicleId: 143, page: 1 }, actor);
  expect(result.items).toHaveLength(2); expect(result.items[0]).toMatchObject({ point: null, speed: 0, kind: 'speed' });
  expect(result.items[1]).toMatchObject({ kind: 'other', type: '83', source: { imei, alertTypeId: '83' } });
});
it('hides global and foreign fences from unit-scoped readers', async () => {
  const { db, localFence, provider, service } = fixture();
  db.gpsGeofence.findMany.mockResolvedValue([{ ...localFence, id: 'mine' }, { ...localFence, id: 'foreign', vehicles: [{ vehicleId: 999 }] }, { ...localFence, id: 'unbound', vehicles: [] }]);
  expect((await service.fences({ ...actor, role: Role.FARM_MANAGER })).map(fence => fence.id)).toEqual(['mine']);
  expect(provider.fences).not.toHaveBeenCalled();
});
const fence = { name: 'Vùng 1', type: 'circle' as const, points: [{ lat: 13, lng: 106 }], radius: 200, vehicleIds: [143], alerts: ['out'] };
it('validates saved hex colors and changes color without resetting alert baselines', async () => {
  const { db, localFence, provider, service } = fixture();
  for (const color of ['red', '#abc', '#1234567', '<script>', null, 123]) {
    expect(await validate(plainToInstance(GpsFenceDto, { ...fence, color }))).not.toHaveLength(0);
  }
  expect(await validate(plainToInstance(GpsFenceDto, { ...fence, color: '#16A34a' }))).toEqual([]);
  await service.createFence({ ...fence, color: '#16a34a' }, actor);
  expect(db.gpsGeofence.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ color: '#16a34a' }) }));
  db.gpsGeofence.findMany.mockResolvedValue([localFence]);
  expect((await service.fences(actor))[0].color).toBe('#7c3aed');
  const dto = { name: localFence.name, type: 'circle' as const, points: localFence.points, radius: localFence.radius, active: true, color: '#16a34a', expectedUpdatedAt: localFence.updatedAt.toISOString() };
  await service.updateFence(localFence.id, dto, actor);
  expect(db.gpsGeofence.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ color: '#16a34a' }) }));
  expect(db.gpsGeofenceSpeedState.deleteMany).not.toHaveBeenCalled();
  expect(db.operationalAuditLog.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ oldValue: expect.objectContaining({ color: '#7c3aed' }), newValue: expect.objectContaining({ color: '#16a34a' }) }) }));
  for (const method of Object.values(provider)) expect(method).not.toHaveBeenCalled();
});
it('validates edits, updates geometry/status with audit and resets alert baselines locally', async () => {
  const { db, localFence, provider, service } = fixture();
  db.gpsGeofence.findMany.mockResolvedValue([localFence]);
  const dto = { name: 'Tên mới', type: 'circle' as const, points: [{ lat: 13.01, lng: 106 }], radius: 300, active: false, expectedUpdatedAt: localFence.updatedAt.toISOString() };
  expect(await validate(plainToInstance(UpdateGpsFenceDto, dto))).toEqual([]);
  expect(await validate(plainToInstance(UpdateGpsFenceDto, { ...dto, active: 'false', expectedUpdatedAt: 'invalid' }))).not.toHaveLength(0);
  await expect(service.updateFence(localFence.id, dto, { ...actor, role: Role.FARM_MANAGER })).rejects.toThrow();
  await expect(service.updateFence('outside', dto, actor)).rejects.toThrow('phạm vi');
  await service.updateFence(localFence.id, dto, actor);
  expect(db.gpsGeofence.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: localFence.id, deletedAt: null, updatedAt: localFence.updatedAt }, data: expect.objectContaining({ name: dto.name, points: dto.points, radius: 300, active: false }) }));
  expect(db.gpsGeofenceSpeedState.deleteMany).toHaveBeenCalledWith({ where: { fenceId: localFence.id } });
  expect(db.gpsGeofenceVehicle.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { lastInside: null, lastSampleAt: null, lastGpsImei: null } }));
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GPS_GEOFENCE_UPDATED' }) }));
  for (const method of Object.values(provider)) expect(method).not.toHaveBeenCalled();
  db.gpsGeofence.updateMany.mockClear();
  db.gpsGeofence.findFirst.mockResolvedValueOnce(null);
  await expect(service.updateFence(localFence.id, dto, actor)).rejects.toThrow('tránh ghi đè');
  expect(db.gpsGeofence.updateMany).not.toHaveBeenCalled();
});

it('requires roles, scoped linked vehicles, and valid nested geofence inputs', async () => {
  const { provider, db, service } = fixture();
  await expect(service.createFence(fence, { ...actor, role: Role.FARM_MANAGER })).rejects.toThrow();
  db.vehicle.findMany.mockResolvedValueOnce([{ ...vehicle, gpsImei: null }]);
  await expect(service.createFence(fence, actor)).rejects.toThrow('đã ghép'); expect(provider.createFence).not.toHaveBeenCalled();
  expect(await validate(plainToInstance(GpsFenceDto, { ...fence, points: [{ lat: 100, lng: 106 }], alerts: ['unknown'], radius: 199 }))).not.toHaveLength(0);
});
it('creates the zone, assignments, empty speed rule and audit atomically without contacting Tracksolid', async () => {
  const { provider, db, service } = fixture();
  provider.listDevices.mockRejectedValue(new Error('Tracksolid 1006'));
  const result = await service.createFence(fence, actor);
  expect(result).toEqual({ id: 'local-zone', warning: null });
  expect(db.gpsGeofence.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ points: fence.points, vehicles: { create: [{ vehicleId: 143 }] } }) }));
  expect(db.gpsGeofenceSpeedRule.create).toHaveBeenCalledWith({ data: { fenceId: 'local-zone' } });
  expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 1, action: 'GPS_GEOFENCE_CREATED' }) }));
  for (const method of Object.values(provider)) expect(method).not.toHaveBeenCalled();
  db.$transaction.mockRejectedValueOnce(new Error('private database error'));
  await expect(service.createFence(fence, actor)).rejects.toThrow('Chưa thay đổi dữ liệu');
});
it('saves a display-only zone without vehicles or alerts and keeps it visible under header filters for global operators', async () => {
  const { provider, db, localFence, service } = fixture();
  const displayFence = { ...fence, vehicleIds: [], alerts: [] };
  expect(await validate(plainToInstance(GpsFenceDto, displayFence))).toEqual([]);
  await expect(service.createFence(displayFence, actor)).resolves.toMatchObject({ id: 'local-zone' });
  expect(db.gpsGeofence.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ vehicles: { create: [] }, alerts: [] }) }));
  db.gpsGeofence.findMany.mockResolvedValue([{ ...localFence, vehicles: [] }]);
  expect(await service.fences(actor, 'KOUN_MOM', 'KLH')).toEqual([expect.objectContaining({ id: 'local-zone', vehicles: [], canDelete: true })]);
  expect(await service.fences({ ...actor, role: Role.FARM_MANAGER })).toEqual([]);
  await expect(service.createFence(displayFence, { ...actor, role: Role.DISPATCHER, application: Application.UNIT_DISPATCH })).rejects.toThrow('toàn hệ thống');
  await expect(service.createFence({ ...displayFence, alerts: ['out'] }, actor)).rejects.toThrow('Chọn xe');
  for (const method of Object.values(provider)) expect(method).not.toHaveBeenCalled();
});
it('saves roads locally without calling Tracksolid and refuses vehicle bindings or alerts for a road', async () => {
  const { db, provider, service } = fixture();
  const road = { ...fence, type: 'polyline' as const, points: [{ lat: 13, lng: 106 }, { lat: 13.01, lng: 106.01 }], radius: undefined, vehicleIds: [], alerts: [] };
  expect(await validate(plainToInstance(GpsFenceDto, road))).toEqual([]);
  await expect(service.createFence(road, actor)).resolves.toMatchObject({ id: 'local-zone' });
  expect(db.gpsGeofence.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'polyline', points: road.points, radius: null, vehicles: { create: [] } }) }));
  await expect(service.createFence({ ...road, vehicleIds: [143] }, actor)).rejects.toThrow('Đường chỉ hiển thị');
  await expect(service.createFence({ ...road, alerts: ['out'] }, actor)).rejects.toThrow('Đường chỉ hiển thị');
  for (const method of Object.values(provider)) expect(method).not.toHaveBeenCalled();
});
it('soft deletes local zones and closes alerts in one transaction without changing Tracksolid', async () => {
  const { db, localFence, provider, speed, service } = fixture();
  db.gpsGeofence.findMany.mockResolvedValue([localFence]);
  await expect(service.deleteFence(localFence.id, actor)).resolves.toMatchObject({ warning: null });
  expect(db.gpsGeofence.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ deletedAt: expect.any(Date) }) }));
  expect(speed.remove).toHaveBeenCalledWith(localFence.id, db);
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GPS_GEOFENCE_DELETED' }) }));
  for (const method of Object.values(provider)) expect(method).not.toHaveBeenCalled();
});

it('does not let a scoped operator change a zone shared with vehicles outside their scope', async () => {
  const { db, localFence, speed, service } = fixture();
  const scopedActor = { ...actor, role: Role.DISPATCHER, application: Application.UNIT_DISPATCH };
  db.gpsGeofence.findMany.mockResolvedValue([{ ...localFence, vehicles: [{ vehicleId: 143 }, { vehicleId: 999 }] }]);
  const rows = await service.fences(scopedActor);
  expect(rows[0]).toMatchObject({ canDelete: false, vehicles: [{ id: 143, code: 'V143', plate: '2A-0490' }] });
  await expect(service.saveFenceSpeed(localFence.id, { minSpeedKmH: null, maxSpeedKmH: 30 }, scopedActor)).rejects.toThrow('phạm vi');
  await expect(service.deleteFence(localFence.id, scopedActor)).rejects.toThrow('phạm vi');
  expect(speed.save).not.toHaveBeenCalled();
  expect(db.gpsGeofence.updateMany).not.toHaveBeenCalled();
});

it('rejects unauthorized or unknown speed settings and scopes historical alert reads to visible vehicles', async () => {
  const { db, localFence, provider, speed, service } = fixture();
  await expect(service.saveFenceSpeed('zone', { minSpeedKmH: null, maxSpeedKmH: 30 }, { ...actor, role: Role.FARM_MANAGER })).rejects.toThrow('Chỉ quản trị');
  await expect(service.saveFenceSpeed('unknown', { minSpeedKmH: null, maxSpeedKmH: 30 }, actor)).rejects.toThrow('phạm vi');
  db.gpsGeofence.findMany.mockResolvedValueOnce([{ ...localFence, id: 'zone' }]);
  await service.saveFenceSpeed('zone', { minSpeedKmH: null, maxSpeedKmH: 30 }, actor);
  expect(speed.save).toHaveBeenCalledWith('zone', { minSpeedKmH: null, maxSpeedKmH: 30 }, actor);
  await service.speedAlert(1, actor);
  expect(speed.detail).toHaveBeenCalledWith(1, [143]);
  expect(provider.fences).not.toHaveBeenCalled();
});
