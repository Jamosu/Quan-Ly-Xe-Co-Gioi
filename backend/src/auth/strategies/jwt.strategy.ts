import { assertEmployeeSoftwareAccess } from '../../common/utils/employee-software-role';
import { effectivePermissions } from '../../permissions/account-permissions';
import { isFleetAdmin } from '../../permissions/permission-catalog';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../prisma/prisma.service';
import { assertBackendApplication, backendApplication } from '../../common/utils/backend-application';
import { assertFleetDriverEmployee } from '../../common/utils/fleet-driver-access';

const jwtSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET is required in production.');
  }
  return 'THACO_AGRI_KOUN_MOM_DEV_ONLY_SECRET';
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        (request: any) => {
          return request?.cookies?.[backendApplication() === 'UNIT_DISPATCH' ? 'unit_dispatch_token' : 'access_token'];
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: jwtSecret(),
    });
  }

  async validate(payload: { sub: number; username: string; role: string; unit: string; application?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        code: true,
        username: true,
        fullName: true,
        phone: true,
        role: true,
        employeeRecordId: true,
        enterpriseId: true,
        employeeRecord: { select: { id: true, position: true, softwareRole: true, isFleetDriver: true, status: true } },
        application: true,
        unit: true,
        avatarUrl: true,
        isActive: true,
        permissionGroupId: true,
        permissionGroup: true,
        personalAccess: true,
      },
    });

    if (!user || !user.isActive || (user.application ?? 'FLEET') !== (payload.application ?? 'FLEET')) {
      throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.');
    }

    assertBackendApplication(user.application, user.role);
    assertEmployeeSoftwareAccess(user, user.employeeRecord);
    if (backendApplication() !== 'UNIT_DISPATCH' && user.application === 'FLEET' && user.role === 'DRIVER') assertFleetDriverEmployee(user.employeeRecordId, user.employeeRecord);
    const { personalAccess, ...actor } = user;
    if (isFleetAdmin(actor)) return { ...actor, permissionGroupId: null, permissionGroup: null };
    if (actor.application === 'FLEET' && actor.permissionGroup) {
      actor.permissionGroup.permissions = effectivePermissions(actor.permissionGroup, personalAccess);
    }
    return actor;
  }
}
