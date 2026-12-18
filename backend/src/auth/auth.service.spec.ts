import { UnauthorizedException } from '@nestjs/common';
import { Role, Unit } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthService } from './auth.service';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { RegisterDto } from './dto/register.dto';
import { UsersService } from '../users/users.service';

describe('Stored passwords are the only login credential', () => {
  const originalApplication = process.env.BACKEND_APPLICATION;
  let user: any;
  let db: any;
  let jwt: any;
  let auth: AuthService;
  let customHash: string;
  beforeAll(async () => { customHash = await bcrypt.hash('Private-account-42!', 4); });
  beforeEach(() => {
    process.env.BACKEND_APPLICATION = 'FLEET';
    user = { id: 1, code: 'ADMIN-001', username: 'admin', fullName: 'Admin', role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH, application: 'FLEET', isActive: true, passwordHash: customHash };
    db = {
      user: {
        findFirst: jest.fn(async () => user), findUnique: jest.fn(async () => user),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(async ({ data }) => { Object.assign(user, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined))); return { id: user.id }; }),
        upsert: jest.fn(), create: jest.fn(),
      },
      mobileSession: { create: jest.fn().mockResolvedValue({}) },
      catalogItem: { findFirst: jest.fn().mockResolvedValue(null) },
      employeeRecord: { findUnique: jest.fn().mockResolvedValue({ id: 20, position: 'Tài xế', status: 'Đang làm việc' }) },
    };
    jwt = { sign: jest.fn().mockReturnValue('signed-token') };
    auth = new AuthService(db, jwt);
  });
  afterEach(() => { if (originalApplication === undefined) delete process.env.BACKEND_APPLICATION; else process.env.BACKEND_APPLICATION = originalApplication; });

  it('offers help from the fifth failed sign-in without blocking the next success', async () => {
    const failed = async (username: string) => {
      const error = await auth.login({ username, password: 'invalid-test-input' }).catch(e => e);
      expect(error).toBeInstanceOf(UnauthorizedException);
      expect(error.getStatus()).toBe(401);
      return error.getResponse();
    };
    for (let index = 0; index < 4; index++) expect((await failed('admin')).code).toBeUndefined();
    expect((await failed('other')).code).toBeUndefined();
    expect(await failed(' ADMIN ')).toMatchObject({ code: 'LOGIN_HELP', message: expect.stringContaining('Hãy liên hệ Chuyên viên cơ giới hoặc CNTT để hỗ trợ') });
    expect((await failed('admin')).code).toBe('LOGIN_HELP');
    await expect(auth.login({ username: 'admin', password: 'Private-account-42!' })).resolves.toMatchObject({ accessToken: 'signed-token' });
    expect((await failed('admin')).code).toBeUndefined();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it.each(['Thaco@123', 'Thaco@1234$', '123456', '123', 'admin'])('rejects former shared password %s without changing the account', async password => {
    await expect(auth.login({ username: 'admin', password })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.user.upsert).not.toHaveBeenCalled();
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('accepts the default only while stored, then uses the password set in Permissions', async () => {
    user.passwordHash = await bcrypt.hash('Thaco@123', 4);
    await expect(auth.login({ username: 'admin', password: 'Thaco@123' })).resolves.toMatchObject({ accessToken: 'signed-token' });
    expect(db.user.update).not.toHaveBeenCalled();
    await new UsersService(db, {} as never).update(1, { password: 'New-permissions-42!' });
    db.user.update.mockClear();
    await expect(auth.login({ username: 'admin', password: 'Thaco@123' })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.login({ username: 'admin', password: 'New-permissions-42!' })).resolves.toMatchObject({ accessToken: 'signed-token' });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it.each([null, { isActive: false }, { passwordHash: null }])('never provisions or authenticates an unavailable account: %j', async override => {
    user = override === null ? null : { ...user, ...override };
    await expect(auth.login({ username: 'admin', password: 'Thaco@123' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.user.create).not.toHaveBeenCalled();
    expect(db.user.upsert).not.toHaveBeenCalled();
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('does not fall back to a synthetic admin when the database fails', async () => {
    db.user.findFirst.mockRejectedValue(new Error('offline'));
    await expect(auth.login({ username: 'admin', password: 'Thaco@123' })).rejects.toThrow('offline');
    expect(db.user.upsert).not.toHaveBeenCalled();
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('matches a full employee email ahead of a legacy username with the same local part', async () => {
    db.user.findMany.mockResolvedValue([user]);
    await expect(auth.login({ username: ' Plan@Fleet.Test ', password: 'Private-account-42!' })).resolves.toMatchObject({ accessToken: 'signed-token' });
    expect(db.user.findMany).toHaveBeenCalledWith({ where: { application: 'FLEET', OR: [
      { username: 'plan@fleet.test' }, { employeeRecord: { email: 'plan@fleet.test' } },
    ] }, take: 2, include: { permissionGroup: { select: { code: true, isActive: true } } } });
    expect(db.user.findFirst).not.toHaveBeenCalled();
  });

  it('rejects an email shared by two Fleet accounts', async () => {
    db.user.findMany.mockResolvedValue([user, { ...user, id: 2 }]);
    await expect(auth.login({ username: 'plan@fleet.test', password: 'Private-account-42!' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.user.findFirst).not.toHaveBeenCalled();
  });

  it('rejects a driver account without an employee link', async () => {
    user.role = Role.DRIVER;
    await expect(auth.login({ username: 'admin', password: 'Private-account-42!' })).rejects.toThrow('liên kết đúng hồ sơ');
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it('admits an employed linked driver to the daily diary', async () => {
    Object.assign(user, { role: Role.DRIVER, employeeRecordId: 20 });
    await expect(auth.login({ username: 'driver', password: 'Private-account-42!' })).resolves.toMatchObject({ accessToken: 'signed-token', user: { role: Role.DRIVER } });
  });

  it.each([null, { id: 21, position: 'Tài xế', status: 'Đang làm việc' }, { id: 20, position: 'Trưởng cơ giới XN', softwareRole: 'A04', status: 'Đang làm việc' }, { id: 20, position: 'Tài xế', status: 'Đã nghỉ việc' }])('rejects an invalid driver employee link: %j', async employee => {
    Object.assign(user, { role: Role.DRIVER, employeeRecordId: 20 });
    db.employeeRecord.findUnique.mockResolvedValue(employee);
    await expect(auth.login({ username: 'driver', password: 'Private-account-42!' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.sign).not.toHaveBeenCalled();
  });

  it.each(['Thaco@123', 'Thaco@1234$', '123456'])('also rejects shared mobile password %s', async password => {
    user.role = Role.DRIVER;
    await expect(auth.mobileLogin({ username: 'driver', password, deviceId: 'test-device' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.mobileSession.create).not.toHaveBeenCalled();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('keeps valid mobile authentication for the separate driver application', async () => {
    process.env.BACKEND_APPLICATION = 'UNIT_DISPATCH';
    user.role = Role.DRIVER;
    user.unit = Unit.KOUN_MOM;
    db.catalogItem.findFirst.mockResolvedValue({ name: 'Tên KLH lưu trong danh mục' });
    await expect(auth.mobileLogin({ username: 'driver', password: 'Private-account-42!', deviceId: 'test-device' })).resolves.toMatchObject({
      accessToken: 'signed-token',
      user: { unit: Unit.KOUN_MOM, klhName: 'Tên KLH lưu trong danh mục' },
    });
    expect(db.catalogItem.findFirst).toHaveBeenCalledWith({ where: { type: 'COMPLEX', code: Unit.KOUN_MOM }, select: { name: true } });
    expect(db.mobileSession.create).toHaveBeenCalledTimes(1);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it.each([CreateUserDto, RegisterDto])('initializes new accounts with the default without forcing a password change', async Dto => {
    const dto = plainToInstance(Dto, { username: 'new-account', fullName: 'New account', role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH, ...(Dto === CreateUserDto ? { employeeRecordId: 94 } : {}) });
    expect(dto.password).toBe('Thaco@123');
    expect(await validate(dto)).toEqual([]);
    expect(plainToInstance(Dto, { password: 'Custom-created-42!' }).password).toBe('Custom-created-42!');
  });
});
