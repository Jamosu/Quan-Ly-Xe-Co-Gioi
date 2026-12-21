import { scopedManagementUnitIds } from '../common/utils/unit-operations-scope';
import { assertWorkLocationUnit, canUseWorkLocation, proposeWorkLocation, requireWorkLocationPermission, workLocationConflict, workLocationScope } from './work-locations';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OperationalLocationType, Prisma, Role, Unit } from '@prisma/client';
import { OperationalActor, scopedUnit } from '../common/utils/operational-access';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOperationalLocationDto, UpdateOperationalLocationDto } from './dto/operational-location.dto';
import { headerViewScope } from '../common/utils/header-view-scope';
import { IT_GROUP, TCG_UNIT_GROUP, WORKSITES } from '../permissions/permission-catalog';
import { entryComplexes } from '../permissions/entry-scope';
import { matchesCatalogRegionOwner } from '../common/utils/catalog-region-owner';

const worksiteUnitSelect = {
  id: true, code: true, name: true, complexCode: true, level: true, unitType: true,
  status: true, parentId: true, enterpriseCatalogId: true, regionCatalogId: true,
} satisfies Prisma.DriverManagementUnitSelect;
const unitEditor = (actor: OperationalActor) => actor.role !== Role.SUPER_ADMIN && ['A02','A03','A04',IT_GROUP].includes(actor.permissionGroup?.code || '');
const isScopedWorksiteHead = (actor: OperationalActor) => actor.role !== Role.SUPER_ADMIN && actor.permissionGroup?.code === TCG_UNIT_GROUP;

async function worksiteRegions(db: Prisma.TransactionClient, complexes: string[]) {
  const [units, regions] = await headerViewScope.exit(() => Promise.all([
    db.driverManagementUnit.findMany({ where: { complexCode: { in: complexes }, status: 'ACTIVE' }, select: worksiteUnitSelect }),
    db.catalogItem.findMany({
      where: { type: 'REGION', status: 'HOAT_DONG', deletedUser: null, parentCode: { in: complexes } },
      select: { id: true, code: true, name: true, parentCode: true, metadataJson: true },
    }),
  ]));
  const byId = new Map(units.map(unit => [unit.id, unit]));
  return (id: number) => {
    const unit = byId.get(id);
    const visited = new Set<number>();
    let current = unit;
    while (current && current.complexCode === unit?.complexCode && !visited.has(current.id)) {
      const ancestor = current;
      const region = regions.find(row => row.parentCode === ancestor.complexCode &&
        (ancestor.regionCatalogId ? ancestor.regionCatalogId === row.id :
          ancestor.level === 'OWNER' && !ancestor.enterpriseCatalogId && matchesCatalogRegionOwner(ancestor, row)));
      if (region) return { code: region.code, name: region.name };
      visited.add(ancestor.id);
      current = ancestor.parentId ? byId.get(ancestor.parentId) : undefined;
    }
    return null;
  };
}

@Injectable()
export class OperationalLocationsService {
  constructor(private readonly prisma: PrismaService) {}

  private unitScope(actor: OperationalActor) {
    return unitEditor(actor) ? scopedManagementUnitIds(this.prisma, actor) : workLocationScope(this.prisma, actor);
  }

  private async checkUnit(actor: OperationalActor, id: number) {
    if (unitEditor(actor) && !(await this.unitScope(actor))?.includes(id))
      throw new ForbiddenException('Đơn vị ngoài phạm vi được giao.');
  }

  // Older depots can be linked through management_unit_depots without an enterprise code.
  private async depotScope(actor: OperationalActor): Promise<Prisma.OperationalLocationWhereInput> {
    const ids = await this.unitScope(actor) ?? [];
    const allowed = { in: ids };
    const named = await this.visibleUnits(actor);
    return {
      OR: [named, { enterpriseCode: null, unitDepots: { some: { managementUnitId: allowed } } }],
      unitDepots: { none: { managementUnitId: { notIn: ids } } },
      managementUnits: { none: { id: { notIn: ids } } },
    };
  }

  private async assertWriteScope(actor: OperationalActor, location: { type: OperationalLocationType; complexCode?: string | null; enterpriseCode?: string | null; unit?: string | null; id?: number }) {
    if (unitEditor(actor)) {
      if (location.type !== 'DEPOT') throw new ForbiddenException('Chỉ được thay đổi bãi xe.');
      if (location.id && !await this.prisma.operationalLocation.findFirst({
        where: { id: location.id, type: 'DEPOT', ...await this.depotScope(actor) }, select: { id: true },
      })) throw new ForbiddenException('Bãi xe nằm ngoài phạm vi hoặc đang dùng chung với đơn vị khác.');
      if (!location.id || location.enterpriseCode) {
        const unit = await this.siteUnit(location.complexCode, location.enterpriseCode);
        await this.checkUnit(actor, unit.id);
      }
      return;
    }
    const complexCode = location.complexCode || location.unit;
    if (actor.role === Role.SUPER_ADMIN) return;
    if (!complexCode || !await this.prisma.driverManagementAccessScope.findFirst({ where: { userId: actor.id, complexCode, managementUnitId: null, isManagerProjection: false } })) throw new ForbiddenException('Bãi nằm ngoài KLH được cấp.');
  }

  private async assertCanDeactivate(tx: Prisma.TransactionClient, id: number) {
    const links = await tx.managementUnitDepot.findMany({ where: { depotId: id }, orderBy: { managementUnitId: 'asc' } });
    for (const link of links) await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${link.managementUnitId} FOR UPDATE`;
    const linkedUnits = await tx.driverManagementUnit.findMany({ where: { status: 'ACTIVE', depots: { some: { depotId: id } } }, include: { depots: { include: { depot: true } } } });
    if (linkedUnits.some(unit => !unit.depots.some(link => link.depotId !== id && link.depot.active))) throw new ConflictException('Đây là bãi hoạt động cuối cùng của một phạm vi. Gắn bãi khác trước khi ngưng.');
    if (linkedUnits.some(unit => unit.mainDepotId === id)) throw new ConflictException('Chọn bãi chính khác cho phạm vi trước khi ngưng bãi chính hiện tại.');
  }

  async worksiteUnits(actor: OperationalActor) {
    requireWorkLocationPermission(actor, WORKSITES, 'view');
    const scope = await this.unitScope(actor);
    const units = await headerViewScope.exit(() => this.prisma.driverManagementUnit.findMany({
      where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) },
      select: worksiteUnitSelect,
      orderBy: [{ complexCode: 'asc' }, { name: 'asc' }],
    }));
    if (!unitEditor(actor) || !units.length) return units;
    const [regionOf, assigned] = await Promise.all([
      worksiteRegions(this.prisma, [...new Set(units.map(unit => unit.complexCode))]),
      isScopedWorksiteHead(actor) ? units.map(unit => ({ managementUnitId: unit.id, complexCode: unit.complexCode })) : headerViewScope.exit(() => this.prisma.driverManagementAccessScope.findMany({
        where: { userId: actor.id, isManagerProjection: false }, select: { managementUnitId: true, complexCode: true },
      })),
    ]);
    return units.map(unit => ({
      ...unit, managementRegion: regionOf(unit.id) ?? undefined,
      assignedToAccount: assigned.some(row => row.managementUnitId === unit.id && row.complexCode === unit.complexCode),
    }));
  }

  async worksites(actor: OperationalActor) {
    requireWorkLocationPermission(actor, WORKSITES, 'view');
    const scope = await this.visibleWorksites(actor);
    return headerViewScope.exit(() => this.prisma.operationalLocation.findMany({
      where: { type: 'WORKSITE', ...scope }, orderBy: { name: 'asc' },
    }));
  }

  private async visibleWorksites(actor: OperationalActor): Promise<Prisma.OperationalLocationWhereInput> {
    if (!canUseWorkLocation(actor, WORKSITES, 'view')) return { OR: [] };
    return this.visibleUnits(actor);
  }

  private async visibleUnits(actor: OperationalActor): Promise<Prisma.OperationalLocationWhereInput> {
    const scope = await this.unitScope(actor);
    if (!scope) return {};
    const units = await headerViewScope.exit(() => this.prisma.driverManagementUnit.findMany({
      where: { id: { in: scope }, status: 'ACTIVE' }, select: { complexCode: true, code: true },
    }));
    return { OR: units.map(unit => ({ complexCode: unit.complexCode, enterpriseCode: unit.code })) };
  }

  async findAll(query: { type?: OperationalLocationType; unit?: Unit; complexCode?: string; enterpriseCode?: string; farmCode?: string; search?: string; active?: boolean }, actor: OperationalActor) {
    if (query.type === 'WORKSITE') {
      const scope = await this.visibleWorksites(actor);
      return this.prisma.operationalLocation.findMany({ where: { type: 'WORKSITE', ...scope, complexCode: query.complexCode, enterpriseCode: query.enterpriseCode, farmCode: query.farmCode, active: query.active,
        ...(query.search ? { AND: [{ OR: [{ code: { contains: query.search } }, { name: { contains: query.search } }, { address: { contains: query.search } }] }] } : {}) }, orderBy: { name: 'asc' } });
    }
    const depotScope = actor.permissionGroup?.code !== IT_GROUP && unitEditor(actor) && (!query.type || query.type === 'DEPOT') ? await this.depotScope(actor) : undefined;
    const itDepots = actor.permissionGroup?.code === IT_GROUP
      ? await entryComplexes(this.prisma, actor) : undefined;
    const unit = itDepots || depotScope || actor?.role === Role.SUPER_ADMIN ? query.unit : scopedUnit(actor, query.unit);
    const worksiteScope = !query.type ? await this.visibleWorksites(actor) : undefined;
    const where: Prisma.OperationalLocationWhereInput = {
      ...(depotScope ? query.type ? depotScope : { OR: [{ type: { not: 'DEPOT' } }, depotScope] } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.active !== undefined ? { active: query.active } : {}),
      ...(query.complexCode ? { complexCode: query.complexCode } : {}),
      ...(query.enterpriseCode ? { enterpriseCode: query.enterpriseCode } : {}),
      ...(query.farmCode ? { farmCode: query.farmCode } : {}),
      ...((itDepots || unit || query.search || worksiteScope) ? { AND: [
        ...(itDepots ? [{ complexCode: { in: itDepots } }] : []),
        ...(unit ? [{ OR: [{ unit }, { unit: null }] }] : []),
        ...(query.search ? [{ OR: [{ code: { contains: query.search } }, { name: { contains: query.search } }, { address: { contains: query.search } }] }] : []),
        ...(worksiteScope ? [{ OR: [{ type: { not: 'WORKSITE' as const } }, { type: 'WORKSITE' as const, ...worksiteScope }] }] : []),
      ] } : {}),
    };
    if (depotScope && query.type === 'DEPOT') {
      const depots = await this.prisma.operationalLocation.findMany({ where, orderBy: { name: 'asc' },
        include: { unitDepots: { select: { managementUnit: { select: { code: true, complexCode: true, status: true } } } } } });
      return depots.map(({ unitDepots, ...row }) => {
        const linked = unitDepots.filter(link => link.managementUnit.status === 'ACTIVE' && link.managementUnit.complexCode === row.complexCode);
        return { ...row, enterpriseCode: row.enterpriseCode ?? (linked.length === 1 ? linked[0].managementUnit.code : null) };
      });
    }
    return this.prisma.operationalLocation.findMany({ where, orderBy: [{ type: 'asc' }, { name: 'asc' }] });
  }

  async create(dto: CreateOperationalLocationDto, actor: OperationalActor) {
    if (dto.type === 'WORKSITE') return this.createWorksite(dto, actor);

    await this.assertWriteScope(actor, dto);
    const unit = unitEditor(actor) ? dto.complexCode : scopedUnit(actor, dto.unit) ?? dto.unit;
    const existing = await this.prisma.operationalLocation.findUnique({ where: { code: dto.code.trim() } });
    if (existing) throw new ConflictException(`Mã vị trí ${dto.code} đã tồn tại.`);
    return this.prisma.operationalLocation.create({ data: { ...dto, code: dto.code.trim(), name: dto.name.trim(), unit } });
  }

  async createWorksite(dto: CreateOperationalLocationDto, actor: OperationalActor) {
    requireWorkLocationPermission(actor, WORKSITES, 'create');
    if (dto.type !== 'WORKSITE') throw new BadRequestException('Chọn loại Vị trí làm việc.');
    const unit = await this.siteUnit(dto.complexCode, dto.enterpriseCode);
    await this.checkUnit(actor, unit.id);
    return this.prisma.$transaction(async tx => {
      const regionName = isScopedWorksiteHead(actor) && dto.complexCode
        ? (await worksiteRegions(tx, [dto.complexCode]))(unit.id)?.code
        : dto.regionName;
      if (unitEditor(actor)) {
        if (!dto.code.trim() || !dto.name.trim()) throw new BadRequestException('Nhập mã và tên vị trí làm việc.');
        return tx.operationalLocation.create({ data: { ...dto, name: dto.name.trim(), code: dto.code.trim(), unit: dto.complexCode, regionName } });
      }
      return proposeWorkLocation(tx, { managementUnitId: unit.id, name: dto.name, code: dto.code, regionName, address: dto.address, lat: dto.lat, lng: dto.lng, geofenceRadiusM: dto.geofenceRadiusM }, actor, 'Vị trí làm việc');
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(workLocationConflict);
  }

  private async siteUnit(complexCode?: string | null, code?: string | null) {
    if (!complexCode || !code) throw new BadRequestException('Chọn đơn vị của vị trí làm việc.');
    const units = await this.prisma.driverManagementUnit.findMany({ where: { code, complexCode, status: 'ACTIVE' }, select: { id: true }, take: 2 });
    if (units.length !== 1) throw new BadRequestException('Đơn vị của vị trí làm việc không hợp lệ.');
    return units[0];
  }

  async updateWorksite(id: number, dto: UpdateOperationalLocationDto, actor: OperationalActor) {
    requireWorkLocationPermission(actor, WORKSITES, 'edit');
    const current = await this.prisma.operationalLocation.findFirst({ where: { id, type: 'WORKSITE' } });
    if (!current) throw new NotFoundException('Không tìm thấy vị trí làm việc.');
    const unit = await this.siteUnit(current.complexCode, current.enterpriseCode);
    await this.checkUnit(actor, unit.id);
    await assertWorkLocationUnit(this.prisma, actor, unit.id);
    if ((dto.complexCode !== undefined && dto.complexCode !== current.complexCode) || (dto.enterpriseCode !== undefined && dto.enterpriseCode !== current.enterpriseCode) ||
      (dto.type !== undefined && dto.type !== 'WORKSITE')) throw new BadRequestException('Giữ nguyên đơn vị và loại của vị trí làm việc.');
    const { type, unit: _unit, complexCode, enterpriseCode, ...changes } = dto;
    const code = dto.code?.trim();
    if (code === '') throw new BadRequestException('Nhập mã vị trí.');
    return this.prisma.operationalLocation.update({ where: { id, type: 'WORKSITE', updatedAt: current.updatedAt }, data: { ...changes, code } }).catch(workLocationConflict);
  }

  async update(id: number, dto: UpdateOperationalLocationDto, actor: OperationalActor) {
    const current = await this.prisma.operationalLocation.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`Không tìm thấy vị trí #${id}.`);
    if (current.type === 'WORKSITE') return this.updateWorksite(id, dto, actor);
    if (dto.type === 'WORKSITE') throw new BadRequestException('Tạo đề xuất riêng cho vị trí làm việc.');
    await this.assertWriteScope(actor, current);
    await this.assertWriteScope(actor, { ...current, ...dto, id: undefined });
    const unit = unitEditor(actor) ? dto.complexCode ?? current.complexCode : dto.unit !== undefined ? (scopedUnit(actor, dto.unit) ?? dto.unit) : current.unit;
    return this.prisma.$transaction(async tx => {
      if (dto.active === false) await this.assertCanDeactivate(tx, id);
      if ((dto.complexCode !== undefined && dto.complexCode !== current.complexCode || dto.type !== undefined && dto.type !== current.type ||
        unitEditor(actor) && !!current.enterpriseCode && dto.enterpriseCode !== undefined && dto.enterpriseCode !== current.enterpriseCode)
        && await tx.managementUnitDepot.count({ where: { depotId: id } })) throw new ConflictException('Bãi đang gắn với phạm vi; không được đổi KLH hoặc loại vị trí.');
      const code = dto.code?.trim();
      if (code === '') throw new BadRequestException('Nhập mã bãi.');
      return tx.operationalLocation.update({ where: { id, updatedAt: current.updatedAt }, data: { ...dto, code, unit } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(workLocationConflict);
  }

  async remove(id: number, actor: OperationalActor, worksite = false) {
    const item = await this.prisma.operationalLocation.findUnique({ where: { id }, include: { _count: true } });
    if (!item) throw new NotFoundException('Không tìm thấy nơi tập kết.');
    if (worksite !== (item.type === 'WORKSITE')) throw new ForbiddenException('Loại địa điểm không đúng.');
    if (worksite) {
      requireWorkLocationPermission(actor, WORKSITES, 'delete');
      const unit = await this.siteUnit(item.complexCode, item.enterpriseCode);
      await this.checkUnit(actor, unit.id);
      await assertWorkLocationUnit(this.prisma, actor, unit.id);
    } else await this.assertWriteScope(actor, item);
    if (Object.values(item._count).some((count) => count > 0)) throw new ConflictException('Nơi tập kết đang có dữ liệu tham chiếu. Hãy ngưng hoạt động.');
    try { return await this.prisma.operationalLocation.delete({ where: { id, updatedAt: item.updatedAt } }); }
    catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw new ConflictException('Nơi tập kết đang được sử dụng. Hãy ngưng hoạt động.'); throw error; }
  }

  async deactivate(id: number, actor?: OperationalActor) {
    const current = await this.prisma.operationalLocation.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`Không tìm thấy vị trí #${id}.`);
    if (current.type === 'WORKSITE' && actor) return this.updateWorksite(id, { active: false }, actor);
    if (actor) await this.assertWriteScope(actor, current);
    return this.prisma.$transaction(async tx => {
      await this.assertCanDeactivate(tx, id);
      return tx.operationalLocation.update({ where: { id, updatedAt: current.updatedAt }, data: { active: false } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
