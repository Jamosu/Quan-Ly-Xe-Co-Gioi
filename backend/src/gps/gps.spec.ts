import { createHash } from 'crypto';
import { Application, Role, Unit } from '@prisma/client';
import { validate } from 'class-validator';
import { GpsService } from './gps.service';
import { TracksolidClient, TracksolidRateLimitError, tracksolidSign } from './tracksolid.client';
import { devicePlates, gpsDate, gpsOfflineOver7Days, normalizeLocation } from './gps.utils';
import { GpsConnectionDto } from './dto/gps-connection.dto';
import { GpsPollingDto } from './dto/gps-polling.dto';

const imei = '351510093667296';
const device = { imei, deviceName: 'QTVP_2A-0490_XN-DP1', vehicleNumber: '', mcType: 'Wetrack Lite' };
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH, application: Application.FLEET };
const fix = { imei, lat: '13.1', lng: '106.2', speed: '0', gpsTime: '2026-01-22 06:00:00', status: '1', expireFlag: '1', activationFlag: '1' };

describe('Tracksolid boundaries', () => {
  it('flags confirmed offline devices only after seven days since the latest known contact', () => {
    const now = Date.parse('2026-10-21T06:00:00Z');
    const week = new Date(now - 7 * 86400_000), old = new Date(week.getTime() - 1), recent = new Date(now - 86400_000);
    expect(gpsOfflineOver7Days('OFFLINE', old, old, now)).toBe(true);
    expect(gpsOfflineOver7Days('OFFLINE', week, old, now)).toBe(false);
    expect(gpsOfflineOver7Days('OFFLINE', recent, old, now)).toBe(false);
    expect(gpsOfflineOver7Days('OFFLINE', old, recent, now)).toBe(false);
    expect(gpsOfflineOver7Days('OFFLINE', null, old, now)).toBe(true);
    expect(gpsOfflineOver7Days('OFFLINE', null, null, now)).toBe(false);
    expect(gpsOfflineOver7Days('OFFLINE', new Date('invalid'), new Date(now + 86400_000), now)).toBe(false);
    for (const state of ['ONLINE', 'UNAVAILABLE', 'UNLINKED', 'NO_FIX', 'EXPIRED', 'INACTIVE']) expect(gpsOfflineOver7Days(state, old, old, now)).toBe(false);
  });
  it('signs sorted unescaped key/value pairs in uppercase without the sign field', () => {
    expect(tracksolidSign({ b: '2', a: '1', sign: 'ignored' }, 'secret')).toBe(createHash('md5').update('secreta1b2secret').digest('hex').toUpperCase());
  });
  it('extracts the exact plate token instead of the group or trailing unit', () => {
    expect(devicePlates(device)).toEqual(['2A0490']);
    expect(devicePlates({ imei, deviceName: 'QTVP_2A-04901_XN-DP1' })).toEqual(['2A04901']);
    expect(devicePlates({ imei, deviceName: '2A-0490', vehicleNumber: '2A 0490' })).toEqual(['2A0490']);
    expect(devicePlates({ imei, deviceName: 'QTVP_51D-257.33' })).toEqual(['51D25733']);
    expect(devicePlates({ imei, deviceName: 'QTVP_81C-042-60_ASĐS' })).toEqual(['81C04260']);
    expect(devicePlates({ imei, deviceName: 'QTVP_81C-042-60-99' })).toEqual([]);
  });
  it('converts supplier UTC timestamps explicitly and preserves zero speed', () => {
    expect(gpsDate(fix.gpsTime)?.toISOString()).toBe('2026-01-22T06:00:00.000Z');
    expect(normalizeLocation(fix)).toMatchObject({ lat: 13.1, lng: 106.2, speed: 0, online: true });
  });
  it('accepts only a valid source heading belonging to a valid GPS fix', () => {
    expect(normalizeLocation({ ...fix, direction: '90' }).headingDegrees).toBe(90);
    expect(normalizeLocation({ ...fix, direction: 360 }).headingDegrees).toBe(0);
    for (const direction of [undefined, '', '-1', '361', 'NaN']) expect(normalizeLocation({ ...fix, direction }).headingDegrees).toBeNull();
    expect(normalizeLocation({ ...fix, direction: 90, activationFlag: '0' }).headingDegrees).toBeNull();
  });
  it('keeps the address from the same valid fix and refuses blank or invalid-fix descriptions', () => {
    expect(normalizeLocation({ ...fix, locDesc: '  Địa chỉ từ GPS  ' }).location).toBe('Địa chỉ từ GPS');
    expect(normalizeLocation({ ...fix, locDesc: '  ' }).location).toBeNull();
    expect(normalizeLocation({ ...fix, locDesc: 'Vị trí cũ', activationFlag: '0' }).location).toBeNull();
  });
  it.each([{ lat: 0, lng: 0 }, { lat: '', lng: '' }, { lat: 106.2 }, { expireFlag: '0' }, { activationFlag: '0' }, { gpsTime: 'not-a-date' }, { gpsTime: '2099-01-01 00:00:00' }])('does not publish an invalid or expired fix: %j', override => {
    expect(normalizeLocation({ ...fix, ...override })).toMatchObject({ lat: null, lng: null, gpsTime: null });
  });
  it('requires explicit IMEI/current connection and accepts null only for clear/unlinked values', async () => {
    expect(await validate(Object.assign(new GpsConnectionDto(), { imei, expectedImei: null }))).toEqual([]);
    expect(await validate(Object.assign(new GpsConnectionDto(), { imei: null, expectedImei: imei }))).toEqual([]);
    expect((await validate(new GpsConnectionDto())).length).toBeGreaterThan(0);
    expect((await validate(Object.assign(new GpsConnectionDto(), { imei: '123', expectedImei: null }))).length).toBeGreaterThan(0);
  });
});

describe('Tracksolid client', () => {
  const credentials = { TRACKSOLID_USER_ID: 'test', TRACKSOLID_USER_PWD_MD5: '0'.repeat(32), TRACKSOLID_APP_KEY: 'test-key', TRACKSOLID_APP_SECRET: 'test-secret' };
  const originalFetch = global.fetch;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => { global.fetch = originalFetch; jest.useRealTimers(); });
  async function advanceRequest<T>(request: Promise<T>) {
    const outcome = request.then(value => ({ value }), error => ({ error }));
    await jest.advanceTimersByTimeAsync(30000);
    const result = await outcome;
    if ('error' in result) throw result.error;
    return result.value;
  }
  it('does not request account locations when no vehicles are linked', async () => {
    global.fetch = jest.fn();
    const client = new TracksolidClient({ get: (key: string) => credentials[key] } as never);
    expect(await client.locations([])).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('coalesces token/device requests and fetches the account once even for over 100 linked IMEIs', async () => {
    const calls: URLSearchParams[] = [];
    const linkedImeis = Array.from({ length: 201 }, (_, index) => String(351510093660000 + index));
    const linkedFix = { ...fix, imei: linkedImeis[200], locDesc: 'Source address', currentMileage: 123 };
    global.fetch = jest.fn(async (_url, options) => {
      const body = options!.body as URLSearchParams; calls.push(body);
      const result = body.get('method') === 'jimi.oauth.token.get' ? { accessToken: 'private-token', expiresIn: 7200 } : body.get('method') === 'jimi.user.device.list' ? [device] : [fix, null, {}, linkedFix];
      return { ok: true, json: async () => ({ code: 0, result }) } as Response;
    });
    const client = new TracksolidClient({ get: (key: string) => credentials[key] } as never);
    await advanceRequest(Promise.all([client.listDevices(), client.listDevices()]));
    expect(await advanceRequest(client.locations(linkedImeis))).toEqual([linkedFix]);
    expect(calls.filter(body => body.get('method') === 'jimi.oauth.token.get')).toHaveLength(1);
    expect(calls.filter(body => body.get('method') === 'jimi.user.device.list')).toHaveLength(1);
    const locationCalls = calls.filter(body => body.get('method') === 'jimi.user.device.location.list');
    expect(locationCalls).toHaveLength(1);
    expect(locationCalls[0].get('target')).toBe('test');
    expect(locationCalls[0].has('imeis')).toBe(false);
    expect(calls.some(body => body.get('method') === 'jimi.device.location.get')).toBe(false);
  });
  it('does not echo upstream credentials or tokens in errors', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ code: 1001, message: 'private-token test-secret' }) });
    const client = new TracksolidClient({ get: (key: string) => credentials[key] } as never);
    await expect(advanceRequest(client.listDevices())).rejects.toThrow('mã 1001');
    await expect(advanceRequest(client.listDevices())).rejects.not.toThrow('test-secret');
  });
  it('rejects malformed location payloads at the provider boundary', async () => {
    global.fetch = jest.fn(async (_url, options) => ({ ok: true, json: async () => ({ code: 0, result: (options!.body as URLSearchParams).get('method') === 'jimi.oauth.token.get' ? { accessToken: 'private-token', expiresIn: 7200 } : { total: 1, rows: [null] } }) } as Response));
    const client = new TracksolidClient({ get: (key: string) => credentials[key] } as never);
    await expect(advanceRequest(client.locations([imei]))).rejects.toThrow('vị trí Tracksolid không hợp lệ');
  });
});

describe('GPS pairing and synchronization', () => {
  const originalApplication = process.env.BACKEND_APPLICATION;
  beforeEach(() => { process.env.BACKEND_APPLICATION = 'FLEET'; });
  afterEach(() => { if (originalApplication === undefined) delete process.env.BACKEND_APPLICATION; else process.env.BACKEND_APPLICATION = originalApplication; });
  const vehicle = { id: 143, code: 'XD1-TCD-001', plate: '2A-0490', name: 'Xe tải chuyên dụng', gpsImei: null, lastGpsUpdate: null, currentLat: 13.5678, currentLng: 106.8901 };
  function fixture() {
    const db = {
      vehicle: { findMany: jest.fn().mockResolvedValue([vehicle]), findFirst: jest.fn().mockImplementation(async ({ where }) => where.id?.not ? null : vehicle), update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      vehicleType: { findMany: jest.fn().mockResolvedValue([]) },
      fleetWorkAssignment: { findMany: jest.fn().mockResolvedValue([]) },
      gpsTrackPoint: { createMany: jest.fn() },
      catalogItem: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      operationalAuditLog: { create: jest.fn() },
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) },
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 11 }]) },
      $transaction: jest.fn(),
    };
    db.$transaction.mockImplementation(async callback => callback(db));
    const provider = { isConfigured: () => true, listDevices: jest.fn().mockResolvedValue([device]), locations: jest.fn().mockResolvedValue([fix]) };
    const speed = { active: jest.fn().mockResolvedValue([]), rules: jest.fn().mockResolvedValue([]), evaluate: jest.fn().mockResolvedValue(undefined) };
    return { db, provider, speed, service: new GpsService(db as never, provider as never, speed as never, { syncLinked: jest.fn() } as never) };
  }
  it('isolates live GPS reads by scope and access to assignments, including pending reads', async () => {
    const { db, service } = fixture();
    const results = await Promise.all([
      service.live(actor), service.live(actor), service.live(actor, 'KOUN_MOM'),
      service.live(actor, undefined, undefined, true),
      service.live(actor, undefined, undefined, false, true),
    ]);
    expect(db.vehicle.findMany).toHaveBeenCalledTimes(4);
    expect(results[0].vehicles[0]).not.toHaveProperty('assignmentsToday');
    expect(results[4].vehicles[0]).toHaveProperty('assignmentsToday');
    db.vehicle.findMany.mockRejectedValueOnce(new Error('temporary'));
    await expect(service.live(actor)).rejects.toThrow('temporary');
    await expect(service.live(actor)).resolves.toHaveProperty('vehicles');
  });

  it('enriches only requested GPS cards with in-scope work for the Fleet local day', async () => {
    const { db, service } = fixture();
    const scoped = { ...actor, role: Role.FARM_MANAGER, permissionGroupId: 4,
      permissionGroup: { code: 'A04', isActive: true, permissions: { workAssignments: ['view'] } } };
    db.vehicle.findMany.mockResolvedValueOnce([{ ...vehicle, gpsImei: imei, lastGpsUpdate: new Date('2026-11-07T06:00:00Z') }]);
    db.driverManagementAccessScope.findMany.mockResolvedValue([{ managementUnitId: 11, complexCode: 'KOUN_MOM' }]);
    db.driverManagementUnit.findMany.mockResolvedValue([{ id: 11, complexCode: 'KOUN_MOM' }]);
    const schedule = { startAt: new Date('2026-11-08T00:30:00Z'), endAt: new Date('2026-11-08T02:30:00Z') };
    const next = { startAt: new Date('2026-11-08T17:00:00Z'), endAt: new Date('2026-11-08T18:30:00Z') };
    const details = { workLocation: 'Lô 17', driverEmployee: { fullName: 'Tài xế được giao' }, schedules: [schedule] };
    db.fleetWorkAssignment.findMany.mockResolvedValue([
      { ...details, id: 5, title: 'Vận chuyển', plannedQuantity: 0, outputUnit: 'tấn', vehicleId: 143, snapshotJson: {} },
      { ...details, id: 6, title: 'San đường', plannedQuantity: null, outputUnit: 'km', vehicleId: 50, snapshotJson: { supplementalAssetKey: 'VEHICLE:143' } },
      { ...details, id: 8, title: 'Ca đêm', schedules: [next], vehicleId: 143, snapshotJson: {} },
      { ...details, id: 7, title: 'Ngoài bản đồ', plannedQuantity: 3, outputUnit: 'km', vehicleId: 51, snapshotJson: { supplementalAssetKey: 'VEHICLE:50' } },
    ]);
    jest.useFakeTimers().setSystemTime(new Date('2026-11-07T17:01:00Z'));
    try {
      const payload = await service.live(scoped, 'KOUN_MOM', undefined, false, true);
      expect(db.fleetWorkAssignment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
        managementUnitId: { in: [11] },
        schedules: { some: { active: true, startAt: { lt: new Date('2026-11-09T17:00:00Z') }, endAt: { gt: new Date('2026-11-07T17:00:00Z') } } },
      }), select: expect.objectContaining({ schedules: {
        where: { active: true, startAt: { lt: new Date('2026-11-09T17:00:00Z') }, endAt: { gt: new Date('2026-11-07T17:00:00Z') } },
        orderBy: { startAt: 'asc' }, select: { startAt: true, endAt: true },
      } }) }));
      const expectedDetails = { ...schedule, workLocation: 'Lô 17', driverName: 'Tài xế được giao' };
      expect(payload.vehicles[0].assignmentsToday).toEqual([
        { ...expectedDetails, id: 5, title: 'Vận chuyển', plannedQuantity: 0, outputUnit: 'tấn' },
        { ...expectedDetails, id: 6, title: 'San đường', plannedQuantity: null, outputUnit: 'km' },
      ]);
      const denied = await service.live({ ...actor, role: Role.DISPATCHER }, undefined, undefined, false, true);
      const standard = await service.live(actor);
      expect(payload.vehicles[0].assignmentsTomorrow).toEqual([{ ...expectedDetails, ...next, id: 8, title: 'Ca đêm' }]);
      expect(denied.vehicles[0]).not.toHaveProperty('assignmentsTomorrow');
      expect(standard.vehicles[0]).not.toHaveProperty('assignmentsTomorrow');
      expect(denied.vehicles[0]).not.toHaveProperty('assignmentsToday');
      expect(standard.vehicles[0]).not.toHaveProperty('assignmentsToday');
      expect(db.fleetWorkAssignment.findMany).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
  });
  it('validates, authorizes and persists the shared interval without changing it after a failed save', async () => {
    const { db, service } = fixture();
    for (const intervalSeconds of [30, 45, 60, 120]) expect(await validate(Object.assign(new GpsPollingDto(), { intervalSeconds }))).toEqual([]);
    for (const intervalSeconds of [0, 20, 61, 30.5, '60', null, undefined]) expect((await validate(Object.assign(new GpsPollingDto(), { intervalSeconds }))).length).toBeGreaterThan(0);
    await expect(service.savePolling({ intervalSeconds: 30 }, { ...actor, role: Role.DISPATCHER })).rejects.toThrow('Admin');
    await expect(service.savePolling({ intervalSeconds: 20 }, actor)).rejects.toThrow('30, 45, 60');
    expect(db.$transaction).not.toHaveBeenCalled();
    await expect(service.savePolling({ intervalSeconds: 45 }, actor)).resolves.toMatchObject({ pollIntervalMs: 45000 });
    expect(db.catalogItem.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ metadataJson: expect.objectContaining({ intervalSeconds: 45 }) }) }));
    expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GPS_POLLING_UPDATED', actorId: actor.id }) }));
    db.$transaction.mockRejectedValueOnce(new Error('private database error'));
    await expect(service.savePolling({ intervalSeconds: 120 }, actor)).rejects.toThrow('Cấu hình hiện tại được giữ nguyên');
    expect((await service.live(actor)).pollIntervalMs).toBe(45000);
  });
  it('validates configurable track reduction and preserves the saved polling interval', async () => {
    const { db, service } = fixture();
    expect(await validate(Object.assign(new GpsPollingDto(), { historyFullResolutionDays: 14, historyReductionPercent: 0 }))).toEqual([]);
    for (const historyReductionPercent of [-1, 100, 12.5, null]) {
      expect(await validate(Object.assign(new GpsPollingDto(), { historyReductionPercent }))).not.toEqual([]);
    }
    db.catalogItem.findUnique.mockResolvedValue({ metadataJson: { intervalSeconds: 120, historyReductionPercent: 20 } });
    await expect(service.savePolling({ historyFullResolutionDays: 14 }, actor)).resolves.toMatchObject({ pollIntervalMs: 120000, historyFullResolutionDays: 14, historyReductionPercent: 20 });
    expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GPS_HISTORY_RETENTION_UPDATED' }) }));
    await expect(service.savePolling({ intervalSeconds: 60 }, actor)).resolves.toMatchObject({ historyReductionPercent: 20 });
  });
  it('restores the persisted interval and reschedules without bypassing a source cooldown', async () => {
    jest.useFakeTimers();
    const { db, provider, service } = fixture();
    db.catalogItem.findUnique.mockResolvedValue({ metadataJson: { intervalSeconds: 120 } });
    try {
      await service.onModuleInit();
      await jest.advanceTimersByTimeAsync(0);
      expect((await service.live(actor)).pollIntervalMs).toBe(120000);
      await jest.advanceTimersByTimeAsync(60000);
      expect(provider.locations).toHaveBeenCalledTimes(1);
      await service.savePolling({ intervalSeconds: 45 }, actor);
      await jest.advanceTimersByTimeAsync(44999);
      expect(provider.locations).toHaveBeenCalledTimes(1);
      provider.locations.mockRejectedValueOnce(new TracksolidRateLimitError(120000, '1006'));
      await jest.advanceTimersByTimeAsync(1);
      expect(provider.locations).toHaveBeenCalledTimes(2);
      await jest.advanceTimersByTimeAsync(10000);
      await service.synchronize();
      expect(provider.listDevices).toHaveBeenCalledTimes(2);
      expect(await service.live(actor)).toMatchObject({ rateLimited: true, nextPollDelayMs: 110000 });
      expect(await service.savePolling({ intervalSeconds: 30 }, actor)).toMatchObject({ nextPollDelayMs: 110000 });
      await jest.advanceTimersByTimeAsync(109999);
      expect(provider.locations).toHaveBeenCalledTimes(2);
      await jest.advanceTimersByTimeAsync(1);
      expect(provider.locations).toHaveBeenCalledTimes(3);
      expect(await service.live(actor)).toMatchObject({ rateLimited: false, nextPollDelayMs: 30000 });
    } finally { service.onModuleDestroy(); jest.useRealTimers(); }
  });
  it('suggests only the unique matching plate; duplicate vehicle/device plates remain manual', async () => {
    const { db, provider, service } = fixture();
    expect((await service.devices(actor))[0]).toMatchObject({ imei, suggestedVehicleId: 143, detectedPlates: ['2A0490'] });
    db.vehicle.findMany.mockResolvedValueOnce([vehicle, { ...vehicle, id: 144 }]);
    expect((await service.devices(actor))[0]).toMatchObject({ suggestedVehicleId: null, ambiguous: true });
    provider.listDevices.mockResolvedValueOnce([device, { ...device, imei: '351510093667297' }]);
    expect((await service.devices(actor))[0]).toMatchObject({ suggestedVehicleId: null, ambiguous: true });
  });
  it('connects only an account-owned device with an audit event in a serializable transaction', async () => {
    const { db, service } = fixture();
    await service.connect(143, { imei, expectedImei: null }, actor);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(db.vehicle.update).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 143, gpsImei: null }), data: expect.objectContaining({ gpsImei: imei, lastGpsUpdate: null, currentLat: null }) }));
    expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 1, entityId: 143, action: 'GPS_CONNECTED', newValue: { gpsImei: imei } }) }));
  });
  it('rejects duplicate devices, stale confirmations, foreign devices and concurrent writers without changing the mapping', async () => {
    const { db, service } = fixture();
    db.vehicle.findFirst.mockResolvedValueOnce(vehicle).mockResolvedValueOnce(vehicle).mockResolvedValueOnce({ id: 999 });
    await expect(service.connect(143, { imei, expectedImei: null }, actor)).rejects.toThrow('xe khác');
    await expect(service.connect(143, { imei, expectedImei: '351510093667297' }, actor)).rejects.toThrow('đã thay đổi');
    await expect(service.connect(143, { imei: '000000000000000', expectedImei: null }, actor)).rejects.toThrow('không thuộc');
    db.$transaction.mockRejectedValueOnce({ code: 'P2034' });
    await expect(service.connect(143, { imei, expectedImei: null }, actor)).rejects.toThrow('người khác');
    expect(db.vehicle.update).not.toHaveBeenCalled();
  });
  it('limits discovery/connection to operators and GPS reads to the user scope', async () => {
    const { db, service, provider } = fixture();
    const manager = { ...actor, role: Role.FARM_MANAGER };
    await expect(service.devices(manager)).rejects.toThrow('quản trị viên');
    await expect(service.connect(143, { imei, expectedImei: null }, manager)).rejects.toThrow('quản trị viên');
    await service.live(manager, 'SNOUL');
    expect(db.vehicle.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { AND: expect.arrayContaining([{ managementUnitId: { in: [] } }, { complexCode: 'SNOUL' }]) } }));
    expect(provider.listDevices).not.toHaveBeenCalled();
  });
  it('resolves mutable names from catalogs by complex and stored region code, and returns the saved icon', async () => {
    const { db, service } = fixture();
    db.catalogItem.findMany.mockResolvedValue([
      { type: 'COMPLEX', code: 'SNOUL', name: 'KLH đã đổi tên' },
      { type: 'REGION', code: 'AD', name: 'Sai KLH', parentCode: 'KOUN_MOM' },
      { type: 'REGION', code: 'SN_AD', name: 'Khu vực từ database', parentCode: 'SNOUL', metadataJson: { vehicleRegionCode: 'AD' } },
    ]);
    db.vehicle.findMany.mockResolvedValue([{ ...vehicle, complexCode: 'SNOUL', regionCode: 'AD', gpsIcon: 'boat', catalogAttributes: { ownership: 'THUÊ' } }]);
    expect((await service.live(actor)).vehicles[0]).toMatchObject({ complexName: 'KLH đã đổi tên', regionName: 'Khu vực từ database', gpsIcon: 'boat', ownership: 'THUÊ' });
    expect(db.vehicle.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ select: expect.objectContaining({ gpsIcon: true }) }));
    db.catalogItem.findMany.mockResolvedValue([]);
    expect((await service.live(actor)).vehicles[0]).toMatchObject({ complexName: null, regionName: null });
  });
  it('never treats schema default coordinates as a received GPS fix', async () => {
    const { service } = fixture();
    expect((await service.live(actor)).vehicles[0]).toMatchObject({ currentLat: null, currentLng: null, currentLocationName: null, connectionState: 'UNLINKED' });
  });
  it('returns heading only for the GPS timestamp currently shown by the vehicle', async () => {
    const { db, provider, service } = fixture();
    db.vehicle.findMany.mockResolvedValue([{ ...vehicle, gpsImei: imei }]);
    provider.locations.mockResolvedValue([{ ...fix, direction: '90' }] as never);
    await service.synchronize();
    db.vehicle.findMany.mockResolvedValue([{ ...vehicle, gpsImei: imei, lastGpsUpdate: new Date('2026-01-22T06:00:00Z') }]);
    expect((await service.live(actor)).vehicles[0].headingDegrees).toBe(90);
    db.vehicle.findMany.mockResolvedValue([{ ...vehicle, gpsImei: imei, lastGpsUpdate: new Date('2026-01-22T06:01:00Z') }]);
    expect((await service.live(actor)).vehicles[0].headingDegrees).toBeNull();
  });
  it('persists only newer valid fixes for the same still-linked IMEI, without changing operating meters or status', async () => {
    const { db, service } = fixture();
    db.vehicle.findMany.mockResolvedValue([{ ...vehicle, gpsImei: imei }]);
    await service.synchronize();
    expect(db.vehicle.updateMany).toHaveBeenCalledWith({ where: expect.objectContaining({ id: 143, gpsImei: imei, AND: expect.arrayContaining([{ OR: [{ lastGpsUpdate: null }, { lastGpsUpdate: { lt: new Date('2026-01-22T06:00:00Z') } }] }]) }), data: { currentLat: 13.1, currentLng: 106.2, currentSpeedKmH: 0, currentLocationName: null, lastGpsUpdate: new Date('2026-01-22T06:00:00Z') } });
  });
  it('skips expired fixes and marks upstream failures unavailable without inventing coordinates', async () => {
    const { db, service, provider } = fixture();
    db.vehicle.findMany.mockResolvedValue([{ ...vehicle, gpsImei: imei }]);
    provider.locations.mockResolvedValueOnce([{ ...fix, expireFlag: '0' }]);
    await service.synchronize();
    expect(db.vehicle.updateMany).not.toHaveBeenCalled();
    expect((await service.live(actor)).vehicles[0]).toMatchObject({ connectionState: 'EXPIRED', currentLat: null, currentLng: null });
    provider.locations.mockRejectedValueOnce(new Error('Không liên lạc được Tracksolid.'));
    await service.synchronize();
    expect((await service.live(actor)).vehicles[0].connectionState).toBe('UNAVAILABLE');
  });
  it('deduplicates polling and persists newly accepted GPS fixes without evaluating geofence alerts', async () => {
    const { db, provider, speed, service } = fixture();
    const oldTime = new Date('2026-01-22T06:00:00Z');
    db.vehicle.findMany.mockResolvedValue([{ ...vehicle, gpsImei: imei, lastGpsUpdate: oldTime }]);
    await service.synchronize();
    expect(db.vehicle.updateMany).not.toHaveBeenCalled();
    expect(speed.evaluate).not.toHaveBeenCalled();
    provider.locations.mockResolvedValue([{ ...fix, gpsTime: '2026-01-22 06:00:01', locDesc: 'Nguồn', humidity: 0 }] as never);
    await Promise.all([service.synchronize(), service.synchronize()]);
    expect(provider.locations).toHaveBeenCalledTimes(2);
    expect(db.vehicle.updateMany).toHaveBeenCalledTimes(1);
    expect(speed.evaluate).not.toHaveBeenCalled();
    db.vehicle.findMany.mockResolvedValue([{ ...vehicle, gpsImei: imei, lastGpsUpdate: new Date('2026-01-22T06:00:01Z'), currentLat: 13.1, currentLng: 106.2 }]);
    await service.synchronize();
    expect(db.vehicle.updateMany).toHaveBeenCalledTimes(1);
    expect(speed.evaluate).not.toHaveBeenCalled();
    expect((await service.live(actor)).vehicles[0]).toMatchObject({ currentLocationName: 'Nguồn', tracksolidLocation: { humidity: 0 } });
  });
  it('polls sixty seconds after completion, prevents overlap, and stops its timer on shutdown', async () => {
    jest.useFakeTimers();
    const { service, provider } = fixture();
    let complete: (value: any) => void = () => {};
    provider.listDevices.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    try {
      service.onModuleInit();
      await jest.advanceTimersByTimeAsync(60000);
      expect(provider.listDevices).toHaveBeenCalledTimes(1);
      complete([device]); await jest.advanceTimersByTimeAsync(0);
      await jest.advanceTimersByTimeAsync(59999);
      expect(provider.locations).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(provider.locations).toHaveBeenCalledTimes(2);
      service.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(60000);
      expect(provider.locations).toHaveBeenCalledTimes(2);
    } finally { service.onModuleDestroy(); jest.useRealTimers(); }
  });
  it('limits frequent live queries to linked vehicles while preserving management scope', async () => {
    const { db, service } = fixture();
    await service.live({ ...actor, role: Role.FARM_MANAGER }, 'SNOUL', 'REGION', true);
    expect(db.vehicle.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { AND: [expect.objectContaining({ AND: expect.arrayContaining([{ managementUnitId: { in: [] } }, { complexCode: 'SNOUL' }, { regionCode: 'REGION' }]) }), { gpsImei: { not: null } }] } }));
  });
});
