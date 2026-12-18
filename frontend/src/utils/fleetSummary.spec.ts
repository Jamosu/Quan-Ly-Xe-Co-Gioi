import { expect, it } from 'vitest';
import { assetOperatingState, fleetState, matchesFleetMetric, summarizeFleet } from './fleetSummary';

it('uses DB operating enums without deriving vehicle status from technical notes or missing fields', () => {
  expect(assetOperatingState({ assetType: 'VEHICLE', status: 'HOAT_DONG', technicalCondition: 'Hỏng' })).toBe('ACTIVE');
  expect(assetOperatingState({ assetType: 'VEHICLE', status: 'BAO_DUONG', technicalCondition: 'Hỏng' })).toBe('MAINTENANCE');
  expect(fleetState({ assetType: 'VEHICLE', status: 'HOAT_DONG', assignedUnitCode: 'Loại biên' })).toBe('paused');
  expect(fleetState({ assetType: 'VEHICLE', status: '' })).toBe('unknown');
  expect(fleetState({ assetType: 'IMPLEMENT', status: 'MAINTENANCE', technicalCondition: 'NEED_REPAIR' })).toBe('repair');
  expect(fleetState({ assetType: 'IMPLEMENT', status: 'IN_DEPOT' })).toBe('unknown');
});

it('reconciles source types, liquidation and inspection calendar boundaries with no invented dates or GPS', () => {
  const now = new Date('2026-10-14T02:00:00Z');
  const base = { assetType: 'VEHICLE' as const, group: 'MAY_CONG_TRINH', state: 'ready' as const, hasGps: false, unassigned: false };
  const rows = [
    { ...base, inspectionExpiryDate: '2026-10-14T12:00:00Z' },
    { ...base, state: 'repair' as const, inspectionExpiryDate: '2026-11-13T12:00:00Z' },
    { ...base, inspectionExpiryDate: '2026-11-14T00:00:00Z' },
    { ...base, liquidated: true, state: 'paused' as const, inspectionExpiryDate: '2026-10-01' },
    { ...base, state: 'maintenance' as const, unassigned: true },
    { ...base, assetType: 'IMPLEMENT' as const, state: 'repair' as const },
  ];
  expect(summarizeFleet(rows, now)).toMatchObject({ total: 6, vehicles: 5, implements: 1, ready: 2, repair: 2, maintenance: 1, paused: 1, unknown: 0, inspection: 3, overdue: 1, expiring: 1, valid: 1, inspectionUnknown: 1, gps: 0, unassigned: 1 });
  expect(matchesFleetMetric(rows[3], 'inspection')).toBe(false);
  expect(rows.filter(row => matchesFleetMetric(row, 'paused'))).toEqual([rows[3]]);
  expect(summarizeFleet([], now).total).toBe(0);
});

it('limits the inspection counts and filters to non-retired vehicles in the three vehicle groups', () => {
  const base = { assetType: 'VEHICLE' as const, group: 'MAY_CONG_TRINH', state: 'ready' as const, hasGps: false, unassigned: false };
  const overdue = { ...base, inspectionExpiryDate: '2000-01-01' };
  const valid = { ...base, group: 'MAY_NONG_NGHIEP', inspectionExpiryDate: '2099-01-01' };
  const missing = { ...base, group: 'XE_VAN_TAI_CONG_VU' };
  const rows = [
    overdue, valid, missing,
    { ...overdue, group: 'THIET_BI_PHU_TRO' },
    { ...valid, group: 'TAI_SAN_KHAC' },
    { ...missing, group: 'TAI_SAN_KHAC' },
    { ...missing, group: '' },
    { ...missing, assetType: 'IMPLEMENT' as const },
    { ...overdue, liquidated: true },
  ];
  expect(summarizeFleet(rows)).toMatchObject({ total: 9, inspection: 2, overdue: 1, expiring: 0, valid: 1, inspectionUnknown: 1 });
  expect(rows.filter(row => matchesFleetMetric(row, 'inspection'))).toEqual([overdue, valid]);
  expect(rows.filter(row => matchesFleetMetric(row, 'overdue'))).toEqual([overdue]);
  expect(rows.filter(row => matchesFleetMetric(row, 'valid'))).toEqual([valid]);
  expect(rows.filter(row => matchesFleetMetric(row, 'inspectionUnknown'))).toEqual([missing]);
});

it('counts the three vehicle and two equipment groups independently of the storage model', () => {
  const ready = { state: 'ready' as const, hasGps: false, unassigned: false };
  const vehicleGroup = { ...ready, group: 'MAY_NONG_NGHIEP', assetType: 'IMPLEMENT' as const };
  const equipmentGroup = { ...ready, group: 'TAI_SAN_KHAC', assetType: 'VEHICLE' as const };
  const unclassified = { ...ready, group: 'NEW_GROUP', assetType: 'VEHICLE' as const };
  const rows = [vehicleGroup, equipmentGroup, unclassified];
  expect(summarizeFleet(rows)).toMatchObject({ total: 3, ready: 3, vehicleGroups: 1, equipmentGroups: 1, readyVehicleGroups: 1, readyEquipmentGroups: 1 });
  expect(rows.filter(row => matchesFleetMetric(row, 'vehicleGroups'))).toEqual([vehicleGroup]);
  expect(rows.filter(row => matchesFleetMetric(row, 'equipmentGroups'))).toEqual([equipmentGroup]);
});
