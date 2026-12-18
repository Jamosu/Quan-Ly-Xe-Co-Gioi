import { mechanicalUnitOptions } from './mechanical-unit-options';
it('selects mechanical executors by the catalog level without guessing from an enterprise-like name', () => {
  const rows = [
    { id: 1, level: 'OWNER', name: 'Khu vực Daun Penh' },
    { id: 2, level: 'TEAM', name: 'CGTC DP' },
    { id: 3, level: 'TEAM', name: 'XN Chuối DP1' },
    { id: 4, level: 'TEAM', name: 'Đội cấp sâu', parentId: 2 },
    { id: 5, name: 'Xí nghiệp từ cơ cấu công ty' },
  ];
  expect(mechanicalUnitOptions(rows).map(row => row.id)).toEqual([2, 3, 4]);
  expect(mechanicalUnitOptions([])).toEqual([]);
});
