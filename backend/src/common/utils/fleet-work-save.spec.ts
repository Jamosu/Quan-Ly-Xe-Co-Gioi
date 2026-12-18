import { Role, Unit } from '@prisma/client';
import { VehiclesService } from '../../vehicles/vehicles.service';
import { ImplementsService } from '../../implements/implements.service';

it.each(['vehicle', 'implement'])('round-trips %s work through create and update with an in-memory Prisma double', async kind => {
  let stored: any;
  const table = {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn().mockResolvedValue(null),
    create: jest.fn(async ({ data }) => (stored = { id: 90001, ...data })),
    update: jest.fn(async ({ data }) => (stored = { ...stored, ...data })),
  };
  const db: any = { vehicle: table, agriculturalImplement: table, catalogItem: { findFirst: jest.fn().mockResolvedValue({ code: 'KLH_MOI' }), findMany: jest.fn().mockResolvedValue([]) }, operationalAuditLog: { create: jest.fn(),findMany:jest.fn().mockResolvedValue([]) }, fleetWorkSchedule: { findMany: jest.fn().mockResolvedValue([]) } };
  db.$transaction = jest.fn(async callback => callback(db));
  const service = kind === 'vehicle'
    ? new VehiclesService(db, { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) } as never)
    : new ImplementsService(db);
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  const created = await service.create({ code: 'TEST-WORK-001', unit: 'KLH_MOI', catalogAttributes: { work: '  Đào đất, vét mương  ' } } as never, actor);
  expect(created.catalogAttributes).toEqual({ work: 'Đào đất, vét mương' });
  expect(created.unit).toBe('KLH_MOI');
  stored.catalogAttributes = { ...stored.catalogAttributes, fuelType: 'Dầu', classificationReview: 'Chờ đối chiếu' };
  jest.spyOn(service, 'findOne').mockImplementation(async () => structuredClone(stored));
  for (const work of ['Đào hố móng và lắp đặt đường ống', '']) {
    const updated = await service.update(stored.id, { catalogAttributes: { work } }, actor);
    expect(updated.catalogAttributes).toEqual({ work, fuelType: 'Dầu', classificationReview: 'Chờ đối chiếu' });
    expect(table.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ catalogAttributes: updated.catalogAttributes }) }));
  }
  expect((await service.findOne(stored.id, actor)).catalogAttributes).toEqual(stored.catalogAttributes);
  expect(db.operationalAuditLog.create).not.toHaveBeenCalled();
});
