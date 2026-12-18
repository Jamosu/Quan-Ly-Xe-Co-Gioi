import { CatalogType } from '@prisma/client';
import { CatalogsService } from './catalogs.service';
import { PrismaService } from '../prisma/prisma.service';

describe('Company organization catalog', () => {
  const catalogItem = { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), upsert: jest.fn(), update: jest.fn() };
  const companyEntity = { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() };
  const service = new CatalogsService({ catalogItem, companyEntity, $transaction: callback => callback({ catalogItem }) } as unknown as PrismaService);
  const parent = { type: CatalogType.COMPLEX, code: 'KM', status: 'HOAT_DONG' };
  beforeEach(() => {
    jest.resetAllMocks(); catalogItem.count.mockResolvedValue(0);
    catalogItem.findFirst.mockImplementation(({ where }) => Promise.resolve(where.type?.in ? parent : null));
    catalogItem.findMany.mockResolvedValue([parent]);
  });

  it.each(['FARM', 'PLOT', 'LAND_PARCEL'] as const)('validates %s parent type and preserves both areas including zero', async type => {
    const metadataJson = { cultivatedAreaHa: 0, plannedAreaHa: 4.16 };
    await service.create({ id: 'new', type, code: 'CODE', name: 'Tên', parentCode: 'PARENT', metadataJson });
    const requiredParent = { FARM: 'ENTERPRISE', PLOT: 'FARM', LAND_PARCEL: 'PLOT' }[type];
    expect(catalogItem.findMany).toHaveBeenCalledWith({ where: { type: { in: [requiredParent] }, code: 'PARENT' } });
    expect(catalogItem.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ metadataJson }) }));
    catalogItem.upsert.mockClear(); catalogItem.findMany.mockResolvedValue([]);
    await expect(service.create({ type, code: 'ORPHAN', name: 'Tên', parentCode: 'MISSING' })).rejects.toThrow('cấp trên');
    expect(catalogItem.upsert).not.toHaveBeenCalled();
  });

  it('keeps the enterprise hierarchy under corporate complexes', async () => {
    await service.create({ type: 'ENTERPRISE', code: 'XN', name: 'Xí nghiệp', parentCode: 'KM' });
    expect(catalogItem.findMany).toHaveBeenCalledWith({ where: { type: { in: ['COMPLEX'] }, code: 'KM' } });
  });
  it('resolves a merged ID for lookup and writes without recreating the removed record', async () => {
    const merged = { id: 'BE01', type: 'ENTERPRISE', code: 'XN_CHUOI_DP1', parentCode: 'KM', name: 'DP1', metadataJson: { organizationMergedIds: ['old'] } };
    catalogItem.findUnique.mockImplementation(({ where }) => Promise.resolve(where.id === 'BE01' ? merged : null));
    catalogItem.findMany.mockImplementation(({ where }) => Promise.resolve(where.type === 'ENTERPRISE' ? [merged] : [parent]));
    expect((await service.findOne('old')).id).toBe('BE01');
    await service.update('old', { name: 'DP1' });
    expect(catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'BE01' } }));
    expect(catalogItem.upsert).not.toHaveBeenCalled();
  });

  it('rejects recreating a merged enterprise with its legacy source code under a new ID', async () => {
    catalogItem.findFirst.mockImplementation(({ where }) => Promise.resolve(where.OR ? { id: 'BE02', code: 'BE02', name: 'Xí nghiệp Chuối DP2' } : null));
    await expect(service.create({ id: 'new-id', type: 'ENTERPRISE', code: 'XN_CHUOI_DP2', name: 'Chuối 2', parentCode: 'KM' })).rejects.toThrow('BE02');
    expect(catalogItem.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ parentCode: 'KM', OR: expect.arrayContaining([{ metadataJson: { path: '$.organizationSourceCodes', array_contains: ['XN_CHUOI_DP2'] } }]) }) }));
    expect(catalogItem.upsert).not.toHaveBeenCalled();
  });

  it('rejects invalid area and relationship inputs before writing', async () => {
    for (const metadataJson of [{ plannedAreaHa: -1 }, { cultivatedAreaHa: '4' }, { companyId: 0 }]) {
      await expect(service.create({ type: 'FARM', code: 'NT', name: 'Tên', parentCode: 'XN', metadataJson })).rejects.toThrow();
    }
    expect(catalogItem.upsert).not.toHaveBeenCalled();
  });

  it('requires a real company and prevents deleting it while a complex is linked', async () => {
    companyEntity.findUnique.mockResolvedValue(null);
    await expect(service.create({ type: 'COMPLEX', code: 'KM2', name: 'KLH', metadataJson: { companyId: 2 } })).rejects.toThrow('không tồn tại');
    catalogItem.findFirst.mockResolvedValue({ id: 'klh' });
    await expect(service.deleteCompany(2)).rejects.toThrow('trực thuộc');
    expect(companyEntity.delete).not.toHaveBeenCalled();
  });

  it('preserves both saved areas on partial updates and keeps farm codes stable', async () => {
    catalogItem.findUnique.mockResolvedValue({ id: 'nt', type: 'FARM', code: 'NT', name: 'Nông trường', parentCode: 'XN', metadataJson: { cultivatedAreaHa: 0, plannedAreaHa: 100 } });
    await service.update('nt', { name: 'Tên mới' });
    expect(catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ metadataJson: { cultivatedAreaHa: 0, plannedAreaHa: 100 } }) }));
    await expect(service.update('nt', { code: 'CHANGED' })).rejects.toThrow('Không đổi mã');
  });

  it('renames an existing catalog code and blocks conflicts with another record', async () => {
    const complex = { id: 'km', type: 'COMPLEX', code: 'KOUN_MOM', name: 'Koun Mom', metadataJson: {} };
    catalogItem.findUnique.mockResolvedValue(complex);
    catalogItem.findMany.mockResolvedValue([{ code: 'OTHER', metadataJson: { displayCode: 'KM-01' } }]);
    await expect(service.update('km', { metadataJson: { displayCode: ' km-01 ' } })).rejects.toThrow('Mã đã tồn tại');
    expect(catalogItem.update).not.toHaveBeenCalled();
    await service.update('km', { metadataJson: { displayCode: ' K-MOM ' } });
    expect(catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'km' },
      data: expect.objectContaining({ code: 'KOUN_MOM', metadataJson: { displayCode: 'K-MOM' } }),
    }));
  });

  it('fills a missing legacy code without replacing the reference field', async () => {
    const complex = { id: 'legacy', type: 'COMPLEX', code: '', name: 'KLH cũ', metadataJson: {} };
    catalogItem.findUnique.mockResolvedValue(complex);
    catalogItem.findMany.mockResolvedValue([]);
    await expect(service.update('legacy', { metadataJson: { displayCode: '   ' } })).rejects.toThrow('Mã danh mục không hợp lệ');
    await service.update('legacy', { metadataJson: { displayCode: 'KLH-01' } });
    expect(catalogItem.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'legacy' },
      data: expect.objectContaining({ code: '', metadataJson: { displayCode: 'KLH-01' } }),
    }));
  });

  it('rejects saving an unchanged duplicate display code and accepts a correction', async () => {
    const complex = { id: 'km', type: 'COMPLEX', code: 'KOUN_MOM', name: 'Koun Mom', metadataJson: { displayCode: 'KLH' } };
    catalogItem.findUnique.mockResolvedValue(complex);
    catalogItem.findMany.mockResolvedValue([{ code: 'OTHER', metadataJson: { displayCode: 'KLH' } }]);
    await expect(service.update('km', { metadataJson: { displayCode: 'KLH' } })).rejects.toThrow('Mã đã tồn tại');
    expect(catalogItem.update).not.toHaveBeenCalled();
    await service.update('km', { metadataJson: { displayCode: 'KLH-KM' } });
    expect(catalogItem.update).toHaveBeenCalled();
  });

  it('keeps codes stable, checks duplicate company codes and returns missing companies clearly', async () => {
    await expect(service.createCompany({ code: ' ', name: 'Công ty' })).rejects.toThrow('hợp lệ');
    companyEntity.findUnique.mockResolvedValue({ id: 2, code: 'CT' });
    await expect(service.createCompany({ code: 'CT', name: 'Công ty' })).rejects.toThrow('đã tồn tại');
    await expect(service.updateCompany(2, { code: 'OTHER', name: 'Tên' })).rejects.toThrow('Không đổi mã');
    companyEntity.findUnique.mockResolvedValue(null);
    await expect(service.updateCompany(2, { code: 'CT', name: 'Tên' })).rejects.toThrow('Không tìm thấy');
    expect(companyEntity.create).not.toHaveBeenCalled(); expect(companyEntity.update).not.toHaveBeenCalled();
  });
});
