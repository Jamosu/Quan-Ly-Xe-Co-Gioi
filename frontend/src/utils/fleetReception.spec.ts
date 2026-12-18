import { afterEach, expect, it, vi } from 'vitest';
import { assetCodeConflict, assetCodeDisplay, equipmentAssetCodes, firstUseYearError, receptionConditionValid, vehicleCondition, receptionAgeError, receiptYearsUnchanged } from './fleetReception';
import { catalogOptions } from '../components/fleet/FleetProfileCatalogFields';
import { ownershipCatalogRows } from './ownershipCatalog';

afterEach(() => { vi.useRealTimers(); });

it('keeps imported years when editing another field, without exempting changed years or ordinary profiles', () => {
  const current = { receiptSource: '{}', receivedYear: '2028', firstUseYear: '2027' };
  expect(receiptYearsUnchanged({ ...current, work: 'Mô tả mới' }, current)).toBe(true);
  expect(receiptYearsUnchanged({ ...current, receivedYear: '2999' }, current)).toBe(false);
  expect(receiptYearsUnchanged({ receivedYear: '2028' }, { receivedYear: '2028' })).toBe(false);
});

it('ages a new purchase and a used purchase from receipt year, retaining years already used when received', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-06T00:00:00Z'));
  expect(vehicleCondition('Mua mới 100%', { receivedYear: '2026' })).toBe('Mua mới 100%');
  expect(vehicleCondition('MUA MỚI', { receivedYear: '2025' })).toBe('Đã qua sử dụng được 1 năm');
  expect(vehicleCondition('ĐQSD', { receivedYear: '2026', usedYearsAtReception: '1' })).toBe('Đã qua sử dụng được 1 năm');
  expect(vehicleCondition('ĐQSD', { receivedYear: '2025', usedYearsAtReception: '1' })).toBe('Đã qua sử dụng được 2 năm');
  expect(vehicleCondition('ĐQSD', { receivedYear: '2026', usedYearsAtReception: '0' })).toBe('Đã qua sử dụng dưới 1 năm');
  expect(vehicleCondition('Mua mới 100%', { firstUseYear: '2020' })).toContain('chưa có năm nhập');
  expect(vehicleCondition('ATT-A23-0034', { receivedYear: '2025' })).toBe('Chưa xác định');
  expect(receptionAgeError({ receivedYear: '2026' }, 'ĐQSD')).toContain('số năm');
  expect(receptionAgeError({ receivedYear: '2027' }, 'MUA MỚI')).toContain('Năm nhập');
  expect(receptionAgeError({ receivedYear: '2025', usedYearsAtReception: '-1' }, 'ĐQSD')).toContain('số nguyên');
});

it('shows one asset code, falls back to the accounting alias and exposes conflicts without discarding a code', () => {
  expect(assetCodeDisplay({ bravoCode: 'ATT-A23-0034', assetCode: 'ATT-A23-0034' })).toBe('ATT-A23-0034');
  expect(assetCodeDisplay({ assetCode: 'ATT-A23-0034' })).toBe('ATT-A23-0034');
  expect(assetCodeConflict({ bravoCode: 'A', assetCode: 'B' })).toBe(true);
  expect(assetCodeDisplay({ bravoCode: 'A', assetCode: 'B' })).toBe('A / B (cần đối chiếu)');
  expect(assetCodeDisplay(equipmentAssetCodes('Số khung: 001 · Mã Bravo: A · Mã tài sản kế toán: B'))).toBe('A / B (cần đối chiếu)');
});

it('validates legacy year inputs without using them to infer receipt year', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-06T00:00:00Z'));
  expect(firstUseYearError('2027')).not.toBe('');
  expect(firstUseYearError('2020', 2021)).toContain('trước năm sản xuất');
  expect(firstUseYearError('2021.5')).not.toBe('');
  expect(firstUseYearError('', 2022)).toBe('');
});

it('does not load garbage conditions into choices or the three-value ownership catalog', () => {
  const items = ['MUA MỚI', 'Đã qua sử dụng (ĐQSD)', 'ATT-A23-0034', 'Thuê ngoài', 'Điều chuyển nội bộ', 'MỚI (ĐQSD)'].map((name, id) => ({ id: String(id), code: String(id), type: 'PURCHASE_CONDITION', name, status: 'HOAT_DONG' as const }));
  expect(items.map(item => receptionConditionValid(item.name))).toEqual([true, true, false, false, false, false]);
  expect(catalogOptions(items, 'PURCHASE_CONDITION').map(item => item.value)).toEqual(['MUA MỚI', 'Đã qua sử dụng (ĐQSD)']);
  expect(catalogOptions(items, 'PURCHASE_CONDITION', 'ATT-A23-0034').map(item => item.label)).toEqual(['Mua mới', 'Đã qua sử dụng']);
  const source = [...items, { id: 'owner', code: 'owner', type: 'ASSET_OWNERSHIP', name: 'THUÊ', status: 'HOAT_DONG' as const }, { id: 'old', code: 'old', type: 'PURCHASE_CONDITION', name: 'THUÊ', status: 'HOAT_DONG' as const }];
  const snapshot = structuredClone(source);
  expect(ownershipCatalogRows(source)).toEqual([source[items.length]]);
  expect(source).toEqual(snapshot);
});
