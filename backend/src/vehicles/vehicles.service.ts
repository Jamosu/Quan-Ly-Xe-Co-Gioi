import { interruptVehicleWork, workshopStatuses } from '../fleet-work/work-interruption';
import { requireAssignedAsset, requireAssetStatusAccess } from '../vehicles/asset-status';
import { receiptCatalogs } from '../common/utils/receipt-catalogs';
import { fuelQuotaForMeter, hasMultipleFuelQuotas } from '../common/utils/fuel-quota-meter';
import { FuelEvidence, assertFuelEvidence } from './vehicle-fuel-evidence';
import { DiaryControlsService } from '../fleet-operations/diary-controls.service';
import { requireOperation } from '../fleet-operations/technical-standards.service';
import { VehicleMeterChangeDto } from './dto/vehicle-meter-change.dto';
import { lockBorrowingAsset } from '../common/utils/fleet-borrowing';
import { unlink } from 'fs/promises';
import { privateDocumentPath } from '../fleet-operations/plan-extraction';
import { requireActiveComplex } from '../common/utils/active-complex';
import { assertEntryCreate, entryComplexes } from '../permissions/entry-scope';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  MaintenanceAlertTier,
  AlertCategory,
  AlertSeverity,
  CatalogType,
  OperationalEntityType,
  OperationalLocationType,
  Prisma,
  Role,
  Unit,
  WorkOrderStatus,
  VehicleStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { UpdateTelemetryDto } from './dto/update-telemetry.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { UpdateVehicleInspectionDto } from './dto/update-vehicle-inspection.dto';
import { httpsDocumentUrl } from '../common/utils/document-url';
import { VehicleFilterDto } from './dto/vehicle-filter.dto';
import { FleetHistoryFilterDto } from './dto/fleet-history-filter.dto';
import { fleetHistoryExtra } from './fleet-history-extra';
import { receivedLoanProfileScope } from './fleet-profile-history-access';
import { FLEET_MAINTENANCE_STANDARDS_ENABLED, permits, WORKSHOP_TICKET_TRACKING_ENABLED } from '../permissions/permission-catalog';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { hasGlobalOperationalAccess, OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/unit-operations-scope';
import { canonicalizeMasterDataValues } from '../common/utils/master-data-normalization';
import { normalizeMasterDataKey } from '../common/utils/master-data-normalization';
import { canonicalPurchaseCondition } from '../common/utils/purchase-condition';
import { canonicalFleetAttributes, recordOwnershipStatusAudit } from '../common/utils/fleet-catalog-attributes';
import { resolveAssetClassification, validateFleetGroup } from '../common/utils/fleet-groups';
import { changeRental, guardRentalEdit, rentalData, rentalFilterWhere, rentalOwnership, recordRentalAudit, rentalContractorHistory } from '../common/utils/rental';
import { PauseRentalDto, RenewRentalDto } from '../common/dto/rental.dto';
import { FleetIdentityValues } from '../common/utils/vehicle-identity';
import { assertFleetIdentity } from '../common/utils/fleet-identity-guard';
import { InitialFleetUnitDto } from '../common/dto/initial-fleet-unit.dto';
import { initialFleetUnit, auditInitialFleetUnit } from '../common/utils/initial-fleet-unit';
import { matchCatalog, catalogSuggestions } from '../common/utils/catalog-code';
import { validateImportManufacturer } from '../common/utils/import-manufacturer';
import { withVehicleFuelQuotas } from './vehicle-fuel-quota';
import { activeWorkshopTypes } from './active-workshop-types';
import { activeVehicleHold, needsTechnicalRelease, stopDailyVehicleWork, vehicleWorkBlockers, vehicleWorkRetired, withDailyVehicleWork } from '../common/utils/daily-vehicle-work';
import {
  isLiquidatedAssignedUnit,
  LIQUIDATED_ASSIGNED_UNIT,
  liquidatedVehicleWhere,
} from '../common/utils/vehicle-lifecycle';

const unitPersonnelFields = {
  managerName: true,
  managerPhone: true,
  responsibleEmployee: { select: { id: true, fullName: true, phone: true } },
} as const;

const vehicleWriteInclude = {
  defaultDriver: { select: { id: true, fullName: true, phone: true } },
  vehicleType: true,
  homeDepot: true,
  manufacturerRef: true,
  modelRef: true,
  currentImplements: true,
} satisfies Prisma.VehicleInclude;

const vehicleUpdateInclude = {
  ...vehicleWriteInclude,
  managementUnit: { include: { responsibleEmployee: unitPersonnelFields.responsibleEmployee } },
} satisfies Prisma.VehicleInclude;

export const isMovingLongEnough = (speedKmH: number | null | undefined, movingSince: Date | null | undefined, now: Date) =>
  speedKmH !== null && speedKmH !== undefined && speedKmH > 5 && !!movingSince && now.getTime() - movingSince.getTime() >= 60_000;

export const summarizeVehicleCounts = (counts: { vehicles: number; activeVehicles: number }) => ({
  total: counts.vehicles,
  active: counts.activeVehicles,
});

@Injectable()
export class VehiclesService {
  constructor(private prisma: PrismaService, private readonly maintenance: MaintenanceService, @Optional() private readonly diaryControls?: DiaryControlsService) {}

  contractorHistory(name: string, actor: OperationalActor) { return rentalContractorHistory(this.prisma, actor, name); }

  private async canonicalCatalogValue(type: CatalogType, value?: string | null): Promise<string | null | undefined> {
    if (type === CatalogType.PURCHASE_CONDITION) value = canonicalPurchaseCondition(value) ?? value;
    if (value === undefined || value === null) return value;
    const name = value.normalize('NFC').trim().replace(/\s+/g, ' ');
    const normalizedKey = normalizeMasterDataKey(name);
    if (!normalizedKey) return null;
    const items=await this.prisma.catalogItem.findMany({where:{type,status:'HOAT_DONG',deletedUser:null},select:{id:true,code:true,name:true,type:true}});
    const item=matchCatalog(name,items,type);
    if(item)return item.name;
    throw new BadRequestException(`Giá trị "${name}" chưa khớp danh mục ${type}. Gợi ý: ${catalogSuggestions(name,items).join(', ')||'chọn danh mục có sẵn'}. Không tự thêm danh mục.`);
  }

  private async canonicalVehicleReferences(dto: Pick<CreateVehicleDto, 'origin' | 'purchaseCondition' | 'supplier' | 'companyOwner' | 'assignedUnitCode' | 'currentLocationName'>) {
    const [origin, purchaseCondition, supplier, companyOwner, units, locations] = await Promise.all([
      this.canonicalCatalogValue(CatalogType.VEHICLE_ORIGIN, dto.origin),
      this.canonicalCatalogValue(CatalogType.PURCHASE_CONDITION, dto.purchaseCondition),
      this.canonicalCatalogValue(CatalogType.SUPPLIER, dto.supplier),
      this.canonicalCatalogValue(CatalogType.COMPANY_OWNER, dto.companyOwner),
      dto.assignedUnitCode ? this.prisma.driverManagementUnit.findMany({ where: { status: 'ACTIVE' }, select: { name: true, code: true } }) : [],
      dto.currentLocationName ? this.prisma.operationalLocation.findMany({ where: { active: true }, select: { name: true } }) : [],
    ]);
    const assignedUnitCode = dto.assignedUnitCode === undefined ? undefined : dto.assignedUnitCode === null ? null
      : canonicalizeMasterDataValues([dto.assignedUnitCode], units.flatMap((item) => [item.name, item.code]))[0] || null;
    const currentLocationName = dto.currentLocationName === undefined ? undefined : dto.currentLocationName === null ? null
      : canonicalizeMasterDataValues([dto.currentLocationName], locations.map((item) => item.name))[0] || null;
    return { origin, purchaseCondition, supplier, companyOwner, assignedUnitCode, currentLocationName };
  }

  private async vehicleScope(actor: OperationalActor, profileRead = false): Promise<Prisma.VehicleWhereInput> {
    if (actor.role === Role.SUPER_ADMIN || actor.role === Role.DISPATCHER) return {};
    if (actor.role === Role.DRIVER) {
      return { OR: [{ defaultDriverId: actor.id }, { secondaryDriverId: actor.id }, { assignedUsers: { some: { id: actor.id } } }] };
    }
    const allowedIds = await scopedManagementUnitIds(this.prisma, actor);
    if (actor.permissionGroupId) return { OR: [
      { managementUnitId: { in: allowedIds ?? [] } },
      { managementUnitId: null, complexCode: { in: await entryComplexes(this.prisma, actor) } },
      ...(profileRead ? receivedLoanProfileScope(actor, allowedIds ?? []) : []),
    ] };
    return { managementUnitId: { in: allowedIds ?? [] } };
  }

  private async resolveHomeDepotId(dto: {
    homeDepotId?: number;
    currentLocationName?: string;
    complexCode?: string;
  }) {
    if (dto.homeDepotId) {
      const depot = await this.prisma.operationalLocation.findFirst({
        where: {
          id: dto.homeDepotId,
          type: OperationalLocationType.DEPOT,
          active: true,
          ...(dto.complexCode ? { complexCode: dto.complexCode } : {}),
        },
        select: { id: true },
      });
      if (!depot) {
        throw new NotFoundException(`Không tìm thấy bãi tập kết #${dto.homeDepotId}`);
      }
      return depot.id;
    }

    const locationName = dto.currentLocationName?.trim();
    if (!locationName) return undefined;

    const depot = await this.prisma.operationalLocation.findFirst({
      where: {
        name: locationName,
        type: OperationalLocationType.DEPOT,
        active: true,
        ...(dto.complexCode ? { complexCode: dto.complexCode } : {}),
      },
      select: { id: true },
    });
    return depot?.id;
  }

  private async assertVehicleIdentity(db: Prisma.TransactionClient, dto: FleetIdentityValues, current?: FleetIdentityValues) {
    await assertFleetIdentity(db,'VEHICLE',dto,current);
  }

  async create(dto: CreateVehicleDto, actor: OperationalActor, initial?:InitialFleetUnitDto) {
    if (dto.imageUrl) dto.imageUrl = httpsDocumentUrl(dto.imageUrl);
    if (hasMultipleFuelQuotas(dto)) throw new BadRequestException('Mỗi xe chỉ được có một định mức: lít/giờ hoặc lít/km.');
    if (dto.managerName?.trim() || dto.managerPhone?.trim()) throw new BadRequestException('Phân công nhân sự và SĐT tại Cơ cấu đơn vị → Nhân sự phụ trách.');
    if (dto.complexCode && dto.unit && dto.complexCode !== dto.unit) throw new BadRequestException('Mã Khu liên hợp trên hồ sơ xe không khớp.');
    const complexCode = await requireActiveComplex(this.prisma, dto.complexCode ?? dto.unit);
    dto = { ...dto, complexCode, unit: complexCode };
    if(initial && !initial.receiptSource)dto={...dto,...await validateImportManufacturer(this.prisma,dto)};
    await validateFleetGroup(this.prisma, dto.assetGroup);
    if (dto.managementUnitId || dto.assignedUnitCode?.trim()) throw new BadRequestException('Xe/MMTB mới phải tạo hồ sơ chưa phân bổ, sau đó xác nhận tại Tiếp nhận xe/MMTB.');
    if (!initial?.initialUnitId && actor.role !== Role.SUPER_ADMIN && actor.role !== Role.DISPATCHER) await assertEntryCreate(this.prisma,actor,complexCode,rentalOwnership(dto.catalogAttributes));
    const { clearReview, ...classification } = await resolveAssetClassification(this.prisma, dto);
    const hoursSinceLastService = dto.hoursSinceLastService || 0;
    const alertTier = MaintenanceAlertTier.GREEN;
    const homeDepotId = await this.resolveHomeDepotId(dto);
    const canonicalReferences = initial?.receiptSource ? { origin: dto.origin, purchaseCondition: dto.purchaseCondition, supplier: dto.supplier, companyOwner: dto.companyOwner, currentLocationName: dto.currentLocationName, assignedUnitCode: undefined } : await this.canonicalVehicleReferences(dto);
    const rental = rentalData(dto, rentalOwnership(dto.catalogAttributes));

    // Auto-resolve manufacturerRefId if only manufacturer name is passed
    let manufacturerRefId = dto.manufacturerRefId;
    if (!manufacturerRefId && dto.manufacturer) {
      const mf = await this.prisma.vehicleManufacturer.findFirst({
        where: { name: { equals: dto.manufacturer } },
        select: { id: true },
      });
      if (mf) manufacturerRefId = mf.id;
    }

    // Auto-resolve modelRefId if modelName is passed
    let modelRefId = dto.modelRefId;
    if (!modelRefId && dto.modelName && manufacturerRefId) {
      const m = await this.prisma.vehicleModel.findFirst({
        where: { name: { equals: dto.modelName }, manufacturerId: manufacturerRefId },
        select: { id: true },
      });
      if (m) modelRefId = m.id;
    }

    const save = async (db: Prisma.TransactionClient, assignment?:Awaited<ReturnType<typeof initialFleetUnit>>) => {
      await assertFleetIdentity(db, 'VEHICLE', dto, undefined, !!initial?.receiptSource);
      const receipt = initial?.receiptSource ? await receiptCatalogs(db, initial.receiptSource, actor) : undefined;
      if (dto.gpsIcon && !await db.catalogItem.findFirst({ where: { type: 'GPS_VEHICLE_ICON', code: dto.gpsIcon, status: 'HOAT_DONG', deletedUser: null }, select: { id: true } })) throw new BadRequestException('Chọn biểu tượng GPS đang hoạt động trong danh mục.');
      return db.vehicle.create({
      data: {
        ...dto,
        ...classification,
        ...rental,
        catalogAttributes: receipt ? { ...dto.catalogAttributes, ...receipt.attributes, receiptSource: JSON.stringify(initial!.receiptSource) } : await canonicalFleetAttributes(this.prisma, dto.catalogAttributes, undefined, false, undefined, dto.manufactureYear, dto.purchaseCondition),
        ...canonicalReferences,
        manufacturerRefId,
        modelRefId,
        ...receipt?.references,
        homeDepotId,
        ...(assignment?{...assignment.common,complexCode:assignment.target.complexCode,regionCode:assignment.region||dto.regionCode||null,homeDepotId:homeDepotId??assignment.target.mainDepotId,currentLocationName:canonicalReferences.currentLocationName??assignment.target.mainDepot?.name??null}:{}),
        alertTier,
        status: VehicleStatus.CHO_PHAN_CONG,
        allocationDate: assignment?.date || null,
        lastGpsUpdate: dto.lastGpsUpdate ? new Date(dto.lastGpsUpdate) : null,
      },
      include: vehicleWriteInclude,
    });
    };
    const isRental = rentalOwnership(dto.catalogAttributes) === 'THUÊ';
    const created = await this.prisma.$transaction(async tx => {
      const assignment=await initialFleetUnit(tx,actor,complexCode,rentalOwnership(dto.catalogAttributes),initial);
      const result = await save(tx,assignment);
      await auditInitialFleetUnit(tx,'VEHICLE',result.id,actor,assignment);
      if (initial?.receiptSource) await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: result.id, actorId: actor.id, action: 'FLEET_RECEIPT_IMPORT', newValue: { code: result.code, receiptSource: initial.receiptSource as Prisma.InputJsonObject } } });
      if (isRental) await recordRentalAudit(tx, 'VEHICLE', result.id, actor, {}, result, 'RENTAL_CREATE');
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (['P2002', 'P2034'].includes(error?.code)) throw new ConflictException('Mã MMTB, biển số hoặc hồ sơ vừa được cập nhật. Tải lại và kiểm tra dữ liệu dùng chung.');
      throw error;
    });
    if (FLEET_MAINTENANCE_STANDARDS_ENABLED || actor.application === 'UNIT_DISPATCH') await this.maintenance.refreshVehicleOccurrences(created.id);
    const profile = await this.prisma.vehicle.findUnique({
      where: { id: created.id, complexCode: created.complexCode, managementUnitId: created.managementUnitId },
      include: vehicleWriteInclude,
    });
    return (await withVehicleFuelQuotas(this.prisma, [profile ?? created]))[0];
  }

  async workshopProgress(ownership: string, actor: OperationalActor) {
    if (ownership !== 'KLH' && ownership !== 'THUÊ') throw new BadRequestException('Chọn nguồn xe.');
    const scope = await this.vehicleScope(actor, true);
    const vehicle = { is: { AND: [scope, rentalFilterWhere({ ownership })] } };
    const select = {
      code: true, name: true, plate: true, inspectionExpiryDate: true,
      complexCode: true, regionCode: true, managementUnitId: true,
    } as const;
    // Appointments are alerts until the workshop actually receives the vehicle.
    const [tickets, plans] = await this.prisma.$transaction([
      this.prisma.workshopRequest.findMany({
        where: { code: { startsWith: 'QLSC-' }, type: { in: ['REPAIR', 'MAINTENANCE'] }, vehicle },
        orderBy: [{ lastProcessedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true, type: true, status: true, incidentLocation: true, issueDescription: true,
          createdAt: true, startedAt: true, plannedEndAt: true, completedAt: true, lastProcessedAt: true,
          resolution: true, vehicle: { select },
        },
      }),
      this.prisma.alertEvent.findMany({
        where: { alertType: 'QLSC_PLAN', sourceType: 'WorkshopAppointment', status: { in: ['OPEN', 'IN_PROGRESS'] }, vehicle },
        select: { id: true, message: true, location: true, createdAt: true, updatedAt: true, metadataJson: true, vehicle: { select } },
      }),
    ]);
    return [...tickets, ...plans.map(p => {
      const meta = p.metadataJson as { appointment?: number; eta?: number } | null;
      return {
        id: -p.id, type: 'MAINTENANCE', status: 'PLANNED', incidentLocation: p.location,
        issueDescription: p.message, createdAt: p.createdAt, lastProcessedAt: p.updatedAt,
        appointmentAt: meta?.appointment ? new Date(meta.appointment) : null,
        plannedEndAt: meta?.eta ? new Date(meta.eta) : null, vehicle: p.vehicle,
      };
    })];
  }

  async findAll(filter: VehicleFilterDto, actor: OperationalActor) {
    const {
      page = 1,
      limit = 20,
      search,
      complexCode,
      managementUnitId,
      managerUserId,
      regionCode,
      assignedUnitCode,
      currentLocationName,
      assetGroup,
      vehicleTypeId,
      vehicleTypeCode,
      category,
      manufacturer,
      manufacturerRefId,
      modelName,
      modelRefId,
      origin,
      manufactureYear,
      unit,
      bravoCode,
      status,
      alertTier,
      operationalDomain,
      isAssignable,
      hasGps,
      hasDriver,
    } = filter;
    const skip = (page - 1) * limit;

    const where: Prisma.VehicleWhereInput = { ...rentalFilterWhere(filter) };
    if (managementUnitId) await assertManagementUnitAccess(this.prisma, actor, managementUnitId);
    Object.assign(where, managementUnitId ? { managementUnitId } : await this.vehicleScope(actor, true));
    if (managerUserId) {
      if (managerUserId === -1) {
        const now = new Date();
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: [{ managerName: null }, { managerName: '' }] },
          {
            OR: [
              { managementUnitId: null },
              { managementUnit: { managerAssignments: { none: { managerType: 'PRIMARY', effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } } } },
            ],
          },
        ];
      } else {
        const now = new Date();
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          {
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
          },
        ];
      }
    }

    if (complexCode && complexCode !== 'ALL') where.complexCode = complexCode;
    if (category) where.category = category;
    if (assetGroup) where.assetGroup = assetGroup;
    if (vehicleTypeId) where.vehicleTypeId = vehicleTypeId;
    if (vehicleTypeCode || operationalDomain || isAssignable !== undefined) {
      where.vehicleType = {
        ...(vehicleTypeCode ? { code: vehicleTypeCode } : {}),
        ...(operationalDomain ? { operationalDomain } : {}),
        ...(isAssignable !== undefined ? { isAssignable } : {}),
      };
    }
    if (unit) where.unit = unit;
    if (regionCode) {
      if (regionCode === '__UNASSIGNED__' || regionCode === 'UNASSIGNED') {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: [{ regionCode: null }, { regionCode: '' }] },
        ];
      } else {
        where.regionCode = regionCode;
      }
    }
    if (assignedUnitCode) {
      if (assignedUnitCode === '__UNASSIGNED__' || assignedUnitCode === 'UNASSIGNED') {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { managementUnitId: null },
        ];
      } else {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { managementUnit: { name: assignedUnitCode } },
        ];
      }
    }
    if (currentLocationName) {
      if (currentLocationName === '__UNASSIGNED__' || currentLocationName === 'UNASSIGNED') {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { homeDepotId: null },
        ];
      } else {
        where.homeDepot = { name: currentLocationName };
      }
    }
    if (bravoCode) where.bravoCode = { contains: bravoCode };
    if (manufacturerRefId) where.manufacturerRefId = manufacturerRefId;
    else if (manufacturer) {
      if (manufacturer === '__UNASSIGNED__' || manufacturer === 'UNASSIGNED') {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: [{ manufacturer: null }, { manufacturer: '' }] },
        ];
      } else {
        where.manufacturer = { contains: manufacturer };
      }
    }
    if (modelRefId) where.modelRefId = modelRefId;
    else if (modelName) {
      if (modelName === '__UNASSIGNED__' || modelName === 'UNASSIGNED') {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: [{ modelName: null }, { modelName: '' }] },
        ];
      } else {
        where.modelName = { contains: modelName };
      }
    }
    if (origin) {
      if (origin === '__UNASSIGNED__' || origin === 'UNASSIGNED') {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: [{ origin: null }, { origin: '' }] },
        ];
      } else {
        where.origin = { contains: origin };
      }
    }
    if (manufactureYear) {
      if (manufactureYear === -1) {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: [{ manufactureYear: null }, { manufactureYear: 0 }] },
        ];
      } else {
        where.manufactureYear = manufactureYear;
      }
    }
    if (status === 'LIQUIDATED') {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { status: VehicleStatus.TAM_DUNG },
        liquidatedVehicleWhere,
      ];
    } else if (status === VehicleStatus.TAM_DUNG) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { status: VehicleStatus.TAM_DUNG },
        { NOT: liquidatedVehicleWhere },
      ];
    } else if (status) {
      if (status === 'HOAT_DONG' || status === 'SAN_SANG' || status === 'READY') {
        where.status = { in: [VehicleStatus.HOAT_DONG, VehicleStatus.CHO_PHAN_CONG] };
      } else if (Object.values(VehicleStatus).includes(status as VehicleStatus)) {
        where.status = status as VehicleStatus;
      }
    }
    if (hasGps === true) where.gpsImei = { not: null };
    if (hasGps === false) where.gpsImei = null;
    if (hasDriver === true) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        {
          OR: [
            { defaultDriverId: { not: null } },
            { managerName: { not: null } },
          ],
        },
      ];
    } else if (hasDriver === false) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { defaultDriverId: null },
        { OR: [{ managerName: null }, { managerName: '' }] },
      ];
    }

    if (search && search.trim()) {
      const q = search.trim();
      const matches: Prisma.VehicleWhereInput[] = [
        { code: { contains: q } },
        { oldCode: { contains: q } },
        { plate: { contains: q } },
        { name: { contains: q } },
        { bravoCode: { contains: q } },
        { assetCode: { contains: q } },
        { modelName: { contains: q } },
        { manufacturer: { contains: q } },
        { vehicleSubtype: { contains: q } },
        { vehicleType: { name: { contains: q } } },
        { vehicleType: { code: { contains: q } } },
        { frameNumber: { contains: q } },
        { engineNumber: { contains: q } },
        { assignedUnitCode: { contains: q } },
        { currentLocationName: { contains: q } },
        { managerName: { contains: q } },
        { notes: { contains: q } },
        { supplier: { contains: q } },
      ];
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { OR: matches },
      ];
    }

    const isBulk = limit > 500;
    const includeQuery: Prisma.VehicleInclude = isBulk
      ? {
          vehicleType: {
            select: {
              id: true,
              code: true,
              name: true,
              assetGroup: true,
              operationalDomain: true,
              implementRequirement: true,
              isAssignable: true,
            },
          },
          defaultDriver: {
            select: { id: true, fullName: true, phone: true },
          },
          homeDepot: true,
          managementUnit: {
            select: {
              id: true,
              code: true,
              name: true,
              complexCode: true,
              mainDepot: true,
              ...unitPersonnelFields,
              managerAssignments: {
                where: { managerType: 'PRIMARY', effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] },
                select: { manager: { select: { id: true, fullName: true, phone: true } } },
                orderBy: { effectiveFrom: 'desc' },
                take: 1,
              },
            },
          },
        }
      : {
          vehicleType: {
            select: {
              id: true,
              code: true,
              name: true,
              assetGroup: true,
              defaultMaintenanceHours: true,
              defaultFuelQuotaRate: true,
              defaultFuelQuotaUnit: true,
              operationalDomain: true,
              implementRequirement: true,
              isAssignable: true,
            },
          },
          manufacturerRef: {
            select: {
              id: true,
              name: true,
              countryName: true,
            },
          },
          modelRef: {
            select: {
              id: true,
              name: true,
            },
          },
          defaultDriver: {
            select: { id: true, fullName: true, phone: true },
          },
          homeDepot: true,
          managementUnit: {
            select: {
              id: true,
              code: true,
              name: true,
              complexCode: true,
              mainDepot: true,
              ...unitPersonnelFields,
              managerAssignments: {
                where: { managerType: 'PRIMARY', effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] },
                select: { manager: { select: { id: true, fullName: true, phone: true } } },
                orderBy: { effectiveFrom: 'desc' },
                take: 1,
              },
            },
          },
          currentImplements: {
            select: {
              id: true,
              code: true,
              name: true,
              category: true,
            },
          },
          _count: {
            select: {
              maintenanceRecords: true,
              repairTickets: true,
            },
          },
        };

    const [total, items] = await Promise.all([
      this.prisma.vehicle.count({ where }),
      this.prisma.vehicle.findMany({
        where,
        skip,
        take: limit,
        include: includeQuery,
        orderBy: [{ id: 'asc' }],
      }),
    ]);

    const vehicles = await withDailyVehicleWork(this.prisma, await withVehicleFuelQuotas(this.prisma, items));
    const workshopTypes = filter.workshopActivity ? await activeWorkshopTypes(this.prisma, vehicles.map(vehicle => vehicle.id)) : null;
    return {
      items: workshopTypes ? vehicles.map(vehicle => ({
        ...vehicle, activeWorkshopTypes: [...(workshopTypes.get(vehicle.id) ?? [])],
      })) : vehicles,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findAssignments(filter: VehicleFilterDto, actor: OperationalActor) {
    const page = filter.page ?? 1;
    const limit = filter.limit ?? 4000;
    const skip = (page - 1) * limit;

    const where: Prisma.VehicleWhereInput = { ...rentalFilterWhere(filter) };
    if (filter.managementUnitId) await assertManagementUnitAccess(this.prisma, actor, filter.managementUnitId);
    Object.assign(where, filter.managementUnitId ? { managementUnitId: filter.managementUnitId } : await this.vehicleScope(actor));
    if (filter.complexCode && filter.complexCode !== 'ALL') {
      where.complexCode = filter.complexCode;
    }
    if (filter.isAssignable !== undefined) {
      where.vehicleType = { isAssignable: filter.isAssignable };
    }

    const [total, items] = await Promise.all([
      this.prisma.vehicle.count({ where }),
      this.prisma.vehicle.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          code: true,
          plate: true,
          name: true,
          assetGroup: true,
          catalogAttributes: true,
          rentalContractNumber: true, rentalContractor: true,
          rentalStartDate: true,
          rentalEndDate: true,
          rentalState: true,
          unit: true,
          complexCode: true,
          regionCode: true,
          assignedUnitCode: true,
          managementUnitId: true,
          allocationDate: true,
          category: true,
          inspectionDate: true,
          inspectionExpiryDate: true,
          nextInspectionDate: true,
          gpsImei: true,
          managementUnit: { select: { id: true, code: true, name: true, ...unitPersonnelFields } },
          createdAt: true,
          updatedAt: true,
          conditionStatus: true,
          transferHistory: true,
          notes: true,
          status: true,
          currentLocationName: true,
          managerName: true,
          managerPhone: true,
          vehicleType: {
            select: { id: true, code: true, name: true, assetGroup: true, isAssignable: true },
          },
          defaultDriver: {
            select: { id: true, fullName: true, phone: true },
          },
        },
        orderBy: { id: 'asc' },
      }),
    ]);

    return {
      items: await withDailyVehicleWork(this.prisma, items),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getFilterOptions(filter: VehicleFilterDto | undefined, actor: OperationalActor) {
    const nonNull = { not: null };

    const actorScope = await this.vehicleScope(actor, true);

    // Helper to build scoped where condition while omitting a specific dimension (for self-filtering)
    const buildFilterWhere = (omitField?: string): Prisma.VehicleWhereInput => {
      const where: Prisma.VehicleWhereInput = { ...actorScope, ...rentalFilterWhere(filter) };
      if (!filter) return where;
      if (omitField !== 'complexCode' && filter.complexCode && filter.complexCode !== 'ALL') where.complexCode = filter.complexCode;
      if (omitField !== 'category' && filter.category) where.category = filter.category;
      if (omitField !== 'assetGroup' && filter.assetGroup) where.assetGroup = filter.assetGroup;
      if (omitField !== 'vehicleTypeId' && filter.vehicleTypeId) where.vehicleTypeId = filter.vehicleTypeId;
      if (filter.vehicleTypeCode || filter.operationalDomain || filter.isAssignable !== undefined) {
        where.vehicleType = {
          ...(filter.vehicleTypeCode ? { code: filter.vehicleTypeCode } : {}),
          ...(filter.operationalDomain ? { operationalDomain: filter.operationalDomain } : {}),
          ...(filter.isAssignable !== undefined ? { isAssignable: filter.isAssignable } : {}),
        };
      }
      if (omitField !== 'unit' && filter.unit) where.unit = filter.unit;
      if (omitField !== 'regionCode' && filter.regionCode) {
        if (filter.regionCode === '__UNASSIGNED__' || filter.regionCode === 'UNASSIGNED') {
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { OR: [{ regionCode: null }, { regionCode: '' }] },
          ];
        } else {
          where.regionCode = filter.regionCode;
        }
      }
      if (omitField !== 'assignedUnitCode' && filter.assignedUnitCode) {
        if (filter.assignedUnitCode === '__UNASSIGNED__' || filter.assignedUnitCode === 'UNASSIGNED') {
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { managementUnitId: null },
          ];
        } else {
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { managementUnit: { name: filter.assignedUnitCode } },
          ];
        }
      }
      if (omitField !== 'currentLocationName' && filter.currentLocationName) {
        if (filter.currentLocationName === '__UNASSIGNED__' || filter.currentLocationName === 'UNASSIGNED') {
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { homeDepotId: null },
          ];
        } else {
          where.homeDepot = { name: filter.currentLocationName };
        }
      }
      if (omitField !== 'bravoCode' && filter.bravoCode) where.bravoCode = { contains: filter.bravoCode };
      if (omitField !== 'manufacturer' && filter.manufacturerRefId) where.manufacturerRefId = filter.manufacturerRefId;
      else if (omitField !== 'manufacturer' && filter.manufacturer) {
        if (filter.manufacturer === '__UNASSIGNED__' || filter.manufacturer === 'UNASSIGNED') {
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { OR: [{ manufacturer: null }, { manufacturer: '' }] },
          ];
        } else {
          where.manufacturer = { contains: filter.manufacturer };
        }
      }
      if (omitField !== 'model' && filter.modelRefId) where.modelRefId = filter.modelRefId;
      else if (omitField !== 'model' && filter.modelName) {
        if (filter.modelName === '__UNASSIGNED__' || filter.modelName === 'UNASSIGNED') {
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { OR: [{ modelName: null }, { modelName: '' }] },
          ];
        } else {
          where.modelName = { contains: filter.modelName };
        }
      }
      if (omitField !== 'origin' && filter.origin) {
        if (filter.origin === '__UNASSIGNED__' || filter.origin === 'UNASSIGNED') {
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { OR: [{ origin: null }, { origin: '' }] },
          ];
        } else {
          where.origin = filter.origin;
        }
      }
      if (omitField !== 'manufactureYear' && filter.manufactureYear) {
        if (filter.manufactureYear === -1) {
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { OR: [{ manufactureYear: null }, { manufactureYear: 0 }] },
          ];
        } else {
          where.manufactureYear = filter.manufactureYear;
        }
      }
      if (omitField !== 'status' && filter.status) {
        if (filter.status === 'HOAT_DONG' || filter.status === 'SAN_SANG' || filter.status === 'READY') {
          where.status = { in: [VehicleStatus.HOAT_DONG, VehicleStatus.CHO_PHAN_CONG] };
        } else if (Object.values(VehicleStatus).includes(filter.status as VehicleStatus)) {
          where.status = filter.status as VehicleStatus;
        }
      }
      if (omitField !== 'alertTier' && filter.alertTier) where.alertTier = filter.alertTier;
      if (omitField !== 'manager' && filter.managerUserId) {
        if (filter.managerUserId === -1) {
          const now = new Date();
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            { OR: [{ managerName: null }, { managerName: '' }] },
            {
              OR: [
                { managementUnitId: null },
                { managementUnit: { managerAssignments: { none: { managerType: 'PRIMARY', effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } } } },
              ],
            },
          ];
        } else {
          const now = new Date();
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
            {
              managementUnit: {
                managerAssignments: {
                  some: {
                    managerUserId: filter.managerUserId,
                    managerType: 'PRIMARY',
                    effectiveFrom: { lte: now },
                    OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
                  },
                },
              },
            },
          ];
        }
      }
      if (filter.hasGps === true) where.gpsImei = { not: null };
      if (filter.hasGps === false) where.gpsImei = null;
      if (filter.hasDriver === true) {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: [{ defaultDriverId: { not: null } }, { managerName: { not: null } }] },
        ];
      } else if (filter.hasDriver === false) {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { defaultDriverId: null },
          { OR: [{ managerName: null }, { managerName: '' }] },
        ];
      }
      return where;
    };

    const baseWhere = buildFilterWhere();
    const whereForYears = buildFilterWhere('manufactureYear');
    const whereForOrigins = buildFilterWhere('origin');
    const whereForUnits = buildFilterWhere('assignedUnitCode');
    const whereForLocations = buildFilterWhere('currentLocationName');
    const whereForManagers = buildFilterWhere('manager');
    const whereForManufacturers = buildFilterWhere('manufacturer');
    const whereForModels = buildFilterWhere('model');
    const whereForRegions = buildFilterWhere('regionCode');

    const [
      complexes,
      regions,
      assignedUnits,
      locations,
      assetGroups,
      originGroups,
      yearGroups,
      vehicleTypes,
      masterManufacturers,
      masterModels,
      purchaseConditionList,
      supplierList,
      ownerList,
      catalogUnits,
      catalogLocations,
      referenceCatalogs,
      managerAssignments,
      unassignedUnitCount,
      unassignedLocationCount,
      unassignedManagerCount,
      unassignedManufacturerCount,
      unassignedModelCount,
      unassignedOriginCount,
      unassignedYearCount,
      unassignedRegionCount,
    ] = await Promise.all([
      this.prisma.vehicle.groupBy({
        by: ['complexCode'],
        _count: { id: true },
        where: { ...baseWhere, complexCode: { not: '' } },
        orderBy: { complexCode: 'asc' },
      }),
      this.prisma.vehicle.groupBy({
        by: ['regionCode'],
        _count: { id: true },
        where: {
          ...baseWhere,
          regionCode: nonNull,
        },
        orderBy: { regionCode: 'asc' },
      }),
      this.prisma.driverManagementUnit.findMany({
        where: {
          status: 'ACTIVE',
          vehicles: { some: whereForUnits },
        },
        select: { name: true, _count: { select: { vehicles: { where: whereForUnits } } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.operationalLocation.findMany({
        where: {
          active: true,
          depotVehicles: { some: whereForLocations },
        },
        select: { name: true, _count: { select: { depotVehicles: { where: whereForLocations } } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.vehicle.groupBy({
        by: ['assetGroup'],
        _count: { id: true },
        where: {
          ...baseWhere,
          assetGroup: nonNull,
        },
        orderBy: { assetGroup: 'asc' },
      }),
      // Only origins that have vehicles matching the current query
      this.prisma.vehicle.groupBy({
        by: ['origin'],
        _count: { id: true },
        where: {
          ...whereForOrigins,
          origin: { not: null, notIn: [''] },
        },
        orderBy: { origin: 'asc' },
      }),
      // Only years that have vehicles matching the current query
      this.prisma.vehicle.groupBy({
        by: ['manufactureYear'],
        _count: { id: true },
        where: {
          ...whereForYears,
          manufactureYear: { not: null, gt: 0 },
        },
        orderBy: { manufactureYear: 'desc' },
      }),
      this.prisma.vehicleType.findMany({
        where: {
          NOT: { code: { startsWith: 'KM_TH_' } },
          OR: [{ active: true }, { vehicles: { some: baseWhere } }],
          ...(filter?.isAssignable !== undefined ? { isAssignable: filter.isAssignable } : {}),
          ...(filter?.operationalDomain ? { operationalDomain: filter.operationalDomain } : {}),
          ...(filter?.assetGroup ? { assetGroup: filter.assetGroup } : {}),
        },
        select: {
          id: true,
          code: true,
          name: true,
          assetGroup: true,
          category: true,
          _count: { select: { vehicles: { where: baseWhere } } },
        },
        orderBy: [{ assetGroup: 'asc' }, { name: 'asc' }],
      }),
      // Master Data: Manufacturers with vehicle count matching active filters
      this.prisma.vehicleManufacturer.findMany({
        where: { active: true, vehicles: { some: baseWhere } },
        select: {
          id: true,
          name: true,
          countryName: true,
          _count: { select: { vehicles: { where: baseWhere } } },
        },
        orderBy: { name: 'asc' },
      }),
      // Master Data: Models with manufacturer info matching active filters
      this.prisma.vehicleModel.findMany({
        where: { active: true, vehicles: { some: baseWhere } },
        select: {
          id: true,
          name: true,
          manufacturerId: true,
          categoryHint: true,
          _count: { select: { vehicles: { where: baseWhere } } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.vehicle.findMany({
        where: { purchaseCondition: { not: null, notIn: [''] } },
        select: { purchaseCondition: true },
        distinct: ['purchaseCondition'],
        orderBy: { purchaseCondition: 'asc' },
      }),
      this.prisma.vehicle.findMany({
        where: { supplier: { not: null, notIn: [''] } },
        select: { supplier: true },
        distinct: ['supplier'],
        orderBy: { supplier: 'asc' },
      }),
      this.prisma.vehicle.findMany({
        where: { companyOwner: { not: null, notIn: [''] } },
        select: { companyOwner: true },
        distinct: ['companyOwner'],
        orderBy: { companyOwner: 'asc' },
      }),
      this.prisma.driverManagementUnit.findMany({
        where: {
          status: 'ACTIVE',
          ...(filter?.complexCode && filter.complexCode !== 'ALL' ? { complexCode: filter.complexCode } : {}),
        },
        select: { name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.operationalLocation.findMany({
        where: {
          active: true,
          ...(filter?.complexCode && filter.complexCode !== 'ALL' ? { complexCode: filter.complexCode } : {}),
        },
        select: { name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.catalogItem.findMany({
        where: {
          status: 'HOAT_DONG',
          type: { in: [CatalogType.VEHICLE_ORIGIN, CatalogType.PURCHASE_CONDITION, CatalogType.SUPPLIER, CatalogType.COMPANY_OWNER] },
        },
        select: { type: true, name: true },
      }),
      this.prisma.managementUnitManagerAssignment.findMany({
        where: {
          managerType: 'PRIMARY',
          effectiveFrom: { lte: new Date() },
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }],
          managementUnit: { vehicles: { some: baseWhere } },
        },
        select: {
          manager: { select: { id: true, fullName: true, phone: true } },
          managementUnit: { select: { _count: { select: { vehicles: { where: baseWhere } } } } },
        },
      }),
      // Unassigned counts for various dimensions
      this.prisma.vehicle.count({
        where: {
          ...whereForUnits,
          managementUnitId: null,
          NOT: liquidatedVehicleWhere,
        },
      }),
      this.prisma.vehicle.count({
        where: {
          ...whereForLocations,
          homeDepotId: null,
          NOT: liquidatedVehicleWhere,
        },
      }),
      this.prisma.vehicle.count({
        where: {
          ...whereForManagers,
          NOT: liquidatedVehicleWhere,
          AND: [
            ...(Array.isArray(whereForManagers.AND) ? whereForManagers.AND : whereForManagers.AND ? [whereForManagers.AND] : []),
            { OR: [{ managerName: null }, { managerName: '' }] },
            {
              OR: [
                { managementUnitId: null },
                { managementUnit: { managerAssignments: { none: { managerType: 'PRIMARY', effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] } } } },
              ],
            },
          ],
        },
      }),
      this.prisma.vehicle.count({
        where: {
          ...whereForManufacturers,
          NOT: liquidatedVehicleWhere,
          OR: [{ manufacturer: null }, { manufacturer: '' }],
        },
      }),
      this.prisma.vehicle.count({
        where: {
          ...whereForModels,
          NOT: liquidatedVehicleWhere,
          OR: [{ modelName: null }, { modelName: '' }],
        },
      }),
      this.prisma.vehicle.count({
        where: {
          ...whereForOrigins,
          NOT: liquidatedVehicleWhere,
          OR: [{ origin: null }, { origin: '' }],
        },
      }),
      this.prisma.vehicle.count({
        where: {
          ...whereForYears,
          NOT: liquidatedVehicleWhere,
          OR: [{ manufactureYear: null }, { manufactureYear: 0 }],
        },
      }),
      this.prisma.vehicle.count({
        where: {
          ...whereForRegions,
          NOT: liquidatedVehicleWhere,
          OR: [{ regionCode: null }, { regionCode: '' }],
        },
      }),
    ]);

    const sanitizeStringList = (
      items: Array<{ [key: string]: string | null | undefined }>,
      key: string,
      catalogLabels: string[] = [],
    ) => canonicalizeMasterDataValues(items.map((item) => item[key]), catalogLabels);

    const allConditions = canonicalizeMasterDataValues(
      referenceCatalogs.filter((item) => item.type === CatalogType.PURCHASE_CONDITION).map((item) => item.name),
    );

    const standardSuppliers = ['THACO AGRI', 'THACO INDUSTRIES', 'CATERPILLAR VN', 'KOBELCO VN', 'KOMATSU VN', 'TÂN PHÁT', 'LOVOL', 'PHƯỚC LỘC', 'CƯỜNG CƠ GIỚI'];
    const dbSuppliers = sanitizeStringList(supplierList, 'supplier');
    const allSuppliers = canonicalizeMasterDataValues(
      [...standardSuppliers, ...dbSuppliers],
      referenceCatalogs.filter((item) => item.type === CatalogType.SUPPLIER).map((item) => item.name),
    );

    const standardOwners = ['THACO AGRI', 'CÔNG TY CP NÔNG NGHIỆP DP', 'CÔNG TY TNHH BÒ AD', 'CÔNG TY CP NÔNG NGHIỆP LP', 'DP', 'ADM', 'LP'];
    const dbOwners = sanitizeStringList(ownerList, 'companyOwner');
    const allOwners = canonicalizeMasterDataValues(
      [...standardOwners, ...dbOwners],
      referenceCatalogs.filter((item) => item.type === CatalogType.COMPANY_OWNER).map((item) => item.name),
    );
    const managers = [...managerAssignments.reduce((map, assignment) => {
      const current = map.get(assignment.manager.id) || {
        id: assignment.manager.id,
        name: assignment.manager.fullName,
        phone: assignment.manager.phone,
        vehicleCount: 0,
      };
      current.vehicleCount += assignment.managementUnit._count.vehicles;
      map.set(current.id, current);
      return map;
    }, new Map<number, { id: number; name: string; phone: string | null; vehicleCount: number }>()).values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

    const unitCounts = Object.fromEntries(assignedUnits.map((unit) => [unit.name, unit._count.vehicles]));
    unitCounts['__UNASSIGNED__'] = unassignedUnitCount;

    const locationCounts = Object.fromEntries(locations.map((location) => [location.name, location._count.depotVehicles]));
    locationCounts['__UNASSIGNED__'] = unassignedLocationCount;

    const regionCounts = Object.fromEntries(regions.filter((r) => r.regionCode).map((r) => [r.regionCode!, r._count.id]));
    regionCounts['__UNASSIGNED__'] = unassignedRegionCount;

    return {
      complexes: complexes.filter((item) => item.complexCode).map((item) => item.complexCode),
      regions: regions.filter((item) => item.regionCode).map((item) => item.regionCode!),
      assignedUnits: assignedUnits.map((item) => item.name),
      locations: locations.map((item) => item.name),
      assetGroups: (await this.prisma.catalogItem.findMany({ where: { type: 'VEHICLE_GROUP' }, select: { code: true }, orderBy: { createdAt: 'asc' } })).map(item => item.code),
      complexCounts: Object.fromEntries(complexes.filter((c) => c.complexCode).map((c) => [c.complexCode, c._count.id])),
      regionCounts,
      unitCounts,
      locationCounts,
      assetGroupCounts: Object.fromEntries(assetGroups.filter((g) => g.assetGroup).map((g) => [g.assetGroup!, g._count.id])),
      unassignedCounts: {
        assignedUnit: unassignedUnitCount,
        currentLocation: unassignedLocationCount,
        manager: unassignedManagerCount,
        manufacturer: unassignedManufacturerCount,
        model: unassignedModelCount,
        origin: unassignedOriginCount,
        manufactureYear: unassignedYearCount,
        region: unassignedRegionCount,
      },
      vehicleTypes: vehicleTypes.map(({ _count, ...item }) => ({
        ...item,
        vehicleCount: _count.vehicles,
      })),
      // Use master data tables for clean filter options
      manufacturers: masterManufacturers.map(({ _count, ...item }) => ({
        ...item,
        vehicleCount: _count.vehicles,
      })),
      models: masterModels.map(({ _count, ...item }) => ({
        ...item,
        vehicleCount: _count.vehicles,
      })),
      origins: canonicalizeMasterDataValues(
        originGroups.filter((item) => item.origin?.trim() && item._count.id > 0).map((item) => item.origin),
        referenceCatalogs.filter((item) => item.type === CatalogType.VEHICLE_ORIGIN).map((item) => item.name),
      ).map((name) => ({
        name,
        vehicleCount: originGroups.filter((item) => normalizeMasterDataKey(item.origin) === normalizeMasterDataKey(name)).reduce((sum, item) => sum + item._count.id, 0),
      })),
      manufactureYears: yearGroups
        .filter((item) => typeof item.manufactureYear === 'number' && item.manufactureYear > 0 && item._count.id > 0)
        .map((item) => ({
          year: item.manufactureYear!,
          vehicleCount: item._count.id,
        })),
      statuses: Object.values(VehicleStatus),
      alertTiers: Object.values(MaintenanceAlertTier),
      purchaseConditions: allConditions,
      suppliers: allSuppliers,
      companyOwners: allOwners,
      managers,
    };
  }

  async findOne(id: number, actor?: OperationalActor, profileRead = false) {
    const scope = actor ? await this.vehicleScope(actor, profileRead) : {};
    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id, ...scope },
      include: {
        vehicleType: true,
        manufacturerRef: true,
        modelRef: true,
        homeDepot: true,
        managementUnit: { include: { responsibleEmployee: unitPersonnelFields.responsibleEmployee } },
        defaultDriver: {
          select: { id: true, fullName: true, phone: true, avatarUrl: true },
        },
        currentImplements: true,
        implementLogs: {
          take: 5,
          orderBy: { attachedAt: 'desc' },
          include: {
            implement: true,
            actor: { select: { id: true, fullName: true } },
          },
        },
        maintenanceRecords: {
          take: 5,
          orderBy: { createdAt: 'desc' },
          include: {
            technician: { select: { id: true, fullName: true } },
            owedPartNotes: true,
          },
        },
        repairTickets: {
          take: 5,
          orderBy: { createdAt: 'desc' },
          include: {
            assignedTechnician: { select: { id: true, fullName: true } },
          },
        },
      },
    });

    if (!vehicle) {
      throw new NotFoundException(`Không tìm thấy phương tiện #${id}`);
    }
    return (await withDailyVehicleWork(this.prisma, await withVehicleFuelQuotas(this.prisma, [vehicle])))[0];
  }

  async update(id: number, dto: UpdateVehicleDto, actor: OperationalActor, fuelEvidence?: FuelEvidence, statusOnly = false) {
    const current = await this.findOne(id, actor);
    if (dto.imageUrl && dto.imageUrl !== current.imageUrl) dto.imageUrl = httpsDocumentUrl(dto.imageUrl);
    if (statusOnly) requireAssignedAsset(actor, current.managementUnitId);
    if (statusOnly || dto.status !== current.status) requireAssetStatusAccess(actor, dto.status);
    if ((dto.totalMachineHours !== undefined && dto.totalMachineHours !== current.totalMachineHours) || (dto.odoKm !== undefined && dto.odoKm !== current.odoKm)) throw new BadRequestException('Thay đổi giờ máy/km tại phần Đồng hồ, kèm nguyên nhân và minh chứng.');
    const oldQuotaAttrs = (current.catalogAttributes || {}) as Prisma.JsonObject;
    const newQuotaAttrs = dto.catalogAttributes as Record<string, unknown> | undefined;
    const quotaChanged = ['fuelQuotaHour', 'fuelQuotaKm'].some(key => newQuotaAttrs?.[key] !== undefined && (!Object.prototype.hasOwnProperty.call(oldQuotaAttrs, key) || String(newQuotaAttrs[key] ?? '') !== String(oldQuotaAttrs[key] ?? '')))
      || (dto.fuelQuotaRate !== undefined && dto.fuelQuotaRate !== current.fuelQuotaRate)
      || (dto.fuelQuotaUnit !== undefined && dto.fuelQuotaUnit !== current.fuelQuotaUnit)
      || (dto.fuelRateStandard !== undefined && dto.fuelRateStandard !== current.fuelRateStandard);
    if (fuelEvidence && !quotaChanged) throw new BadRequestException('Không có thay đổi định mức để lưu minh chứng.');
    if (quotaChanged) {
      assertFuelEvidence(actor, fuelEvidence);
      if (new Date(fuelEvidence.expectedUpdatedAt).getTime() !== current.updatedAt.getTime()) throw new ConflictException('Xe vừa thay đổi, tải lại hồ sơ trước khi sửa định mức.');
    }
    if (dto.complexCode && dto.unit && dto.complexCode !== dto.unit) throw new BadRequestException('Mã Khu liên hợp trên hồ sơ xe không khớp.');
    const requestedComplex = dto.complexCode ?? dto.unit;
    if (dto.complexCode !== undefined || dto.unit !== undefined) {
      if (requestedComplex !== current.complexCode) {
        const complexCode = await requireActiveComplex(this.prisma, requestedComplex);
        if (!hasGlobalOperationalAccess(actor)) await assertEntryCreate(this.prisma, actor, complexCode, rentalOwnership(current.catalogAttributes));
        dto = { ...dto, complexCode, unit: complexCode };
      } else {
        dto = { ...dto, complexCode: current.complexCode, unit: dto.unit ?? undefined };
      }
    }
    const { statusChangeReason, managerName, managerPhone, ...fields } = dto;
    const unit = current.managementUnit;
    const currentName = unit ? unit.responsibleEmployee?.fullName ?? unit.managerName : current.managerName;
    const currentPhone = unit ? unit.responsibleEmployee ? unit.responsibleEmployee.phone : unit.managerPhone : current.managerPhone;
    if ((managerName !== undefined && (managerName || '') !== (currentName || ''))
      || (managerPhone !== undefined && (managerPhone || '') !== (currentPhone || ''))) {
      throw new BadRequestException('Cập nhật nhân sự phụ trách và SĐT tại Cơ cấu đơn vị → Nhân sự phụ trách.');
    }
    const reason = statusChangeReason?.trim();
    if (dto.status === VehicleStatus.HOAT_DONG) {
      throw new BadRequestException('Đang làm việc được hệ thống ghi nhận từ lịch làm việc, không chọn trên hồ sơ xe.');
    }
    const restore = dto.status === VehicleStatus.CHO_PHAN_CONG && needsTechnicalRelease(current);
    const stopDailyWork = dto.status === VehicleStatus.CHO_PHAN_CONG && !!current.dailyWorkUntil;
    const repairCondition = dto.conditionStatus?.trim() === 'Hư hỏng' ? 'Hư hỏng' : 'Hư hỏng / Đang sửa chữa';
    const changesStatus = dto.status !== undefined && (dto.status !== current.status || restore || stopDailyWork
      || (dto.status === 'SUA_CHUA' && !!reason && repairCondition !== current.conditionStatus));
    const manageStatusInProfile = !WORKSHOP_TICKET_TRACKING_ENABLED && actor.application !== 'UNIT_DISPATCH';
    const confirmMaintenance = FLEET_MAINTENANCE_STANDARDS_ENABLED && manageStatusInProfile && changesStatus && dto.status === VehicleStatus.CHO_PHAN_CONG
      && !!(current.maintenanceHourStandardId || current.maintenanceKmStandardId);
    if (changesStatus) {
      if (![Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER].some(role => role === actor.role)) {
        throw new ForbiddenException('Tài khoản không có quyền cập nhật trạng thái Xe/MMTB.');
      }
      if (actor.role === Role.DISPATCHER && actor.unit !== Unit.TOAN_KLH && current.complexCode !== actor.unit
        && !(await entryComplexes(this.prisma, actor)).includes(current.complexCode)) {
        throw new ForbiddenException('Xe nằm ngoài khu liên hợp được phân quyền.');
      }
      if (!reason) {
        throw new BadRequestException('Nhập lý do đổi trạng thái Xe/MMTB.');
      }
    }
    if (!restore && needsTechnicalRelease(current) && dto.conditionStatus?.trim() === 'Bình thường' && current.conditionStatus !== 'Bình thường') {
      throw new BadRequestException('Dùng trạng thái Đang chờ vận hành và ghi lý do khi xe đã khắc phục.');
    }
    await validateFleetGroup(this.prisma, dto.assetGroup, current.assetGroup);
    const ownership = rentalOwnership(dto.catalogAttributes) ?? rentalOwnership(current.catalogAttributes);
    await guardRentalEdit(this.prisma, 'VEHICLE', current, dto, ownership);
    const rental = rentalData(dto, ownership, current);
    if (dto.allocationDate !== undefined && (dto.allocationDate?.getTime() ?? null) !== (current.allocationDate?.getTime() ?? null)) throw new BadRequestException('Sửa ngày bàn giao tại chi tiết Phân bổ & Điều chuyển để lưu nhật ký và đồng bộ lịch sử.');
    const sameUnitCode = dto.assignedUnitCode === undefined || dto.assignedUnitCode === current.assignedUnitCode ||
      (!!current.managementUnit && [current.managementUnit.code, current.managementUnit.name].includes(dto.assignedUnitCode));
    if (!sameUnitCode || (dto.regionCode !== undefined && dto.regionCode !== current.regionCode && (!!current.managementUnitId || !!current.assignedUnitCode)) || (dto.managementUnitId !== undefined && dto.managementUnitId !== current.managementUnitId) ||
      (dto.complexCode !== undefined && dto.complexCode !== current.complexCode && (!!current.managementUnitId || !!current.assignedUnitCode))) {
      throw new BadRequestException('Thay đổi đơn vị phải thực hiện tại Phân bổ & Điều chuyển để lưu lịch sử giao nhận.');
    }
    const targetManagementUnitId = dto.managementUnitId ?? current.managementUnitId;
    if (targetManagementUnitId) await assertManagementUnitAccess(this.prisma, actor, targetManagementUnitId);
    if (vehicleWorkRetired(current) && (changesStatus || isLiquidatedAssignedUnit(current.assignedUnitCode))) {
      const reactivates =
        (dto.status !== undefined && dto.status !== VehicleStatus.TAM_DUNG) ||
        dto.managementUnitId !== undefined ||
        dto.defaultDriverId !== undefined ||
        (dto.assignedUnitCode !== undefined && !isLiquidatedAssignedUnit(dto.assignedUnitCode));
      if (reactivates) {
        throw new BadRequestException('Xe đã loại biên/thanh lý chỉ được chỉnh sửa thông tin hồ sơ, không được đưa lại vào vận hành.');
      }
    }

    const depotChanged = dto.homeDepotId !== undefined || dto.currentLocationName !== undefined && dto.currentLocationName !== current.currentLocationName;
    const homeDepotId = depotChanged ? await this.resolveHomeDepotId({ ...dto, complexCode: current.complexCode }) : undefined;
    const depot = homeDepotId ? await this.prisma.operationalLocation.findUnique({ where: { id: homeDepotId }, select: { name: true } }) : null;
    const canonicalReferences = await this.canonicalVehicleReferences(dto);

    let manufacturerRefId = dto.manufacturerRefId;
    if (!manufacturerRefId && dto.manufacturer) {
      const mf = await this.prisma.vehicleManufacturer.findFirst({
        where: { name: { equals: dto.manufacturer } },
        select: { id: true },
      });
      if (mf) manufacturerRefId = mf.id;
    }

    let modelRefId = dto.modelRefId;
    if (!modelRefId && dto.modelName && manufacturerRefId) {
      const m = await this.prisma.vehicleModel.findFirst({
        where: { name: { equals: dto.modelName }, manufacturerId: manufacturerRefId },
        select: { id: true },
      });
      if (m) modelRefId = m.id;
    }

    const { clearReview, ...classification } = await resolveAssetClassification(this.prisma, dto, current);
    const attributes = await canonicalFleetAttributes(this.prisma, dto.catalogAttributes, current.catalogAttributes, clearReview, current.contractStatus, dto.manufactureYear ?? current.manufactureYear, dto.purchaseCondition === undefined ? current.purchaseCondition : dto.purchaseCondition);
    if (quotaChanged && hasMultipleFuelQuotas({
      catalogAttributes: attributes ?? current.catalogAttributes,
      fuelQuotaRate: dto.fuelQuotaRate !== undefined ? dto.fuelQuotaRate : current.fuelQuotaRate,
      fuelQuotaUnit: dto.fuelQuotaUnit ?? current.fuelQuotaUnit,
      effectiveFuelQuotaRate: dto.fuelQuotaRate !== undefined ? dto.fuelQuotaRate : current.effectiveFuelQuotaRate,
      effectiveFuelQuotaUnit: dto.fuelQuotaUnit ?? current.effectiveFuelQuotaUnit,
    })) throw new BadRequestException('Mỗi xe chỉ được có một định mức: lít/giờ hoặc lít/km. Xóa định mức đang có trước khi nhập loại còn lại.');
    const identityChanged = ['code','bravoCode','assetCode','plate','frameNumber','engineNumber'].some(key=>dto[key]!==undefined&&dto[key]!==current[key]);
    const updated = await this.prisma.$transaction(async (tx) => {
    await this.assertVehicleIdentity(tx, dto, current);
    const statusTime = new Date();
    if (changesStatus && process.env.QLSC_ENABLED === '1' && await tx.workshopRequest.findFirst({
      where: { vehicleId: id, code: { startsWith: 'QLSC-' }, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
      select: { id: true },
    })) throw new BadRequestException('Xe đang có phiếu trên Quản lý sửa chữa. Cập nhật tiến độ tại xưởng.');
    const changesWorkshopStatus = changesStatus && (dto.status === VehicleStatus.DANG_XU_LY_XUONG || current.status === VehicleStatus.DANG_XU_LY_XUONG);
    if (restore || changesWorkshopStatus) {
      if (manageStatusInProfile) {
        const hold = await tx.vehicleUnavailability.findFirst({ where: { vehicleId: id, ...activeVehicleHold(statusTime) }, select: { id: true } });
        if (hold) throw new BadRequestException('Xe đang tạm giữ. Kết thúc tạm giữ trước khi đổi trạng thái.');
      } else {
        const { repair, maintenance, hold } = await vehicleWorkBlockers(tx, id, statusTime);
        if (repair || maintenance || hold) throw new BadRequestException('Xe còn phiếu kỹ thuật hoặc thời gian tạm giữ hiệu lực. Xử lý hồ sơ đang mở trước khi đổi trạng thái.');
      }
    }
    if (dto.gpsIcon && dto.gpsIcon !== current.gpsIcon && !await tx.catalogItem.findFirst({ where: { type: 'GPS_VEHICLE_ICON', code: dto.gpsIcon, status: 'HOAT_DONG', deletedUser: null }, select: { id: true } })) throw new BadRequestException('Chọn biểu tượng GPS đang hoạt động trong danh mục.');
    const result = await tx.vehicle.update({
      where: { id, updatedAt: current.updatedAt },
      data: {
        ...(statusOnly ? { status: dto.status } : { ...fields, ...rental }),
        ...(restore ? { conditionStatus: 'Bình thường' }
          : changesStatus && dto.status === 'BAO_DUONG' ? { conditionStatus: 'Cần bảo dưỡng' }
          : changesStatus && dto.status === 'DANG_XU_LY_XUONG' ? { conditionStatus: current.status === 'BAO_DUONG' ? 'Đang bảo dưỡng' : current.conditionStatus }
          : changesStatus && dto.status === 'SUA_CHUA' ? { conditionStatus: repairCondition } : {}),
        ...(!statusOnly && {
        catalogAttributes: attributes,
        ...classification,
        ...canonicalReferences,
        ...(manufacturerRefId ? { manufacturerRefId } : {}),
        ...(modelRefId ? { modelRefId } : {}),
        ...(depotChanged ? { homeDepotId: homeDepotId ?? null, ...(depot ? { currentLocationName: depot.name } : {}) } : {}),
        }),
      },
      include: vehicleUpdateInclude,
    });
    if (depotChanged && (result.homeDepotId !== current.homeDepotId || result.currentLocationName !== current.currentLocationName)) {
      await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: id, actorId: actor.id,
        action: 'VEHICLE_DEPOT_UPDATED', reason: 'Cập nhật bãi tập kết trên hồ sơ xe',
        oldValue: { homeDepotId: current.homeDepotId ?? null, currentLocationName: current.currentLocationName ?? null },
        newValue: { homeDepotId: result.homeDepotId, currentLocationName: result.currentLocationName },
      } });
    }
    if (changesStatus) {
      if (confirmMaintenance) await this.maintenance.confirmDueOnProfileRelease(tx, id, actor.id, statusTime, reason!);
      await stopDailyVehicleWork(tx, id, actor.id, statusTime, reason!);
      if (dto.status && workshopStatuses.includes(dto.status)) await interruptVehicleWork(tx, id, current.code, statusTime, actor.id);
      await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: id, actorId: actor.id,
        action: 'VEHICLE_STATUS_UPDATED', reason: reason || 'Cập nhật hồ sơ Xe/MMTB',
        oldValue: { status: current.status, conditionStatus: current.conditionStatus },
        newValue: { status: result.status, conditionStatus: result.conditionStatus },
      } });
    }
    if (clearReview) await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: id, actorId: actor.id, action: 'ASSET_CLASSIFICATION_UPDATED', oldValue: { vehicleTypeId: current.vehicleTypeId, assetGroup: current.assetGroup }, newValue: { vehicleTypeId: result.vehicleTypeId, assetGroup: result.assetGroup } } });
    if (dto.gpsIcon !== undefined && dto.gpsIcon !== current.gpsIcon) {
      await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: id, actorId: actor.id, action: 'GPS_ICON_UPDATED', oldValue: { gpsIcon: current.gpsIcon ?? null }, newValue: { gpsIcon: result.gpsIcon }, reason: 'Điều chỉnh biểu tượng GPS trên hồ sơ xe' } });
    }
    if (!fuelEvidence && ((dto.fuelQuotaRate !== undefined && dto.fuelQuotaRate !== current.fuelQuotaRate)
      || (dto.fuelQuotaUnit !== undefined && dto.fuelQuotaUnit !== current.fuelQuotaUnit))) {
      await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: id, actorId: actor.id, action: 'FUEL_QUOTA_UPDATED',
        oldValue: { rate: current.fuelQuotaRate ?? null, unit: current.fuelQuotaUnit ?? null },
        newValue: { rate: result.fuelQuotaRate ?? null, unit: result.fuelQuotaUnit ?? null }, reason: 'Cập nhật định mức riêng; để trống để dùng định mức nguồn' } });
    }
    const quotaSnapshot=(value:unknown)=>{const attrs=value as Record<string,string>|null;return {hour:attrs?.fuelQuotaHour??null,km:attrs?.fuelQuotaKm??null};};
    if(!fuelEvidence && JSON.stringify(quotaSnapshot(current.catalogAttributes))!==JSON.stringify(quotaSnapshot(result.catalogAttributes)))await tx.operationalAuditLog.create({data:{entityType:'VEHICLE',entityId:id,actorId:actor.id,action:'FUEL_QUOTA_METERS_UPDATED',oldValue:quotaSnapshot(current.catalogAttributes),newValue:quotaSnapshot(result.catalogAttributes),reason:'Cập nhật định mức nhiên liệu theo giờ hoặc km của xe.'}});
    if (quotaChanged) await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: id, actorId: actor.id, action: 'VEHICLE_FUEL_QUOTA_CHANGE',
      oldValue: { hour: fuelQuotaForMeter(current, 'HOURS'), km: fuelQuotaForMeter(current, 'KM'), attributes: current.catalogAttributes ?? null, rate: current.fuelQuotaRate ?? null, unit: current.fuelQuotaUnit ?? null, fuelRateStandard: current.fuelRateStandard ?? null },
      newValue: { hour: fuelQuotaForMeter(result, 'HOURS'), km: fuelQuotaForMeter(result, 'KM'), attributes: result.catalogAttributes ?? null, rate: result.fuelQuotaRate ?? null, unit: result.fuelQuotaUnit ?? null, fuelRateStandard: result.fuelRateStandard ?? null, specialist: actor.fullName || String(actor.id), document: { ...(fuelEvidence.key ? { key: fuelEvidence.key } : {}), ...(fuelEvidence.url ? { url: fuelEvidence.url } : {}), name: fuelEvidence.name } }, reason: fuelEvidence.reason.trim() } });
    await recordRentalAudit(tx, 'VEHICLE', id, actor, current, result);
    await recordOwnershipStatusAudit(tx, 'VEHICLE', actor.id, current, result);
    return result;
    }, dto.gpsIcon !== undefined || identityChanged || changesStatus || quotaChanged ? { isolationLevel: Prisma.TransactionIsolationLevel.Serializable } : undefined).catch(error => {
      if (error?.code === 'P2002' || ((dto.gpsIcon !== undefined || identityChanged || changesStatus || quotaChanged) && ['P2025', 'P2034'].includes(error?.code))) throw new ConflictException('Mã MMTB, biển số, biểu tượng hoặc xe vừa được cập nhật. Tải lại và kiểm tra dữ liệu dùng chung.');
      throw error;
    });
    // Refreshing maintenance can also advance the version of the saved vehicle.
    if (!confirmMaintenance && (FLEET_MAINTENANCE_STANDARDS_ENABLED || actor.application === 'UNIT_DISPATCH')) await this.maintenance.refreshVehicleOccurrences(id);
    const saved = await this.prisma.vehicle.findUnique({
      where: { id, AND: await this.vehicleScope(actor) },
      include: vehicleUpdateInclude,
    });
    const [profile] = await withVehicleFuelQuotas(this.prisma, [saved ?? updated]);
    return (await withDailyVehicleWork(this.prisma, [profile]))[0];
  }

  async updateInspection(id: number, dto: UpdateVehicleInspectionDto, actor: OperationalActor) {
    const scope = await this.vehicleScope(actor);
    const inspectionFields = {
      inspectionDate: true, inspectionExpiryDate: true, nextInspectionDate: true, catalogAttributes: true,
    } as const;
    const dateFields = ['inspectionDate', 'inspectionExpiryDate', 'nextInspectionDate'] as const;

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.vehicle.findFirst({
        where: { id, ...scope },
        select: { ...inspectionFields, assetGroup: true, assignedUnitCode: true, updatedAt: true },
      });
      if (!current) throw new NotFoundException('Không tìm thấy xe/MMTB trong phạm vi cập nhật.');
      if (isLiquidatedAssignedUnit(current.assignedUnitCode)) throw new BadRequestException('Xe/MMTB đã loại biên.');

      const attributes = (current.catalogAttributes || {}) as Prisma.JsonObject;
      const currentType = attributes.inspectionTypeId || null;
      const currentDocumentUrl = attributes.inspectionDocumentUrl || null;
      let nextDocumentUrl = currentDocumentUrl;
      if (dto.inspectionDocumentUrl === null) nextDocumentUrl = null;
      else if (dto.inspectionDocumentUrl !== undefined) {
        nextDocumentUrl = httpsDocumentUrl(dto.inspectionDocumentUrl);
      }
      const documentChanged = nextDocumentUrl !== currentDocumentUrl;
      const typeChanged = dto.inspectionTypeId !== undefined && dto.inspectionTypeId !== currentType;
      if (typeChanged && dto.inspectionTypeId) {
        const type = await tx.catalogItem.findFirst({
          where: { id: dto.inspectionTypeId, type: CatalogType.INSPECTION_TYPE, status: 'HOAT_DONG', deletedUser: null },
          select: { metadataJson: true },
        });
        if (!type) throw new BadRequestException('Chọn loại đăng kiểm còn sử dụng trong danh mục.');
        const groups = (type.metadataJson as Prisma.JsonObject)?.assetGroups;
        if (Array.isArray(groups) && groups.length && !groups.includes(current.assetGroup)) {
          throw new BadRequestException('Loại đăng kiểm này không áp dụng cho nhóm Xe/MMTB đã chọn.');
        }
      }

      const dates = { inspectionDate: current.inspectionDate, inspectionExpiryDate: current.inspectionExpiryDate, nextInspectionDate: current.nextInspectionDate };
      const changes: Prisma.VehicleUpdateInput = {};
      for (const key of dateFields) {
        const value = dto[key];
        if (value === undefined) continue;
        const date = value ? new Date(value) : null;
        if (date?.getTime() === dates[key]?.getTime()) continue;
        changes[key] = dates[key] = date;
      }
      if ('inspectionDate' in changes || 'inspectionExpiryDate' in changes) {
        const dateKey = (date: Date) => date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
        if (dates.inspectionDate && dates.inspectionExpiryDate && dateKey(dates.inspectionExpiryDate) <= dateKey(dates.inspectionDate)) {
          throw new BadRequestException('Hạn kiểm định phải sau ngày kiểm định.');
        }
      }
      if (typeChanged || documentChanged) {
        const nextAttributes = { ...attributes };
        if (typeChanged) {
          if (dto.inspectionTypeId) nextAttributes.inspectionTypeId = dto.inspectionTypeId;
          else delete nextAttributes.inspectionTypeId;
        }
        if (documentChanged) {
          if (nextDocumentUrl) nextAttributes.inspectionDocumentUrl = nextDocumentUrl;
          else delete nextAttributes.inspectionDocumentUrl;
        }
        changes.catalogAttributes = nextAttributes;
      }
      if (!Object.keys(changes).length) return { id, ...dates, catalogAttributes: current.catalogAttributes };

      const result = await tx.vehicle.update({
        where: { id, updatedAt: current.updatedAt, AND: scope },
        data: changes,
        select: { id: true, ...inspectionFields },
      });
      const auditDates = (row: typeof dates) => Object.fromEntries(dateFields.map(key => [key, row[key]?.toISOString() ?? null]));
      await tx.operationalAuditLog.create({ data: {
        entityType: OperationalEntityType.VEHICLE, entityId: id, actorId: actor.id,
        action: 'VEHICLE_INSPECTION_UPDATED', reason: 'Cập nhật tại màn hình Đăng kiểm',
        oldValue: { ...auditDates(current), inspectionTypeId: currentType, inspectionDocumentUrl: currentDocumentUrl },
        newValue: { ...auditDates(result), inspectionTypeId: (result.catalogAttributes as Prisma.JsonObject)?.inspectionTypeId || null, inspectionDocumentUrl: nextDocumentUrl },
      } });
      return result;
    }).catch(error => {
      if (['P2025', 'P2034'].includes(error?.code)) throw new ConflictException('Hồ sơ vừa thay đổi. Tải lại trang trước khi cập nhật.');
      throw error;
    });
  }

  async fuelHistory(id: number, actor: OperationalActor) {
    await this.findOne(id, actor, true);
    const rows = await this.prisma.operationalAuditLog.findMany({ where: { entityType: 'VEHICLE', entityId: id, action: { in: ['VEHICLE_FUEL_QUOTA_CHANGE', 'FUEL_QUOTA_UPDATED', 'FUEL_QUOTA_METERS_UPDATED'] } }, include: { actor: { select: { fullName: true, username: true } } }, orderBy: { id: 'desc' } });
    return rows.map(({ newValue, ...row }) => { const value = (newValue || {}) as Prisma.JsonObject; return { ...row, newValue: { ...value, document: { name: (value.document as Prisma.JsonObject)?.name, url: (value.document as Prisma.JsonObject)?.url } } }; });
  }
  async changeMeter(id: number, dto: VehicleMeterChangeDto, proof: FuelEvidence, actor: OperationalActor) {
    assertFuelEvidence(actor, proof, 'đồng hồ');
    requireOperation(actor, 'meterChanges', 'create');
    await this.findOne(id, actor);
    let reused = false;
    await this.prisma.$transaction(async tx => {
      await lockBorrowingAsset(tx, 'VEHICLE', id);
      const current = await tx.vehicle.findUniqueOrThrow({ where: { id } });
      const prior = await tx.fleetMeterChange.findUnique({ where: { clientRequestId: dto.clientRequestId } });
      if (prior) {
        const audit = await tx.operationalAuditLog.findFirst({ where: { entityType: 'VEHICLE', entityId: id, action: 'VEHICLE_METER_CHANGE', newValue: { path: '$.meterChangeId', equals: prior.id } } });
        const document = (audit?.newValue as Prisma.JsonObject)?.document as Prisma.JsonObject | undefined;
        if (prior.vehicleId !== id || prior.createdById !== actor.id || prior.oldReading !== dto.oldReading || prior.newReading !== dto.newReading || +prior.effectiveAt !== +new Date(dto.effectiveAt) || prior.meterType !== dto.meterType || (audit?.newValue as Prisma.JsonObject)?.kind !== dto.kind || prior.reason !== proof.reason.trim() || document?.name !== proof.name || (document?.url || '') !== (proof.url || '') || (document?.sha256 || '') !== (proof.sha256 || '')) throw new ConflictException('Lượt thay đổi đồng hồ đã có nội dung khác.');
        reused = true;
        return;
      }
      if (+new Date(proof.expectedUpdatedAt) !== +current.updatedAt) throw new ConflictException('Hồ sơ vừa thay đổi, tải lại trước khi cập nhật đồng hồ.');
      const event = await this.diaryControls!.recordMeterChange(tx, { ...dto, assetKey: `VEHICLE:${id}`, managementUnitId: current.managementUnitId, reason: proof.reason }, actor, proof);
      const attrs = (current.catalogAttributes || {}) as Prisma.JsonObject;
      const offsetKey = dto.meterType === 'HOURS' ? 'hourMeterOffset' : 'kmMeterOffset';
      const readingKey = dto.meterType === 'HOURS' ? 'hourMeterReading' : 'kmMeterReading';
      const offset = Number(attrs[offsetKey] || 0), previousTotal = dto.meterType === 'HOURS' ? current.totalMachineHours : current.odoKm;
      const total = dto.kind === 'REPLACEMENT' ? Math.max(previousTotal, offset + dto.oldReading) : offset + dto.newReading;
      if (!Number.isFinite(total) || total < 0) throw new BadRequestException('Chỉ số điều chỉnh không phù hợp tổng lũy kế.');
      if (dto.meterType === 'HOURS' && total < current.hoursSinceLastService) throw new BadRequestException('Tổng giờ máy không được nhỏ hơn số giờ kể từ lần bảo dưỡng gần nhất.');
      const updated = await tx.vehicle.update({ where: { id }, data: { ...(dto.meterType === 'HOURS' ? { totalMachineHours: total } : { odoKm: total }), catalogAttributes: { ...attrs, [offsetKey]: total - dto.newReading, [readingKey]: dto.newReading } } });
      await tx.operationalAuditLog.create({ data: { entityType: 'VEHICLE', entityId: id, actorId: actor.id, action: 'VEHICLE_METER_CHANGE', oldValue: { totalMachineHours: current.totalMachineHours, odoKm: current.odoKm, hoursSinceLastService: current.hoursSinceLastService, reading: dto.oldReading }, newValue: { meterChangeId: event.id, kind: dto.kind, meterType: dto.meterType, oldReading: dto.oldReading, newReading: dto.newReading, effectiveAt: dto.effectiveAt, totalMachineHours: updated.totalMachineHours, odoKm: updated.odoKm, hoursSinceLastService: updated.hoursSinceLastService, document: { ...(proof.key ? { key: proof.key } : {}), ...(proof.url ? { url: proof.url } : {}), ...(proof.sha256 ? { sha256: proof.sha256 } : {}), name: proof.name } }, reason: proof.reason.trim() } });
    }, { isolationLevel: 'Serializable' });
    if (reused && proof.key) await unlink(privateDocumentPath(proof.key)).catch(() => {});
    return this.findOne(id, actor);
  }
  async meterHistory(id: number, actor: OperationalActor) {
    await this.findOne(id, actor, true);
    const rows = await this.prisma.operationalAuditLog.findMany({ where: { entityType: 'VEHICLE', entityId: id, action: 'VEHICLE_METER_CHANGE' }, include: { actor: { select: { fullName: true, username: true } } }, orderBy: { id: 'desc' } });
    return rows.map(({ newValue, ...row }) => { const value = newValue as Prisma.JsonObject, doc = value.document as Prisma.JsonObject; return { ...row, newValue: { ...value, document: { name: doc?.name, url: doc?.url } } }; });
  }
  async meterDocument(id: number, eventId: number, actor: OperationalActor) {
    await this.findOne(id, actor, true);
    const row = await this.prisma.operationalAuditLog.findFirst({ where: { id: eventId, entityType: 'VEHICLE', entityId: id, action: 'VEHICLE_METER_CHANGE' } });
    const document = (row?.newValue as Prisma.JsonObject)?.document as Prisma.JsonObject;
    if (typeof document?.key !== 'string' || typeof document?.name !== 'string') throw new NotFoundException('Không tìm thấy minh chứng đồng hồ của xe.');
    return { path: privateDocumentPath(document.key), name: document.name };
  }
  async fuelDocument(id: number, eventId: number, actor: OperationalActor) {
    await this.findOne(id, actor, true);
    const row = await this.prisma.operationalAuditLog.findFirst({ where: { id: eventId, entityType: 'VEHICLE', entityId: id, action: 'VEHICLE_FUEL_QUOTA_CHANGE' } });
    const doc = (row?.newValue as Prisma.JsonObject)?.document as Prisma.JsonObject;
    if (!doc || typeof doc.key !== 'string' || typeof doc.name !== 'string') throw new NotFoundException('Không tìm thấy minh chứng của xe.');
    return { path: privateDocumentPath(doc.key), name: doc.name };
  }

  async renewRental(id: number, dto: RenewRentalDto, actor: OperationalActor) {
    return changeRental(this.prisma, 'VEHICLE', await this.findOne(id, actor), actor, dto.expectedUpdatedAt, dto);
  }

  async pauseRental(id: number, dto: PauseRentalDto, actor: OperationalActor) {
    return changeRental(this.prisma, 'VEHICLE', await this.findOne(id, actor), actor, dto.expectedUpdatedAt);
  }

  async updateTelemetry(id: number, dto: UpdateTelemetryDto, actor: OperationalActor) {
    const scope = await this.vehicleScope(actor);
    const vehicle = await this.prisma.vehicle.findFirst({ where: { ...scope, id } });
    if (!vehicle) {
      throw new NotFoundException(`Không tìm thấy phương tiện #${id}`);
    }
    if (isLiquidatedAssignedUnit(vehicle.assignedUnitCode)) {
      throw new BadRequestException('Xe đã loại biên/thanh lý không nhận dữ liệu vận hành mới.');
    }

    const addedHours = dto.addedMachineHours || 0;
    const addedKm = dto.addedOdoKm || 0;

    if (addedHours < 0 || addedKm < 0) throw new BadRequestException('Số giờ máy và km tăng thêm không được âm.');
    const now = new Date();
    const speedProvided = dto.currentSpeedKmH !== undefined;
    const movingSince = speedProvided
      ? dto.currentSpeedKmH! > 5
        ? (vehicle.currentSpeedKmH !== null && vehicle.currentSpeedKmH > 5 ? vehicle.movingSince ?? now : now)
        : null
      : vehicle.movingSince;

    const updated = await this.prisma.vehicle.update({
      where: { id, AND: scope },
      data: {
        totalMachineHours: { increment: addedHours },
        hoursSinceLastService: { increment: addedHours },
        odoKm: { increment: addedKm },
        currentLat: dto.currentLat ?? undefined,
        currentLng: dto.currentLng ?? undefined,
        currentLocationName: dto.currentLocationName ?? undefined,
        currentSpeedKmH: dto.currentSpeedKmH ?? undefined,
        movingSince: speedProvided ? movingSince : undefined,
        status: dto.status ?? undefined,
        lastGpsUpdate: now,
      },
    });
    if (speedProvided) await this.reconcileNoActiveOrderAlert(updated, now);
    if (!FLEET_MAINTENANCE_STANDARDS_ENABLED && actor.application !== 'UNIT_DISPATCH') return updated;
    const maintenance = await this.maintenance.refreshVehicleOccurrences(id);
    return { ...updated, alertTier: maintenance.alertTier };
  }

  private async reconcileNoActiveOrderAlert(vehicle: { id: number; code: string; plate: string | null; managementUnitId: number | null; currentSpeedKmH: number | null; movingSince: Date | null; currentLocationName: string | null; complexCode: string; unit: string }, now: Date) {
    const dedupeKey = `GPS:NO_ACTIVE_ORDER:${vehicle.id}`;
    const movingLongEnough = isMovingLongEnough(vehicle.currentSpeedKmH, vehicle.movingSince, now);
    if (!movingLongEnough || !vehicle.managementUnitId) {
      await this.prisma.alertEvent.updateMany({ where: { dedupeKey }, data: { status: 'RESOLVED', resolvedAt: now, dedupeKey: null } });
      return;
    }
    const activeWork = await this.prisma.workVehicleAssignment.findFirst({
      where: { vehicleId: vehicle.id, status: { in: ['ASSIGNED', 'ACCEPTED'] }, workOrder: { status: { in: [WorkOrderStatus.ASSIGNED, WorkOrderStatus.DRIVER_ACCEPTED, WorkOrderStatus.IN_PROGRESS] } } },
      select: { id: true },
    });
    if (activeWork) {
      await this.prisma.alertEvent.updateMany({ where: { dedupeKey }, data: { status: 'RESOLVED', resolvedAt: now, dedupeKey: null } });
      return;
    }
    const manager = await this.prisma.managementUnitManagerAssignment.findFirst({
      where: { managementUnitId: vehicle.managementUnitId, managerType: 'PRIMARY', effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
      include: { manager: { select: { id: true, code: true, fullName: true, phone: true } } },
      orderBy: { effectiveFrom: 'desc' },
    });
    await this.prisma.alertEvent.upsert({
      where: { dedupeKey },
      create: { dedupeKey, sourceType: 'VEHICLE_TELEMETRY', sourceId: String(vehicle.id), category: AlertCategory.GPS, alertType: 'NO_ACTIVE_ORDER', severity: AlertSeverity.WARNING, title: 'Xe di chuyển không có lệnh', message: 'Xe đang hoạt động nhưng không có lệnh điều xe hợp lệ.', location: vehicle.currentLocationName, metricValue: vehicle.currentSpeedKmH, metricUnit: 'km/h', complexCode: vehicle.complexCode, unit: vehicle.unit, managementUnitId: vehicle.managementUnitId, vehicleId: vehicle.id, targetUrl: `/doi-xe/ho-so-xe?vehicleId=${vehicle.id}`, metadataJson: { manager: manager?.manager ?? null } },
      update: { status: 'OPEN', resolvedAt: null, message: 'Xe đang hoạt động nhưng không có lệnh điều xe hợp lệ.', location: vehicle.currentLocationName, metricValue: vehicle.currentSpeedKmH, managementUnitId: vehicle.managementUnitId, metadataJson: { manager: manager?.manager ?? null }, occurredAt: now },
    });
  }

  async lookup(query: string, managementUnitId: number | undefined, actor: OperationalActor) {
    const q = query.trim();
    if (!q) throw new BadRequestException('Vui lòng nhập mã MMTB, biển số hoặc mã nội bộ.');
    if (managementUnitId) await assertManagementUnitAccess(this.prisma, actor, managementUnitId);
    const scope = managementUnitId ? { managementUnitId } : await this.vehicleScope(actor);
    const vehicle = await this.prisma.vehicle.findFirst({
      where: {
        AND: [scope],
        OR: [{ code: { contains: q } }, { plate: { contains: q } }, { oldCode: { contains: q } }, { bravoCode: { contains: q } }],
      },
      include: {
        managementUnit: { include: { responsibleEmployee: unitPersonnelFields.responsibleEmployee, managerAssignments: { where: { managerType: 'PRIMARY', effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] }, include: { manager: { select: { id: true, code: true, fullName: true, phone: true } } }, orderBy: { effectiveFrom: 'desc' }, take: 1 } } },
        defaultDriver: { select: { id: true, code: true, fullName: true, phone: true } },
        workAssignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED'] }, workOrder: { status: { in: [WorkOrderStatus.ASSIGNED, WorkOrderStatus.DRIVER_ACCEPTED, WorkOrderStatus.IN_PROGRESS] } } }, include: { workOrder: { include: { driverAssignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED'] } }, include: { driver: { include: { user: { select: { id: true, code: true, fullName: true, phone: true } } } } }, take: 1 }, dispatchOrder: true } } }, take: 1, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!vehicle) throw new NotFoundException('Không tìm thấy xe trong phạm vi được quản lý.');
    const active = vehicle.workAssignments[0]?.workOrder || null;
    return { ...vehicle, directManager: vehicle.managementUnit?.managerAssignments[0]?.manager || null, activeOrder: active, activeDriver: active?.driverAssignments[0]?.driver.user || vehicle.defaultDriver, gpsStatus: vehicle.lastGpsUpdate ? 'AVAILABLE' : 'NO_DATA' };
  }

  async getStatistics(filter: VehicleFilterDto | undefined, actor: OperationalActor) {
    const where: Prisma.VehicleWhereInput = { ...await this.vehicleScope(actor, true), ...rentalFilterWhere(filter) };
    if (filter?.assetGroup && filter.assetGroup !== 'ALL') {
      where.assetGroup = filter.assetGroup;
    }
    if (filter?.assignedUnitCode && filter.assignedUnitCode !== 'ALL') {
      if (filter.assignedUnitCode === '__UNASSIGNED__' || filter.assignedUnitCode === 'UNASSIGNED') {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          {
            OR: [
              { assignedUnitCode: null },
              { assignedUnitCode: '' },
              { assignedUnitCode: 'Chưa phân bổ' },
              { managementUnitId: null },
            ],
          },
        ];
      } else {
        where.assignedUnitCode = { contains: filter.assignedUnitCode };
      }
    }
    if (filter?.complexCode && filter.complexCode !== 'ALL') {
      where.complexCode = filter.complexCode;
    }
    if (filter?.regionCode && filter.regionCode !== 'ALL') {
      if (filter.regionCode === '__UNASSIGNED__' || filter.regionCode === 'UNASSIGNED') {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: [{ regionCode: null }, { regionCode: '' }] },
        ];
      } else {
        where.regionCode = filter.regionCode;
      }
    }
    if (filter?.category) {
      where.category = filter.category;
    }
    if ((filter?.vehicleTypeCode && filter.vehicleTypeCode !== 'ALL') || filter?.operationalDomain || filter?.isAssignable !== undefined) {
      where.vehicleType = {
        ...(filter?.vehicleTypeCode && filter.vehicleTypeCode !== 'ALL' ? { code: filter.vehicleTypeCode } : {}),
        ...(filter?.operationalDomain ? { operationalDomain: filter.operationalDomain } : {}),
        ...(filter?.isAssignable !== undefined ? { isAssignable: filter.isAssignable } : {}),
      };
    }
    if (filter?.hasGps === true) where.gpsImei = { not: null };
    if (filter?.hasGps === false) where.gpsImei = null;
    if (filter?.managerUserId) {
      if (filter.managerUserId === -1) {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { defaultDriverId: null },
          { OR: [{ managerName: null }, { managerName: '' }] },
        ];
      } else {
        const now = new Date();
        where.managementUnit = {
          managerAssignments: {
            some: {
              managerUserId: filter.managerUserId,
              managerType: 'PRIMARY',
              effectiveFrom: { lte: now },
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
            },
          },
        };
      }
    }
    if (filter?.hasDriver === true) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        {
          OR: [
            { defaultDriverId: { not: null } },
            { managerName: { not: null } },
          ],
        },
      ];
    } else if (filter?.hasDriver === false) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { defaultDriverId: null },
        { OR: [{ managerName: null }, { managerName: '' }] },
      ];
    }

    const [
      total,
      running,
      standby,
      liquidated,
      maintenance,
      repair,
      waitingDispatch,
      redAlertCount,
      amberAlertCount,
      greenAlertCount,
      gpsAttached,
      unassignedUnit,
      unassignedDriver,
      vehicleGroups,
    ] = await Promise.all([
      this.prisma.vehicle.count({ where }),
      this.prisma.vehicle.count({ where: { ...where, status: VehicleStatus.HOAT_DONG } }),
      this.prisma.vehicle.count({ where: { ...where, status: VehicleStatus.TAM_DUNG, NOT: liquidatedVehicleWhere } }),
      this.prisma.vehicle.count({ where: { ...where, status: VehicleStatus.TAM_DUNG, ...liquidatedVehicleWhere } }),
      this.prisma.vehicle.count({ where: { ...where, status: VehicleStatus.BAO_DUONG } }),
      this.prisma.vehicle.count({ where: { ...where, status: VehicleStatus.SUA_CHUA } }),
      this.prisma.vehicle.count({ where: { ...where, status: VehicleStatus.CHO_PHAN_CONG } }),
      this.prisma.vehicle.count({ where: { ...where, alertTier: MaintenanceAlertTier.RED } }),
      this.prisma.vehicle.count({ where: { ...where, alertTier: MaintenanceAlertTier.AMBER } }),
      this.prisma.vehicle.count({ where: { ...where, alertTier: MaintenanceAlertTier.GREEN } }),
      this.prisma.vehicle.count({ where: { ...where, gpsImei: { not: null } } }),
      this.prisma.vehicle.count({
        where: {
          ...where,
          managementUnitId: null,
          NOT: liquidatedVehicleWhere,
        },
      }),
      this.prisma.vehicle.count({
        where: {
          ...where,
          defaultDriverId: null,
          NOT: liquidatedVehicleWhere,
          OR: [{ managerName: null }, { managerName: '' }],
        },
      }),
      this.prisma.vehicle.groupBy({
        by: ['assetGroup'],
        where: { ...where, assetGroup: { not: null } },
        _count: { _all: true },
      }),
    ]);

    const combined = summarizeVehicleCounts({
      vehicles: total,
      activeVehicles: running + waitingDispatch + standby,
    });
    const totalEquipment = combined.total;
    const activeEquipment = combined.active;
    const operationalTotal = totalEquipment - liquidated;
    const availabilityRate = operationalTotal > 0 ? ((activeEquipment / operationalTotal) * 100).toFixed(1) : '0';
    const assignedUnit = operationalTotal - unassignedUnit;
    const assetGroupCounts = Object.fromEntries(
      vehicleGroups
        .map((group) => [group.assetGroup!, group._count._all]),
    );

    return {
      totalVehicles: total,
      totalImplements: 0,
      totalEquipment,
      running,
      standby,
      liquidated,
      maintenance,
      repair,
      waitingDispatch,
      unassignedUnit,
      unassignedDriver,
      assignedUnit,
      unassignedImplement: 0,
      unassignedEquipment: unassignedUnit,
      activeEquipment,
      equipmentMaintenance: maintenance,
      equipmentRepair: repair,
      assetGroupCounts,
      gpsAttached,
      availabilityRate: `${availabilityRate}%`,
      maintenanceAlerts: {
        red: redAlertCount,
        amber: amberAlertCount,
        green: greenAlertCount,
      },
    };
  }

  async archive(id: number, reason: string, actor: OperationalActor) {
    const current = await this.findOne(id, actor);
    if (await this.prisma.fleetTransfer.count({ where: { vehicleId: id, stage: { notIn: ['COMPLETED', 'RETURNED'] } } })) throw new ConflictException('Xe/MMTB đang có hồ sơ điều chuyển. Hoàn tất hoặc trả lại đề nghị trước khi loại biên.');
    if (
      current.status === VehicleStatus.TAM_DUNG &&
      isLiquidatedAssignedUnit(current.assignedUnitCode) &&
      current.managementUnitId === null &&
      current.defaultDriverId === null &&
      current.secondaryDriverId === null
    ) {
      return current;
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.vehicle.update({
        where: { id },
        data: {
          status: VehicleStatus.TAM_DUNG,
          assignedUnitCode: LIQUIDATED_ASSIGNED_UNIT,
          managementUnitId: null,
          defaultDriverId: null,
          secondaryDriverId: null,
          currentSpeedKmH: 0,
          movingSince: null,
        },
        include: {
          vehicleType: true,
          manufacturerRef: true,
          modelRef: true,
          homeDepot: true,
          managementUnit: { include: { responsibleEmployee: unitPersonnelFields.responsibleEmployee } },
          defaultDriver: { select: { id: true, fullName: true, phone: true } },
          currentImplements: true,
        },
      });
      await tx.operationalAuditLog.create({
        data: {
          entityType: OperationalEntityType.VEHICLE,
          entityId: id,
          actorId: actor.id,
          action: 'ARCHIVE_LIQUIDATED',
          oldValue: {
            status: current.status,
            assignedUnitCode: current.assignedUnitCode,
            managementUnitId: current.managementUnitId,
            defaultDriverId: current.defaultDriverId,
            secondaryDriverId: current.secondaryDriverId,
          },
          newValue: {
            status: VehicleStatus.TAM_DUNG,
            assignedUnitCode: LIQUIDATED_ASSIGNED_UNIT,
            managementUnitId: null,
            defaultDriverId: null,
            secondaryDriverId: null,
          },
          reason: reason.trim(),
        },
      });
      return updated;
    });
  }

  async generateNextCode(category?: string, vehicleTypeId?: number, unit?: string) {
    const CATEGORY_ABBREVIATIONS: Record<string, string> = {
      MAY_DAO: 'MĐA',
      MAY_UI: 'MUI',
      XE_BEN: 'XTA',
      MAY_LU: 'XLU',
      XE_BON: 'XBO',
      MAY_SAN: 'BAN',
      XE_TAI: 'XTA',
      MAY_CAY: 'MCA',
      XE_NANG: 'XNA',
      MAY_KEO: 'MKE',
      MAY_XUC_LAT: 'XXL',
      XE_CONTAINER: 'XĐK',
      XE_CONG_VU: 'XCV',
      XE_CHO_NGUOI: 'XCN',
      XE_MAY_2_BANH: 'XMA',
      MAY_PHAT_CO: 'MPC',
      MAY_CUA: 'MCG',
      MAY_BOM: 'MBT',
      MAY_PHAT_DIEN: 'MFĐ',
      THIET_BI_NONG_CU: 'XCA',
      XE_CHUYEN_DUNG: 'XCD',
    };

    const UNIT_PREFIXES: Record<string, string> = {
      DP: 'CHT',
      LP: 'CHT',
      AD: 'KAD',
      'CGLĐ DP': 'CHT',
      'CGTC DP': 'CHT',
      'CGLĐ LP': 'CHT',
      'CGTC LP': 'CHT',
      'Ban Cơ Giới': 'BCG',
      'TT BTSC': 'CHT',
      'XN Chuối DP1': 'XD1',
      'XN Chuối DP2': 'XD2',
      'XN Chuối DP3': 'XD3',
      'XN Chuối DP4': 'XD4',
      'XN Chuối LP1': 'XL1',
      'XN Chuối LP2': 'XL2',
      'XN Chuối LP3': 'XL3',
      'XN Bò AD': 'XB1',
    };

    let typeAbbr = 'MMT';
    let resolvedCategory = category;

    if (vehicleTypeId) {
      const vt = await this.prisma.vehicleType.findUnique({
        where: { id: vehicleTypeId },
        select: { code: true, name: true },
      });
      if (vt) {
        resolvedCategory = vt.code;
      }
    }

    if (resolvedCategory && CATEGORY_ABBREVIATIONS[resolvedCategory]) {
      typeAbbr = CATEGORY_ABBREVIATIONS[resolvedCategory];
    } else if (resolvedCategory) {
      // Create a 3-letter abbreviation from category name
      typeAbbr = resolvedCategory.replace(/[^A-Z]/g, '').slice(0, 3) || 'MMT';
    }

    // Query existing vehicles matching the type
    const vehicles = await this.prisma.vehicle.findMany({
      where: {
        OR: [
          { code: { contains: typeAbbr } },
          ...(resolvedCategory ? [{ category: resolvedCategory as any }] : []),
        ],
      },
      select: { code: true },
    });

    let maxNumber = 0;
    for (const v of vehicles) {
      const match = v.code.match(/(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNumber && num < 10000) {
          maxNumber = num;
        }
      }
    }

    const nextNumber = maxNumber + 1;
    const padded = String(nextNumber).padStart(3, '0');
    const unitPfx = (unit && UNIT_PREFIXES[unit]) || 'CHT';
    const code = `${unitPfx}-${typeAbbr}-${padded}`;

    return {
      code,
      nextNumber,
      prefix: `${unitPfx}-${typeAbbr}`,
      category: resolvedCategory || 'MAY_DAO',
    };
  }

  // --------------------------------------------------------------------------
  // MASTER DATA: MANUFACTURERS & MODELS
  // --------------------------------------------------------------------------
  async findAllManufacturers() {
    const list = await this.prisma.vehicleManufacturer.findMany({
      include: {
        _count: { select: { vehicles: true, models: true } },
      },
      orderBy: { name: 'asc' },
    });
    return list.map((item) => ({
      id: item.id,
      name: item.name,
      countryName: item.countryName,
      countryCode: item.countryCode,
      active: item.active,
      vehicleCount: item._count.vehicles,
      modelCount: item._count.models,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    }));
  }

  async createManufacturer(data: { name: string; countryName?: string; countryCode?: string }) {
    const name = data.name.trim().toUpperCase();
    return this.prisma.vehicleManufacturer.create({
      data: {
        name,
        countryName: data.countryName?.trim() || null,
        countryCode: data.countryCode?.trim() || null,
        active: true,
      },
    });
  }

  async updateManufacturer(id: number, data: { name?: string; countryName?: string; countryCode?: string; active?: boolean }) {
    return this.prisma.vehicleManufacturer.update({
      where: { id },
      data: {
        ...(data.name ? { name: data.name.trim().toUpperCase() } : {}),
        ...(data.countryName !== undefined ? { countryName: data.countryName?.trim() || null } : {}),
        ...(data.countryCode !== undefined ? { countryCode: data.countryCode?.trim() || null } : {}),
        ...(data.active !== undefined ? { active: data.active } : {}),
      },
    });
  }

  async deleteManufacturer(id: number) {
    const item = await this.prisma.vehicleManufacturer.findUnique({ where: { id }, include: { _count: { select: { vehicles: true, models: true } } } });
    if (!item) throw new NotFoundException('Không tìm thấy hãng sản xuất.');
    if (item._count.vehicles || item._count.models || await this.prisma.vehicle.count({ where: { manufacturer: item.name } })) throw new ConflictException('Hãng đang có xe hoặc model liên kết. Hãy ngưng hoạt động để giữ lịch sử.');
    return this.prisma.vehicleManufacturer.delete({ where: { id } });
  }

  async findAllModels(manufacturerId?: number) {
    const where: Prisma.VehicleModelWhereInput = {};
    if (manufacturerId) where.manufacturerId = manufacturerId;

    const list = await this.prisma.vehicleModel.findMany({
      where,
      include: {
        manufacturer: { select: { id: true, name: true, countryName: true } },
        _count: { select: { vehicles: true } },
      },
      orderBy: [{ manufacturer: { name: 'asc' } }, { name: 'asc' }],
    });
    return list.map((m) => ({
      id: m.id,
      name: m.name,
      manufacturerId: m.manufacturerId,
      manufacturerName: m.manufacturer?.name,
      countryName: m.manufacturer?.countryName,
      categoryHint: m.categoryHint,
      active: m.active,
      vehicleCount: m._count.vehicles,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }));
  }

  async createModel(data: { name: string; manufacturerId: number; categoryHint?: any }) {
    return this.prisma.vehicleModel.create({
      data: {
        name: data.name.trim(),
        manufacturerId: data.manufacturerId,
        categoryHint: data.categoryHint || null,
        active: true,
      },
    });
  }

  async updateModel(id: number, data: { name?: string; manufacturerId?: number; categoryHint?: any; active?: boolean }) {
    return this.prisma.vehicleModel.update({
      where: { id },
      data: {
        ...(data.name ? { name: data.name.trim() } : {}),
        ...(data.manufacturerId ? { manufacturerId: data.manufacturerId } : {}),
        ...(data.categoryHint !== undefined ? { categoryHint: data.categoryHint || null } : {}),
        ...(data.active !== undefined ? { active: data.active } : {}),
      },
    });
  }

  async deleteModel(id: number) {
    const item = await this.prisma.vehicleModel.findUnique({ where: { id }, include: { _count: { select: { vehicles: true } }, manufacturer: true } });
    if (!item) throw new NotFoundException('Không tìm thấy model.');
    if (item._count.vehicles || await this.prisma.vehicle.count({ where: { modelName: item.name, manufacturer: item.manufacturer.name } })) throw new ConflictException('Model đang có xe liên kết. Hãy ngưng hoạt động để giữ lịch sử.');
    return this.prisma.vehicleModel.delete({ where: { id } });
  }

  async mergeCatalogItems(dto: { catalogType: string; sourceNames: string[]; targetName: string }) {
    const { catalogType, sourceNames, targetName } = dto;
    const cleanSources = sourceNames.map((s) => s.trim()).filter((s) => s && s !== targetName.trim());
    const cleanTarget = targetName.trim();
    if (!cleanTarget || cleanSources.length === 0) return { updatedVehicles: 0, removedItems: 0 };

    let updatedVehicles = 0;

    if (catalogType === 'units') {
      const [vehicles, implementsResult] = await this.prisma.$transaction([
        this.prisma.vehicle.updateMany({ where: { assignedUnitCode: { in: cleanSources } }, data: { assignedUnitCode: cleanTarget } }),
        this.prisma.agriculturalImplement.updateMany({ where: { assignedUnitCode: { in: cleanSources } }, data: { assignedUnitCode: cleanTarget } }),
      ]);
      updatedVehicles = vehicles.count + implementsResult.count;
    } else if (catalogType === 'locations') {
      const [vehicles, implementsResult] = await this.prisma.$transaction([
        this.prisma.vehicle.updateMany({ where: { currentLocationName: { in: cleanSources } }, data: { currentLocationName: cleanTarget } }),
        this.prisma.agriculturalImplement.updateMany({ where: { gatheringLocation: { in: cleanSources } }, data: { gatheringLocation: cleanTarget } }),
      ]);
      updatedVehicles = vehicles.count + implementsResult.count;
    } else if (catalogType === 'origins') {
      const res = await this.prisma.vehicle.updateMany({
        where: { origin: { in: cleanSources } },
        data: { origin: cleanTarget },
      });
      updatedVehicles = res.count;
    } else if (catalogType === 'purchaseConditions') {
      const res = await this.prisma.vehicle.updateMany({
        where: { purchaseCondition: { in: cleanSources } },
        data: { purchaseCondition: cleanTarget },
      });
      updatedVehicles = res.count;
    } else if (catalogType === 'suppliers') {
      const res1 = await this.prisma.vehicle.updateMany({
        where: { supplier: { in: cleanSources } },
        data: { supplier: cleanTarget },
      });
      const res2 = await this.prisma.vehicle.updateMany({
        where: { companyOwner: { in: cleanSources } },
        data: { companyOwner: cleanTarget },
      });
      updatedVehicles = res1.count + res2.count;
    } else if (catalogType === 'manufacturers') {
      let targetMf = await this.prisma.vehicleManufacturer.findFirst({
        where: { name: cleanTarget.toUpperCase() },
      });
      if (!targetMf) {
        targetMf = await this.prisma.vehicleManufacturer.create({
          data: { name: cleanTarget.toUpperCase(), active: true },
        });
      }
      const sourceMfs = await this.prisma.vehicleManufacturer.findMany({
        where: { name: { in: cleanSources.map((s) => s.toUpperCase()) } },
      });
      const sourceIds = sourceMfs.map((m) => m.id).filter((id) => id !== targetMf.id);
      if (sourceIds.length > 0) {
        await this.prisma.vehicleModel.updateMany({
          where: { manufacturerId: { in: sourceIds } },
          data: { manufacturerId: targetMf.id },
        });
        const res = await this.prisma.vehicle.updateMany({
          where: { manufacturerRefId: { in: sourceIds } },
          data: { manufacturerRefId: targetMf.id, manufacturer: targetMf.name },
        });
        updatedVehicles = res.count;
        await this.prisma.vehicleManufacturer.deleteMany({
          where: { id: { in: sourceIds } },
        });
      }
    } else if (catalogType === 'models') {
      const sourceModels = await this.prisma.vehicleModel.findMany({
        where: { name: { in: cleanSources } },
      });
      const sourceIds = sourceModels.map((m) => m.id);
      const targetModel = await this.prisma.vehicleModel.findFirst({
        where: { name: cleanTarget },
      });
      if (targetModel && sourceIds.length > 0) {
        const sourceIdsFiltered = sourceIds.filter((id) => id !== targetModel.id);
        const res = await this.prisma.vehicle.updateMany({
          where: { modelRefId: { in: sourceIdsFiltered } },
          data: { modelRefId: targetModel.id },
        });
        updatedVehicles = res.count;
        await this.prisma.vehicleModel.deleteMany({
          where: { id: { in: sourceIdsFiltered } },
        });
      }
    }

    const referenceTypeByCatalog: Record<string, CatalogType | undefined> = {
      origins: CatalogType.VEHICLE_ORIGIN,
      purchaseConditions: CatalogType.PURCHASE_CONDITION,
      suppliers: CatalogType.SUPPLIER,
    };
    const referenceType = referenceTypeByCatalog[catalogType];
    if (referenceType) {
      const normalizedKey = normalizeMasterDataKey(cleanTarget);
      const id = `${referenceType}-${Buffer.from(normalizedKey).toString('base64url').slice(0, 48)}`;
      await this.prisma.$transaction([
        this.prisma.catalogItem.upsert({
          where: { id },
          update: { name: cleanTarget, normalizedKey, status: 'HOAT_DONG' },
          create: { id, code: id, name: cleanTarget, normalizedKey, type: referenceType },
        }),
        this.prisma.catalogItem.updateMany({
          where: { type: referenceType, name: { in: cleanSources } },
          data: { status: 'TAM_DUNG' },
        }),
      ]);
    }

    return { updatedVehicles, removedItems: cleanSources.length };
  }

  async getSosAlerts() {
    try {
      return await this.prisma.driverSosAlert.findMany({
        include: {
          driver: { select: { id: true, fullName: true, phone: true } },
          vehicle: { select: { id: true, code: true, plate: true, name: true, category: true, complexCode: true, assignedUnitCode: true } },
          workshopRequest: { select: { id: true, code: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
    } catch (error) {
      try {
        await this.prisma.$executeRawUnsafe(
          "UPDATE driver_sos_alerts SET status = 'PENDING' WHERE status NOT IN ('PENDING', 'DISPATCHED', 'RESOLVED') OR status IS NULL OR status = ''"
        );
        return await this.prisma.driverSosAlert.findMany({
          include: {
            driver: { select: { id: true, fullName: true, phone: true } },
            vehicle: { select: { id: true, code: true, plate: true, name: true, category: true, complexCode: true, assignedUnitCode: true } },
            workshopRequest: { select: { id: true, code: true, status: true } },
          },
          orderBy: { createdAt: 'desc' },
        });
      } catch {
        return [];
      }
    }
  }

  private formatVNDate(d: Date | string | null | undefined): string {
    if (!d) return '';
    const date = new Date(d);
    if (isNaN(date.getTime())) return '';
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${hours}:${minutes} ${day}/${month}/${year}`;
  }

  async getFleetHistoryEvents(filter: FleetHistoryFilterDto, actor: OperationalActor) {
    const {
      complexCode,
      unit,
      search,
      type = 'ALL',
      vehicleId,
      page = 1,
      limit = 30,
    } = filter;

    const vehicleWhere: Prisma.VehicleWhereInput = {};
    const scope = await scopedManagementUnitIds(this.prisma, actor);
    if (scope) {
      const broad = await entryComplexes(this.prisma, actor);
      const received = receivedLoanProfileScope(actor, scope);
      vehicleWhere.OR = [{ managementUnitId: { in: scope } }, ...(broad.length ? [{ complexCode: { in: broad } }] : []), ...received];
    }
    if (complexCode && complexCode !== 'ALL' && complexCode !== 'ALL_KLH') {
      vehicleWhere.complexCode = complexCode;
    }
    if (unit && unit !== 'ALL') {
      vehicleWhere.unit = unit as any;
    }
    if (vehicleId) {
      vehicleWhere.id = Number(vehicleId);
    }

    const permissions = actor.permissionGroup?.permissions;
    const fleetView = permits(permissions, 'fleet', 'view');
    const rentalView = permits(permissions, 'rental', 'view');
    if (actor.permissionGroupId && fleetView !== rentalView) {
      const vehicles = await this.prisma.vehicle.findMany({ where: vehicleWhere, select: { id: true, catalogAttributes: true } });
      vehicleWhere.id = { in: vehicles.filter(row => (rentalOwnership(row.catalogAttributes) === 'THUÊ') === rentalView).map(row => row.id) };
    }

    // shortcut: tổng hợp lịch sử trong bộ nhớ; chuyển phân trang SQL khi lượng sự kiện tăng lớn.
    const events: any[] = [];

    // 1. WORKSHOP REQUESTS (Bảo dưỡng & Sửa chữa BTSC)
    if (type === 'ALL' || type === 'bts') {
      try {
        const wrWhere: Prisma.WorkshopRequestWhereInput = {};
        if (Object.keys(vehicleWhere).length > 0) {
          wrWhere.vehicle = vehicleWhere;
        }
        if (search) {
          wrWhere.OR = [
            { code: { contains: search } },
            { issueDescription: { contains: search } },
            { vehicle: { code: { contains: search } } },
            { vehicle: { plate: { contains: search } } },
            { vehicle: { name: { contains: search } } },
          ];
        }
        const workshopRequests = await this.prisma.workshopRequest.findMany({
          where: wrWhere,
          include: {
            vehicle: {
              select: { id: true, code: true, plate: true, name: true, unit: true, complexCode: true, assignedUnitCode: true },
            },
            reportedBy: {
              select: { id: true, fullName: true, phone: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        });

        for (const wr of workshopRequests) {
          const v = wr.vehicle;
          const reporterName = wr.reportedBy?.fullName || 'Bộ phận Kỹ thuật';
          const unitName = v?.assignedUnitCode || v?.unit || 'Xưởng BTSC';
          const typeLabel = wr.type === 'MAINTENANCE' ? 'Bảo dưỡng định kỳ' : 'Sửa chữa phục hồi kỹ thuật';
          events.push({
            id: `WR-${wr.id}`,
            code: wr.code,
            title: `Phiếu xưởng ${wr.code}: ${v?.name || 'Phương tiện'} (${v?.plate || v?.code || 'Chưa gắn biển'})`,
            description: wr.issueDescription || `${typeLabel} tại xưởng BTSC`,
            meta: `${this.formatVNDate(wr.createdAt)} • ${unitName} • KTV/Người lập: ${reporterName}`,
            actionText: 'Xem phiếu xưởng',
            actorName: wr.reportedBy?.fullName,
            badgeType: 'bts',
            createdAt: wr.createdAt,
            vehicleId: v?.id,
            vehicleCode: v?.code,
            vehicleName: v?.name,
            plate: v?.plate,
            unit: v?.unit,
            complexCode: v?.complexCode,
          });
        }
      } catch (err) {
        console.error('Lỗi truy vấn WorkshopRequest trong getFleetHistoryEvents:', err);
        throw err;
      }
    }

    // 2. VEHICLE DRIVER ASSIGNMENTS (Đổi/Phân công tài xế)
    if (type === 'ALL' || type === 'driver') {
      try {
        const vdaWhere: Prisma.VehicleDriverAssignmentWhereInput = {};
        if (Object.keys(vehicleWhere).length > 0) {
          vdaWhere.vehicle = vehicleWhere;
        }
        if (search) {
          vdaWhere.OR = [
            { reason: { contains: search } },
            { vehicle: { code: { contains: search } } },
            { vehicle: { plate: { contains: search } } },
            { vehicle: { name: { contains: search } } },
            { driver: { user: { fullName: { contains: search } } } },
          ];
        }
        const driverAssignments = await this.prisma.vehicleDriverAssignment.findMany({
          where: vdaWhere,
          include: {
            vehicle: {
              select: { id: true, code: true, plate: true, name: true, unit: true, complexCode: true, assignedUnitCode: true },
            },
            driver: {
              include: {
                user: { select: { id: true, fullName: true, phone: true } },
              },
            },
            assignedBy: {
              select: { id: true, fullName: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        });

        for (const vda of driverAssignments) {
          const v = vda.vehicle;
          const driverName = vda.driver?.user?.fullName || 'Tài xế';
          const assignerName = vda.assignedBy?.fullName || 'Điều phối viên';
          const typeStr = vda.type === 'PRIMARY' ? 'Lái chính' : vda.type === 'SECONDARY' ? 'Lái phụ' : 'Tạm thời';
          events.push({
            id: `VDA-${vda.id}`,
            code: `PC-LX-${vda.id}`,
            title: `Phân công ${typeStr}: ${driverName} - Xe ${v?.name || ''} (${v?.plate || v?.code || ''})`,
            description: vda.reason || `Bàn giao quyền điều khiển phương tiện cho tài xế ${driverName} (${typeStr})`,
            meta: `${this.formatVNDate(vda.effectiveFrom || vda.createdAt)} • ${v?.assignedUnitCode || v?.unit || 'Đội xe'} • Người duyệt: ${assignerName}`,
            actionText: 'Xem hồ sơ lái xe',
            actorName: vda.assignedBy?.fullName,
            badgeType: 'driver',
            createdAt: vda.effectiveFrom || vda.createdAt,
            vehicleId: v?.id,
            vehicleCode: v?.code,
            vehicleName: v?.name,
            plate: v?.plate,
            unit: v?.unit,
            complexCode: v?.complexCode,
          });
        }
      } catch (err) {
        console.error('Lỗi truy vấn VehicleDriverAssignment trong getFleetHistoryEvents:', err);
        throw err;
      }
    }

    // 4. MAINTENANCE RECORDS (Bảo dưỡng định kỳ mốc giờ)
    if (type === 'ALL' || type === 'bts') {
      try {
        const mrWhere: Prisma.MaintenanceRecordWhereInput = {};
        if (Object.keys(vehicleWhere).length > 0) {
          mrWhere.vehicle = vehicleWhere;
        }
        if (search) {
          mrWhere.OR = [
            { conclusion: { contains: search } },
            { vehicle: { code: { contains: search } } },
            { vehicle: { plate: { contains: search } } },
            { vehicle: { name: { contains: search } } },
          ];
        }
        const maintenanceRecords = await this.prisma.maintenanceRecord.findMany({
          where: mrWhere,
          include: {
            vehicle: {
              select: { id: true, code: true, plate: true, name: true, unit: true, complexCode: true, assignedUnitCode: true },
            },
            technician: {
              select: { id: true, fullName: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        });

        for (const mr of maintenanceRecords) {
          const v = mr.vehicle;
          const techName = mr.technician?.fullName || 'KTV Cơ điện';
          events.push({
            id: `MR-${mr.id}`,
            code: `BD-${mr.id}`,
            title: `Bảo dưỡng định kỳ cấp ${mr.level} - Mốc ${mr.currentHours}h máy`,
            description: mr.conclusion || `Thực hiện bảo dưỡng định kỳ kỹ thuật theo tiêu chuẩn mốc ${mr.currentHours}h máy cho xe ${v?.name} (${v?.plate || v?.code}).`,
            meta: `${this.formatVNDate(mr.createdAt)} • Xưởng BTSC • KTV: ${techName}`,
            actionText: 'Xem biên bản bảo dưỡng',
            actorName: mr.technician?.fullName,
            badgeType: 'bts',
            createdAt: mr.createdAt,
            vehicleId: v?.id,
            vehicleCode: v?.code,
            vehicleName: v?.name,
            plate: v?.plate,
            unit: v?.unit,
            complexCode: v?.complexCode,
          });
        }
      } catch (err) {
        console.error('Lỗi truy vấn MaintenanceRecord trong getFleetHistoryEvents:', err);
        throw err;
      }
    }

    const additional = await fleetHistoryExtra(this.prisma, vehicleWhere, type);
    events.push(...additional.filter(row => !search || JSON.stringify(row).toLocaleLowerCase('vi-VN').includes(search.toLocaleLowerCase('vi-VN'))));
    const fromTime = filter.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(filter.fromDate) ? Date.parse(`${filter.fromDate}T00:00:00+07:00`) : null;
    const toTime = filter.toDate && /^\d{4}-\d{2}-\d{2}$/.test(filter.toDate) ? Date.parse(`${filter.toDate}T23:59:59.999+07:00`) : null;
    if (fromTime != null || toTime != null) {
      for (let i = events.length - 1; i >= 0; i--) {
        const t = events[i]?.createdAt ? new Date(events[i].createdAt).getTime() : NaN;
        if (!Number.isFinite(t) || (fromTime != null && t < fromTime) || (toTime != null && t > toTime)) {
          events.splice(i, 1);
        }
      }
    }
    events.sort((a, b) => (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || String(a.id).localeCompare(String(b.id), 'vi', { numeric: true })) * (filter.sortDirection === 'desc' ? -1 : 1));

    // Thống kê KPIs thực tế
    const stats = {
      totalEvents: events.length,
      btsCount: events.filter(e => e.badgeType === 'bts').length,
      driverCount: events.filter(e => e.badgeType === 'driver').length,
      deliveryCount: events.filter(e => e.badgeType === 'delivery').length,
      diaryCount: events.filter(e => e.badgeType === 'diary').length,
      alertCount: events.filter(e => e.badgeType === 'alert').length,
    };

    // Phân trang
    const pageNum = Math.max(1, Number(page));
    const limitNum = Math.max(1, Number(limit));
    const startIndex = (pageNum - 1) * limitNum;
    const paginatedEvents = events.slice(startIndex, startIndex + limitNum);

    return {
      data: paginatedEvents,
      total: events.length,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(events.length / limitNum) || 1,
      stats,
    };
  }
}
