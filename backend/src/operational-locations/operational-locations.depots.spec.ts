import { Role, Unit } from '@prisma/client';
import { OperationalLocationsService } from './operational-locations.service';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const setup = (otherActive: boolean) => {
  const db: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    operationalLocation: { findUnique: jest.fn().mockResolvedValue({ id: 3, complexCode: 'KOUN_MOM', type: 'DEPOT', active: true }), update: jest.fn() },
    managementUnitDepot: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 10 }]), count: jest.fn().mockResolvedValue(1) },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 10, depots: [{ depotId: 3, depot: { active: true } }, { depotId: 4, depot: { active: otherActive } }] }]) },
  };
  db.$transaction = jest.fn(callback => callback(db));
  return { db, service: new OperationalLocationsService(db) };
};

it('locks affected units and prevents stopping their last active depot through either endpoint', async () => {
  const { db, service } = setup(false);
  await expect(service.deactivate(3)).rejects.toThrow('bãi hoạt động cuối cùng');
  await expect(service.update(3, { active: false }, actor)).rejects.toThrow('bãi hoạt động cuối cùng');
  expect(db.$queryRaw).toHaveBeenCalled();
  expect(db.operationalLocation.update).not.toHaveBeenCalled();
});

it('allows stopping one depot when another is active and prevents moving a linked depot to a different complex', async () => {
  const { db, service } = setup(true);
  await service.deactivate(3);
  expect(db.operationalLocation.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { active: false } });
  db.operationalLocation.update.mockClear();
  await expect(service.update(3, { complexCode: 'SNOUL' }, actor)).rejects.toThrow('không được đổi KLH');
  expect(db.operationalLocation.update).not.toHaveBeenCalled();
});

it('requires choosing another primary depot before stopping the current primary', async () => {
  const { db, service } = setup(true);
  db.driverManagementUnit.findMany.mockResolvedValue([{ id: 10, mainDepotId: 3, depots: [{ depotId: 3, depot: { active: true } }, { depotId: 4, depot: { active: true } }] }]);
  await expect(service.deactivate(3)).rejects.toThrow('Chọn bãi chính khác');
  expect(db.operationalLocation.update).not.toHaveBeenCalled();
});
