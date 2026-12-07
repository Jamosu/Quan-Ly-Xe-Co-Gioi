import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AlertsService } from '../alerts/alerts.service';
import { OperationalActor } from '../common/utils/operational-access';
import { PrismaService } from '../prisma/prisma.service';
import { GpsGeofenceSpeedDto } from './dto/gps-geofence-speed.dto';
import { fenceSpeedViolation, insideGpsFence } from './gps-geofence-speed.utils';
import { normalizeLocation } from './gps.utils';
import { OperationalRealtimeService } from '../operational-realtime/operational-realtime.service';

const speedAlertSelect = { id: true, vehicleId: true, sourceId: true, title: true, message: true, metricValue: true, thresholdValue: true, occurredAt: true, metadataJson: true, targetUrl: true } satisfies Prisma.AlertEventSelect;

@Injectable()
export class GpsGeofenceSpeedService {
  constructor(private readonly prisma: PrismaService, private readonly alerts: AlertsService, private readonly realtime: OperationalRealtimeService) {}

  rules() { return this.prisma.gpsGeofenceSpeedRule.findMany(); }

  async save(fenceId: string, dto: GpsGeofenceSpeedDto, actor: OperationalActor) {
    if (dto.minSpeedKmH !== null && dto.maxSpeedKmH !== null && dto.minSpeedKmH >= dto.maxSpeedKmH) throw new BadRequestException('Tốc độ tối thiểu phải nhỏ hơn tốc độ tối đa.');
    try {
      return await this.prisma.$transaction(async tx => {
        if (!await tx.gpsGeofence.findFirst({ where: { id: fenceId, deletedAt: null } })) throw new NotFoundException('Không tìm thấy vùng giám sát nội bộ.');
        const before = await tx.gpsGeofenceSpeedRule.findUnique({ where: { fenceId } });
        if (before && before.minSpeedKmH === dto.minSpeedKmH && before.maxSpeedKmH === dto.maxSpeedKmH) return before;
        const rule = await tx.gpsGeofenceSpeedRule.upsert({ where: { fenceId }, create: { fenceId, ...dto }, update: dto });
        await tx.alertEvent.updateMany({ where: { sourceType: 'GpsGeofenceSpeed', sourceId: fenceId, status: { in: ['OPEN', 'IN_PROGRESS'] } }, data: { status: 'RESOLVED', resolvedAt: new Date(), dedupeKey: null } });
        await tx.gpsGeofenceSpeedState.deleteMany({ where: { fenceId } });
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: null, actorId: actor.id, action: 'GPS_GEOFENCE_SPEED_UPDATED', oldValue: before ? { fenceId, minSpeedKmH: before.minSpeedKmH, maxSpeedKmH: before.maxSpeedKmH } : Prisma.JsonNull, newValue: { fenceId, ...dto }, reason: 'Cấu hình giới hạn tốc độ theo vùng giám sát' } });
        return rule;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (['P2034', 'P2002'].includes(error?.code)) throw new ConflictException('Giới hạn vừa thay đổi. Tải lại trước khi lưu.');
      throw error;
    }
  }

  async active(vehicleIds: number[]) {
    if (!vehicleIds.length) return [];
    return this.prisma.alertEvent.findMany({ where: { sourceType: 'GpsGeofenceSpeed', vehicleId: { in: vehicleIds }, status: { in: ['OPEN', 'IN_PROGRESS'] } }, select: speedAlertSelect, orderBy: { occurredAt: 'desc' } });
  }

  async detail(id: number, vehicleIds: number[]) {
    const alert = await this.prisma.alertEvent.findFirst({ where: { id, sourceType: 'GpsGeofenceSpeed', vehicleId: { in: vehicleIds } }, select: speedAlertSelect });
    if (!alert) throw new NotFoundException('Không tìm thấy sự kiện tốc độ trong phạm vi quản lý.');
    return alert;
  }

  async remove(fenceId: string, transaction?: Prisma.TransactionClient) {
    const remove = async (tx: Prisma.TransactionClient) => {
      await tx.alertEvent.updateMany({ where: { sourceType: 'GpsGeofenceSpeed', sourceId: fenceId, status: { in: ['OPEN', 'IN_PROGRESS'] } }, data: { status: 'RESOLVED', resolvedAt: new Date(), dedupeKey: null } });
      await tx.gpsGeofenceSpeedRule.deleteMany({ where: { fenceId } });
    };
    if (transaction) await remove(transaction);
    else await this.prisma.$transaction(remove);
  }

  async evaluate(samples: Map<string, ReturnType<typeof normalizeLocation>>, since: Date) {
    const fences = await this.prisma.gpsGeofence.findMany({ where: { deletedAt: null, active: true }, include: { vehicles: true } });
    const rules = (await this.rules()).filter(rule => fences.some(fence => fence.id === rule.fenceId));
    if (!rules.length) return;
    const vehicles = await this.prisma.vehicle.findMany({ where: { gpsImei: { in: [...samples.keys()] } }, select: { id: true, code: true, plate: true, gpsImei: true, complexCode: true, unit: true, managementUnitId: true, lastGpsUpdate: true } });
    for (const vehicle of vehicles) {
      const sample = samples.get(vehicle.gpsImei!);
      // The caller supplies newly accepted fixes (including retries), not the cached fleet snapshot.
      if (!sample?.gpsTime || sample.online !== true || sample.expired || !sample.activated || sample.lat === null || sample.lng === null || sample.speed === null || sample.gpsTime <= since || sample.gpsTime.getTime() > Date.now() || vehicle.lastGpsUpdate?.getTime() !== sample.gpsTime.getTime()) continue;
      for (const rule of rules) {
        const fence = fences.find(item => item.id === rule.fenceId);
        const inside = fence ? insideGpsFence({ lat: sample.lat, lng: sample.lng }, fence) : false;
        if (inside === null) continue;
        const assigned = !!fence && fence.vehicles.some(link => link.vehicleId === vehicle.id);
        const violation = assigned && inside ? fenceSpeedViolation(sample.speed, rule) : null;
        const created = await this.prisma.$transaction(async tx => {
          const currentFence = await tx.gpsGeofence.findFirst({ where: { id: rule.fenceId, deletedAt: null, active: true } });
          if (!currentFence || currentFence.updatedAt.getTime() !== fence!.updatedAt.getTime()) return;
          const currentRule = await tx.gpsGeofenceSpeedRule.findUnique({ where: { fenceId: rule.fenceId } });
          if (currentRule?.updatedAt.getTime() !== rule.updatedAt.getTime()) return;
          const current = await tx.vehicle.findUnique({ where: { id: vehicle.id }, select: { gpsImei: true, lastGpsUpdate: true, complexCode: true, unit: true, managementUnitId: true } });
          if (current?.gpsImei !== vehicle.gpsImei || current.lastGpsUpdate?.getTime() !== sample.gpsTime!.getTime()) return;
          let boundaryAlertId: number | undefined;
          if (assigned) {
            const linkWhere = { fenceId_vehicleId: { fenceId: rule.fenceId, vehicleId: vehicle.id } };
            const link = await tx.gpsGeofenceVehicle.findUnique({ where: linkWhere });
            if (!link) return;
            if (!link.lastSampleAt || link.lastSampleAt < sample.gpsTime!) {
              const previousInside = link.lastGpsImei === vehicle.gpsImei ? link.lastInside : null;
              const transition = previousInside !== null && previousInside !== inside ? inside ? 'in' : 'out' : null;
              if (transition && Array.isArray(fence!.alerts) && fence!.alerts.includes(transition)) {
                const event = await this.alerts.emit({ dedupeKey: `GPS:FENCE:BOUNDARY:${rule.fenceId}:${vehicle.id}:${sample.gpsTime!.getTime()}`, sourceType: 'GpsGeofenceBoundary', sourceId: rule.fenceId, category: 'GPS', alertType: transition === 'in' ? 'GEOFENCE_ENTER' : 'GEOFENCE_EXIT', severity: 'WARNING', title: transition === 'in' ? 'Xe vào vùng giám sát' : 'Xe ra khỏi vùng giám sát', message: `${vehicle.plate || vehicle.code} · ${fence!.name}: ${transition === 'in' ? 'vào vùng' : 'ra khỏi vùng'}.`, vehicleId: vehicle.id, complexCode: current.complexCode, unit: current.unit, managementUnitId: current.managementUnitId ?? undefined, occurredAt: sample.gpsTime!, location: fence!.name, targetUrl: `/gps/realtime?vehicleId=${vehicle.id}&fenceId=${encodeURIComponent(rule.fenceId)}`, metadataJson: { fenceId: rule.fenceId, fenceName: fence!.name, lat: sample.lat, lng: sample.lng, sampleTime: sample.gpsTime!.toISOString(), transition } }, tx);
                boundaryAlertId = event?.id;
              }
              await tx.gpsGeofenceVehicle.update({ where: linkWhere, data: { lastInside: inside, lastSampleAt: sample.gpsTime!, lastGpsImei: vehicle.gpsImei } });
            }
          }
          const where = { fenceId_vehicleId: { fenceId: rule.fenceId, vehicleId: vehicle.id } };
          const previous = await tx.gpsGeofenceSpeedState.findUnique({ where });
          if (!assigned && !previous) return;
          if (previous && previous.lastSampleAt >= sample.gpsTime!) return;
          const changed = !previous || previous.violation !== violation || previous.gpsImei !== vehicle.gpsImei || previous.ruleUpdatedAt.getTime() !== rule.updatedAt.getTime();
          const oldKey = previous?.episodeStartedAt && previous.violation ? `GPS:FENCE:${rule.fenceId}:${vehicle.id}:${previous.episodeStartedAt.getTime()}` : null;
          if (changed && oldKey) await this.alerts.resolveByDedupeKey(oldKey, tx);
          const episodeStartedAt = changed ? violation ? sample.gpsTime! : null : previous!.episodeStartedAt;
          let alertId: number | undefined;
          if (changed && violation) {
            const title = violation === 'HIGH' ? 'Vượt tốc độ tối đa trong vùng' : 'Chạy dưới tốc độ tối thiểu trong vùng';
            const threshold = violation === 'HIGH' ? rule.maxSpeedKmH! : rule.minSpeedKmH!;
            const event = await this.alerts.emit({ dedupeKey: `GPS:FENCE:${rule.fenceId}:${vehicle.id}:${episodeStartedAt!.getTime()}`, sourceType: 'GpsGeofenceSpeed', sourceId: rule.fenceId, category: 'GPS', alertType: `GEOFENCE_SPEED_${violation}`, severity: 'WARNING', title,
              message: `${vehicle.plate || vehicle.code} · ${fence!.name}: ${sample.speed} km/h, ${violation === 'HIGH' ? 'giới hạn trên' : 'giới hạn dưới'} ${threshold} km/h.`,
              metricValue: sample.speed!, thresholdValue: threshold, metricUnit: 'km/h', vehicleId: vehicle.id, complexCode: current.complexCode, unit: current.unit, managementUnitId: current.managementUnitId ?? undefined, occurredAt: sample.gpsTime!, location: fence!.name,
              targetUrl: `/gps/realtime?vehicleId=${vehicle.id}&fenceId=${encodeURIComponent(rule.fenceId)}`,
              metadataJson: { fenceId: rule.fenceId, fenceName: fence!.name, lat: sample.lat, lng: sample.lng, sampleTime: sample.gpsTime!.toISOString(), violation },
            }, tx);
            if (event) { alertId = event.id; await tx.alertEvent.update({ where: { id: event.id }, data: { targetUrl: `/gps/realtime?vehicleId=${vehicle.id}&fenceId=${encodeURIComponent(rule.fenceId)}&alertId=${event.id}` } }); }
          }
          const data = { gpsImei: vehicle.gpsImei!, lastSampleAt: sample.gpsTime!, violation, episodeStartedAt, ruleUpdatedAt: rule.updatedAt };
          await tx.gpsGeofenceSpeedState.upsert({ where, create: { fenceId: rule.fenceId, vehicleId: vehicle.id, ...data }, update: data });
          return alertId || boundaryAlertId ? { id: (alertId || boundaryAlertId)!, unit: current.unit, entityType: alertId ? 'GpsGeofenceSpeed' : 'GpsGeofenceBoundary' } : null;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        if (created) this.realtime.publish({ entityType: created.entityType, entityId: created.id, unit: created.unit });
      }
    }
  }
}
