import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MaintenanceAlertTier,
  MaintenanceMetric,
  MaintenanceOccurrenceStatus,
  Prisma,
  SosStatus,
  SosEmergencyType,
  AlertCategory,
  AlertSeverity,
  AlertStatus,
  DispatchSourceType,
  DispatchStatus,
  DriverEmploymentStatus,
  DriverKpiEventType,
  DriverShiftStatus,
  OperationalEntityType,
  RepairTier,
  Role,
  VehicleStatus,
  VehicleOperationalDomain,
  WorkAssignmentMode,
  WorkAssignmentStatus,
  WorkOrderCategory,
  WorkOrderStatus,
  WorkOrderType,
  WorkPriority,
  WorkshopDocumentType,
  WorkshopDocumentStatus,
  WorkshopRepairRoute,
  WorkshopRequestSource,
  WorkshopRequestStatus,
  WorkshopRequestType,
  WorkshopPriority,
} from '@prisma/client';
import { AlertsService } from '../alerts/alerts.service';
import { OperationalActor, scopedUnit } from '../common/utils/operational-access';
import { REPAIR_STAFF_GROUP } from '../permissions/permission-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { stopDailyVehicleWork, vehicleWorkBlockers, vehicleWorkRetired, workshopProcessingStatuses } from '../common/utils/daily-vehicle-work';
import { validateProcessedAt, validateWorkshopProgress } from './workshop-progress';
import {
  ConfirmWorkshopCandidatesDto,
  CreateWorkshopRequestDto,
  DispatchSosRescueDto,
  UpdateWorkshopDocumentDto,
  UpdateWorkshopRequestDto,
  WorkshopAssetType,
  WorkshopCandidateFilterDto,
  WorkshopRequestFilterDto,
} from './dto/workshop.dto';

const TERMINAL_STATUSES: WorkshopRequestStatus[] = [
  WorkshopRequestStatus.COMPLETED,
  WorkshopRequestStatus.CANCELLED,
];

const REQUEST_INCLUDE = {
  vehicle: { select: { id: true, code: true, plate: true, name: true, unit: true, conditionStatus: true, status: true, assignedUnitCode: true, rentalState: true, contractStatus: true, catalogAttributes: true, supplier: true, totalMachineHours: true, odoKm: true, maintenanceHourStandardId: true, maintenanceKmStandardId: true } },
  implement: { select: { id: true, code: true, name: true, unit: true, status: true, currentVehicleId: true, totalMachineHours: true, odoKm: true } },
  maintenanceOccurrence: { include: { milestone: true, standard: true } },
  sosAlert: { select: { id: true, status: true, emergencyType: true, lotLocation: true, createdAt: true } },
  reportedBy: { select: { id: true, fullName: true, phone: true } },
  assignedTechnician: { select: { id: true, fullName: true, phone: true } },
  documents: { orderBy: { type: 'asc' as const } },
  owedPartNotes: { orderBy: { createdAt: 'desc' as const } },
};

@Injectable()
export class WorkshopService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
  ) {}

  private assertSingleAsset(vehicleId?: number | null, implementId?: number | null) {
    if ((!vehicleId && !implementId) || (vehicleId && implementId)) {
      throw new BadRequestException('Yêu cầu xưởng phải tham chiếu chính xác một xe hoặc một thiết bị.');
    }
  }

  private code(type: WorkshopRequestType) {
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `${type === WorkshopRequestType.INSPECTION ? 'KD' : type === WorkshopRequestType.MAINTENANCE ? 'BD' : 'SC'}-${date}-${randomUUID().slice(0, 8).toUpperCase()}`;
  }

  private documentTypes(type: WorkshopRequestType, route: WorkshopRepairRoute) {
    if (type === WorkshopRequestType.INSPECTION) return [WorkshopDocumentType.BM09_REQUEST, WorkshopDocumentType.BM11_TECHNICAL_REPORT, WorkshopDocumentType.BM12_ACCEPTANCE];
    if (type === WorkshopRequestType.MAINTENANCE) {
      return [
        WorkshopDocumentType.BM09_REQUEST,
        WorkshopDocumentType.BM10_REPAIR_HISTORY,
        WorkshopDocumentType.BM11_TECHNICAL_REPORT,
        WorkshopDocumentType.BM12_ACCEPTANCE,
      ];
    }
    const types: WorkshopDocumentType[] = [
      WorkshopDocumentType.BM09_REQUEST,
      WorkshopDocumentType.BM01_INCIDENT,
      WorkshopDocumentType.BM02_REPAIR,
      WorkshopDocumentType.BM10_REPAIR_HISTORY,
      WorkshopDocumentType.BM11_TECHNICAL_REPORT,
      WorkshopDocumentType.BM12_ACCEPTANCE,
    ];
    if (route !== WorkshopRepairRoute.INTERNAL) types.splice(3, 0, WorkshopDocumentType.BM03_VENDOR_FEEDBACK);
    return types;
  }

  private validateDates(start?: Date | null, end?: Date | null, message = 'Thời gian kết thúc phải sau thời gian bắt đầu.') {
    if (start && end && end <= start) throw new BadRequestException(message);
  }

  private validateVendor(route: WorkshopRepairRoute, values: { vendorName?: string | null; vendorSentAt?: Date | null; vendorExpectedReturnAt?: Date | null }) {
    if (route === WorkshopRepairRoute.INTERNAL) return;
    if (!values.vendorName?.trim() || !values.vendorSentAt || !values.vendorExpectedReturnAt) {
      throw new BadRequestException('Sửa chữa ngoài phải có nhà cung cấp, ngày gửi và ngày hẹn trả.');
    }
    this.validateDates(values.vendorSentAt, values.vendorExpectedReturnAt, 'Ngày hẹn trả phải sau ngày gửi nhà cung cấp.');
  }

  private unitWhere(actor: OperationalActor): Prisma.WorkshopRequestWhereInput {
    const unit = scopedUnit(actor);
    if (actor.permissionGroup?.code === REPAIR_STAFF_GROUP) {
      if (!unit || unit === 'TOAN_KLH') throw new ForbiddenException('Nhân sự sửa chữa cần phạm vi một KLH.');
      return { type: WorkshopRequestType.REPAIR, OR: [{ vehicle: { complexCode: unit } }, { implement: { unit } }] };
    }
    return unit ? { OR: [{ vehicle: { unit } }, { implement: { unit } }] } : {};
  }

  async create(dto: CreateWorkshopRequestDto, actor: OperationalActor) {
    this.assertSingleAsset(dto.vehicleId, dto.implementId);
    if (process.env.QLSC_ENABLED === '1' && dto.vehicleId && actor.role !== Role.DRIVER &&
      (dto.type === WorkshopRequestType.REPAIR || dto.type === WorkshopRequestType.MAINTENANCE)) {
      throw new ForbiddenException('Lập phiếu xe tại phần mềm Quản lý sửa chữa.');
    }
    if (!dto.issueDescription.trim()) throw new BadRequestException('Nhập nội dung yêu cầu.');
    if (dto.type === WorkshopRequestType.INSPECTION && (dto.implementId || dto.maintenanceOccurrenceId || dto.sosAlertId)) throw new BadRequestException('Phiếu kiểm định hiện áp dụng cho xe/máy có hồ sơ kiểm định, không dùng kỳ bảo dưỡng hoặc SOS.');
    this.validateDates(dto.plannedStartAt, dto.plannedEndAt);
    const route = dto.repairRoute || WorkshopRepairRoute.INTERNAL;
    this.validateVendor(route, dto);

    const [vehicle, implement, occurrence, sos] = await Promise.all([
      dto.vehicleId ? this.prisma.vehicle.findUnique({ where: { id: dto.vehicleId } }) : null,
      dto.implementId ? this.prisma.agriculturalImplement.findUnique({ where: { id: dto.implementId } }) : null,
      dto.maintenanceOccurrenceId ? this.prisma.maintenanceOccurrence.findUnique({ where: { id: dto.maintenanceOccurrenceId }, include: { standard: true, milestone: true } }) : null,
      dto.sosAlertId ? this.prisma.driverSosAlert.findUnique({ where: { id: dto.sosAlertId } }) : null,
    ]);
    if (dto.vehicleId && !vehicle) throw new NotFoundException(`Không tìm thấy xe #${dto.vehicleId}.`);
    if (dto.implementId && !implement) throw new NotFoundException(`Không tìm thấy thiết bị #${dto.implementId}.`);
    scopedUnit(actor, (vehicle || implement).unit);
    if (dto.type !== WorkshopRequestType.INSPECTION && (vehicle || implement).status === VehicleStatus.TAM_DUNG && vehicleWorkRetired(vehicle || implement)) {
      throw new BadRequestException('Tài sản đã loại biên hoặc dừng thuê.');
    }
    if (dto.type === WorkshopRequestType.MAINTENANCE && implement?.status === VehicleStatus.SUA_CHUA) {
      throw new BadRequestException('Thiết bị đang cần sửa chữa. Xử lý phiếu sửa chữa trước khi lập phiếu bảo dưỡng.');
    }
    if (dto.maintenanceOccurrenceId && (!occurrence || (occurrence.vehicleId ?? null) !== (dto.vehicleId ?? null) || (occurrence.implementId ?? null) !== (dto.implementId ?? null))) {
      throw new BadRequestException('Kỳ bảo dưỡng không thuộc xe đã chọn.');
    }
    if (occurrence && [MaintenanceOccurrenceStatus.COMPLETED, MaintenanceOccurrenceStatus.CANCELLED].some(status => status === occurrence.status)) throw new BadRequestException('Kỳ bảo dưỡng đã đóng.');
    if (dto.sosAlertId && (!sos || sos.vehicleId !== dto.vehicleId)) {
      throw new BadRequestException('Cảnh báo SOS không thuộc xe đã chọn.');
    }
    const duplicate = await this.prisma.workshopRequest.findFirst({
      where: {
        type: dto.type,
        vehicleId: dto.vehicleId,
        implementId: dto.implementId,
        status: { notIn: TERMINAL_STATUSES },
      },
    });
    if (duplicate) throw new ConflictException(`Tài sản đã có yêu cầu ${duplicate.code} đang mở.`);

    const status = WorkshopRequestStatus.RECEIVED;
    const request = await this.prisma.$transaction(async (tx) => {
      const created = await tx.workshopRequest.create({
        data: {
          code: dto.code?.trim() || this.code(dto.type),
          type: dto.type,
          source: dto.source || WorkshopRequestSource.MANUAL,
          status,
          repairRoute: route,
          priority: dto.priority,
          repairTier: dto.repairTier,
          vehicleId: dto.vehicleId,
          implementId: dto.implementId,
          maintenanceOccurrenceId: dto.maintenanceOccurrenceId,
          sosAlertId: dto.sosAlertId,
          reportedById: dto.reportedById || actor?.id,
          assignedTechnicianId: dto.assignedTechnicianId,
          issueDescription: dto.issueDescription.trim(),
          incidentLocation: dto.incidentLocation,
          checklistJson: dto.checklistJson as Prisma.InputJsonValue | undefined,
          photoUrlsJson: dto.photoUrlsJson as Prisma.InputJsonValue | undefined,
          partsJson: dto.partsJson as Prisma.InputJsonValue | undefined,
          currentHours: dto.currentHours ?? vehicle?.totalMachineHours ?? implement?.totalMachineHours,
          currentKm: dto.currentKm ?? vehicle?.odoKm ?? implement?.odoKm,
          estimatedCostVnd: dto.estimatedCostVnd || 0,
          plannedStartAt: dto.plannedStartAt,
          plannedEndAt: dto.plannedEndAt,
          vendorName: dto.vendorName,
          vendorContact: dto.vendorContact,
          vendorSentAt: dto.vendorSentAt,
          vendorExpectedReturnAt: dto.vendorExpectedReturnAt,
          vendorNotes: dto.vendorNotes,
          documents: { create: this.documentTypes(dto.type, route).map((type) => ({ type })) },
        },
        include: REQUEST_INCLUDE,
      });
      if (occurrence) {
        await tx.maintenanceOccurrence.update({ where: { id: occurrence.id }, data: { status: MaintenanceOccurrenceStatus.SCHEDULED } });
      }
      if (dto.type === WorkshopRequestType.REPAIR) {
        if (dto.vehicleId) {
          await tx.vehicle.updateMany({
            where: { id: dto.vehicleId, status: { not: VehicleStatus.DANG_XU_LY_XUONG } },
            data: { status: VehicleStatus.SUA_CHUA, conditionStatus: 'Hư hỏng' },
          });
        }
        if (dto.implementId) {
          await tx.agriculturalImplement.updateMany({
            where: { id: dto.implementId, status: { not: VehicleStatus.DANG_XU_LY_XUONG } },
            data: { status: VehicleStatus.SUA_CHUA },
          });
        }
      } else if (dto.type === WorkshopRequestType.MAINTENANCE && dto.vehicleId) {
        await tx.vehicle.updateMany({
          where: { id: dto.vehicleId, status: { notIn: [VehicleStatus.SUA_CHUA, VehicleStatus.DANG_XU_LY_XUONG] } },
          data: { status: VehicleStatus.BAO_DUONG, conditionStatus: 'Cần bảo dưỡng' },
        });
      } else if (dto.type === WorkshopRequestType.MAINTENANCE && dto.implementId) {
        await tx.agriculturalImplement.updateMany({ where: { id: dto.implementId, status: { notIn: [VehicleStatus.SUA_CHUA, VehicleStatus.DANG_XU_LY_XUONG] } }, data: { status: VehicleStatus.BAO_DUONG } });
      }
      return created;
    });
    return request;
  }

  async createFromSos(driverId: number, dto: { vehicleId: number; lat: number; lng: number; lotLocation: string; emergencyType: SosEmergencyType; photoUrl?: string; description: string }) {
    const vehicle = await this.prisma.vehicle.findUnique({ where: { id: dto.vehicleId } });
    if (!vehicle) throw new NotFoundException(`Không tìm thấy xe #${dto.vehicleId}.`);
    const existing = await this.prisma.workshopRequest.findFirst({ where: { vehicleId: dto.vehicleId, type: WorkshopRequestType.REPAIR, status: { notIn: TERMINAL_STATUSES } } });
    if (existing) throw new ConflictException(`Xe đang có yêu cầu sửa chữa ${existing.code}.`);
    const result = await this.prisma.$transaction(async (tx) => {
      const activeSession = await tx.workExecutionSegment.findFirst({
        where: { driverId, vehicleId: dto.vehicleId, status: { not: 'ENDED' } },
        orderBy: { startedAt: 'desc' },
        select: { id: true, workOrderId: true },
      });
      const alert = await tx.driverSosAlert.create({
        data: { driverId, vehicleId: dto.vehicleId, workOrderId: activeSession?.workOrderId, workSessionId: activeSession?.id, lat: dto.lat, lng: dto.lng, lotLocation: dto.lotLocation, emergencyType: dto.emergencyType, photoUrl: dto.photoUrl, description: dto.description, status: SosStatus.PENDING },
        include: { driver: { select: { id: true, fullName: true, phone: true } }, vehicle: { select: { id: true, code: true, plate: true, name: true, unit: true, complexCode: true } } },
      });
      const request = await tx.workshopRequest.create({
        data: {
          code: this.code(WorkshopRequestType.REPAIR), type: WorkshopRequestType.REPAIR, source: WorkshopRequestSource.SOS,
          status: WorkshopRequestStatus.RECEIVED, vehicleId: dto.vehicleId, sosAlertId: alert.id, reportedById: driverId,
          repairTier: RepairTier.SOS_CUU_HO, priority: WorkshopPriority.SAFETY, issueDescription: `[SOS ${dto.lotLocation}]: ${dto.description}`,
          incidentLocation: dto.lotLocation, photoUrlsJson: dto.photoUrl ? [dto.photoUrl] : undefined,
          documents: { create: this.documentTypes(WorkshopRequestType.REPAIR, WorkshopRepairRoute.INTERNAL).map((type) => ({ type })) },
        },
      });
      await tx.vehicle.update({ where: { id: dto.vehicleId }, data: { status: VehicleStatus.SUA_CHUA, currentLat: dto.lat, currentLng: dto.lng, currentLocationName: dto.lotLocation } });
      return { alert, request };
    });
    await this.alerts.emit({
      ruleCode: 'SOS_EMERGENCY', dedupeKey: `SOS:${result.alert.id}`, sourceType: 'DriverSosAlert', sourceId: String(result.alert.id),
      category: AlertCategory.SOS, alertType: dto.emergencyType, severity: AlertSeverity.CRITICAL, title: `SOS ${result.alert.vehicle.plate || result.alert.vehicle.code}: ${dto.emergencyType}`,
      message: dto.description, location: dto.lotLocation, targetUrl: `/gps/realtime?sosId=${result.alert.id}`,
      vehicleId: dto.vehicleId, driverId, unit: result.alert.vehicle.unit, complexCode: result.alert.vehicle.complexCode,
      metadataJson: { photoUrl: dto.photoUrl || null, lat: dto.lat, lng: dto.lng, workshopRequestId: result.request.id },
    });
    return { message: 'Đã phát tín hiệu SOS và tạo yêu cầu sửa chữa cho Xưởng BTSC.', alert: result.alert, repairTicketCode: result.request.code, workshopRequestId: result.request.id };
  }

  private assertSosAccess(actor: OperationalActor, sos: { driverId: number; vehicle: { unit: any } }) {
    if (actor.role === Role.DRIVER) {
      if (actor.id !== sos.driverId) throw new ForbiddenException('Tài xế chỉ được xem tín hiệu SOS của chính mình.');
      return;
    }
    scopedUnit(actor, sos.vehicle.unit);
  }

  private sosWithRescueContext(id: number) {
    return this.prisma.driverSosAlert.findUnique({
      where: { id },
      include: {
        driver: { select: { id: true, fullName: true, phone: true } },
        vehicle: {
          select: {
            id: true, code: true, plate: true, name: true, unit: true, complexCode: true,
            currentLat: true, currentLng: true, currentLocationName: true, lastGpsUpdate: true,
          },
        },
        rescueDispatchOrder: {
          include: {
            vehicle: { select: { id: true, code: true, plate: true, name: true, currentLat: true, currentLng: true, currentLocationName: true, lastGpsUpdate: true } },
            driver: { select: { id: true, fullName: true, phone: true } },
            operationalWorkOrder: { select: { id: true, status: true, priority: true, plannedStartAt: true, plannedEndAt: true } },
          },
        },
      },
    });
  }

  async getSosRescueContext(id: number, actor: OperationalActor) {
    const sos = await this.sosWithRescueContext(id);
    if (!sos) throw new NotFoundException(`Không tìm thấy SOS #${id}.`);
    this.assertSosAccess(actor, sos);

    const now = new Date();
    const activeStatuses = [WorkAssignmentStatus.ASSIGNED, WorkAssignmentStatus.ACCEPTED];
    const candidateVehicles = await this.prisma.vehicle.findMany({
      where: {
        isRescueCapable: true,
        complexCode: sos.vehicle.complexCode,
        status: { in: [VehicleStatus.CHO_PHAN_CONG, VehicleStatus.HOAT_DONG] },
        workAssignments: {
          none: {
            status: { in: activeStatuses },
            startAt: { lte: now },
            OR: [{ endAt: null }, { endAt: { gt: now } }],
          },
        },
      },
      select: {
        id: true, code: true, plate: true, name: true, unit: true, status: true, currentLat: true, currentLng: true,
        currentLocationName: true, lastGpsUpdate: true,
        defaultDriver: { select: { id: true, fullName: true, phone: true, currentShiftStatus: true } },
      },
      orderBy: [{ status: 'asc' }, { code: 'asc' }],
    });
    const candidateUnits = Array.from(new Set(candidateVehicles.map((vehicle) => vehicle.unit)));
    const candidateDrivers = candidateUnits.length
      ? await this.prisma.user.findMany({
          where: {
            role: Role.DRIVER,
            unit: { in: candidateUnits },
            isActive: true,
            employmentStatus: DriverEmploymentStatus.DANG_LAM_VIEC,
            currentShiftStatus: DriverShiftStatus.SAN_SANG,
            driverProfile: {
              is: {
                licenseExpiryDate: { gte: now },
                healthCheckExpiryDate: { gte: now },
                workAssignments: {
                  none: {
                    status: { in: activeStatuses },
                    startAt: { lte: now },
                    OR: [{ endAt: null }, { endAt: { gt: now } }],
                  },
                },
              },
            },
          },
          select: { id: true, code: true, fullName: true, phone: true, unit: true, currentShiftStatus: true },
          orderBy: { fullName: 'asc' },
        })
      : [];

    return {
      sos: {
        id: sos.id,
        status: sos.status,
        emergencyType: sos.emergencyType,
        description: sos.description,
        lotLocation: sos.lotLocation,
        lat: sos.lat,
        lng: sos.lng,
        createdAt: sos.createdAt,
        driver: sos.driver,
      },
      incidentVehicle: sos.vehicle,
      rescueOrder: sos.rescueDispatchOrder,
      candidateVehicles,
      candidateDrivers,
      serverTime: now,
    };
  }

  async dispatchSosRescue(id: number, dto: DispatchSosRescueDto, actor: OperationalActor) {
    const now = new Date();
    if (dto.plannedEndTime <= now) throw new BadRequestException('Thời gian dự kiến kết thúc phải sau thời điểm hiện tại.');

    await this.prisma.$transaction(async (tx) => {
      const sos = await tx.driverSosAlert.findUnique({
        where: { id },
        include: { vehicle: true, rescueDispatchOrder: { select: { id: true, code: true } } },
      });
      if (!sos) throw new NotFoundException(`Không tìm thấy SOS #${id}.`);
      this.assertSosAccess(actor, sos);
      if (sos.status === SosStatus.RESOLVED) throw new ConflictException('SOS đã được giải quyết.');
      if (sos.rescueDispatchOrder) throw new ConflictException(`SOS đã có lệnh cứu hộ ${sos.rescueDispatchOrder.code}.`);

      const [rescueVehicle, driver] = await Promise.all([
        tx.vehicle.findUnique({ where: { id: dto.rescueVehicleId } }),
        tx.user.findUnique({ where: { id: dto.driverId }, include: { driverProfile: true } }),
      ]);
      if (!rescueVehicle?.isRescueCapable) throw new BadRequestException('Phương tiện được chọn không phải xe cứu hộ đã được xác nhận.');
      if (rescueVehicle.id === sos.vehicleId) throw new BadRequestException('Xe cứu hộ phải khác xe đang phát SOS.');
      if (rescueVehicle.complexCode !== sos.vehicle.complexCode) throw new ForbiddenException('Xe cứu hộ không thuộc cùng Khu liên hợp với sự cố.');
      const readyVehicleStatuses: VehicleStatus[] = [VehicleStatus.CHO_PHAN_CONG, VehicleStatus.HOAT_DONG];
      if (!readyVehicleStatuses.includes(rescueVehicle.status)) {
        throw new ConflictException('Xe cứu hộ không ở trạng thái sẵn sàng điều phối.');
      }
      if (!driver || driver.role !== Role.DRIVER || !driver.isActive || driver.employmentStatus !== DriverEmploymentStatus.DANG_LAM_VIEC || !driver.driverProfile) {
        throw new BadRequestException('Tài xế cứu hộ không hợp lệ hoặc chưa có hồ sơ lái xe.');
      }
      if (driver.unit !== rescueVehicle.unit) throw new BadRequestException('Tài xế và xe cứu hộ phải thuộc cùng đơn vị điều phối.');
      if (!driver.driverProfile.licenseExpiryDate || driver.driverProfile.licenseExpiryDate < now || !driver.driverProfile.healthCheckExpiryDate || driver.driverProfile.healthCheckExpiryDate < now) {
        throw new BadRequestException('GPLX hoặc hạn khám sức khỏe của tài xế cứu hộ không còn hiệu lực.');
      }
      if (driver.currentShiftStatus !== DriverShiftStatus.SAN_SANG) throw new ConflictException('Tài xế đang bận hoặc không sẵn sàng nhận lệnh.');

      const activeStatuses = [WorkAssignmentStatus.ASSIGNED, WorkAssignmentStatus.ACCEPTED];
      const [busyVehicle, busyDriver] = await Promise.all([
        tx.workVehicleAssignment.findFirst({
          where: { vehicleId: rescueVehicle.id, status: { in: activeStatuses }, startAt: { lt: dto.plannedEndTime }, OR: [{ endAt: null }, { endAt: { gt: now } }] },
          select: { id: true },
        }),
        tx.workDriverAssignment.findFirst({
          where: { driverId: driver.id, status: { in: activeStatuses }, startAt: { lt: dto.plannedEndTime }, OR: [{ endAt: null }, { endAt: { gt: now } }] },
          select: { id: true },
        }),
      ]);
      if (busyVehicle) throw new ConflictException('Xe cứu hộ đã được phân cho nhiệm vụ khác trong khung giờ này.');
      if (busyDriver) throw new ConflictException('Tài xế đã được phân cho nhiệm vụ khác trong khung giờ này.');

      const code = `CH-SOS-${String(sos.id).padStart(6, '0')}`;
      const purpose = `Cứu hộ SOS ${sos.vehicle.plate || sos.vehicle.code}`;
      const order = await tx.dispatchOrder.create({
        data: {
          code,
          requesterId: actor.id,
          unit: sos.vehicle.unit,
          purpose,
          origin: rescueVehicle.currentLocationName || rescueVehicle.assignedUnitCode || 'Vị trí xe cứu hộ',
          destination: sos.lotLocation,
          sourceType: DispatchSourceType.MANUAL_EXCEPTION,
          operationDomain: VehicleOperationalDomain.SUPPORT,
          sosAlertId: sos.id,
          vehicleId: rescueVehicle.id,
          driverId: driver.id,
          departureTime: now,
          plannedEndTime: dto.plannedEndTime,
          approvedById: actor.id,
          assignedById: actor.id,
          submittedAt: now,
          approvedAt: now,
          assignedAt: now,
          status: DispatchStatus.ASSIGNED,
          notes: `[SOS #${sos.id}] ${sos.description}`,
        },
      });
      const workOrder = await tx.operationalWorkOrder.create({
        data: {
          type: WorkOrderType.DISPATCH,
          unit: sos.vehicle.unit,
          category: WorkOrderCategory.RESCUE,
          sourceType: DispatchSourceType.MANUAL_EXCEPTION,
          assignmentMode: WorkAssignmentMode.FIXED_ASSIGNMENT,
          status: WorkOrderStatus.ASSIGNED,
          plannedStartAt: now,
          plannedEndAt: dto.plannedEndTime,
          complexCode: sos.vehicle.complexCode,
          workLocationText: sos.lotLocation,
          workLat: sos.lat,
          workLng: sos.lng,
          jobName: purpose,
          jobDescription: sos.description,
          priority: WorkPriority.URGENT,
          dispatchOrderId: order.id,
          createdById: actor.id,
          approvedById: actor.id,
          submittedAt: now,
          approvedAt: now,
          vehicleAssignments: { create: { vehicleId: rescueVehicle.id, assignedById: actor.id, startAt: now, endAt: dto.plannedEndTime, reason: `Cứu hộ SOS #${sos.id}` } },
          driverAssignments: { create: { driverId: driver.id, assignedById: actor.id, startAt: now, endAt: dto.plannedEndTime, reason: `Cứu hộ SOS #${sos.id}` } },
          events: { create: { actorId: actor.id, action: 'SOS_RESCUE_ASSIGNED', newStatus: WorkOrderStatus.ASSIGNED, payload: { sosAlertId: sos.id, vehicleId: rescueVehicle.id, driverId: driver.id } } },
          kpiEvents: { create: { driverId: driver.id, type: DriverKpiEventType.ASSIGNED, payload: { sosAlertId: sos.id, priority: WorkPriority.URGENT } } },
        },
      });
      await tx.dispatchOrder.update({ where: { id: order.id }, data: { workOrderId: workOrder.id, scheduledStartAt: now, scheduledEndAt: dto.plannedEndTime, reportOpenAt: new Date(dto.plannedEndTime.getTime() - 60 * 60_000), reportDeadlineAt: new Date(dto.plannedEndTime.getTime() + 15 * 60_000) } });
      await Promise.all([
        tx.driverSosAlert.update({ where: { id: sos.id }, data: { status: SosStatus.DISPATCHED } }),
        tx.alertEvent.updateMany({
          where: { sourceType: 'DriverSosAlert', sourceId: String(sos.id), status: { in: [AlertStatus.OPEN, AlertStatus.IN_PROGRESS] } },
          data: { status: AlertStatus.IN_PROGRESS, handledById: actor.id, handledAt: now, targetUrl: `/gps/realtime?sosId=${sos.id}` },
        }),
        tx.operationalAuditLog.create({
          data: {
            entityType: OperationalEntityType.DISPATCH_ORDER,
            entityId: order.id,
            actorId: actor.id,
            action: 'SOS_RESCUE_ASSIGNED',
            newValue: { status: DispatchStatus.ASSIGNED, sosAlertId: sos.id, workOrderId: workOrder.id, vehicleId: rescueVehicle.id, driverId: driver.id },
            reason: sos.description,
          },
        }),
      ]);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return this.getSosRescueContext(id, actor);
  }

  async findAll(filter: WorkshopRequestFilterDto, actor: OperationalActor) {
    const { page = 1, limit = 20, search, type, status, assetType, vehicleId, implementId } = filter;
    const scope = this.unitWhere(actor);
    const where: Prisma.WorkshopRequestWhereInput = {
      type,
      status,
      vehicleId: vehicleId || (assetType === WorkshopAssetType.IMPLEMENT ? null : undefined),
      implementId: implementId || (assetType === WorkshopAssetType.VEHICLE ? null : undefined),
      AND: [
        scope,
        ...(search ? [{ OR: [
          { code: { contains: search } },
          { issueDescription: { contains: search } },
          { vehicle: { code: { contains: search } } },
          { vehicle: { plate: { contains: search } } },
          { implement: { code: { contains: search } } },
          { implement: { name: { contains: search } } },
        ] }] : []),
      ],
    };
    const [total, items] = await Promise.all([
      this.prisma.workshopRequest.count({ where }),
      this.prisma.workshopRequest.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        include: REQUEST_INCLUDE,
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      }),
    ]);
    return { items, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async findOne(id: number, actor?: OperationalActor) {
    const request = await this.prisma.workshopRequest.findFirst({
      where: { id, ...(actor ? this.unitWhere(actor) : {}) },
      include: REQUEST_INCLUDE,
    });
    if (!request) throw new NotFoundException(`Không tìm thấy yêu cầu xưởng #${id}.`);
    return request;
  }

  async detail(id: number, actor: OperationalActor) {
    const request = await this.findOne(id, actor);
    const history = await this.prisma.operationalAuditLog.findMany({ where: { entityType: OperationalEntityType.WORKSHOP_REQUEST, entityId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { actor: { select: { id: true, fullName: true, username: true } } } });
    return { ...request, history };
  }

  async findCandidates(filter: WorkshopCandidateFilterDto, actor: OperationalActor) {
    const { page = 1, limit = 20, search, type = WorkshopRequestType.REPAIR, assetType } = filter;
    const unit = scopedUnit(actor) || filter.unit;
    const open = { status: { notIn: TERMINAL_STATUSES } };
    if (type === WorkshopRequestType.INSPECTION) throw new BadRequestException('Lập phiếu kiểm định trực tiếp từ hồ sơ xe; không dùng hàng chờ bảo dưỡng.');
    if (type === WorkshopRequestType.REPAIR) {
      const vehicleWhere: Prisma.VehicleWhereInput = {
        ...(unit ? { unit } : {}),
        status: { not: VehicleStatus.BAO_DUONG },
        OR: [{ conditionStatus: 'Hư hỏng / Đang sửa chữa' }, { status: VehicleStatus.SUA_CHUA }],
        workshopRequests: { none: { type, ...open } },
        ...(search ? { AND: [{ OR: [{ code: { contains: search } }, { plate: { contains: search } }, { name: { contains: search } }, { assignedUnitCode: { contains: search } }] }] } : {}),
      };
      const implementWhere: Prisma.AgriculturalImplementWhereInput = {
        ...(unit ? { unit } : {}),
        status: VehicleStatus.SUA_CHUA,
        workshopRequests: { none: { type, ...open } },
        ...(search ? { AND: [{ OR: [{ code: { contains: search } }, { name: { contains: search } }, { gatheringLocation: { contains: search } }] }] } : {}),
      };
      const [facetVehicleCount, facetImplementCount] = await Promise.all([
        this.prisma.vehicle.count({ where: vehicleWhere }),
        this.prisma.agriculturalImplement.count({ where: implementWhere }),
      ]);
      const vehicleCount = assetType === WorkshopAssetType.IMPLEMENT ? 0 : facetVehicleCount;
      const implementCount = assetType === WorkshopAssetType.VEHICLE ? 0 : facetImplementCount;
      const offset = (page - 1) * limit;
      const vehicleTake = Math.max(0, Math.min(limit, vehicleCount - offset));
      const implementSkip = Math.max(0, offset - vehicleCount);
      const implementTake = Math.max(0, limit - vehicleTake);
      const [vehicles, implementsList] = await Promise.all([
        vehicleTake ? this.prisma.vehicle.findMany({
          where: vehicleWhere,
          skip: offset,
          take: vehicleTake,
          select: {
            id: true, code: true, plate: true, name: true, category: true, unit: true, assignedUnitCode: true,
            conditionStatus: true, status: true, currentLocationName: true, managerName: true, managerPhone: true,
            defaultDriver: { select: { id: true, fullName: true, phone: true } },
          },
          orderBy: { code: 'asc' },
        }) : [],
        implementTake ? this.prisma.agriculturalImplement.findMany({
          where: implementWhere,
          skip: implementSkip,
          take: implementTake,
          select: {
            id: true, code: true, name: true, category: true, unit: true, assignedUnitCode: true, status: true,
            gatheringLocation: true, managerName: true, managerPhone: true, standardPurpose: true, currentVehicleId: true,
          },
          orderBy: { code: 'asc' },
        }) : [],
      ]);
      const items = [
        ...vehicles.map((asset) => ({ assetType: WorkshopAssetType.VEHICLE, assetId: asset.id, type, asset, reason: asset.conditionStatus || 'Xe đang ở trạng thái sửa chữa' })),
        ...implementsList.map((asset) => ({ assetType: WorkshopAssetType.IMPLEMENT, assetId: asset.id, type, asset, reason: 'Thiết bị cần sửa chữa' })),
      ];
      const total = vehicleCount + implementCount;
      return {
        items,
        facets: { total: facetVehicleCount + facetImplementCount, vehicles: facetVehicleCount, implements: facetImplementCount },
        pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
      };
    }

    const candidates: Array<Record<string, unknown>> = [];
    {
      const occurrences = await this.prisma.maintenanceOccurrence.findMany({
        where: {
          status: { notIn: [MaintenanceOccurrenceStatus.COMPLETED, MaintenanceOccurrenceStatus.CANCELLED] },
          ...(assetType === WorkshopAssetType.VEHICLE ? { vehicleId: { not: null } } : assetType === WorkshopAssetType.IMPLEMENT ? { implementId: { not: null } } : {}),
          OR: [
            { alertTier: { in: [MaintenanceAlertTier.AMBER, MaintenanceAlertTier.RED] } },
            { status: { in: [MaintenanceOccurrenceStatus.DUE, MaintenanceOccurrenceStatus.OVERDUE] } },
          ],
          workshopRequests: { none: { type, ...open } },
          AND: [
            { OR: [{ vehicleId: { not: null } }, { implementId: { not: null }, standard: { status: 'ACTIVE' } }] },
            ...(unit ? [{ OR: [{ vehicle: { unit } }, { implement: { unit } }] }] : []),
            ...(search ? [{ OR: [{ vehicle: { code: { contains: search } } }, { vehicle: { plate: { contains: search } } }, { vehicle: { name: { contains: search } } }, { implement: { code: { contains: search } } }, { implement: { name: { contains: search } } }] }] : []),
          ],
        },
        include: { vehicle: { select: { id: true, code: true, plate: true, name: true, unit: true, status: true, alertTier: true, maintenanceHourStandardId: true, maintenanceKmStandardId: true } }, implement: { select: { id: true, code: true, name: true, unit: true, status: true } }, milestone: true, standard: true },
        orderBy: [{ alertTier: 'desc' }, { dueMeter: 'asc' }],
      });
      candidates.push(...occurrences.filter(item => !item.vehicle || [item.vehicle.maintenanceHourStandardId, item.vehicle.maintenanceKmStandardId].includes(item.standardId)).map((occurrence) => ({ assetType: occurrence.vehicleId ? WorkshopAssetType.VEHICLE : WorkshopAssetType.IMPLEMENT, assetId: occurrence.vehicleId || occurrence.implementId, occurrenceId: occurrence.id, type, asset: occurrence.vehicle || occurrence.implement, reason: `${occurrence.milestone.label || 'Kỳ BDC2'} · ${occurrence.progressPercent.toFixed(1)}%` })));
    }
    if (assetType !== WorkshopAssetType.VEHICLE) {
      const implementsList = await this.prisma.agriculturalImplement.findMany({
        where: {
          ...(unit ? { unit } : {}), status: VehicleStatus.BAO_DUONG,
          workshopRequests: { none: { type, ...open } },
          ...(search ? { AND: [{ OR: [{ code: { contains: search } }, { name: { contains: search } }] }] } : {}),
        },
        select: { id: true, code: true, name: true, unit: true, status: true },
        orderBy: { code: 'asc' },
      });
      candidates.push(...implementsList.map((asset) => ({ assetType: WorkshopAssetType.IMPLEMENT, assetId: asset.id, type, asset, reason: 'Thiết bị đang chờ bảo dưỡng' })));
    }
    const total = candidates.length;
    return { items: candidates.slice((page - 1) * limit, page * limit), facets: { total, vehicles: candidates.filter((item) => item.assetType === WorkshopAssetType.VEHICLE).length, implements: candidates.filter((item) => item.assetType === WorkshopAssetType.IMPLEMENT).length }, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async confirmCandidates(dto: ConfirmWorkshopCandidatesDto, actor: OperationalActor) {
    const created = [];
    const skipped = [];
    for (const candidate of dto.candidates) {
      try {
        const asset = candidate.assetType === WorkshopAssetType.VEHICLE
          ? await this.prisma.vehicle.findUnique({ where: { id: candidate.assetId }, select: { code: true, plate: true, name: true, conditionStatus: true, currentLocationName: true } })
          : await this.prisma.agriculturalImplement.findUnique({ where: { id: candidate.assetId }, select: { code: true, name: true, gatheringLocation: true } });
        if (!asset) throw new NotFoundException(`Không tìm thấy tài sản #${candidate.assetId}.`);
        created.push(await this.create({
          type: candidate.type,
          source: candidate.occurrenceId ? WorkshopRequestSource.MAINTENANCE_PLAN : WorkshopRequestSource.ASSET_CONDITION,
          vehicleId: candidate.assetType === WorkshopAssetType.VEHICLE ? candidate.assetId : undefined,
          implementId: candidate.assetType === WorkshopAssetType.IMPLEMENT ? candidate.assetId : undefined,
          maintenanceOccurrenceId: candidate.occurrenceId,
          incidentLocation: ('currentLocationName' in asset ? asset.currentLocationName : asset.gatheringLocation) || undefined,
          issueDescription: candidate.type === WorkshopRequestType.MAINTENANCE
            ? `Bảo dưỡng ${'plate' in asset && asset.plate ? asset.plate : asset.code} theo kế hoạch.`
            : String(('conditionStatus' in asset && asset.conditionStatus) || `Báo hỏng ${asset.code}`),
        }, actor));
      } catch (error) {
        if (error instanceof ConflictException) skipped.push({ ...candidate, reason: error.message });
        else throw error;
      }
    }
    return { created, skipped };
  }

  private assertEditableInFleet(code: string) {
    if (code?.startsWith('QLSC-')) throw new ForbiddenException('Cập nhật phiếu và biểu mẫu tại phần mềm Quản lý sửa chữa.');
  }

  async update(id: number, dto: UpdateWorkshopRequestDto, actor: OperationalActor) {
    const current = await this.findOne(id, actor);
    this.assertEditableInFleet(current.code);
    await this.prisma.$transaction(async (tx) => {
      if (current.vehicleId) await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${current.vehicleId} FOR UPDATE`;
      if (current.implementId) await tx.$queryRaw`SELECT id FROM agricultural_implements WHERE id = ${current.implementId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM workshop_requests WHERE id = ${id} FOR UPDATE`;
      const request = await tx.workshopRequest.findUnique({ where: { id, AND: [this.unitWhere(actor)] }, include: REQUEST_INCLUDE });
      if (!request) throw new NotFoundException('Không tìm thấy phiếu.');
      const route = dto.repairRoute || request.repairRoute;
      const status = dto.status || request.status;
      const resetting = status === WorkshopRequestStatus.CANCELLED || (request.status === WorkshopRequestStatus.CANCELLED && status === WorkshopRequestStatus.RECEIVED);
      if (actor.permissionGroup?.code === REPAIR_STAFF_GROUP &&
        (resetting || request.status === WorkshopRequestStatus.HANDED_OVER ||
          status === WorkshopRequestStatus.HANDED_OVER || status === WorkshopRequestStatus.COMPLETED)) {
        throw new ForbiddenException('Bàn giao, đóng hoặc hủy xử lý phiếu cần quyền xác nhận tương ứng.');
      }
      const { processedAt, ...values } = dto;
      validateWorkshopProgress(request, status, { ...request, ...values }, dto.explanationReason);
      validateProcessedAt(processedAt, request.createdAt, request.lastProcessedAt);
      if (!resetting) this.validateDates(dto.plannedStartAt ?? request.plannedStartAt, dto.plannedEndAt ?? request.plannedEndAt);
      if (!resetting) this.validateVendor(route, { vendorName: dto.vendorName ?? request.vendorName, vendorSentAt: dto.vendorSentAt ?? request.vendorSentAt, vendorExpectedReturnAt: dto.vendorExpectedReturnAt ?? request.vendorExpectedReturnAt });
      if (request.type === WorkshopRequestType.INSPECTION && route !== WorkshopRepairRoute.INTERNAL) throw new BadRequestException('Kiểm định không dùng phân luồng sửa chữa ngoài.');
      if (route !== WorkshopRepairRoute.INTERNAL && status === WorkshopRequestStatus.READY_FOR_ACCEPTANCE) {
        if (!(dto.vendorReturnedAt ?? request.vendorReturnedAt) || !request.documents.some(doc => doc.type === WorkshopDocumentType.BM03_VENDOR_FEEDBACK && doc.status === WorkshopDocumentStatus.COMPLETED)) throw new BadRequestException('Nhập ngày nhận lại và hoàn tất phản hồi nhà cung cấp trước nghiệm thu.');
      }
      const active = workshopProcessingStatuses.includes(status);
      const result = await tx.workshopRequest.update({ where: { id }, data: {
        ...values, status, lastProcessedAt: processedAt,
        checklistJson: dto.checklistJson as Prisma.InputJsonValue | undefined, partsJson: dto.partsJson as Prisma.InputJsonValue | undefined,
        startedAt: active && !request.startedAt ? processedAt : request.startedAt,
        readyForAcceptanceAt: status === WorkshopRequestStatus.READY_FOR_ACCEPTANCE && status !== request.status ? processedAt : request.readyForAcceptanceAt,
        handedOverAt: status === WorkshopRequestStatus.HANDED_OVER && status !== request.status ? processedAt : request.handedOverAt,
        completedAt: status === WorkshopRequestStatus.COMPLETED ? processedAt : request.completedAt,
        cancelledAt: status === WorkshopRequestStatus.CANCELLED ? processedAt : request.cancelledAt,
        completionHours: status === WorkshopRequestStatus.COMPLETED ? request.vehicle?.totalMachineHours ?? request.implement?.totalMachineHours : request.completionHours,
        completionKm: status === WorkshopRequestStatus.COMPLETED ? request.vehicle?.odoKm ?? request.implement?.odoKm : request.completionKm,
        ...(resetting ? { status: WorkshopRequestStatus.RECEIVED, repairRoute: WorkshopRepairRoute.INTERNAL, rootCause: null, resolution: null, plannedStartAt: null, plannedEndAt: null, startedAt: null, readyForAcceptanceAt: null, handedOverAt: null, completedAt: null, completionHours: null, completionKm: null, inspectionDate: null, inspectionExpiryDate: null, estimatedCostVnd: 0, actualCostVnd: 0, vendorName: null, vendorContact: null, vendorSentAt: null, vendorExpectedReturnAt: null, vendorReturnedAt: null, vendorNotes: null } : {}),
      } });
      if (resetting) await tx.workshopRequestDocument.updateMany({ where: { requestId: id }, data: { status: WorkshopDocumentStatus.NOT_STARTED, notes: null, documentNo: null, fileUrl: null } });
      if (resetting && request.maintenanceOccurrenceId) await tx.maintenanceOccurrence.update({ where: { id: request.maintenanceOccurrenceId }, data: { status: MaintenanceOccurrenceStatus.SCHEDULED } });
      if (!resetting && route !== WorkshopRepairRoute.INTERNAL) await tx.workshopRequestDocument.upsert({ where: { requestId_type: { requestId: id, type: WorkshopDocumentType.BM03_VENDOR_FEEDBACK } }, create: { requestId: id, type: WorkshopDocumentType.BM03_VENDOR_FEEDBACK }, update: {} });
      if (active && request.type !== WorkshopRequestType.INSPECTION) {
        if (request.vehicleId && !vehicleWorkRetired(request.vehicle)) await tx.vehicle.update({ where: { id: request.vehicleId }, data: { status: VehicleStatus.DANG_XU_LY_XUONG } });
        if (request.implementId && request.implement?.status !== VehicleStatus.TAM_DUNG) await tx.agriculturalImplement.update({ where: { id: request.implementId }, data: { status: VehicleStatus.DANG_XU_LY_XUONG } });
        if (request.maintenanceOccurrenceId) await tx.maintenanceOccurrence.update({ where: { id: request.maintenanceOccurrenceId }, data: { status: MaintenanceOccurrenceStatus.IN_SERVICE } });
      }
      if (resetting && request.type !== WorkshopRequestType.INSPECTION) {
        const assetWhere = request.vehicleId ? { vehicleId: request.vehicleId } : { implementId: request.implementId };
        const otherRequests = await tx.workshopRequest.findMany({
          where: { ...assetWhere, id: { not: id }, type: { not: WorkshopRequestType.INSPECTION }, status: { notIn: TERMINAL_STATUSES } },
          select: { status: true, type: true },
        });
        const status = otherRequests.some(other => workshopProcessingStatuses.includes(other.status)) ? VehicleStatus.DANG_XU_LY_XUONG
          : request.type === WorkshopRequestType.REPAIR || otherRequests.some(other => other.type === WorkshopRequestType.REPAIR) ? VehicleStatus.SUA_CHUA
          : VehicleStatus.BAO_DUONG;
        if (request.vehicleId && !vehicleWorkRetired(request.vehicle)) await tx.vehicle.update({ where: { id: request.vehicleId }, data: { status } });
        if (request.implementId && request.implement?.status !== VehicleStatus.TAM_DUNG) await tx.agriculturalImplement.update({ where: { id: request.implementId }, data: { status } });
      }
      if (status === WorkshopRequestStatus.COMPLETED) {
        if (request.type === WorkshopRequestType.INSPECTION) {
          if (!result.inspectionDate || !result.inspectionExpiryDate || result.inspectionExpiryDate <= result.inspectionDate) throw new BadRequestException('Phiếu kiểm định chưa có kết quả kỳ hạn hợp lệ.');
          await tx.vehicle.update({ where: { id: request.vehicleId }, data: { inspectionDate: result.inspectionDate, inspectionExpiryDate: result.inspectionExpiryDate, nextInspectionDate: null } });
        } else await this.releaseAsset(tx, request, processedAt, actor.id);
      }
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.WORKSHOP_REQUEST, entityId: id, actorId: actor.id, action: resetting ? 'RESET_TO_RECEIVED' : status === request.status ? 'UPDATE' : status, oldValue: resetting ? JSON.parse(JSON.stringify({ ...request, documents: request.documents })) : { status: request.status }, newValue: { status: result.status, processedAt: processedAt.toISOString(), rootCause: result.rootCause, resolution: result.resolution, cancellationReason: result.cancellationReason, inspectionDate: result.inspectionDate?.toISOString(), inspectionExpiryDate: result.inspectionExpiryDate?.toISOString() }, reason: resetting ? `${dto.explanationReason.trim()} · Lý do hủy: ${dto.cancellationReason?.trim() || request.cancellationReason || 'Tiếp nhận lại phiếu cũ'}` : dto.explanationReason.trim() } });
    });
    const result = await this.detail(id, actor);
    if (result.status === WorkshopRequestStatus.COMPLETED && result.maintenanceOccurrenceId) await this.alerts.resolveByDedupeKey(`MAINTENANCE:OCCURRENCE:${result.maintenanceOccurrenceId}`);
    return result;
  }

  private async releaseAsset(tx: Prisma.TransactionClient, request: Awaited<ReturnType<WorkshopService['findOne']>>, now: Date, actorId: number) {
    if (request.maintenanceOccurrenceId) {
      await tx.maintenanceOccurrence.update({ where: { id: request.maintenanceOccurrenceId }, data: { status: MaintenanceOccurrenceStatus.COMPLETED, completedAt: now, alertTier: MaintenanceAlertTier.GREEN, progressPercent: 100 } });
    }
    if (request.sosAlertId) await tx.driverSosAlert.update({ where: { id: request.sosAlertId }, data: { status: SosStatus.RESOLVED } });
    if (request.vehicleId) {
      const [{ repair, maintenance, hold, inWorkshop }, execution] = await Promise.all([
        vehicleWorkBlockers(tx, request.vehicleId, now),
        tx.workExecutionSegment.findFirst({ where: { vehicleId: request.vehicleId, endedAt: null } }),
      ]);
      const retired = vehicleWorkRetired(request.vehicle);
      const unresolvedDefect = request.type === WorkshopRequestType.MAINTENANCE && request.vehicle?.conditionStatus === 'Hư hỏng';
      const status = retired ? VehicleStatus.TAM_DUNG
        : inWorkshop ? VehicleStatus.DANG_XU_LY_XUONG
        : repair || unresolvedDefect ? VehicleStatus.SUA_CHUA : maintenance ? VehicleStatus.BAO_DUONG
        : hold ? VehicleStatus.TAM_DUNG : execution ? VehicleStatus.HOAT_DONG : VehicleStatus.CHO_PHAN_CONG;
      const pending = request.type === WorkshopRequestType.MAINTENANCE ? await tx.maintenanceOccurrence.findMany({
        where: { vehicleId: request.vehicleId, standardId: { in: [request.vehicle?.maintenanceHourStandardId, request.vehicle?.maintenanceKmStandardId].filter((id): id is number => id != null) }, status: { notIn: [MaintenanceOccurrenceStatus.COMPLETED, MaintenanceOccurrenceStatus.CANCELLED] } }, select: { alertTier: true },
      }) : [];
      const tier = pending.some(item => item.alertTier === MaintenanceAlertTier.RED) ? MaintenanceAlertTier.RED
        : pending.some(item => item.alertTier === MaintenanceAlertTier.AMBER) ? MaintenanceAlertTier.AMBER : MaintenanceAlertTier.GREEN;
      await tx.vehicle.update({ where: { id: request.vehicleId }, data: {
        status,
        conditionStatus: unresolvedDefect ? 'Hư hỏng' : repair ? 'Hư hỏng / Đang sửa chữa' : maintenance ? 'Đang bảo dưỡng' : 'Bình thường',
        ...(request.type === WorkshopRequestType.MAINTENANCE ? { alertTier: tier, ...(!request.maintenanceOccurrence || request.maintenanceOccurrence.standard.metric === MaintenanceMetric.ENGINE_HOUR ? { hoursSinceLastService: 0 } : {}) } : {}),
      } });
      await stopDailyVehicleWork(tx, request.vehicleId, actorId, new Date(), 'Hoàn tất bàn giao Xe/MMTB từ xưởng');
    }
    if (request.implementId) {
      const others = await tx.workshopRequest.findMany({ where: { id: { not: request.id }, type: { not: WorkshopRequestType.INSPECTION }, implementId: request.implementId, status: { notIn: TERMINAL_STATUSES } }, select: { type: true, status: true } });
      await tx.agriculturalImplement.update({ where: { id: request.implementId }, data: {
        status: request.implement?.status === VehicleStatus.TAM_DUNG ? VehicleStatus.TAM_DUNG
          : others.some(other => workshopProcessingStatuses.includes(other.status)) ? VehicleStatus.DANG_XU_LY_XUONG
          : others.some(other => other.type === WorkshopRequestType.REPAIR) ? VehicleStatus.SUA_CHUA
          : others.length ? VehicleStatus.BAO_DUONG : VehicleStatus.CHO_PHAN_CONG,
      } });
    }
  }

  async updateDocument(id: number, type: WorkshopDocumentType, dto: UpdateWorkshopDocumentDto, actor: OperationalActor) {
    const current = await this.findOne(id, actor);
    this.assertEditableInFleet(current.code);
    const repairStaff = actor.permissionGroup?.code === REPAIR_STAFF_GROUP;
    if (repairStaff && type === WorkshopDocumentType.BM12_ACCEPTANCE)
      throw new ForbiddenException('Biểu mẫu nghiệm thu cần quyền xác nhận.');
    return this.prisma.$transaction(async tx => {
      if (repairStaff && current.vehicleId) await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${current.vehicleId} FOR UPDATE`;
      if (repairStaff && current.implementId) await tx.$queryRaw`SELECT id FROM agricultural_implements WHERE id = ${current.implementId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM workshop_requests WHERE id = ${id} FOR UPDATE`;
      const request = await tx.workshopRequest.findUnique({ where: { id, AND: [this.unitWhere(actor)] }, include: REQUEST_INCLUDE });
      if (!request || TERMINAL_STATUSES.includes(request.status)) throw new BadRequestException('Phiếu đã đóng; không được sửa biểu mẫu.');
      if (!this.documentTypes(request.type, request.repairRoute).includes(type)) throw new BadRequestException('Biểu mẫu không thuộc loại phiếu này.');
      validateProcessedAt(dto.processedAt, request.createdAt, request.lastProcessedAt);
      if (!dto.notes?.trim()) throw new BadRequestException('Nhập nội dung biểu mẫu trước khi lưu.');
      const { processedAt, ...values } = dto;
      const before = request.documents.find(doc => doc.type === type);
      const result = await tx.workshopRequestDocument.upsert({ where: { requestId_type: { requestId: id, type } }, create: { requestId: id, type, ...values }, update: values });
      await tx.workshopRequest.update({ where: { id }, data: { lastProcessedAt: processedAt } });
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.WORKSHOP_REQUEST, entityId: id, actorId: actor.id, action: 'DOCUMENT', oldValue: { type, status: before?.status, notes: before?.notes, documentNo: before?.documentNo }, newValue: { type, status: result.status, notes: result.notes, documentNo: result.documentNo, processedAt: processedAt.toISOString() }, reason: `Ghi nhận biểu mẫu ${type}` } });
      return result;
    });
  }

  async summary(actor: OperationalActor) {
    const where = this.unitWhere(actor);
    const [groups, repairCandidates, maintenanceCandidates] = await Promise.all([
      this.prisma.workshopRequest.groupBy({ by: ['type', 'status'], where, _count: { _all: true } }),
      this.findCandidates({ type: WorkshopRequestType.REPAIR, page: 1, limit: 1 }, actor),
      this.findCandidates({ type: WorkshopRequestType.MAINTENANCE, page: 1, limit: 1 }, actor),
    ]);
    return {
      groups,
      candidates: { repair: repairCandidates.pagination.total, maintenance: maintenanceCandidates.pagination.total },
    };
  }
}
