import { PendingReads } from '../common/utils/pending-reads';
import { delegatedAdministration } from '../permissions/permission-catalog';
import { entryComplexes } from '../permissions/entry-scope';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { fleetLocalDay } from '../common/utils/fleet-record-code';
import { workSupplementalKey } from '../fleet-work/fleet-work-assets';
import { workDayWindow } from '../fleet-work/fleet-work-schedule';
import { permits } from '../permissions/permission-catalog';
import { backendApplication } from '../common/utils/backend-application';
import { liquidatedVehicleWhere } from '../common/utils/vehicle-lifecycle';
import { TracksolidClient, TracksolidRateLimitError } from './tracksolid.client';
import { tracksolidFields, tracksolidDeviceFields, tracksolidAlarmFields } from './tracksolid-fields';
import { devicePlates, finiteNumber, gpsAlarmKind, gpsDate, gpsOfflineOver7Days, gpsPeriod, gpsPoint, normalizeLocation, normalizePlate } from './gps.utils';
import { gpsIconData } from './gps-vehicle-icons.service';
import { GpsConnectionDto } from './dto/gps-connection.dto';
import { GpsAlarmsDto, GpsFenceDto, GpsPeriodDto, GpsReportAlertSummaryDto, UpdateGpsFenceDto } from './dto/gps-query.dto';
import { rentalOwnership } from '../common/utils/rental';
import { GpsGeofenceSpeedService } from './gps-geofence-speed.service';
import { fenceGeometry, validFenceDefinition } from './gps-geofence-speed.utils';
import { GPS_POLL_INTERVALS, GpsPollingDto } from './dto/gps-polling.dto';
import { withVehicleFuelQuotas } from '../vehicles/vehicle-fuel-quota';
import { receivedLoanProfileScope } from '../vehicles/fleet-profile-history-access';
import { GPS_SETTINGS_ID, GpsTrackHistoryService, MAX_HISTORY_DAYS, MAX_HISTORY_REDUCTION, historyPolicy, twoMonthCutoff } from './gps-track-history.service';

const gpsVehicleWhere: Prisma.VehicleWhereInput = { OR: [{ assignedUnitCode: null }, { NOT: liquidatedVehicleWhere }] };
const vehicleSelect = {
  id: true, code: true, name: true, plate: true,
  category: true, vehicleTypeId: true, catalogAttributes: true,
  vehicleType: { select: { id: true, code: true, name: true, category: true } },
  complexCode: true, regionCode: true, managementUnitId: true,
  managementUnit: {
    select: {
      id: true, code: true, name: true, managerName: true, managerPhone: true,
      parent: { select: { id: true, code: true, name: true } },
    },
  },
  assignedUnitCode: true, status: true,
  fuelTankCapacity: true, fuelQuotaRate: true, fuelQuotaUnit: true, importMetadata: true, totalMachineHours: true, odoKm: true,
  manufacturer: true, modelName: true, managerName: true, managerPhone: true,
  defaultDriver: { select: { id: true, fullName: true, phone: true, code: true } },
  gpsIcon: true, gpsImei: true, currentLat: true, currentLng: true, currentSpeedKmH: true,
  currentLocationName: true, lastGpsUpdate: true, updatedAt: true,
} satisfies Prisma.VehicleSelect;

type GpsAssignedWork = {
  id: number; title: string; plannedQuantity: number | null; outputUnit: string | null;
  workLocation: string; startAt: Date; endAt: Date; driverName: string;
};

@Injectable()
export class GpsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GpsService.name);
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private pollIntervalMs = 60000;
  private pollDelayMs = 60000;
  private retryNotBefore = 0;
  private syncRequest?: Promise<void>;
  private samples = new Map<string, ReturnType<typeof normalizeLocation>>();
  private deviceMetadata = new Map<string, Record<string, unknown>>();
  private lastSyncedAt: Date | null = null;
  private lastError: string | null = null;
  private retention = historyPolicy();

  constructor(private readonly prisma: PrismaService, private readonly tracksolid: TracksolidClient, private readonly speed: GpsGeofenceSpeedService, private readonly trackHistory: GpsTrackHistoryService) {}

  async onModuleInit() {
    this.pollIntervalMs = this.tracksolid.pollIntervalMs || 60000;
    try {
      const row = await this.prisma.catalogItem.findUnique({ where: { id: GPS_SETTINGS_ID } });
      const seconds = (row?.metadataJson as Prisma.JsonObject | null)?.intervalSeconds;
      if (typeof seconds === 'number' && GPS_POLL_INTERVALS.includes(seconds)) this.pollIntervalMs = seconds * 1000;
      this.retention = historyPolicy(row?.metadataJson);
    } catch { this.logger.warn('Chưa đọc được chu kỳ GPS đã lưu; dùng cấu hình mặc định.'); }
    this.pollDelayMs = this.pollIntervalMs;
    if (this.stopped || backendApplication() === 'UNIT_DISPATCH' || !this.tracksolid.isConfigured()) return;
    this.stopped = false;
    void this.poll();
  }

  onModuleDestroy() { this.stopped = true; if (this.timer) clearTimeout(this.timer); }

  private async poll() {
    this.timer = undefined;
    await this.synchronize();
    if (!this.stopped) this.schedulePoll();
  }

  private schedulePoll() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.poll(), this.pollDelayMs);
    this.timer.unref();
  }

  async savePolling(dto: GpsPollingDto, actor: OperationalActor) {
    const { intervalSeconds, historyFullResolutionDays, historyReductionPercent } = dto;
    const updateRetention = historyFullResolutionDays !== undefined || historyReductionPercent !== undefined;
    if (actor.role !== Role.SUPER_ADMIN &&
      ((intervalSeconds !== undefined || !updateRetention) && !delegatedAdministration(actor, 'gpsPollingAdministration', 'polling') ||
       updateRetention && !delegatedAdministration(actor, 'gpsPollingAdministration', 'retention')))
      throw new ForbiddenException('Cần Admin hoặc quyền đổi cài đặt GPS dùng chung.');
    if ((intervalSeconds !== undefined || !updateRetention) && !GPS_POLL_INTERVALS.includes(intervalSeconds!)) throw new BadRequestException('Chọn chu kỳ GPS 30, 45, 60 hoặc 120 giây.');
    if (historyFullResolutionDays !== undefined && (!Number.isInteger(historyFullResolutionDays) || historyFullResolutionDays < 1 || historyFullResolutionDays > MAX_HISTORY_DAYS)
      || historyReductionPercent !== undefined && (!Number.isInteger(historyReductionPercent) || historyReductionPercent < 0 || historyReductionPercent > MAX_HISTORY_REDUCTION)) {
      throw new BadRequestException('Số ngày giữ nguyên và tỷ lệ giảm điểm GPS nằm ngoài phạm vi cho phép.');
    }
    let saved: { intervalSeconds: number; historyFullResolutionDays: number; historyReductionPercent: number };
    try {
      saved = await this.prisma.$transaction(async tx => {
        const previous = await tx.catalogItem.findUnique({ where: { id: GPS_SETTINGS_ID } });
        const metadata = (previous?.metadataJson ?? {}) as Prisma.JsonObject;
        const priorRetention = historyPolicy(metadata);
        const next = {
          intervalSeconds: intervalSeconds ?? (typeof metadata.intervalSeconds === 'number' && GPS_POLL_INTERVALS.includes(metadata.intervalSeconds) ? metadata.intervalSeconds : this.pollIntervalMs / 1000),
          historyFullResolutionDays: historyFullResolutionDays ?? priorRetention.historyFullResolutionDays,
          historyReductionPercent: historyReductionPercent ?? priorRetention.historyReductionPercent,
        };
        const data = { metadataJson: { ...metadata, ...next }, updatedUser: `User #${actor.id}` };
        // GPS configuration uses the existing protected GPS catalog; this row is not a map layer.
        await tx.catalogItem.upsert({ where: { id: GPS_SETTINGS_ID }, create: { id: GPS_SETTINGS_ID, code: 'GPS_POLLING_SETTINGS', normalizedKey: 'GPS_POLLING_SETTINGS', name: 'Cài đặt GPS', type: 'GPS_MAP_LAYER', ...data }, update: data });
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: updateRetention ? 'GPS_HISTORY_RETENTION_UPDATED' : 'GPS_POLLING_UPDATED', reason: updateRetention ? 'Đổi chính sách giữ điểm hành trình GPS' : 'Đổi chu kỳ cập nhật GPS dùng chung', oldValue: { intervalSeconds: this.pollIntervalMs / 1000, ...priorRetention, ...metadata }, newValue: data.metadataJson } });
        return next;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error?.code === 'P2034') throw new ConflictException('Chu kỳ vừa được cập nhật. Tải lại trước khi đổi.');
      throw new ServiceUnavailableException('Không lưu được chu kỳ GPS. Cấu hình hiện tại được giữ nguyên.');
    }
    this.pollIntervalMs = saved.intervalSeconds * 1000;
    this.retention = historyPolicy(saved);
    this.pollDelayMs = Math.max(this.pollIntervalMs, this.retryNotBefore - Date.now());
    if (intervalSeconds !== undefined && this.timer && !this.stopped) this.schedulePoll();
    return { pollIntervalMs: this.pollIntervalMs, nextPollDelayMs: this.pollDelayMs, ...this.retention };
  }

  private async vehicleWhere(actor: OperationalActor, complexCode?: string, regionCode?: string, unitScope?: number[] | null): Promise<Prisma.VehicleWhereInput> {
    const allowedIds = unitScope === undefined ? await scopedManagementUnitIds(this.prisma, actor) : unitScope;
    const received = allowedIds ? receivedLoanProfileScope(actor, allowedIds) : [];
    return { AND: [gpsVehicleWhere, ...(allowedIds ? [received.length ? { OR: [{ managementUnitId: { in: allowedIds } }, ...received] } : { managementUnitId: { in: allowedIds } }] : []), ...(complexCode && complexCode !== 'ALL' ? [{ complexCode }] : []), ...(regionCode && regionCode !== 'ALL' ? [{ regionCode }] : [])] };
  }

  private async vehicleAssignments(vehicleIds: number[], unitScope: number[] | null) {
    const result = new Map<number, { assignmentsToday: GpsAssignedWork[]; assignmentsTomorrow: GpsAssignedWork[] }>();
    if (!vehicleIds.length || unitScope?.length === 0) return result;

    const today = workDayWindow(fleetLocalDay());
    const tomorrow = workDayWindow(fleetLocalDay(today.end));
    const active = { active: true, startAt: { lt: tomorrow.end }, endAt: { gt: today.start } };
    const rows = await this.prisma.fleetWorkAssignment.findMany({
      where: {
        ...(unitScope ? { managementUnitId: { in: unitScope } } : {}),
        schedules: { some: active },
        OR: [
          { vehicleId: { in: vehicleIds } },
          { snapshotJson: { path: '$.supplementalAssetKey', string_starts_with: 'VEHICLE:' } },
        ],
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true, title: true, plannedQuantity: true, outputUnit: true, workLocation: true, vehicleId: true, snapshotJson: true,
        driverEmployee: { select: { fullName: true } },
        schedules: { where: active, orderBy: { startAt: 'asc' }, select: { startAt: true, endAt: true } },
      },
    });
    const visible = new Set(vehicleIds);
    for (const { vehicleId, snapshotJson, driverEmployee, schedules, ...work } of rows) {
      const extra = workSupplementalKey(snapshotJson);
      for (const id of new Set([vehicleId, extra?.startsWith('VEHICLE:') ? Number(extra.slice('VEHICLE:'.length)) : null])) {
        if (id == null || !visible.has(id)) continue;
        if (!result.has(id)) result.set(id, { assignmentsToday: [], assignmentsTomorrow: [] });
        const days = result.get(id)!;
        for (const schedule of schedules) {
          const assignment = { ...work, ...schedule, driverName: driverEmployee.fullName };
          if (schedule.startAt < today.end) days.assignmentsToday.push(assignment);
          if (schedule.endAt > tomorrow.start) days.assignmentsTomorrow.push(assignment);
        }
        result.set(id, days);
      }
    }
    return result;
  }

  private readonly pendingLive = new PendingReads<Awaited<ReturnType<GpsService['readLive']>>>();

  async live(actor: OperationalActor, complexCode?: string, regionCode?: string, linkedOnly = false, includeAssignments = false) {
    const unitScope = await scopedManagementUnitIds(this.prisma, actor);
    const scope = await this.vehicleWhere(actor, complexCode, regionCode, unitScope);
    const canReadAssignments = includeAssignments && actor.application !== 'UNIT_DISPATCH'
      && (actor.role === Role.SUPER_ADMIN || (!!actor.permissionGroup?.isActive && permits(actor.permissionGroup.permissions, 'workAssignments', 'view')));
    return this.pendingLive.run([scope, linkedOnly, canReadAssignments, unitScope],
      () => this.readLive(scope, linkedOnly, canReadAssignments, unitScope));
  }

  private async readLive(scope: Prisma.VehicleWhereInput, linkedOnly: boolean, canReadAssignments: boolean, unitScope: number[] | null) {
    const profiles = Promise.resolve(this.prisma.vehicle.findMany({ where: linkedOnly ? { AND: [scope, { gpsImei: { not: null } }] } : scope, select: vehicleSelect, orderBy: { code: 'asc' } }));
    const [vehicles, catalogs, vehicleTypes, assignments] = await Promise.all([
      profiles.then(rows => withVehicleFuelQuotas(this.prisma, rows)),
      this.prisma.catalogItem.findMany({
        where: { OR: [{ type: { in: ['COMPLEX', 'REGION'] }, status: 'HOAT_DONG' }, { type: 'GPS_VEHICLE_ICON' }] },
        select: { type: true, code: true, name: true, parentCode: true, metadataJson: true, status: true, deletedUser: true },
      }),
      this.prisma.vehicleType.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      canReadAssignments ? profiles.then(rows => this.vehicleAssignments(rows.filter(vehicle => vehicle.gpsImei && vehicle.lastGpsUpdate).map(vehicle => vehicle.id), unitScope)) : undefined,
    ]);
    const complexes = new Map<string, string>();
    const regions = new Map<string, Map<string, string>>();
    for (const entry of catalogs) {
      if (entry.type === 'COMPLEX' && !complexes.has(entry.code)) complexes.set(entry.code, entry.name);
      if (entry.type !== 'REGION' || entry.parentCode == null) continue;
      const code = (entry.metadataJson as { vehicleRegionCode?: string } | null)?.vehicleRegionCode || entry.code;
      const names = regions.get(entry.parentCode) ?? new Map<string, string>();
      if (!names.has(code)) names.set(code, entry.name);
      regions.set(entry.parentCode, names);
    }
    return {
      vehicleTypes, icons: catalogs.filter(item => item.type === 'GPS_VEHICLE_ICON').map(gpsIconData),
      configured: this.tracksolid.isConfigured(),
      lastSyncedAt: this.lastSyncedAt,
      error: this.lastError,
      rateLimited: this.retryNotBefore > 0,
      pollIntervalMs: this.pollIntervalMs,
      nextPollDelayMs: Math.max(this.pollIntervalMs, this.retryNotBefore - Date.now()),
      ...this.retention,
      vehicles: vehicles.map(vehicle => {
        const { importMetadata, ...profile } = vehicle;
        const sample = vehicle.gpsImei ? this.samples.get(vehicle.gpsImei) : undefined;
        const state = !vehicle.gpsImei ? 'UNLINKED' : this.lastError || !sample ? 'UNAVAILABLE'
          : sample.expired ? 'EXPIRED' : !sample.activated ? 'INACTIVE' : sample.online === false ? 'OFFLINE'
          : !sample.gpsTime ? 'NO_FIX' : sample.online === true ? 'ONLINE' : 'UNAVAILABLE';
        const device = vehicle.gpsImei ? this.deviceMetadata.get(vehicle.gpsImei) : undefined;
        const currentSample = sample?.gpsTime?.getTime() === new Date(vehicle.lastGpsUpdate ?? '').getTime() && sample?.lat === vehicle.currentLat && sample?.lng === vehicle.currentLng;
        return { ...profile, ownership: rentalOwnership(vehicle.catalogAttributes) ?? null, complexName: complexes.get(vehicle.complexCode) ?? null, regionName: vehicle.regionCode == null ? null : regions.get(vehicle.complexCode)?.get(vehicle.regionCode) ?? null, assignedUnit: vehicle.assignedUnitCode, connectionState: state, deviceModel: sample?.model ?? (typeof device?.mcType === 'string' ? device.mcType : null), sim: typeof device?.sim === 'string' ? device.sim : null, heartbeatTime: sample?.heartbeatTime ?? null, accOn: sample?.accOn ?? null, satellites: sample?.satellites ?? null,
          tracksolidDevice: device ?? null, tracksolidLocation: sample?.source ?? null,
          ...(assignments ? assignments.get(vehicle.id) ?? { assignmentsToday: [], assignmentsTomorrow: [] } : {}),
          headingDegrees: sample?.gpsTime?.getTime() === new Date(vehicle.lastGpsUpdate ?? '').getTime() ? sample.headingDegrees : null,
          offlineOver7Days: gpsOfflineOver7Days(state, sample?.heartbeatTime ?? null, vehicle.lastGpsUpdate),
          // Only a received fix is a position; schema defaults are not GPS evidence.
          currentLocationName: vehicle.gpsImei && vehicle.lastGpsUpdate && !sample?.expired && sample?.activated !== false ? currentSample ? sample?.location || vehicle.currentLocationName : vehicle.currentLocationName : null,
          currentLat: vehicle.lastGpsUpdate && !sample?.expired && sample?.activated !== false ? vehicle.currentLat : null,
          currentLng: vehicle.lastGpsUpdate && !sample?.expired && sample?.activated !== false ? vehicle.currentLng : null,
        };
      }),
    };
  }

  async devices(actor: OperationalActor) {
    this.assertConnectionRole(actor, true);
    const [devices, vehicles] = await Promise.all([
      this.tracksolid.listDevices(), this.prisma.vehicle.findMany({ where: await this.vehicleWhere(actor), select: { id: true, code: true, plate: true, gpsImei: true } }),
    ]);
    const inaccessibleLinks = actor.role === Role.SUPER_ADMIN || actor.role === Role.DISPATCHER ? [] : await this.prisma.vehicle.findMany({ where: { gpsImei: { not: null }, NOT: { id: { in: vehicles.map(row => row.id) } } }, select: { gpsImei: true } });
    const hiddenImeis = new Set(inaccessibleLinks.map(row => row.gpsImei));
    const visibleDevices = devices.filter(device => !hiddenImeis.has(String(device.imei)));
    const platesByImei = new Map(visibleDevices.map(device => [String(device.imei), devicePlates(device)]));
    return visibleDevices.map(device => {
      const plates = platesByImei.get(String(device.imei))!;
      const candidates = vehicles.filter(vehicle => !!vehicle.plate && plates.includes(normalizePlate(vehicle.plate)));
      const linked = vehicles.filter(vehicle => vehicle.gpsImei === String(device.imei));
      const samePlateDevices = visibleDevices.filter(item => platesByImei.get(String(item.imei))!.some(plate => plates.includes(plate)));
      const suggested = candidates.length === 1 && samePlateDevices.length === 1 && linked.length <= 1 && (!candidates[0].gpsImei || candidates[0].gpsImei === String(device.imei)) && (!linked.length || linked[0].id === candidates[0].id) ? candidates[0] : null;
      return {
        imei: String(device.imei), deviceName: device.deviceName || String(device.imei), model: device.mcType || null,
        source: tracksolidFields(device, tracksolidDeviceFields),
        sim: device.sim || null, expiration: device.expiration || null, detectedPlates: plates,
        linkedVehicle: linked.length === 1 ? { id: linked[0].id, code: linked[0].code, plate: linked[0].plate } : null,
        suggestedVehicleId: suggested?.id ?? null, ambiguous: candidates.length > 1 || samePlateDevices.length > 1 || linked.length > 1,
      };
    });
  }

  async addressVehicle(id: number, actor: OperationalActor, complexCode?: string, regionCode?: string) {
    const vehicle = await this.prisma.vehicle.findFirst({ where: { id, AND: await this.vehicleWhere(actor, complexCode, regionCode) }, select: { id: true, gpsImei: true, currentLat: true, currentLng: true, lastGpsUpdate: true, currentLocationName: true } });
    if (!vehicle) throw new NotFoundException('Không tìm thấy xe trong phạm vi quản lý.');
    const sample = vehicle.gpsImei ? this.samples.get(vehicle.gpsImei) : undefined;
    const point = vehicle.gpsImei && vehicle.lastGpsUpdate && !sample?.expired && sample?.activated !== false ? gpsPoint(vehicle.currentLat, vehicle.currentLng) : null;
    const sameFix = point && sample?.gpsTime?.getTime() === vehicle.lastGpsUpdate?.getTime() && sample?.lat === point.lat && sample?.lng === point.lng;
    return { vehicleId: vehicle.id, imei: vehicle.gpsImei, lat: point?.lat ?? null, lng: point?.lng ?? null, gpsTime: point ? vehicle.lastGpsUpdate : null, address: point ? (sameFix ? sample?.location : null) || vehicle.currentLocationName?.trim() || null : null };
  }

  private async vehicleWithGps(id: number, actor: OperationalActor) {
    const vehicle = await this.prisma.vehicle.findFirst({ where: { id, AND: await this.vehicleWhere(actor) }, select: vehicleSelect });
    if (!vehicle) throw new NotFoundException('Không tìm thấy xe trong phạm vi quản lý.');
    if (!vehicle.gpsImei) throw new BadRequestException('Xe chưa ghép thiết bị GPS.');
    return { ...vehicle, gpsImei: vehicle.gpsImei };
  }

  private async linkedVehicle(id: number, actor: OperationalActor) {
    const vehicle = await this.vehicleWithGps(id, actor);
    if (!(await this.tracksolid.listDevices()).some(device => String(device.imei) === vehicle.gpsImei)) throw new NotFoundException('Thiết bị không thuộc tài khoản Tracksolid hiện tại.');
    return vehicle;
  }

  async history(id: number, dto: GpsPeriodDto, actor: OperationalActor) {
    const local = this.retention.historyRetentionMonths === 2 && Date.parse(dto.begin) >= +twoMonthCutoff();
    const period = gpsPeriod(dto.begin, dto.end, true, local ? 31 : 7);
    const vehicle = await this.vehicleWithGps(id, actor);
    const key = { vehicleId: vehicle.id, imei: vehicle.gpsImei };
    const [track, calendar] = await Promise.all([
      this.trackHistory.read(key, period.start, period.finish),
      this.trackHistory.calendar(key),
    ]);
    return { ...key, begin: period.start, end: period.finish, ...track, calendar };
  }

  async alarms(dto: GpsAlarmsDto, actor: OperationalActor) {
    const period = gpsPeriod(dto.begin, dto.end, false);
    const vehicle = await this.linkedVehicle(dto.vehicleId, actor);
    const rows = await this.tracksolid.alarms(vehicle.gpsImei!, period.begin, period.end, dto.page || 1);
    const items = rows.flatMap((row, index) => {
      const time = gpsDate(row.alertTime), type = String(row.alertTypeId ?? ''), kind = gpsAlarmKind(type);
      if (!kind || (dto.kind && kind !== dto.kind) || !time || time < period.start || time > period.finish) return [];
      const speed = finiteNumber(row.speed);
      return [{ id: `${vehicle.id}-${time.getTime()}-${type}-${index}`, vehicleId: vehicle.id, code: vehicle.code, plate: vehicle.plate, imei: vehicle.gpsImei, time, positioningTime: gpsDate(row.positioningTime), kind, type, name: row.alertTypeName || row.alarmTypeName || type, point: gpsPoint(row.lat, row.lng), speed: speed !== null && speed >= 0 ? speed : null, fenceId: typeof row.geoid === 'string' ? row.geoid : null, source: tracksolidFields(row, tracksolidAlarmFields) }];
    }).sort((a, b) => b.time.getTime() - a.time.getTime());
    return { items, page: dto.page || 1, hasMore: rows.length === 100 && (dto.page || 1) < 10, limitReached: rows.length === 100 && dto.page === 10, sourceCount: rows.length };
  }

  async reportAlertSummary({ from, to }: GpsReportAlertSummaryDto, actor: OperationalActor) {
    if (actor.role === Role.DRIVER) throw new ForbiddenException('Tài xế không có quyền xem tổng hợp cảnh báo GPS.');
    if (from > to) throw new BadRequestException('Đến ngày phải bằng hoặc sau Từ ngày.');
    const start = new Date(`${from}T00:00:00+07:00`);
    const lastDay = new Date(`${to}T00:00:00+07:00`);
    const nextDay = new Date(lastDay.getTime() + 86_400_000);
    const units = await scopedManagementUnitIds(this.prisma, actor);
    const rows = await this.prisma.alertEvent.groupBy({
      by: ['managementUnitId', 'alertType'],
      where: {
        category: 'GPS',
        occurredAt: { gte: start, lt: nextDay },
        ...(units ? { managementUnitId: { in: units } } : {}),
        OR: [
          { sourceType: 'GpsGeofenceSpeed', alertType: { in: ['GEOFENCE_SPEED_HIGH', 'GEOFENCE_SPEED_LOW'] } },
          { sourceType: 'GpsGeofenceBoundary', alertType: { in: ['GEOFENCE_ENTER', 'GEOFENCE_EXIT'] } },
        ],
      },
      _count: { _all: true },
    });
    const series = { GEOFENCE_SPEED_HIGH: 'highSpeed', GEOFENCE_SPEED_LOW: 'lowSpeed', GEOFENCE_ENTER: 'entered', GEOFENCE_EXIT: 'exited' } as const;
    const blank = () => ({ highSpeed: 0, lowSpeed: 0, entered: 0, exited: 0 });
    const totals = blank();
    const unitsById = new Map<number | null, ReturnType<typeof blank>>();
    for (const row of rows) {
      const key = series[row.alertType as keyof typeof series];
      const calculated = unitsById.get(row.managementUnitId) ?? blank();
      calculated[key] += row._count._all;
      totals[key] += row._count._all;
      unitsById.set(row.managementUnitId, calculated);
    }
    return { ...totals, byUnit: [...unitsById].map(([unitId, counts]) => ({ unitId, ...counts })) };
  }

  private fenceAccess(actor: OperationalActor, action: 'create' | 'edit' | 'delete') {
    return actor.role === Role.SUPER_ADMIN || actor.role === Role.DISPATCHER ||
      actor.application === 'FLEET' && actor.role === Role.FARM_MANAGER && !!actor.permissionGroup?.isActive &&
      permits(actor.permissionGroup.permissions, 'menuGpsFences', 'view') && permits(actor.permissionGroup.permissions, 'gps', action);
  }

  async fences(actor: OperationalActor, complexCode?: string, regionCode?: string) {
    const unitScope = await scopedManagementUnitIds(this.prisma, actor);
    const vehicles = await this.prisma.vehicle.findMany({ where: await this.vehicleWhere(actor, complexCode, regionCode, unitScope), select: { id: true, code: true, plate: true } });
    const unscoped = unitScope === null;
    const global = unscoped && (!complexCode || complexCode === 'ALL') && (!regionCode || regionCode === 'ALL');
    const [fences, speedRules] = await Promise.all([
      this.prisma.gpsGeofence.findMany({ where: { deletedAt: null, ...(!global ? { OR: [{ vehicles: { some: { vehicleId: { in: vehicles.map(vehicle => vehicle.id) } } } }, ...(unscoped ? [{ vehicles: { none: {} } }] : [])] } : {}) }, include: { vehicles: { select: { vehicleId: true } } }, orderBy: { createdAt: 'desc' } }),
      this.speed.rules(),
    ]);
    return fences.flatMap(fence => {
      const linkedIds = new Set(fence.vehicles.map(link => link.vehicleId));
      const related = vehicles.filter(vehicle => linkedIds.has(vehicle.id));
      if (!global && !related.length && !(unscoped && !fence.vehicles.length)) return [];
      const { points } = fenceGeometry(fence);
      const rule = speedRules.find(item => item.fenceId === fence.id);
      const canManage = (this.fenceAccess(actor, 'edit') || this.fenceAccess(actor, 'delete')) && (global || related.length === fence.vehicles.length);
      return [{ id: fence.id, name: fence.name, type: fence.type, points, radius: fence.radius, description: fence.description, active: fence.active ?? true, color: fence.color ?? '#7c3aed', alerts: Array.isArray(fence.alerts) ? fence.alerts.filter((item): item is string => item === 'in' || item === 'out') : [], vehicles: related.map(vehicle => ({ id: vehicle.id, code: vehicle.code, plate: vehicle.plate })), canDelete: canManage, minSpeedKmH: rule?.minSpeedKmH ?? null, maxSpeedKmH: rule?.maxSpeedKmH ?? null, createdUser: fence.createdUser, updatedUser: fence.updatedUser, createdAt: fence.createdAt, updatedAt: fence.updatedAt, source: 'LOCAL' as const }];
    });
  }

  async createFence(dto: GpsFenceDto, actor: OperationalActor) {
    if (!this.fenceAccess(actor, 'create')) throw new ForbiddenException('Chưa có quyền tạo vùng GPS.');
    if (!dto.name.trim() || !validFenceDefinition(dto)) throw new BadRequestException('Nhập tên và hình học hợp lệ; đường cần ít nhất 2 điểm khác nhau liên tiếp, đa giác không tự cắt hoặc trùng đỉnh.');
    if (dto.alerts.length) throw new BadRequestException('Vùng giám sát chỉ dùng để hiển thị ranh giới.');
    if (dto.type === 'polyline' && dto.vehicleIds.length) throw new BadRequestException('Đường chỉ hiển thị trên bản đồ, không gán xe.');
    if (!dto.vehicleIds.length && await scopedManagementUnitIds(this.prisma, actor) !== null) throw new ForbiddenException('Vùng không gán xe cần quyền quản lý toàn hệ thống.');
    const scope = await this.vehicleWhere(actor);
    try {
      return await this.prisma.$transaction(async tx => {
        const vehicles = dto.vehicleIds.length ? await tx.vehicle.findMany({ where: { id: { in: dto.vehicleIds }, AND: scope }, select: { id: true, gpsImei: true } }) : [];
        if (vehicles.length !== dto.vehicleIds.length || vehicles.some(vehicle => !vehicle.gpsImei)) throw new BadRequestException('Chọn các xe đã ghép GPS trong phạm vi quản lý.');
        const fence = await tx.gpsGeofence.create({ data: { name: dto.name.trim(), type: dto.type, points: dto.points.map(point => ({ lat: point.lat, lng: point.lng })), radius: dto.type === 'circle' ? dto.radius : null, alerts: dto.alerts, description: '', active: dto.active ?? true, color: dto.color ?? '#7c3aed', createdUser: `User #${actor.id}`, updatedUser: `User #${actor.id}`, vehicles: { create: vehicles.map(vehicle => ({ vehicleId: vehicle.id })) } } });
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: 'GPS_GEOFENCE_CREATED', newValue: { fenceId: fence.id, name: fence.name, type: dto.type, points: dto.points.map(point => ({ lat: point.lat, lng: point.lng })), radius: fence.radius, vehicleIds: dto.vehicleIds, alerts: dto.alerts, active: fence.active, color: fence.color, source: 'LOCAL' }, reason: 'Lưu vùng giám sát trong hệ thống nội bộ' } });
        return { id: fence.id, warning: null };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      if (error?.code === 'P2034') throw new ConflictException('Danh sách xe vừa thay đổi. Tải lại trước khi lưu vùng.');
      throw new ServiceUnavailableException('Không lưu được vùng giám sát nội bộ. Chưa thay đổi dữ liệu.');
    }
  }

  async updateFence(id: string, dto: UpdateGpsFenceDto, actor: OperationalActor) {
    if (!this.fenceAccess(actor, 'edit')) throw new ForbiddenException('Chưa có quyền sửa vùng GPS.');
    if (!dto.name.trim() || !validFenceDefinition(dto)) throw new BadRequestException('Nhập tên và hình học khu vực/đường hợp lệ.');
    const visible = (await this.fences(actor)).find(fence => fence.id === id && fence.canDelete);
    if (!visible) throw new NotFoundException('Không tìm thấy vùng thuộc toàn bộ phạm vi quản lý.');
    if (dto.type === 'polyline' && (visible.vehicles.length || visible.alerts.length)) throw new BadRequestException('Vùng đang gán xe/cảnh báo không thể chuyển thành đường.');
    try {
      return await this.prisma.$transaction(async tx => {
        const before = await tx.gpsGeofence.findFirst({ where: { id, deletedAt: null, updatedAt: new Date(dto.expectedUpdatedAt) } });
        if (!before) throw new ConflictException('Vùng vừa thay đổi. Tải lại trước khi lưu để tránh ghi đè hình vẽ.');
        const points = dto.points.map(point => ({ lat: point.lat, lng: point.lng })), radius = dto.type === 'circle' ? dto.radius : null;
        const changed = before.type !== dto.type || before.radius !== radius || JSON.stringify(before.points) !== JSON.stringify(points) || before.active !== dto.active;
        const updated = await tx.gpsGeofence.updateMany({ where: { id, deletedAt: null, updatedAt: before.updatedAt }, data: { name: dto.name.trim(), type: dto.type, points, radius, color: dto.color, active: dto.active, updatedUser: `User #${actor.id}`, updatedAt: new Date() } });
        if (!updated.count) throw new ConflictException('Vùng vừa thay đổi. Tải lại trước khi lưu.');
        if (changed) {
          await tx.gpsGeofenceSpeedState.deleteMany({ where: { fenceId: id } });
          await tx.gpsGeofenceVehicle.updateMany({ where: { fenceId: id }, data: { lastInside: null, lastSampleAt: null, lastGpsImei: null } });
          await tx.alertEvent.updateMany({ where: { sourceId: id, sourceType: { in: ['GpsGeofenceSpeed', 'GpsGeofenceBoundary'] }, status: { in: ['OPEN', 'IN_PROGRESS'] } }, data: { status: 'RESOLVED', resolvedAt: new Date(), dedupeKey: null } });
        }
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: 'GPS_GEOFENCE_UPDATED', oldValue: { fenceId: id, name: before.name, type: before.type, points: before.points, radius: before.radius, active: before.active, color: before.color }, newValue: { fenceId: id, name: dto.name.trim(), type: dto.type, points, radius: radius ?? null, active: dto.active, color: dto.color ?? before.color, source: 'LOCAL' }, reason: 'Cập nhật hình vẽ và trạng thái vùng giám sát nội bộ' } });
        return { id, warning: null };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      if (error?.code === 'P2034') throw new ConflictException('Vùng vừa thay đổi. Tải lại trước khi lưu.');
      throw new ServiceUnavailableException('Không cập nhật được vùng nội bộ. Chưa thay đổi dữ liệu.');
    }
  }

  async deleteFence(id: string, actor: OperationalActor) {
    if (!this.fenceAccess(actor, 'delete')) throw new ForbiddenException('Chưa có quyền xóa vùng GPS.');
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || !(await this.fences(actor)).some(fence => fence.id === id && fence.canDelete)) throw new NotFoundException('Không tìm thấy vùng giám sát thuộc toàn bộ phạm vi quản lý.');
    try {
      await this.prisma.$transaction(async tx => {
        const deleted = await tx.gpsGeofence.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), updatedUser: `User #${actor.id}` } });
        if (!deleted.count) throw new NotFoundException('Vùng đã được xóa.');
        await this.speed.remove(id, tx);
        await tx.alertEvent.updateMany({ where: { sourceType: 'GpsGeofenceBoundary', sourceId: id, status: { in: ['OPEN', 'IN_PROGRESS'] } }, data: { status: 'RESOLVED', resolvedAt: new Date(), dedupeKey: null } });
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: 'GPS_GEOFENCE_DELETED', oldValue: { fenceId: id, source: 'LOCAL' }, reason: 'Ngừng vùng giám sát nội bộ; giữ lịch sử và không thay đổi Tracksolid' } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      if (error?.code === 'P2034') throw new ConflictException('Vùng vừa thay đổi. Tải lại trước khi xóa.');
      throw new ServiceUnavailableException('Không xóa được vùng nội bộ. Chưa thay đổi dữ liệu.');
    }
    return { id, warning: null };
  }

  private assertConnectionRole(actor: OperationalActor, allowSpecialist = false) {
    if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.DISPATCHER && !(allowSpecialist && actor.role === Role.FARM_MANAGER && actor.permissionGroup?.isActive && (actor.permissionGroup.code === 'A03' || actor.permissionGroup.code === 'A01' && permits(actor.permissionGroup.permissions, 'gps', 'edit')))) throw new ForbiddenException('Chỉ quản trị viên, nhân sự điều hành hoặc chuyên viên Ban Cơ giới được quản lý thiết bị GPS.');
  }

  async connect(id: number, dto: GpsConnectionDto, actor: OperationalActor) {
    this.assertConnectionRole(actor, true);
    const scope = await this.vehicleWhere(actor);
    if (actor.role === Role.FARM_MANAGER) {
      const vehicle = await this.prisma.vehicle.findFirst({ where: { id, AND: scope }, select: { complexCode: true } });
      if (!vehicle || !(await entryComplexes(this.prisma, actor)).includes(vehicle.complexCode)) throw new ForbiddenException('Ghép GPS cần phạm vi toàn KLH của Ban Cơ giới.');
    }
    if (!await this.prisma.vehicle.findFirst({ where: { id, AND: scope }, select: { id: true } })) throw new NotFoundException('Không tìm thấy xe trong phạm vi quản lý.');
    if (dto.imei && !(await this.tracksolid.listDevices()).some(device => String(device.imei) === dto.imei)) throw new NotFoundException('IMEI không thuộc tài khoản Tracksolid đã kết nối.');
    try {
      await this.prisma.$transaction(async tx => {
        const vehicle = await tx.vehicle.findFirst({ where: { id, AND: scope }, select: vehicleSelect });
        if (!vehicle) throw new NotFoundException('Không tìm thấy xe trong phạm vi quản lý.');
        if (vehicle.gpsImei !== dto.expectedImei) throw new ConflictException('Kết nối GPS đã thay đổi. Tải lại trước khi ghép.');
        if (dto.imei && await tx.vehicle.findFirst({ where: { id: { not: id }, gpsImei: dto.imei }, select: { id: true } })) throw new ConflictException('Thiết bị GPS đã được ghép với xe khác.');
        if (vehicle.gpsImei === dto.imei) return;
        await tx.vehicle.update({ where: { id, gpsImei: dto.expectedImei, AND: scope }, data: { gpsImei: dto.imei, currentLat: null, currentLng: null, currentLocationName: null, currentSpeedKmH: null, lastGpsUpdate: null, movingSince: null } });
        await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: id, actorId: actor.id, action: dto.imei ? 'GPS_CONNECTED' : 'GPS_DISCONNECTED', oldValue: { gpsImei: vehicle.gpsImei }, newValue: { gpsImei: dto.imei }, reason: 'Ghép thiết bị Tracksolid theo xác nhận của người dùng' } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (['P2034', 'P2025'].includes(error?.code)) throw new ConflictException('Kết nối GPS vừa được cập nhật bởi người khác. Tải lại và thử lại.');
      throw error;
    }
    if (this.syncRequest) await this.syncRequest;
    await this.synchronize();
    return { id, gpsImei: dto.imei, warning: this.lastError };
  }

  async connectionHistory(id: number, actor: OperationalActor) {
    if (!await this.prisma.vehicle.findFirst({ where: { id, AND: await this.vehicleWhere(actor) }, select: { id: true } })) throw new NotFoundException('Không tìm thấy xe trong phạm vi quản lý.');
    const rows = await this.prisma.operationalAuditLog.findMany({ where: { entityType: 'VEHICLE', entityId: id, action: { in: ['GPS_CONNECTED', 'GPS_DISCONNECTED'] } }, include: { actor: { select: { fullName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return rows.map(row => ({ id: row.id, at: row.createdAt, actor: row.actor.fullName, previousImei: (row.oldValue as { gpsImei?: string | null })?.gpsImei ?? null, imei: (row.newValue as { gpsImei?: string | null })?.gpsImei ?? null, reason: row.reason }));
  }

  synchronize() {
    if (Date.now() < this.retryNotBefore) return Promise.resolve();
    if (!this.syncRequest) this.syncRequest = this.sync().then(() => { this.retryNotBefore = 0; this.pollDelayMs = this.pollIntervalMs; }).catch(error => {
      this.retryNotBefore = error instanceof TracksolidRateLimitError ? Date.now() + error.retryAfterMs : 0;
      this.pollDelayMs = Math.max(this.pollIntervalMs, this.retryNotBefore - Date.now());
      this.lastError = error instanceof ServiceUnavailableException ? error.message : 'Không cập nhật được vị trí GPS. Kiểm tra kết nối backend.';
      this.logger.warn(this.lastError);
      if (error instanceof TracksolidRateLimitError) this.logger.warn({ providerMethod: error.method, providerCode: error.providerCode, retryAfterMs: error.retryAfterMs });
    }).finally(() => { this.syncRequest = undefined; });
    return this.syncRequest;
  }

  private async sync() {
    if (!this.tracksolid.isConfigured() || backendApplication() === 'UNIT_DISPATCH') return;
    const vehicles = await this.prisma.vehicle.findMany({ where: { AND: [gpsVehicleWhere, { gpsImei: { not: null } }] }, select: { id: true, gpsImei: true, lastGpsUpdate: true } });
    if (!vehicles.length) { this.trackHistory.syncLinked([]); this.lastError = null; this.lastSyncedAt = new Date(); return; }
    const devices = await this.tracksolid.listDevices();
    this.deviceMetadata = new Map(devices.map(device => [String(device.imei), tracksolidFields(device, tracksolidDeviceFields)]));
    const owned = new Set(devices.map(device => String(device.imei)));
    const imeis = [...new Set(vehicles.flatMap(vehicle => vehicle.gpsImei && owned.has(vehicle.gpsImei) ? [vehicle.gpsImei] : []))];
    const samples = new Map((await this.tracksolid.locations(imeis)).map(item => [String(item.imei), normalizeLocation(item)]));
    for (const vehicle of vehicles) {
      const sample = samples.get(vehicle.gpsImei!);
      if (!sample?.gpsTime || sample.lat === null || sample.lng === null || !vehicle.gpsImei) continue;
      const { gpsTime, lat, lng, speed, accOn, headingDegrees, satellites, positionType } = sample;
      if (vehicle.lastGpsUpdate && gpsTime <= vehicle.lastGpsUpdate) continue;
      const imei = vehicle.gpsImei;
      await this.prisma.$transaction(async tx => {
        const result = await tx.vehicle.updateMany({
          where: { id: vehicle.id, gpsImei: imei, AND: [gpsVehicleWhere, { OR: [{ lastGpsUpdate: null }, { lastGpsUpdate: { lt: gpsTime } }] }] },
          data: { currentLat: lat, currentLng: lng, currentSpeedKmH: speed, currentLocationName: sample.location, lastGpsUpdate: gpsTime },
        });
        if (result.count) await tx.gpsTrackPoint.createMany({
          data: [{ vehicleId: vehicle.id, imei, time: gpsTime, lat, lng, speed, accOn, direction: headingDegrees, satellite: satellites, positionType: positionType?.slice(0, 191) }],
          skipDuplicates: true,
        });
      });
    }
    void this.trackHistory.syncLinked(vehicles.flatMap(vehicle => vehicle.gpsImei && owned.has(vehicle.gpsImei)
      ? [{ vehicleId: vehicle.id, imei: vehicle.gpsImei }] : []));
    this.samples = samples;
    this.lastSyncedAt = new Date();
    this.lastError = null;
  }

  async speedAlert(id: number, actor: OperationalActor, complexCode?: string, regionCode?: string) {
    const vehicles = await this.prisma.vehicle.findMany({ where: await this.vehicleWhere(actor, complexCode, regionCode), select: { id: true } });
    return this.speed.detail(id, vehicles.map(vehicle => vehicle.id));
  }
}
