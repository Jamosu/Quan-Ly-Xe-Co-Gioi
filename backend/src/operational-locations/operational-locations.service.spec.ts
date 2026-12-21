import { PrismaService } from '../prisma/prisma.service';
import { OperationalLocationsService } from './operational-locations.service';

it('intersects an A06 depot filter with explicit whole-complex grants', async () => {
  const db = { driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ complexCode: 'KM' }]) },
    operationalLocation: { findMany: jest.fn().mockResolvedValue([]) } };
  const service = new OperationalLocationsService(db as unknown as PrismaService);
  await service.findAll({ type: 'DEPOT', complexCode: 'OTHER' }, { id: 4, role: 'FARM_MANAGER', permissionGroup: { code: 'A06' } } as any);
  expect(db.driverManagementAccessScope.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId: 4, managementUnitId: null, isManagerProjection: false },
  }));
  expect(db.operationalLocation.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ complexCode: 'OTHER', AND: [{ complexCode: { in: ['KM'] } }] }),
  }));
});

it('protects referenced depots even when their foreign keys allow SetNull', async () => {
  const location = { findUnique: jest.fn().mockResolvedValue({ id: 7, _count: { vehicles: 1, managementUnits: 0 } }), delete: jest.fn() };
  const service = new OperationalLocationsService({ operationalLocation: location } as unknown as PrismaService);
  await expect(service.remove(7, { role: 'SUPER_ADMIN' } as any)).rejects.toThrow('dữ liệu tham chiếu');
  expect(location.delete).not.toHaveBeenCalled();
  location.findUnique.mockResolvedValue({ id: 7, _count: { vehicles: 0, managementUnits: 0 } });
  await service.remove(7, { role: 'SUPER_ADMIN' } as any);
  expect(location.delete).toHaveBeenCalledWith({ where: { id: 7 } });
});

it.each(['A03','A04'])('requires both existing and destination units for %s and denies retyping', async code => {
  const actor = { id: 4, application: 'FLEET', role:'FARM_MANAGER', employeeRecordId: 4, permissionGroup:{ code, isActive:true, permissions:{ worksites:['view','create','edit','delete'] } } } as any;
  const location = { id:1, type:'DEPOT', complexCode:'KM', enterpriseCode:'XN', _count:{} };
  const db: any = {
    employeeRecord: { findUnique: jest.fn().mockResolvedValue({ status: 'Đang làm việc', softwareRole: code, complex: 'KM', responsibleUnits: [{ id: 1, complexCode: 'KM' }] }) },
    driverManagementUnit: { findMany: jest.fn(({ where }) => where.code ? [{id:where.code === 'XN' ? 1 : 2}] : [{id:1, code:'XN', complexCode:'KM'}]) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId:1, complexCode:'KM' }]) },
    operationalLocation: { findUnique: jest.fn().mockResolvedValue(location), findFirst: jest.fn().mockResolvedValue(location), delete:jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new OperationalLocationsService(db);
  await expect(service.update(1, { enterpriseCode:'OTHER' }, actor)).rejects.toThrow('ngoài phạm vi');
  await expect(service.update(1, { type:'OTHER' }, actor)).rejects.toThrow('bãi xe');
  await expect(service.createWorksite({ type:'WORKSITE', code:'A', name:'B', complexCode:'KM', enterpriseCode:'OTHER' }, actor)).rejects.toThrow('ngoài phạm vi');
  db.operationalLocation.findFirst.mockResolvedValue(null);
  await expect(service.remove(1, actor)).rejects.toThrow('ngoài phạm vi');
  expect(db.operationalLocation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
    unitDepots:{none:{managementUnitId:{notIn:[1]}}}, managementUnits:{none:{id:{notIn:[1]}}}
  }) }));
  expect(db.$transaction).not.toHaveBeenCalled();
  expect(db.operationalLocation.delete).not.toHaveBeenCalled();
});
