import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MaintenanceMetric, Role, Unit } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MaintenanceService } from './maintenance.service';
import { CreateMaintenanceStandardDto } from './dto/maintenance-standard.dto';
import { VehicleMaintenanceStandardsDto } from './dto/vehicle-maintenance-standards.dto';

const input = { code: 'BD-MAY', name: 'Bảo dưỡng máy', metric: MaintenanceMetric.ENGINE_HOUR, milestones: [{ meterValue: 50, checklistTemplateJson: { 'Kiểm tra': false } }] };
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const setup = () => {
  const db = { maintenanceStandard: { aggregate: jest.fn().mockResolvedValue({ _max: { version: null } }), findUnique: jest.fn(), create: jest.fn().mockImplementation(async ({ data }) => data), update: jest.fn().mockResolvedValue({ id: 5 }) }, $transaction: jest.fn() };
  db.$transaction.mockImplementation(async callback => callback(db));
  return { db, service: new MaintenanceService(db as any, {} as any, {} as any) };
};
it('creates one shared draft with no vehicle-type dependency and preserves tasks/actor', async () => {
  const { db, service } = setup();
  const result = await service.createStandard(input, actor);
  expect(result).toMatchObject({ code: 'BD-MAY', vehicleTypeId: null, seriesCode: 'BD-MAY', version: 1, createdById: 1, updatedById: 1 });
  expect(db.maintenanceStandard.create.mock.calls[0][0].data.milestones.create[0]).toMatchObject({ meterValue: 50, checklistTemplateJson: { 'Kiểm tra': false } });
});
it('creates a new version within the source series without changing existing versions', async () => {
  const { db, service } = setup();
  db.maintenanceStandard.findUnique.mockResolvedValue({ id: 5, vehicleTypeId: null, seriesCode: 'BD-MAY', metric: MaintenanceMetric.ENGINE_HOUR });
  db.maintenanceStandard.aggregate.mockResolvedValue({ _max: { version: 3 } });
  expect(await service.createStandard({ ...input, code: 'BD-MAY-V4', sourceStandardId: 5 }, actor)).toMatchObject({ seriesCode: 'BD-MAY', version: 4 });
  expect(db.maintenanceStandard.update).not.toHaveBeenCalled();
  await expect(service.createStandard({ ...input, sourceStandardId: 5, metric: MaintenanceMetric.ODOMETER_KM }, actor)).rejects.toBeInstanceOf(BadRequestException);
});
it('activates only the requested shared standard, leaving other active sets and vehicle assignments intact', async () => {
  const { db, service } = setup();
  db.maintenanceStandard.findUnique.mockResolvedValue({ id: 5, vehicleTypeId: null, milestones: [{ meterValue: 50 }] });
  await service.activateStandard(5, actor);
  expect(db.maintenanceStandard.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 5 }, data: expect.objectContaining({ status: 'ACTIVE', updatedById: 1 }) }));
  expect(db.$transaction).not.toHaveBeenCalled();
});
it('rejects invalid milestones and unauthorized writes before creating a draft', async () => {
  const { db, service } = setup();
  await expect(service.createStandard({ ...input, milestones: [{ meterValue: 50 }, { meterValue: 50 }] }, actor)).rejects.toBeInstanceOf(BadRequestException);
  await expect(service.createStandard(input, { ...actor, role: Role.FARM_MANAGER })).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.maintenanceStandard.create).not.toHaveBeenCalled();
});
it('validates shared standards without requiring a type', async () => {
  expect(await validate(plainToInstance(CreateMaintenanceStandardDto, input))).toHaveLength(0);
});
it.each([{ hourStandardId: [1, 2], kmStandardId: null }, { hourStandardId: -1, kmStandardId: null }, { hourStandardId: 1 }, { hourStandardId: 1, kmStandardId: '2' }])('rejects invalid or incomplete per-vehicle selections: %j', async body => {
  expect((await validate(plainToInstance(VehicleMaintenanceStandardsDto, body))).length).toBeGreaterThan(0);
});
it.each([{ hourStandardId: 1, kmStandardId: null }, { hourStandardId: null, kmStandardId: 2 }, { hourStandardId: 1, kmStandardId: 2 }, { hourStandardId: null, kmStandardId: null }])('accepts one selection per metric: %j', async body => {
  expect(await validate(plainToInstance(VehicleMaintenanceStandardsDto, body))).toHaveLength(0);
});
