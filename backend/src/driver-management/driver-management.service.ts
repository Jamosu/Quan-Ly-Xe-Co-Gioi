import { matchesCatalogRegionOwner } from '../common/utils/catalog-region-owner';
import { headerViewScope } from '../common/utils/header-view-scope';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DriverManagementLevel, DriverManagementUnitStatus, ManagementUnitManagerType, OperationalEntityType, Prisma, Role, Unit } from '@prisma/client';
import { assertPlannerUnit, employed, setUnitDepots, setUnitPersonnel } from '../common/utils/unit-personnel';
import { IT_GROUP, permits, usesFixedUnitScope } from '../permissions/permission-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { personnelUnits, usesUnitPersonnel } from '../common/utils/unit-operations-scope';
import { assertManagementUnitAccess, descendantManagementUnitIds, scopedManagementUnitIds } from '../common/utils/management-scope';
import { liquidatedVehicleWhere } from '../common/utils/vehicle-lifecycle';
import { CatalogsService } from '../catalogs/catalogs.service';
import { isArchivedSampleUnit } from '../common/utils/organization-sample-archive';
import { ConfigureMechanicalUnitDto, AssignRegionEnterprisesDto } from './dto/driver-management.dto';
import { directoryRegions } from '../common/utils/mechanical-directory-region';
import { matchingMechanicalEnterprises } from '../common/utils/mechanical-enterprise-matching';
import { AssignDriverManagementDto, CreateDriverManagementScopeDto, CreateDriverManagementUnitDto, CreateManagerAssignmentDto, DriverManagementUnitFilterDto, EndManagerAssignmentDto, ManagerAssignmentFilterDto, UpdateDriverManagementUnitDto } from './dto/driver-management.dto';

@Injectable()
export class DriverManagementService {
  constructor(private readonly prisma: PrismaService, @Optional() private readonly catalogs?: CatalogsService) {}

  private normalize(value?: string | null) {
    return (value || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');
  }

  private async scopes(actor: OperationalActor) {
    // Driver-management scopes are intentionally specific to FARM_MANAGER.
    // Other operational roles have read-only access through the controller.
    if (actor.role !== Role.FARM_MANAGER) return null;
    const scopes = await this.prisma.driverManagementAccessScope.findMany({ where: { userId: actor.id } });
    const projectedIds = scopes
      .filter((scope) => scope.isManagerProjection && scope.managementUnitId)
      .map((scope) => scope.managementUnitId!);
    if (!projectedIds.length) return scopes;
    const now = new Date();
    const activeAssignments = await this.prisma.managementUnitManagerAssignment.findMany({
      where: {
        managerUserId: actor.id,
        managementUnitId: { in: projectedIds },
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      },
      select: { managementUnitId: true },
    });
    const activeIds = new Set(activeAssignments.map((item) => item.managementUnitId));
    return scopes.filter((scope) => !scope.isManagerProjection || (scope.managementUnitId && activeIds.has(scope.managementUnitId)));
  }

  private scopeMatches(scope: { complexCode: string; managementUnitId: number | null }, complexCode: string, managementUnitId?: number) {
    return scope.complexCode === complexCode && (!scope.managementUnitId || scope.managementUnitId === managementUnitId);
  }

  private async assertRead(actor: OperationalActor, complexCode: string, managementUnitId?: number, teamUnitId?: number | null) {
    if (actor.role !== Role.FARM_MANAGER) return;
    const scopes = (await this.scopes(actor))?.filter((scope) => scope.complexCode === complexCode) ?? [];
    const directlyGranted = scopes.some((scope) => this.scopeMatches(scope, complexCode, managementUnitId) || (teamUnitId && this.scopeMatches(scope, complexCode, teamUnitId)));
    const descendants = directlyGranted ? [] : await scopedManagementUnitIds(this.prisma, actor);
    if (!directlyGranted && ![managementUnitId, teamUnitId].some(id => id != null && descendants?.includes(id))) {
      throw new ForbiddenException('Đơn vị nằm ngoài phạm vi quản lý được cấp.');
    }
  }

  private async assertManage(actor: OperationalActor, complexCode: string, managementUnitId?: number, permission: 'catalog' | 'assign' = 'catalog', teamUnitId?: number | null) {
    if (actor.role === Role.SUPER_ADMIN) return;
    if (actor.role !== Role.FARM_MANAGER) throw new ForbiddenException('Bạn không có quyền quản trị danh mục hồ sơ tài xế.');
    const scopes = (await this.scopes(actor))?.filter((scope) => scope.complexCode === complexCode) ?? [];
    const allowed = scopes.some((scope) =>
      (permission === 'catalog' ? scope.canManageCatalog || !!(actor.permissionGroupId && actor.permissionGroup?.isActive && (['create', 'edit'].some(action => permits(actor.permissionGroup.permissions, 'catalogs', action as 'create' | 'edit')) || (['create', 'edit', 'delete'] as const).some(action => permits(actor.permissionGroup.permissions, 'menuCatalogUnits', action)))) : scope.canAssignDrivers) &&
      (this.scopeMatches(scope, complexCode, managementUnitId) || (teamUnitId && this.scopeMatches(scope, complexCode, teamUnitId))),
    );
    if (!allowed) throw new ForbiddenException('Đơn vị nằm ngoài phạm vi quản lý được cấp.');
  }

  async findUnits(filter: DriverManagementUnitFilterDto, actor: OperationalActor) {
    const now = new Date();
    const assigned = usesUnitPersonnel(actor) ? await personnelUnits(this.prisma, actor) : null;
    const rawScopes = assigned ? assigned.map(unit => ({ managementUnitId: unit.id, complexCode: unit.complexCode, isManagerProjection: false })) : await this.scopes(actor);
    const groupCode = actor.permissionGroup?.code;
    const actorScopes = usesFixedUnitScope(groupCode) ? (rawScopes || []).filter(scope => scope.managementUnitId != null)
      : groupCode === IT_GROUP ? (rawScopes || []).filter(scope => scope.managementUnitId == null && !scope.isManagerProjection) : rawScopes;
    const allowedComplexes = actorScopes ? [...new Set(actorScopes.map((item) => item.complexCode))] : undefined;
    if (actorScopes && allowedComplexes!.length === 0) return [];
    if (filter.complexCode && allowedComplexes && !allowedComplexes.includes(filter.complexCode)) {
      throw new ForbiddenException('Không được xem danh mục ngoài phạm vi được cấp.');
    }
    const search = filter.search?.trim();
    const scopedVisibility = assigned ? assigned.map(unit => unit.id)
      : actorScopes || actor.application === 'UNIT_DISPATCH' ? await scopedManagementUnitIds(this.prisma, actor) : null;
    const loadedUnits = await this.prisma.driverManagementUnit.findMany({
      where: {
        ...(scopedVisibility ? { id: { in: scopedVisibility } } : {}),
        complexCode: filter.complexCode || (allowedComplexes?.length === 1 ? allowedComplexes[0] : undefined),
        level: filter.level,
        unitType: filter.unitType,
        status: filter.status,
        ...(search ? { AND: [{ OR: [{ code: { contains: search } }, { name: { contains: search } }] }] } : {}),
      },
      include: {
        enterpriseCatalog: true,
        regionCatalog: true,
        parent: { select: { id: true, code: true, name: true } },
        mainDepot: { select: { id: true, code: true, name: true, complexCode: true, regionName: true, address: true } },
        depots: { include: { depot: true } },
        responsibleEmployee: { select: { id: true, empCode: true, fullName: true, phone: true, position: true, softwareRole: true, status: true } },
        personnelHistory: { where: { kind: 'PLANNER', endedAt: null }, select: { employee: { select: { id: true, empCode: true, fullName: true, status: true, softwareRole: true } } } },
        managerAssignments: {
          where: {
            managerType: ManagementUnitManagerType.PRIMARY,
            effectiveFrom: { lte: now },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
          },
          select: {
            id: true, managerUserId: true, managerType: true, effectiveFrom: true, effectiveTo: true,
            manager: { select: { id: true, code: true, username: true, fullName: true, phone: true } },
          },
          orderBy: { effectiveFrom: 'desc' as const },
          take: 1,
        },
        children: {
          select: {
            id: true,
            _count: {
              select: {
                // Xe cơ giới có thể điều lệnh (không tính THIET_BI_PHU_TRO)
                vehicles: { where: { vehicleType: { isAssignable: true } } },
                implements: true,
                workOrders: true,
                teamAssignments: {
                  where: { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
                },
              },
            },
          },
        },
        _count: {
          select: {
            children: true,
            // Xe cơ giới có thể điều lệnh (isAssignable=true)
            vehicles: { where: { vehicleType: { isAssignable: true } } },
            implements: true,
            workOrders: true,
            ownerAssignments: {
              where: { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
            },
            teamAssignments: {
              where: { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
            },
          },
        },
      },
      orderBy: [{ complexCode: 'asc' }, { level: 'asc' }, { name: 'asc' }],
    });
    const units = loadedUnits.filter(unit => !isArchivedSampleUnit(unit));
    // Count xe THIET_BI_PHU_TRO (isAssignable=false) per management unit để hiển đúng cột TB phụ trợ
    const supportVehicleGroups = await this.prisma.vehicle.groupBy({
      by: ['managementUnitId'],
      where: { vehicleType: { isAssignable: false } },
      _count: { id: true },
    });
    const supportCountByUnit = new Map(supportVehicleGroups.map((g) => [g.managementUnitId, g._count.id]));
    // Ancestors describe the selected rows; the display filter must not hide their region.
    const hierarchy = units.length ? await headerViewScope.exit(async () => await this.prisma.driverManagementUnit.findMany({
      where: { complexCode: { in: [...new Set(units.map(unit => unit.complexCode))] }, status: DriverManagementUnitStatus.ACTIVE },
      select: { id: true, parentId: true, complexCode: true, code: true, name: true,
        _count: { select: { vehicles: { where: { vehicleType: { isAssignable: true } } }, implements: true, workOrders: true,
          teamAssignments: { where: { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } } } },
      },
    })) : [];
    const byId = new Map([...hierarchy, ...units].map(unit => [unit.id, unit]));
    const resourceIds = [...new Set(units.flatMap(unit => descendantManagementUnitIds(hierarchy, [unit.id])))];
    const [regionCatalog, vehicleRegions] = resourceIds.length ? await Promise.all([
      this.prisma.catalogItem.findMany({ where: { type: 'REGION', status: 'HOAT_DONG' }, select: { code: true, name: true, parentCode: true, metadataJson: true } }),
      this.prisma.vehicle.groupBy({ by: ['managementUnitId', 'complexCode', 'regionCode'], where: { managementUnitId: { in: resourceIds }, regionCode: { not: null, notIn: ['', 'Loại biên'] }, OR: [{ assignedUnitCode: null }, { NOT: liquidatedVehicleWhere }] }, _count: { id: true } }),
    ]) : [[], []];
    return units.map((unit) => {
      const { managerAssignments, children, _count, personnelHistory, ...rest } = unit;
      const planningPersonnel = (personnelHistory ?? []).map(link => link.employee);
      const descendants = descendantManagementUnitIds(hierarchy, [unit.id]).filter(id => id !== unit.id).map(id => byId.get(id)!);
      // Xe cơ giới có thể điều lệnh (isAssignable=true)
      const ownVehicles = _count.vehicles as number;
      const childVehicles = descendants.reduce((sum, child) => sum + child._count.vehicles, 0);
      // Thiết bị phụ trợ lưu trong bảng vehicles (isAssignable=false): tính từ groupBy query riêng
      const ownSupport = supportCountByUnit.get(unit.id) ?? 0;
      const childSupport = descendants.reduce((sum, child) => sum + (supportCountByUnit.get(child.id) ?? 0), 0);
      // AgriculturalImplements
      const ownImpls = _count.implements as number;
      const childImpls = descendants.reduce((sum, child) => sum + child._count.implements, 0);
      let ancestor = byId.get(unit.id);
      const visited = new Set<number>();
      let managementRegion: { id?: string; code: string; name: string } | undefined = unit.regionCatalog
        ? { id: unit.regionCatalog.id, code: unit.regionCatalog.code, name: unit.regionCatalog.name } : undefined;
      while (!managementRegion && ancestor && !visited.has(ancestor.id)) {
        visited.add(ancestor.id);
        const current = ancestor;
        const region = regionCatalog.find(row => row.parentCode === current.complexCode && matchesCatalogRegionOwner(current, row));
        if (region) { managementRegion = { code: region.code, name: region.name }; break; }
        ancestor = ancestor.parentId ? byId.get(ancestor.parentId) : undefined;
      }
      const primaryMgr = (managerAssignments as any[])[0] ?? null;
      const managerFullName = unit.managerName || primaryMgr?.manager?.fullName || null;
      const managerPhone = unit.managerPhone || primaryMgr?.manager?.phone || null;
      const currentManager = managerFullName
        ? {
            id: primaryMgr?.id ?? 0,
            managementUnitId: unit.id,
            managerUserId: primaryMgr?.managerUserId ?? 0,
            managerType: primaryMgr?.managerType ?? 'PRIMARY',
            effectiveFrom: primaryMgr?.effectiveFrom ?? unit.createdAt,
            effectiveTo: primaryMgr?.effectiveTo ?? null,
            manager: {
              id: primaryMgr?.manager?.id ?? 0,
              code: primaryMgr?.manager?.code ?? '',
              username: primaryMgr?.manager?.username ?? '',
              fullName: managerFullName,
              phone: managerPhone,
            },
          }
        : null;

      return {
        ...rest, planningPersonnel,
        ...(unit.enterpriseCatalog ? { managementCode: unit.code, code: unit.enterpriseCatalog.code, name: unit.enterpriseCatalog.name } : {}),
        managementRegion,
        regions: regionCatalog.filter(region => vehicleRegions.some(group =>
          group.complexCode === unit.complexCode && region.parentCode === unit.complexCode
          && [unit.id, ...descendants.map(child => child.id)].includes(group.managementUnitId)
          && group.regionCode === ((region.metadataJson as { vehicleRegionCode?: string } | null)?.vehicleRegionCode || region.code),
        )).map(({ code, name }) => ({ code, name })),
        parent: unit.parent,
        mainDepot: unit.mainDepot,
        currentManager,
        teamCount: descendants.length,
        // Chỉ xe/máy thực sự điều lệnh được
        vehicleCount: ownVehicles + childVehicles,
        // Thiết bị phụ trợ = vehicle THIET_BI_PHU_TRO + AgriculturalImplement
        implementCount: ownSupport + childSupport + ownImpls + childImpls,
        totalEquipmentCount: ownVehicles + childVehicles + ownSupport + childSupport + ownImpls + childImpls,
        driverCount: unit.level === DriverManagementLevel.OWNER
          ? _count.ownerAssignments + descendants.reduce((sum, child) => sum + child._count.teamAssignments, 0)
          : _count.teamAssignments,
        workOrderCount: _count.workOrders + descendants.reduce((sum, child) => sum + child._count.workOrders, 0),
      };
    });
  }

  async unitDirectory(actor: OperationalActor) {
    // Geographic grouping is a display filter, separate from operational permissions.
    const header = headerViewScope.getStore();
    const [enterprises, units, regions] = await headerViewScope.exit(() => Promise.all([
      this.catalogs!.findAll('ENTERPRISE', undefined, undefined, actor), this.findUnits({}, actor),
      header?.regionCode ? this.catalogs!.findAll('REGION', undefined, undefined, actor) : [],
    ]));
    const matched = new Map<string, typeof units>();
    const legacyCompanyUnitIds = new Set<number>();
    for (const unit of units) {
      if (unit.enterpriseCatalogId || unit.level === 'OWNER' && unit.managementRegion) continue;
      const candidates = matchingMechanicalEnterprises(unit, enterprises);
      if (candidates.length) legacyCompanyUnitIds.add(unit.id);
      if (candidates.length === 1 && unit.status === 'ACTIVE') {
        const id = candidates[0].id;
        matched.set(id, [...(matched.get(id) ?? []), unit]);
      }
    }
    const rows = enterprises.map(enterprise => {
      const explicit = units.find(unit => unit.enterpriseCatalogId === enterprise.id);
      const candidates = matched.get(enterprise.id);
      const unit = explicit ?? (candidates?.length === 1 ? candidates[0] : null);
      return {
        id: `enterprise:${enterprise.id}`, enterpriseId: enterprise.id,
        code: (enterprise.metadataJson as { displayCode?: string } | null)?.displayCode || enterprise.code, name: enterprise.name,
        complexCode: enterprise.parentCode, sourceStatus: enterprise.status,
        workRegionCatalogId: (enterprise.metadataJson as Prisma.JsonObject | null)?.mechanicalWorkRegionId as string | null | undefined,
        unit, configurationStatus: explicit ? 'CONFIGURED' : unit ? 'MATCHED' : 'UNCONFIGURED',
      };
    });
    const shownUnitIds = new Set(rows.map(row => row.unit?.id));
    const directory = [...rows, ...units.filter(unit => !unit.enterpriseCatalogId && !shownUnitIds.has(unit.id) && !(unit.level === 'OWNER' && unit.managementRegion)).map(unit => ({
      id: `unit:${unit.id}`, enterpriseId: null, code: unit.code, name: unit.name, complexCode: unit.complexCode,
      sourceStatus: unit.status === 'ACTIVE' ? 'HOAT_DONG' : 'TAM_DUNG', unit, configurationStatus: 'UNLINKED',
      hasCompanySource: legacyCompanyUnitIds.has(unit.id),
    }))];
    const unitIds = header?.unitId ? descendantManagementUnitIds(units, [header.unitId]) : null;
    return directory.filter(row => (!header?.complexCode || row.complexCode === header.complexCode)
      && (!unitIds || row.unit && unitIds.includes(row.unit.id))
      && (!header?.regionCode || directoryRegions(row, regions).some(region => [region.code, (region.metadataJson as Prisma.JsonObject | null)?.vehicleRegionCode].includes(header.regionCode))));
  }

  async assignRegionEnterprises(regionId: string, dto: AssignRegionEnterprisesDto, actor: OperationalActor) {
    const [directory, regionCatalog] = await Promise.all([this.unitDirectory(actor), this.catalogs!.findAll('REGION', undefined, undefined, actor)]);
    const regions = regionCatalog.filter(item => item.status === 'HOAT_DONG' && !(item.metadataJson as Prisma.JsonObject | null)?.retiredBy && !['loại biên', 'thanh lý'].includes(this.normalize(item.name)));
    const region = regions.find(item => item.id === regionId && item.status === 'HOAT_DONG' && !(item.metadataJson as Prisma.JsonObject | null)?.retiredBy);
    if (!region) throw new ForbiddenException('Khu vực nằm ngoài phạm vi được cấp hoặc đã ngưng hoạt động.');
    const candidates = directory.filter(row => row.enterpriseId && row.complexCode === region.parentCode);
    const selected = new Set(dto.enterpriseIds);
    if (dto.enterpriseIds.some(id => !candidates.some(row => row.enterpriseId === id))) throw new ForbiddenException('Xí nghiệp nằm ngoài KLH hoặc phạm vi được cấp.');
    const affected = candidates;
    if (new Set(dto.expectedAssignments.map(item => item.enterpriseId)).size !== dto.expectedAssignments.length) throw new BadRequestException('Danh sách đối chiếu bị trùng xí nghiệp.');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM catalogs WHERE id = ${regionId} FOR UPDATE`;
      const currentRegion = await tx.catalogItem.findUniqueOrThrow({ where: { id: regionId } });
      if (currentRegion.type !== 'REGION' || currentRegion.status !== 'HOAT_DONG' || currentRegion.parentCode !== region.parentCode) throw new ConflictException('Khu vực vừa thay đổi. Tải lại trước khi lưu.');
      // Lock in a stable order so two region editors cannot overwrite the same enterprise.
      const changes: Array<{ enterpriseId: string; before: string | null; after: string | null }> = [];
      for (const row of affected.sort((a, b) => a.enterpriseId!.localeCompare(b.enterpriseId!))) {
        await tx.$queryRaw`SELECT id FROM catalogs WHERE id = ${row.enterpriseId} FOR UPDATE`;
        const source = await tx.catalogItem.findUniqueOrThrow({ where: { id: row.enterpriseId! } });
        const linked = row.unit ? await tx.driverManagementUnit.findUnique({ where: { id: row.unit.id }, select: { regionCatalogId: true } }) : null;
        const metadata = source.metadataJson as Prisma.JsonObject | null;
        const before = directoryRegions({ ...row, workRegionCatalogId: metadata?.mechanicalWorkRegionId as string | null | undefined,
          unit: row.unit ? { ...row.unit, regionCatalogId: linked?.regionCatalogId } : null }, regions)[0]?.id || null;
        const expected = dto.expectedAssignments.find(item => item.enterpriseId === source.id);
        if (!expected || expected.regionCatalogId !== before || source.type !== 'ENTERPRISE' || source.parentCode !== region.parentCode) throw new ConflictException(`Phân khu vực của ${source.name} vừa thay đổi. Tải lại danh sách trước khi lưu.`);
        if (!selected.has(source.id) && before !== regionId) continue;
        const after = selected.has(source.id) ? regionId : null;
        if (after === before) continue;
        if (after && source.status !== 'HOAT_DONG') throw new BadRequestException('Không phân thêm xí nghiệp đã ngưng hoạt động.');
        await tx.catalogItem.update({ where: { id: source.id }, data: { metadataJson: { ...metadata, mechanicalWorkRegionId: after } } });
        changes.push({ enterpriseId: source.id, before, after });
      }
      if (changes.length) await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.HTTP_REQUEST, actorId: actor.id,
        action: 'MECHANICAL_WORK_REGION_ASSIGN', reason: `Phân xí nghiệp theo ${region.name}`, newValue: { regionId, changes } } });
      return { changed: changes.length };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async configureEnterprise(enterpriseId: string, dto: ConfigureMechanicalUnitDto, actor: OperationalActor) {
    if (!dto.managementUnitId && actor.role !== Role.SUPER_ADMIN && !permits(actor.permissionGroup?.permissions, 'catalogs', 'create') && !permits(actor.permissionGroup?.permissions, 'menuCatalogUnits', 'create')) throw new ForbiddenException('Tạo phạm vi mới cần quyền Tạo mới danh mục.');
    const enterprise = (await this.catalogs!.findAll('ENTERPRISE', undefined, undefined, actor)).find(row => row.id === enterpriseId);
    if (!enterprise) throw new NotFoundException('Không tìm thấy Xí nghiệp/Đơn vị trong phạm vi được cấp.');
    if (enterprise.status !== 'HOAT_DONG') throw new BadRequestException('Đơn vị công ty đã ngưng hoạt động.');
    if (dto.regionCatalogId) {
      const region = (await this.catalogs!.findAll('REGION', undefined, undefined, actor)).find(row => row.id === dto.regionCatalogId);
      if (!region || region.status !== 'HOAT_DONG' || region.parentCode !== enterprise.parentCode) throw new BadRequestException('Chọn khu vực đang hoạt động trong cùng KLH.');
    }
    const visible = await this.findUnits({}, actor);
    const selected = dto.managementUnitId ? visible.find(row => row.id === dto.managementUnitId) : undefined;
    if (dto.managementUnitId && !selected) throw new ForbiddenException('Phạm vi liên kết nằm ngoài quyền được cấp.');
    if (selected && (selected.complexCode !== enterprise.parentCode || selected.enterpriseCatalogId && selected.enterpriseCatalogId !== enterprise.id
      || selected.status !== 'ACTIVE' || !selected.enterpriseCatalogId && selected.level === 'OWNER' && selected.managementRegion)) {
      throw new BadRequestException('Chọn phạm vi cùng KLH chưa liên kết đơn vị khác; không chọn phạm vi khu vực.');
    }
    await this.assertManage(actor, enterprise.parentCode, selected ? selected.level === 'OWNER' ? selected.id : selected.parentId : undefined);
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM catalogs WHERE id = ${enterpriseId} FOR UPDATE`;
      const source = await tx.catalogItem.findUniqueOrThrow({ where: { id: enterpriseId } });
      if (source.status !== 'HOAT_DONG' || source.parentCode !== enterprise.parentCode) throw new ConflictException('Cơ cấu vừa thay đổi. Tải lại trước khi thiết lập.');
      if (dto.regionCatalogId) {
        const currentRegion = await tx.catalogItem.findUniqueOrThrow({ where: { id: dto.regionCatalogId } });
        if (currentRegion.status !== 'HOAT_DONG' || currentRegion.type !== 'REGION' || currentRegion.parentCode !== source.parentCode) {
          throw new ConflictException('Khu vực vừa thay đổi. Tải lại trước khi thiết lập.');
        }
      }
      const linked = await tx.driverManagementUnit.findUnique({ where: { enterpriseCatalogId: enterpriseId } });
      if (linked && linked.id !== dto.managementUnitId) throw new ConflictException('Đơn vị đã có phạm vi liên kết. Tải lại trước khi lưu.');
      let unit = linked;
      if (dto.managementUnitId) {
        await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${dto.managementUnitId} FOR UPDATE`;
        unit = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id: dto.managementUnitId } });
        if (unit.enterpriseCatalogId && unit.enterpriseCatalogId !== enterpriseId || unit.complexCode !== source.parentCode || unit.status !== 'ACTIVE') throw new ConflictException('Phạm vi vừa thay đổi. Tải lại trước khi lưu.');
        unit = await tx.driverManagementUnit.update({ where: { id: unit.id }, data: { enterpriseCatalogId: enterpriseId, regionCatalogId: dto.regionCatalogId } });
      } else {
        const siblings = await tx.driverManagementUnit.findMany({ where: { complexCode: source.parentCode },
          select: { code: true, name: true, complexCode: true, enterpriseCatalogId: true } });
        if (siblings.some(sibling => this.normalize(sibling.code) === this.normalize(source.code)
          || matchingMechanicalEnterprises(sibling, [source]).length)) {
          throw new ConflictException('Xí nghiệp đã có hồ sơ cơ giới cùng mã hoặc tên. Kiểm tra hồ sơ hiện có trước khi tạo.');
        }
        unit = await tx.driverManagementUnit.create({ data: { code: source.code, name: source.name, complexCode: source.parentCode,
          level: 'OWNER', unitType: 'XI_NGHIEP', enterpriseCatalogId: enterpriseId, regionCatalogId: dto.regionCatalogId } });
      }
      const currentMain = unit.mainDepotId;
      const mainDepotId = dto.mainDepotId ?? (currentMain && dto.depotIds.includes(currentMain) ? currentMain : undefined);
      await setUnitDepots(tx, unit.id, unit.complexCode, dto.depotIds, mainDepotId);
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.HTTP_REQUEST, actorId: actor.id,
        action: 'MECHANICAL_ENTERPRISE_CONFIGURE', reason: `Liên kết ${enterpriseId} với phạm vi ${unit.id}`,
        newValue: { enterpriseId, managementUnitId: unit.id, regionCatalogId: unit.regionCatalogId, depotIds: dto.depotIds } } });
      return tx.driverManagementUnit.findUniqueOrThrow({ where: { id: unit.id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async createUnit(dto: CreateDriverManagementUnitDto, actor: OperationalActor) {
    const complexCode = dto.complexCode.trim().toUpperCase();
    if (dto.regionCatalogId) {
      const region = await this.prisma.catalogItem.findUnique({ where: { id: dto.regionCatalogId } });
      if (!region || region.type !== 'REGION' || region.parentCode !== complexCode || region.status !== 'HOAT_DONG') throw new BadRequestException('Khu vực không hợp lệ trong KLH.');
    }
    const code = dto.code.trim().toUpperCase();
    let parent = null;
    if (dto.level === DriverManagementLevel.TEAM) {
      if (!dto.parentId) throw new BadRequestException('Đơn vị/Xí nghiệp phải trực thuộc một khu vực quản lý.');
      parent = await this.prisma.driverManagementUnit.findUnique({ where: { id: dto.parentId } });
      if (!parent || parent.level !== DriverManagementLevel.OWNER || parent.complexCode !== complexCode) throw new BadRequestException('Đơn vị chủ quản không hợp lệ hoặc không cùng KLH.');
    } else if (dto.parentId) throw new BadRequestException('Đơn vị chủ quản không được có đơn vị cha.');
    await this.assertManage(actor, complexCode, parent?.id);
    if (dto.managerName || dto.managerPhone) throw new BadRequestException('Tạo phạm vi và gắn bãi trước, sau đó chọn nhân viên phụ trách có sẵn.');
    const depotIds = dto.depotIds || (dto.mainDepotId ? [dto.mainDepotId] : []);
    if (!depotIds.length) throw new BadRequestException('Phạm vi phụ trách phải có ít nhất một bãi giữ xe.');
    if (await this.prisma.driverManagementUnit.findFirst({ where: { complexCode, code } })) throw new ConflictException('Mã đơn vị đã tồn tại trong KLH.');
    return this.prisma.$transaction(async tx => {
      const { depotIds: ignoredDepots, ...data } = dto;
      const created = await tx.driverManagementUnit.create({ data: { ...data, complexCode, code, name: dto.name.trim(), parentId: dto.parentId || null, mainDepotId: null, managerName: null, managerPhone: null } });
      await setUnitDepots(tx, created.id, complexCode, depotIds, dto.mainDepotId);
      return tx.driverManagementUnit.findUnique({ where: { id: created.id }, include: { parent: true, mainDepot: true, depots: { include: { depot: true } } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updateUnit(id: number, dto: UpdateDriverManagementUnitDto, actor: OperationalActor) {
    const unit = await this.prisma.driverManagementUnit.findUnique({ where: { id }, include: { parent: true } });
    if (!unit) throw new NotFoundException('Không tìm thấy phạm vi quản lý.');
    await this.assertManage(actor, unit.complexCode, unit.level === DriverManagementLevel.OWNER ? unit.id : unit.parentId || undefined);
    const { managerEmployeeId, expectedEmployeeId, replaceExisting, reason, depotIds, managerName, managerPhone, plannerEmployeeIds, expectedPlannerEmployeeIds, ...unitDto } = dto;
    const changingPerson = managerEmployeeId !== undefined || managerName === null && managerPhone === null;
    if (changingPerson || plannerEmployeeIds !== undefined) {
      if (Object.keys(unitDto).length || depotIds !== undefined) throw new BadRequestException('Thay người phụ trách không được đổi bãi hoặc thông tin đơn vị.');
      return this.prisma.$transaction(async tx => {
        if (plannerEmployeeIds !== undefined) await assertPlannerUnit(tx, plannerEmployeeIds, id, unit.complexCode);
        if (unit.enterpriseCatalogId && (managerEmployeeId != null || plannerEmployeeIds?.length)) {
          const source = await tx.catalogItem.findUnique({ where: { id: unit.enterpriseCatalogId } });
          if (!source || source.status !== 'HOAT_DONG' || source.parentCode !== unit.complexCode) throw new BadRequestException('Đơn vị công ty đã ngưng hoạt động hoặc đổi KLH; chỉ được ngưng phân công cũ.');
        }
        if (managerEmployeeId != null && (managerName !== undefined || managerPhone !== undefined)) {
          const employee = await tx.employeeRecord.findUnique({ where: { id: managerEmployeeId } });
          if (!employee || managerName !== undefined && this.normalize(managerName) !== this.normalize(employee.fullName)
            || managerPhone !== undefined && this.normalize(managerPhone) !== this.normalize(employee.phone)) throw new BadRequestException('Thông tin người phụ trách phải lấy từ hồ sơ nhân viên đã chọn.');
        }
        if (plannerEmployeeIds !== undefined) {
          await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${id} FOR UPDATE`;
          const currentUnit = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id }, include: { depots: { include: { depot: true } } } });
          if (currentUnit.status !== 'ACTIVE') throw new BadRequestException('Chọn đơn vị đang hoạt động để gắn nhân sự kế hoạch.');
          if (plannerEmployeeIds.length && !currentUnit.depots.some(link => link.depot.active)) throw new BadRequestException('Gắn bãi giữ xe trước khi phân công nhân sự kế hoạch.');
          const current = await tx.unitPersonnelAssignment.findMany({ where: { managementUnitId: id, kind: 'PLANNER', endedAt: null } });
          const expected = new Set(expectedPlannerEmployeeIds ?? []);
          if (!expectedPlannerEmployeeIds || expected.size !== current.length || current.some(row => !expected.has(row.employeeId))) {
            throw new ConflictException('Danh sách nhân sự kế hoạch vừa thay đổi. Làm mới trang trước khi lưu.');
          }
          const selected = await tx.employeeRecord.findMany({ where: { id: { in: plannerEmployeeIds }, complex: currentUnit.complexCode } });
          if (selected.length !== plannerEmployeeIds.length || selected.some(employee => !employed(employee.status) || employee.softwareRole !== 'A05')) {
            throw new BadRequestException('Chọn nhân sự Kế hoạch XN đang làm việc trong cùng Khu liên hợp.');
          }
          const removed = current.filter(row => !plannerEmployeeIds.includes(row.employeeId));
          const added = selected.filter(employee => !expected.has(employee.id));
          const now = new Date();
          if (removed.length) await tx.unitPersonnelAssignment.updateMany({ where: { id: { in: removed.map(row => row.id) } }, data: { endedAt: now } });
          if (added.length) await tx.unitPersonnelAssignment.createMany({ data: added.map(employee => ({
            managementUnitId: id, employeeId: employee.id, employeeCode: employee.empCode, employeeName: employee.fullName,
            employeePhone: employee.phone, position: employee.position, kind: 'PLANNER', startedAt: now, reason: reason || 'Phân công nhân sự kế hoạch',
          })) });
        }
        return changingPerson ? setUnitPersonnel(tx, id, managerEmployeeId ?? null, { replaceExisting, expectedEmployeeId, reason: reason || 'Thay đổi nhân sự phụ trách' }) : unit;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    }
    if (managerName !== undefined || managerPhone !== undefined) throw new BadRequestException('Chọn nhân viên bằng mã hồ sơ, không khai báo người phụ trách bằng tên hoặc SĐT.');
    if (unit.enterpriseCatalogId && dto.name && dto.name.trim() !== unit.name) throw new BadRequestException('Sửa tên Xí nghiệp/Đơn vị tại Cơ cấu công ty.');
    if (dto.regionCatalogId) {
      const region = await this.prisma.catalogItem.findUnique({ where: { id: dto.regionCatalogId } });
      if (!region || region.type !== 'REGION' || region.parentCode !== unit.complexCode || region.status !== 'HOAT_DONG') throw new BadRequestException('Khu vực không hợp lệ trong KLH.');
    }
    const code = dto.code?.trim().toUpperCase();
    if (code === '') throw new BadRequestException('Nhập mã phạm vi phụ trách.');
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${id} FOR UPDATE`;
      let regionCatalogId = dto.regionCatalogId;
      if (code !== undefined) {
        const current = await tx.driverManagementUnit.findUniqueOrThrow({ where: { id } });
        if (code !== current.code) {
          const duplicate = await tx.driverManagementUnit.findUnique({
            where: { complexCode_code: { complexCode: current.complexCode, code } },
          });
          if (duplicate && duplicate.id !== id) throw new ConflictException('Mã phạm vi đã tồn tại trong Khu liên hợp.');
          if (!regionCatalogId && !current.regionCatalogId) {
            const regions = await tx.catalogItem.findMany({
              where: { type: 'REGION', parentCode: current.complexCode, deletedUser: null },
            });
            const matches = regions.filter(region => matchesCatalogRegionOwner(current, region));
            if (matches.length === 1) regionCatalogId = matches[0].id;
          }
          await tx.operationalLocation.updateMany({
            where: { complexCode: current.complexCode, enterpriseCode: current.code },
            data: { enterpriseCode: code },
          });
        }
      }
      const updated = await tx.driverManagementUnit.update({ where: { id }, data: { ...unitDto, code, regionCatalogId, name: dto.name?.trim(), mainDepotId: undefined } });
      if (depotIds !== undefined) {
        const currentMain = updated.mainDepotId;
        const mainDepotId = dto.mainDepotId === undefined && currentMain && depotIds.includes(currentMain) ? currentMain : dto.mainDepotId;
        await setUnitDepots(tx, id, unit.complexCode, depotIds, mainDepotId);
      }
      else if (dto.mainDepotId !== undefined) {
        const links = await tx.managementUnitDepot.findMany({ where: { managementUnitId: id } });
        const linkedIds = links.length ? links.map(link => link.depotId) : updated.mainDepotId ? [updated.mainDepotId] : [];
        await setUnitDepots(tx, id, unit.complexCode, linkedIds, dto.mainDepotId);
      }
      return { ...updated, ...(await tx.driverManagementUnit.findUnique({ where: { id }, include: { parent: true, mainDepot: true, depots: { include: { depot: true } } } })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async personnelHistory(id: number, actor: OperationalActor) {
    const unit = await this.prisma.driverManagementUnit.findUnique({ where: { id } });
    if (!unit) throw new NotFoundException('Không tìm thấy phạm vi phụ trách.');
    await this.assertRead(actor, unit.complexCode, unit.level === 'OWNER' ? unit.id : unit.parentId, unit.id);
    return this.prisma.unitPersonnelAssignment.findMany({ where: { managementUnitId: id }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }] });
  }
  async deactivateUnit(id: number, actor: OperationalActor) {
    const unit = await this.prisma.driverManagementUnit.findUnique({ where: { id }, include: { children: { where: { status: DriverManagementUnitStatus.ACTIVE } } } });
    if (!unit) throw new NotFoundException('Không tìm thấy đơn vị quản lý tài xế.');
    await this.assertManage(actor, unit.complexCode, unit.level === DriverManagementLevel.OWNER ? unit.id : unit.parentId || undefined);
    if (unit.children.length) throw new ConflictException('Cần ngừng các Đơn vị/Xí nghiệp trực thuộc trước.');
    return this.prisma.driverManagementUnit.update({ where: { id }, data: { status: DriverManagementUnitStatus.INACTIVE } });
  }

  async deleteUnit(id: number, actor: OperationalActor) {
    return this.prisma.$transaction(async tx => {
      const unit = await tx.driverManagementUnit.findUnique({
        where: { id },
        include: {
          children: true,
          vehicles: true, implements: true, workOrders: true, managerAssignments: true, accessScopes: true,
          ownerAssignments: true,
          teamAssignments: true,
          _count: { select: { outgoingFleetTransfers: true, incomingFleetTransfers: true, personnelHistory: true, fleetDailyReports: true } },
        },
      });
      if (!unit) throw new NotFoundException('Không tìm thấy đơn vị quản lý tài xế.');
      await this.assertManage(actor, unit.complexCode, unit.level === DriverManagementLevel.OWNER ? unit.id : unit.parentId || undefined);
      const companyError = 'Không thể xóa đơn vị lấy từ Cơ cấu công ty.';
      if (unit.enterpriseCatalogId) throw new ConflictException(companyError);
      const enterprises = await tx.catalogItem.findMany({
        where: { type: 'ENTERPRISE', parentCode: unit.complexCode },
        select: { id: true, code: true, name: true, parentCode: true, metadataJson: true },
      });
      if (matchingMechanicalEnterprises(unit, enterprises.filter(item => !(item.metadataJson as Prisma.JsonObject)?.archivedSample)).length) {
        throw new ConflictException(companyError);
      }
      if (unit.children.length > 0) {
        throw new ConflictException('Không thể xóa khu vực còn Đơn vị/Xí nghiệp trực thuộc. Ngưng hoạt động để giữ lịch sử.');
      }
      if (unit.ownerAssignments.length > 0 || unit.teamAssignments.length > 0) {
        throw new ConflictException('Không thể xóa đơn vị đã có dữ liệu phân công tài xế. Vui lòng chuyển trạng thái sang "Không hoạt động".');
      }
      if (unit.vehicles.length || unit.implements.length || unit.workOrders.length || unit.managerAssignments.length || unit.accessScopes.length) throw new ConflictException('Phạm vi phụ trách đã có dữ liệu hoặc lịch sử. Hãy ngưng hoạt động.');
      if (unit._count?.outgoingFleetTransfers || unit._count?.incomingFleetTransfers || unit._count?.personnelHistory || unit._count?.fleetDailyReports) throw new ConflictException('Đơn vị có lịch sử giao nhận, nhân sự hoặc báo cáo ngày. Hãy ngưng hoạt động để giữ lịch sử.');
      return tx.driverManagementUnit.delete({ where: { id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async assignDriver(dto: AssignDriverManagementDto, actor: OperationalActor) {
    const owner = await this.prisma.driverManagementUnit.findUnique({ where: { id: dto.managementUnitId } });
    if (!owner || owner.level !== DriverManagementLevel.OWNER || owner.status !== DriverManagementUnitStatus.ACTIVE) {
      throw new BadRequestException('Đơn vị chủ quản không hợp lệ hoặc đã ngừng hoạt động.');
    }
    if (dto.teamUnitId) {
      const team = await this.prisma.driverManagementUnit.findUnique({ where: { id: dto.teamUnitId } });
      if (!team || team.level !== DriverManagementLevel.TEAM || team.parentId !== owner.id || team.status !== DriverManagementUnitStatus.ACTIVE) {
        throw new BadRequestException('Đơn vị không hợp lệ hoặc không thuộc khu vực đã chọn.');
      }
    }
    await this.assertManage(actor, owner.complexCode, owner.id, 'assign', dto.teamUnitId);
    const profile = await this.prisma.driverProfile.findUnique({ where: { userId: dto.driverId } });
    if (!profile) throw new NotFoundException('Không tìm thấy hồ sơ tài xế.');
    const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.driverManagementAssignment.updateMany({ where: { driverId: dto.driverId, effectiveTo: null }, data: { effectiveTo: effectiveFrom } });
      return tx.driverManagementAssignment.create({
        data: { driverId: dto.driverId, managementUnitId: owner.id, teamUnitId: dto.teamUnitId || null, effectiveFrom, reason: dto.reason?.trim() || null, assignedById: actor.id },
        include: { managementUnit: true, teamUnit: true, assignedBy: { select: { id: true, code: true, fullName: true } } },
      });
    });
  }

  async assignmentHistory(driverId: number, actor: OperationalActor) {
    const current = await this.prisma.driverManagementAssignment.findFirst({ where: { driverId }, include: { managementUnit: true }, orderBy: { effectiveFrom: 'desc' } });
    if (current) await this.assertRead(actor, current.managementUnit.complexCode, current.managementUnitId, current.teamUnitId);
    return this.prisma.driverManagementAssignment.findMany({ where: { driverId }, include: { managementUnit: true, teamUnit: true, assignedBy: { select: { id: true, code: true, fullName: true } } }, orderBy: { effectiveFrom: 'desc' } });
  }

  async listScopes(actor: OperationalActor) {
    const actorScopes = await this.scopes(actor);
    return this.prisma.driverManagementAccessScope.findMany({
      where: actorScopes ? { OR: actorScopes.map((scope) => ({ complexCode: scope.complexCode, managementUnitId: scope.managementUnitId })) } : {},
      include: { user: { select: { id: true, code: true, fullName: true, role: true } }, managementUnit: true, grantedBy: { select: { id: true, fullName: true } } },
      orderBy: [{ complexCode: 'asc' }, { userId: 'asc' }],
    });
  }

  async managerAssignments(filter: ManagerAssignmentFilterDto, actor: OperationalActor) {
    const allowedIds = await scopedManagementUnitIds(this.prisma, actor);
    if (filter.managementUnitId) await assertManagementUnitAccess(this.prisma, actor, filter.managementUnitId);
    const now = new Date();
    const assignments = await this.prisma.managementUnitManagerAssignment.findMany({
      where: {
        managementUnitId: filter.managementUnitId ?? (allowedIds ? { in: allowedIds } : undefined),
        managerUserId: filter.managerUserId,
        ...(filter.includeHistory ? {} : { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] }),
      },
      include: {
        managementUnit: true,
        manager: { select: { id: true, code: true, username: true, fullName: true, phone: true, role: true, isActive: true } },
        assignedBy: { select: { id: true, code: true, fullName: true } },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
    });
    const legacyIds = assignments.flatMap((item) => item.legacyCatalogId ? [item.legacyCatalogId] : []);
    if (!legacyIds.length) return assignments;

    const legacyCatalogs = await this.prisma.catalogItem.findMany({
      where: { id: { in: legacyIds } },
      select: { id: true, address: true },
    });
    const legacyById = new Map(legacyCatalogs.map((item) => [item.id, item]));
    return assignments.map((item) => ({
      ...item,
      legacyCatalog: item.legacyCatalogId ? legacyById.get(item.legacyCatalogId) ?? null : null,
    }));
  }

  async unresolvedManagers(actor: OperationalActor) {
    const allowedIds = await scopedManagementUnitIds(this.prisma, actor);
    const [legacy, linked, units] = await Promise.all([
      this.prisma.catalogItem.findMany({ where: { type: 'CG_MANAGER' }, orderBy: { code: 'asc' } }),
      this.prisma.managementUnitManagerAssignment.findMany({ where: { legacyCatalogId: { not: null } }, select: { legacyCatalogId: true } }),
      this.prisma.driverManagementUnit.findMany({ where: { level: DriverManagementLevel.OWNER, ...(allowedIds ? { id: { in: allowedIds } } : {}) } }),
    ]);
    const linkedIds = new Set(linked.flatMap((item) => item.legacyCatalogId ? [item.legacyCatalogId] : []));
    const normalize = (value?: string | null) => (value || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');
    return legacy.filter((item) => !linkedIds.has(item.id)).map((item) => {
      const matches = units.filter((unit) => normalize(unit.name) === normalize(item.parentName) || normalize(unit.code) === normalize(item.parentName));
      return { ...item, status: 'PENDING_LINK', suggestedManagementUnit: matches.length === 1 ? matches[0] : null };
    }).filter((item) => allowedIds === null || item.suggestedManagementUnit !== null);
  }

  async createManagerAssignment(dto: CreateManagerAssignmentDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ Quản trị hệ thống được phân công Đội trưởng cơ giới.');
    const start = new Date(dto.effectiveFrom);
    const end = dto.effectiveTo ? new Date(dto.effectiveTo) : null;
    if (end && end <= start) throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu.');
    const type = dto.managerType ?? ManagementUnitManagerType.PRIMARY;
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${dto.managementUnitId} FOR UPDATE`;
      const unit = await tx.driverManagementUnit.findUnique({ where: { id: dto.managementUnitId } });
      if (!unit || unit.status !== DriverManagementUnitStatus.ACTIVE) {
        throw new NotFoundException('Không tìm thấy Đội cơ giới đang hoạt động.');
      }
      const manager = await tx.user.findUnique({ where: { id: dto.managerUserId } });
      if (!manager || manager.role !== Role.FARM_MANAGER || !manager.isActive) {
        throw new BadRequestException('Đội trưởng phải là User FARM_MANAGER đang hoạt động.');
      }
      if (dto.legacyCatalogId) {
        const legacy = await tx.catalogItem.findUnique({ where: { id: dto.legacyCatalogId } });
        if (!legacy || legacy.type !== 'CG_MANAGER') throw new BadRequestException('Bản ghi quản lý cơ giới cũ không hợp lệ.');
        const used = await tx.managementUnitManagerAssignment.findFirst({ where: { legacyCatalogId: dto.legacyCatalogId } });
        if (used) throw new ConflictException('Bản ghi quản lý cơ giới cũ đã được liên kết.');
      }
      if (type === ManagementUnitManagerType.PRIMARY) {
        const conflict = await tx.managementUnitManagerAssignment.findFirst({
          where: {
            managementUnitId: dto.managementUnitId,
            managerType: ManagementUnitManagerType.PRIMARY,
            effectiveFrom: { lt: end ?? new Date('9999-12-31T23:59:59.999Z') },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }],
          },
        });
        if (conflict) throw new ConflictException('Đơn vị đã có Đội trưởng chính trong khoảng hiệu lực này.');
      }
      const assignment = await tx.managementUnitManagerAssignment.create({
        data: { managementUnitId: dto.managementUnitId, managerUserId: dto.managerUserId, managerType: type, effectiveFrom: start, effectiveTo: end, assignedById: actor.id, legacyCatalogId: dto.legacyCatalogId, reason: dto.reason?.trim() || null },
        include: { managementUnit: true, manager: { select: { id: true, code: true, username: true, fullName: true, phone: true, role: true, isActive: true } } },
      });
      const existingScope = await tx.driverManagementAccessScope.findFirst({ where: { userId: dto.managerUserId, complexCode: unit.complexCode, managementUnitId: unit.id } });
      if (existingScope) {
        await tx.driverManagementAccessScope.update({ where: { id: existingScope.id }, data: { canManageCatalog: true, canAssignDrivers: true } });
      } else {
        await tx.driverManagementAccessScope.create({ data: { userId: dto.managerUserId, complexCode: unit.complexCode, managementUnitId: unit.id, canManageCatalog: true, canAssignDrivers: true, isManagerProjection: true, grantedById: actor.id } });
      }
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.MANAGEMENT_UNIT_MANAGER_ASSIGNMENT, entityId: assignment.id, actorId: actor.id, action: 'CREATE', newValue: { managementUnitId: unit.id, managerUserId: dto.managerUserId, managerType: type, effectiveFrom: start.toISOString(), effectiveTo: end?.toISOString() }, reason: dto.reason } });
      return assignment;
    });
  }

  async endManagerAssignment(id: number, dto: EndManagerAssignmentDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ Quản trị hệ thống được kết thúc nhiệm kỳ Đội trưởng.');
    return this.prisma.$transaction(async (tx) => {
      const assignment = await tx.managementUnitManagerAssignment.findUnique({ where: { id }, include: { managementUnit: true } });
      if (!assignment) throw new NotFoundException('Không tìm thấy phân công Đội trưởng.');
      const end = dto.effectiveTo ? new Date(dto.effectiveTo) : new Date();
      if (end <= assignment.effectiveFrom) throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu.');
      const updated = await tx.managementUnitManagerAssignment.update({ where: { id }, data: { effectiveTo: end, reason: dto.reason?.trim() || assignment.reason } });
      const now = new Date();
      const remaining = await tx.managementUnitManagerAssignment.count({
        where: {
          managerUserId: assignment.managerUserId,
          managementUnitId: assignment.managementUnitId,
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        },
      });
      if (!remaining) await tx.driverManagementAccessScope.deleteMany({ where: { userId: assignment.managerUserId, managementUnitId: assignment.managementUnitId, isManagerProjection: true } });
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.MANAGEMENT_UNIT_MANAGER_ASSIGNMENT, entityId: id, actorId: actor.id, action: 'END', oldValue: { effectiveTo: assignment.effectiveTo?.toISOString() }, newValue: { effectiveTo: end.toISOString() }, reason: dto.reason } });
      return updated;
    });
  }

  async replaceManagerAssignment(id: number, dto: CreateManagerAssignmentDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ Quản trị hệ thống được thay đổi Đội trưởng.');
    const start = new Date(dto.effectiveFrom);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM management_unit_manager_assignments WHERE id = ${id} FOR UPDATE`;
      const previous = await tx.managementUnitManagerAssignment.findUnique({ where: { id }, include: { managementUnit: true } });
      if (!previous) throw new NotFoundException('Không tìm thấy nhiệm kỳ cần thay đổi.');
      if (previous.managementUnitId !== dto.managementUnitId) throw new BadRequestException('Thay người phụ trách không được đổi khu vực của nhiệm kỳ.');
      if (start <= previous.effectiveFrom) throw new BadRequestException('Nhiệm kỳ mới phải bắt đầu sau nhiệm kỳ cũ.');
      const manager = await tx.user.findUnique({ where: { id: dto.managerUserId } });
      if (!manager || manager.role !== Role.FARM_MANAGER || !manager.isActive) throw new BadRequestException('Đội trưởng phải là User FARM_MANAGER đang hoạt động.');
      if (dto.legacyCatalogId) {
        const used = await tx.managementUnitManagerAssignment.findFirst({ where: { legacyCatalogId: dto.legacyCatalogId, id: { not: id } } });
        if (used) throw new ConflictException('Bản ghi quản lý cơ giới cũ đã được liên kết.');
      }
      const replacementEnd = dto.effectiveTo ? new Date(dto.effectiveTo) : null;
      if (replacementEnd && replacementEnd <= start) throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu.');
      const replacementType = dto.managerType ?? previous.managerType;
      if (replacementType === ManagementUnitManagerType.PRIMARY) {
        const conflict = await tx.managementUnitManagerAssignment.findFirst({
          where: { id: { not: id }, managementUnitId: previous.managementUnitId, managerType: ManagementUnitManagerType.PRIMARY, effectiveFrom: { lt: replacementEnd ?? new Date('9999-12-31T23:59:59.999Z') }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }] },
        });
        if (conflict) throw new ConflictException('Đơn vị đã có Đội trưởng chính trong khoảng hiệu lực mới.');
      }
      await tx.managementUnitManagerAssignment.update({ where: { id }, data: { effectiveTo: start, reason: dto.reason?.trim() || previous.reason } });
      const replacement = await tx.managementUnitManagerAssignment.create({
        data: { managementUnitId: previous.managementUnitId, managerUserId: dto.managerUserId, managerType: replacementType, effectiveFrom: start, effectiveTo: replacementEnd, assignedById: actor.id, legacyCatalogId: dto.legacyCatalogId, reason: dto.reason?.trim() || null },
        include: { managementUnit: true, manager: { select: { id: true, code: true, username: true, fullName: true, phone: true, role: true, isActive: true } } },
      });
      const now = new Date();
      const oldRemaining = await tx.managementUnitManagerAssignment.count({
        where: {
          managerUserId: previous.managerUserId,
          managementUnitId: previous.managementUnitId,
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
        },
      });
      if (!oldRemaining) await tx.driverManagementAccessScope.deleteMany({ where: { userId: previous.managerUserId, managementUnitId: previous.managementUnitId, isManagerProjection: true } });
      const existingScope = await tx.driverManagementAccessScope.findFirst({ where: { userId: dto.managerUserId, complexCode: previous.managementUnit.complexCode, managementUnitId: previous.managementUnitId } });
      if (existingScope) await tx.driverManagementAccessScope.update({ where: { id: existingScope.id }, data: { canManageCatalog: true, canAssignDrivers: true } });
      else await tx.driverManagementAccessScope.create({ data: { userId: dto.managerUserId, complexCode: previous.managementUnit.complexCode, managementUnitId: previous.managementUnitId, canManageCatalog: true, canAssignDrivers: true, isManagerProjection: true, grantedById: actor.id } });
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.MANAGEMENT_UNIT_MANAGER_ASSIGNMENT, entityId: replacement.id, actorId: actor.id, action: 'REPLACE', oldValue: { assignmentId: previous.id, managerUserId: previous.managerUserId }, newValue: { assignmentId: replacement.id, managerUserId: replacement.managerUserId, effectiveFrom: start.toISOString() }, reason: dto.reason } });
      return replacement;
    });
  }

  async createScope(dto: CreateDriverManagementScopeDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ Quản trị hệ thống được cấp phạm vi quản lý ban đầu.');
    const user = await this.prisma.user.findUnique({ where: { id: dto.userId }, include: { permissionGroup: { select: { code: true } } } });
    if (!user || user.role !== Role.FARM_MANAGER) throw new BadRequestException('Chỉ có thể cấp phạm vi này cho Quản lý đơn vị.');
    if (user.permissionGroup?.code === IT_GROUP)
      throw new BadRequestException('Cập nhật KLH của CNTT trong Nhóm quyền hoặc Người dùng.');
    if (dto.managementUnitId) {
      const unit = await this.prisma.driverManagementUnit.findUnique({ where: { id: dto.managementUnitId } });
      if (!unit || unit.level !== DriverManagementLevel.OWNER || unit.complexCode !== dto.complexCode.trim().toUpperCase()) throw new BadRequestException('Đơn vị phạm vi không hợp lệ.');
    }
    const complexCode = dto.complexCode.trim().toUpperCase();
    const existing = await this.prisma.driverManagementAccessScope.findFirst({
      where: { userId: dto.userId, complexCode, managementUnitId: dto.managementUnitId || null },
    });
    if (existing) throw new ConflictException('Phạm vi quản lý này đã được cấp cho người dùng.');
    return this.prisma.driverManagementAccessScope.create({ data: { ...dto, complexCode, managementUnitId: dto.managementUnitId || null, canManageCatalog: dto.canManageCatalog ?? true, canAssignDrivers: dto.canAssignDrivers ?? true, grantedById: actor.id } });
  }

  async reconciliation(actor: OperationalActor) {
    const units = await this.findUnits({ status: DriverManagementUnitStatus.ACTIVE, level: DriverManagementLevel.OWNER }, actor);
    const actorScopes = await this.scopes(actor);
    const drivers = await this.prisma.user.findMany({
      where: { role: Role.DRIVER },
      select: { id: true, code: true, fullName: true, driverProfile: { select: { managementAssignments: { where: { effectiveTo: null }, include: { managementUnit: true, teamUnit: true }, take: 1 } } } },
      orderBy: { fullName: 'asc' },
    });
    const employees = await this.prisma.employeeRecord.findMany({ where: { empCode: { in: drivers.map((item) => item.code) } }, select: { empCode: true, complex: true, businessUnit: true, enterprise: true, farm: true, team: true } });
    const byCode = new Map(employees.map((item) => [item.empCode, item]));
    const driverRows = drivers.map((driver) => {
      const employee = byCode.get(driver.code) || null;
      const current = driver.driverProfile?.managementAssignments[0] || null;
      const candidates = [employee?.businessUnit, employee?.enterprise, employee?.farm].filter(Boolean).map((value) => this.normalize(value));
      const exact = units.filter((unit) => candidates.includes(this.normalize(unit.name)) || candidates.includes(this.normalize(unit.code)));
      const distinctLegacy = [...new Set(candidates)];
      return {
        driverId: driver.id, code: driver.code, fullName: driver.fullName, employee,
        currentAssignment: current,
        suggestedUnit: exact.length === 1 ? exact[0] : null,
        status: current ? 'APPROVED' : distinctLegacy.length > 1 || exact.length > 1 ? 'CONFLICT' : 'UNREVIEWED',
      };
    }).filter((row) => {
      if (!actorScopes) return true;
      if (row.currentAssignment) {
        return actorScopes.some((scope) => this.scopeMatches(scope, row.currentAssignment.managementUnit.complexCode, row.currentAssignment.managementUnitId));
      }
      const legacyComplex = row.employee?.complex?.trim().toUpperCase();
      return Boolean(legacyComplex && actorScopes.some((scope) => !scope.managementUnitId && scope.complexCode === legacyComplex));
    }).map((row) => ({ entityType: 'DRIVER', ...row }));

    if (actor.role !== Role.SUPER_ADMIN) return driverRows;
    const [vehicles, workOrders, legacyManagers] = await Promise.all([
      this.prisma.vehicle.findMany({ where: { managementUnitId: null }, select: { id: true, code: true, name: true, assignedUnitCode: true, complexCode: true }, orderBy: { code: 'asc' } }),
      this.prisma.operationalWorkOrder.findMany({
        where: { managementUnitId: null },
        select: {
          id: true, jobName: true, enterpriseCode: true, enterpriseName: true,
          vehicleAssignments: { where: { status: { in: ['ASSIGNED', 'ACCEPTED'] } }, select: { vehicle: { select: { id: true, code: true, managementUnitId: true } } } },
          driverAssignments: {
            where: { status: { in: ['ASSIGNED', 'ACCEPTED'] } },
            select: {
              driver: {
                select: {
                  userId: true,
                  user: { select: { code: true } },
                  managementAssignments: {
                    where: { effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }] },
                    select: { managementUnitId: true },
                    take: 1,
                  },
                },
              },
            },
          },
        },
        orderBy: { id: 'desc' },
      }),
      this.unresolvedManagers(actor),
    ]);
    return [
      ...driverRows,
      ...vehicles.map((vehicle) => ({ entityType: 'VEHICLE', vehicleId: vehicle.id, code: vehicle.code, name: vehicle.name, legacyUnit: vehicle.assignedUnitCode, complexCode: vehicle.complexCode, status: 'UNREVIEWED' })),
      ...workOrders.map((order) => {
        const vehicleUnitIds = [...new Set(order.vehicleAssignments.flatMap((item) => item.vehicle.managementUnitId ? [item.vehicle.managementUnitId] : []))];
        const driverUnitIds = [...new Set(order.driverAssignments.flatMap((item) => item.driver.managementAssignments.map((assignment) => assignment.managementUnitId)))];
        return { entityType: 'WORK_ORDER', workOrderId: order.id, jobName: order.jobName, enterpriseCode: order.enterpriseCode, enterpriseName: order.enterpriseName, vehicleUnitIds, driverUnitIds, status: vehicleUnitIds.length === 1 && driverUnitIds.length === 1 && vehicleUnitIds[0] !== driverUnitIds[0] ? 'CONFLICT' : 'UNREVIEWED' };
      }),
      ...legacyManagers.map((manager) => ({ entityType: 'CG_MANAGER', legacyCatalogId: manager.id, code: manager.code, name: manager.name, parentName: manager.parentName, suggestedManagementUnit: manager.suggestedManagementUnit, status: 'PENDING_LINK' })),
    ];
  }
}
