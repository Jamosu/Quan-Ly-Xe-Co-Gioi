import { AlertEvent, FleetExceptionExplanation, FleetFieldInspection, Prisma } from '@prisma/client';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { allocationPermission } from '../vehicles/allocation-access';

type Db = Prisma.TransactionClient;
export const explanationNoticeSource = 'FLEET_UC21_NOTICE';
export const lockExceptionSource = (db: Db, id: number) =>
  db.$queryRaw`SELECT id FROM alert_events WHERE id = ${id} FOR UPDATE`;

export function automaticExplanationsEnabled(now = new Date()) {
  const since = Date.parse(process.env.FLEET_UC21_AUTO_SINCE || '');
  return Number.isFinite(since) && now.getTime() >= since;
}

export function qualifiesForExplanation(kind: string, state: string, details: Record<string, unknown> = {}) {
  if (kind === 'MISSING') return state === 'VIOLATION' ||
    (details.scheduleGap as { active?: boolean; level?: string } | undefined)?.active === true &&
    (details.scheduleGap as { level?: string }).level === 'ALERT';
  return ['FUEL', 'PURPOSE'].includes(kind) && state === 'VIOLATION';
}

export async function explanationRecipient(db: Db, row: Pick<FleetExceptionExplanation, 'managementUnitId' | 'alertEventId' | 'inspectionId'>, hasLinkedInspections = false) {
  const units = await db.driverManagementUnit.findMany({
    where: { status: 'ACTIVE', complexCode: (await db.driverManagementUnit.findUnique({ where: { id: row.managementUnitId }, select: { complexCode: true } }))?.complexCode ?? '' },
    select: { id: true, parentId: true },
  });
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const roots: number[] = [];
  for (let id: number | null | undefined = row.managementUnitId; id && byId.has(id) && !roots.includes(id); id = byId.get(id)?.parentId) roots.push(id);
  if (!roots.length) return null;
  const now = new Date();
  const managers = await db.managementUnitManagerAssignment.findMany({
    where: {
      managementUnitId: { in: roots }, managerType: 'PRIMARY',
      effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      manager: { isActive: true, application: 'FLEET', role: 'FARM_MANAGER', permissionGroup: { code: 'A04', isActive: true } },
    },
    select: { managementUnitId: true, manager: { select: {
      id: true, role: true, unit: true, application: true, permissionGroupId: true,
      permissionGroup: { select: { code: true, isActive: true, permissions: true } },
    } } },
    orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
  });
  for (const { manager } of managers.sort((a, b) => roots.indexOf(a.managementUnitId) - roots.indexOf(b.managementUnitId))) {
    if (!allocationPermission(manager, 'exceptionExplanations', 'view') || !allocationPermission(manager, 'exceptionExplanations', 'edit')) continue;
    if (row.alertEventId && !allocationPermission(manager, 'workExceptions', 'view')) continue;
    if ((row.inspectionId || hasLinkedInspections) && !allocationPermission(manager, 'fieldInspections', 'view')) continue;
    if ((await scopedManagementUnitIds(db, manager))?.includes(row.managementUnitId)) return manager.id;
  }
  return null;
}

export function resolveExplanationNotices(db: Db, id: number) {
  return db.alertEvent.updateMany({
    where: { sourceType: explanationNoticeSource, sourceId: String(id), status: 'OPEN' },
    data: { status: 'RESOLVED', resolvedAt: new Date() },
  });
}

export async function assignExplanation(db: Db, id: number) {
  await db.$queryRaw`SELECT id FROM fleet_exception_explanations WHERE id = ${id} FOR UPDATE`;
  const row = await db.fleetExceptionExplanation.findUniqueOrThrow({
    where: { id }, include: { linkedInspections: { select: { id: true }, take: 1 } },
  });
  if (!['WAITING', 'SUPPLEMENT'].includes(row.status)) return row.recipientId;
  const recipientId = await explanationRecipient(db, row, !!row.linkedInspections.length);
  const now = new Date();
  await db.fleetExceptionExplanation.update({ where: { id }, data: { recipientId, assignmentCheckedAt: now, updatedAt: row.updatedAt } });
  if (recipientId === row.recipientId && row.assignmentCheckedAt) return recipientId;
  await resolveExplanationNotices(db, id);
  if (!recipientId) return null;
  await db.alertEvent.createMany({ skipDuplicates: true, data: [{
    dedupeKey: `UC21:${id}:${recipientId}:${row.version}:${now.getTime()}`,
    sourceType: explanationNoticeSource, sourceId: String(id), driverId: recipientId,
    category: 'SYSTEM', alertType: 'EXPLANATION_REQUEST', severity: 'INFO',
    title: row.status === 'SUPPLEMENT' ? `Cần bổ sung giải trình GT-${id}` : `Yêu cầu giải trình GT-${id}`,
    message: `${row.assetCode} · ${row.unitName} · ${row.title}`,
    managementUnitId: row.managementUnitId, complexCode: row.complexCode,
    targetUrl: `/giai-trinh-ngoai-le?id=${id}`,
  }] });
  return recipientId;
}

export async function createAutomaticExplanation(db: Db, source: AlertEvent | FleetFieldInspection) {
  const isAlert = 'alertType' in source;
  const key = isAlert ? { alertEventId: source.id } : { inspectionId: source.id };
  const existing = await db.fleetExceptionExplanation.findUnique({ where: key, select: { id: true } });
  if (existing || !source.managementUnitId || !source.vehicleId && !source.implementId) return existing;
  const unit = await db.driverManagementUnit.findUniqueOrThrow({ where: { id: source.managementUnitId }, select: { name: true, complexCode: true } });
  const asset = isAlert
    ? source.vehicleId ? await db.vehicle.findUniqueOrThrow({ where: { id: source.vehicleId }, select: { code: true, name: true } })
      : await db.agriculturalImplement.findUniqueOrThrow({ where: { id: source.implementId! }, select: { code: true, name: true } })
    : { code: source.assetCode, name: source.assetName };
  const title = isAlert ? source.title : String((source.detailsJson as Prisma.JsonObject).description || `Biên bản KT-${source.id}`);
  const row = await db.fleetExceptionExplanation.create({ select: { id: true }, data: {
    ...key, automatic: true, managementUnitId: source.managementUnitId, unitName: unit.name, complexCode: unit.complexCode,
    vehicleId: source.vehicleId, implementId: source.implementId, assetCode: asset.code, assetName: asset.name,
    title: title.slice(0, 500), dueAt: isAlert ? null : source.dueAt,
    requestText: `Giải trình nguyên nhân và kết quả khắc phục. ${isAlert ? source.message : title}`.slice(0, 4000),
    sourceSnapshot: JSON.parse(JSON.stringify(source)), submissions: [],
    events: [{ action: 'CREATE', actorName: 'Hệ thống', at: new Date().toISOString() }],
    createdByName: 'Hệ thống', updatedByName: 'Hệ thống',
  } });
  // Assignment is retried independently so missing permissions or a manager change cannot stall UC19.
  return row;
}
