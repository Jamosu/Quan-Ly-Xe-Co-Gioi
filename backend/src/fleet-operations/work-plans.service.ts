import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { enterpriseCatalogs } from '../common/utils/enterprise-catalog';
import { employed } from '../common/utils/unit-personnel';
import { unlink } from 'fs/promises';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { documentUrl } from '../common/utils/document-url';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { reportDay, ReportValues } from '../daily-reports/daily-report-values';
import { permits } from '../permissions/permission-catalog';
import { OperationFilterDto, OperationTransitionDto, ReviewPlanDto } from './fleet-operations.dto';
import { inspectPlanWorkbook, planDate, privateDocumentPath, storePlanDocument } from './plan-extraction';
import { approvedWorkDiary, workDisplayStatus, workStatusFields, workStillCounts } from '../fleet-work/fleet-work-status';
import { operationJson, requireOperation } from './technical-standards.service';

const planUnitSelect = {
  id: true, code: true, name: true, complexCode: true, level: true, status: true, responsibleEmployeeId: true,
  responsibleEmployee: { select: { id: true, fullName: true, status: true } },
  personnelHistory: { where: { kind: 'PLANNER', endedAt: null }, select: { employee: { select: { id: true, fullName: true, status: true } } } },
} satisfies Prisma.DriverManagementUnitSelect;

const planOverview = {
  managementUnit: { select: { name: true } },
  requestingUnit: { select: { name: true } },
  requestingEnterprise: { select: { id: true, code: true, name: true } },
  createdBy: { select: { fullName: true } },
  batches: { select: {
    id: true, planItemKey: true, title: true, acceptanceJson: true, version: true,
    workLocation: true, targetQuantity: true, outputUnit: true, startDate: true, expectedEndDate: true, notes: true,
  } },
} satisfies Prisma.FleetWorkPlanInclude;

async function withPlanStatus<T extends { id: number; extractionStatus: string }>(db: PrismaService, plans: T[]) {
  const readyIds = plans.filter(plan => plan.extractionStatus === 'READY').map(plan => plan.id);
  const batches = readyIds.length ? await db.fleetWorkBatch.findMany({
    where: { planId: { in: readyIds } },
    select: { planId: true, closedAt: true, targetQuantity: true, assignments: { select: {
      ...workStatusFields, dailyReports: { select: { ...workStatusFields.dailyReports.select, valuesJson: true } },
    } } },
  }) : [];
  const counts = new Map<number, { total: number; complete: number }>();
  for (const batch of batches) {
    if (batch.planId == null) continue;
    const count = counts.get(batch.planId) ?? { total: 0, complete: 0 };
    count.total++;
    if (batch.closedAt && batch.assignments.filter(workStillCounts).every(work => workDisplayStatus(work) === 'COMPLETED')) {
      const accepted = batch.assignments.flatMap(work => work.dailyReports).filter(approvedWorkDiary)
        .reduce((sum, report) => sum + Number((report.valuesJson as ReportValues).actualOutput ?? 0), 0);
      if (accepted >= batch.targetQuantity || accepted > 0 && batch.targetQuantity - accepted <= Number.EPSILON * Math.max(1, batch.targetQuantity) * 8) {
        count.complete++;
      }
    }
    counts.set(batch.planId, count);
  }
  return plans.map(plan => {
    const count = counts.get(plan.id);
    const displayStatus = plan.extractionStatus === 'DRAFT' ? 'DRAFT' : plan.extractionStatus !== 'READY' ? 'IN_REVIEW'
      : count && count.total === count.complete ? 'COMPLETED' : 'WORK_CREATED';
    return { ...plan, displayStatus };
  });
}

@Injectable()
export class WorkPlansService {
  constructor(private readonly db: PrismaService) {}
  private async requesterIds(db: PrismaService | Prisma.TransactionClient, actor: OperationalActor) {
    const enterprises = await enterpriseCatalogs(db);
    if (actor.enterpriseId) return enterprises.filter(row => row.id === actor.enterpriseId);
    if (actor.permissionGroup?.code === 'A05') return [];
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
  private async creationScope(db: PrismaService | Prisma.TransactionClient, actor: OperationalActor) {
    if (actor.permissionGroup?.code === 'A05') {
      const rows = await db.driverManagementAccessScope.findMany({
        where: { userId: actor.id, managementUnitId: { not: null }, isManagerProjection: false },
        select: { managementUnitId: true },
      });
      return rows.flatMap(row => row.managementUnitId ?? []);
    }
    return scopedManagementUnitIds(db, actor);
  }

  private async canPrepare(db: PrismaService | Prisma.TransactionClient, plan: { managementUnitId: number; requestingEnterpriseId: string | null; extractionStatus: string }, actor: OperationalActor) {
    if (plan.requestingEnterpriseId || !['DRAFT', 'SUBMITTED', 'READY'].includes(plan.extractionStatus)) return true;
    const scope = await this.creationScope(db, actor);
    return !scope || scope.includes(plan.managementUnitId);
  }

  async detail(id: number, actor: OperationalActor) {
    const { sourceFilePath, ...plan } = await this.access(this.db, id, actor, undefined, true);
    const head = plan.extractionStatus === 'SUBMITTED' && actor.employeeRecordId ? await this.db.driverManagementUnit.findUnique({ where: { id: plan.managementUnitId }, select: { responsibleEmployee: { select: { id: true, status: true } } } }) : null;
    const [displayPlan] = await withPlanStatus(this.db, [plan]);
    return { ...displayPlan, isMechanicalReviewer: !!(head?.responsibleEmployee && actor.employeeRecordId === head.responsibleEmployee.id && employed(head.responsibleEmployee.status)) };
  }
  async context(actor: OperationalActor) {
    const requestingEnterprises = await this.requesterIds(this.db, actor);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const own = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, code: true, name: true, complexCode: true } });
    const complexes = [...new Set([...own.map(row => row.complexCode), ...requestingEnterprises.map(row => row.complexCode)])];
    const executors = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { complexCode: { in: complexes } } : {}) }, select: { id: true, code: true, name: true, level: true, complexCode: true } });
    const jobs = await this.db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, name: true, code: true } });
    const creationScope = await this.creationScope(this.db, actor);
    const units = await this.db.driverManagementUnit.findMany({
      where: { status: 'ACTIVE', level: 'TEAM', ...(creationScope ? { id: { in: creationScope } } : {}) },
      select: planUnitSelect, orderBy: [{ complexCode: 'asc' }, { name: 'asc' }],
    });
    return { requestingEnterprises, requestingUnits: own, executingUnits: mechanicalUnitOptions(executors), jobs,
      planningUnits: units.map(({ personnelHistory, responsibleEmployee, ...unit }) => ({
        ...unit, mechanicalHead: responsibleEmployee && employed(responsibleEmployee.status) ? responsibleEmployee : null,
        planners: personnelHistory.map(row => row.employee).filter(employee => employed(employee.status)),
      })),
    };
  }
  async list(query: OperationFilterDto, actor: OperationalActor) {
    const scope = await scopedManagementUnitIds(this.db, actor);
    const enterprises = await this.requesterIds(this.db, actor);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const rows = await this.db.fleetWorkPlan.findMany({ where: { ...(scope ? { OR: [{ managementUnitId: { in: scope } }, { requestingUnitId: { in: scope } }, { requestingEnterpriseId: { in: enterprises.map(row => row.id) } }] } : {}), ...(query.managementUnitId ? { AND: [{ OR: [{ managementUnitId: query.managementUnitId }, { requestingUnitId: query.managementUnitId }] }] } : {}) }, include: planOverview, orderBy: { id: 'desc' }, take: 200 });
    return withPlanStatus(this.db, rows);
  }
  preview(file: Express.Multer.File | undefined, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'create');
    return inspectPlanWorkbook(file);
  }

  async upload(body: { clientRequestId: string; title: string; managementUnitId: string; sourceUrl?: string; mode?: string; itemsJson?: string }, file: Express.Multer.File | undefined, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'create');
    if (typeof body.clientRequestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.clientRequestId) || typeof body.title !== 'string' || !body.title.trim() || body.title.length > 191) throw new BadRequestException('Nhập tên kế hoạch và mã yêu cầu hợp lệ.');
    const managementUnitId = Number(body.managementUnitId);
    if (!Number.isSafeInteger(managementUnitId) || managementUnitId < 1) throw new BadRequestException('Chọn đơn vị lập và thực hiện.');
    const scope = await this.creationScope(this.db, actor);
    if (scope && !scope.includes(managementUnitId)) throw new ForbiddenException('Đơn vị lập kế hoạch nằm ngoài phạm vi được cấp.');
    await assertManagementUnitAccess(this.db, actor, managementUnitId);
    const unit = await this.db.driverManagementUnit.findUnique({ where: { id: managementUnitId }, select: { level: true } });
    if (unit?.level !== 'TEAM') throw new BadRequestException('Chọn xí nghiệp hoặc đơn vị cơ giới đang hoạt động.');
    if (body.sourceUrl || body.mode !== undefined && !['file', 'manual'].includes(body.mode)) throw new BadRequestException('Chọn Excel .xlsx hoặc nhập bảng thủ công.');
    const manual = body.mode === 'manual';
    if (manual && file) throw new BadRequestException('Kế hoạch nhập tay không kèm tệp.');
    const existing = await this.db.fleetWorkPlan.findUnique({ where: { clientRequestId: body.clientRequestId } });
    if (existing) {
      await this.access(this.db, existing.id, actor, 'requester');
      if (existing.createdById !== actor.id || existing.title !== body.title.trim() || existing.managementUnitId !== managementUnitId || existing.requestingUnitId !== managementUnitId || Boolean(existing.sourceFilePath) === manual) throw new ConflictException('Mã yêu cầu đã có kế hoạch khác.');
      return existing;
    }
    const imported = manual ? [] : inspectPlanWorkbook(file).items;
    let edited: ReviewPlanDto | undefined;
    if (body.itemsJson !== undefined) {
      try { edited = plainToInstance(ReviewPlanDto, { expectedVersion: 1, items: JSON.parse(body.itemsJson) }); }
      catch { throw new BadRequestException('Bảng hạng mục không hợp lệ.'); }
      if (validateSync(edited, { whitelist: true, forbidNonWhitelisted: true }).length ||
          new Set(edited.items.map(item => item.key)).size !== edited.items.length) throw new BadRequestException('Kiểm tra các dòng hạng mục trước khi lưu.');
    }
    const document = manual ? { key: null, name: null } : await storePlanDocument(file!);
    try {
      return await this.db.$transaction(async tx => {
        if (edited) await this.validateItems(tx, edited.items, false);
        const row = await tx.fleetWorkPlan.create({ data: {
          clientRequestId: body.clientRequestId, title: body.title.trim(), managementUnitId, requestingUnitId: managementUnitId,
          sourceFilePath: document.key, sourceFileName: document.name, itemsJson: operationJson(edited?.items ?? imported), extractionStatus: 'DRAFT', createdById: actor.id,
        } });
        await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: 'FLEET_PLAN_RECEIVE', newValue: operationJson({ planId: row.id, ...row }) } });
        return row;
      });
    } catch (error) {
      if (document.key) await unlink(privateDocumentPath(document.key)).catch(() => {});
      throw error;
    }
  }
  async source(id: number, actor: OperationalActor) {
    const plan = await this.access(this.db, id, actor);
    if (plan.sourceUrl) return { url: documentUrl(plan.sourceUrl), name: 'Ke-hoach-link.txt' };
    if (!plan.sourceFilePath) throw new NotFoundException('Kế hoạch không có file nguồn.');
    return { path: privateDocumentPath(plan.sourceFilePath), name: plan.sourceFileName };
  }
  async saveItems(id: number, dto: ReviewPlanDto, actor: OperationalActor, send = false) {
    requireOperation(actor, 'workPlans', 'edit');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_plans WHERE id = ${id} FOR UPDATE`;
      const old = await this.access(tx, id, actor, 'requester');
      if (old.version !== dto.expectedVersion || old.extractionStatus === 'READY') throw new ConflictException('Kế hoạch vừa thay đổi hoặc đã tạo đợt.');
      if (new Set(dto.items.map(item => item.key)).size !== dto.items.length) throw new BadRequestException('Hạng mục không được trùng mã.');
      if (!await this.canPrepare(tx, old, actor)) throw new ForbiddenException('Bạn không được lập kế hoạch cho đơn vị này.');
      if (old.extractionStatus === 'SUBMITTED') throw new ConflictException('Kế hoạch đã gửi. Trưởng cơ giới kiểm tra và tạo đợt.');
      await this.validateItems(tx, dto.items, false);
      if (send) {
        const unit = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id: old.managementUnitId }, select: planUnitSelect });
        if (unit.status !== 'ACTIVE') throw new BadRequestException('Đơn vị thực hiện đã ngưng hoạt động.');
        const head = unit.responsibleEmployee;
        const recipient = head && employed(head.status) ? await tx.user.findFirst({
          where: { employeeRecordId: head.id, application: 'FLEET', isActive: true, role: { in: ['FARM_MANAGER', 'DISPATCHER', 'FUEL_STOREKEEPER', 'SUPER_ADMIN'] } },
          select: { id: true, role: true, unit: true, permissionGroup: { select: { code: true, permissions: true, isActive: true } }, permissionGroupId: true },
        }) : null;
        if (!recipient || !(recipient.role === Role.SUPER_ADMIN || recipient.permissionGroup?.isActive &&
          permits(recipient.permissionGroup.permissions, 'workPlans', 'view') && permits(recipient.permissionGroup.permissions, 'workPlans', 'edit'))) {
          throw new BadRequestException('Trưởng cơ giới cần tài khoản Fleet có quyền xem và xử lý kế hoạch.');
        }
        const recipientScope = await scopedManagementUnitIds(tx, { ...recipient, application: 'FLEET' });
        if (recipientScope && !recipientScope.includes(unit.id)) throw new BadRequestException('Tài khoản Trưởng cơ giới chưa được cấp phạm vi đơn vị này.');
        await tx.alertEvent.create({ data: {
          dedupeKey: `FLEET_PLAN_SUBMITTED:${id}`, sourceType: 'FLEET_WORK_PLAN', sourceId: String(id), category: 'SYSTEM',
          severity: 'INFO', alertType: 'FLEET_PLAN_SUBMITTED', managementUnitId: unit.id, complexCode: unit.complexCode,
          title: 'Kế hoạch cần Trưởng cơ giới kiểm tra', message: old.title, targetUrl: `/ke-hoach-xi-nghiep/${id}`,
          metadataJson: { planId: id, recipientId: recipient.id },
        } });
      }
      const extractionStatus = send ? 'SUBMITTED' : old.extractionStatus === 'DRAFT' ? 'DRAFT' : 'NEEDS_REVIEW';
      const row = await tx.fleetWorkPlan.update({ where: { id, version: old.version }, data: { itemsJson: operationJson(dto.items), extractionStatus, version: { increment: 1 }, reviewNotes: dto.reason?.trim() || old.reviewNotes } });
      await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: send ? 'FLEET_PLAN_SUBMIT' : 'FLEET_PLAN_ITEMS_UPDATE', oldValue: operationJson(old), newValue: operationJson({ planId: id, ...row }), reason: dto.reason } });
      return row;
    }, { isolationLevel: 'Serializable' });
  }
  private async validateItems(tx: Prisma.TransactionClient, items: ReviewPlanDto['items'], requireJob: boolean) {
    const jobIds = [...new Set(items.map(item => item.jobId).filter(Boolean))];
    const jobs = jobIds.length ? await tx.catalogItem.findMany({
      where: { id: { in: jobIds }, type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } },
      select: { id: true },
    }) : [];
    const validIds = new Set(jobs.map(job => job.id));
    for (const [index, item] of items.entries()) {
      const prefix = `Dòng ${index + 1}`;
      if (![item.title, item.workLocation, item.outputUnit].every(value => value.trim())) throw new BadRequestException(`${prefix}: điền hạng mục, vị trí và ĐVT.`);
      if (!planDate(item.startDate) || item.expectedEndDate && !planDate(item.expectedEndDate)) throw new BadRequestException(`${prefix}: ngày không hợp lệ.`);
      if (item.expectedEndDate && item.expectedEndDate < item.startDate) throw new BadRequestException(`${prefix}: ngày hoàn thành trước ngày bắt đầu.`);
      if ((requireJob || item.jobId) && !validIds.has(item.jobId)) throw new BadRequestException(`${prefix}: chọn công việc hợp lệ từ danh mục.`);
    }
  }
  async review(id: number, dto: ReviewPlanDto, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'edit');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_plans WHERE id = ${id} FOR UPDATE`;
      const old = await this.access(tx, id, actor);
      if (old.version !== dto.expectedVersion || old.extractionStatus === 'READY') throw new ConflictException('Kế hoạch vừa thay đổi hoặc đã tạo đợt. Không sửa mục tiêu đã giao từ file nguồn.');
      if (new Set(dto.items.map(item => item.key)).size !== dto.items.length) throw new BadRequestException('Mỗi hạng mục phải có mã riêng.');
      const unit = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id: old.managementUnitId }, select: planUnitSelect });
      if (unit.status !== 'ACTIVE') throw new BadRequestException('Đơn vị thực hiện đã ngưng hoạt động.');
      const actingHead = old.extractionStatus === 'SUBMITTED' && actor.employeeRecordId && unit.responsibleEmployee?.id === actor.employeeRecordId && employed(unit.responsibleEmployee.status);
      const legacy = !!old.requestingEnterpriseId || ['NEEDS_REVIEW', 'EXTRACTION_FAILED'].includes(old.extractionStatus);
      if (!legacy && actor.role !== Role.SUPER_ADMIN && !actingHead) {
        if (!await this.canPrepare(tx, old, actor)) throw new ForbiddenException('Bạn không được tạo đợt cho đơn vị này.');
        requireOperation(actor, 'workAssignments', 'create');
      }
      await this.validateItems(tx, dto.items, true);
      for (const item of dto.items) {
        const start = reportDay(item.startDate), end = item.expectedEndDate ? reportDay(item.expectedEndDate) : null;
        const batch = await tx.fleetWorkBatch.create({ data: { clientRequestId: randomUUID(), managementUnitId: old.managementUnitId, planId: id, planItemKey: item.key, title: item.title.trim(), planReference: `${old.title} — ${old.sourceFileName || ''}`.slice(0, 500), jobId: item.jobId, workLocation: item.workLocation.trim(), targetQuantity: item.targetQuantity, outputUnit: item.outputUnit.trim(), notes: item.notes?.trim() || null, startDate: start, expectedEndDate: end, createdById: actor.id, updatedById: actor.id } });
        await tx.operationalAuditLog.create({ data: { entityType: 'WORK_ORDER', actorId: actor.id, action: 'FLEET_WORK_BATCH_CREATE', newValue: operationJson({ batchId: batch.id, ...batch }) } });
      }
      const row = await tx.fleetWorkPlan.update({ where: { id, version: old.version }, data: { itemsJson: operationJson(dto.items), extractionStatus: 'READY', reviewedAt: new Date(), reviewNotes: dto.reason?.trim() || old.reviewNotes, version: { increment: 1 } } });
      await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: 'FLEET_PLAN_REVIEW', oldValue: operationJson(old), newValue: operationJson({ planId: id, ...row }), reason: dto.reason } });
      if (old.extractionStatus === 'SUBMITTED') await tx.alertEvent.updateMany({
        where: { dedupeKey: `FLEET_PLAN_SUBMITTED:${id}` }, data: { status: 'RESOLVED', resolvedAt: new Date() },
      });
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
