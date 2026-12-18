import { assertEmployeeSoftwareAccess, validateSoftwareRole } from './employee-software-role';
import { assertFleetDriverEmployee } from './fleet-driver-access';
import { eligibleUnitPersonnel } from './unit-personnel';

describe('employee software roles', () => {
  const account = { role: 'FARM_MANAGER', application: 'FLEET' };
  it('blocks ordinary employees even if an old account still has a permission group', () => {
    expect(() => assertEmployeeSoftwareAccess(account, { softwareRole: 'EMPLOYEE', status: 'Đang làm việc' })).toThrow('chưa được phân vai trò');
    expect(() => assertEmployeeSoftwareAccess(account, { softwareRole: 'A04', status: 'Đang làm việc' })).not.toThrow();
    expect(() => validateSoftwareRole(['A04', 'A05'])).toThrow();
    expect(() => validateSoftwareRole('A07')).toThrow();
  });
  it('blocks resigned personnel independently of the account active flag, and preserves the independent Admin', () => {
    expect(() => assertEmployeeSoftwareAccess(account, { softwareRole: 'A04', status: 'Đã nghỉ việc' })).toThrow('ngưng làm việc');
    expect(() => assertEmployeeSoftwareAccess({ role: 'SUPER_ADMIN', code: 'ADMIN', application: 'FLEET' }, null)).not.toThrow();
    expect(() => assertEmployeeSoftwareAccess({ role: 'SUPER_ADMIN', code: 'QLTH-1', application: 'FLEET' }, null)).toThrow();
  });
  it('admits only Admin-approved Workspace accounts without an employee record', () => {
    expect(() => assertEmployeeSoftwareAccess({ ...account, code: 'SSO-WS-73-1' }, null)).not.toThrow();
    expect(() => assertEmployeeSoftwareAccess({ ...account, code: 'INPUT-1-NV' }, null)).toThrow('chưa được phân vai trò');
    expect(() => assertEmployeeSoftwareAccess({ ...account, code: 'SSO-1-abc' }, null)).toThrow('chưa được phân vai trò');
    expect(() => assertEmployeeSoftwareAccess({ ...account, role: 'WORKSHOP_MANAGER', code: 'SSO-WS-73-1' }, null)).toThrow();
    expect(() => assertEmployeeSoftwareAccess({ ...account, code: 'SSO-WS-73-1' }, { softwareRole: 'EMPLOYEE', status: 'Đang làm việc' })).toThrow('chưa được phân vai trò');
  });
  it('uses A04 rather than an HRM job title to select a mechanical head', () => {
    expect(eligibleUnitPersonnel({ position: 'Trưởng cơ giới XN', softwareRole: 'EMPLOYEE' })).toBe(false);
    expect(eligibleUnitPersonnel({ position: 'Trưởng phòng cơ khí', softwareRole: 'A04' })).toBe(true);
  });
  it('keeps explicitly designated drivers eligible when their HRM title changes', () => {
    expect(() => assertFleetDriverEmployee(1, { id: 1, position: 'Công nhân cơ giới', isFleetDriver: true, status: 'Đang làm việc' })).not.toThrow();
    expect(() => assertFleetDriverEmployee(1, { id: 1, isFleetDriver: true, status: 'Đã nghỉ việc' })).toThrow();
  });
});
