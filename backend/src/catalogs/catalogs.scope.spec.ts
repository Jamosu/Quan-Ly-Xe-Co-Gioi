import { CatalogsService } from './catalogs.service';
import { PrismaService } from '../prisma/prisma.service';
import { Role, Unit } from '@prisma/client';

it.each(['COMPLEX', 'REGION'] as const)('limits A04 %s references even when query asks for another KLH', async type => {
  const db = {
    catalogItem: { findMany: jest.fn().mockResolvedValue([]) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ complexCode: 'KOUN_MOM', managementUnitId: 1 }]) },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const actor = { id: 210, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 16, permissionGroup: { code: 'A04', isActive: true, permissions: {} } };
  await new CatalogsService(db as unknown as PrismaService).findAll(type, undefined, 'SNOUL', actor);
  expect(db.catalogItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ [type === 'COMPLEX' ? 'code' : 'parentCode']: { in: ['KOUN_MOM'] } }) }));
});
