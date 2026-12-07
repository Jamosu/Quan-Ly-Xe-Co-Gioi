import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { FleetWorkAssignment, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { CloseFleetWorkBatchDto, FleetWorkBatchFilterDto, RescheduleFleetWorkDto, SaveFleetWorkBatchDto, SaveFleetWorkDto } from './fleet-work.dto';
import { FleetWorkService, workPeople, workPeriod } from './fleet-work.service';
import { reportDay, ReportValues } from '../daily-reports/daily-report-values';
import { workDayWindow } from './fleet-work-schedule';
import { withdrawFleetAssignments } from '../common/utils/withdraw-fleet-work';
import { withFleetCode, withPlanCode, withWorkCode, withDiaryCode } from '../common/utils/fleet-record-code';
import { approvedWorkDiary, workBatchProgress, workDisplayStatus } from './fleet-work-status';
import { workSupplementalKey } from './fleet-work-assets';

class SchedulePreview { constructor(readonly items: unknown[]) {} }
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;

@Injectable()
export class FleetWorkBatchesService {
  constructor(private readonly db: PrismaService, private readonly work: FleetWorkService) {}

  async list(query: FleetWorkBatchFilterDto, actor: OperationalActor) {
    if (query.managementUnitId && !actor.enterpriseId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const batches = await this.db.fleetWorkBatch.findMany({
      where: {
        ...(scope ? { OR: [{ managementUnitId: { in: scope } }, ...(actor.enterpriseId ? [{ plan: { requestingEnterpriseId: actor.enterpriseId } }] : [])] } : {}),
        managementUnitId: query.managementUnitId,
        planId: query.planId,
      },
      include: {
        managementUnit: { select: { name: true, complexCode: true } },
        job: { select: { name: true } },
        plan: { select: { id: true, createdAt: true, title: true, requestingEnterprise: { select: { name: true, parentCode: true, parentName: true } }, requestingUnit: { select: { name: true, complexCode: true } } } },
        ...workPeople,
      },
      orderBy: { id: 'desc' },
    });
    if (!batches.length) return [];
    const reports = await this.db.fleetDailyReport.findMany({ where: { assignment: { batchId: { in: batches.map(row => row.id) } }, ...(query.date ? { reportDate: { lte: reportDay(query.date) } } : {}) }, include: { assignment: { select: { batchId: true } } } });
    return batches.map(batch => {
      const rows = reports.filter(row => row.assignment.batchId === batch.id);
      const accepted = rows.filter(approvedWorkDiary);
      const submitted = rows.filter(row => row.status === 'SUBMITTED_ON_TIME');
      const total = (items: typeof rows, field: string) => items.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues)[field] ?? 0), 0);
      const acceptedQuantity = total(accepted, 'actualOutput');
      const acceptedHours = accepted.reduce((sum, row) => { const values = row.valuesJson as ReportValues; return sum + Number(values.actualHours ?? (row.meterType === 'HOURS' ? values.operatingTotal ?? 0 : 0)); }, 0);
      const workingDays = new Set(accepted.filter(row => { const values = row.valuesJson as ReportValues; return Number(values.actualHours ?? (row.meterType === 'HOURS' ? values.operatingTotal ?? 0 : 0)) > 0; }).map(row => row.reportDate.toISOString().slice(0, 10))).size;
      return { ...withFleetCode(batch), plan: batch.plan ? withPlanCode(batch.plan) : null, acceptedQuantity, pendingQuantity: total(submitted, 'actualOutput'), ...workBatchProgress(batch.targetQuantity, acceptedQuantity),
        acceptedHours, workingDays, reportDays: new Set(accepted.map(row => row.reportDate.toISOString().slice(0, 10))).size, productivity: acceptedHours > 0 ? acceptedQuantity / acceptedHours : null,
        standardFuel: total(accepted, 'standardFuel'), receivedFuel: total(accepted, 'receivedFuel'), reportCount: rows.length, acceptedCount: accepted.length };
    });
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
      return { ...coded, displayStatus: workDisplayStatus({ schedules: work.schedules, dailyReports }), dailyReports: dailyReports.map(report => ({ ...withDiaryCode(report), workCode: coded.displayCode })) };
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
      const row = await tx.fleetWorkBatch.create({ data: { ...data, clientRequestId: dto.clientRequestId, createdById: actor.id, updatedById: actor.id } });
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
          if (!await tx.fleetWorkSchedule.count({ where: { assignmentId: id, active: true } })) throw new ConflictException('Phân công này chỉ còn lịch sử. Chọn phần tiếp tục đang có lịch để điều chỉnh.');
          rows.push(row);
        }
        if (rows.some(row => row.managementUnitId !== rows[0].managementUnitId)) throw new BadRequestException('Điều chỉnh chung các việc trong cùng đơn vị thực hiện.');
        // Release the whole proposed group before checking its new slots; rollback restores all on any conflict.
        await tx.fleetWorkSchedule.updateMany({ where: { assignmentId: { in: rows.map(row => row.id) }, active: true }, data: { active: false } });
        const results = [];
        for (const item of dto.items) {
          const old = rows.find(row => row.id === item.id);
          const { startAt, endAt } = workPeriod(item);
          const reports = await tx.fleetDailyReport.findMany({ where: { assignmentId: old.id }, select: { reportDate: true }, orderBy: { reportDate: 'desc' } });
          const data: SaveFleetWorkDto = { clientRequestId: old.clientRequestId, batchId: old.batchId, managementUnitId: old.managementUnitId, driverEmployeeId: old.driverEmployeeId, vehicleId: old.vehicleId, implementId: old.implementId, supplementalAssetKey: workSupplementalKey(old.snapshotJson), jobId: old.jobId, title: old.title, workLocation: old.workLocation, plannedQuantity: old.plannedQuantity, outputUnit: old.outputUnit, notes: old.notes || '', startAt: item.startAt, endAt: item.endAt, expectedVersion: old.version };
          let result: FleetWorkAssignment;
          if (reports.length && item.continueFromAt) {
            const cut = new Date(item.continueFromAt);
            const lastDayEnd = new Date(`${reports[0].reportDate.toISOString().slice(0, 10)}T00:00:00+07:00`);
            if (cut <= lastDayEnd || startAt < cut || item.remainingQuantity == null) throw new BadRequestException('Phần tiếp tục phải sau ngày/giờ đã ghi nhật ký, có khối lượng còn lại và giờ bắt đầu từ mốc cắt lịch.');
            const slots = await tx.fleetWorkSchedule.findMany({ where: { assignmentId: old.id, reportable: true } });
            if (reports.some(report => {
              const { start, end } = workDayWindow(report.reportDate.toISOString().slice(0, 10));
              return !slots.some(slot => slot.startAt < cut && slot.startAt < end && (slot.endAt < cut ? slot.endAt : cut) > start);
            })) throw new BadRequestException('Mốc cắt làm mất ngày có nhật ký cũ. Chọn mốc sau phần lịch đã ghi nhận.');
            for (const slot of slots) await tx.fleetWorkSchedule.update({ where: { id: slot.id }, data: slot.startAt >= cut ? { reportable: false, reason: dto.reason } : { endAt: slot.endAt > cut ? cut : slot.endAt, reason: dto.reason } });
            const leader = (old.snapshotJson as Prisma.JsonObject).teamLeaderEmployeeId;
            result = await this.work.saveRow(tx, { ...data, clientRequestId: item.clientRequestId, plannedQuantity: item.remainingQuantity, expectedVersion: undefined, ...(typeof leader === 'number' ? { teamLeaderEmployeeId: leader } : {}) }, actor);
            result = await tx.fleetWorkAssignment.update({ where: { id: result.id }, data: { continuationOfId: old.id } });
            await tx.fleetWorkAssignment.update({ where: { id: old.id }, data: { version: { increment: 1 }, updatedById: actor.id } });
          } else {
            const historical = await tx.fleetWorkSchedule.findMany({ where: { assignmentId: old.id, reportable: true } });
            if (reports.length && (startAt > old.startAt || endAt < old.endAt)) throw new ConflictException('Công việc đã có nhật ký: dùng phần tiếp tục để dời lịch, giữ nguyên lịch sử.');
            if (!reports.length) await tx.fleetWorkSchedule.updateMany({ where: { assignmentId: old.id }, data: { reportable: false } });
            result = await this.work.saveRow(tx, data, actor, old.id, true);
            if (reports.length && !historical.length) throw new ConflictException('Không tìm thấy lịch sử hợp lệ của công việc.');
          }
          results.push(result);
        }
        if (dto.preview) throw new SchedulePreview(results.map((row, index) => ({ ...row, id: dto.items[index].id, isContinuation: !!dto.items[index].continueFromAt })));
        for (const old of rows) await tx.operationalAuditLog.create({ data: { actorId: actor.id, entityType: old.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: old.vehicleId || old.implementId, action: 'FLEET_WORK_RESCHEDULE', oldValue: json(old), newValue: json({ ...results[dto.items.findIndex(item => item.id === old.id)], assignmentId: old.id, scheduleRequestId: requestId, command, resultIds: results.map(row => row.id), schedules: results }), reason: dto.reason.trim() } });
        return { preview: false, items: results };
      });
    } catch (error) { if (error instanceof SchedulePreview) return { preview: true, items: error.items }; throw error; }
  }
}
