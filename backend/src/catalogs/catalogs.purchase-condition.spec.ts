import { CatalogsService } from './catalogs.service';
import { PrismaService } from '../prisma/prisma.service';

it('rejects a third reception condition at the create entry point', async () => {
  const service = new CatalogsService({} as PrismaService);
  await expect(service.create({ type: 'PURCHASE_CONDITION', code: 'TEST', name: 'Thuê ngoài' })).rejects.toThrow('chỉ có Mua mới hoặc Đã qua sử dụng');
});

it('rejects reactivating an archived ambiguous condition', async () => {
  const service = new CatalogsService({ catalogItem: { findUnique: jest.fn().mockResolvedValue({ id: 'old', type: 'PURCHASE_CONDITION', name: 'MỚI (ĐQSD)', status: 'TAM_DUNG' }) } } as unknown as PrismaService);
  await expect(service.update('old', { status: 'HOAT_DONG' })).rejects.toThrow('chỉ có Mua mới hoặc Đã qua sử dụng');
});
