import { assignmentReferenceUnits } from '../fleet-operations/work-plan-references';
import { resolveWorkLocation, unitLocationChoices } from '../operational-locations/work-locations';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { canExportWorkBatch, outsideWorkTemplate, workPlanAssignmentWorkbook } from '../fleet-operations/work-plan-template';
import { requireOperation } from '../fleet-operations/technical-standards.service';
import { permits } from '../permissions/permission-catalog';
import { FleetWorkAssignment, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds, usesUnitPersonnel } from '../common/utils/unit-operations-scope';
import { CloseFleetWorkBatchDto, FleetWorkBatchFilterDto, RescheduleFleetWorkDto, SaveFleetWorkBatchDto, SaveFleetWorkDto } from './fleet-work.dto';
import { FleetWorkService, workPeople } from './fleet-work.service';
import { reportDay, ReportValues, withDiaryUserNotes } from '../daily-reports/daily-report-values';
import { withdrawFleetAssignments } from '../common/utils/withdraw-fleet-work';
import { withFleetCode, withPlanCode, withWorkCode, withDiaryCode } from '../common/utils/fleet-record-code';
import { approvedWorkDiary, workBatchDisplayStatus, workBatchProgress, workDisplayStatus, workStatusFields } from './fleet-work-status';
import { workSupplementalKey } from './fleet-work-assets';
import { workDayWindow } from './fleet-work-schedule';

class SchedulePreview { constructor(readonly items: unknown[]) {} }
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;

@Injectable()
export class FleetWorkBatchesService {
  constructor(private readonly db: PrismaService, private readonly work: FleetWorkService) {}

  async outsideWorkWorkbook(actor: OperationalActor, managementUnitId?: number) {
    requireOperation(actor, 'workAssignments', 'create');
    if (managementUnitId) {
      const unit = await assertManagementUnitAccess(this.db, actor, managementUnitId);
      if (unit.level !== 'TEAM') throw new BadRequestException('Chọn đơn vị thực hiện để tải mẫu giao việc.');
    }
    const scope = managementUnitId ? [managementUnitId] : await scopedManagementUnitIds(this.db, actor);
    const units = await this.db.driverManagementUnit.findMany({
      where: { status: 'ACTIVE', level: 'TEAM', ...(scope ? { id: { in: scope } } : {}) },
      select: { id: true, code: true, name: true }, orderBy: { name: 'asc' },
    });
    const references = await assignmentReferenceUnits(this.db, actor, units.map(unit => unit.id), { skipInaccessible: true, includeOtherAssets: true });
    const allowed = new Set(references.map(unit => unit.id));
    const jobs = await this.db.catalogItem.findMany({
      where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } },
      select: { code: true, name: true, parentCode: true, parentName: true, metadataJson: true }, orderBy: { code: 'asc' },
    });
    const locations = await Promise.all(units.filter(unit => allowed.has(unit.id)).map(async unit => ({
      ...unit, locations: await unitLocationChoices(this.db, unit.id),
    })));
    return outsideWorkTemplate(jobs.map(job => ({ code: job.code, name: job.name, parentCode: job.parentCode, parentName: job.parentName, outputUnit: String((job.metadataJson as Prisma.JsonObject)?.targetUnit || '') })), locations, references);
  }

  async assignmentWorkbook(batchIds: number[], actor: OperationalActor) {
    requireOperation(actor, actor.permissionGroup?.isActive && permits(actor.permissionGroup.permissions, 'workPlans', 'view') ? 'workPlans' : 'workAssignments', 'view');
    const rows = await this.list({}, actor, batchIds);
    if (rows.length !== batchIds.length) throw new ForbiddenException('Có đợt không tồn tại hoặc ngoài phạm vi được xem.');
    const byId = new Map(rows.map(row => [row.id, row]));
    const selected = batchIds.map(id => byId.get(id)!);
    const eligible = selected.filter(canExportWorkBatch);
    return workPlanAssignmentWorkbook(selected, await assignmentReferenceUnits(this.db, actor, eligible.map(batch => batch.managementUnitId)));
  }

  async list(query: FleetWorkBatchFilterDto, actor: OperationalActor, batchIds?: number[]) {
    const from = query.fromDate ? workDayWindow(query.fromDate).start : undefined;
    const until = query.toDate ? workDayWindow(query.toDate).end : undefined;
    if (from && until && from >= until) throw new BadRequestException('Đến ngày phải từ ngày bắt đầu.');
    const carryFrom = query.includeUnfinished === '1' ? from : undefined;
    const enterpriseId = usesUnitPersonnel(actor) ? null : actor.enterpriseId;
    if (query.managementUnitId && !enterpriseId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const batches = await this.db.fleetWorkBatch.findMany({
      where: {
        ...(batchIds ? { id: { in: batchIds } } : {}),
        ...(scope ? { OR: [{ managementUnitId: { in: scope } }, ...(enterpriseId ? [{ plan: { requestingEnterpriseId: enterpriseId } }] : [])] } : {}),
        managementUnitId: query.managementUnitId,
        planId: query.planId,
        ...(from || until ? { createdAt: { gte: carryFrom ? undefined : from, lt: until } } : {}),
        ...(carryFrom ? { AND: { OR: [{ createdAt: { gte: carryFrom } }, { closedAt: null }] } } : {}),
      },
      include: {
        managementUnit: { select: { name: true, complexCode: true, status: true } },
        job: { select: { name: true } },
        plan: { select: { id: true, createdAt: true, title: true, extractionStatus: true, requestingEnterprise: { select: { name: true, parentCode: true, parentName: true } }, requestingUnit: { select: { name: true, complexCode: true } } } },
        ...workPeople,
        assignments: { select: {
          ...workStatusFields,
          dailyReports: {
            ...workStatusFields.dailyReports,
            ...(query.date ? { where: { reportDate: { lte: reportDay(query.date) } } } : {}),
          },
        } },
      },
      orderBy: { id: 'desc' },
    });
    if (!batches.length) return [];
    const reports = await this.db.fleetDailyReport.findMany({ where: { assignment: { batchId: { in: batches.map(row => row.id) } }, ...(query.date ? { reportDate: { lte: reportDay(query.date) } } : {}) }, include: { assignment: { select: { batchId: true } } } });
    return batches.map(({ assignments, ...batch }) => {
      const rows = reports.filter(row => row.assignment.batchId === batch.id);
      const accepted = rows.filter(approvedWorkDiary);
      const submitted = rows.filter(row => row.status === 'SUBMITTED_ON_TIME');
      const total = (items: typeof rows, field: string) => items.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues)[field] ?? 0), 0);
      const acceptedQuantity = total(accepted, 'actualOutput');
      const acceptedHours = accepted.reduce((sum, row) => { const values = row.valuesJson as ReportValues; return sum + Number(values.actualHours ?? (row.meterType === 'HOURS' ? values.operatingTotal ?? 0 : 0)); }, 0);
      const workingDays = new Set(accepted.filter(row => { const values = row.valuesJson as ReportValues; return Number(values.actualHours ?? (row.meterType === 'HOURS' ? values.operatingTotal ?? 0 : 0)) > 0; }).map(row => row.reportDate.toISOString().slice(0, 10))).size;
      return { ...withFleetCode(batch), plan: batch.plan ? withPlanCode(batch.plan) : null, acceptedQuantity, canExportAssignments: canExportWorkBatch({ ...batch, acceptedQuantity }), pendingQuantity: total(submitted, 'actualOutput'), ...workBatchProgress(batch.targetQuantity, acceptedQuantity),
        displayStatus: workBatchDisplayStatus(assignments, batch.targetQuantity, acceptedQuantity),
        acceptedHours, workingDays, reportDays: new Set(accepted.map(row => row.reportDate.toISOString().slice(0, 10))).size, productivity: acceptedHours > 0 ? acceptedQuantity / acceptedHours : null,
        standardFuel: total(accepted, 'standardFuel'), receivedFuel: total(accepted, 'receivedFuel'), reportCount: rows.length, acceptedCount: accepted.length };
    }).filter(batch => !carryFrom || batch.createdAt >= carryFrom || batch.displayStatus !== 'COMPLETED');
  }
  async detail(id: number, actor: OperationalActor, date?: string) {
    const batch = await this.db.fleetWorkBatch.findUnique({ where: { id } });
    if (!batch) throw new NotFoundException('Không tìm thấy đợt công việc.');
    const summaries = await this.list({ managementUnitId: batch.managementUnitId, planId: batch.planId ?? undefined, date }, actor);
    const summary = summaries.find(row => row.id === id);
    if (!summary) throw new NotFoundException('Đợt không thuộc xí nghiệp gửi hoặc đơn vị thực hiện của mình.');
    const assignments = await this.db.fleetWorkAssignment.findMany({ where: { batchId: id }, include: { ...workPeople, schedules: { orderBy: { id: 'desc' } }, dailyReports: { include: { ...workPeople, confirmedBy: { select: { fullName: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }, orderBy: { id: 'asc' } });
    return { ...summary, assignments: assignments.map(({ dailyReports, ...work }) => {
      const coded = withWorkCode(work);
      return { ...coded, displayStatus: workDisplayStatus({ schedules: work.schedules, dailyReports }), dailyReports: dailyReports.map(report => ({ ...withDiaryCode(withDiaryUserNotes(report)), workCode: coded.displayCode })) };
    }) };
  }
  create(dto: SaveFleetWorkBatchDto, actor: OperationalActor) {
    const startDate = reportDay(dto.startDate), expectedEndDate = dto.expectedEndDate ? reportDay(dto.expectedEndDate) : null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.startDate) || dto.expectedEndDate && !/^\d{4}-\d{2}-\d{2}$/.test(dto.expectedEndDate) || expectedEndDate && expectedEndDate < startDate) throw new BadRequestException('Ngày kết thúc dự kiến phải từ ngày bắt đầu.');
    const data = { managementUnitId: dto.managementUnitId, title: dto.title.trim(), planReference: dto.planReference?.trim() || null, jobId: dto.jobId, workLocation: dto.workLocation.trim(), targetQuantity: dto.targetQuantity, outputUnit: dto.outputUnit.trim(), startDate, expectedEndDate };
    if (!data.title || !data.workLocation || !data.outputUnit) throw new BadRequestException('Nhập tên đợt, địa điểm và đơn vị tính.');
    return this.work.transaction(async tx => {
      await assertManagementUnitAccess(tx, actor, data.managementUnitId);
      const existing = await tx.fleetWorkBatch.findUnique({ where: { clientRequestId: dto.clientRequestId } });
      if (existing) {
        if (existing.createdById === actor.id && Object.entries(data).every(([key, value]) => JSON.stringify(existing[key as keyof typeof data]) === JSON.stringify(value))) return existing;
        throw new ConflictException('Mã tạo đợt đã được dùng với nội dung khác.');
      }
      const job = await tx.catalogItem.findUnique({ where: { id: data.jobId } });
      if (!job || job.type !== 'DISPATCH_JOB_ITEM' || job.status !== 'HOAT_DONG' || (job.metadataJson as Prisma.JsonObject)?.usage !== 'WORK') throw new BadRequestException('Chọn công việc đang hoạt động trong danh mục.');
      const workLocationId = await resolveWorkLocation(tx, actor, { ...dto, ...data }, 'Đợt công việc · ' + data.title);
      const row = await tx.fleetWorkBatch.create({ data: { ...data, workLocationId, clientRequestId: dto.clientRequestId, createdById: actor.id, updatedById: actor.id } });
      await tx.operationalAuditLog.create({ data: { entityType: 'WORK_ORDER', actorId: actor.id, action: 'FLEET_WORK_BATCH_CREATE', newValue: json({ batchId: row.id, ...row }) } });
      return row;
    });
  }
  close(id: number, dto: CloseFleetWorkBatchDto, actor: OperationalActor) {
    if (!dto.reason.trim()) throw new BadRequestException('Nhập lý do kết thúc hoặc mở lại đợt.');
    return this.work.transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_batches WHERE id = ${id} FOR UPDATE`;
      const old = await tx.fleetWorkBatch.findUnique({ where: { id } });
      if (!old) throw new NotFoundException('Không tìm thấy đợt.');
      await assertManagementUnitAccess(tx, actor, old.managementUnitId);
      if (old.version !== dto.expectedVersion) throw new ConflictException('Đợt vừa thay đổi. Tải lại trước khi lưu.');
      if (dto.closed && await tx.fleetDailyReport.count({ where: { assignment: { batchId: id }, status: { in: ['DRAFT', 'SUBMITTED_ON_TIME', 'REVISION_REQUESTED'] } } })) throw new ConflictException('Còn nhật ký nháp/chờ duyệt/trả lại; xử lý trước khi kết thúc đợt.');
      const dayText = dto.endDate || new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), endDate = reportDay(dayText);
      if (dto.closed && (endDate < old.startDate || dayText > new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10))) throw new BadRequestException('Ngày kết thúc phải từ ngày bắt đầu đến ngày hiện tại.');
      if (dto.closed && await tx.fleetDailyReport.count({ where: { assignment: { batchId: id }, reportDate: { gt: endDate } } })) throw new ConflictException('Còn nhật ký sau ngày kết thúc đã chọn.');
      if (dto.closed) await withdrawFleetAssignments(tx, { batchId: id }, new Date(+new Date(`${dayText}T00:00:00+07:00`) + 86400000), actor.id, { kind: 'BATCH_CLOSE', id });
      const row = await tx.fleetWorkBatch.update({ where: { id }, data: { closedAt: dto.closed ? new Date(`${dayText}T23:59:59+07:00`) : null, version: { increment: 1 }, updatedById: actor.id } });
      await tx.operationalAuditLog.create({ data: { entityType: 'WORK_ORDER', actorId: actor.id, action: 'FLEET_WORK_BATCH_CLOSE', oldValue: json(old), newValue: json({ batchId: id, ...row }), reason: dto.reason.trim() } });
      return row;
    });
  }
  async reschedule(dto: RescheduleFleetWorkDto, actor: OperationalActor) {
    if (!dto.reason.trim() || new Set(dto.items.map(row => row.id)).size !== dto.items.length || new Set(dto.items.map(row => row.clientRequestId)).size !== dto.items.length) throw new BadRequestException('Nhập lý do và chọn mỗi công việc một lần.');
    const requestId = dto.items[0].clientRequestId, command = JSON.stringify({ reason: dto.reason, items: dto.items });
    try {
      return await this.work.transaction(async tx => {
        const retry = await tx.operationalAuditLog.findFirst({ where: { action: 'FLEET_WORK_RESCHEDULE', actorId: actor.id, newValue: { path: '$.scheduleRequestId', equals: requestId } } });
        if (retry) {
          const saved = retry.newValue as Prisma.JsonObject;
          if (saved.command !== command) throw new ConflictException('Mã điều chỉnh đã được dùng với nội dung khác.');
          const rows = await tx.fleetWorkAssignment.findMany({ where: { id: { in: saved.resultIds as number[] } }, include: workPeople });
          for (const row of rows) await assertManagementUnitAccess(tx, actor, row.managementUnitId);
          return { preview: false, items: rows };
        }
        const rows: FleetWorkAssignment[] = [];
        for (const id of dto.items.map(row => row.id).sort((a, b) => a - b)) {
          await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${id} FOR UPDATE`;
          const row = await tx.fleetWorkAssignment.findUnique({ where: { id } });
          if (!row) throw new NotFoundException('Không tìm thấy công việc cần dời.');
          await assertManagementUnitAccess(tx, actor, row.managementUnitId);
          if (row.version !== dto.items.find(item => item.id === id).expectedVersion) throw new ConflictException('Lịch hoặc nhật ký vừa thay đổi. Tải lại trước khi điều chỉnh.');
          await this.work.assertAdjustable(tx, id);
          if (!await tx.fleetWorkSchedule.count({ where: { assignmentId: id, active: true } })) throw new ConflictException('Phân công này chỉ còn lịch sử. Chọn phần tiếp tục đang có lịch để điều chỉnh.');
          rows.push(row);
        }
        if (rows.some(row => row.managementUnitId !== rows[0].managementUnitId)) throw new BadRequestException('Điều chỉnh chung các việc trong cùng đơn vị thực hiện.');
        // Release the whole proposed group before checking its new slots; rollback restores all on any conflict.
        await tx.fleetWorkSchedule.updateMany({ where: { assignmentId: { in: rows.map(row => row.id) }, active: true }, data: { active: false } });
        const results = [];
        for (const item of dto.items) {
          const old = rows.find(row => row.id === item.id);
          if (item.continueFromAt || item.remainingQuantity != null) throw new BadRequestException('Điều chỉnh chỉ áp dụng cho phân công chưa nhận việc trong một ngày. Giao việc ngày sau bằng phân công mới trong cùng đợt.');
          const data: SaveFleetWorkDto = { clientRequestId: old.clientRequestId, batchId: old.batchId, managementUnitId: old.managementUnitId, driverEmployeeId: old.driverEmployeeId, vehicleId: old.vehicleId, implementId: old.implementId, supplementalAssetKey: workSupplementalKey(old.snapshotJson), jobId: old.jobId, title: old.title, workLocation: old.workLocation, plannedQuantity: old.plannedQuantity, outputUnit: old.outputUnit, notes: old.notes || '', startAt: item.startAt, endAt: item.endAt, expectedVersion: old.version };
          await tx.fleetWorkSchedule.updateMany({ where: { assignmentId: old.id }, data: { reportable: false } });
          const result = await this.work.saveRow(tx, data, actor, old.id, true);
          results.push(result);
        }
        if (dto.preview) throw new SchedulePreview(results.map((row, index) => ({ ...row, id: dto.items[index].id, isContinuation: !!dto.items[index].continueFromAt })));
        for (const old of rows) await tx.operationalAuditLog.create({ data: { actorId: actor.id, entityType: old.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: old.vehicleId || old.implementId, action: 'FLEET_WORK_RESCHEDULE', oldValue: json(old), newValue: json({ ...results[dto.items.findIndex(item => item.id === old.id)], assignmentId: old.id, scheduleRequestId: requestId, command, resultIds: results.map(row => row.id), schedules: results }), reason: dto.reason.trim() } });
        return { preview: false, items: results };
      });
    } catch (error) { if (error instanceof SchedulePreview) return { preview: true, items: error.items }; throw error; }
  }
}
