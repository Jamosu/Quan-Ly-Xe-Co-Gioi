import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { FleetExceptionExplanation, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { entryComplexes } from '../permissions/entry-scope';
import { allocationPermission, assertAllocationComplex } from '../vehicles/allocation-access';
import { PermissionAction } from '../permissions/permission-catalog';
import { assembleFleetDocument, fleetDocumentContent, fleetDocumentMetadata, requireFleetFiles, saveFleetDocuments } from '../vehicles/fleet-documents';
import { CreateExplanationDto, ExplanationFilterDto, ReviewExplanationDto, SaveExplanationDto } from './explanation.dto';
import { assignExplanation, automaticExplanationsEnabled, explanationNoticeSource, explanationRecipient, lockExceptionSource, resolveExplanationNotices } from './explanation-automation';

type Db = Prisma.TransactionClient;
const linkedInspections = { select: { id: true, status: true }, orderBy: { id: 'asc' as const } };
const include = { documents: fleetDocumentMetadata, linkedInspections };
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
export interface ExplanationSubmission {
  number: number; cause: string; result: string; documentIds: number[];
  actorId: number; actorName: string; at: string;
  review?: { decision: string; note: string; actorId: number; actorName: string; at: string };
}
export interface ExplanationDraft { cause: string; result: string; documentIds: number[]; actorId: number; actorName: string; at: string }
type Row = Prisma.FleetExceptionExplanationGetPayload<{ include: typeof include }>;

@Injectable()
export class ExplanationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExplanationsService.name);
  private assignmentTimer?: ReturnType<typeof setInterval>;
  private assigning = false;
  constructor(private readonly db: PrismaService) {}
  onModuleInit() {
    this.assignmentTimer = setInterval(() => {
      void this.assignPending().catch(() => this.logger.warn('Chưa hoàn tất giao phiếu UC21. Sẽ thử lại.'));
    }, 15000);
    this.assignmentTimer.unref();
  }
  onModuleDestroy() { if (this.assignmentTimer) clearInterval(this.assignmentTimer); }
  async assignPending() {
    if (this.assigning) return;
    this.assigning = true;
    try {
      const pending = await this.db.fleetExceptionExplanation.findMany({
        where: { automatic: true, status: { in: ['WAITING', 'SUPPLEMENT'] },
          OR: [{ assignmentCheckedAt: null }, { assignmentCheckedAt: { lt: new Date(Date.now() - 60000) } }] },
        select: { id: true }, orderBy: [{ assignmentCheckedAt: 'asc' }, { id: 'asc' }], take: 50,
      });
      for (const row of pending) await this.db.$transaction(tx => assignExplanation(tx, row.id), {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      });
    } finally { this.assigning = false; }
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
  private async row(db: Db, id: number, actor: OperationalActor) {
    this.permit(actor, 'view');
    const row = await db.fleetExceptionExplanation.findFirst({ where: { id, ...await this.scope(db, actor) }, include });
    if (!row) throw new NotFoundException('Không có hồ sơ giải trình trong phạm vi được cấp.');
    this.sourcePermission(row, actor);
    return row;
  }
  async reminders(actor: OperationalActor) {
    this.permit(actor, 'view');
    const notices = await this.db.alertEvent.findMany({
      where: { sourceType: explanationNoticeSource, driverId: actor.id, status: 'OPEN', readReceipts: { none: { userId: actor.id } } },
      select: { id: true, sourceType: true, sourceId: true, title: true, message: true, severity: true, category: true, targetUrl: true, occurredAt: true, createdAt: true },
      orderBy: { id: 'desc' }, take: 50,
    });
    return { items: (await Promise.all(notices.map(async notice => await this.canReadReminder(actor, notice.sourceId) ? notice : null))).filter(Boolean) };
  }
  private async canReadReminder(actor: OperationalActor, sourceId: string | null) {
    const source = await this.db.fleetExceptionExplanation.findFirst({
      where: { id: Number(sourceId), recipientId: actor.id, status: { in: ['WAITING', 'SUPPLEMENT'] }, ...await this.scope(this.db, actor) },
      include: { linkedInspections },
    });
    return !!source && await explanationRecipient(this.db, source, !!source.linkedInspections.length) === actor.id;
  }
  async markReminderRead(id: number, actor: OperationalActor) {
    this.permit(actor, 'view');
    const notice = await this.db.alertEvent.findFirst({
      where: { id, sourceType: explanationNoticeSource, driverId: actor.id, status: 'OPEN' }, select: { sourceId: true },
    });
    if (!notice || !await this.canReadReminder(actor, notice.sourceId)) throw new NotFoundException('Không tìm thấy thông báo giải trình.');
    return this.db.alertReadReceipt.upsert({ where: { alertId_userId: { alertId: id, userId: actor.id } },
      create: { alertId: id, userId: actor.id }, update: {}, select: { readAt: true },
    });
  }
  private async author(db: Db, actor: OperationalActor) {
    const user = await db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
    return { actorId: actor.id, actorName: `${user.fullName} (${user.username})`, at: new Date().toISOString() };
  }
  private view(row: Row, actor: OperationalActor) {
    const canEdit = allocationPermission(actor, 'exceptionExplanations', 'edit');
    const submissions = row.submissions as unknown as ExplanationSubmission[];
    const draft = canEdit ? row.draft as unknown as ExplanationDraft | null : null;
    const visibleDocuments = new Set([...submissions.flatMap(item => item.documentIds), ...(draft?.documentIds || [])]);
    return { ...row, draft, documents: row.documents.filter(doc => visibleDocuments.has(doc.id)) };
  }
  async list(query: ExplanationFilterDto, actor: OperationalActor) {
    this.permit(actor, 'view');
    const sources: Prisma.FleetExceptionExplanationWhereInput[] = [];
    if (allocationPermission(actor, 'fieldInspections', 'view')) sources.push({ inspectionId: { not: null } });
    if (allocationPermission(actor, 'workExceptions', 'view')) sources.push({ alertEventId: { not: null },
      ...(!allocationPermission(actor, 'fieldInspections', 'view') ? { linkedInspections: { none: {} } } : {}) });
    const where: Prisma.FleetExceptionExplanationWhereInput = { AND: [await this.scope(this.db, actor), { OR: sources }],
      ...(query.status ? { status: query.status } : {}), ...(query.complexCode ? { complexCode: query.complexCode } : {}),
      ...(query.managementUnitId ? { managementUnitId: query.managementUnitId } : {}),
      ...(query.source === 'UC20' ? { OR: [{ inspectionId: query.sourceId || { not: null } }, { linkedInspections: { some: query.sourceId ? { id: query.sourceId } : {} } }] }
        : query.source === 'UC19' ? { alertEventId: query.sourceId || { not: null } } : {}),
      ...(query.search?.trim() ? { OR: ['assetCode', 'assetName', 'title', 'unitName'].map(key => ({ [key]: { contains: query.search.trim() } })) } : {}) };
    const page = query.page || 1, limit = query.limit || 10;
    const select = { id: true, inspectionId: true, alertEventId: true, linkedInspections, automatic: true, recipientId: true, assetCode: true, assetName: true, title: true, unitName: true, complexCode: true, managementUnitId: true, dueAt: true, status: true, version: true, createdByName: true, updatedByName: true, createdAt: true, updatedAt: true };
    const [items, total] = await Promise.all([this.db.fleetExceptionExplanation.findMany({ where, select, skip: (page - 1) * limit, take: limit, orderBy: { id: query.direction || 'asc' } }), this.db.fleetExceptionExplanation.count({ where })]);
    return { items, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }
  async detail(id: number, actor: OperationalActor) {
    const row = await this.row(this.db, id, actor);
    const current = row.inspectionId ? await this.db.fleetFieldInspection.findUnique({ where: { id: row.inspectionId }, select: { status: true, version: true, updatedAt: true } })
      : await this.db.alertEvent.findUnique({ where: { id: row.alertEventId! }, select: { status: true, updatedAt: true, message: true, explanationClosedAt: true } });
    return { ...this.view(row, actor), sourceCurrent: current };
  }
  async create(dto: CreateExplanationDto, actor: OperationalActor) {
    this.permit(actor, 'create');
    if (!dto.requestText.trim()) throw new BadRequestException('Nhập yêu cầu giải trình / khắc phục.');
    const dueAt = dto.dueAt ? new Date(dto.dueAt) : null;
    if (dueAt && dueAt < new Date()) throw new BadRequestException('Hạn khắc phục không được trước thời điểm lập yêu cầu.');
    return this.db.$transaction(async tx => {
      const isInspection = dto.source === 'UC20';
      this.sourcePermission({ inspectionId: isInspection ? dto.sourceId : null }, actor);
      // Serialize requests on the stable source so retries cannot create a second dossier.
      if (isInspection) await tx.$queryRaw`SELECT id FROM fleet_field_inspections WHERE id = ${dto.sourceId} FOR UPDATE`;
      else await lockExceptionSource(tx, dto.sourceId);
      const inspection = isInspection ? await tx.fleetFieldInspection.findUnique({ where: { id: dto.sourceId }, include }) : null;
      const alert = !isInspection ? await tx.alertEvent.findUnique({ where: { id: dto.sourceId } }) : null;
      if (!inspection && !alert || alert && (alert.sourceType !== 'FLEET_UC19' || !alert.managementUnitId)) throw new NotFoundException('Không có nguồn UC19/UC20 hợp lệ.');
      const unitId = inspection?.managementUnitId || alert!.managementUnitId!;
      const unit = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id: unitId } });
      await assertAllocationComplex(tx, actor, unit.complexCode);
      if (inspection?.sharedExplanationId) return this.view(await this.row(tx, inspection.sharedExplanationId, actor), actor);
      const existing = await tx.fleetExceptionExplanation.findFirst({ where: isInspection ? { inspectionId: dto.sourceId } : { alertEventId: dto.sourceId }, include });
      if (existing) return this.view(await this.row(tx, existing.id, actor), actor);
      if (inspection?.status === 'CLOSED' || alert?.status === 'RESOLVED' || alert?.status === 'DISMISSED') throw new ConflictException('Nguồn đã đóng; không lập yêu cầu giải trình mới.');
      const evidence = (alert?.metadataJson as Prisma.JsonObject | null)?.evidence as Prisma.JsonObject | undefined;
      const vehicleId = inspection?.vehicleId || alert?.vehicleId || null, implementId = inspection?.implementId || alert?.implementId || null;
      if (!vehicleId && !implementId) throw new BadRequestException('Nguồn không có xe/MMTB để giải trình.');
      const asset = vehicleId ? await tx.vehicle.findUniqueOrThrow({ where: { id: vehicleId }, select: { code: true, name: true } }) : await tx.agriculturalImplement.findUniqueOrThrow({ where: { id: implementId! }, select: { code: true, name: true } });
      const author = await this.author(tx, actor);
      const row = await tx.fleetExceptionExplanation.create({ data: {
        inspectionId: inspection?.id, alertEventId: alert?.id, managementUnitId: unit.id, complexCode: unit.complexCode, unitName: unit.name,
        vehicleId, implementId, assetCode: inspection?.assetCode || String(evidence?.assetCode || asset.code), assetName: inspection?.assetName || String(evidence?.assetName || asset.name),
        title: inspection ? String((inspection.detailsJson as Prisma.JsonObject).description || `Biên bản KT-${inspection.id}`).slice(0, 500) : alert!.title.slice(0, 500), requestText: dto.requestText.trim(), dueAt: dueAt || inspection?.dueAt,
        automatic: automaticExplanationsEnabled(), sourceSnapshot: json(inspection || alert), submissions: [], events: [{ action: 'CREATE', ...author, note: dto.requestText.trim() }], createdById: actor.id, createdByName: author.actorName, updatedByName: author.actorName,
      }, include });
      await this.audit(tx, row, actor, 'CREATE', null, row);
      return this.view(row, actor);
    }, { timeout: 20000 });
  }
  async save(id: number, dto: SaveExplanationDto, actor: OperationalActor, submit: boolean, files: Express.Multer.File[] = []) {
    this.permit(actor, 'edit');
    const cause = dto.cause.trim(), result = dto.result.trim();
    if (submit && (!cause || !result)) throw new BadRequestException('Nhập nội dung giải trình và kết quả khắc phục trước khi gửi.');
    const retained = dto.documentIds || [], urls = dto.documentUrls || [];
    if (files.length || urls.length) requireFleetFiles(files, urls);
    if (retained.length + files.length + urls.length > 5) throw new BadRequestException('Mỗi lần giải trình tối đa 5 minh chứng.');
    return this.db.$transaction(async tx => {
      const previous = await this.row(tx, id, actor);
      if (!['WAITING', 'SUPPLEMENT'].includes(previous.status) || previous.version !== dto.expectedVersion) throw new ConflictException('Hồ sơ đã gửi/đóng hoặc đã thay đổi. Hãy tải lại.');
      if (previous.automatic && await explanationRecipient(tx, previous, !!previous.linkedInspections.length) !== actor.id)
        throw new ForbiddenException('Phiếu được giao cho Trưởng cơ giới đang phụ trách xí nghiệp.');
      if (retained.some(docId => !previous.documents.some(doc => doc.id === docId))) throw new BadRequestException('Minh chứng không thuộc hồ sơ này.');
      const author = await this.author(tx, actor), docs = await saveFleetDocuments(tx, files, actor.id, `UC21 GT-${id}`, urls);
      const content = { cause, result, documentIds: [...retained, ...docs.map(doc => doc.id)], ...author };
      const submissions = previous.submissions as unknown as ExplanationSubmission[];
      const next = { status: submit ? 'SUBMITTED' : previous.status, draft: submit ? Prisma.DbNull : json(content),
        submissions: submit ? json([...submissions, { ...content, number: submissions.length + 1 }]) : previous.submissions as Prisma.InputJsonValue,
        events: json([...(previous.events as Prisma.JsonArray), { action: submit ? 'SUBMIT' : 'DRAFT', ...author }]), updatedByName: author.actorName, version: { increment: 1 } };
      const changed = await tx.fleetExceptionExplanation.updateMany({ where: { id, version: dto.expectedVersion, status: previous.status }, data: next });
      if (changed.count !== 1) throw new ConflictException('Hồ sơ đã thay đổi. Hãy tải lại.');
      if (submit && previous.automatic) await resolveExplanationNotices(tx, id);
      const row = await tx.fleetExceptionExplanation.update({ where: { id }, data: { documents: { connect: docs } }, include });
      await this.audit(tx, row, actor, submit ? 'SUBMIT' : 'DRAFT', previous, row);
      return this.view(row, actor);
    }, { timeout: 20000 });
  }
  async review(id: number, dto: ReviewExplanationDto, actor: OperationalActor) {
    this.permit(actor, 'approve');
    if (!dto.note.trim()) throw new BadRequestException('Nhập kết luận đánh giá hoặc yêu cầu bổ sung.');
    return this.db.$transaction(async tx => {
      const source = await this.row(tx, id, actor);
      if (source.alertEventId) await lockExceptionSource(tx, source.alertEventId);
      const previous = await this.row(tx, id, actor);
      await assertAllocationComplex(tx, actor, previous.complexCode);
      if (previous.status !== 'SUBMITTED' || previous.version !== dto.expectedVersion) throw new ConflictException('Hồ sơ không còn chờ đánh giá hoặc đã thay đổi. Hãy tải lại.');
      const inspectionIds = [...(previous.inspectionId ? [previous.inspectionId] : []), ...previous.linkedInspections.map(row => row.id)];
      if (dto.decision === 'CLOSED' && inspectionIds.length && !allocationPermission(actor, 'fieldInspections', 'approve'))
        throw new ForbiddenException('Chưa được cấp quyền hoàn thành biên bản UC20.');
      const author = await this.author(tx, actor), submissions = previous.submissions as unknown as ExplanationSubmission[];
      const last = submissions.at(-1);
      if (!last || last.review) throw new ConflictException('Không có lần gửi đang chờ đánh giá.');
      const review = { decision: dto.decision, note: dto.note.trim(), ...author };
      const changed = await tx.fleetExceptionExplanation.updateMany({ where: { id, version: dto.expectedVersion, status: 'SUBMITTED' }, data: { status: dto.decision, assignmentCheckedAt: dto.decision === 'SUPPLEMENT' ? null : previous.assignmentCheckedAt, submissions: json([...submissions.slice(0, -1), { ...last, review }]), events: json([...(previous.events as Prisma.JsonArray), { action: dto.decision, ...author, note: review.note }]), updatedByName: author.actorName, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException('Hồ sơ đã thay đổi. Hãy tải lại.');
      if (dto.decision === 'CLOSED' && previous.alertEventId) {
        const alert = await tx.alertEvent.findUniqueOrThrow({ where: { id: previous.alertEventId } });
        const meta = (alert.metadataJson || {}) as Prisma.JsonObject;
        const history = Array.isArray(meta.history) ? meta.history : [];
        const closedAt = new Date(author.at);
        await tx.alertEvent.update({ where: { id: alert.id }, data: {
          status: 'RESOLVED', resolvedAt: alert.resolvedAt ?? closedAt, handledById: actor.id,
          handlingReason: review.note, explanationClosedAt: closedAt,
          explanationRearmedAt: alert.status === 'RESOLVED' ? closedAt : null,
          metadataJson: json({ ...meta, history: [...history, {
            at: author.at, actor: author.actorName, state: 'EXPLANATION_CLOSED',
            evidence: { ...meta.evidence as Prisma.JsonObject, reason: `Đã xử lý qua giải trình GT-${id}. ${review.note}` },
          }] }),
        } });
      }
      if (dto.decision === 'CLOSED') for (const inspectionId of inspectionIds) {
        const inspection = await tx.fleetFieldInspection.findUniqueOrThrow({ where: { id: inspectionId } });
        if (inspection.status === 'OPEN') {
          const closed = await tx.fleetFieldInspection.updateMany({ where: { id: inspection.id, status: 'OPEN', version: inspection.version }, data: { status: 'CLOSED', version: { increment: 1 }, updatedByName: author.actorName, events: json([...(inspection.events as Prisma.JsonArray), { action: 'close', ...author, note: `GT-${id}: ${review.note}` }]) } });
          if (closed.count !== 1) throw new ConflictException('Biên bản nguồn đã thay đổi. Hãy tải lại.');
          await tx.operationalAuditLog.create({ data: { entityType: previous.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: previous.vehicleId || previous.implementId, actorId: actor.id, action: 'FIELD_INSPECTION_CLOSE', oldValue: { inspectionId: inspection.id, status: 'OPEN' }, newValue: { inspectionId: inspection.id, explanationId: id, status: 'CLOSED' }, reason: review.note } });
        }
      }
      const row = await tx.fleetExceptionExplanation.findUniqueOrThrow({ where: { id }, include });
      await this.audit(tx, row, actor, dto.decision, previous, row, review.note);
      return this.view(row, actor);
    }, { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
  private audit(db: Db, row: FleetExceptionExplanation, actor: OperationalActor, action: string, old: unknown, next: unknown, reason?: string) {
    return db.operationalAuditLog.create({ data: { entityType: row.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: row.vehicleId || row.implementId, actorId: actor.id, action: `UC21_${action}`, oldValue: json(old || {}), newValue: json({ explanationId: row.id, ...next as object }), reason: reason || `Giải trình GT-${row.id}` } });
  }
  async document(id: number, documentId: number, actor: OperationalActor) {
    const row = this.view(await this.row(this.db, id, actor), actor);
    if (!row.documents.some(doc => doc.id === documentId)) throw new NotFoundException('Không có minh chứng được phép xem trong hồ sơ này.');
    const document = await this.db.fleetDocument.findFirst({ where: { id: documentId, explanations: { some: { id } } }, select: fleetDocumentContent });
    if (!document) throw new NotFoundException('Không có minh chứng của hồ sơ giải trình.');
    return assembleFleetDocument(document);
  }
}
