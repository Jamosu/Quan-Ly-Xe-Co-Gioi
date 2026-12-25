import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role, Unit } from '@prisma/client';
import { sign } from 'jsonwebtoken';
import { generateKeyPairSync } from 'crypto';
import { AuthService } from './auth.service';

describe('Workspace THACO single sign-on', () => {
  const key = 'workspace-test-key';
  const env = { ...process.env };
  let db: any;
  let auth: AuthService;
  let user: any;
  const workspaceToken = (claims: object, secret = key, options: object = { expiresIn: '5m' }) => sign(claims, secret, options);

  beforeEach(() => {
    delete process.env.SSO_JWT_ALGORITHM;
    delete process.env.SSO_RS256_PUBLIC_KEY;
    delete process.env.SSO_ISSUER;
    delete process.env.SSO_AUDIENCE;
    process.env.SSO_JWT_KEY = key;
    process.env.BACKEND_APPLICATION = 'FLEET';
    delete process.env.SSO_EMAIL_CLAIM;
    delete process.env.SSO_MAX_AGE_SECONDS;
    user = { id: 7, code: 'CB-7', username: 'nv.a', fullName: 'Nhân viên A', role: Role.FARM_MANAGER, unit: Unit.TOAN_KLH, application: 'FLEET', isActive: true, employeeRecordId: 20, permissionGroupId: 3, permissionGroup: { code: 'A02', isActive: true } };
    db = {
      user: { findMany: jest.fn(async () => [user]), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 99 }) },
      employeeRecord: {
        findUnique: jest.fn().mockResolvedValue({ id: 20, position: 'Chuyên viên', softwareRole: 'A02', isFleetDriver: false, status: 'Đang làm việc' }),
        findMany: jest.fn().mockResolvedValue([{ id: 30, empCode: 'NV030', fullName: 'Nhân viên B', phone: '0900', complex: 'KOUN_MOM', status: 'Đang làm việc' }]),
      },
      catalogItem: { findFirst: jest.fn().mockResolvedValue(null) },
      operationalAuditLog: { create: jest.fn().mockResolvedValue({}) },
      alertEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    db.$transaction = jest.fn(async (work: (tx: any) => unknown) => work(db));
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

  it('distinguishes failed verification from a signed but expired token', async () => {
    const claims = { username: 'test@example.org' };
    await expect(auth.ssoLogin(workspaceToken(claims, 'different'))).rejects.toMatchObject({ response: { code: 'SSO_INVALID' } });
    await expect(auth.ssoLogin(workspaceToken(claims, key, { expiresIn: -1 }))).rejects.toMatchObject({ response: { code: 'SSO_EXPIRED' } });
    await expect(auth.ssoLogin(workspaceToken({ ...claims, iat: Math.floor(Date.now() / 1000) + 3600 }, key, {}))).rejects.toMatchObject({ response: { code: 'SSO_INVALID' } });
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  describe('Workplace RS256', () => {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const claims = { username: 'test@example.org', iss: 'https://issuer.example.org', aud: 'fleet', exp: Math.floor(Date.now() / 1000) + 300 };
    const issue = (payload: object = claims) => sign(payload, pair.privateKey, { algorithm: 'RS256' });

    beforeEach(() => {
      process.env.SSO_JWT_ALGORITHM = 'RS256';
      process.env.SSO_RS256_PUBLIC_KEY = pem.replace(/\n/g, '\\n');
      process.env.SSO_ISSUER = claims.iss;
      process.env.SSO_AUDIENCE = claims.aud;
    });

    it('verifies the pinned issuer and signs the session with the independent Fleet secret', async () => {
      delete process.env.SSO_JWT_KEY;
      const result = await auth.ssoLogin(issue());
      expect(new JwtService({ secret: 'fleet-internal-secret' }).verify(result.accessToken)).toMatchObject({ sub: 7 });
    });

    it.each([
      ['HS256', () => workspaceToken(claims, key, {})],
      ['other issuer', () => issue({ ...claims, iss: 'other' })],
      ['other app', () => issue({ ...claims, aud: 'other' })],
      ['missing expiry', () => issue({ username: claims.username, iss: claims.iss, aud: claims.aud })],
      ['other signer', () => sign(claims, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey, { algorithm: 'RS256' })],
    ] as const)('rejects %s before account lookup', async (_, token) => {
      await expect(auth.ssoLogin(token())).rejects.toBeInstanceOf(UnauthorizedException);
      expect(db.user.findMany).not.toHaveBeenCalled();
    });

    it.each(['SSO_ISSUER', 'SSO_AUDIENCE', 'SSO_RS256_PUBLIC_KEY', 'SSO_JWT_ALGORITHM'])('fails closed for invalid %s', async variable => {
      process.env[variable] = variable === 'SSO_JWT_ALGORITHM' ? 'unknown' : '';
      await expect(auth.ssoLogin(issue())).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(db.user.findMany).not.toHaveBeenCalled();
    });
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

  it('refuses an email shared by two Fleet accounts', async () => {
    db.user.findMany.mockResolvedValue([user, { ...user, id: 8 }]);
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.a@thagrico.vn' }))).rejects.toThrow('nhiều tài khoản');
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it.each([
    ['a pending request', { code: 'SSO-1-abc', permissionGroupId: null }, 'SSO_PENDING', 'Đã gửi yêu cầu'],
    ['a rejected request', { code: 'SSO-TUCHOI-7-1', permissionGroupId: null }, 'SSO_REJECTED', 'đã bị từ chối'],
    ['a deactivated account', { code: 'INPUT-1-NV', permissionGroupId: 3 }, 'SSO_INACTIVE', 'ngưng hoạt động'],
  ])('keeps %s out with an explanation', async (_name, patch, code, text) => {
    db.user.findMany.mockResolvedValue([{ ...user, ...patch, isActive: false }]);
    const error = await auth.ssoLogin(workspaceToken({ username: 'nv.a@thagrico.vn' })).catch(e => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toMatchObject({ code, message: expect.stringContaining(text) });
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('records a request linked to the matching employee and notifies the approvers', async () => {
    db.user.findMany.mockResolvedValue([]);
    const error = await auth.ssoLogin(workspaceToken({ username: 'nv.b@thagrico.vn' })).catch(e => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toMatchObject({ code: 'SSO_PENDING', message: expect.stringContaining('Đã gửi yêu cầu') });
    expect(db.employeeRecord.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'nv.b@thagrico.vn' } }));
    const { data } = db.user.create.mock.calls[0][0];
    expect(data).toMatchObject({
      username: 'nv.b@thagrico.vn', fullName: 'Nhân viên B', employeeRecordId: 30, role: Role.FARM_MANAGER,
      application: 'FLEET', unit: 'KOUN_MOM', isActive: false, permissionGroupId: null,
    });
    expect(data.code).toMatch(/^SSO-/);
    expect(data.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(db.alertEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      dedupeKey: 'SSO_ACCESS_REQUEST:99', alertType: 'SSO_ACCESS_REQUEST', category: 'SYSTEM', complexCode: 'KOUN_MOM', targetUrl: '/phan-quyen/nguoi-dung?yeuCau=99',
    }) });
    expect(db.operationalAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'ACCOUNT_SSO_REQUEST_CREATE', entityId: 99, actorId: 99 }) });
  });

  it.each([
    ['no employee record', () => []],
    ['two employee records', () => [{ id: 30, complex: 'KOUN_MOM', status: 'Đang làm việc' }, { id: 31, complex: 'KOUN_MOM', status: 'Đang làm việc' }]],
    ['a resigned employee', () => [{ id: 30, complex: 'KOUN_MOM', status: 'Đã nghỉ việc' }]],
    ['an employee without a complex', () => [{ id: 30, complex: null, status: 'Đang làm việc' }]],
  ])('records an unlinked request for %s, leaving the employee to the Admin', async (_name, employees) => {
    db.user.findMany.mockResolvedValue([]);
    db.employeeRecord.findMany.mockResolvedValue(employees());
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.b@thagrico.vn', name: 'Người Mới' }))).rejects.toBeInstanceOf(ForbiddenException);
    const { data } = db.user.create.mock.calls[0][0];
    expect(data).toMatchObject({ username: 'nv.b@thagrico.vn', fullName: 'Người Mới', employeeRecordId: null, isActive: false, permissionGroupId: null });
    expect(data).not.toHaveProperty('unit');
    expect(db.alertEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ complexCode: null, message: expect.stringContaining('Chưa khớp hồ sơ nhân viên') }) });
  });

  it.each([
    ['a driver', () => [{ id: 30, complex: 'KOUN_MOM', status: 'Đang làm việc', isFleetDriver: true }]],
    ['repair staff', () => [{ id: 30, complex: 'KOUN_MOM', status: 'Đang làm việc', softwareRole: 'REPAIR_STAFF' }]],
  ])('sends %s to the dedicated account flow', async (_name, employees) => {
    db.user.findMany.mockResolvedValue([]);
    db.employeeRecord.findMany.mockResolvedValue(employees());
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.b@thagrico.vn' }))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.user.create).not.toHaveBeenCalled();
    expect(db.alertEvent.create).not.toHaveBeenCalled();
  });

  it('does not create a second account for an employee who already has one', async () => {
    db.user.findMany.mockResolvedValue([]);
    db.user.findFirst.mockResolvedValue({ id: 5 });
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.b@thagrico.vn' }))).rejects.toThrow('đã có tài khoản Fleet');
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('signs in a web account without an employee record on its permission group', async () => {
    user.employeeRecordId = null;
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.a@thagrico.vn' }))).resolves.toMatchObject({ user: { id: 7 } });
  });

  it('keeps the driver employee rule', async () => {
    user.role = Role.DRIVER;
    db.employeeRecord.findUnique.mockResolvedValue({ id: 20, softwareRole: 'EMPLOYEE', isFleetDriver: false, status: 'Đang làm việc' });
    await expect(auth.ssoLogin(workspaceToken({ username: 'nv.a@thagrico.vn' }))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
