import { CatalogType } from '@prisma/client';
import { CatalogsService } from './catalogs.service';
import { PrismaService } from '../prisma/prisma.service';

describe('Fleet reference catalogs', () => {
  const catalogItem = { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), count: jest.fn(), upsert: jest.fn(), update: jest.fn(), delete: jest.fn(), create: jest.fn() };
  const vehicleType = { count: jest.fn() }; const vehicle = { count: jest.fn() }; const agriculturalImplement = { count: jest.fn().mockResolvedValue(0) };
  const transaction = jest.fn();
  const service = new CatalogsService({ catalogItem, vehicleType, vehicle, agriculturalImplement, $transaction: transaction } as unknown as PrismaService);
  beforeEach(() => { jest.resetAllMocks(); catalogItem.findMany.mockResolvedValue([]); catalogItem.count.mockResolvedValue(0); vehicleType.count.mockResolvedValue(0); vehicle.count.mockResolvedValue(0); agriculturalImplement.count.mockResolvedValue(0); transaction.mockImplementation(callback => callback({ catalogItem, agriculturalImplement })); });

  it('edits a visible meter code without changing the key or reusing an alias', async () => {
    const item = { id: 'meter', type: 'METER_STATUS', code: 'METER_STATUS_2B3FBF340B9A', name: 'Hư/không có', metadataJson: { source: 'R' } };
    catalogItem.findUnique.mockResolvedValue(item);
    const update = (displayCode: string) => service.update(item.id, { metadataJson: { displayCode } });
    await expect(update('   ')).rejects.toThrow('Mã danh mục');
    await expect(update('DH000002')).rejects.toThrow('Mã ngắn');
    catalogItem.findMany.mockResolvedValue([{ code: 'other', metadataJson: { displayCode: 'DH20' } }]);
    await expect(update('DH20')).rejects.toThrow('Mã đã tồn tại');
    await update(' DH10 ');
    expect(catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      code: item.code, metadataJson: { source: 'R', displayCode: 'DH10' },
    }) }));
  });

  it('updates work translations by language and preserves omitted translations and source metadata', async () => {
    const updatedAt = new Date('2026-12-06T00:00:00Z');
    const dto = { type: 'DISPATCH_JOB_ITEM' as const, code: 'CV01', name: 'Cày đất', parentCode: 'NN' };
    catalogItem.findUnique.mockResolvedValue({
      id: 'cv1', type: dto.type, code: dto.code, updatedAt,
      metadataJson: { sourceRow: 4, nameEn: 'Plough the field', nameEnSource: 'GOOGLE_TRANSLATE', nameKm: 'ភ្ជួរដី', nameKmSource: 'GOOGLE_TRANSLATE' },
    });
    catalogItem.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ code: 'NN', name: 'Nông nghiệp' });
    await service.saveDispatchCatalog({ ...dto, nameKm: '  ' }, { id: 1 } as never, 'cv1');
    expect(catalogItem.update).toHaveBeenCalledWith({
      where: { id: 'cv1', updatedAt },
      data: expect.objectContaining({ name: dto.name, metadataJson: expect.objectContaining({ sourceRow: 4, nameEn: 'Plough the field' }) }),
    });
    expect(catalogItem.update.mock.calls[0][0].data.metadataJson).not.toHaveProperty('nameKm');
    expect(catalogItem.update.mock.calls[0][0].data.metadataJson).not.toHaveProperty('nameKmSource');
    expect(catalogItem.update.mock.calls[0][0].data.metadataJson.nameEnSource).toBe('GOOGLE_TRANSLATE');
  });

  it('limits the A06 profile lookup to asset references', async () => {
    catalogItem.findMany.mockResolvedValue([]);
    await service.findAll(undefined, undefined, undefined, { permissionGroup: { code: 'A06' } } as never);
    const types = catalogItem.findMany.mock.calls.at(-1)[0].where.type.in;
    expect(types).toContain('MMTB_CODE');
    expect(types).toContain('RENTAL_CONTRACTOR');
    expect(types).not.toContain('COMPLEX');
    expect(types).not.toContain('ENTERPRISE');
  });

  it('automatically assigns a short rental code and keeps archived aliases out of catalogs', async () => {
    const locked = { catalogItem, $queryRaw: jest.fn().mockResolvedValue([{ code: 'NT-196' }]) };
    transaction.mockImplementation(callback => callback(locked));
    await service.create({ type: CatalogType.RENTAL_CONTRACTOR, id: 'new', code: '', name: 'Nhà thầu mới' });
    expect(locked.$queryRaw).toHaveBeenCalled();
    expect(catalogItem.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ code: 'NT-197', id: 'new' }) }));
    catalogItem.findMany.mockResolvedValue([{ id: 'keep', type: CatalogType.RENTAL_CONTRACTOR, name: 'VIENG THILONG' },
      { id: 'old', type: CatalogType.RENTAL_CONTRACTOR, metadataJson: { rentalCatalogArchived: true } },
      { id: 'purchase', type: CatalogType.SUPPLIER, name: 'Mua sắm' }]);
    expect((await service.findAll()).map(item => item.id)).toEqual(['keep', 'purchase']);
  });

  it('keeps Vietnamese prefix codes, permits shared names and validates fuel defaults', async () => {
    await service.create({ type: 'MMTB_CODE', code: ' cht-mđa- ', name: 'Máy đào', metadataJson: { defaultFuelQuotaRate: 0, defaultFuelQuotaUnit: 'L_PER_HOUR' } });
    expect(catalogItem.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ code: 'CHT-MĐA', normalizedKey: 'cht-mđa' }) }));
    await expect(service.create({ type: 'MMTB_CODE', code: 'CHT-MĐA-001', name: 'Máy đào' })).rejects.toThrow('mã chung');
    await expect(service.create({ type: 'MMTB_CODE', code: 'CHT-MUI', name: 'Máy ủi', metadataJson: { defaultFuelQuotaRate: -1 } })).rejects.toThrow('không âm');
    await expect(service.create({ type: 'MMTB_CODE', code: 'CHT-MUI', name: 'Máy ủi', metadataJson: { defaultFuelQuotaRate: 12 } })).rejects.toThrow('Chọn đơn vị');
    catalogItem.findUnique.mockResolvedValue({ id: 'prefix', type: 'MMTB_CODE', code: 'CHT-MĐA', name: 'Máy đào' });
    vehicle.count.mockResolvedValue(1);
    await expect(service.delete('prefix')).rejects.toThrow('dữ liệu tham chiếu');
    expect(catalogItem.delete).not.toHaveBeenCalled();
  });

  it('allows custom catalog states, keeps stable codes, and blocks deleting referenced data', async () => {
    await service.create({ type: CatalogType.ASSET_STATUS, code: 'NEW_STATE', name: 'Trạng thái mới' });
    expect(catalogItem.upsert).toHaveBeenCalled();
    catalogItem.findFirst.mockResolvedValue({ id: 'other' });
    await expect(service.create({ type: CatalogType.VEHICLE_GROUP, code: 'GROUP', name: 'Nhóm' })).rejects.toThrow('Mã đã tồn tại');
    catalogItem.findUnique.mockResolvedValue({ id: 'group', type: CatalogType.VEHICLE_GROUP, code: 'GROUP', name: 'Nhóm' });
    await expect(service.update('group', { code: 'CHANGED' })).rejects.toThrow('Không đổi mã');
    vehicleType.count.mockResolvedValue(1);
    await expect(service.delete('group')).rejects.toThrow('dữ liệu tham chiếu');
    expect(catalogItem.delete).not.toHaveBeenCalled();
    vehicleType.count.mockResolvedValue(0);
    await service.delete('group');
    expect(catalogItem.delete).toHaveBeenCalledWith({ where: { id: 'group' } });
  });

  it('validates inspection metadata and applies immutability to bulk imports', async () => {
    await expect(service.create({ type: CatalogType.INSPECTION_TYPE, code: 'TYPE', name: 'Loại', metadataJson: { validityMonths: -1 } })).rejects.toThrow('số nguyên');
    transaction.mockImplementation((callback) => callback({ catalogItem }));
    catalogItem.findFirst.mockResolvedValue({ id: 'state' });
    catalogItem.findUnique.mockResolvedValue({ id: 'state', type: CatalogType.ASSET_STATUS, code: 'OLD', name: 'Tên' });
    await expect(service.bulkSync(CatalogType.ASSET_STATUS, [{ code: 'NEW', name: 'Tên mới' }])).rejects.toThrow('Không đổi mã');
    expect(catalogItem.create).not.toHaveBeenCalled();
    expect(catalogItem.update).not.toHaveBeenCalled();
  });
  it('removes Excel classifications and preserves rental references in the independent rental catalog', async () => {
    await expect(service.create({ type: CatalogType.ASSET_CLASSIFICATION, code: 'OLD', name: 'Xe' })).rejects.toThrow('đã bỏ');
    await expect(service.bulkSync(CatalogType.ASSET_CLASSIFICATION_NEW, [{ code: 'OLD', name: 'Xe' }])).rejects.toThrow('đã bỏ');
    const supplier = { id: 'supplier', type: CatalogType.RENTAL_CONTRACTOR, code: 'NCC', name: 'Tên cũ', metadataJson: { rentalPreviousNames: ['Tên ban đầu'] } };
    catalogItem.findUnique.mockResolvedValue(supplier);
    await service.create({ ...supplier, name: 'Tên mới' });
    expect(catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ metadataJson: { rentalPreviousNames: ['Tên ban đầu', 'Tên cũ'] } }) }));
    agriculturalImplement.count.mockResolvedValueOnce(1);
    await expect(service.delete('supplier')).rejects.toThrow('dữ liệu tham chiếu');
    expect(agriculturalImplement.count).toHaveBeenCalledWith({ where: { rentalContractor: { in: ['Tên cũ', 'Tên ban đầu'] } } });
    expect(catalogItem.delete).not.toHaveBeenCalled();
  });

  it('rejects liquidation as a region and malformed vehicle region metadata without writing', async () => {
    await expect(service.create({ type: CatalogType.REGION, code: 'FAKE_REGION', name: 'Loại biên', parentCode: 'SNOUL' })).rejects.toThrow('không phải khu vực');
    await expect(service.create({ type: CatalogType.REGION, code: 'SN_C', name: 'Khu vực C (Snoul)', parentCode: 'SNOUL', metadataJson: { vehicleRegionCode: ['AD'] } })).rejects.toThrow('không hợp lệ');
    expect(catalogItem.upsert).not.toHaveBeenCalled();
  });

  it('keeps supplier references independent from rental contractors', async () => {
    catalogItem.findUnique.mockResolvedValue({ id: 'supplier', type: CatalogType.SUPPLIER, code: 'NCC', name: 'Cùng tên' });
    await service.delete('supplier');
    expect(vehicle.count).toHaveBeenCalledWith({ where: { supplier: 'Cùng tên' } });
    expect(agriculturalImplement.count).not.toHaveBeenCalled();
  });

  it('persists restored implement attributes and rejects invalid metadata before writing', async () => {
    const item = { id: 'tool', type: CatalogType.VEHICLE_CATEGORY, code: 'DAN_CAY', name: 'Dàn cày' };
    await expect(service.create({ ...item, metadataJson: { compatibleVehicles: 90 } })).rejects.toThrow('không hợp lệ');
    await expect(service.create({ ...item, metadataJson: { assetGroup: 90 } })).rejects.toThrow('không hợp lệ');
    await expect(service.create({ ...item, metadataJson: { defaultMaintenanceHours: 0 } })).rejects.toThrow('số dương');
    expect(catalogItem.upsert).not.toHaveBeenCalled();
    catalogItem.findUnique.mockResolvedValue(null);
    catalogItem.findFirst.mockImplementation(({where}) => Promise.resolve(where.type === 'VEHICLE_GROUP' ? { code: where.code } : null));
    const metadataJson = { assetGroup: 'MAY_NONG_NGHIEP', displayCode: 'TB-DC', functionalGroup: 'Làm đất', compatibleVehicles: 'Máy kéo 90HP', defaultMaintenanceHours: 250 };
    await service.create({ ...item, metadataJson });
    expect(catalogItem.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'tool' }, update: expect.objectContaining({ code: 'DAN_CAY', metadataJson }) }));
    catalogItem.findUnique.mockResolvedValue({ ...item, metadataJson });
    await service.update('tool', { status: 'TAM_DUNG' });
    expect(catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ metadataJson }) }));
    transaction.mockImplementation((callback) => callback({ catalogItem }));
    catalogItem.findFirst.mockResolvedValueOnce({ ...item, metadataJson }).mockResolvedValueOnce(null);
    await service.bulkSync(CatalogType.VEHICLE_CATEGORY, [{ code: 'DAN_CAY', name: item.name, metadataJson: { assetGroup: 'MAY_NONG_NGHIEP' } }]);
    expect(catalogItem.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ metadataJson }) }));
  });
});
