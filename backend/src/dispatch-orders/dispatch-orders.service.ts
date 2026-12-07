import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { AlertCategory, AlertSeverity, AlertStatus, DispatchSourceType, DispatchStatus, DriverEmploymentStatus, DriverKpiEventType, DriverShiftStatus, EquipmentUsageMode, ImplementRequirement, OperationalEntityType, PlanType, Prisma, Role, TransportStatus, VehicleOperationalDomain, VehicleStatus, WorkAssignmentMode, WorkAssignmentStatus, WorkOrderCategory, WorkOrderStatus, WorkOrderType } from '@prisma/client';
import { assertOperationalAccess, OperationalActor, scopedUnit } from '../common/utils/operational-access';
import { DISPATCH_DELAY_SCAN_INTERVAL_MS, DISPATCH_FIRST_DELAY_MINUTES, DISPATCH_REOPEN_TOTAL_MINUTES } from '../common/constants/dispatch-delay-policy';
import { PrismaService } from '../prisma/prisma.service';
import { backendDispatchScope } from '../common/utils/backend-application';
import { AssignDispatchDto } from './dto/assign-dispatch.dto';
import { AvailableResourcesDto } from './dto/available-resources.dto';
import { CreateDispatchOrderDto } from './dto/create-dispatch-order.dto';
import { DispatchFilterDto } from './dto/dispatch-filter.dto';
import { UpdateDispatchOrderDto } from './dto/update-dispatch-order.dto';
import { BatchRescheduleDispatchDto, RescheduleDispatchDto } from './dto/reschedule-dispatch.dto';
import { RetroactiveCompleteDto } from './dto/retroactive-complete.dto';
import { ProxyDispatchProgressAction, ProxyProgressDto } from './dto/proxy-progress.dto';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { JourneyAction } from '../work-orders/dto/work-order-actions.dto';
import { AlertsService } from '../alerts/alerts.service';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { isLiquidatedAssignedUnit, liquidatedVehicleWhere } from '../common/utils/vehicle-lifecycle';

const dispatchInclude = (now = new Date()) => ({
  requester: { select: { id: true, code: true, fullName: true, role: true } },
  vehicle: {
    include: {
      vehicleType: true,
      homeDepot: true,
      managementUnit: {
        select: {
          id: true, code: true, name: true, complexCode: true,
          managerAssignments: {
            where: { managerType: 'PRIMARY', effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
            orderBy: { effectiveFrom: 'desc' }, take: 1,
            select: { manager: { select: { id: true, code: true, fullName: true, phone: true } } },
          },
        },
      },
    },
  },
  originLocation: true,
  destinationLocation: true,
  driver: {
    select: {
      id: true, code: true, fullName: true, phone: true, licenseClass: true, licenseExpiryDate: true, healthCheckExpiryDate: true,
      driverProfile: {
        select: {
          managementAssignments: {
            where: { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
            orderBy: { effectiveFrom: 'desc' }, take: 1,
            select: {
              managementUnit: {
                select: {
                  id: true, code: true, name: true, complexCode: true,
                  managerAssignments: {
                    where: { managerType: 'PRIMARY', effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
                    orderBy: { effectiveFrom: 'desc' }, take: 1,
                    select: { manager: { select: { id: true, code: true, fullName: true, phone: true } } },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  implement: true,
  productionOrder: {
    include: {
      plan: { select: { id: true, code: true, title: true, planType: true, notes: true, complexCode: true, complexName: true, unit: true } },
      planItem: { select: { id: true, jobCode: true, jobName: true, notes: true, vehicleTypeId: true, implementGroup: true } },
    },
  },
  approvedBy: { select: { id: true, fullName: true } },
  assignedBy: { select: { id: true, fullName: true } },
  acceptedBy: { select: { id: true, fullName: true } },
  confirmations: true,
  operationalWorkOrder: true,
} satisfies Prisma.DispatchOrderInclude);

const ACTIVE_DISPATCH = [DispatchStatus.ASSIGNED, DispatchStatus.DRIVER_ACCEPTED, DispatchStatus.DEPARTED, DispatchStatus.AT_WORKSITE, DispatchStatus.WORKING, DispatchStatus.RETURNING_TO_DEPOT];
const ACTIVE_TRANSPORT = [TransportStatus.ASSIGNED, TransportStatus.DRIVER_ACCEPTED, TransportStatus.AT_PICKUP, TransportStatus.LOADING, TransportStatus.DEPARTED, TransportStatus.IN_TRANSIT, TransportStatus.AT_DELIVERY, TransportStatus.UNLOADING, TransportStatus.RETURNING_TO_DEPOT, TransportStatus.AT_DEPOT];
const DISPATCH_MANAGEMENT_ATTENTION_STATUSES: DispatchStatus[] = [DispatchStatus.DRAFT, DispatchStatus.PENDING_APPROVAL, DispatchStatus.APPROVED];
const DISPATCH_ACCEPTANCE_DELAY_STATUSES: DispatchStatus[] = [DispatchStatus.APPROVED, DispatchStatus.ASSIGNED];
const DISPATCH_AWAITING_APPROVAL_STATUSES: DispatchStatus[] = [DispatchStatus.DRAFT, DispatchStatus.PENDING_APPROVAL];
const DISPATCH_SUMMARY_STATUSES: DispatchStatus[] = Array.from(new Set([
  ...DISPATCH_MANAGEMENT_ATTENTION_STATUSES,
  ...DISPATCH_ACCEPTANCE_DELAY_STATUSES,
]));

@Injectable()
export class DispatchOrdersService implements OnModuleInit, OnModuleDestroy {
  private delayScanTimer?: ReturnType<typeof setInterval>;

  constructor(
    private prisma: PrismaService,
    @Optional() private workOrders?: WorkOrdersService,
    @Optional() private alerts?: AlertsService,
  ) {}

  onModuleInit() {
    void this.runDelayMaintenance().catch((error) => {
      console.error('[DispatchDelayWorker] Không thể quét lệnh trễ khi khởi động:', error);
    });
    this.delayScanTimer = setInterval(() => {
      void this.runDelayMaintenance().catch((error) => {
        console.error('[DispatchDelayWorker] Không thể quét lệnh trễ:', error);
      });
    }, DISPATCH_DELAY_SCAN_INTERVAL_MS);
    this.delayScanTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.delayScanTimer) clearInterval(this.delayScanTimer);
  }

  private async runDelayMaintenance() {
    await this.repairAcceptedDelayState();
    return this.checkDelayedOrders();
  }

  /** Tự sửa dữ liệu cũ do worker từng tiếp tục tính trễ sau khi tài xế đã nhận lệnh. */
  private async repairAcceptedDelayState() {
    const staleOrders = await this.prisma.dispatchOrder.findMany({
      where: { AND: [backendDispatchScope()], driverAcceptedAt: { not: null }, isDelayed: true },
      select: { id: true },
    });
    if (!staleOrders.length) return 0;
    const ids = staleOrders.map((order) => order.id);
    const sourceIds = ids.map(String);
    return this.prisma.$transaction(async (tx) => {
      const repaired = await tx.dispatchOrder.updateMany({
        where: { id: { in: ids }, driverAcceptedAt: { not: null }, isDelayed: true },
        data: { isDelayed: false },
      });
      await tx.alertEvent.updateMany({
        where: {
          sourceType: 'DispatchOrder',
          sourceId: { in: sourceIds },
          category: AlertCategory.DISPATCH,
          alertType: { in: ['DELAYED_DEPARTURE', 'DELAYED_ACCEPTANCE'] },
          status: { in: [AlertStatus.OPEN, AlertStatus.IN_PROGRESS] },
        },
        data: { status: AlertStatus.RESOLVED, resolvedAt: new Date(), dedupeKey: null },
      });
      return repaired.count;
    });
  }

  private presentOrder(order: any) {
    const vehicleUnit = order.vehicle?.managementUnit;
    const driverUnit = order.driver?.driverProfile?.managementAssignments?.[0]?.managementUnit;
    return {
      ...order,
      isDelayed: order.driverAcceptedAt ? false : order.isDelayed,
      cancellationReason: order.rejectionReason || order.operationalWorkOrder?.cancellationReason || undefined,
      createdBy: order.requester,
      vehicle: order.vehicle && {
        ...order.vehicle,
        manager: vehicleUnit?.managerAssignments?.[0]?.manager ?? null,
        managementUnit: vehicleUnit ? { id: vehicleUnit.id, code: vehicleUnit.code, name: vehicleUnit.name, complexCode: vehicleUnit.complexCode } : null,
      },
      driver: order.driver && {
        ...order.driver,
        manager: driverUnit?.managerAssignments?.[0]?.manager ?? null,
        managementUnit: driverUnit ? { id: driverUnit.id, code: driverUnit.code, name: driverUnit.name, complexCode: driverUnit.complexCode } : null,
      },
    };
  }

  async create(dto: CreateDispatchOrderDto, actor: OperationalActor) {
    if (!actor?.id) throw new BadRequestException('Tạo lệnh điều xe yêu cầu người dùng đã đăng nhập.');
    const managementUnit = await assertManagementUnitAccess(this.prisma, actor, dto.managementUnitId);
    if (!dto.departureTime || !dto.plannedEndTime || dto.plannedEndTime <= dto.departureTime) {
      throw new BadRequestException('Lệnh điều xe phải có thời gian bắt đầu và kết thúc hợp lệ.');
    }
    const sourceType = dto.sourceType ?? DispatchSourceType.MANUAL_EXCEPTION;
    if (sourceType !== DispatchSourceType.MANUAL_EXCEPTION || !dto.exceptionReason?.trim()) {
      throw new BadRequestException('Lệnh tạo ngoài kế hoạch phải có nguồn MANUAL_EXCEPTION và lý do phát sinh.');
    }
    if (dto.operationDomain !== VehicleOperationalDomain.AGRICULTURE && dto.operationDomain !== VehicleOperationalDomain.CONSTRUCTION) {
      throw new BadRequestException('Lệnh điều xe thủ công phải chọn miền Nông nghiệp hoặc Công trình.');
    }
    const existing = await this.prisma.dispatchOrder.findUnique({
      where: { code: dto.code },
      include: dispatchInclude(),
    });
    const unit = scopedUnit(actor, dto.unit) ?? dto.unit;
    const { planNotes, taskNotes, exceptionReason, managementUnitId, ...restDto } = dto;
    let finalNotes = restDto.notes;
    if (planNotes || taskNotes) {
      const parts: string[] = [];
      if (planNotes) parts.push(`[Ghi chú kế hoạch]: ${planNotes}`);
      if (taskNotes) parts.push(`[Ghi chú công việc]: ${taskNotes}`);
      if (restDto.notes && !parts.some((p) => restDto.notes?.includes(p))) {
        parts.push(restDto.notes);
      }
      finalNotes = parts.join('\n');
    }

    if (existing) {
      throw new ConflictException(`Lệnh điều xe mã ${dto.code} đã tồn tại.`);
    }

    return this.prisma.$transaction(async (tx) => {
      const matchedOrigin = restDto.originLocationId ? null : await tx.operationalLocation.findFirst({ where: { name: restDto.origin, active: true } });
      const matchedDestination = restDto.destinationLocationId ? null : await tx.operationalLocation.findFirst({ where: { name: restDto.destination, active: true } });
      const order = await tx.dispatchOrder.create({
        data: { ...restDto, originLocationId: restDto.originLocationId ?? matchedOrigin?.id, destinationLocationId: restDto.destinationLocationId ?? matchedDestination?.id, sourceType, notes: finalNotes, unit, requesterId: actor.id, status: DispatchStatus.DRAFT },
        include: dispatchInclude(),
      });
      const workOrder = await tx.operationalWorkOrder.create({ data: { type: WorkOrderType.DISPATCH, unit, managementUnitId, complexCode: managementUnit.complexCode, enterpriseCode: managementUnit.code, enterpriseName: managementUnit.name, category: restDto.operationDomain === VehicleOperationalDomain.CONSTRUCTION ? WorkOrderCategory.CONSTRUCTION : WorkOrderCategory.AGRICULTURE, sourceType, jobName: order.purpose, workLocationText: order.destination, assignmentMode: WorkAssignmentMode.FIXED_ASSIGNMENT, status: WorkOrderStatus.DRAFT, plannedStartAt: order.departureTime!, plannedEndAt: order.plannedEndTime!, dispatchOrderId: order.id, createdById: actor.id } });
      await tx.dispatchOrder.update({ where: { id: order.id }, data: { workOrderId: workOrder.id, scheduledStartAt: order.departureTime, scheduledEndAt: order.plannedEndTime, reportOpenAt: new Date(order.plannedEndTime!.getTime() - 60 * 60_000), reportDeadlineAt: new Date(order.plannedEndTime!.getTime() + 15 * 60_000) } });
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.DISPATCH_ORDER, entityId: order.id, actorId: actor.id, action: 'CREATE_MANUAL_EXCEPTION', newValue: { status: order.status, sourceType }, reason: exceptionReason } });
      return this.presentOrder(order);
    });
  }

  async findAll(filter: DispatchFilterDto, actor: OperationalActor) {
    const { page = 1, limit = 20, search, unit, status, isDelayed, planId, planType, year, weekNumber, includeCancelled } = filter;
    const where: Prisma.DispatchOrderWhereInput = {};
    const allowedManagementUnitIds = await scopedManagementUnitIds(this.prisma, actor);
    if (allowedManagementUnitIds) where.operationalWorkOrder = { managementUnitId: { in: allowedManagementUnitIds } };
    if (actor?.role === Role.DRIVER) where.driverId = actor.id;
    else { const effectiveUnit = scopedUnit(actor, unit); if (effectiveUnit) where.unit = effectiveUnit; }
    if (status) where.status = status;
    else if (!includeCancelled) where.status = { not: DispatchStatus.CANCELLED };
    if (isDelayed !== undefined) where.isDelayed = isDelayed;
    if (planId || planType || year || weekNumber) {
      const plan: Prisma.ProductionPlanWhereInput = {};
      if (planId) plan.id = planId;
      if (planType) plan.planType = planType;
      if (weekNumber) plan.weekNumber = weekNumber;
      if (year) plan.startDate = { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) };
      where.productionOrder = { is: { plan: { is: plan } } };
    }
    if (search) where.OR = [{ code: { contains: search } }, { purpose: { contains: search } }, { origin: { contains: search } }, { destination: { contains: search } }];
    const now = new Date();
    const departureDelayThreshold = new Date(now.getTime() - DISPATCH_FIRST_DELAY_MINUTES * 60 * 1000);
    const [total, items] = await Promise.all([
      this.prisma.dispatchOrder.count({ where }),
      this.prisma.dispatchOrder.findMany({ where, skip: (page - 1) * limit, take: limit, include: dispatchInclude(), orderBy: [{ departureTime: 'desc' }, { createdAt: 'desc' }] }),
    ]);
    // Bổ sung flag isOverdue tính thực tế để frontend biết lệnh đã qua thời điểm xuất phát
    const enriched = items.map((o) => ({
      ...this.presentOrder(o),
      needsAttention: !!o.departureTime && o.departureTime < now && !o.actualDepartureTime && DISPATCH_MANAGEMENT_ATTENTION_STATUSES.includes(o.status),
      isOverdue: !o.driverAcceptedAt && (o.isDelayed || (!!o.departureTime && o.departureTime <= departureDelayThreshold && DISPATCH_ACCEPTANCE_DELAY_STATUSES.includes(o.status))),
    }));
    return { items: enriched, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async findOne(id: number, actor: OperationalActor) {
    const order = await this.prisma.dispatchOrder.findUnique({ where: { id }, include: dispatchInclude() });
    if (!order) throw new NotFoundException(`Không tìm thấy lệnh điều xe #${id}`);
    if (!order.operationalWorkOrder?.managementUnitId) throw new BadRequestException('Lệnh chưa được đối soát khu vực quản lý.');
    await assertManagementUnitAccess(this.prisma, actor, order.operationalWorkOrder.managementUnitId);
    assertOperationalAccess(actor, order.unit, order.driverId);
    return this.presentOrder(order);
  }

  async update(id: number, dto: UpdateDispatchOrderDto, actor: OperationalActor) {
    const order = await this.findOne(id, actor);
    if (!([DispatchStatus.DRAFT, DispatchStatus.REJECTED] as DispatchStatus[]).includes(order.status)) throw new BadRequestException('Chỉ sửa trực tiếp lệnh nháp hoặc bị từ chối.');
    if (dto.unit) scopedUnit(actor, dto.unit);
    const { planNotes, taskNotes, exceptionReason: _exceptionReason, managementUnitId, ...restDto } = dto;
    if (managementUnitId !== undefined) {
      await assertManagementUnitAccess(this.prisma, actor, managementUnitId);
      await this.prisma.operationalWorkOrder.update({ where: { id: order.operationalWorkOrder!.id }, data: { managementUnitId } });
    }
    let finalNotes = restDto.notes;
    if (planNotes !== undefined || taskNotes !== undefined) {
      const parts: string[] = [];
      if (planNotes) parts.push(`[Ghi chú kế hoạch]: ${planNotes}`);
      if (taskNotes) parts.push(`[Ghi chú công việc]: ${taskNotes}`);
      if (restDto.notes && !parts.some((p) => restDto.notes?.includes(p))) {
        parts.push(restDto.notes);
      }
      finalNotes = parts.join('\n');
    }
    return this.prisma.dispatchOrder.update({
      where: { id },
      data: { ...restDto, ...(finalNotes !== undefined ? { notes: finalNotes } : {}) },
      include: dispatchInclude(),
    }).then((order) => this.presentOrder(order));
  }

  private conflict(reasons: Array<Record<string, unknown>>): never {
    const businessCodes = new Set([
      'VEHICLE_DOMAIN_MISMATCH',
      'VEHICLE_TYPE_UNCONFIGURED',
      'IMPLEMENT_REQUIRED',
      'IMPLEMENT_NOT_ALLOWED',
      'IMPLEMENT_INCOMPATIBLE',
    ]);
    const primaryCode = reasons
      .map((reason) => String(reason.rule || ''))
      .find((rule) => businessCodes.has(rule));
    throw new ConflictException({ code: primaryCode || 'RESOURCE_CONFLICT', reasons });
  }

  private async resourceContext(dispatchOrderId?: number, transportOrderId?: number) {
    if (transportOrderId) {
      const order = await this.prisma.transportOrder.findUnique({ where: { id: transportOrderId }, select: { id: true, unit: true } });
      return order ? { domain: VehicleOperationalDomain.TRANSPORT, vehicleTypeId: undefined, unit: order.unit } : null;
    }
    if (!dispatchOrderId) return null;
    const order = await this.prisma.dispatchOrder.findUnique({
      where: { id: dispatchOrderId },
      select: {
        operationDomain: true,
        unit: true,
        operationalWorkOrder: { select: { managementUnitId: true } },
        productionOrder: { select: { plan: { select: { planType: true } }, planItem: { select: { vehicleTypeId: true } } } },
      },
    });
    if (!order) return null;
    const planType = order.productionOrder?.plan.planType;
    const domain = order.operationDomain
      ?? (planType === PlanType.CONSTRUCTION ? VehicleOperationalDomain.CONSTRUCTION
        : planType === PlanType.INTERNAL_TRANSPORT ? VehicleOperationalDomain.TRANSPORT
          : planType === PlanType.AGRICULTURE ? VehicleOperationalDomain.AGRICULTURE : undefined);
    return { domain, vehicleTypeId: order.productionOrder?.planItem?.vehicleTypeId ?? undefined, unit: order.unit, managementUnitId: order.operationalWorkOrder?.managementUnitId ?? undefined };
  }

  async validateResources(input: AssignDispatchDto, excludeDispatchId?: number, excludeTransportId?: number) {
    if (input.plannedEndTime <= input.departureTime) return [{ resourceType: 'SCHEDULE', rule: 'INVALID_WINDOW', message: 'Thời gian kết thúc phải sau thời gian bắt đầu.' }];
    const context = await this.resourceContext(excludeDispatchId, excludeTransportId);
    const [vehicle, driver, dispatchVehicle, dispatchDriver, transportVehicle, transportDriver, implement, dispatchImplement, transportImplement, workOrdersWithImplements] = await Promise.all([
      this.prisma.vehicle.findUnique({ where: { id: input.vehicleId }, include: { vehicleType: true } }),
      this.prisma.user.findUnique({ where: { id: input.driverId }, include: { driverProfile: { include: { managementAssignments: { where: { effectiveTo: null }, take: 1 } } } } }),
      this.prisma.dispatchOrder.findFirst({ where: { id: { not: excludeDispatchId }, vehicleId: input.vehicleId, status: { in: ACTIVE_DISPATCH }, departureTime: { lt: input.plannedEndTime }, plannedEndTime: { gt: input.departureTime } } }),
      this.prisma.dispatchOrder.findFirst({ where: { id: { not: excludeDispatchId }, driverId: input.driverId, status: { in: ACTIVE_DISPATCH }, departureTime: { lt: input.plannedEndTime }, plannedEndTime: { gt: input.departureTime } } }),
      this.prisma.transportOrder.findFirst({ where: { id: { not: excludeTransportId }, vehicleId: input.vehicleId, status: { in: ACTIVE_TRANSPORT }, departureTime: { lt: input.plannedEndTime }, plannedEndTime: { gt: input.departureTime } } }),
      this.prisma.transportOrder.findFirst({ where: { id: { not: excludeTransportId }, driverId: input.driverId, status: { in: ACTIVE_TRANSPORT }, departureTime: { lt: input.plannedEndTime }, plannedEndTime: { gt: input.departureTime } } }),
      input.implementId ? this.prisma.agriculturalImplement.findUnique({ where: { id: input.implementId }, include: { compatibleVehicleTypes: true } }) : null,
      input.implementId ? this.prisma.dispatchOrder.findFirst({ where: { id: { not: excludeDispatchId }, implementId: input.implementId, status: { in: ACTIVE_DISPATCH }, departureTime: { lt: input.plannedEndTime }, plannedEndTime: { gt: input.departureTime } } }) : null,
      input.implementId ? this.prisma.transportOrder.findFirst({ where: { id: { not: excludeTransportId }, trailerId: input.implementId, status: { in: ACTIVE_TRANSPORT }, departureTime: { lt: input.plannedEndTime }, plannedEndTime: { gt: input.departureTime } } }) : null,
      input.implementId ? this.prisma.operationalWorkOrder.findMany({
        where: {
          ...(excludeDispatchId ? { dispatchOrderId: { not: excludeDispatchId } } : {}),
          status: { in: [WorkOrderStatus.ASSIGNED, WorkOrderStatus.DRIVER_ACCEPTED, WorkOrderStatus.IN_PROGRESS, WorkOrderStatus.SUBMITTED_FOR_ACCEPTANCE, WorkOrderStatus.REWORK_REQUIRED] },
          plannedStartAt: { lt: input.plannedEndTime },
          plannedEndAt: { gt: input.departureTime },
          categoryDetails: { not: Prisma.DbNull },
        },
        select: { categoryDetails: true },
      }) : [],
    ]);
    const reasons: Array<Record<string, unknown>> = [];
    if (!vehicle) reasons.push({ resourceType: 'VEHICLE', resourceId: input.vehicleId, rule: 'NOT_FOUND', message: 'Không tìm thấy xe.' });
    else {
      const duplicateImplement = await this.prisma.agriculturalImplement.findUnique({
        where: { code: vehicle.code },
        select: { id: true },
      });
      if (duplicateImplement) reasons.push({ resourceType: 'VEHICLE', resourceId: vehicle.id, rule: 'VEHICLE_CLASSIFICATION_CONFLICT', message: 'Mã này thuộc danh mục thiết bị, không được phân công như xe.' });
      if (context?.managementUnitId && vehicle.managementUnitId !== context.managementUnitId) reasons.push({ resourceType: 'VEHICLE', resourceId: vehicle.id, rule: 'MANAGEMENT_UNIT_MISMATCH', message: 'Xe không thuộc khu vực quản lý của lệnh.' });
      const validStatuses = new Set<VehicleStatus>([VehicleStatus.CHO_PHAN_CONG, VehicleStatus.HOAT_DONG]);
      if (!validStatuses.has(vehicle.status)) reasons.push({ resourceType: 'VEHICLE', resourceId: vehicle.id, rule: 'STATUS', message: `Xe đang ở trạng thái ${vehicle.status}.` });
      if (isLiquidatedAssignedUnit(vehicle.assignedUnitCode)) reasons.push({ resourceType: 'VEHICLE', resourceId: vehicle.id, rule: 'LIQUIDATED', message: 'Xe đã loại biên/thanh lý.' });
      if (!vehicle.vehicleType || !vehicle.vehicleType.isAssignable || !vehicle.vehicleType.operationalDomain) {
        reasons.push({ resourceType: 'VEHICLE', resourceId: vehicle.id, rule: 'VEHICLE_TYPE_UNCONFIGURED', message: 'Xe chưa có chủng loại vận hành hợp lệ.' });
      } else {
        if (context?.domain && vehicle.vehicleType.operationalDomain !== context.domain) {
          reasons.push({ resourceType: 'VEHICLE', resourceId: vehicle.id, rule: 'VEHICLE_DOMAIN_MISMATCH', message: `Xe thuộc miền ${vehicle.vehicleType.operationalDomain}, không phù hợp lệnh ${context.domain}.` });
        }
        if (context?.vehicleTypeId && vehicle.vehicleTypeId !== context.vehicleTypeId) {
          reasons.push({ resourceType: 'VEHICLE', resourceId: vehicle.id, rule: 'VEHICLE_TYPE_MISMATCH', message: 'Xe không đúng chủng loại được chỉ định trong kế hoạch.' });
        }
        if (vehicle.vehicleType.implementRequirement === ImplementRequirement.REQUIRED && !input.implementId) {
          reasons.push({ resourceType: 'IMPLEMENT', rule: 'IMPLEMENT_REQUIRED', message: `${vehicle.vehicleType.name} bắt buộc có thiết bị gắn kèm.` });
        }
        if (vehicle.vehicleType.implementRequirement === ImplementRequirement.NONE && input.implementId) {
          reasons.push({ resourceType: 'IMPLEMENT', resourceId: input.implementId, rule: 'IMPLEMENT_NOT_ALLOWED', message: `${vehicle.vehicleType.name} không dùng thiết bị rời.` });
        }
      }
      const reqLic = vehicle.vehicleType?.requiredLicenseClass;
      const driverLic = (driver?.driverProfile?.licenseClass || driver?.licenseClass || '').toUpperCase();
      if (reqLic) {
        if (reqLic === 'HANG_B2' || vehicle.vehicleType?.operationalDomain === VehicleOperationalDomain.AGRICULTURE) {
          const notesLower = String(driver?.notes || '').toLowerCase();
          const hasB = driverLic.includes('B2') || driverLic.includes('B1') || driverLic === 'HANG_B' || driverLic.includes('HẠNG B') || driverLic.includes('A4') || driverLic.includes('NONG_NGHIEP');
          const hasAddB = notesLower.includes('b2') || notesLower.includes('b1') || notesLower.includes('hạng b') || notesLower.includes('máy cày') || notesLower.includes('máy kéo');
          if (!hasB && !hasAddB) {
            reasons.push({ resourceType: 'DRIVER', resourceId: input.driverId, rule: 'LICENSE_CLASS', message: `GPLX ${driverLic || 'chưa có'} không phù hợp yêu cầu lái máy nông nghiệp.` });
          }
        } else if (reqLic !== driverLic) {
          reasons.push({ resourceType: 'DRIVER', resourceId: input.driverId, rule: 'LICENSE_CLASS', message: `GPLX ${driverLic || 'chưa có'} không phù hợp yêu cầu ${reqLic}.` });
        }
      }
    }
    if (!driver) reasons.push({ resourceType: 'DRIVER', resourceId: input.driverId, rule: 'NOT_FOUND', message: 'Không tìm thấy tài xế.' });
    else {
      if (context?.managementUnitId && !driver.driverProfile?.managementAssignments.some((assignment) => assignment.teamUnitId === context.managementUnitId)) reasons.push({ resourceType: 'DRIVER', resourceId: driver.id, rule: 'MANAGEMENT_UNIT_MISMATCH', message: 'Tài xế không thuộc khu vực quản lý của lệnh.' });
      const shiftStatus = driver.driverProfile?.currentShiftStatus ?? driver.currentShiftStatus;
      if (driver.role !== Role.DRIVER || driver.employmentStatus !== DriverEmploymentStatus.DANG_LAM_VIEC || (shiftStatus && shiftStatus !== DriverShiftStatus.SAN_SANG)) {
        reasons.push({ resourceType: 'DRIVER', resourceId: driver.id, rule: 'STATUS', message: 'Tài xế không ở trạng thái sẵn sàng làm việc.' });
      }
      const licExp = driver.driverProfile?.licenseExpiryDate || driver.licenseExpiryDate;
      const healthExp = driver.driverProfile?.healthCheckExpiryDate || driver.healthCheckExpiryDate;
      if (!licExp || licExp < input.departureTime) reasons.push({ resourceType: 'DRIVER', resourceId: driver.id, rule: 'LICENSE_EXPIRED', message: 'GPLX thiếu thông tin hoặc hết hạn tại thời điểm thực hiện.' });
      if (!healthExp || healthExp < input.departureTime) reasons.push({ resourceType: 'DRIVER', resourceId: driver.id, rule: 'HEALTH_EXPIRED', message: 'Giấy khám sức khỏe thiếu thông tin hoặc hết hạn.' });
    }
    if (dispatchVehicle || transportVehicle) reasons.push({ resourceType: 'VEHICLE', resourceId: input.vehicleId, rule: 'SCHEDULE_OVERLAP', message: 'Xe bị trùng lịch điều xe hoặc vận chuyển.' });
    if (dispatchDriver || transportDriver) reasons.push({ resourceType: 'DRIVER', resourceId: input.driverId, rule: 'SCHEDULE_OVERLAP', message: 'Tài xế bị trùng lịch.' });
    if (input.implementId) {
      if (!implement) reasons.push({ resourceType: 'IMPLEMENT', resourceId: input.implementId, rule: 'NOT_FOUND', message: 'Không tìm thấy nông cụ hoặc thiết bị phụ trợ.' });
      else if (context?.managementUnitId && implement.managementUnitId !== context.managementUnitId) {
        reasons.push({ resourceType: 'IMPLEMENT', resourceId: implement.id, rule: 'MANAGEMENT_UNIT_MISMATCH', message: 'Thiết bị không thuộc khu vực quản lý của lệnh.' });
      } else if (implement.status !== VehicleStatus.CHO_PHAN_CONG && implement.status !== VehicleStatus.HOAT_DONG) {
        reasons.push({ resourceType: 'IMPLEMENT', resourceId: implement.id, rule: 'STATUS', message: 'Nông cụ đang bảo trì, hư hỏng hoặc không đủ điều kiện vận hành.' });
      } else if (implement.usageMode !== EquipmentUsageMode.ATTACHABLE) {
        reasons.push({ resourceType: 'IMPLEMENT', resourceId: implement.id, rule: 'IMPLEMENT_NOT_ATTACHABLE', message: 'Thiết bị không phải loại gắn kèm hoặc chưa được phân loại.' });
      } else if (vehicle?.vehicleTypeId && !implement.compatibleVehicleTypes.some((item) => item.vehicleTypeId === vehicle.vehicleTypeId)) {
        reasons.push({ resourceType: 'IMPLEMENT', resourceId: implement.id, rule: 'IMPLEMENT_INCOMPATIBLE', message: `Thiết bị không tương thích với chủng loại xe ${vehicle.vehicleType?.name ?? vehicle.code}.` });
      }
      const extraImplementConflict = workOrdersWithImplements.some((workOrder) => {
        const details = workOrder.categoryDetails;
        if (!details || typeof details !== 'object' || Array.isArray(details)) return false;
        const ids = (details as Prisma.JsonObject).implementIds;
        return Array.isArray(ids) && ids.some((id) => Number(id) === input.implementId);
      });
      if (dispatchImplement || transportImplement || extraImplementConflict) reasons.push({ resourceType: 'IMPLEMENT', resourceId: input.implementId, rule: 'SCHEDULE_OVERLAP', message: 'Nông cụ đã được phân công cho công việc khác trong cùng khung giờ.' });
    }
    return reasons;
  }

  async availableResources(query: AvailableResourcesDto, actor: OperationalActor) {
    await assertManagementUnitAccess(this.prisma, actor, query.managementUnitId);
    const context = await this.resourceContext(query.dispatchOrderId ?? query.excludeDispatchId, query.transportOrderId ?? query.excludeTransportId);
    const requiredVehicleTypeId = query.vehicleTypeId ?? context?.vehicleTypeId;
    const [vehicles, drivers] = await Promise.all([
      this.prisma.vehicle.findMany({ where: {
        managementUnitId: query.managementUnitId,
        ...(requiredVehicleTypeId ? { vehicleTypeId: requiredVehicleTypeId } : {}),
        vehicleType: { isAssignable: true, ...(context?.domain ? { operationalDomain: context.domain } : {}) },
        status: { in: [VehicleStatus.CHO_PHAN_CONG, VehicleStatus.HOAT_DONG] },
        NOT: liquidatedVehicleWhere,
      }, include: { vehicleType: true } }),
      this.prisma.user.findMany({ where: { role: Role.DRIVER, isActive: true, employmentStatus: DriverEmploymentStatus.DANG_LAM_VIEC, currentShiftStatus: DriverShiftStatus.SAN_SANG, driverProfile: { managementAssignments: { some: { teamUnitId: query.managementUnitId, effectiveTo: null } } } }, select: { id: true, fullName: true, unit: true, licenseClass: true, licenseExpiryDate: true, healthCheckExpiryDate: true } }),
    ]);
    const duplicateVehicleCodes = new Set((await this.prisma.agriculturalImplement.findMany({
      where: { code: { in: vehicles.map((vehicle) => vehicle.code) } },
      select: { code: true },
    })).map((item) => item.code));
    const availableVehicles = [];
    for (const vehicle of vehicles) {
      if (duplicateVehicleCodes.has(vehicle.code)) continue;
      const busy = await this.prisma.dispatchOrder.findFirst({ where: { id: { not: query.excludeDispatchId }, vehicleId: vehicle.id, status: { in: ACTIVE_DISPATCH }, departureTime: { lt: query.end }, plannedEndTime: { gt: query.start } } }) || await this.prisma.transportOrder.findFirst({ where: { id: { not: query.excludeTransportId }, vehicleId: vehicle.id, status: { in: ACTIVE_TRANSPORT }, departureTime: { lt: query.end }, plannedEndTime: { gt: query.start } } });
      if (!busy) availableVehicles.push(vehicle);
    }
    const availableDrivers = [];
    for (const driver of drivers) {
      const validDates = !!driver.licenseExpiryDate && driver.licenseExpiryDate >= query.start && !!driver.healthCheckExpiryDate && driver.healthCheckExpiryDate >= query.start;
      const busy = await this.prisma.dispatchOrder.findFirst({ where: { id: { not: query.excludeDispatchId }, driverId: driver.id, status: { in: ACTIVE_DISPATCH }, departureTime: { lt: query.end }, plannedEndTime: { gt: query.start } } }) || await this.prisma.transportOrder.findFirst({ where: { id: { not: query.excludeTransportId }, driverId: driver.id, status: { in: ACTIVE_TRANSPORT }, departureTime: { lt: query.end }, plannedEndTime: { gt: query.start } } });
      if (validDates && !busy) availableDrivers.push(driver);
    }
    const vehicleTypeIds = [...new Set(availableVehicles.map((vehicle) => vehicle.vehicleTypeId).filter((id): id is number => !!id))];
    const implementsList = vehicleTypeIds.length
      ? await this.prisma.agriculturalImplement.findMany({
          where: {
            managementUnitId: query.managementUnitId,
            usageMode: EquipmentUsageMode.ATTACHABLE,
            status: VehicleStatus.CHO_PHAN_CONG,
            currentVehicleId: null,
            compatibleVehicleTypes: { some: { vehicleTypeId: { in: vehicleTypeIds } } },
          },
          include: { compatibleVehicleTypes: true },
          orderBy: { code: 'asc' },
        })
      : [];
    return { vehicles: availableVehicles, drivers: availableDrivers, implements: implementsList, context };
  }

  async assign(id: number, dto: AssignDispatchDto, actor: OperationalActor) {
    const order = await this.findOne(id, actor);
    const assignableStatuses: DispatchStatus[] = [DispatchStatus.DRAFT, DispatchStatus.REJECTED, DispatchStatus.PENDING_APPROVAL, DispatchStatus.APPROVED];
    if (!assignableStatuses.includes(order.status)) {
      throw new BadRequestException('Chỉ phân công lệnh ở trạng thái chờ duyệt hoặc đã duyệt.');
    }
    const implementIds = [...new Set([
      ...(dto.implementId ? [dto.implementId] : []),
      ...(dto.implementIds ?? []),
    ])];
    const validationResults = await Promise.all(
      (implementIds.length ? implementIds : [undefined]).map((implementId) =>
        this.validateResources({ ...dto, implementId, implementIds: undefined }, id)
      ),
    );
    const reasons = [...new Map(
      validationResults.flat().map((reason) => [
        `${reason.resourceType}:${reason.resourceId ?? ''}:${reason.rule}:${reason.message}`,
        reason,
      ]),
    ).values()];
    if (reasons.length) this.conflict(reasons);
    const workOrder = order.operationalWorkOrder ?? await this.prisma.operationalWorkOrder.create({
      data: { type: WorkOrderType.DISPATCH, unit: order.unit, category: order.operationDomain === VehicleOperationalDomain.CONSTRUCTION ? WorkOrderCategory.CONSTRUCTION : WorkOrderCategory.AGRICULTURE, sourceType: order.sourceType, jobName: order.purpose, workLocationId: order.destinationLocationId, workLocationText: order.destination, status: WorkOrderStatus.APPROVED, plannedStartAt: dto.departureTime, plannedEndAt: dto.plannedEndTime, dispatchOrderId: id, createdById: order.requesterId, approvedById: actor.id, approvedAt: new Date() },
    });
    await this.prisma.dispatchOrder.update({ where: { id }, data: { workOrderId: workOrder.id, scheduledStartAt: dto.departureTime, scheduledEndAt: dto.plannedEndTime, reportOpenAt: new Date(dto.plannedEndTime.getTime() - 60 * 60_000), reportDeadlineAt: new Date(dto.plannedEndTime.getTime() + 15 * 60_000) } });
    if (!this.workOrders) throw new BadRequestException('Work order orchestration chưa sẵn sàng.');
    await this.workOrders.ensureApprovedForAssignment(workOrder.id, actor);
    await this.workOrders.assign(workOrder.id, { vehicleId: dto.vehicleId, driverId: dto.driverId, assignmentMode: WorkAssignmentMode.FIXED_ASSIGNMENT, plannedStartAt: dto.departureTime, plannedEndAt: dto.plannedEndTime }, actor);
    await this.prisma.dispatchOrder.update({ where: { id }, data: { implementId: implementIds[0] ?? null, ...(!order.approvedAt ? { approvedAt: new Date(), approvedById: actor.id } : {}) } });
    if (dto.implementIds !== undefined) {
      const currentDetails = workOrder.categoryDetails && typeof workOrder.categoryDetails === 'object' && !Array.isArray(workOrder.categoryDetails)
        ? workOrder.categoryDetails as Prisma.JsonObject
        : {};
      await this.prisma.operationalWorkOrder.update({
        where: { id: workOrder.id },
        data: { categoryDetails: { ...currentDetails, implementIds } },
      });
    }
    return this.findOne(id, actor);
  }

  private async transition(id: number, actor: OperationalActor | undefined, from: DispatchStatus[], to: DispatchStatus, reason?: string) {
    const order = await this.findOne(id, actor);
    if (!from.includes(order.status)) throw new BadRequestException(`Không thể chuyển lệnh từ ${order.status} sang ${to}.`);
    const isProxyDriverAccept = to === DispatchStatus.DRIVER_ACCEPTED && !!actor && actor.id !== order.driverId;
    if (isProxyDriverAccept) {
      const isManager = ([Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER] as Role[]).includes(actor.role);
      if (!isManager) throw new BadRequestException('Chỉ tài xế được giao hoặc Quản trị viên/Quản lý đội cơ giới mới được xác nhận lệnh.');
    }
    const proxyReason = isProxyDriverAccept
      ? (reason || `Quản lý/Điều độ viên (${actor.role} #${actor.id}) xác nhận tiếp nhận lệnh thay tài xế`)
      : reason;
    const now = new Date();
    const data: Prisma.DispatchOrderUpdateInput = { status: to };
    if (to === DispatchStatus.PENDING_APPROVAL) data.submittedAt = now;
    if (to === DispatchStatus.APPROVED && actor) { data.approvedAt = now; data.approvedBy = { connect: { id: actor.id } }; }
    if (to === DispatchStatus.REJECTED) data.rejectionReason = reason;
    if (to === DispatchStatus.DRIVER_ACCEPTED) { data.driverAcceptedAt = now; data.isDelayed = false; }
    if (to === DispatchStatus.DEPARTED) data.actualDepartureTime = now;
    if (to === DispatchStatus.WORKING) data.actualStartTime = now;
    if (to === DispatchStatus.COMPLETED) data.actualCompletedTime = now;
    if (to === DispatchStatus.ACCEPTED && actor) { data.acceptedAt = now; data.acceptedBy = { connect: { id: actor.id } }; }
    if (to === DispatchStatus.CLOSED) data.closedAt = now;
    if (to === DispatchStatus.CLOSED) data.returnTime = now;
    if (to === DispatchStatus.CANCELLED) {
      data.cancelledAt = now;
      if (reason) data.rejectionReason = reason;
    }
    const actorId = actor?.id ?? order.requesterId ?? 1;
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.dispatchOrder.update({ where: { id }, data });
      if (to === DispatchStatus.DRIVER_ACCEPTED) {
        await this.alerts?.resolveByDedupeKey(`DISPATCH:DELAYED:${id}`, tx);
      }
      if (to === DispatchStatus.WORKING && order.vehicleId) await tx.vehicle.update({ where: { id: order.vehicleId }, data: { status: VehicleStatus.HOAT_DONG } });
      if (to === DispatchStatus.COMPLETED || to === DispatchStatus.CANCELLED) {
        if (order.vehicleId) await tx.vehicle.update({ where: { id: order.vehicleId }, data: { status: VehicleStatus.CHO_PHAN_CONG } });
        if (order.driverId) await tx.user.update({ where: { id: order.driverId }, data: { currentShiftStatus: DriverShiftStatus.SAN_SANG } });
      }
      await tx.operationalAuditLog.create({
        data: {
          entityType: OperationalEntityType.DISPATCH_ORDER,
          entityId: id,
          actorId,
          action: isProxyDriverAccept ? `${order.status}_TO_${to}_PROXY` : `${order.status}_TO_${to}`,
          oldValue: { status: order.status },
          newValue: { status: to, proxyConfirmed: isProxyDriverAccept ? true : undefined },
          reason: proxyReason,
        },
      });
      if (order.operationalWorkOrder) {
        const workStatus: Partial<Record<DispatchStatus, WorkOrderStatus>> = {
          PENDING_APPROVAL: WorkOrderStatus.PENDING_APPROVAL, APPROVED: WorkOrderStatus.APPROVED,
          DRIVER_ACCEPTED: WorkOrderStatus.DRIVER_ACCEPTED, DEPARTED: WorkOrderStatus.IN_PROGRESS,
          WORKING: WorkOrderStatus.IN_PROGRESS, COMPLETED: WorkOrderStatus.SUBMITTED_FOR_ACCEPTANCE,
          ACCEPTED: WorkOrderStatus.ACCEPTED, CLOSED: WorkOrderStatus.CLOSED,
          REJECTED: WorkOrderStatus.REJECTED, CANCELLED: WorkOrderStatus.CANCELLED,
        };
        if (workStatus[to]) {
          await tx.operationalWorkOrder.update({
            where: { id: order.operationalWorkOrder.id },
            data: {
              status: workStatus[to],
              version: { increment: 1 },
              ...(to === DispatchStatus.CANCELLED ? { cancelledAt: now, cancellationReason: reason } : {}),
            },
          });
          if (to === DispatchStatus.DRIVER_ACCEPTED) {
            await tx.workDriverAssignment.updateMany({
              where: { workOrderId: order.operationalWorkOrder.id, status: WorkAssignmentStatus.ASSIGNED },
              data: { status: WorkAssignmentStatus.ACCEPTED, acceptedAt: now },
            });
            await tx.workOrderEvent.create({
              data: {
                workOrderId: order.operationalWorkOrder.id,
                actorId,
                action: isProxyDriverAccept ? 'PROXY_DRIVER_ACCEPT' : 'DRIVER_ACCEPT',
                oldStatus: order.operationalWorkOrder.status,
                newStatus: WorkOrderStatus.DRIVER_ACCEPTED,
                reason: proxyReason,
                occurredAt: now,
              },
            });
          }
          if (to === DispatchStatus.CANCELLED) {
            await tx.workVehicleAssignment.updateMany({
              where: { workOrderId: order.operationalWorkOrder.id, status: { in: [WorkAssignmentStatus.ASSIGNED, WorkAssignmentStatus.ACCEPTED] } },
              data: { status: WorkAssignmentStatus.CANCELLED, endAt: now, reason },
            });
            await tx.workDriverAssignment.updateMany({
              where: { workOrderId: order.operationalWorkOrder.id, status: { in: [WorkAssignmentStatus.ASSIGNED, WorkAssignmentStatus.ACCEPTED] } },
              data: { status: WorkAssignmentStatus.CANCELLED, endAt: now, reason },
            });
            await tx.workOrderEvent.create({
              data: {
                workOrderId: order.operationalWorkOrder.id,
                actorId,
                action: 'CANCEL',
                oldStatus: order.operationalWorkOrder.status,
                newStatus: WorkOrderStatus.CANCELLED,
                reason,
                occurredAt: now,
              },
            });
          }
        }
      }
      return updated;
    });
  }

  submit(id: number, actor: OperationalActor) { return this.transition(id, actor, [DispatchStatus.DRAFT, DispatchStatus.REJECTED], DispatchStatus.PENDING_APPROVAL); }
  approve(id: number, actor: OperationalActor) { return this.transition(id, actor, [DispatchStatus.PENDING_APPROVAL], DispatchStatus.APPROVED); }
  reject(id: number, actor: OperationalActor, reason?: string) { if (!reason) throw new BadRequestException('Từ chối lệnh phải có lý do.'); return this.transition(id, actor, [DispatchStatus.PENDING_APPROVAL], DispatchStatus.REJECTED, reason); }
  driverAccept(id: number, actor?: OperationalActor, reason?: string) { return this.transition(id, actor, [DispatchStatus.ASSIGNED], DispatchStatus.DRIVER_ACCEPTED, reason); }
  depart(id: number, actor: OperationalActor) { return this.transition(id, actor, [DispatchStatus.DRIVER_ACCEPTED], DispatchStatus.DEPARTED); }
  start(id: number, actor: OperationalActor) { return this.transition(id, actor, [DispatchStatus.DEPARTED, DispatchStatus.AT_WORKSITE], DispatchStatus.WORKING); }
  complete(id: number, actor: OperationalActor) { return this.transition(id, actor, [DispatchStatus.WORKING], DispatchStatus.COMPLETED); }
  accept(id: number, actor: OperationalActor) { return this.transition(id, actor, [DispatchStatus.COMPLETED], DispatchStatus.ACCEPTED); }
  close(id: number, actor: OperationalActor) { return this.transition(id, actor, [DispatchStatus.ACCEPTED], DispatchStatus.CLOSED); }

  async proxyProgress(id: number, dto: ProxyProgressDto, actor: OperationalActor) {
    if (!dto.reason?.trim()) throw new BadRequestException('Ghi nhận thay tài xế phải có lý do hoặc phương thức liên hệ.');
    if (dto.action === ProxyDispatchProgressAction.ACCEPT_QUANTITY && dto.actualQuantity === undefined) {
      throw new BadRequestException('Nghiệm thu thay tài xế phải nhập khối lượng thực tế.');
    }
    const reason = dto.reason.trim();
    const current = await this.findOne(id, actor);
    const workOrderId = current.workOrderId ?? current.operationalWorkOrder?.id;

    if (workOrderId && this.workOrders) {
      try {
        if (dto.action === ProxyDispatchProgressAction.ACCEPT_QUANTITY) {
          const work = await this.prisma.operationalWorkOrder.findUnique({ where: { id: workOrderId }, select: { completedQuantity: true, targetQuantity: true } });
          if (work) {
            const workCompleted = work.targetQuantity > 0 && work.completedQuantity + dto.actualQuantity! + 1e-9 >= work.targetQuantity;
            await this.workOrders.submitDailyReport(workOrderId, {
              dispatchOrderId: id,
              quantityToday: dto.actualQuantity,
              unit: dto.unit,
              note: `Quản lý ghi nhận thay: ${reason}`,
              workCompleted,
              managerReason: reason,
            }, actor);
            await this.workOrders.acceptDailyReport(workOrderId, id, { reason }, actor, true);
            return this.findOne(id, actor);
          }
        } else {
          const journeyActions: Partial<Record<ProxyDispatchProgressAction, JourneyAction>> = {
            ARRIVE_WORKSITE: JourneyAction.ARRIVE_WORKSITE,
            START_WORK: JourneyAction.START_WORK,
            COMPLETE_WORK: JourneyAction.FINISH_WORK,
            RETURN_TO_DEPOT: JourneyAction.RETURN_TO_DEPOT,
            ARRIVE_DEPOT: JourneyAction.ARRIVE_DEPOT,
          };
          const journeyAction = journeyActions[dto.action];
          if (journeyAction) {
            await this.workOrders.journeyAction(workOrderId, journeyAction, {}, actor, reason);
            return this.findOne(id, actor);
          }
        }
      } catch (err) {
        // Fallback to direct transition below if workOrder event transition failed
      }
    }

    // Direct transition fallback (for ad-hoc orders without workOrder or on state mismatch)
    if (dto.action === ProxyDispatchProgressAction.ARRIVE_WORKSITE) {
      return this.transition(id, actor, [DispatchStatus.ASSIGNED, DispatchStatus.DRIVER_ACCEPTED, DispatchStatus.DEPARTED], DispatchStatus.AT_WORKSITE, reason);
    }
    if (dto.action === ProxyDispatchProgressAction.START_WORK) {
      return this.transition(id, actor, [DispatchStatus.ASSIGNED, DispatchStatus.DRIVER_ACCEPTED, DispatchStatus.DEPARTED, DispatchStatus.AT_WORKSITE], DispatchStatus.WORKING, reason);
    }
    if (dto.action === ProxyDispatchProgressAction.COMPLETE_WORK) {
      return this.transition(id, actor, [DispatchStatus.WORKING], DispatchStatus.COMPLETED, reason);
    }
    if (dto.action === ProxyDispatchProgressAction.ACCEPT_QUANTITY) {
      return this.transition(id, actor, [DispatchStatus.WORKING, DispatchStatus.COMPLETED], DispatchStatus.ACCEPTED, reason);
    }
    if (dto.action === ProxyDispatchProgressAction.RETURN_TO_DEPOT) {
      return this.transition(id, actor, [DispatchStatus.ACCEPTED], DispatchStatus.RETURNING_TO_DEPOT, reason);
    }
    if (dto.action === ProxyDispatchProgressAction.ARRIVE_DEPOT) {
      return this.transition(id, actor, [DispatchStatus.RETURNING_TO_DEPOT, DispatchStatus.ACCEPTED], DispatchStatus.CLOSED, reason);
    }
    throw new BadRequestException('Bước tiến độ không hợp lệ.');
  }
  cancel(id: number, actor?: OperationalActor, reason?: string) { return this.transition(id, actor, [DispatchStatus.DRAFT, DispatchStatus.PENDING_APPROVAL, DispatchStatus.APPROVED, DispatchStatus.ASSIGNED], DispatchStatus.CANCELLED, reason); }

  async checkDelayedOrders(now = new Date()) {
    const warningThreshold = new Date(now.getTime() - DISPATCH_FIRST_DELAY_MINUTES * 60_000);
    const reopenThreshold = new Date(now.getTime() - DISPATCH_REOPEN_TOTAL_MINUTES * 60_000);
    const activeStatuses = [DispatchStatus.APPROVED, DispatchStatus.ASSIGNED];
    const reopenableStatuses = [DispatchStatus.ASSIGNED];
    const reopenReason = `Hệ thống thu hồi phân công cũ và đưa lệnh vào danh sách mở: tài xế chưa nhận lệnh sau ${DISPATCH_REOPEN_TOTAL_MINUTES} phút (đã cảnh báo lúc ${DISPATCH_FIRST_DELAY_MINUTES} phút).`;

    const ordersToReopen = await this.prisma.dispatchOrder.findMany({
      where: {
        AND: [backendDispatchScope()],
        status: { in: reopenableStatuses },
        departureTime: { lte: reopenThreshold },
        driverAcceptedAt: null,
        operationalWorkOrder: { is: { status: { not: WorkOrderStatus.OPEN_FOR_CLAIM } } },
      },
      select: {
        id: true,
        code: true,
        status: true,
        requesterId: true,
        assignedById: true,
        vehicleId: true,
        driverId: true,
        unit: true,
        destination: true,
        operationalWorkOrder: { select: { id: true, status: true, categoryDetails: true } },
      },
    });

    let reopenedCount = 0;
    for (const order of ordersToReopen) {
      const reopened = await this.prisma.$transaction(async (tx) => {
        const result = await tx.dispatchOrder.updateMany({
          where: { id: order.id, status: { in: reopenableStatuses }, driverAcceptedAt: null },
          data: {
            status: DispatchStatus.APPROVED,
            vehicleId: null,
            driverId: null,
            implementId: null,
            isDelayed: true,
            assignedAt: null,
          },
        });
        if (!result.count) return false;

        const auditActorId = order.assignedById ?? order.requesterId;
        if (order.operationalWorkOrder) {
          await tx.workVehicleAssignment.updateMany({
            where: { workOrderId: order.operationalWorkOrder.id, status: { in: [WorkAssignmentStatus.ASSIGNED, WorkAssignmentStatus.ACCEPTED] } },
            data: { status: WorkAssignmentStatus.REASSIGNED, endAt: now, reason: reopenReason },
          });
          await tx.workDriverAssignment.updateMany({
            where: { workOrderId: order.operationalWorkOrder.id, status: { in: [WorkAssignmentStatus.ASSIGNED, WorkAssignmentStatus.ACCEPTED] } },
            data: { status: WorkAssignmentStatus.REASSIGNED, endAt: now, reason: reopenReason },
          });
          const categoryDetails = order.operationalWorkOrder.categoryDetails;
          const detailsWithoutImplements = categoryDetails && typeof categoryDetails === 'object' && !Array.isArray(categoryDetails)
            ? Object.fromEntries(Object.entries(categoryDetails).filter(([key]) => key !== 'implementIds'))
            : undefined;
          await tx.operationalWorkOrder.update({
            where: { id: order.operationalWorkOrder.id },
            data: {
              assignmentMode: WorkAssignmentMode.OPEN_ASSIGNMENT,
              status: WorkOrderStatus.OPEN_FOR_CLAIM,
              ...(detailsWithoutImplements ? { categoryDetails: detailsWithoutImplements } : {}),
              version: { increment: 1 },
            },
          });
          if (order.driverId) {
            await tx.driverKpiEvent.create({
              data: {
                driverId: order.driverId,
                workOrderId: order.operationalWorkOrder.id,
                type: DriverKpiEventType.REASSIGNED,
                payload: { triggeredBy: 'SYSTEM', reason: reopenReason },
              },
            });
          }
          await tx.workOrderEvent.create({
            data: {
              workOrderId: order.operationalWorkOrder.id,
              actorId: auditActorId,
              action: 'SYSTEM_REOPEN_DELAYED',
              oldStatus: order.operationalWorkOrder.status,
              newStatus: WorkOrderStatus.OPEN_FOR_CLAIM,
              reason: reopenReason,
              payload: { triggeredBy: 'SYSTEM', firstWarningMinutes: DISPATCH_FIRST_DELAY_MINUTES, reopenMinutes: DISPATCH_REOPEN_TOTAL_MINUTES },
            },
          });
        }
        await tx.operationalAuditLog.create({
          data: {
            entityType: OperationalEntityType.DISPATCH_ORDER,
            entityId: order.id,
            actorId: auditActorId,
            action: 'SYSTEM_REOPEN_DELAYED',
            oldValue: { status: order.status },
            newValue: { status: DispatchStatus.APPROVED, aggregateStatus: WorkOrderStatus.OPEN_FOR_CLAIM, driverId: null, triggeredBy: 'SYSTEM' },
            reason: reopenReason,
          },
        });
        await this.alerts?.emit({
          ruleCode: 'DISPATCH_REOPENED',
          dedupeKey: `DISPATCH:REOPEN:${order.id}`,
          sourceType: 'DispatchOrder',
          sourceId: String(order.id),
          category: AlertCategory.DISPATCH,
          alertType: 'DELAYED_DEPARTURE_REOPENED',
          severity: AlertSeverity.CRITICAL,
          title: `Lệnh ${order.code} đã chuyển sang danh sách mở`,
          message: reopenReason,
          location: order.destination,
          thresholdValue: DISPATCH_REOPEN_TOTAL_MINUTES,
          metricUnit: 'phút',
          targetUrl: `/lenh-dieu-xe/chi-tiet/${order.id}`,
          vehicleId: order.vehicleId ?? undefined,
          driverId: order.driverId ?? undefined,
          unit: order.unit,
          occurredAt: now,
        }, tx);
        return true;
      });
      if (reopened) reopenedCount += 1;
    }

    const warningOrders = await this.prisma.dispatchOrder.findMany({
      where: {
        AND: [backendDispatchScope()],
        status: { in: activeStatuses },
        vehicleId: { not: null },
        driverId: { not: null },
        departureTime: { lte: warningThreshold },
        driverAcceptedAt: null,
        isDelayed: false,
      },
      select: {
        id: true,
        code: true,
        status: true,
        requesterId: true,
        assignedById: true,
        vehicleId: true,
        driverId: true,
        unit: true,
        destination: true,
      },
    });

    let warningCount = 0;
    for (const order of warningOrders) {
      const warned = await this.prisma.$transaction(async (tx) => {
        const result = await tx.dispatchOrder.updateMany({
          where: { id: order.id, status: { in: activeStatuses }, vehicleId: { not: null }, driverId: { not: null }, driverAcceptedAt: null, isDelayed: false },
          data: { isDelayed: true },
        });
        if (!result.count) return false;
        const reason = `Tài xế chưa nhận lệnh sau ${DISPATCH_FIRST_DELAY_MINUTES} phút.`;
        await tx.operationalAuditLog.create({
          data: {
            entityType: OperationalEntityType.DISPATCH_ORDER,
            entityId: order.id,
            actorId: order.assignedById ?? order.requesterId,
            action: 'SYSTEM_DELAY_WARNING',
            oldValue: { status: order.status, isDelayed: false },
            newValue: { status: order.status, isDelayed: true, triggeredBy: 'SYSTEM' },
            reason,
          },
        });
        await this.alerts?.emit({
          ruleCode: 'DISPATCH_DELAYED',
          dedupeKey: `DISPATCH:DELAYED:${order.id}`,
          sourceType: 'DispatchOrder',
          sourceId: String(order.id),
          category: AlertCategory.DISPATCH,
          alertType: 'DELAYED_ACCEPTANCE',
          severity: AlertSeverity.WARNING,
          title: `Lệnh ${order.code} trễ xác nhận tiếp nhận`,
          message: reason,
          location: order.destination,
          thresholdValue: DISPATCH_FIRST_DELAY_MINUTES,
          metricUnit: 'phút',
          targetUrl: `/lenh-dieu-xe/chi-tiet/${order.id}`,
          vehicleId: order.vehicleId ?? undefined,
          driverId: order.driverId ?? undefined,
          unit: order.unit,
          occurredAt: now,
        }, tx);
        return true;
      });
      if (warned) warningCount += 1;
    }

    return { updatedCount: warningCount, warningCount, reopenedCount };
  }

  /** Dời lịch một lệnh điều xe quá hạn/tồn đọng.
   * Nếu Xe/Tài xế đã gán mà bị trùng lịch khung giờ mới → cảnh báo và reset về APPROVED (Chờ phân công lại).
   * Nếu không trùng → giữ nguyên Xe/Tài xế.
   */
  async reschedule(id: number, dto: RescheduleDispatchDto, actor: OperationalActor) {
    if (!actor?.id) throw new BadRequestException('Dời lịch yêu cầu người dùng đã đăng nhập.');
    if (dto.newPlannedEndTime <= dto.newDepartureTime) throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu.');
    const order = await this.findOne(id, actor);
    const allowedStatuses: DispatchStatus[] = [DispatchStatus.APPROVED, DispatchStatus.ASSIGNED, DispatchStatus.DRIVER_ACCEPTED];
    if (!allowedStatuses.includes(order.status)) throw new BadRequestException(`Chỉ dời lịch lệnh ở trạng thái ${allowedStatuses.join(', ')}.`);
    const now = new Date();
    let resetAssignment = false;
    // Kiểm tra trùng lịch Xe/Tài xế với khung giờ mới (loại trừ chính lệnh này)
    if (order.vehicleId || order.driverId) {
      const conflictCheck: { resourceType: string; message: string }[] = [];
      if (order.vehicleId) {
        const vehicleConflict = await this.prisma.dispatchOrder.findFirst({
          where: { id: { not: id }, vehicleId: order.vehicleId, status: { in: ACTIVE_DISPATCH }, departureTime: { lt: dto.newPlannedEndTime }, plannedEndTime: { gt: dto.newDepartureTime } },
        }) || await this.prisma.transportOrder.findFirst({
          where: { vehicleId: order.vehicleId, status: { in: ACTIVE_TRANSPORT }, departureTime: { lt: dto.newPlannedEndTime }, plannedEndTime: { gt: dto.newDepartureTime } },
        });
        if (vehicleConflict) conflictCheck.push({ resourceType: 'VEHICLE', message: 'Xe đã được phân công cho lịch khác trong khung giờ mới.' });
      }
      if (order.driverId) {
        const driverConflict = await this.prisma.dispatchOrder.findFirst({
          where: { id: { not: id }, driverId: order.driverId, status: { in: ACTIVE_DISPATCH }, departureTime: { lt: dto.newPlannedEndTime }, plannedEndTime: { gt: dto.newDepartureTime } },
        }) || await this.prisma.transportOrder.findFirst({
          where: { driverId: order.driverId, status: { in: ACTIVE_TRANSPORT }, departureTime: { lt: dto.newPlannedEndTime }, plannedEndTime: { gt: dto.newDepartureTime } },
        });
        if (driverConflict) conflictCheck.push({ resourceType: 'DRIVER', message: 'Tài xế đã được phân công cho lịch khác trong khung giờ mới.' });
      }
      if (conflictCheck.length) resetAssignment = true;
    }
    return this.prisma.$transaction(async (tx) => {
      const updateData: Prisma.DispatchOrderUpdateInput = {
        departureTime: dto.newDepartureTime,
        plannedEndTime: dto.newPlannedEndTime,
        isDelayed: false,
      };
      if (resetAssignment) {
        updateData.status = DispatchStatus.APPROVED;
        updateData.vehicle = { disconnect: true };
        updateData.driver = { disconnect: true };
        updateData.implement = order.implementId ? { disconnect: true } : undefined;
      }
      const updated = await tx.dispatchOrder.update({ where: { id }, data: updateData, include: dispatchInclude() });
      // Cập nhật WorkOrder tương ứng nếu tồn tại
      if (order.operationalWorkOrder) {
        await tx.operationalWorkOrder.update({
          where: { id: order.operationalWorkOrder.id },
          data: { plannedStartAt: dto.newDepartureTime, plannedEndAt: dto.newPlannedEndTime, version: { increment: 1 } },
        });
      }
      await tx.operationalAuditLog.create({
        data: {
          entityType: OperationalEntityType.DISPATCH_ORDER, entityId: id, actorId: actor.id,
          action: 'RESCHEDULE',
          oldValue: { departureTime: order.departureTime, plannedEndTime: order.plannedEndTime, status: order.status },
          newValue: { departureTime: dto.newDepartureTime, plannedEndTime: dto.newPlannedEndTime, resetAssignment },
          reason: dto.reason,
        },
      });
      return { order: updated, resetAssignment, conflicts: resetAssignment ? ['Xe hoặc tài xế bị trùng lịch — đã reset về Chờ phân công.'] : [] };
    });
  }

  /** Dời lịch nhiều lệnh cùng lúc. Mỗi lệnh xử lý độc lập; lỗi không dừng cả batch. */
  async batchReschedule(dto: BatchRescheduleDispatchDto, actor: OperationalActor) {
    if (!actor?.id) throw new BadRequestException('Dời lịch yêu cầu người dùng đã đăng nhập.');
    const results: Array<{ id: number; success: boolean; resetAssignment?: boolean; error?: string }> = [];
    for (const id of dto.ids) {
      try {
        const result = await this.reschedule(id, { newDepartureTime: dto.newDepartureTime, newPlannedEndTime: dto.newPlannedEndTime, reason: dto.reason }, actor);
        results.push({ id, success: true, resetAssignment: result.resetAssignment });
      } catch (e: unknown) {
        results.push({ id, success: false, error: e instanceof Error ? e.message : 'Lỗi không xác định' });
      }
    }
    return { results, successCount: results.filter((r) => r.success).length, failCount: results.filter((r) => !r.success).length };
  }

  /** Nghiệm thu hồi tố: đánh dấu lệnh quá hạn là đã hoàn thành với thời gian thực tế được nhập tay.
   * Chỉ áp dụng cho lệnh ở trạng thái APPROVED, ASSIGNED, DRIVER_ACCEPTED (chưa bao giờ khởi động).
   * Thông tin bắt buộc: actualStartTime + actualCompletedTime. Khối lượng/giờ máy là tuỳ chọn (ghi vào notes).
   */
  async retroactiveComplete(id: number, dto: RetroactiveCompleteDto, actor: OperationalActor) {
    if (!actor?.id) throw new BadRequestException('Nghiệm thu hồi tố yêu cầu người dùng đã đăng nhập.');
    if (dto.actualCompletedTime <= dto.actualStartTime) throw new BadRequestException('Thời gian hoàn thành phải sau thời gian bắt đầu.');
    const order = await this.findOne(id, actor);
    const allowedStatuses: DispatchStatus[] = [DispatchStatus.APPROVED, DispatchStatus.ASSIGNED, DispatchStatus.DRIVER_ACCEPTED];
    if (!allowedStatuses.includes(order.status)) throw new BadRequestException(`Chỉ nghiệm thu hồi tố lệnh ở trạng thái ${allowedStatuses.join(', ')}.`);
    const additionalNotes: string[] = [];
    if (dto.actualMachineHours != null) additionalNotes.push(`[Giờ máy thực tế]: ${dto.actualMachineHours} giờ`);
    if (dto.actualQuantity != null) additionalNotes.push(`[Khối lượng thực tế]: ${dto.actualQuantity}`);
    if (dto.notes) additionalNotes.push(dto.notes);
    const appendedNotes = additionalNotes.length
      ? `${order.notes ? order.notes + '\n' : ''}[Nghiệm thu hồi tố bởi ${actor.id} lúc ${new Date().toISOString()}]\n${additionalNotes.join('\n')}`
      : order.notes;
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.dispatchOrder.update({
        where: { id },
        data: {
          status: DispatchStatus.CLOSED,
          isDelayed: false,
          actualStartTime: dto.actualStartTime,
          actualCompletedTime: dto.actualCompletedTime,
          actualDepartureTime: dto.actualStartTime,
          returnTime: dto.actualCompletedTime,
          acceptedAt: new Date(),
          acceptedById: actor.id,
          closedAt: new Date(),
          notes: appendedNotes,
        },
        include: dispatchInclude(),
      });
      // Giải phóng xe và tài xế nếu đang gán
      if (order.vehicleId) await tx.vehicle.update({ where: { id: order.vehicleId }, data: { status: VehicleStatus.CHO_PHAN_CONG } });
      if (order.driverId) await tx.user.update({ where: { id: order.driverId }, data: { currentShiftStatus: DriverShiftStatus.SAN_SANG } });
      if (order.operationalWorkOrder) {
        await tx.operationalWorkOrder.update({
          where: { id: order.operationalWorkOrder.id },
          data: { status: WorkOrderStatus.CLOSED, version: { increment: 1 } },
        });
      }
      await tx.operationalAuditLog.create({
        data: {
          entityType: OperationalEntityType.DISPATCH_ORDER, entityId: id, actorId: actor.id,
          action: 'RETROACTIVE_COMPLETE',
          oldValue: { status: order.status },
          newValue: { status: DispatchStatus.CLOSED, actualStartTime: dto.actualStartTime, actualCompletedTime: dto.actualCompletedTime },
          reason: dto.notes ?? 'Nghiệm thu hồi tố lệnh tồn đọng',
        },
      });
      return updated;
    });
  }

  /** Tóm tắt lệnh quá hạn theo trạng thái, dùng cho banner/badge trên giao diện. */
  async overdueSummary(actor: OperationalActor) {
    const unit = scopedUnit(actor, undefined);
    const now = new Date();
    const departureDelayThreshold = new Date(now.getTime() - DISPATCH_FIRST_DELAY_MINUTES * 60 * 1000);
    const whereBase: Prisma.DispatchOrderWhereInput = {
      ...(unit ? { unit } : {}),
      status: { in: DISPATCH_SUMMARY_STATUSES },
      departureTime: { lt: now },
      driverAcceptedAt: null,
    };
    const attentionOrders = await this.prisma.dispatchOrder.findMany({
      where: whereBase,
      orderBy: { departureTime: 'asc' },
      select: { id: true, code: true, status: true, departureTime: true, vehicleId: true, driverId: true },
    });
    const managementAttentionOrders = attentionOrders.filter((order) => DISPATCH_MANAGEMENT_ATTENTION_STATUSES.includes(order.status));
    const delayedDepartureOrders = attentionOrders.filter((order) => DISPATCH_ACCEPTANCE_DELAY_STATUSES.includes(order.status) && !!order.departureTime && order.departureTime <= departureDelayThreshold);
    const statusCounts = new Map<DispatchStatus, number>();
    attentionOrders.forEach((order) => statusCounts.set(order.status, (statusCounts.get(order.status) ?? 0) + 1));
    return {
      totalOverdue: delayedDepartureOrders.length,
      totalAttention: managementAttentionOrders.length,
      pendingAction: managementAttentionOrders.length,
      lateAwaitingAssignment: delayedDepartureOrders.filter((order) => order.status === DispatchStatus.APPROVED).length,
      lateAssigned: delayedDepartureOrders.filter((order) => order.status === DispatchStatus.ASSIGNED).length,
      lateAccepted: delayedDepartureOrders.filter((order) => order.status === DispatchStatus.DRIVER_ACCEPTED).length,
      missingVehicle: managementAttentionOrders.filter((order) => !order.vehicleId).length,
      missingDriver: managementAttentionOrders.filter((order) => !order.driverId).length,
      awaitingApproval: managementAttentionOrders.filter((order) => DISPATCH_AWAITING_APPROVAL_STATUSES.includes(order.status)).length,
      byStatus: Array.from(statusCounts, ([status, count]) => ({ status, count })),
      items: attentionOrders.slice(0, 10).map((order) => ({
        ...order,
        attentionType: delayedDepartureOrders.some((delayed) => delayed.id === order.id) ? 'DEPARTURE_DELAY' : 'MANAGEMENT_ACTION',
        missingVehicle: !order.vehicleId,
        missingDriver: !order.driverId,
      })),
    };
  }

  async remove(id: number, actor: OperationalActor) {
    const order = await this.findOne(id, actor);
    if (order.status !== DispatchStatus.DRAFT) throw new BadRequestException('Chỉ được hủy lệnh nháp qua API DELETE tương thích.');
    if (order.operationalWorkOrder && this.workOrders) {
      await this.workOrders.cancel(order.operationalWorkOrder.id, 'Hủy lệnh nháp qua API DELETE tương thích', actor);
      return this.findOne(id, actor);
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.dispatchOrder.update({ where: { id }, data: { status: DispatchStatus.CANCELLED, cancelledAt: new Date(), rejectionReason: 'Hủy lệnh nháp qua API DELETE tương thích' } });
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.DISPATCH_ORDER, entityId: id, actorId: actor.id, action: 'CANCEL', oldValue: { status: order.status }, newValue: { status: DispatchStatus.CANCELLED }, reason: 'Hủy lệnh nháp qua API DELETE tương thích' } });
      return updated;
    });
  }
}
