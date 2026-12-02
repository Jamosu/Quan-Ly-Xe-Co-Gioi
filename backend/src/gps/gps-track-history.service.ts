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

export function historyPolicy(metadata?: Prisma.JsonValue) {
  const values = metadata as Prisma.JsonObject | undefined;
  const days = values?.historyFullResolutionDays;
  const percent = values?.historyReductionPercent;
  return {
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

export function retainedTrackTimes(points: Pick<TrackPoint, 'lat' | 'lng' | 'time' | 'accOn'>[], percent: number): Date[] {
  const keep = Math.max(2, Math.round(points.length * (1 - percent / 100)));
  if (points.length <= keep) return points.map(point => point.time);
  const retained = [points[0].time];
  const buckets = keep - 2;
  for (let bucket = 0; bucket < buckets; bucket++) {
    const from = 1 + Math.floor(bucket * (points.length - 2) / buckets);
    const to = 1 + Math.floor((bucket + 1) * (points.length - 2) / buckets);
    const middle = (from + to - 1) / 2;
    let best = from;
    let bestScore = -1;
    for (let i = from; i < to; i++) {
      const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
      const area = Math.abs((b.lat - a.lat) * (c.lng - a.lng) - (b.lng - a.lng) * (c.lat - a.lat));
      const accChange = a.accOn != null && b.accOn != null && a.accOn !== b.accOn;
      const score = area + Number(accChange);
      if (score > bestScore || score === bestScore && Math.abs(i - middle) < Math.abs(best - middle)) {
        best = i;
        bestScore = score;
      }
    }
    retained.push(points[best].time);
  }
  retained.push(points[points.length - 1].time);
  return retained;
}

@Injectable()
export class GpsTrackHistoryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GpsTrackHistoryService.name);
  private readonly pending = new Map<string, Promise<unknown>>();
  private timer?: NodeJS.Timeout;
  private compacting = false;

  constructor(private readonly db: PrismaService, private readonly source: TracksolidClient) {}

  onModuleInit() {
    if (backendApplication() === 'UNIT_DISPATCH') return;
    const compact = () => {
      void this.reduceOldPoints().catch(() => this.logger.warn('Chưa giảm được dữ liệu GPS cũ. Hệ thống sẽ thử lại ở lượt sau.'));
    };
    this.timer = setInterval(compact, hour);
    this.timer.unref();
  }

  onModuleDestroy() { clearInterval(this.timer); }

  async read(key: TrackKey, start: Date, finish: Date) {
    const id = `${key.vehicleId}:${key.imei}`;
    const queued = this.pending.get(id);
    const work = (queued ? queued.catch(() => undefined) : Promise.resolve()).then(() => this.load(key, start, finish));
    this.pending.set(id, work);
    try { return await work; }
    finally { if (this.pending.get(id) === work) this.pending.delete(id); }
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
        if (!(await this.source.listDevices()).some(device => String(device.imei) === key.imei)) {
          throw new NotFoundException('Thiết bị không thuộc tài khoản Tracksolid hiện tại.');
        }
        for (const gap of gaps) {
          const timestamp = (value: Date) => value.toISOString().slice(0, 19).replace('T', ' ');
          const sourceBegin = +gap.begin === +gap.end ? new Date(+gap.begin - second) : gap.begin;
          const rows = await this.source.track(key.imei, timestamp(sourceBegin), timestamp(gap.end));
          await this.store(key, gap, normalizeTrack(rows, gap.begin, gap.end));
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

  private async store(key: TrackKey, window: Window, points: TrackPoint[]) {
    await this.db.$transaction(async tx => {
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
      const row = { ...key, ...window };
      await tx.gpsTrackCoverage.upsert({ where: { vehicleId_imei_begin_end: row }, create: row, update: {} });
    }, { timeout: 15000 });
  }

  async reduceOldPoints() {
    if (this.compacting) return 0;
    this.compacting = true;
    try {
      const settings = await this.db.catalogItem.findUnique({ where: { id: GPS_SETTINGS_ID }, select: { metadataJson: true } });
      const { historyFullResolutionDays, historyReductionPercent } = historyPolicy(settings?.metadataJson);
      if (!historyReductionPercent) return 0;
      const cutoff = new Date(Math.floor((Date.now() - historyFullResolutionDays * day) / day) * day);
      let removed = 0;
      for (let batch = 0; batch < 50; batch++) {
        const count = await this.db.$transaction(async tx => {
          const first = await tx.gpsTrackPoint.findFirst({
            where: { compacted: false, time: { lt: cutoff } },
            orderBy: { time: 'asc' },
            select: { vehicleId: true, imei: true, time: true },
          });
          if (!first) return null;
          const dayStart = Math.floor(+first.time / day) * day;
          const where = { vehicleId: first.vehicleId, imei: first.imei, compacted: false, time: { gte: new Date(dayStart), lt: new Date(dayStart + day) } };
          const points = await tx.gpsTrackPoint.findMany({
            where, orderBy: { time: 'asc' }, select: { time: true, lat: true, lng: true, accOn: true },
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
      return removed;
    } finally { this.compacting = false; }
  }
}
