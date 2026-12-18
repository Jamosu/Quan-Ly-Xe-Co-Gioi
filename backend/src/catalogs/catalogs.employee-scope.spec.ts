import { CatalogsService } from './catalogs.service';
import { Role, Unit } from '@prisma/client';
const service = new CatalogsService({} as never);
const units = [{ id: 1, name: 'XN A', code: 'A', complexCode: 'KOUN_MOM' }];
beforeEach(() => { jest.spyOn(service as any, 'employeeUnits').mockResolvedValue(units); });
afterEach(() => jest.restoreAllMocks());
it.each(['A03', 'A04'])('allows %s to create non-driver employees within scope without granting account management', async code => {
 const actor = { id: 1, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroup: { code, isActive: true, permissions: { operators: ['view', 'create', 'edit'] } } };
 const employee = { empCode: 'NV1', fullName: 'Nhân viên kế hoạch', position: 'Kế hoạch XN', complex: 'KOUN_MOM', team: 'XN A' };
 await expect(service['assertEmployeeWrite'](actor, employee)).resolves.toBeUndefined();
 await expect(service['assertEmployeeWrite'](actor, { ...employee, team: 'XN B' })).rejects.toThrow('đơn vị');
 await expect(service['assertEmployeeWrite'](actor, { ...employee, username: 'account' })).rejects.toThrow('Admin');
 await expect(service['assertEmployeeWrite'](actor, employee, { ...employee, team: 'XN B' })).rejects.toThrow('đơn vị');
});
