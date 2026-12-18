import { UnauthorizedException } from '@nestjs/common';
import { Application, Role, Unit } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';

describe('Unit personnel and Fleet account separation', () => {
  const originalBackend = process.env.BACKEND_APPLICATION;
  const originalDemo = process.env.ALLOW_DEMO_AUTH;
  let hash: string;
  beforeAll(async () => { hash = await bcrypt.hash('Personal-password-42!', 4); });
  afterEach(() => {
    if (originalBackend === undefined) delete process.env.BACKEND_APPLICATION; else process.env.BACKEND_APPLICATION = originalBackend;
    if (originalDemo === undefined) delete process.env.ALLOW_DEMO_AUTH; else process.env.ALLOW_DEMO_AUTH = originalDemo;
  });
  it.each([
    [Application.FLEET, Application.UNIT_DISPATCH, Role.FARM_MANAGER],
    [Application.UNIT_DISPATCH, Application.FLEET, Role.SUPER_ADMIN],
  ])('rejects %s login by the other application before looking up credentials', async (backend, application, role) => {
    process.env.BACKEND_APPLICATION = backend;
    const db = { user: { findFirst: jest.fn() } };
    const jwt = { sign: jest.fn() };
    await expect(new AuthService(db as never, jwt as never).login({ username: 'person', password: 'Personal-password-42!', application })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.user.findFirst).not.toHaveBeenCalled();
    expect(jwt.sign).not.toHaveBeenCalled();
  });
  it('authenticates the existing unit identity and keeps its exact scope', async () => {
    process.env.BACKEND_APPLICATION = Application.UNIT_DISPATCH;
    const user = { id: 103, code: 'CB-DTCG-KM-3316', username: 'personal.unit', fullName: 'Unit personnel', role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, application: Application.UNIT_DISPATCH, passwordHash: hash };
    const db = { user: { findFirst: jest.fn().mockResolvedValue(user) }, driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 138 }]) } };
    const jwt = { sign: jest.fn().mockReturnValue('test-token') };
    const result = await new AuthService(db as never, jwt as never).login({ username: user.username, password: 'Personal-password-42!', application: Application.UNIT_DISPATCH });
    expect(result.user).toMatchObject({ id: 103, application: Application.UNIT_DISPATCH, managementUnitIds: [138] });
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(db.user.findFirst).toHaveBeenCalledWith({ where: { username: user.username, application: Application.UNIT_DISPATCH, isActive: true } });
  });
  it('rejects a shared admin password even with the legacy demo flag enabled', async () => {
    process.env.BACKEND_APPLICATION = Application.FLEET;
    process.env.ALLOW_DEMO_AUTH = 'true';
    const db = { user: { findFirst: jest.fn().mockResolvedValue({ username: 'admin', role: Role.SUPER_ADMIN, application: Application.FLEET, isActive: true, passwordHash: hash }) } };
    const jwt = { sign: jest.fn() };
    await expect(new AuthService(db as never, jwt as never).login({ username: 'admin', password: 'Thaco@123', application: Application.FLEET })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.sign).not.toHaveBeenCalled();
  });
  it('invalidates the former Fleet token after moving the same account to Dispatch', async () => {
    process.env.BACKEND_APPLICATION = Application.FLEET;
    const db = { user: { findUnique: jest.fn().mockResolvedValue({ id: 103, isActive: true, application: Application.UNIT_DISPATCH, role: Role.FARM_MANAGER }) } };
    await expect(new JwtStrategy(db as never).validate({ sub: 103, username: 'personal.unit', role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, application: Application.FLEET })).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('also rejects the former shared password in the driver authentication path', async () => {
    process.env.BACKEND_APPLICATION = Application.UNIT_DISPATCH;
    const db = { user: { findFirst: jest.fn().mockResolvedValue({ role: Role.DRIVER, application: Application.FLEET, isActive: true, passwordHash: hash }) } };
    const jwt = { sign: jest.fn() };
    await expect(new AuthService(db as never, jwt as never).mobileLogin({ username: 'driver', password: 'Thaco@1234$', deviceId: 'test-device' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.sign).not.toHaveBeenCalled();
  });
});
