import { describe, expect, it } from 'vitest';
import { isCGPersonnel, matchesPersonnelScope } from './cgPersonnel';
import type { DriverManagementUnit } from '../api/driverManagementApi';

const units = [{ id: 1, complexCode: 'KOUN_MOM', name: 'XN DP1', parentId: 64, managerName: 'Nguyễn Văn A' }] as DriverManagementUnit[];
const employee = { id: 1, empCode: 'CG-1', fullName: 'Nguyễn Văn A', position: 'Đội trưởng cơ giới', complex: 'KOUN_MOM', enterprise: 'XN DP1' };
describe('Hồ sơ nhân sự quản lý', () => {
  it('retains team leaders and unassigned managers without a login account', () => {
    expect(isCGPersonnel(employee, [])).toBe(true);
    expect(isCGPersonnel({ ...employee, position: 'Quản lý cơ giới' }, [])).toBe(true);
    expect(isCGPersonnel({ ...employee, position: 'Lái xe' }, [])).toBe(false);
  });
  it('uses actual unit and parent links for scope, with no cross-complex name match', () => {
    expect(matchesPersonnelScope(employee, units, 'KOUN_MOM', '64')).toBe(true);
    expect(matchesPersonnelScope(employee, units, 'SNOUL', '64')).toBe(false);
    expect(matchesPersonnelScope({ ...employee, complex: 'SNOUL' }, units, 'ALL', '64')).toBe(false);
    expect(matchesPersonnelScope(employee, [], 'ALL', 'ALL')).toBe(true);
  });
  it('keeps one person visible in both assigned areas without duplicating their profile', () => {
    const scopes = [
      { ...units[0], name: 'CGLĐ DP', parentId: 64 },
      { ...units[0], id: 2, name: 'CGLĐ LP', parentId: 66 },
    ];
    const shared = { ...employee, enterprise: 'CGLĐ DP · CGLĐ LP' };
    expect(matchesPersonnelScope(shared, scopes, 'KOUN_MOM', '64')).toBe(true);
    expect(matchesPersonnelScope(shared, scopes, 'KOUN_MOM', '66')).toBe(true);
  });
});
