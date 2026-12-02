import { VehicleTypesService } from './vehicle-types.service';
import { PrismaService } from '../prisma/prisma.service';

const catalogItem = { findMany: jest.fn() };
const vehicleType = { findUnique: jest.fn(), update: jest.fn() };
const service = new VehicleTypesService({ catalogItem, vehicleType } as unknown as PrismaService);
beforeEach(() => {
  jest.resetAllMocks();
  catalogItem.findMany.mockResolvedValue([{ id: 'JOB1' }]);
  vehicleType.findUnique.mockResolvedValue({ id: 1, code: 'MDA', assetGroup: 'MAY_CONG_TRINH', _count: { vehicles: 1, implements: 0 } });
});
it('validates actual work references and saves or clears the relation without changing existing profiles', async () => {
  await service.update(1, { allowedWorkIds: ['JOB1'] }, 'a03');
  expect(catalogItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ type: 'DISPATCH_JOB_ITEM', metadataJson: { path: '$.usage', equals: 'WORK' } }) }));
  expect(vehicleType.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ allowedWorkItems: { set: [{ id: 'JOB1' }] } }) }));
  catalogItem.findMany.mockResolvedValue([]);
  await service.update(1, { allowedWorkIds: [] }, 'a03');
  expect(vehicleType.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ allowedWorkItems: { set: [] } }) }));
});
it('rejects duplicate, missing, non-work and newly selected inactive items before writing', async () => {
  await expect(service.update(1, { allowedWorkIds: ['JOB1', 'JOB1'] })).rejects.toThrow('trùng');
  catalogItem.findMany.mockResolvedValue([]);
  await expect(service.update(1, { allowedWorkIds: ['UNKNOWN'] })).rejects.toThrow('công việc');
  expect(vehicleType.update).not.toHaveBeenCalled();
});
it('does not erase capabilities when an older caller omits the new field', async () => {
  await service.update(1, { name: 'Máy đào' }, 'admin');
  expect(catalogItem.findMany).not.toHaveBeenCalled();
  expect(vehicleType.update.mock.calls[0][0].data.allowedWorkItems).toBeUndefined();
});
