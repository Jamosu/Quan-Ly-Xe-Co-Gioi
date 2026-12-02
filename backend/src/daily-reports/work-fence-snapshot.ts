import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { fenceGeometry } from '../gps/gps-geofence-speed.utils';
import { ReportValues } from './daily-report-values';

export async function workFenceChoices(tx: Prisma.TransactionClient, vehicleIds: number[]) {
  if (!vehicleIds.length) return [];
  const fences = await tx.gpsGeofence.findMany({ where: { active: true, deletedAt: null, type: { in: ['circle', 'polygon'] }, vehicles: { some: { vehicleId: { in: vehicleIds } } } }, select: { id: true, name: true, vehicles: { select: { vehicleId: true } } }, orderBy: { name: 'asc' } });
  return fences.map(fence => ({ id: fence.id, name: fence.name, vehicleIds: fence.vehicles.map(row => row.vehicleId).filter(id => vehicleIds.includes(id)) }));
}
export async function workFenceSnapshot(tx: Prisma.TransactionClient, vehicleId: number | undefined, fenceId: string | null | undefined): Promise<ReportValues> {
  if (!fenceId) return { workFenceId: null, workFenceSnapshot: null };
  if (!vehicleId) throw new BadRequestException('Ranh giới GPS chỉ áp dụng cho xe có thiết bị GPS.');
  const fence = await tx.gpsGeofence.findFirst({ where: { id: fenceId, active: true, deletedAt: null, vehicles: { some: { vehicleId } } } });
  if (!fence || !['circle', 'polygon'].includes(fence.type) || !fenceGeometry(fence).points.length) throw new BadRequestException('Chọn ranh giới GPS hợp lệ đã gắn với xe.');
  return { workFenceId: fence.id, workFenceSnapshot: JSON.stringify({ id: fence.id, name: fence.name, type: fence.type, points: fence.points, radius: fence.radius, updatedAt: fence.updatedAt.toISOString() }) };
}
