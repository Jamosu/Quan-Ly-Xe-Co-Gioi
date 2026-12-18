import {
  Application,
  DriverManagementLevel,
  DriverManagementUnitStatus,
  ManagementUnitManagerType,
  Role,
  Unit,
} from '@prisma/client';
import { DriverManagementService } from './driver-management.service';
import { validateSync } from 'class-validator';
import { CreateDriverManagementUnitDto, UpdateDriverManagementUnitDto, DriverManagementUnitFilterDto } from './dto/driver-management.dto';
import type { PrismaService } from '../prisma/prisma.service';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };

describe('DriverManagementService', () => {
  it('rejects the retired DOI classification but permits KHAC and unrelated updates', () => {
    for (const dto of [new CreateDriverManagementUnitDto(), new UpdateDriverManagementUnitDto(), new DriverManagementUnitFilterDto()]) {
      const unitTypeErrors = (unitType: string) => validateSync(Object.assign(dto, { unitType })).filter(e => e.property === 'unitType');
      expect(unitTypeErrors('DOI')).toHaveLength(1);
      expect(unitTypeErrors('KHAC')).toHaveLength(0);
    }
    expect(validateSync(Object.assign(new UpdateDriverManagementUnitDto(), { name: 'XN 1' }))).toHaveLength(0);
  });
  it('renames the unit with its location links and retains its legacy region association', async () => {
    const unit = { id: 20, code: 'XN-KM-AD', name: 'Phạm vi cơ giới', level: 'OWNER', complexCode: 'KOUN_MOM' };
    const tx = {
      $queryRaw: jest.fn(),
      catalogItem: { findMany: jest.fn().mockResolvedValue([{ id: 'km-ad', code: 'AD', name: 'Andong Meas' }]) },
      driverManagementUnit: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(unit),
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({ ...unit, code: 'CG-AD-01' }),
      },
      operationalLocation: { updateMany: jest.fn() },
    };
    const prisma = {
      driverManagementUnit: { findUnique: jest.fn().mockResolvedValue(unit) },
      $transaction: jest.fn(async callback => callback(tx)),
    };
    const service = new DriverManagementService(prisma as unknown as PrismaService);
    await service.updateUnit(20, { code: ' cg-ad-01 ' }, actor);
    expect(tx.operationalLocation.updateMany).toHaveBeenCalledWith({
      where: { complexCode: 'KOUN_MOM', enterpriseCode: 'XN-KM-AD' }, data: { enterpriseCode: 'CG-AD-01' },
    });
    expect(tx.driverManagementUnit.update).toHaveBeenCalledWith({
      where: { id: 20 }, data: expect.objectContaining({ code: 'CG-AD-01', regionCatalogId: 'km-ad' }),
    });
  });
  it.each([['liên kết trực tiếp', 'be01'], ['đối chiếu hồ sơ cũ', null]])('chặn xóa đơn vị công ty %s', async (_, enterpriseCatalogId) => {
    const tx = {
      driverManagementUnit: {
        findUnique: jest.fn().mockResolvedValue({
          id: 20, code: 'CG-KM-XN-CHUOI-DP1', name: 'Xí nghiệp Chuối DP1', complexCode: 'KOUN_MOM',
          level: DriverManagementLevel.TEAM, status: DriverManagementUnitStatus.INACTIVE, enterpriseCatalogId,
        }),
        delete: jest.fn(),
      },
      catalogItem: {
        findMany: jest.fn().mockResolvedValue([{ id: 'be01', code: 'BE01', name: 'Xí nghiệp Chuối DP1', parentCode: 'KOUN_MOM' }]),
      },
    };
    const prisma = { $transaction: jest.fn(async (callback: (db: typeof tx) => Promise<unknown>) => callback(tx)) };
    await expect(new DriverManagementService(prisma as unknown as PrismaService).deleteUnit(20, actor))
      .rejects.toThrow('Không thể xóa đơn vị lấy từ Cơ cấu công ty.');
    expect(tx.driverManagementUnit.delete).not.toHaveBeenCalled();
  });

  it('derives unit regions from scoped vehicle data and keeps the same raw region code separate across complexes', async () => {
    const unit = { id: 20, complexCode: 'SNOUL', level: DriverManagementLevel.TEAM, name: 'Đơn vị cơ giới', parent: { id: 10, name: 'Ban cơ giới' }, managerAssignments: [], children: [], _count: { vehicles: 1, implements: 0, workOrders: 0, children: 0, ownerAssignments: 0, teamAssignments: 0 } };
    const prisma: any = {
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ complexCode: 'SNOUL', managementUnitId: 20, isManagerProjection: false }]) },
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([unit]) },
      catalogItem: { findMany: jest.fn().mockResolvedValue([{ code: 'AD', name: 'Andong Meas', parentCode: 'KOUN_MOM' }, { code: 'SN_AD', name: 'Khu vực A (Snoul)', parentCode: 'SNOUL', metadataJson: { vehicleRegionCode: 'AD' } }]) },
      vehicle: { groupBy: jest.fn().mockImplementation(async query => query.by.includes('regionCode') ? [{ managementUnitId: 20, complexCode: 'SNOUL', regionCode: 'AD', _count: { id: 1 } }, { managementUnitId: 99, complexCode: 'SNOUL', regionCode: 'KLH', _count: { id: 9 } }] : []) },
    };
    const result = await new DriverManagementService(prisma).findUnits({}, { ...actor, role: Role.FARM_MANAGER });
    expect(result[0].regions).toEqual([{ code: 'SN_AD', name: 'Khu vực A (Snoul)' }]);
    expect(prisma.vehicle.groupBy).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ managementUnitId: { in: [20] }, OR: expect.arrayContaining([{ assignedUnitCode: null }, { NOT: expect.objectContaining({ assignedUnitCode: expect.anything() }) }]) }) }));
    prisma.vehicle.groupBy.mockResolvedValue([]);
    expect((await new DriverManagementService(prisma).findUnits({}, actor))[0].regions).toEqual([]);
  });
  it('lets an admin load all active TEAM units for dispatch', async () => {
    const prisma: any = {
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([]) },
      vehicle: { groupBy: jest.fn().mockResolvedValue([]) },
    };

    await new DriverManagementService(prisma).findUnits({
      level: DriverManagementLevel.TEAM,
      status: DriverManagementUnitStatus.ACTIVE,
    }, actor);

    expect(prisma.driverManagementUnit.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        level: DriverManagementLevel.TEAM,
        status: DriverManagementUnitStatus.ACTIVE,
      }),
    }));
  });

  it.each([
    { role: Role.FARM_MANAGER, application: Application.FLEET },
    { role: Role.DISPATCHER, application: Application.UNIT_DISPATCH },
  ])('limits $role ($application) to the active TEAM unit assigned in mechanical management', async profile => {
    const manager = { id: 7, unit: Unit.KOUN_MOM, ...profile };
    const prisma: any = {
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{
        managementUnitId: 20,
        complexCode: 'KOUN_MOM',
        isManagerProjection: true,
      }]) },
      managementUnitManagerAssignment: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 20 }]) },
      driverManagementUnit: { findMany: jest.fn().mockImplementation(query => Promise.resolve(query.select ? [{ id: 20, parentId: null, complexCode: 'KOUN_MOM' }] : [])) },
      vehicle: { groupBy: jest.fn().mockResolvedValue([]) },
    };

    await new DriverManagementService(prisma).findUnits({
      level: DriverManagementLevel.TEAM,
      status: DriverManagementUnitStatus.ACTIVE,
    }, manager);

    expect(prisma.driverManagementUnit.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        ...(profile.application === Application.FLEET ? { complexCode: 'KOUN_MOM' } : {}),
        level: DriverManagementLevel.TEAM,
        status: DriverManagementUnitStatus.ACTIVE,
        id: { in: [20] },
      }),
    }));
  });

  it('aggregates every descendant and reports the structural region independently of vehicle locations', async () => {
    const counts = (vehicles, equipment, workOrders, teamAssignments, ownerAssignments = 0) => ({ vehicles, implements: equipment, workOrders, teamAssignments, ownerAssignments, children: 0 });
    const hierarchy = [
      { id: 10, parentId: null, complexCode: 'KOUN_MOM', code: 'XN-KM-DP', name: 'Khu vực DP', level: 'OWNER', _count: counts(1, 1, 1, 0, 1), managerAssignments: [{ id: 50, manager: { id: 7, fullName: 'Quản lý thật' } }], children: [] },
      { id: 11, parentId: 10, complexCode: 'KOUN_MOM', code: 'XN-DP1', name: 'XN DP1', level: 'TEAM', _count: counts(3, 1, 2, 4) },
      { id: 12, parentId: 11, complexCode: 'KOUN_MOM', code: 'DOI-DP1', name: 'Đội DP1', level: 'TEAM', _count: counts(2, 2, 3, 5) },
    ];
    const prisma: any = {
      catalogItem: { findMany: jest.fn().mockResolvedValue([{ code: 'DP', name: 'Khu vực DP', parentCode: 'KOUN_MOM' }, { code: 'KLH', name: 'Văn phòng', parentCode: 'KOUN_MOM' }]) },
      driverManagementUnit: { findMany: jest.fn().mockImplementation(query => Promise.resolve(query.include ? [hierarchy[0]] : hierarchy)) },
      vehicle: { groupBy: jest.fn().mockImplementation(query => Promise.resolve(query.by.includes('regionCode') ? [{ managementUnitId: 12, complexCode: 'KOUN_MOM', regionCode: 'KLH' }] : [])) },
    };
    const [result] = await new DriverManagementService(prisma).findUnits({}, actor);
    expect(result).toMatchObject({ currentManager: { id: 50 }, teamCount: 2, vehicleCount: 6, implementCount: 4, workOrderCount: 6, driverCount: 10, managementRegion: { code: 'DP', name: 'Khu vực DP' }, regions: [{ code: 'KLH', name: 'Văn phòng' }] });
  });

  it('assigns a real FARM_MANAGER directly to a TEAM', async () => {
    const assignment = { id: 99, managementUnitId: 20, managerUserId: 7 };
    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ id: 20, level: DriverManagementLevel.TEAM, status: DriverManagementUnitStatus.ACTIVE, complexCode: 'KOUN_MOM' }) },
      user: { findUnique: jest.fn().mockResolvedValue({ id: 7, role: Role.FARM_MANAGER, isActive: true }) },
      catalogItem: { findUnique: jest.fn() },
      managementUnitManagerAssignment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(assignment),
      },
      driverManagementAccessScope: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 1 }),
      },
      operationalAuditLog: { create: jest.fn().mockResolvedValue({ id: 1 }) },
    };
    const prisma: any = { $transaction: jest.fn((callback) => callback(tx)) };

    const result = await new DriverManagementService(prisma).createManagerAssignment({
      managementUnitId: 20,
      managerUserId: 7,
      managerType: ManagementUnitManagerType.PRIMARY,
      effectiveFrom: '2026-09-18T00:00:00.000Z',
    }, actor);

    expect(result).toBe(assignment);
    expect(tx.managementUnitManagerAssignment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ managementUnitId: 20, managerUserId: 7 }),
    }));
  });

  it('lets a TEAM manager assign a driver only to their own team', async () => {
    const manager = { id: 7, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM };
    const owner = { id: 10, level: DriverManagementLevel.OWNER, status: DriverManagementUnitStatus.ACTIVE, complexCode: 'KOUN_MOM' };
    const tx: any = {
      driverManagementAssignment: {
        updateMany: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: 1, teamUnitId: 20 }),
      },
    };
    const prisma: any = {
      driverManagementUnit: { findUnique: jest.fn(({ where }) => where.id === 10 ? owner : ({ id: where.id, level: DriverManagementLevel.TEAM, parentId: 10, status: DriverManagementUnitStatus.ACTIVE })) },
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 20, complexCode: 'KOUN_MOM', canAssignDrivers: true, isManagerProjection: false }]) },
      driverProfile: { findUnique: jest.fn().mockResolvedValue({ userId: 9 }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new DriverManagementService(prisma);
    await expect(service.assignDriver({ driverId: 9, managementUnitId: 10, teamUnitId: 20 }, manager)).resolves.toMatchObject({ teamUnitId: 20 });
    await expect(service.assignDriver({ driverId: 9, managementUnitId: 10, teamUnitId: 21 }, manager)).rejects.toThrow();
  });

  it('closes the old assignment before creating its replacement', async () => {
    const previous = {
      id: 50,
      managementUnitId: 20,
      managerUserId: 7,
      managerType: ManagementUnitManagerType.PRIMARY,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      effectiveTo: null,
      reason: null,
      managementUnit: { id: 20, complexCode: 'KOUN_MOM' },
    };
    const replacement = { id: 51, managementUnitId: 20, managerUserId: 8 };
    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      managementUnitManagerAssignment: {
        findUnique: jest.fn().mockResolvedValue(previous),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({ ...previous, effectiveTo: new Date('2026-09-18T00:00:00.000Z') }),
        create: jest.fn().mockResolvedValue(replacement),
        count: jest.fn().mockResolvedValue(0),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ id: 8, role: Role.FARM_MANAGER, isActive: true }) },
      driverManagementAccessScope: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 2 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      operationalAuditLog: { create: jest.fn().mockResolvedValue({ id: 1 }) },
    };
    const prisma: any = { $transaction: jest.fn((callback) => callback(tx)) };

    await new DriverManagementService(prisma).replaceManagerAssignment(50, {
      managementUnitId: 20,
      managerUserId: 8,
      effectiveFrom: '2026-09-18T00:00:00.000Z',
    }, actor);

    expect(tx.managementUnitManagerAssignment.update).toHaveBeenCalledWith({
      where: { id: 50 },
      data: expect.objectContaining({ effectiveTo: new Date('2026-09-18T00:00:00.000Z') }),
    });
    expect(tx.managementUnitManagerAssignment.create).toHaveBeenCalled();
  });
});
