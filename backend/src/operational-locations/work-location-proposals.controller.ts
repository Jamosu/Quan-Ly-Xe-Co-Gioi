import { workflowNotices } from '../common/utils/workflow-notices';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess } from '../common/utils/management-scope';
import { headerViewScope } from '../common/utils/header-view-scope';
import { PrismaService } from '../prisma/prisma.service';
import { ProposeWorkLocationDto, ResubmitWorkLocationDto, ReviewWorkLocationDto, WorkLocationQueryDto } from './work-location.dto';
import { assertWorkLocationUnit, hasGlobalWorkLocationScope, locationKey, workLocationConflict, notifyLocationProposal, proposeWorkLocation, unitLocationChoices, requireWorkLocationPermission, workLocationScope } from './work-locations';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const people = { managementUnit: { select: { id: true, name: true, complexCode: true } }, createdBy: { select: { id: true, fullName: true } }, reviewedBy: { select: { fullName: true } } } satisfies Prisma.WorkLocationProposalInclude;
@Controller('work-location-proposals')
export class WorkLocationProposalsController {
  constructor(private readonly db: PrismaService) {}
  @Get('locations')
  async locations(@Query() query: WorkLocationQueryDto, @CurrentUser() actor: OperationalActor) {
    if (!query.managementUnitId) throw new BadRequestException('Chọn đơn vị/xí nghiệp.');
    await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    return unitLocationChoices(this.db, query.managementUnitId);
  }
  @Get('context')
  async context(@CurrentUser() actor: OperationalActor) {
    requireWorkLocationPermission(actor, 'workLocationProposals', 'view');
    const scope = await workLocationScope(this.db, actor);
    const units = await headerViewScope.exit(() => this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true, complexCode: true }, orderBy: [{ complexCode: 'asc' }, { name: 'asc' }] }));
    return { units, canReview: hasGlobalWorkLocationScope(actor) };
  }
  @Get()
  async list(@Query() query: WorkLocationQueryDto, @CurrentUser() actor: OperationalActor) {
    requireWorkLocationPermission(actor, 'workLocationProposals', 'view');
    if (query.managementUnitId) await assertWorkLocationUnit(this.db, actor, query.managementUnitId);
    const scope = await workLocationScope(this.db, actor);
    const where: Prisma.WorkLocationProposalWhereInput = { managementUnitId: query.managementUnitId || (scope ? { in: scope } : undefined), status: query.status,
      ...(query.search?.trim() ? { OR: [{ name: { contains: query.search.trim() } }, { createdBy: { fullName: { contains: query.search.trim() } } }] } : {}) };
    const [items, total] = await Promise.all([this.db.workLocationProposal.findMany({ where, include: people, orderBy: { id: query.sortDirection }, skip: (query.page - 1) * query.limit, take: query.limit }), this.db.workLocationProposal.count({ where })]);
    return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }
  @Get('notifications')
  async notifications(@CurrentUser() actor: OperationalActor) {
    requireWorkLocationPermission(actor, 'workLocationProposals', 'view');
    const scope = await workLocationScope(this.db, actor);
    const items = await workflowNotices(this.db, actor.id, {
      alertType: 'WORK_LOCATION_PROPOSED', metadataJson: { path: '$.recipientId', equals: actor.id },
      status: 'OPEN', ...(scope ? { managementUnitId: { in: scope } } : {}),
    });
    return { items };
  }
  @Put('notifications/:id/read')
  async readNotification(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    requireWorkLocationPermission(actor, 'workLocationProposals', 'view');
    const row = await this.db.alertEvent.findFirst({ where: { id, alertType: 'WORK_LOCATION_PROPOSED', metadataJson: { path: '$.recipientId', equals: actor.id } } });
    if (!row) throw new NotFoundException('Không tìm thấy thông báo vị trí của bạn.');
    await assertWorkLocationUnit(this.db, actor, row.managementUnitId);
    return this.db.alertReadReceipt.upsert({ where: { alertId_userId: { alertId: id, userId: actor.id } }, update: {}, create: { alertId: id, userId: actor.id } });
  }
  @Get(':id')
  async detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    requireWorkLocationPermission(actor, 'workLocationProposals', 'view');
    const row = await this.db.workLocationProposal.findUnique({ where: { id }, include: people });
    if (!row) throw new NotFoundException('Không tìm thấy đề xuất vị trí.');
    await assertWorkLocationUnit(this.db, actor, row.managementUnitId);
    const reference = `PROPOSAL:${id}`;
    const [plans, batches, works, diaries] = await headerViewScope.exit(() => Promise.all([
      this.db.fleetWorkPlan.findMany({ where: { managementUnitId: row.managementUnitId }, select: { id: true, title: true, itemsJson: true } }),
      this.db.fleetWorkBatch.findMany({ where: { managementUnitId: row.managementUnitId, workLocationId: reference }, select: { id: true, title: true, workLocation: true } }),
      this.db.fleetWorkAssignment.findMany({ where: { managementUnitId: row.managementUnitId, workLocationId: reference }, select: { id: true, title: true, workLocation: true } }),
      this.db.fleetDailyReport.findMany({ where: { managementUnitId: row.managementUnitId, valuesJson: { path: '$.workLocationId', equals: reference } },
        select: { id: true, reportDate: true, valuesJson: true } }),
    ]));
    return { ...row, references: [
      ...plans.filter(plan => Array.isArray(plan.itemsJson) && plan.itemsJson.some(item => item && typeof item === 'object' && !Array.isArray(item) && item.workLocationId === reference)).map(plan => ({ kind: 'Kế hoạch', title: plan.title, url: `/ke-hoach-xi-nghiep/${plan.id}` })),
      ...batches.map(batch => ({ kind: 'Đợt công việc', title: batch.title, location: batch.workLocation, url: `/giao-cong-viec/dot-cong-viec?batchId=${batch.id}` })),
      ...works.map(work => ({ kind: 'Công việc', title: work.title, location: work.workLocation, url: `/giao-cong-viec/${work.id}` })),
      ...diaries.map(diary => {
        const values = diary.valuesJson as Prisma.JsonObject;
        return { kind: 'Nhật ký', title: String(values.jobName || 'Nhật ký công việc'), location: String(values.workLocation || row.name),
          url: `/nhap-bao-cao-ngay?${new URLSearchParams({ month: diary.reportDate.toISOString().slice(0, 7), unit: String(row.managementUnitId), reportId: String(diary.id) })}` };
      }),
    ] };
  }
  @Post()
  create(@Body() dto: ProposeWorkLocationDto, @CurrentUser() actor: OperationalActor) {
    requireWorkLocationPermission(actor, 'workLocationProposals', 'create');
    return this.db.$transaction(tx => proposeWorkLocation(tx, dto, actor, 'Vị trí làm việc'), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(workLocationConflict);
  }
  @Put(':id/resubmit')
  async resubmit(@Param('id', ParseIntPipe) id: number, @Body() dto: ResubmitWorkLocationDto, @CurrentUser() actor: OperationalActor) {
    requireWorkLocationPermission(actor, 'workLocationProposals', 'edit');
    return this.db.$transaction(async tx => {
      const old = await tx.workLocationProposal.findUnique({ where: { id } });
      if (!old) throw new NotFoundException('Không tìm thấy đề xuất.');
      await assertWorkLocationUnit(tx, actor, old.managementUnitId);
      if (old.status !== 'REJECTED' || old.version !== dto.expectedVersion) throw new ConflictException('Chỉ sửa và gửi lại đề xuất đã từ chối, đúng phiên bản.');
      if (old.managementUnitId !== dto.managementUnitId) throw new BadRequestException('Giữ nguyên đơn vị của đề xuất.');
      const name = dto.name.normalize('NFC').trim().replace(/\s+/gu, ' ');
      if (!name) throw new BadRequestException('Nhập tên vị trí.');
      const normalizedKey = createHash('sha256').update(`${dto.managementUnitId}:${locationKey(name)}`).digest('hex');
      if (await tx.workLocationProposal.findFirst({ where: { normalizedKey, id: { not: id } } })) throw new ConflictException('Đã có đề xuất cùng tên trong đơn vị.');
      const history = Array.isArray(old.historyJson) ? old.historyJson : [];
      const row = await tx.workLocationProposal.update({ where: { id, version: dto.expectedVersion }, data: { name, normalizedKey, status: 'PENDING', reason: null, reviewedById: null, reviewedAt: null, version: { increment: 1 },
        detailsJson: { ...(old.detailsJson as Prisma.JsonObject), code: dto.code?.trim() || '', regionName: dto.regionName?.trim() || '', address: dto.address?.trim() || '' },
        historyJson: [...history, { action: 'RESUBMIT', actorId: actor.id, at: new Date().toISOString(), name }] } });
      await notifyLocationProposal(tx, id);
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: id, actorId: actor.id, action: 'WORK_LOCATION_RESUBMIT', newValue: { name, version: row.version } } });
      return row;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(workLocationConflict);
  }
  @Put(':id/review')
  async review(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewWorkLocationDto, @CurrentUser() actor: OperationalActor) {
    requireWorkLocationPermission(actor, 'workLocationProposals', 'approve');
    if (!hasGlobalWorkLocationScope(actor)) throw new ForbiddenException('Chỉ Admin, A02 hoặc A03 được duyệt vị trí.');
    if (dto.action === 'reject' && !dto.reason?.trim()) throw new BadRequestException('Nhập lý do từ chối.');
    if (dto.action === 'reject' && dto.edits) throw new BadRequestException('Chỉ lưu điều chỉnh khi duyệt vị trí.');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM work_location_proposals WHERE id = ${id} FOR UPDATE`;
      const old = await tx.workLocationProposal.findUnique({ where: { id } });
      if (!old) throw new NotFoundException('Không tìm thấy đề xuất.');
      const unit = await assertWorkLocationUnit(tx, actor, old.managementUnitId);
      const target = dto.action === 'approve' ? 'APPROVED' : 'REJECTED';
      const { name: editedName, ...edits } = dto.edits || {};
      const name = editedName === undefined ? old.name : editedName?.normalize('NFC').trim().replace(/\s+/gu, ' ');
      if (!name) throw new BadRequestException('Nhập tên vị trí.');
      const details = { ...(old.detailsJson as Prisma.JsonObject) };
      const fields = ['code', 'address', 'lat', 'lng', 'geofenceRadiusM'] as const;
      const changedFields: Array<typeof fields[number]> = [];
      for (const key of fields) {
        const value = edits[key];
        if (value === undefined) continue;
        const next = typeof value === 'string' ? value.trim() : value;
        if (!Object.is(details[key], next)) {
          details[key] = next;
          changedFields.push(key);
        }
      }
      const edited = name !== old.name || changedFields.length > 0;
      if (old.status === target && old.version === dto.expectedVersion + 1 && old.reviewedById === actor.id && !edited) return old;
      if (old.status !== 'PENDING' || old.version !== dto.expectedVersion) throw new ConflictException('Đề xuất đã được xử lý hoặc vừa thay đổi. Tải lại trước khi duyệt.');
      const normalizedKey = name === old.name ? old.normalizedKey : createHash('sha256').update(`${unit.id}:${locationKey(name)}`).digest('hex');
      let approvedLocationId: number | null = null;
      if (target === 'APPROVED') {
        // Lock the owning unit so concurrent approvals cannot insert the same site under two proposals.
        await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${unit.id} FOR UPDATE`;
        if (normalizedKey !== old.normalizedKey && await tx.workLocationProposal.findUnique({ where: { normalizedKey } }))
          throw new ConflictException('Đã có đề xuất cùng tên trong đơn vị.');
        const sites = await tx.operationalLocation.findMany({ where: { type: 'WORKSITE', complexCode: unit.complexCode, enterpriseCode: unit.code } });
        const existing = sites.find(site => locationKey(site.name) === locationKey(name));
        if (existing && !existing.active) throw new ConflictException('Vị trí đã có nhưng đang ngưng hoạt động. Kiểm tra và mở lại danh mục trước.');
        if (existing && edited && (existing.name !== name || changedFields.some(key => !isDeepStrictEqual(existing[key] ?? '', details[key] ?? ''))))
          throw new ConflictException('Đã có khu vực cùng tên với thông tin khác. Kiểm tra lại tên hoặc dữ liệu trước khi duyệt.');
        const code = typeof details.code === 'string' && details.code.trim() ? details.code.trim() : `VT-${old.id}`;
        if (!existing && await tx.operationalLocation.findUnique({ where: { code } })) throw new ConflictException('Mã vị trí đã tồn tại. Chỉnh lại mã trước khi duyệt.');
        const site = existing || await tx.operationalLocation.create({ data: { code, name, type: 'WORKSITE', complexCode: unit.complexCode, unit: unit.complexCode, enterpriseCode: unit.code, regionName: String(details.regionName || '') || null, address: String(details.address || '') || null, ...(typeof details.lat === 'number' ? { lat: details.lat } : {}), ...(typeof details.lng === 'number' ? { lng: details.lng } : {}), ...(typeof details.geofenceRadiusM === 'number' ? { geofenceRadiusM: details.geofenceRadiusM } : {}) } });
        approvedLocationId = site.id;
      }
      const history = Array.isArray(old.historyJson) ? old.historyJson : [];
      await tx.alertEvent.updateMany({ where: { sourceType: 'WORK_LOCATION_PROPOSAL', sourceId: String(id), status: 'OPEN' }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
      const before = { name: old.name, details: old.detailsJson };
      const after = { name, details };
      const row = await tx.workLocationProposal.update({ where: { id, version: dto.expectedVersion }, data: { status: target, approvedLocationId, reviewedById: actor.id, reviewedAt: new Date(), reason: dto.reason?.trim() || null, version: { increment: 1 },
        ...(edited ? { name, normalizedKey, detailsJson: details } : {}),
        historyJson: [...history, { action: target, actorId: actor.id, at: new Date().toISOString(), reason: dto.reason?.trim() || '', approvedLocationId, ...(edited ? { before, after } : {}) }] } });
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: id, actorId: actor.id, action: 'WORK_LOCATION_' + target, reason: dto.reason?.trim(),
        ...(edited ? { oldValue: before } : {}), newValue: { status: target, approvedLocationId, ...(edited ? after : {}) } } });
      return row;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(workLocationConflict);
  }
}
