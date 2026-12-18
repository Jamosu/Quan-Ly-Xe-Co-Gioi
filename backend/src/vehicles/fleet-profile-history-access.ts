import { Prisma, Unit } from '@prisma/client';
import { rentalOwnership } from '../common/utils/rental';
import { OperationalActor } from '../common/utils/operational-access';
import { entryComplexes, entryPermission } from '../permissions/entry-scope';
import { PrismaService } from '../prisma/prisma.service';
import { TCG_UNIT_GROUP } from '../permissions/permission-catalog';

// BR16 grants the receiving XN profile access after receipt, until the asset is returned.
export function receivedLoanProfileScope(actor: OperationalActor, unitIds: number[]): { borrowings: { some: Prisma.FleetBorrowingWhereInput } }[] {
  if (![TCG_UNIT_GROUP, 'A05'].includes(actor.permissionGroup?.code || '') ||
      (!entryPermission(actor, 'fleet', 'view') && !entryPermission(actor, 'rental', 'view')) || !unitIds.length) return [];
  const now = new Date();
  return [{ borrowings: { some: {
    toUnitId: { in: unitIds }, stage: { in: ['BORROWED', 'RETURN_REQUESTED'] },
    startAt: { lte: now }, receivedAt: { lte: now }, returnedAt: null,
  } } }];
}

export async function canReadLinkedFleetProfile(
  db: PrismaService,
  actor: OperationalActor,
  asset: { vehicleId?: number | null; implementId?: number | null },
  unitIds: number[],
) {
  if ((!asset.vehicleId && !asset.implementId) ||
      (!entryPermission(actor, 'fleet', 'view') && !entryPermission(actor, 'rental', 'view'))) return false;

  const complexes = await entryComplexes(db, actor);
  const assigned = { managementUnitId: { in: unitIds } };
  const received = receivedLoanProfileScope(actor, unitIds);
  const record = asset.vehicleId
    ? await db.vehicle.findFirst({
        where: { id: asset.vehicleId, OR: [assigned, { managementUnitId: null, complexCode: { in: complexes } }, ...received] },
        select: { catalogAttributes: true },
      })
    : await db.agriculturalImplement.findFirst({
        where: { id: asset.implementId!, OR: [assigned, { managementUnitId: null, unit: { in: complexes as Unit[] } }, ...received] },
        select: { catalogAttributes: true },
      });
  return !!record && entryPermission(actor, rentalOwnership(record.catalogAttributes) === 'THUÊ' ? 'rental' : 'fleet', 'view');
}
