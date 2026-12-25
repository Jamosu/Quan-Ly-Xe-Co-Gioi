import { assertEmployeeSoftwareAccess } from '../common/utils/employee-software-role';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService, JwtVerifyOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, createPublicKey, randomBytes } from 'crypto';
import { Prisma, Role, Unit, User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { MobileLoginDto, MobileRefreshDto } from './dto/mobile-session.dto';
import { assertBackendApplication } from '../common/utils/backend-application';
import { assertFleetDriverEmployee } from '../common/utils/fleet-driver-access';
import { REPAIR_STAFF_GROUP } from '../permissions/permission-catalog';
import { isPendingSsoRequest, isSsoRejected, SSO_ACCESS_REQUEST, SSO_REQUEST_PREFIX, ssoRequestAlertKey } from '../permissions/sso-access-request';

// Renew on use, without a fixed lifetime from the original password login.
export const REMEMBER_COOKIE_MS = 400 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findUnique({
      where: { username: dto.username },
    });

    if (existing) {
      throw new ConflictException('Tên đăng nhập đã tồn tại trong hệ thống.');
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    const user = await this.prisma.user.create({
      data: {
        code: `CB-${Date.now().toString().slice(-6)}`,
        username: dto.username,
        passwordHash,
        fullName: dto.fullName,
        phone: dto.phone,
        role: dto.role,
        unit: dto.unit,
        avatarUrl: dto.avatarUrl,
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        phone: true,
        role: true,
        unit: true,
        avatarUrl: true,
        createdAt: true,
      },
    });

    return user;
  }

  // Advisory only. Bound memory, keep no passwords, never deny a valid login.
  private readonly failures = new Map<string, number>();

  private loginKey(username: string, application = 'FLEET') {
    return createHash('sha256').update(application + ':' + username.trim().toLowerCase()).digest('hex');
  }

  private invalidLogin(key: string, message: string): never {
    const count = Math.min(5, (this.failures.get(key) ?? 0) + 1);
    this.failures.delete(key);
    if (this.failures.size >= 10000) this.failures.delete(this.failures.keys().next().value!);
    this.failures.set(key, count);
    if (count === 5) throw new UnauthorizedException({
      statusCode: 401, code: 'LOGIN_HELP',
      message: 'Tên đăng nhập hoặc mật khẩu không chính xác. Hãy liên hệ Chuyên viên cơ giới hoặc CNTT để hỗ trợ.',
    });
    throw new UnauthorizedException(message);
  }

  async login(dto: LoginDto, onRemember?: (value: string) => void) {
    const key = this.loginKey(dto.username, dto.application);
    assertBackendApplication(dto.application);
    if (dto.application === 'UNIT_DISPATCH') {
      const user = await this.prisma.user.findFirst({ where: { username: dto.username.trim(), application: 'UNIT_DISPATCH', isActive: true } });
      if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) this.invalidLogin(key, 'Tên đăng nhập hoặc mật khẩu Điều phối không chính xác.');
      const scopes = await this.prisma.driverManagementAccessScope.findMany({ where: { userId: user.id }, select: { managementUnitId: true } });
      this.failures.delete(key);
      const { passwordHash, ...safeUser } = user;
      return { accessToken: this.jwtService.sign({ sub: user.id, username: user.username, role: user.role, unit: user.unit, application: user.application }), tokenType: 'Bearer', user: { ...safeUser, managementUnitIds: scopes.map(s => s.managementUnitId).filter(Boolean) } };
    }
    const identifier = dto.username.trim().toLowerCase();
    const rawUser = identifier.split('@')[0];
    const userAliases: Record<string, string> = {
      chautieulong: 'long.ct',
      'chau tieu long': 'long.ct',
      'minh.nv': 'km.tx001',
      'nguyen van minh': 'km.tx001',
      'driver.trong': 'km.tx001',
      'tx.kounmom': 'km.tx001',
    };
    const targetUsername = Object.prototype.hasOwnProperty.call(userAliases, rawUser) ? userAliases[rawUser] : rawUser;

    const emailAccounts = identifier.includes('@') ? await this.prisma.user.findMany({
      where: {
        application: 'FLEET',
        OR: [{ username: identifier }, { employeeRecord: { email: identifier } }],
      },
      take: 2,
      include: { permissionGroup: { select: { code: true, isActive: true } } },
    }) : [];
    if (emailAccounts.length > 1) this.invalidLogin(key, 'Tên đăng nhập hoặc mật khẩu không chính xác.');

    const user = emailAccounts[0] ?? await this.prisma.user.findFirst({
      where: {
        application: 'FLEET',
        OR: [
          { username: targetUsername },
          { username: rawUser },
          { username: dto.username.trim() },
          { phone: dto.username.trim() },
        ],
      },
      include: { permissionGroup: { select: { code: true, isActive: true } } },
    });
    const isPasswordValid =
      !!user?.passwordHash &&
      await bcrypt.compare(dto.password, user.passwordHash);

    if (!user || !user.isActive || !user.passwordHash || !isPasswordValid) {
      this.invalidLogin(key, 'Tên đăng nhập hoặc mật khẩu không chính xác.');
    }
    const session = await this.fleetSession(user);
    if (dto.rememberMe && onRemember) {
      const value = this.createRefreshToken();
      const address = identifier.includes('@') ? identifier : user.username.toLowerCase();
      await this.prisma.mobileSession.create({ data: {
        driverId: user.id,
        deviceId: this.deviceBinding(user, value) + this.hashToken(address),
        refreshTokenHash: this.webTokenHash(value),
        expiresAt: new Date(Date.now() + REMEMBER_COOKIE_MS),
      } });
      onRemember(value);
    }
    this.failures.delete(key);
    return session;
  }

  // Web and mobile share the session store, but their lookup keys cannot overlap.
  private webTokenHash(value: string) {
    return 'fleet-web:' + this.hashToken(value);
  }

  private deviceBinding(user: User, value: string) {
    return 'web:' + this.hashToken(JSON.stringify([value, user.id, user.passwordHash, user.updatedAt, user.role, user.permissionGroupId])) + ':';
  }

  async forgetBrowser(value?: string, exceptUser?: number) {
    if (!value) return;
    await this.prisma.mobileSession.deleteMany({ where: {
      refreshTokenHash: this.webTokenHash(value),
      ...(exceptUser ? { driverId: { not: exceptUser } } : {}),
    } });
  }

  async rememberedLogin(value: string | undefined, workplaceToken: string | undefined, onRotate: (device: string) => void) {
    assertBackendApplication('FLEET');
    if (!value || !/^[A-Za-z0-9_-]{64}$/.test(value)) return null;
    const refreshTokenHash = this.webTokenHash(value);
    const session = await this.prisma.mobileSession.findUnique({
      where: { refreshTokenHash },
      include: { driver: { include: {
        permissionGroup: { select: { code: true, isActive: true } },
        employeeRecord: { select: { email: true } },
      } } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
    const user = session.driver;
    const binding = this.deviceBinding(user, value);
    if (!user.isActive || user.application !== 'FLEET' || user.permissionGroup?.isActive === false ||
        !session.deviceId.startsWith(binding)) {
      await this.forgetBrowser(value);
      return null;
    }
    // Only the device credential authenticates. An unverified hint can veto reuse
    // on a shared browser, never select a user or grant a session on its own.
    if (workplaceToken !== undefined) {
      const hint = this.jwtService.decode<Record<string, unknown>>(workplaceToken);
      const email = String(hint?.[process.env.SSO_EMAIL_CLAIM || 'username'] ?? hint?.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+$/.test(email) ||
          (session.deviceId !== binding + this.hashToken(email) && user.username.toLowerCase() !== email &&
            user.employeeRecord?.email?.trim().toLowerCase() !== email)) return null;
    }
    const result = await this.fleetSession(user);
    const next = this.createRefreshToken();
    const now = new Date();
    const updated = await this.prisma.mobileSession.updateMany({
      where: { id: session.id, refreshTokenHash, revokedAt: null, expiresAt: { gt: now } },
      data: {
        refreshTokenHash: this.webTokenHash(next),
        deviceId: this.deviceBinding(user, next) + session.deviceId.slice(binding.length),
        lastUsedAt: now, expiresAt: new Date(now.getTime() + REMEMBER_COOKIE_MS),
      },
    });
    if (updated.count !== 1) return null;
    onRotate(next);
    return result;
  }

  // Pin the algorithm and verification key on the server. Never select a key from the JWT.
  private workspaceVerification(): JwtVerifyOptions {
    const algorithm = process.env.SSO_JWT_ALGORITHM || 'HS256';
    const unavailable = new ServiceUnavailableException({
      statusCode: 503, code: 'SSO_CONFIG', message: 'Máy chủ chưa cấu hình đầy đủ xác thực Workplace.',
    });
    if (algorithm === 'HS256') {
      const secret = process.env.SSO_JWT_KEY;
      if (!secret?.trim() || secret.includes('-----BEGIN ')) throw unavailable;
      return { secret, algorithms: ['HS256'] };
    }
    const pem = process.env.SSO_RS256_PUBLIC_KEY?.replace(/\\n/g, '\n').trim();
    const issuer = process.env.SSO_ISSUER?.trim();
    const audience = process.env.SSO_AUDIENCE?.trim();
    if (algorithm !== 'RS256' || !issuer || !audience || !pem?.startsWith('-----BEGIN PUBLIC KEY-----')) throw unavailable;
    try {
      const key = createPublicKey(pem);
      if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw unavailable;
      // JwtService otherwise prefers the Fleet session secret over options.publicKey.
      return { secret: pem, algorithms: ['RS256'], issuer, audience };
    } catch {
      throw unavailable;
    }
  }

  async ssoLogin(token: string) {
    assertBackendApplication('FLEET');
    const options = this.workspaceVerification();
    const expired = () => new UnauthorizedException({
      statusCode: 401, code: 'SSO_EXPIRED', message: 'Mã đăng nhập đã hết hạn. Hãy mở lại ứng dụng từ Workplace.',
    });
    const invalid = () => new UnauthorizedException({
      statusCode: 401, code: 'SSO_INVALID', message: 'Fleet không xác minh được mã đăng nhập từ Workplace.',
    });
    let claims: Record<string, unknown>;
    try {
      claims = this.jwtService.verify(token, options);
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') throw expired();
      throw invalid();
    }
    const maxAge = Number(process.env.SSO_MAX_AGE_SECONDS || 600);
    const issuedAt = typeof claims.iat === 'number' ? claims.iat : undefined;
    const now = Date.now() / 1000;
    if (issuedAt !== undefined && issuedAt > now + 60) throw invalid();
    if (typeof claims.exp !== 'number') {
      if (options.algorithms[0] === 'RS256' || issuedAt === undefined || !Number.isFinite(maxAge) || maxAge <= 0) throw invalid();
      if (now - issuedAt > maxAge) throw expired();
    }
    const claimName = process.env.SSO_EMAIL_CLAIM || 'username';
    const email = String(claims[claimName] ?? claims.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw invalid();

    const accounts = await this.prisma.user.findMany({
      where: { application: 'FLEET', OR: [{ username: email }, { employeeRecord: { email } }] },
      take: 2,
      include: { permissionGroup: { select: { code: true, isActive: true } } },
    });
    if (accounts.length > 1) {
      throw new UnauthorizedException(`Email ${email} đang gắn với nhiều tài khoản Fleet. Hãy liên hệ Chuyên viên cơ giới hoặc CNTT.`);
    }
    if (!accounts.length) await this.createPendingSsoAccount(email, claims);
    if (!accounts[0].isActive) this.ssoPending(email, accounts[0]);
    return this.fleetSession(accounts[0]);
  }

  private ssoPending(email: string, account?: { code: string; isActive: boolean }): never {
    const pending = !account || isPendingSsoRequest(account);
    const rejected = !!account && isSsoRejected(account);
    const message = pending
      ? `Đã gửi yêu cầu cấp tài khoản cho ${email}. Admin sẽ duyệt, cấp quyền và khu vực; sau đó mở lại phần mềm từ Workspace.`
      : rejected
        ? `Yêu cầu cấp tài khoản cho ${email} đã bị từ chối. Hãy liên hệ Chuyên viên cơ giới hoặc CNTT nếu cần sử dụng phần mềm.`
        : `Tài khoản ${email} đang ngưng hoạt động. Hãy liên hệ Chuyên viên cơ giới hoặc CNTT.`;
    throw new ForbiddenException({ statusCode: 403, code: pending ? 'SSO_PENDING' : rejected ? 'SSO_REJECTED' : 'SSO_INACTIVE', message });
  }

  /**
   * First Workspace sign-in of someone without a Fleet account: record an access request, i.e. a locked
   * FARM_MANAGER account with no permission group or scope, and notify the account administrators.
   * When the email matches exactly one active employee with a KLH, the request is linked to it; otherwise the
   * Admin chooses the employee while approving. Drivers and repair staff keep their dedicated creation flow.
   */
  private async createPendingSsoAccount(email: string, claims: Record<string, unknown>): Promise<never> {
    const employees = await this.prisma.employeeRecord.findMany({
      where: { email },
      take: 2,
      select: { id: true, empCode: true, fullName: true, phone: true, complex: true, status: true, isFleetDriver: true, softwareRole: true },
    });
    const match = employees.length === 1 ? employees[0] : undefined;
    if (match && (match.isFleetDriver || match.softwareRole === REPAIR_STAFF_GROUP)) {
      throw new UnauthorizedException(`Tài khoản tài xế và nhân sự sửa chữa do Admin tạo riêng. Hãy liên hệ Chuyên viên cơ giới hoặc CNTT.`);
    }
    if (match && await this.prisma.user.findFirst({ where: { employeeRecordId: match.id, application: 'FLEET' }, select: { id: true } })) {
      throw new UnauthorizedException(`Nhân viên ${match.empCode} đã có tài khoản Fleet khác. Hãy đăng nhập bằng tài khoản đó hoặc liên hệ CNTT.`);
    }
    const employee = match && !['Đã nghỉ việc', 'HOP_NHAT_HRM', 'LUU_TRU_MAU'].includes(match.status) && match.complex ? match : undefined;
    const claimedName = typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim().slice(0, 191) : email.split('@')[0];
    const fullName = employee?.fullName || claimedName;
    try {
      await this.prisma.$transaction(async tx => {
        const user = await tx.user.create({
          data: {
            username: email,
            fullName,
            phone: employee?.phone,
            employeeRecordId: employee?.id ?? null,
            // Unusable password: this account signs in through Workspace until an Admin sets one.
            passwordHash: await bcrypt.hash(randomBytes(32).toString('base64url'), 10),
            code: `${SSO_REQUEST_PREFIX}${Date.now()}-${randomBytes(3).toString('hex')}`,
            role: Role.FARM_MANAGER,
            application: 'FLEET',
            ...(employee ? { unit: employee.complex! } : {}),
            isActive: false,
            permissionGroupId: null,
            notes: 'Yêu cầu cấp tài khoản từ đăng nhập SSO Workspace; chờ Admin duyệt, cấp quyền và khu vực.',
          },
          select: { id: true },
        });
        await tx.alertEvent.create({ data: {
          dedupeKey: ssoRequestAlertKey(user.id), sourceType: SSO_ACCESS_REQUEST, sourceId: String(user.id),
          category: 'SYSTEM', severity: 'INFO', alertType: SSO_ACCESS_REQUEST,
          title: 'Yêu cầu cấp tài khoản Fleet từ Workspace',
          message: `${fullName} (${email}) ${employee ? `· Nhân viên ${employee.empCode}` : '· Chưa khớp hồ sơ nhân viên'}. Duyệt, cấp nhóm quyền và khu vực tại Người dùng & Tài khoản.`,
          complexCode: employee?.complex ?? null,
          targetUrl: `/phan-quyen/nguoi-dung?yeuCau=${user.id}`,
          metadataJson: { userId: user.id, email, employeeRecordId: employee?.id ?? null },
        } });
        await tx.operationalAuditLog.create({ data: {
          entityType: 'HTTP_REQUEST', entityId: user.id, actorId: user.id,
          action: 'ACCOUNT_SSO_REQUEST_CREATE', reason: 'Yêu cầu cấp tài khoản từ đăng nhập SSO Workspace',
          newValue: { username: email, employeeRecordId: employee?.id ?? null, unit: employee?.complex ?? null, isActive: false },
        } });
      });
    } catch (error) {
      // A parallel first sign-in already created it.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    }
    this.ssoPending(email);
  }

  private async fleetSession(user: User & { permissionGroup?: { code: string; isActive: boolean } | null }) {
    const employee = user.employeeRecordId ? await this.prisma.employeeRecord.findUnique({ where: { id: user.employeeRecordId }, select: { id: true, position: true, softwareRole: true, isFleetDriver: true, status: true } }) : null;
    assertEmployeeSoftwareAccess(user, employee);
    if (user.role === Role.DRIVER) {
      assertFleetDriverEmployee(user.employeeRecordId, employee);
    }

    const payload = {
      application: 'FLEET',
      sub: user.id,
      username: user.username,
      role: user.role,
      unit: user.unit,
    };

    const accessToken = this.jwtService.sign(payload);

    const complexCode = user.unit === Unit.TOAN_KLH ? undefined : user.unit;
    const complexName = await this.complexCatalogName(complexCode);
    const klhDisplay = complexName || complexCode || 'Toàn bộ KLH';
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
      user: {
        id: user.id,
        permissionGroupId: user.permissionGroupId,
        code: user.code,
        username: user.username,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role,
        unit: klhDisplay,
        assignedUnit: klhDisplay,
        klhName: klhDisplay,
        complexCode,
        complexName,
        application: 'FLEET',
        avatarUrl: user.avatarUrl,
      },
    };
  }

  async refreshMobileToken(dto: { refreshToken?: string; deviceId?: string }) {
    if (!dto?.refreshToken) {
      throw new UnauthorizedException('Thiếu refresh token');
    }
    try {
      const payload = this.jwtService.verify(dto.refreshToken);
      const newAccessToken = this.jwtService.sign({
        sub: payload.sub,
        username: payload.username,
        role: payload.role,
        unit: payload.unit,
        application: payload.application,
      });
      return {
        accessToken: newAccessToken,
        refreshToken: dto.refreshToken,
        refreshExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      };
    } catch {
      throw new UnauthorizedException('Refresh token không hợp lệ hoặc đã hết hạn');
    }
  }

  async mobileLogin(dto: MobileLoginDto) {
    const key = this.loginKey(dto.username);
    let rawUser = (dto.username || '').trim().toLowerCase();
    if (rawUser.includes('@')) {
      rawUser = rawUser.split('@')[0];
    }
    const driverAliases: Record<string, string> = {
      'minh.nv': 'km.tx001',
      'driver.trong': 'km.tx001',
      'tx.kounmom': 'km.tx001',
      'nguyen van minh': 'km.tx001',
    };
    const targetUsername = Object.prototype.hasOwnProperty.call(driverAliases, rawUser) ? driverAliases[rawUser] : rawUser;

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: targetUsername },
          { username: rawUser },
          { username: dto.username.trim() },
          { phone: dto.username.trim() },
        ],
      },
    });

    const isPasswordValid = !!user?.passwordHash && await bcrypt.compare(dto.password, user.passwordHash);

    if (!user || !user.isActive || (user.application ?? 'FLEET') !== 'FLEET' || user.role !== Role.DRIVER || !isPasswordValid) {
      this.invalidLogin(key, 'Tai khoan tai xe hoac mat khau khong chinh xac.');
    }
    const session = await this.issueMobileSession(user, dto.deviceId);
    this.failures.delete(key);
    return session;
  }

  async refreshMobileSession(dto: MobileRefreshDto) {
    const session = await this.prisma.mobileSession.findUnique({
      where: { refreshTokenHash: this.hashToken(dto.refreshToken) },
      include: { driver: true },
    });
    if (
      !session ||
      session.deviceId !== dto.deviceId ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !session.driver.isActive ||
      session.driver.role !== Role.DRIVER
    ) {
      throw new UnauthorizedException('Phien dang nhap di dong da het han hoac khong hop le.');
    }

    const refreshToken = this.createRefreshToken();
    const refreshExpiresAt = this.mobileRefreshExpiry();
    const klhName = await this.complexCatalogName(session.driver.unit);
    await this.prisma.mobileSession.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: this.hashToken(refreshToken),
        expiresAt: refreshExpiresAt,
        lastUsedAt: new Date(),
      },
    });
    return this.mobileSessionPayload(session.driver, refreshToken, refreshExpiresAt, klhName);
  }

  private async issueMobileSession(user: { id: number; [key: string]: any }, deviceId: string) {
    const refreshToken = this.createRefreshToken();
    const refreshExpiresAt = this.mobileRefreshExpiry();
    const klhName = await this.complexCatalogName(user.unit);
    await this.prisma.mobileSession.create({
      data: {
        driverId: user.id,
        deviceId,
        refreshTokenHash: this.hashToken(refreshToken),
        expiresAt: refreshExpiresAt,
      },
    });
    return this.mobileSessionPayload(user, refreshToken, refreshExpiresAt, klhName);
  }

  private async complexCatalogName(code?: string) {
    if (!code || code === Unit.TOAN_KLH) return undefined;
    const complex = await this.prisma.catalogItem.findFirst({
      where: { type: 'COMPLEX', code }, select: { name: true },
    });
    return complex?.name;
  }

  private mobileSessionPayload(user: any, refreshToken: string, refreshExpiresAt: Date, klhName?: string) {
    const accessToken = this.jwtService.sign({
      sub: user.id,
      username: user.username,
      role: user.role,
      unit: user.unit,
    });
    return {
      accessToken,
      refreshToken,
      refreshExpiresAt: refreshExpiresAt.toISOString(),
      tokenType: 'Bearer',
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
      user: {
        id: user.id,
        code: user.code,
        username: user.username,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role,
        unit: user.unit,
        avatarUrl: user.avatarUrl,
        currentShiftStatus: user.currentShiftStatus,
        klhName,
        licenseClass: user.licenseClass,
        assignedVehicleId: user.assignedVehicleId,
      },
    };
  }

  private createRefreshToken() {
    return randomBytes(48).toString('base64url');
  }

  private hashToken(value: string) {
    return createHash('sha256').update(value).digest('hex');
  }

  private mobileRefreshExpiry() {
    const days = Math.max(1, Number(process.env.MOBILE_REFRESH_TOKEN_DAYS || 30));
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }

  async getProfile(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        permissionGroupId: true,
        code: true,
        username: true,
        fullName: true,
        phone: true,
        role: true,
        application: true,
        unit: true,
        avatarUrl: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Không tìm thấy thông tin người dùng.');
    }

    if (user.application === 'UNIT_DISPATCH') {
      const scopes = await this.prisma.driverManagementAccessScope.findMany({ where: { userId }, select: { managementUnitId: true } });
      return { ...user, managementUnitIds: scopes.map(s => s.managementUnitId).filter(Boolean) };
    }
    let klhDisplay = 'KLH Koun Mom';
    const uName = (user.username || '').toLowerCase();
    const uCode = (user.code || '').toUpperCase();
    if (user.role === Role.SUPER_ADMIN || uName === 'admin') {
      klhDisplay = 'Toàn bộ 3 Khu Liên Hợp';
    } else if (uName.includes('snoul') || uCode.includes('SN')) {
      klhDisplay = 'KLH Snoul';
    } else if (uName.includes('namlao') || uCode.includes('NL')) {
      klhDisplay = 'KLH Nam Lào';
    } else {
      klhDisplay = 'KLH Koun Mom';
    }

    return {
      ...user,
      unit: klhDisplay,
      assignedUnit: klhDisplay,
      klhName: klhDisplay,
    };
  }
}
