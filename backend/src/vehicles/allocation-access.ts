import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { OperationalActor } from '../common/utils/operational-access';
import { permits, PermissionAction } from '../permissions/permission-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

export function allocationPermission(actor: OperationalActor, screen: string, action: PermissionAction) {
  return actor.application !== 'UNIT_DISPATCH' && ((actor.role === Role.SUPER_ADMIN && !actor.permissionGroupId) ||
    !!actor.permissionGroup?.isActive && permits(actor.permissionGroup.permissions, screen, action));
}
export async function assertAllocationComplex(db: PrismaService | Prisma.TransactionClient, actor: OperationalActor, complexCode: string) {
  if (actor.role === Role.SUPER_ADMIN && !actor.permissionGroupId) return;
  if (!await db.driverManagementAccessScope.findFirst({ where: { userId: actor.id, complexCode, managementUnitId: null, isManagerProjection: false } }))
    throw new ForbiddenException('Thao tác Ban Cơ giới cần phạm vi toàn KLH được cấp.');
}
