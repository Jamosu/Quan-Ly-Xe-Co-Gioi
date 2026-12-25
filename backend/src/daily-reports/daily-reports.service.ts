import { driverReceived, hasReceipt, workStop } from '../fleet-work/work-interruption';
import { fleetCodeFilter, fleetLocalDay, oldestFleetDay, withPlanCode, withWorkCode, withDiaryCode, withActivityCode, withFleetCode } from '../common/utils/fleet-record-code';
import { defaultDiaryHours, actualWorkHours, workRestPeriod, dailyWorkTimes, scheduledWorkTimes } from '../common/utils/daily-work-time';
import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { DAILY_DIARY_WORKFLOW, dailyReopenLimit, diaryEntryDraftOnly, hasLegacyExcelNotes, savedDiaryStatus, matchesDiaryRequestStatus } from '../common/utils/daily-diary-workflow';
import { headerViewScope } from '../common/utils/header-view-scope';
import { workFenceChoices, workFenceSnapshot } from './work-fence-snapshot';
import { profileProductivity } from '../fleet-operations/extended-exceptions.rules';
import { workContextSnapshot } from './work-context-snapshot';
import { fuelQuotaForMeter, vehicleFuelMeter } from '../common/utils/fuel-quota-meter';
import { otherWorkGroups, parseWorkAssetKey, workSupplementalKey } from '../fleet-work/fleet-work-assets';
import { withVehicleFuelQuotas, resolveVehicleFuelQuota } from '../vehicles/vehicle-fuel-quota';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DailyReportStatus, FleetDailyReport, FleetWorkBatch, OperationalEntityType, Prisma, Role } from '@prisma/client';
import { permits } from '../permissions/permission-catalog';
import { activityEntry } from './daily-report-activity';
import { PrismaService } from '../prisma/prisma.service';
import { hasGlobalOperationalAccess, OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/unit-operations-scope';
import { requiresDiaryAllocation } from '../common/utils/allocation-effective';
import { assertBorrowingResourceUse, borrowingResourceScope, lockBorrowingAsset } from '../common/utils/fleet-borrowing';
import { CorrectDailyReportDto, CreateUnplannedDiaryDto, DailyReopenBatchDto, DailyReportFilterDto, DailyReportTransitionDto, SaveDailyReportDto, SaveDailyReportBatchDto } from './daily-reports.dto';
import { assertDailyTotals, assertDiaryDate, assertReady, ReportValues, reportDay, reportPeriod, reportValues, markProxyEntry, storedDiaryUserNotes, withDiaryUserNotes } from './daily-report-values';
import { isSampleReportLeader, reportLeaderMatches, reportLeaderRoleFilter } from './report-leaders';
import { FleetWorkService, workDriverMatches } from '../fleet-work/fleet-work.service';
import { workBatchProgress } from '../fleet-work/fleet-work-status';
import { scheduledForDay, workDayWindow } from '../fleet-work/fleet-work-schedule';
import { DiaryControlsService, hoursOf } from '../fleet-operations/diary-controls.service';
import { assetResource } from '../fleet-operations/diary-controls.service';
import { requireOperation, TechnicalStandardsService } from '../fleet-operations/technical-standards.service';
import { BulkDailyTransitionDto } from '../fleet-operations/fleet-operations.dto';
import { createHash } from 'node:crypto';
import type { ScheduledDiaryRowDto } from './daily-reports.dto';

import { WorkExceptionsService } from '../fleet-operations/work-exceptions.service';
import { locationKey, matchingLocationChoices, resolveWorkLocation, unitLocationChoices, WorkLocationChoice } from '../operational-locations/work-locations';
import { excelChoiceKey } from '../common/utils/work-plan-excel-columns';

const people = { createdBy: { select: { id: true, fullName: true } }, updatedBy: { select: { id: true, fullName: true } }, confirmedBy: { select: { id: true, fullName: true } } };
const snapshot = (row: FleetDailyReport) => JSON.parse(JSON.stringify({ reportId: row.id, ...row })) as Prisma.InputJsonObject;
const primaryGroups = ['MAY_CONG_TRINH', 'MAY_NONG_NGHIEP', 'XE_VAN_TAI_CONG_VU'];
const supplementalGroup = 'THIET_BI_PHU_TRO';
const reportAssetGroups = { in: [...primaryGroups, supplementalGroup] };
const groupDetails = { assetGroup: true, vehicleType: { select: { assetGroup: true } } } as const;
const groupOf = (asset: { assetGroup: string | null; vehicleType?: { assetGroup: string | null } | null }) => asset.assetGroup ?? asset.vehicleType?.assetGroup ?? '';
const reportAssetGroupFilter = {
  OR: [
    { assetGroup: reportAssetGroups },
    { assetGroup: null, vehicleType: { assetGroup: reportAssetGroups } },
  ],
};
const diaryPersonnelRoleFilter = { OR: [
  ...reportLeaderRoleFilter.OR,
  { isFleetDriver: true },
  ...['tài xế', 'lái xe', 'thợ lái'].map(title => ({ position: { contains: title } })),
] };
const diaryPersonnelFields = {
  id: true, empCode: true, fullName: true, position: true, isFleetDriver: true,
  status: true, isTeamLeader: true, complex: true, team: true, enterprise: true, farm: true,
} as const;
@Injectable()
export class DailyReportsService {
  constructor(private readonly db: PrismaService, private readonly controls: DiaryControlsService, private readonly standards: TechnicalStandardsService, @Optional() private readonly exceptions?: WorkExceptionsService, @Optional() private readonly work?: FleetWorkService) {}

  private driverEmployeeId(actor: OperationalActor) {
    if (!DAILY_DIARY_WORKFLOW.driverEntry && actor.role === Role.DRIVER) throw new ForbiddenException('Giai đoạn hiện tại nhật ký do đơn vị nhập; tài xế chỉ nhận công việc.');
    if (!actor.employeeRecordId) throw new ForbiddenException('Tài khoản chưa liên kết hồ sơ tài xế.');
    return actor.employeeRecordId;
  }
  private async reportUnitIds(db: PrismaService | Prisma.TransactionClient, unitId: number, actor: OperationalActor) {
    const units = await db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', OR: [{ id: unitId }, { parentId: unitId }] }, select: { id: true, parentId: true, complexCode: true, code: true, name: true } });
    if (actor.role !== Role.DRIVER) return units.map(unit => unit.id);
    const employee = await db.employeeRecord.findUnique({ where: { id: this.driverEmployeeId(actor) }, select: { position: true, isFleetDriver: true, status: true, complex: true, enterprise: true, team: true, farm: true } });
    if (!employee) return [];
    const matches = new Set(units.filter(unit => workDriverMatches(employee, [unit])).map(unit => unit.id));
    return units.filter(unit => matches.has(unit.id) || unit.parentId != null && matches.has(unit.parentId)).map(unit => unit.id);
  }
  private async assignment(tx: PrismaService | Prisma.TransactionClient, id: number, date: string, actor: OperationalActor) {
    const task = await tx.fleetWorkAssignment.findUnique({ where: { id }, include: { schedules: { orderBy: { id: 'desc' } }, batch: true } });
    if (!task || actor.role === Role.DRIVER && task.driverEmployeeId !== this.driverEmployeeId(actor)) throw new NotFoundException('Không tìm thấy công việc được giao.');
    if (actor.role !== Role.DRIVER) await assertManagementUnitAccess(tx, actor, task.managementUnitId);
    return scheduledForDay(task, date);
  }
  async assignments(date: string, actor: OperationalActor) {
    reportDay(date);
    const start = new Date(`${date}T00:00:00+07:00`), end = new Date(start.getTime() + 86400000);
    const scope = actor.role === Role.DRIVER ? null : await scopedManagementUnitIds(this.db, actor);
    let tasks = await this.db.fleetWorkAssignment.findMany({ where: {
      schedules: { some: { reportable: true, startAt: { lt: end }, endAt: { gt: start } } }, ...(actor.role === Role.DRIVER ? { driverEmployeeId: this.driverEmployeeId(actor) } : scope ? { managementUnitId: { in: scope } } : {}),
    }, include: { vehicle: true, implement: true, schedules: { orderBy: { id: 'desc' } }, batch: { include: { plan: { select: { id: true, createdAt: true } } } }, dailyReports: { where: { reportDate: reportDay(date), ...(actor.role === Role.DRIVER ? { operatorEmployeeId: this.driverEmployeeId(actor) } : {}) }, select: { id: true, status: true } }, _count: { select: { dailyReports: { where: { reportDate: reportDay(date) } } } } }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }] });
    if (actor.role === Role.DRIVER) {
      const allowed = await Promise.all(tasks.map(task => this.reportUnitIds(this.db, task.managementUnitId, actor)));
      tasks = tasks.filter((task, index) => allowed[index].length > 0);
    }
    const driver = actor.role === Role.DRIVER;
    if (tasks.length) {
      const receipts = await this.db.operationalAuditLog.findMany({
        where: { entityType: 'WORK_ORDER', action: driverReceived, entityId: { in: tasks.map(task => task.id) } },
        select: { entityId: true, newValue: true },
      });
      const received = new Set(receipts.map(event => event.entityId + ':' + (event.newValue as Prisma.JsonObject)?.driverEmployeeId));
      tasks = tasks.filter(task => task.dailyReports.length || (!workStop(task.snapshotJson)?.beforeStart && received.has(task.id + ':' + task.driverEmployeeId)));
    }
    const [vehicles, progress, translations] = await Promise.all([
      withVehicleFuelQuotas(this.db, tasks.flatMap(task => task.vehicle ? [task.vehicle] : [])),
      driver ? this.assignedBatchProgress(tasks, date) : undefined,
      driver ? this.workTranslations(tasks.flatMap(task => task.batch ? [task.jobId, task.batch.jobId] : [task.jobId])) : undefined,
    ]);
    return tasks.map(({ vehicle, implement, dailyReports, ...task }) => {
      const asset = vehicle ? vehicles.find(row => row.id === vehicle.id)! : implement;
      return { ...withWorkCode(scheduledForDay(task, date)),
        ...(driver ? {
          diaryForDay: dailyReports[0] ?? null,
          jobTranslations: translations?.get(task.jobId),
          batchProgress: task.batch && progress?.has(task.batch.id) ? {
            ...progress.get(task.batch.id)!, jobTranslations: translations?.get(task.batch.jobId),
          } : null,
        } : {}),
        reportCountForDay: task._count.dailyReports, hasSubmittedReport: dailyReports?.some(row => ['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(row.status)) || false, fuelRates: { HOURS: fuelQuotaForMeter(asset, 'HOURS'), KM: fuelQuotaForMeter(asset, 'KM') } };
    });
  }

  private async workTranslations(jobIds: string[]) {
    const ids = [...new Set(jobIds)];
    const items = ids.length ? await this.db.catalogItem.findMany({
      where: { id: { in: ids } }, select: { id: true, metadataJson: true },
    }) : [];
    return new Map(items.map(item => {
      const metadata = item.metadataJson as Prisma.JsonObject | null;
      const en = typeof metadata?.nameEn === 'string' ? metadata.nameEn.trim() : '';
      const km = typeof metadata?.nameKm === 'string' ? metadata.nameKm.trim() : '';
      return [item.id, { en, km }] as const;
    }));
  }

  private async assignedBatchProgress(tasks: { batch: (Pick<FleetWorkBatch, 'id' | 'title' | 'startDate' | 'createdAt' | 'closedAt' | 'targetQuantity' | 'outputUnit'> & { plan: { id: number; createdAt: Date } | null }) | null }[], date: string) {
    const batches = new Map(tasks.flatMap(task => task.batch ? [[task.batch.id, task.batch] as const] : []));
    if (!batches.size) return new Map();
    const reports = await this.db.fleetDailyReport.findMany({
      where: {
        assignment: { batchId: { in: [...batches.keys()] } }, reportDate: { lte: reportDay(date) },
        OR: [{ status: 'ACCEPTED', confirmedById: { not: null } }, { status: 'SUBMITTED_ON_TIME' }],
      },
      select: { assignment: { select: { batchId: true } }, status: true, reportDate: true, valuesJson: true },
    });
    return new Map([...batches.values()].map(batch => {
      let acceptedQuantity = 0, pendingQuantity = 0;
      for (const row of reports) {
        if (row.assignment?.batchId !== batch.id) continue;
        const amount = Number((row.valuesJson as ReportValues).actualOutput ?? 0);
        if (row.status === 'ACCEPTED') acceptedQuantity += amount;
        else pendingQuantity += amount;
      }
      return [batch.id, {
        id: batch.id, displayCode: withFleetCode(batch).displayCode, title: batch.title,
        planCode: batch.plan ? withPlanCode(batch.plan).displayCode : null, closedAt: batch.closedAt,
        targetQuantity: batch.targetQuantity, outputUnit: batch.outputUnit, acceptedQuantity, pendingQuantity,
        ...workBatchProgress(batch.targetQuantity, acceptedQuantity),
      }] as const;
    }));
  }

  async assignmentInputs(id: number, date: string, actor: OperationalActor) {
    reportDay(date);
    const task = await this.assignment(this.db, id, date, actor);
    const assignedOther = workSupplementalKey(task.snapshotJson);
    const other = assignedOther ? parseWorkAssetKey(assignedOther) : null;
    const mainKey = `${task.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${task.vehicleId || task.implementId}`;
    const unit = await this.db.driverManagementUnit.findUnique({ where: { id: task.managementUnitId } });
    const dayStart = new Date(`${date}T00:00:00+07:00`), dayEnd = new Date(dayStart.getTime() + 86400000);
    const start = task.startAt > dayStart ? task.startAt : dayStart, end = task.endAt < dayEnd ? task.endAt : dayEnd;
    const unitIds = await this.reportUnitIds(this.db, unit.id, actor);
    if (!unitIds.length) throw new ForbiddenException('Công việc không thuộc xí nghiệp hiện tại của tài xế.');
    const [employees, vehicles, implementsForUnit] = await Promise.all([
      this.db.employeeRecord.findMany({ where: { complex: unit.complexCode, status: { in: ['Hoạt động', 'Đang làm việc'] }, ...diaryPersonnelRoleFilter },
        select: diaryPersonnelFields,
        orderBy: [{ fullName: 'asc' }, { empCode: 'asc' }] }),
      this.db.vehicle.findMany({ where: { AND: [await borrowingResourceScope(this.db, 'VEHICLE', unitIds, start, end, 'DAILY_REPORT', unit.complexCode), { OR: [...reportAssetGroupFilter.OR, ...(other?.type === 'VEHICLE' ? [{ id: other.id }] : [])] }] }, select: { ...groupDetails, id: true, code: true, name: true, vehicleTypeId: true, fuelQuotaRate: true, fuelQuotaUnit: true, catalogAttributes: true, importMetadata: true, complexCode: true }, orderBy: { code: 'asc' } }),
      this.db.agriculturalImplement.findMany({ where: { AND: [await borrowingResourceScope(this.db, 'IMPLEMENT', unitIds, start, end, 'DAILY_REPORT', unit.complexCode), { OR: [...reportAssetGroupFilter.OR, ...(other?.type === 'IMPLEMENT' ? [{ id: other.id }] : [])] }] }, select: { ...groupDetails, id: true, code: true, name: true, vehicleTypeId: true, catalogAttributes: true }, orderBy: { code: 'asc' } }),
    ]);
    const resolvedVehicles = await withVehicleFuelQuotas(this.db, vehicles);
    const candidates = [...resolvedVehicles.map(({ importMetadata, ...asset }) => ({ ...asset, type: 'VEHICLE' })), ...implementsForUnit.map(asset => ({ ...asset, type: 'IMPLEMENT' }))];
    const choices = candidates.map(({ assetGroup, vehicleType, ...asset }) => ({ group: groupOf({ assetGroup, vehicleType }), asset }));

    return {
      restPeriod: workRestPeriod((await this.db.catalogItem.findUnique({ where: { id: task.jobId }, select: { metadataJson: true } }))?.metadataJson),
      workFences: await workFenceChoices(this.db, vehicles.map(row => row.id)),
      teamLeaders: employees.filter(employee => reportLeaderMatches(employee, unit)).map(({ id, empCode, fullName }) => ({ id, empCode, fullName })),
      assets: choices.filter(({ group, asset }) => primaryGroups.includes(group) || `${asset.type}:${asset.id}` === mainKey && mainKey === assignedOther && otherWorkGroups.includes(group)).map(({ asset }) => ({ ...asset, technicalStandard: null, fuelRates: { HOURS: fuelQuotaForMeter(asset, 'HOURS'), KM: fuelQuotaForMeter(asset, 'KM') } })),
      supplementalAssets: choices.filter(({ group, asset }) => `${asset.type}:${asset.id}` !== mainKey && (group === supplementalGroup || `${asset.type}:${asset.id}` === assignedOther && otherWorkGroups.includes(group))).map(({ asset }) => asset),
    };
  }

  private async transaction<T>(body: (tx: Prisma.TransactionClient) => Promise<T>, timeout = 15000) {
    try { return await this.db.$transaction(body, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout }); }
    catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) throw new ConflictException('Báo cáo đã được lưu hoặc vừa thay đổi. Làm mới danh sách trước khi lưu lại.');
      throw error;
    }
  }
  private async accessible(tx: Prisma.TransactionClient, id: number, actor: OperationalActor, historicalRead = false) {
    const row = await tx.fleetDailyReport.findUnique({ where: { id }, include: people });
    if (!row) throw new NotFoundException('Không tìm thấy báo cáo ngày.');
    if (actor.role === Role.DRIVER) {
      if (!row.assignmentId || row.operatorEmployeeId !== this.driverEmployeeId(actor)) throw new NotFoundException('Không tìm thấy nhật ký của tài xế.');
    } else if (!historicalRead || !hasGlobalOperationalAccess(actor)) await assertManagementUnitAccess(tx, actor, row.managementUnitId);
    return row;
  }
  async get(id: number, actor: OperationalActor) {
    const row = await this.accessible(this.db, id, actor, true);
    const work = row.assignmentId ? await this.db.fleetWorkAssignment.findUnique({
      where: { id: row.assignmentId }, select: { id: true, createdAt: true, startAt: true, endAt: true, schedules: true, batch: { select: { plan: { select: { id: true, createdAt: true } } } } },
    }) : null;
    const plan = work?.batch?.plan;
    const planningRecord = plan ? withPlanCode(plan) : null;
    const driver = actor.role === Role.DRIVER;
    const [driverMayEdit, translations] = await Promise.all([
      driver ? this.driverMayEdit(this.db, row, actor.id) : undefined,
      driver ? this.workTranslations([row.jobId]) : undefined,
    ]);
    return { ...withDiaryCode(row), valuesJson: { ...(withDiaryUserNotes(row).valuesJson as ReportValues), ...this.scheduleHints(work, row.reportDate) },
      workCode: work ? withWorkCode(work).displayCode : null, planningRecord, driverMayEdit,
      jobTranslations: translations?.get(row.jobId) };
  }
  private async driverMayEdit(tx: Prisma.TransactionClient, row: FleetDailyReport, driverUserId: number) {
    if (row.status === 'DRAFT' || row.status === 'REVISION_REQUESTED') return true;
    if (row.status !== 'SUBMITTED_ON_TIME' || row.createdById !== driverUserId) return false;
    return !await this.hasReopenedDiary(tx, row);
  }

  private async hasReopenedDiary(tx: Prisma.TransactionClient, row: FleetDailyReport) {
    return !!(row.valuesJson as ReportValues).reviewedOnce || !!await tx.operationalAuditLog.findFirst({
      where: { action: 'FLEET_DAILY_REPORT_REOPEN', newValue: { path: '$.reportId', equals: row.id } },
      select: { id: true },
    });
  }

  private async audit(tx: Prisma.TransactionClient, row: FleetDailyReport, actor: OperationalActor, action: string, old?: FleetDailyReport, reason?: string) {
    await tx.operationalAuditLog.create({ data: { entityType: row.vehicleId ? OperationalEntityType.VEHICLE : OperationalEntityType.IMPLEMENT, entityId: row.vehicleId || row.implementId, actorId: actor.id, action: `FLEET_DAILY_REPORT_${action}`, oldValue: old ? snapshot(old) : Prisma.DbNull, newValue: snapshot(row), reason } });
  }
  async context(unitId: number | undefined, date: string, actor: OperationalActor, includeLocationChoices = false) {
    reportDay(date);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const units = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true, code: true, level: true, complexCode: true }, orderBy: { name: 'asc' } });
    const [jobs, downtimeJobs] = await Promise.all([
      this.db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, code: true, name: true, parentCode: true, parentName: true, metadataJson: true }, orderBy: { code: 'asc' } }),
      this.downtimeJobs(),
    ]);
    if (!unitId) return { units: mechanicalUnitOptions(units), jobs, downtimeJobs, assets: [], supplementalAssets: [], operators: [], operatorEmployees: [], workLocations: [], teamLeaders: [] };
    const unit = await assertManagementUnitAccess(this.db, actor, unitId);
    const start = new Date(`${date}T00:00:00+07:00`), end = new Date(start.getTime() + 86400000);
    const [vehicles, implementsForUnit, recent, locations, employees, workLocationChoices] = await Promise.all([
      this.db.vehicle.findMany({ where: { AND: [await borrowingResourceScope(this.db, 'VEHICLE', [unitId], start, end, 'DAILY_REPORT', unit.complexCode), reportAssetGroupFilter] }, select: { ...groupDetails, id: true, code: true, name: true, vehicleTypeId: true, fuelQuotaRate: true, fuelQuotaUnit: true, catalogAttributes:true, importMetadata:true, complexCode:true }, orderBy: { code: 'asc' } }),
      this.db.agriculturalImplement.findMany({ where: { AND: [await borrowingResourceScope(this.db, 'IMPLEMENT', [unitId], start, end, 'DAILY_REPORT', unit.complexCode), reportAssetGroupFilter] }, select: { ...groupDetails, id: true, code: true, name: true, vehicleTypeId: true, catalogAttributes:true }, orderBy: { code: 'asc' } }),
      this.db.fleetDailyReport.findMany({ where: { managementUnitId: unitId, reportDate: { lte: reportDay(date) } }, select: { valuesJson: true }, orderBy: [{ reportDate: 'desc' }, { id: 'desc' }], take: 200 }),
      this.db.operationalLocation.findMany({ where: { active: true, complexCode: unit.complexCode, OR: [{ enterpriseCode: unit.code }, { unitDepots: { some: { managementUnitId: unitId } } }] }, select: { name: true, address: true }, orderBy: { name: 'asc' } }),
      this.db.employeeRecord.findMany({ where: { complex: unit.complexCode, ...diaryPersonnelRoleFilter, status: { in: ['Hoạt động', 'Đang làm việc'] } },
        select: diaryPersonnelFields, orderBy: { fullName: 'asc' } }),
      includeLocationChoices ? unitLocationChoices(this.db, unitId) : undefined,
    ]);
    const values = recent.map(row => row.valuesJson as ReportValues);
    const operators = [...new Set(values.map(row => String(row.operatorName || '').trim()).filter(Boolean))];
    const workLocations = [...locations, ...[...new Set(values.map(row => String(row.workLocation || '').trim()).filter(Boolean))].filter(name => !locations.some(location => location.name === name)).map(name => ({ name, address: null }))];
    const option = ({ id, empCode, fullName }: (typeof employees)[number]) => ({ id, empCode, fullName });
    const teamLeaders = employees.filter(employee => reportLeaderMatches(employee, unit)).map(option);
    const operatorEmployees = employees.filter(employee => workDriverMatches(employee, [unit])).map(option);
    const resolvedVehicles=await withVehicleFuelQuotas(this.db,vehicles);
    const candidates = [...resolvedVehicles.map(({importMetadata,...asset}) => ({ ...asset, type: 'VEHICLE' })), ...implementsForUnit.map(asset => ({ ...asset, type: 'IMPLEMENT' }))];
    const choices = candidates.map(({ assetGroup, vehicleType, ...asset }) => ({ group: groupOf({ assetGroup, vehicleType }), asset }));
    return {
      units: mechanicalUnitOptions(units), jobs, downtimeJobs, operators, operatorEmployees, workLocations, workLocationChoices, teamLeaders, workFences: await workFenceChoices(this.db, vehicles.map(row => row.id)),
      assets: choices.filter(({ group }) => primaryGroups.includes(group)).map(({ asset }) => asset),
      supplementalAssets: choices.filter(({ group }) => group === supplementalGroup).map(({ asset }) => asset),
    };
  }
  private async where(query: DailyReportFilterDto, actor: OperationalActor): Promise<Prisma.FleetDailyReportWhereInput> {
    const date = reportPeriod(query);
    if (!DAILY_DIARY_WORKFLOW.staffDirectCompletion && query.status === 'AWAITING_ENTRY' && query.includeActivity !== '1') {
      throw new BadRequestException('Chờ nhập nhật ký chỉ áp dụng cho danh sách tổng hợp.');
    }
    const resource = query.assetKey ? assetResource(query.assetKey).where : {};
    if (actor.role === Role.DRIVER) return { ...resource, reportDate: date, operatorEmployeeId: this.driverEmployeeId(actor), assignmentId: query.assignmentId || { not: null }, ...(query.status ? { status: query.status as DailyReportStatus } : {}) };
    if (query.managementUnitId && !hasGlobalOperationalAccess(actor)) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const scope = await scopedManagementUnitIds(this.db, actor);
    return { ...resource, reportDate: date, managementUnitId: query.managementUnitId || (scope ? { in: scope } : undefined), ...(query.assignmentId ? { assignmentId: query.assignmentId } : query.linkedOnly ? { assignmentId: { not: null } } : {}), ...(query.status ? { status: DAILY_DIARY_WORKFLOW.staffDirectCompletion && query.status !== 'ACCEPTED' ? { in: ['DRAFT', 'SUBMITTED_ON_TIME', 'REVISION_REQUESTED'] as DailyReportStatus[] } : query.status as DailyReportStatus } : {}) };
  }
  async exportRows(query: DailyReportFilterDto, actor: OperationalActor) {
    if (query.includeActivity === '1' || query.status === 'LATE_ENTRY') return (await this.combined(query, actor, 'export')).items;
    const where = await this.where(query, actor);
    const rows = await this.db.$transaction(tx => tx.fleetDailyReport.findMany({ where, include: people, orderBy: { id: query.sortDirection ?? 'asc' } }), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return rows.map(withDiaryUserNotes);
  }
  async duplicates(query: DailyReportFilterDto, actor: OperationalActor) {
    const date = reportDay(query.date);
    if (!query.managementUnitId) throw new BadRequestException('Chọn đơn vị trước khi kiểm tra trùng báo cáo.');
    await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const rows = await this.db.fleetDailyReport.findMany({ where: { managementUnitId: query.managementUnitId, reportDate: date }, select: { id: true, vehicleId: true, implementId: true, valuesJson: true }, orderBy: { id: 'asc' } });
    return rows.map(row => ({ id: row.id, reportDate: query.date, assetKey: `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, operatorName: String((row.valuesJson as ReportValues).operatorName || ''), jobName: String((row.valuesJson as ReportValues).jobName || '') }));
  }
  async list(query: DailyReportFilterDto, actor: OperationalActor) {
    if (query.includeActivity === '1' || query.scheduledOnly === '1' || query.status === 'LATE_ENTRY') return this.combined(query, actor);
    const where = await this.where(query, actor);
    const [items, total] = await this.db.$transaction([
      this.db.fleetDailyReport.findMany({ where, include: people, orderBy: { id: query.sortDirection ?? 'asc' }, skip: (query.page - 1) * query.limit, take: query.limit }), this.db.fleetDailyReport.count({ where }),
    ]);
    const coded = await this.diaryCodes(this.db, items);
    if (actor.role !== Role.DRIVER) return { items: coded, total, page: query.page, limit: query.limit };
    const translations = await this.workTranslations(coded.map(row => row.jobId));
    const visible = await Promise.all(coded.map(async row => ({
      ...row, driverMayEdit: await this.driverMayEdit(this.db, row, actor.id), jobTranslations: translations.get(row.jobId),
    })));
    return { items: visible, total, page: query.page, limit: query.limit };
  }
  private scheduleHints(work: { startAt: Date; endAt: Date; schedules?: Array<{ startAt: Date; endAt: Date; reportable: boolean; active: boolean }> } | null | undefined, date: Date | string) {
    if (!work) return {};
    const day = typeof date === 'string' ? date.slice(0, 10) : date.toISOString().slice(0, 10);
    const window = workDayWindow(day);
    const slots = work.schedules?.filter(slot => slot.reportable && slot.startAt < window.end && slot.endAt > window.start) || [];
    const slot = slots.find(slot => slot.active) || slots[0] || work;
    return scheduledWorkTimes(slot.startAt, slot.endAt, day);
  }
  private async diaryCodes<T extends { id: number; createdAt: Date; assignmentId: number | null; reportDate: Date; valuesJson: unknown; clientRequestId?: string }>(db: Prisma.TransactionClient, items: T[]) {
    const ids = [...new Set(items.flatMap(row => row.assignmentId ?? []))];
    const works = ids.length ? await db.fleetWorkAssignment.findMany({
      where: { id: { in: ids } }, select: { id: true, createdAt: true, startAt: true, endAt: true, schedules: true, batch: { select: { plan: { select: { id: true, createdAt: true } } } } },
    }) : [];
    const byId = new Map(works.map(work => [work.id, work]));
    return items.map(row => {
      const work = row.assignmentId ? byId.get(row.assignmentId) : undefined;
      const plan = work?.batch?.plan;
      const planningRecord = plan ? withPlanCode(plan) : null;
      return { ...withDiaryCode(row), valuesJson: { ...(withDiaryUserNotes(row).valuesJson as ReportValues), ...this.scheduleHints(work, row.reportDate) },
        workCode: work ? withWorkCode(work).displayCode : null, planningRecord };
    });
  }

  async forPlan(id: number, actor: OperationalActor) {
    requireOperation(actor, 'dailyReports', 'view');
    const plan = await this.db.fleetWorkPlan.findUnique({ where: { id }, select: { id: true, title: true, createdAt: true, managementUnitId: true, extractionStatus: true, managementUnit: { select: { name: true } } } });
    if (plan?.extractionStatus !== 'READY') throw new NotFoundException('Không tìm thấy sổ nhật ký của kế hoạch.');
    await assertManagementUnitAccess(this.db, actor, plan.managementUnitId);
    const planningRecord = withPlanCode(plan);
    const items = await this.db.fleetDailyReport.findMany({
      where: { managementUnitId: plan.managementUnitId, assignment: { batch: { planId: id } } }, include: people,
      orderBy: [{ reportDate: 'desc' }, { id: 'desc' }],
    });
    return { plan: planningRecord, items: await this.diaryCodes(this.db, items) };

  }
  async pendingReview(actor: OperationalActor) {
    const allowed = (screen: string) => actor.role === Role.SUPER_ADMIN || !!actor.permissionGroup?.isActive &&
      permits(actor.permissionGroup.permissions, screen, 'view') &&
      (permits(actor.permissionGroup.permissions, screen, 'confirm') || permits(actor.permissionGroup.permissions, screen, 'cancel'));
    if (actor.role === Role.DRIVER || !allowed('dailyReports')) {
      throw new ForbiddenException('Chưa được cấp quyền xử lý nhật ký chờ duyệt.');
    }
    const scope = await scopedManagementUnitIds(this.db, actor);
    const where = { ...(scope ? { managementUnitId: { in: scope } } : {}), status: 'SUBMITTED_ON_TIME' as const };
    const [work, activity] = await Promise.all([
      this.db.fleetDailyReport.groupBy({ by: ['managementUnitId', 'reportDate'], where, _count: { _all: true }, _max: { submittedAt: true } }),
      allowed('vehicleDayReports') ? this.db.fleetVehicleDayReport.groupBy({ by: ['managementUnitId', 'reportDate'], where, _count: { _all: true }, _max: { submittedAt: true } }) : [],
    ]);
    const units = await this.db.driverManagementUnit.findMany({
      where: { id: { in: [...new Set([...work, ...activity].map(row => row.managementUnitId))] } },
      select: { id: true, name: true },
    });
    const unitNames = new Map(units.map(row => [row.id, row.name]));
    const groups = new Map<string, { date: string; unit: number; name: string; count: number; occurredAt: Date }>();
    for (const row of [...work, ...activity]) {
      const name = unitNames.get(row.managementUnitId);
      if (!name) continue;
      const date = row.reportDate.toISOString().slice(0, 10);
      const key = `${row.managementUnitId}:${date}`;
      const occurredAt = row._max.submittedAt ?? row.reportDate;
      const previous = groups.get(key);
      groups.set(key, { date, unit: row.managementUnitId, name, count: (previous?.count ?? 0) + row._count._all,
        occurredAt: previous && previous.occurredAt > occurredAt ? previous.occurredAt : occurredAt });
    }
    return { items: [...groups.entries()].map(([key, row]) => ({
      id: `DIARY_REVIEW:${key}`, sourceType: 'FLEET_DIARY_REVIEW', sourceId: key, category: 'SYSTEM', severity: 'INFO',
      title: `${row.count} dòng nhật ký chờ duyệt`, message: `${row.name} · Ngày ${row.date.split('-').reverse().join('/')}`,
      unit: row.name, occurredAt: row.occurredAt, createdAt: row.occurredAt,
      targetUrl: `/nhap-bao-cao-ngay?view=review&month=${row.date.slice(0, 7)}&day=${row.date}&unit=${row.unit}`,
    })) };
  }

  async scheduledBatch(query: DailyReportFilterDto, actor: OperationalActor) {
    requireOperation(actor, 'dailyReports', 'create');
    const [batch, downtimeJobs] = await Promise.all([
      this.combined({ ...query, scheduledOnly: '1', status: query.status === 'LATE_ENTRY' ? 'LATE_ENTRY' : 'AWAITING_ENTRY' }, actor, 'entry'),
      this.downtimeJobs(),
    ]);
    return { ...batch, downtimeJobs };
  }

  private downtimeJobs() {
    return this.db.catalogItem.findMany({
      where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', deletedUser: null, metadataJson: { path: '$.usage', equals: 'DOWNTIME' } },
      select: { id: true, code: true, name: true }, orderBy: { code: 'asc' },
    });
  }

  private async combined(query: DailyReportFilterDto, actor: OperationalActor, mode: 'list' | 'export' | 'entry' | 'reopen' = 'list') {
    const exporting = mode === 'export', forEntry = mode === 'entry', forReopen = mode === 'reopen';
    const unpaginated = exporting || forReopen;
    if (actor.role === Role.DRIVER || query.assignmentId || query.linkedOnly) throw new BadRequestException('Danh sách tổng hợp dùng cho đơn vị, không lọc riêng phân công.');
    await this.where(query, actor);
    const allowed = (screen: string, action: 'export' | 'view' | 'edit' = exporting ? 'export' : 'view') =>
      actor.role === Role.SUPER_ADMIN || actor.permissionGroup?.isActive && permits(actor.permissionGroup.permissions, screen, action);
    const work = allowed('dailyReports'), activity = actor.role === Role.SUPER_ADMIN || actor.permissionGroup?.isActive && permits(actor.permissionGroup.permissions, 'vehicleDayReports', 'view');
    if (!work && !activity) throw new ForbiddenException('Chưa được cấp quyền xem nhật ký.');
    const scope = await scopedManagementUnitIds(this.db, actor), period = reportPeriod(query);
    const hasHeaderScope = !!headerViewScope.getStore();
    const visibleUnitIds = hasHeaderScope || forReopen ? (await this.db.driverManagementUnit.findMany({
      where: { ...(scope ? { id: { in: scope } } : {}), ...(forReopen ? { status: 'ACTIVE' as const } : {}) }, select: { id: true },
    })).map(unit => unit.id) : scope;
    const clauses: Prisma.Sql[] = [];
    if (query.managementUnitId) clauses.push(Prisma.sql`managementUnitId = ${query.managementUnitId}`);
    if (visibleUnitIds && (!query.managementUnitId || hasHeaderScope || forReopen)) {
      clauses.push(visibleUnitIds.length ? Prisma.sql`managementUnitId IN (${Prisma.join(visibleUnitIds)})` : Prisma.sql`1 = 0`);
    }
    if (query.assetKey) { const resource = assetResource(query.assetKey); clauses.push(resource.kind === 'VEHICLE' ? Prisma.sql`vehicleId = ${resource.id}` : Prisma.sql`implementId = ${resource.id}`); }
    const filter = clauses.length ? Prisma.sql`AND ${Prisma.join(clauses, ' AND ')}` : Prisma.empty;
    const first = period instanceof Date ? period : period.gte;
    const last = period instanceof Date ? period : period.lte;
    const startAt = workDayWindow(first.toISOString().slice(0, 10)).start;
    const endAt = workDayWindow(last.toISOString().slice(0, 10)).end;
    const scheduledOnly = !exporting && query.scheduledOnly === '1';
    const includeScheduled = work && (query.includeScheduled === '1' || scheduledOnly || query.status === 'LATE_ENTRY') && !exporting;
    const includeSaved = forEntry && allowed('dailyReports', 'edit');
    const includeSavedActivity = forEntry && allowed('vehicleDayReports', 'edit');
    const pendingSaved = forEntry ? Prisma.sql`AND reportDate <= ${reportDay(fleetLocalDay())}
      AND status IN ('DRAFT', 'REVISION_REQUESTED'${DAILY_DIARY_WORKFLOW.staffDirectCompletion ? Prisma.sql`, 'SUBMITTED_ON_TIME'` : Prisma.empty})` : Prisma.empty;
    const includeUnfinished = query.includeUnfinished === '1' && !!query.fromDate;
    const codeMatch = (id: Prisma.Sql, created: Prisma.Sql, code: string | undefined, type: '0' | '1' | '2' | '3') => {
      if (!code?.trim()) return Prisma.empty;
      const value = fleetCodeFilter(code, type);
      return value.createdAt ? Prisma.sql`AND ${id} = ${value.id} AND ${created} >= ${value.createdAt.gte} AND ${created} < ${value.createdAt.lt}` : Prisma.sql`AND FALSE`;
    };
    const contains = (value: string | undefined, columns: Prisma.Sql[]) => value?.trim()
      ? Prisma.sql`AND (${Prisma.join(columns.map(column => Prisma.sql`LOCATE(LOWER(${value.trim()}), LOWER(${column})) > 0`), ' OR ')})` : Prisma.empty;
    const jsonText = (column: Prisma.Sql, ...keys: string[]) => keys.map(key => Prisma.sql`JSON_UNQUOTE(JSON_EXTRACT(${column}, ${'$.'.concat(key)}))`);
    const savedFields = (column: Prisma.Sql) => Prisma.sql`
      ${contains(query.asset, jsonText(column, 'equipmentCode', 'equipmentName', 'supplementalAssetCode', 'supplementalAssetName'))}
      ${contains(query.driver, jsonText(column, 'operatorName', 'operatorCode'))}
      ${contains(query.leader, jsonText(column, 'teamLeaderName'))}`;
    const planFilter = query.planCode?.trim() ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM fleet_work_batches b JOIN fleet_work_plans p ON p.id = b.planId WHERE b.id = w.batchId
      ${codeMatch(Prisma.sql`p.id`, Prisma.sql`p.createdAt`, query.planCode, '0')})` : Prisma.empty;
    const workCode = codeMatch(Prisma.sql`w.id`, Prisma.sql`w.createdAt`, query.workCode, '1');
    const savedWorkLink = query.planCode?.trim() || query.workCode?.trim() ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM fleet_work_assignments w WHERE w.id = d.assignmentId ${planFilter} ${workCode})` : Prisma.empty;
    const scheduledFilter = Prisma.sql`AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(w.snapshotJson, '$.workStop.beforeStart')), 'false') <> 'true'
      AND EXISTS (SELECT 1 FROM operational_audit_logs r WHERE r.entityType = 'WORK_ORDER'
        AND r.entityId = w.id AND r.action = ${driverReceived}
        AND JSON_EXTRACT(r.newValue, '$.driverEmployeeId') = w.driverEmployeeId)
      ${planFilter} ${workCode} ${contains(query.workTitle, [Prisma.sql`w.title`])}
      ${contains(query.asset, jsonText(Prisma.sql`w.snapshotJson`, 'assetCode', 'assetName', 'supplementalAssetCode', 'supplementalAssetName'))}
      ${contains(query.driver, jsonText(Prisma.sql`w.snapshotJson`, 'driverName', 'driverCode'))}
      ${contains(query.leader, jsonText(Prisma.sql`w.snapshotJson`, 'teamLeaderName'))}`;
    const scheduledDays = includeScheduled ? Prisma.sql`WITH RECURSIVE scheduled_days AS (
      SELECT a.id, a.createdAt,
        CAST(${includeUnfinished ? Prisma.sql`DATE(s.startAt + INTERVAL 7 HOUR)` : Prisma.sql`GREATEST(DATE(s.startAt + INTERVAL 7 HOUR), CAST(${first} AS DATE))`} AS DATE) AS reportDate,
        CAST(LEAST(DATE(s.endAt + INTERVAL 7 HOUR - INTERVAL 1 MICROSECOND), CAST(${last} AS DATE)) AS DATE) AS lastDate
      FROM fleet_work_schedules s
      JOIN (SELECT id, createdAt, batchId FROM fleet_work_assignments w WHERE TRUE ${filter} ${scheduledFilter}) a ON a.id = s.assignmentId
      LEFT JOIN fleet_work_batches b ON b.id = a.batchId
      LEFT JOIN fleet_work_plans p ON p.id = b.planId
      WHERE s.reportable = TRUE AND s.startAt < ${endAt} AND (${includeUnfinished} OR s.endAt > ${startAt})
        AND (b.planId IS NULL OR p.extractionStatus = 'READY')
        ${forEntry ? Prisma.sql`AND b.closedAt IS NULL` : Prisma.empty}
      UNION ALL
      SELECT id, createdAt, DATE_ADD(reportDate, INTERVAL 1 DAY), lastDate
      FROM scheduled_days WHERE reportDate < lastDate
    )` : Prisma.empty;
    const scheduledRows = includeScheduled ? Prisma.sql`UNION ALL
      SELECT DISTINCT s.id, s.createdAt, 'AWAITING_ENTRY', 'SCHEDULED', s.reportDate, 'AWAITING_ENTRY'
      FROM scheduled_days s WHERE ${!query.diaryCode?.trim()} AND (${!scheduledOnly} OR s.reportDate <= ${reportDay(fleetLocalDay())}) AND NOT EXISTS (
        SELECT 1 FROM fleet_daily_reports d WHERE d.assignmentId = s.id AND d.reportDate = s.reportDate
      )` : Prisma.empty;
    const savedStatus = DAILY_DIARY_WORKFLOW.staffDirectCompletion
      ? Prisma.sql`CASE WHEN status = 'ACCEPTED' THEN 'ACCEPTED' ELSE 'AWAITING_ENTRY' END`
      : includeScheduled || query.status === 'AWAITING_ENTRY'
      ? Prisma.sql`CASE WHEN status IN ('DRAFT', 'REVISION_REQUESTED') THEN 'AWAITING_ENTRY' ELSE status END`
      : Prisma.sql`status`;
    const direction = query.sortDirection === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const unfinishedBefore = includeUnfinished ? Prisma.sql`OR (reportDate < ${first} AND status <> 'ACCEPTED')` : Prisma.empty;
    const dateFilter = Prisma.sql`(reportDate BETWEEN ${first} AND ${last} ${unfinishedBefore}) ${filter}`;
    const savedWork = Prisma.sql`SELECT id, createdAt, ${savedStatus} AS status, 'WORK' AS kind, reportDate, d.status AS entryStatus
      FROM fleet_daily_reports d WHERE ${work && (!scheduledOnly || includeSaved)} AND ${dateFilter} ${savedWorkLink} ${pendingSaved}
      ${codeMatch(Prisma.sql`d.id`, Prisma.sql`d.createdAt`, query.diaryCode, '2')}
      ${contains(query.workTitle, jsonText(Prisma.sql`d.valuesJson`, 'assignmentTitle', 'jobName'))} ${savedFields(Prisma.sql`d.valuesJson`)}`;
    const union = forReopen ? savedWork : Prisma.sql`${savedWork}
      UNION ALL SELECT id, createdAt, ${savedStatus}, 'ACTIVITY', reportDate, v.status
      FROM fleet_vehicle_day_reports v WHERE ${activity && (!scheduledOnly || includeSavedActivity) && !query.planCode?.trim() && !query.workCode?.trim() && !query.workTitle?.trim()} AND ${dateFilter} ${pendingSaved}
      ${codeMatch(Prisma.sql`v.id`, Prisma.sql`v.createdAt`, query.diaryCode, '3')} ${savedFields(Prisma.sql`v.snapshotJson`)} ${scheduledRows}`;
    const lateEntry = Prisma.sql`entryStatus IN ('AWAITING_ENTRY', 'DRAFT', 'REVISION_REQUESTED') AND reportDate < ${reportDay(oldestFleetDay(undefined, 3))}`;
    const queryStatus = DAILY_DIARY_WORKFLOW.staffDirectCompletion && query.status && !['ACCEPTED', 'LATE_ENTRY'].includes(query.status)
      ? 'AWAITING_ENTRY' : query.status;
    const statusFilter = queryStatus === 'LATE_ENTRY' ? Prisma.sql`WHERE ${lateEntry}`
      : queryStatus ? Prisma.sql`WHERE status = ${queryStatus}` : Prisma.empty;
    return this.db.$transaction(async tx => {
      const counts = unpaginated ? [] : await tx.$queryRaw<Array<{ status: DailyReportStatus; total: bigint; late: bigint }>>(
        Prisma.sql`${scheduledDays} SELECT status, COUNT(*) AS total, SUM(CASE WHEN ${lateEntry} THEN 1 ELSE 0 END) AS late FROM (${union}) diary GROUP BY status`);
      const statusCounts = Object.fromEntries(counts.map(row => [row.status, Number(row.total)]));
      statusCounts.LATE_ENTRY = counts.reduce((total, row) => total + Number(row.late ?? 0), 0);
      const refs = await tx.$queryRaw<Array<{ id: number; kind: string; reportDate: Date }>>(
        Prisma.sql`${scheduledDays} SELECT id, kind, reportDate FROM (${union}) diary ${statusFilter}
          ORDER BY createdAt ${direction}, id ${direction}, kind ${direction}, reportDate ${direction}
          ${unpaginated ? Prisma.empty : Prisma.sql`LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`}`);
      const scheduledIds = refs.filter(row => row.kind === 'SCHEDULED').map(row => row.id);
      const [reports, days, assignments] = await Promise.all([
        tx.fleetDailyReport.findMany({ where: { id: { in: refs.filter(row => row.kind === 'WORK').map(row => row.id) } }, include: people }),
        tx.fleetVehicleDayReport.findMany({ where: { id: { in: refs.filter(row => row.kind === 'ACTIVITY').map(row => row.id) } }, include: { createdBy: people.createdBy, confirmedBy: people.confirmedBy } }),
        scheduledIds.length ? tx.fleetWorkAssignment.findMany({
          where: { id: { in: scheduledIds } },
          select: { id: true, createdAt: true, startAt: true, endAt: true, schedules: true, job: { select: { metadataJson: true } }, title: true, managementUnitId: true, workLocation: true, workLocationId: true, outputUnit: true, snapshotJson: true,
            version: true, jobId: true, vehicleId: true, implementId: true },
        }) : [],
      ]);
      const coded = await this.diaryCodes(tx, reports);
      const reportsById = new Map(coded.map(row => [row.id, row]));
      const assignmentsById = new Map(assignments.map(row => [row.id, row] as const));
      const needsLeader = (info: ReportValues) => !info.teamLeaderEmployeeId || isSampleReportLeader(info.teamLeaderName);
      const leaderUnits = forEntry ? await tx.driverManagementUnit.findMany({
        where: { id: { in: [...new Set([
          ...assignments.filter(row => needsLeader(row.snapshotJson as ReportValues)).map(row => row.managementUnitId),
          ...reports.filter(row => needsLeader(row.valuesJson as ReportValues)).map(row => row.managementUnitId),
        ])] } },
        select: { id: true, code: true, name: true, complexCode: true },
      }) : [];
      const [vehicles, implementsById, leaders] = forEntry && (assignments.length || leaderUnits.length) ? await Promise.all([
        tx.vehicle.findMany({ where: { id: { in: assignments.flatMap(row => row.vehicleId ? [row.vehicleId] : []) } },
          select: { id: true, code: true, complexCode: true, fuelQuotaRate: true, fuelQuotaUnit: true, importMetadata: true, catalogAttributes: true } })
          .then(async rows => new Map((await withVehicleFuelQuotas(tx, rows)).map(row => [row.id, row] as const))),
        tx.agriculturalImplement.findMany({ where: { id: { in: assignments.flatMap(row => row.implementId ? [row.implementId] : []) } },
          select: { id: true, catalogAttributes: true } }).then(rows => new Map(rows.map(row => [row.id, row] as const))),
        leaderUnits.length ? tx.employeeRecord.findMany({
          where: { complex: { in: [...new Set(leaderUnits.map(row => row.complexCode))] }, ...reportLeaderRoleFilter,
            status: { in: ['Hoạt động', 'Đang làm việc'] } },
          select: { id: true, fullName: true, position: true, status: true, complex: true, isFleetDriver: true, isTeamLeader: true, team: true, enterprise: true },
          orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        }) : [],
      ]) : [];
      const leadersByUnit = new Map(leaderUnits.map(unit => [unit.id, leaders?.filter(leader => reportLeaderMatches(leader, unit)).map(({ id, fullName }) => ({ id, fullName })) ?? []]));
      const items = refs.map(ref => {
        if (ref.kind === 'WORK') {
          const row = reportsById.get(ref.id)!;
          return forEntry ? { ...row, reportKind: 'WORK' as const, teamLeaders: leadersByUnit.get(row.managementUnitId) ?? [] } : row;
        }
        if (ref.kind === 'ACTIVITY') return withActivityCode(activityEntry(days.find(row => row.id === ref.id)!));
        const row = assignmentsById.get(ref.id)!;
        const info = row.snapshotJson as ReportValues;
        const asset = row.vehicleId ? vehicles?.get(row.vehicleId) : implementsById?.get(row.implementId!);
        const meterType = vehicleFuelMeter(asset);
        const times = this.scheduleHints(row, ref.reportDate);
        return {
          reportKind: 'SCHEDULED' as const, status: 'AWAITING_ENTRY' as const,
          id: row.id, assignmentId: row.id, managementUnitId: row.managementUnitId, reportDate: ref.reportDate,
          workCode: withWorkCode(row).displayCode,
          ...(forEntry ? { input: {
            assignmentVersion: row.version, jobId: row.jobId, vehicleId: row.vehicleId, implementId: row.implementId,
            teamLeaderEmployeeId: isSampleReportLeader(info.teamLeaderName) ? null : info.teamLeaderEmployeeId ?? null,
            meterType, fuelRates: { HOURS: fuelQuotaForMeter(asset, 'HOURS'), KM: fuelQuotaForMeter(asset, 'KM') },
            teamLeaders: leadersByUnit.get(row.managementUnitId) ?? [],
          } } : {}),
          valuesJson: {
            ...times, ...defaultDiaryHours(times.scheduledStartTime, times.scheduledEndTime, workRestPeriod(row.job?.metadataJson)), workDate: ref.reportDate, assignmentTitle: row.title, equipmentName: info.assetName, equipmentCode: info.assetCode, operatorName: info.driverName,
            unitName: info.unitName, teamLeaderName: info.teamLeaderName, workLocation: row.workLocation, workLocationId: row.workLocationId,
            jobCode: info.jobCode, jobName: info.jobName, outputUnit: row.outputUnit,
            supplementalAssetKey: info.supplementalAssetKey, supplementalAssetCode: info.supplementalAssetCode, supplementalAssetName: info.supplementalAssetName,
          },
        };
      });
      const total = unpaginated ? items.length : queryStatus ? statusCounts[queryStatus] ?? 0
        : counts.reduce((sum, row) => sum + Number(row.total), 0);
      return { items, total, statusCounts, page: query.page, limit: query.limit };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  createUnplanned(dto: CreateUnplannedDiaryDto, actor: OperationalActor) {
    this.requireUnplannedAccess(actor);
    return this.transaction(tx => this.saveUnplannedRow(tx, dto, actor));
  }

  createUnplannedBatch(items: CreateUnplannedDiaryDto[], actor: OperationalActor) {
    this.requireUnplannedAccess(actor);
    if (new Set(items.map(row => row?.work?.clientRequestId)).size !== items.length) throw new BadRequestException('Mỗi dòng báo cáo phải có mã yêu cầu riêng.');
    return this.transaction(async tx => {
      const rows = [];
      for (const [index, row] of items.entries()) {
        try { rows.push(await this.saveUnplannedRow(tx, row, actor)); }
        catch (error) {
          if (error instanceof HttpException) throw new HttpException(`Dòng ${index + 1}: ${error.message}`, error.getStatus());
          throw error;
        }
      }
      return rows;
    });
  }

  private requireUnplannedAccess(actor: OperationalActor) {
    requireOperation(actor, 'workAssignments', 'create');
    requireOperation(actor, 'dailyReports', 'create');
  }

  private async saveUnplannedRow(tx: Prisma.TransactionClient, dto: CreateUnplannedDiaryDto, actor: OperationalActor) {
    if (actor.role === Role.DRIVER || !dto?.work || !dto.report || !dto.work.teamLeaderEmployeeId || !dto.work.outputUnit?.trim() ||
        !['HOURS', 'KM'].includes(dto.report.meterType)) throw new BadRequestException('Nhập đủ phân công, đội trưởng, ĐVT và số liệu phát sinh.');
    if (dto.work.batchId || dto.work.continuationOfId || dto.work.expectedVersion) throw new BadRequestException('Công việc phát sinh không thuộc kế hoạch hoặc phân công cũ.');
    const reportDate = fleetLocalDay(dto.work.startAt);
    if (reportDate > fleetLocalDay()) throw new BadRequestException('Không nhập công việc phát sinh trong tương lai.');
    const existingWork = await tx.fleetWorkAssignment.findUnique({ where: { clientRequestId: dto.work.clientRequestId }, select: { id: true } });
    const work = await this.work!.saveRow(tx, { ...dto.work, plannedQuantity: null }, actor);
    const mainAssetKey = work.vehicleId ? 'VEHICLE:' + work.vehicleId : 'IMPLEMENT:' + work.implementId;
    const extraAssetKey = workSupplementalKey(work.snapshotJson);
    const input: SaveDailyReportDto = {
      ...dto.report, clientRequestId: work.clientRequestId, assignmentId: work.id, assignmentVersion: work.version,
      reportDate, managementUnitId: work.managementUnitId, vehicleId: work.vehicleId ?? undefined,
      implementId: work.implementId ?? undefined, jobId: work.jobId, operatorName: String((work.snapshotJson as ReportValues).driverName || ''),
      supplementalAssetKey: extraAssetKey && extraAssetKey !== mainAssetKey ? extraAssetKey : null,
      workLocation: work.workLocation, outputUnit: work.outputUnit ?? '', teamLeaderEmployeeId: dto.work.teamLeaderEmployeeId,
      submit: dto.report.submit ?? true,
    };
    const prior = await tx.fleetDailyReport.findUnique({ where: { clientRequestId: input.clientRequestId }, include: people });
    if (prior && !this.sameRequest(prior, input, actor)) throw new ConflictException('Yêu cầu phát sinh đã được dùng với nội dung khác.');
    const diary = prior || await this.saveRow(tx, input, actor, undefined, false, undefined, undefined, !existingWork);
    const coded = withWorkCode(work);
    return { work: coded, diary: { ...withDiaryCode(withDiaryUserNotes(diary)), workCode: coded.displayCode } };
  }

  async save(dto: SaveDailyReportDto, actor: OperationalActor, id?: number) {
    if (dto.activity && dto.activity !== 'WORKING') {
      requireOperation(actor, 'vehicleDayReports', id ? 'edit' : 'create');
      const day = await this.controls.saveDay({ ...dto, assetKey: `${dto.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${dto.vehicleId || dto.implementId}`, reason: dto.activityReason || '', activity: dto.activity }, actor, id);
      return withActivityCode(activityEntry(day));
    }
    return this.transaction(async tx => {
      if (!id) {
        const prior = await tx.fleetDailyReport.findUnique({ where: { clientRequestId: dto.clientRequestId }, include: people });
        if (prior) {
          await this.accessible(tx, prior.id, actor);
          if (!this.sameRequest(prior, dto, actor)) throw new ConflictException('Yêu cầu đã lưu với nội dung khác. Kiểm tra nhật ký trước khi tạo tiếp.');
          return (await this.diaryCodes(tx, [prior]))[0];
        }
      }
      const row = await this.saveRow(tx, dto, actor, id);
      return (await this.diaryCodes(tx, [row]))[0];
    });
  }
  private sameRequest(row: FleetDailyReport, input: ScheduledDiaryRowDto, actor: OperationalActor, importSource?: 'EXTERNAL_EXCEL') {
    const saved = row.valuesJson as ReportValues;
    if ((saved.importSource ?? (hasLegacyExcelNotes(saved) ? 'EXTERNAL_EXCEL' : undefined)) !== importSource) return false;
    if (row.createdById !== actor.id || row.version !== 1 || (row.assignmentId ?? null) !== (input.assignmentId ?? null) || row.managementUnitId !== input.managementUnitId || row.reportDate.toISOString().slice(0, 10) !== input.reportDate || row.vehicleId !== (input.vehicleId || null) || row.implementId !== (input.implementId || null) || row.jobId !== input.jobId || (saved.requestedMeterType ?? row.meterType) !== input.meterType || !matchesDiaryRequestStatus(row.status, input.submit)) return false;
    if (row.assignmentId && saved.assignmentVersion !== input.assignmentVersion) return false;
    if ((saved.downtimeSourceAssignmentId ?? null) !== (input.downtimeSourceAssignmentId ?? null)) return false;
    if (input.downtimeSourceAssignmentId && saved.downtimeSourceAssignmentVersion !== input.assignmentVersion) return false;
    if (!row.assignmentId && !input.downtimeSourceAssignmentId && (input.operatorEmployeeId ?? null) !== (row.operatorEmployeeId ?? null)) return false;
    if (importSource === 'EXTERNAL_EXCEL' && excelChoiceKey(String(saved.operatorName || '')) !== excelChoiceKey(input.operatorName)) return false;
    if (input.meterChangeId !== undefined && input.meterChangeId !== row.meterChangeId) return false;
    if (input.workLocationId && input.workLocationId !== saved.workLocationId) return false;
    if (input.workFenceId !== undefined && (input.workFenceId || null) !== (saved.workFenceId || null)) return false;
    if (saved.requestedFuelRate !== undefined && saved.requestedFuelRate !== (input.fuelRate ?? null)) return false;
    const fuelRate = saved.requestedFuelRate !== undefined ? saved.fuelRate as number | null
      : saved.technicalStandardId != null ? Number(saved.technicalStandardFuelRate) : input.fuelRate ?? saved.fuelRate as number | null;
    const values = markProxyEntry(reportValues({ ...input, meterType: row.meterType as SaveDailyReportDto['meterType'], actualHours: input.actualHours ?? saved.actualHours as number | null, idleHours: input.idleHours ?? saved.idleHours as number | null, ...(input.workStartTime === undefined && input.workEndTime === undefined ? { workStartTime: saved.workStartTime as string | null | undefined, workEndTime: saved.workEndTime as string | null | undefined } : {}), operatorName: row.operatorEmployeeId || row.assignmentId ? String(saved.operatorName) : input.operatorName, fuelRate }, saved), actor, saved, !!row.assignmentId && actor.role !== Role.DRIVER);
    if (values.notes === storedDiaryUserNotes(saved, row.clientRequestId)) values.notes = saved.notes;
    if (saved.technicalStandardFuelBasis === 'OUTPUT') values.standardFuel = values.actualOutput == null ? null : Math.round(Number(values.actualOutput) * Number(values.fuelRate) * 1e6) / 1e6;
    const linkedDriver = !!row.assignmentId && actor.role === Role.DRIVER;
    return (linkedDriver && input.teamLeaderEmployeeId === undefined || saved.teamLeaderEmployeeId === (input.teamLeaderEmployeeId || null))
      && (linkedDriver && input.supplementalAssetKey === undefined || (saved.supplementalAssetKey ?? null) === (input.supplementalAssetKey ?? null))
      && (input.revisionReason === undefined || saved.revisionReason === input.revisionReason.trim()) && Object.entries(values).every(([key, value]) => saved[key] === value);
  }
  private findAsset(tx: Prisma.TransactionClient, type: 'VEHICLE' | 'IMPLEMENT', id: number) {
    const query = { where: { id }, include: { vehicleType: groupDetails.vehicleType } };
    return type === 'VEHICLE' ? tx.vehicle.findUnique(query) : tx.agriculturalImplement.findUnique(query);
  }
  private async saveRow(tx: Prisma.TransactionClient, dto: ScheduledDiaryRowDto, actor: OperationalActor, id?: number, locked = false, correctionReason?: string, importSource?: 'EXTERNAL_EXCEL', createdTogether = false, locations = new Map<number, WorkLocationChoice[]>()) {
      if (!DAILY_DIARY_WORKFLOW.driverEntry && actor.role === Role.DRIVER) throw new ForbiddenException('Giai đoạn hiện tại nhật ký do đơn vị nhập.');
      const planner = diaryEntryDraftOnly(actor.permissionGroup?.code);
      if (planner) requireOperation(actor, 'dailyReports', id ? 'edit' : 'create');
      if (planner && dto.submit) throw new ForbiddenException('Kế hoạch lưu nháp. Trưởng Cơ giới hoàn thành nhật ký.');
      const directCompletion = DAILY_DIARY_WORKFLOW.staffDirectCompletion && actor.role !== Role.DRIVER;
      const correcting = correctionReason !== undefined;
      if (actor.role === Role.DRIVER && !dto.assignmentId) throw new ForbiddenException('Tài xế phải chọn công việc đã được giao.');
      if (dto.assignmentId) await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${dto.assignmentId} FOR UPDATE`;
      const old = id ? await this.accessible(tx, id, actor) : undefined;
      if (planner && old && !['DRAFT', 'REVISION_REQUESTED'].includes(old.status)) throw new ForbiddenException('Kế hoạch chỉ được sửa nhật ký nháp hoặc bị trả lại.');
      if (directCompletion && old?.status === 'SUBMITTED_ON_TIME' && await this.hasReopenedDiary(tx, old) && (actor.role !== Role.FARM_MANAGER || !['A01','A02','A03','A04','A06'].includes(actor.permissionGroup?.code ?? ''))) throw new ForbiddenException('Chỉ Trưởng Cơ giới XN được sửa số liệu nhật ký đã hoàn thành và mở sổ.');
      if (!correcting && old?.assignmentId && actor.role !== Role.DRIVER && actor.role !== Role.SUPER_ADMIN && !['A01','A02','A03','A04','A06'].includes(actor.permissionGroup?.code ?? '') && !planner && (old.valuesJson as ReportValues).entryMode !== 'ON_BEHALF') throw new ForbiddenException('Dùng chức năng Chỉnh sửa nhật ký với quyền Trưởng Cơ giới XN.');
      const replacingSubmission = old?.status === 'SUBMITTED_ON_TIME' && actor.role === Role.DRIVER && await this.driverMayEdit(tx, old, actor.id);
      const editableStatuses = correcting ? ['SUBMITTED_ON_TIME', 'REVISION_REQUESTED'] : directCompletion ? ['DRAFT', 'REVISION_REQUESTED', 'SUBMITTED_ON_TIME'] : ['DRAFT', 'REVISION_REQUESTED'];
      if (old && (old.version !== dto.expectedVersion || !editableStatuses.includes(old.status) && !replacingSubmission)) {
        throw new ConflictException('Báo cáo đã gửi/khóa hoặc đã có người sửa. Làm mới trước khi chỉnh sửa.');
      }
      if (old && (old.valuesJson as ReportValues)?.workshopCode) {
        throw new ConflictException('Dòng nghỉ được đồng bộ từ Quản lý sửa chữa. Cập nhật phiếu tại xưởng.');
      }
      if (replacingSubmission) dto = { ...dto, submit: true };
      if (old && (old.assignmentId ?? null) !== (dto.assignmentId ?? null)) throw new ConflictException('Không đổi hoặc bỏ công việc đã liên kết với nhật ký.');
      if (old?.assignmentId && (old.vehicleId !== (dto.vehicleId || null) || old.implementId !== (dto.implementId || null))) {
        if (actor.role !== Role.SUPER_ADMIN && !['A01','A02','A03','A04','A06'].includes(actor.permissionGroup?.code ?? '')) throw new ForbiddenException('Chỉ Trưởng cơ giới hoặc Admin được đổi xe trên nhật ký.');
        if (!this.work) throw new ConflictException('Chưa tải được phân công để đồng bộ xe.');
        await this.work.replaceDiaryAsset(tx, old.assignmentId, dto.vehicleId ? 'VEHICLE' : 'IMPLEMENT', dto.vehicleId || dto.implementId!, actor);
        dto = { ...dto, meterChangeId: null };
      }
      const date = reportDay(dto.reportDate);
      if (old && (old.assignmentId || actor.role === Role.DRIVER) && old.reportDate.getTime() !== date.getTime()) {
        throw new BadRequestException('Ngày làm việc phải giữ đúng nhật ký đã lập.');
      }
      assertDiaryDate(dto.reportDate);
      const assignment = dto.assignmentId ? await this.assignment(tx, dto.assignmentId, dto.reportDate, actor) : null;
      const source = dto.downtimeSourceAssignmentId ? await this.assignment(tx, dto.downtimeSourceAssignmentId, dto.reportDate, actor) : null;
      if (source && (source.managementUnitId !== dto.managementUnitId || source.vehicleId !== (dto.vehicleId || null) ||
        source.implementId !== (dto.implementId || null) || source.version !== dto.assignmentVersion))
        throw new ConflictException('Phân công gốc của dòng xe nghỉ vừa thay đổi. Hãy mở lại bảng nhật ký.');
      const basis = assignment ?? source;
      if (basis && !old && !createdTogether) {
        if (workStop(basis.snapshotJson)?.beforeStart) throw new ConflictException('Lịch đã dừng trước khi làm việc. Liên hệ điều phối để giao lại.');
        if (!await hasReceipt(tx, basis)) throw new ConflictException('Tài xế phải nhận việc hoặc được nhận hộ sau khi xác nhận qua điện thoại trước khi nhập nhật ký.');
      }
      if (!old && assignment && await tx.fleetDailyReport.count({ where: { assignmentId: assignment.id, reportDate: date } })) {
        throw new ConflictException('Công việc đã có nhật ký cho ngày này. Mở nhật ký đã lưu để tiếp tục.');
      }
      const assigned = basis?.snapshotJson as { driverName: string; unitName: string; assetCode: string; assetName: string; jobName: string; jobCode: string; supplementalAssetKey?: string; teamLeaderEmployeeId?: number; teamLeaderName?: string } | undefined;
      const prior = old?.valuesJson as ReportValues | undefined;
      const assignedKey = basis && `${basis.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${basis.vehicleId || basis.implementId}`;
      const assignedSupplemental = assigned?.supplementalAssetKey && assigned.supplementalAssetKey !== assignedKey ? assigned.supplementalAssetKey : null;
      const oldKey = old && `${old.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${old.vehicleId || old.implementId}`;
      const restoreAssignedAsset = old?.status === 'REVISION_REQUESTED' && !!oldKey && oldKey !== assignedKey && prior?.returnAssetKey === oldKey;
      const assignedLeader = isSampleReportLeader(assigned?.teamLeaderName) ? undefined : assigned?.teamLeaderEmployeeId;
      const priorLeader = isSampleReportLeader(prior?.teamLeaderName) ? undefined : prior?.teamLeaderEmployeeId;
      const lockedLeader = actor.role === Role.DRIVER && (priorLeader ?? assignedLeader);
      if (assignment) {
        if (!old && assignment.batch?.closedAt) throw new ConflictException('Đợt đã kết thúc; liên hệ Trưởng Cơ giới XN để mở lại trước khi nhập mới.');
        if (!old && dto.assignmentVersion !== assignment.version) throw new ConflictException('Phân công vừa thay đổi. Mở lại công việc trước khi nhập nhật ký.');
        if (assignment.managementUnitId !== dto.managementUnitId || assignment.jobId !== dto.jobId || assignment.outputUnit && assignment.outputUnit !== dto.outputUnit) throw new BadRequestException('Đơn vị, công việc và ĐVT phải đúng phân công đã chọn.');
        if (actor.role === Role.DRIVER) {
          const assetKey = `${dto.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${dto.vehicleId || dto.implementId}`;
          const lockedAsset = restoreAssignedAsset ? assignedKey : oldKey ?? assignedKey;
          const lockedExtra = old && !restoreAssignedAsset ? prior?.supplementalAssetKey ?? null : assignedSupplemental;
          if (assetKey !== lockedAsset || dto.supplementalAssetKey !== undefined && (dto.supplementalAssetKey || null) !== lockedExtra ||
              lockedLeader && dto.teamLeaderEmployeeId !== undefined && dto.teamLeaderEmployeeId !== lockedLeader) {
            throw new BadRequestException('Xe/MMTB, thiết bị bổ sung và đội trưởng phải đúng thông tin đã giao hoặc đã lưu trên nhật ký.');
          }
          dto = { ...dto, supplementalAssetKey: typeof lockedExtra === 'string' ? lockedExtra : null,
            ...(typeof lockedLeader === 'number' ? { teamLeaderEmployeeId: lockedLeader } : {}) };
        }
        dto = { ...dto, operatorName: assigned.driverName };
      }
      if (source) dto = { ...dto, operatorName: assigned.driverName, workLocation: source.workLocation };
      if (Number(!!dto.vehicleId) + Number(!!dto.implementId) !== 1) throw new BadRequestException('Chọn đúng một xe hoặc MMTB.');
      const type = dto.vehicleId ? 'VEHICLE' : 'IMPLEMENT', assetId = dto.vehicleId || dto.implementId!;
      const locks = new Map<string, { type: 'VEHICLE' | 'IMPLEMENT'; id: number }>();
      locks.set(`${type}:${assetId}`, { type, id: assetId });
      if (old) { const oldType = old.vehicleId ? 'VEHICLE' : 'IMPLEMENT', oldId = old.vehicleId || old.implementId!; locks.set(`${oldType}:${oldId}`, { type: oldType, id: oldId }); }
      if (!locked) for (const key of [...locks.keys()].sort()) { const lock = locks.get(key)!; await lockBorrowingAsset(tx, lock.type, lock.id); }
      const unit = actor.role === Role.DRIVER ? await tx.driverManagementUnit.findUnique({ where: { id: dto.managementUnitId } }) : await assertManagementUnitAccess(tx, actor, dto.managementUnitId);
      if (!unit || unit.status !== 'ACTIVE') throw new NotFoundException('Đơn vị thực hiện không còn hoạt động.');
      const operatorEmployeeId = basis?.driverEmployeeId ?? dto.operatorEmployeeId ?? old?.operatorEmployeeId ?? null;
      const externalExcel = importSource === 'EXTERNAL_EXCEL';
      const invalidExcelOperator = () => {
        const message = 'Chọn người vận hành hợp lệ trong đơn vị. Nếu chưa có hồ sơ, thêm nhân viên trước khi nhập lại.';
        return new BadRequestException({ message, fieldErrors: { operatorName: [message] } });
      };
      if (externalExcel && !operatorEmployeeId) throw invalidExcelOperator();
      let operatorCode: ReportValues['operatorCode'] = prior?.operatorCode ?? null;
      if (!basis && operatorEmployeeId) {
        if (old?.operatorEmployeeId === operatorEmployeeId && old.managementUnitId === unit.id) {
          dto = { ...dto, operatorName: String(prior?.operatorName || '') };
        } else {
          const employee = await tx.employeeRecord.findUnique({
            where: { id: operatorEmployeeId },
            select: { empCode: true, fullName: true, complex: true, position: true, isFleetDriver: true, status: true, team: true, enterprise: true, farm: true },
          });
          if (!employee || !workDriverMatches(employee, [unit])) {
            if (externalExcel) throw invalidExcelOperator();
            throw new BadRequestException('Chọn người vận hành đang làm việc thuộc đơn vị đã chọn.');
          }
          if (externalExcel && excelChoiceKey(employee.fullName) !== excelChoiceKey(dto.operatorName)) throw invalidExcelOperator();
          dto = { ...dto, operatorName: employee.fullName };
          operatorCode = employee.empCode;
        }
      }
      const asset = await this.findAsset(tx, type, assetId);
      if (!asset) throw new NotFoundException('Không tìm thấy xe/MMTB.');
      const sameAsset = old?.vehicleId === (dto.vehicleId || null) && old?.implementId === (dto.implementId || null);
      const sameContext = sameAsset && old?.managementUnitId === unit.id && old.reportDate.getTime() === date.getTime();
      const isPrimary = primaryGroups.includes(groupOf(asset));
      const isAssignedOther = basis && `${type}:${assetId}` === assignedKey && workSupplementalKey(basis.snapshotJson) === assignedKey && otherWorkGroups.includes(groupOf(asset));
      if (!sameContext && !isPrimary && !isAssignedOther) throw new BadRequestException('Chọn xe hoặc MMTB chính thuộc 3 nhóm đầu, hoặc tài sản Khác xe đúng phân công.');
      const dayStart = new Date(`${dto.reportDate}T00:00:00+07:00`), dayEnd = new Date(dayStart.getTime() + 86400000);
      const start = basis && basis.startAt > dayStart ? basis.startAt : dayStart, end = basis && basis.endAt < dayEnd ? basis.endAt : dayEnd;
      const resourceUnitIds = basis ? await this.reportUnitIds(tx, unit.id, actor) : [unit.id];
      if (!resourceUnitIds.length) throw new ForbiddenException('Xe/MMTB phải thuộc xí nghiệp hiện tại của tài xế.');
      await assertBorrowingResourceUse(tx, type, asset, resourceUnitIds, start, end, undefined, 'DAILY_REPORT');
      const job = await tx.catalogItem.findUnique({ where: { id: dto.jobId } });
      const usage = (job?.metadataJson as Prisma.JsonObject | null)?.usage;
      const downtime = usage === 'DOWNTIME' && !assignment && actor.role !== Role.DRIVER;
      if (!job || job.type !== 'DISPATCH_JOB_ITEM' || job.status !== 'HOAT_DONG' ||
        (source ? !downtime : !downtime && usage !== 'WORK')) {
        if (externalExcel) {
          const message = 'Chọn mã công việc đang hoạt động. Nếu chưa có mã, liên hệ A02/A03 để tạo mã.';
          throw new BadRequestException({ message, fieldErrors: { jobCode: [message] } });
        }
        throw new BadRequestException(source
          ? 'Chọn mã xe nghỉ đang hoạt động trong danh mục Công việc.' : 'Chọn mã đang hoạt động trong danh mục Công việc.');
      }
      if (downtime && (dto.meterStart != null || dto.meterEnd != null || dto.actualHours || dto.actualOutput))
        throw new BadRequestException('Dòng xe nghỉ chỉ ghi số giờ không hoạt động.');
      const keepLeader = old?.managementUnitId === unit.id && prior?.teamLeaderEmployeeId != null && (dto.teamLeaderEmployeeId === undefined || dto.teamLeaderEmployeeId === prior.teamLeaderEmployeeId);
      const leaderId = dto.teamLeaderEmployeeId === undefined && keepLeader ? Number(prior!.teamLeaderEmployeeId) : dto.teamLeaderEmployeeId;
      const leader = leaderId ? await tx.employeeRecord.findUnique({ where: { id: leaderId } }) : null;
      const fromAssignment = assignedLeader != null && leaderId === assignedLeader && !isSampleReportLeader(leader?.fullName);
      if (externalExcel && (!leader || !reportLeaderMatches(leader, unit))) {
        const message = 'Chọn đội trưởng hợp lệ trong đơn vị. Nếu chưa có hồ sơ, thêm nhân viên trước khi nhập lại.';
        throw new BadRequestException({ message, fieldErrors: { teamLeaderName: [message] } });
      }
      if (!fromAssignment && (!keepLeader || dto.submit) && leaderId && (!leader || !reportLeaderMatches(leader, unit))) throw new BadRequestException('Chọn nhân viên làm đội trưởng quản lý, đang làm việc và thuộc đơn vị đã chọn.');
      if (dto.submit && !leader && !fromAssignment) throw new BadRequestException('Chọn nhân viên làm đội trưởng quản lý trước khi gửi.');
      const supplementalAssetKey = dto.supplementalAssetKey === undefined ? sameContext ? String(prior?.supplementalAssetKey || '') : assignedSupplemental : dto.supplementalAssetKey;
      let supplemental: ReportValues = {};
      if (supplementalAssetKey) {
        if (sameContext && supplementalAssetKey === prior?.supplementalAssetKey) {
          supplemental = { supplementalAssetKey, supplementalAssetName: prior.supplementalAssetName, supplementalAssetCode: prior.supplementalAssetCode };
        } else {
          if (!isPrimary) throw new BadRequestException('Chọn xe hoặc MMTB chính thuộc 3 nhóm đầu trước khi thêm thiết bị bổ sung.');
          const [kind, key] = supplementalAssetKey.split(':');
          const supplementalType = kind === 'VEHICLE' ? 'VEHICLE' : 'IMPLEMENT';
          const equipmentId = Number(key);
          const equipment = equipmentId <= 2147483647 ? await this.findAsset(tx, supplementalType, equipmentId) : null;
          if (!equipment || !(groupOf(equipment) === supplementalGroup || supplementalAssetKey === assignedSupplemental && otherWorkGroups.includes(groupOf(equipment)))) {
            throw new BadRequestException('Chọn nhóm Thiết bị gắn/kéo theo xe hoặc tài sản Khác xe đúng phân công.');
          }
          await assertBorrowingResourceUse(tx, supplementalType, equipment, resourceUnitIds, start, end, undefined, 'DAILY_REPORT');
          supplemental = { supplementalAssetKey, supplementalAssetName: equipment.name, supplementalAssetCode: equipment.code };
        }
      }
      const quotaAsset = assignment && type === 'VEHICLE' ? (await withVehicleFuelQuotas(tx, [asset]))[0] : asset;
      const rateAsset = assignment ? quotaAsset : type === 'VEHICLE' ? resolveVehicleFuelQuota(asset) : asset;
      const requestedMeterType = dto.meterType;
      dto = { ...dto, meterType: old && sameAsset ? old.meterType as SaveDailyReportDto['meterType'] : vehicleFuelMeter(rateAsset, dto.meterType) };
      const rate = fuelQuotaForMeter(rateAsset, dto.meterType);
      const keepRate = id && sameAsset && old?.meterType === dto.meterType && dto.fuelRate === undefined && prior?.fuelRate != null && !restoreAssignedAsset;
      const fuelRate = downtime ? null : keepRate ? Number(prior.fuelRate) : !id || actor.role === Role.DRIVER ? rate ?? dto.fuelRate : dto.fuelRate ?? rate;
      const initialTimes = dailyWorkTimes({ ...this.scheduleHints(assignment, dto.reportDate), ...prior, ...(dto.workStartTime !== undefined || dto.workEndTime !== undefined ? { workStartTime: dto.workStartTime, workEndTime: dto.workEndTime } : {}) } as Parameters<typeof dailyWorkTimes>[0]);
      const rest = workRestPeriod(job.metadataJson);
      const stop = assignment && workStop(assignment.snapshotJson);
      if (stop && !stop.beforeStart && (!old || dto.workEndTime !== undefined && dto.workEndTime !== prior?.workEndTime)) {
        const end = initialTimes.workEndTime;
        if (!end || !(Date.parse(dto.reportDate + 'T' + end + '+07:00') <= Date.parse(stop.at)))
          throw new BadRequestException('Giờ kết thúc không được sau thời điểm dừng xe bảo dưỡng hoặc sửa chữa.');
      }
      const defaults = defaultDiaryHours(initialTimes.workStartTime, initialTimes.workEndTime, rest);
      const idleHours = dto.idleHours ?? (old || downtime ? prior?.idleHours as number | null : defaults.idleHours);
      const scheduleTotal = actualWorkHours(initialTimes.workStartTime, initialTimes.workEndTime, { ...rest, enabled: false });
      const actualHours = downtime ? null : dto.actualHours ?? (old && (dto.idleHours == null || dto.idleHours === prior?.idleHours) ? prior?.actualHours as number | null : scheduleTotal == null ? null : Math.max(0, Math.round((scheduleTotal - Number(idleHours || 0)) * 1e6) / 1e6));
      const computed = reportValues({ ...dto, actualHours, idleHours, fuelRate, workStartTime: dto.workStartTime === undefined ? initialTimes.workStartTime || null : dto.workStartTime, workEndTime: dto.workEndTime === undefined ? initialTimes.workEndTime || null : dto.workEndTime }, { ...(old ? { restStartTime: prior?.restStartTime ?? null, restEndTime: prior?.restEndTime ?? null } : { restStartTime: rest.start, restEndTime: rest.end }), ...supplemental, equipmentName: sameAsset ? prior!.equipmentName : asset.name, equipmentCode: sameAsset ? prior!.equipmentCode : asset.code,
        teamLeaderEmployeeId: keepLeader ? prior!.teamLeaderEmployeeId : fromAssignment ? assignedLeader : leader?.id || null, teamLeaderName: keepLeader ? prior!.teamLeaderName : fromAssignment ? assigned?.teamLeaderName || '' : leader?.fullName || '', unitName: old?.managementUnitId === unit.id ? prior!.unitName : unit.name,
        jobCode: old?.jobId === job.id ? prior!.jobCode : job.code, jobName: old?.jobId === job.id ? prior!.jobName : job.name });
      let values = correcting ? { ...computed } : markProxyEntry(computed, actor, prior, !!assignment && actor.role !== Role.DRIVER);
      values.notesEnteredByUser = 1;
      const notesImportSource = importSource ?? prior?.importSource ?? (prior && hasLegacyExcelNotes(prior) ? 'EXTERNAL_EXCEL' : undefined);
      if (notesImportSource) values.importSource = notesImportSource;
      if (downtime) Object.assign(values, { jobUsage: 'DOWNTIME', downtimeSourceAssignmentId: source?.id ?? prior?.downtimeSourceAssignmentId ?? null, downtimeSourceAssignmentVersion: source?.version ?? prior?.downtimeSourceAssignmentVersion ?? null });
      if (correcting && prior?.entryMode === 'ON_BEHALF') {
        const original = { id: Number(prior.proxyEnteredById), fullName: String(prior.proxyEnteredByName || '') };
        values = markProxyEntry(values, original, prior);
      }
      if (replacingSubmission && typeof values.actualOutput === 'number') values.reportedOutput = values.actualOutput;
      else if (typeof prior?.reportedOutput === 'number') values.reportedOutput = prior.reportedOutput;
      else if (correcting && typeof prior?.actualOutput === 'number') values.reportedOutput = prior.actualOutput;
      const editedFields = ['workStartTime', 'workEndTime', 'meterStart', 'meterEnd', 'actualOutput', 'receivedFuel', 'actualHours', 'idleHours', 'notes', 'workLocation'];
      if (old && (correcting || editedFields.some(key => values[key] !== (key === 'notes' ? storedDiaryUserNotes(prior!, old.clientRequestId) : prior?.[key] ?? null)))) {
        Object.assign(values, { lastEditorId: actor.id, lastEditorName: actor.fullName || null, lastEditedAt: new Date().toISOString() });
      } else if (prior?.lastEditorId) {
        Object.assign(values, { lastEditorId: prior.lastEditorId, lastEditorName: prior.lastEditorName, lastEditedAt: prior.lastEditedAt });
      }
      if (assignment) Object.assign(values, { workBatchId: prior?.workBatchId ?? assignment.batchId, workBatchTitle: prior?.workBatchTitle ?? assignment.batch?.title ?? '', assignmentTitle: prior?.assignmentTitle ?? assignment.title, assignmentVersion: prior?.assignmentVersion ?? assignment.version,
        operatorName: prior?.operatorName ?? assigned.driverName, unitName: prior?.unitName ?? assigned.unitName, assignmentAssetKey: prior?.assignmentAssetKey ?? `${assignment.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${assignment.vehicleId || assignment.implementId}`, assignmentEquipmentCode: prior?.assignmentEquipmentCode ?? assigned.assetCode, assignmentEquipmentName: prior?.assignmentEquipmentName ?? assigned.assetName, jobName: prior?.jobName ?? assigned.jobName, jobCode: prior?.jobCode ?? assigned.jobCode });
      if (assignment && old && !sameAsset) Object.assign(values, {
        assignmentVersion: assignment.version, assignmentAssetKey: assignedKey,
        assignmentEquipmentCode: assigned.assetCode, assignmentEquipmentName: assigned.assetName,
      });
      const contextResource = { vehicleId: dto.vehicleId || null, implementId: dto.implementId || null };
      const contextSnapshot = sameContext && old?.jobId === dto.jobId ? { productivityNorm: prior?.productivityNorm ?? null, productivityUnit: prior?.productivityUnit ?? null, productivitySource: prior?.productivitySource ?? null, capabilityJobIds: prior?.capabilityJobIds ?? null, purposeJobIds: prior?.purposeJobIds ?? null, allocationEvidenceId: prior?.allocationEvidenceId ?? null } : await workContextSnapshot(tx, asset, contextResource, unit.id, date);
      Object.assign(values, contextSnapshot);
      const fenceId = dto.workFenceId === undefined && sameContext ? String(prior?.workFenceId || '') : dto.workFenceId;
      Object.assign(values, sameContext && fenceId === prior?.workFenceId ? { workFenceId: prior.workFenceId, workFenceSnapshot: prior.workFenceSnapshot } : await workFenceSnapshot(tx, dto.vehicleId, fenceId));
      const profileNorm = profileProductivity(values.productivitySource);
      if (profileNorm) values.productivityNorm = profileNorm.unit.trim().toLocaleLowerCase('vi') === String(values.outputUnit || '').trim().toLocaleLowerCase('vi') ? profileNorm.norm : null;
      if (!assignment && operatorEmployeeId) values.operatorCode = operatorCode;
      values.meterType = dto.meterType;
      if (!old) values.requestedMeterType = requestedMeterType;
      else if (prior?.requestedMeterType !== undefined) values.requestedMeterType = prior.requestedMeterType;
      if (!old) values.requestedFuelRate = dto.fuelRate ?? null;
      else if (prior?.requestedFuelRate !== undefined) values.requestedFuelRate = prior.requestedFuelRate;
      if (!downtime) values = await this.standards.apply(tx, { complexCode: unit.complexCode, vehicleTypeId: asset.vehicleTypeId, jobId: job.id, reportDate: date, outputUnit: dto.outputUnit || '' }, values, sameContext && old?.jobId === dto.jobId ? prior : undefined);
      const epoch = await this.controls.meterEpoch(tx, { vehicleId: dto.vehicleId || null, implementId: dto.implementId || null }, dto.meterType, date, dto.meterChangeId, sameContext && old?.meterType === dto.meterType ? old.meterChangeId : undefined);
      values.meterChangeId = epoch.id;
      if (epoch.selected && values.meterStart != null && Number(values.meterStart) < epoch.selected.newReading) throw new BadRequestException('Đồng hồ bắt đầu nhỏ hơn chỉ số đồng hồ mới.');
      if (epoch.next && values.meterEnd != null && Number(values.meterEnd) > epoch.next.oldReading) throw new BadRequestException('Chỉ số cuối vượt chỉ số đồng hồ cũ tại lần thay; chọn đúng đồng hồ hoặc đối chiếu lại.');
      if (assignment || dto.revisionReason !== undefined || prior?.revisionReason != null) values.revisionReason = dto.revisionReason?.trim() ?? prior?.revisionReason ?? '';
      if (prior?.reviewedOnce) values.reviewedOnce = prior.reviewedOnce;
      if (prior?.returnReason != null) values.returnReason = prior.returnReason;
      if (prior?.returnAssetKey != null) values.returnAssetKey = prior.returnAssetKey;
      if (!directCompletion && !correcting && dto.submit && old?.status === 'REVISION_REQUESTED' && !String(values.revisionReason || '').trim()) throw new BadRequestException('Nhập lý do sửa trước khi gửi lại Trưởng Cơ giới XN.');
      if (assignment && dto.submit && values.fuelRate == null) throw new BadRequestException('Nhập định mức nhiên liệu trước khi gửi báo cáo.');
      if (dto.submit) assertReady(values);
      if (directCompletion && dto.submit && !downtime) {
        if (hoursOf({ valuesJson: values } as FleetDailyReport) <= 0) throw new BadRequestException('Nhật ký làm việc cần số giờ thực tế lớn hơn 0. Xe không hoạt động ghi ở Tình trạng xe-ngày.');
        await this.controls.assertWorking(tx, { vehicleId: dto.vehicleId || null, implementId: dto.implementId || null }, date);
      }
      const resource = type === 'VEHICLE' ? { vehicleId: assetId } : { implementId: assetId };
      const rows = await tx.fleetDailyReport.findMany({ where: { ...resource, reportDate: date, ...(id ? { id: { not: id } } : {}) }, select: { meterType: true, valuesJson: true } });
      assertDailyTotals(values, rows, dto.meterType, fuelQuotaForMeter(asset,'HOURS')!=null&&fuelQuotaForMeter(asset,'KM')!=null);
      for (const side of ['before', 'after'] as const) {
        const meter = side === 'before' ? values.meterStart : values.meterEnd;
        if (meter == null) continue;
        const conflict = await tx.fleetDailyReport.findFirst({ where: { ...resource, meterType: dto.meterType, meterChangeId: epoch.id, reportDate: side === 'before' ? { lt: date } : { gt: date }, valuesJson: side === 'before' ? { path: '$.meterEnd', gt: Number(meter) } : { path: '$.meterStart', lt: Number(meter) } } });
        if (conflict) throw new ConflictException('Đồng hồ không phù hợp báo cáo trước/sau của xe/MMTB. Kiểm tra lại chỉ số thực tế.');
      }
      if (externalExcel) {
        const workLocationId = await resolveWorkLocation(tx, actor, dto, 'Nhật ký Excel · ' + dto.reportDate);
        if (workLocationId) values.workLocationId = workLocationId;
      } else {
        // Preserve historical references only in their original unit and with the same label.
        const previous = old?.managementUnitId === unit.id && prior?.workLocation === values.workLocation ? prior.workLocationId : null;
        const inherited = basis?.workLocation?.trim() === values.workLocation ? basis.workLocationId : null;
        const reference = previous || inherited;
        if (reference && (!dto.workLocationId || dto.workLocationId === reference)) {
          values.workLocationId = reference;
        } else if (dto.workLocationId || actor.role !== Role.DRIVER) {
          if (!locations.has(unit.id)) locations.set(unit.id, await unitLocationChoices(tx, unit.id));
          const matches = matchingLocationChoices(locations.get(unit.id)!, locationKey(dto.workLocation));
          const selected = dto.workLocationId ? matches.find(place => place.id === dto.workLocationId) : matches.length === 1 ? matches[0] : undefined;
          if (dto.workLocationId && !selected) throw new BadRequestException('Vị trí không khớp tên hoặc không thuộc đơn vị đã chọn. Chọn lại vị trí.');
          if (!selected && matches.length > 1) throw new BadRequestException('Chọn Lô/Thửa thuộc trang trại tương ứng trong danh sách gợi ý.');
          if (selected) values.workLocationId = selected.id;
        }
      }
      const data = { meterChangeId: epoch.id, assignmentId: assignment?.id ?? null, operatorEmployeeId, reportDate: date, managementUnitId: unit.id, vehicleId: dto.vehicleId || null, implementId: dto.implementId || null, jobId: job.id, meterType: dto.meterType, valuesJson: values as Prisma.InputJsonObject, updatedById: actor.id, ...(dto.submit && !replacingSubmission && (!correcting || directCompletion || old?.status === 'REVISION_REQUESTED') ? { status: savedDiaryStatus(dto.submit), submittedAt: new Date(), ...(directCompletion ? { confirmedAt: new Date(), confirmedById: actor.id } : {}) } : {}) };
      if (old) {
        const updated = await tx.fleetDailyReport.updateMany({ where: { id, version: dto.expectedVersion }, data: { ...data, version: { increment: 1 } } });
        if (!updated.count) throw new ConflictException('Báo cáo vừa được người khác cập nhật.');
      }
      const row = old ? await tx.fleetDailyReport.findUniqueOrThrow({ where: { id }, include: people }) : await tx.fleetDailyReport.create({ data: { ...data, clientRequestId: dto.clientRequestId, createdById: actor.id }, include: people });
      await this.audit(tx, row, actor, correcting ? directCompletion ? 'CORRECT_AND_COMPLETE' : 'CORRECT' : replacingSubmission ? 'UPDATE_SUBMITTED' : `${old ? 'UPDATE' : 'CREATE'}${dto.submit ? directCompletion ? '_AND_COMPLETE' : '_AND_SUBMIT' : ''}`, old, (correcting ? correctionReason : dto.revisionReason?.trim()) || undefined);
      if (directCompletion && dto.submit) await this.exceptions?.queueDiaryChange(tx, row.managementUnitId, row.reportDate);
      return row;
  }
  async saveBatch(dto: SaveDailyReportBatchDto, actor: OperationalActor) {
    if (actor.role === Role.DRIVER) throw new ForbiddenException('Tài xế lưu từng dòng nhật ký cá nhân.');
    reportPeriod({ month: dto.month });
    if (!dto.rows?.length || (dto.importSource !== 'EXTERNAL_EXCEL' && dto.rows.length > 50)) throw new BadRequestException('Mỗi lượt lưu từ 1 đến 50 dòng.');
    if (new Set(dto.rows.map(row => row.clientRequestId)).size !== dto.rows.length) throw new BadRequestException('Các dòng phải có mã yêu cầu riêng.');
    if (dto.importSource === 'EXTERNAL_EXCEL' && dto.rows.some(row => row.assignmentId || row.submit || row.activity && row.activity !== 'WORKING'))
      throw new BadRequestException('Excel ngoài hệ thống chỉ lưu nháp nhật ký chưa liên kết phân công.');
    if (dto.rows.some(row => row.reportDate.slice(0, 7) !== dto.month || row.managementUnitId !== dto.rows[0].managementUnitId || !!row.submit !== !!dto.rows[0].submit || row.expectedVersion != null)) throw new BadRequestException('Các dòng phải thuộc cùng tháng, đơn vị và thao tác lưu mới.');
    return this.saveNewRows(dto.rows, actor, false, dto.importSource);
  }

  async saveScheduledBatch(rows: ScheduledDiaryRowDto[], actor: OperationalActor) {
    requireOperation(actor, 'dailyReports', 'create');
    if (actor.role === Role.DRIVER) throw new ForbiddenException('Nhật ký do đơn vị nhập.');
    if (!rows.length || rows.some(row => row.reportId ? !row.expectedVersion || !!row.downtimeSourceAssignmentId
      : Number(!!row.assignmentId) + Number(!!row.downtimeSourceAssignmentId) !== 1 || !row.assignmentVersion || row.expectedVersion != null || row.activity && row.activity !== 'WORKING'))
      throw new BadRequestException('Mỗi dòng phải có công việc đã giao hoặc nhật ký đang chờ nhập.');
    for (const row of rows.filter(row => row.reportId)) {
      requireOperation(actor, row.activity && row.activity !== 'WORKING' ? 'vehicleDayReports' : 'dailyReports', 'edit');
    }
    if (new Set(rows.map(row => row.clientRequestId)).size !== rows.length ||
      new Set(rows.map(row => row.reportId ? `${row.activity && row.activity !== 'WORKING' ? 'activity' : 'diary'}:${row.reportId}`
        : row.downtimeSourceAssignmentId ? `downtime:${row.vehicleId || 'I' + row.implementId}:${row.reportDate}:${row.jobId}`
        : `${row.assignmentId}:${row.reportDate}`)).size !== rows.length)
      throw new BadRequestException('Công việc và ngày làm việc bị lặp trong bảng.');
    const submit = !diaryEntryDraftOnly(actor.permissionGroup?.code);
    return this.saveNewRows(rows.map(row => ({ ...row, submit })), actor, true);
  }

  private saveNewRows(rows: ScheduledDiaryRowDto[], actor: OperationalActor, scheduled = false, importSource?: 'EXTERNAL_EXCEL') {
    const edits = scheduled && rows.some(row => row.reportId);
    const saveKey = edits ? createHash('sha256').update(JSON.stringify(rows.map(input => Object.entries(input).sort(([left], [right]) => left.localeCompare(right))))).digest('hex') : null;
    const { vehicleId, implementId } = rows[0];
    const receiptWhere = { entityType: vehicleId ? OperationalEntityType.VEHICLE : OperationalEntityType.IMPLEMENT,
      entityId: vehicleId || implementId, actorId: actor.id, action: 'FLEET_DAILY_BATCH_SAVE' };
    const activityRow = (row: ScheduledDiaryRowDto) => !!row.activity && row.activity !== 'WORKING';
    return this.transaction(async tx => {
      for (const unitId of new Set(rows.map(row => row.managementUnitId))) await assertManagementUnitAccess(tx, actor, unitId);
      if (rows.some(row => Number(!!row.vehicleId) + Number(!!row.implementId) !== 1)) throw new BadRequestException('Chọn đúng một xe hoặc MMTB trên mỗi dòng.');
      if (scheduled) {
        const ids = [...new Set(rows.map(row => row.assignmentId || row.downtimeSourceAssignmentId).filter((id): id is number => id != null))].sort((left, right) => left - right);
        if (ids.length) await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
      }
      const locks = rows.map(row => ({ type: row.vehicleId ? 'VEHICLE' as const : 'IMPLEMENT' as const, id: row.vehicleId || row.implementId! }));
      const unique = new Map(locks.map(lock => [`${lock.type}:${lock.id}`, lock]));
      for (const key of [...unique.keys()].sort()) { const lock = unique.get(key)!; await lockBorrowingAsset(tx, lock.type, lock.id); }
      if (saveKey) {
        const event = await tx.operationalAuditLog.findFirst({
          where: { ...receiptWhere, newValue: { path: '$.key', equals: saveKey } }, select: { newValue: true },
        });
        if (event) {
          const refs = (event.newValue as unknown as { rows: { id: number; activity: boolean }[] }).rows;
          const diaries = await tx.fleetDailyReport.findMany({ where: { id: { in: refs.filter(ref => !ref.activity).map(ref => ref.id) } }, include: people });
          const activities = await tx.fleetVehicleDayReport.findMany({ where: { id: { in: refs.filter(ref => ref.activity).map(ref => ref.id) } } });
          const coded = new Map((await this.diaryCodes(tx, diaries)).map(row => [row.id, row]));
          const days = new Map(activities.map(row => [row.id, row]));
          return refs.map((ref, index) => {
            const result = ref.activity ? days.get(ref.id) : coded.get(ref.id);
            if (!result || result.managementUnitId !== rows[index].managementUnitId) throw new ConflictException('Nhật ký đã thay đổi. Mở lại danh sách để kiểm tra.');
            return ref.activity ? withActivityCode(activityEntry(days.get(ref.id)!)) : coded.get(ref.id)!;
          });
        }
      }
      const workRows = rows.filter(row => !row.activity || row.activity === 'WORKING');
      const dayRows = rows.filter(activityRow);
      if (!scheduled && dayRows.length) requireOperation(actor, 'vehicleDayReports', 'create');
      if (!scheduled && workRows.length && dayRows.length) requireOperation(actor, 'dailyReports', 'create');
      const prior = await tx.fleetDailyReport.findMany({ where: { clientRequestId: { in: workRows.filter(row => !row.reportId).map(row => row.clientRequestId) } }, include: people });
      const priorDays = dayRows.some(row => !row.reportId) ? await tx.fleetVehicleDayReport.findMany({ where: { clientRequestId: { in: dayRows.filter(row => !row.reportId).map(row => row.clientRequestId) } } }) : [];
      if (priorDays.length) {
        const same = prior.length + priorDays.length === rows.length && workRows.every(input => { const row = prior.find(row => row.clientRequestId === input.clientRequestId); return row && this.sameRequest(row, input, actor); }) && dayRows.every(input => { const row = priorDays.find(row => row.clientRequestId === input.clientRequestId); return row && row.createdById === actor.id && row.version === 1 && row.managementUnitId === input.managementUnitId && row.reportDate.toISOString().slice(0, 10) === input.reportDate && row.vehicleId === (input.vehicleId || null) && row.implementId === (input.implementId || null) && row.activity === input.activity && row.reason === input.activityReason?.trim() && (row.snapshotJson as Prisma.JsonObject).receivedFuel === (input.receivedFuel ?? null) && ((row.snapshotJson as Prisma.JsonObject).lateEntryReason || '') === (input.lateEntryReason?.trim() || '') && row.status === (input.submit ? 'SUBMITTED_ON_TIME' : 'DRAFT'); });
        if (!same) throw new ConflictException('Yêu cầu đã lưu với nội dung khác. Kiểm tra danh sách trước khi tạo tiếp.');
        const coded = new Map((await this.diaryCodes(tx, prior)).map(row => [row.clientRequestId, row]));
        return rows.map(input => {
          const day = priorDays.find(row => row.clientRequestId === input.clientRequestId);
          return day ? withActivityCode(activityEntry(day)) : coded.get(input.clientRequestId)!;
        });
      }
      if (prior.length) {
        const byRequest = new Map(prior.map(row => [row.clientRequestId, row]));
        const same = prior.length === rows.length && rows.every(input => {
          const row = byRequest.get(input.clientRequestId);
          return !!row && this.sameRequest(row, input, actor, importSource);
        });
        if (!same) throw new ConflictException('Yêu cầu đã lưu với nội dung khác. Kiểm tra danh sách trước khi tạo tiếp.');
        return this.diaryCodes(tx, rows.map(input => byRequest.get(input.clientRequestId)!));
      }
      const locations = new Map<number, WorkLocationChoice[]>();
      const result: Array<FleetDailyReport | ReturnType<typeof activityEntry>> = [];
      for (const [index, input] of rows.entries()) {
        try {
          if (input.reportId && !activityRow(input)) {
            const old = await this.accessible(tx, input.reportId, actor);
            if (old.managementUnitId !== input.managementUnitId || old.vehicleId !== (input.vehicleId || null) ||
              old.implementId !== (input.implementId || null) || old.reportDate.toISOString().slice(0, 10) !== input.reportDate)
              throw new ConflictException('Ngày, đơn vị hoặc xe/MMTB của nhật ký vừa thay đổi.');
          }
          result.push(activityRow(input) ? activityEntry(await this.controls.saveDayRow(tx, { ...input,
            assetKey: `${input.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${input.vehicleId || input.implementId}`, activity: input.activity!, reason: input.activityReason || '',
          }, actor, input.reportId)) : await this.saveRow(tx, input, actor, input.reportId, true, undefined, importSource, false, locations));
        }
        catch (error) {
          if (!(error instanceof HttpException)) throw error;
          const detail = error.getResponse();
          throw new HttpException({
            ...(typeof detail === 'object' ? detail : {}),
            message: `Dòng ${index + 1}: ${error.message}`, line: index + 1,
          }, error.getStatus());
        }
      }
      const work = result.filter((row): row is FleetDailyReport => !('reportKind' in row));
      const coded = new Map((await this.diaryCodes(tx, work)).map(row => [row.id, row]));
      if (saveKey) await tx.operationalAuditLog.create({ data: { ...receiptWhere, newValue: { key: saveKey, rows: result.map((row, index) => ({ id: row.id, activity: activityRow(rows[index]) })) } } });
      return result.map(row => 'reportKind' in row ? withActivityCode(row) : coded.get(row.id)!);
    }, scheduled || importSource === 'EXTERNAL_EXCEL' ? 180000 : undefined);
  }
  async correct(id: number, dto: CorrectDailyReportDto, actor: OperationalActor) {
    requireOperation(actor, 'dailyReports', 'edit');
    if (actor.role !== Role.SUPER_ADMIN && (actor.role !== Role.FARM_MANAGER || !['A01','A02','A03','A04','A06'].includes(actor.permissionGroup?.code ?? ''))) {
      throw new ForbiddenException('Chỉ Trưởng cơ giới đúng phạm vi được chỉnh sửa nhật ký đã gửi.');
    }
    const reason = dto.reason?.trim() || '';
    return this.transaction(async tx => {
      const old = await this.accessible(tx, id, actor);
      if (actor.role === Role.SUPER_ADMIN && old.status === 'SUBMITTED_ON_TIME' && await this.hasReopenedDiary(tx, old)) {
        throw new ForbiddenException('Chỉ Trưởng Cơ giới XN được sửa số liệu nhật ký đã duyệt và mở sổ.');
      }
      const saved = old.valuesJson as ReportValues;
      const change = (key: 'meterStart' | 'meterEnd' | 'actualOutput' | 'receivedFuel' | 'actualHours' | 'idleHours') =>
        dto[key] ?? (saved[key] == null ? null : Number(saved[key]));
      const corrected = await this.saveRow(tx, {
        clientRequestId: old.clientRequestId, assignmentId: old.assignmentId ?? undefined, managementUnitId: old.managementUnitId,
        reportDate: old.reportDate.toISOString().slice(0, 10), vehicleId: dto.vehicleId ?? (dto.implementId ? undefined : old.vehicleId ?? undefined),
        implementId: dto.implementId ?? (dto.vehicleId ? undefined : old.implementId ?? undefined), meterChangeId: old.meterChangeId, jobId: old.jobId,
        meterType: dto.meterType ?? old.meterType as SaveDailyReportDto['meterType'],
        fuelRate: dto.fuelRate, operatorName: String(saved.operatorName || ''),
        workLocation: dto.workLocation ?? String(saved.workLocation || ''), workLocationId: dto.workLocationId, outputUnit: String(saved.outputUnit || ''),
        teamLeaderEmployeeId: dto.teamLeaderEmployeeId ?? (typeof saved.teamLeaderEmployeeId === 'number' ? saved.teamLeaderEmployeeId : undefined),
        lateEntryReason: dto.lateEntryReason ?? String(saved.lateEntryReason || ''), notes: dto.notes ?? storedDiaryUserNotes(saved, old.clientRequestId),
        meterStart: change('meterStart'), meterEnd: change('meterEnd'), actualOutput: change('actualOutput'),
        workStartTime: dto.workStartTime === undefined ? saved.workStartTime as string | null | undefined : dto.workStartTime, workEndTime: dto.workEndTime === undefined ? saved.workEndTime as string | null | undefined : dto.workEndTime,
        actualHours: dto.actualHours === undefined && dto.idleHours !== undefined && dto.idleHours !== saved.idleHours ? undefined : change('actualHours'), idleHours: change('idleHours'), receivedFuel: change('receivedFuel'),
        expectedVersion: dto.expectedVersion, submit: true,
      }, actor, id, false, reason);
      return (await this.diaryCodes(tx, [corrected]))[0];
    });
  }

  private requireReopenAccess(actor: OperationalActor) {
    requireOperation(actor, 'reportWindows', 'create');
    if (actor.role !== Role.SUPER_ADMIN && (actor.role !== Role.FARM_MANAGER || !['A01','A02','A03','A04','A06'].includes(actor.permissionGroup?.code ?? ''))) {
      throw new ForbiddenException('Chỉ Admin và A01–A04 được cấp quyền mới được mở sổ.');
    }
  }

  async reopen(id: number, dto: DailyReportTransitionDto, actor: OperationalActor) {
    this.requireReopenAccess(actor);
    if (!dto.reason?.trim()) throw new BadRequestException('Nhập lý do mở sổ.');
    return this.transition(id, 'reopen', dto, actor);
  }

  private async reopenSelection(db: PrismaService | Prisma.TransactionClient, ids: number[], actor: OperationalActor) {
    if (!ids.length || new Set(ids).size !== ids.length ||
        ids.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647)) {
      throw new BadRequestException('Chọn ít nhất một nhật ký, mỗi dòng một lần.');
    }
    const scope = await scopedManagementUnitIds(db, actor);
    const rows = await db.fleetDailyReport.findMany({
      where: { id: { in: ids }, managementUnit: { status: 'ACTIVE' }, ...(scope ? { managementUnitId: { in: scope } } : {}) },
      include: people,
    });
    if (rows.length !== ids.length) throw new NotFoundException('Có nhật ký không còn hoặc nằm ngoài phạm vi được cấp.');
    if (rows.some(row => row.status !== 'ACCEPTED')) throw new ConflictException('Chỉ mở sổ nhật ký đã hoàn thành. Kiểm tra lại các dòng đã chọn.');
    const byId = new Map(rows.map(row => [row.id, row]));
    return ids.map(id => byId.get(id)!);
  }

  async previewReopen(ids: number[], actor: OperationalActor) {
    this.requireReopenAccess(actor);
    requireOperation(actor, 'dailyReports', 'view');
    if (ids.length > dailyReopenLimit) throw new BadRequestException(`Tối đa ${dailyReopenLimit} nhật ký khi chọn theo ID.`);
    return this.diaryCodes(this.db, await this.reopenSelection(this.db, ids, actor));
  }

  async previewFilteredReopen(query: DailyReportFilterDto, actor: OperationalActor) {
    this.requireReopenAccess(actor);
    requireOperation(actor, 'dailyReports', 'view');
    const { items } = await this.combined({
      ...query, status: 'ACCEPTED', includeScheduled: undefined, scheduledOnly: undefined,
    }, actor, 'reopen');
    return items;
  }

  async reopenBatch(dto: DailyReopenBatchDto, actor: OperationalActor) {
    this.requireReopenAccess(actor);
    requireOperation(actor, 'dailyReports', 'view');
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestException('Nhập lý do mở sổ.');
    const ids = dto.rows.map(row => row.id);
    const versions = new Map(dto.rows.map(row => [row.id, row.version]));
    return this.transaction(async tx => {
      const records = await this.reopenSelection(tx, ids, actor);
      if (records.some(row => row.version !== versions.get(row.id))) {
        throw new ConflictException('Có nhật ký vừa thay đổi. Kiểm tra lại các dòng đã chọn.');
      }
      const assignments = [...new Set(records.flatMap(row => row.assignmentId ? [row.assignmentId] : []))].sort((a, b) => a - b);
      if (assignments.length) await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id IN (${Prisma.join(assignments)}) ORDER BY id FOR UPDATE`;
      const assets = [...new Set(records.map(row => row.vehicleId ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`))].sort();
      for (const asset of assets) {
        const { kind, id } = assetResource(asset);
        await lockBorrowingAsset(tx, kind, id);
      }
      const opened = new Map<number, FleetDailyReport>();
      const affected = new Map<string, FleetDailyReport>();
      for (const record of records.sort((a, b) => a.id - b.id)) {
        const row = await this.transitionRow(tx, record.id, 'reopen', { expectedVersion: versions.get(record.id)!, reason }, actor, record);
        opened.set(row.id, row);
        affected.set(`${row.managementUnitId}:${row.reportDate.toISOString()}`, row);
      }
      for (const row of affected.values()) await this.exceptions?.queueDiaryChange(tx, row.managementUnitId, row.reportDate);
      return this.diaryCodes(tx, ids.map(id => opened.get(id)!));
    }, 120000);
  }

  async transition(id: number, action: 'submit' | 'confirm' | 'reject' | 'reopen', dto: DailyReportTransitionDto, actor: OperationalActor) {
    if (diaryEntryDraftOnly(actor.permissionGroup?.code)) throw new ForbiddenException('Kế hoạch chỉ được nhập và lưu nháp nhật ký.');
    if (actor.role === Role.DRIVER && action !== 'submit') throw new ForbiddenException('Tài xế không được duyệt nhật ký.');
    if (action === 'reject') throw new ConflictException('Nhật ký công việc được chỉnh sửa bởi Trưởng Cơ giới XN.');
    return this.transaction(async tx => {
      const row = await this.transitionRow(tx, id, action, dto, actor);
      if (action !== 'submit') await this.exceptions?.queueDiaryChange(tx, row.managementUnitId, row.reportDate);
      return (await this.diaryCodes(tx, [row]))[0];
    });
  }
  async transitionBatch(dto: BulkDailyTransitionDto, actor: OperationalActor) {
    if (diaryEntryDraftOnly(actor.permissionGroup?.code)) throw new ForbiddenException('Kế hoạch chỉ được nhập và lưu nháp nhật ký.');
    if (actor.role === Role.DRIVER) throw new ForbiddenException('Tài xế không được duyệt nhật ký.');
    const activityRows = dto.activityRows || [];
    if (!dto.rows.length && !activityRows.length || dto.rows.length + activityRows.length > 200 || new Set(dto.rows.map(row => row.id)).size !== dto.rows.length || new Set(activityRows.map(row => row.id)).size !== activityRows.length) throw new BadRequestException('Chọn từ 1 đến 200 dòng, mỗi dòng một lần.');
    if (dto.action === 'reject' && dto.rows.length) throw new ConflictException('Nhật ký công việc được chỉnh sửa bởi Trưởng Cơ giới XN.');
    if (activityRows.length) requireOperation(actor, 'vehicleDayReports', dto.action === 'confirm' ? 'confirm' : 'cancel');
    const result = await this.transaction(async tx => {
      await assertManagementUnitAccess(tx, actor, dto.managementUnitId);
      const rows = await tx.fleetDailyReport.findMany({ where: { id: { in: dto.rows.map(row => row.id) }, managementUnitId: dto.managementUnitId, reportDate: reportDay(dto.reportDate) }, orderBy: [{ vehicleId: 'asc' }, { implementId: 'asc' }, { id: 'asc' }] });
      if (rows.length !== dto.rows.length) throw new ForbiddenException('Có dòng ngoài ngày/đơn vị đã chọn.');
      const activities = await tx.fleetVehicleDayReport.findMany({ where: { id: { in: activityRows.map(row => row.id) }, managementUnitId: dto.managementUnitId, reportDate: reportDay(dto.reportDate) }, orderBy: { assetKey: 'asc' } });
      if (activities.length !== activityRows.length) throw new ForbiddenException('Có tình trạng xe ngoài ngày/đơn vị đã chọn.');
      const result = [];
      for (const row of rows) result.push({ ...await this.transitionRow(tx, row.id, 'confirm', { expectedVersion: dto.rows.find(input => input.id === row.id).version, reason: dto.reason }, actor), reportKind: 'WORK' });
      for (const row of activities) result.push({ ...await this.controls.transitionDayRow(tx, row.id, { expectedVersion: activityRows.find(input => input.id === row.id).version, action: dto.action, reason: dto.reason }, actor), reportKind: 'ACTIVITY' });
      await this.exceptions?.queueDiaryChange(tx, dto.managementUnitId, reportDay(dto.reportDate));
      return result;
    });
    return result;
  }
  private async assertDiaryTransitionBasis(tx: Prisma.TransactionClient, row: FleetDailyReport, actor: OperationalActor) {
    const unit = await tx.driverManagementUnit.findUnique({ where: { id: row.managementUnitId } });
    if (!unit || !requiresDiaryAllocation(unit.complexCode)) return;
    const date = row.reportDate.toISOString().slice(0, 10);
    const task = row.assignmentId ? await this.assignment(tx, row.assignmentId, date, actor) : null;
    const unitIds = task ? await this.reportUnitIds(tx, task.managementUnitId, actor) : [unit.id];
    const dayStart = new Date(`${date}T00:00:00+07:00`), dayEnd = new Date(+dayStart + 86400000);
    const start = task && task.startAt > dayStart ? task.startAt : dayStart;
    const end = task && task.endAt < dayEnd ? task.endAt : dayEnd;
    const kind = row.vehicleId ? 'VEHICLE' : 'IMPLEMENT', asset = await this.findAsset(tx, kind, row.vehicleId || row.implementId!);
    if (!asset) throw new NotFoundException('Không tìm thấy xe/MMTB.');
    await assertBorrowingResourceUse(tx, kind, asset, unitIds, start, end, undefined, 'DAILY_REPORT');
    const extra = workSupplementalKey(row.valuesJson);
    if (extra) {
      const resource = parseWorkAssetKey(extra);
      const supplemental = await this.findAsset(tx, resource.type, resource.id);
      if (!supplemental) throw new NotFoundException('Không tìm thấy thiết bị bổ sung.');
      await assertBorrowingResourceUse(tx, resource.type, supplemental, unitIds, start, end, undefined, 'DAILY_REPORT');
    }
  }

  private async transitionRow(tx: Prisma.TransactionClient, id: number, action: 'submit' | 'confirm' | 'reopen', dto: DailyReportTransitionDto, actor: OperationalActor, lockedRow?: FleetDailyReport) {
      if (!DAILY_DIARY_WORKFLOW.driverEntry && actor.role === Role.DRIVER) throw new ForbiddenException('Giai đoạn hiện tại nhật ký do đơn vị nhập.');
      const directCompletion = DAILY_DIARY_WORKFLOW.staffDirectCompletion && action !== 'reopen';
      const old = lockedRow ?? await this.accessible(tx, id, actor);
      if (!lockedRow) {
        if (old.assignmentId) await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${old.assignmentId} FOR UPDATE`;
        await lockBorrowingAsset(tx, old.vehicleId ? 'VEHICLE' : 'IMPLEMENT', old.vehicleId || old.implementId!);
      }
      assertDiaryDate(old.reportDate.toISOString().slice(0, 10));
      if (old.version !== dto.expectedVersion) throw new ConflictException('Báo cáo vừa thay đổi. Làm mới trước khi xử lý.');
      const allowed = directCompletion ? ['DRAFT', 'REVISION_REQUESTED', 'SUBMITTED_ON_TIME'] : action === 'submit' ? ['DRAFT', 'REVISION_REQUESTED'] : action === 'reopen' ? ['ACCEPTED'] : ['SUBMITTED_ON_TIME'];
      if (!allowed.includes(old.status)) throw new ConflictException('Trạng thái báo cáo không cho phép thao tác này.');
      if (action !== 'reopen') await this.assertDiaryTransitionBasis(tx, old, actor);
      const values = old.valuesJson as ReportValues;
      if ((action === 'confirm' || directCompletion) && values.jobUsage !== 'DOWNTIME') {
        if (hoursOf(old) <= 0) throw new BadRequestException('Nhật ký làm việc cần số giờ thực tế lớn hơn 0. Xe không hoạt động ghi ở Tình trạng xe-ngày.');
        await this.controls.assertWorking(tx, { vehicleId: old.vehicleId, implementId: old.implementId }, old.reportDate);
      }
      if (action === 'submit' || directCompletion) {
        assertReady(values);
        const leaderId = Number(values.teamLeaderEmployeeId);
        const leader = leaderId ? await tx.employeeRecord.findUnique({ where: { id: leaderId } }) : null;
        if (old.assignmentId) {
          const date = old.reportDate.toISOString().slice(0, 10), task = await this.assignment(tx, old.assignmentId, date, actor);
          const unitIds = await this.reportUnitIds(tx, task.managementUnitId, actor);
          if (!unitIds.length) throw new ForbiddenException('Xe/MMTB phải thuộc xí nghiệp hiện tại của tài xế.');
          const kind = old.vehicleId ? 'VEHICLE' : 'IMPLEMENT', asset = await this.findAsset(tx, kind, old.vehicleId || old.implementId);
          const dayStart = new Date(`${date}T00:00:00+07:00`), dayEnd = new Date(dayStart.getTime() + 86400000);
          await assertBorrowingResourceUse(tx, kind, asset, unitIds, task.startAt > dayStart ? task.startAt : dayStart, task.endAt < dayEnd ? task.endAt : dayEnd, undefined, 'DAILY_REPORT');
          if ((old.valuesJson as ReportValues).fuelRate == null) throw new BadRequestException('Nhập định mức nhiên liệu trước khi gửi báo cáo.');
        }
        const unit = actor.role === Role.DRIVER ? await tx.driverManagementUnit.findUnique({ where: { id: old.managementUnitId } }) : await assertManagementUnitAccess(tx, actor, old.managementUnitId);
        if (!leader || !reportLeaderMatches(leader, unit)) throw new BadRequestException('Chọn nhân viên làm đội trưởng quản lý trong đơn vị trước khi gửi.');
      }
      const reason = dto.reason?.trim();
      const revisionReason = dto.reason?.trim() || String(values.revisionReason || '').trim();
      if (!directCompletion && action === 'submit' && old.status === 'REVISION_REQUESTED' && !revisionReason) throw new BadRequestException('Nhập lý do sửa trước khi gửi lại Trưởng Cơ giới XN.');
      const status = action === 'confirm' || directCompletion ? 'ACCEPTED' : 'SUBMITTED_ON_TIME';
      const changed = await tx.fleetDailyReport.updateMany({ where: { id, version: old.version }, data: { status, version: { increment: 1 }, updatedById: actor.id,
        ...(action === 'reopen' ? { valuesJson: { ...values, reviewedOnce: 1 } as Prisma.InputJsonObject } :
          action === 'submit' && old.status === 'REVISION_REQUESTED' ? { valuesJson: { ...values, revisionReason } as Prisma.InputJsonObject } : {}),
        ...(directCompletion ? { submittedAt: old.submittedAt || new Date(), confirmedAt: new Date(), confirmedById: actor.id } : action === 'submit' ? { submittedAt: new Date() } : action === 'confirm' ? { confirmedAt: new Date(), confirmedById: actor.id } : { confirmedAt: null, confirmedById: null }) } });
      if (!changed.count) throw new ConflictException('Báo cáo vừa thay đổi.');
      const row = await tx.fleetDailyReport.findUniqueOrThrow({ where: { id }, include: people });
      await this.audit(tx, row, actor, directCompletion ? 'COMPLETE' : action.toUpperCase(), old, reason);
      return row;
  }
  async history(id: number, actor: OperationalActor) {
    await this.accessible(this.db, id, actor, true);
    return this.db.operationalAuditLog.findMany({ where: { action: { startsWith: 'FLEET_DAILY_REPORT_' }, newValue: { path: '$.reportId', equals: id } }, select: { id: true, action: true, createdAt: true, reason: true, oldValue: true, newValue: true, actor: { select: { fullName: true } } }, orderBy: { id: 'desc' } });
  }
}
