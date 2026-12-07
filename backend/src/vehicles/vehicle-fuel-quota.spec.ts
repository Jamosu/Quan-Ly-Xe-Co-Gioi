import { FuelQuotaUnit } from '@prisma/client';
import { fuelQuotaBaseline, mmtbCodeOf, resolveVehicleFuelQuota, withVehicleFuelQuotas } from './vehicle-fuel-quota';

const baseline = { code: 'CHT-MĐA-001', rate: 17, unit: 'L_PER_HOUR', source: 'source.xlsx', sheet: 'DM MMTB TỔNG', row: 3 };
const vehicle = { code: baseline.code, complexCode: 'KOUN_MOM', fuelQuotaRate: null, fuelQuotaUnit: FuelQuotaUnit.L_PER_KM, importMetadata: { fuelQuotaBaseline: baseline } };
const catalogs = [{ code: 'CHT-MĐA', metadataJson: { defaultFuelQuotaRate: 12, defaultFuelQuotaUnit: 'L_PER_HOUR' } }];

it.each([0, 20])('preserves a vehicle override %s and its own unit', rate => {
  expect(resolveVehicleFuelQuota({ ...vehicle, fuelQuotaRate: rate }, catalogs)).toMatchObject({ fuelQuotaRate: rate, effectiveFuelQuotaRate: rate, effectiveFuelQuotaUnit: 'L_PER_KM', fuelQuotaSource: 'VEHICLE' });
});

it('uses the exact vehicle source before a common default without copying it into the override', () => {
  expect(resolveVehicleFuelQuota(vehicle, catalogs)).toMatchObject({ fuelQuotaRate: null, effectiveFuelQuotaRate: 17, effectiveFuelQuotaUnit: 'L_PER_HOUR', fuelQuotaSource: 'EXCEL' });
});

it('uses the common code only when no exact source exists and keeps a common zero', () => {
  expect(resolveVehicleFuelQuota({ ...vehicle, importMetadata: null }, catalogs)).toMatchObject({ effectiveFuelQuotaRate: 12, fuelQuotaSource: 'MMTB_CODE' });
  expect(resolveVehicleFuelQuota({ ...vehicle, importMetadata: null }, [{ code: 'CHT-MĐA', metadataJson: { defaultFuelQuotaRate: 0, defaultFuelQuotaUnit: 'L_PER_HOUR' } }]).effectiveFuelQuotaRate).toBe(0);
  expect(resolveVehicleFuelQuota({ ...vehicle, importMetadata: null }).effectiveFuelQuotaRate).toBeNull();
});

it('does not reuse source defaults after changing vehicle identity or complex', () => {
  expect(fuelQuotaBaseline({ ...vehicle, code: 'CHT-MĐA-002' })).toBeNull();
  expect(fuelQuotaBaseline({ ...vehicle, complexCode: 'NAM_LAO' })).toBeNull();
  expect(mmtbCodeOf('cht-mđa-003')).toBe('CHT-MĐA');
});

it.each([-1, '17', null])('rejects an invalid source rate %s', rate => {
  expect(fuelQuotaBaseline({ ...vehicle, importMetadata: { fuelQuotaBaseline: { ...baseline, rate } } })).toBeNull();
});

it('loads active common defaults once for a whole list and avoids a query for explicit/source rates', async () => {
  const db = { catalogItem: { findMany: jest.fn().mockResolvedValue(catalogs) } };
  const result = await withVehicleFuelQuotas(db as never, [{ ...vehicle, importMetadata: null }, { ...vehicle, code: 'CHT-MĐA-002', importMetadata: null }]);
  expect(result.map(row => row.effectiveFuelQuotaRate)).toEqual([12, 12]);
  expect(db.catalogItem.findMany).toHaveBeenCalledTimes(1);
  expect(db.catalogItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { type: 'MMTB_CODE', code: { in: ['CHT-MĐA'] }, status: 'HOAT_DONG', deletedUser: null } }));
  await withVehicleFuelQuotas(db as never, [vehicle, { ...vehicle, fuelQuotaRate: 0 }]);
  expect(db.catalogItem.findMany).toHaveBeenCalledTimes(1);
});
