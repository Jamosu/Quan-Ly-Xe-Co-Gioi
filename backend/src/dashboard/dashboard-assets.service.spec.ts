import { Application, Role } from '@prisma/client';
import { OperationalActor } from '../common/utils/operational-access';
import { headerViewScope } from '../common/utils/header-view-scope';
import { DashboardAssetsService } from './dashboard-assets.service';

const actor: OperationalActor = {
  id: 41, employeeRecordId: 71, role: Role.FARM_MANAGER, unit: 'KOUN_MOM', application: Application.FLEET,
  permissionGroupId: 1, permissionGroup: { code: 'A04', isActive: true, permissions: {} },
};

function setup() {
  const db = {
    alertEvent: { findMany: jest.fn().mockResolvedValue([]) },
    vehicle: { findMany: jest.fn().mockResolvedValue([]) },
    agriculturalImplement: { findMany: jest.fn().mockResolvedValue([]) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([]) },
    fleetWorkAssignment: { findMany: jest.fn().mockResolvedValue([]) },
  };
  return { db, service: new DashboardAssetsService(db as never) };
}

it('only includes the current driver’s open alerts with both view grants', async () => {
  const { db, service } = setup();
  const driver = { ...actor, role: Role.DRIVER, permissionGroup: { code: 'DRIVER', isActive: true, permissions: { alerts: ['view'], menuAlertsOpen: ['view'] } } };
  expect(await service.getAssets(driver)).toHaveProperty('driverAlerts', []);
  expect(db.alertEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { driverId: actor.id, status: { in: ['OPEN', 'IN_PROGRESS'] } },
  }));
  driver.permissionGroup.permissions.alerts = [];
  expect(await service.getAssets(driver)).not.toHaveProperty('driverAlerts');
  expect(db.alertEvent.findMany).toHaveBeenCalledTimes(1);
});

it('intersects explicit unit descendants with the selected header filter without granting the rest of the complex', async () => {
  const { db, service } = setup();
  db.driverManagementAccessScope.findMany.mockResolvedValue([{ managementUnitId: 2, complexCode: 'KOUN_MOM', isManagerProjection: false }]);
  db.driverManagementUnit.findMany.mockImplementation(async () => {
    expect(headerViewScope.getStore()).toBeUndefined();
    return [{ id: 2, complexCode: 'KOUN_MOM' }, { id: 3, parentId: 2, complexCode: 'KOUN_MOM' }, { id: 9, complexCode: 'KOUN_MOM' }];
  });
  db.vehicle.findMany.mockImplementation(async () => {
    expect(headerViewScope.getStore()).toEqual({ complexCode: 'SNOUL' });
    return [];
  });
  await headerViewScope.run({ complexCode: 'SNOUL' }, () => service.getAssets(actor));
  expect(db.vehicle.findMany.mock.calls[0][0].where.OR).toEqual([
    { managementUnitId: { in: [2, 3] } }, { managementUnitId: null, complexCode: { in: [] } },
  ]);
  expect(db.agriculturalImplement.findMany.mock.calls[0][0].where.OR[0]).toEqual({ managementUnitId: { in: [2, 3] } });
});

it('binds Driver assignments to the authenticated account and returns no GPS identifiers or profile attributes', async () => {
  const { db, service } = setup();
  db.vehicle.findMany.mockResolvedValue([{ id: 18, status: 'TAM_DUNG', gpsImei: '123456', catalogAttributes: { ownership: 'THUÊ', privateNote: 'internal' } }]);
  db.fleetWorkAssignment.findMany.mockResolvedValue([{ vehicleId: 18, snapshotJson: { supplementalAssetKey: 'IMPLEMENT:19' } }]);
  const result = await service.getAssets({ ...actor, role: Role.DRIVER });
  const where = db.vehicle.findMany.mock.calls[0][0].where;
  expect(where.OR).toEqual(expect.arrayContaining([
    { defaultDriverId: 41 },
    { id: { in: [18] } },
  ]));
  expect(db.fleetWorkAssignment.findMany.mock.calls[0][0].where).toMatchObject({ driverEmployeeId: 71, schedules: { some: { active: true, reportable: true } } });
  expect(db.agriculturalImplement.findMany.mock.calls[0][0].where.OR[0]).toEqual({ currentVehicle: { is: where } });
  expect(db.agriculturalImplement.findMany.mock.calls[0][0].where.OR[1]).toEqual({ id: { in: [19] } });
  expect(result.vehicles[0]).toEqual({ id: 18, status: 'TAM_DUNG', dailyWorkUntil: null, hasGps: true, catalogAttributes: { ownership: 'THUÊ' } });
});

it('limits repair staff to their granted complex and blocks data for an inactive group', async () => {
  const { db, service } = setup();
  db.driverManagementAccessScope.findMany.mockResolvedValue([{ complexCode: 'KOUN_MOM' }, { complexCode: 'SNOUL' }]);
  const repair = { ...actor, role: Role.WORKSHOP_MANAGER, permissionGroup: { code: 'REPAIR_STAFF', isActive: true, permissions: {} } };
  await service.getAssets(repair);
  expect(db.vehicle.findMany.mock.calls[0][0].where).toEqual({ complexCode: { in: ['KOUN_MOM'] } });
  await service.getAssets({ ...repair, permissionGroup: { ...repair.permissionGroup, isActive: false } });
  expect(db.vehicle.findMany.mock.calls[1][0].where).toEqual({ id: { in: [] } });
  await expect(service.getAssets({ ...actor, application: Application.UNIT_DISPATCH })).rejects.toThrow('tài khoản Fleet');
});
