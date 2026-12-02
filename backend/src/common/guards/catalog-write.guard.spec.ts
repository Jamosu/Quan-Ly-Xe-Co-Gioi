import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CatalogWriteGuard } from './catalog-write.guard';

it('delegates deletion only on profile endpoints explicitly enabled by the controller', () => {
 const meta = { getAllAndOverride: jest.fn((key: string): string | boolean => key === 'catalog-write' ? 'delete' : true) };
 const guard = new CatalogWriteGuard(meta as unknown as Reflector);
 const user = { role: Role.FARM_MANAGER, application: 'FLEET', permissionGroupId: 15, permissionGroup: { isActive: true, permissions: { rental: ['view', 'delete'] } } };
 const ctx = (path: string) => ({ getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ user, method: 'DELETE', originalUrl: path }) }) } as unknown as ExecutionContext);
 expect(guard.canActivate(ctx('/api/vehicles/1'))).toBe(true);
 expect(guard.canActivate(ctx('/api/implements/1'))).toBe(true);
 expect(() => guard.canActivate(ctx('/api/catalogs/1'))).toThrow();
 meta.getAllAndOverride.mockImplementation(key => key === 'catalog-write' ? 'delete' : false);
 expect(() => guard.canActivate(ctx('/api/vehicles/1'))).toThrow();
});

it('permits operator edits and deactivation, reserves deletion for admin, and excludes FARM_MANAGER', () => {
  const mode = jest.fn();
  const guard = new CatalogWriteGuard({ getAllAndOverride: mode } as unknown as Reflector);
  const context = (role: Role, code: string) => ({ getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ user: { role, code } }) }) } as unknown as ExecutionContext);
  for (const operation of ['edit', 'deactivate', 'delete']) {
    mode.mockReturnValue(operation);
    expect(guard.canActivate(context(Role.SUPER_ADMIN, 'ADMIN-001'))).toBe(true);
    expect(() => guard.canActivate(context(Role.FARM_MANAGER, 'CB-QL-KM01'))).toThrow();
    if (operation === 'delete') expect(() => guard.canActivate(context(Role.SUPER_ADMIN, 'QLTH-DEMO'))).toThrow();
    else expect(guard.canActivate(context(Role.SUPER_ADMIN, 'QLTH-DEMO'))).toBe(true);
  }
});

it('uses saved group actions only on delegated catalog endpoints and never delegates deletion', () => {
  const reflector = { getAllAndOverride: jest.fn((key: string): string | boolean => key === 'catalog-write' ? 'edit' : true) };
  const guard = new CatalogWriteGuard(reflector as unknown as Reflector);
  const actor = { id: 1, role: Role.FARM_MANAGER, application: 'FLEET', permissionGroupId: 3, permissionGroup: { isActive: true, permissions: { catalogs: ['view', 'create', 'edit'] } } };
  const ctx = (method: string, user = actor) => ({ getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ user, method, originalUrl: '/api/vehicle-types', body: {}, query: {} }) }) } as unknown as ExecutionContext);
  expect(guard.canActivate(ctx('POST'))).toBe(true);
  expect(guard.canActivate(ctx('PATCH'))).toBe(true);
  expect(() => guard.canActivate(ctx('POST', { ...actor, permissionGroup: { ...actor.permissionGroup, permissions: { catalogs: ['view'] } } }))).toThrow();
  expect(() => guard.canActivate(ctx('PATCH', { ...actor, permissionGroup: { ...actor.permissionGroup, isActive: false } }))).toThrow();
  expect(() => guard.canActivate(ctx('DELETE'))).toThrow();
  reflector.getAllAndOverride.mockImplementation(key => key === 'catalog-write' ? 'edit' : false);
  expect(() => guard.canActivate(ctx('PATCH'))).toThrow();
});
