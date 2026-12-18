import { assignmentReferenceUnits } from './work-plan-references';
import { excelChoiceKey, excelChoiceLabel } from '../common/utils/work-plan-excel-columns';
import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { resolveWorkLocation, unitLocationChoices, workLocationConflict } from '../operational-locations/work-locations';
import { enterpriseCatalogs } from '../common/utils/enterprise-catalog';
import { employed } from '../common/utils/unit-personnel';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { documentUrl } from '../common/utils/document-url';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'node:util';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { reportDay, ReportValues } from '../daily-reports/daily-report-values';
import { permits } from '../permissions/permission-catalog';
import { WorkPlanFilterDto, ReturnPlanDto, ReviewPlanDto } from './fleet-operations.dto';
import { fleetCodeFilter, fleetLocalDay, withPlanCode } from '../common/utils/fleet-record-code';
import { canExportWorkBatch, workPlanAssignmentWorkbook, workPlanTemplate } from './work-plan-template';
import { workDayWindow } from '../fleet-work/fleet-work-schedule';
import { inspectPlanWorkbook, planDate, privateDocumentPath, uploadedFileName } from './plan-extraction';
import { approvedWorkDiary, workBatchDisplayStatus, workBatchProgress, workStatusFields } from '../fleet-work/fleet-work-status';
import { operationJson, requireOperation } from './technical-standards.service';

const planUnitSelect = {
  id: true, code: true, name: true, complexCode: true, level: true, status: true, responsibleEmployeeId: true,
  responsibleEmployee: { select: { id: true, fullName: true, status: true } },
  personnelHistory: { where: { kind: 'PLANNER', endedAt: null }, select: { employee: { select: { id: true, fullName: true, status: true } } } },
} satisfies Prisma.DriverManagementUnitSelect;

const draftStatuses = ['DRAFT', 'NEEDS_REVIEW', 'EXTRACTION_FAILED'];
const isDraft = (status: string) => draftStatuses.includes(status);
const isManualPlan = (plan: { sourceFilePath?: string | null; sourceFileName?: string | null; sourceUrl?: string | null; extractedText?: string | null; requestingEnterpriseId?: string | null }) =>
  !plan.sourceFilePath && !plan.sourceFileName && !plan.sourceUrl && !plan.extractedText && !plan.requestingEnterpriseId;

const planOverview = {
  managementUnit: { select: { name: true } },
  requestingUnit: { select: { name: true } },
  requestingEnterprise: { select: { id: true, code: true, name: true } },
  createdBy: { select: { fullName: true } },
  batches: { select: {
    id: true, planItemKey: true, title: true, closedAt: true,
    workLocation: true, targetQuantity: true, outputUnit: true, startDate: true, expectedEndDate: true, notes: true,
  } },
} satisfies Prisma.FleetWorkPlanInclude;

async function withPlanStatus<T extends { id: number; extractionStatus: string; batches?: Array<{ id: number }> }>(db: PrismaService, plans: T[]) {
  const audit = plans.length ? await db.operationalAuditLog.findMany({
    where: { entityType: 'PRODUCTION_PLAN', action: { in: ['FLEET_PLAN_ITEMS_UPDATE', 'FLEET_PLAN_SUBMIT', 'FLEET_PLAN_REVIEW', 'FLEET_PLAN_RETURN'] },
      OR: plans.map(plan => ({ newValue: { path: '$.planId', equals: plan.id } })) },
    select: { newValue: true, createdAt: true, actor: { select: { fullName: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  }) : [];
  const latestEdits = new Map<number, typeof audit[number]>();
  for (const entry of audit) {
    const planId = Number((entry.newValue as Prisma.JsonObject)?.planId);
    if (!latestEdits.has(planId)) latestEdits.set(planId, entry);
  }
  const readyIds = plans.filter(plan => plan.extractionStatus === 'READY').map(plan => plan.id);
  const batches = readyIds.length ? await db.fleetWorkBatch.findMany({
    where: { planId: { in: readyIds } },
    select: { id: true, targetQuantity: true, assignments: { select: {
      ...workStatusFields, dailyReports: { select: { ...workStatusFields.dailyReports.select, valuesJson: true } },
    } } },
  }) : [];
  const states = new Map(batches.map(batch => {
    const acceptedQuantity = batch.assignments.flatMap(work => work.dailyReports).filter(approvedWorkDiary)
      .reduce((sum, report) => sum + Number((report.valuesJson as ReportValues).actualOutput ?? 0), 0);
    const displayStatus = workBatchDisplayStatus(batch.assignments, batch.targetQuantity, acceptedQuantity);
    const dates = batch.assignments.flatMap(work => work.dailyReports).filter(approvedWorkDiary).map(report => report.reportDate.toISOString().slice(0, 10)).sort();
    return [batch.id, { acceptedQuantity, displayStatus, assignmentCount: batch.assignments.length,
      completedDate: displayStatus === 'COMPLETED' ? dates.at(-1) ?? null : null }] as const;
  }));
  return plans.map(plan => {
    const planBatches = plan.batches ?? [];
    const complete = planBatches.length > 0 && planBatches.every(batch => states.get(batch.id)?.displayStatus === 'COMPLETED');
    const displayStatus = plan.extractionStatus === 'SUBMITTED' ? 'IN_REVIEW' : plan.extractionStatus !== 'READY' ? 'DRAFT'
      : complete ? 'COMPLETED' : 'WORK_CREATED';
    const edit = latestEdits.get(plan.id);
    return { ...plan, displayStatus, updatedBy: edit?.actor ?? null, lastEditedAt: edit?.createdAt ?? null,
      batches: planBatches.map(batch => ({ ...batch, ...states.get(batch.id) })) };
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
    if (!plan || isDraft(plan.extractionStatus) && plan.createdById !== actor.id) throw new NotFoundException('Không tìm thấy kế hoạch.');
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

  private async canPrepare(db: PrismaService | Prisma.TransactionClient, plan: { managementUnitId: number; requestingEnterpriseId: string | null; extractionStatus: string }, actor: OperationalActor, creationUnits?: number[] | null) {
    if (plan.requestingEnterpriseId || !['DRAFT', 'SUBMITTED', 'READY'].includes(plan.extractionStatus)) return true;
    const scope = creationUnits === undefined ? await this.creationScope(db, actor) : creationUnits;
    return !scope || scope.includes(plan.managementUnitId);
  }

  async assignmentWorkbook(id: number, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'view');
    const plan = await this.access(this.db, id, actor);
    if (plan.extractionStatus !== 'READY') throw new ConflictException('Tải dữ liệu sau khi Trưởng cơ giới xác nhận kế hoạch.');
    const batches = await this.db.fleetWorkBatch.findMany({
      where: { planId: id, managementUnitId: plan.managementUnitId },
      include: { managementUnit: { select: { name: true, status: true } }, assignments: { select: {
        dailyReports: { select: { status: true, confirmedById: true, valuesJson: true } },
      } } },
      orderBy: { id: 'asc' },
    });
    const data = batches.map(batch => ({ ...batch, plan,
      acceptedQuantity: batch.assignments.flatMap(work => work.dailyReports).filter(approvedWorkDiary)
        .reduce((sum, report) => sum + Number((report.valuesJson as ReportValues).actualOutput ?? 0), 0),
    }));
    const eligibleUnits = data.filter(canExportWorkBatch).map(batch => batch.managementUnitId);
    const references = await assignmentReferenceUnits(this.db, actor, eligibleUnits);
    return { bytes: await workPlanAssignmentWorkbook(data, references), planCode: withPlanCode(plan).displayCode };
  }

  async detail(id: number, actor: OperationalActor) {
    const { sourceFilePath, ...plan } = await this.access(this.db, id, actor, undefined, true);
    const head = plan.extractionStatus === 'SUBMITTED' && actor.employeeRecordId ? await this.db.driverManagementUnit.findUnique({ where: { id: plan.managementUnitId }, select: { responsibleEmployee: { select: { id: true, status: true } } } }) : null;
    const [displayPlan] = await withPlanStatus(this.db, [plan]);
    return { ...displayPlan, hasSourceFile: !!sourceFilePath, manualEntry: isManualPlan({ ...plan, sourceFilePath }), canEditDraft: isDraft(plan.extractionStatus) && plan.createdById === actor.id && await this.canPrepare(this.db, plan, actor), isMechanicalReviewer: !!(head?.responsibleEmployee && actor.employeeRecordId === head.responsibleEmployee.id && employed(head.responsibleEmployee.status)) };
  }
  async context(actor: OperationalActor) {
    const requestingEnterprises = await this.requesterIds(this.db, actor);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const own = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, code: true, name: true, complexCode: true } });
    const complexes = [...new Set([...own.map(row => row.complexCode), ...requestingEnterprises.map(row => row.complexCode)])];
    const executors = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { complexCode: { in: complexes } } : {}) }, select: { id: true, code: true, name: true, level: true, complexCode: true } });
    const jobs = await this.db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, name: true, code: true, parentCode: true, parentName: true, metadataJson: true } });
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
  async template(managementUnitId: number | undefined, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'view');
    if (!managementUnitId) throw new BadRequestException('Chọn xí nghiệp lập kế hoạch trước khi tải mẫu.');
    const unit = await assertManagementUnitAccess(this.db, actor, managementUnitId);
    const jobs = await this.db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { code: true, name: true, parentCode: true, parentName: true, metadataJson: true }, orderBy: { code: 'asc' } });
    return workPlanTemplate({ unitName: unit.name, locations: await unitLocationChoices(this.db, unit.id),
      jobs: jobs.map(job => ({ code: job.code, name: job.name, parentCode: job.parentCode, parentName: job.parentName, outputUnit: String((job.metadataJson as Prisma.JsonObject)?.targetUnit || '') })) });
  }

  async locations(managementUnitId: number | undefined, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'view');
    if (!managementUnitId) throw new BadRequestException('Chọn xí nghiệp lập kế hoạch.');
    const unit = await assertManagementUnitAccess(this.db, actor, managementUnitId);
    return unitLocationChoices(this.db, unit.id);
  }


  async list(query: WorkPlanFilterDto, actor: OperationalActor) {
    const first = query.from ? workDayWindow(query.from).start : undefined;
    const includeUnfinished = query.includeUnfinished === '1' && !!first;
    const scope = await scopedManagementUnitIds(this.db, actor);
    if (query.executionUnitId && scope && !scope.includes(query.executionUnitId)) return [];
    const enterprises = await this.requesterIds(this.db, actor);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const rows = await this.db.fleetWorkPlan.findMany({ where: { ...(scope ? { OR: [{ managementUnitId: { in: scope } }, { requestingUnitId: { in: scope } }, { requestingEnterpriseId: { in: enterprises.map(row => row.id) } }] } : {}), AND: [
      { OR: [{ extractionStatus: { notIn: draftStatuses } }, { createdById: actor.id }] },
      ...(query.managementUnitId ? [{ OR: [{ managementUnitId: query.managementUnitId }, { requestingUnitId: query.managementUnitId }] }] : []),
      ...(query.executionUnitId ? [{ managementUnitId: query.executionUnitId }] : []),
      ...(query.planCode?.trim() ? [fleetCodeFilter(query.planCode, '0')] : []),
      ...(query.planTitle?.trim() ? [{ title: { contains: query.planTitle.trim() } }] : []),
      { createdAt: { gte: includeUnfinished ? undefined : first, lt: query.to ? workDayWindow(query.to).end : undefined } },
    ] }, include: planOverview, orderBy: { id: 'desc' }, take: includeUnfinished ? undefined : 200 });
    const plans = (await withPlanStatus(this.db, rows)).filter(plan =>
      !includeUnfinished || plan.createdAt >= first! || plan.displayStatus !== 'COMPLETED');
    const creationUnits = plans.some(plan => isDraft(plan.extractionStatus)) ? await this.creationScope(this.db, actor) : null;
    return Promise.all(plans.map(async plan => ({
      ...plan,
      canEditDraft: isDraft(plan.extractionStatus) && plan.createdById === actor.id && await this.canPrepare(this.db, plan, actor, creationUnits),
    })));
  }
  async preview(file: Express.Multer.File | undefined, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'create');
    const result = inspectPlanWorkbook(file);
    await this.resolveJobChoices(this.db, result.items as unknown as ReviewPlanDto['items'], false);
    return result;
  }

  async upload(body: { clientRequestId: string; title: string; managementUnitId: string; sourceUrl?: string; mode?: string; itemsJson?: string }, file: Express.Multer.File | undefined, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'create');
    if (typeof body.clientRequestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.clientRequestId) || typeof body.title !== 'string' || !body.title.trim() || body.title.length > 191) throw new BadRequestException('Nhập tên kế hoạch và mã yêu cầu hợp lệ.');
    const managementUnitId = Number(body.managementUnitId);
    if (!Number.isSafeInteger(managementUnitId) || managementUnitId < 1) throw new BadRequestException('Chọn đơn vị lập và thực hiện.');
    const scope = await this.creationScope(this.db, actor);
    if (scope && !scope.includes(managementUnitId)) throw new ForbiddenException('Đơn vị lập kế hoạch nằm ngoài phạm vi được cấp.');
    await assertManagementUnitAccess(this.db, actor, managementUnitId);
    const unit = await this.db.driverManagementUnit.findUnique({ where: { id: managementUnitId }, select: { level: true, code: true, name: true, complexCode: true } });
    if (unit?.level !== 'TEAM') throw new BadRequestException('Chọn xí nghiệp hoặc đơn vị cơ giới đang hoạt động.');
    if (body.sourceUrl || body.mode !== undefined && !['file', 'manual'].includes(body.mode)) throw new BadRequestException('Chọn Excel .xlsx hoặc nhập bảng thủ công.');
    const manual = body.mode === 'manual';
    if (manual && file) throw new BadRequestException('Kế hoạch nhập tay không kèm tệp.');
    const existing = await this.db.fleetWorkPlan.findUnique({ where: { clientRequestId: body.clientRequestId } });
    if (existing) {
      await this.access(this.db, existing.id, actor, 'requester');
      if (existing.createdById !== actor.id || existing.title !== body.title.trim() || existing.managementUnitId !== managementUnitId || existing.requestingUnitId !== managementUnitId || isManualPlan(existing) !== manual) throw new ConflictException('Mã yêu cầu đã có kế hoạch khác.');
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
    if (!edited) {
      const invalidIndex = imported.findIndex(item => item.dateFormatErrors);
      if (invalidIndex >= 0) {
        const errors = imported[invalidIndex].dateFormatErrors as Record<string, string>;
        throw new BadRequestException({ message: `Dòng ${invalidIndex + 1}: bắt buộc ngày dạng dd/mm/yyyy.`, line: invalidIndex + 1, fieldErrors: Object.fromEntries(Object.entries(errors).map(([key, message]) => [key, [message]])) });
      }
    }
    if (manual && !edited) throw new BadRequestException('Nhập ít nhất một hạng mục từ danh mục công việc.');
    try {
      return await this.db.$transaction(async tx => {
        const items = edited?.items ?? imported as unknown as ReviewPlanDto['items'];
        await this.resolveJobChoices(tx, items, true, !manual);
        await this.validateItems(tx, items, true, true);
        await this.resolveLocations(tx, items, managementUnitId, actor);
        const row = await tx.fleetWorkPlan.create({ data: {
          clientRequestId: body.clientRequestId, title: body.title.trim(), managementUnitId, requestingUnitId: managementUnitId,
          sourceFilePath: null, sourceFileName: manual ? null : uploadedFileName(file!.originalname), itemsJson: operationJson(items), extractionStatus: 'DRAFT', createdById: actor.id,
        } });
        await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: 'FLEET_PLAN_RECEIVE', newValue: operationJson({ planId: row.id, ...row }) } });
        return row;
      }, { isolationLevel: 'Serializable', timeout: 60000 });
    } catch (error) {
      workLocationConflict(error);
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
      if (old.createdById !== actor.id) throw new ForbiddenException('Chỉ người lập được lưu hoặc chạy kế hoạch.');
      const previousItems = (Array.isArray(old.itemsJson) ? old.itemsJson : []) as unknown as ReviewPlanDto['items'];
      const replayItems = dto.items.map(item => { const { proposeWorkLocation: _consent, ...value } = item; const prior = previousItems.find(row => row.key === item.key); return { ...value, ...(value.workLocationId || !prior?.workLocationId ? {} : { workLocationId: prior.workLocationId }) }; });
      if (send && old.extractionStatus === 'SUBMITTED' && old.version === dto.expectedVersion + 1 &&
          isDeepStrictEqual(old.itemsJson, operationJson(replayItems))) return old;
      if (old.version !== dto.expectedVersion || !isDraft(old.extractionStatus)) throw new ConflictException('Kế hoạch vừa thay đổi hoặc đã gửi xác nhận.');
      if (new Set(dto.items.map(item => item.key)).size !== dto.items.length) throw new BadRequestException('Hạng mục không được trùng mã.');
      if (!await this.canPrepare(tx, old, actor)) throw new ForbiddenException('Bạn không được lập kế hoạch cho đơn vị này.');
      const manual = isManualPlan(old);
      await this.resolveJobChoices(tx, dto.items);
      await this.validateItems(tx, dto.items, send || manual, manual);
      await this.resolveLocations(tx, dto.items, old.managementUnitId, actor, previousItems);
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
          dedupeKey: `FLEET_PLAN_SUBMITTED:${id}:${old.version + 1}`, sourceType: 'FLEET_WORK_PLAN', sourceId: String(id), category: 'SYSTEM',
          severity: 'INFO', alertType: 'FLEET_PLAN_SUBMITTED', managementUnitId: unit.id, complexCode: unit.complexCode,
          title: 'Kế hoạch chờ Trưởng cơ giới xác nhận', message: old.title, targetUrl: `/ke-hoach-xi-nghiep/${id}`,
          metadataJson: { planId: id, recipientId: recipient.id },
        } });
      }
      const extractionStatus = send ? 'SUBMITTED' : 'DRAFT';
      const row = await tx.fleetWorkPlan.update({ where: { id, version: old.version }, data: { itemsJson: operationJson(dto.items), extractionStatus, version: { increment: 1 }, reviewNotes: dto.reason?.trim() || old.reviewNotes } });
      await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: send ? 'FLEET_PLAN_SUBMIT' : 'FLEET_PLAN_ITEMS_UPDATE', oldValue: operationJson(old), newValue: operationJson({ planId: id, ...row }), reason: dto.reason } });
      return row;
    }, { isolationLevel: 'Serializable' });
  }
  private async resolveLocations(tx: Prisma.TransactionClient, items: ReviewPlanDto['items'], managementUnitId: number, actor: OperationalActor, previous: ReviewPlanDto['items'] = []) {
    for (const [index, item] of items.entries()) {
      try {
        item.workLocationId = await resolveWorkLocation(tx, actor, { ...item, managementUnitId }, `Kế hoạch · hạng mục ${item.title}`, false, previous.find(row => row.key === item.key)) || undefined;
        delete item.proposeWorkLocation;
      } catch (error) {
        if (error instanceof BadRequestException) throw new BadRequestException({ message: `Dòng ${index + 1}: ${error.message}`, line: index + 1, fieldErrors: { workLocation: [error.message] } });
        throw error;
      }
    }
  }
  private async resolveJobChoices(db: PrismaService | Prisma.TransactionClient, items: { title: string; jobId: string; outputUnit: string }[], strict = true, matchPlain = false) {
    if (!matchPlain && !items.some(item => item.title.includes(' · '))) return;
    const jobs = await db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, code: true, name: true, metadataJson: true } });
    for (const [index, item] of items.entries()) {
      if (!matchPlain && (!item.title.includes(' · ') || jobs.some(job => job.name === item.title && (!item.jobId || job.id === item.jobId)))) continue;
      const entered = excelChoiceKey(item.title);
      const matches = jobs.filter(job => [excelChoiceLabel(job.code, job.name), ...(matchPlain ? [job.code, job.name] : [])]
        .some(label => excelChoiceKey(label) === entered));
      if (matches.length !== 1 || item.jobId && item.jobId !== matches[0].id) {
        if (!strict) continue;
        const message = 'Chọn công việc từ danh mục. Nếu chưa có mã, liên hệ A02/A03 để tạo mã.';
        throw new BadRequestException({ message: `Dòng ${index + 1}: ${message}`, line: index + 1, fieldErrors: { title: [message] } });
      }
      item.jobId = matches[0].id; item.title = matches[0].name;
      if (!item.outputUnit.trim()) item.outputUnit = String((matches[0].metadataJson as Prisma.JsonObject)?.targetUnit || '');
    }
  }

  private async validateItems(tx: Prisma.TransactionClient, items: ReviewPlanDto['items'], requireJob: boolean, matchJobTitle = false) {
    if (!Array.isArray(items) || !items.length || items.length > 200) throw new BadRequestException('Kế hoạch cần có từ 1 đến 200 hạng mục.');
    const jobIds = [...new Set(items.map(item => item.jobId).filter(Boolean))];
    const jobs = jobIds.length ? await tx.catalogItem.findMany({
      where: { id: { in: jobIds }, type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } },
      select: { id: true, name: true },
    }) : [];
    const validJobs = new Map(jobs.map(job => [job.id, job.name] as const));
    for (const [index, item] of items.entries()) {
      const prefix = `Dòng ${index + 1}`;
      if (![item.title, item.workLocation, item.outputUnit].every(value => typeof value === 'string' && value.trim())) throw new BadRequestException(`${prefix}: điền hạng mục, vị trí và ĐVT.`);
      if (!Number.isFinite(item.targetQuantity) || item.targetQuantity < 0) throw new BadRequestException(`${prefix}: điền khối lượng từ 0 trở lên.`);
      if (!planDate(item.startDate) || item.expectedEndDate && !planDate(item.expectedEndDate)) throw new BadRequestException(`${prefix}: ngày không hợp lệ.`);
      if (item.expectedEndDate && item.expectedEndDate < item.startDate) throw new BadRequestException(`${prefix}: ngày hoàn thành trước ngày bắt đầu.`);
      if (matchJobTitle && validJobs.has(item.jobId) && item.title.trim() !== validJobs.get(item.jobId)) throw new BadRequestException(`${prefix}: hạng mục phải dùng tên trong danh mục công việc.`);
      if ((requireJob || item.jobId) && !validJobs.has(item.jobId)) throw new BadRequestException(`${prefix}: chọn công việc hợp lệ từ danh mục.`);

    }
  }
  async review(id: number, dto: ReviewPlanDto, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'edit');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_plans WHERE id = ${id} FOR UPDATE`;
      const old = await this.planForDecision(tx, id, dto.expectedVersion, actor);
      const items = old.itemsJson as unknown as ReviewPlanDto['items'];
      await this.validateItems(tx, items, true);
      for (const item of items) {
        const start = reportDay(item.startDate), end = item.expectedEndDate ? reportDay(item.expectedEndDate) : null;
        const batch = await tx.fleetWorkBatch.create({ data: { clientRequestId: randomUUID(), managementUnitId: old.managementUnitId, planId: id, planItemKey: item.key, title: item.title.trim(), planReference: `${old.title} — ${old.sourceFileName || ''}`.slice(0, 500), jobId: item.jobId, workLocation: item.workLocation.trim(), workLocationId: item.workLocationId || null, targetQuantity: item.targetQuantity, outputUnit: item.outputUnit.trim(), notes: item.notes?.trim() || null, startDate: start, expectedEndDate: end, createdById: actor.id, updatedById: actor.id } });
        await tx.operationalAuditLog.create({ data: { entityType: 'WORK_ORDER', actorId: actor.id, action: 'FLEET_WORK_BATCH_CREATE', newValue: operationJson({ batchId: batch.id, ...batch }) } });
      }
      const row = await tx.fleetWorkPlan.update({ where: { id, version: old.version }, data: { extractionStatus: 'READY', reviewedAt: new Date(), reviewNotes: null, version: { increment: 1 } } });
      await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: 'FLEET_PLAN_REVIEW', oldValue: operationJson(old), newValue: operationJson({ planId: id, ...row }), reason: dto.reason } });
      await this.resolveSubmission(tx, id);
      return row;
    }, { isolationLevel: 'Serializable', timeout: 20000 }).catch(workLocationConflict);
  }
  private async planForDecision(tx: Prisma.TransactionClient, id: number, expectedVersion: number, actor: OperationalActor) {
    const plan = await this.access(tx, id, actor, 'executor');
    const unit = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id: plan.managementUnitId }, select: planUnitSelect });
    const head = unit.responsibleEmployee;
    if (!head || head.id !== actor.employeeRecordId || !employed(head.status)) {
      throw new ForbiddenException('Chỉ Trưởng cơ giới phụ trách được xử lý kế hoạch.');
    }
    if (unit.status !== 'ACTIVE') throw new ConflictException('Đơn vị thực hiện đã ngưng hoạt động.');
    if (plan.extractionStatus !== 'SUBMITTED' || plan.version !== expectedVersion) {
      throw new ConflictException('Kế hoạch vừa thay đổi hoặc không còn chờ xác nhận.');
    }
    return plan;
  }

  private resolveSubmission(tx: Prisma.TransactionClient, id: number) {
    return tx.alertEvent.updateMany({
      where: { sourceType: 'FLEET_WORK_PLAN', sourceId: String(id), alertType: 'FLEET_PLAN_SUBMITTED', status: { not: 'RESOLVED' } },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });
  }

  async returnForEdit(id: number, dto: ReturnPlanDto, actor: OperationalActor) {
    requireOperation(actor, 'workPlans', 'edit');
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Nhập lý do trả về chỉnh sửa.');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_plans WHERE id = ${id} FOR UPDATE`;
      const old = await this.planForDecision(tx, id, dto.expectedVersion, actor);
      const row = await tx.fleetWorkPlan.update({
        where: { id, version: old.version },
        data: { extractionStatus: 'DRAFT', reviewNotes: reason, version: { increment: 1 } },
      });
      await this.resolveSubmission(tx, id);
      await tx.operationalAuditLog.create({ data: { entityType: 'PRODUCTION_PLAN', actorId: actor.id, action: 'FLEET_PLAN_RETURN', oldValue: operationJson(old), newValue: operationJson({ planId: id, ...row }), reason } });
      return row;
    }, { isolationLevel: 'Serializable' });
  }

}
