import { VehicleTypesService } from './vehicle-types.service';
import { PrismaService } from '../prisma/prisma.service';
import { KOUN_MOM_SUMMARY_SOURCE, LP_DP_REPORT_SOURCE, UpdateVehicleTypeDto, VehicleTypeFilterDto } from './dto/vehicle-type.dto';
import { validate } from 'class-validator';

type DatabaseMock = {
  catalogItem: { findFirst: jest.Mock };
  vehicleType: { findMany: jest.Mock; findUnique: jest.Mock; findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
  vehicle: { findMany: jest.Mock; updateMany: jest.Mock };
  agriculturalImplement: { findMany: jest.Mock; updateMany: jest.Mock };
  $transaction: jest.Mock;
};

const database = (): DatabaseMock => {
  const db = {} as DatabaseMock;
  db.catalogItem = { findFirst: jest.fn().mockResolvedValue({ id: 'group' }) };
  db.vehicleType = {
    findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null),
    findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(), update: jest.fn(),
  };
  db.vehicle = { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 0 }) };
  db.agriculturalImplement = { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 0 }) };
  db.$transaction = jest.fn(async (operation: (tx: DatabaseMock) => unknown) => operation(db));
  return db;
};

it('filters the report catalog by database provenance without mixing the old summary or altering other callers', async () => {
  const db = database();
  const service = new VehicleTypesService(db as unknown as PrismaService);
  await service.findAll({ catalogSource: LP_DP_REPORT_SOURCE, active: true });
  expect(db.vehicleType.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
    NOT: { code: { startsWith: 'KM_TH_' } }, sourceLabels: { array_contains: [LP_DP_REPORT_SOURCE] }, active: true,
  } }));
  await service.findAll();
  expect(db.vehicleType.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { NOT: { code: { startsWith: 'KM_TH_' } } } }));
  expect(await validate(Object.assign(new VehicleTypeFilterDto(), { catalogSource: LP_DP_REPORT_SOURCE }))).toEqual([]);
  expect((await validate(Object.assign(new VehicleTypeFilterDto(), { catalogSource: 'UNKNOWN_SOURCE' }))).length).toBeGreaterThan(0);
});

it('separates the workbook summary catalog from operational classifiers', async () => {
  const db = database();
  const service = new VehicleTypesService(db as unknown as PrismaService);
  await service.findAll({ catalogSource: KOUN_MOM_SUMMARY_SOURCE });
  expect(db.vehicleType.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { code: { startsWith: 'KM_TH_' } }, orderBy: [{ code: 'asc' }] }));
  expect(db.vehicle.findMany).not.toHaveBeenCalled();
  await service.findAll();
  expect(db.vehicleType.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { NOT: { code: { startsWith: 'KM_TH_' } } } }));
});

it('keeps manual additions in the summary catalog and records the real actor', async () => {
  const db = database();
  const service = new VehicleTypesService(db as unknown as PrismaService);
  await service.create({ code: 'LOAI_MOI', name: 'Loại mới', catalogSource: KOUN_MOM_SUMMARY_SOURCE }, 'operator');
  expect(db.vehicleType.create).toHaveBeenCalledWith({ data: expect.objectContaining({ code: 'KM_TH_LOAI_MOI', name: 'Loại mới', category: null, isAssignable: false, createdUser: 'operator', sourceLabels: [KOUN_MOM_SUMMARY_SOURCE, 'Tạo thủ công'] }) });
  expect(db.vehicleType.create.mock.calls[0][0].data).not.toHaveProperty('catalogSource');
});

it('preserves catalog membership when editing its code and prevents changing operational scope', async () => {
  const db = database();
  const service = new VehicleTypesService(db as unknown as PrismaService);
  db.vehicleType.findUnique.mockResolvedValueOnce({ id: 30, code: 'KM_TH_01' });
  await service.update(30, { code: 'DAO_MOI' }, 'operator');
  expect(db.vehicleType.update).toHaveBeenCalledWith({ where: { id: 30 }, data: expect.objectContaining({ code: 'KM_TH_DAO_MOI', category: null, isAssignable: false, updatedUser: 'operator' }) });
  db.vehicleType.findUnique.mockResolvedValueOnce({ id: 6, code: 'MAY_DAO' });
  await expect(service.update(6, { catalogSource: KOUN_MOM_SUMMARY_SOURCE })).rejects.toThrow('Không chuyển loại');
  await expect(service.create({ code: 'KM_TH_OTHER', name: 'Other' })).rejects.toThrow('dành cho danh mục');
});

it('moves a vehicle type and every linked vehicle together', async () => {
  const db = database();
  const service = new VehicleTypesService(db as unknown as PrismaService);
  db.vehicleType.findUnique.mockResolvedValue({ id: 12, code: 'XE_CAU', assetGroup: 'MAY_CONG_TRINH' });

  await service.update(12, { assetGroup: 'XE_VAN_TAI_CONG_VU' }, 'operator');

  expect(db.$transaction).toHaveBeenCalledTimes(1);
  expect(db.vehicleType.update).toHaveBeenCalledWith({
    where: { id: 12 },
    data: expect.objectContaining({ assetGroup: 'XE_VAN_TAI_CONG_VU', updatedUser: 'operator' }),
  });
  expect(db.vehicle.updateMany).toHaveBeenCalledWith({
    where: { vehicleTypeId: 12 },
    data: { assetGroup: 'XE_VAN_TAI_CONG_VU' },
  });
});

it('keeps summary moves separate from profiles and rejects unknown groups', async () => {
  const db = database();
  const service = new VehicleTypesService(db as unknown as PrismaService);
  db.vehicleType.findUnique.mockResolvedValue({ id: 30, code: 'KM_TH_09', assetGroup: 'THIET_BI_PHU_TRO' });

  await service.update(30, { assetGroup: 'XE_VAN_TAI_CONG_VU' }, 'operator');
  expect(db.vehicle.updateMany).not.toHaveBeenCalled();

  db.vehicleType.findUnique.mockResolvedValueOnce({ id: 8, code: 'XE_TAI', assetGroup: 'XE_VAN_TAI_CONG_VU' });
  db.catalogItem.findFirst.mockResolvedValueOnce(null);
  await expect(service.update(8, { assetGroup: 'UNKNOWN' })).rejects.toThrow('Nhóm Xe/MMTB không hợp lệ');
});

it('accepts a custom active group and prevents moving mixed profiles in bulk', async () => {
  const db = database();
  const service = new VehicleTypesService(db as unknown as PrismaService);
  await service.create({ code: 'NEW', name: 'Loại mới', assetGroup: 'CUSTOM' });
  expect(db.catalogItem.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { type: 'VEHICLE_GROUP', code: 'CUSTOM', status: 'HOAT_DONG' } }));
  db.vehicleType.findUnique.mockResolvedValue({ id: 4, code: 'MIXED', assetGroup: 'THIET_BI_PHU_TRO' });
  db.vehicle.findMany.mockResolvedValueOnce([{ assetGroup: 'THIET_BI_PHU_TRO' }, { assetGroup: 'TAI_SAN_KHAC' }]);
  await expect(service.update(4, { assetGroup: 'CUSTOM' })).rejects.toThrow('nhiều nhóm');
  expect(db.vehicle.updateMany).not.toHaveBeenCalled();

  const confirmed = Object.assign(new UpdateVehicleTypeDto(), { assetGroup: 'CUSTOM', linkedAssetMove: 'ALL_LINKED' });
  expect(await validate(confirmed)).toEqual([]);
  expect(await validate(Object.assign(new UpdateVehicleTypeDto(), { linkedAssetMove: 'false' }))).not.toHaveLength(0);
  await service.update(4, confirmed, 'admin');
  expect(db.$transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
  expect(db.vehicleType.update).toHaveBeenCalledWith({ where: { id: 4 }, data: { assetGroup: 'CUSTOM', updatedUser: 'admin' } });
  for (const model of [db.vehicle, db.agriculturalImplement]) {
    expect(model.updateMany).toHaveBeenCalledWith({ where: { vehicleTypeId: 4 }, data: { assetGroup: 'CUSTOM' } });
  }
});

it('rejects a move if the source group changes before the transaction starts', async () => {
  const db = database();
  const service = new VehicleTypesService(db as unknown as PrismaService);
  db.vehicleType.findUnique
    .mockResolvedValueOnce({ id: 4, code: 'MIXED', assetGroup: 'TAI_SAN_KHAC' })
    .mockResolvedValueOnce({ assetGroup: 'MAY_CONG_TRINH' });
  await expect(service.update(4, { assetGroup: 'MAY_NONG_NGHIEP', linkedAssetMove: 'ALL_LINKED' })).rejects.toThrow('Hãy làm mới');
  expect(db.vehicleType.update).not.toHaveBeenCalled();
  expect(db.vehicle.updateMany).not.toHaveBeenCalled();
});
