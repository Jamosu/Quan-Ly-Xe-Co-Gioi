import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { DAILY_DIARY_WORKFLOW, diaryEntryDraftOnly, savedDiaryStatus, matchesDiaryRequestStatus } from '../common/utils/daily-diary-workflow';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { FleetVehicleDayReport, Prisma, Role } from '@prisma/client';
import { activityEntry } from '../daily-reports/daily-report-activity';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/unit-operations-scope';
import { requiresDiaryAllocation } from '../common/utils/allocation-effective';
import { assertBorrowingResourceUse, borrowingResourceScope, lockBorrowingAsset } from '../common/utils/fleet-borrowing';
import { assertDiaryDate, reportDay, ReportValues } from '../daily-reports/daily-report-values';
import { workDriverMatches } from '../fleet-work/fleet-work.service';
import { DayReportDto, MeterChangeDto, OperationFilterDto, OperationTransitionDto, ReportWindowDto } from './fleet-operations.dto';
import { operationJson, requireOperation } from './technical-standards.service';

import { WorkExceptionsService } from './work-exceptions.service';
import { FuelEvidence, assertFuelEvidence } from '../vehicles/vehicle-fuel-evidence';
import { privateDocumentPath } from './plan-extraction';
import { unlink } from 'fs/promises';

type Db = PrismaService | Prisma.TransactionClient;
export const assetResource = (key: string) => {
  if (!/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/.test(key)) throw new BadRequestException('Chọn xe/MMTB hợp lệ.');
  const [kind, value] = key.split(':'), id = Number(value);
  if (id > 2147483647) throw new BadRequestException('Mã xe/MMTB không hợp lệ.');
  return { kind: kind as 'VEHICLE' | 'IMPLEMENT', id, where: kind === 'VEHICLE' ? { vehicleId: id, implementId: null } : { implementId: id, vehicleId: null } };
};
export const hoursOf = (row: { meterType: string; valuesJson: unknown }) => { const v = row.valuesJson as ReportValues; return Number(v.actualHours ?? (row.meterType === 'HOURS' ? v.operatingTotal ?? 0 : 0)); };
@Injectable()
export class DiaryControlsService {
  constructor(private readonly db: PrismaService, @Optional() private readonly exceptions?: WorkExceptionsService) {}
  private async asset(tx: Db, unitId: number, key: string, dateText: string, actor: OperationalActor, assignedOnly = true) {
    const resource = assetResource(key), date = reportDay(dateText);
    const unit = actor.role === Role.DRIVER ? await tx.driverManagementUnit.findUnique({ where: { id: unitId } }) : await assertManagementUnitAccess(tx, actor, unitId);
    if (!unit || unit.status !== 'ACTIVE') throw new NotFoundException('Không tìm thấy đơn vị hoạt động.');
    if (actor.role === Role.DRIVER) {
      const employee = actor.employeeRecordId ? await tx.employeeRecord.findUnique({ where: { id: actor.employeeRecordId } }) : null;
      const task = employee && await tx.fleetWorkAssignment.findFirst({ where: { managementUnitId: unitId, driverEmployeeId: employee.id, ...(assignedOnly ? resource.where : {}), schedules: { some: { reportable: true, startAt: { lt: new Date(`${dateText}T23:59:59+07:00`) }, endAt: { gt: new Date(`${dateText}T00:00:00+07:00`) } } } } });
      if (!employee || !workDriverMatches(employee, [unit]) || !task) throw new ForbiddenException('Chỉ ghi nhận tình trạng xe được phân công trong xí nghiệp của mình.');
    }
    const asset = resource.kind === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: resource.id } }) : await tx.agriculturalImplement.findUnique({ where: { id: resource.id } });
    if (!asset) throw new NotFoundException('Không tìm thấy xe/MMTB.');
    const start = new Date(`${dateText}T00:00:00+07:00`), end = new Date(start.getTime() + 86400000);
    await assertBorrowingResourceUse(tx, resource.kind, asset, [unitId], start, end, undefined, 'DAILY_REPORT');
    return { ...resource, asset, unit, date };
  }
  async context(query: OperationFilterDto, actor: OperationalActor) {
    const dateText = query.date || new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), date = reportDay(dateText);
    const scope = actor.role === Role.DRIVER ? [] : await scopedManagementUnitIds(this.db, actor);
    let units = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true, code: true, complexCode: true, parentId: true, level: true } });
    let assets: Array<{ assetKey: string; code: string; name: string; managementUnitId: number }> = [];
    if (actor.role === Role.DRIVER) {
      const employee = actor.employeeRecordId ? await this.db.employeeRecord.findUnique({ where: { id: actor.employeeRecordId } }) : null;
      const tasks = employee ? await this.db.fleetWorkAssignment.findMany({ where: { driverEmployeeId: employee.id, schedules: { some: { reportable: true, startAt: { lt: new Date(`${dateText}T23:59:59+07:00`) }, endAt: { gt: new Date(`${dateText}T00:00:00+07:00`) } } } }, include: { managementUnit: true, vehicle: true, implement: true } }) : [];
      const owned = tasks.filter(task => workDriverMatches(employee, [task.managementUnit]));
      units = [...new Map(owned.map(task => [task.managementUnitId, task.managementUnit])).values()];
      const start = new Date(`${dateText}T00:00:00+07:00`), end = new Date(+start + 86400000);
      const resources = new Map(owned.flatMap(task => {
        const asset = task.vehicle || task.implement;
        const kind = task.vehicleId ? 'VEHICLE' : 'IMPLEMENT';
        return asset ? [[`${task.managementUnitId}:${kind}:${asset.id}`, { asset, kind, unitId: task.managementUnitId }] as const] : [];
      }));
      const eligible = await Promise.all([...resources.values()].map(async ({ asset, kind, unitId }) => {
        try {
          await assertBorrowingResourceUse(this.db, kind, asset, [unitId], start, end, undefined, 'DAILY_REPORT');
          return { assetKey: `${kind}:${asset.id}`, code: asset.code, name: asset.name, managementUnitId: unitId };
        } catch (error) {
          if (!(error instanceof ConflictException)) throw error;
          return null;
        }
      }));
      assets = eligible.filter(row => row !== null);
    } else if (query.managementUnitId) {
      const unit = await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
      const start = new Date(`${dateText}T00:00:00+07:00`), end = new Date(start.getTime() + 86400000);
      const [vehicles, equipment] = await Promise.all([this.db.vehicle.findMany({ where: await borrowingResourceScope(this.db, 'VEHICLE', [query.managementUnitId], start, end, 'DAILY_REPORT', unit.complexCode), select: { id: true, code: true, name: true } }), this.db.agriculturalImplement.findMany({ where: await borrowingResourceScope(this.db, 'IMPLEMENT', [query.managementUnitId], start, end, 'DAILY_REPORT', unit.complexCode), select: { id: true, code: true, name: true } })]);
      assets = [...vehicles.map(row => ({ assetKey: `VEHICLE:${row.id}`, code: row.code, name: row.name, managementUnitId: query.managementUnitId })), ...equipment.map(row => ({ assetKey: `IMPLEMENT:${row.id}`, code: row.code, name: row.name, managementUnitId: query.managementUnitId }))];
    }
    const unitIds = units.map(unit => unit.id), keys = assets.map(asset => asset.assetKey);
    const windows = keys.length ? await this.db.fleetReportWindow.findMany({ where: { managementUnitId: { in: unitIds }, assetKey: { in: keys }, reportDate: date, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' } }) : [];
    const reports = await this.db.fleetVehicleDayReport.findMany({ where: { managementUnitId: { in: unitIds }, reportDate: date, ...(actor.role === Role.DRIVER ? { assetKey: { in: keys }, createdById: actor.id } : query.managementUnitId ? { managementUnitId: query.managementUnitId } : {}) }, include: { createdBy: { select: { fullName: true } }, confirmedBy: { select: { fullName: true } } } });
    return { units: mechanicalUnitOptions(units), assets, windows, reports };
  }
  async windows(query: OperationFilterDto, actor: OperationalActor) {
    if (actor.role === Role.DRIVER) return (await this.context(query, actor)).windows;
    const scope = await scopedManagementUnitIds(this.db, actor);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    return this.db.fleetReportWindow.findMany({ where: { managementUnitId: query.managementUnitId || (scope ? { in: scope } : undefined), ...(query.date ? { reportDate: reportDay(query.date) } : {}), ...(query.assetKey ? { assetKey: query.assetKey } : {}) }, include: { createdBy: { select: { fullName: true } }, managementUnit: { select: { name: true } } }, orderBy: { id: 'desc' }, take: 200 });
  }
  async openWindow(dto: ReportWindowDto, actor: OperationalActor) {
    requireOperation(actor, 'reportWindows', 'create');
    if (actor.role !== Role.SUPER_ADMIN && actor.permissionGroup?.code !== 'A03') throw new ForbiddenException('Chỉ Chuyên viên Ban Cơ giới được mở lại nhật ký quá hạn.');
    const expiresAt = new Date(dto.expiresAt), now = new Date();
    if (!dto.reason.trim() || !Number.isFinite(+expiresAt) || expiresAt <= now || reportDay(dto.reportDate) > reportDay(new Date(+now + 7 * 3600000).toISOString().slice(0, 10))) throw new BadRequestException('Nhập lý do, ngày báo cáo không tương lai và hạn xử lý sau hiện tại.');
    return this.db.$transaction(async tx => {
      await this.asset(tx, dto.managementUnitId, dto.assetKey, dto.reportDate, actor);
      const row = await tx.fleetReportWindow.create({ data: { managementUnitId: dto.managementUnitId, assetKey: dto.assetKey, reportDate: reportDay(dto.reportDate), expiresAt, reason: dto.reason.trim(), createdById: actor.id } });
      await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: assetResource(dto.assetKey).id, actorId: actor.id, action: 'FLEET_REPORT_WINDOW_OPEN', newValue: operationJson(row), reason: row.reason } });
      return row;
    });
  }
  async revokeWindow(id: number, reason: string, actor: OperationalActor) {
    requireOperation(actor, 'reportWindows', 'cancel');
    if (!reason?.trim()) throw new BadRequestException('Nhập lý do thu hồi thời hạn.');
    if (actor.role !== Role.SUPER_ADMIN && actor.permissionGroup?.code !== 'A03') throw new ForbiddenException('Chỉ Chuyên viên Ban Cơ giới được thu hồi thời hạn.');
    const old = await this.db.fleetReportWindow.findUnique({ where: { id } });
    if (!old) throw new NotFoundException('Không tìm thấy lần mở lại.');
    await assertManagementUnitAccess(this.db, actor, old.managementUnitId);
    return this.db.$transaction(async tx => {
      const row = await tx.fleetReportWindow.update({ where: { id }, data: { revokedAt: new Date() } });
      await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', actorId: actor.id, action: 'FLEET_REPORT_WINDOW_REVOKE', oldValue: operationJson(old), newValue: operationJson(row), reason: reason.trim() } });
      return row;
    });
  }
  async meters(query: OperationFilterDto, actor: OperationalActor) {
    if (!query.assetKey || !query.managementUnitId) throw new BadRequestException('Chọn đơn vị và xe/MMTB.');
    await this.asset(this.db, query.managementUnitId, query.assetKey, query.date, actor, false);
    const resource = assetResource(query.assetKey);
    const rows = await this.db.fleetMeterChange.findMany({ where: { ...resource.where, ...(query.date ? { effectiveAt: { lt: new Date(`${query.date}T23:59:59+07:00`) } } : {}) }, include: { createdBy: { select: { fullName: true } } }, orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }] });
    const evidence = await this.db.operationalAuditLog.findMany({ where: { entityType: resource.kind === 'VEHICLE' ? 'VEHICLE' : 'IMPLEMENT', entityId: resource.id, action: 'FLEET_METER_CHANGE' }, select: { newValue: true } });
    return rows.map(({ documentPath, ...row }) => { const entry = evidence.map(event => event.newValue as Prisma.JsonObject).find(event => event.id === row.id); const document = entry?.document as Prisma.JsonObject | undefined; return { ...row, documentUrl: typeof document?.url === 'string' ? document.url : undefined }; });
  }
  async changeMeter(dto: MeterChangeDto, actor: OperationalActor, proof?: FuelEvidence) {
    requireOperation(actor, 'meterChanges', 'create');
    assertFuelEvidence(actor, proof, 'đồng hồ');
    if (assetResource(dto.assetKey).kind !== 'IMPLEMENT') throw new BadRequestException('Ghi nhận đồng hồ xe tại hồ sơ xe, kèm nguyên nhân và minh chứng.');
    if (!Number.isFinite(Date.parse(dto.effectiveAt))) throw new BadRequestException('Thời điểm thay đồng hồ không hợp lệ.');
    const dateText = new Date(+new Date(dto.effectiveAt) + 7 * 3600000).toISOString().slice(0, 10);
    let reused = false;
    const result = await this.db.$transaction(async tx => {
      const resource = await this.asset(tx, dto.managementUnitId, dto.assetKey, dateText, actor);
      await lockBorrowingAsset(tx, resource.kind, resource.id);
      const current = await tx.agriculturalImplement.findUniqueOrThrow({ where: { id: resource.id } });
      const prior = await tx.fleetMeterChange.findUnique({ where: { clientRequestId: dto.clientRequestId } });
      if (!prior && +new Date(proof.expectedUpdatedAt) !== +current.updatedAt) throw new ConflictException('Hồ sơ vừa thay đổi, tải lại trước khi cập nhật đồng hồ.');
      const row = await this.recordMeterChange(tx, dto, actor, proof);
      if (prior) { reused = true; return row; }
      await tx.agriculturalImplement.update({ where: { id: resource.id }, data: { updatedAt: new Date() } });
      return row;
    }, { isolationLevel: 'Serializable' });
    if (reused && proof.key) await unlink(privateDocumentPath(proof.key)).catch(() => {});
    const { documentPath, ...row } = result;
    return row;
  }
  async meterDocument(id: number, actor: OperationalActor) {
    requireOperation(actor, 'meterChanges', 'view');
    const row = await this.db.fleetMeterChange.findUnique({ where: { id } });
    if (!row?.documentPath || !row.documentName || !row.managementUnitId) throw new NotFoundException('Không tìm thấy file minh chứng đồng hồ.');
    const dateText = new Date(+row.effectiveAt + 7 * 3600000).toISOString().slice(0, 10);
    await this.asset(this.db, row.managementUnitId, `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, dateText, actor, false);
    return { path: privateDocumentPath(row.documentPath), name: row.documentName };
  }
  async recordMeterChange(tx: Prisma.TransactionClient, dto: Omit<MeterChangeDto, 'managementUnitId'> & { managementUnitId: number | null }, actor: OperationalActor, proof: { key?: string; url?: string; sha256?: string; name: string }) {
    const effectiveAt = new Date(dto.effectiveAt);
    if (!dto.reason.trim() || !Number.isFinite(+effectiveAt) || effectiveAt > new Date()) throw new BadRequestException('Nhập thời điểm thay đồng hồ không tương lai và lý do.');
    const dateText = new Date(+effectiveAt + 7 * 3600000).toISOString().slice(0, 10);
    const resource = { ...assetResource(dto.assetKey), date: reportDay(dateText) };
      await lockBorrowingAsset(tx, resource.kind, resource.id);
      const existing = await tx.fleetMeterChange.findUnique({ where: { clientRequestId: dto.clientRequestId } });
      if (existing) {
        const audit = await tx.operationalAuditLog.findFirst({ where: { entityType: resource.kind === 'VEHICLE' ? 'VEHICLE' : 'IMPLEMENT', entityId: resource.id, action: 'FLEET_METER_CHANGE', newValue: { path: '$.id', equals: existing.id } } });
        const document = (audit?.newValue as Prisma.JsonObject)?.document as Prisma.JsonObject | undefined;
        if (existing.createdById !== actor.id || existing.managementUnitId !== dto.managementUnitId || existing.reason !== dto.reason.trim() || existing.oldReading !== dto.oldReading || existing.newReading !== dto.newReading || +existing.effectiveAt !== +effectiveAt || existing.meterType !== dto.meterType || `${existing.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${existing.vehicleId || existing.implementId}` !== dto.assetKey || document?.name !== proof.name || (document?.url || '') !== (proof.url || '') || (document?.sha256 || '') !== (proof.sha256 || '')) throw new ConflictException('Mã yêu cầu thay đồng hồ đã có nội dung khác.');
        return existing;
      }
      if (await tx.fleetMeterChange.count({ where: { ...resource.where, meterType: dto.meterType, effectiveAt: { gte: effectiveAt } } })) throw new ConflictException('Đã có lần thay đồng hồ từ thời điểm này; không chèn vào giữa lịch sử.');
      if (await tx.fleetDailyReport.count({ where: { ...resource.where, meterType: dto.meterType, reportDate: { gt: resource.date } } })) throw new ConflictException('Đã có nhật ký sau ngày thay đồng hồ. Trả lại và đối chiếu các nhật ký đó trước khi ghi nhận sự kiện.');
      const lastChange = await tx.fleetMeterChange.findFirst({ where: { ...resource.where, meterType: dto.meterType }, orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }] });
      const latest = await tx.fleetDailyReport.findMany({ where: { ...resource.where, meterType: dto.meterType, meterChangeId: lastChange?.id || null, reportDate: { lte: resource.date } }, select: { valuesJson: true } });
      const minimum = Math.max(lastChange?.newReading || 0, ...latest.map(row => Number((row.valuesJson as ReportValues).meterEnd || 0)));
      if (dto.oldReading < minimum) throw new BadRequestException(`Đồng hồ cũ không được nhỏ hơn ${minimum} đã ghi nhận.`);
      const row = await tx.fleetMeterChange.create({ data: { clientRequestId: dto.clientRequestId, managementUnitId: dto.managementUnitId, ...resource.where, meterType: dto.meterType, oldReading: dto.oldReading, newReading: dto.newReading, effectiveAt, reason: dto.reason.trim(), createdById: actor.id, documentPath: proof.key, documentName: proof.name } });
      await tx.operationalAuditLog.create({ data: { entityType: resource.kind === 'VEHICLE' ? 'VEHICLE' : 'IMPLEMENT', entityId: resource.id, actorId: actor.id, action: 'FLEET_METER_CHANGE', newValue: operationJson({ ...row, document: { name: proof.name, ...(proof.url ? { url: proof.url } : {}), ...(proof.sha256 ? { sha256: proof.sha256 } : {}) } }), reason: row.reason } });
      return row;
  }
  async meterEpoch(tx: Db, resource: { vehicleId?: number | null; implementId?: number | null }, meterType: string, date: Date, requestedId: number | null | undefined, priorId?: number | null) {
    const changes = await tx.fleetMeterChange.findMany({ where: { ...resource, meterType, effectiveAt: { lt: new Date(`${date.toISOString().slice(0, 10)}T23:59:59+07:00`) } }, orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }] });
    const id = requestedId === undefined ? priorId === undefined ? changes[0]?.id || null : priorId : requestedId;
    const selected = changes.find(row => row.id === id), latest = changes[0];
    const start = new Date(`${date.toISOString().slice(0, 10)}T00:00:00+07:00`), previous = changes.find(row => row.effectiveAt < start);
    const allowed = new Set<number | null>([previous?.id || null, ...changes.filter(row => row.effectiveAt >= start).map(row => row.id)]);
    if (id && !selected || !allowed.has(id)) throw new BadRequestException('Chọn lần thay đồng hồ có hiệu lực cho ngày báo cáo.');
    const next = changes.filter(row => !selected || row.effectiveAt > selected.effectiveAt).sort((a, b) => +a.effectiveAt - +b.effectiveAt)[0];
    return { id, selected, next };
  }
  async assertWorking(tx: Db, resource: { vehicleId?: number | null; implementId?: number | null }, date: Date) {
    if (await tx.fleetVehicleDayReport.count({ where: { ...resource, reportDate: date, status: 'ACCEPTED' } })) throw new ConflictException('Xe đã được duyệt không hoạt động ngày này. Trả lại dòng tình trạng trước khi duyệt công việc.');
  }
  async saveDay(dto: DayReportDto, actor: OperationalActor, id?: number) {
    return this.db.$transaction(tx => this.saveDayRow(tx, dto, actor, id), { isolationLevel: 'Serializable' });
  }
  async saveDayRow(tx: Prisma.TransactionClient, dto: DayReportDto, actor: OperationalActor, id?: number) {
    const planner = diaryEntryDraftOnly(actor.permissionGroup?.code);
    if (planner) requireOperation(actor, 'vehicleDayReports', id ? 'edit' : 'create');
    if (planner && dto.submit) throw new ForbiddenException('Kế hoạch lưu nháp. Trưởng Cơ giới hoàn thành nhật ký.');
    if (!DAILY_DIARY_WORKFLOW.driverEntry && actor.role === Role.DRIVER) throw new ForbiddenException('Giai đoạn hiện tại nhật ký do đơn vị nhập.');
    const directCompletion = DAILY_DIARY_WORKFLOW.staffDirectCompletion && !!dto.submit;
    if (!dto.reason.trim()) throw new BadRequestException('Nhập lý do xe không hoạt động.');
    if (dto.submit && dto.receivedFuel == null) throw new BadRequestException('Nhập nhiên liệu thực nhận trong ngày, kể cả bằng 0.');
      const resource = await this.asset(tx, dto.managementUnitId, dto.assetKey, dto.reportDate, actor);
      await lockBorrowingAsset(tx, resource.kind, resource.id);
      assertDiaryDate(dto.reportDate);
      const old = await tx.fleetVehicleDayReport.findUnique({ where: id ? { id } : { clientRequestId: dto.clientRequestId } });
      if (id && !old) throw new NotFoundException('Không tìm thấy tình trạng xe-ngày.');
      if (old && (old.createdById !== actor.id && actor.role === Role.DRIVER || old.assetKey !== dto.assetKey || old.managementUnitId !== dto.managementUnitId || +old.reportDate !== +resource.date)) throw new ForbiddenException('Không đổi xe/ngày hoặc ghi thay tình trạng của người khác.');
      if (id && old && planner && !['DRAFT', 'REVISION_REQUESTED'].includes(old.status)) throw new ForbiddenException('Kế hoạch chỉ được sửa nhật ký nháp hoặc bị trả lại.');
      if (id && old && actor.role !== Role.DRIVER && actor.permissionGroup?.code !== 'A04' && !planner && (old.snapshotJson as Prisma.JsonObject).entryMode !== 'ON_BEHALF' && !(old.snapshotJson as Prisma.JsonObject).notes) throw new ForbiddenException('Nhật ký do tài xế lập cần trả lại để tài xế tự sửa.');
      if (!id && old) {
        const saved = old.snapshotJson as Prisma.JsonObject;
        if (old.createdById !== actor.id || old.version !== 1 || old.activity !== dto.activity || old.reason !== dto.reason.trim() || saved.receivedFuel !== (dto.receivedFuel ?? null) || (saved.lateEntryReason || '') !== (dto.lateEntryReason?.trim() || '') || !matchesDiaryRequestStatus(old.status, dto.submit)) throw new ConflictException('Mã yêu cầu đã có nội dung khác.');
        return old;
      }
      if (old && (old.version !== dto.expectedVersion || !(DAILY_DIARY_WORKFLOW.staffDirectCompletion ? ['DRAFT', 'REVISION_REQUESTED', 'SUBMITTED_ON_TIME'] : ['DRAFT', 'REVISION_REQUESTED']).includes(old.status))) throw new ConflictException('Tình trạng đã hoàn thành hoặc vừa thay đổi.');
      const priorSnapshot = old?.snapshotJson as Prisma.JsonObject | undefined;
      const snapshot = { ...(priorSnapshot || {}), receivedFuel: dto.receivedFuel ?? null, lateEntryReason: dto.lateEntryReason?.trim() ?? priorSnapshot?.lateEntryReason ?? '' };
      if (directCompletion) {
        const working = await tx.fleetDailyReport.findMany({ where: { ...resource.where, reportDate: resource.date, status: 'ACCEPTED' }, select: { meterType: true, valuesJson: true } });
        if (working.some(row => hoursOf(row) > 0)) throw new ConflictException('Xe đã có nhật ký làm việc hoàn thành; không ghi đồng thời xe không hoạt động.');
      }
      const data = { snapshotJson: snapshot, activity: dto.activity, reason: dto.reason.trim(), status: savedDiaryStatus(dto.submit), submittedAt: dto.submit ? new Date() : null,
        ...(directCompletion ? { confirmedAt: new Date(), confirmedById: actor.id } : {}) };
      const row = old ? await tx.fleetVehicleDayReport.update({ where: { id: old.id, version: old.version }, data: { ...data, version: { increment: 1 } } }) : await tx.fleetVehicleDayReport.create({ data: { ...data, clientRequestId: dto.clientRequestId, managementUnitId: dto.managementUnitId, assetKey: dto.assetKey, ...resource.where, reportDate: resource.date, createdById: actor.id, snapshotJson: { ...snapshot, equipmentName: resource.asset.name, equipmentCode: resource.asset.code, unitName: resource.unit.name, notes: '', entryMode: actor.role === Role.DRIVER ? 'SELF' : 'ON_BEHALF', proxyEnteredByName: actor.role === Role.DRIVER ? null : actor.fullName, proxyEnteredById: actor.role === Role.DRIVER ? null : actor.id } } });
      await tx.operationalAuditLog.create({ data: { entityType: resource.kind === 'VEHICLE' ? 'VEHICLE' : 'IMPLEMENT', entityId: resource.id, actorId: actor.id, action: 'FLEET_DAY_STATUS_SAVE', oldValue: old ? operationJson(old) : Prisma.DbNull, newValue: operationJson(row), reason: dto.reason.trim() } });
      if (directCompletion) await this.exceptions?.queueDiaryChange(tx, row.managementUnitId, row.reportDate);
      return row;
  }
  async transitionDay(id: number, dto: OperationTransitionDto, actor: OperationalActor) {
    return this.db.$transaction(async tx => {
      const row = await this.transitionDayRow(tx, id, dto, actor);
      if (dto.action !== 'submit') await this.exceptions?.queueDiaryChange(tx, row.managementUnitId, row.reportDate);
      return row;
    }, { isolationLevel: 'Serializable' });
  }
  async dayHistory(id: number, actor: OperationalActor) {
    const row = await this.db.fleetVehicleDayReport.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy tình trạng xe-ngày.');
    if (actor.role === Role.DRIVER) { if (row.createdById !== actor.id) throw new NotFoundException('Không tìm thấy tình trạng xe-ngày.'); }
    else await assertManagementUnitAccess(this.db, actor, row.managementUnitId);
    const events = await this.db.operationalAuditLog.findMany({ where: { entityType: row.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: row.vehicleId || row.implementId, action: { startsWith: 'FLEET_DAY_STATUS_' }, newValue: { path: '$.id', equals: id } }, include: { actor: { select: { fullName: true } } }, orderBy: { id: 'desc' } });
    const entry = (value: Prisma.JsonValue) => { if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined; const data = value as Prisma.JsonObject; return activityEntry({ ...data, reportDate: new Date(String(data.reportDate)), createdAt: new Date(String(data.createdAt)), updatedAt: new Date(String(data.updatedAt)) } as FleetVehicleDayReport); };
    return events.map(event => ({ ...event, oldValue: entry(event.oldValue), newValue: entry(event.newValue) }));
  }
  async transitionDayRow(tx: Prisma.TransactionClient, id: number, dto: OperationTransitionDto, actor: OperationalActor) {
    if (diaryEntryDraftOnly(actor.permissionGroup?.code)) throw new ForbiddenException('Kế hoạch chỉ được nhập và lưu nháp nhật ký.');
    if (!DAILY_DIARY_WORKFLOW.driverEntry && actor.role === Role.DRIVER) throw new ForbiddenException('Giai đoạn hiện tại nhật ký do đơn vị nhập.');
    const completing = DAILY_DIARY_WORKFLOW.staffDirectCompletion && dto.action !== 'reject';
    if (!['submit', 'confirm', 'reject'].includes(dto.action)) throw new BadRequestException('Thao tác không hợp lệ.');
    if (actor.role === Role.DRIVER && dto.action !== 'submit') throw new ForbiddenException('Tài xế không được duyệt.');
    if (dto.action === 'reject' && !dto.reason?.trim()) throw new BadRequestException('Nhập lý do trả lại.');
      const old = await tx.fleetVehicleDayReport.findUnique({ where: { id } });
      if (!old) throw new NotFoundException('Không tìm thấy tình trạng xe-ngày.');
      if (actor.role === Role.DRIVER ? old.createdById !== actor.id : false) throw new ForbiddenException('Chỉ gửi nhật ký của mình.');
      const unit = actor.role === Role.DRIVER ? null : await assertManagementUnitAccess(tx, actor, old.managementUnitId);
      const resource = assetResource(old.assetKey);
      await lockBorrowingAsset(tx, resource.kind, resource.id);
      assertDiaryDate(old.reportDate.toISOString().slice(0, 10));
      const allowed = completing ? ['DRAFT', 'REVISION_REQUESTED', 'SUBMITTED_ON_TIME'] : dto.action === 'submit' ? ['DRAFT', 'REVISION_REQUESTED'] : dto.action === 'confirm' ? ['SUBMITTED_ON_TIME'] : ['SUBMITTED_ON_TIME', 'ACCEPTED'];
      if (old.version !== dto.expectedVersion || !allowed.includes(old.status)) throw new ConflictException('Trạng thái hoặc phiên bản đã thay đổi.');
      if (dto.action === 'submit' || dto.action === 'confirm' && requiresDiaryAllocation(unit?.complexCode || '')) {
        await this.asset(tx, old.managementUnitId, old.assetKey, old.reportDate.toISOString().slice(0, 10), actor);
      }
      if ((dto.action === 'submit' || completing) && (old.snapshotJson as Prisma.JsonObject).receivedFuel == null) throw new BadRequestException('Bổ sung nhiên liệu thực nhận trước khi hoàn thành.');
      if (dto.action === 'confirm' || completing) {
        const working = await tx.fleetDailyReport.findMany({ where: { ...resource.where, reportDate: old.reportDate, status: 'ACCEPTED' }, select: { meterType: true, valuesJson: true } });
        if (working.some(row => hoursOf(row) > 0)) throw new ConflictException('Xe đã có nhật ký làm việc được duyệt; không duyệt xe không hoạt động.');
      }
      const row = await tx.fleetVehicleDayReport.update({ where: { id, version: old.version }, data: { version: { increment: 1 }, status: completing || dto.action === 'confirm' ? 'ACCEPTED' : dto.action === 'submit' ? 'SUBMITTED_ON_TIME' : 'REVISION_REQUESTED', confirmedById: completing || dto.action === 'confirm' ? actor.id : null, confirmedAt: completing || dto.action === 'confirm' ? new Date() : null, ...(dto.action === 'submit' ? { submittedAt: new Date() } : {}), snapshotJson: operationJson({ ...(old.snapshotJson as Prisma.JsonObject), ...(dto.action === 'reject' ? { returnReason: dto.reason } : dto.action === 'submit' && old.status === 'REVISION_REQUESTED' ? { revisionReason: dto.reason || old.reason } : {}) }) } });
      await tx.operationalAuditLog.create({ data: { entityType: resource.kind === 'VEHICLE' ? 'VEHICLE' : 'IMPLEMENT', entityId: resource.id, actorId: actor.id, action: `FLEET_DAY_STATUS_${dto.action.toUpperCase()}`, oldValue: operationJson(old), newValue: operationJson(row), reason: dto.reason } });
      return row;
  }
}
