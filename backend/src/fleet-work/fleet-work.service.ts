import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { fleetLocalDay, oldestFleetDay, withPlanCode, withWorkCode, withDiaryCode, workBackdateDays } from '../common/utils/fleet-record-code';
import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { FleetWorkAssignment, Prisma, VehicleStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, resourceManagementUnitIds, scopedManagementUnitIds } from '../common/utils/management-scope';
import { assertBorrowingResourceUse, borrowingResourceScope, lockBorrowingAsset } from '../common/utils/fleet-borrowing';
import { employeeIsDriver, employed } from '../common/utils/unit-personnel';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { reportLeaderMatches } from '../daily-reports/report-leaders';
import { FleetWorkFilterDto, SaveFleetWorkDto, SaveFleetWorkDayDto } from './fleet-work.dto';
import { workDisplayStatus, workStatusFields } from './fleet-work-status';
import { attachedWorkGroup, otherWorkGroups, parseWorkAssetKey, primaryWorkGroups, workAssetGroup, workAssetWhere, workSupplementalKey } from './fleet-work-assets';

export const workPeople = { createdBy: { select: { fullName: true } }, updatedBy: { select: { fullName: true } } };
const employeeFields = { id: true, empCode: true, fullName: true, position: true, status: true, complex: true, enterprise: true, team: true, farm: true, isTeamLeader: true } as const;
const assetFields = { id: true, code: true, name: true, managementUnitId: true, assignedUnitCode: true, status: true, assetGroup: true, vehicleType: { select: { assetGroup: true, allowedWorkItems: { select: { id: true } } } } } as const;
const readyWorkStatuses: VehicleStatus[] = ['CHO_PHAN_CONG', 'HOAT_DONG'];
const canAssignWorkAsset = (type: 'VEHICLE' | 'IMPLEMENT', asset: { assignedUnitCode: string | null; status: VehicleStatus }) =>
  !isLiquidatedAssignedUnit(asset.assignedUnitCode) && (type === 'VEHICLE' || readyWorkStatuses.includes(asset.status));
const key = (value?: string | null) => (value || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');

export function workDriverMatches(employee: { position?: string | null; status: string; complex?: string | null; enterprise?: string | null; team?: string | null; farm?: string | null }, units: Array<{ complexCode: string; code: string; name: string }>) {
  return employeeIsDriver(employee.position) && employed(employee.status) && units.some(unit => employee.complex === unit.complexCode &&
    [employee.enterprise, employee.team, employee.farm].some(value => (value || '').split(' · ').some(name => [key(unit.code), key(unit.name)].includes(key(name)))));
}
export function workPeriod(query: { startAt: string; endAt: string }) {
  const startAt = new Date(query.startAt), endAt = new Date(query.endAt);
  if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || startAt >= endAt) throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu.');
  return { startAt, endAt };
}
export function dailyWorkPeriod(query: { startAt: string; endAt: string }) {
  const period = workPeriod(query);
  const day = (time: number) => new Date(time + 7 * 3600000).toISOString().slice(0, 10);
  if (day(+period.startAt) !== day(+period.endAt - 1)) throw new BadRequestException('Chỉ giao lịch trong một ngày. Ngày tiếp theo, chọn Tiếp tục và xác nhận lại xe, tài xế.');
  return period;
}
const snapshot = (row: FleetWorkAssignment) => JSON.parse(JSON.stringify({ assignmentId: row.id, ...row })) as Prisma.InputJsonObject;

@Injectable()
export class FleetWorkService {
  constructor(private readonly db: PrismaService) {}

  private async unitChoices(db: PrismaService | Prisma.TransactionClient, unitId: number) {
    const ids = await resourceManagementUnitIds(db, unitId);
    return db.driverManagementUnit.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, code: true, complexCode: true } });
  }
  async context(query: FleetWorkFilterDto, actor: OperationalActor, allUnits = false) {
    const { startAt, endAt } = workPeriod(query);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const units = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, code: true, name: true, level: true, complexCode: true }, orderBy: { name: 'asc' } });
    const jobs = await this.db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, code: true, name: true, metadataJson: true }, orderBy: { code: 'asc' } });
    if (!query.managementUnitId && !allUnits) return { units: mechanicalUnitOptions(units), jobs, assets: [], otherAssets: [], drivers: [], teamLeaders: [] };
    const unit = query.managementUnitId ? await assertManagementUnitAccess(this.db, actor, query.managementUnitId) : null;
    const choices = unit ? await this.unitChoices(this.db, unit.id) : units, ids = choices.map(row => row.id);
    if (query.availableOnly && query.excludeAssignmentId) await this.accessible(this.db, query.excludeAssignmentId, actor);
    const [vehicles, implementsForUnit, employees, bookings] = await Promise.all([
      this.db.vehicle.findMany({ where: await borrowingResourceScope(this.db, 'VEHICLE', ids, startAt, endAt), select: assetFields, orderBy: { code: 'asc' } }),
      this.db.agriculturalImplement.findMany({ where: { AND: [await borrowingResourceScope(this.db, 'IMPLEMENT', ids, startAt, endAt), { status: { in: readyWorkStatuses } }] }, select: assetFields, orderBy: { code: 'asc' } }),
      this.db.employeeRecord.findMany({ where: { complex: { in: [...new Set(choices.map(row => row.complexCode))] }, status: { in: ['Hoạt động', 'Đang làm việc'] } }, select: employeeFields, orderBy: { fullName: 'asc' } }),
      query.availableOnly ? this.db.fleetWorkAssignment.findMany({
        where: { ...(query.excludeAssignmentId ? { id: { not: query.excludeAssignmentId } } : {}), schedules: { some: { active: true, startAt: { lt: endAt }, endAt: { gt: startAt } } } },
        select: { driverEmployeeId: true, vehicleId: true, implementId: true, snapshotJson: true },
      }) : [],
    ]);
    const bookedAssets = new Set(bookings.flatMap(row => [row.vehicleId ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`, workSupplementalKey(row.snapshotJson)]));
    const bookedDrivers = new Set(bookings.map(row => row.driverEmployeeId));
    const choicesForWork = [...vehicles.map(row => ({ ...row, type: 'VEHICLE' as const })), ...implementsForUnit.map(row => ({ ...row, type: 'IMPLEMENT' as const }))]
      .filter(row => canAssignWorkAsset(row.type, row) && !bookedAssets.has(`${row.type}:${row.id}`))
      .map(({ vehicleType, managementUnitId, assignedUnitCode, status, ...row }) => ({ ...row, assetGroup: workAssetGroup({ ...row, vehicleType }), allowedJobIds: vehicleType?.allowedWorkItems.map(job => job.id) || [] }));
    return { units: mechanicalUnitOptions(units), jobs, assets: choicesForWork.filter(row => primaryWorkGroups.includes(row.assetGroup)), otherAssets: choicesForWork.filter(row => otherWorkGroups.includes(row.assetGroup)),
      drivers: employees.filter(row => !bookedDrivers.has(row.id) && workDriverMatches(row, choices)).map(({ id, empCode, fullName }) => ({ id, empCode, fullName })),
      teamLeaders: unit ? employees.filter(row => reportLeaderMatches(row, unit)).map(({ id, empCode, fullName }) => ({ id, empCode, fullName })) : [] };
  }
  async resources(query: FleetWorkFilterDto, actor: OperationalActor) {
    const refs = await this.context(query, actor, true);
    const { startAt, endAt } = workPeriod(query);
    const ids = query.managementUnitId ? await resourceManagementUnitIds(this.db, query.managementUnitId) : refs.units.map(row => row.id);
    const assignments = await this.db.fleetWorkAssignment.findMany({
      where: { managementUnitId: { in: ids }, schedules: { some: { active: true, startAt: { lt: endAt }, endAt: { gt: startAt } } } },
      include: { schedules: { where: { active: true, startAt: { lt: endAt }, endAt: { gt: startAt } } }, vehicle: { select: { assetGroup: true, vehicleType: { select: { assetGroup: true } } } }, implement: { select: { assetGroup: true, vehicleType: { select: { assetGroup: true } } } } },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    return { assets: refs.assets, drivers: refs.drivers, assignments: assignments.map(row => ({ id: row.id, vehicleId: row.vehicleId, implementId: row.implementId, driverEmployeeId: row.driverEmployeeId, title: row.title, snapshotJson: row.snapshotJson, primaryAsset: primaryWorkGroups.includes(workAssetGroup(row.vehicle || row.implement || {})), schedules: row.schedules.map(slot => ({ startAt: slot.startAt, endAt: slot.endAt })) })) };
  }
  async continuations(query: FleetWorkFilterDto, actor: OperationalActor) {
    const { startAt } = workPeriod(query);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const ids = query.managementUnitId ? await resourceManagementUnitIds(this.db, query.managementUnitId) : scope;
    const rows = await this.db.fleetWorkAssignment.findMany({ where: { managementUnitId: ids ? { in: ids } : undefined }, include: { ...workPeople, batch: true, schedules: true, dailyReports: { where: { status: 'ACCEPTED', confirmedById: { not: null }, reportDate: { lt: new Date(new Date(+startAt + 7 * 3600000).toISOString().slice(0, 10)) } }, select: { valuesJson: true } } }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }] });
    const byId = new Map(rows.map(row => [row.id, row]));
    const groups = new Map<number, typeof rows>();
    for (const row of rows) {
      let root = row; const visited = new Set<number>([row.id]);
      while (root.continuationOfId && byId.has(root.continuationOfId) && !visited.has(root.continuationOfId)) { visited.add(root.continuationOfId); root = byId.get(root.continuationOfId)!; }
      const group = groups.get(root.id) || []; group.push(row); groups.set(root.id, group);
    }
    return [...groups.values()].flatMap(chain => {
      const row = chain[chain.length - 1];
      if (row.batch?.closedAt || row.endAt > startAt || !row.schedules.some(slot => slot.active)) return [];
      const progressRows = row.batchId ? rows.filter(task => task.batchId === row.batchId) : chain;
      const acceptedQuantity = progressRows.reduce((sum, task) => sum + task.dailyReports.reduce((subtotal, report) => subtotal + Number((report.valuesJson as Prisma.JsonObject)?.actualOutput ?? 0), 0), 0);
      const targetQuantity = row.batch?.targetQuantity ?? chain[0].plannedQuantity;
      if (!row.batchId && targetQuantity != null && targetQuantity > 0 && acceptedQuantity >= targetQuantity) return [];
      const { dailyReports, schedules, ...entry } = row;
      return [{ ...entry, acceptedQuantity, remainingQuantity: targetQuantity == null ? null : Math.max(0, targetQuantity - acceptedQuantity) }];
    });
  }
  async list(query: FleetWorkFilterDto, actor: OperationalActor) {
    const { startAt, endAt } = workPeriod(query);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const search = query.search?.trim();
    const where: Prisma.FleetWorkAssignmentWhereInput = { ...(search ? { OR: [{ title: { contains: search } }, { workLocation: { contains: search } }] } : {}), managementUnitId: query.managementUnitId || (scope ? { in: scope } : undefined), schedules: { some: { startAt: { lt: endAt }, endAt: { gt: startAt }, OR: [{ active: true }, { reportable: true }] } } };
    const direction = query.sortDirection ?? 'asc';
    const orderBy = [{ startAt: direction }, { id: direction }];
    const skip = (query.page - 1) * query.limit;
    const loadPage = (db: Prisma.TransactionClient, ids?: number[]) =>
      db.fleetWorkAssignment.findMany({
        where: ids ? { ...where, id: { in: ids } } : where, include: {
          ...workPeople, ...workStatusFields,
          batch: { include: { plan: { select: { id: true, title: true, createdAt: true } } } },
          _count: { select: { dailyReports: true } },
          schedules: { orderBy: { id: 'desc' } },
        },
        orderBy, skip: ids ? 0 : skip, take: query.limit,
      });
    const [items, total, statusCounts] = query.includeStatusCounts || query.status
      ? await this.db.$transaction(async tx => {
        const candidates = await tx.fleetWorkAssignment.findMany({ where, select: { id: true, ...workStatusFields }, orderBy });
        const byStatus = { ASSIGNED: [] as number[], COMPLETED: [] as number[] };
        for (const candidate of candidates) byStatus[workDisplayStatus(candidate)].push(candidate.id);
        const filtered = query.status ? byStatus[query.status] : undefined;
        const rows = await loadPage(tx, filtered?.slice(skip, skip + query.limit));
        return [rows, filtered?.length ?? candidates.length, { ASSIGNED: byStatus.ASSIGNED.length, COMPLETED: byStatus.COMPLETED.length }] as const;
      })
      : [...await this.db.$transaction([loadPage(this.db), this.db.fleetWorkAssignment.count({ where })]), undefined] as const;
    return { items: items.map(({ dailyReports, schedules, ...row }) => {
      const visible = schedules.filter(slot => slot.startAt < endAt && slot.endAt > startAt);
      const slot = visible.find(entry => entry.active) || visible.find(entry => entry.reportable);
      const planningRecord = row.batch?.plan ? withPlanCode(row.batch.plan) : null;
      const day = fleetLocalDay(slot?.startAt ?? row.startAt);
      return { ...withWorkCode(row), planningRecord, schedules: visible, startAt: slot?.startAt ?? row.startAt, endAt: slot?.endAt ?? row.endAt,
        scheduleActive: !!slot?.active, displayStatus: workDisplayStatus({ schedules, dailyReports }),
        hasSubmittedReport: dailyReports.some(report => report.reportDate.toISOString().slice(0, 10) === day &&
          ['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(report.status)) };
    }), total, page: query.page, limit: query.limit, ...(statusCounts ? { statusCounts } : {}) };
  }

  async pending(query: FleetWorkFilterDto, actor: OperationalActor) {
    const { startAt, endAt } = workPeriod(query);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const from = new Date(fleetLocalDay(startAt));
    const to = new Date(fleetLocalDay(new Date(+endAt - 1)));
    const search = query.search?.trim();
    const where: Prisma.FleetWorkBatchWhereInput = {
      managementUnitId: query.managementUnitId || (scope ? { in: scope } : undefined),
      closedAt: null, plan: { extractionStatus: 'READY' }, startDate: { lte: to },
      AND: [
        { OR: [{ expectedEndDate: null }, { expectedEndDate: { gte: from } }] },
        ...(search ? [{ OR: [{ title: { contains: search } }, { workLocation: { contains: search } }] }] : []),
      ],
      assignments: { none: { OR: [{ schedules: { some: { reportable: true } } }, { dailyReports: { some: {} } }] } },
    };
    const direction = query.sortDirection ?? 'asc';
    const [items, total] = await this.db.$transaction([
      this.db.fleetWorkBatch.findMany({
        where, select: { id: true, title: true, workLocation: true, startDate: true, expectedEndDate: true,
          managementUnit: { select: { name: true } },
          plan: { select: { id: true, title: true, createdAt: true } },
        },
        orderBy: [{ startDate: direction }, { id: direction }], skip: (query.page - 1) * query.limit, take: query.limit,
      }),
      this.db.fleetWorkBatch.count({ where }),
    ]);
    return { items: items.flatMap(({ plan, ...row }) => plan ? [{ ...row, plan: withPlanCode(plan), displayStatus: 'PENDING_ASSIGNMENT' as const }] : []),
      total, page: query.page, limit: query.limit };
  }
  private async accessible(db: PrismaService | Prisma.TransactionClient, id: number, actor: OperationalActor) {
    const row = await db.fleetWorkAssignment.findUnique({ where: { id }, include: workPeople });
    if (!row) throw new NotFoundException('Không tìm thấy công việc.');
    await assertManagementUnitAccess(db, actor, row.managementUnitId);
    return row;
  }
  async detail(id: number, actor: OperationalActor) {
    const row = await this.accessible(this.db, id, actor);
    const [batch, reports, schedules] = await Promise.all([
      row.batchId ? this.db.fleetWorkBatch.findUnique({ where: { id: row.batchId }, include: { plan: { select: { id: true, title: true, createdAt: true } } } }) : null,
      this.db.fleetDailyReport.findMany({ where: { assignmentId: id }, select: { id: true, createdAt: true, ...workStatusFields.dailyReports.select }, orderBy: [{ reportDate: 'asc' }, { id: 'asc' }] }),
      this.db.fleetWorkSchedule.findMany({ where: { assignmentId: id }, ...workStatusFields.schedules }),
    ]);
    const planningRecord = batch?.plan ? withPlanCode(batch.plan) : null;
    return { ...withWorkCode(row), planningRecord, displayStatus: workDisplayStatus({ schedules, dailyReports: reports }),
      diaries: reports.map(({ confirmedById, ...report }) => withDiaryCode(report)) };
  }
  async forPlan(id: number, actor: OperationalActor) {
    const plan = await this.db.fleetWorkPlan.findUnique({ where: { id }, select: { id: true, title: true, createdAt: true, managementUnitId: true, extractionStatus: true, managementUnit: { select: { name: true, code: true, complexCode: true } } } });
    if (!plan) throw new NotFoundException('Không tìm thấy kế hoạch.');
    await assertManagementUnitAccess(this.db, actor, plan.managementUnitId);
    const planningRecord = withPlanCode(plan);
    const rows = await this.db.fleetWorkAssignment.findMany({ where: { managementUnitId: plan.managementUnitId, batch: { planId: id } }, include: { ...workPeople, ...workStatusFields }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }] });
    return { plan: planningRecord, items: rows.map(({ schedules, dailyReports, ...row }) => ({
      ...withWorkCode(row), displayStatus: workDisplayStatus({ schedules, dailyReports }),
    })) };
  }
  async history(id: number, actor: OperationalActor) {
    await this.accessible(this.db, id, actor);
    const entries = await this.db.operationalAuditLog.findMany({ where: { action: { startsWith: 'FLEET_WORK_' }, newValue: { path: '$.assignmentId', equals: id } }, select: { id: true, action: true, createdAt: true, reason: true, oldValue: true, newValue: true, actor: { select: { fullName: true } } }, orderBy: { id: 'desc' } });
    return entries.map(entry => {
      const value = entry.newValue as Prisma.JsonObject;
      if (value.snapshotJson || !Array.isArray(value.schedules)) return entry;
      const after = (value.schedules as Prisma.JsonObject[]).find(row => row.id === id || row.continuationOfId === id);
      return after ? { ...entry, newValue: { ...value, ...after, assignmentId: id } } : entry;
    });
  }
  async saveRow(tx: Prisma.TransactionClient, dto: SaveFleetWorkDto, actor: OperationalActor, id?: number, rescheduling = false) {
    const { startAt, endAt } = dailyWorkPeriod(dto);
    if (Number(!!dto.vehicleId) + Number(!!dto.implementId) !== 1) throw new BadRequestException('Chọn đúng một xe hoặc MMTB.');
    if (dto.plannedQuantity != null && (!Number.isFinite(dto.plannedQuantity) || dto.plannedQuantity < 0 || !dto.outputUnit?.trim())) throw new BadRequestException('Khối lượng kế hoạch phải không âm và có đơn vị tính.');
    const data = { batchId: dto.batchId || null, managementUnitId: dto.managementUnitId, driverEmployeeId: dto.driverEmployeeId, vehicleId: dto.vehicleId || null, implementId: dto.implementId || null, jobId: dto.jobId, title: dto.title.trim(), workLocation: dto.workLocation.trim(), startAt, endAt, plannedQuantity: dto.plannedQuantity ?? null, outputUnit: dto.outputUnit?.trim() || null, notes: dto.notes?.trim() || null };
    if (!data.title || !data.workLocation) throw new BadRequestException('Nhập nội dung và vị trí công việc.');

        if (id) await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${id} FOR UPDATE`;
        const old = id ? await this.accessible(tx, id, actor) : null;
        const oldLeader = (old?.snapshotJson as Prisma.JsonObject | undefined)?.teamLeaderEmployeeId;
        const leaderChanged = dto.teamLeaderEmployeeId != null && oldLeader !== dto.teamLeaderEmployeeId;
        const supplementalKey = dto.supplementalAssetKey === undefined && old ? workSupplementalKey(old.snapshotJson) : dto.supplementalAssetKey || null;
        const supplemental = supplementalKey ? parseWorkAssetKey(supplementalKey) : null;
        const changedOther = (old ? workSupplementalKey(old.snapshotJson) : null) !== supplementalKey;
        if (old && (old.version !== dto.expectedVersion || old.managementUnitId !== dto.managementUnitId || old.clientRequestId !== dto.clientRequestId)) throw new ConflictException('Công việc đã thay đổi hoặc khác đơn vị. Tải lại trước khi điều chỉnh.');
        if (old && old.batchId !== data.batchId) throw new ConflictException('Giữ nguyên đợt công việc đã lưu để không thay đổi mã công việc.');
        if (old && (leaderChanged || changedOther || old.driverEmployeeId !== data.driverEmployeeId || old.vehicleId !== data.vehicleId || old.implementId !== data.implementId || old.jobId !== data.jobId || old.workLocation !== data.workLocation || old.startAt.getTime() !== startAt.getTime() || old.endAt.getTime() !== endAt.getTime())) {
          const report = await tx.fleetDailyReport.findFirst({ where: { assignmentId: old.id }, select: { id: true } });
          const changedWork = leaderChanged || changedOther || old.driverEmployeeId !== data.driverEmployeeId || old.vehicleId !== data.vehicleId || old.implementId !== data.implementId || old.jobId !== data.jobId || old.workLocation !== data.workLocation;
          if (report && (!rescheduling || changedWork)) throw new ConflictException('Công việc đã có nhật ký. Giữ phân công và lịch cũ; dùng Điều chỉnh lịch cho phần chưa làm.');
        }
        const unit = await assertManagementUnitAccess(tx, actor, dto.managementUnitId);
        let planWork = false;
        if (data.batchId) {
          await tx.$queryRaw`SELECT id FROM fleet_work_batches WHERE id = ${data.batchId} FOR UPDATE`;
          const batch = await tx.fleetWorkBatch.findUnique({ where: { id: data.batchId } });
          if (!batch || batch.managementUnitId !== unit.id) throw new BadRequestException('Chọn đợt thuộc đơn vị thực hiện.');
          planWork = !!batch.planId;
          if (batch.planId && !dto.teamLeaderEmployeeId && !oldLeader) throw new BadRequestException('Chọn đội trưởng quản lý cho công việc thuộc kế hoạch.');
          if (batch.closedAt) throw new ConflictException('Đợt đã kết thúc; mở lại trước khi phân công thêm.');
          if (batch.jobId !== data.jobId || batch.workLocation !== data.workLocation || batch.outputUnit !== data.outputUnit) throw new BadRequestException('Công việc, vị trí và ĐVT phải đúng đợt đã chọn.');
        }
        const existing = !id ? await tx.fleetWorkAssignment.findUnique({ where: { clientRequestId: dto.clientRequestId }, include: workPeople }) : null;
        if (existing) {
          if (existing.createdById === actor.id && existing.version === 1 && (existing.continuationOfId || null) === (dto.continuationOfId || null) && workSupplementalKey(existing.snapshotJson) === supplementalKey && (dto.teamLeaderEmployeeId ?? null) === ((existing.snapshotJson as Prisma.JsonObject).teamLeaderEmployeeId ?? null) && Object.entries(data).every(([field, value]) => JSON.stringify(existing[field as keyof typeof data]) === JSON.stringify(value))) return existing;
          throw new ConflictException('Mã yêu cầu đã được dùng với nội dung khác. Tải lại danh sách trước khi tạo tiếp.');
        }
        if (fleetLocalDay(startAt) < oldestFleetDay(undefined, workBackdateDays)) throw new BadRequestException('Ngày giao việc chỉ được lùi tối đa 7 ngày.');
        if (old && !rescheduling && fleetLocalDay(old.startAt) < oldestFleetDay(undefined, workBackdateDays)) throw new BadRequestException('Công việc quá 7 ngày chỉ được xem.');
        if (dto.continuationOfId) {
          if (id) throw new BadRequestException('Tiếp tục phải tạo phân công ngày mới, giữ nguyên ngày cũ.');
          await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${dto.continuationOfId} FOR UPDATE`;
          const parent = await this.accessible(tx, dto.continuationOfId, actor);
          if (parent.version !== dto.continuationVersion) throw new ConflictException('Công việc trước đã thay đổi. Tải lại trước khi tiếp tục.');
          const previousDayEnd = new Date(new Date(+parent.endAt - 1 + 7 * 3600000).toISOString().slice(0, 10) + 'T00:00:00+07:00').getTime() + 86400000;
          if (+startAt < previousDayEnd || parent.managementUnitId !== data.managementUnitId || parent.batchId !== data.batchId || parent.jobId !== data.jobId || parent.workLocation !== data.workLocation || parent.outputUnit !== data.outputUnit) throw new BadRequestException('Tiếp tục vào ngày sau, giữ đúng đơn vị, đợt, công việc, vị trí và đơn vị tính.');
          if (!await tx.fleetWorkSchedule.count({ where: { assignmentId: parent.id, active: true } })) throw new ConflictException('Công việc trước đã rút lịch.');
          if (await tx.fleetWorkAssignment.findFirst({ where: { continuationOfId: parent.id }, select: { id: true } })) throw new ConflictException('Công việc đã được tiếp tục. Tải lại danh sách để xem phân công mới.');
        }
        for (const driverId of [...new Set([dto.driverEmployeeId, ...(old ? [old.driverEmployeeId] : [])])].sort((a, b) => a - b)) await tx.$queryRaw`SELECT id FROM employees WHERE id = ${driverId} FOR UPDATE`;
        const type = dto.vehicleId ? 'VEHICLE' : 'IMPLEMENT', assetId = dto.vehicleId || dto.implementId!;
        const locks = new Map<string, { type: 'VEHICLE' | 'IMPLEMENT'; id: number }>();
        locks.set(`${type}:${assetId}`, { type, id: assetId });
        if (supplemental) locks.set(supplementalKey!, supplemental);
        if (old) { const kind = old.vehicleId ? 'VEHICLE' : 'IMPLEMENT', key = old.vehicleId || old.implementId!; locks.set(`${kind}:${key}`, { type: kind, id: key }); }
        const oldOther = old && workSupplementalKey(old.snapshotJson);
        if (oldOther) locks.set(oldOther, parseWorkAssetKey(oldOther));
        for (const key of [...locks.keys()].sort()) { const lock = locks.get(key)!; await lockBorrowingAsset(tx, lock.type, lock.id); }
        const choices = await this.unitChoices(tx, unit.id);
        const driver = await tx.employeeRecord.findUnique({ where: { id: dto.driverEmployeeId }, select: employeeFields });
        if (!driver || !workDriverMatches(driver, choices)) throw new BadRequestException('Chọn tài xế đang làm việc thuộc đơn vị thực hiện.');
        const leader = leaderChanged ? await tx.employeeRecord.findUnique({ where: { id: dto.teamLeaderEmployeeId }, select: employeeFields }) : null;
        if (leaderChanged && (!leader || !reportLeaderMatches(leader, unit))) throw new BadRequestException('Chọn đội trưởng quản lý đang làm việc thuộc đơn vị thực hiện.');
        const asset = type === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: assetId }, select: assetFields }) : await tx.agriculturalImplement.findUnique({ where: { id: assetId }, select: assetFields });
        if (!asset || !canAssignWorkAsset(type, asset)) throw new BadRequestException('Xe/MMTB đã loại biên, chưa sẵn sàng hoặc không tồn tại.');
        const otherOnly = supplementalKey === `${type}:${assetId}`;
        const assigningPlanAsset = planWork && (!old || old.vehicleId !== data.vehicleId || old.implementId !== data.implementId || changedOther);
        if (assigningPlanAsset && (!data.vehicleId || otherOnly)) throw new BadRequestException('Giao theo kế hoạch cần chọn một xe thực hiện.');
        if (!(otherOnly ? otherWorkGroups : primaryWorkGroups).includes(workAssetGroup(asset))) throw new BadRequestException(otherOnly ? 'Khác xe chỉ nhận tài sản thuộc nhóm 4 và 5.' : 'Xe giao công việc chỉ nhận Máy công trình, Máy nông nghiệp và Phương tiện vận tải. Chọn nhóm 4–5 tại Khác xe.');
        await assertBorrowingResourceUse(tx, type, asset, choices.map(row => row.id), startAt, endAt);
        const other = !supplemental || otherOnly ? null : supplemental.type === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: supplemental.id }, select: assetFields }) : await tx.agriculturalImplement.findUnique({ where: { id: supplemental.id }, select: assetFields });
        if (assigningPlanAsset && other && workAssetGroup(other) !== attachedWorkGroup) throw new BadRequestException('MMTB chỉ nhận thiết bị gắn/kéo theo xe.');
        if (supplemental && !otherOnly) {
          if (!other || !otherWorkGroups.includes(workAssetGroup(other)) || !canAssignWorkAsset(supplemental.type, other)) throw new BadRequestException('Chọn tài sản Khác xe sẵn sàng thuộc nhóm 4 và 5.');
          await assertBorrowingResourceUse(tx, supplemental.type, other, choices.map(row => row.id), startAt, endAt);
        }
        const job = await tx.catalogItem.findUnique({ where: { id: dto.jobId } });
        if (!job || job.type !== 'DISPATCH_JOB_ITEM' || job.status !== 'HOAT_DONG' || (job.metadataJson as { usage?: string } | null)?.usage !== 'WORK') throw new BadRequestException('Chọn công việc đang hoạt động trong danh mục.');
        const allowed = asset.vehicleType?.allowedWorkItems || [];
        if (allowed.length && !allowed.some(item => item.id === job.id)) throw new BadRequestException('Công việc không thuộc công việc đã khai báo cho chủng loại xe/MMTB.');
        // shortcut: checks Fleet work assignments; connect dispatch availability when the two scheduling flows are integrated.
        const overlap = await tx.fleetWorkAssignment.findFirst({ where: { ...(id ? { id: { not: id } } : {}), schedules: { some: { active: true, startAt: { lt: endAt }, endAt: { gt: startAt } } }, OR: [{ driverEmployeeId: dto.driverEmployeeId }, workAssetWhere(type, assetId), ...(supplemental && !otherOnly ? [workAssetWhere(supplemental.type, supplemental.id)] : [])] }, select: { id: true } });
        if (overlap) throw new ConflictException('Xe/MMTB hoặc tài xế đã có công việc trùng khoảng thời gian.');
        const prior = old?.snapshotJson as Record<string, string> | undefined;
        const sameAsset = old?.vehicleId === data.vehicleId && old?.implementId === data.implementId;
        const extra = otherOnly ? asset : other;
        const snapshotJson = { unitName: prior?.unitName || unit.name, driverName: old?.driverEmployeeId === driver.id ? prior.driverName : driver.fullName, driverCode: old?.driverEmployeeId === driver.id ? prior.driverCode : driver.empCode, assetName: sameAsset ? prior.assetName : asset.name, assetCode: sameAsset ? prior.assetCode : asset.code, jobName: old?.jobId === job.id ? prior.jobName : job.name, jobCode: old?.jobId === job.id ? prior.jobCode : job.code, ...(extra ? { supplementalAssetKey: supplementalKey, supplementalAssetName: !changedOther && prior?.supplementalAssetName || extra.name, supplementalAssetCode: !changedOther && prior?.supplementalAssetCode || extra.code } : {}),
          ...(leader ? { teamLeaderEmployeeId: leader.id, teamLeaderName: leader.fullName } : typeof oldLeader === 'number' ? { teamLeaderEmployeeId: oldLeader, teamLeaderName: prior?.teamLeaderName || '' } : {}) };
        if (old) {
          const changed = await tx.fleetWorkAssignment.updateMany({ where: { id, version: dto.expectedVersion }, data: { ...data, snapshotJson, updatedById: actor.id, version: { increment: 1 } } });
          if (!changed.count) throw new ConflictException('Công việc vừa được người khác điều chỉnh.');
        }
        const row = old ? await tx.fleetWorkAssignment.findUniqueOrThrow({ where: { id }, include: workPeople }) : await tx.fleetWorkAssignment.create({ data: { ...data, ...(dto.continuationOfId ? { continuationOfId: dto.continuationOfId } : {}), snapshotJson, clientRequestId: dto.clientRequestId, createdById: actor.id, updatedById: actor.id }, include: workPeople });
        if (!old || rescheduling || old.startAt.getTime() !== startAt.getTime() || old.endAt.getTime() !== endAt.getTime()) {
          if (old) await tx.fleetWorkSchedule.updateMany({ where: { assignmentId: row.id, active: true }, data: { active: false, ...(!rescheduling ? { reportable: false } : {}) } });
          await tx.fleetWorkSchedule.create({ data: { assignmentId: row.id, startAt, endAt, createdById: actor.id } });
        }
        await tx.operationalAuditLog.create({ data: { entityType: row.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: row.vehicleId || row.implementId, actorId: actor.id, action: old ? 'FLEET_WORK_UPDATE' : 'FLEET_WORK_CREATE', oldValue: old ? snapshot(old) : Prisma.DbNull, newValue: snapshot(row) } });
        return row;
  }
  async transaction<T>(body: (tx: Prisma.TransactionClient) => Promise<T>) {
    try { return await this.db.$transaction(body, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 }); }
    catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) throw new ConflictException('Lịch vừa thay đổi hoặc yêu cầu đã lưu. Tải lại danh sách trước khi gửi lại.');
      throw error;
    }
  }
  private async codedRows<T extends FleetWorkAssignment>(tx: Prisma.TransactionClient, rows: T[]) {
    const batches = [...new Set(rows.flatMap(row => row.batchId ?? []))];
    const plans = batches.length ? await tx.fleetWorkBatch.findMany({
      where: { id: { in: batches } },
      select: { id: true, plan: { select: { id: true, title: true, createdAt: true } } },
    }) : [];
    const byBatch = new Map(plans.map(batch => [batch.id, batch.plan ? withPlanCode(batch.plan) : null]));
    return rows.map(row => {
      const planningRecord = row.batchId ? byBatch.get(row.batchId) ?? null : null;
      return { ...withWorkCode(row), planningRecord };
    });
  }
  save(dto: SaveFleetWorkDto, actor: OperationalActor, id?: number) {
    return this.transaction(async tx => {
      const [row] = await this.codedRows(tx, [await this.saveRow(tx, dto, actor, id)]);
      return row;
    });
  }
  saveDay(dto: SaveFleetWorkDayDto, actor: OperationalActor) {
    const first = dto.items[0];
    if (!first || dto.items.some(row => row.managementUnitId !== first.managementUnitId || row.driverEmployeeId !== first.driverEmployeeId ||
      row.vehicleId !== first.vehicleId || row.implementId !== first.implementId || (row.supplementalAssetKey || null) !== (first.supplementalAssetKey || null))) {
      throw new BadRequestException('Các dòng giao việc phải cùng đơn vị, xe, tài sản Khác xe và tài xế.');
    }
    const days = dto.items.map(row => {
      const { startAt, endAt } = workPeriod(row);
      const day = fleetLocalDay(startAt);
      if (fleetLocalDay(endAt) !== day) throw new BadRequestException('Giờ bắt đầu và kết thúc của mỗi dòng phải cùng ngày.');
      return day;
    });
    return this.saveRows(dto.items, actor, days.some(day => day !== days[0]));
  }

  saveOutsidePlan(dto: SaveFleetWorkDayDto, actor: OperationalActor) {
    const index = dto.items.findIndex(row => row.batchId || row.continuationOfId || row.continuationVersion || row.expectedVersion || !row.teamLeaderEmployeeId);
    if (index >= 0) throw new BadRequestException(`Dòng ${index + 1}: Công việc ngoài kế hoạch phải tạo mới và có đội trưởng quản lý.`);
    return this.saveRows(dto.items, actor);
  }

  private saveRows(items: SaveFleetWorkDto[], actor: OperationalActor, requireSamePlan = false) {
    if (new Set(items.map(row => row.clientRequestId)).size !== items.length) throw new BadRequestException('Mỗi công việc phải có mã yêu cầu riêng.');
    return this.transaction(async tx => {
      if (requireSamePlan) {
        const unit = await assertManagementUnitAccess(tx, actor, items[0].managementUnitId);
        const batchIds = [...new Set(items.map(row => row.batchId || 0))];
        const batches = await tx.fleetWorkBatch.findMany({
          where: { id: { in: batchIds }, managementUnitId: unit.id },
          select: { planId: true },
        });
        const planId = batches[0]?.planId;
        if (!planId || batches.length !== batchIds.length || batches.some(row => row.planId !== planId)) {
          throw new BadRequestException('Chỉ có thể giao nhiều ngày trong cùng một kế hoạch.');
        }
      }
      const rows = [];
      for (const [index, item] of items.entries()) {
        try { rows.push(await this.saveRow(tx, item, actor)); }
        catch (error) {
          if (error instanceof HttpException) throw new HttpException(`Dòng ${index + 1}: ${error.message}`, error.getStatus());
          throw error;
        }
      }
      return this.codedRows(tx, rows);
    });
  }
}
