import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { usesFixedUnitScope } from '../../permissions/permission-catalog';
import { OperationalActor } from './operational-access';
import { employed } from './unit-personnel';
import * as management from './management-scope';

export { resourceManagementUnitIds } from './management-scope';

// Operational screens follow the current personnel assignment. Never union it
// with old account grants or change the scope of unrelated administration APIs.
export function usesUnitPersonnel(actor: OperationalActor) {
  return actor.application !== 'UNIT_DISPATCH' && usesFixedUnitScope(actor.permissionGroup?.code);
}

export async function personnelUnits(db: Prisma.TransactionClient, actor: OperationalActor) {
  if (!usesUnitPersonnel(actor) || actor.role !== 'FARM_MANAGER' || !actor.permissionGroup?.isActive || !actor.employeeRecordId) return [];
  const active = { status: 'ACTIVE', level: 'TEAM' } as const;
  const select = { id: true, complexCode: true } as const;
  const planner = actor.permissionGroup.code === 'A05';
  const employee = await db.employeeRecord.findUnique({
    where: { id: actor.employeeRecordId },
    select: {
      complex: true, status: true, softwareRole: true,
      responsibleUnits: !planner && { where: active, select },
      responsibilityHistory: planner && {
        where: { kind: 'PLANNER', endedAt: null, startedAt: { lte: new Date() }, managementUnit: active },
        select: { managementUnit: { select } },
      },
    },
  });
  if (!employee || !employed(employee.status) || employee.softwareRole !== actor.permissionGroup.code) return [];
  const units = planner ? employee.responsibilityHistory.map(row => row.managementUnit) : employee.responsibleUnits;
  return units.filter(unit => unit.complexCode === employee.complex);
}

export async function scopedManagementUnitIds(db: Prisma.TransactionClient, actor: OperationalActor) {
  if (!usesUnitPersonnel(actor)) return management.scopedManagementUnitIds(db, actor);
  return [...new Set((await personnelUnits(db, actor)).map(unit => unit.id))];
}

export async function assertManagementUnitAccess(db: Prisma.TransactionClient, actor: OperationalActor, id: number) {
  if (!usesUnitPersonnel(actor)) return management.assertManagementUnitAccess(db, actor, id);
  if (!(await personnelUnits(db, actor)).some(unit => unit.id === id)) {
    throw new ForbiddenException('Đơn vị nằm ngoài phạm vi phân công trong Cơ cấu đơn vị.');
  }
  const unit = await db.driverManagementUnit.findUnique({ where: { id } });
  if (!unit || unit.status !== 'ACTIVE') throw new NotFoundException('Không tìm thấy đơn vị đang hoạt động.');
  return unit;
}
