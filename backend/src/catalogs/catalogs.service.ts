import { changeUnitDriver } from './unit-drivers';
import { vehicleReferenceTypes } from '../permissions/permission-catalog';
import { delegatedAdministration, requestMenus } from '../permissions/permission-catalog';
import { assertOwnLandWrite } from '../operational-locations/work-locations';
import { validateSoftwareRole } from '../common/utils/employee-software-role';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { dailyWorkTimeError, workRestPeriod } from '../common/utils/daily-work-time';
import { DispatchCatalogDto } from './dto/dispatch-catalog.dto';
import { hasGlobalOperationalAccess, OperationalActor } from '../common/utils/operational-access';
import { headerViewScope } from '../common/utils/header-view-scope';
import { organizationCatalogSelect, organizationCatalogTree, organizationCatalogTypes } from '../common/utils/organization-catalog-tree';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { personnelUnits, scopedManagementUnitIds as operationalUnitIds, usesUnitPersonnel } from '../common/utils/unit-operations-scope';
import { workDriverMatches } from '../fleet-work/fleet-work.service';
import { IT_GROUP, mechanicalRoleChoices, permits, permitsMechanicalRoleAssignment, usesFixedUnitScope } from '../permissions/permission-catalog';
import { entryComplexes } from '../permissions/entry-scope';
import { createReadStream, existsSync, statSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogType, FuelQuotaUnit, ImplementCategory, Prisma, Role, VehicleStatus } from '@prisma/client';
import { normalizeMasterDataKey } from '../common/utils/master-data-normalization';
import { canonicalPurchaseCondition } from '../common/utils/purchase-condition';
import { canonicalWorkUnit } from '../common/utils/work-unit';
import { FLEET_ATTRIBUTE_KEYS } from '../common/dto/fleet-catalog-attributes.dto';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { validateFleetGroup } from '../common/utils/fleet-groups';
import { nextRentalContractorCode } from '../common/utils/rental';
import { syncEmployeePersonnel, employed, eligibleUnitPersonnel } from '../common/utils/unit-personnel';
import { ARCHIVED_SAMPLE_EMPLOYEE_STATUS } from '../common/utils/organization-sample-archive';
import { CATALOG_CODE_MAX_LENGTH, SHORT_CATALOG_TYPES, catalogDisplayCode, reservedCatalogCode } from '../common/utils/catalog-code';
import { AssignMechanicalPersonnelRoleDto } from './dto/assign-mechanical-personnel-role.dto';
import { matchingMechanicalEnterprises } from '../common/utils/mechanical-enterprise-matching';

const activeFleetStaffAccount = { application: 'FLEET', isActive: true, role: { not: Role.DRIVER } } satisfies Prisma.UserWhereInput;
type EmployeeWorkplace = { complex: string | null; team: string | null; farm: string | null; enterprise: string | null };

@Injectable()
export class CatalogsService {
  constructor(private prisma: PrismaService) {}

  async assertDelegatedWrite(actor: OperationalActor, input: Partial<Prisma.CatalogItemUncheckedCreateInput>, id?: string, deleting = false) {
    if (actor.role === Role.SUPER_ADMIN) return;
    const targetId = id || input.id;
    const existing = targetId ? await headerViewScope.exit(() => this.prisma.catalogItem.findUnique({ where: { id: targetId } })) : null;
    if (id && !existing) throw new NotFoundException('Không tìm thấy danh mục.');
    if (['FARM', 'PLOT', 'LAND_PARCEL'].includes(String(existing?.type || input.type)) && permits(actor.permissionGroup?.permissions, 'ownLandCatalogs', existing ? 'edit' : 'create')) {
      if (deleting && usesFixedUnitScope(actor.permissionGroup?.code) && !permits(actor.permissionGroup?.permissions, 'ownLandCatalogs', 'delete')) throw new ForbiddenException('Chưa được cấp quyền xóa Trang trại/Lô/Thửa.');
      if (existing && input.type && input.type !== existing.type) throw new ForbiddenException('Không được đổi loại danh mục.');
      return assertOwnLandWrite(this.prisma, actor, existing, input);
    }
    const type = existing?.type || input.type;
    const action = deleting ? 'delete' : existing ? 'edit' : 'create';
    const specific = requestMenus('/catalogs', 'POST', { catalogType: type })
      .some(key => delegatedAdministration(actor, key, action));
    if (deleting && !specific) throw new ForbiddenException('Chưa được cấp quyền xóa danh mục này.');
    if (existing && !specific && !permits(actor.permissionGroup?.permissions, 'catalogs', 'edit')) throw new ForbiddenException('Sửa hồ sơ đã có cần quyền Chỉnh sửa danh mục.');
    if (existing && input.type && input.type !== existing.type) throw new ForbiddenException('Không được đổi loại danh mục.');
    if (specific && (vehicleReferenceTypes.includes(type) || type === 'ASSET_STATUS' || type === 'INSPECTION_TYPE')) return;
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
    const rest = workRestPeriod(existing?.metadataJson);
    const restStart = dto.restStartTime ?? rest.start, restEnd = dto.restEndTime ?? rest.end;
    if (dto.type === 'DISPATCH_JOB_ITEM' && dailyWorkTimeError(restStart, restEnd)) throw new BadRequestException('Giờ nghỉ mặc định: điền đủ khung giờ hợp lệ, giờ kết thúc sau giờ bắt đầu.');
    const username = (actor as OperationalActor & { username?: string }).username ?? String(actor.id);
    const data = { type: dto.type, code: dto.code.trim(), name: dto.name.trim(), parentCode: parent?.code ?? null, parentName: parent?.name ?? null,
      status: dto.status ?? 'HOAT_DONG', description: dto.description, normalizedKey: dto.code.trim().toLowerCase(), updatedUser: username,
      metadataJson: { ...translations, ...(dto.type === 'DISPATCH_JOB_ITEM' ? { dailyRestPeriod: { start: restStart, end: restEnd, enabled: true } } : {}), targetUnit: (dto.usage ?? 'WORK') === 'WORK' ? canonicalWorkUnit(dto.targetUnit) : dto.targetUnit?.trim() ?? '', design: dto.design ?? '', vehicleHint: dto.vehicleHint ?? '', usage: dto.usage ?? 'WORK' } };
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

  workUnitCatalogs() {
    return this.prisma.catalogItem.findMany({ where: { type: 'WORK_UNIT' }, orderBy: { name: 'asc' } });
  }

  private workUnitKey(unit: string) {
    return createHash('sha256').update(canonicalWorkUnit(unit).toLocaleLowerCase('vi-VN')).digest('hex');
  }

  async createWorkUnit(value: string, actor: OperationalActor) {
    const unit = canonicalWorkUnit(value);
    if (!unit || unit.length > 100) throw new BadRequestException('Nhập tên đơn vị tính tối đa 100 ký tự.');
    try {
      return await this.prisma.$transaction(async tx => {
        const records = await tx.catalogItem.findMany({ where: { OR: [{ type: 'WORK_UNIT' }, { type: 'DISPATCH_JOB_ITEM', metadataJson: { path: '$.usage', equals: 'WORK' } }] } });
        const key = this.workUnitKey(unit);
        if (records.some(row => this.workUnitKey(row.type === 'WORK_UNIT' ? row.name : String((row.metadataJson as Prisma.JsonObject)?.targetUnit || '')) === key)) {
          throw new ConflictException('Đơn vị tính đã tồn tại trong danh mục.');
        }
        const username = (actor as OperationalActor & { username?: string }).username ?? String(actor.id);
        return tx.catalogItem.create({ data: { id: randomUUID(), type: 'WORK_UNIT', code: 'DVT-' + key.slice(0, 24), normalizedKey: key,
          name: unit, status: 'HOAT_DONG', createdUser: username, updatedUser: username } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) throw new ConflictException('Đơn vị tính đã tồn tại hoặc vừa được thay đổi. Tải lại danh sách.');
      throw error;
    }
  }

  async changeWorkUnit(unit: string, targetUnit: string | null, actor: OperationalActor) {
    const source = canonicalWorkUnit(unit), target = targetUnit === null ? '' : canonicalWorkUnit(targetUnit);
    if (!source || targetUnit !== null && !target || source.length > 100 || target.length > 100) throw new BadRequestException('Nhập tên đơn vị tính tối đa 100 ký tự.');
    return this.prisma.$transaction(async tx => {
      const jobs = await tx.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', metadataJson: { path: '$.usage', equals: 'WORK' } } });
      const saved = await tx.catalogItem.findMany({ where: { type: 'WORK_UNIT' } });
      const matches = jobs.filter(job => this.workUnitKey(String((job.metadataJson as Prisma.JsonObject)?.targetUnit || '')) === this.workUnitKey(source));
      const sourceRows = saved.filter(row => this.workUnitKey(row.name) === this.workUnitKey(source));
      if (!matches.length && !sourceRows.length) throw new NotFoundException('Đơn vị tính không còn được dùng hoặc đã xóa. Tải lại danh sách.');
      const updatedUser = (actor as OperationalActor & { username?: string }).username ?? String(actor.id);
      for (const job of matches) {
        const metadata = job.metadataJson as Prisma.JsonObject;
        const result = await tx.catalogItem.updateMany({ where: { id: job.id, updatedAt: job.updatedAt }, data: {
          metadataJson: { ...metadata, targetUnit: target }, updatedUser,
        } });
        if (result.count !== 1) throw new ConflictException('Công việc vừa thay đổi. Tải lại trước khi sửa đơn vị tính.');
      }
      for (const row of sourceRows) {
        const mergeTarget = target && saved.some(other => other.id !== row.id && this.workUnitKey(other.name) === this.workUnitKey(target));
        if (!target || mergeTarget) await tx.catalogItem.delete({ where: { id: row.id, updatedAt: row.updatedAt } });
        else {
          const key = this.workUnitKey(target);
          await tx.catalogItem.update({ where: { id: row.id, updatedAt: row.updatedAt }, data: { name: target, code: 'DVT-' + key.slice(0, 24), normalizedKey: key, updatedUser } });
        }
      }
      return { unit: target || null, updatedCount: matches.length };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2025', 'P2034'].includes(error.code)) throw new ConflictException('Đơn vị tính vừa thay đổi. Tải lại danh sách trước khi lưu.');
      throw error;
    });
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

  private async validateFleetReference(type: CatalogType, code: string, name: string, id?: string, db: Prisma.TransactionClient = this.prisma, displayCode?: string) {
    const referenceTypes = [...Object.keys(FLEET_ATTRIBUTE_KEYS), 'MMTB_CODE', 'VEHICLE_GROUP', 'ASSET_STATUS', 'INSPECTION_TYPE', 'VEHICLE_CATEGORY', 'COMPLEX', 'REGION', 'ENTERPRISE', 'FARM', 'PLOT', 'LAND_PARCEL', 'VEHICLE_ORIGIN', 'PURCHASE_CONDITION', 'SUPPLIER', 'RENTAL_CONTRACTOR', 'COMPANY_OWNER'];
    const existing = id ? await db.catalogItem.findUnique({ where: { id } }) : null;
    if (!referenceTypes.includes(type) && !referenceTypes.includes(existing?.type)) return;
    if (!(code?.trim() || displayCode) || !name?.trim()) throw new BadRequestException('Mã và tên danh mục là bắt buộc.');
    if(!existing&&SHORT_CATALOG_TYPES.includes(type)){
      if(!/^[A-Z0-9_-]{1,8}$/.test(code))throw new BadRequestException(`Mã danh mục tối đa ${CATALOG_CODE_MAX_LENGTH} ký tự: chữ in hoa, số, dấu - hoặc _.`);
      if(reservedCatalogCode(code,type))throw new BadRequestException('Mã ngắn đã được cấp cho danh mục cũ.');
      const items=await db.catalogItem.findMany({where:{type},select:{code:true,type:true,metadataJson:true}});
      if(items.some(item=>catalogDisplayCode(item)===code))throw new BadRequestException('Mã ngắn đã tồn tại trong danh mục này.');
    }
    if (existing && (existing.type !== type || existing.code !== code)) {
      throw new BadRequestException('Không đổi mã hoặc loại của danh mục đã tạo.');
    }
    if (type === CatalogType.REGION || organizationCatalogTypes.some(value => value === type)) {
      if (!existing) await this.assertCatalogDisplayCode(db, type, code, id);
      return;
    }
    const duplicate = await db.catalogItem.findFirst({ where: { type, code, ...(id ? { id: { not: id } } : {}) } });
    if (duplicate) throw new BadRequestException('Mã đã tồn tại trong danh mục này.');
  }

  private async assertCatalogDisplayCode(db: Prisma.TransactionClient, type: CatalogType, code: string, id?: string) {
    const normalizeCode = (value: string) => value.normalize('NFC').trim().toUpperCase();
    const key = normalizeCode(code);
    const peers = await db.catalogItem.findMany({
      where: { type, deletedUser: null, ...(id ? { id: { not: id } } : {}) },
      select: { code: true, metadataJson: true },
    });
    const reserved = peers.some(item => {
      const metadata = item.metadataJson as Prisma.JsonObject | null;
      const sourceCodes = metadata?.organizationSourceCodes;
      return [item.code, catalogDisplayCode({ code: item.code, type }), metadata?.displayCode, ...(Array.isArray(sourceCodes) ? sourceCodes : [])]
        .some(value => typeof value === 'string' && normalizeCode(value) === key);
    });
    if (reserved) throw new BadRequestException('Mã đã tồn tại trong danh mục này.');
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
  private organizationReadIds(actor: OperationalActor) {
    return headerViewScope.exit(async () => {
      if (hasGlobalOperationalAccess(actor) && actor.permissionGroup?.code !== IT_GROUP) return null;
      const [allowedUnits, grants, units, items] = await Promise.all([
        operationalUnitIds(this.prisma, actor),
        usesUnitPersonnel(actor) ? [] : this.prisma.driverManagementAccessScope.findMany({
          where: { userId: actor.id, managementUnitId: null, isManagerProjection: false }, select: { complexCode: true },
        }),
        this.prisma.driverManagementUnit.findMany({
          where: { status: 'ACTIVE' }, select: { id: true, code: true, name: true, complexCode: true, parentId: true, enterpriseCatalogId: true },
        }),
        this.prisma.catalogItem.findMany({
          where: { type: { in: [...organizationCatalogTypes] }, deletedUser: null },
          select: organizationCatalogSelect,
        }),
      ]);
      const fixed = usesFixedUnitScope(actor.permissionGroup?.code);
      const broad = fixed ? [] : grants.map(row => row.complexCode);
      if (!broad.length && !actor.permissionGroupId && !actor.permissionGroup && !actor.enterpriseId &&
          actor.role !== Role.FARM_MANAGER && actor.role !== Role.DRIVER) broad.push(actor.unit);
      return organizationCatalogTree(items).branchIds(units, allowedUnits ?? [], broad, usesUnitPersonnel(actor) ? undefined : actor.enterpriseId || undefined);
    });
  }

  async findAll(type?: CatalogType, search?: string, parentCode?: string, actor?: OperationalActor, structure?: string) {
    if (structure && !['COMPANY', 'MECHANICAL'].includes(structure)) throw new BadRequestException('Cơ cấu không hợp lệ.');
    if ((type === CatalogType.GPS_MAP_LAYER || type === CatalogType.GPS_VEHICLE_ICON)) throw new BadRequestException('Dùng danh mục bản đồ hoặc biểu tượng GPS chuyên biệt.');
    const where: any = { type: { notIn: [CatalogType.GPS_MAP_LAYER, CatalogType.GPS_VEHICLE_ICON] } };
    const groupCode = actor?.permissionGroup?.code;
    const profileOnly = !type && groupCode === IT_GROUP;
    if (profileOnly) where.type = { in: Object.values(CatalogType).filter(value => vehicleReferenceTypes.includes(value)) };
    if (actor && (usesFixedUnitScope(groupCode) || ['A01', 'A02', 'A03', IT_GROUP].includes(groupCode || '')) && (type === 'COMPLEX' || type === 'REGION')) {
      const scopes = usesUnitPersonnel(actor) ? await personnelUnits(this.prisma, actor) : await this.prisma.driverManagementAccessScope.findMany({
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
    if (actor && !profileOnly && (!type || organizationCatalogTypes.some(value => value === type))) {
      const allowed = await this.organizationReadIds(actor);
      if (allowed) {
        const scope = type ? { id: { in: [...allowed] } } : {
          OR: [{ type: { notIn: [...organizationCatalogTypes] } }, { id: { in: [...allowed] } }],
        };
        where.AND = [...(where.AND || []), scope];
      }
    }
    const loaded = await this.prisma.catalogItem.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { code: 'asc' }],
    });
    const items = loaded.filter(item => (item.type !== CatalogType.RENTAL_CONTRACTOR || !(item.metadataJson as Prisma.JsonObject)?.rentalCatalogArchived)
      && !(item.metadataJson as Prisma.JsonObject)?.archivedSample
      && !(structure === 'COMPANY' && item.type === 'REGION' && (item.metadataJson as Prisma.JsonObject)?.organizationVisibility === 'MECHANICAL_ONLY'));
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

  async findOne(id: string, actor?: OperationalActor) {
    let item = await this.prisma.catalogItem.findUnique({
      where: { id },
    });
    if (!item) item = await this.mergedOrganization(id);
    if (!item) {
      throw new NotFoundException(`Không tìm thấy danh mục có ID ${id}`);
    }
    if (actor && organizationCatalogTypes.some(type => type === item.type)) {
      const allowed = await this.organizationReadIds(actor);
      if (allowed && !allowed.has(item.id)) throw new NotFoundException('Không tìm thấy danh mục trong phạm vi được cấp.');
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
    if (type === CatalogType.ENTERPRISE && (!existing || parentCode !== existing.parentCode)) {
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
      if (metadata.organizationVisibility != null && !['SHARED', 'MECHANICAL_ONLY'].includes(metadata.organizationVisibility)) throw new BadRequestException('Phân loại cơ cấu khu vực không hợp lệ.');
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

  async create(data: any, db: Prisma.TransactionClient = this.prisma, actor?: OperationalActor): Promise<any> {
    if (actor && db === this.prisma && actor.role !== 'SUPER_ADMIN' && ['FARM', 'PLOT', 'LAND_PARCEL'].includes(data.type) && permits(actor.permissionGroup?.permissions, 'ownLandCatalogs', 'create')) {
      return this.prisma.$transaction(async tx => {
        const existing = data.id ? await tx.catalogItem.findUnique({ where: { id: data.id } }) : null;
        await assertOwnLandWrite(tx, actor, existing, data);
        return this.create(data, tx);
      }, { isolationLevel: 'Serializable' });
    }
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
    await this.validateOrganization(data, id, db);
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

  async update(id: string, data: any, actor?: OperationalActor) {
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

    const referenceEdit = existing.type in FLEET_ATTRIBUTE_KEYS || [
      'VEHICLE_GROUP', 'ASSET_STATUS', 'INSPECTION_TYPE', 'VEHICLE_CATEGORY', 'VEHICLE_ORIGIN',
      'PURCHASE_CONDITION', 'SUPPLIER', 'RENTAL_CONTRACTOR', 'COMPANY_OWNER', 'MMTB_CODE',
    ].includes(existing.type);
    const newDisplayCode = (referenceEdit || existing.type === CatalogType.REGION || organizationCatalogTypes.some(type => type === existing.type))
      && typeof data.metadataJson?.displayCode === 'string'
      ? data.metadataJson.displayCode.trim() : undefined;
    if (newDisplayCode !== undefined) {
      if (!newDisplayCode || existing.type === CatalogType.REGION && isLiquidatedAssignedUnit(newDisplayCode)) {
        throw new BadRequestException('Mã danh mục không hợp lệ.');
      }
      if (referenceEdit && newDisplayCode !== catalogDisplayCode(existing)) {
        if (SHORT_CATALOG_TYPES.includes(existing.type) && !/^[A-Z0-9_-]{1,8}$/.test(newDisplayCode)) {
          throw new BadRequestException('Mã tối đa 8 ký tự, gồm chữ in hoa, số, dấu - hoặc _.');
        }
        if (reservedCatalogCode(newDisplayCode, existing.type) && newDisplayCode !== catalogDisplayCode({ type: existing.type, code: existing.code })) {
          throw new BadRequestException('Mã ngắn đã được cấp cho danh mục cũ.');
        }
        if (existing.type === CatalogType.MMTB_CODE) this.validateReferenceInput({ type: existing.type, code: newDisplayCode });
      }
      data.metadataJson = { ...data.metadataJson, displayCode: newDisplayCode };
    }
    if (referenceEdit && data.metadataJson) {
      const label = data.metadataJson.displayName;
      if (label !== undefined) {
        if (typeof label !== 'string' || !label.trim() || label.length > 191) throw new BadRequestException('Tên hiển thị không hợp lệ.');
        data.metadataJson.displayName = label.trim();
      }
      data.metadataJson = { ...(existing.metadataJson as Prisma.JsonObject), ...data.metadataJson };
    }
    data.metadataJson = this.referenceMetadata(data.type ?? existing.type, data.metadataJson, existing.metadataJson, existing.name, data.name);
    if (existing.type === CatalogType.MMTB_CODE) this.validateReferenceInput({ ...data, type: existing.type });

    await this.validateOrganization({ ...existing, ...data }, id);
    await this.validateFleetReference(data.type ?? existing.type, data.code ?? existing.code, data.name ?? existing.name, id, this.prisma, newDisplayCode);

    return this.prisma.$transaction(async tx => {
    if (newDisplayCode !== undefined) await this.assertCatalogDisplayCode(tx, existing.type, newDisplayCode, id);
    if (actor && actor.role !== 'SUPER_ADMIN' && ['FARM', 'PLOT', 'LAND_PARCEL'].includes(existing.type) && permits(actor.permissionGroup?.permissions, 'ownLandCatalogs', 'edit')) {
      const current = await tx.catalogItem.findUnique({ where: { id } });
      await assertOwnLandWrite(tx, actor, current, data);
    }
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
    if (['ENTERPRISE', 'REGION'].includes(item.type)) references += await this.prisma.driverManagementUnit.count({ where: { OR: [{ enterpriseCatalogId: id }, { regionCatalogId: id }] } });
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
    if (item.type === CatalogType.ASSET_STATUS && item.code === 'HU_HONG') references += await this.prisma.vehicle.count({ where: { status: VehicleStatus.SUA_CHUA, conditionStatus: 'Hư hỏng' } });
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

  async bulkSync(type: CatalogType, items: any[], actor?: OperationalActor) {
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
        if (actor && actor.role !== 'SUPER_ADMIN' && ['FARM', 'PLOT', 'LAND_PARCEL'].includes(type) && permits(actor.permissionGroup?.permissions, 'ownLandCatalogs', existing ? 'edit' : 'create')) await assertOwnLandWrite(tx, actor, existing, item);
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
  private async mechanicalRoleEmployeeScope(db: Prisma.TransactionClient, actor: OperationalActor) {
    if (!usesFixedUnitScope(actor.permissionGroup?.code)) {
      const complexes = await entryComplexes(db, actor);
      return { complexes, contains: (employee: EmployeeWorkplace) => !!employee.complex && complexes.includes(employee.complex) };
    }
    const allowedIds = new Set(await scopedManagementUnitIds(db, actor) ?? []);
    if (!allowedIds.size) return { complexes: [], contains: () => false };
    const units = await db.driverManagementUnit.findMany({
      where: { status: 'ACTIVE' }, select: { id: true, code: true, name: true, complexCode: true, enterpriseCatalogId: true },
    });
    const complexes = [...new Set(units.filter(unit => allowedIds.has(unit.id)).map(unit => unit.complexCode))];
    const enterprises = (await db.catalogItem.findMany({
      where: { type: 'ENTERPRISE', parentCode: { in: complexes } }, select: { id: true, code: true, name: true, parentCode: true, metadataJson: true },
    })).filter(item => !(item.metadataJson as Prisma.JsonObject)?.archivedSample);
    const matchesByUnit = units.filter(unit => complexes.includes(unit.complexCode)).map(unit => {
      const matches = matchingMechanicalEnterprises(unit, enterprises);
      const labels = [unit.code, unit.name, ...(matches.length === 1 ? [matches[0].code, matches[0].name] : [])];
      return { unit, labels: labels.map(normalizeMasterDataKey) };
    });
    // Compare against other units in the same KLH so an ambiguous workplace label cannot widen access.
    const contains = (employee: EmployeeWorkplace) => {
      const labels = [employee.team, employee.farm, employee.enterprise].flatMap(value => (value || '').split(' · ').map(normalizeMasterDataKey)).filter(Boolean);
      const matches = matchesByUnit.filter(({ unit, labels: names }) => unit.complexCode === employee.complex && names.some(name => labels.includes(name)));
      return matches.length > 0 && matches.every(({ unit }) => allowedIds.has(unit.id));
    };
    return { complexes, contains };
  }

  async listMechanicalRoleEmployees(actor: OperationalActor) {
    if (!permitsMechanicalRoleAssignment(actor, 'view')) throw new ForbiddenException('Chưa được cấp quyền xem nhân sự phụ trách theo phạm vi.');
    const roles = mechanicalRoleChoices(actor.permissionGroup?.code);
    return headerViewScope.exit(async () => {
      const scope = await this.mechanicalRoleEmployeeScope(this.prisma, actor);
      const [employees, complexes] = await Promise.all([
        this.prisma.employeeRecord.findMany({
          where: { complex: { in: scope.complexes }, status: { notIn: [ARCHIVED_SAMPLE_EMPLOYEE_STATUS, 'HOP_NHAT_HRM'] }, OR: [
            { softwareRole: { in: [...roles] } },
            { softwareRole: 'EMPLOYEE', status: { in: ['Hoạt động', 'Đang làm việc'] }, accounts: { none: activeFleetStaffAccount } },
          ] },
          select: { id: true, empCode: true, fullName: true, position: true, softwareRole: true, complex: true, team: true, enterprise: true, farm: true, status: true, createdAt: true, updatedAt: true,
            accounts: { select: { id: true, username: true, application: true, isActive: true } } },
          orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        }),
        this.prisma.catalogItem.findMany({ where: { type: 'COMPLEX', code: { in: scope.complexes } }, select: { code: true, name: true, status: true } }),
      ]);
      return { employees: employees.filter(scope.contains), complexes };
    });
  }

  async assignMechanicalPersonnelRole(id: number, dto: AssignMechanicalPersonnelRoleDto, actor: OperationalActor) {
    if (!permitsMechanicalRoleAssignment(actor)) throw new ForbiddenException('Chưa được cấp quyền gán vai trò cơ giới theo phạm vi.');
    const roles = mechanicalRoleChoices(actor.permissionGroup?.code);
    if (dto.softwareRole !== 'EMPLOYEE' && !roles.includes(dto.softwareRole)) throw new ForbiddenException('Nhóm quyền hiện tại không được gán vai trò này.');
    const expected = new Date(dto.expectedUpdatedAt);
    if (!Number.isFinite(+expected) || expected.toISOString() !== dto.expectedUpdatedAt) throw new BadRequestException('Phiên bản hồ sơ nhân viên không hợp lệ.');
    const conflict = () => new ConflictException('Hồ sơ nhân viên đã thay đổi. Tải lại danh sách trước khi gán vai trò.');
    return headerViewScope.exit(() => this.prisma.$transaction(async tx => {
      const scope = await this.mechanicalRoleEmployeeScope(tx, actor);
      const employee = await tx.employeeRecord.findFirst({
        where: { id, complex: { in: scope.complexes } },
        select: { id: true, complex: true, team: true, farm: true, enterprise: true, softwareRole: true, status: true, updatedAt: true,
          accounts: { where: activeFleetStaffAccount, select: { id: true }, take: 1 } },
      });
      if (!employee || !scope.contains(employee)) throw new ForbiddenException('Nhân viên không thuộc phạm vi được cấp.');
      if (+employee.updatedAt !== +expected) throw conflict();
      const existingRole = roles.some(role => role === employee.softwareRole);
      if (!existingRole && (employee.softwareRole !== 'EMPLOYEE' || dto.softwareRole === 'EMPLOYEE' || employee.accounts.length)) {
        throw new ForbiddenException('Vai trò hiện tại của nhân viên nằm ngoài quyền chỉnh sửa.');
      }
      if (dto.softwareRole !== 'EMPLOYEE' && !employed(employee.status)) throw new ForbiddenException('Chỉ gán vai trò cho nhân viên đang làm việc.');
      if (employee.softwareRole === dto.softwareRole) return { id: employee.id, softwareRole: employee.softwareRole, updatedAt: employee.updatedAt };
      const updated = await tx.employeeRecord.update({
        where: { id, updatedAt: expected }, data: { softwareRole: dto.softwareRole },
      });
      if (existingRole) await tx.user.updateMany({
        where: { employeeRecordId: id, application: 'FLEET', role: { not: Role.DRIVER } }, data: { isActive: false },
      });
      await syncEmployeePersonnel(tx, { ...updated, position: updated.position || '', phone: updated.phone || '', complex: updated.complex || undefined });
      await tx.operationalAuditLog.create({ data: { entityType: 'EMPLOYEE_RECORD', entityId: id, actorId: actor.id,
        action: dto.softwareRole === 'EMPLOYEE' ? 'EMPLOYEE_MECHANICAL_ROLE_REMOVE' : existingRole ? 'EMPLOYEE_MECHANICAL_ROLE_CHANGE' : 'EMPLOYEE_MECHANICAL_ROLE_ASSIGN',
        oldValue: { softwareRole: employee.softwareRole },
        newValue: { softwareRole: updated.softwareRole, complex: employee.complex } } });
      return { id: updated.id, softwareRole: updated.softwareRole, updatedAt: updated.updatedAt };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (['P2025', 'P2034'].includes(error?.code)) throw conflict();
      throw error;
    }));
  }

  changeDriver(actor: OperationalActor, action: 'create' | 'edit' | 'delete', data: Record<string, unknown>, id?: number) {
    return changeUnitDriver(this.prisma, actor, action, data, id);
  }

  async findAllEmployees(actor?: OperationalActor) {
    const loaded = await this.prisma.employeeRecord.findMany({
      include: { accounts: { select: { id: true, application: true, username: true, isActive: true } }, hrmLink: { select: { sourceId: true, lastSyncedAt: true, sourceStatus: true, company: { select: { name: true } }, department: { select: { name: true } } } } },
      orderBy: { id: 'desc' },
    });
    const rows = loaded.filter(row => row.status !== ARCHIVED_SAMPLE_EMPLOYEE_STATUS && row.status !== 'HOP_NHAT_HRM').map(({ hrmLink, ...row }) => ({ ...row, hrmSourceId: hrmLink?.sourceId || null, hrmLastSyncedAt: hrmLink?.lastSyncedAt || null, hrmSourceStatus: hrmLink?.sourceStatus || null, companyName: hrmLink?.company?.name || '', departmentName: hrmLink?.department?.name || '' }));
    if (!actor || actor.role === Role.SUPER_ADMIN) return rows;
    const units = await this.employeeUnits(actor);
    const catalogView = actor.role === Role.DISPATCHER || permits(actor.permissionGroup?.permissions, 'catalogs', 'view');
    const broad = catalogView ? actor.role === Role.DISPATCHER ? units.map(unit => unit.complexCode) : await entryComplexes(this.prisma, actor) : [];
    return rows.filter(row => catalogView && broad.includes(row.complex || '') || workDriverMatches({ ...row, isFleetDriver: true, status: 'Đang làm việc' }, units)).map(row => Object.fromEntries(Object.entries(row).filter(([key]) => ['id', 'empCode', 'fullName', 'businessUnit', 'complex', 'enterprise', 'farm', 'team', 'position', 'softwareRole', 'isFleetDriver', 'hrmLastSyncedAt', 'hrmSourceStatus', 'isTeamLeader', 'licenseClass', 'licenseNumber', 'licenseExpiryDate', 'healthCheckExpiryDate', 'status', 'phone', 'email', 'joinedDate', 'accounts', 'hrmSourceId', 'companyName', 'departmentName', 'createdAt', 'updatedAt'].includes(key))));
  }

  private async employeeUnits(actor: OperationalActor) {
    const scope = await scopedManagementUnitIds(this.prisma, actor);
    return this.prisma.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) } });
  }
  async assertEmployeeScope(actor: OperationalActor, id?: number, next?: Record<string, any>) {
    if (actor.role === Role.SUPER_ADMIN) return;
    if (id && !(await this.findAllEmployees(actor)).some(row => row.id === id))
      throw new ForbiddenException('Nhân viên ngoài phạm vi được cấp.');
    if (id && await this.prisma.user.findFirst({ where: { employeeRecordId: id, OR: [{ role: Role.SUPER_ADMIN }, { id: actor.id }] }, select: { id: true } }))
      throw new ForbiddenException('Không được thay đổi hồ sơ của chính mình hoặc quản trị viên.');
    if (!next) return;
    const units = await this.employeeUnits(actor);
    const row = { ...next, complex: next.complex, enterprise: next.enterprise, isFleetDriver: true, status: 'Đang làm việc' };
    if (!(await entryComplexes(this.prisma, actor)).includes(next.complex) && !workDriverMatches(row, units))
      throw new ForbiddenException('Không được chuyển nhân viên ra ngoài phạm vi.');
    if (next.managementUnitId && !units.some(unit => unit.id === Number(next.managementUnitId) && workDriverMatches(row, [unit])))
      throw new ForbiddenException('Phạm vi phụ trách không khớp đơn vị nhân viên.');
  }

  private async assertEmployeeWrite(actor: OperationalActor | undefined, data: any, old?: any) {
    if (delegatedAdministration(actor, 'employeeHrmSync', old ? 'edit' : 'create')) {
      if ((data.softwareRole !== undefined || data.isFleetDriver !== undefined || data.isTeamLeader !== undefined) && !delegatedAdministration(actor, 'employeeHrmSync', 'roles'))
        throw new ForbiddenException('Chưa được cấp quyền phân vai trò.');
      if (Object.values(data).some(value => value != null && typeof value === 'object')) throw new BadRequestException('Dữ liệu nhân viên không hợp lệ.');
      return this.assertEmployeeScope(actor, old?.id, { ...old, ...data });
    }
    if (actor && (data.softwareRole !== undefined || data.isFleetDriver !== undefined) && (actor.role !== Role.SUPER_ADMIN || actor.application === 'UNIT_DISPATCH' || String((actor as OperationalActor & { code?: string }).code || '').startsWith('QLTH-'))) throw new ForbiddenException('Chỉ Admin Fleet được phân vai trò phần mềm.');
    if (!actor || actor.role === Role.SUPER_ADMIN) return;
    const action = old ? 'edit' : 'create';
    if (!actor.permissionGroup?.isActive || !permits(actor.permissionGroup.permissions, 'operators', action)) throw new ForbiddenException('Cần quyền tạo/sửa hồ sơ nhân viên trong Nhóm quyền.');
    const keys = ['empCode', 'fullName', 'businessUnit', 'complex', 'enterprise', 'farm', 'team', 'position', 'isTeamLeader', 'licenseClass', 'licenseNumber', 'licenseExpiryDate', 'healthCheckExpiryDate', 'status', 'phone', 'email', 'managementUnitId'];
    if (Object.keys(data).some(key => !keys.includes(key))) throw new ForbiddenException('Chỉ cập nhật hồ sơ vận hành; tài khoản và hồ sơ lương do Admin quản lý.');
    if (Object.entries(data).some(([key, value]) => !['managementUnitId', 'isTeamLeader'].includes(key) && value != null && (typeof value !== 'string' || value.length > 191))) throw new BadRequestException('Trường hồ sơ tài xế phải là chuỗi tối đa 191 ký tự.');
    const units = await this.employeeUnits(actor), next = { ...old, ...data };
    if (!next.empCode?.trim() || !next.fullName?.trim()) throw new BadRequestException('Nhập mã và họ tên tài xế.');
    if (old && !workDriverMatches({ ...old, isFleetDriver: true, status: 'Đang làm việc' }, units) || !workDriverMatches({ ...next, isFleetDriver: true, status: 'Đang làm việc' }, units)) throw new ForbiddenException('Chỉ quản lý nhân viên thuộc đơn vị được cấp; không chuyển nhân viên ra ngoài phạm vi.');
    if (data.managementUnitId && !units.some(unit => unit.id === Number(data.managementUnitId) && workDriverMatches({ ...next, isFleetDriver: true, status: 'Đang làm việc' }, [unit]))) throw new ForbiddenException('Phạm vi phụ trách không khớp đơn vị nhân viên.');
  }

  async createEmployee(data: any, actor?: OperationalActor) {
    if (data.isTeamLeader === true && data.isFleetDriver !== true) throw new BadRequestException('Chỉ gán Đội trưởng cho tài xế Fleet.');
    validateSoftwareRole(data.softwareRole);
    if (data.isFleetDriver !== undefined && typeof data.isFleetDriver !== 'boolean') throw new BadRequestException('Đánh dấu tài xế Fleet phải là giá trị có/không.');
    await this.assertEmployeeWrite(actor, data);
    if (data.isTeamLeader !== undefined && typeof data.isTeamLeader !== 'boolean') throw new BadRequestException('Đội trưởng phải là giá trị có/không.');
    const unitId = data.managementUnitId === undefined ? undefined : Number(data.managementUnitId);
    if (unitId !== undefined && (!Number.isInteger(unitId) || unitId < 1)) throw new BadRequestException('Phạm vi phụ trách không hợp lệ.');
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
        softwareRole: data.softwareRole,
        isFleetDriver: data.isFleetDriver,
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
    validateSoftwareRole(data.softwareRole);
    if (data.isFleetDriver !== undefined && typeof data.isFleetDriver !== 'boolean') throw new BadRequestException('Đánh dấu tài xế Fleet phải là giá trị có/không.');
    const hrm = await tx.employeeHrmLink.findUnique({ where: { employeeId: Number(id) } });
    if (hrm && ['empCode', 'fullName', 'position', 'status'].some(key => data[key] !== undefined && data[key] !== previous[key])) {
      throw new BadRequestException('Mã nhân viên, họ tên, chức danh và trạng thái đã liên kết HRM phải cập nhật bằng Đồng bộ HRM.');
    }
    if (expected && +previous.updatedAt !== +expected) throw conflict();
    if (data.isTeamLeader !== undefined && typeof data.isTeamLeader !== 'boolean' || data.isTeamLeader && !(data.isFleetDriver ?? previous.isFleetDriver)) throw new BadRequestException('Chỉ gán Đội trưởng cho tài xế Fleet.');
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
        softwareRole: data.softwareRole,
        isFleetDriver: data.isFleetDriver,
        isTeamLeader: (data.isFleetDriver ?? previous.isFleetDriver) ? data.isTeamLeader ?? previous.isTeamLeader : false,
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
    if (data.softwareRole === 'EMPLOYEE' && previous.softwareRole !== 'EMPLOYEE') await tx.user.updateMany({ where: { employeeRecordId: employee.id, application: 'FLEET', role: { not: Role.DRIVER } }, data: { isActive: false } });
    await syncEmployeePersonnel(tx, employee, unitId);
    if (actor) await tx.operationalAuditLog.create({ data: { entityType: 'EMPLOYEE_RECORD', entityId: employee.id, actorId: actor.id, action: 'EMPLOYEE_UPDATE', oldValue: JSON.parse(JSON.stringify(previous)), newValue: JSON.parse(JSON.stringify(employee)) } });
    return employee;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (expected && ['P2025', 'P2034'].includes(error?.code)) throw conflict();
      throw error;
    });
  }

  async deleteEmployee(id: number, actorId: number) {
    return this.prisma.$transaction(async tx => {
      const employee = await tx.employeeRecord.findUnique({ where: { id }, include: {
        hrmLink: { select: { employeeId: true } },
        _count: { select: { accounts: true, responsibilityHistory: true, responsibleUnits: true, fleetWorkAssignments: true, operatingDailyReports: true } },
      } });
      if (!employee) throw new NotFoundException('Không tìm thấy hồ sơ nhân viên.');
      if (employee.hrmLink) throw new ConflictException('Hồ sơ này đồng bộ từ HRM. Dùng nút ngưng hoạt động để ngưng sử dụng trên Fleet.');
      if (employee._count.accounts) throw new ConflictException('Hồ sơ còn liên kết tài khoản. Hãy đối chiếu và chuyển tài khoản sang hồ sơ đúng trước khi xóa.');
      if (Object.values(employee._count).some(count => count > 0)) throw new ConflictException('Hồ sơ còn phân công hoặc lịch sử nghiệp vụ. Dùng nút ngưng hoạt động để giữ lịch sử.');
      const { hrmLink, _count, ...snapshot } = employee;
      await tx.employeeRecord.delete({ where: { id } });
      await tx.operationalAuditLog.create({ data: { entityType: 'EMPLOYEE_RECORD', entityId: id, actorId,
        action: 'EMPLOYEE_DELETE', reason: `${employee.empCode} · ${employee.fullName}`,
        oldValue: JSON.parse(JSON.stringify(snapshot)), newValue: { recoveryVersion: 1 } } });
      return { id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (['P2003', 'P2034'].includes(error?.code)) throw new ConflictException('Hồ sơ đang được tham chiếu hoặc vừa thay đổi. Tải lại danh sách để kiểm tra.');
      throw error;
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
