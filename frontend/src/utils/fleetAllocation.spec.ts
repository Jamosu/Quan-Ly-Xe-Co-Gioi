import { expect, it } from 'vitest';
import { AllocationAsset } from '../api/fleetTransfersApi';
import { allocationScope, allocationState, matchesAllocationCard, transferImportDate } from './fleetAllocation';

it('keeps the three allocation scopes distinct and validates status cards and imported dates', () => {
  const vehicle = { assetType: 'VEHICLE', status: 'CHO_PHAN_CONG', assignedUnitCode: null } as AllocationAsset;
  expect(allocationScope(vehicle)).toBe('VEHICLE');
  expect(allocationScope({ ...vehicle, isAssignable: false })).toBe('OTHER');
  expect(allocationScope({ ...vehicle, assetType: 'IMPLEMENT', usageMode: 'ATTACHABLE' })).toBe('IMPLEMENT');
  expect(allocationScope({ ...vehicle, assetType: 'IMPLEMENT', usageMode: 'STANDALONE' })).toBe('OTHER');
  expect(matchesAllocationCard(vehicle, 'UNASSIGNED')).toBe(true);
  expect(matchesAllocationCard({ ...vehicle, managementUnitId: 1 }, 'UNASSIGNED')).toBe(false);
  expect(allocationState({ ...vehicle, technicalCondition: 'Hỏng' })).toBe('READY');
  expect(allocationState({ technicalCondition: 'NEED_REPAIR', status: 'IN_DEPOT' })).toBe('REPAIR');
  expect(matchesAllocationCard({ ...vehicle, status: 'TAM_DUNG' }, 'READY')).toBe(false);
  expect(transferImportDate('29/02/2024')).toBe('2024-02-29');
  expect(transferImportDate(new Date(2026, 9, 6))).toBe('2026-10-06');
  expect(() => transferImportDate('31/02/2026')).toThrow();
  expect(() => transferImportDate('06/10/26')).toThrow();
});
