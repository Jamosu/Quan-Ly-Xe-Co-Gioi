import { expect, it } from 'vitest';
import { FLEET_CATALOGS, FLEET_GROUP_ORDER, fleetGroups } from './fleetCatalogs';

it('keeps the five standard groups first and preserves custom and inactive catalog metadata', () => {
  const catalog = [
    { code: 'CUSTOM', name: 'Nhóm mới', status: 'TAM_DUNG' },
    ...[...FLEET_GROUP_ORDER].reverse().map(code => ({ code, name: code, status: 'HOAT_DONG' })),
  ];
  const result = fleetGroups(catalog);
  expect(result.map(group => group.code)).toEqual([...FLEET_GROUP_ORDER, 'CUSTOM']);
  expect(result[5]).toMatchObject(catalog[0]);
  expect(catalog[0].code).toBe('CUSTOM');
});

it('keeps one employee catalog without a duplicate driver menu', () => {
  expect(FLEET_CATALOGS.some(item => String(item.path) === '/danh-muc/tai-xe')).toBe(false);
  expect(FLEET_CATALOGS.filter(item => item.path === '/danh-muc/nhan-vien')).toHaveLength(1);
});

it('links motorized organizational structure to the complexes tab by default', () => {
  const item = FLEET_CATALOGS.find(catalog => catalog.title === 'Cơ cấu tổ chức cơ giới');
  expect(item?.path).toBe('/danh-muc/co-cau-don-vi?tab=complexes');
});
