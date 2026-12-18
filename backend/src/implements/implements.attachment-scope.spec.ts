import { EquipmentUsageMode, ImplementRequirement, Role, Unit, VehicleStatus } from '@prisma/client';
import { ImplementsService } from './implements.service';

describe('attachment target access', () => {
  const manager = { id: 9, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM };
  function fixture(targetUnitId: number) {
    const target = { id: 2, code: 'CHT-MĐA-001', managementUnitId: targetUnitId, status: VehicleStatus.CHO_PHAN_CONG, vehicleTypeId: 3, vehicleType: { isAssignable: true, implementRequirement: ImplementRequirement.OPTIONAL } };
    const db = {
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 11, complexCode: 'KOUN_MOM', isManagerProjection: false }]) },
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 11, parentId: null, complexCode: 'KOUN_MOM' }]) },
      vehicle: { findFirst: jest.fn(async ({ where }) => !where.managementUnitId || where.managementUnitId.in.includes(targetUnitId) ? target : null) },
      agriculturalImplement: { update: jest.fn().mockResolvedValue({ id: 1 }) },
      implementAttachmentLog: { create: jest.fn().mockResolvedValue({ id: 4 }) },
      $transaction: jest.fn(async queries => Promise.all(queries)),
    };
    const service = new ImplementsService(db as never);
    jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1, code: 'MMTB-1', status: VehicleStatus.CHO_PHAN_CONG, usageMode: EquipmentUsageMode.ATTACHABLE, compatibleVehicleTypes: [{ vehicleTypeId: 3 }] } as never);
    return { db, service };
  }

  it('rejects a vehicle outside the manager scope without changing the implement or history', async () => {
    const { db, service } = fixture(22);
    await expect(service.attachToVehicle(1, { vehicleId: 2 }, manager)).rejects.toThrow('Không tìm thấy xe');
    expect(db.vehicle.findFirst).toHaveBeenCalledWith({ where: { id: 2, managementUnitId: { in: [11] } }, include: { vehicleType: true } });
    expect(db.agriculturalImplement.update).not.toHaveBeenCalled();
    expect(db.implementAttachmentLog.create).not.toHaveBeenCalled();
  });

  it.each([Role.FARM_MANAGER, Role.SUPER_ADMIN])('allows %s to attach to a vehicle within their access', async role => {
    const { db, service } = fixture(role === Role.SUPER_ADMIN ? 22 : 11);
    await service.attachToVehicle(1, { vehicleId: 2 }, { ...manager, role });
    expect(service.findOne).toHaveBeenCalledWith(1, { ...manager, role });
    expect(db.agriculturalImplement.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ currentVehicleId: 2 }) }));
    expect(db.implementAttachmentLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 9, vehicleId: 2 }) }));
  });
});
