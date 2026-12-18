import { assertEmployeeSoftwareAccess, validateSoftwareRole } from './employee-software-role';
import { assertFleetDriverEmployee } from './fleet-driver-access';
import { eligibleUnitPersonnel } from './unit-personnel';

describe('employee software roles', () => {
  const account = { role: 'FARM_MANAGER', application: 'FLEET' };
  it('admits web accounts on their permission group, independently of the employee catalog', () => {
    expect(() => assertEmployeeSoftwareAccess(account, null)).not.toThrow();
    expect(() => assertEmployeeSoftwareAccess(account, { softwareRole: 'EMPLOYEE', status: 'Đang làm việc' })).not.toThrow();
    expect(() => assertEmployeeSoftwareAccess({ role: 'SUPER_ADMIN', code: 'QLTH-1', application: 'FLEET' }, null)).not.toThrow();
    expect(() => validateSoftwareRole(['A04', 'A05'])).toThrow();
    expect(() => validateSoftwareRole('A07')).toThrow();
  });
  it('still closes an account whose linked personnel record has left', () => {
    expect(() => assertEmployeeSoftwareAccess(account, { softwareRole: 'A04', status: 'Đã nghỉ việc' })).toThrow('ngưng làm việc');
    expect(() => assertEmployeeSoftwareAccess({ role: 'SUPER_ADMIN', code: 'ADMIN', application: 'FLEET' }, null)).not.toThrow();
  });
  it('keeps repair staff on an active group, the workshop role and one KLH', () => {
    const repair = { role: 'WORKSHOP_MANAGER', application: 'FLEET', unit: 'KOUN_MOM', permissionGroup: { code: 'REPAIR_STAFF', isActive: true } };
    expect(() => assertEmployeeSoftwareAccess(repair, null)).not.toThrow();
    expect(() => assertEmployeeSoftwareAccess({ ...repair, unit: 'TOAN_KLH' }, null)).toThrow('Nhân sự sửa chữa');
    expect(() => assertEmployeeSoftwareAccess({ ...repair, permissionGroup: { code: 'REPAIR_STAFF', isActive: false } }, null)).toThrow('Nhân sự sửa chữa');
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
