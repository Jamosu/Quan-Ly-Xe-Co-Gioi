import { assertReceivable, driverReceived, workshopStatuses, workStop } from './work-interruption';
import { resolveWorkLocation } from '../operational-locations/work-locations';
import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { fleetCodeFilter, fleetLocalDay, oldestFleetDay, withPlanCode, withWorkCode, withDiaryCode, workBackdateDays, workDayAssignmentRowLimit } from '../common/utils/fleet-record-code';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { FleetDailyReport, FleetWorkAssignment, Prisma, Role, VehicleStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, resourceManagementUnitIds, scopedManagementUnitIds } from '../common/utils/unit-operations-scope';
import { assertBorrowingResourceUse, borrowingResourceScope, lockBorrowingAsset } from '../common/utils/fleet-borrowing';
import { employeeIsDriver, employed } from '../common/utils/unit-personnel';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { reportLeaderMatches } from '../daily-reports/report-leaders';
import { scheduledForDay, workDayWindow } from './fleet-work-schedule';
import { DRIVER_GROUP, permits, usesFixedUnitScope } from '../permissions/permission-catalog';
import { AcknowledgeFleetWorkDto, AcknowledgeFleetWorkOnBehalfDto, FleetWorkFilterDto, SaveFleetWorkDto, SaveFleetWorkDayDto } from './fleet-work.dto';
import { workReceiptDeadline, workReceiptStart } from '../common/utils/work-receipt-deadline';
import { assignmentDisplayStatus, workDisplayStatus, workStatusFields } from './fleet-work-status';
import { withDiaryUserNotes } from '../daily-reports/daily-report-values';
import { assertWorkAssetUnit, attachedWorkGroup, otherWorkGroups, parseWorkAssetKey, primaryWorkGroups, workAssetGroup, workAssetWhere, workSupplementalKey } from './fleet-work-assets';

export const workPeople = { createdBy: { select: { fullName: true } }, updatedBy: { select: { fullName: true } } };
const employeeFields = { id: true, empCode: true, fullName: true, position: true, isFleetDriver: true, status: true, complex: true, enterprise: true, team: true, farm: true, isTeamLeader: true } as const;
const assetFields = { id: true, code: true, name: true, managementUnitId: true, assignedUnitCode: true, status: true, assetGroup: true, vehicleType: { select: { assetGroup: true, allowedWorkItems: { select: { id: true } } } } } as const;
// Withdrawn shifts stay visible to dispatch and the driver without counting toward diary or plan completion.
const withdrawnForWorkshop = { assignment: { snapshotJson: { path: '$.workStop.beforeStart', equals: true } } };
const readyWorkStatuses: VehicleStatus[] = ['CHO_PHAN_CONG', 'HOAT_DONG'];

const canAssignWorkAsset = (type: 'VEHICLE' | 'IMPLEMENT', asset: { assignedUnitCode: string | null; status: VehicleStatus }) =>
  !isLiquidatedAssignedUnit(asset.assignedUnitCode) && (type === 'VEHICLE' ? !workshopStatuses.includes(asset.status) : readyWorkStatuses.includes(asset.status));
const unavailableAssetMessage = (type: 'VEHICLE' | 'IMPLEMENT', status: VehicleStatus | undefined, fallback: string) =>
  type === 'VEHICLE' && status && workshopStatuses.includes(status) ? 'Xe/MMTB đang thuộc diện bảo dưỡng hoặc sửa chữa. Vui lòng chọn xe/MMTB khác.' : fallback;
const invalidWorkField = (field: string, message: string) => new BadRequestException({ message, fieldErrors: { [field]: [message] } });
const key = (value?: string | null) => (value || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');

export function workDriverMatches(employee: { position?: string | null; isFleetDriver?: boolean; status: string; complex?: string | null; enterprise?: string | null; team?: string | null; farm?: string | null }, units: Array<{ complexCode: string; code: string; name: string }>) {
  return (employee.isFleetDriver ?? employeeIsDriver(employee.position)) && employed(employee.status) && units.some(unit => employee.complex === unit.complexCode &&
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


function receivedAt(
  events: Array<{ entityId: number | null; createdAt: Date; newValue: Prisma.JsonValue }>,
  task: { id: number; version: number; driverEmployeeId: number },
) {
  return events.find(event => {
    const value = event.newValue as Prisma.JsonObject;
    return event.entityId === task.id && value?.driverEmployeeId === task.driverEmployeeId;
  })?.createdAt ?? null;
}
const driverWorkSelect = {
  vehicleId: true,
  id: true, version: true, createdAt: true, managementUnitId: true, driverEmployeeId: true, title: true, jobId: true,
  workLocation: true, workLocationId: true, startAt: true, endAt: true, plannedQuantity: true, outputUnit: true, notes: true, snapshotJson: true,
  job: { select: { metadataJson: true } },
  batch: { select: { closedAt: true } },
  schedules: { select: { active: true, reportable: true, startAt: true, endAt: true }, orderBy: { id: 'desc' } },
} satisfies Prisma.FleetWorkAssignmentSelect;

@Injectable()
export class FleetWorkService {
  constructor(private readonly db: PrismaService) {}

  private driverEmployeeId(actor: OperationalActor) {
    if (actor.role !== Role.DRIVER || !actor.employeeRecordId) throw new ForbiddenException('Chỉ tài xế đã liên kết hồ sơ nhân viên được dùng chức năng này.');
    return actor.employeeRecordId;
  }

  private async driverWorkPermissions(actor: OperationalActor) {
    const group = actor.permissionGroupId ? actor.permissionGroup : await this.db.fleetPermissionGroup.findUnique({
      where: { code: DRIVER_GROUP }, select: { code: true, isActive: true, permissions: true },
    });
    return group?.code === DRIVER_GROUP && group.isActive ? group.permissions : null;
  }

  private acknowledgements(db: Prisma.TransactionClient, ids: number[]) {
    return db.operationalAuditLog.findMany({
      where: { entityType: 'WORK_ORDER', entityId: { in: ids }, action: driverReceived },
      select: { entityId: true, createdAt: true, newValue: true, actor: { select: { fullName: true } } },
      orderBy: { id: 'desc' },
    });
  }

  async assertAdjustable(tx: Prisma.TransactionClient, id: number) {
    const [events, reports] = await Promise.all([
      this.acknowledgements(tx, [id]),
      tx.fleetDailyReport.findMany({ where: { assignmentId: id }, select: { status: true, confirmedById: true } }),
    ]);
    if (events.length) throw new ConflictException('Tài xế đã nhận việc. Chỉ được xem và nhập nhật ký, không được điều chỉnh phân công hoặc lịch.');
    if (reports.length) throw new ConflictException('Công việc đang thực hiện hoặc đã hoàn thành. Chỉ được xem và xử lý nhật ký, không được điều chỉnh phân công hoặc lịch.');
  }

  async replaceDiaryAsset(tx: Prisma.TransactionClient, id: number, type: 'VEHICLE' | 'IMPLEMENT', assetId: number, actor: OperationalActor) {
    const old = await this.accessible(tx, id, actor);
    const schedules = await tx.fleetWorkSchedule.findMany({ where: { assignmentId: id, reportable: true }, select: { startAt: true, endAt: true } });
    const oldType = old.vehicleId ? 'VEHICLE' : 'IMPLEMENT';
    const oldId = old.vehicleId || old.implementId!;
    for (const key of [...new Set([`${oldType}:${oldId}`, `${type}:${assetId}`])].sort()) {
      const [kind, value] = key.split(':');
      await lockBorrowingAsset(tx, kind as 'VEHICLE' | 'IMPLEMENT', Number(value));
    }
    const asset = type === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: assetId }, select: assetFields })
      : await tx.agriculturalImplement.findUnique({ where: { id: assetId }, select: assetFields });
    if (!asset || !canAssignWorkAsset(type, asset) || !primaryWorkGroups.includes(workAssetGroup(asset))) throw new BadRequestException('Chọn xe/MMTB còn sử dụng thuộc ba nhóm xe chính.');
    const unitIds = await resourceManagementUnitIds(tx, old.managementUnitId);
    if (workSupplementalKey(old.snapshotJson) === `${type}:${assetId}`) throw new BadRequestException('Xe chính không được trùng thiết bị bổ sung đã giao.');
    for (const period of schedules.length ? schedules : [{ startAt: old.startAt, endAt: old.endAt }]) {
      await assertBorrowingResourceUse(tx, type, asset, unitIds, period.startAt, period.endAt);
      const overlap = await tx.fleetWorkAssignment.findFirst({ where: { id: { not: id },
        ...workAssetWhere(type, assetId), schedules: { some: { active: true, startAt: { lt: period.endAt }, endAt: { gt: period.startAt } } } }, select: { id: true } });
      if (overlap) throw new ConflictException('Xe/MMTB đã có công việc trùng lịch.');
    }
    const allowed = asset.vehicleType?.allowedWorkItems || [];
    if (allowed.length && !allowed.some(job => job.id === old.jobId)) throw new BadRequestException('Xe/MMTB chưa được khai báo phù hợp với công việc đã giao.');
    const prior = old.snapshotJson as Prisma.JsonObject;
    const row = await tx.fleetWorkAssignment.update({ where: { id }, data: {
      vehicleId: type === 'VEHICLE' ? assetId : null, implementId: type === 'IMPLEMENT' ? assetId : null,
      snapshotJson: { ...prior, assetName: asset.name, assetCode: asset.code }, version: { increment: 1 }, updatedById: actor.id,
    } });
    await tx.operationalAuditLog.create({ data: { entityType: type, entityId: assetId, actorId: actor.id,
      action: 'FLEET_WORK_DIARY_ASSET_CHANGE', oldValue: snapshot(old), newValue: snapshot(row) } });
    return row;
  }

  async mine(date: string, actor: OperationalActor, remindersOnly = false) {
    const { start, end } = workDayWindow(date);
    const driverEmployeeId = this.driverEmployeeId(actor);
    const permissions = await this.driverWorkPermissions(actor);
    if (!permits(permissions, 'driverDailyReports', 'view')) {
      throw new ForbiddenException('Tài khoản chưa được cấp quyền xem công việc.');
    }
    const tasks = await this.db.fleetWorkAssignment.findMany({
      where: { driverEmployeeId, schedules: { some: { OR: [{ reportable: true }, withdrawnForWorkshop], startAt: { lt: end }, endAt: { gt: start } } } },
      select: driverWorkSelect,
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    // Historical schedules remain reportable even after withdrawal or batch closure.
    const visible = remindersOnly ? tasks.filter(task =>
      !task.batch?.closedAt && !workStop(task.snapshotJson) &&
      task.schedules.some(slot => slot.active && slot.reportable && slot.startAt < end && slot.endAt > start)
    ) : tasks;
    const events = visible.length && !remindersOnly ? await this.acknowledgements(this.db, visible.map(task => task.id)) : [];
    const canConfirm = permits(permissions, 'driverDailyReports', 'confirm');
    return visible.map(task => {
      const slot = workStop(task.snapshotJson)?.beforeStart
        ? { startAt: task.startAt, endAt: task.endAt, scheduleActive: false }
        : scheduledForDay(task, date);
      const { id, version, title, workLocation, plannedQuantity, outputUnit, notes } = task;
      const info = task.snapshotJson as Prisma.JsonObject;
      const metadata = task.job.metadataJson as Prisma.JsonObject | null;
      return {
        id, version, displayCode: withWorkCode(task).displayCode, title, workLocation, plannedQuantity, outputUnit, notes,
        startAt: slot.startAt, endAt: slot.endAt, assetName: info.assetName, assetCode: info.assetCode,
        unitName: info.unitName, jobName: info.jobName, jobCode: info.jobCode,
        jobTranslations: { en: metadata?.nameEn, km: metadata?.nameKm },
        workStop: workStop(task.snapshotJson), acknowledgedAt: receivedAt(events, task), canAcknowledge: canConfirm && !workStop(task.snapshotJson) && slot.scheduleActive && !task.batch?.closedAt,
      };
    });
  }

  async acknowledge(id: number, dto: AcknowledgeFleetWorkDto, actor: OperationalActor) {
    const driverEmployeeId = this.driverEmployeeId(actor);
    if (!permits(await this.driverWorkPermissions(actor), 'driverDailyReports', 'confirm')) {
      throw new ForbiddenException('Tài khoản chưa được cấp quyền xác nhận đã nhận.');
    }
    return this.recordAcknowledgement(id, dto, actor, driverEmployeeId);
  }

  async acknowledgeOnBehalf(id: number, dto: AcknowledgeFleetWorkOnBehalfDto, actor: OperationalActor) {
    const group = actor.permissionGroup;
    if (actor.application !== 'FLEET' || actor.role !== Role.FARM_MANAGER || !group?.isActive ||
        !usesFixedUnitScope(group.code) || !permits(group.permissions, 'workAssignments', 'view') ||
        !permits(group.permissions, 'workAssignments', 'confirm')) {
      throw new ForbiddenException('Chỉ A04 và A05 được cấp quyền mới có thể nhận việc hộ.');
    }
    if (dto.phoneConfirmed !== true) throw new BadRequestException('Xác nhận đã gọi điện và tài xế đồng ý nhận việc.');
    return this.recordAcknowledgement(id, dto, actor);
  }

  private recordAcknowledgement(id: number, dto: AcknowledgeFleetWorkDto, actor: OperationalActor, driverEmployeeId?: number) {
    const onBehalf = driverEmployeeId === undefined;
    return this.transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${id} FOR UPDATE`;
      const task = await tx.fleetWorkAssignment.findUnique({ where: { id }, select: driverWorkSelect });
      if (!task || (!onBehalf && task.driverEmployeeId !== driverEmployeeId)) throw new NotFoundException('Không tìm thấy công việc được giao.');
      if (onBehalf) await assertManagementUnitAccess(tx, actor, task.managementUnitId);
      if (task.version !== dto.expectedVersion) throw new ConflictException('Phân công đã thay đổi. Vui lòng xem lại công việc.');
      const acknowledgedAt = receivedAt(await this.acknowledgements(tx, [id]), task);
      if (acknowledgedAt) return { acknowledgedAt };
      await assertReceivable(tx, task);
      const { start, end } = workDayWindow(dto.date);
      if (task.batch?.closedAt || !task.schedules.some(slot => slot.reportable && slot.active && slot.startAt < end && slot.endAt > start)) {
        throw new ConflictException('Lịch công việc đã kết thúc hoặc bị rút. Vui lòng xem lại công việc.');
      }
      if (onBehalf && await tx.fleetDailyReport.findFirst({ where: { assignmentId: id }, select: { id: true } })) {
        throw new ConflictException('Công việc đã có nhật ký. Hãy tải lại danh sách.');
      }
      const event = await tx.operationalAuditLog.create({
        data: {
          entityType: 'WORK_ORDER', entityId: id, actorId: actor.id, action: driverReceived,
          ...(onBehalf ? { reason: 'Đã gọi điện và tài xế đồng ý nhận việc.' } : {}),
          newValue: { assignmentId: id, assignmentVersion: task.version, driverEmployeeId: task.driverEmployeeId,
            ...(onBehalf ? { receiptMode: 'ON_BEHALF', channel: 'PHONE' } : {}),
          },
        },
        select: { createdAt: true },
      });
      return { acknowledgedAt: event.createdAt };
    });
  }

  async unitChoices(db: PrismaService | Prisma.TransactionClient, unitId: number) {
    const ids = await resourceManagementUnitIds(db, unitId);
    return db.driverManagementUnit.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, code: true, complexCode: true } });
  }
  async context(query: FleetWorkFilterDto, actor: OperationalActor, allUnits = false, db: Prisma.TransactionClient = this.db) {
    const { startAt, endAt } = workPeriod(query);
    const scope = await scopedManagementUnitIds(db, actor);
    const units = await db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, code: true, name: true, level: true, complexCode: true }, orderBy: { name: 'asc' } });
    const jobs = await db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, code: true, name: true, parentCode: true, parentName: true, metadataJson: true }, orderBy: { code: 'asc' } });
    if (!query.managementUnitId && !allUnits) return { units: mechanicalUnitOptions(units), jobs, assets: [], otherAssets: [], drivers: [], teamLeaders: [] };
    const unit = query.managementUnitId ? await assertManagementUnitAccess(db, actor, query.managementUnitId) : null;
    const choices = unit ? await this.unitChoices(db, unit.id) : units, ids = choices.map(row => row.id);
    if (query.availableOnly && query.excludeAssignmentId) await this.accessible(db, query.excludeAssignmentId, actor);
    const [vehicles, implementsForUnit, employees, bookings] = await Promise.all([
      db.vehicle.findMany({ where: await borrowingResourceScope(db, 'VEHICLE', ids, startAt, endAt), select: assetFields, orderBy: { code: 'asc' } }),
      db.agriculturalImplement.findMany({ where: { AND: [await borrowingResourceScope(db, 'IMPLEMENT', ids, startAt, endAt), { status: { in: readyWorkStatuses } }] }, select: assetFields, orderBy: { code: 'asc' } }),
      db.employeeRecord.findMany({ where: { complex: { in: [...new Set(choices.map(row => row.complexCode))] }, status: { in: ['Hoạt động', 'Đang làm việc'] } }, select: employeeFields, orderBy: { fullName: 'asc' } }),
      query.availableOnly ? db.fleetWorkAssignment.findMany({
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
  async reportExport(query: FleetWorkFilterDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN && (!actor.permissionGroup?.isActive || !['workAssignments', 'dailyReports'].every(screen => permits(actor.permissionGroup!.permissions, screen, 'view')) || !permits(actor.permissionGroup.permissions, 'workAssignments', 'export'))) throw new ForbiddenException('Cần quyền xem, xuất giao công việc và xem nhật ký để xuất báo cáo kèm nhật ký.');
    return (await this.list({ ...query, includeStatusCounts: '1' }, actor, true)).items;
  }
  async list(query: FleetWorkFilterDto, actor: OperationalActor, reportExport = false) {
    const { startAt, endAt } = workPeriod(query);
    const carryUnfinished = query.includeUnfinished === '1';
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const search = query.search?.trim();
    const textFilters = [
      { value: query.asset, keys: ['assetCode', 'assetName', 'supplementalAssetCode', 'supplementalAssetName'] },
      { value: query.driver, keys: ['driverName', 'driverCode'] },
      { value: query.leader, keys: ['teamLeaderName'] },
    ];
    const where: Prisma.FleetWorkAssignmentWhereInput = {
      ...(query.workCode?.trim() ? fleetCodeFilter(query.workCode, '1') : {}),
      ...(query.planCode?.trim() ? { batch: { plan: fleetCodeFilter(query.planCode, '0') } } : {}),
      ...(query.workTitle?.trim() ? { title: { contains: query.workTitle.trim() } } : {}),
      ...(search ? { OR: [{ title: { contains: search } }, { workLocation: { contains: search } }] } : {}),
      AND: textFilters.flatMap(({ value, keys }) => value?.trim() ? [{
        OR: keys.map(path => ({ snapshotJson: { path: `$.${path}`, string_contains: value.trim() } })),
      }] : []),
      managementUnitId: query.managementUnitId || (scope ? { in: scope } : undefined),
      schedules: { some: { startAt: { lt: endAt }, ...(carryUnfinished
        ? { OR: [{ active: true, endAt: { gt: startAt } }, { reportable: true }, { ...withdrawnForWorkshop, endAt: { gt: startAt } }] }
        : { endAt: { gt: startAt }, OR: [{ active: true }, { reportable: true }, withdrawnForWorkshop] }) } },
    };
    type ListSchedule = { active: boolean; reportable: boolean; startAt: Date; endAt: Date };
    const matchingSchedule = <T extends ListSchedule>(schedules: T[], dailyReports: Pick<FleetDailyReport, 'status' | 'reportDate' | 'confirmedById'>[]) => {
      const visible = schedules.filter(slot => slot.startAt < endAt && slot.endAt > startAt);
      const current = visible.find(slot => slot.active) || visible.find(slot => slot.reportable) || visible[0];
      if (current || !carryUnfinished) return { visible, slot: current, carried: false };
      const prior = schedules.find(slot => slot.reportable && slot.endAt <= startAt &&
        workDisplayStatus({
          schedules: [slot],
          dailyReports: dailyReports.filter(report => report.reportDate.toISOString().slice(0, 10) >= fleetLocalDay(slot.startAt) &&
            report.reportDate.toISOString().slice(0, 10) <= fleetLocalDay(new Date(+slot.endAt - 1))),
        }) !== 'COMPLETED');
      return { visible: prior ? [prior] : [], slot: prior, carried: !!prior };
    };
    const direction = query.sortDirection ?? 'asc';
    const orderBy = [{ startAt: direction }, { id: direction }];
    const skip = reportExport ? 0 : (query.page - 1) * query.limit;
    const loadPage = (db: Prisma.TransactionClient, ids?: number[]) =>
      db.fleetWorkAssignment.findMany({
        where: ids ? { AND: [where, { id: { in: ids } }] } : where, include: {
          ...workPeople, ...workStatusFields,
          ...(reportExport ? { dailyReports: { where: { managementUnitId: query.managementUnitId || (scope ? { in: scope } : undefined) }, include: { createdBy: { select: { fullName: true } }, updatedBy: { select: { fullName: true } } }, orderBy: [{ reportDate: direction }, { id: direction }] } } : {}),
          batch: { include: { plan: { select: { id: true, title: true, createdAt: true } } } },
          _count: { select: { dailyReports: true } },
          schedules: { orderBy: { id: 'desc' } },
        },
        orderBy, skip: ids ? 0 : skip, take: reportExport ? undefined : query.limit,
      });
    const [items, total, statusCounts, receiptEvents] = query.includeStatusCounts || query.status || carryUnfinished
      ? await this.db.$transaction(async tx => {
        const candidates = await tx.fleetWorkAssignment.findMany({ where, select: { id: true, startAt: true, createdAt: true, ...workStatusFields,
          schedules: { select: { ...workStatusFields.schedules.select, active: true }, orderBy: { id: 'desc' } },
        }, orderBy });
        const events = candidates.length ? await this.acknowledgements(tx, candidates.map(row => row.id)) : [];
        const received = new Set(events.map(event => event.entityId));
        const byStatus = { ASSIGNED: [] as number[], LATE_RECEIPT: [] as number[], IN_PROGRESS: [] as number[], COMPLETED: [] as number[] };
        const matched: number[] = [];
        const now = Date.now();
        for (const candidate of candidates) {
          const { slot, carried } = matchingSchedule(candidate.schedules, candidate.dailyReports);
          if (carryUnfinished && !slot) continue;
          matched.push(candidate.id);
          const day = carried ? undefined : fleetLocalDay(slot?.startAt ?? candidate.startAt);
          const status = assignmentDisplayStatus(candidate, received.has(candidate.id), day);
          byStatus[status].push(candidate.id);
          if (status === 'ASSIGNED' && slot?.active && now >= workReceiptDeadline(workReceiptStart(+slot.startAt, +candidate.createdAt)))
            byStatus.LATE_RECEIPT.push(candidate.id);
        }
        const filtered = query.status ? byStatus[query.status] : carryUnfinished ? matched : undefined;
        const rows = await loadPage(tx, reportExport ? filtered : filtered?.slice(skip, skip + query.limit));
        return [rows, filtered?.length ?? candidates.length, { ASSIGNED: byStatus.ASSIGNED.length, LATE_RECEIPT: byStatus.LATE_RECEIPT.length, IN_PROGRESS: byStatus.IN_PROGRESS.length, COMPLETED: byStatus.COMPLETED.length }, events] as const;
      })
      : [...await this.db.$transaction([loadPage(this.db), this.db.fleetWorkAssignment.count({ where })]), undefined, undefined] as const;
    const events = receiptEvents ?? (items.length ? await this.acknowledgements(this.db, items.map(row => row.id)) : []);
    const receiptByAssignment = new Map([...events].reverse().map(event => [event.entityId, event]));
    return { items: items.map(({ dailyReports, schedules, ...row }) => {
      const { visible, slot, carried } = matchingSchedule(schedules, dailyReports);
      const planningRecord = row.batch?.plan ? withPlanCode(row.batch.plan) : null;
      const day = fleetLocalDay(slot?.startAt ?? row.startAt);
      const receipt = receiptByAssignment.get(row.id);
      const acknowledgedAt = receipt?.createdAt ?? null;
      const acknowledgedOnBehalfBy = (receipt?.newValue as Prisma.JsonObject | undefined)?.receiptMode === 'ON_BEHALF' ? receipt?.actor?.fullName : undefined;
      return { ...withWorkCode(row), planningRecord, schedules: visible, startAt: slot?.startAt ?? row.startAt, endAt: slot?.endAt ?? row.endAt,
        ...(reportExport ? { reports: dailyReports.filter(report => {
          const date = report.reportDate.toISOString().slice(0, 10);
          const first = carried && slot ? slot.startAt : startAt;
          const last = carried && slot ? slot.endAt : endAt;
          return date >= fleetLocalDay(first) && date <= fleetLocalDay(new Date(+last - 1));
        }) } : {}),
        acknowledgedAt, acknowledgedOnBehalfBy, canAdjust: !acknowledgedAt && !dailyReports.length && (!!slot?.active || !!workStop(row.snapshotJson)?.beforeStart) && !row.batch?.closedAt && fleetLocalDay(row.startAt) >= oldestFleetDay(undefined, workBackdateDays),
        scheduleActive: !!slot?.active, displayStatus: assignmentDisplayStatus({ schedules, dailyReports }, !!acknowledgedAt, carried ? undefined : day),
        hasSubmittedReport: dailyReports.some(report => report.reportDate.toISOString().slice(0, 10) === day &&
          ['SUBMITTED_ON_TIME', 'ACCEPTED'].includes(report.status)) };
    }), total, page: query.page, limit: query.limit, ...(statusCounts ? { statusCounts } : {}) };
  }

  async pending(query: FleetWorkFilterDto, actor: OperationalActor) {
    const { startAt, endAt } = workPeriod(query);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    if ([query.workCode, query.asset, query.driver, query.leader].some(value => value?.trim())) return { items: [], total: 0, page: query.page, limit: query.limit };
    const scope = await scopedManagementUnitIds(this.db, actor);
    const from = new Date(fleetLocalDay(startAt));
    const to = new Date(fleetLocalDay(new Date(+endAt - 1)));
    const search = query.search?.trim();
    const where: Prisma.FleetWorkBatchWhereInput = {
      managementUnitId: query.managementUnitId || (scope ? { in: scope } : undefined),
      closedAt: null, plan: { extractionStatus: 'READY', ...(query.planCode?.trim() ? fleetCodeFilter(query.planCode, '0') : {}) }, startDate: { lte: to },
      ...(query.workTitle?.trim() ? { title: { contains: query.workTitle.trim() } } : {}),
      AND: [
        ...(query.includeUnfinished === '1' ? [] : [{ OR: [{ expectedEndDate: null }, { expectedEndDate: { gte: from } }] }]),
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
    const [batch, reports, schedules, acknowledgements] = await Promise.all([
      row.batchId ? this.db.fleetWorkBatch.findUnique({ where: { id: row.batchId }, include: { plan: { select: { id: true, title: true, createdAt: true } } } }) : null,
      this.db.fleetDailyReport.findMany({ where: { assignmentId: id }, select: { id: true, createdAt: true, clientRequestId: true, ...workStatusFields.dailyReports.select }, orderBy: [{ reportDate: 'asc' }, { id: 'asc' }] }),
      this.db.fleetWorkSchedule.findMany({ where: { assignmentId: id }, select: { ...workStatusFields.schedules.select, active: true } }),
      this.acknowledgements(this.db, [id]),
    ]);
    const planningRecord = batch?.plan ? withPlanCode(batch.plan) : null;
    const acknowledgedAt = acknowledgements.find(event => event.entityId === id)?.createdAt ?? null;
    return { ...withWorkCode(row), planningRecord, acknowledgedAt,
      canAdjust: !acknowledgedAt && !reports.length && (schedules.some(slot => slot.active) || !!workStop(row.snapshotJson)?.beforeStart) && !batch?.closedAt && fleetLocalDay(row.startAt) >= oldestFleetDay(undefined, workBackdateDays),
      displayStatus: assignmentDisplayStatus({ schedules, dailyReports: reports }, !!acknowledgedAt, fleetLocalDay(row.startAt)),
      diaries: reports.map(({ confirmedById, ...report }) => withDiaryCode(withDiaryUserNotes(report))) };
  }
  async forPlan(id: number, actor: OperationalActor) {
    const plan = await this.db.fleetWorkPlan.findUnique({ where: { id }, select: { id: true, title: true, createdAt: true, managementUnitId: true, extractionStatus: true, managementUnit: { select: { name: true, code: true, complexCode: true } } } });
    if (plan?.extractionStatus !== 'READY') throw new NotFoundException('Kế hoạch chưa có công việc được xác nhận.');
    await assertManagementUnitAccess(this.db, actor, plan.managementUnitId);
    const planningRecord = withPlanCode(plan);
    const rows = await this.db.fleetWorkAssignment.findMany({ where: { managementUnitId: plan.managementUnitId, batch: { planId: id } }, include: { ...workPeople, ...workStatusFields }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }] });
    const events = rows.length ? await this.acknowledgements(this.db, rows.map(row => row.id)) : [];
    return { plan: planningRecord, items: rows.map(({ schedules, dailyReports, ...row }) => ({
      ...withWorkCode(row), displayStatus: assignmentDisplayStatus({ schedules, dailyReports }, events.some(event => event.entityId === row.id), fleetLocalDay(row.startAt)),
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
  saveRow(tx: Prisma.TransactionClient, dto: SaveFleetWorkDto, actor: OperationalActor, id?: number, rescheduling?: boolean): Promise<Prisma.FleetWorkAssignmentGetPayload<{ include: typeof workPeople }>>;
  saveRow(tx: Prisma.TransactionClient, dto: SaveFleetWorkDto, actor: OperationalActor, id: undefined, rescheduling: false, validateOnly: boolean, fromExcel?: boolean): Promise<FleetWorkAssignment | null>;
  async saveRow(tx: Prisma.TransactionClient, dto: SaveFleetWorkDto, actor: OperationalActor, id?: number, rescheduling = false, validateOnly = false, fromExcel = false) {
    const { startAt, endAt } = dailyWorkPeriod(dto);
    if (Number(!!dto.vehicleId) + Number(!!dto.implementId) !== 1) throw new BadRequestException('Chọn đúng một xe hoặc MMTB.');
    if (dto.plannedQuantity != null && (!Number.isFinite(dto.plannedQuantity) || dto.plannedQuantity < 0 || !dto.outputUnit?.trim())) throw new BadRequestException('Khối lượng kế hoạch phải không âm và có đơn vị tính.');
    const data = { workLocationId: dto.workLocationId || null, batchId: dto.batchId || null, managementUnitId: dto.managementUnitId, driverEmployeeId: dto.driverEmployeeId, vehicleId: dto.vehicleId || null, implementId: dto.implementId || null, jobId: dto.jobId, title: dto.title.trim(), workLocation: dto.workLocation.trim(), startAt, endAt, plannedQuantity: dto.plannedQuantity ?? null, outputUnit: dto.outputUnit?.trim() || null, notes: dto.notes?.trim() || null };
    if (!data.title || !data.workLocation) throw new BadRequestException('Nhập nội dung và vị trí công việc.');

        if (id) await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${id} FOR UPDATE`;
        const old = id ? await this.accessible(tx, id, actor) : null;
        if (old) {
          await this.assertAdjustable(tx, old.id);
          if (!rescheduling && !workStop(old.snapshotJson)?.beforeStart && !await tx.fleetWorkSchedule.count({ where: { assignmentId: old.id, active: true } })) throw new ConflictException('Phân công chỉ còn lịch sử, không được điều chỉnh.');
        }
        let inheritedLocation: { workLocation: string; workLocationId?: string | null } | null = old;
        const oldLeader = (old?.snapshotJson as Prisma.JsonObject | undefined)?.teamLeaderEmployeeId;
        const leaderChanged = dto.teamLeaderEmployeeId != null && oldLeader !== dto.teamLeaderEmployeeId;
        const supplementalKey = dto.supplementalAssetKey === undefined && old ? workSupplementalKey(old.snapshotJson) : dto.supplementalAssetKey || null;
        const supplemental = supplementalKey ? parseWorkAssetKey(supplementalKey) : null;
        const changedOther = (old ? workSupplementalKey(old.snapshotJson) : null) !== supplementalKey;
        if (old && (old.version !== dto.expectedVersion || old.managementUnitId !== dto.managementUnitId || old.clientRequestId !== dto.clientRequestId)) throw new ConflictException('Công việc đã thay đổi hoặc khác đơn vị. Tải lại trước khi điều chỉnh.');
        if (old && old.batchId !== data.batchId) throw new ConflictException('Giữ nguyên đợt công việc đã lưu để không thay đổi mã công việc.');
        const unit = await assertManagementUnitAccess(tx, actor, dto.managementUnitId);
        let planWork = false;
        let planTitle: string | undefined;
        if (data.batchId) {
          await tx.$queryRaw`SELECT id FROM fleet_work_batches WHERE id = ${data.batchId} FOR UPDATE`;
          const batch = await tx.fleetWorkBatch.findUnique({ where: { id: data.batchId }, include: { plan: { select: { extractionStatus: true } } } });
          if (!batch || batch.managementUnitId !== unit.id) throw new BadRequestException('Chọn đợt thuộc đơn vị thực hiện.');
          if (batch.planId && batch.plan?.extractionStatus !== 'READY') throw new ConflictException('Chỉ giao việc khi kế hoạch đã được xác nhận.');
          inheritedLocation = old || batch;
          planWork = !!batch.planId;
          if (planWork) planTitle = batch.title;
          if (batch.planId && !dto.teamLeaderEmployeeId && !oldLeader) throw new BadRequestException('Chọn đội trưởng quản lý cho công việc thuộc kế hoạch.');
          if (batch.closedAt) throw new ConflictException('Đợt đã kết thúc; mở lại trước khi phân công thêm.');
          if (batch.jobId !== data.jobId || (old?.workLocation ?? batch.workLocation) !== data.workLocation && !fromExcel && !dto.continuationOfId || batch.outputUnit !== data.outputUnit) throw new BadRequestException('Công việc, vị trí và ĐVT phải đúng đợt đã chọn.');
          if (planWork && !fromExcel && !dto.continuationOfId && dto.workLocationId && dto.workLocationId !== inheritedLocation.workLocationId) throw new BadRequestException('Lô/thửa phải giữ đúng hạng mục kế hoạch đã chọn.');
        }
        const existing = !id ? await tx.fleetWorkAssignment.findUnique({ where: { clientRequestId: dto.clientRequestId }, include: workPeople }) : null;
        if (existing) {
          if (existing.createdById === actor.id && existing.version === 1 && (existing.continuationOfId || null) === (dto.continuationOfId || null) && workSupplementalKey(existing.snapshotJson) === supplementalKey && (dto.teamLeaderEmployeeId ?? null) === ((existing.snapshotJson as Prisma.JsonObject).teamLeaderEmployeeId ?? null) && Object.entries(data).filter(([field]) => field !== 'workLocationId').every(([field, value]) => JSON.stringify(existing[field as keyof typeof data]) === JSON.stringify(value))) return existing;
          throw new ConflictException('Mã yêu cầu đã được dùng với nội dung khác. Tải lại danh sách trước khi tạo tiếp.');
        }
        if (planWork && !dto.continuationOfId && data.title !== (old?.title ?? planTitle)) throw new BadRequestException('Nội dung giao phải giữ đúng hạng mục kế hoạch.');
        if (fleetLocalDay(startAt) < oldestFleetDay(undefined, workBackdateDays)) throw invalidWorkField('date', 'Ngày giao việc chỉ được lùi tối đa 7 ngày.');
        if (old && !rescheduling && fleetLocalDay(old.startAt) < oldestFleetDay(undefined, workBackdateDays)) throw new BadRequestException('Công việc quá 7 ngày chỉ được xem.');
        if (dto.continuationOfId) {
          if (id) throw new BadRequestException('Tiếp tục phải tạo phân công ngày mới, giữ nguyên ngày cũ.');
          await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${dto.continuationOfId} FOR UPDATE`;
          const parent = await this.accessible(tx, dto.continuationOfId, actor);
          if (parent.version !== dto.continuationVersion) throw new ConflictException('Công việc trước đã thay đổi. Tải lại trước khi tiếp tục.');
          inheritedLocation = parent;
          if (planWork && data.title !== parent.title) throw new BadRequestException('Nội dung giao phải giữ đúng công việc được tiếp tục.');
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
        if (!driver || !workDriverMatches(driver, choices)) throw invalidWorkField('driverName', 'Chọn tài xế đang làm việc thuộc đơn vị thực hiện.');
        const leader = leaderChanged ? await tx.employeeRecord.findUnique({ where: { id: dto.teamLeaderEmployeeId }, select: employeeFields }) : null;
        if (leaderChanged && (!leader || !reportLeaderMatches(leader, unit))) throw invalidWorkField('leaderName', 'Chọn đội trưởng quản lý đang làm việc thuộc đơn vị thực hiện.');
        const asset = type === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: assetId }, select: assetFields }) : await tx.agriculturalImplement.findUnique({ where: { id: assetId }, select: assetFields });
        const otherOnly = supplementalKey === `${type}:${assetId}`;
        const assetField = otherOnly ? 'supplementalCode' : 'vehicleCode';
        if (!asset || !canAssignWorkAsset(type, asset)) throw invalidWorkField(assetField, unavailableAssetMessage(type, asset?.status, 'Xe/MMTB đã loại biên, chưa sẵn sàng hoặc không tồn tại.'));
        const assigningPlanAsset = planWork && (!old || old.vehicleId !== data.vehicleId || old.implementId !== data.implementId || changedOther);
        if (assigningPlanAsset && (!data.vehicleId || otherOnly)) throw invalidWorkField('vehicleCode', 'Giao theo kế hoạch cần chọn một xe thực hiện.');
        if (!(otherOnly ? otherWorkGroups : primaryWorkGroups).includes(workAssetGroup(asset))) throw invalidWorkField(assetField, otherOnly ? 'Khác xe chỉ nhận tài sản thuộc nhóm 4 và 5.' : 'Xe giao công việc chỉ nhận Máy công trình, Máy nông nghiệp và Phương tiện vận tải. Chọn nhóm 4–5 tại Khác xe.');
        const unitIds = choices.map(row => row.id);
        await assertWorkAssetUnit(assetField, tx, type, asset, unitIds, startAt, endAt);
        const other = !supplemental || otherOnly ? null : supplemental.type === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: supplemental.id }, select: assetFields }) : await tx.agriculturalImplement.findUnique({ where: { id: supplemental.id }, select: assetFields });
        if (assigningPlanAsset && other && workAssetGroup(other) !== attachedWorkGroup) throw invalidWorkField('supplementalCode', 'MMTB chỉ nhận thiết bị gắn/kéo theo xe.');
        if (supplemental && !otherOnly) {
          if (!other || !otherWorkGroups.includes(workAssetGroup(other)) || !canAssignWorkAsset(supplemental.type, other)) throw invalidWorkField('supplementalCode', unavailableAssetMessage(supplemental.type, other?.status, 'Chọn tài sản Khác xe sẵn sàng thuộc nhóm 4 và 5.'));
          await assertWorkAssetUnit('supplementalCode', tx, supplemental.type, other, unitIds, startAt, endAt);
        }
        const job = await tx.catalogItem.findUnique({ where: { id: dto.jobId } });
        if (!job || job.type !== 'DISPATCH_JOB_ITEM' || job.status !== 'HOAT_DONG' || (job.metadataJson as { usage?: string } | null)?.usage !== 'WORK') throw new BadRequestException('Chọn công việc đang hoạt động trong danh mục.');
        const allowed = asset.vehicleType?.allowedWorkItems || [];
        if (allowed.length && !allowed.some(item => item.id === job.id)) throw invalidWorkField('vehicleCode', 'Công việc không thuộc công việc đã khai báo cho chủng loại xe/MMTB.');
        // shortcut: checks Fleet work assignments; connect dispatch availability when the two scheduling flows are integrated.
        const overlaps = await tx.fleetWorkAssignment.findMany({ where: { ...(id ? { id: { not: id } } : {}), schedules: { some: { active: true, startAt: { lt: endAt }, endAt: { gt: startAt } } }, OR: [{ driverEmployeeId: dto.driverEmployeeId }, workAssetWhere(type, assetId), ...(supplemental && !otherOnly ? [workAssetWhere(supplemental.type, supplemental.id)] : [])] }, select: { driverEmployeeId: true, vehicleId: true, implementId: true, snapshotJson: true } });
        if (overlaps.length) {
          const driverMessage = 'Tài xế đã có công việc trùng khoảng thời gian.';
          const assetMessage = 'Xe/MMTB đã có công việc trùng khoảng thời gian.';
          const fields: Record<string, string[]> = {};
          for (const overlap of overlaps) {
            if (overlap.driverEmployeeId === dto.driverEmployeeId) fields.driverName = [driverMessage];
            const keys = [overlap.vehicleId ? `VEHICLE:${overlap.vehicleId}` : `IMPLEMENT:${overlap.implementId}`, workSupplementalKey(overlap.snapshotJson)];
            if (keys.includes(`${type}:${assetId}`)) fields[assetField] = [assetMessage];
            if (supplementalKey && keys.includes(supplementalKey)) fields.supplementalCode = [assetMessage];
          }
          const messages = [...new Set(Object.values(fields).flat())];
          throw new ConflictException({ message: fields.driverName ? driverMessage : assetMessage, fieldErrors: { ...fields, startTime: messages, endTime: messages } });
        }
        data.workLocationId = planWork && (!fromExcel || inheritedLocation?.workLocation === data.workLocation && inheritedLocation.workLocationId && !dto.proposeWorkLocation)
          ? inheritedLocation?.workLocationId || null
          : await resolveWorkLocation(tx, actor, { ...data, workLocationId: dto.workLocationId, proposeWorkLocation: dto.proposeWorkLocation }, 'Công việc · ' + data.title, validateOnly, inheritedLocation || undefined);
        if (validateOnly) return null;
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
        if (!old || workStop(old.snapshotJson) || rescheduling || old.startAt.getTime() !== startAt.getTime() || old.endAt.getTime() !== endAt.getTime()) {
          if (old) await tx.fleetWorkSchedule.updateMany({ where: { assignmentId: row.id, active: true }, data: { active: false, ...(!rescheduling ? { reportable: false } : {}) } });
          await tx.fleetWorkSchedule.create({ data: { assignmentId: row.id, startAt, endAt, createdById: actor.id } });
          if (row.vehicleId && process.env.QLSC_ENABLED === '1') {
            const plans = await tx.alertEvent.findMany({
              where: { vehicleId: row.vehicleId, alertType: 'QLSC_PLAN', status: { in: ['OPEN', 'IN_PROGRESS'] } },
              select: { id: true, message: true, metadataJson: true },
            });
            for (const plan of plans) {
              const booking = plan.metadataJson as { appointment?: number; eta?: number } | null;
              if (!booking?.appointment || booking.appointment >= +endAt || (booking.eta || booking.appointment + 1) <= +startAt) continue;
              const dedupeKey = `QLSC_CONFLICT_${plan.id}_${row.id}_${row.version}`;
              await tx.alertEvent.upsert({ where: { dedupeKey }, update: {}, create: {
                dedupeKey, vehicleId: row.vehicleId, managementUnitId: row.managementUnitId, sourceType: 'FleetWorkAssignment',
                sourceId: String(row.id), category: 'MAINTENANCE', alertType: 'QLSC_CONFLICT', severity: 'WARNING',
                title: 'Giao việc trùng lịch bảo dưỡng', message: plan.message,
              } });
            }
          }
        }
        await tx.operationalAuditLog.create({ data: { entityType: row.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: row.vehicleId || row.implementId, actorId: actor.id, action: old ? 'FLEET_WORK_UPDATE' : 'FLEET_WORK_CREATE', oldValue: old ? snapshot(old) : Prisma.DbNull, newValue: snapshot(row) } });
        return row;
  }
  async transaction<T>(body: (tx: Prisma.TransactionClient) => Promise<T>, timeout = 20000) {
    try { return await this.db.$transaction(body, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout }); }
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
      const [row] = await this.codedRows(tx, [await this.saveRow(tx, { ...dto, proposeWorkLocation: dto.proposeWorkLocation ?? true }, actor, id)]);
      return row;
    });
  }
  saveDay(dto: SaveFleetWorkDayDto, actor: OperationalActor) {
    const first = dto.items[0];
    if (!first || dto.items.some(row => row.managementUnitId !== first.managementUnitId)) {
      throw new BadRequestException('Các dòng giao việc phải cùng đơn vị thực hiện.');
    }
    const days = dto.items.map(row => {
      const { startAt, endAt } = workPeriod(row);
      const day = fleetLocalDay(startAt);
      if (fleetLocalDay(endAt) !== day) throw new BadRequestException('Giờ bắt đầu và kết thúc của mỗi dòng phải cùng ngày.');
      return day;
    });
    const differentResources = dto.items.some(row => row.driverEmployeeId !== first.driverEmployeeId ||
      row.vehicleId !== first.vehicleId || row.implementId !== first.implementId || (row.supplementalAssetKey || null) !== (first.supplementalAssetKey || null));
    const planRequired = differentResources ? 'Chỉ có thể chọn xe/MMTB và tài xế riêng từng dòng trong cùng một kế hoạch.'
      : days.some(day => day !== days[0]) ? 'Chỉ có thể giao nhiều ngày trong cùng một kế hoạch.' : '';
    return this.saveRows(dto.items, actor, planRequired);
  }

  saveOutsidePlan(dto: SaveFleetWorkDayDto, actor: OperationalActor) {
    if (dto.items.length > workDayAssignmentRowLimit) throw new BadRequestException(`Công việc ngoài kế hoạch chỉ được lưu tối đa ${workDayAssignmentRowLimit} dòng mỗi lượt.`);
    const index = dto.items.findIndex(row => row.batchId || row.continuationOfId || row.continuationVersion || row.expectedVersion || !row.teamLeaderEmployeeId);
    if (index >= 0) throw new BadRequestException(`Dòng ${index + 1}: Công việc ngoài kế hoạch phải tạo mới và có đội trưởng quản lý.`);
    return this.saveRows(dto.items, actor);
  }

  private saveRows(items: SaveFleetWorkDto[], actor: OperationalActor, planRequired = '') {
    if (new Set(items.map(row => row.clientRequestId)).size !== items.length) throw new BadRequestException('Mỗi công việc phải có mã yêu cầu riêng.');
    const largePlan = items.length > workDayAssignmentRowLimit;
    return this.transaction(async tx => {
      if (planRequired || largePlan) {
        const unit = await assertManagementUnitAccess(tx, actor, items[0].managementUnitId);
        const batchIds = [...new Set(items.map(row => row.batchId || 0))];
        const batches = await tx.fleetWorkBatch.findMany({
          where: { id: { in: batchIds }, managementUnitId: unit.id },
          select: { planId: true },
        });
        const planId = batches[0]?.planId;
        if (!planId || batches.length !== batchIds.length || batches.some(row => row.planId !== planId)) {
          throw new BadRequestException(planRequired || `Chỉ giao hơn ${workDayAssignmentRowLimit} dòng khi tất cả hạng mục thuộc cùng một kế hoạch.`);
        }
      }
      const rows = [];
      for (const [index, item] of items.entries()) {
        try { rows.push(await this.saveRow(tx, { ...item, proposeWorkLocation: item.proposeWorkLocation ?? true }, actor)); }
        catch (error) {
          if (error instanceof HttpException) throw new HttpException(`Dòng ${index + 1}: ${error.message}`, error.getStatus());
          throw error;
        }
      }
      return this.codedRows(tx, rows);
    }, largePlan ? 60000 : undefined);
  }
}
