import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AlertCategory,
  AlertSeverity,
  AlertStatus,
  MaintenanceAlertTier,
  MaintenanceMetric,
  MaintenanceOccurrenceStatus,
  MaintenanceStandardStatus,
  MaintenanceStatus,
  OperationalEntityType,
  Prisma,
  Role,
  VehicleStatus,
  WorkshopRequestSource,
  WorkshopRequestStatus,
  WorkshopRequestType,
} from '@prisma/client';
import { AlertsService } from '../alerts/alerts.service';
import { schedulingPolicyForUnit } from '../common/utils/scheduling-policy';
import { hasGlobalOperationalAccess, OperationalActor, scopedUnit } from '../common/utils/operational-access';
import { PrismaService } from '../prisma/prisma.service';
import { calculateOccurrenceState, currentCycleIndex, ENGINE_HOUR_MILESTONES, ODOMETER_KM_MILESTONES } from './maintenance-calculator';
import { CompleteMaintenanceDto } from './dto/complete-maintenance.dto';
import { CreateMaintenanceDto } from './dto/create-maintenance.dto';
import { CreateMaintenanceStandardDto, UpdateMaintenanceStandardDto } from './dto/maintenance-standard.dto';
import { CreateOwedPartDto } from './dto/create-owed-part.dto';
import { MaintenanceFilterDto } from './dto/maintenance-filter.dto';
import { SubmitBdc1Dto } from './dto/submit-bdc1.dto';
import { WorkshopService } from '../workshop/workshop.service';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { entryComplexes } from '../permissions/entry-scope';
import { receivedLoanProfileScope } from '../vehicles/fleet-profile-history-access';
import { VehicleMaintenanceStandardsDto } from './dto/vehicle-maintenance-standards.dto';
import { ImplementMaintenanceMeterDto } from './dto/implement-maintenance-meter.dto';

const DEFAULT_BDC1_CHECKLIST = {
  clean_vehicle: false,
  inspect_general_condition: false,
  lubricate_required_points: false,
  tighten_bolts: false,
};
const PROFILE_MAINTENANCE_CONFIRMED = 'VEHICLE_MAINTENANCE_CONFIRMED';
const terminalOccurrences: MaintenanceOccurrenceStatus[] = ['COMPLETED', 'CANCELLED'];
type ProfileMaintenanceConfirmation = { actorId: number; completedAt: Date; reason: string };

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
    private readonly workshop: WorkshopService,
  ) {}

  private assertRecordAccess(actor: OperationalActor, vehicleUnit: string) {
    const allowedRole = actor.role === Role.SUPER_ADMIN || actor.role === Role.WORKSHOP_MANAGER || actor.role === Role.FARM_MANAGER;
    if (!allowedRole) throw new ForbiddenException('Chỉ TT BTSC hoặc Quản đốc được lập và hoàn tất hồ sơ bảo dưỡng.');
    if (actor.role === Role.FARM_MANAGER && actor.unit !== vehicleUnit) {
      throw new ForbiddenException('Không được thao tác hồ sơ bảo dưỡng ngoài phạm vi đơn vị.');
    }
  }

  getStandardTemplates() {
    return {
      ENGINE_HOUR: [...ENGINE_HOUR_MILESTONES],
      ODOMETER_KM: [...ODOMETER_KM_MILESTONES],
      defaults: { warningPercent: 80, explanationPercent: 110, repeatAfterMax: true },
      bdc1Checklist: DEFAULT_BDC1_CHECKLIST,
    };
  }

  listStandards() {
    return this.prisma.maintenanceStandard.findMany({
      where: { vehicleTypeId: null },
      include: { milestones: { orderBy: { sequence: 'asc' } }, updatedBy: { select: { id: true, fullName: true } }, createdBy: { select: { fullName: true } } },
      orderBy: [{ metric: 'asc' }, { seriesCode: 'asc' }, { version: 'desc' }],
    });
  }

  async createStandard(dto: CreateMaintenanceStandardDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ quản trị viên hoặc nhân sự điều hành được cấu hình định mức bảo dưỡng.');
    if (!dto.code.trim() || !dto.name.trim()) throw new BadRequestException('Mã và tên bộ quy định là bắt buộc.');
    const ordered = [...dto.milestones].sort((a, b) => a.meterValue - b.meterValue);
    if (!ordered.length || ordered.some(item => !Number.isFinite(item.meterValue) || item.meterValue <= 0) || new Set(ordered.map(item => item.meterValue)).size !== ordered.length) throw new BadRequestException('Các mốc phải là số dương, không trùng nhau.');
    return this.prisma.$transaction(async db => {
      const source = dto.sourceStandardId ? await db.maintenanceStandard.findUnique({ where: { id: dto.sourceStandardId } }) : null;
      if (dto.sourceStandardId && (!source || source.vehicleTypeId !== null)) throw new NotFoundException('Không tìm thấy bộ quy định nguồn.');
      if (source && source.metric !== dto.metric) throw new BadRequestException('Phiên bản mới phải giữ cách tính của bộ nguồn.');
      const seriesCode = source?.seriesCode || dto.code.trim();
      const latest = await db.maintenanceStandard.aggregate({ where: { seriesCode }, _max: { version: true } });
      if (!source && latest._max.version) throw new BadRequestException('Mã bộ đã tồn tại; chọn tạo phiên bản từ bộ đã lưu.');
      return db.maintenanceStandard.create({
        data: {
          code: dto.code.trim(), name: dto.name.trim(), seriesCode, vehicleTypeId: null,
          metric: dto.metric, version: (latest._max.version || 0) + 1,
          warningPercent: dto.warningPercent ?? 80, explanationPercent: dto.explanationPercent ?? 110,
          repeatAfterMax: dto.repeatAfterMax ?? true,
          bdc1ChecklistJson: dto.bdc1ChecklistJson as Prisma.InputJsonValue | undefined,
          createdById: actor.id, updatedById: actor.id,
          milestones: { create: ordered.map((item, index) => ({ sequence: index + 1, meterValue: item.meterValue, label: item.label, checklistTemplateJson: item.checklistTemplateJson as Prisma.InputJsonValue | undefined })) },
        },
        include: { milestones: { orderBy: { sequence: 'asc' } } },
      });
    });
  }

  async updateStandard(id: number, dto: UpdateMaintenanceStandardDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ quản trị viên được cấu hình định mức bảo dưỡng.');
    const standard = await this.prisma.maintenanceStandard.findUnique({ where: { id }, include: { milestones: true } });
    if (!standard) throw new NotFoundException(`Không tìm thấy định mức #${id}.`);
    if (standard.status !== MaintenanceStandardStatus.DRAFT) {
      throw new BadRequestException('Không sửa trực tiếp phiên bản đang áp dụng. Hãy tạo phiên bản mới để giữ lịch sử.');
    }
    if (standard.vehicleTypeId !== null) throw new BadRequestException('Bộ theo loại xe đã được lưu vào lịch sử.');
    if (dto.metric && dto.metric !== standard.metric) throw new BadRequestException('Không được đổi cách tính của một bộ quy định.');
    if ((dto.code !== undefined && !dto.code.trim()) || (dto.name !== undefined && !dto.name.trim())) throw new BadRequestException('Mã và tên bộ quy định là bắt buộc.');
    return this.prisma.$transaction(async (tx) => {
      if (dto.milestones) {
        const ordered = [...dto.milestones].sort((a, b) => a.meterValue - b.meterValue);
        if (new Set(ordered.map((item) => item.meterValue)).size !== ordered.length) throw new BadRequestException('Các mốc bảo dưỡng không được trùng nhau.');
        await tx.maintenanceMilestone.deleteMany({ where: { standardId: id } });
        await tx.maintenanceMilestone.createMany({ data: ordered.map((item, index) => ({
          standardId: id, sequence: index + 1, meterValue: item.meterValue, label: item.label,
          checklistTemplateJson: item.checklistTemplateJson as Prisma.InputJsonValue | undefined,
        })) });
      }
      return tx.maintenanceStandard.update({
        where: { id },
        data: {
          code: dto.code,
          name: dto.name,
          metric: dto.metric,
          warningPercent: dto.warningPercent,
          explanationPercent: dto.explanationPercent,
          repeatAfterMax: dto.repeatAfterMax,
          bdc1ChecklistJson: dto.bdc1ChecklistJson as Prisma.InputJsonValue | undefined,
          updatedById: actor.id,
        },
        include: { milestones: { orderBy: { sequence: 'asc' } }, vehicleType: true },
      });
    });
  }

  async activateStandard(id: number, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ quản trị viên được kích hoạt định mức bảo dưỡng.');
    const standard = await this.prisma.maintenanceStandard.findUnique({ where: { id }, include: { milestones: true } });
    if (!standard) throw new NotFoundException(`Không tìm thấy định mức #${id}.`);
    if (!standard.milestones.length) throw new BadRequestException('Định mức phải có ít nhất một mốc bảo dưỡng.');
    if (standard.vehicleTypeId !== null) throw new BadRequestException('Bộ theo loại xe đã được lưu vào lịch sử.');
    return this.prisma.maintenanceStandard.update({
      where: { id }, data: { status: MaintenanceStandardStatus.ACTIVE, activatedAt: new Date(), updatedById: actor.id },
      include: { milestones: { orderBy: { sequence: 'asc' } } },
    });
  }

  async appliedStandards(vehicleTypeId?: number | null) {
    const standards = await this.prisma.maintenanceStandard.findMany({
      where: { status: MaintenanceStandardStatus.ACTIVE, OR: [{ isDefault: true }, ...(vehicleTypeId ? [{ vehicleTypeId }] : [])] },
      include: { milestones: { where: { active: true }, orderBy: { meterValue: 'asc' } } },
      orderBy: { version: 'desc' },
    });
    return [MaintenanceMetric.ENGINE_HOUR, MaintenanceMetric.ODOMETER_KM].flatMap((metric) => {
      const matches = standards.filter((item) => item.metric === metric && item.milestones.length);
      const selected = matches.find((item) => item.vehicleTypeId === vehicleTypeId) || matches.find((item) => item.isDefault);
      return selected ? [selected] : [];
    });
  }

  async deactivateStandard(id: number, actor: OperationalActor) {
    const item = await this.prisma.maintenanceStandard.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Không tìm thấy định mức bảo dưỡng.');
    return this.prisma.maintenanceStandard.update({ where: { id }, data: { status: MaintenanceStandardStatus.INACTIVE, updatedById: actor.id } });
  }

  async removeStandard(id: number) {
    const item = await this.prisma.maintenanceStandard.findUnique({ where: { id }, include: { _count: { select: { occurrences: true, hourVehicles: true, kmVehicles: true } } } });
    if (!item) throw new NotFoundException('Không tìm thấy định mức bảo dưỡng.');
    if (item.status === MaintenanceStandardStatus.ACTIVE || item._count.occurrences || item._count.hourVehicles || item._count.kmVehicles) throw new BadRequestException('Định mức đang áp dụng hoặc đã có lịch sử. Hãy ngưng hoạt động.');
    return this.prisma.maintenanceStandard.delete({ where: { id } });
  }

  private async assertVehicleAccess(vehicleId: number, actor: OperationalActor, profileRead = false) {
    const units = hasGlobalOperationalAccess(actor) || actor.role === Role.DRIVER ? [] : await scopedManagementUnitIds(this.prisma, actor) ?? [];
    const scope: Prisma.VehicleWhereInput = hasGlobalOperationalAccess(actor) ? {}
      : actor.role === Role.DRIVER ? { OR: [{ defaultDriverId: actor.id }, { secondaryDriverId: actor.id }, { assignedUsers: { some: { id: actor.id } } }] }
      : { OR: [{ managementUnitId: { in: units } },
        ...(profileRead && actor.permissionGroupId ? [{ managementUnitId: null, complexCode: { in: await entryComplexes(this.prisma, actor) } }, ...receivedLoanProfileScope(actor, units)] : [])] };
    if (!await this.prisma.vehicle.findFirst({ where: { id: vehicleId, ...scope }, select: { id: true } })) throw new NotFoundException('Không tìm thấy xe trong phạm vi được phân quyền.');
  }

  async assignedStandards(vehicleId: number, db: Prisma.TransactionClient = this.prisma) {
    const vehicle = await db.vehicle.findUnique({ where: { id: vehicleId }, include: {
      maintenanceHourStandard: { include: { milestones: { where: { active: true }, orderBy: { meterValue: 'asc' } } } },
      maintenanceKmStandard: { include: { milestones: { where: { active: true }, orderBy: { meterValue: 'asc' } } } },
    } });
    if (!vehicle) throw new NotFoundException('Không tìm thấy xe.');
    const standards = [vehicle.maintenanceHourStandard, vehicle.maintenanceKmStandard].filter((item): item is NonNullable<typeof item> => !!item);
    return { vehicle, standards };
  }

  async setVehicleStandards(vehicleId: number, dto: VehicleMaintenanceStandardsDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.DISPATCHER && actor.role !== Role.FARM_MANAGER) throw new ForbiddenException('Không có quyền chỉnh cấu hình xe.');
    await this.assertVehicleAccess(vehicleId, actor);
    const cancelled = await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${vehicleId} FOR UPDATE`;
      const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: vehicleId } });
      for (const [id, previous, metric] of [[dto.hourStandardId, vehicle.maintenanceHourStandardId, MaintenanceMetric.ENGINE_HOUR], [dto.kmStandardId, vehicle.maintenanceKmStandardId, MaintenanceMetric.ODOMETER_KM]] as const) {
        if (id === null) continue;
        const standard = await tx.maintenanceStandard.findUnique({ where: { id } });
        if (!standard || standard.vehicleTypeId !== null || standard.metric !== metric || (id !== previous && standard.status !== MaintenanceStandardStatus.ACTIVE) || standard.status === MaintenanceStandardStatus.DRAFT) throw new BadRequestException('Chọn đúng một bộ đang hoạt động cho mỗi cách tính giờ/km.');
      }
      const oldValue = { hourStandardId: vehicle.maintenanceHourStandardId, kmStandardId: vehicle.maintenanceKmStandardId };
      if (dto.hourStandardId === oldValue.hourStandardId && dto.kmStandardId === oldValue.kmStandardId) return [];
      const selectedIds = [dto.hourStandardId, dto.kmStandardId].filter((id): id is number => id !== null);
      const unused = await tx.maintenanceOccurrence.findMany({ where: { vehicleId, standardId: { notIn: selectedIds }, status: { notIn: [MaintenanceOccurrenceStatus.COMPLETED, MaintenanceOccurrenceStatus.CANCELLED] }, records: { none: {} }, workshopRequests: { none: {} } }, select: { id: true } });
      await tx.maintenanceOccurrence.updateMany({ where: { id: { in: unused.map(item => item.id) } }, data: { status: MaintenanceOccurrenceStatus.CANCELLED, alertTier: MaintenanceAlertTier.GREEN, pausedBySelection: true } });
      await tx.vehicle.update({ where: { id: vehicleId }, data: {
        maintenanceHourStandardId: dto.hourStandardId, maintenanceKmStandardId: dto.kmStandardId,
        ...(dto.hourStandardId !== oldValue.hourStandardId ? { maintenanceHourStartMeter: dto.hourStandardId === null ? null : vehicle.totalMachineHours } : {}),
        ...(dto.kmStandardId !== oldValue.kmStandardId ? { maintenanceKmStartMeter: dto.kmStandardId === null ? null : vehicle.odoKm } : {}),
      } });
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.MAINTENANCE, entityId: vehicleId, actorId: actor.id, action: 'VEHICLE_STANDARDS_CHANGED', oldValue, newValue: { hourStandardId: dto.hourStandardId, kmStandardId: dto.kmStandardId } } });
      return unused;
    });
    for (const occurrence of cancelled) await this.alerts.resolveByDedupeKey(`MAINTENANCE:OCCURRENCE:${occurrence.id}`);
    return this.getVehicleMaintenanceSummary(vehicleId, actor);
  }

  async refreshVehicleOccurrences(vehicleId: number) {
    return this.prisma.$transaction(async db => {
      await db.$queryRaw`SELECT id FROM vehicles WHERE id = ${vehicleId} FOR UPDATE`;
      return this.syncVehicleOccurrences(db, vehicleId);
    }, { timeout: 15000 });
  }

  async confirmDueOnProfileRelease(db: Prisma.TransactionClient, vehicleId: number, actorId: number, completedAt: Date, reason: string) {
    return this.syncVehicleOccurrences(db, vehicleId, { actorId, completedAt, reason });
  }

  private async syncVehicleOccurrences(db: Prisma.TransactionClient, vehicleId: number, confirmation?: ProfileMaintenanceConfirmation) {
    const { vehicle, standards } = await this.assignedStandards(vehicleId, db);
    if (!standards.length) {
      await db.vehicle.update({ where: { id: vehicleId }, data: { alertTier: MaintenanceAlertTier.GREEN } });
      return { mode: 'UNCONFIGURED', alertTier: MaintenanceAlertTier.GREEN, standards, occurrences: [] };
    }
    return this.refreshAssetOccurrences({ ...vehicle, vehicleId, implementId: undefined }, standards, db, confirmation);
  }

  async refreshImplementOccurrences(implementId: number) {
    const implement = await this.prisma.agriculturalImplement.findUnique({ where: { id: implementId } });
    if (!implement) throw new NotFoundException(`Không tìm thấy nông cụ #${implementId}.`);
    return this.refreshAssetOccurrences({ ...implement, vehicleId: undefined, implementId }, await this.appliedStandards());
  }

  async updateImplementMeters(implementId: number, dto: ImplementMaintenanceMeterDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ quản trị viên được cập nhật bộ đếm nông cụ.');
    if (dto.totalMachineHours === undefined && dto.odoKm === undefined) throw new BadRequestException('Nhập ít nhất một chỉ số thực tế.');
    if ([dto.totalMachineHours, dto.odoKm].some((value) => value !== undefined && (value === null || !Number.isFinite(value) || value < 0))) throw new BadRequestException('Chỉ số phải là số không âm.');
    const implement = await this.prisma.agriculturalImplement.findUnique({ where: { id: implementId } });
    if (!implement) throw new NotFoundException('Không tìm thấy nông cụ.');
    if ((dto.totalMachineHours !== undefined && implement.totalMachineHours !== null && dto.totalMachineHours < implement.totalMachineHours) || (dto.odoKm !== undefined && implement.odoKm !== null && dto.odoKm < implement.odoKm)) throw new BadRequestException('Bộ đếm tích lũy không được giảm.');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.agriculturalImplement.updateMany({ where: { id: implementId, totalMachineHours: implement.totalMachineHours, odoKm: implement.odoKm }, data: dto });
      if (!changed.count) throw new BadRequestException('Chỉ số đã được cập nhật bởi người khác. Vui lòng tải lại.');
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.MAINTENANCE, entityId: implementId, actorId: actor.id, action: 'IMPLEMENT_METERS_UPDATED', oldValue: { assetType: 'IMPLEMENT', totalMachineHours: implement.totalMachineHours, odoKm: implement.odoKm }, newValue: { assetType: 'IMPLEMENT', ...dto } } });
    });
    return this.refreshImplementOccurrences(implementId);
  }

  async getPolicyCoverage() {
    const [defaults, vehicles, equipmentCount, pendingMeters, hourVehicles, kmVehicles] = await Promise.all([
      this.appliedStandards(), this.prisma.vehicle.count(), this.prisma.agriculturalImplement.count(),
      this.prisma.agriculturalImplement.count({ where: { OR: [{ totalMachineHours: null }, { odoKm: null }] } }),
      this.prisma.vehicle.count({ where: { maintenanceHourStandardId: { not: null } } }),
      this.prisma.vehicle.count({ where: { maintenanceKmStandardId: { not: null } } }),
    ]);
    return { defaults, vehicles, implements: equipmentCount, pendingMeters, hourVehicles, kmVehicles };
  }

  private async refreshAssetOccurrences(
    asset: { vehicleId?: number; implementId?: number; code: string; plate?: string | null; unit: string; complexCode?: string; totalMachineHours: number | null; odoKm: number | null; maintenanceHourStartMeter?: number | null; maintenanceKmStartMeter?: number | null },
    standards: Awaited<ReturnType<MaintenanceService['appliedStandards']>>,
    db: Prisma.TransactionClient = this.prisma,
    confirmation?: ProfileMaintenanceConfirmation,
  ) {
    const { vehicleId, implementId } = asset;
    const occurrences = [];
    const confirmed = [] as Array<{ id: number; metric: MaintenanceMetric; dueMeter: number }>;
    for (const standard of standards) {
    const currentMeter = standard.metric === MaintenanceMetric.ENGINE_HOUR ? asset.totalMachineHours : asset.odoKm;
    if (currentMeter === null || currentMeter === undefined) continue;
    const startMeter = standard.metric === MaintenanceMetric.ENGINE_HOUR ? asset.maintenanceHourStartMeter : asset.maintenanceKmStartMeter;
    const maximum = standard.milestones[standard.milestones.length - 1].meterValue;
    const cycleIndex = standard.repeatAfterMax ? Math.max(currentCycleIndex(currentMeter, maximum), Math.floor((startMeter ?? 0) / maximum)) : 0;
    const outstanding = await db.maintenanceOccurrence.findMany({ where: { vehicleId: vehicleId ?? null, implementId: implementId ?? null, standardId: standard.id, status: { notIn: terminalOccurrences } }, select: { cycleIndex: true } });
    // Do not invent missed maintenance for cycles before policy enrollment.
    for (const cycle of new Set([cycleIndex, ...outstanding.map((item) => item.cycleIndex)])) {
    const cycleBase = cycle * maximum;
    for (let index = 0; index < standard.milestones.length; index += 1) {
      const milestone = standard.milestones[index];
      const previousDueMeter = Math.max(startMeter ?? 0, cycleBase + (index === 0 ? 0 : standard.milestones[index - 1].meterValue));
      const dueMeter = cycleBase + milestone.meterValue;
      // A new selection starts at the current reading; prior milestones remain historical.
      if (startMeter != null && dueMeter <= startMeter) continue;
      const state = calculateOccurrenceState(currentMeter, previousDueMeter, dueMeter, standard.warningPercent, standard.explanationPercent);
      const where: Prisma.MaintenanceOccurrenceWhereUniqueInput = vehicleId
        ? { vehicleId_milestoneId_cycleIndex: { vehicleId, milestoneId: milestone.id, cycleIndex: cycle } }
        : { implementId_milestoneId_cycleIndex: { implementId: implementId!, milestoneId: milestone.id, cycleIndex: cycle } };
      const existing = await db.maintenanceOccurrence.findUnique({ where });
      const resumeSelection = existing?.pausedBySelection && existing.status === MaintenanceOccurrenceStatus.CANCELLED;
      const closed = existing && !resumeSelection && terminalOccurrences.includes(existing.status);
      const completedAt = !closed && state.alertTier === MaintenanceAlertTier.RED ? confirmation?.completedAt : undefined;
      const savedState = completedAt ? { ...state, status: MaintenanceOccurrenceStatus.COMPLETED, alertTier: MaintenanceAlertTier.GREEN, progressPercent: 100, completedAt } : state;
      const occurrence = closed
        ? existing
        : await db.maintenanceOccurrence.upsert({
            where,
            create: { vehicleId, implementId, standardId: standard.id, milestoneId: milestone.id, cycleIndex: cycle, previousDueMeter, dueMeter, ...savedState },
            update: { previousDueMeter, dueMeter, ...savedState, pausedBySelection: false, status: !completedAt && existing && !resumeSelection && (existing.status === 'SCHEDULED' || existing.status === 'IN_SERVICE') ? existing.status : savedState.status },
          });
      occurrences.push({ ...occurrence, milestone });
      const dedupeKey = `MAINTENANCE:OCCURRENCE:${occurrence.id}`;
      if (completedAt) confirmed.push({ id: occurrence.id, metric: standard.metric, dueMeter });
      if (!closed && !completedAt && state.alertTier !== MaintenanceAlertTier.GREEN) {
        const unitLabel = standard.metric === MaintenanceMetric.ENGINE_HOUR ? 'giờ' : 'km';
        await this.alerts.emit({
          ruleCode: 'MAINTENANCE_BDC2_DUE', dedupeKey, sourceType: 'MaintenanceOccurrence', sourceId: String(occurrence.id),
          category: AlertCategory.MAINTENANCE, alertType: state.explanationRequired ? 'BDC2_OVER_110_PERCENT' : 'BDC2_DUE',
          severity: state.alertTier === MaintenanceAlertTier.RED ? AlertSeverity.CRITICAL : AlertSeverity.WARNING,
          title: state.alertTier === MaintenanceAlertTier.RED ? `Đến hạn BDC2 ${milestone.label || milestone.meterValue}` : `Sắp đến BDC2 ${milestone.label || milestone.meterValue}`,
          message: `${asset.plate || asset.code}: ${currentMeter.toLocaleString('vi-VN')} / ${dueMeter.toLocaleString('vi-VN')} ${unitLabel} (${state.progressPercent}%).${state.explanationRequired ? ' Bắt buộc lập biên bản giải trình.' : ''}`,
          metricValue: currentMeter, thresholdValue: dueMeter, metricUnit: unitLabel,
          targetUrl: `/xuong-btsc/ke-hoach?occurrenceId=${occurrence.id}`, vehicleId, implementId,
          unit: asset.unit, complexCode: asset.complexCode,
          metadataJson: { occurrenceId: occurrence.id, progressPercent: state.progressPercent, explanationRequired: state.explanationRequired },
        }, db);
      } else {
        await this.alerts.resolveByDedupeKey(dedupeKey, db);
      }
    }
    }
    }
    const pending = occurrences.filter(item => !terminalOccurrences.includes(item.status));
    const alertTier = pending.some((item) => item.alertTier === MaintenanceAlertTier.RED)
      ? MaintenanceAlertTier.RED
      : pending.some((item) => item.alertTier === MaintenanceAlertTier.AMBER) ? MaintenanceAlertTier.AMBER : MaintenanceAlertTier.GREEN;
    if (vehicleId) {
      const confirmedHours = confirmed.some(item => item.metric === MaintenanceMetric.ENGINE_HOUR);
      await db.vehicle.update({ where: { id: vehicleId }, data: { alertTier, ...(confirmedHours ? { hoursSinceLastService: 0 } : {}) } });
      if (confirmation && confirmed.length) {
        await db.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: vehicleId, action: PROFILE_MAINTENANCE_CONFIRMED,
          actorId: confirmation.actorId, createdAt: confirmation.completedAt, reason: confirmation.reason,
          newValue: { occurrences: confirmed, totalMachineHours: asset.totalMachineHours, odoKm: asset.odoKm } } });
      }
    }
    return { mode: 'STANDARD', alertTier, standard: standards[0], standards, occurrences };
  }

  async createRecord(dto: CreateMaintenanceDto, actor: OperationalActor) {
    if (dto.issueDescription !== undefined && !dto.issueDescription.trim()) throw new BadRequestException('Nhập nội dung tiếp nhận bảo dưỡng.');
    if ((!dto.vehicleId && !dto.implementId) || (dto.vehicleId && dto.implementId)) throw new BadRequestException('Chọn chính xác một xe hoặc nông cụ.');
    const asset = dto.vehicleId ? await this.prisma.vehicle.findUnique({ where: { id: dto.vehicleId } }) : await this.prisma.agriculturalImplement.findUnique({ where: { id: dto.implementId } });
    if (!asset) throw new NotFoundException('Không tìm thấy tài sản cần bảo dưỡng.');
    this.assertRecordAccess(actor, asset.unit);
    const technicianId = actor.id;
    const occurrence = dto.occurrenceId ? await this.prisma.maintenanceOccurrence.findUnique({ where: { id: dto.occurrenceId }, include: { standard: true, milestone: true } }) : null;
    if (dto.occurrenceId && (!occurrence || (occurrence.vehicleId ?? null) !== (dto.vehicleId ?? null) || (occurrence.implementId ?? null) !== (dto.implementId ?? null))) throw new BadRequestException('Kỳ bảo dưỡng không thuộc tài sản đã chọn.');
    if (occurrence && [MaintenanceOccurrenceStatus.COMPLETED, MaintenanceOccurrenceStatus.CANCELLED].some(status => status === occurrence.status)) throw new BadRequestException('Kỳ bảo dưỡng đã đóng.');
    const metric = occurrence?.standard.metric || MaintenanceMetric.ENGINE_HOUR;
    if (metric === MaintenanceMetric.ENGINE_HOUR && dto.currentHours === undefined) throw new BadRequestException('Phải nhập chỉ số giờ máy hiện tại.');
    if (metric === MaintenanceMetric.ODOMETER_KM && dto.currentKm === undefined) throw new BadRequestException('Phải nhập chỉ số ODO hiện tại.');
    if (dto.plannedEndAt && dto.plannedStartAt && dto.plannedEndAt <= dto.plannedStartAt) throw new BadRequestException('Thời gian kết thúc bảo dưỡng phải sau thời gian bắt đầu.');
    const checklist = dto.checklistJson || occurrence?.milestone.checklistTemplateJson || DEFAULT_BDC1_CHECKLIST;
    return this.workshop.create({
      type: WorkshopRequestType.MAINTENANCE,
      source: occurrence ? WorkshopRequestSource.MAINTENANCE_PLAN : WorkshopRequestSource.MANUAL,
      vehicleId: dto.vehicleId,
      implementId: dto.implementId,
      maintenanceOccurrenceId: occurrence?.id,
      assignedTechnicianId: technicianId,
      issueDescription: dto.issueDescription?.trim() || (occurrence?.milestone.label
        ? `Bảo dưỡng ${occurrence.milestone.label} cho ${asset.code}.`
        : `Bảo dưỡng định kỳ cho ${asset.code}.`),
      currentHours: dto.currentHours ?? asset.totalMachineHours ?? undefined,
      currentKm: dto.currentKm ?? asset.odoKm ?? undefined,
      checklistJson: checklist as Record<string, unknown>,
      plannedStartAt: dto.plannedStartAt,
      plannedEndAt: dto.plannedEndAt,
    }, actor);
  }

  async findAllRecords(filter: MaintenanceFilterDto, actor?: OperationalActor) {
    const page = filter.page || 1;
    const limit = filter.limit || 20;
    const status = filter.status === MaintenanceStatus.SCHEDULED ? WorkshopRequestStatus.PLANNED
      : filter.status === MaintenanceStatus.IN_SERVICE ? WorkshopRequestStatus.IN_PROGRESS
      : filter.status === MaintenanceStatus.COMPLETED ? WorkshopRequestStatus.COMPLETED : undefined;
    if (actor) return this.workshop.findAll({ page, limit, search: filter.search, vehicleId: filter.vehicleId, type: WorkshopRequestType.MAINTENANCE, status }, actor);
    const where: Prisma.WorkshopRequestWhereInput = { type: WorkshopRequestType.MAINTENANCE, status, vehicleId: filter.vehicleId };
    const [total, items] = await Promise.all([
      this.prisma.workshopRequest.count({ where }),
      this.prisma.workshopRequest.findMany({ where, skip: (page - 1) * limit, take: limit, include: { vehicle: true, implement: true, assignedTechnician: true, maintenanceOccurrence: { include: { milestone: true, standard: true } }, documents: true, owedPartNotes: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    return { items, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async findOneRecord(id: number) {
    const record = await this.prisma.workshopRequest.findUnique({ where: { id }, include: {
      vehicle: true, implement: true, assignedTechnician: { select: { id: true, fullName: true, phone: true } }, maintenanceOccurrence: { include: { milestone: true, standard: true } },
      owedPartNotes: true, documents: true,
    } });
    if (!record) throw new NotFoundException(`Không tìm thấy phiếu bảo dưỡng #${id}`);
    if (record.type !== WorkshopRequestType.MAINTENANCE) throw new NotFoundException(`Không tìm thấy phiếu bảo dưỡng #${id}`);
    return record;
  }

  /* Legacy implementation retained in git history; operational writes now use WorkshopRequest.
  async completeMaintenanceLegacy(id: number, dto: CompleteMaintenanceDto, actor: OperationalActor) {
    const record = await this.findOneRecord(id);
    this.assertRecordAccess(actor, record.vehicle.unit);
    const technicianId = actor.id;
    if (record.status === MaintenanceStatus.COMPLETED) throw new BadRequestException('Phiếu bảo dưỡng đã hoàn thành.');
    const completionMeter = record.metric === MaintenanceMetric.ODOMETER_KM
      ? record.vehicle.odoKm
      : record.vehicle.totalMachineHours;
    const completionState = record.occurrence
      ? calculateOccurrenceState(completionMeter, record.occurrence.previousDueMeter, record.occurrence.dueMeter)
      : null;
    if ((record.occurrence?.explanationRequired || completionState?.explanationRequired) && !dto.explanationReason?.trim()) {
      throw new BadRequestException('Kỳ bảo dưỡng vượt 110% chu kỳ, bắt buộc nhập nội dung giải trình.');
    }
    const now = new Date();
    const [activeExecution, activeRepair, hold] = await Promise.all([
      this.prisma.workExecutionSegment.findFirst({ where: { vehicleId: record.vehicleId, endedAt: null } }),
      this.prisma.repairTicket.findFirst({ where: { vehicleId: record.vehicleId, cancelledAt: null, status: { not: RepairStatus.COMPLETED } } }),
      this.prisma.vehicleUnavailability.findFirst({ where: { vehicleId: record.vehicleId, cancelledAt: null, status: 'APPROVED', OR: [{ endAt: null }, { endAt: { gt: now } }] } }),
    ]);
    const result = await this.prisma.$transaction(async (tx) => {
      let generatedRepair = null;
      if (dto.hasMajorDefect && dto.defectDescription) {
        generatedRepair = await tx.repairTicket.create({ data: {
          code: `SC-${now.getTime()}`, vehicleId: record.vehicleId, assignedTechnicianId: technicianId,
          repairTier: RepairTier.TRUNG_TU, issueDescription: `[Phát sinh từ bảo dưỡng #${record.id}]: ${dto.defectDescription}`,
          isGeneratedFromMaintenance: true, maintenanceRecordId: record.id, status: RepairStatus.RECEIVED,
        } });
      }
      const updatedRecord = await tx.maintenanceRecord.update({ where: { id }, data: {
        status: MaintenanceStatus.COMPLETED, checklistJson: dto.checklistJson,
        completionHours: record.vehicle.totalMachineHours, completionKm: record.vehicle.odoKm,
        photoUrlsJson: dto.photoUrls as Prisma.InputJsonValue | undefined, conclusion: dto.conclusion,
        explanationReason: dto.explanationReason, explanationUrl: dto.explanationUrl, completedAt: now, endedAt: now,
      } });
      if (record.occurrenceId) await tx.maintenanceOccurrence.update({ where: { id: record.occurrenceId }, data: { status: MaintenanceOccurrenceStatus.COMPLETED, completedAt: now, alertTier: MaintenanceAlertTier.GREEN, progressPercent: 100 } });
      const releaseStatus = generatedRepair || activeRepair ? VehicleStatus.SUA_CHUA : activeExecution ? VehicleStatus.HOAT_DONG : hold ? VehicleStatus.TAM_DUNG : VehicleStatus.CHO_PHAN_CONG;
      await tx.vehicle.update({ where: { id: record.vehicleId }, data: { status: releaseStatus } });
      return { updatedRecord, generatedRepair };
    });
    if (record.occurrenceId) await this.alerts.resolveByDedupeKey(`MAINTENANCE:OCCURRENCE:${record.occurrenceId}`);
    await this.refreshVehicleOccurrences(record.vehicleId);
    return {
      message: result.generatedRepair ? `Đã hoàn thành bảo dưỡng và tạo phiếu sửa chữa ${result.generatedRepair.code}.` : 'Đã hoàn tất bảo dưỡng và lưu vào lý lịch xe.',
      maintenanceRecord: result.updatedRecord, generatedRepair: result.generatedRepair,
    };
  }

  */

  async completeMaintenance(id: number, dto: CompleteMaintenanceDto, actor: OperationalActor) {
    const record = await this.findOneRecord(id);
    const asset = record.vehicle || record.implement;
    if (!asset) throw new BadRequestException('Phiếu không có tài sản cần bảo dưỡng.');
    this.assertRecordAccess(actor, asset.unit);
    if (record.status === WorkshopRequestStatus.COMPLETED) throw new BadRequestException('Phiếu bảo dưỡng đã hoàn thành.');
    const metric = record.maintenanceOccurrence?.standard.metric || MaintenanceMetric.ENGINE_HOUR;
    const completionMeter = metric === MaintenanceMetric.ODOMETER_KM ? asset.odoKm : asset.totalMachineHours;
    if (completionMeter === null) throw new BadRequestException('Cập nhật chỉ số giờ máy/km trước khi hoàn tất bảo dưỡng.');
    const completionState = record.maintenanceOccurrence
      ? calculateOccurrenceState(completionMeter, record.maintenanceOccurrence.previousDueMeter, record.maintenanceOccurrence.dueMeter)
      : null;
    if ((record.maintenanceOccurrence?.explanationRequired || completionState?.explanationRequired) && !dto.explanationReason?.trim()) {
      throw new BadRequestException('Kỳ bảo dưỡng vượt 110% chu kỳ, bắt buộc nhập nội dung giải trình.');
    }
    await this.workshop.update(id, {
      checklistJson: dto.checklistJson,
      resolution: dto.conclusion,
      explanationReason: dto.explanationReason,
      status: WorkshopRequestStatus.READY_FOR_ACCEPTANCE,
    }, actor);
    await this.workshop.update(id, { status: WorkshopRequestStatus.HANDED_OVER }, actor);
    const updatedRecord = await this.workshop.update(id, { status: WorkshopRequestStatus.COMPLETED }, actor);
    let generatedRepair = null;
    if (dto.hasMajorDefect && dto.defectDescription) {
      generatedRepair = await this.workshop.create({
        type: WorkshopRequestType.REPAIR,
        source: WorkshopRequestSource.MAINTENANCE_PLAN,
        vehicleId: record.vehicleId || undefined,
        implementId: record.implementId || undefined,
        assignedTechnicianId: actor.id,
        issueDescription: `[Phát sinh từ bảo dưỡng ${record.code}]: ${dto.defectDescription}`,
      }, actor);
    }
    if (record.vehicleId) await this.refreshVehicleOccurrences(record.vehicleId);
    else if (record.implementId) await this.refreshImplementOccurrences(record.implementId);
    return {
      message: generatedRepair ? `Đã hoàn thành bảo dưỡng và tạo yêu cầu sửa chữa ${generatedRepair.code}.` : 'Đã hoàn tất bảo dưỡng và lưu vào lý lịch xe.',
      maintenanceRecord: updatedRecord,
      generatedRepair,
    };
  }

  private operatingDate(now = new Date(), timeZone = 'Asia/Phnom_Penh') {
    let value: string;
    try {
      value = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    } catch {
      value = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    }
    return new Date(`${value}T00:00:00.000Z`);
  }

  async ensureBdc1ForOperation(vehicleId: number, driverId?: number, markSkipped = true) {
    const vehicle = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!vehicle) throw new NotFoundException(`Không tìm thấy phương tiện #${vehicleId}.`);
    const policy = await schedulingPolicyForUnit(this.prisma, vehicle.unit);
    const operatingDate = this.operatingDate(new Date(), policy?.timezone);
    const checklist = (await this.assignedStandards(vehicleId)).standards[0]?.bdc1ChecklistJson || DEFAULT_BDC1_CHECKLIST;
    const log = await this.prisma.bdc1Log.upsert({
      where: { vehicleId_operatingDate: { vehicleId, operatingDate } },
      create: { vehicleId, performerId: driverId, operatingDate, openingMachineHours: vehicle.totalMachineHours, openingOdoKm: vehicle.odoKm, checklistJson: checklist, skippedAt: markSkipped ? new Date() : undefined, skipReason: markSkipped ? 'Bắt đầu công việc khi chưa hoàn tất BDC1' : undefined },
      update: {},
    });
    if (markSkipped && !log.submittedAt && !log.skippedAt) {
      await this.prisma.bdc1Log.update({ where: { id: log.id }, data: { skippedAt: new Date(), skipReason: 'Bắt đầu công việc khi chưa hoàn tất BDC1' } });
    }
    if (markSkipped && !log.submittedAt) await this.alerts.emit({
      ruleCode: 'MAINTENANCE_BDC1_MISSING', dedupeKey: `BDC1:${vehicleId}:${operatingDate.toISOString().slice(0, 10)}`,
      sourceType: 'Bdc1Log', sourceId: String(log.id), category: AlertCategory.MAINTENANCE, alertType: 'BDC1_MISSING', severity: AlertSeverity.WARNING,
      title: `Chưa thực hiện BDC1: ${vehicle.plate || vehicle.code}`, message: 'Xe đã bắt đầu ngày vận hành nhưng chưa nộp checklist BDC1.',
      targetUrl: `/mobile/driver?bdc1VehicleId=${vehicleId}`, vehicleId, driverId, unit: vehicle.unit, complexCode: vehicle.complexCode,
    });
    return { required: !log.submittedAt, log };
  }

  async submitBdc1(dto: SubmitBdc1Dto, driverId: number) {
    const { log } = await this.ensureBdc1ForOperation(dto.vehicleId, driverId, false);
    const updated = await this.prisma.bdc1Log.update({ where: { id: log.id }, data: {
      performerId: driverId, checklistJson: dto.checklistJson, notes: dto.notes,
      openingMachineHours: dto.openingMachineHours ?? log.openingMachineHours,
      openingOdoKm: dto.openingOdoKm ?? log.openingOdoKm,
      photoUrlsJson: dto.photoUrls as Prisma.InputJsonValue | undefined, submittedAt: new Date(),
    }, include: { vehicle: { select: { id: true, code: true, plate: true } }, performer: { select: { id: true, fullName: true } } } });
    await this.alerts.resolveByDedupeKey(`BDC1:${dto.vehicleId}:${log.operatingDate.toISOString().slice(0, 10)}`);
    return updated;
  }

  async getUpcomingSchedule(actor?: OperationalActor) {
    // Occurrences are synchronized when selections or telemetry change.
    // A read endpoint must not refresh every vehicle: the
    // catalog contains thousands of assets and the previous sequential loop made
    // this request exceed the frontend timeout.
    const defaults = await this.appliedStandards();
    const unit = actor ? scopedUnit(actor) : undefined;
    const vehicleScope: Prisma.VehicleWhereInput | undefined = actor?.role === Role.DRIVER
      ? { OR: [{ defaultDriverId: actor.id }, { secondaryDriverId: actor.id }, { assignedUsers: { some: { id: actor.id } } }] }
      : unit ? { unit } : undefined;
    const implementScope: Prisma.AgriculturalImplementWhereInput | undefined = actor?.role === Role.DRIVER
      ? { currentVehicle: { is: vehicleScope } } : unit ? { unit } : undefined;
    const [occurrences, pendingMeters] = await Promise.all([
      this.prisma.maintenanceOccurrence.findMany({
        where: { status: { notIn: [MaintenanceOccurrenceStatus.COMPLETED, MaintenanceOccurrenceStatus.CANCELLED] }, OR: [{ vehicleId: { not: null } }, { implementId: { not: null }, standard: { status: MaintenanceStandardStatus.ACTIVE } }], ...(vehicleScope ? { AND: [{ OR: [{ vehicle: vehicleScope }, { implement: implementScope }] }] } : {}) },
        include: {
          vehicle: { select: { id: true, plate: true, code: true, name: true, unit: true, complexCode: true, assignedUnitCode: true, managerName: true, managerPhone: true, totalMachineHours: true, odoKm: true, maintenanceHourStandardId: true, maintenanceKmStandardId: true, vehicleType: { select: { name: true } } } },
          implement: { select: { id: true, code: true, name: true, totalMachineHours: true, odoKm: true } },
          standard: { select: { id: true, metric: true, name: true, version: true } },
          milestone: { select: { id: true, meterValue: true, label: true } },
          records: { where: { status: { not: MaintenanceStatus.COMPLETED } }, select: { id: true, status: true }, take: 1 },
        },
        orderBy: [{ alertTier: 'desc' }, { dueMeter: 'asc' }],
      }),
      defaults.length ? this.prisma.agriculturalImplement.findMany({ where: { AND: implementScope ? [implementScope] : undefined, OR: [{ totalMachineHours: null }, { odoKm: null }] }, select: { id: true, code: true, name: true, totalMachineHours: true, odoKm: true }, orderBy: { code: 'asc' } }) : Promise.resolve([]),
    ]);
    return { occurrences: occurrences.filter(item => !item.vehicle || [item.vehicle.maintenanceHourStandardId, item.vehicle.maintenanceKmStandardId].includes(item.standardId)), legacy: [], pendingMeters };
  }

  async getVehicleMaintenanceSummary(vehicleId: number, actor?: OperationalActor, refresh = true) {
    if (actor) await this.assertVehicleAccess(vehicleId, actor, !refresh);
    if (refresh) await this.refreshVehicleOccurrences(vehicleId);
    const activeAlerts = { vehicleId, status: { in: [AlertStatus.OPEN, AlertStatus.IN_PROGRESS] } };
    const maintenance = { category: AlertCategory.MAINTENANCE };
    const diary: Prisma.AlertEventWhereInput = { OR: [{ sourceType: 'FLEET_UC19', alertType: 'MISSING' }, { alertType: 'DIARY_OVERDUE' }] };
    const orderAlerts = { occurredAt: 'desc' } as const;
    const [{ vehicle, standards }, occurrences, bdc1Logs, records, legacyMaintenance, legacyRepairs, profileMaintenance, maintenanceAlerts, diaryAlerts, otherAlerts] = await Promise.all([
      this.assignedStandards(vehicleId),
      this.prisma.maintenanceOccurrence.findMany({ where: { vehicleId }, include: { milestone: true, standard: true }, orderBy: { dueMeter: 'asc' } }),
      this.prisma.bdc1Log.findMany({ where: { vehicleId }, include: { performer: { select: { id: true, fullName: true } } }, orderBy: { operatingDate: 'desc' }, take: 30 }),
      this.prisma.workshopRequest.findMany({ where: { vehicleId, type: { in: [WorkshopRequestType.MAINTENANCE, WorkshopRequestType.REPAIR] } }, include: { assignedTechnician: { select: { id: true, fullName: true } }, maintenanceOccurrence: { include: { milestone: true } }, documents: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.maintenanceRecord.findMany({ where: { vehicleId }, select: { id: true, level: true, status: true, conclusion: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.repairTicket.findMany({ where: { vehicleId }, select: { id: true, code: true, status: true, issueDescription: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.operationalAuditLog.findMany({ where: { entityType: 'VEHICLE', entityId: vehicleId, action: PROFILE_MAINTENANCE_CONFIRMED }, select: { id: true, reason: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.alertEvent.findMany({ where: { ...activeAlerts, ...maintenance }, orderBy: orderAlerts, take: 50 }),
      this.prisma.alertEvent.findMany({ where: { ...activeAlerts, ...diary }, orderBy: orderAlerts, take: 50 }),
      this.prisma.alertEvent.findMany({ where: { ...activeAlerts, NOT: [maintenance, diary] }, orderBy: orderAlerts, take: 50 }),
    ]);
    const history = [
      ...records.map(row => ({ key: `workshop-${row.id}`, label: row.code, description: row.issueDescription, status: row.status, date: row.createdAt })),
      ...legacyMaintenance.map(row => ({ key: `maintenance-${row.id}`, label: `Bảo dưỡng ${row.level}`, description: row.conclusion, status: row.status, date: row.createdAt })),
      ...legacyRepairs.map(row => ({ key: `repair-${row.id}`, label: row.code, description: row.issueDescription, status: row.status, date: row.createdAt })),
      ...profileMaintenance.map(row => ({ key: `profile-maintenance-${row.id}`, label: 'Xác nhận bảo dưỡng từ hồ sơ xe', description: row.reason, status: MaintenanceStatus.COMPLETED, date: row.createdAt })),
    ].sort((a, b) => b.date.getTime() - a.date.getTime());
    const alerts = [...maintenanceAlerts, ...diaryAlerts, ...otherAlerts].sort((a, b) => +b.occurredAt - +a.occurredAt);
    return { mode: standards.length ? 'STANDARD' : 'UNCONFIGURED', hourStandardId: vehicle.maintenanceHourStandardId, kmStandardId: vehicle.maintenanceKmStandardId, totalMachineHours: vehicle.totalMachineHours, odoKm: vehicle.odoKm, standard: standards[0], standards, occurrences, bdc1Logs, records, history, alerts };
  }

  async createOwedPartNote(dto: CreateOwedPartDto) {
    if (!dto.workshopRequestId && !dto.maintenanceRecordId) throw new BadRequestException('Phải chọn yêu cầu xưởng.');
    return this.prisma.workshopOwedPartNote.create({ data: dto, include: { vehicle: { select: { id: true, code: true, plate: true } }, implement: { select: { id: true, code: true, name: true } }, workshopRequest: { select: { id: true, code: true, type: true } } } });
  }
  async findAllOwedParts(isResolved?: boolean) { return this.prisma.workshopOwedPartNote.findMany({ where: { isResolved }, include: { vehicle: { select: { id: true, code: true, plate: true, name: true, unit: true } }, implement: { select: { id: true, code: true, name: true, unit: true } }, workshopRequest: { select: { id: true, code: true, type: true } }, maintenanceRecord: { select: { id: true, currentHours: true, createdAt: true } } }, orderBy: { createdAt: 'desc' } }); }
  async resolveOwedPart(id: number) {
    const note = await this.prisma.workshopOwedPartNote.findUnique({ where: { id } });
    if (!note) throw new NotFoundException(`Không tìm thấy ghi chú nợ vật tư #${id}`);
    return this.prisma.workshopOwedPartNote.update({ where: { id }, data: { isResolved: true, resolvedAt: new Date() } });
  }
}
