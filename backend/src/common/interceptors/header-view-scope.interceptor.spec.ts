import { BadRequestException } from '@nestjs/common';
import { of, lastValueFrom } from 'rxjs';
import { HeaderViewScopeInterceptor } from './header-view-scope.interceptor';
import { headerViewScope } from '../utils/header-view-scope';
const context = (headers: Record<string, unknown>, method = 'GET', user: unknown = { id: 1 }) => ({ switchToHttp: () => ({ getRequest: () => ({ user, method, path: '/api/vehicles', headers }) }) });
it('validates IDs and passes the enterprise/unit filter only for authenticated reads', async () => {
  const interceptor = new HeaderViewScopeInterceptor({ catalogItem: { findFirst: async () => null } } as never);
  const next = { handle: () => of(headerViewScope.getStore()) };
  expect(await lastValueFrom(interceptor.intercept(context({ 'x-fleet-unit': '2' }) as never, next))).toMatchObject({ unitId: 2 });
  for (const value of ['0', '-1', '1.5', 'abc', '9007199254740992', ['1', '2']]) expect(() => interceptor.intercept(context({ 'x-fleet-unit': value }) as never, next)).toThrow(BadRequestException);
  expect(await lastValueFrom(interceptor.intercept(context({ 'x-fleet-unit': '2' }, 'POST') as never, next))).toBeUndefined();
  expect(await lastValueFrom(interceptor.intercept(context({ 'x-fleet-unit': '2' }, 'GET', null) as never, next))).toBeUndefined();
});

it('accepts an active catalog KLH and rejects an unknown code', async () => {
  const interceptor = new HeaderViewScopeInterceptor({ catalogItem: { findFirst: async ({ where }) => where.code === 'KLH_MOI' ? { id: 'test' } : null } } as never);
  const next = { handle: () => of(headerViewScope.getStore()) };
  await expect(lastValueFrom(interceptor.intercept(context({ 'x-fleet-complex': 'KLH_MOI' }) as never, next))).resolves.toMatchObject({ complexCode: 'KLH_MOI' });
  await expect(lastValueFrom(interceptor.intercept(context({ 'x-fleet-complex': 'UNKNOWN' }) as never, next))).rejects.toBeInstanceOf(BadRequestException);
});
