import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { Prisma, Role, Unit } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { isUnitDispatch } from '../common/utils/application-access';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogsService } from '../catalogs/catalogs.service';
import { ResolveDispatchSuggestionDto } from '../catalogs/dto/dispatch-catalog.dto';
import { DispatchUserDto } from '../users/dto/dispatch-user.dto';
import { WorkOrdersService } from './work-orders.service';
import { DispatchObservationDto } from './dto/dispatch-observation.dto';
import { AvailabilityService } from '../availability/availability.service';
import { assertManagementUnitAccess, resourceManagementUnitIds } from '../common/utils/management-scope';

const userSelect = { id: true, username: true, fullName: true, role: true, application: true, isActive: true, createdAt: true, updatedAt: true, driverManagementScopes: true } satisfies Prisma.UserSelect;

@Controller('unit-dispatch')
export class UnitDispatchController {
  constructor(private readonly prisma: PrismaService, private readonly orders: WorkOrdersService, private readonly catalogs: CatalogsService, private readonly availability: AvailabilityService) {}

  @Post('observations')
  async observe(@Body() dto: DispatchObservationDto, @CurrentUser() actor: OperationalActor) {
    this.app(actor);
    const unit = await assertManagementUnitAccess(this.prisma, actor, dto.managementUnitId);
    const ids = await resourceManagementUnitIds(this.prisma, dto.managementUnitId);
    const job = await this.prisma.catalogItem.findUnique({ where: { id: dto.catalogJobId } });
    const usage = (job?.metadataJson as Prisma.JsonObject)?.usage;
    if (!job || job.type !== 'DISPATCH_JOB_ITEM' || job.status !== 'HOAT_DONG' || !['DOWNTIME', 'REPORT'].includes(String(usage))) throw new BadRequestException('Chọn mã ghi nhận nghỉ hoặc báo cáo hợp lệ.');
    if (dto.endAt <= dto.startAt) throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu.');
    if (dto.driverId && dto.vehicleId) throw new BadRequestException('Mỗi ghi nhận nghỉ chọn một tài xế hoặc một xe.');
    const reason = `${job.code} · ${job.name}${dto.note?.trim() ? ` · ${dto.note.trim()}` : ''}`;
    if (dto.vehicleId) {
      const vehicle = await this.prisma.vehicle.findFirst({ where: { id: dto.vehicleId, managementUnitId: { in: ids } } });
      if (!vehicle) throw new ForbiddenException('Xe ngoài phạm vi đơn vị.');
      if (usage === 'DOWNTIME') return this.availability.createVehicleUnavailability({ vehicleId: vehicle.id, type: 'OTHER', startAt: dto.startAt, endAt: dto.endAt, reason }, actor);
    }
    if (dto.driverId) {
      const now = new Date();
      const driver = await this.prisma.user.findFirst({ where: { id: dto.driverId, role: 'DRIVER', driverProfile: { managementAssignments: { some: { OR: [{ managementUnitId: { in: ids } }, { teamUnitId: { in: ids } }], effectiveFrom: { lte: now }, AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] }] } } } } });
      if (!driver) throw new ForbiddenException('Tài xế ngoài phạm vi đơn vị.');
      if (usage === 'DOWNTIME') return this.availability.createDriverUnavailability({ driverId: driver.id, type: 'OTHER', startAt: dto.startAt, endAt: dto.endAt, reason }, actor);
    }
    if (usage === 'DOWNTIME') throw new BadRequestException('Chọn xe hoặc tài xế cần ghi nhận nghỉ.');
    return this.prisma.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: 'DISPATCH_REPORT_OBSERVATION', reason, newValue: { managementUnitId: unit.id, catalogJobId: job.id, driverId: dto.driverId ?? null, vehicleId: dto.vehicleId ?? null, startAt: dto.startAt.toISOString(), endAt: dto.endAt.toISOString() } } });
  }

  private app(actor: OperationalActor, admin = false) {
    if (!isUnitDispatch(actor) || (admin && actor.role !== Role.SUPER_ADMIN)) throw new ForbiddenException('Không có quyền quản trị Điều phối.');
  }

  @Get('users') @Roles(Role.SUPER_ADMIN)
  users(@CurrentUser() actor: OperationalActor) {
    this.app(actor, true);
    return this.prisma.user.findMany({ where: { application: 'UNIT_DISPATCH' }, select: userSelect, orderBy: { id: 'asc' } });
  }

  @Post('users') @Roles(Role.SUPER_ADMIN)
  createUser(@Body() dto: DispatchUserDto, @CurrentUser() actor: OperationalActor) { return this.saveUser(dto, actor); }

  @Put('users/:id') @Roles(Role.SUPER_ADMIN)
  updateUser(@Param('id', ParseIntPipe) id: number, @Body() dto: DispatchUserDto, @CurrentUser() actor: OperationalActor) { return this.saveUser(dto, actor, id); }

  private async saveUser(dto: DispatchUserDto, actor: OperationalActor, id?: number) {
    this.app(actor, true);
    if (!id && !dto.password) throw new BadRequestException('Nhập mật khẩu khởi tạo tối thiểu 8 ký tự.');
    if (id === actor.id && (!dto.isActive || dto.role !== Role.SUPER_ADMIN)) throw new BadRequestException('Không tự khóa hoặc thu hồi quyền Admin của phiên đang dùng.');
    const passwordHash = dto.password ? await bcrypt.hash(dto.password, 10) : undefined;
    return this.prisma.$transaction(async tx => {
      const current = id ? await tx.user.findUnique({ where: { id } }) : null;
      if (id && (!current || current.application !== 'UNIT_DISPATCH')) throw new NotFoundException('Không tìm thấy tài khoản Điều phối.');
      if (await tx.user.findFirst({ where: { username: dto.username.trim(), ...(id ? { id: { not: id } } : {}) } })) throw new BadRequestException('Tên đăng nhập đã tồn tại.');
      const units = await tx.driverManagementUnit.findMany({ where: { id: { in: dto.managementUnitIds }, status: 'ACTIVE' } });
      if (units.length !== dto.managementUnitIds.length || (dto.role !== Role.SUPER_ADMIN && !units.length)) throw new BadRequestException('Nhân viên phải được giao ít nhất một đơn vị đang hoạt động.');
      const unit = units.length && Object.values(Unit).includes(units[0].complexCode as Unit) ? units[0].complexCode as Unit : Unit.TOAN_KLH;
      const data = { username: dto.username.trim(), fullName: dto.fullName.trim(), role: dto.role, unit, isActive: dto.isActive, ...(passwordHash ? { passwordHash } : {}) };
      const user = id ? await tx.user.update({ where: { id }, data }) : await tx.user.create({ data: { ...data, passwordHash: passwordHash!, code: `DP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, application: 'UNIT_DISPATCH' } });
      if (current && current.username !== user.username) await tx.employeeRecord.updateMany({ where: { username: current.username }, data: { username: user.username } });
      await tx.driverManagementAccessScope.deleteMany({ where: { userId: user.id } });
      if (units.length) await tx.driverManagementAccessScope.createMany({ data: units.map(u => ({ userId: user.id, complexCode: u.complexCode, managementUnitId: u.id, isManagerProjection: false, grantedById: actor.id })) });
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: user.id, actorId: actor.id, action: id ? 'UPDATE_DISPATCH_USER' : 'CREATE_DISPATCH_USER', newValue: { role: dto.role, isActive: dto.isActive, managementUnitIds: dto.managementUnitIds } } });
      return tx.user.findUnique({ where: { id: user.id }, select: userSelect });
    });
  }

  @Post('orders/:id/catalog-suggestion')
  async suggest(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    this.app(actor);
    const order = await this.orders.findOne(id, actor);
    if (order.category !== 'UNIT_DISPATCH' || !order.jobGroupId) throw new BadRequestException('Lệnh chưa có nhóm hạng mục MCV.');
    return this.prisma.dispatchCatalogSuggestion.upsert({
      where: { workOrderId_submittedById: { workOrderId: id, submittedById: actor.id } }, update: {},
      create: { workOrderId: id, submittedById: actor.id, jobGroupId: order.jobGroupId, jobName: order.jobName, targetUnit: order.targetUnit },
    });
  }

  @Get('catalog-suggestions') @Roles(Role.SUPER_ADMIN)
  suggestions(@CurrentUser() actor: OperationalActor) {
    this.app(actor, true);
    return this.prisma.dispatchCatalogSuggestion.findMany({ include: { submittedBy: { select: { fullName: true, username: true } }, workOrder: { select: { managementUnitId: true, enterpriseName: true } }, resolvedCatalogItem: true }, orderBy: { createdAt: 'desc' } });
  }

  @Post('catalog-suggestions/:id/resolve') @Roles(Role.SUPER_ADMIN)
  async resolve(@Param('id', ParseIntPipe) id: number, @Body() dto: ResolveDispatchSuggestionDto, @CurrentUser() actor: OperationalActor) {
    this.app(actor, true);
    if (!!dto.catalogItemId === !!dto.create) throw new BadRequestException('Chọn công việc chuẩn hoặc nhập công việc mới.');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM dispatch_catalog_suggestions WHERE id = ${id} FOR UPDATE`;
      const suggestion = await tx.dispatchCatalogSuggestion.findUnique({ where: { id } });
      if (!suggestion) throw new NotFoundException('Không tìm thấy đề nghị.');
      if (suggestion.resolvedAt) throw new BadRequestException('Đề nghị đã được xử lý.');
      const group = await tx.catalogItem.findUnique({ where: { id: suggestion.jobGroupId } });
      const job = dto.create ? await this.catalogs.saveDispatchCatalog(dto.create, actor, undefined, tx) : await tx.catalogItem.findUnique({ where: { id: dto.catalogItemId } });
      if (!job || job.type !== 'DISPATCH_JOB_ITEM' || job.status !== 'HOAT_DONG' || job.parentCode !== group?.code || (job.metadataJson as Prisma.JsonObject)?.usage !== 'WORK') throw new BadRequestException('Công việc chuẩn phải thuộc cùng nhóm và được dùng để lập lệnh.');
      const result = await tx.dispatchCatalogSuggestion.update({ where: { id }, data: { resolvedAt: new Date(), resolvedById: actor.id, resolvedCatalogItemId: job.id } });
      await tx.operationalAuditLog.create({ data: { entityType: 'WORK_ORDER', entityId: suggestion.workOrderId, actorId: actor.id, action: 'RESOLVE_CATALOG_SUGGESTION', newValue: { suggestionId: id, catalogJobId: job.id } } });
      return result;
    });
  }
}
