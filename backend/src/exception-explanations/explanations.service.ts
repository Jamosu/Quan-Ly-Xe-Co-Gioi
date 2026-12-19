import { checkExceptionDate } from '../fleet-operations/exception-start';
import { workflowNotices } from '../common/utils/workflow-notices';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { FleetExceptionExplanation, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { entryComplexes } from '../permissions/entry-scope';
import { allocationPermission, assertAllocationComplex } from '../vehicles/allocation-access';
import { PermissionAction } from '../permissions/permission-catalog';
import { assembleFleetDocument, fleetDocumentContent, fleetDocumentMetadata, requireFleetFiles, saveFleetDocuments } from '../vehicles/fleet-documents';
import { CreateExplanationDto, ExplanationFilterDto, ReviewExplanationDto, SaveExplanationDto, StartExplanationRecallDto } from './explanation.dto';
import { diaryPreview, pendingDiaryFilter } from './diary-preview';
import { assignExplanation, automaticExplanationsEnabled, explanationNoticeSource, explanationRecipient, isVehicleFollowUpViolation, lockExceptionSource, lockOverdueDiaryUnit, resolveExplanationNotices, unitOverdueNoticeType } from './explanation-automation';
import { ExceptionEvidence, localToday, ScheduleGap } from '../fleet-operations/work-exceptions.rules';
import { httpsDocumentUrl } from '../common/utils/document-url';
import { headerViewScope } from '../common/utils/header-view-scope';
import { AllocationWorkflowService } from '../vehicles/allocation-workflow.service';

type Db = Prisma.TransactionClient;
const linkedInspections = { select: { id: true, status: true }, orderBy: { id: 'asc' as const } };
// Only the dossier's own sources are readable through this grant. Standalone menus keep their guards.
function unitSourceAccess(actor: OperationalActor) {
  return actor.permissionGroup?.code === 'A04' && actor.role === Role.FARM_MANAGER &&
    allocationPermission(actor, 'exceptionExplanations', 'view');
}
const dossierInspectionIds = (row: { inspectionId: number | null; linkedInspections: { id: number }[] }) =>
  [...(row.inspectionId ? [row.inspectionId] : []), ...row.linkedInspections.map(item => item.id)];

const activeDossier: Prisma.FleetExceptionExplanationWhereInput = {
  OR: [{ alertEventId: null }, { alertEvent: { is: { sharedExplanationId: null } } }],
};
const alertReference = { select: { sharedExplanationId: true } };
const visibleRecall = { id: true, vehicleId: true, implementId: true, assetCode: true, stage: true, destination: true } as const;
const include = { recalls: { select: visibleRecall, orderBy: { id: 'asc' as const } }, documents: fleetDocumentMetadata, linkedInspections, alertEvent: alertReference,
  _count: { select: { linkedAlerts: true } },
};
const sourceAlert = { id: true, status: true, occurredAt: true, resolvedAt: true, metadataJson: true } satisfies Prisma.AlertEventSelect;

const hasFollowUpViolations = (source: {
  _count: { linkedAlerts: number }; alertEvent: { alertType: string; metadataJson: unknown } | null; sourceSnapshot: Prisma.JsonValue;
}) => {
  const original = source.sourceSnapshot as Parameters<typeof isVehicleFollowUpViolation>[0] | null;
  return source._count.linkedAlerts > 0 || !!source.alertEvent && isVehicleFollowUpViolation(source.alertEvent) ||
    !!original && isVehicleFollowUpViolation(original);
};
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
export interface ExplanationSubmission {
  number: number; cause: string; result: string; documentIds: number[];
  actorId: number; actorName: string; at: string; proxy?: ProxyEntry;
  review?: { decision: string; note: string; actorId: number; actorName: string; at: string };
}
type ProxyEntry = { providedBy: string; reason: string };
type ViolationItem = { id: number; assetKey: string; assetCode: string; assetName: string; reportDate: string; reportedLate: boolean; status: string };
interface DiaryResolution {
  decision: 'CONTINUE' | 'RECALL' | 'PERSONNEL';
  documentRef: string; documentId: number; documentUrl: string; note: string; at: string;
  actorId: number; actorName: string; items: ViolationItem[];
}
const adminProxy = (actor: OperationalActor) => actor.role === Role.SUPER_ADMIN && !actor.permissionGroupId && actor.application !== 'UNIT_DISPATCH';
const vehicleKey = (row: { vehicleId?: number | null; implementId?: number | null }) =>
  row.vehicleId ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`;
const recallAssets = (decision: DiaryResolution) => [...new Set(decision.items.map(item => item.assetKey))]
  .filter(key => /^(VEHICLE|IMPLEMENT):[1-9]\d*$/.test(key));
export interface ExplanationDraft { cause: string; result: string; documentIds: number[]; actorId: number; actorName: string; at: string }
type Row = Prisma.FleetExceptionExplanationGetPayload<{ include: typeof include }>;

@Injectable()
export class ExplanationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExplanationsService.name);
  private assignmentTimer?: ReturnType<typeof setInterval>;
  private assigning = false;
  constructor(private readonly db: PrismaService, private readonly allocation: AllocationWorkflowService) {}
  onModuleInit() {
    this.assignmentTimer = setInterval(() => {
      void this.maintainDossiers().catch(() => this.logger.warn('Chưa hoàn tất cập nhật phiếu UC21. Sẽ thử lại.'));
    }, 15000);
    this.assignmentTimer.unref();
  }
  onModuleDestroy() { if (this.assignmentTimer) clearInterval(this.assignmentTimer); }
  async assignPending() {
    if (this.assigning) return;
    this.assigning = true;
    try {
      const pending = await this.db.fleetExceptionExplanation.findMany({
        where: { automatic: true, status: { in: ['WAITING', 'SUPPLEMENT'] }, AND: [activeDossier],
          OR: [{ assignmentCheckedAt: null }, { assignmentCheckedAt: { lt: new Date(Date.now() - 60000) } }] },
        select: { id: true }, orderBy: [{ assignmentCheckedAt: 'asc' }, { id: 'asc' }], take: 50,
      });
      for (const row of pending) await this.db.$transaction(tx => assignExplanation(tx, row.id), {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      });
    } finally { this.assigning = false; }
  }
  private recallCursor = 0;
  private async maintainDossiers() {
    await this.assignPending();
    const candidates = await this.db.fleetExceptionExplanation.findMany({
      where: { id: { gt: this.recallCursor }, status: 'WAITING_RECALL',
        recalls: { some: { stage: 'COMPLETED' }, every: { stage: { in: ['COMPLETED', 'RETURNED'] } } } },
      select: { id: true }, take: 100, orderBy: { id: 'asc' },
    });
    for (const { id } of candidates) await this.finishRecall(id);
    this.recallCursor = candidates.length === 100 ? candidates[candidates.length - 1].id : 0;
  }

  private permit(actor: OperationalActor, action: PermissionAction) {
    if (!allocationPermission(actor, 'exceptionExplanations', 'view') || !allocationPermission(actor, 'exceptionExplanations', action))
      throw new ForbiddenException('Chưa được cấp quyền giải trình ngoại lệ.');
  }
  private sourcePermission(row: Pick<FleetExceptionExplanation, 'inspectionId'> & { linkedInspections?: { id: number }[] }, actor: OperationalActor) {
    if ((!row.inspectionId && !allocationPermission(actor, 'workExceptions', 'view')) ||
      ((row.inspectionId || row.linkedInspections?.length) && !allocationPermission(actor, 'fieldInspections', 'view')))
      throw new ForbiddenException('Chưa được cấp quyền xem nguồn của hồ sơ giải trình.');
  }
  private async scope(db: Db, actor: OperationalActor): Promise<Prisma.FleetExceptionExplanationWhereInput> {
    const ids = await scopedManagementUnitIds(db, actor), complexes = await entryComplexes(db, actor);
    return ids === null ? {} : { OR: [{ managementUnitId: { in: ids } }, { complexCode: { in: complexes } }] };
  }
  private async row(db: Db, id: number, actor: OperationalActor, followGroup = false): Promise<Row> {
    this.permit(actor, 'view');
    const row = await db.fleetExceptionExplanation.findFirst({ where: { id, ...await this.scope(db, actor) }, include });
    if (!row) throw new NotFoundException('Không có hồ sơ giải trình trong phạm vi được cấp.');
    if (!unitSourceAccess(actor)) this.sourcePermission(row, actor);
    const groupedId = row.alertEvent?.sharedExplanationId;
    if (groupedId) {
      if (followGroup) return this.row(db, groupedId, actor);
      throw new ConflictException(`Phiếu này đã được gộp vào GT-${groupedId}. Hãy tải lại.`);
    }
    return row;
  }
  async reminders(actor: OperationalActor) {
    const noticeScope = await this.noticeScope(actor);
    const notices = await workflowNotices(this.db, actor.id, noticeScope);
    const items = await Promise.all(notices.map(async notice => {
      const readOnly = notice.alertType === unitOverdueNoticeType;
      const source = await this.readableReminderSource(actor, notice.sourceId, readOnly);
      if (!source) return null;
      if (!hasFollowUpViolations(source)) return notice;
      return {
        ...notice,
        targetUrl: readOnly ? undefined : `/giai-trinh-ngoai-le?id=${source.id}&mode=explain`,
        overdueDiary: { unitName: source.unitName, count: source.currentOverdueCount, canExplain: !readOnly },
      };
    }));
    return { items: items.filter(item => item !== null) };
  }
  private async noticeScope(actor: OperationalActor): Promise<Prisma.AlertEventWhereInput> {
    const base = { sourceType: explanationNoticeSource, status: 'OPEN' } as const;
    const unitNotice = async () => ({ alertType: unitOverdueNoticeType, managementUnitId: { in: await scopedManagementUnitIds(this.db, actor) ?? [] } });
    if (actor.permissionGroup?.code === 'A05') {
      if (!allocationPermission(actor, 'dailyReports', 'view')) throw new ForbiddenException('Chưa được cấp quyền xem nhật ký.');
      return { ...base, ...await unitNotice() };
    }
    this.permit(actor, 'view');
    return actor.permissionGroup?.code === 'A04'
      ? { ...base, OR: [{ driverId: actor.id }, await unitNotice()] }
      : { ...base, driverId: actor.id };
  }
  private async readableReminderSource(actor: OperationalActor, sourceId: string | null, readOnly: boolean) {
    const scope = readOnly ? { managementUnitId: { in: await scopedManagementUnitIds(this.db, actor) ?? [] } } : await this.scope(this.db, actor);
    const source = await this.db.fleetExceptionExplanation.findFirst({
      where: { id: Number(sourceId), ...(readOnly ? {} : { recipientId: actor.id, status: { in: ['WAITING', 'SUPPLEMENT'] } }), AND: [activeDossier, scope] },
      select: {
        id: true, recipientId: true, unitName: true, assetCode: true, assetName: true, managementUnitId: true, alertEventId: true, inspectionId: true, linkedInspections,
        submissions: true, sourceSnapshot: true,
        alertEvent: { select: { alertType: true, metadataJson: true } }, _count: { select: { linkedAlerts: true } },
      },
    });
    if (!source) return null;
    let currentOverdueCount = 0;
    if (readOnly || source.alertEvent?.alertType === 'MISSING') {
      currentOverdueCount = await this.db.alertEvent.count({
        where: { OR: [{ id: source.alertEventId ?? 0 }, { sharedExplanationId: source.id }],
          alertType: 'MISSING', status: { notIn: ['RESOLVED', 'DISMISSED'] },
          metadataJson: { path: '$.evidence.details.reportOverdue', equals: true } },
      });
      if (!currentOverdueCount) return null;
    }
    if (readOnly) return source.recipientId !== actor.id && hasFollowUpViolations(source) ? { ...source, currentOverdueCount } : null;
    return await explanationRecipient(this.db, source) === actor.id ? { ...source, currentOverdueCount } : null;
  }
  private async reminderSource(id: number, actor: OperationalActor) {
    const notice = await this.db.alertEvent.findFirst({
      where: { id, ...await this.noticeScope(actor) }, select: { sourceId: true, alertType: true },
    });
    const source = notice && await this.readableReminderSource(actor, notice.sourceId, notice.alertType === unitOverdueNoticeType);
    if (!source) throw new NotFoundException('Không tìm thấy thông báo giải trình.');
    return source;
  }
  async reminderDetails(id: number, actor: OperationalActor) {
    const source = await this.reminderSource(id, actor);
    if (!source.alertEventId || !hasFollowUpViolations(source))
      throw new NotFoundException('Không tìm thấy thông báo vi phạm giao việc và nhật ký.');
    return { overdueSources: await this.overdueSources(source) };
  }
  async markReminderRead(id: number, actor: OperationalActor) {
    await this.reminderSource(id, actor);
    return this.db.alertReadReceipt.upsert({ where: { alertId_userId: { alertId: id, userId: actor.id } },
      create: { alertId: id, userId: actor.id }, update: {}, select: { readAt: true },
    });
  }
  private async author(db: Db, actor: OperationalActor) {
    const user = await db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
    return { actorId: actor.id, actorName: `${user.fullName} (${user.username})`, at: new Date().toISOString() };
  }
  private view(row: Row, actor: OperationalActor) {
    const canEdit = allocationPermission(actor, 'exceptionExplanations', 'edit') &&
      (adminProxy(actor) || !row.automatic || row.recipientId === actor.id);
    const submissions = row.submissions as unknown as ExplanationSubmission[];
    const draft = canEdit ? row.draft as unknown as ExplanationDraft | null : null;
    const visibleDocuments = new Set([...submissions.flatMap(item => item.documentIds), ...(draft?.documentIds || []), ...(row.resolution ? [(row.resolution as unknown as DiaryResolution).documentId] : [])]);
    const { alertEvent, _count, ...summary } = row;
    return { ...summary, alertCount: (_count?.linkedAlerts || 0) + (row.alertEventId ? 1 : 0), draft, documents: row.documents.filter(doc => visibleDocuments.has(doc.id)) };
  }
  async list(query: ExplanationFilterDto, actor: OperationalActor) {
    this.permit(actor, 'view');
    const sources: Prisma.FleetExceptionExplanationWhereInput[] = [];
    const unitAccess = unitSourceAccess(actor);
    if (unitAccess || allocationPermission(actor, 'fieldInspections', 'view')) sources.push({ inspectionId: { not: null } });
    if (unitAccess || allocationPermission(actor, 'workExceptions', 'view')) sources.push({ alertEventId: { not: null },
      ...(!unitAccess && !allocationPermission(actor, 'fieldInspections', 'view') ? { linkedInspections: { none: {} } } : {}) });
    const sourceFilter: Prisma.FleetExceptionExplanationWhereInput = query.source === 'UC20'
      ? { OR: [{ inspectionId: query.sourceId || { not: null } }, { linkedInspections: { some: query.sourceId ? { id: query.sourceId } : {} } }] }
      : query.source === 'UC19' ? { OR: [{ alertEventId: query.sourceId || { not: null } }, { linkedAlerts: { some: query.sourceId ? { id: query.sourceId } : {} } }] }
        : {};
    const search = query.search?.trim();
    const searchFilter: Prisma.FleetExceptionExplanationWhereInput = search ? { OR: [
      ...['assetCode', 'assetName', 'title', 'unitName'].map(key => ({ [key]: { contains: search } })),
      { inspection: { is: { detailsJson: { path: '$.assetSearch', string_contains: search } } } },
      { linkedAlerts: { some: { OR: ['assetCode', 'assetName'].map(key => ({ metadataJson: { path: `$.evidence.${key}`, string_contains: search } })) } } },
    ] } : {};
    const where: Prisma.FleetExceptionExplanationWhereInput = { AND: [await this.scope(this.db, actor), { OR: sources }, activeDossier, sourceFilter, searchFilter],
      ...(query.status ? { status: query.status } : {}), ...(query.complexCode ? { complexCode: query.complexCode } : {}),
      ...(query.managementUnitId ? { managementUnitId: query.managementUnitId } : {}) };
    const page = query.page || 1, limit = query.limit || 10;
    const select = { id: true, inspectionId: true, inspection: { select: { detailsJson: true } }, alertEventId: true, linkedInspections, _count: { select: { linkedAlerts: true } }, automatic: true, recipientId: true, assetCode: true, assetName: true, title: true, unitName: true, complexCode: true, managementUnitId: true, dueAt: true, status: true, version: true, createdByName: true, updatedByName: true, createdAt: true, updatedAt: true };
    const [items, total] = await Promise.all([this.db.fleetExceptionExplanation.findMany({ where, select, skip: (page - 1) * limit, take: limit, orderBy: { id: query.direction || 'asc' } }), this.db.fleetExceptionExplanation.count({ where })]);
    return { items: items.map(({ _count, inspection, ...row }) => ({ ...row,
      inspectionAssetCount: (inspection?.detailsJson as { assets?: unknown[] } | undefined)?.assets?.length, alertCount: (_count?.linkedAlerts || 0) + (row.alertEventId ? 1 : 0) })), pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }
  async detail(id: number, actor: OperationalActor) {
    const row = await this.row(this.db, id, actor, true);
    const inspectionIds = dossierInspectionIds(row);
    const unitInspections = unitSourceAccess(actor) && inspectionIds.length
      ? await this.db.fleetFieldInspection.findMany({
          where: { id: { in: inspectionIds }, managementUnitId: row.managementUnitId },
          select: { id: true, inspectedAt: true, classification: true, status: true, detailsJson: true, documents: fleetDocumentMetadata },
        }) : undefined;
    const current = row.inspectionId ? await this.db.fleetFieldInspection.findUnique({ where: { id: row.inspectionId }, select: { status: true, version: true, updatedAt: true } })
      : await this.db.alertEvent.findUnique({ where: { id: row.alertEventId! }, select: { status: true, updatedAt: true, message: true, explanationClosedAt: true, alertType: true, metadataJson: true } });
    const overdueSources = row.alertEventId && hasFollowUpViolations({ ...row, alertEvent: current && 'alertType' in current ? current : null })
      ? await this.overdueSources(row) : [];
    const sourceCurrent = current && 'alertType' in current
      ? { status: current.status, updatedAt: current.updatedAt, message: current.message, explanationClosedAt: current.explanationClosedAt }
      : current;
    const recallDepots = row.status === 'WAITING_RECALL' && allocationPermission(actor, 'allocation', 'create')
      ? await headerViewScope.exit(() => this.db.operationalLocation.findMany({ where: { complexCode: row.complexCode, type: 'DEPOT', active: true },
          select: { id: true, name: true, address: true }, orderBy: { name: 'asc' } })) : [];
    return { ...this.view(row, actor), sourceCurrent, unitInspections, overdueSources, recallDepots };
  }
  private async overdueSources(row: { id: number; alertEventId: number | null; assetCode: string; assetName: string; submissions: Prisma.JsonValue }, db: Db = this.db) {
    const alerts = await db.alertEvent.findMany({
      where: { OR: [{ id: row.alertEventId! }, { sharedExplanationId: row.id }] }, select: sourceAlert,
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    const submission = (row.submissions as Prisma.JsonArray).at(-1) as { at?: string } | undefined;
    const asOf = localToday(submission?.at ? new Date(submission.at) : undefined);
    return alerts.map(alert => {
      const meta = alert.metadataJson as { evidence?: ExceptionEvidence; history?: { evidence?: ExceptionEvidence }[] } | null;
      const evidence = meta?.evidence;
      const gap = evidence?.details?.scheduleGap as ScheduleGap | undefined;
      const reportOverdue = evidence?.details?.reportOverdue === true ||
        evidence?.details?.reportOverdue === false && !!meta?.history?.some(event => event.evidence?.details?.reportOverdue === true);
      const lastDay = gap?.endedOn || (alert.resolvedAt ? localToday(alert.resolvedAt) : asOf);
      const to = lastDay < asOf ? lastDay : asOf;
      const days = gap ? Math.floor((+new Date(to) - +new Date(gap.firstDay)) / 86400000) + 1 : 0;
      const scheduleGap = gap?.level === 'ALERT' && days > 0
        ? { from: gap.firstDay, to, days, active: gap.active && alert.status !== 'RESOLVED' } : undefined;
      return { id: alert.id, assetKey: evidence?.assetKey || evidence?.assetCode || row.assetCode,
        assetCode: evidence?.assetCode || row.assetCode, assetName: evidence?.assetName || row.assetName,
        reportDate: evidence?.from || alert.occurredAt.toISOString().slice(0, 10), status: alert.status,
        reportOverdue, decisionEligible: evidence?.details?.reportOverdue === true && !['RESOLVED', 'DISMISSED'].includes(alert.status),
        reportedLate: !!evidence?.details?.reportedLate, scheduleGap };
    });
  }
  async diaryPreview(id: number, actor: OperationalActor) {
    this.permit(actor, 'create');
    this.sourcePermission({ inspectionId: null }, actor);
    const unit = await this.db.driverManagementUnit.findFirst({ where: { id, status: 'ACTIVE' }, select: { id: true, complexCode: true } });
    if (!unit) throw new NotFoundException('Không tìm thấy xí nghiệp đang hoạt động.');
    await assertAllocationComplex(this.db, actor, unit.complexCode);
    return diaryPreview(this.db, unit);
  }
  async create(dto: CreateExplanationDto, actor: OperationalActor) {
    this.permit(actor, 'create');
    checkExceptionDate(new Date());
    if (!dto.requestText.trim()) throw new BadRequestException('Nhập yêu cầu giải trình / khắc phục.');
    const dueAt = dto.dueAt ? new Date(dto.dueAt) : null;
    if (dueAt && dueAt < new Date()) throw new BadRequestException('Hạn khắc phục không được trước thời điểm lập yêu cầu.');
    return this.db.$transaction(async tx => {
      const isInspection = dto.source === 'UC20';
      this.sourcePermission({ inspectionId: isInspection ? dto.sourceId : null }, actor);
      // Serialize requests on the stable source so retries cannot create a second dossier.
      if (isInspection) await tx.$queryRaw`SELECT id FROM fleet_field_inspections WHERE id = ${dto.sourceId} FOR UPDATE`;
      else {
        const source = await tx.alertEvent.findUnique({ where: { id: dto.sourceId }, select: { managementUnitId: true } });
        if (source?.managementUnitId) await lockOverdueDiaryUnit(tx, source.managementUnitId);
        await lockExceptionSource(tx, dto.sourceId);
      }
      const inspection = isInspection ? await tx.fleetFieldInspection.findUnique({ where: { id: dto.sourceId }, include: { documents: fleetDocumentMetadata } }) : null;
      const alert = !isInspection ? await tx.alertEvent.findUnique({ where: { id: dto.sourceId } }) : null;
      if (!inspection && !alert || alert && (alert.sourceType !== 'FLEET_UC19' || !alert.managementUnitId)) throw new NotFoundException('Không tìm thấy ngoại lệ hoặc biên bản kiểm tra hợp lệ.');
      checkExceptionDate(inspection?.inspectedAt ?? alert!.occurredAt);
      const unitId = inspection?.managementUnitId || alert!.managementUnitId!;
      const unit = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id: unitId } });
      await assertAllocationComplex(tx, actor, unit.complexCode);
      if (inspection?.sharedExplanationId) return this.view(await this.row(tx, inspection.sharedExplanationId, actor), actor);
      if (alert?.sharedExplanationId) return this.view(await this.row(tx, alert.sharedExplanationId, actor), actor);
      const existing = await tx.fleetExceptionExplanation.findFirst({ where: isInspection ? { inspectionId: dto.sourceId } : { alertEventId: dto.sourceId }, include });
      if (existing) return this.view(await this.row(tx, existing.id, actor), actor);
      if (inspection?.status === 'CLOSED' || alert?.status === 'RESOLVED' || alert?.status === 'DISMISSED') throw new ConflictException('Nguồn đã đóng; không lập yêu cầu giải trình mới.');
      const evidence = (alert?.metadataJson as Prisma.JsonObject | null)?.evidence as Prisma.JsonObject | undefined;
      const vehicleId = inspection?.vehicleId || alert?.vehicleId || null, implementId = inspection?.implementId || alert?.implementId || null;
      const diaryDossier = !!alert && isVehicleFollowUpViolation(alert);
      if (!vehicleId && !implementId && !(diaryDossier && alert?.sourceId?.startsWith('DRIVER:')))
        throw new BadRequestException('Nguồn không có xe/MMTB hoặc tài xế quá hạn để giải trình.');
      const group = diaryDossier && !!(vehicleId || implementId);
      if (dto.diaryAlertIds && !group) throw new ConflictException('Nguồn quá hạn đã thay đổi. Mở lại danh sách xe.');
      let pending: number[] = [];
      if (group) {
        const where = pendingDiaryFilter(unitId);
        const query = async () => (await tx.alertEvent.findMany({ where, select: { id: true }, orderBy: { id: 'asc' } })).map(r => r.id);
        pending = await query();
        if (!pending.includes(dto.sourceId)) throw new ConflictException('Ngoại lệ đã được xử lý. Mở lại danh sách xe.');
        await tx.$queryRaw`SELECT id FROM alert_events WHERE id IN (${Prisma.join(pending)}) ORDER BY id FOR UPDATE`;
        const expected = dto.diaryAlertIds ? [...dto.diaryAlertIds].sort((a, b) => a - b) : pending;
        if (pending.join() !== expected.join() || pending.join() !== (await query()).join())
          throw new ConflictException('Danh sách quá hạn đã thay đổi. Mở lại bảng xe để kiểm tra trước khi lập phiếu.');
      }
      const asset = vehicleId ? await tx.vehicle.findUniqueOrThrow({ where: { id: vehicleId }, select: { code: true, name: true } }) : implementId ? await tx.agriculturalImplement.findUniqueOrThrow({ where: { id: implementId }, select: { code: true, name: true } }) : { code: alert!.sourceId || '', name: unit.name };
      const author = await this.author(tx, actor);
      const row = await tx.fleetExceptionExplanation.create({ data: {
        inspectionId: inspection?.id, alertEventId: alert?.id, managementUnitId: unit.id, complexCode: unit.complexCode, unitName: unit.name,
        vehicleId, implementId, assetCode: inspection?.assetCode || String(evidence?.assetCode || asset.code), assetName: inspection?.assetName || String(evidence?.assetName || asset.name),
        title: group ? 'Nhật ký quá hạn D+3 · ' + unit.name : inspection ? String((inspection.detailsJson as Prisma.JsonObject).description || `Biên bản KT-${inspection.id}`).slice(0, 500) : alert!.title.slice(0, 500), requestText: dto.requestText.trim(), dueAt: dueAt || inspection?.dueAt,
        automatic: automaticExplanationsEnabled(), diaryDossier, sourceSnapshot: json(inspection || alert), submissions: [], events: [{ action: 'CREATE', ...author, note: dto.requestText.trim() }], createdById: actor.id, createdByName: author.actorName, updatedByName: author.actorName,
      }, include });
      if (pending.length > 1) {
        const others = pending.filter(id => id !== dto.sourceId);
        const linked = await tx.alertEvent.updateMany({ where: { ...pendingDiaryFilter(unitId), id: { in: others } }, data: { sharedExplanationId: row.id } });
        if (linked.count !== others.length) throw new ConflictException('Danh sách xe đã thay đổi. Mở lại bảng xe.');
        row._count.linkedAlerts = linked.count;
      }
      await this.audit(tx, row, actor, 'CREATE', null, { ...row, diaryAlertIds: pending });
      return this.view(row, actor);
    }, { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
  async save(id: number, dto: SaveExplanationDto, actor: OperationalActor, submit: boolean, files: Express.Multer.File[] = []) {
    this.permit(actor, 'edit');
    const cause = dto.cause.trim(), result = dto.result.trim();
    if (submit && (!cause || !result)) throw new BadRequestException('Nhập nội dung giải trình và kết quả khắc phục trước khi gửi.');
    const proxy = adminProxy(actor) ? { providedBy: dto.providedBy?.trim() || '', reason: dto.proxyReason?.trim() || '' } : undefined;
    if (!proxy && (dto.providedBy !== undefined || dto.proxyReason !== undefined)) throw new ForbiddenException('Chỉ Admin được ghi nhận hộ.');
    if (proxy && (!proxy.providedBy || !proxy.reason)) throw new BadRequestException('Nhập người cung cấp nội dung và lý do ghi hộ.');
    const retained = dto.documentIds || [], urls = dto.documentUrls || [];
    if (files.length || urls.length) requireFleetFiles(files, urls);
    if (retained.length + files.length + urls.length > 5) throw new BadRequestException('Mỗi lần giải trình tối đa 5 minh chứng.');
    return this.db.$transaction(async tx => {
      const previous = await this.row(tx, id, actor);
      if (!['WAITING', 'SUPPLEMENT'].includes(previous.status) || previous.version !== dto.expectedVersion) throw new ConflictException('Hồ sơ đã gửi/đóng hoặc đã thay đổi. Hãy tải lại.');
      if (!proxy && previous.automatic && await explanationRecipient(tx, previous) !== actor.id)
        throw new ForbiddenException('Phiếu được giao cho Trưởng cơ giới đang phụ trách xí nghiệp.');
      if (retained.some(docId => !previous.documents.some(doc => doc.id === docId))) throw new BadRequestException('Minh chứng không thuộc hồ sơ này.');
      const author = await this.author(tx, actor), docs = await saveFleetDocuments(tx, files, actor.id, `Giải trình GT-${id}`, urls);
      const content = { cause, result, documentIds: [...retained, ...docs.map(doc => doc.id)], ...author, ...(proxy ? { proxy } : {}) };
      const submissions = previous.submissions as unknown as ExplanationSubmission[];
      const next = { status: submit ? 'SUBMITTED' : previous.status, draft: submit ? Prisma.DbNull : json(content),
        submissions: submit ? json([...submissions, { ...content, number: submissions.length + 1 }]) : previous.submissions as Prisma.InputJsonValue,
        events: json([...(previous.events as Prisma.JsonArray), { action: submit ? 'SUBMIT' : 'DRAFT', ...author, ...(proxy ? { proxy, note: `Ghi nhận hộ ${proxy.providedBy}. ${proxy.reason}` } : {}) }]), updatedByName: author.actorName, version: { increment: 1 } };
      const changed = await tx.fleetExceptionExplanation.updateMany({ where: { id, version: dto.expectedVersion, status: previous.status }, data: next });
      if (changed.count !== 1) throw new ConflictException('Hồ sơ đã thay đổi. Hãy tải lại.');
      if (submit && previous.automatic) await resolveExplanationNotices(tx, id);
      const row = await tx.fleetExceptionExplanation.update({ where: { id }, data: { documents: { connect: docs } }, include });
      await this.audit(tx, row, actor, submit ? 'SUBMIT' : 'DRAFT', previous, row, proxy ? `Ghi nhận hộ ${proxy.providedBy}. ${proxy.reason}` : undefined);
      return this.view(row, actor);
    }, { timeout: 20000 });
  }
  async review(id: number, dto: ReviewExplanationDto, actor: OperationalActor) {
    this.permit(actor, 'approve');
    if (actor.permissionGroup?.code !== 'A03') throw new ForbiddenException('Chuyên viên cơ giới A03 xác nhận giải trình.');
    if (!dto.note.trim()) throw new BadRequestException('Nhập kết luận đánh giá hoặc yêu cầu bổ sung.');
    return this.db.$transaction(async tx => {
      const source = await this.row(tx, id, actor);
      const alertIds = source.alertEventId ? [source.alertEventId] : [];
      if (source._count?.linkedAlerts) {
        const linked = await tx.alertEvent.findMany({ where: { sharedExplanationId: source.id }, select: { id: true } });
        alertIds.push(...linked.map(alert => alert.id));
      }
      if (alertIds.length) await tx.$queryRaw`SELECT id FROM alert_events WHERE id IN (${Prisma.join(alertIds)}) ORDER BY id FOR UPDATE`;
      const previous = await this.row(tx, id, actor);
      await assertAllocationComplex(tx, actor, previous.complexCode);
      if (previous.status !== 'SUBMITTED' || previous.version !== dto.expectedVersion) throw new ConflictException('Hồ sơ không còn chờ đánh giá hoặc đã thay đổi. Hãy tải lại.');
      const inspectionIds = dossierInspectionIds(previous);
      const special = dto.decision === 'CONTINUE' || dto.decision === 'RECALL' || dto.decision === 'PERSONNEL';
      const diaryHistory = previous.diaryDossier || !!previous.sourceSnapshot &&
        isVehicleFollowUpViolation(previous.sourceSnapshot as Parameters<typeof isVehicleFollowUpViolation>[0]);
      const eligibleSources = diaryHistory || previous._count.linkedAlerts
        ? (await this.overdueSources(previous, tx)).filter(item => item.decisionEligible) : [];
      if (dto.decision === 'CLOSED' && eligibleSources.length) throw new BadRequestException('Lập biên bản và chọn hướng xử lý nhật ký quá D+3.');
      if (special && !eligibleSources.length) throw new BadRequestException('Không còn mục quá D+3 đủ căn cứ để lập biên bản. Kiểm tra lại nguồn.');
      const nextStatus = dto.decision === 'RECALL' ? 'WAITING_RECALL' : dto.decision === 'SUPPLEMENT' ? 'SUPPLEMENT' : 'CLOSED';
      // A03's approved review closes only inspections linked to this dossier, never arbitrary KT IDs.
      const author = await this.author(tx, actor), submissions = previous.submissions as unknown as ExplanationSubmission[];
      const last = submissions.at(-1);
      if (!last || last.review) throw new ConflictException('Không có lần gửi đang chờ đánh giá.');
      const review = { decision: dto.decision, note: dto.note.trim(), ...author };
      let resolution: DiaryResolution | undefined;
      if (special) {
        const documentRef = dto.documentRef?.trim();
        if (!documentRef || !dto.documentUrl?.trim()) throw new BadRequestException('Nhập số biên bản và liên kết HTTPS của bản đã ký.');
        const documentUrl = httpsDocumentUrl(dto.documentUrl);
        const items = eligibleSources.map(({ id, assetKey, assetCode, assetName, reportDate, reportedLate, status }) =>
            ({ id, assetKey, assetCode, assetName, reportDate, reportedLate, status }));
        if (!items.length) throw new BadRequestException('Phiếu không có căn cứ nhật ký quá D+3.');
        const hasVehicles = items.some(item => /^(VEHICLE|IMPLEMENT):[1-9]\d*$/.test(item.assetKey));
        if (dto.decision === 'PERSONNEL' ? hasVehicles : !hasVehicles)
          throw new BadRequestException(hasVehicles ? 'Chọn tiếp tục vận hành hoặc thu hồi xe/MMTB.' : 'Phiếu chỉ có tài xế. Chọn ghi nhận vi phạm quản lý.');
        const [document] = await saveFleetDocuments(tx, [], actor.id, `Biên bản GT-${id}`, [documentUrl]);
        resolution = { decision: dto.decision as DiaryResolution['decision'], documentRef, documentId: document.id, documentUrl,
          note: review.note, ...author, items };
      }
      const changed = await tx.fleetExceptionExplanation.updateMany({ where: { id, version: dto.expectedVersion, status: 'SUBMITTED' }, data: {
        status: nextStatus, assignmentCheckedAt: nextStatus === 'SUPPLEMENT' ? null : previous.assignmentCheckedAt,
        ...(resolution ? { resolution: json(resolution), diaryDossier: true } : {}),
        submissions: json([...submissions.slice(0, -1), { ...last, review }]),
        events: json([...(previous.events as Prisma.JsonArray), { action: special ? dto.decision : nextStatus, ...author, note: review.note }]),
        updatedByName: author.actorName, version: { increment: 1 },
      } });
      if (changed.count !== 1) throw new ConflictException('Hồ sơ đã thay đổi. Hãy tải lại.');
      if (resolution) await tx.fleetExceptionExplanation.update({ where: { id }, data: { documents: { connect: { id: resolution.documentId } } } });
      if (nextStatus === 'CLOSED') await this.closeSources(tx, previous, alertIds, inspectionIds, author, review.note);
      const row = await tx.fleetExceptionExplanation.findUniqueOrThrow({ where: { id }, include });
      await this.audit(tx, row, actor, nextStatus, previous, row, review.note);
      return this.view(row, actor);
    }, { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
  async startRecall(id: number, dto: StartExplanationRecallDto, actor: OperationalActor) {
    this.permit(actor, 'approve');
    if (actor.permissionGroup?.code !== 'A03') throw new ForbiddenException('A03 khởi tạo thu hồi từ giải trình.');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_exception_explanations WHERE id = ${id} FOR UPDATE`;
      const row = await this.row(tx, id, actor);
      await assertAllocationComplex(tx, actor, row.complexCode);
      if (!allocationPermission(actor, 'allocation', 'create') || !allocationPermission(actor, 'menuAllocation', 'view'))
        throw new ForbiddenException('Chưa có quyền lập phiếu thu hồi.');
      if (row.status !== 'WAITING_RECALL' || row.version !== dto.expectedVersion || !row.resolution)
        throw new ConflictException('Hồ sơ đã thay đổi. Hãy tải lại.');
      const decision = row.resolution as unknown as DiaryResolution;
      const existing = new Set(row.recalls.filter(recall => recall.stage !== 'RETURNED').map(vehicleKey));
      const pending = recallAssets(decision).filter(key => !existing.has(key)).map(key => {
        const [assetType, id] = key.split(':');
        return { assetType: assetType as 'VEHICLE' | 'IMPLEMENT', assetId: Number(id) };
      });
      if (!pending.length) return this.view(row, actor);
      const transfers = [];
      for (let offset = 0; offset < pending.length; offset += 100) {
        transfers.push(...await this.allocation.proposeExplanationRecall(tx, {
          kind: 'RECALL', assets: pending.slice(offset, offset + 100), destinationDepotId: dto.destinationDepotId,
          requestedDate: localToday(), purpose: 'Thu hồi xe/MMTB theo biên bản vi phạm nhật ký',
          reason: `GT-${id} · ${decision.documentRef}`, documentUrls: [decision.documentUrl],
        }, actor, id, row.managementUnitId));
      }
      const author = await this.author(tx, actor);
      const updated = await tx.fleetExceptionExplanation.update({ where: { id }, data: {
        version: { increment: 1 }, updatedByName: author.actorName,
        events: json([...(row.events as Prisma.JsonArray), { action: 'RECALL_CREATED', ...author,
          note: transfers.map(transfer => `GN-${transfer.id}`).join(', ') }]),
      }, include });
      await this.audit(tx, updated, actor, 'RECALL_CREATED', row, updated);
      return this.view(updated, actor);
    }, { timeout: 60000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async finishRecall(id: number) {
    await this.db.$transaction(async tx => {
      const snapshot = await tx.fleetExceptionExplanation.findUnique({ where: { id }, include });
      if (snapshot?.status !== 'WAITING_RECALL' || !snapshot.resolution) return;
      const alerts = await tx.alertEvent.findMany({ where: { OR: [{ id: snapshot.alertEventId! }, { sharedExplanationId: id }] }, select: { id: true } });
      const alertIds = alerts.map(alert => alert.id);
      if (alertIds.length) await tx.$queryRaw`SELECT id FROM alert_events WHERE id IN (${Prisma.join(alertIds)}) ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM fleet_exception_explanations WHERE id = ${id} FOR UPDATE`;
      const row = await tx.fleetExceptionExplanation.findUniqueOrThrow({ where: { id }, include });
      if (row.status !== 'WAITING_RECALL') return;
      const resolution = row.resolution as unknown as DiaryResolution;
      const received = new Set(row.recalls.filter(recall => recall.stage === 'COMPLETED').map(vehicleKey));
      const expected = recallAssets(resolution);
      if (!expected.length || expected.some(key => !received.has(key))) return;
      const inspectionIds = dossierInspectionIds(row);
      const event = { actorName: 'Hệ thống', at: new Date().toISOString(), note: 'Đã xác nhận nhận đủ xe/MMTB theo phiếu thu hồi.' };
      await this.closeSources(tx, row, alertIds, inspectionIds, { actorId: resolution.actorId, ...event }, resolution.note);
      const closed = await tx.fleetExceptionExplanation.update({ where: { id }, data: {
        status: 'CLOSED', version: { increment: 1 }, updatedByName: event.actorName,
        events: json([...(row.events as Prisma.JsonArray), { action: 'CLOSED', ...event }]),
      } });
      await this.audit(tx, closed, { id: resolution.actorId }, 'RECALL_COMPLETED', row, closed, event.note);
    }, { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async closeSources(tx: Db, previous: FleetExceptionExplanation, alertIds: number[], inspectionIds: number[],
    author: { actorId: number; actorName: string; at: string }, note: string) {
    const id = previous.id;
    if (alertIds.length) {
        const closedAt = new Date();
        await tx.alertEvent.updateMany({ where: { sourceType: explanationNoticeSource, sourceId: String(id), status: 'OPEN' },
          data: { status: 'RESOLVED', resolvedAt: closedAt } });
        const reason = `Đã xử lý qua giải trình GT-${id}. ${note}`;
        // Append to each source's own evidence and history without a round trip per vehicle-day.
        await tx.$executeRaw`
          UPDATE alert_events
          SET explanationRearmedAt = CASE WHEN status = 'RESOLVED' THEN ${closedAt} ELSE NULL END,
              resolvedAt = COALESCE(resolvedAt, ${closedAt}),
              handledById = ${author.actorId}, handlingReason = ${note},
              explanationClosedAt = ${closedAt}, updatedAt = ${closedAt}, status = 'RESOLVED',
              metadataJson = JSON_SET(COALESCE(metadataJson, JSON_OBJECT()), '$.history',
                JSON_ARRAY_APPEND(
                  CASE WHEN JSON_TYPE(JSON_EXTRACT(metadataJson, '$.history')) = 'ARRAY'
                       THEN JSON_EXTRACT(metadataJson, '$.history') ELSE JSON_ARRAY() END,
                  '$', JSON_OBJECT('at', ${author.at}, 'actor', ${author.actorName}, 'state', 'EXPLANATION_CLOSED',
                    'evidence', JSON_SET(COALESCE(JSON_EXTRACT(metadataJson, '$.evidence'), JSON_OBJECT()), '$.reason', ${reason}))))
          WHERE id IN (${Prisma.join(alertIds)})
        `;
      }
    for (const inspectionId of inspectionIds) {
        const inspection = await tx.fleetFieldInspection.findUniqueOrThrow({ where: { id: inspectionId } });
        if (inspection.managementUnitId !== previous.managementUnitId) throw new ConflictException('Biên bản không thuộc đơn vị của phiếu giải trình.');
        if (inspection.status === 'OPEN') {
          const closed = await tx.fleetFieldInspection.updateMany({ where: { id: inspection.id, status: 'OPEN', version: inspection.version }, data: { status: 'CLOSED', version: { increment: 1 }, updatedByName: author.actorName, events: json([...(inspection.events as Prisma.JsonArray), { action: 'close', ...author, note: `GT-${id}: ${note}` }]) } });
          if (closed.count !== 1) throw new ConflictException('Biên bản nguồn đã thay đổi. Hãy tải lại.');
          const assets = (inspection.detailsJson as { assets?: { assetType: string; id: number }[] }).assets ||
            [{ assetType: inspection.vehicleId ? 'VEHICLE' : 'IMPLEMENT', id: inspection.vehicleId || inspection.implementId! }];
          for (const asset of assets) await tx.operationalAuditLog.create({ data: { entityType: asset.assetType === 'VEHICLE' ? 'VEHICLE' : 'IMPLEMENT', entityId: asset.id, actorId: author.actorId, action: 'FIELD_INSPECTION_CLOSE', oldValue: { inspectionId: inspection.id, status: 'OPEN' }, newValue: { inspectionId: inspection.id, explanationId: id, status: 'CLOSED' }, reason: note } });
        }
      }
  }

  private audit(db: Db, row: FleetExceptionExplanation, actor: Pick<OperationalActor, 'id'>, action: string, old: unknown, next: unknown, reason?: string) {
    return db.operationalAuditLog.create({ data: { entityType: row.vehicleId ? 'VEHICLE' : row.implementId ? 'IMPLEMENT' : 'HTTP_REQUEST', entityId: row.vehicleId || row.implementId || row.id, actorId: actor.id, action: `UC21_${action}`, oldValue: json(old || {}), newValue: json({ explanationId: row.id, ...next as object }), reason: reason || `Giải trình GT-${row.id}` } });
  }
  async document(id: number, documentId: number, actor: OperationalActor) {
    const row = this.view(await this.row(this.db, id, actor), actor);
    if (unitSourceAccess(actor) && !row.documents.some(doc => doc.id === documentId)) {
      const inspectionIds = dossierInspectionIds(row);
      const sourceFile = await this.db.fleetDocument.findFirst({
        where: { id: documentId, fieldInspections: { some: { id: { in: inspectionIds }, managementUnitId: row.managementUnitId } } },
        select: fleetDocumentContent,
      });
      if (!sourceFile) throw new NotFoundException('Không có minh chứng thuộc biên bản liên kết.');
      return assembleFleetDocument(sourceFile);
    }
    if (!row.documents.some(doc => doc.id === documentId)) throw new NotFoundException('Không có minh chứng được phép xem trong hồ sơ này.');
    const document = await this.db.fleetDocument.findFirst({ where: { id: documentId, explanations: { some: { id } } }, select: fleetDocumentContent });
    if (!document) throw new NotFoundException('Không có minh chứng của hồ sơ giải trình.');
    return assembleFleetDocument(document);
  }
}
