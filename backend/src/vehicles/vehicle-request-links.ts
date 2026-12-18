import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { workAssetWhere } from '../fleet-work/fleet-work-assets';

export function vehicleRequestWorkWindow(request: { startAt: Date; endAt: Date }) {
  const localDay = (date: Date) => new Date(+date + 7 * 3600000).toISOString().slice(0, 10);
  return {
    startAt: new Date(`${localDay(request.startAt)}T00:00:00+07:00`),
    endAt: new Date(+new Date(`${localDay(request.endAt)}T00:00:00+07:00`) + 86400000),
  };
}

export async function assertVehicleRequestWorkWindow(tx: Prisma.TransactionClient, type: 'VEHICLE' | 'IMPLEMENT', id: number, window: { startAt: Date; endAt: Date }) {
  const booking = await tx.fleetWorkSchedule.findFirst({
    where: { active: true, startAt: { lt: window.endAt }, endAt: { gt: window.startAt }, assignment: workAssetWhere(type, id) },
    select: { id: true },
  });
  if (booking) throw new ConflictException('Tài sản đã có lịch công việc trong khoảng cần xe.');
}

export async function assertVehicleRequestLink(tx: Prisma.TransactionClient, id: number, plan: string, unitId: number | null, typeId: number | null, amount: number, replacingBorrowingId?: number) {
  await tx.$queryRaw`SELECT id FROM fleet_vehicle_requests WHERE id = ${id} FOR UPDATE`;
  const request = await tx.fleetVehicleRequest.findUnique({ where: { id }, include: { transfers: { where: { stage: { notIn: ['RETURNED'] } } }, borrowings: { where: { stage: { not: 'REJECTED' }, ...(replacingBorrowingId ? { id: { not: replacingBorrowingId } } : {}) } } } });
  if (!request || request.stage !== 'APPROVED' || request.plan !== plan || request.managementUnitId !== unitId || request.vehicleTypeId !== typeId)
    throw new BadRequestException('Yêu cầu phải được duyệt đúng phương án, XN nhận và loại xe.');
  if (request.transfers.length + request.borrowings.length + amount > request.quantity)
    throw new ConflictException('Số xe liên kết vượt số lượng nhu cầu.');
  return request;
}
export async function fulfillVehicleRequest(tx: Prisma.TransactionClient, id?: number | null) {
  if (!id) return;
  await tx.$queryRaw`SELECT id FROM fleet_vehicle_requests WHERE id = ${id} FOR UPDATE`;
  const row = await tx.fleetVehicleRequest.findUniqueOrThrow({ where: { id }, include: { transfers: { where: { stage: 'COMPLETED' } }, borrowings: { where: { receivedAt: { not: null } } } } });
  if (row.stage === 'APPROVED' && row.transfers.length + row.borrowings.length >= row.quantity)
    await tx.fleetVehicleRequest.update({ where: { id }, data: { stage: 'FULFILLED', fulfilledAt: new Date(), events: [...row.events as Prisma.JsonArray, { action: 'fulfilled', actorName: 'Hệ thống', at: new Date().toISOString(), note: 'Đã nhận đủ xe theo phương án đã duyệt.' }] } });
}
