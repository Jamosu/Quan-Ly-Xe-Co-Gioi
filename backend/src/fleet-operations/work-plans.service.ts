import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { enterpriseCatalogs } from '../common/utils/enterprise-catalog';
import { downloadDriveFile } from '../common/utils/drive-file';
import { unlink } from 'fs/promises';
import { documentUrl, driveDocumentUrl } from '../common/utils/document-url';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { reportDay, ReportValues } from '../daily-reports/daily-report-values';
import { permits } from '../permissions/permission-catalog';
import { OperationFilterDto, OperationTransitionDto, ReviewPlanDto } from './fleet-operations.dto';
import { extractPlan, privateDocumentPath, storePlanDocument } from './plan-extraction';
import { operationJson, requireOperation } from './technical-standards.service';

const planOverview = {
  managementUnit: { select: { name: true } },
  requestingUnit: { select: { name: true } },
  requestingEnterprise: { select: { id: true, code: true, name: true } },
  createdBy: { select: { fullName: true } },
  batches: { select: { id: true, planItemKey: true, title: true, acceptanceJson: true, version: true } },
} satisfies Prisma.FleetWorkPlanInclude;

@Injectable()
export class WorkPlansService {
  constructor(private readonly db: PrismaService) {}
  private async requesterIds(db: PrismaService | Prisma.TransactionClient, actor: OperationalActor) {
    const enterprises = await enterpriseCatalogs(db);
    if (actor.enterpriseId) return enterprises.filter(row => row.id === actor.enterpriseId);
    if (actor.permissionGroup?.code === 'A05') throw new ForbiddenException('Tài khoản Kế hoạch XN chưa được gán xí nghiệp. Admin cần chọn xí nghiệp từ Cơ cấu công ty cho tài khoản.');
    const scope = await scopedManagementUnitIds(db, actor);
    if (!scope) return enterprises;
    const broad = await db.driverManagementAccessScope.findMany({ where: { userId: actor.id, managementUnitId: null, isManagerProjection: false }, select: { complexCode: true } });
    return enterprises.filter(row => broad.some(item => item.complexCode === row.complexCode));
  }
  private async access(tx: PrismaService | Prisma.TransactionClient, id: number, actor: OperationalActor, side?: 'executor' | 'requester', detail = false) {
    const plan = await tx.fleetWorkPlan.findUnique({ where: { id }, ...(detail ? { include: planOverview } : {}) });
    if (!plan) throw new NotFoundException('Không tìm thấy kế hoạch.');
    const scope = await scopedManagementUnitIds(tx, actor);
    const executor = !scope || scope.includes(plan.managementUnitId);
    const requester = plan.requestingEnterpriseId
      ? (await this.requesterIds(tx, actor)).some(row => row.id === plan.requestingEnterpriseId)
      : !scope || (plan.requestingUnitId != null && scope.includes(plan.requestingUnitId));
    if (!(side === 'executor' ? executor : side === 'requester' ? requester : executor || requester)) throw new ForbiddenException('Kế hoạch không thuộc xí nghiệp gửi hoặc đơn vị thực hiện của mình.');
    return plan;
  }
  async detail(id: number, actor: OperationalActor) {
    const { sourceFilePath, ...plan } = await this.access(this.db, id, actor, undefined, true);
    return plan;
  }
  async context(actor: OperationalActor) {
    const requestingEnterprises = await this.requesterIds(this.db, actor);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const own = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, code: true, name: true, complexCode: true } });
    const complexes = [...new Set([...own.map(row => row.complexCode), ...requestingEnterprises.map(row => row.complexCode)])];
    const executors = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { complexCode: { in: complexes } } : {}) }, select: { id: true, code: true, name: true, level: true, complexCode: true } });
    const jobs = await this.db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, name: true, code: true } });
    return { requestingEnterprises, requestingUnits: own, executingUnits: mechanicalUnitOptions(executors), jobs };
  }
  async list(query: OperationFilterDto, actor: OperationalActor) {
    const scope = await scopedManagementUnitIds(this.db, actor);
    const enterprises = await this.requesterIds(this.db, actor);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    return this.db.fleetWorkPlan.findMany({ where: { ...(scope ? { OR: [{ managementUnitId: { in: scope } }, { requestingUnitId: { in: scope } }, { requestingEnterpriseId: { in: enterprises.map(row => row.id) } }] } : {}), ...(query.managementUnitId ? { AND: [{ OR: [{ managementUnitId: query.managementUnitId }, { requestingUnitId: query.managementUnitId }] }] } : {}) }, include: planOverview, orderBy: { id: 'desc' }, take: 200 });
  }
  async upload(body: { clientRequestId: string; title: string; managementUnitId: string; requestingEnterpriseId: string; sourceUrl?: string; mode?: string }, file: Express.Multer.File | undefined, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'create');
    if (typeof body.clientRequestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.clientRequestId) || typeof body.title !== 'string' || !body.title.trim() || body.title.length > 191) throw new BadRequestException('Nhập tên kế hoạch và mã yêu cầu hợp lệ.');
    const managementUnitId = Number(body.managementUnitId), requestingEnterpriseId = body.requestingEnterpriseId;
    if (!Number.isSafeInteger(managementUnitId) || managementUnitId < 1 || typeof requestingEnterpriseId !== 'string') throw new BadRequestException('Chọn XN gửi từ Cơ cấu công ty và đơn vị thực hiện.');
    const sender = (await this.requesterIds(this.db, actor)).find(row => row.id === requestingEnterpriseId);
    if (!sender) throw new ForbiddenException('Xí nghiệp gửi không tồn tại, ngưng hoạt động hoặc không thuộc tài khoản.');
    const executor = await this.db.driverManagementUnit.findUnique({ where: { id: managementUnitId } });
    if (!executor || executor.status !== 'ACTIVE' || executor.complexCode !== sender.complexCode) throw new BadRequestException('Chọn đơn vị thực hiện cùng KLH.');
    if (body.mode !== undefined && !['file', 'manual'].includes(body.mode)) throw new BadRequestException('Cách tạo kế hoạch không hợp lệ.');
    const manual = body.mode === 'manual';
    if (body.sourceUrl !== undefined && typeof body.sourceUrl !== 'string') throw new BadRequestException('Đường dẫn kế hoạch không hợp lệ.');
    const sourceUrl = body.sourceUrl?.trim() ? (actor.application === 'FLEET' ? driveDocumentUrl : documentUrl)(body.sourceUrl) : null;
    if (sourceUrl && file) throw new BadRequestException('Chọn file hoặc đường dẫn kế hoạch.');
    if (manual && (file || sourceUrl)) throw new BadRequestException('Kế hoạch nhập tay không kèm file hoặc đường dẫn.');
    if (!manual && !sourceUrl && !file) throw new BadRequestException('Đính kèm file hoặc chọn Tạo thủ công.');
    const existing = await this.db.fleetWorkPlan.findUnique({ where: { clientRequestId: body.clientRequestId } });
    if (existing) {
      await this.access(this.db, existing.id, actor, 'requester');
      if (existing.createdById !== actor.id || existing.title !== body.title.trim() || existing.managementUnitId !== managementUnitId || existing.requestingEnterpriseId !== requestingEnterpriseId || (existing.sourceUrl ?? null) !== sourceUrl) throw new ConflictException('Mã yêu cầu đã có kế hoạch khác.');
      return existing;
    }
    const document = manual ? { key: null, name: null } : sourceUrl ? { key: null, name: 'Kế hoạch trực tuyến' } : await storePlanDocument(file!);
    let extracted: { text: string; items: unknown[]; note: string }, status = 'NEEDS_REVIEW';
    try {
      if (sourceUrl && actor.application === 'FLEET') {
        // The planning workflow keeps the Drive link as its source. OCR needs a temporary local file.
        const temporary = await storePlanDocument(await downloadDriveFile(sourceUrl, 'plan'));
        try { extracted = await extractPlan(temporary.key); }
        finally { await unlink(privateDocumentPath(temporary.key)).catch(() => {}); }
      } else extracted = manual ? { text: '', items: [], note: 'Kế hoạch nhập thủ công, không có file nguồn. Xí nghiệp điền và lưu hạng mục trước khi đơn vị thực hiện tạo đợt.' } : sourceUrl ? { text: '', items: [], note: 'Kế hoạch lưu bằng đường dẫn. Trưởng Cơ giới XN mở tài liệu và nhập/kiểm tra từng hạng mục trước khi tạo đợt; không tự tải nội dung từ Drive.' } : await extractPlan(document.key!);
    }
    catch (error) { extracted = { text: '', items: [], note: `Chưa trích xuất được nội dung: ${String(error.message).slice(0, 400)}. Có thể nhập hạng mục thủ công sau khi xem file.` }; status = 'EXTRACTION_FAILED'; }
    return this.db.$transaction(async tx => {
      const row = await tx.fleetWorkPlan.create({ data: { clientRequestId: body.clientRequestId, title: body.title.trim(), managementUnitId, requestingEnterpriseId, requestingUnitId: null, sourceUrl, sourceFilePath: document.key, sourceFileName: document.name, extractedText: extracted.text, itemsJson: operationJson(extracted.items), extractionStatus: status, reviewNotes: extracted.note, createdById: actor.id } });
      await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: 'FLEET_PLAN_RECEIVE', newValue: operationJson({ planId: row.id, ...row }) } });
      return row;
    });
  }
  async source(id: number, actor: OperationalActor) {
    const plan = await this.access(this.db, id, actor);
    if (plan.sourceUrl) return { url: documentUrl(plan.sourceUrl), name: 'Ke-hoach-link.txt' };
    if (!plan.sourceFilePath) throw new NotFoundException('Kế hoạch không có file nguồn.');
    return { path: privateDocumentPath(plan.sourceFilePath), name: plan.sourceFileName };
  }
  async saveItems(id: number, dto: ReviewPlanDto, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'edit');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_plans WHERE id = ${id} FOR UPDATE`;
      const old = await this.access(tx, id, actor, 'requester');
      if (old.version !== dto.expectedVersion || old.extractionStatus === 'READY') throw new ConflictException('Kế hoạch vừa thay đổi hoặc đã tạo đợt.');
      if (new Set(dto.items.map(item => item.key)).size !== dto.items.length) throw new BadRequestException('Hạng mục không được trùng mã.');
      for (const item of dto.items) await this.validateItem(tx, item);
      const row = await tx.fleetWorkPlan.update({ where: { id, version: old.version }, data: { itemsJson: operationJson(dto.items), extractionStatus: 'NEEDS_REVIEW', version: { increment: 1 }, reviewNotes: dto.reason?.trim() || old.reviewNotes } });
      await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: 'FLEET_PLAN_ITEMS_UPDATE', oldValue: operationJson(old), newValue: operationJson({ planId: id, ...row }), reason: dto.reason } });
      return row;
    }, { isolationLevel: 'Serializable' });
  }
  private async validateItem(tx: Prisma.TransactionClient, item: ReviewPlanDto['items'][number]) {
    if (![item.title, item.workLocation, item.outputUnit].every(value => value.trim())) throw new BadRequestException('Điền đầy đủ tên, địa điểm và ĐVT từng hạng mục.');
    const start = reportDay(item.startDate), end = item.expectedEndDate ? reportDay(item.expectedEndDate) : null;
    if (end && end < start) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu.');
    const job = await tx.catalogItem.findUnique({ where: { id: item.jobId } });
    if (!job || job.type !== 'DISPATCH_JOB_ITEM' || job.status !== 'HOAT_DONG' || (job.metadataJson as Prisma.JsonObject)?.usage !== 'WORK') throw new BadRequestException('Chọn công việc hợp lệ từng hạng mục.');
  }
  async review(id: number, dto: ReviewPlanDto, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'edit');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_plans WHERE id = ${id} FOR UPDATE`;
      const old = await this.access(tx, id, actor);
      if (old.version !== dto.expectedVersion || old.extractionStatus === 'READY') throw new ConflictException('Kế hoạch vừa thay đổi hoặc đã tạo đợt. Không sửa mục tiêu đã giao từ file nguồn.');
      if (new Set(dto.items.map(item => item.key)).size !== dto.items.length) throw new BadRequestException('Mỗi hạng mục phải có mã riêng.');
      for (const item of dto.items) {
        await this.validateItem(tx, item);
        const start = reportDay(item.startDate), end = item.expectedEndDate ? reportDay(item.expectedEndDate) : null;
        const batch = await tx.fleetWorkBatch.create({ data: { clientRequestId: randomUUID(), managementUnitId: old.managementUnitId, planId: id, planItemKey: item.key, title: item.title.trim(), planReference: `${old.title} — ${old.sourceFileName || ''}`.slice(0, 500), jobId: item.jobId, workLocation: item.workLocation.trim(), targetQuantity: item.targetQuantity, outputUnit: item.outputUnit.trim(), startDate: start, expectedEndDate: end, createdById: actor.id, updatedById: actor.id } });
        await tx.operationalAuditLog.create({ data: { entityType: 'WORK_ORDER', actorId: actor.id, action: 'FLEET_WORK_BATCH_CREATE', newValue: operationJson({ batchId: batch.id, ...batch }) } });
      }
      const row = await tx.fleetWorkPlan.update({ where: { id, version: old.version }, data: { itemsJson: operationJson(dto.items), extractionStatus: 'READY', reviewedAt: new Date(), reviewNotes: dto.reason?.trim() || old.reviewNotes, version: { increment: 1 } } });
      await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: 'FLEET_PLAN_REVIEW', oldValue: operationJson(old), newValue: operationJson({ planId: id, ...row }), reason: dto.reason } });
      const unit = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id: old.managementUnitId } });
      await tx.alertEvent.upsert({ where: { dedupeKey: `FLEET_PLAN_READY:${id}` }, update: {}, create: {
        dedupeKey: `FLEET_PLAN_READY:${id}`, sourceType: 'FLEET_WORK_PLAN', sourceId: String(id), category: 'SYSTEM', severity: 'INFO', alertType: 'FLEET_PLAN_READY',
        managementUnitId: old.managementUnitId, complexCode: unit.complexCode, title: 'Kế hoạch mới cần Trưởng Cơ giới XN phân công', message: `${old.title} · ${dto.items.length} đợt công việc đã gửi đến ${unit.name}.`,
        targetUrl: '/giao-cong-viec/dot-cong-viec', metadataJson: { planId: id, targetGroupCode: 'A04' },
      } });
      return row;
    }, { isolationLevel: 'Serializable', timeout: 20000 });
  }
  async acceptance(id: number, dto: OperationTransitionDto, actor: OperationalActor) {
    const action = dto.action === 'request' || dto.action === 'reconcile' ? 'edit' : 'confirm';
    const group = actor.permissionGroup;
    if (group?.code === 'A04' || group?.code === 'A05') requireOperation(actor, 'workPlanAcceptance', action);
    else if (!group?.isActive || !permits(group.permissions, 'workPlanAcceptance', action)) requireOperation(actor, 'workPlans', action);
    if (!['request', 'confirm', 'reconcile', 'accept'].includes(dto.action)) throw new BadRequestException('Thao tác nghiệm thu không hợp lệ.');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_batches WHERE id = ${id} FOR UPDATE`;
      const batch = await tx.fleetWorkBatch.findUnique({ where: { id } });
      if (!batch?.planId) throw new BadRequestException('Đợt phải liên kết kế hoạch để XN yêu cầu nghiệm thu.');
      const plan = await this.access(tx, batch.planId, actor, ['request', 'reconcile'].includes(dto.action) ? 'executor' : 'requester');
      if (batch.version !== dto.expectedVersion) throw new ConflictException('Đợt vừa thay đổi. Tải lại trước khi nghiệm thu.');
      const reports = await tx.fleetDailyReport.findMany({ where: { assignment: { batchId: id }, status: 'ACCEPTED', confirmedById: { not: null } }, orderBy: { id: 'asc' } });
      const quantity = reports.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues).actualOutput || 0), 0);
      const signature = createHash('sha256').update(JSON.stringify(reports.map(row => [row.id, row.version, (row.valuesJson as ReportValues).actualOutput]))).digest('hex');
      const old = batch.acceptanceJson as Prisma.JsonObject | null;
      if (dto.action !== 'request' && old?.signature !== signature) throw new ConflictException('Nhật ký được duyệt đã thay đổi. Đơn vị thực hiện cần gửi lại đề nghị nghiệm thu.');
      let next: Prisma.JsonObject;
      if (dto.action === 'request') {
        if (await tx.fleetDailyReport.count({ where: { assignment: { batchId: id }, status: { not: 'ACCEPTED' } } })) throw new ConflictException('Xử lý hết nhật ký chưa duyệt trước khi đề nghị nghiệm thu.');
        next = { state: 'REQUESTED', quantity, signature, requestedById: actor.id, requestedByName: actor.fullName || '', requestedAt: new Date().toISOString(), outputUnit: batch.outputUnit };
      } else if (dto.action === 'confirm') {
        if (old?.state !== 'REQUESTED' || dto.quantity == null) throw new ConflictException('Cần đề nghị nghiệm thu và số lượng XN xác nhận.');
        const differs = Math.abs(dto.quantity - quantity) > 1e-6;
        if (differs && !dto.reason?.trim()) throw new BadRequestException('Chênh lệch khối lượng phải ghi rõ lý do để hai bên đối chiếu.');
        next = { ...old, state: differs ? 'DISPUTED' : 'CONFIRMED', confirmedQuantity: dto.quantity, confirmationReason: dto.reason?.trim() || '', confirmedById: actor.id, confirmedByName: actor.fullName || '', confirmedAt: new Date().toISOString() };
      } else if (dto.action === 'reconcile') {
        if (old?.state !== 'DISPUTED' || dto.quantity == null || !dto.reason?.trim()) throw new BadRequestException('Đang chênh lệch: nhập khối lượng đối chiếu và lý do.');
        next = { ...old, state: 'RECONCILED', reconciledQuantity: dto.quantity, reconciliationReason: dto.reason.trim(), reconciledById: actor.id, reconciledByName: actor.fullName || '', reconciledAt: new Date().toISOString() };
      } else {
        if (old?.state !== 'RECONCILED' || !dto.reason?.trim()) throw new BadRequestException('XN yêu cầu ghi ý kiến thống nhất kết quả đối chiếu.');
        next = { ...old, state: 'RESOLVED', resolvedById: actor.id, resolvedByName: actor.fullName || '', resolvedAt: new Date().toISOString(), resolutionReason: dto.reason.trim() };
      }
      const row = await tx.fleetWorkBatch.update({ where: { id, version: batch.version }, data: { acceptanceJson: next, version: { increment: 1 }, updatedById: actor.id } });
      await tx.operationalAuditLog.create({ data: { entityType: 'WORK_ORDER', actorId: actor.id, action: `FLEET_BATCH_ACCEPTANCE_${dto.action.toUpperCase()}`, oldValue: old || Prisma.DbNull, newValue: operationJson({ batchId: id, planId: plan.id, ...next }), reason: dto.reason } });
      return row;
    }, { isolationLevel: 'Serializable', timeout: 15000 });
  }
}
