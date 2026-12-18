import { assertEmployeeSoftwareAccess } from '../common/utils/employee-software-role';
import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { Role, Unit, User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { MobileLoginDto, MobileRefreshDto } from './dto/mobile-session.dto';
import { assertBackendApplication } from '../common/utils/backend-application';
import { assertFleetDriverEmployee } from '../common/utils/fleet-driver-access';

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

  async login(dto: LoginDto) {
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
    this.failures.delete(key);
    return session;
  }

  /**
   * Workspace THACO opens Fleet with a short-lived JWT signed by the key it issued to this application.
   * The JWT only names the person; their Fleet account and permissions still decide what they may do.
   */
  async ssoLogin(token: string) {
    const secret = process.env.SSO_JWT_KEY;
    if (!secret) throw new ServiceUnavailableException('Đăng nhập SSO chưa được cấu hình trên máy chủ.');
    assertBackendApplication('FLEET');
    const rejected = 'Phiên đăng nhập từ Workspace không hợp lệ hoặc đã hết hạn. Hãy mở lại ứng dụng từ Workspace.';
    let claims: Record<string, unknown>;
    try {
      claims = this.jwtService.verify(token, { secret, algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException(rejected);
    }
    const maxAge = Number(process.env.SSO_MAX_AGE_SECONDS || 600);
    const issuedAt = typeof claims.iat === 'number' ? claims.iat : undefined;
    if (typeof claims.exp !== 'number' && (issuedAt === undefined || Date.now() / 1000 - issuedAt > maxAge)) {
      throw new UnauthorizedException(rejected);
    }
    const claimName = process.env.SSO_EMAIL_CLAIM || 'username';
    const email = String(claims[claimName] ?? claims.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new UnauthorizedException(rejected);

    const accounts = await this.prisma.user.findMany({
      where: { application: 'FLEET', OR: [{ username: email }, { employeeRecord: { email } }] },
      take: 2,
      include: { permissionGroup: { select: { code: true, isActive: true } } },
    });
    if (accounts.length !== 1 || !accounts[0].isActive) {
      throw new UnauthorizedException(`Tài khoản ${email} chưa được cấp quyền trên phần mềm Quản lý Xe cơ giới. Hãy liên hệ Chuyên viên cơ giới hoặc CNTT.`);
    }
    return this.fleetSession(accounts[0]);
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
