import { expect, it } from 'vitest';
import { VehicleProfile } from '../types';
import { ImplementItem } from '../pages/fleet/EquipmentPage';
import { CatalogItem } from '../data/catalogData';
import { mergeFleetAssets, fleetDeadlineWarnings, rentalContractStatus, summarizeRentalContracts } from './fleetAssets';

const vehicle = { id: 'V1', internalCode: 'XE-01', brandModel: 'Máy kéo', plateNumber: 'Chưa gắn biển', vehicleCategory: 'Máy kéo', assetGroup: 'MAY_NONG_NGHIEP', status: 'idle', currentEngineHours: 0, currentOdoKm: 0, teamUnit: 'Chưa phân bổ' } as VehicleProfile;
const equipment = { id: 1, code: 'NC-01', name: 'Dàn cày', category: 'DAN_CAY', unit: 'KOUN_MOM', technicalCondition: 'GOOD', status: 'IN_DEPOT' } as ImplementItem;

it('requires current scheduled work instead of a legacy active profile status', () => {
  const legacy = { ...vehicle, status: 'active' as const, rawStatus: 'HOAT_DONG' };
  expect(mergeFleetAssets([legacy], [], [])[0]).toMatchObject({ state: 'ready', status: 'Đang chờ vận hành' });
  expect(mergeFleetAssets([{ ...legacy, dailyWorkUntil: new Date(Date.now() + 3600000).toISOString() }], [], [])[0]).toMatchObject({ operatingState: 'ACTIVE', status: 'Đang làm việc' });
});

it('partitions rental contracts at 0/30/31 days and gives retirement priority over expiry or pause', () => {
  const now = new Date('2026-11-06T01:00:00Z');
  const row = { ...mergeFleetAssets([vehicle], [], [])[0], ownership: 'THUÊ', rentalStartDate: '2026-01-01', rentalEndDate: '2026-12-07' };
  expect(rentalContractStatus(row, now)).toBe('VALID');
  expect(rentalContractStatus({ ...row, rentalEndDate: '2026-12-06' }, now)).toBe('EXPIRING');
  expect(rentalContractStatus({ ...row, rentalEndDate: '2026-11-06' }, now)).toBe('EXPIRING');
  expect(rentalContractStatus({ ...row, rentalEndDate: '2026-11-05' }, now)).toBe('EXPIRED');
  expect(rentalContractStatus({ ...row, rentalEndDate: '2026-11-05', rentalState: 'PAUSED' }, now)).toBe('PAUSED');
  const retired = { ...row, rentalEndDate: '2026-11-05', rentalState: 'PAUSED' as const, vehicle: { ...vehicle, catalogAttributes: { ownership: 'THUÊ', contractStatus: 'Loại biên' } } };
  expect(rentalContractStatus(retired, now)).toBe('RETIRED');
  expect(fleetDeadlineWarnings(retired, now)).toEqual([]);
  for (const fields of [{ rentalStartDate: undefined }, { rentalEndDate: undefined }, { rentalEndDate: '2026-02-30' }, { rentalStartDate: '2027-01-01' }]) expect(rentalContractStatus({ ...row, ...fields }, now)).toBe('MISSING_DATES');
  const retiredEquipment = mergeFleetAssets([], [{ ...equipment, catalogAttributes: { ownership: 'THUÊ', contractStatus: 'Loại biên' } }], [])[0];
  expect(rentalContractStatus(retiredEquipment, now)).toBe('RETIRED');
  expect(summarizeRentalContracts([row, { ...row, rentalEndDate: '2026-11-06' }, { ...row, rentalEndDate: '2026-11-05' }, retired, retiredEquipment, { ...row, rentalEndDate: undefined }, { ...row, rentalState: 'PAUSED' }], now)).toEqual({ VALID: 1, EXPIRING: 1, EXPIRED: 1, RETIRED: 2, MISSING_DATES: 1, PAUSED: 1 });
});

it('changes the contract bucket at Vietnam midnight without changing the contract itself', () => {
  const row = { ...mergeFleetAssets([vehicle], [], [])[0], rentalStartDate: '2026-01-01', rentalEndDate: '2026-11-06' };
  const snapshot = structuredClone(row);
  expect(rentalContractStatus(row, new Date('2026-11-06T16:59:59Z'))).toBe('EXPIRING');
  expect(rentalContractStatus(row, new Date('2026-11-06T17:00:00Z'))).toBe('EXPIRED');
  expect(row).toEqual(snapshot);
  expect(summarizeRentalContracts([])).toEqual({ VALID: 0, EXPIRING: 0, EXPIRED: 0, RETIRED: 0, MISSING_DATES: 0, PAUSED: 0 });
});

it('warns for expired rental contracts on vehicles and implements after the inclusive Vietnam end day', () => {
  const rental = { catalogAttributes: { ownership: 'THUÊ' }, rentalStartDate: '2026-10-01', rentalEndDate: '2026-10-28', rentalState: 'ACTIVE' as const };
  const rows = mergeFleetAssets([{ ...vehicle, ...rental, inspectionExpiryDate: '2099-01-01' }], [{ ...equipment, ...rental }], []);
  for (const row of rows) {
    expect(fleetDeadlineWarnings(row, new Date('2026-10-28T16:59:59Z'))).toEqual([{ label: 'Hợp đồng thuê: Hết hạn hôm nay', variant: 'amber' }]);
    expect(fleetDeadlineWarnings(row, new Date('2026-10-28T17:00:00Z'))).toEqual([{ label: 'Hợp đồng thuê: Hết hạn', variant: 'red' }]);
    row.rentalState = 'PAUSED';
    expect(fleetDeadlineWarnings(row, new Date('2026-10-29'))).toEqual([]);
    row.rentalState = 'ACTIVE';
    row.ownership = 'KLH';
    expect(fleetDeadlineWarnings(row, new Date('2026-10-29'))).toEqual([]);
  }
});

it.each([
  ['2026-10-27', undefined],
  ['2026-10-28', 'Hợp đồng thuê: Còn 30 ngày'],
  ['2026-10-29', 'Hợp đồng thuê: Còn 29 ngày'],
  ['2026-11-26', 'Hợp đồng thuê: Còn 1 ngày'],
  ['2026-11-27', 'Hợp đồng thuê: Hết hạn hôm nay'],
  ['2026-11-28', 'Hợp đồng thuê: Hết hạn'],
])('counts down the 30-day rental warning window on %s', (day, label) => {
  const row = mergeFleetAssets([{ ...vehicle, catalogAttributes: { ownership: 'THUÊ' }, rentalStartDate: '2026-10-01', rentalEndDate: '2026-11-27', inspectionExpiryDate: '2099-01-01' }], [], [])[0];
  const warnings = fleetDeadlineWarnings(row, new Date(`${day}T01:00:00Z`));
  expect(warnings.map(item => item.label)).toEqual(label ? [label] : []);
});

it('shows contract, maintenance and inspection warnings together for a rented vehicle', () => {
  const row = mergeFleetAssets([{ ...vehicle, catalogAttributes: { ownership: 'THUÊ' }, rentalStartDate: '2026-10-01', rentalEndDate: '2026-10-27', maintenanceAlertTier: 'AMBER', inspectionExpiryDate: '2026-10-28' }], [], [])[0];
  expect(fleetDeadlineWarnings(row, new Date('2026-10-28T01:00:00Z')).map(item => item.label)).toEqual(['Hợp đồng thuê: Hết hạn', 'Bảo dưỡng: Sắp đến hạn', 'Kiểm định: Đến / Quá hạn']);
  expect(row.status).toBe('Đang chờ vận hành');
});

it('shows maintenance and inspection warnings together without changing operating status', () => {
  const row = mergeFleetAssets([{ ...vehicle, maintenanceAlertTier: 'AMBER', inspectionExpiryDate: '2026-11-10' }], [], [])[0];
  expect(fleetDeadlineWarnings(row, new Date('2026-10-28T01:00:00Z'))).toEqual([
    { label: 'Bảo dưỡng: Sắp đến hạn', variant: 'amber' },
    { label: 'Kiểm định: Sắp hết hạn', variant: 'amber' },
  ]);
  expect(row.status).toBe('Đang chờ vận hành');
  row.vehicle!.maintenanceAlertTier = 'RED';
  row.inspectionExpiryDate = '2026-10-28';
  expect(fleetDeadlineWarnings(row, new Date('2026-10-28T01:00:00Z'))).toEqual([
    { label: 'Bảo dưỡng: Đến hạn', variant: 'red' },
    { label: 'Kiểm định: Đến / Quá hạn', variant: 'red' },
  ]);
});

it('does not infer maintenance deadlines from missing data or invent inspection deadlines', () => {
  const [row, tool] = mergeFleetAssets([{ ...vehicle }], [equipment], []);
  expect(fleetDeadlineWarnings(row)).toEqual([{ label: 'Kiểm định: Chưa có hạn', variant: 'gray' }]);
  expect(fleetDeadlineWarnings(tool)).toEqual([]);
  expect(fleetDeadlineWarnings({ ...row, group: 'THIET_BI_PHU_TRO' })).toEqual([]);
  expect(fleetDeadlineWarnings({ ...row, group: 'TAI_SAN_KHAC', inspectionExpiryDate: '2000-01-01' })).toEqual([]);
  row.inspectionExpiryDate = '2099-01-01';
  expect(fleetDeadlineWarnings(row, new Date('2026-10-28'))).toEqual([]);
  row.liquidated = true;
  row.vehicle!.maintenanceAlertTier = 'RED';
  expect(fleetDeadlineWarnings(row)).toEqual([]);
});

it('retains vehicles, independent machines and implements with collision-safe identities and zero meters', () => {
  const rows = mergeFleetAssets([vehicle, { ...vehicle, id: 'V2', isAssignable: false, assetGroup: 'THIET_BI_PHU_TRO' }], [equipment], []);
  expect(rows).toHaveLength(3);
  expect(new Set(rows.map((row) => row.id)).size).toBe(3);
  expect(rows.map((row) => row.group)).toEqual(['MAY_NONG_NGHIEP', 'THIET_BI_PHU_TRO', '']);
  expect(rows[0]).toMatchObject({ assetId: 1, plate: '', hours: 0, km: 0, unassigned: true, state: 'ready' });
  expect(rows[2].createdAt).toBeUndefined();
});

it('uses catalog classification before imported source groups without rewriting the source record', () => {
  const category = { code: 'DAN_CAY', name: 'Dàn cày chuẩn', metadataJson: { assetGroup: 'MAY_NONG_NGHIEP' } } as CatalogItem;
  const input = { ...equipment, sourceGroup: 'THIET_BI_PHU_TRO' };
  const [row] = mergeFleetAssets([], [input], [category]);
  expect(row).toMatchObject({ group: 'MAY_NONG_NGHIEP', typeName: 'Dàn cày chuẩn' });
  expect(input.sourceGroup).toBe('THIET_BI_PHU_TRO');
  expect(mergeFleetAssets([], [{...input,assetGroup:null}], [category])[0].group).toBe('');
  expect(mergeFleetAssets([{ ...vehicle, assetGroup: 'LEGACY' }], [], [])[0].group).toBe('LEGACY');
});

it('keeps repair, worn equipment and liquidation distinct and preserves imported technical details', () => {
  const rows = mergeFleetAssets([{ ...vehicle, isLiquidated: true }], [
    { ...equipment, technicalCondition: 'NEED_REPAIR' },
    { ...equipment, id: 2, technicalCondition: 'WORN_OUT', standardPurpose: 'Hãng: THACO · Model: NC10 · Năm SX: 2020 · Nơi tập kết: Kho 1' },
  ], []);
  expect(rows.map((row) => row.state)).toEqual(['paused', 'repair', 'maintenance']);
  expect(rows[2]).toMatchObject({ manufacturer: 'THACO', modelName: 'NC10', year: '2020', location: 'Kho 1' });
});

it('normalizes equivalent Vietnamese unit names for consistent grouping without changing stored records', () => {
  const rawName = ' XN Bò AD ';
  const rows = mergeFleetAssets([{ ...vehicle, teamUnit: rawName }], [{ ...equipment, assignedUnitCode: 'XN Bò AD' }], []);
  expect(rows[0].assignedUnit).toBe(rows[1].assignedUnit);
  expect(rows[0].vehicle?.teamUnit).toBe(rawName);
});
