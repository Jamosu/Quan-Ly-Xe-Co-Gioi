import { AsyncLocalStorage } from 'async_hooks';
import { Prisma, PrismaClient } from '@prisma/client';
import { organizationCatalogSelect, organizationCatalogTree, organizationCatalogTypes } from './organization-catalog-tree';
import { matchesCatalogRegionOwner } from './catalog-region-owner';

interface HeaderViewScope {
  complexCode?: string;
  regionCode?: string;
  unitId?: number;
  references?: Promise<{ unitIds: number[]; unitNames: string[]; unitCodes: string[]; regionNames: string[]; catalogIds: string[] }>;
}

// A display filter intersects existing service permissions; it never changes the actor or writes.
export const headerViewScope = new AsyncLocalStorage<HeaderViewScope>();
const scopedCatalogTypes = ['COMPLEX', 'REGION', 'DEPARTMENT', 'ENTERPRISE', 'FARM', 'TEAM', 'PLOT', 'LAND_PARCEL'];
const models = new Map(Prisma.dmmf.datamodel.models.map(model => [model.name, model]));

async function references(db: PrismaClient, scope: HeaderViewScope) {
  return scope.references ??= headerViewScope.exit(async () => {
    const [units, catalogs] = await Promise.all([
      db.driverManagementUnit.findMany({ where: scope.complexCode ? { complexCode: scope.complexCode } : {}, select: { id: true, parentId: true, code: true, name: true, complexCode: true, enterpriseCatalogId: true, regionCatalogId: true } }),
      db.catalogItem.findMany({ where: { type: { in: scopedCatalogTypes as Prisma.EnumCatalogTypeFilter['in'] } }, select: organizationCatalogSelect }),
    ]);
    const regions = catalogs.filter(row => row.type === 'REGION' && (!scope.complexCode || row.parentCode === scope.complexCode) &&
      [row.code, (row.metadataJson as { vehicleRegionCode?: string } | null)?.vehicleRegionCode].includes(scope.regionCode));
    const regionNames = regions.flatMap(row => [row.code, row.name, String((row.metadataJson as { vehicleRegionCode?: string } | null)?.vehicleRegionCode || row.code)]);
    const regionOf = (unit: typeof units[number]) => catalogs.find(region =>
      region.type === 'REGION' && region.parentCode === unit.complexCode && matchesCatalogRegionOwner(unit, region));
    const roots = units.filter(unit => regions.some(region => region.id === regionOf(unit)?.id));
    const ids = new Set(roots.map(row => row.id));
    for (let previous = -1; previous !== ids.size;) {
      previous = ids.size;
      units.filter(row => row.parentId != null && ids.has(row.parentId)).forEach(row => ids.add(row.id));
    }
    if (scope.regionCode) {
      const vehicleUnits = await db.vehicle.findMany({ where: { ...(scope.complexCode ? { complexCode: scope.complexCode } : {}), regionCode: scope.regionCode, managementUnitId: { not: null } }, select: { managementUnitId: true } });
      // Only use vehicle evidence when the unit has no declared regional ancestor.
      for (const row of vehicleUnits) {
        let unit = units.find(unit => unit.id === row.managementUnitId);
        const visited = new Set<number>();
        let declared = false;
        while (unit && !visited.has(unit.id)) {
          visited.add(unit.id);
          if (regionOf(unit)) { declared = true; break; }
          unit = units.find(parent => parent.id === unit!.parentId);
        }
        if (!declared) ids.add(row.managementUnitId!);
      }
    }
    let selectedUnits = scope.regionCode ? units.filter(row => ids.has(row.id)) : units;
    if (scope.unitId) {
      const selectedId = scope.unitId;
      const descendants = new Set(units.filter(row => row.id === selectedId).map(row => row.id));
      for (let previous = -1; previous !== descendants.size;) {
        previous = descendants.size;
        units.filter(row => row.parentId != null && descendants.has(row.parentId)).forEach(row => descendants.add(row.id));
      }
      selectedUnits = selectedUnits.filter(row => descendants.has(row.id));
    }
    const selectedCodes = new Set(scope.unitId ? selectedUnits.map(row => row.code) : scope.regionCode ? regions.map(row => row.code) : scope.complexCode ? [scope.complexCode] : []);
    const tree = organizationCatalogTree(catalogs.filter(row => organizationCatalogTypes.some(type => type === row.type)));
    const broadComplexes = !scope.unitId && !scope.regionCode && scope.complexCode ? [scope.complexCode] : [];
    const catalogIds = tree.branchIds(units, selectedUnits.map(row => row.id), broadComplexes);
    const nonOrganization = catalogs.filter(row => !organizationCatalogTypes.some(type => type === row.type));
    for (let previous = -1; previous !== selectedCodes.size;) {
      previous = selectedCodes.size;
      for (const row of nonOrganization) if (selectedCodes.has(row.code) || row.parentCode && selectedCodes.has(row.parentCode)) {
        selectedCodes.add(row.code); catalogIds.add(row.id);
      }
    }
    if (scope.unitId) {
      for (const selected of selectedUnits) {
        let ancestor: typeof selected | undefined = selected;
        const visited = new Set<number>();
        while (ancestor && !visited.has(ancestor.id)) {
          visited.add(ancestor.id);
          const region = regionOf(ancestor);
          if (region) { catalogIds.add(region.id); break; }
          ancestor = units.find(row => row.id === ancestor!.parentId);
        }
      }
    }
    return { unitIds: selectedUnits.map(row => row.id), unitNames: selectedUnits.map(row => row.name), unitCodes: selectedUnits.map(row => row.code), regionNames, catalogIds: [...catalogIds] };
  });
}

export async function headerScopeWhere(db: PrismaClient, model: string, scope: HeaderViewScope): Promise<Record<string, unknown> | undefined> {
  const { complexCode, regionCode } = scope;
  const narrowUnit = !!(scope.unitId);
  const unitFilter = !!regionCode || narrowUnit;
  if (!complexCode && !unitFilter) return;
  const unit = { ...(complexCode ? { complexCode } : {}), ...(unitFilter ? { id: { in: (await references(db, scope)).unitIds } } : {}) };
  const vehicle = { ...(complexCode ? { complexCode } : {}), ...(regionCode ? { regionCode } : {}) };
  if (narrowUnit) Object.assign(vehicle, { managementUnitId: { in: (await references(db, scope)).unitIds } });
  const byUnitCode = complexCode ? { unit: complexCode } : {};
  const implement = { ...byUnitCode, ...(regionCode ? { currentVehicle: { regionCode } } : {}), ...(narrowUnit ? { managementUnitId: { in: (await references(db, scope)).unitIds } } : {}) };
  if (model === 'Vehicle') return vehicle;
  if (model === 'AgriculturalImplement') return implement;
  if (model === 'DriverManagementUnit') return unit;
  if (model === 'AlertEvent') {
    const assetScope = unitFilter
      ? [{ vehicle: { managementUnit: unit } }, { implement: { managementUnit: unit } }]
      : [{ complexCode }, { vehicle: { complexCode } }, { implement: { unit: complexCode } }];
    return { OR: [{ managementUnit: unit }, { managementUnitId: null, OR: assetScope }] };
  }
  if (model === 'CatalogItem') {
    const refs = await references(db, scope);
    return { OR: [{ type: { notIn: scopedCatalogTypes } },
      { type: { in: scopedCatalogTypes }, id: { in: refs.catalogIds } }] };
  }
  if (model === 'EmployeeRecord' || model === 'PersonnelRecord') {
    const names = unitFilter ? (await references(db, scope)).unitNames : [];
    return { ...(complexCode ? { complex: complexCode } : {}), ...(unitFilter ? { OR: [
      ...(model === 'EmployeeRecord' ? [{ responsibleUnits: { some: unit } }] : []),
      ...['enterprise', 'team', 'businessUnit'].filter(field => models.get(model)?.fields.some(f => f.name === field)).map(field => ({ [field]: { in: names } })),
    ] } : {}) };
  }
  if (model === 'User') return { ...byUnitCode, ...(unitFilter ? { employeeRecord: await headerScopeWhere(db, 'EmployeeRecord', scope) } : {}) };
  if (model === 'OperationalLocation') return { ...(complexCode ? { complexCode } : {}), ...(unitFilter ? { OR: [...(!narrowUnit ? [{ regionName: { in: (await references(db, scope)).regionNames } }] : []), { unitDepots: { some: { managementUnit: unit } } }] } : {}) };
  if (model === 'FleetTransfer' || model === 'FleetBorrowing') return { OR: [{ fromUnit: unit }, { toUnit: unit }] };
  // Permission definitions and assignment grants stay complete when editing account access.
  if (['DriverManagementAccessScope', 'ManagementUnitManagerAssignment', 'UnitPersonnelAssignment', 'ManagementUnitDepot'].includes(model)) return;
  const fields = models.get(model)?.fields || [];
  if (fields.some(field => field.name === 'managementUnit' && field.kind === 'object')) return { managementUnit: unit };
  if (fields.some(field => field.name === 'complexCode')) return { ...(complexCode ? { complexCode } : {}), ...(unitFilter && fields.some(field => field.name === 'enterpriseCode') ? { enterpriseCode: { in: (await references(db, scope)).unitCodes } } : {}) };
  const assets = ['vehicle', 'implement'].filter(name => fields.some(field => field.name === name && field.kind === 'object'));
  if (assets.length) return { OR: assets.map(name => ({ [name]: name === 'vehicle' ? vehicle : implement })) };
  if (fields.some(field => field.name === 'workOrder' && field.type === 'OperationalWorkOrder')) return { workOrder: { managementUnit: unit } };
  if (model === 'FleetWorkSchedule') return { assignment: { managementUnit: unit } };
  if (model === 'GpsGeofence') return { vehicles: { some: { vehicle } } };
  if (model === 'DriverProfile') return { user: await headerScopeWhere(db, 'User', scope) };
}

export function installHeaderScope(db: PrismaClient) {
  db.$use(async (params, next) => {
    const scope = headerViewScope.getStore();
    if (scope && params.model && ['findMany', 'count', 'aggregate', 'groupBy'].includes(params.action)) {
      const where = await headerScopeWhere(db, params.model, scope);
      if (where) params.args = { ...params.args, where: { AND: [params.args?.where || {}, where] } };
    }
    return next(params);
  });
}
