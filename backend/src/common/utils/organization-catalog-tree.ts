import { Prisma } from '@prisma/client';
import { normalizeMasterDataKey } from './master-data-normalization';

export const organizationCatalogTypes = ['COMPLEX', 'ENTERPRISE', 'FARM', 'PLOT', 'LAND_PARCEL'] as const;
const parentTypes: Record<string, string> = { ENTERPRISE: 'COMPLEX', FARM: 'ENTERPRISE', PLOT: 'FARM', LAND_PARCEL: 'PLOT' };
export const organizationCatalogSelect = { id: true, code: true, name: true, type: true, parentCode: true, metadataJson: true, status: true } satisfies Prisma.CatalogItemSelect;
type Item = Prisma.CatalogItemGetPayload<{ select: typeof organizationCatalogSelect }>;
type Unit = { id: number; parentId?: number | null; code: string; name: string; complexCode: string; enterpriseCatalogId?: string | null };

const aliases = (item: Item, field: string): string[] => {
  const values = (item.metadataJson as Prisma.JsonObject | null)?.[field];
  return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : [];
};
const enterpriseKey = (value: string) => normalizeMasterDataKey(value).replace(/^xn\s+/u, 'xí nghiệp ');

export function organizationCatalogTree(items: Item[]) {
  const byId = new Map(items.map(item => [item.id, item]));
  const byCode = new Map<string, Item[]>();
  const byOldId = new Map<string, Item[]>();
  for (const item of items) {
    const codes = [item.code, ...aliases(item, 'organizationSourceCodes')].map(normalizeMasterDataKey);
    for (const code of new Set(codes)) {
      const key = item.type + ':' + code;
      byCode.set(key, [...(byCode.get(key) || []), item]);
    }
    for (const id of aliases(item, 'organizationMergedIds')) byOldId.set(id, [...(byOldId.get(id) || []), item]);
  }
  const resolveId = (id: string, type: string) => {
    const current = byId.get(id);
    const candidates = current ? [current] : byOldId.get(id) || [];
    return candidates.length === 1 && candidates[0].type === type ? candidates[0] : undefined;
  };
  const parent = (item: Item): Item | undefined => {
    const type = parentTypes[item.type];
    if (!type) return undefined;
    const id = (item.metadataJson as Prisma.JsonObject | null)?.organizationParentId;
    if (typeof id === 'string' && id) return resolveId(id, type);
    const candidates = byCode.get(type + ':' + normalizeMasterDataKey(item.parentCode));
    return candidates?.length === 1 ? candidates[0] : undefined;
  };
  const lineage = (item: Item) => {
    const path = [item];
    for (let current = parent(item); current; current = parent(current)) path.push(current);
    return path;
  };
  const paths = new Map(items.map(item => [item.id, lineage(item)]));
  const enterprises = items.filter(item => item.type === 'ENTERPRISE');
  const enterpriseForUnit = (unit: Omit<Unit, 'id'>) => {
    const inComplex = (item: Item) => parent(item)?.code === unit.complexCode;
    if (unit.enterpriseCatalogId) {
      const linked = resolveId(unit.enterpriseCatalogId, 'ENTERPRISE');
      return linked && inComplex(linked) ? linked : undefined;
    }
    const byUnitCode = byCode.get('ENTERPRISE:' + normalizeMasterDataKey(unit.code))?.filter(inComplex);
    if (byUnitCode?.length) return byUnitCode.length === 1 ? byUnitCode[0] : undefined;
    const name = enterpriseKey(unit.name);
    const matches = enterprises.filter(item => name && enterpriseKey(item.name) === name && inComplex(item));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const branchIds = (units: Unit[], selectedIds: number[], complexCodes: string[], enterpriseId?: string) => {
    const byUnitId = new Map(units.map(unit => [unit.id, unit]));
    const byUnitEnterprise = new Map(units.map(unit => [unit.id, enterpriseForUnit(unit)]));
    const roots = new Set<string>();
    for (const id of selectedIds) {
      let unit = byUnitId.get(id);
      const visited = new Set<number>();
      if (unit) {
        const complex = byCode.get('COMPLEX:' + normalizeMasterDataKey(unit.complexCode));
        if (complex?.length === 1 && !enterpriseId) roots.add(complex[0].id);
      }
      while (unit && !visited.has(unit.id)) {
        visited.add(unit.id);
        const enterprise = byUnitEnterprise.get(unit.id);
        if (enterprise) { roots.add(enterprise.id); break; }
        const higherUnit: Unit | undefined = unit.parentId == null ? undefined : byUnitId.get(unit.parentId);
        unit = higherUnit?.complexCode === unit.complexCode ? higherUnit : undefined;
      }
    }
    const explicit = enterpriseId && resolveId(enterpriseId, 'ENTERPRISE');
    const visible = new Set<string>();
    for (const item of items) {
      const path = paths.get(item.id)!;
      const complex = path.find(node => node.type === 'COMPLEX');
      if (enterpriseId && (!explicit || !path.some(node => node.id === explicit.id))) continue;
      if (path.some(node => roots.has(node.id) && node.type === 'ENTERPRISE') || complex && complexCodes.includes(complex.code)) {
        path.forEach(node => visible.add(node.id));
      } else if (item.type === 'COMPLEX' && roots.has(item.id) && !enterpriseId) {
        visible.add(item.id);
      }
    }
    return visible;
  };
  return { parent, enterpriseForUnit, branchIds };
}
