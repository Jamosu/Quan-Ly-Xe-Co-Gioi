import { Role, Unit } from '@prisma/client';
import { CatalogsService } from './catalogs.service';
import { PrismaService } from '../prisma/prisma.service';

const actor = { id: 3, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroup: { isActive: true, permissions: { catalogs: ['view', 'edit'] } } };
const complex = { id: 'km', type: 'COMPLEX', code: 'KOUN_MOM' };
const enterprise = { id: 'xn', type: 'ENTERPRISE', code: 'XN01', parentCode: 'KOUN_MOM' };
const catalogItem = { findUnique: jest.fn(), findMany: jest.fn() };
const scope = { findMany: jest.fn() };
const service = new CatalogsService({ catalogItem, driverManagementAccessScope: scope } as unknown as PrismaService);
beforeEach(() => {
  jest.resetAllMocks();
  scope.findMany.mockResolvedValue([{ complexCode: 'KOUN_MOM' }]);
  catalogItem.findMany.mockImplementation(async ({ where }) => [complex, enterprise].filter(row => row.type === where.type && row.code === where.code));
});
it('checks both the saved and target hierarchy, without allowing unrelated catalog writes', async () => {
  await expect(service.assertDelegatedWrite(actor, { type: 'FARM', parentCode: 'XN01' })).resolves.toBeUndefined();
  await expect(service.assertDelegatedWrite(actor, { type: 'VEHICLE_GROUP' })).resolves.toBeUndefined();
  await expect(service.assertDelegatedWrite(actor, { type: 'SUPPLIER' })).rejects.toThrow();
  await expect(service.assertDelegatedWrite(actor, { type: 'COMPLEX', code: 'SNOUL' })).rejects.toThrow('KLH');
  catalogItem.findUnique.mockResolvedValue({ id: 'sn', type: 'COMPLEX', code: 'SNOUL' });
  await expect(service.assertDelegatedWrite(actor, { code: 'KOUN_MOM' }, 'sn')).rejects.toThrow('KLH');
  await expect(service.assertDelegatedWrite(actor, { type: 'VEHICLE_GROUP' }, 'sn')).rejects.toThrow('loại');
  await expect(service.assertDelegatedWrite({ ...actor, permissionGroup: { isActive: true, permissions: { catalogs: ['view', 'create'] } } }, { id: 'sn', name: 'Không được sửa qua POST' })).rejects.toThrow('Chỉnh sửa');
});
it('rejects ambiguous parent codes and accounts without a broad complex scope', async () => {
  catalogItem.findMany.mockResolvedValue([complex, complex]);
  await expect(service.assertDelegatedWrite(actor, { type: 'ENTERPRISE', parentCode: 'KOUN_MOM' })).rejects.toThrow('cấp trên');
  scope.findMany.mockResolvedValue([]);
  await expect(service.assertDelegatedWrite(actor, { type: 'COMPLEX', code: 'KOUN_MOM' })).rejects.toThrow('KLH');
});
