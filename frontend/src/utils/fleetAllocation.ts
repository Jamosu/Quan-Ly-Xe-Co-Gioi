import { AllocationAsset, isAssetUnassigned } from '../api/fleetTransfersApi';
import { assetOperatingState } from './fleetSummary';
import { fleetOwnershipStatus } from './ownershipCatalog';

export const allocationScope = (asset: AllocationAsset) => asset.assetType === 'VEHICLE' ? asset.isAssignable === false ? 'OTHER' : 'VEHICLE' : asset.usageMode === 'STANDALONE' ? 'OTHER' : 'IMPLEMENT';
export const allocationState = assetOperatingState;
export const isArchivedAllocationAsset = (asset: Pick<AllocationAsset, 'status' | 'assignedUnitCode' | 'liquidated' | 'catalogAttributes'>) =>
  !!asset.liquidated || allocationState(asset) === 'PAUSED' || fleetOwnershipStatus(asset.catalogAttributes) === 'Loại biên';
export const matchesAllocationCard = (asset: AllocationAsset, state: string) => state === 'ALL' || (state === 'UNASSIGNED' ? isAssetUnassigned(asset) : allocationState(asset) === state);
export const transferImportDate = (value: unknown): string => {
  if (value instanceof Date && !isNaN(value.getTime())) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  const text = String(value || '').trim();
  const vietnamese = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const iso = vietnamese ? `${vietnamese[3]}-${vietnamese[2].padStart(2, '0')}-${vietnamese[1].padStart(2, '0')}` : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error('Ngày phải có định dạng dd/mm/yyyy hoặc yyyy-mm-dd.');
  const parsed = new Date(`${iso}T12:00:00`);
  if (isNaN(parsed.getTime()) || transferImportDate(parsed) !== iso) throw new Error('Ngày phân bổ không hợp lệ.');
  return iso;
};
