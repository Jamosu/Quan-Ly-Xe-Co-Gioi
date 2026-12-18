import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { Application, Role } from "@prisma/client";

export interface OperationalActor {
  id: number;
  fullName?: string;
  enterpriseId?: string | null;
  employeeRecordId?: number | null;
  application?: Application;
  role: Role;
  unit: string;
  permissionGroupId?: number | null;
  permissionGroup?: { code?: string; isActive: boolean; permissions: unknown } | null;
}

export const hasGlobalOperationalAccess = (actor?: OperationalActor | null) =>
  !!actor &&
  (actor.role === Role.SUPER_ADMIN ||
    (actor.role === Role.DISPATCHER &&
      actor.application !== Application.UNIT_DISPATCH));

export const scopedUnit = (
  actor?: OperationalActor | null,
  requested?: string,
): string | undefined => {
  if (!actor)
    throw new UnauthorizedException(
      "Yêu cầu đăng nhập để truy cập dữ liệu vận hành.",
    );
  if (hasGlobalOperationalAccess(actor)) return requested;
  if (actor.role === Role.DRIVER) return undefined;
  if (requested && requested !== actor.unit) {
    throw new ForbiddenException(
      "Không được truy cập dữ liệu ngoài đơn vị được phân quyền.",
    );
  }
  return actor.unit;
};

export const assertOperationalAccess = (
  actor?: OperationalActor | null,
  unit?: string,
  assignedDriverId?: number | null,
) => {
  if (!actor)
    throw new UnauthorizedException(
      "Yêu cầu đăng nhập để thao tác dữ liệu vận hành.",
    );
  if (hasGlobalOperationalAccess(actor)) return;
  if (actor.role === Role.DRIVER) {
    if (assignedDriverId === actor.id) return;
    throw new ForbiddenException(
      "Tài xế chỉ được thao tác lệnh được phân công cho mình.",
    );
  }
  if (unit && actor.unit !== unit) {
    throw new ForbiddenException(
      "Không được thao tác dữ liệu ngoài đơn vị được phân quyền.",
    );
  }
};
