import { VehiclesService } from './vehicles.service';
import { PrismaService } from '../prisma/prisma.service';
import { MaintenanceService } from '../maintenance/maintenance.service';

it('preserves linked models and vehicles when a reference is deleted', async () => {
  const db = { vehicleManufacturer: { findUnique: jest.fn().mockResolvedValue({ id: 1, name: 'KOBELCO', _count: { vehicles: 0, models: 1 } }), delete: jest.fn() }, vehicleModel: { findUnique: jest.fn().mockResolvedValue({ id: 2, name: 'SK200', manufacturer: { name: 'KOBELCO' }, _count: { vehicles: 0 } }), delete: jest.fn() }, vehicle: { count: jest.fn().mockResolvedValue(1) } };
  const service = new VehiclesService(db as unknown as PrismaService, {} as MaintenanceService);
  await expect(service.deleteManufacturer(1)).rejects.toThrow('xe hoặc model');
  await expect(service.deleteModel(2)).rejects.toThrow('xe liên kết');
  expect(db.vehicleManufacturer.delete).not.toHaveBeenCalled();
  expect(db.vehicleModel.delete).not.toHaveBeenCalled();
  db.vehicleManufacturer.findUnique.mockResolvedValue({ id: 1, name: 'KOBELCO', _count: { vehicles: 0, models: 0 } });
  db.vehicle.count.mockResolvedValue(0);
  await service.deleteManufacturer(1);
  await service.deleteModel(2);
  expect(db.vehicleManufacturer.delete).toHaveBeenCalledWith({ where: { id: 1 } });
  expect(db.vehicleModel.delete).toHaveBeenCalledWith({ where: { id: 2 } });
});
