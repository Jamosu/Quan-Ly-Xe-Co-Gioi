import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateVehicleTypeDto,
  ImportVehicleTypeItemDto,
  KOUN_MOM_SUMMARY_PREFIX,
  KOUN_MOM_SUMMARY_SOURCE,
  LP_DP_REPORT_SOURCE,
  UpdateVehicleTypeDto,
  VehicleTypeFilterDto,
} from './dto/vehicle-type.dto';
import { validateFleetGroup } from '../common/utils/fleet-groups';
import { reservedCatalogCode } from '../common/utils/catalog-code';

@Injectable()
export class VehicleTypesService {
  constructor(private readonly prisma: PrismaService) {}

  private async allowedWork(ids?: string[], db: Prisma.TransactionClient = this.prisma, existingTypeId?: number) {
    if (ids === undefined) return undefined;
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Danh sách công việc bị trùng.');
    const jobs = await db.catalogItem.findMany({ where: { id: { in: ids }, type: 'DISPATCH_JOB_ITEM', OR: [{ status: 'HOAT_DONG' }, ...(existingTypeId ? [{ allowedVehicleTypes: { some: { id: existingTypeId } } }] : [])], metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true } });
    if (jobs.length !== ids.length) throw new BadRequestException('Chỉ chọn công việc sản xuất đang hoạt động trong danh mục.');
    return ids.map(id => ({ id }));
  }

  private normalizeCode(code: string): string {
    return code.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  }

  async importMany(items: ImportVehicleTypeItemDto[], username: string) {
    const codes = items.map(item => this.normalizeCode(item.code));
    if (new Set(codes).size !== codes.length || codes.some(code => !code || code.startsWith(KOUN_MOM_SUMMARY_PREFIX))) throw new BadRequestException('Mã loại bị trùng hoặc thuộc bộ tham chiếu Excel.');
    return this.prisma.$transaction(async tx => {
      let created = 0, updated = 0;
      for (const [index, item] of items.entries()) {
        const { referenceTypeCode, expectedUpdatedAt, catalogSource, allowedWorkIds, ...fields } = item;
        const work = await this.allowedWork(allowedWorkIds, tx);
        if (catalogSource) throw new BadRequestException('Nhập vào danh mục chung, không nhập bản sao bộ tổng hợp.');
        const current = await tx.vehicleType.findUnique({ where: { code: codes[index] } });
        if(!current&&codes[index].length>8)throw new BadRequestException('Mã loại xe mới tối đa 8 ký tự.');
        if(!current&&reservedCatalogCode(codes[index],'VEHICLE_TYPE'))throw new ConflictException('Mã ngắn đã được cấp cho loại xe cũ.');
        if (current && (!expectedUpdatedAt || current.updatedAt.toISOString() !== expectedUpdatedAt)) throw new ConflictException(`Loại ${current.code} đã thay đổi. Hãy mở lại file để đối chiếu.`);
        await validateFleetGroup(tx, fields.assetGroup);
        if (current && fields.assetGroup !== current.assetGroup) throw new ConflictException(`Loại ${current.code}: dùng Điều chuyển nhóm để kiểm tra các hồ sơ liên quan.`);
        const reference = referenceTypeCode ? await tx.vehicleType.findUnique({ where: { code: referenceTypeCode } }) : current;
        if (!reference || (!current && !reference.active) || reference.code.startsWith(KOUN_MOM_SUMMARY_PREFIX) || reference.assetGroup !== fields.assetGroup) throw new BadRequestException(`Loại ${fields.code}: chọn loại tham chiếu cùng nhóm.`);
        if (current && (reference.category !== current.category || reference.implementCategory !== current.implementCategory)) throw new ConflictException('Nhập file không được đổi công năng của loại đã có.');
        const data = { ...fields, code: codes[index], category: reference.category, implementCategory: reference.implementCategory, operationalDomain: reference.operationalDomain, implementRequirement: reference.implementRequirement, isAssignable: reference.isAssignable, updatedUser: username };
        if (current) { await tx.vehicleType.update({ where: { id: current.id }, data: { ...data, ...(work ? { allowedWorkItems: { set: work } } : {}) } }); updated++; }
        else { await tx.vehicleType.create({ data: { ...data, ...(work ? { allowedWorkItems: { connect: work } } : {}), createdUser: username, requiredLicenseClass: reference.requiredLicenseClass, defaultMaintenanceHours: fields.defaultMaintenanceHours ?? reference.defaultMaintenanceHours, defaultFuelQuotaRate: fields.defaultFuelQuotaRate ?? reference.defaultFuelQuotaRate, defaultFuelQuotaUnit: fields.defaultFuelQuotaUnit ?? reference.defaultFuelQuotaUnit } }); created++; }
      }
      return { created, updated, total: items.length };
    }, { isolationLevel: 'Serializable', timeout: 60000 });
  }

  async findAll(filter: VehicleTypeFilterDto = {}) {
    const isSummary = filter.catalogSource === KOUN_MOM_SUMMARY_SOURCE;
    const where: Prisma.VehicleTypeWhereInput = isSummary
      ? { code: { startsWith: KOUN_MOM_SUMMARY_PREFIX } }
      : { NOT: { code: { startsWith: KOUN_MOM_SUMMARY_PREFIX } } };
    if (filter.catalogSource === LP_DP_REPORT_SOURCE) where.sourceLabels = { array_contains: [LP_DP_REPORT_SOURCE] };
    if (filter.search) {
      where.OR = [
        { code: { contains: filter.search } },
        { name: { contains: filter.search } },
        { description: { contains: filter.search } },
      ];
    }
    if (filter.active !== undefined) where.active = filter.active;
    if (filter.parentId !== undefined) where.parentId = filter.parentId;

    const [types, vehicleDetails] = await Promise.all([
      this.prisma.vehicleType.findMany({
        where,
        include: {
          allowedWorkItems: { select: { id: true, code: true, name: true, status: true } },
          parent: { select: { id: true, code: true, name: true } },
          _count: { select: { vehicles: true, implements: true, children: true } },
        },
        orderBy: isSummary ? [{ code: 'asc' }] : [{ assetGroup: 'asc' }, { name: 'asc' }],
      }),
      isSummary ? Promise.resolve([]) : this.prisma.vehicle.findMany({
        where: { vehicleTypeId: { not: null } },
        select: {
          vehicleTypeId: true,
          manufacturer: true,
          modelName: true,
          origin: true,
          assignedUnitCode: true,
          powerHp: true,
        },
      }),
    ]);

    const details = new Map<number, {
      manufacturers: Set<string>;
      models: Set<string>;
      origins: Set<string>;
      assignedUnits: Set<string>;
      powerRatings: Set<string>;
    }>();
    for (const vehicle of vehicleDetails) {
      if (!vehicle.vehicleTypeId) continue;
      const aggregate = details.get(vehicle.vehicleTypeId) || {
        manufacturers: new Set<string>(),
        models: new Set<string>(),
        origins: new Set<string>(),
        assignedUnits: new Set<string>(),
        powerRatings: new Set<string>(),
      };
      if (vehicle.manufacturer) aggregate.manufacturers.add(vehicle.manufacturer);
      if (vehicle.modelName) aggregate.models.add(vehicle.modelName);
      if (vehicle.origin) aggregate.origins.add(vehicle.origin);
      if (vehicle.assignedUnitCode) aggregate.assignedUnits.add(vehicle.assignedUnitCode);
      if (vehicle.powerHp) aggregate.powerRatings.add(vehicle.powerHp);
      details.set(vehicle.vehicleTypeId, aggregate);
    }

    return types.map(({ _count, ...type }) => {
      const aggregate = details.get(type.id);
      return {
        ...type,
        vehicleCount: _count.vehicles,
        implementCount: _count.implements || 0,
        assetCount: _count.vehicles + (_count.implements || 0),
        childCount: _count.children,
        manufacturers: [...(aggregate?.manufacturers || [])].sort((a, b) => a.localeCompare(b, 'vi')),
        models: [...(aggregate?.models || [])].sort((a, b) => a.localeCompare(b, 'vi')),
        origins: [...(aggregate?.origins || [])].sort((a, b) => a.localeCompare(b, 'vi')),
        assignedUnits: [...(aggregate?.assignedUnits || [])].sort((a, b) => a.localeCompare(b, 'vi')),
        powerRatings: [...(aggregate?.powerRatings || [])].sort((a, b) => a.localeCompare(b, 'vi')),
      };
    });
  }

  async findOne(id: number) {
    const item = await this.prisma.vehicleType.findUnique({
      where: { id },
      include: { allowedWorkItems: { select: { id: true, code: true, name: true, status: true } }, _count: { select: { vehicles: true, implements: true, children: true } } },
    });
    if (!item) throw new NotFoundException(`Không tìm thấy chủng loại xe #${id}`);
    return item;
  }

  async remove(id: number) {
    const item = await this.prisma.vehicleType.findUnique({ where: { id }, include: { _count: { select: { vehicles: true, implements: true, children: true, maintenanceStandards: true, productionPlanItems: true, requestedWorkOrders: true, implementCompatibilities: true } } } });
    if (!item) throw new NotFoundException('Không tìm thấy loại Xe/MMTB.');
    if (Object.values(item._count).some((count) => count > 0)) throw new ConflictException('Loại đang được sử dụng. Hãy ngưng hoạt động để giữ lịch sử.');
    return this.prisma.vehicleType.delete({ where: { id } });
  }

  async create(dto: CreateVehicleTypeDto, username?: string) {
    if (dto.category && dto.implementCategory) throw new BadRequestException('Chỉ chọn một công năng tham chiếu.');
    await validateFleetGroup(this.prisma, dto.assetGroup);
    const { catalogSource, allowedWorkIds, ...data } = dto;
    const work = await this.allowedWork(allowedWorkIds);
    const normalizedCode = this.normalizeCode(dto.code);
    const isSummary = catalogSource === KOUN_MOM_SUMMARY_SOURCE;
    if (!isSummary && normalizedCode.startsWith(KOUN_MOM_SUMMARY_PREFIX)) {
      throw new BadRequestException('Mã KM_TH_ dành cho danh mục tổng hợp Koun Mom.');
    }
    if(!isSummary && normalizedCode.length>8)throw new BadRequestException('Mã loại xe mới tối đa 8 ký tự.');
    const code = isSummary && !normalizedCode.startsWith(KOUN_MOM_SUMMARY_PREFIX)
      ? KOUN_MOM_SUMMARY_PREFIX + normalizedCode : normalizedCode;
    const existing = await this.prisma.vehicleType.findUnique({ where: { code } });
    if(!existing&&reservedCatalogCode(code,'VEHICLE_TYPE'))throw new ConflictException('Mã ngắn đã được cấp cho loại xe cũ.');
    if (existing) throw new ConflictException(`Mã chủng loại ${code} đã tồn tại.`);
    return this.prisma.vehicleType.create({
      data: { ...data, createdUser: username, updatedUser: username, code, active: dto.active ?? true,
        ...(work ? { allowedWorkItems: { connect: work } } : {}),
        ...(isSummary ? { category: null, isAssignable: false, sourceLabels: ['KOUN_MOM_01_TH', 'Tạo thủ công'] } : {}),
      },
    });
  }

  async update(id: number, dto: UpdateVehicleTypeDto, username?: string) {
    const item = await this.findOne(id);
    if (dto.category && dto.implementCategory) throw new BadRequestException('Chỉ chọn một công năng tham chiếu.');
    if (((item._count?.vehicles || 0) + (item._count?.implements || 0)) > 0 && ((dto.category !== undefined && dto.category !== item.category) || (dto.implementCategory !== undefined && dto.implementCategory !== item.implementCategory))) throw new ConflictException('Loại đã có hồ sơ. Hãy đối chiếu từng tài sản trước khi đổi công năng.');
    const { catalogSource, linkedAssetMove, allowedWorkIds, ...data } = dto;
    const work = await this.allowedWork(allowedWorkIds, this.prisma, id);
    const isSummary = item.code.startsWith(KOUN_MOM_SUMMARY_PREFIX);
    if (catalogSource && !isSummary) throw new BadRequestException('Không chuyển loại đang dùng trong hồ sơ xe sang danh mục tổng hợp.');
    await validateFleetGroup(this.prisma, dto.assetGroup, item.assetGroup);
    const normalizedCode = dto.code ? this.normalizeCode(dto.code) : undefined;
    if (!isSummary && normalizedCode?.startsWith(KOUN_MOM_SUMMARY_PREFIX)) throw new BadRequestException('Mã KM_TH_ dành cho danh mục tổng hợp Koun Mom.');
    const code = normalizedCode && isSummary && !normalizedCode.startsWith(KOUN_MOM_SUMMARY_PREFIX)
      ? KOUN_MOM_SUMMARY_PREFIX + normalizedCode : normalizedCode;
    if (code) {
      const existing = await this.prisma.vehicleType.findFirst({
        where: { code, id: { not: id } },
      });
      if (existing) throw new ConflictException(`Mã chủng loại ${code} đã tồn tại.`);
    }
    const updateData = {
      ...data,
      ...(work ? { allowedWorkItems: { set: work } } : {}),
      ...(dto.category ? { implementCategory: null } : dto.implementCategory ? { category: null } : {}),
      updatedUser: username,
      ...(code ? { code } : {}),
      ...(isSummary ? { category: null, isAssignable: false } : {}),
    };
    if (dto.assetGroup !== undefined && dto.assetGroup !== item.assetGroup) {
      return this.prisma.$transaction(async (tx) => {
        const current = await tx.vehicleType.findUnique({ where: { id }, select: { assetGroup: true } });
        if (!current || current.assetGroup !== item.assetGroup) {
          throw new ConflictException('Nhóm hiện tại của loại đã thay đổi. Hãy làm mới rồi điều chuyển lại.');
        }
        await validateFleetGroup(tx, dto.assetGroup, current.assetGroup);
        if (!isSummary && linkedAssetMove !== 'ALL_LINKED') {
          const groups = await tx.vehicle.findMany({ where: { vehicleTypeId: id }, select: { assetGroup: true }, distinct: ['assetGroup'] });
          const equipmentGroups = await tx.agriculturalImplement.findMany({ where: { vehicleTypeId: id }, select: { assetGroup: true }, distinct: ['assetGroup'] });
          if ([...groups, ...equipmentGroups].some((row) => row.assetGroup && row.assetGroup !== item.assetGroup)) {
            throw new ConflictException('Loại này chứa hồ sơ thuộc nhiều nhóm. Dùng Điều chuyển nhóm để xác nhận cập nhật tất cả hồ sơ liên kết.');
          }
        }
        const updatedType = await tx.vehicleType.update({ where: { id }, data: updateData });
        if (!isSummary) await tx.vehicle.updateMany({
          where: { vehicleTypeId: id },
          data: { assetGroup: dto.assetGroup },
        });
        if (!isSummary) await tx.agriculturalImplement.updateMany({ where: { vehicleTypeId: id }, data: { assetGroup: dto.assetGroup } });
        return updatedType;
      }, { isolationLevel: 'Serializable' });
    }
    return this.prisma.vehicleType.update({ where: { id }, data: updateData });
  }
}
