import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, resourceManagementUnitIds } from '../common/utils/unit-operations-scope';
import { borrowingResourceScope } from '../common/utils/fleet-borrowing';
import { workDriverMatches } from '../fleet-work/fleet-work.service';
import { attachedWorkGroup, otherWorkGroups, primaryWorkGroups, workAssetGroup } from '../fleet-work/fleet-work-assets';
import { reportLeaderMatches } from '../daily-reports/report-leaders';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import type { AssignmentReferenceUnit } from '../common/utils/work-plan-excel-columns';

export async function assignmentReferenceUnits(db: Prisma.TransactionClient, actor: OperationalActor, ids: number[], options?: { skipInaccessible?: boolean; includeOtherAssets?: boolean }): Promise<AssignmentReferenceUnit[]> {
  const result: AssignmentReferenceUnit[] = [];
  const now = new Date(), end = new Date(+now + 1);
  const supplementalGroups = options?.includeOtherAssets ? otherWorkGroups : [attachedWorkGroup];
  for (const id of [...new Set(ids)]) {
    const unit = await assertManagementUnitAccess(db, actor, id).catch(error => {
      if (options?.skipInaccessible && (error instanceof ForbiddenException || error instanceof NotFoundException)) return null;
      throw error;
    });
    if (!unit) continue;
    const unitIds = await resourceManagementUnitIds(db, id);
    const choices = await db.driverManagementUnit.findMany({ where: { id: { in: unitIds } }, select: { code: true, name: true, complexCode: true } });
    const assetSelect = { code: true, name: true, status: true, assignedUnitCode: true, assetGroup: true, vehicleType: { select: { assetGroup: true } } } as const;
    const [vehicles, implementsForUnit, people] = await Promise.all([
      db.vehicle.findMany({ where: await borrowingResourceScope(db, 'VEHICLE', unitIds, now, end), select: assetSelect, orderBy: { code: 'asc' } }),
      db.agriculturalImplement.findMany({ where: { AND: [await borrowingResourceScope(db, 'IMPLEMENT', unitIds, now, end), { status: { in: ['CHO_PHAN_CONG', 'HOAT_DONG'] } }] }, select: assetSelect, orderBy: { code: 'asc' } }),
      db.employeeRecord.findMany({ where: { complex: { in: [...new Set(choices.map(row => row.complexCode))] }, status: { in: ['Hoạt động', 'Đang làm việc'] } }, select: { empCode: true, fullName: true, position: true, isFleetDriver: true, isTeamLeader: true, status: true, complex: true, enterprise: true, team: true, farm: true }, orderBy: [{ fullName: 'asc' }, { empCode: 'asc' }] }),
    ]);
    const allowed = <T extends { assignedUnitCode?: string | null }>(rows: T[]) => rows.filter(row => !isLiquidatedAssignedUnit(row.assignedUnitCode));
    const supplements: AssignmentReferenceUnit['supplements'] = [];
    for (const [kind, rows] of [['VEHICLE', allowed(vehicles)], ['IMPLEMENT', allowed(implementsForUnit)]] as const) {
      supplements.push(...rows.filter(row => supplementalGroups.includes(workAssetGroup(row))).map(row => ({ code: row.code, name: row.name, kind })));
    }
    result.push({ id: unit.id, name: unit.name,
      vehicles: allowed(vehicles).filter(row => primaryWorkGroups.includes(workAssetGroup(row))).map(row => ({ code: row.code, name: row.name })),
      drivers: people.filter(row => workDriverMatches(row, choices)).map(row => ({ code: row.empCode, name: row.fullName })),
      leaders: people.filter(row => reportLeaderMatches(row, unit)).map(row => ({ code: row.empCode, name: row.fullName })), supplements,
    });
  }
  return result;
}
