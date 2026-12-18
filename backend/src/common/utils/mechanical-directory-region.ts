type Region = { id: string; code: string; name: string; parentCode?: string | null };
type DirectoryUnit = { complexCode: string; workRegionCatalogId?: string | null; unit: { regionCatalogId?: string | null; managementRegion?: { code: string }; regions?: Array<{ code: string }> } | null };

export const UNASSIGNED_REGION = '__UNASSIGNED__';
export function directoryRegions<T extends Region>(row: DirectoryUnit, regions: T[]): T[] {
  const candidates = regions.filter(region => region.parentCode === row.complexCode);
  if (row.workRegionCatalogId !== undefined) return candidates.filter(region => region.id === row.workRegionCatalogId);
  if (row.unit?.regionCatalogId) return candidates.filter(region => region.id === row.unit!.regionCatalogId);
  const codes = row.unit?.managementRegion ? [row.unit.managementRegion.code] : row.unit?.regions?.map(region => region.code) || [];
  return candidates.filter(region => codes.includes(region.code));
}
