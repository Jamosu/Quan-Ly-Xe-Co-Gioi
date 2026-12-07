import { Prisma } from '@prisma/client';
import { matchesCatalogRegionOwner } from '../common/utils/catalog-region-owner';

export interface TransferRegion extends Prisma.InputJsonObject { code: string; name: string; complexCode: string; vehicleRegionCode: string }
export interface RegionCatalog { type?: string; code: string; name: string; parentCode: string | null; metadataJson?: Prisma.JsonValue }
interface RegionUnit { complexCode: string; code: string; name: string; parent?: { code: string; name: string } | null }
export const resolveTransferRegion = (catalogs: RegionCatalog[], unit: RegionUnit | null | undefined, rawCode?: string | null, complexCode?: string | null): TransferRegion | null => {
  const complex = complexCode || unit?.complexCode;
  const candidates = catalogs.filter(item => (!item.type || item.type === 'REGION') && item.parentCode === complex);
  const matches = candidates.filter(item => {
    const metadata = item.metadataJson as { vehicleRegionCode?: string } | null;
    if (rawCode) return (metadata?.vehicleRegionCode || item.code) === rawCode;
    return !!unit && (matchesCatalogRegionOwner(unit, item) || !!unit.parent && matchesCatalogRegionOwner(unit.parent, item));
  });
  if (matches.length !== 1) return null;
  const item = matches[0];
  return { code: item.code, name: item.name, complexCode: item.parentCode!, vehicleRegionCode: (item.metadataJson as { vehicleRegionCode?: string } | null)?.vehicleRegionCode || item.code };
};

export const storedTransferRegion = (snapshot: Prisma.JsonValue | undefined, side: 'fromRegion' | 'toRegion'): TransferRegion | null => {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
  const value = snapshot[side];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return typeof value.code === 'string' && typeof value.name === 'string' && typeof value.complexCode === 'string' && typeof value.vehicleRegionCode === 'string'
    ? { code: value.code, name: value.name, complexCode: value.complexCode, vehicleRegionCode: value.vehicleRegionCode } : null;
};
