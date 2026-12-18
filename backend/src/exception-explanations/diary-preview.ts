import { Prisma } from '@prisma/client';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { diaryOwner } from '../fleet-operations/diary-owner';
import { localToday } from '../fleet-operations/work-exceptions.rules';
import { activeVehicleViolations } from './explanation-automation';

type Db = Prisma.TransactionClient;
export const diaryFilter = (managementUnitId: number) => ({
  ...activeVehicleViolations, managementUnitId, OR: [{ vehicleId: { not: null } }, { implementId: { not: null } }],
}) satisfies Prisma.AlertEventWhereInput;

export const pendingDiaryFilter = (id: number) => ({
  ...diaryFilter(id), explanation: null, sharedExplanationId: null,
}) satisfies Prisma.AlertEventWhereInput;

export async function diaryPreview(db: Db, unit: { id: number; complexCode: string }) {
  const today = localToday();
  const scope = [{ fromUnitId: unit.id }, { toUnitId: unit.id }];
  const [transfers, loans, alerts] = await Promise.all([
    db.fleetTransfer.findMany({ where: { workflowVersion: 1, stage: 'COMPLETED', OR: [{ complexCode: unit.complexCode }, ...scope] },
      orderBy: [{ requestedDate: 'asc' }, { id: 'asc' }] }),
    db.fleetBorrowing.findMany({ where: { OR: scope, stage: { in: ['HANDED_OVER', 'BORROWED', 'RETURN_REQUESTED', 'COMPLETED'] } } }),
    db.alertEvent.findMany({ where: diaryFilter(unit.id), orderBy: { id: 'asc' }, select: {
      id: true, vehicleId: true, implementId: true, sharedExplanationId: true, explanation: { select: { id: true } }, metadataJson: true,
    } }),
  ]);
  const records = [...transfers, ...loans];
  const select = { id: true, code: true, name: true, managementUnitId: true, assignedUnitCode: true, createdAt: true } as const;
  const [vehicles, implementsList] = await Promise.all([
    db.vehicle.findMany({ where: { OR: [{ managementUnitId: unit.id }, { id: { in: records.flatMap(r => r.vehicleId ? [r.vehicleId] : []) } }] },
      select: { ...select, allocationDate: true, complexCode: true } }),
    db.agriculturalImplement.findMany({ where: { OR: [{ managementUnitId: unit.id }, { id: { in: records.flatMap(r => r.implementId ? [r.implementId] : []) } }] },
      select: { ...select, unit: true } }),
  ]);
  const assets = [...vehicles.map(v => ({ ...v, key: 'VEHICLE:' + v.id })),
    ...implementsList.map(v => ({ ...v, key: 'IMPLEMENT:' + v.id, complexCode: v.unit, allocationDate: null }))];
  const keyOf = (v: { vehicleId: number | null; implementId: number | null }) => v.vehicleId ? 'VEHICLE:' + v.vehicleId : 'IMPLEMENT:' + v.implementId;
  type Item = { key: string; code: string; name: string; current: boolean; alerts: { id: number; date: string; explanationId?: number }[] };
  const items = new Map<string, Item>();
  for (const asset of assets) {
    if (isLiquidatedAssignedUnit(asset.assignedUnitCode)) continue;
    const owner = diaryOwner(asset, today, transfers.filter(t => keyOf(t) === asset.key), loans.filter(t => keyOf(t) === asset.key));
    if (owner?.unitId === unit.id) items.set(asset.key, { key: asset.key, code: asset.code, name: asset.name, current: true, alerts: [] });
  }
  for (const alert of alerts) {
    const key = keyOf(alert);
    const evidence = (alert.metadataJson as { evidence?: { assetCode?: string; assetName?: string; from?: string } })?.evidence;
    const item: Item = items.get(key) || { key, code: evidence?.assetCode || key, name: evidence?.assetName || '', current: false, alerts: [] };
    item.alerts.push({ id: alert.id, date: evidence?.from || '', explanationId: alert.sharedExplanationId ?? alert.explanation?.id });
    items.set(key, item);
  }
  return [...items.values()].sort((a, b) => b.alerts.length - a.alerts.length || a.code.localeCompare(b.code));
}
