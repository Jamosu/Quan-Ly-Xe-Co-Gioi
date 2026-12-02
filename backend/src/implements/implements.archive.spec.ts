import { NotFoundException } from '@nestjs/common';
import { Role, Unit, VehicleStatus } from '@prisma/client';
import { ImplementsService } from './implements.service';

const actor = { id: 7, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM };
const setup = () => {
  const current = { id: 12, status: VehicleStatus.CHO_PHAN_CONG, assignedUnitCode: 'XN Chuối DP1', managementUnitId: 9,
    updatedAt: new Date(), currentVehicleId: null as number | null, attachmentLogs: [{ id: 5 }] };
  const tx = { agriculturalImplement: { update: jest.fn(async ({ data }) => ({ ...current, ...data })) },
    fleetTransfer: { findFirst: jest.fn() }, fleetBorrowing: { findFirst: jest.fn() }, operationalAuditLog: { create: jest.fn() } };
  const db = { $transaction: jest.fn(callback => callback(tx)) };
  const service = new ImplementsService(db as never);
  const scopedRead = jest.spyOn(service, 'findOne').mockResolvedValue(current as never);
  return { current, tx, db, service, scopedRead };
};

it('checks the asset scope before archiving', async () => {
  const { service, scopedRead, db } = setup();
  scopedRead.mockRejectedValue(new NotFoundException());
  await expect(service.archive(12, 'Theo biên bản', actor)).rejects.toThrow(NotFoundException);
  expect(scopedRead).toHaveBeenCalledWith(12, actor);
  expect(db.$transaction).not.toHaveBeenCalled();
});

it('retains prior attachments and records the before and after status and reason', async () => {
  const { service, current, tx } = setup();
  const data = { status: VehicleStatus.TAM_DUNG, assignedUnitCode: 'Loại biên', managementUnitId: null };
  await expect(service.archive(12, ' Theo biên bản ', actor)).resolves.toMatchObject({ id: 12, ...data, attachmentLogs: [{ id: 5 }] });
  expect(tx.agriculturalImplement.update).toHaveBeenCalledWith({ where: { id: 12, updatedAt: current.updatedAt }, data });
  expect(tx.operationalAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    action: 'ARCHIVE_LIQUIDATED', entityType: 'IMPLEMENT', actorId: actor.id, entityId: 12, reason: 'Theo biên bản',
    oldValue: { status: 'CHO_PHAN_CONG', assignedUnitCode: 'XN Chuối DP1', managementUnitId: 9 }, newValue: data,
  }) });
});

it('requires detaching a mounted implement and resolving open loans before retirement', async () => {
  const { service, current, tx } = setup();
  current.currentVehicleId = 1;
  await expect(service.archive(12, 'Theo biên bản', actor)).rejects.toThrow('Tháo MMTB khỏi xe');
  current.currentVehicleId = null;
  tx.fleetBorrowing.findFirst.mockResolvedValue({ id: 1 });
  await expect(service.archive(12, 'Theo biên bản', actor)).rejects.toThrow('điều chuyển hoặc mượn');
  expect(tx.agriculturalImplement.update).not.toHaveBeenCalled();
});

it('blocks reactivating a retired implement from the profile editor', async () => {
  const { service, current, db } = setup();
  current.assignedUnitCode = 'Loại biên';
  await expect(service.update(12, { status: VehicleStatus.CHO_PHAN_CONG }, actor)).rejects.toThrow('đã loại biên');
  expect(db.$transaction).not.toHaveBeenCalled();
});
