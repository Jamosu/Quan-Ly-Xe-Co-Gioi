import { NotFoundException } from '@nestjs/common';
import { Role, Prisma } from '@prisma/client';
import { matchesCatalogRegionOwner } from '../common/utils/catalog-region-owner';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { isArchivedSampleUnit } from '../common/utils/organization-sample-archive';
import { liquidatedVehicleWhere } from '../common/utils/vehicle-lifecycle';
import { matchingMechanicalEnterprises } from '../common/utils/mechanical-enterprise-matching';
import { employed } from '../common/utils/unit-personnel';
import { IT_GROUP } from './permission-catalog';

export async function loadUnitRegionScope(db: Prisma.TransactionClient, unitId: number) {
  const source = await db.driverManagementUnit.findUnique({
    where: { id: unitId },
    include: { responsibleEmployee: { select: { id: true, fullName: true, status: true } } },
  });
  if (!source || source.status !== 'ACTIVE' || isArchivedSampleUnit(source)) throw new NotFoundException('Không tìm thấy đơn vị đang hoạt động.');
  const person = source.responsibleEmployee;
  const empty = (message: string) => ({ complexCode: source.complexCode, person, account: null, units: [], selectedIds: [], message });
  if (!person || !employed(person.status)) return empty('Chọn người phụ trách đang làm việc trước khi cấp phạm vi dữ liệu.');

  const accounts = await db.user.findMany({
    where: { employeeRecordId: person.id, unit: source.complexCode, application: 'FLEET', role: Role.FARM_MANAGER,
      isActive: true, permissionGroup: { isActive: true, code: { notIn: ['A05', IT_GROUP] } } },
    select: {
      id: true, username: true, role: true, unit: true, permissionGroup: { select: { code: true } },
      driverManagementScopes: { select: { managementUnitId: true, complexCode: true, isManagerProjection: true, canManageCatalog: true, canAssignDrivers: true } },
    },
    take: 2,
  });
  if (accounts.length !== 1) return empty(accounts.length
    ? 'Có nhiều tài khoản Fleet phù hợp. Kiểm tra người dùng trong Phân quyền trước khi cập nhật.'
    : 'Người phụ trách chưa có tài khoản Fleet phù hợp để cấp phạm vi đơn vị.');

  const account = accounts[0];
  const [units, enterprises, regions, vehicleRegions] = await Promise.all([
    db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', complexCode: source.complexCode },
      select: { id: true, code: true, name: true, complexCode: true, parentId: true, level: true, unitType: true,
        enterpriseCatalogId: true, regionCatalogId: true, description: true } }),
    db.catalogItem.findMany({ where: { type: 'ENTERPRISE', parentCode: source.complexCode, deletedUser: null },
      select: { id: true, code: true, name: true, parentCode: true, description: true, status: true, metadataJson: true } }),
    db.catalogItem.findMany({ where: { type: 'REGION', status: 'HOAT_DONG', parentCode: source.complexCode, deletedUser: null },
      select: { id: true, code: true, name: true, metadataJson: true } }),
    db.vehicle.groupBy({ by: ['managementUnitId', 'regionCode'], where: {
      complexCode: source.complexCode, managementUnitId: { not: null }, regionCode: { notIn: ['', 'Loại biên'] },
      OR: [{ assignedUnitCode: null }, { NOT: liquidatedVehicleWhere }],
    }, _count: true }),
  ]);
  const activeRegions = regions.filter(region => !(region.metadataJson as Prisma.JsonObject | null)?.retiredBy);
  const regionOf = (unit: typeof units[number]) => activeRegions.find(region => matchesCatalogRegionOwner(unit, region));
  const regionRoots = new Set(units.filter(unit => unit.level === 'OWNER' && !unit.enterpriseCatalogId && regionOf(unit)).map(unit => unit.id));
  const matches = new Map<string, typeof units>();
  for (const unit of units) {
    if (regionRoots.has(unit.id) || isArchivedSampleUnit(unit)) continue;
    const candidates = matchingMechanicalEnterprises(unit, enterprises);
    if (candidates.length !== 1) continue;
    const id = candidates[0].id;
    matches.set(id, [...(matches.get(id) ?? []), unit]);
  }
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const inheritedRegion = (unit: typeof units[number]) => {
    const seen = new Set<number>();
    let candidate: typeof unit | undefined = unit;
    while (candidate && !seen.has(candidate.id)) {
      const region = regionOf(candidate);
      if (region) return region;
      seen.add(candidate.id);
      candidate = candidate.parentId == null ? undefined : byId.get(candidate.parentId);
    }
    const codes = vehicleRegions.filter(item => item.managementUnitId === unit.id).map(item => item.regionCode);
    const inferred = activeRegions.filter(region => codes.includes((region.metadataJson as Prisma.JsonObject | null)?.vehicleRegionCode as string ?? region.code));
    if (inferred.length === 1) return inferred[0];
  };
  const current = new Map(account.driverManagementScopes
    .filter(scope => scope.complexCode === source.complexCode && scope.managementUnitId != null)
    .map(scope => [scope.managementUnitId!, scope]));
  const effective = new Set(await scopedManagementUnitIds(db, {
    id: account.id, role: account.role, unit: account.unit,
    permissionGroup: account.permissionGroup && { ...account.permissionGroup, isActive: true, permissions: null },
  }));
  const unlinked: { id: string; code: string; name: string; regionId: string | null; regionName: string; locked: true; granted: false }[] = [];
  const choices = enterprises.flatMap(enterprise => {
    const metadata = enterprise.metadataJson as Prisma.JsonObject | null;
    if (enterprise.status !== 'HOAT_DONG' || metadata?.archivedSample || metadata?.retiredBy) return [];
    const candidates = matches.get(enterprise.id) ?? [];
    const unit = candidates.find(item => item.enterpriseCatalogId === enterprise.id)
      ?? (candidates.length === 1 ? candidates[0] : null);
    // An explicit null clears the region even when the legacy parent still exists.
    const assigned = metadata?.mechanicalWorkRegionId;
    const region = assigned !== undefined ? activeRegions.find(item => item.id === assigned)
      : (unit && inheritedRegion(unit)) ?? activeRegions.find(item => item.code === enterprise.description?.trim());
    const code = typeof metadata?.displayCode === 'string' && metadata.displayCode || enterprise.code;
    const details = { code, name: enterprise.name, regionId: region?.id ?? null, regionName: region?.name ?? 'Chưa gắn khu vực' };
    if (!unit) {
      unlinked.push({ ...details, id: enterprise.id, locked: true, granted: false });
      return [];
    }
    const grant = current.get(unit.id);
    const locked = grant ? grant.isManagerProjection || grant.canManageCatalog || grant.canAssignDrivers : effective.has(unit.id);
    return [{ ...details, id: unit.id, locked, granted: effective.has(unit.id) }];
  });
  return {
    complexCode: source.complexCode, person, account: { id: account.id, username: account.username },
    units: choices, unlinked, selectedIds: choices.filter(unit => !unit.locked && current.has(unit.id)).map(unit => unit.id), message: '',
  };
}
