import { PrismaService } from '../prisma/prisma.service';
import { OperationalLocationsService } from './operational-locations.service';

it('protects referenced depots even when their foreign keys allow SetNull', async () => {
  const location = { findUnique: jest.fn().mockResolvedValue({ id: 7, _count: { vehicles: 1, managementUnits: 0 } }), delete: jest.fn() };
  const service = new OperationalLocationsService({ operationalLocation: location } as unknown as PrismaService);
  await expect(service.remove(7)).rejects.toThrow('dữ liệu tham chiếu');
  expect(location.delete).not.toHaveBeenCalled();
  location.findUnique.mockResolvedValue({ id: 7, _count: { vehicles: 0, managementUnits: 0 } });
  await service.remove(7);
  expect(location.delete).toHaveBeenCalledWith({ where: { id: 7 } });
});
