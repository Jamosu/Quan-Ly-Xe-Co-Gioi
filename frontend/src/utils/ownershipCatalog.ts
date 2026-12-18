import { CatalogItem } from '../data/catalogData';
import { normalizeMasterDataKey } from './masterDataNormalization';
import { FleetCatalogAttributes } from '../config/fleetAttributeCatalogs';

export const OWNERSHIP_STATUS_LABEL = 'Sở hữu & tình trạng';
export const PROFILE_STATUS_LABEL = 'Tình trạng hồ sơ';
const statusNames = ['KLH', 'THUÊ', 'Loại biên'] as const;
const statusName = (value: unknown) => {
  const key = normalizeMasterDataKey(typeof value === 'string' ? value : '');
  return key === 'klh' ? 'KLH' : ['thuê', 'đang thuê'].includes(key) ? 'THUÊ' : key === 'loại biên' ? 'Loại biên' : '';
};

export function fleetOwnershipStatus(attributes?: { ownership?: unknown; contractStatus?: unknown } | null, legacyContractStatus?: unknown): string {
  const contract = attributes?.contractStatus ?? legacyContractStatus;
  if (statusName(contract) === 'Loại biên') return 'Loại biên';
  const owner = attributes?.ownership;
  return statusName(owner) || (typeof owner === 'string' && owner) || statusName(contract) || (typeof contract === 'string' ? contract : '');
}

export function fleetProfileStatus(attributes?: { ownership?: unknown; contractStatus?: unknown } | null, legacyContractStatus?: unknown) {
  const value = fleetOwnershipStatus(attributes, legacyContractStatus);
  return value === 'THUÊ' ? 'Đang thuê' : value === 'KLH' ? 'Đang vận hành' : value === 'Loại biên' ? value : 'Chưa xác định';
}

export function ownershipStatusUpdate(current: FleetCatalogAttributes, selected: string, items: CatalogItem[], legacyContractStatus?: string): FleetCatalogAttributes | undefined {
  if (!statusNames.some(name => name === selected)) return undefined;
  if (selected === fleetOwnershipStatus(current, legacyContractStatus)) return current;
  const owner = statusName(current.ownership);
  if (!['THUÊ', 'KLH'].includes(owner) || (selected !== 'Loại biên' && selected !== owner)) return undefined;
  const contractName = selected === 'THUÊ' ? 'Đang thuê' : selected;
  const contract = items.find(item => item.type === 'CONTRACT_STATUS' && item.status === 'HOAT_DONG' && normalizeMasterDataKey(item.name) === normalizeMasterDataKey(contractName));
  if (!contract) return undefined;
  if (selected === 'Loại biên') return { ...current, contractStatus: contract.name };
  return { ...current, contractStatus: contract.name };
}

export function ownershipStatusOptions(items: CatalogItem[], current: FleetCatalogAttributes, legacyContractStatus?: string) {
  const owner = statusName(current.ownership);
  if (!['THUÊ', 'KLH'].includes(owner)) return [];
  return [owner, 'Loại biên'].map(name => ({ value: name, label: name === 'THUÊ' ? 'Đang thuê' : name === 'KLH' ? 'Đang vận hành' : name, disabled: !ownershipStatusUpdate(current, name, items, legacyContractStatus) }));
}

// Keep source IDs/types for CRUD; only the known KLH and rental aliases share a display row.
export function ownershipCatalogRows(items: CatalogItem[]): CatalogItem[] {
  const seen = new Set<string>();
  return [...items.filter(item => item.type === 'ASSET_OWNERSHIP'), ...items.filter(item => item.type === 'CONTRACT_STATUS')].filter(item => {
    const key = statusName(item.name);
    if (!key) return false;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
