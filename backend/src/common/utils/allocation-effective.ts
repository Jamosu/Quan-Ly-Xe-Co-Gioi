import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

type Db = PrismaService | Prisma.TransactionClient;
type Allocation = Pick<Prisma.FleetTransferGetPayload<{}>, 'id' | 'requestedDate' | 'effectiveTo' | 'toUnitId' | 'sourceSnapshot' | 'kind'>;
type AssetBasis = { managementUnitId: number | null; createdAt?: Date; allocationDate?: Date | null };

export const ADMIN_ALLOCATION_BASELINE = 'ADMIN_BASELINE';

export function requiresDiaryAllocation(complexCode: string) {
  return process.env.FLEET_DIARY_REQUIRE_BASIS_COMPLEXES?.split(',').some(code => code.trim().toUpperCase() === complexCode) ?? false;
}

export function coversAllocation(row: Allocation, start: Date, end: Date) {
  return row.requestedDate <= start && (!row.effectiveTo || row.effectiveTo > start && row.effectiveTo >= end);
}

export function allocationBasisDuring(rows: Allocation[], asset: AssetBasis, start: Date, end: Date, requireRecord = false) {
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    if (coversAllocation(row, start, end)) return { unitId: row.toUnitId, kind: row.kind, recordId: row.id };
  }
  if (requireRecord || asset.createdAt && asset.createdAt >= end) return null;
  if (!rows.length) {
    if (asset.allocationDate && asset.allocationDate > start) return null;
    return { unitId: asset.managementUnitId, kind: 'CURRENT_UNIT' };
  }
  const first = rows[0];
  const source = first.sourceSnapshot as { managementUnitId?: number | null; allocationDate?: string | null } | null;
  if (first.requestedDate >= end && (!source?.allocationDate || new Date(source.allocationDate) <= start)) {
    return { unitId: source?.managementUnitId ?? null, kind: 'CURRENT_UNIT' };
  }
  return null;
}

export function effectiveAllocation(db: Db, type: 'VEHICLE' | 'IMPLEMENT', assetId: number, at: Date) {
  return db.fleetTransfer.findFirst({
    where: {
      ...(type === 'VEHICLE' ? { vehicleId: assetId } : { implementId: assetId }),
      workflowVersion: 1, stage: 'COMPLETED', requestedDate: { lte: at },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
    },
    orderBy: [{ requestedDate: 'desc' }, { id: 'desc' }],
  });
}

export type AllocationScope = {
  id?: { in?: number[]; notIn?: number[] };
  managementUnitId?: { in: number[] };
  createdAt?: { lt: Date };
  allocationDate?: { lte: Date } | null;
  OR?: AllocationScope[];
};

export async function allocationResourceScope(db: Db, type: 'VEHICLE' | 'IMPLEMENT', unitIds: number[], startAt: Date, endAt: Date, requireRecord = false, diary = false): Promise<AllocationScope> {
  const field = type === 'VEHICLE' ? 'vehicleId' : 'implementId';
  const rows = await db.fleetTransfer.findMany({
    where: { workflowVersion: 1, stage: 'COMPLETED', [field]: { not: null } },
    orderBy: [{ requestedDate: 'asc' }, { id: 'asc' }],
  });
  const history = new Map<number, typeof rows>();
  for (const row of rows) {
    const id = row[field]!;
    const entries = history.get(id) ?? [];
    entries.push(row);
    history.set(id, entries);
  }
  const allowed: number[] = [], inferred: number[] = [];
  for (const [id, entries] of history) {
    const basis = allocationBasisDuring(entries, { managementUnitId: null }, startAt, endAt, requireRecord);
    if (basis?.unitId == null || !unitIds.includes(basis.unitId)) continue;
    (basis.kind === 'CURRENT_UNIT' ? inferred : allowed).push(id);
  }
  if (requireRecord) return { id: { in: allowed } };
  const createdBeforeDayEnd = diary ? { createdAt: { lt: endAt } } : {};
  const importedDate = diary && type === 'VEHICLE' ? { OR: [{ allocationDate: null }, { allocationDate: { lte: startAt } }] } : {};
  return { OR: [
    { id: { in: allowed } },
    { id: { in: inferred }, ...createdBeforeDayEnd },
    { managementUnitId: { in: unitIds }, id: { notIn: [...history.keys()] }, ...createdBeforeDayEnd, ...importedDate },
  ] };
}

export async function allocationOwnerDuring(db: Db, type: 'VEHICLE' | 'IMPLEMENT', asset: AssetBasis & { id: number }, startAt: Date, endAt: Date, requireRecord = false) {
  const rows = await db.fleetTransfer.findMany({
    where: { ...(type === 'VEHICLE' ? { vehicleId: asset.id } : { implementId: asset.id }), workflowVersion: 1, stage: 'COMPLETED' },
    orderBy: [{ requestedDate: 'asc' }, { id: 'asc' }],
  });
  return allocationBasisDuring(rows, asset, startAt, endAt, requireRecord)?.unitId ?? null;
}

