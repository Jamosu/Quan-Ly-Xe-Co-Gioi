import { changeUnitDriver } from './unit-drivers';

function fixture(code = 'A04') {
  const employee = { id: 4, complex: 'KM', team: 'XN', isFleetDriver: false, status: 'Đang làm việc',
    updatedAt: new Date(), accounts: [], licenseNumber: 'GX', licenseExpiryDate: '2030-01-01' };
  const db: any = {
    $transaction: (fn: any) => fn(db),
    driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ id: 10, name: 'XN', code: 'XN', complexCode: 'KM', status:'ACTIVE' }) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId:10, complexCode:'KM' }]) },
    employeeRecord: { findUnique: jest.fn().mockResolvedValue(employee), update: jest.fn().mockResolvedValue(employee), create: jest.fn().mockResolvedValue(employee) },
    fleetWorkAssignment: { count: jest.fn().mockResolvedValue(0) },
    operationalAuditLog: { create: jest.fn() },
  };
  const actor: any = { id: 6, role:'FARM_MANAGER', application:'FLEET', permissionGroup: { code, isActive:true, permissions:{
    unitDrivers: code === 'A05' ? ['view'] : ['view','create','edit','delete'], menuCatalogUnits:['view'] } } };
  const data = { managementUnitId:10, expectedUpdatedAt: employee.updatedAt.toISOString() };
  return { db, actor, data, employee };
}

it.each(['A03','A04'])('links and unlinks an employee without erasing employee data for %s', async code => {
  const { db, actor, employee, data } = fixture(code);
  await changeUnitDriver(db, actor,'create',{ ...data, employeeId:4, isTeamLeader:true });
  expect(db.employeeRecord.update.mock.calls[0][0].data).toEqual({ isFleetDriver:true, isTeamLeader:true });
  employee.isFleetDriver = true;
  await changeUnitDriver(db, actor,'delete',data,4);
  expect(db.employeeRecord.update.mock.calls[1][0].data).toEqual({ isFleetDriver:false, isTeamLeader:false });
  expect(db.operationalAuditLog.create).toHaveBeenCalledTimes(2);
});
it('creates a shared record once, deriving its unit from the assignment', async () => {
  const { db, actor } = fixture();
  await changeUnitDriver(db, actor,'create',{ managementUnitId:10, empCode:'TX', fullName:'Driver', phone:'123', licenseNumber:'123', licenseExpiryDate:'2030-12-31' });
  expect(db.employeeRecord.create.mock.calls[0][0].data).toMatchObject({ team:'XN', complex:'KM', phone:'123', isFleetDriver:true, isTeamLeader:false });
});
it('rejects stale, out-of-unit and protected fields and active assignments', async () => {
  const { db, actor, employee, data } = fixture();
  employee.isFleetDriver = true;
  await expect(changeUnitDriver(db, actor,'edit',{ ...data, softwareRole:'A06' },4)).rejects.toThrow('không được phép');
  await expect(changeUnitDriver(db, actor,'edit',{ ...data, expectedUpdatedAt:'old' },4)).rejects.toThrow('đã thay đổi');
  db.fleetWorkAssignment.count.mockResolvedValue(1);
  await expect(changeUnitDriver(db, actor,'delete',data,4)).rejects.toThrow('chưa kết thúc');
  employee.team = 'Other';
  await expect(changeUnitDriver(db, actor,'edit',data,4)).rejects.toThrow('không thuộc');
  await expect(changeUnitDriver(db, fixture('A05').actor,'delete',data,4)).rejects.toThrow('quyền');
  expect(db.employeeRecord.update).not.toHaveBeenCalled();
});
