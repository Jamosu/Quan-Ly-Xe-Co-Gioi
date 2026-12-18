import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DispatchCatalogDto } from './dto/dispatch-catalog.dto';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { workDriverMatches } from '../fleet-work/fleet-work.service';
import { IT_GROUP, permits, usesFixedUnitScope } from '../permissions/permission-catalog';
import { entryComplexes } from '../permissions/entry-scope';
import { createReadStream, existsSync, statSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogType, FuelQuotaUnit, ImplementCategory, Prisma, Role, VehicleStatus } from '@prisma/client';
import { normalizeMasterDataKey } from '../common/utils/master-data-normalization';
import { canonicalPurchaseCondition } from '../common/utils/purchase-condition';
import { FLEET_ATTRIBUTE_KEYS } from '../common/dto/fleet-catalog-attributes.dto';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { validateFleetGroup } from '../common/utils/fleet-groups';
import { nextRentalContractorCode } from '../common/utils/rental';
import { syncEmployeePersonnel, employed, eligibleUnitPersonnel } from '../common/utils/unit-personnel';
import { CATALOG_CODE_MAX_LENGTH, SHORT_CATALOG_TYPES, catalogDisplayCode, reservedCatalogCode } from '../common/utils/catalog-code';

@Injectable()
export class CatalogsService {
  constructor(private prisma: PrismaService) {}

  async assertDelegatedWrite(actor: OperationalActor, input: Partial<Prisma.CatalogItemUncheckedCreateInput>, id?: string) {
    if (actor.role === Role.SUPER_ADMIN) return;
    const targetId = id || input.id;
    const existing = targetId ? await this.prisma.catalogItem.findUnique({ where: { id: targetId } }) : null;
    if (id && !existing) throw new NotFoundException('Không tìm thấy danh mục.');
    if (existing && !permits(actor.permissionGroup?.permissions, 'catalogs', 'edit')) throw new ForbiddenException('Sửa hồ sơ đã có cần quyền Chỉnh sửa danh mục.');
    if (existing && input.type && input.type !== existing.type) throw new ForbiddenException('Không được đổi loại danh mục.');
    const parents: Partial<Record<CatalogType, CatalogType>> = { REGION: 'COMPLEX', ENTERPRISE: 'COMPLEX', FARM: 'ENTERPRISE', PLOT: 'FARM', LAND_PARCEL: 'PLOT' };
    const scopes = await this.prisma.driverManagementAccessScope.findMany({ where: { userId: actor.id, managementUnitId: null, isManagerProjection: false }, select: { complexCode: true } });
    const check = async (item: Partial<Prisma.CatalogItemUncheckedCreateInput>) => {
      if (item.type === 'VEHICLE_GROUP' || item.type === 'VEHICLE_CATEGORY') return;
      let current = item;
      const seen = new Set<string>();
      while (current.type !== 'COMPLEX') {
        const type = parents[current.type];
        if (!type || !current.parentCode || seen.has(current.parentCode)) throw new ForbiddenException('Chỉ quản lý cơ cấu trong KLH được cấp hoặc nhóm/loại xe.');
        seen.add(current.parentCode);
        const parentId = (current.metadataJson as Prisma.JsonObject)?.organizationParentId;
        const matches = await this.prisma.catalogItem.findMany({ where: { type, code: current.parentCode, ...(parentId ? { id: String(parentId) } : {}) } });
        if (matches.length !== 1) throw new ForbiddenException('Không xác định được cấp trên trong phạm vi được cấp.');
        current = matches[0];
      }
      if (!scopes.some(scope => scope.complexCode === current.code)) throw new ForbiddenException('Cơ cấu nằm ngoài KLH được cấp.');
    };
    if (existing) await check(existing);
    await check({ ...existing, ...input, metadataJson: { ...(existing?.metadataJson as Prisma.JsonObject), ...(input.metadataJson as Prisma.JsonObject) } });
  }

  async dispatchCatalogs() {
    const rows = await this.prisma.catalogItem.findMany({ where: { type: { in: ['DISPATCH_JOB_GROUP', 'DISPATCH_JOB_ITEM'] } }, orderBy: { code: 'asc' } });
    return { groups: rows.filter(r => r.type === 'DISPATCH_JOB_GROUP'), jobs: rows.filter(r => r.type === 'DISPATCH_JOB_ITEM') };
  }

  async saveDispatchCatalog(dto: DispatchCatalogDto, actor: OperationalActor, id?: string, db: Prisma.TransactionClient = this.prisma) {
    const existing = id ? await db.catalogItem.findUnique({ where: { id } }) : null;
    if (id && (!existing || !['DISPATCH_JOB_GROUP', 'DISPATCH_JOB_ITEM'].includes(existing.type))) throw new NotFoundException('Không tìm thấy danh mục Điều phối.');
    if (existing && (existing.type !== dto.type || existing.code !== dto.code.trim())) throw new BadRequestException('Không thay đổi mã hoặc loại danh mục đã tạo.');
    if (!dto.code.trim() || !dto.name.trim()) throw new BadRequestException('Nhập mã và tên danh mục.');
    const duplicate = await db.catalogItem.findFirst({ where: { type: dto.type, code: dto.code.trim(), ...(id ? { id: { not: id } } : {}) } });
    if (duplicate) throw new BadRequestException('Mã danh mục đã tồn tại.');
    const parent = dto.type === 'DISPATCH_JOB_ITEM' ? await db.catalogItem.findFirst({ where: { type: 'DISPATCH_JOB_GROUP', code: dto.parentCode, status: 'HOAT_DONG' } }) : null;
    if (dto.type === 'DISPATCH_JOB_ITEM' && (!dto.parentCode || !parent)) throw new BadRequestException('Chọn nhóm hạng mục đang hoạt động.');
    const oldMeta = existing?.metadataJson && typeof existing.metadataJson === 'object' && !Array.isArray(existing.metadataJson) ? existing.metadataJson : {};
    const translations = { ...oldMeta };
    for (const key of ['nameEn', 'nameKm'] as const) {
      if (typeof dto[key] !== 'string') continue;
      const value = dto[key].trim();
      if (value !== translations[key]) delete translations[key + 'Source'];
      if (value) translations[key] = value;
      else delete translations[key];
    }
    const username = (actor as OperationalActor & { username?: string }).username ?? String(actor.id);
    const data = { type: dto.type, code: dto.code.trim(), name: dto.name.trim(), parentCode: parent?.code ?? null, parentName: parent?.name ?? null,
      status: dto.status ?? 'HOAT_DONG', description: dto.description, normalizedKey: dto.code.trim().toLowerCase(), updatedUser: username,
      metadataJson: { ...translations, targetUnit: dto.targetUnit?.trim() ?? '', design: dto.design ?? '', vehicleHint: dto.vehicleHint ?? '', usage: dto.usage ?? 'WORK' } };
    if (!existing) return db.catalogItem.create({ data: { ...data, id: randomUUID(), createdUser: username } });
    try {
      return await db.catalogItem.update({ where: { id: existing.id, updatedAt: existing.updatedAt }, data });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('Danh mục đã thay đổi. Tải lại trước khi lưu bản dịch.');
      }
      throw error;
    }
  }

  async removeDispatchCatalog(id: string) {
    return this.prisma.$transaction(async tx => {
      const row = await tx.catalogItem.findUnique({ where: { id } });
      if (!row || !['DISPATCH_JOB_GROUP', 'DISPATCH_JOB_ITEM'].includes(row.type)) throw new NotFoundException('Không tìm thấy danh mục Điều phối.');
      const [orders, suggestions, children, dailyReports, capabilities] = await Promise.all([
        tx.operationalWorkOrder.count({ where: { OR: [{ jobGroupId: id }, { catalogJobId: id }] } }),
        tx.dispatchCatalogSuggestion.count({ where: { OR: [{ resolvedCatalogItemId: id }, { jobGroupId: id }] } }),
        row.type === 'DISPATCH_JOB_GROUP' ? tx.catalogItem.count({ where: { type: 'DISPATCH_JOB_ITEM', parentCode: row.code } }) : 0,
        tx.fleetDailyReport.count({ where: { jobId: id } }),
        tx.vehicleType.count({ where: { allowedWorkItems: { some: { id } } } }),
      ]);
      if (orders || suggestions || children || dailyReports || capabilities) throw new BadRequestException('Danh mục đã có dữ liệu liên quan. Hãy ngưng hoạt động để giữ lịch sử.');
      return tx.catalogItem.delete({ where: { id } });
    });
  }

  private async validateFleetReference(type: CatalogType, code: string, name: string, id?: string, db: Prisma.TransactionClient = this.prisma) {
    const referenceTypes = [...Object.keys(FLEET_ATTRIBUTE_KEYS), 'MMTB_CODE', 'VEHICLE_GROUP', 'ASSET_STATUS', 'INSPECTION_TYPE', 'VEHICLE_CATEGORY', 'COMPLEX', 'REGION', 'ENTERPRISE', 'FARM', 'PLOT', 'LAND_PARCEL', 'VEHICLE_ORIGIN', 'PURCHASE_CONDITION', 'SUPPLIER', 'RENTAL_CONTRACTOR', 'COMPANY_OWNER'];
    const existing = id ? await db.catalogItem.findUnique({ where: { id } }) : null;
    if (!referenceTypes.includes(type) && !referenceTypes.includes(existing?.type)) return;
    if (!code?.trim() || !name?.trim()) throw new BadRequestException('Mã và tên danh mục là bắt buộc.');
    if(!existing&&SHORT_CATALOG_TYPES.includes(type)){
      if(!/^[A-Z0-9_-]{1,8}$/.test(code))throw new BadRequestException(`Mã danh mục tối đa ${CATALOG_CODE_MAX_LENGTH} ký tự: chữ in hoa, số, dấu - hoặc _.`);
      if(reservedCatalogCode(code,type))throw new BadRequestException('Mã ngắn đã được cấp cho danh mục cũ.');
      const items=await db.catalogItem.findMany({where:{type},select:{code:true,type:true}});
      if(items.some(item=>catalogDisplayCode(item)===code))throw new BadRequestException('Mã ngắn đã tồn tại trong danh mục này.');
    }
    if (existing && (existing.type !== type || existing.code !== code)) {
      throw new BadRequestException('Không đổi mã hoặc loại của danh mục đã tạo.');
    }
    const duplicate = await db.catalogItem.findFirst({ where: { type, code, ...(id ? { id: { not: id } } : {}) } });
    if (duplicate) throw new BadRequestException('Mã đã tồn tại trong danh mục này.');
  }

  private readonly templateFiles: Record<string, string> = {
    COMPANY: 'Template__CongTy.xlsx',
    COMPLEX: 'Template__KhuLienHop.xlsx',
    DEPARTMENT: 'Template__PhongBan.xlsx',
    ENTERPRISE: 'Template__XiNghiep.xlsx',
    FARM: 'Template__Nongtruong.xlsx',
    TEAM: 'Template__Doi.xlsx',
    PLOT: 'Template__Lo.xlsx',
    LAND_PARCEL: 'Template__Thua.xlsx',
    VEHICLE: 'Template_Import_Ho_So_Xe_THACO_AGRI.xlsx',
    IMPLEMENT: 'Template_Import_Thiet_Bi_Nong_Cu_THACO_AGRI.xlsx',
    ASSIGNMENT: 'Template_Import_Phan_Bo_Dieu_Chuyen_THACO_AGRI.xlsx',
    DRIVER: 'Template_Import_Ho_So_Lai_Xe_THACO_AGRI.xlsx',
    POSITION: 'Template__ChucDanh.xlsx',
  };

  getReferenceDocument(key: string) {
    const filename = { maintenance: 'maintenance-policy.pdf', repair: 'repair-procedure.pdf' }[key];
    if (!filename) throw new NotFoundException('Không tìm thấy tài liệu tham khảo.');
    const path = [join(process.cwd(), 'docs', 'references', filename), join(process.cwd(), '..', 'docs', 'references', filename)].find(existsSync);
    if (!path) throw new NotFoundException('Chưa có tệp tài liệu tham khảo trên máy chủ.');
    return { filename, stream: createReadStream(path) };
  }

  getTemplate(type: string) {
    const normalizedType = type.trim().toUpperCase();
    const primaryName = this.templateFiles[normalizedType];
    if (!primaryName) {
      throw new NotFoundException(`Không có file mẫu cho danh mục ${type}`);
    }

    const candidateFilenames = [
      primaryName,
      primaryName.replace('.xlsx', '.xls'),
      primaryName.replace('.xls', '.xlsx'),
    ];

    let fullPath: string | undefined;
    let finalFilename = primaryName;

    for (const fn of candidateFilenames) {
      const found = [
        join(process.cwd(), 'FileTemplate_mau', fn),
        join(process.cwd(), 'backend', 'FileTemplate_mau', fn),
        join(__dirname, '..', '..', '..', 'FileTemplate_mau', fn),
        join(__dirname, '..', '..', 'FileTemplate_mau', fn),
      ].find((candidate) => existsSync(candidate));
      if (found) {
        fullPath = found;
        finalFilename = fn;
        break;
      }
    }

    if (!fullPath) {
      throw new NotFoundException(`Không tìm thấy file mẫu ${primaryName}`);
    }
    let size: number;
    try {
      size = statSync(fullPath).size;
    } catch {
      throw new NotFoundException(`Không tìm thấy file mẫu ${primaryName}`);
    }

    return {
      filename: finalFilename,
      size,
      contentType: finalFilename.endsWith('.xls')
        ? 'application/vnd.ms-excel'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      stream: createReadStream(fullPath),
    };
  }

  // --------------------------------------------------------------------------
  // 1. CATALOG ITEMS (COMPLEX, DEPARTMENT, ENTERPRISE, FARM, TEAM, PLOT, LAND_PARCEL)
  // --------------------------------------------------------------------------
  async findAll(type?: CatalogType, search?: string, parentCode?: string, actor?: OperationalActor) {
    if ((type === CatalogType.GPS_MAP_LAYER || type === CatalogType.GPS_VEHICLE_ICON)) throw new BadRequestException('Dùng danh mục bản đồ hoặc biểu tượng GPS chuyên biệt.');
    const where: any = { type: { notIn: [CatalogType.GPS_MAP_LAYER, CatalogType.GPS_VEHICLE_ICON] } };
    const groupCode = actor?.permissionGroup?.code;
    if (actor && (usesFixedUnitScope(groupCode) || ['A01', 'A02', 'A03', IT_GROUP].includes(groupCode || '')) && (type === 'COMPLEX' || type === 'REGION')) {
      const scopes = await this.prisma.driverManagementAccessScope.findMany({
        where: { userId: actor.id, ...(groupCode === IT_GROUP ? { managementUnitId: null, isManagerProjection: false }
          : usesFixedUnitScope(groupCode) ? { managementUnitId: { not: null } } : {}) },
        select: { complexCode: true },
      });
      const complexes = [...new Set(scopes.map(s => s.complexCode))];
      where[type === 'COMPLEX' ? 'code' : 'parentCode'] = { in: complexes };
    }
    if (type) {
      if (Object.values(CatalogType).includes(type as CatalogType)) {
        where.type = type;
      } else {
        return [];
      }
    }
    if (parentCode && parentCode !== 'ALL') {
      where.OR = [
        { parentCode },
        { parentName: { contains: parentCode } },
      ];
    }
    if (search) {
      const searchCondition = [
        { code: { contains: search } },
        { name: { contains: search } },
        { parentName: { contains: search } },
      ];
      if (where.OR) {
        where.AND = [
          { OR: where.OR },
          { OR: searchCondition },
        ];
        delete where.OR;
      } else {
        where.OR = searchCondition;
      }
    }
    const loaded = await this.prisma.catalogItem.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { code: 'asc' }],
    });
    const items = loaded.filter(item => item.type !== CatalogType.RENTAL_CONTRACTOR || !(item.metadataJson as Prisma.JsonObject)?.rentalCatalogArchived);
    if (type !== CatalogType.VEHICLE_CATEGORY) return items;
    const counts = await this.prisma.agriculturalImplement.groupBy({ by: ['category'], _count: { id: true } });
    return items.map((item) => ({ ...item, equipmentCount: counts.find((group) => group.category === item.code)?._count.id || 0 }));
  }

  private async mergedOrganization(id: string) {
    const aliases = await this.prisma.catalogItem.findMany({ where: { type: CatalogType.ENTERPRISE } });
    const matches = aliases.filter(row => Array.isArray((row.metadataJson as Prisma.JsonObject)?.organizationMergedIds) && ((row.metadataJson as Prisma.JsonObject).organizationMergedIds as string[]).includes(id));
    if (matches.length > 1) throw new BadRequestException('ID cũ liên kết nhiều hồ sơ; cần đối chiếu.');
    return matches[0];
  }

  async findOne(id: string) {
    let item = await this.prisma.catalogItem.findUnique({
      where: { id },
    });
    if (!item) item = await this.mergedOrganization(id);
    if (!item) {
      throw new NotFoundException(`Không tìm thấy danh mục có ID ${id}`);
    }
    if ((item.type === CatalogType.GPS_MAP_LAYER || item.type === CatalogType.GPS_VEHICLE_ICON)) throw new BadRequestException('Dùng danh mục bản đồ hoặc biểu tượng GPS chuyên biệt.');
    return item;
  }

  private async validateOrganization(data: any, id: string, db: Prisma.TransactionClient = this.prisma) {
    const existing = await db.catalogItem.findUnique({ where: { id } });
    const type = data.type ?? existing?.type;
    const parentTypes: Partial<Record<CatalogType, CatalogType[]>> = {
      REGION: [CatalogType.COMPLEX], ENTERPRISE: [CatalogType.COMPLEX],
      FARM: [CatalogType.ENTERPRISE], PLOT: [CatalogType.FARM], LAND_PARCEL: [CatalogType.PLOT],
    };
    if (type !== CatalogType.COMPLEX && !parentTypes[type]) return;
    if (type === CatalogType.REGION && (isLiquidatedAssignedUnit(data.name ?? existing?.name) || isLiquidatedAssignedUnit(data.code ?? existing?.code) || isLiquidatedAssignedUnit(data.metadataJson?.vehicleRegionCode))) throw new BadRequestException('Loại biên là tình trạng tài sản, không phải khu vực.');
    const allowedParents = parentTypes[type];
    const parentCode = data.parentCode ?? existing?.parentCode;
    if (type === CatalogType.ENTERPRISE) {
      const code = data.code ?? existing?.code;
      const duplicate = await db.catalogItem.findFirst({ where: {
        type: CatalogType.ENTERPRISE, id: { not: id }, parentCode,
        OR: [{ code }, { metadataJson: { path: '$.organizationSourceCodes', array_contains: [code] } }],
      } });
      if (duplicate) throw new BadRequestException(`Mã xí nghiệp đã thuộc ${duplicate.code} · ${duplicate.name}. Chọn hồ sơ hiện có trong Cơ cấu công ty.`);
    }
    if (allowedParents) {
      const parentId = data.metadataJson?.organizationParentId ?? (existing?.metadataJson as Prisma.JsonObject)?.organizationParentId;
      const candidates = parentCode ? await db.catalogItem.findMany({ where: { type: { in: allowedParents }, code: parentCode, ...(parentId ? { id: String(parentId) } : {}) } }) : [];
      if (candidates.length > 1) throw new BadRequestException('Mã cấp trên bị trùng; chọn đúng hồ sơ cấp trên theo ID.');
      const parent = candidates.length === 1 ? candidates[0] : null;
      if (!parent || (parent.status === 'TAM_DUNG' && parentCode !== existing?.parentCode)) throw new BadRequestException('Chọn cấp trên đang hoạt động đúng cơ cấu KLH → Xí nghiệp → Nông trường → Lô → Thửa.');
    }
    const companyId = data.metadataJson?.companyId;
    if (type === CatalogType.COMPLEX && companyId != null && !await db.companyEntity.findUnique({ where: { id: companyId } })) throw new BadRequestException('Công ty trực thuộc không tồn tại.');
    if (data.status === 'TAM_DUNG' && await db.catalogItem.count({ where: { parentCode: data.code || existing?.code, status: 'HOAT_DONG' } })) throw new BadRequestException('Còn đơn vị cấp dưới đang hoạt động.');
  }

  private validateReferenceInput(data: any) {
    if (data.type === CatalogType.PURCHASE_CONDITION && data.name !== undefined && data.status !== 'TAM_DUNG') {
      const name = canonicalPurchaseCondition(data.name);
      if (!name) throw new BadRequestException('Tình trạng khi tiếp nhận chỉ có Mua mới hoặc Đã qua sử dụng.');
      data.name = name;
    }
    if (data.type === 'MMTB_CODE' && data.code !== undefined) {
      if (typeof data.code !== 'string') throw new BadRequestException('Mã MMTB không hợp lệ.');
      data.code = data.code.normalize('NFC').trim().toUpperCase().replace(/-+$/, '');
      if (!/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+$/u.test(data.code) || /-\d+$/.test(data.code)) throw new BadRequestException('Nhập mã chung như CHT-MĐA, CHT-MUI; không nhập số thứ tự xe.');
    }
    if (['ASSET_CLASSIFICATION', 'ASSET_CLASSIFICATION_NEW'].includes(data.type)) throw new BadRequestException('Danh mục phân loại Excel đã bỏ. Sử dụng chủng loại Xe/MMTB.');
    if ([CatalogType.GPS_MAP_LAYER, CatalogType.GPS_VEHICLE_ICON].includes(data.type) || /^(gps-map-|gps-icon-|gps-polling-)/.test(String(data.id || ''))) throw new BadRequestException('Dùng danh mục GPS chuyên biệt để lưu cấu hình.');
    if (data.type && !Object.values(CatalogType).includes(data.type)) throw new BadRequestException('Loại danh mục không hợp lệ.');
    if (data.status && !['HOAT_DONG', 'TAM_DUNG'].includes(data.status)) throw new BadRequestException('Trạng thái danh mục không hợp lệ.');
    if (data.code !== undefined && (typeof data.code !== 'string' || !data.code.trim() || data.code.length > 191)) throw new BadRequestException('Mã danh mục không hợp lệ.');
    if (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 191)) throw new BadRequestException('Tên danh mục không hợp lệ.');
    if (data.metadataJson != null) {
      const metadata = data.metadataJson;
      if (typeof metadata !== 'object' || Array.isArray(metadata) || JSON.stringify(metadata).length > 20000) throw new BadRequestException('Thông tin bổ sung không hợp lệ.');
      if (metadata.assetGroups !== undefined && (!Array.isArray(metadata.assetGroups) || metadata.assetGroups.some((code: any) => typeof code !== 'string'))) throw new BadRequestException('Nhóm áp dụng không hợp lệ.');
      if (metadata.companyId != null && (!Number.isInteger(metadata.companyId) || metadata.companyId <= 0)) throw new BadRequestException('Công ty trực thuộc không hợp lệ.');
      if (metadata.organizationParentId != null && (typeof metadata.organizationParentId !== 'string' || metadata.organizationParentId.length > 191)) throw new BadRequestException('ID cấp trên không hợp lệ.');
      for (const key of ['cultivatedAreaHa', 'plannedAreaHa']) if (metadata[key] != null && (typeof metadata[key] !== 'number' || !Number.isFinite(metadata[key]) || metadata[key] < 0)) throw new BadRequestException('Diện tích phải là số không âm.');
      for (const [key, minimum] of [['validityMonths', 1], ['reminderDays', 0]] as const) {
        if (metadata[key] != null && (!Number.isInteger(metadata[key]) || metadata[key] < minimum)) throw new BadRequestException('Chu kỳ và ngày nhắc phải là số nguyên hợp lệ.');
      }
      for (const key of ['issuingAgency', 'referenceDocument']) if (metadata[key] != null && typeof metadata[key] !== 'string') throw new BadRequestException('Thông tin tài liệu không hợp lệ.');
      for (const key of ['assetGroup', 'displayCode', 'functionalGroup', 'compatibleVehicles', 'vehicleRegionCode']) if (metadata[key] != null && (typeof metadata[key] !== 'string' || metadata[key].length > 191)) throw new BadRequestException('Thuộc tính danh mục không hợp lệ.');
      if (metadata.defaultMaintenanceHours != null && (typeof metadata.defaultMaintenanceHours !== 'number' || !Number.isFinite(metadata.defaultMaintenanceHours) || metadata.defaultMaintenanceHours <= 0)) throw new BadRequestException('Chu kỳ bảo dưỡng thiết bị phải là số dương.');
      if (metadata.defaultFuelQuotaRate != null && (typeof metadata.defaultFuelQuotaRate !== 'number' || !Number.isFinite(metadata.defaultFuelQuotaRate) || metadata.defaultFuelQuotaRate < 0)) throw new BadRequestException('Định mức nhiên liệu phải là số không âm.');
      if (metadata.defaultFuelQuotaUnit != null && !Object.values(FuelQuotaUnit).includes(metadata.defaultFuelQuotaUnit)) throw new BadRequestException('Đơn vị định mức không hợp lệ.');
      if (metadata.defaultFuelQuotaRate != null && !metadata.defaultFuelQuotaUnit) throw new BadRequestException('Chọn đơn vị cho định mức nhiên liệu.');
    }
  }

  private referenceMetadata(type: CatalogType, metadata: any, existing?: any, oldName?: string, newName?: string) {
    if (['COMPLEX', 'REGION', 'ENTERPRISE', 'FARM', 'PLOT', 'LAND_PARCEL'].includes(type)) return { ...existing, ...metadata };
    if (type === CatalogType.RENTAL_CONTRACTOR) {
      const previous = Array.isArray(existing?.rentalPreviousNames) ? existing.rentalPreviousNames.filter((name: unknown) => typeof name === 'string') : [];
      if (oldName && newName && oldName !== newName) previous.push(oldName);
      return { ...existing, ...metadata, rentalPreviousNames: [...new Set(previous)] };
    }
    return type === CatalogType.VEHICLE_CATEGORY || type === CatalogType.MMTB_CODE
      ? { ...existing, ...metadata }
      : metadata;
  }

  async create(data: any, db: Prisma.TransactionClient = this.prisma): Promise<any> {
    const id = data.id || `CAT-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const existing = [CatalogType.VEHICLE_CATEGORY, CatalogType.RENTAL_CONTRACTOR, CatalogType.MMTB_CODE].includes(data.type) ? await db.catalogItem.findUnique({ where: { id } }) : null;
    if (data.type === CatalogType.RENTAL_CONTRACTOR && !existing && db === this.prisma) {
      return this.prisma.$transaction(async tx => this.create({ ...data, id, code: await nextRentalContractorCode(tx) }, tx));
    }
    this.validateReferenceInput(data);
    if (!data.type || !data.code || !data.name) throw new BadRequestException('Loại, mã và tên danh mục là bắt buộc.');
    if (existing) return this.update(id, data);
    data.metadataJson = this.referenceMetadata(data.type, data.metadataJson, existing?.metadataJson);
    if (data.type === CatalogType.VEHICLE_CATEGORY) await validateFleetGroup(this.prisma, data.metadataJson?.assetGroup, (existing?.metadataJson as Prisma.JsonObject)?.assetGroup as string);
    await this.validateFleetReference(data.type, data.code, data.name, id, db);
    await this.validateOrganization(data, id);
    const normalizedKey = normalizeMasterDataKey(data.type === 'MMTB_CODE' ? data.code : data.name) || null;
    return db.catalogItem.upsert({
      where: { id },
      update: {
        code: data.code,
        name: data.name,
        normalizedKey,
        type: data.type as CatalogType,
        parentCode: data.parentCode || null,
        parentName: data.parentName || null,
        enterpriseName: data.enterpriseName || null,
        farmName: data.farmName || null,
        plotStatus: data.plotStatus || null,
        routeFlowType: data.routeFlowType || null,
        returnOrigin: data.returnOrigin || null,
        returnDestination: data.returnDestination || null,
        returnCargoName: data.returnCargoName || null,
        returnTonnage: data.returnTonnage !== undefined && data.returnTonnage !== null ? Number(data.returnTonnage) : null,
        systemId: data.systemId || null,
        address: data.address || null,
        managerName: data.managerName || null,
        phone: data.phone || null,
        areaHa: data.areaHa !== undefined && data.areaHa !== null ? Number(data.areaHa) : null,
        status: data.status || 'HOAT_DONG',
        metadataJson: data.metadataJson === undefined ? undefined : data.metadataJson,
        description: data.description || null,
        updatedUser: data.updatedUser || 'admin',
        updatedDate: data.updatedDate || null,
      },
      create: {
        id,
        code: data.code,
        name: data.name,
        normalizedKey,
        type: data.type as CatalogType,
        parentCode: data.parentCode || null,
        parentName: data.parentName || null,
        enterpriseName: data.enterpriseName || null,
        farmName: data.farmName || null,
        plotStatus: data.plotStatus || null,
        routeFlowType: data.routeFlowType || null,
        returnOrigin: data.returnOrigin || null,
        returnDestination: data.returnDestination || null,
        returnCargoName: data.returnCargoName || null,
        returnTonnage: data.returnTonnage !== undefined && data.returnTonnage !== null ? Number(data.returnTonnage) : null,
        systemId: data.systemId || null,
        address: data.address || null,
        managerName: data.managerName || null,
        phone: data.phone || null,
        areaHa: data.areaHa !== undefined && data.areaHa !== null ? Number(data.areaHa) : null,
        status: data.status || 'HOAT_DONG',
        metadataJson: data.metadataJson === undefined ? undefined : data.metadataJson,
        description: data.description || null,
        createdUser: data.createdUser || 'admin',
        createdDate: data.createdDate || new Date().toISOString().slice(0, 10),
        updatedUser: data.updatedUser || 'admin',
        updatedDate: data.updatedDate || new Date().toISOString().slice(0, 10),
      },
    });
  }

  async update(id: string, data: any) {
    this.validateReferenceInput(data);
    const existing = await this.prisma.catalogItem.findUnique({ where: { id } }) || await this.mergedOrganization(id);
    if (!existing) {
      return this.create({ ...data, id });
    }
    id = existing.id;
    if (existing.type === CatalogType.PURCHASE_CONDITION) {
      const reference = { ...data, type: existing.type, name: data.name ?? existing.name, status: data.status ?? existing.status };
      this.validateReferenceInput(reference);
      if (data.name !== undefined || reference.status === 'HOAT_DONG') data.name = reference.name;
    }

    data.metadataJson = this.referenceMetadata(data.type ?? existing.type, data.metadataJson, existing.metadataJson, existing.name, data.name);
    if (existing.type === CatalogType.MMTB_CODE) this.validateReferenceInput({ ...data, type: existing.type });

    await this.validateOrganization({ ...existing, ...data }, id);
    await this.validateFleetReference(data.type ?? existing.type, data.code ?? existing.code, data.name ?? existing.name, id);

    return this.prisma.$transaction(async tx => {
    if ((data.type ?? existing.type) === CatalogType.VEHICLE_CATEGORY) {
      const oldGroup = (existing.metadataJson as Prisma.JsonObject)?.assetGroup as string;
      await validateFleetGroup(tx, data.metadataJson?.assetGroup, oldGroup);
      if (data.metadataJson?.assetGroup && data.metadataJson.assetGroup !== oldGroup && Object.values(ImplementCategory).includes(existing.code as ImplementCategory)) {
        const linked = await tx.agriculturalImplement.findMany({ where: { category: existing.code as ImplementCategory }, distinct: ['assetGroup'], select: { assetGroup: true } });
        if (linked.length > 1 || linked.some(item => item.assetGroup && item.assetGroup !== oldGroup)) throw new BadRequestException('Loại thiết bị có công năng/nhóm hỗn hợp. Cần phân loại từng hồ sơ.');
        await tx.agriculturalImplement.updateMany({ where: { category: existing.code as ImplementCategory }, data: { assetGroup: data.metadataJson.assetGroup } });
      }
    }
    return tx.catalogItem.update({
      where: { id },
      data: {
        code: data.code !== undefined ? data.code : existing.code,
        name: data.name !== undefined ? data.name : existing.name,
        normalizedKey: normalizeMasterDataKey(existing.type === 'MMTB_CODE' ? existing.code : data.name !== undefined ? data.name : existing.name) || null,
        type: data.type !== undefined ? (data.type as CatalogType) : existing.type,
        parentCode: data.parentCode !== undefined ? data.parentCode : existing.parentCode,
        parentName: data.parentName !== undefined ? data.parentName : existing.parentName,
        enterpriseName: data.enterpriseName !== undefined ? data.enterpriseName : existing.enterpriseName,
        farmName: data.farmName !== undefined ? data.farmName : existing.farmName,
        plotStatus: data.plotStatus !== undefined ? data.plotStatus : existing.plotStatus,
        routeFlowType: data.routeFlowType !== undefined ? data.routeFlowType : existing.routeFlowType,
        returnOrigin: data.returnOrigin !== undefined ? data.returnOrigin : existing.returnOrigin,
        returnDestination: data.returnDestination !== undefined ? data.returnDestination : existing.returnDestination,
        returnCargoName: data.returnCargoName !== undefined ? data.returnCargoName : existing.returnCargoName,
        returnTonnage: data.returnTonnage !== undefined ? (data.returnTonnage !== null ? Number(data.returnTonnage) : null) : existing.returnTonnage,
        systemId: data.systemId !== undefined ? data.systemId : existing.systemId,
        address: data.address !== undefined ? data.address : existing.address,
        managerName: data.managerName !== undefined ? data.managerName : existing.managerName,
        phone: data.phone !== undefined ? data.phone : existing.phone,
        areaHa: data.areaHa !== undefined ? (data.areaHa !== null ? Number(data.areaHa) : null) : existing.areaHa,
        status: data.status !== undefined ? data.status : existing.status,
        metadataJson: data.metadataJson === undefined ? undefined : data.metadataJson,
        description: data.description !== undefined ? data.description : existing.description,
        updatedUser: data.updatedUser || 'admin',
        updatedDate: new Date().toISOString().slice(0, 10),
      },
    });
    }, { isolationLevel: 'Serializable' });
  }

  async deactivate(id: string, username: string) {
    const item = await this.findOne(id);
    id = item.id;
    if (await this.prisma.catalogItem.count({ where: { parentCode: item.code, status: 'HOAT_DONG' } })) throw new BadRequestException('Còn danh mục cấp dưới đang hoạt động.');
    return this.prisma.catalogItem.update({ where: { id }, data: { status: 'TAM_DUNG', updatedUser: username, updatedDate: new Date().toISOString().slice(0, 10) } });
  }

  async delete(id: string) {
    const item = await this.findOne(id);
    id = item.id;
    const childCount = await this.prisma.catalogItem.count({ where: { parentCode: item.code } });
    let references = childCount;
    if (item.type === CatalogType.ENTERPRISE) references += await this.prisma.user.count({ where: { enterpriseId: id } })
      + await this.prisma.fleetWorkPlan.count({ where: { requestingEnterpriseId: id } });
    if (item.type === CatalogType.DISPATCH_JOB_ITEM) references += await this.prisma.fleetDailyReport.count({ where: { jobId: id } }) + await this.prisma.vehicleType.count({ where: { allowedWorkItems: { some: { id } } } });
    if (FLEET_ATTRIBUTE_KEYS[item.type]) {
      const filter = { catalogAttributes: { path: `$.${FLEET_ATTRIBUTE_KEYS[item.type]}`, equals: item.name } };
      references += await this.prisma.vehicle.count({ where: filter }) + await this.prisma.agriculturalImplement.count({ where: filter });
      if (item.type === 'CONTRACT_STATUS') references += await this.prisma.vehicle.count({ where: { contractStatus: item.name } });
    }
    if (item.type === CatalogType.INSPECTION_TYPE) references += await this.prisma.vehicle.count({
      where: { catalogAttributes: { path: '$.inspectionTypeId', equals: id } },
    });
    if (item.type === CatalogType.VEHICLE_ORIGIN) references += await this.prisma.vehicle.count({ where: { origin: item.name } });
    if (item.type === CatalogType.PURCHASE_CONDITION) references += await this.prisma.vehicle.count({ where: { purchaseCondition: item.name } });
    if (item.type === CatalogType.MMTB_CODE) references += await this.prisma.vehicle.count({ where: { code: { startsWith: `${item.code}-` } } })
      + await this.prisma.agriculturalImplement.count({ where: { code: { startsWith: `${item.code}-` } } });
    if (item.type === CatalogType.SUPPLIER) references += await this.prisma.vehicle.count({ where: { supplier: item.name } });
    if (item.type === CatalogType.RENTAL_CONTRACTOR) {
      const previous = (item.metadataJson as Prisma.JsonObject)?.rentalPreviousNames;
      const names = [item.name, ...(Array.isArray(previous) ? previous.filter((name): name is string => typeof name === 'string') : [])];
      references += await this.prisma.vehicle.count({ where: { rentalContractor: { in: names } } })
        + await this.prisma.agriculturalImplement.count({ where: { rentalContractor: { in: names } } });
    }
    if (item.type === CatalogType.COMPANY_OWNER) references += await this.prisma.vehicle.count({ where: { companyOwner: item.name } });
    if (item.type === CatalogType.VEHICLE_GROUP) {
      references += await this.prisma.vehicleType.count({ where: { assetGroup: item.code } })
        + await this.prisma.vehicle.count({ where: { assetGroup: item.code } })
        + await this.prisma.agriculturalImplement.count({ where: { assetGroup: item.code } })
        + await this.prisma.catalogItem.count({ where: { type: 'VEHICLE_CATEGORY', metadataJson: { path: '$.assetGroup', equals: item.code } } });
    }
    if (item.type === CatalogType.ASSET_STATUS && Object.values(VehicleStatus).includes(item.code as VehicleStatus)) references += await this.prisma.vehicle.count({ where: { status: item.code as VehicleStatus } });
    if (item.type === CatalogType.VEHICLE_CATEGORY && Object.values(ImplementCategory).includes(item.code as ImplementCategory)) references += await this.prisma.agriculturalImplement.count({ where: { category: item.code as ImplementCategory } });
    if (item.type === CatalogType.COMPLEX) references += await this.prisma.vehicle.count({ where: { complexCode: item.code } }) + await this.prisma.driverManagementUnit.count({ where: { complexCode: item.code } });
    if (item.type === CatalogType.ENTERPRISE) references += await this.prisma.vehicle.count({ where: { assignedUnitCode: item.code } }) + await this.prisma.agriculturalImplement.count({ where: { assignedUnitCode: item.code } });
    if (references) throw new BadRequestException('Danh mục đang có dữ liệu tham chiếu. Hãy ngưng hoạt động để giữ lịch sử.');
    try {
      return await this.prisma.catalogItem.delete({ where: { id } });
    } catch (error) {
      if (item.type === CatalogType.DEPARTMENT && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Phòng ban còn hồ sơ nhân sự liên kết.');
      }
      throw error;
    }
  }

  async bulkSync(type: CatalogType, items: any[]) {
    if (!Array.isArray(items)) {
      throw new BadRequestException('Dữ liệu đồng bộ phải là một mảng!');
    }
    if (items.length === 0) {
      throw new BadRequestException('File import không có dòng dữ liệu hợp lệ!');
    }

    const normalizedItems = items.map((item, index) => {
      item = { ...item, type };
      this.validateReferenceInput(item);
      const code = String(item.code || '').trim();
      const name = String(item.name || '').trim();
      if (!code || !name) {
        throw new BadRequestException(`Dòng ${index + 1} thiếu mã hoặc tên danh mục`);
      }
      return { ...item, code, name };
    });

    const duplicateCodes = normalizedItems
      .map((item) => item.code.toLocaleUpperCase('vi-VN'))
      .filter((code, index, all) => all.indexOf(code) !== index);
    if (duplicateCodes.length > 0) {
      throw new BadRequestException(
        `File import có mã trùng: ${[...new Set(duplicateCodes)].join(', ')}`,
      );
    }

    const results = await this.prisma.$transaction(async (tx) => {
      const savedItems = [];
      for (const item of normalizedItems) {
        const existing = await tx.catalogItem.findFirst({
          where: { type, code: item.code },
          orderBy: { createdAt: 'asc' },
        });
        const id = existing?.id || item.id || `CAT-${type}-${item.code}`;
        item.metadataJson = this.referenceMetadata(type, item.metadataJson, existing?.metadataJson, existing?.name, item.name);
        if (type === CatalogType.VEHICLE_CATEGORY) {
          await validateFleetGroup(tx, item.metadataJson?.assetGroup, (existing?.metadataJson as Prisma.JsonObject)?.assetGroup as string);
          if (existing && item.metadataJson?.assetGroup !== (existing.metadataJson as Prisma.JsonObject)?.assetGroup) throw new BadRequestException('Chuyển nhóm bằng thao tác sửa danh mục để kiểm tra hồ sơ liên kết.');
        }
        if (['MMTB_CODE', 'VEHICLE_GROUP', 'ASSET_STATUS', 'INSPECTION_TYPE', 'VEHICLE_CATEGORY', 'COMPLEX', 'REGION', 'ENTERPRISE'].includes(type)) {
          await this.validateFleetReference(type, item.code, item.name, id, tx);
          await this.validateOrganization({ ...item, type }, id, tx);
        }
        const sharedData = {
          code: item.code,
          ...(type === CatalogType.MMTB_CODE ? { normalizedKey: normalizeMasterDataKey(item.code) } : {}),
          name: item.name,
          type,
          parentCode: item.parentCode || null,
          parentName: item.parentName || null,
          enterpriseName: item.enterpriseName || null,
          farmName: item.farmName || null,
          plotStatus: item.plotStatus || null,
          routeFlowType: item.routeFlowType || null,
          returnOrigin: item.returnOrigin || null,
          returnDestination: item.returnDestination || null,
          returnCargoName: item.returnCargoName || null,
          returnTonnage: item.returnTonnage !== undefined && item.returnTonnage !== null ? Number(item.returnTonnage) : null,
          systemId: item.systemId || null,
          address: item.address || null,
          managerName: item.managerName || null,
          phone: item.phone || null,
          areaHa: item.areaHa !== undefined && item.areaHa !== null ? Number(item.areaHa) : null,
          status: item.status || 'HOAT_DONG',
          metadataJson: item.metadataJson === undefined ? undefined : item.metadataJson,
          description: item.description || null,
          updatedUser: item.updatedUser || 'admin',
          updatedDate: new Date().toISOString().slice(0, 10),
        };
        const saved = existing
          ? await tx.catalogItem.update({ where: { id }, data: sharedData })
          : await tx.catalogItem.create({
              data: {
                id,
                ...sharedData,
                createdUser: item.createdUser || 'admin',
                createdDate: item.createdDate || new Date().toISOString().slice(0, 10),
              },
            });
        savedItems.push(saved);
      }
      return savedItems;
    }, { timeout: 600000, maxWait: 60000 });

    return { count: results.length, data: results };
  }

  // --------------------------------------------------------------------------
  // 2. COMPANIES
  // --------------------------------------------------------------------------
  async findAllCompanies() {
    return this.prisma.companyEntity.findMany({
      orderBy: { id: 'asc' },
    });
  }

  async createCompany(data: any) {
    await this.validateCompany(data);
    return this.prisma.companyEntity.create({
      data: {
        code: data.code,
        name: data.name,
        address: data.address || '',
        field: data.field || '',
        businessLicense: data.businessLicense || '',
        charterCapital: data.charterCapital || '',
      },
    });
  }

  async updateCompany(id: number, data: any) {
    await this.validateCompany(data, id);
    return this.prisma.companyEntity.update({
      where: { id: Number(id) },
      data: {
        code: data.code,
        name: data.name,
        address: data.address,
        field: data.field,
        businessLicense: data.businessLicense,
        charterCapital: data.charterCapital,
      },
    });
  }

  private async validateCompany(data: any, id?: number) {
    if (id !== undefined && (!Number.isInteger(id) || id <= 0)) throw new BadRequestException('Mã định danh công ty không hợp lệ.');
    if (typeof data.code !== 'string' || !data.code.trim() || data.code.length > 191 || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 191) throw new BadRequestException('Nhập mã và tên công ty hợp lệ.');
    data.code = data.code.trim(); data.name = data.name.trim();
    for (const key of ['address', 'field', 'businessLicense', 'charterCapital']) if (data[key] !== undefined && (typeof data[key] !== 'string' || data[key].length > 191)) throw new BadRequestException('Thông tin công ty không hợp lệ.');
    const existing = id ? await this.prisma.companyEntity.findUnique({ where: { id } }) : null;
    if (id && !existing) throw new NotFoundException('Không tìm thấy công ty.');
    if (existing && existing.code !== data.code) throw new BadRequestException('Không đổi mã công ty đã tạo.');
    const duplicate = await this.prisma.companyEntity.findUnique({ where: { code: data.code } });
    if (duplicate && duplicate.id !== id) throw new BadRequestException('Mã công ty đã tồn tại.');
  }

  async deleteCompany(id: number) {
    if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Mã định danh công ty không hợp lệ.');
    if (await this.prisma.catalogItem.findFirst({ where: { type: CatalogType.COMPLEX, metadataJson: { path: '$.companyId', equals: Number(id) } } })) throw new BadRequestException('Công ty còn Khu liên hợp trực thuộc.');
    try {
      return await this.prisma.companyEntity.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Công ty còn hồ sơ nhân sự liên kết.');
      }
      throw error;
    }
  }

  async bulkSyncCompanies(items: any[]) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('File import công ty không có dòng dữ liệu hợp lệ!');
    }
    const normalizedItems = items.map((item, index) => {
      const code = String(item.code || '').trim();
      const name = String(item.name || '').trim();
      if (!code || !name) {
        throw new BadRequestException(`Dòng ${index + 1} thiếu mã hoặc tên công ty`);
      }
      return { ...item, code, name };
    });
    const duplicateCodes = normalizedItems
      .map((item) => item.code.toLocaleUpperCase('vi-VN'))
      .filter((code, index, all) => all.indexOf(code) !== index);
    if (duplicateCodes.length > 0) {
      throw new BadRequestException(
        `File import có mã công ty trùng: ${[...new Set(duplicateCodes)].join(', ')}`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const item of normalizedItems) {
        const saved = await tx.companyEntity.upsert({
          where: { code: item.code },
          update: {
            code: item.code,
            name: item.name,
            address: item.address || '',
            field: item.field || '',
            businessLicense: item.businessLicense || '',
            charterCapital: item.charterCapital || '',
          },
          create: {
            code: item.code,
            name: item.name,
            address: item.address || '',
            field: item.field || '',
            businessLicense: item.businessLicense || '',
            charterCapital: item.charterCapital || '',
          },
        });
        results.push(saved);
      }
      return results;
    });
  }

  // --------------------------------------------------------------------------
  // 3. EMPLOYEES
  // --------------------------------------------------------------------------
  async findAllEmployees(actor?: OperationalActor) {
    const rows = await this.prisma.employeeRecord.findMany({
      include: { accounts: { select: { id: true, application: true, username: true, isActive: true } } },
      orderBy: { id: 'desc' },
    });
    if (!actor || actor.role === Role.SUPER_ADMIN) return rows;
    const units = await this.employeeUnits(actor);
    const catalogView = actor.role === Role.DISPATCHER || permits(actor.permissionGroup?.permissions, 'catalogs', 'view');
    const broad = catalogView ? actor.role === Role.DISPATCHER ? units.map(unit => unit.complexCode) : await entryComplexes(this.prisma, actor) : [];
    return rows.filter(row => catalogView && broad.includes(row.complex || '') || workDriverMatches({ ...row, position: 'Tài xế', status: 'Đang làm việc' }, units)).map(row => Object.fromEntries(Object.entries(row).filter(([key]) => ['id', 'empCode', 'fullName', 'businessUnit', 'complex', 'enterprise', 'farm', 'team', 'position', 'isTeamLeader', 'licenseClass', 'licenseNumber', 'licenseExpiryDate', 'healthCheckExpiryDate', 'status', 'phone', 'email', 'joinedDate', 'accounts', 'createdAt', 'updatedAt'].includes(key))));
  }

  private async employeeUnits(actor: OperationalActor) {
    const scope = await scopedManagementUnitIds(this.prisma, actor);
    return this.prisma.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) } });
  }
  private async assertEmployeeWrite(actor: OperationalActor | undefined, data: any, old?: any) {
    if (!actor || actor.role === Role.SUPER_ADMIN) return;
    const action = old ? 'edit' : 'create';
    if (!actor.permissionGroup?.isActive || !permits(actor.permissionGroup.permissions, 'operators', action)) throw new ForbiddenException('Cần quyền tạo/sửa hồ sơ nhân viên trong Nhóm quyền.');
    const keys = ['empCode', 'fullName', 'businessUnit', 'complex', 'enterprise', 'farm', 'team', 'position', 'isTeamLeader', 'licenseClass', 'licenseNumber', 'licenseExpiryDate', 'healthCheckExpiryDate', 'status', 'phone', 'email', 'managementUnitId'];
    if (Object.keys(data).some(key => !keys.includes(key))) throw new ForbiddenException('Chỉ cập nhật hồ sơ vận hành; tài khoản và hồ sơ lương do Admin quản lý.');
    if (Object.entries(data).some(([key, value]) => !['managementUnitId', 'isTeamLeader'].includes(key) && value != null && (typeof value !== 'string' || value.length > 191))) throw new BadRequestException('Trường hồ sơ tài xế phải là chuỗi tối đa 191 ký tự.');
    const units = await this.employeeUnits(actor), next = { ...old, ...data };
    if (!next.empCode?.trim() || !next.fullName?.trim()) throw new BadRequestException('Nhập mã và họ tên tài xế.');
    if (old && !workDriverMatches({ ...old, position: 'Tài xế', status: 'Đang làm việc' }, units) || !workDriverMatches({ ...next, position: 'Tài xế', status: 'Đang làm việc' }, units)) throw new ForbiddenException('Chỉ quản lý nhân viên thuộc đơn vị được cấp; không chuyển nhân viên ra ngoài phạm vi.');
    if (data.managementUnitId && !units.some(unit => unit.id === Number(data.managementUnitId) && workDriverMatches({ ...next, position: 'Tài xế', status: 'Đang làm việc' }, [unit]))) throw new ForbiddenException('Phạm vi phụ trách không khớp đơn vị nhân viên.');
  }

  async createEmployee(data: any, actor?: OperationalActor) {
    await this.assertEmployeeWrite(actor, data);
    if (data.isTeamLeader !== undefined && typeof data.isTeamLeader !== 'boolean') throw new BadRequestException('Đội trưởng quản lý phải là giá trị có/không.');
    const unitId = data.managementUnitId === undefined ? undefined : Number(data.managementUnitId);
    if (unitId !== undefined && (!Number.isInteger(unitId) || unitId < 1)) throw new BadRequestException('Phạm vi phụ trách không hợp lệ.');
    if (eligibleUnitPersonnel(data) && employed(data.status || 'Hoạt động') && unitId === undefined) throw new BadRequestException('Chọn phạm vi đã có bãi giữ xe cho nhân sự phụ trách.');
    return this.prisma.$transaction(async tx => {
    const employee = await tx.employeeRecord.create({
      data: {
        empCode: data.empCode,
        fullName: data.fullName,
        businessUnit: data.businessUnit,
        complex: data.complex,
        enterprise: data.enterprise,
        farm: data.farm,
        team: data.team,
        position: data.position,
        isTeamLeader: data.isTeamLeader,
        licenseClass: data.licenseClass,
        licenseNumber: data.licenseNumber,
        licenseExpiryDate: data.licenseExpiryDate,
        healthCheckExpiryDate: data.healthCheckExpiryDate,
        status: data.status || 'Hoạt động',
        username: data.username,
        phone: data.phone,
        email: data.email,
        joinedDate: data.joinedDate,
        idCardNumber: data.idCardNumber,
        idCardIssueDate: data.idCardIssueDate,
        idCardIssuePlace: data.idCardIssuePlace,
        taxCode: data.taxCode,
        bankAccount: data.bankAccount,
        bankName: data.bankName,
        salaryGrade: data.salaryGrade,
        baseSalary: data.baseSalary === undefined ? undefined : data.baseSalary === null || data.baseSalary === '' ? null : Number(data.baseSalary),
        coefficients: data.coefficients === undefined ? undefined : data.coefficients === null || data.coefficients === '' ? null : Number(data.coefficients),
        insuranceSalary: data.insuranceSalary === undefined ? undefined : data.insuranceSalary === null || data.insuranceSalary === '' ? null : Number(data.insuranceSalary),
        allowancesJson: data.allowancesJson !== undefined ? data.allowancesJson : data.allowances,
      },
    });
    await syncEmployeePersonnel(tx, employee, unitId);
    if (actor) await tx.operationalAuditLog.create({ data: { entityType: 'EMPLOYEE_RECORD', entityId: employee.id, actorId: actor.id, action: 'EMPLOYEE_CREATE', newValue: JSON.parse(JSON.stringify(employee)) } });
    return employee;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updateEmployee(id: number, { expectedUpdatedAt, ...data }: any, actor?: OperationalActor) {
    const expected = typeof expectedUpdatedAt === 'string' ? new Date(expectedUpdatedAt) : undefined;
    if (expectedUpdatedAt !== undefined && (!expected || !Number.isFinite(+expected) || expected.toISOString() !== expectedUpdatedAt)) {
      throw new BadRequestException('Phiên bản hồ sơ nhân viên không hợp lệ.');
    }
    const conflict = () => new ConflictException('Hồ sơ nhân viên đã thay đổi. Tải lại hồ sơ trước khi lưu tiếp.');
    const unitId = data.managementUnitId === undefined ? undefined : Number(data.managementUnitId);
    if (unitId !== undefined && (!Number.isInteger(unitId) || unitId < 1)) throw new BadRequestException('Phạm vi phụ trách không hợp lệ.');
    return this.prisma.$transaction(async tx => {
    const previous = await tx.employeeRecord.findUnique({ where: { id: Number(id) } });
    if (!previous) throw new NotFoundException('Không tìm thấy hồ sơ nhân viên.');
    await this.assertEmployeeWrite(actor, data, previous);
    if (expected && +previous.updatedAt !== +expected) throw conflict();
    if (data.isTeamLeader !== undefined && typeof data.isTeamLeader !== 'boolean') throw new BadRequestException('Đội trưởng quản lý phải là giá trị có/không.');
    const position = data.position === undefined ? previous.position : data.position;
    const isTeamLeader = data.isTeamLeader ?? previous.isTeamLeader;
    if (eligibleUnitPersonnel({ position, isTeamLeader }) && !eligibleUnitPersonnel(previous) && employed(data.status || previous.status) && unitId === undefined) throw new BadRequestException('Chọn phạm vi đã có bãi giữ xe khi phân công nhân sự phụ trách.');
    const employee = await tx.employeeRecord.update({
      where: { id: Number(id), ...(expected ? { updatedAt: expected } : {}) },
      data: {
        empCode: data.empCode,
        fullName: data.fullName,
        businessUnit: data.businessUnit,
        complex: data.complex,
        enterprise: data.enterprise,
        farm: data.farm,
        team: data.team,
        position: data.position,
        isTeamLeader,
        licenseClass: data.licenseClass,
        licenseNumber: data.licenseNumber,
        licenseExpiryDate: data.licenseExpiryDate,
        healthCheckExpiryDate: data.healthCheckExpiryDate,
        status: data.status,
        username: data.username,
        phone: data.phone,
        email: data.email,
        joinedDate: data.joinedDate,
        idCardNumber: data.idCardNumber,
        idCardIssueDate: data.idCardIssueDate,
        idCardIssuePlace: data.idCardIssuePlace,
        taxCode: data.taxCode,
        bankAccount: data.bankAccount,
        bankName: data.bankName,
        salaryGrade: data.salaryGrade,
        baseSalary: data.baseSalary === undefined ? undefined : data.baseSalary === null || data.baseSalary === '' ? null : Number(data.baseSalary),
        coefficients: data.coefficients === undefined ? undefined : data.coefficients === null || data.coefficients === '' ? null : Number(data.coefficients),
        insuranceSalary: data.insuranceSalary === undefined ? undefined : data.insuranceSalary === null || data.insuranceSalary === '' ? null : Number(data.insuranceSalary),
        allowancesJson: data.allowancesJson !== undefined ? data.allowancesJson : data.allowances,
      },
    });
    if (eligibleUnitPersonnel(employee) && employed(employee.status) && previous.complex !== employee.complex && unitId === undefined) throw new BadRequestException('Chọn phạm vi mới khi điều chuyển nhân sự phụ trách sang KLH khác.');
    await syncEmployeePersonnel(tx, employee, unitId);
    if (actor) await tx.operationalAuditLog.create({ data: { entityType: 'EMPLOYEE_RECORD', entityId: employee.id, actorId: actor.id, action: 'EMPLOYEE_UPDATE', oldValue: JSON.parse(JSON.stringify(previous)), newValue: JSON.parse(JSON.stringify(employee)) } });
    return employee;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (expected && ['P2025', 'P2034'].includes(error?.code)) throw conflict();
      throw error;
    });
  }

  async deleteEmployee(id: number) {
    if (await this.prisma.unitPersonnelAssignment.count({ where: { employeeId: Number(id) } })) throw new BadRequestException('Nhân viên đã có lịch sử phụ trách. Chuyển trạng thái nghỉ việc để giữ lịch sử.');
    return this.prisma.employeeRecord.delete({
      where: { id: Number(id) },
    });
  }

  async bulkSyncEmployees(items: any[]) {
    const results = [];
    for (const item of items) {
      const existing = await this.prisma.employeeRecord.findUnique({
        where: { empCode: item.empCode },
      });
      if (existing) {
        const updated = await this.updateEmployee(existing.id, item);
        results.push(updated);
      } else {
        const created = await this.createEmployee(item);
        results.push(created);
      }
    }
    return results;
  }

  // --------------------------------------------------------------------------
  // 4. PERSONNEL / PARTNERS
  // --------------------------------------------------------------------------
  async findAllPersonnel() {
    return this.prisma.personnelRecord.findMany({
      orderBy: { id: 'desc' },
    });
  }

  async createPersonnel(data: any) {
    return this.prisma.personnelRecord.create({
      data: {
        code: data.code,
        name: data.name,
        complex: data.complex,
        enterprise: data.enterprise,
        farm: data.farm,
        team: data.team,
        position: data.position,
        status: data.status || 'Hoạt động',
        creator: data.creator || 'admin',
        updater: data.updater || 'admin',
      },
    });
  }

  async updatePersonnel(id: number, data: any) {
    return this.prisma.personnelRecord.update({
      where: { id: Number(id) },
      data: {
        code: data.code,
        name: data.name,
        complex: data.complex,
        enterprise: data.enterprise,
        farm: data.farm,
        team: data.team,
        position: data.position,
        status: data.status,
        updater: data.updater || 'admin',
      },
    });
  }

  async deletePersonnel(id: number) {
    return this.prisma.personnelRecord.delete({
      where: { id: Number(id) },
    });
  }

  async bulkSyncPersonnel(items: any[]) {
    const results = [];
    for (const item of items) {
      const existing = await this.prisma.personnelRecord.findUnique({
        where: { code: item.code },
      });
      if (existing) {
        const updated = await this.updatePersonnel(existing.id, item);
        results.push(updated);
      } else {
        const created = await this.createPersonnel(item);
        results.push(created);
      }
    }
    return results;
  }
}
