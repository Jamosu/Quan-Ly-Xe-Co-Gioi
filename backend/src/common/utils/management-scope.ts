import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Application, DriverManagementUnitStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { OperationalActor } from './operational-access';
import { IT_GROUP, usesFixedUnitScope } from '../../permissions/permission-catalog';

type Db = PrismaService | Prisma.TransactionClient;

export function descendantManagementUnitIds<T extends { id: number; parentId?: number | null; complexCode: string }>(units: T[], roots: number[]): number[] {
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const children = new Map<number, T[]>();
  for (const unit of units) if (unit.parentId != null && byId.get(unit.parentId)?.complexCode === unit.complexCode) {
    children.set(unit.parentId, [...(children.get(unit.parentId) || []), unit]);
  }
  const found = new Set<number>(), queue = roots.filter(id => byId.has(id));
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    if (found.has(id)) continue;
    found.add(id); queue.push(...(children.get(id) || []).map(child => child.id));
  }
  return [...found];
}

export async function assertManagementUnitAccess(db: Db, actor: OperationalActor, managementUnitId: number) {
  const unit = await db.driverManagementUnit.findUnique({ where: { id: managementUnitId } });
  if (!unit || unit.status !== DriverManagementUnitStatus.ACTIVE) {
    throw new NotFoundException('Không tìm thấy khu vực quản lý đang hoạt động.');
  }
  if (actor.permissionGroup?.code === IT_GROUP) {
    if ((await scopedManagementUnitIds(db, actor))?.includes(managementUnitId)) return unit;
    throw new ForbiddenException('Đơn vị nằm ngoài các KLH được cấp cho CNTT.');
  }
  if ((actor.role === Role.SUPER_ADMIN || (actor.role === Role.DISPATCHER && actor.application !== Application.UNIT_DISPATCH))) return unit;
  if ((actor.role === Role.FARM_MANAGER || actor.application === Application.UNIT_DISPATCH || actor.role === Role.FUEL_STOREKEEPER && actor.permissionGroupId)) {
    const scopes = (await db.driverManagementAccessScope.findMany({
      where: { userId: actor.id, complexCode: unit.complexCode, OR: [{ managementUnitId }, ...(unit.parentId ? [{ managementUnitId: unit.parentId }] : []), { managementUnitId: null }] },
    })).filter(scope => scope.complexCode === unit.complexCode);
    if (scopes.some(scope => !scope.isManagerProjection && (scope.managementUnitId === managementUnitId ||
      (scope.managementUnitId != null ? scope.managementUnitId === unit.parentId : !usesFixedUnitScope(actor.permissionGroup?.code))))) return unit;
    const projected = scopes.flatMap(scope => scope.isManagerProjection && scope.managementUnitId != null &&
      (scope.managementUnitId === managementUnitId || scope.managementUnitId === unit.parentId) ? [scope.managementUnitId] : []);
    if (projected.length) {
      const now = new Date();
      const assignment = await db.managementUnitManagerAssignment.findFirst({ where: { managerUserId: actor.id, managementUnitId: { in: projected }, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] }, select: { id: true } });
      if (assignment) return unit;
    }
    const ids = await scopedManagementUnitIds(db, actor);
    if (ids?.includes(managementUnitId)) return unit;
  } else if (actor.unit === unit.complexCode) {
    return unit;
  }
  throw new ForbiddenException('Khu vực nằm ngoài phạm vi quản lý được cấp.');
}

export async function resourceManagementUnitIds(db: Db, managementUnitId: number): Promise<number[]> {
  const units = await db.driverManagementUnit.findMany({
    where: {
      status: DriverManagementUnitStatus.ACTIVE,
    },
    select: { id: true, parentId: true, complexCode: true },
  });
  return descendantManagementUnitIds(units, [managementUnitId]);
}

export async function scopedManagementUnitIds(db: Db, actor: OperationalActor): Promise<number[] | null> {
  if (actor.permissionGroup?.code === IT_GROUP) {
    if (actor.role !== Role.FARM_MANAGER) return [];
    const scopes = await db.driverManagementAccessScope.findMany({
      where: { userId: actor.id, managementUnitId: null, isManagerProjection: false },
      select: { complexCode: true },
    });
    const units = await db.driverManagementUnit.findMany({
      where: { complexCode: { in: scopes.map(scope => scope.complexCode) }, status: DriverManagementUnitStatus.ACTIVE },
      select: { id: true },
    });
    return units.map(unit => unit.id);
  }
  if ((actor.role === Role.SUPER_ADMIN || (actor.role === Role.DISPATCHER && actor.application !== Application.UNIT_DISPATCH))) return null;
  if ((actor.role === Role.FARM_MANAGER || actor.application === Application.UNIT_DISPATCH || actor.role === Role.FUEL_STOREKEEPER && actor.permissionGroupId)) {
    const scopes = await db.driverManagementAccessScope.findMany({ where: { userId: actor.id }, select: { managementUnitId: true, complexCode: true, isManagerProjection: true } });
    const projectedIds = scopes.filter((scope) => scope.isManagerProjection && scope.managementUnitId).map((scope) => scope.managementUnitId!);
    const now = new Date();
    const activeProjected = projectedIds.length ? await db.managementUnitManagerAssignment.findMany({
      where: { managerUserId: actor.id, managementUnitId: { in: projectedIds }, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
      select: { managementUnitId: true },
    }) : [];
    const activeProjectedIds = new Set(activeProjected.map((item) => item.managementUnitId));
    const effectiveScopes = scopes.filter((scope) => !scope.isManagerProjection || (scope.managementUnitId && activeProjectedIds.has(scope.managementUnitId)));
    const explicit = effectiveScopes.flatMap((scope) => scope.managementUnitId ? [scope.managementUnitId] : []);
    const broadComplexes = usesFixedUnitScope(actor.permissionGroup?.code)
      ? []
      : effectiveScopes.filter((scope) => !scope.managementUnitId).map((scope) => scope.complexCode);
    if (!explicit.length && !broadComplexes.length) return [];
    const units = await db.driverManagementUnit.findMany({
      where: { status: DriverManagementUnitStatus.ACTIVE, complexCode: { in: [...new Set(effectiveScopes.map(scope => scope.complexCode))] } },
      select: { id: true, parentId: true, complexCode: true },
    });
    const roots = explicit.filter(id => effectiveScopes.some(scope => scope.managementUnitId === id && units.some(unit => unit.id === id && unit.complexCode === scope.complexCode)));
    return [...new Set([...descendantManagementUnitIds(units, roots), ...units.filter(unit => broadComplexes.includes(unit.complexCode)).map(unit => unit.id)])];
  }
  const units = await db.driverManagementUnit.findMany({
    where: { complexCode: actor.unit, status: DriverManagementUnitStatus.ACTIVE },
    select: { id: true },
  });
  return units.map((unit) => unit.id);
}
