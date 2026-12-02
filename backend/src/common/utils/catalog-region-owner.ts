export function matchesCatalogRegionOwner(
  unit: { code?: string; name?: string },
  region: { code: string; name: string; metadataJson?: unknown },
): boolean {
  const same = (value: string | undefined, expected: string) => value?.normalize('NFC').trim() === expected.normalize('NFC').trim();
  const regionCode = (region.metadataJson as { vehicleRegionCode?: string } | null)?.vehicleRegionCode;
  const ownerSuffix = /^XN-[^-]+-(.+)$/u.exec(unit.code || '')?.[1];
  return same(unit.name, region.name) || same(unit.code, region.code) || same(ownerSuffix, region.code)
    || !!regionCode && same(ownerSuffix, regionCode);
}
