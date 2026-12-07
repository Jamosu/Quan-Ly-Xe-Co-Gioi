import { profileProductivity } from '../fleet-operations/extended-exceptions.rules';
import { Prisma } from '@prisma/client';
import { ADMIN_ALLOCATION_BASELINE } from '../common/utils/allocation-effective';
import { ReportValues } from './daily-report-values';

export async function workContextSnapshot(tx: Prisma.TransactionClient, asset: { vehicleTypeId?: number | null; productivity?: unknown; catalogAttributes?: unknown }, resource: { vehicleId: number | null; implementId: number | null }, unitId: number, date: Date): Promise<ReportValues> {
  const start = new Date(date.toISOString().slice(0, 10) + 'T00:00:00+07:00');
  const [type, effectiveTransfer] = await Promise.all([
    asset.vehicleTypeId ? tx.vehicleType.findUnique({ where: { id: asset.vehicleTypeId }, select: { allowedWorkItems: { select: { id: true } } } }) : null,
    tx.fleetTransfer.findFirst({ where: { ...resource, workflowVersion: 1, stage: 'COMPLETED', requestedDate: { lte: start }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(+start + 86400000) } }] }, orderBy: [{ requestedDate: 'desc' }, { id: 'desc' }] }),
  ]);
  const transfer = effectiveTransfer?.toUnitId === unitId && effectiveTransfer.kind !== ADMIN_ALLOCATION_BASELINE ? effectiveTransfer : null;
  const purposeIds = (transfer?.workflow as { purposeJobIds?: string[] } | null)?.purposeJobIds;
  const source = 'productivity' in asset ? asset.productivity : (asset.catalogAttributes as Record<string, unknown> | null)?.productivity;
  const productivity = profileProductivity(source);
  return { productivityNorm: productivity?.norm ?? null, productivityUnit: productivity?.unit ?? null, productivitySource: productivity ? String(source) : null, capabilityJobIds: type ? JSON.stringify(type.allowedWorkItems.map(job => job.id)) : null, purposeJobIds: Array.isArray(purposeIds) ? JSON.stringify(purposeIds) : null, allocationEvidenceId: transfer?.id ?? null };
}
