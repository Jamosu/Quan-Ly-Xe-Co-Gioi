import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { RolesGuard } from './roles.guard';

it('delegates only fleet profile deletion to a saved active group grant', () => {
  const guard = new RolesGuard({ getAllAndOverride: (key: string) => key === 'roles' ? [Role.SUPER_ADMIN, Role.FARM_MANAGER] : undefined } as unknown as Reflector);
  const actor = { role: Role.FARM_MANAGER, application: 'FLEET', permissionGroupId: 15, permissionGroup: { isActive: true, permissions: { fleet: ['view', 'delete'] } } };
  const ctx = (path: string, user = actor) => ({ getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ method: 'DELETE', originalUrl: path, user }) }) } as unknown as ExecutionContext);
  for (const path of ['/api/vehicles/1', '/api/implements/1?ownership=KLH']) expect(guard.canActivate(ctx(path))).toBe(true);
  for (const path of ['/api/users/1', '/api/vehicles/manufacturers/1', '/api/vehicle-types/1', '/api/vehicles/1/extra']) expect(() => guard.canActivate(ctx(path))).toThrow();
  for (const user of [
    { ...actor, permissionGroupId: null },
    { ...actor, application: 'UNIT_DISPATCH' },
    { ...actor, permissionGroup: { ...actor.permissionGroup, isActive: false } },
    { ...actor, permissionGroup: { ...actor.permissionGroup, permissions: { fleet: ['view'] } } },
  ]) expect(() => guard.canActivate(ctx('/api/vehicles/1', user as typeof actor))).toThrow();
});

it('reserves DELETE for true Admin even on endpoints without Roles metadata', () => {
  const guard = new RolesGuard({ getAllAndOverride: () => undefined } as unknown as Reflector);
  const context = (role: Role, code: string, method = 'DELETE') => ({ getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ method, user: { role, code } }) }) } as unknown as ExecutionContext);
  expect(guard.canActivate(context(Role.SUPER_ADMIN, 'USR-001'))).toBe(true);
  expect(() => guard.canActivate(context(Role.SUPER_ADMIN, 'QLTH-CG-MAU-01'))).toThrow('Chỉ Admin');
  expect(() => guard.canActivate(context(Role.FARM_MANAGER, 'CG-01'))).toThrow('Chỉ Admin');
  expect(guard.canActivate(context(Role.SUPER_ADMIN, 'QLTH-CG-MAU-01', 'PATCH'))).toBe(true);
});

it('lets export owners cancel their temporary file without authorizing deletion of business records', () => {
  const guard = new RolesGuard({ getAllAndOverride: () => undefined } as unknown as Reflector);
  const context = (path: string) => ({ getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ method: 'DELETE', originalUrl: path, user: { role: Role.FARM_MANAGER, code: 'CG-01' } }) }) } as unknown as ExecutionContext);
  expect(guard.canActivate(context('/api/dashboard/dispatch-report/exports/job-id'))).toBe(true);
  expect(() => guard.canActivate(context('/api/dashboard/dispatch-report/exports/job-id/file'))).toThrow('Chỉ Admin');
  expect(() => guard.canActivate(context('/api/vehicles/1'))).toThrow('Chỉ Admin');
});
