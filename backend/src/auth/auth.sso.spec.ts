import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role, Unit } from '@prisma/client';
import { sign } from 'jsonwebtoken';
import { AuthService } from './auth.service';

describe('Workspace THACO single sign-on', () => {
  const key = 'workspace-test-key';
  const env = { ...process.env };
  let db: any;
  let auth: AuthService;
  let user: any;
  const workspaceToken = (claims: object, secret = key, options: object = { expiresIn: '5m' }) => sign(claims, secret, options);

  beforeEach(() => {
    process.env.SSO_JWT_KEY = key;
    process.env.BACKEND_APPLICATION = 'FLEET';
    delete process.env.SSO_EMAIL_CLAIM;
    delete process.env.SSO_MAX_AGE_SECONDS;
    user = { id: 7, code: 'CB-7', username: 'nv.a', fullName: 'Nhân viên A', role: Role.FARM_MANAGER, unit: Unit.TOAN_KLH, application: 'FLEET', isActive: true, employeeRecordId: 20, permissionGroupId: 3, permissionGroup: { code: 'A02', isActive: true } };
    db = {
      user: { findMany: jest.fn(async () => [user]) },
      employeeRecord: { findUnique: jest.fn().mockResolvedValue({ id: 20, position: 'Chuyên viên', softwareRole: 'A02', isFleetDriver: false, status: 'Đang làm việc' }) },
      catalogItem: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    auth = new AuthService(db, new JwtService({ secret: 'fleet-internal-secret', signOptions: { expiresIn: '7d' } }));
  });
  afterEach(() => { process.env = { ...env }; });

  it('issues the same Fleet session as a password login for the named employee email', async () => {
    const result = await auth.ssoLogin(workspaceToken({ username: ' NV.A@Thagrico.vn ' }));
    expect(db.user.findMany).toHaveBeenCalledWith({
      where: { application: 'FLEET', OR: [{ username: 'nv.a@thagrico.vn' }, { employeeRecord: { email: 'nv.a@thagrico.vn' } }] },
      take: 2,
      include: { permissionGroup: { select: { code: true, isActive: true } } },
    });
    expect(result).toMatchObject({ tokenType: 'Bearer', user: { id: 7, username: 'nv.a', application: 'FLEET' } });
    expect(new JwtService({ secret: 'fleet-internal-secret' }).verify(result.accessToken)).toMatchObject({ sub: 7, application: 'FLEET' });
  });

  it('is unavailable until the Workspace key is configured', async () => {
    delete process.env.SSO_JWT_KEY;
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.a@thagrico.vn' }))).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['a token signed with another key', () => workspaceToken({ username: 'nv.a@thagrico.vn' }, 'other-key')],
    ['an expired token', () => workspaceToken({ username: 'nv.a@thagrico.vn', exp: Math.floor(Date.now() / 1000) - 60 }, key, {})],
    ['a token that never expires and has no issue time', () => workspaceToken({ username: 'nv.a@thagrico.vn' }, key, { noTimestamp: true })],
    ['an old token without expiry', () => workspaceToken({ username: 'nv.a@thagrico.vn', iat: Math.floor(Date.now() / 1000) - 3600 }, key, {})],
    ['an unsigned token', () => workspaceToken({ username: 'nv.a@thagrico.vn' }, '', { algorithm: 'none' })],
    ['a token without an email', () => workspaceToken({ username: 'nv.a' })],
  ])('rejects %s', async (_name, token) => {
    await expect(auth.ssoLogin(token())).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it('accepts a fresh token without expiry and reads the configured claim', async () => {
    process.env.SSO_EMAIL_CLAIM = 'mail';
    await expect(auth.ssoLogin(workspaceToken({ mail: 'nv.a@thagrico.vn' }, key, {}))).resolves.toMatchObject({ user: { id: 7 } });
  });

  it.each([
    ['no Fleet account', () => []],
    ['two Fleet accounts', () => [user, { ...user, id: 8 }]],
    ['a disabled account', () => [{ ...user, isActive: false }]],
  ])('refuses an email with %s', async (_name, accounts) => {
    db.user.findMany.mockResolvedValue(accounts());
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.a@thagrico.vn' }))).rejects.toThrow('chưa được cấp quyền');
  });

  it('keeps the employee software-role rule', async () => {
    db.employeeRecord.findUnique.mockResolvedValue({ id: 20, softwareRole: 'EMPLOYEE', status: 'Đang làm việc' });
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.a@thagrico.vn' }))).rejects.toThrow('chưa được phân vai trò');
  });

  it('keeps the driver employee rule', async () => {
    user.role = Role.DRIVER;
    db.employeeRecord.findUnique.mockResolvedValue({ id: 20, softwareRole: 'EMPLOYEE', isFleetDriver: false, status: 'Đang làm việc' });
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.a@thagrico.vn' }))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
