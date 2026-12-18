import { normalizeMasterDataKey } from './master-data-normalization';

type Enterprise = { id: string; code: string; name: string; parentCode: string | null; metadataJson?: unknown };
type Unit = { code: string; name: string; complexCode: string; enterpriseCatalogId?: string | null };

export function matchingMechanicalEnterprises<T extends Enterprise>(unit: Unit, enterprises: T[]) {
  const sameComplex = enterprises.filter(enterprise => enterprise.parentCode === unit.complexCode);
  if (unit.enterpriseCatalogId) return sameComplex.filter(enterprise => enterprise.id === unit.enterpriseCatalogId);
  const key = (code: string) => normalizeMasterDataKey(code).replace(/[_\s]+/g, '-');
  const unitCode = key(unit.code);
  const legacyCode = unitCode.replace(/^cg-[^-]+-(?=xn-)/u, '');
  const byCode = sameComplex.filter(enterprise => {
    const metadata = enterprise.metadataJson as { organizationSourceCodes?: unknown; organizationMergedIds?: unknown } | null;
    const codes = [enterprise.id, enterprise.code, ...[metadata?.organizationSourceCodes, metadata?.organizationMergedIds]
      .flatMap(values => Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : [])];
    return codes.some(code => key(code) === unitCode || key(code) === legacyCode);
  });
  if (byCode.length) return byCode;
  const name = (value: string) => normalizeMasterDataKey(value).replace(/^xn\s+/u, 'xí nghiệp ');
  return sameComplex.filter(enterprise => name(unit.name) === name(enterprise.name));
}
