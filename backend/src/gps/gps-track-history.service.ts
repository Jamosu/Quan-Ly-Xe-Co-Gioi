import { PendingReads } from '../common/utils/pending-reads';
import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { backendApplication } from '../common/utils/backend-application';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeTrack } from './gps.utils';
import { TracksolidClient, TracksolidRateLimitError } from './tracksolid.client';

export const GPS_SETTINGS_ID = 'gps-polling-settings';
export const DEFAULT_HISTORY_DAYS = 7;
export const DEFAULT_HISTORY_REDUCTION = 30;
export const MAX_HISTORY_DAYS = 365;
export const MAX_HISTORY_REDUCTION = 99;

const second = 1000;
const day = 86400 * second;
const recentReuse = 120 * second;
const hour = 3600 * second;
const pointBatch = 1000;
const syncInterval = 10 * 60 * second;
const week = 7 * day;
const vietnamOffset = 7 * hour;
const localDayStart = (ms: number) => Math.floor((ms + vietnamOffset) / day) * day - vietnamOffset;

// Only the Fleet instance explicitly configured for expiry may remove complete history.
function automaticExpiry() {
  return process.env.GPS_HISTORY_PURGE_AFTER_TWO_MONTHS === 'true' && backendApplication() === 'FLEET';
}

// Preserve the entire boundary day in UTC+7. Clamp e.g. 30 April to the last day of February.
export function twoMonthCutoff(now = Date.now()) {
  const local = new Date(now + vietnamOffset);
  const year = local.getUTCFullYear(), month = local.getUTCMonth() - 2;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(local.getUTCDate(), lastDay)) - vietnamOffset);
}

export function historyPolicy(metadata?: Prisma.JsonValue) {
  const expires = automaticExpiry();
  const values = metadata as Prisma.JsonObject | undefined;
  const days = values?.historyFullResolutionDays;
  const percent = values?.historyReductionPercent;
  return {
    ...(expires ? { historyRetentionMonths: 2 } : {}),
    historyFullResolutionDays: typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= MAX_HISTORY_DAYS ? days : DEFAULT_HISTORY_DAYS,
    historyReductionPercent: typeof percent === 'number' && Number.isInteger(percent) && percent >= 0 && percent <= MAX_HISTORY_REDUCTION ? percent : DEFAULT_HISTORY_REDUCTION,
  };
}

type TrackKey = { vehicleId: number; imei: string };
type Window = { begin: Date; end: Date };
type TrackPoint = ReturnType<typeof normalizeTrack>[number];

export function missingTrackWindows(start: Date, finish: Date, covered: Window[]): Window[] {
  let cursor = Math.ceil(+start / second) * second;
  const end = Math.floor(+finish / second) * second;
  const gaps: Window[] = [];
  for (const window of covered) {
    if (cursor > end) break;
    if (+window.end < cursor) continue;
    if (+window.begin > cursor) gaps.push({ begin: new Date(cursor), end: new Date(Math.min(end, +window.begin - second)) });
    cursor = Math.max(cursor, +window.end + second);
  }
  if (cursor <= end) gaps.push({ begin: new Date(cursor), end: new Date(end) });
  return gaps;
}

// Do not cross previously synced older windows: their points may already have been reduced.
export function nextTrackWindow(start: Date, finish: Date, covered: Window[]): Window | undefined {
  const gaps = missingTrackWindows(start, finish, covered);
  const tail = gaps[gaps.length - 1];
  if (tail && +tail.end === +finish && +tail.end - +tail.begin < syncInterval && +tail.begin > +start) gaps.pop();
  const latest = gaps[gaps.length - 1];
  if (!latest) return;
  const end = latest.end;
  const earliest = Math.max(+start, +end - week + second);
  // Recheck recent fixes for delayed uploads. Never exceed Tracksolid's 7-day window.
  const overlap = +end === +finish && +end - +latest.begin < 2 * hour ? 2 * hour : 0;
  return { begin: new Date(Math.max(+start, earliest, +latest.begin - overlap)), end };
}

export function retainedTrackTimes(points: Pick<TrackPoint, 'time'>[], percent: number): Date[] {
  const keep = Math.max(2, points.length - Math.round(points.length * percent / 100));
  if (points.length <= keep) return points.map(point => point.time);
  // Nearest evenly spaced sample indices, including both endpoints. No interpolation.
  return Array.from({ length: keep }, (_, i) =>
    points[Math.round(i * (points.length - 1) / (keep - 1))].time);
}

@Injectable()
export class GpsTrackHistoryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GpsTrackHistoryService.name);
  private readonly localReads = new PendingReads<Awaited<ReturnType<GpsTrackHistoryService['readLocalHistory']>>>();
  private readonly calendars = new PendingReads<Awaited<ReturnType<GpsTrackHistoryService['loadCalendar']>>>();
  private readonly pending = new Map<string, Promise<unknown>>();
  private timer?: NodeJS.Timeout;
  private compacting = false;
  private syncing = false;
  private stopped = false;
  private nextSync = 0;
  private linked = new Map<number, string>();

  constructor(private readonly db: PrismaService, private readonly source: TracksolidClient) {}

  onModuleInit() {
    if (backendApplication() === 'UNIT_DISPATCH') return;
    const compact = () => {
      void this.reduceOldPoints().catch(() => this.logger.warn('Chưa xử lý được hành trình GPS cũ. Hệ thống sẽ thử lại ở lượt sau.'));
    };
    this.timer = setInterval(compact, hour);
    this.timer.unref();
  }

  onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
  }

  // The live poll already verifies account ownership. Reuse that list and the same rate-limited client.
  syncLinked(keys: TrackKey[]) {
    if (!automaticExpiry() || this.stopped) return;
    this.linked = new Map(keys.map(key => [key.vehicleId, key.imei]));
    if (this.syncing || !keys.length || Date.now() < this.nextSync) return;
    this.syncing = true;
    return this.syncPass(keys).catch(error => {
      const limited = error instanceof TracksolidRateLimitError;
      this.nextSync = Date.now() + (limited ? error.retryAfterMs : 60000);
      this.logger.warn({ action: 'GPS_HISTORY_RETRY', providerCode: limited ? error.providerCode : undefined, retryAt: new Date(this.nextSync) });
    }).finally(() => { this.syncing = false; });
  }

  private async syncPass(keys: TrackKey[]) {
    const start = twoMonthCutoff();
    const finish = new Date(Math.floor(Date.now() / second) * second - second);
    let synced = 0, failed = 0;
    for (const key of keys) {
      if (this.stopped) return;
      if (this.linked.get(key.vehicleId) !== key.imei) continue;
      try {
        const covered = await this.db.gpsTrackCoverage.findMany({
          where: { ...key, end: { gte: start } }, select: { begin: true, end: true }, orderBy: { begin: 'asc' },
        });
        const window = nextTrackWindow(start, finish, covered);
        if (!window) continue;
        const points = await this.fetchWindow(key, window);
        if (this.stopped || this.linked.get(key.vehicleId) !== key.imei) continue;
        await this.store(key, window, points, true);
        synced++;
        this.logger.log({ action: 'GPS_HISTORY_SYNC', vehicleId: key.vehicleId, ...window, count: points.length });
      } catch (error) {
        if (error instanceof TracksolidRateLimitError) throw error;
        failed++;
        this.logger.warn({ action: 'GPS_HISTORY_SYNC_FAILED', vehicleId: key.vehicleId, error: error instanceof Error ? error.name : 'unknown' });
      }
    }
    if (!synced) this.nextSync = Date.now() + 60000;
    this.logger.log({ action: 'GPS_HISTORY_PASS', vehicles: keys.length, synced, failed });
  }

  private async fetchWindow(key: TrackKey, window: Window) {
    const timestamp = (value: Date) => value.toISOString().slice(0, 19).replace('T', ' ');
    const begin = +window.begin === +window.end ? new Date(+window.begin - second) : window.begin;
    const rows = await this.source.track(key.imei, timestamp(begin), timestamp(window.end));
    return normalizeTrack(rows, window.begin, window.end);
  }

  // Called only for the vehicle and IMEI already authorised by GpsService.history.
  async calendar(key: TrackKey, now = Date.now()) {
    if (!automaticExpiry()) return undefined;
    return this.calendars.run([key.vehicleId, key.imei, Math.floor(now / second)], () => this.loadCalendar(key, now));
  }

  private async loadCalendar(key: TrackKey, now: number) {
    const start = twoMonthCutoff(now), finish = new Date(now);
    const [days, coverage] = await Promise.all([
      this.db.$queryRaw<{ dayKey: string }[]>`
        SELECT DISTINCT DATE_FORMAT(DATE_ADD(time, INTERVAL 7 HOUR), '%Y-%m-%d') AS dayKey
        FROM gps_track_points
        WHERE vehicleId = ${key.vehicleId} AND imei = ${key.imei}
          AND time >= ${start} AND time <= ${finish}
        ORDER BY dayKey
      `,
      this.db.gpsTrackCoverage.findMany({
        where: { ...key, end: { gte: start }, begin: { lte: finish } },
        select: { begin: true, end: true }, orderBy: { begin: 'asc' },
      }),
    ]);
    const dateKey = (ms: number) => new Date(ms + vietnamOffset).toISOString().slice(0, 10);
    const available = days.map(row => row.dayKey);
    const availableDays = new Set(available);
    const pending: string[] = [];
    for (let ms = +start; ms <= now; ms += day) {
      const date = dateKey(ms);
      if (!availableDays.has(date) && missingTrackWindows(new Date(ms), new Date(Math.min(now, ms + day - second)), coverage).length) {
        pending.push(date);
      }
    }
    return { from: dateKey(+start), through: dateKey(now), available, pending };
  }

  async read(key: TrackKey, start: Date, finish: Date) {
    const providerUnavailable = this.source.isConfigured?.() === false;
    if (automaticExpiry() || providerUnavailable) return this.localReads.run([key.vehicleId, key.imei, start, finish],
      () => this.readLocalHistory(key, start, finish, providerUnavailable));
    const id = `${key.vehicleId}:${key.imei}`;
    const queued = this.pending.get(id);
    const work = (queued ? queued.catch(() => undefined) : Promise.resolve()).then(() => this.load(key, start, finish));
    this.pending.set(id, work);
    try { return await work; }
    finally { if (this.pending.get(id) === work) this.pending.delete(id); }
  }

  private async readLocalHistory(key: TrackKey, start: Date, finish: Date, providerUnavailable: boolean) {
    const cutoff = automaticExpiry() ? twoMonthCutoff() : start;
    const from = new Date(Math.max(+start, +cutoff));
    const inRange = from <= finish;
    const [stored, covered] = inRange ? await Promise.all([
      this.db.gpsTrackPoint.findMany({
        where: { ...key, time: { gte: from, lte: finish } }, orderBy: { time: 'asc' },
      }),
      this.db.gpsTrackCoverage.findMany({
        where: { ...key, begin: { lte: finish }, end: { gte: from } },
        select: { begin: true, end: true }, orderBy: { begin: 'asc' },
      }),
    ]) : [[], []];
    let partial = inRange && missingTrackWindows(from, finish, covered).length > 0;
    let prefix: TrackPoint[] = [];
    // A query crossing the boundary may request only the expired prefix from the provider.
    if (start < cutoff && !providerUnavailable) {
      const end = new Date(Math.min(+finish, +cutoff - second));
      const begin = new Date(Math.ceil(+start / second) * second);
      if (begin <= end) {
        try {
          await this.checkDevice(key);
          prefix = await this.fetchWindow(key, { begin, end });
        } catch (error) {
          if (!stored.length || error instanceof NotFoundException) throw error;
          partial = true;
        }
      }
    }
    return {
      partial: partial || start < cutoff && providerUnavailable,
      ...(providerUnavailable ? { providerUnavailable } : {}),
      reduced: stored.some(row => row.compacted),
      points: [...prefix, ...stored.map(({ vehicleId, imei, compacted, ...point }) => point)],
    };
  }

  private async checkDevice(key: TrackKey) {
    if (!(await this.source.listDevices()).some(device => String(device.imei) === key.imei)) {
      throw new NotFoundException('Thiết bị không thuộc tài khoản Tracksolid hiện tại.');
    }
  }

  private async load(key: TrackKey, start: Date, finish: Date) {
    const covered = await this.db.gpsTrackCoverage.findMany({
      where: { ...key, begin: { lte: finish }, end: { gte: start } },
      orderBy: { begin: 'asc' },
    });
    const gaps = missingTrackWindows(start, finish, covered);
    const latest = covered.reduce<typeof covered[number] | undefined>((best, row) => !best || row.end > best.end ? row : best, undefined);
    const lastGap = gaps[gaps.length - 1];
    const now = Date.now();
    let partial = !!(latest && lastGap && +finish >= now - recentReuse
      && +lastGap.end === Math.floor(+finish / second) * second && +lastGap.begin === +latest.end + second
      && +lastGap.end - +lastGap.begin < recentReuse && now - +latest.fetchedAt < recentReuse);
    if (partial) gaps.pop();

    let limited: TracksolidRateLimitError | undefined;
    if (gaps.length) {
      try {
        await this.checkDevice(key);
        for (const gap of gaps) {
          await this.store(key, gap, await this.fetchWindow(key, gap));
        }
      } catch (error) {
        if (!(error instanceof TracksolidRateLimitError)) throw error;
        limited = error;
        partial = true;
      }
    }

    const stored = await this.db.gpsTrackPoint.findMany({
      where: { ...key, time: { gte: start, lte: finish } },
      orderBy: { time: 'asc' },
    });
    if (limited && !stored.length) throw limited;
    return {
      partial,
      reduced: stored.some(row => row.compacted),
      points: stored.map(({ vehicleId, imei, compacted, ...point }) => point),
    };
  }

  private async store(key: TrackKey, window: Window, points: TrackPoint[], background = false) {
    await this.db.$transaction(async tx => {
      if (background && !(await tx.vehicle.findFirst({
        where: { id: key.vehicleId, gpsImei: key.imei }, select: { id: true },
      }))) throw new NotFoundException('Liên kết GPS đã thay đổi.');
      for (let offset = 0; offset < points.length; offset += pointBatch) {
        const values = points.slice(offset, offset + pointBatch).map(point => Prisma.sql`(
          ${key.vehicleId}, ${key.imei}, ${point.time}, ${point.lat}, ${point.lng}, ${point.speed},
          ${point.accOn}, ${point.retransmitted}, ${point.positionType?.slice(0, 191) ?? null},
          ${point.direction}, ${point.satellite}, ${point.ignition?.slice(0, 191) ?? null}
        )`);
        await tx.$executeRaw`
          INSERT INTO gps_track_points
            (vehicleId, imei, time, lat, lng, speed, accOn, retransmitted, positionType, direction, satellite, ignition)
          VALUES ${Prisma.join(values)}
          ON DUPLICATE KEY UPDATE lat=VALUES(lat), lng=VALUES(lng), speed=VALUES(speed),
            accOn=VALUES(accOn), retransmitted=VALUES(retransmitted), positionType=VALUES(positionType),
            direction=VALUES(direction), satellite=VALUES(satellite), ignition=VALUES(ignition)
        `;
      }
      if (background) {
        await tx.gpsTrackCoverage.deleteMany({
          where: { ...key, begin: { gte: window.begin }, end: { lte: window.end } },
        });
      }
      const row = { ...key, ...window };
      await tx.gpsTrackCoverage.upsert({ where: { vehicleId_imei_begin_end: row }, create: row, update: {} });
    }, { timeout: 30000 });
  }

  private async purgeExpiredHistory(cutoff: Date) {
    // Use the existing (compacted, time) index. Bound each delete and the work per hourly pass.
    let removed = 0;
    for (const compacted of [false, true]) {
      for (let batch = 0; batch < 50; batch++) {
        const count = await this.db.$executeRaw`
          DELETE FROM gps_track_points
          WHERE compacted = ${compacted} AND time < ${cutoff}
          ORDER BY time LIMIT 1000
        `;
        removed += count;
        if (count < pointBatch) break;
      }
    }
    const windows = await this.db.gpsTrackCoverage.deleteMany({ where: { end: { lt: cutoff } } });
    if (removed || windows.count) {
      this.logger.log({ action: 'GPS_HISTORY_EXPIRED', cutoff, points: removed, windows: windows.count });
    }
    return removed;
  }

  async reduceOldPoints() {
    if (this.compacting) return 0;
    this.compacting = true;
    try {
      const settings = await this.db.catalogItem.findUnique({ where: { id: GPS_SETTINGS_ID }, select: { metadataJson: true } });
      const { historyFullResolutionDays, historyReductionPercent } = historyPolicy(settings?.metadataJson);
      let removed = automaticExpiry() ? await this.purgeExpiredHistory(twoMonthCutoff()) : 0;
      if (!historyReductionPercent) return removed;
      const cutoff = new Date(localDayStart(Date.now()) - historyFullResolutionDays * day);
      const pending: Prisma.GpsTrackPointWhereInput[] = [];
      const beforeReduction = removed;
      for (let batch = 0; batch < 50; batch++) {
        const count = await this.db.$transaction(async tx => {
          const first = await tx.gpsTrackPoint.findFirst({
            where: { compacted: false, time: { lt: cutoff }, ...(pending.length ? { NOT: pending } : {}) },
            orderBy: { time: 'asc' },
            select: { vehicleId: true, imei: true, time: true },
          });
          if (!first) return null;
          const dayStart = localDayStart(+first.time);
          const key = { vehicleId: first.vehicleId, imei: first.imei };
          const time = { gte: new Date(dayStart), lt: new Date(dayStart + day) };
          const where = { ...key, compacted: false, time };
          if (automaticExpiry()) {
            const windows = await tx.gpsTrackCoverage.findMany({
              where: { ...key, begin: { lt: time.lt }, end: { gte: time.gte } },
              select: { begin: true, end: true }, orderBy: { begin: 'asc' },
            });
            if (missingTrackWindows(time.gte, new Date(+time.lt - second), windows).length) {
              pending.push(where);
              return 0;
            }
          }
          const points = await tx.gpsTrackPoint.findMany({
            where, orderBy: { time: 'asc' }, select: { time: true },
          });
          const keep = new Set(retainedTrackTimes(points, historyReductionPercent).map(time => +time));
          const discarded = points.filter(point => !keep.has(+point.time)).map(point => point.time);
          for (let offset = 0; offset < discarded.length; offset += pointBatch) {
            await tx.gpsTrackPoint.deleteMany({ where: { ...where, time: { in: discarded.slice(offset, offset + pointBatch) } } });
          }
          await tx.gpsTrackPoint.updateMany({ where, data: { compacted: true } });
          return discarded.length;
        }, { isolationLevel: 'Serializable', timeout: 15000 });
        if (count === null) break;
        removed += count;
      }
      if (removed > beforeReduction) {
        this.logger.log({ action: 'GPS_HISTORY_REDUCED', cutoff, historyReductionPercent, removed: removed - beforeReduction });
      }
      return removed;
    } finally { this.compacting = false; }
  }
}
