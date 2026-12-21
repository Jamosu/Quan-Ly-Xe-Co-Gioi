import { checkExcelSize } from '../common/utils/excel-import';
import { requireAssignedAsset, requireAssetStatusAccess } from '../vehicles/asset-status';
import { receiptCatalogs } from '../common/utils/receipt-catalogs';
import { hasMultipleFuelQuotas } from '../common/utils/fuel-quota-meter';
import { requireActiveComplex } from '../common/utils/active-complex';
import { assertEntryCreate, entryComplexes } from '../permissions/entry-scope';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EquipmentUsageMode, ImplementCategory, ImplementRequirement, OperationalEntityType, Prisma, Role, Unit, VehicleStatus } from '@prisma/client';
import { read as xlsxRead, utils as xlsxUtils } from 'xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { AttachImplementDto } from './dto/attach-implement.dto';
import { CreateImplementDto } from './dto/create-implement.dto';
import { DetachImplementDto } from './dto/detach-implement.dto';
import { ImplementFilterDto } from './dto/implement-filter.dto';
import { UpdateImplementDto } from './dto/update-implement.dto';
import { hasGlobalOperationalAccess, OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/unit-operations-scope';
import { canonicalizeMasterDataValues } from '../common/utils/master-data-normalization';
import { canonicalFleetAttributes, recordOwnershipStatusAudit } from '../common/utils/fleet-catalog-attributes';
import { resolveAssetClassification, validateFleetGroup } from '../common/utils/fleet-groups';
import { changeRental, guardRentalEdit, rentalData, rentalFilterWhere, rentalOwnership, recordRentalAudit } from '../common/utils/rental';
import { PauseRentalDto, RenewRentalDto } from '../common/dto/rental.dto';
import { isLiquidatedAssignedUnit, LIQUIDATED_ASSIGNED_UNIT, operationalVehicleWhere } from '../common/utils/vehicle-lifecycle';
import { WORKSHOP_TICKET_TRACKING_ENABLED } from '../permissions/permission-catalog';
import { RESERVED_BORROWING_STAGES } from '../common/utils/fleet-borrowing';
import { assertFleetIdentity } from '../common/utils/fleet-identity-guard';
import { InitialFleetUnitDto } from '../common/dto/initial-fleet-unit.dto';
import { initialFleetUnit, auditInitialFleetUnit } from '../common/utils/initial-fleet-unit';
import { receivedLoanProfileScope } from '../vehicles/fleet-profile-history-access';

@Injectable()
export class ImplementsService {
  constructor(private prisma: PrismaService) {}

  private async canonicalImplementReferences(data: { assignedUnitCode?: string | null; gatheringLocation?: string | null }) {
    const [units, locations] = await Promise.all([
      data.assignedUnitCode ? this.prisma.driverManagementUnit.findMany({ where: { status: 'ACTIVE' }, select: { name: true, code: true } }) : [],
      data.gatheringLocation ? this.prisma.operationalLocation.findMany({ where: { active: true }, select: { name: true } }) : [],
    ]);
    return {
      assignedUnitCode: data.assignedUnitCode === undefined ? undefined : data.assignedUnitCode === null ? null
        : canonicalizeMasterDataValues([data.assignedUnitCode], units.flatMap((item) => [item.name, item.code]))[0] || null,
      gatheringLocation: data.gatheringLocation === undefined ? undefined : data.gatheringLocation === null ? null
        : canonicalizeMasterDataValues([data.gatheringLocation], locations.map((item) => item.name))[0] || null,
    };
  }

  private async buildWhere(filter: ImplementFilterDto, actor: OperationalActor, profileRead = false): Promise<Prisma.AgriculturalImplementWhereInput> {
    const { search, category, unit, status, vehicleId, usageMode, assetScope, managerUserId, managementUnitId, regionCode } = filter;
    const conditions: Prisma.AgriculturalImplementWhereInput[] = [rentalFilterWhere(filter)];
    if (filter.assetGroup) conditions.push({ assetGroup: filter.assetGroup });
    if (filter.vehicleTypeId) conditions.push({ vehicleTypeId: filter.vehicleTypeId });
    if (category) conditions.push({ category });
    if (unit) conditions.push({ unit });
    if (status) conditions.push({ status });
    if (vehicleId) conditions.push({ currentVehicleId: vehicleId });
    if (usageMode) conditions.push({ usageMode });
    if (assetScope === 'VEHICLE_RELATED') conditions.push({ usageMode: EquipmentUsageMode.ATTACHABLE });
    if (assetScope === 'OTHER') conditions.push({ usageMode: { in: [EquipmentUsageMode.STANDALONE, EquipmentUsageMode.UNCLASSIFIED] } });
    if (managementUnitId) conditions.push({ managementUnitId });
    if (regionCode) conditions.push({ currentVehicle: { is: { regionCode } } });
    if (managerUserId) {
      const now = new Date();
      conditions.push({
        managementUnit: {
          managerAssignments: {
            some: {
              managerUserId,
              managerType: 'PRIMARY',
              effectiveFrom: { lte: now },
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
            },
          },
        },
      });
    }
    if (search) conditions.push({ OR: [{ code: { contains: search } }, { name: { contains: search } }, { standardPurpose: { contains: search } }] });

    if (actor.role === Role.DRIVER) {
      conditions.push({ currentVehicle: { is: { OR: [{ defaultDriverId: actor.id }, { secondaryDriverId: actor.id }, { assignedUsers: { some: { id: actor.id } } }] } } });
    } else {
      const allowedIds = await scopedManagementUnitIds(this.prisma, actor);
      if (allowedIds) conditions.push(actor.permissionGroupId ? { OR: [
        { managementUnitId: { in: allowedIds } },
        { managementUnitId: null, unit: { in: await entryComplexes(this.prisma, actor) } },
        ...(profileRead ? receivedLoanProfileScope(actor, allowedIds) : []),
      ] } : { managementUnitId: { in: allowedIds } });
    }
    return conditions.length ? { AND: conditions } : {};
  }

  async create(dto: CreateImplementDto, actor?: OperationalActor, initial?:InitialFleetUnitDto) {
    requireAssetStatusAccess(actor, dto.status);
    if (hasMultipleFuelQuotas(dto)) throw new BadRequestException('Mỗi xe/MMTB chỉ được có một định mức: lít/giờ hoặc lít/km.');
    const unit = await requireActiveComplex(this.prisma, dto.unit);
    if (actor?.permissionGroupId && !hasGlobalOperationalAccess(actor) && !initial?.initialUnitId) await assertEntryCreate(this.prisma,actor,unit,rentalOwnership(dto.catalogAttributes));
    await validateFleetGroup(this.prisma, dto.assetGroup);
    if (dto.assignedUnitCode?.trim()) throw new BadRequestException('MMTB mới phải được tiếp nhận và phân bổ sau khi tạo hồ sơ.');
    const existing = await this.prisma.agriculturalImplement.findUnique({
      where: { code: dto.code },
    });

    if (existing) {
      throw new ConflictException(`Nông cụ mã ${dto.code} đã tồn tại trong hệ thống.`);
    }

    if (dto.status === VehicleStatus.DANG_XU_LY_XUONG || dto.status === VehicleStatus.HOAT_DONG) {
      throw new BadRequestException('Trạng thái này chỉ được cập nhật theo luồng vận hành hoặc phiếu xưởng.');
    }
    const { compatibleVehicleTypeIds = [], ...data } = dto;
    const canonicalReferences = initial?.receiptSource ? { gatheringLocation: data.gatheringLocation, assignedUnitCode: undefined } : await this.canonicalImplementReferences(data);
    const { clearReview, ...classification } = await resolveAssetClassification(this.prisma, data);
    const rental = rentalData(dto, rentalOwnership(dto.catalogAttributes));
    const save = async (db: Prisma.TransactionClient, assignment?:Awaited<ReturnType<typeof initialFleetUnit>>) => {
      const receipt = initial?.receiptSource && actor ? await receiptCatalogs(db, initial.receiptSource, actor) : undefined;
      return db.agriculturalImplement.create({
      data: {
        ...data,
        ...rental,
        catalogAttributes: receipt ? { ...dto.catalogAttributes, ...receipt.attributes, receiptSource: JSON.stringify(initial!.receiptSource) } : await canonicalFleetAttributes(this.prisma, dto.catalogAttributes, undefined, false, undefined, dto.standardPurpose),
        ...canonicalReferences,
        ...classification,
        unit,
        ...(assignment?{...assignment.common,gatheringLocation:canonicalReferences.gatheringLocation??assignment.target.mainDepot?.name??null}:{}),
        compatibleVehicleTypes: compatibleVehicleTypeIds.length
          ? { create: compatibleVehicleTypeIds.map((vehicleTypeId) => ({ vehicleTypeId, source: 'MANUAL' })) }
          : undefined,
      },
      include: { vehicleType: true, compatibleVehicleTypes: { include: { vehicleType: true } } },
    }); };
    return this.prisma.$transaction(async tx => {
      if(initial?.initialUnitId&&!actor)throw new BadRequestException('Import có đơn vị sử dụng cần người thực hiện.');
      const assignment=actor?await initialFleetUnit(tx,actor,unit,rentalOwnership(dto.catalogAttributes),initial):undefined;
      await assertFleetIdentity(tx,'IMPLEMENT',data,undefined,!!initial?.receiptSource);
      const result = await save(tx,assignment);
      if(actor)await auditInitialFleetUnit(tx,'IMPLEMENT',result.id,actor,assignment);
      if (actor && initial?.receiptSource) await tx.operationalAuditLog.create({ data: { entityType: 'IMPLEMENT', entityId: result.id, actorId: actor.id, action: 'FLEET_RECEIPT_IMPORT', newValue: { code: result.code, receiptSource: initial.receiptSource as Prisma.InputJsonObject } } });
      if(actor&&rentalOwnership(dto.catalogAttributes)==='THUÊ')await recordRentalAudit(tx, 'IMPLEMENT', result.id, actor, {}, result, 'RENTAL_CREATE');
      return result;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable}).catch(error=>{if(['P2002','P2034'].includes(error?.code))throw new ConflictException('Mã nhận dạng MMTB trùng hoặc vừa được cập nhật. Tải lại để kiểm tra.');throw error;});
  }

  async findAll(filter: ImplementFilterDto, actor: OperationalActor) {
    const { page = 1, limit = 20 } = filter;
    const skip = (page - 1) * limit;
    const where = await this.buildWhere(filter, actor, true);

    const [total, items] = await Promise.all([
      this.prisma.agriculturalImplement.count({ where }),
      this.prisma.agriculturalImplement.findMany({
        where,
        skip,
        take: limit,
        include: {
          vehicleType: true,
          attachmentLogs: {
            where: { endWearMm: { not: null } },
            orderBy: [{ detachedAt: 'desc' }, { id: 'desc' }], take: 1,
            select: { endWearMm: true, detachedAt: true },
          },
          currentVehicle: {
            select: {
              id: true,
              regionCode: true,
              code: true,
              plate: true,
              name: true,
              status: true,
              assignedUnitCode: true,
              manufacturer: true,
              modelName: true,
              vehicleSubtype: true,
            },
          },
          compatibleVehicleTypes: { include: { vehicleType: true } },
          managementUnit: {
            select: {
              managerAssignments: {
                where: { managerType: 'PRIMARY', effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] },
                select: { manager: { select: { id: true, fullName: true, phone: true } } },
                orderBy: { effectiveFrom: 'desc' },
                take: 1,
              },
            },
          },
        },
        orderBy: { id: 'asc' },
      }),
    ]);

    return {
      items,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getFilterOptions(filter: ImplementFilterDto, actor: OperationalActor) {
    const where = await this.buildWhere(filter, actor, true);
    const [items, categories, catalogUnits, catalogLocations, managerAssignments] = await Promise.all([
      this.prisma.agriculturalImplement.findMany({
        where,
        select: {
          assignedUnitCode: true,
          gatheringLocation: true,
          managerName: true,
          managerPhone: true,
        },
      }),
      this.prisma.agriculturalImplement.groupBy({
        by: ['category'],
        where,
        _count: { id: true },
        orderBy: { category: 'asc' },
      }),
      this.prisma.driverManagementUnit.findMany({
        where: { status: 'ACTIVE' },
        select: { code: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.operationalLocation.findMany({
        where: { active: true },
        select: { code: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.managementUnitManagerAssignment.findMany({
        where: {
          managerType: 'PRIMARY',
          effectiveFrom: { lte: new Date() },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }],
          managementUnit: { implements: { some: where } },
        },
        select: {
          manager: { select: { id: true, fullName: true, phone: true } },
          managementUnit: { select: { _count: { select: { implements: { where } } } } },
        },
      }),
    ]);

    const units = canonicalizeMasterDataValues(
      items.map((item) => item.assignedUnitCode),
      catalogUnits.flatMap((item) => [item.name, item.code]),
    );
    const locations = canonicalizeMasterDataValues(
      items.map((item) => item.gatheringLocation),
      catalogLocations.map((item) => item.name),
    );
    const managers = [...managerAssignments.reduce((map, assignment) => {
      const current = map.get(assignment.manager.id) || {
        id: assignment.manager.id,
        name: assignment.manager.fullName,
        phone: assignment.manager.phone,
        implementCount: 0,
      };
      current.implementCount += assignment.managementUnit._count.implements;
      map.set(current.id, current);
      return map;
    }, new Map<number, { id: number; name: string; phone: string | null; implementCount: number }>()).values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

    return {
      units,
      locations,
      categories: categories.filter((item) => item._count.id > 0).map((item) => ({
        code: item.category,
        count: item._count.id,
      })),
      managers,
      statuses: Object.values(VehicleStatus),
      usageModes: Object.values(EquipmentUsageMode),
    };
  }

  async findOne(id: number, actor?: OperationalActor, profileRead = false) {
    const scope = actor ? await this.buildWhere(new ImplementFilterDto(), actor, profileRead) : {};
    const implement = await this.prisma.agriculturalImplement.findFirst({
      where: { id, ...scope },
      include: {
        vehicleType: true,
        currentVehicle: true,
        attachmentLogs: {
          take: 10,
          orderBy: { attachedAt: 'desc' },
          include: {
            vehicle: { select: { id: true, code: true, plate: true, name: true } },
            actor: { select: { id: true, fullName: true } },
          },
        },
        compatibleVehicleTypes: { include: { vehicleType: true } },
      },
    });

    if (!implement) {
      throw new NotFoundException(`Không tìm thấy nông cụ #${id}`);
    }

    return implement;
  }

  async repairHistory(id: number, actor: OperationalActor) {
    await this.findOne(id, actor, true);
    const [legacy, workshop] = await Promise.all([
      this.prisma.repairTicket.findMany({
        where: { implementId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, code: true, status: true, issueDescription: true, createdAt: true, receivedDate: true, completedDate: true, incidentPhotoUrl: true,
          reportedByDriver: { select: { id: true, fullName: true } } },
      }),
      this.prisma.workshopRequest.findMany({
        where: { implementId: id, type: 'REPAIR' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, code: true, status: true, issueDescription: true, createdAt: true, completedAt: true, photoUrlsJson: true,
          reportedBy: { select: { id: true, fullName: true } } },
      }),
    ]);
    const items = [
      ...legacy.map(item => ({ ...item, source: 'REPAIR_TICKET' as const })),
      ...workshop.map(({ photoUrlsJson, ...item }) => ({ ...item, source: 'WORKSHOP_REQUEST' as const, receivedDate: item.createdAt,
        incidentPhotoUrl: Array.isArray(photoUrlsJson) ? photoUrlsJson.find((photo): photo is string => typeof photo === 'string') ?? null : null })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.source.localeCompare(b.source) || b.id - a.id);
    return { items, total: items.length };
  }

  async update(id: number, dto: UpdateImplementDto, actor?: OperationalActor, statusReason?: string) {
    const current = await this.findOne(id, actor);
    if (statusReason && actor) requireAssignedAsset(actor, current.managementUnitId);
    if (statusReason || dto.status !== current.status) requireAssetStatusAccess(actor, dto.status);
    const liquidated = isLiquidatedAssignedUnit(current.assignedUnitCode);
    if (liquidated && dto.status !== undefined && dto.status !== VehicleStatus.TAM_DUNG) {
      throw new BadRequestException('MMTB đã loại biên không được đưa lại vào vận hành.');
    }
    await validateFleetGroup(this.prisma, dto.assetGroup, current.assetGroup);
    const ownership = rentalOwnership(dto.catalogAttributes) ?? rentalOwnership(current.catalogAttributes);
    await guardRentalEdit(this.prisma, 'IMPLEMENT', current, dto, ownership);
    const rental = rentalData(dto, ownership, current);
    if ((dto.assignedUnitCode !== undefined && dto.assignedUnitCode !== current.assignedUnitCode) ||
      (dto.unit !== undefined && dto.unit !== current.unit && (!!current.managementUnitId || !!current.assignedUnitCode))) {
      throw new BadRequestException('Thay đổi đơn vị phải thực hiện tại Phân bổ & Điều chuyển để lưu lịch sử giao nhận.');
    }
    const usesWorkshop = WORKSHOP_TICKET_TRACKING_ENABLED || actor?.application === 'UNIT_DISPATCH';
    if (dto.status !== undefined && dto.status !== current.status && (dto.status === VehicleStatus.HOAT_DONG ||
      (usesWorkshop && (current.status === VehicleStatus.DANG_XU_LY_XUONG || dto.status === VehicleStatus.DANG_XU_LY_XUONG)))) {
      throw new BadRequestException('Cập nhật trạng thái qua luồng vận hành hoặc phiếu xưởng.');
    }
    if (dto.unit !== undefined && dto.unit !== current.unit) {
      const unit = await requireActiveComplex(this.prisma, dto.unit);
      if (actor && !hasGlobalOperationalAccess(actor)) await assertEntryCreate(this.prisma, actor, unit, rentalOwnership(current.catalogAttributes));
    }
    const { compatibleVehicleTypeIds, ...data } = dto;
    const canonicalReferences = await this.canonicalImplementReferences({ ...data, ...(liquidated ? { assignedUnitCode: undefined } : {}) });
    const { clearReview, ...classification } = await resolveAssetClassification(this.prisma, data, current);
    return this.prisma.$transaction(async (tx) => {
      await assertFleetIdentity(tx,'IMPLEMENT',data,current);
      if (compatibleVehicleTypeIds) {
        await tx.implementVehicleTypeCompatibility.deleteMany({ where: { implementId: id } });
        if (compatibleVehicleTypeIds.length) {
          await tx.implementVehicleTypeCompatibility.createMany({
            data: compatibleVehicleTypeIds.map((vehicleTypeId) => ({ implementId: id, vehicleTypeId, source: 'MANUAL' })),
            skipDuplicates: true,
          });
        }
      }
      const updated = await tx.agriculturalImplement.update({
        where: { id, updatedAt: current.updatedAt },
        data: statusReason ? { status: dto.status } : { ...data, ...rental, ...canonicalReferences, ...classification, ...(liquidated ? { assignedUnitCode: current.assignedUnitCode } : {}), catalogAttributes: await canonicalFleetAttributes(this.prisma, dto.catalogAttributes, current.catalogAttributes, clearReview, undefined, dto.standardPurpose ?? current.standardPurpose) },
        include: { vehicleType: true, compatibleVehicleTypes: { include: { vehicleType: true } } },
      });
      if (actor && statusReason) await tx.operationalAuditLog.create({ data: {
        entityType: 'IMPLEMENT', entityId: id, actorId: actor.id, action: 'IMPLEMENT_STATUS_UPDATED', reason: statusReason,
        oldValue: { status: current.status }, newValue: { status: updated.status },
      } });
      if (actor && !statusReason && clearReview) await tx.operationalAuditLog.create({ data: { entityType: 'IMPLEMENT', entityId: id, actorId: actor.id, action: 'ASSET_CLASSIFICATION_UPDATED', oldValue: { vehicleTypeId: current.vehicleTypeId, assetGroup: current.assetGroup }, newValue: { vehicleTypeId: updated.vehicleTypeId, assetGroup: updated.assetGroup } } });
      if (actor) await recordRentalAudit(tx, 'IMPLEMENT', id, actor, current, updated);
      if (actor) await recordOwnershipStatusAudit(tx, 'IMPLEMENT', actor.id, current, updated);
      return updated;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable}).catch(error=>{if(['P2002','P2034'].includes(error?.code))throw new ConflictException('Mã nhận dạng MMTB trùng hoặc vừa được cập nhật. Tải lại để kiểm tra.');throw error;});
  }

  async renewRental(id: number, dto: RenewRentalDto, actor: OperationalActor) {
    return changeRental(this.prisma, 'IMPLEMENT', await this.findOne(id, actor), actor, dto.expectedUpdatedAt, dto);
  }

  async pauseRental(id: number, dto: PauseRentalDto, actor: OperationalActor) {
    return changeRental(this.prisma, 'IMPLEMENT', await this.findOne(id, actor), actor, dto.expectedUpdatedAt);
  }

  async compatibleVehicles(id: number, unit: string | undefined, actor: OperationalActor) {
    const implement = await this.prisma.agriculturalImplement.findUnique({
      where: { id },
      include: { compatibleVehicleTypes: true },
    });
    if (!implement) throw new NotFoundException(`Không tìm thấy nông cụ #${id}`);
    if (implement.usageMode !== EquipmentUsageMode.ATTACHABLE) return [];

    const vehicleTypeIds = implement.compatibleVehicleTypes.map((item) => item.vehicleTypeId);
    if (!vehicleTypeIds.length) return [];
    const targetUnit = unit ?? implement.unit;
    const where: Prisma.VehicleWhereInput = {
      vehicleTypeId: { in: vehicleTypeIds },
      vehicleType: { isAssignable: true, implementRequirement: { not: ImplementRequirement.NONE } },
      ...operationalVehicleWhere,
      ...(targetUnit !== Unit.TOAN_KLH ? { unit: targetUnit } : {}),
    };
    if (actor.role === Role.DRIVER) {
      where.OR = [{ defaultDriverId: actor.id }, { secondaryDriverId: actor.id }, { assignedUsers: { some: { id: actor.id } } }];
    } else {
      const allowedIds = await scopedManagementUnitIds(this.prisma, actor);
      if (allowedIds) where.managementUnitId = { in: allowedIds };
    }
    return this.prisma.vehicle.findMany({ where, include: { vehicleType: true }, orderBy: { code: 'asc' } });
  }

  async attachToVehicle(id: number, dto: AttachImplementDto, actor: OperationalActor) {
    const implement = await this.findOne(id, actor);

    if (implement.currentVehicleId !== null && implement.currentVehicleId !== undefined) {
      throw new BadRequestException(
        `Nông cụ ${implement.code} hiện đang được gắn vào xe #${implement.currentVehicleId}. Hãy tháo ra trước.`,
      );
    }

    if (implement.usageMode !== EquipmentUsageMode.ATTACHABLE) {
      throw new ConflictException({ code: 'IMPLEMENT_NOT_ATTACHABLE', message: `Thiết bị ${implement.code} không phải thiết bị gắn kèm hoặc chưa được phân loại.` });
    }
    if (implement.status !== VehicleStatus.CHO_PHAN_CONG || isLiquidatedAssignedUnit(implement.assignedUnitCode)) {
      throw new ConflictException({ code: 'IMPLEMENT_STATUS', message: `Thiết bị ${implement.code} không đủ điều kiện kỹ thuật để gắn.` });
    }

    const allowedIds = await scopedManagementUnitIds(this.prisma, actor);
    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id: dto.vehicleId, ...(allowedIds ? { managementUnitId: { in: allowedIds } } : {}) },
      include: { vehicleType: true },
    });

    if (!vehicle) {
      throw new NotFoundException(`Không tìm thấy xe #${dto.vehicleId}`);
    }
    if (
      !new Set<VehicleStatus>([VehicleStatus.CHO_PHAN_CONG, VehicleStatus.HOAT_DONG]).has(vehicle.status) ||
      isLiquidatedAssignedUnit(vehicle.assignedUnitCode)
    ) {
      throw new ConflictException({ code: 'VEHICLE_NOT_OPERATIONAL', message: `Xe ${vehicle.code} không ở trạng thái cho phép gắn thiết bị.` });
    }
    if (!vehicle.vehicleType || !vehicle.vehicleType.isAssignable) {
      throw new ConflictException({ code: 'VEHICLE_TYPE_UNCONFIGURED', message: `Xe ${vehicle.code} chưa có chủng loại hợp lệ để nhận thiết bị.` });
    }
    if (vehicle.vehicleType.implementRequirement === ImplementRequirement.NONE) {
      throw new ConflictException({ code: 'IMPLEMENT_NOT_ALLOWED', message: `Chủng loại ${vehicle.vehicleType.name} không dùng thiết bị rời.` });
    }
    const compatibility = implement.compatibleVehicleTypes.find((item) => item.vehicleTypeId === vehicle.vehicleTypeId);
    if (!compatibility) {
      throw new ConflictException({ code: 'IMPLEMENT_INCOMPATIBLE', message: `${implement.name} không tương thích với ${vehicle.vehicleType.name}.` });
    }

    const now = new Date();

    const [updatedImplement, log] = await this.prisma.$transaction([
      this.prisma.agriculturalImplement.update({
        where: { id },
        data: {
          currentVehicleId: vehicle.id,
          attachedAt: now,
        },
      }),
      this.prisma.implementAttachmentLog.create({
        data: {
          implementId: id,
          vehicleId: vehicle.id,
          actorId: actor.id,
          attachedAt: now,
          startWearMm: dto.startWearMm || 0,
          notes: dto.notes,
        },
      }),
    ]);

    return {
      message: `Đã gắn thành công ${implement.name} vào xe ${vehicle.code} (${vehicle.plate})`,
      implement: updatedImplement,
      log,
    };
  }

  async detachFromVehicle(id: number, dto: DetachImplementDto, actor: OperationalActor) {
    const implement = await this.findOne(id, actor);

    if (!implement.currentVehicleId) {
      throw new BadRequestException(`Nông cụ ${implement.code} hiện không ở trạng thái đang gắn.`);
    }
    const vehicleId = implement.currentVehicleId;
    const now = new Date();

    // Tìm log gắn mới nhất chưa tháo
    const activeLog = await this.prisma.implementAttachmentLog.findFirst({
      where: {
        implementId: id,
        vehicleId,
        detachedAt: null,
      },
      orderBy: { attachedAt: 'desc' },
    });

    const wear = dto.endWearMm ?? 0;
    let status = implement.status;
    if (status === VehicleStatus.CHO_PHAN_CONG || status === VehicleStatus.HOAT_DONG || status === VehicleStatus.BAO_DUONG) {
      if (wear >= 15) status = VehicleStatus.SUA_CHUA;
      else if (wear >= 8) status = VehicleStatus.BAO_DUONG;
      else if (status === VehicleStatus.HOAT_DONG) status = VehicleStatus.CHO_PHAN_CONG;
    }

    const [updatedImplement] = await this.prisma.$transaction([
      this.prisma.agriculturalImplement.update({
        where: { id },
        data: {
          status,
          currentVehicleId: null,
        },
      }),
      ...(activeLog
        ? [
            this.prisma.implementAttachmentLog.update({
              where: { id: activeLog.id },
              data: {
                detachedAt: now,
                endWearMm: dto.endWearMm,
                notes: dto.notes ? `${activeLog.notes || ''} | Tháo: ${dto.notes}` : activeLog.notes,
              },
            }),
          ]
        : []),
    ]);

    return {
      message: `Đã tháo ${implement.name} về kho nông cụ an toàn.`,
      implement: updatedImplement,
    };
  }

  async getStatistics(filter: ImplementFilterDto, actor: OperationalActor) {
    const where = await this.buildWhere(filter, actor, true);
    const [total, attached, inDepot, maintenance, good, inWorkshop, needRepair, unassignedUnit] =
      await Promise.all([
        this.prisma.agriculturalImplement.count({ where }),
        this.prisma.agriculturalImplement.count({
          where: { ...where, currentVehicleId: { not: null } },
        }),
        this.prisma.agriculturalImplement.count({
          where: { ...where, status: VehicleStatus.CHO_PHAN_CONG, currentVehicleId: null },
        }),
        this.prisma.agriculturalImplement.count({
          where: { ...where, status: VehicleStatus.BAO_DUONG },
        }),
        this.prisma.agriculturalImplement.count({
          where: { ...where, status: { in: [VehicleStatus.CHO_PHAN_CONG, VehicleStatus.HOAT_DONG] } },
        }),
        this.prisma.agriculturalImplement.count({
          where: { ...where, status: VehicleStatus.DANG_XU_LY_XUONG },
        }),
        this.prisma.agriculturalImplement.count({
          where: { ...where, status: VehicleStatus.SUA_CHUA },
        }),
        this.prisma.agriculturalImplement.count({
          where: {
            ...where,
            OR: [
              { assignedUnitCode: null },
              { assignedUnitCode: '' },
              { assignedUnitCode: 'Chưa phân bổ' },
            ],
          },
        }),
      ]);

    return {
      totalImplements: total,
      attached,
      inDepot,
      maintenance,
      inWorkshop,
      unassignedUnit,
      condition: {
        good,
        wornOut: maintenance,
        needRepair,
      },
    };
  }

  async archive(id: number, reason: string, actor: OperationalActor) {
    if (reason.trim().length < 3) throw new BadRequestException('Nhập lý do loại biên MMTB, ít nhất 3 ký tự.');
    const current = await this.findOne(id, actor);
    if (current.currentVehicleId) throw new ConflictException('Tháo MMTB khỏi xe trước khi loại biên.');
    if (current.status === VehicleStatus.TAM_DUNG && isLiquidatedAssignedUnit(current.assignedUnitCode)) return current;
    const data = { status: VehicleStatus.TAM_DUNG, assignedUnitCode: LIQUIDATED_ASSIGNED_UNIT, managementUnitId: null };
    return this.prisma.$transaction(async tx => {
      const [transfer, loan] = await Promise.all([
        tx.fleetTransfer.findFirst({ where: { implementId: id, stage: { notIn: ['COMPLETED', 'RETURNED'] } }, select: { id: true } }),
        tx.fleetBorrowing.findFirst({ where: { implementId: id, stage: { in: RESERVED_BORROWING_STAGES } }, select: { id: true } }),
      ]);
      if (transfer || loan) throw new ConflictException('Hoàn tất hồ sơ điều chuyển hoặc mượn MMTB trước khi loại biên.');
      const updated = await tx.agriculturalImplement.update({ where: { id, updatedAt: current.updatedAt }, data });
      await tx.operationalAuditLog.create({ data: {
        entityType: OperationalEntityType.IMPLEMENT, entityId: id, actorId: actor.id, action: 'ARCHIVE_LIQUIDATED', reason: reason.trim(),
        oldValue: { status: current.status, assignedUnitCode: current.assignedUnitCode, managementUnitId: current.managementUnitId }, newValue: data,
      } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (['P2025', 'P2034'].includes(error?.code)) throw new ConflictException('Hồ sơ MMTB đã thay đổi. Tải lại trước khi loại biên.');
      throw error;
    });
  }

  /**
   * Import thiết bi tu file Excel (template "Thiet Bi Nong Cu THACO AGRI").
   *
   * Cot can thiet trong sheet:
   *   A  - MA_THIET_BI   (ma tai san / code, bat buoc)
   *   B  - TEN_THIET_BI  (ten thiet bi)
   *   C  - NHOM_TB       (ten nhom workbook: dung de xac dinh usageMode va sourceGroup)
   *   D  - DON_VI        (mã Khu liên hợp trong danh mục)
   *   E  - CHUNG_LOAI    (ImplementCategory enum string, optional)
   *   F  - MUC_DICH      (standardPurpose, optional)
   *
   * Quy tac phan loai usageMode theo NHOM_TB:
   *   - Nhom nong cu gan xe (dan cay, dan bua, ro-mooc, bom)   -> ATTACHABLE
   *   - May hoat dong doc lap (may phat, may bom doc lap)       -> STANDALONE
   *   - Phu kien cong trinh (gau, bua, dam taluy)              -> ATTACHABLE
   *   - Chua xac dinh hoac trong                               -> UNCLASSIFIED
   */
  async importFromWorkbook(buffer: Buffer, unit?: string): Promise<{ created: number; updated: number; skipped: number; errors: string[] }> {
    checkExcelSize(buffer.length);
    const wb = xlsxRead(buffer, { type: 'buffer', cellDates: true });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) throw new BadRequestException('File Excel khong co sheet nao.');
    const sheet = wb.Sheets[sheetName];
    const rows: any[] = xlsxUtils.sheet_to_json(sheet, { header: 1, defval: '' });

    // Bo qua hang tieu de (dong dau)
    const dataRows = rows.slice(1).filter((r: any[]) => r[0]?.toString().trim());
    if (!dataRows.length) throw new BadRequestException('File Excel khong co du lieu (kiem tra tu dong 2).');

    // Map ten nhom (NHOM_TB) -> usageMode
    const resolveUsageMode = (nhomTb: string): EquipmentUsageMode => {
      const g = nhomTb.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      // Phu kien gan co khi / nong cu keo theo -> ATTACHABLE
      if (
        g.includes('dan cay') || g.includes('bua') || g.includes('ro mooc') || g.includes('remooc') ||
        g.includes('xoi') || g.includes('rai phan') || g.includes('phun') ||
        g.includes('gau') || g.includes('bua pha da') || g.includes('dam taluy') ||
        g.includes('mo vit') || g.includes('khoan') || g.includes('cat beton') ||
        g.includes('phu kien') || g.includes('loi cuon') || g.includes('ban go') ||
        g.includes('attachable') || g.includes('gan xe') || g.includes('gan may')
      ) return EquipmentUsageMode.ATTACHABLE;
      // May hoat dong doc lap -> STANDALONE
      if (
        g.includes('may phat') || g.includes('may bom') && !g.includes('gan') ||
        g.includes('standalone') || g.includes('doc lap') || g.includes('tu hanh')
      ) return EquipmentUsageMode.STANDALONE;
      return EquipmentUsageMode.UNCLASSIFIED;
    };

    // Map ten enum category (truong hop khong khop -> null)
    const validCategories = new Set<string>(Object.values(ImplementCategory));
    const resolveCategory = (raw: string): ImplementCategory | undefined => {
      const v = raw?.toString().trim().toUpperCase();
      return validCategories.has(v) ? (v as ImplementCategory) : undefined;
    };

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i];
      const code = row[0]?.toString().trim();
      const name = row[1]?.toString().trim() || code;
      const nhomTb = row[2]?.toString().trim() || '';
      const rowUnit = row[3]?.toString().trim() || unit;
      const categoryRaw = row[4]?.toString().trim() || '';
      const purpose = row[5]?.toString().trim() || undefined;

      if (!code) { skipped++; continue; }

      const usageMode = resolveUsageMode(nhomTb);
      const category = resolveCategory(categoryRaw);

      try {
        await requireActiveComplex(this.prisma, rowUnit);
        const existing = await this.prisma.agriculturalImplement.findUnique({ where: { code } });
        if (existing) {
          await this.prisma.agriculturalImplement.update({
            where: { code },
            data: {
              name,
              usageMode,
              sourceGroup: nhomTb || null,
              ...(category ? { category } : {}),
              ...(purpose ? { standardPurpose: purpose } : {}),
              ...(rowUnit ? { unit: rowUnit } : {}),
            },
          });
          updated++;
        } else {
          const resolvedCategory: ImplementCategory = category ?? (
            usageMode === EquipmentUsageMode.ATTACHABLE ? ImplementCategory.DAN_CAY : ImplementCategory.RO_MOOC
          );
          await this.prisma.agriculturalImplement.create({
            data: {
              code,
              name,
              unit: rowUnit,
              usageMode,
              category: resolvedCategory,
              sourceGroup: nhomTb || null,
              standardPurpose: purpose,
              status: VehicleStatus.CHO_PHAN_CONG,
            },
          });
          created++;
        }
      } catch (e: any) {
        errors.push(`Dong ${i + 2} (${code}): ${e?.message ?? 'Loi khong xac dinh'}`);
        skipped++;
      }
    }

    return { created, updated, skipped, errors };
  }
}
