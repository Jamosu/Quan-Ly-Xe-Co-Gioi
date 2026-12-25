import { JwtService } from '@nestjs/jwt';
import { Role, Unit } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthService, REMEMBER_COOKIE_MS } from './auth.service';

describe('Remember a personal Fleet browser', () => {
  const original = { ...process.env };
  const password = 'test-only-credential';
  const user = {
    id: 15, code: 'TEST', username: 'example', role: Role.FARM_MANAGER, unit: Unit.TOAN_KLH,
    passwordHash: bcrypt.hashSync(password, 4), application: 'FLEET', isActive: true, updatedAt: new Date(),
    permissionGroupId: 8, permissionGroup: { code: 'A02', isActive: true },
    employeeRecord: { email: 'person@example.org' },
  };
  const jwt = new JwtService({ secret: 'unit-test-fleet', signOptions: { expiresIn: '7d' } });
  const launch = (username: string) => new JwtService({ secret: 'unrelated-test' }).sign({ username });
  const day = 86400000;
  let account: typeof user;
  let cookies: Record<string, string>;
  let request: Request;
  let response: Response;
  let controller: AuthController;
  let auth: AuthService;
  let saved: { id: number; deviceId: string; refreshTokenHash: string; revokedAt?: Date; expiresAt: Date } | undefined;

  beforeEach(() => {
    process.env.BACKEND_APPLICATION = 'FLEET';
    delete process.env.SSO_EMAIL_CLAIM;
    account = { ...user };
    saved = undefined;
    cookies = {};
    request = { get cookies() { return { ...cookies }; } } as Request;
    response = {
      cookie: jest.fn((name: string, value: string) => { cookies[name] = value; }),
      clearCookie: jest.fn((name: string) => { delete cookies[name]; }),
    } as unknown as Response;
    const db = {
      user: { findFirst: async () => account, findMany: async () => [account] },
      mobileSession: {
        create: async ({ data }) => { saved = { ...data, id: 42 }; },
        findUnique: async ({ where }) => saved?.refreshTokenHash === where.refreshTokenHash ? { ...saved, driver: account } : null,
        updateMany: async ({ where, data }) => {
          if (!saved || saved.refreshTokenHash !== where.refreshTokenHash || saved.revokedAt || saved.expiresAt <= where.expiresAt.gt) return { count: 0 };
          Object.assign(saved, data);
          return { count: 1 };
        },
        deleteMany: async ({ where }) => { if (saved?.refreshTokenHash === where.refreshTokenHash) saved = undefined; },
      },
    };
    auth = new AuthService(db as never, jwt);
    controller = new AuthController(auth, { recordActivity: jest.fn(), setOffline: jest.fn() } as never);
  });
  afterEach(() => { process.env = { ...original }; jest.useRealTimers(); });
  const login = (rememberMe = true) => controller.login({ username: account.username, password, rememberMe }, request, response);
  const restore = (workplaceToken?: string) => controller.remembered({ workplaceToken }, request, response);

  it('renews after a week and over years of use, without exposing the device cookie in JSON', async () => {
    const result = await login();
    const device = cookies.fleet_remember;
    expect(device).toBeTruthy();
    expect(JSON.stringify([result, saved])).not.toContain(device);
    expect(response.cookie).toHaveBeenCalledWith('fleet_remember', device, expect.objectContaining({
      httpOnly: true, sameSite: 'strict', path: '/api/auth', maxAge: REMEMBER_COOKIE_MS,
    }));
    const start = Date.now();
    jest.useFakeTimers();
    for (const days of [8, 300, 620, 930]) {
      jest.setSystemTime(start + day * days);
      const old = cookies.fleet_remember;
      await expect(restore(launch('Person@example.org'))).resolves.toMatchObject({ user: { id: account.id } });
      expect(cookies.fleet_remember).not.toEqual(old);
      await expect(auth.rememberedLogin(old, undefined, jest.fn())).resolves.toBeNull();
    }
  });
  it('requires a password and explicit consent before saving anything', async () => {
    await expect(controller.login({ username: account.username, password: 'wrong', rememberMe: true }, request, response)).rejects.toThrow();
    await login(false);
    expect(saved).toBeUndefined();
    await expect(restore(launch('person@example.org'))).resolves.toEqual({ restored: false });
  });
  it('rejects an unrelated Workplace account or malformed launch even with a device cookie', async () => {
    await login();
    await expect(restore(launch('other@example.org'))).resolves.toEqual({ restored: false });
    await expect(restore('bad')).resolves.toEqual({ restored: false });
    await expect(restore()).resolves.toMatchObject({ user: { id: account.id } });
  });
  it('keeps exactly one winner when two tabs redeem the same device credential', async () => {
    await login();
    const results = await Promise.all([restore(), restore()]);
    expect(results.filter(result => 'accessToken' in result)).toHaveLength(1);
  });
  it.each(['logout', 'password', 'inactive', 'group', 'expired', 'revoked', 'other app', 'uncheck'])('stops restoration on %s', async reason => {
    await login();
    const old = cookies.fleet_remember;
    if (reason === 'logout') await controller.logout(account.id, 'FLEET', response, request);
    if (reason === 'uncheck') await login(false);
    if (reason === 'inactive') account.isActive = false;
    if (reason === 'password') account.passwordHash = 'changed';
    if (reason === 'group') account.permissionGroup = { ...account.permissionGroup, isActive: false };
    if (reason === 'expired') saved!.expiresAt = new Date(0);
    if (reason === 'revoked') saved!.revokedAt = new Date();
    if (reason === 'other app') account.application = 'UNIT_DISPATCH';
    if (['logout', 'uncheck'].includes(reason)) expect(cookies.fleet_remember).toBeUndefined();
    await expect(auth.rememberedLogin(old, undefined, jest.fn())).resolves.toBeNull();
  });
});
