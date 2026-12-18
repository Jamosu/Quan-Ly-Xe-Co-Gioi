import { expect, it } from 'vitest';
import { matchingWorkLocations, workLocationError } from './workLocationsApi';
const choices = [{ id: 'p1', code: 'P1', name: 'Lô 1', label: 'Lô 01', farmName: 'Trang trại A' }, { id: 'p2', code: 'P2', name: 'Lô 1', label: 'Lô 01', farmName: 'Trang trại B' }];
it('keeps same-named lots in different farms and requires a choice', () => {
  expect(matchingWorkLocations(' LÔ  1 ', choices)).toHaveLength(2);
  expect(workLocationError({ workLocation: 'Lô 1' }, choices, true)).toContain('trang trại');
  expect(workLocationError({ workLocation: 'Lô 1', workLocationId: 'p2' }, choices, true)).toBe('');
});
it('requires consent for unknown locations and limits proposed names', () => {
  expect(workLocationError({ workLocation: 'Mới' }, choices, true)).toContain('Đề xuất');
  expect(workLocationError({ workLocation: 'Mới', proposeWorkLocation: true }, choices, true)).toBe('');
  expect(workLocationError({ workLocation: 'x'.repeat(192), proposeWorkLocation: true }, choices, true)).toContain('191');
});
it('does not report missing locations before options load', () => {
  expect(workLocationError({ workLocation: 'Mới' }, [], false)).toBe('');
});

it('recognizes the exported code, label and farm without mixing same-named lots', () => {
  expect(matchingWorkLocations('P2 · Lô 01 · Trang trại B', choices).map(row => row.id)).toEqual(['p2']);
  expect(workLocationError({ workLocation: 'P2 · Lô 01 · Trang trại B' }, choices, true)).toBe('');
});

it('matches lot and farm labels without technical codes and still accepts old Excel labels', () => {
  expect(matchingWorkLocations('Lô 01 · Trang trại B', choices).map(row => row.id)).toEqual(['p2']);
  expect(workLocationError({ workLocation: 'Lô 01 · Trang trại A' }, choices, true)).toBe('');
  expect(matchingWorkLocations('P2 · Lô 01 · Trang trại B', choices).map(row => row.id)).toEqual(['p2']);
});

it('recognizes a complete lot/parcel/farm label without mixing farms', () => {
  const parcels = [{ id: 'a', code: 'A', name: 'Thửa 4', label: 'Lô 20 Thửa 04', farmName: 'Nông trường DP1.3' }, { id: 'b', code: 'B', name: 'Thửa 4', label: 'Lô 20 Thửa 04', farmName: 'Nông trường DP1.4' }];
  expect(matchingWorkLocations('Lô 20 Thửa 04 DP1.3', parcels).map(row => row.id)).toEqual(['a']);
  expect(workLocationError({ workLocation: 'Lô 20 Thửa 04 DP1.3', workLocationId: 'a' }, parcels, true)).toBe('');
});
