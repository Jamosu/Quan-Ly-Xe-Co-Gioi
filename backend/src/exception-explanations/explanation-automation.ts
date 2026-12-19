import { exceptionStart } from '../fleet-operations/exception-start';
import { localToday } from '../fleet-operations/work-exceptions.rules';
import { ConflictException } from '@nestjs/common';
import { AlertEvent, FleetExceptionExplanation, FleetFieldInspection, Prisma } from '@prisma/client';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { allocationPermission } from '../vehicles/allocation-access';

type Db = Prisma.TransactionClient;
export const explanationNoticeSource = 'FLEET_UC21_NOTICE';
export const unitOverdueNoticeType = 'EXPLANATION_DIARY_OVERDUE';
export const lockExceptionSource = (db: Db, id: number) =>
  db.$queryRaw`SELECT id FROM alert_events WHERE id = ${id} FOR UPDATE`;
export const lockOverdueDiaryUnit = (db: Db, id: number) =>
  db.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${id} FOR UPDATE`;

export function isVehicleFollowUpViolation(source: { alertType: string; metadataJson?: unknown }) {
  const details = (source.metadataJson as { evidence?: { details?: { reportOverdue?: boolean } } } | null)?.evidence?.details;
  return source.alertType === 'MISSING' && details?.reportOverdue === true;
}

const awaitingOverdueGroup = {
  automatic: true, createdById: null, status: 'WAITING', draft: { equals: Prisma.DbNull }, linkedInspections: { none: {} },
} satisfies Prisma.FleetExceptionExplanationWhereInput;

export const activeVehicleViolations = {
  sourceType: 'FLEET_UC19', alertType: 'MISSING',
  status: { notIn: ['RESOLVED', 'DISMISSED'] }, explanationClosedAt: null,
  metadataJson: { path: '$.evidence.details.reportOverdue', equals: true },
  OR: [{ vehicleId: { not: null } }, { implementId: { not: null } }, { sourceId: { startsWith: 'DRIVER:' } }],
} satisfies Prisma.AlertEventWhereInput;
const groupAnchor = { id: true, alertEventId: true, version: true, events: true } as const;

export async function reconcileVehicleFollowUpExplanations(db: Db, unitId: number, createMissing: boolean) {
  await lockOverdueDiaryUnit(db, unitId);
  const sources = await db.alertEvent.findMany({
    where: {
      AND: [activeVehicleViolations], managementUnitId: unitId, sharedExplanationId: null,
      OR: [
        { explanation: { is: awaitingOverdueGroup } },
        ...(createMissing ? [{ explanation: { is: null } }] : []),
      ],
    },
    select: { id: true, explanation: { select: groupAnchor } },
    orderBy: { id: 'asc' },
  });
  if (!sources.length) return;
  const linkedGroups = await db.fleetExceptionExplanation.findMany({
    where: { ...awaitingOverdueGroup, managementUnitId: unitId, alertEvent: { is: { sharedExplanationId: null } },
      linkedAlerts: { some: activeVehicleViolations } },
    select: groupAnchor,
  });
  const existing = [...new Map([...sources.flatMap(source => source.explanation ? [source.explanation] : []), ...linkedGroups]
    .map(row => [row.id, row])).values()].sort((a, b) => a.id - b.id);
  const anchor = existing[0] ?? await createAutomaticExplanation(db, await db.alertEvent.findUniqueOrThrow({ where: { id: sources[0].id } }));
  if (!anchor) return;
  const attached = sources.filter(source => source.id !== anchor.alertEventId);
  const groupedAt = new Date().toISOString();
  const duplicates = existing.slice(1);
  if (!attached.length && !duplicates.length) return;
  const attachedIds = [...new Set([
    ...attached.map(source => source.id), ...duplicates.flatMap(row => row.alertEventId == null ? [] : [row.alertEventId]),
  ])];
  const changed = await db.fleetExceptionExplanation.updateMany({
    where: { id: anchor.id, version: anchor.version, ...awaitingOverdueGroup },
    data: {
      diaryDossier: true,
      title: 'Nhật ký quá hạn',
      requestText: 'Giải trình cho xe/MMTB và tài xế có nhật ký quá hạn trong phiếu.',
      assignmentCheckedAt: null,
      version: { increment: 1 },
      events: [
        ...anchor.events as Prisma.JsonArray,
        { action: 'GROUP', actorName: 'Hệ thống', at: groupedAt, alertIds: attachedIds,
          note: duplicates.length ? `Gộp các phiếu ${duplicates.map(row => `GT-${row.id}`).join(', ')}.` : 'Bổ sung vi phạm nhật ký vào phiếu.' },
      ],
    },
  });
  if (!changed.count) throw new ConflictException('Phiếu giải trình vừa thay đổi. Hệ thống sẽ đối chiếu lại.');
  const duplicateIds = duplicates.map(row => row.id);
  if (duplicates.length) {
    const claimed = await db.fleetExceptionExplanation.updateMany({
      where: { OR: duplicates.map(({ id, version }) => ({ id, version })), ...awaitingOverdueGroup },
      data: { version: { increment: 1 } },
    });
    if (claimed.count !== duplicates.length) throw new ConflictException('Phiếu giải trình vừa thay đổi. Hệ thống sẽ đối chiếu lại.');
    await db.alertEvent.updateMany({
      where: { sourceType: explanationNoticeSource, sourceId: { in: duplicateIds.map(String) }, status: 'OPEN' },
      data: { status: 'RESOLVED', resolvedAt: new Date(groupedAt) },
    });
  }
  await db.alertEvent.updateMany({
    where: { OR: [
      { id: { in: attachedIds } },
      { sharedExplanationId: { in: duplicateIds } },
    ] },
    data: { sharedExplanationId: anchor.id },
  });
}

export function automaticExplanationsEnabled(now = new Date()) {
  const since = Date.parse(process.env.FLEET_UC21_AUTO_SINCE || '');
  return Number.isFinite(since) && now.getTime() >= since;
}

export function qualifiesForExplanation(kind: string, state: string, details: Record<string, unknown> = {}) {
  if (kind === 'MISSING') return state === 'VIOLATION' && details.reportOverdue === true;
  return ['FUEL', 'PURPOSE'].includes(kind) && state === 'VIOLATION';
}

export async function explanationRecipient(db: Db, row: Pick<FleetExceptionExplanation, 'managementUnitId' | 'alertEventId' | 'inspectionId'>) {
  const units = await db.driverManagementUnit.findMany({
    where: { status: 'ACTIVE', complexCode: (await db.driverManagementUnit.findUnique({ where: { id: row.managementUnitId }, select: { complexCode: true } }))?.complexCode ?? '' },
    select: { id: true, parentId: true },
  });
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const roots: number[] = [];
  for (let id: number | null | undefined = row.managementUnitId; id && byId.has(id) && !roots.includes(id); id = byId.get(id)?.parentId) roots.push(id);
  if (!roots.length) return null;
  const now = new Date();
  const eligibleManager = { isActive: true, application: 'FLEET', role: 'FARM_MANAGER', permissionGroup: { code: 'A04', isActive: true } } as const;
  const managerFields = { id: true, role: true, unit: true, application: true, permissionGroupId: true,
    permissionGroup: { select: { code: true, isActive: true, permissions: true } },
  } as const;
  const canExplain = (manager: Prisma.UserGetPayload<{ select: typeof managerFields }>) =>
    allocationPermission(manager, 'exceptionExplanations', 'view') && allocationPermission(manager, 'exceptionExplanations', 'edit');
  const managers = await db.managementUnitManagerAssignment.findMany({
    where: {
      managementUnitId: { in: roots }, managerType: 'PRIMARY',
      effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      manager: eligibleManager,
    },
    select: { managementUnitId: true, manager: { select: managerFields } },
    orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
  });
  for (const { manager } of managers.sort((a, b) => roots.indexOf(a.managementUnitId) - roots.indexOf(b.managementUnitId))) {
    if (canExplain(manager) && (await scopedManagementUnitIds(db, manager))?.includes(row.managementUnitId)) return manager.id;
  }
  if (!row.alertEventId && !row.inspectionId) return null;
  const followUp = row.inspectionId || await db.fleetExceptionExplanation.findFirst({
    where: { alertEventId: row.alertEventId!,
      OR: [{ alertEvent: { is: activeVehicleViolations } }, { linkedAlerts: { some: activeVehicleViolations } }] },
    select: { id: true },
  });
  if (!followUp) return null;
  const scopes = await db.driverManagementAccessScope.findMany({
    where: { managementUnitId: { in: row.inspectionId ? [row.managementUnitId] : roots }, isManagerProjection: false, user: eligibleManager },
    select: { user: { select: managerFields } },
  });
  const candidates = new Map<number, (typeof scopes)[number]['user']>();
  for (const { user } of scopes) {
    if (canExplain(user) && (await scopedManagementUnitIds(db, user))?.includes(row.managementUnitId)) candidates.set(user.id, user);
    if (candidates.size > 1) return null;
  }
  return candidates.keys().next().value ?? null;
}

export function resolveExplanationNotices(db: Db, id: number) {
  return db.alertEvent.updateMany({
    where: { sourceType: explanationNoticeSource, sourceId: String(id), status: 'OPEN', alertType: 'EXPLANATION_REQUEST' },
    data: { status: 'RESOLVED', resolvedAt: new Date() },
  });
}

export async function assignExplanation(db: Db, id: number) {
  await db.$queryRaw`SELECT id FROM fleet_exception_explanations WHERE id = ${id} FOR UPDATE`;
  const row = await db.fleetExceptionExplanation.findUniqueOrThrow({
    where: { id }, include: {
      alertEvent: { select: { sharedExplanationId: true, alertType: true, metadataJson: true } },
      _count: { select: { linkedAlerts: true } },
    },
  });
  if (row.alertEvent?.sharedExplanationId) return null;
  if (!['WAITING', 'SUPPLEMENT'].includes(row.status)) return row.recipientId;
  const recipientId = await explanationRecipient(db, row);
  const now = new Date();
  await db.fleetExceptionExplanation.update({ where: { id }, data: { recipientId, assignmentCheckedAt: now, updatedAt: row.updatedAt } });
  const base = {
    sourceType: explanationNoticeSource, sourceId: String(id),
    category: 'SYSTEM', severity: 'INFO',
    title: row.status === 'SUPPLEMENT' ? `Cần bổ sung giải trình GT-${id}` : `Yêu cầu giải trình GT-${id}`,
    message: row.diaryDossier || row._count.linkedAlerts ? `${row.unitName} · ${row.title}` : `${row.assetCode} · ${row.unitName} · ${row.title}`,
    managementUnitId: row.managementUnitId, complexCode: row.complexCode,
    targetUrl: `/giai-trinh-ngoai-le?id=${id}`,
  } satisfies Omit<Prisma.AlertEventCreateManyInput, 'alertType'>;
  const openNotices = { sourceType: explanationNoticeSource, sourceId: String(id), status: 'OPEN' } as const;
  if (row._count.linkedAlerts || row.alertEvent && isVehicleFollowUpViolation(row.alertEvent)) {
    const unitNotice = { ...openNotices, alertType: unitOverdueNoticeType };
    if (row.status === 'WAITING' && !row.assignmentCheckedAt || !await db.alertEvent.findFirst({ where: unitNotice, select: { id: true } })) {
      await db.alertEvent.updateMany({ where: unitNotice, data: { status: 'RESOLVED', resolvedAt: now } });
      await db.alertEvent.createMany({ skipDuplicates: true, data: [{
        ...base, dedupeKey: `UC21:${id}:UNIT:${row.version}:${now.getTime()}`, alertType: unitOverdueNoticeType,
      }] });
    }
  }
  if (recipientId === row.recipientId && row.assignmentCheckedAt) return recipientId;
  await db.alertEvent.updateMany({ where: { ...openNotices, alertType: 'EXPLANATION_REQUEST' }, data: { status: 'RESOLVED', resolvedAt: now } });
  if (recipientId) await db.alertEvent.createMany({ skipDuplicates: true, data: [{
    ...base, dedupeKey: `UC21:${id}:${recipientId}:${row.version}:${now.getTime()}`,
    driverId: recipientId, alertType: 'EXPLANATION_REQUEST',
  }] });
  return recipientId;
}

export async function createAutomaticExplanation(db: Db, source: AlertEvent | FleetFieldInspection) {
  const isAlert = 'alertType' in source;
  if (process.env.FLEET_EXCEPTION_START_ON) {
    const day = localToday(isAlert ? source.occurredAt : source.inspectedAt);
    if (exceptionStart(day) > day || exceptionStart(localToday()) > localToday()) return null;
  }
  const diaryDossier = isAlert && isVehicleFollowUpViolation(source);
  const driverOnly = diaryDossier && source.sourceId?.startsWith('DRIVER:');
  const key = isAlert ? { alertEventId: source.id } : { inspectionId: source.id };
  const existing = await db.fleetExceptionExplanation.findUnique({ where: key, select: groupAnchor });
  if (existing || isAlert && source.sharedExplanationId || !source.managementUnitId || (!source.vehicleId && !source.implementId && !driverOnly)) return existing;
  const unit = await db.driverManagementUnit.findUniqueOrThrow({ where: { id: source.managementUnitId }, select: { name: true, complexCode: true } });
  const evidence = isAlert ? (source.metadataJson as { evidence?: { assetCode?: string; assetName?: string } } | null)?.evidence : undefined;
  const asset = isAlert
    ? source.vehicleId ? await db.vehicle.findUniqueOrThrow({ where: { id: source.vehicleId }, select: { code: true, name: true } })
      : source.implementId ? await db.agriculturalImplement.findUniqueOrThrow({ where: { id: source.implementId }, select: { code: true, name: true } })
        : { code: evidence?.assetCode || source.sourceId!, name: evidence?.assetName || unit.name }
    : { code: source.assetCode, name: source.assetName };
  const title = isAlert ? source.title : String((source.detailsJson as Prisma.JsonObject).description || `Biên bản KT-${source.id}`);
  const row = await db.fleetExceptionExplanation.create({ select: groupAnchor, data: {
    ...key, automatic: isAlert || automaticExplanationsEnabled(), diaryDossier, managementUnitId: source.managementUnitId, unitName: unit.name, complexCode: unit.complexCode,
    vehicleId: source.vehicleId, implementId: source.implementId, assetCode: asset.code, assetName: asset.name,
    title: diaryDossier ? 'Nhật ký quá hạn' : title.slice(0, 500), dueAt: isAlert ? null : source.dueAt,
    requestText: `Giải trình nguyên nhân và kết quả khắc phục. ${isAlert ? source.message : title}`.slice(0, 4000),
    sourceSnapshot: JSON.parse(JSON.stringify(source)), submissions: [],
    events: [{ action: 'CREATE', actorName: 'Hệ thống', at: new Date().toISOString() }],
    createdByName: 'Hệ thống', updatedByName: 'Hệ thống',
  } });
  // Assignment is retried independently so missing permissions or a manager change cannot stall UC19.
  return row;
}
