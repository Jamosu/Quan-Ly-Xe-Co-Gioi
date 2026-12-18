import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { JwtAuthGuard } from './jwt-auth.guard';

afterEach(() => { jest.restoreAllMocks(); });
it('runs Passport once for global and controller guards, and revalidates on each new request', async () => {
  const global = new JwtAuthGuard(new Reflector());
  const controller = new JwtAuthGuard(new Reflector());
  const makeContext = (req: object) => new ExecutionContextHost([req], JwtAuthGuard, JwtAuthGuard.prototype.canActivate);
  const passport = jest.spyOn(AuthGuard('jwt').prototype, 'canActivate').mockImplementation(async (ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest();
    req.user = global.handleRequest(null, { id: 5 }, null, ctx);
    return true;
  });
  const request = { user: { id: 99 } };
  const ctx = makeContext(request);
  await global.canActivate(ctx);
  await controller.canActivate(ctx);
  expect(passport).toHaveBeenCalledTimes(1);
  expect(request.user.id).toBe(5);
  await controller.canActivate(makeContext({ user: request.user }));
  request.user = { id: 6 };
  await controller.canActivate(ctx);
  expect(passport).toHaveBeenCalledTimes(3);
  expect(() => global.handleRequest(null, null, null, ctx)).toThrow(UnauthorizedException);
});
