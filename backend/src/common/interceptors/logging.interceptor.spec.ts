import { ArgumentsHost, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { HttpExceptionFilter } from '../filters/http-exception.filter';
import { lastValueFrom, of, throwError } from 'rxjs';
import { LoggingInterceptor } from './logging.interceptor';

describe('Persistent activity attribution', () => {
  const context = (request: any, status = 200) => ({ switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ statusCode: status }) }) } as ExecutionContext);
  it('records the authenticated actor and target without saving secrets or query strings', async () => {
    const create = jest.fn().mockResolvedValue({});
    const interceptor = new LoggingInterceptor({ operationalAuditLog: { create } } as any);
    const request = { method: 'PATCH', path: '/api/users/3', url: '/api/users/3?password=secret', user: { id: 1, username: 'a03', fullName: 'Chuyên viên Ban Cơ giới', permissionGroup: { code: 'A03' }, passwordHash: 'private-hash' }, params: { id: '3' }, body: { password: 'secret', actorName: 'Giả mạo' } };
    const result = { data: { id: 3, passwordHash: 'hash' } };
    expect(await lastValueFrom(interceptor.intercept(context(request), { handle: () => of(result) }))).toBe(result);
    expect(create.mock.calls[0][0].data).toMatchObject({ actorId: 1, entityId: 3, action: 'PATCH' });
    expect(create.mock.calls[0][0].data.newValue.actor).toMatchObject({username:'a03',fullName:'Chuyên viên Ban Cơ giới',groupCode:'A03'});
    expect(create.mock.calls[0][0].data.reason).toContain('Người thực hiện: Chuyên viên Ban Cơ giới (a03)');
    request.user.fullName='Tên mới';
    expect(create.mock.calls[0][0].data.newValue.actor.fullName).toBe('Chuyên viên Ban Cơ giới');
    expect(JSON.stringify(create.mock.calls)).not.toContain('Giả mạo');
    expect(JSON.stringify(create.mock.calls)).not.toContain('secret');
    expect(JSON.stringify(create.mock.calls)).not.toContain('hash');
  });
  it('attributes a successful login to the validated user and ignores reads/heartbeats', async () => {
    const create = jest.fn().mockResolvedValue({});
    const interceptor = new LoggingInterceptor({ operationalAuditLog: { create } } as any);
    await lastValueFrom(interceptor.intercept(context({ method: 'POST', url: '/api/auth/login' }), { handle: () => of({ data: { user: { id: 3 }, accessToken: 'token' } }) }));
    expect(create.mock.calls[0][0].data).toMatchObject({ actorId: 3, action: 'LOGIN' });
    expect(JSON.stringify(create.mock.calls)).not.toContain('token');
    for (const request of [{ method: 'GET', url: '/api/audit', user: { id: 3 } }, { method: 'POST', url: '/api/auth/heartbeat', user: { id: 3 } }]) {
      await lastValueFrom(interceptor.intercept(context(request), { handle: () => of({}) }));
    }
    expect(create).toHaveBeenCalledTimes(1);
  });
  it('preserves operation errors and successful responses when audit persistence fails', async () => {
    const create = jest.fn().mockRejectedValue(new Error('db unavailable'));
    const interceptor = new LoggingInterceptor({ operationalAuditLog: { create } } as any);
    const request = { method: 'POST', url: '/api/catalogs/employees', user: { id: 1 } };
    expect(await lastValueFrom(interceptor.intercept(context(request), { handle: () => of({ id: 3 }) }))).toEqual({ id: 3 });
    const error = new ConflictException('conflict');
    await expect(lastValueFrom(interceptor.intercept(context(request), { handle: () => throwError(() => error) }))).rejects.toBe(error);
    const json = jest.fn();
    const response = { status: jest.fn().mockReturnValue({ json }) };
    const host = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }) } as ArgumentsHost;
    const filter = new HttpExceptionFilter(interceptor);
    await filter.catch(error, host);
    expect(create.mock.calls[1][0].data.reason).toContain('HTTP 409');
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 409 }));

    const guardRequest = { method: 'DELETE', url: '/api/users/3?token=secret', route: { path: '/api/users/:id' }, params: { id: '3' }, user: { id: 1 } };
    await filter.catch(new ForbiddenException(), { switchToHttp: () => ({ getRequest: () => guardRequest, getResponse: () => response }) } as ArgumentsHost);
    expect(create.mock.calls[2][0].data).toMatchObject({ action: 'DELETE', entityId: 3, newValue: { status: 403, path: '/api/users/:id' } });
    expect(JSON.stringify(create.mock.calls)).not.toContain('secret');
  });
});
