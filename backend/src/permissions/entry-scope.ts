import { ForbiddenException } from "@nestjs/common";
import { Prisma, Role } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { OperationalActor } from "../common/utils/operational-access";
import { permits, usesFixedUnitScope } from "./permission-catalog";
export function entryPermission(
  actor: OperationalActor,
  screen: string,
  action: "create" | "view" = "create",
) {
  return (
    actor.role === Role.FARM_MANAGER &&
    !!actor.permissionGroupId &&
    actor.permissionGroup?.isActive &&
    permits(actor.permissionGroup.permissions, screen, action)
  );
}
export async function entryComplexes(
  db: PrismaService | Prisma.TransactionClient,
  actor: Pick<OperationalActor, 'id' | 'permissionGroup'>,
) {
  if (usesFixedUnitScope(actor.permissionGroup?.code)) return [];
  const scopes = await db.driverManagementAccessScope.findMany({
    where: {
      userId: actor.id,
      managementUnitId: null,
      isManagerProjection: false,
    },
    select: { complexCode: true },
  });
  return scopes.map((s) => s.complexCode);
}
export async function assertEntryCreate(
  db: PrismaService,
  actor: OperationalActor,
  complex: string,
  ownership: string,
) {
  if (
    !entryPermission(actor, ownership === "THUÊ" ? "rental" : "fleet") ||
    !(await entryComplexes(db, actor)).includes(complex)
  )
    throw new ForbiddenException(
      "Nhập hồ sơ chưa phân bổ cần quyền Tạo mới và phạm vi toàn KLH tương ứng.",
    );
}
