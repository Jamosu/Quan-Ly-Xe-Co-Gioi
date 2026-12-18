import { Role, Unit } from '@prisma/client';
import { validate } from 'class-validator';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { VehiclesController } from './vehicles.controller';
import { UpdateTelemetryDto } from './dto/update-telemetry.dto';
import { isMovingLongEnough, VehiclesService } from './vehicles.service';

describe('NO_ACTIVE_ORDER moving threshold', () => {
  const now = new Date('2026-09-18T08:01:00.000Z');

  it('does not infer movement without valid GPS speed evidence', () => {
    expect(isMovingLongEnough(null, null, now)).toBe(false);
    expect(isMovingLongEnough(5, new Date('2026-09-18T07:00:00.000Z'), now)).toBe(false);
  });

  it('requires speed over 5 km/h continuously for one minute', () => {
    expect(isMovingLongEnough(6, new Date('2026-09-18T08:00:01.000Z'), now)).toBe(false);
    expect(isMovingLongEnough(6, new Date('2026-09-18T08:00:00.000Z'), now)).toBe(true);
  });
});

describe('vehicle telemetry writes', () => {
  const actor = { id: 9, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM };
  function fixture(managementUnitId = 11) {
    const vehicle = { id: 1, code: 'CHT-MĐA-001', managementUnitId, totalMachineHours: 1000, hoursSinceLastService: 50, odoKm: 10000, currentSpeedKmH: null, movingSince: null };
    const db = {
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 11, complexCode: 'KOUN_MOM', isManagerProjection: false }]) },
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 11, parentId: null, complexCode: 'KOUN_MOM' }]) },
      vehicle: {
        findFirst: jest.fn(async ({ where }) => where.managementUnitId.in.includes(vehicle.managementUnitId) ? { ...vehicle } : null),
        update: jest.fn(async ({ data }) => {
          for (const key of ['totalMachineHours', 'hoursSinceLastService', 'odoKm'] as const) vehicle[key] += data[key].increment;
          return { ...vehicle };
        }),
      },
    };
    const maintenance = { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) };
    return { db, vehicle, service: new VehiclesService(db as never, maintenance as never), maintenance };
  }

  it('restricts the endpoint to existing vehicle edit roles and forwards the actor', async () => {
    const updateTelemetry = jest.fn();
    const controller = new VehiclesController({ updateTelemetry } as never, {} as never);
    const dto = { addedMachineHours: 1 };
    await controller.updateTelemetry(1, dto, actor);
    expect(updateTelemetry).toHaveBeenCalledWith(1, dto, actor);
    expect(Reflect.getMetadata(ROLES_KEY, controller.updateTelemetry)).toEqual([Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.WORKSHOP_MANAGER]);
  });

  it('rejects an asset outside the manager scope before writing or recalculating maintenance', async () => {
    const { db, service, maintenance } = fixture(22);
    await expect(service.updateTelemetry(1, { addedMachineHours: 1 }, actor)).rejects.toThrow('Không tìm thấy');
    expect(db.vehicle.findFirst).toHaveBeenCalledWith({ where: { id: 1, managementUnitId: { in: [11] } } });
    expect(db.vehicle.update).not.toHaveBeenCalled();
    expect(maintenance.refreshVehicleOccurrences).not.toHaveBeenCalled();
  });

  it.each(['addedMachineHours', 'addedOdoKm'] as const)('rejects negative %s at both DTO and service boundaries', async field => {
    const dto = Object.assign(new UpdateTelemetryDto(), { [field]: -1 });
    expect((await validate(dto)).map(error => error.property)).toContain(field);
    const { db, service } = fixture();
    await expect(service.updateTelemetry(1, dto, actor)).rejects.toThrow('không được âm');
    expect(db.vehicle.update).not.toHaveBeenCalled();
    expect(await validate(Object.assign(new UpdateTelemetryDto(), { [field]: 0 }))).toEqual([]);
  });

  it('retains both concurrent meter increments and leaves omitted GPS/status values untouched', async () => {
    const { db, vehicle, service } = fixture();
    await Promise.all([service.updateTelemetry(1, { addedMachineHours: 1, addedOdoKm: 2 }, actor), service.updateTelemetry(1, { addedMachineHours: 1, addedOdoKm: 2 }, actor)]);
    expect(vehicle).toMatchObject({ totalMachineHours: 1002, hoursSinceLastService: 52, odoKm: 10004 });
    for (const [query] of db.vehicle.update.mock.calls) {
      expect(query.where).toEqual({ id: 1, AND: { managementUnitId: { in: [11] } } });
      expect(query.data).toMatchObject({ totalMachineHours: { increment: 1 }, hoursSinceLastService: { increment: 1 }, odoKm: { increment: 2 } });
      expect(query.data.status).toBeUndefined();
      expect(query.data.currentLat).toBeUndefined();
      expect(query.data.movingSince).toBeUndefined();
    }
  });
});
