import { Role, Unit } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DriverManagementService } from './driver-management.service';
import { UpdateDriverManagementUnitDto } from './dto/driver-management.dto';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const employee = { id: 7, fullName: 'Người phụ trách', phone: '0900000000', complex: 'KOUN_MOM', status: 'Đang làm việc', position: 'Trưởng cơ giới XN', softwareRole: 'A04', empCode: 'NV-7' };
const setup = () => {
  let unit: any = { id: 10, name: 'XN Chuối DP1', complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'TEAM', mainDepotId: 3, responsibleEmployeeId: null, managerName: null, depots: [{ depotId: 3, depot: { type: 'DEPOT', active: true, complexCode: 'KOUN_MOM' } }] };
  const prisma: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    driverManagementUnit: { findUnique: jest.fn(async () => unit), update: jest.fn(async ({ data }) => { unit = { ...unit, ...data }; return unit; }) },
    employeeRecord: { findUnique: jest.fn().mockResolvedValue(employee), update: jest.fn(), create: jest.fn() },
    unitPersonnelAssignment: { create: jest.fn(), createMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
  };
  prisma.$transaction = jest.fn(callback => callback(prisma));
  return { prisma, service: new DriverManagementService(prisma), unit };
};

it('rejects a planner already assigned to another enterprise before changing any assignment', async () => {
  const { prisma, service } = setup();
  prisma.unitPersonnelAssignment.findFirst.mockResolvedValue({ employeeName: 'Nhân sự kế hoạch', managementUnit: { name: 'XN Chuối DP1' } });
  await expect(service.updateUnit(10, { plannerEmployeeIds: [7], expectedPlannerEmployeeIds: [] }, actor)).rejects.toThrow('đã được phân công tại XN Chuối DP1');
  expect(prisma.unitPersonnelAssignment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { employeeId: { in: [7] }, kind: 'PLANNER', endedAt: null, managementUnitId: { not: 10 }, employee: { complex: 'KOUN_MOM' } },
  }));
  expect(prisma.unitPersonnelAssignment.createMany).not.toHaveBeenCalled();
  expect(prisma.unitPersonnelAssignment.updateMany).not.toHaveBeenCalled();
});

it('binds the exact employee, records a separate history and leaves all depots and employee/account data untouched', async () => {
  const { prisma, service } = setup();
  const result = await service.updateUnit(10, { managerEmployeeId: 7, expectedEmployeeId: null }, actor);
  expect(result).toMatchObject({ responsibleEmployeeId: 7, managerName: employee.fullName, mainDepotId: 3 });
  expect(prisma.unitPersonnelAssignment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ employeeId: 7, employeeName: employee.fullName }) });
  expect(prisma.employeeRecord.update).not.toHaveBeenCalled();
  expect(prisma.employeeRecord.create).not.toHaveBeenCalled();
  expect(prisma.driverManagementUnit.update.mock.calls[0][0].data).not.toHaveProperty('mainDepotId');
});
it('does not substitute a report driver leader for enterprise mechanical responsibility', async () => {
 const {prisma,service}=setup();prisma.employeeRecord.findUnique.mockResolvedValue({...employee,position:'Tài xế', softwareRole: 'EMPLOYEE', isTeamLeader:true});
 await expect(service.updateUnit(10,{managerEmployeeId:7,expectedEmployeeId:null},actor)).rejects.toThrow('Trưởng cơ giới XN');
 expect(prisma.driverManagementUnit.update).not.toHaveBeenCalled();
});

it('rejects stale personnel changes and any attempt to change depots while changing the person', async () => {
  const { prisma, service } = setup();
  await expect(service.updateUnit(10, { managerEmployeeId: 7, expectedEmployeeId: 99 }, actor)).rejects.toThrow('vừa thay đổi');
  await expect(service.updateUnit(10, { managerEmployeeId: 7, depotIds: [3, 4] }, actor)).rejects.toThrow('không được đổi bãi');
  await expect(service.updateUnit(10, { managerEmployeeId: 7, mainDepotId: 4 }, actor)).rejects.toThrow('không được đổi bãi');
  expect(prisma.driverManagementUnit.update).not.toHaveBeenCalled();
});

it.each([{ ...employee, complex: 'SNOUL' }, { ...employee, status: 'Đã nghỉ việc' }, { ...employee, position: 'Tài xế', softwareRole: 'EMPLOYEE' }, null])('rejects ineligible employees without writing', async value => {
  const { prisma, service } = setup(); prisma.employeeRecord.findUnique.mockResolvedValue(value);
  await expect(service.updateUnit(10, { managerEmployeeId: 7 }, actor)).rejects.toThrow('Trưởng cơ giới XN');
  expect(prisma.driverManagementUnit.update).not.toHaveBeenCalled();
});

it('rejects name/phone spoofing and never overwrites identity data', async () => {
  const { prisma, service } = setup();
  await expect(service.updateUnit(10, { managerEmployeeId: 7, managerName: 'Người khác' }, actor)).rejects.toThrow('phải lấy từ hồ sơ');
  expect(prisma.employeeRecord.update).not.toHaveBeenCalled();
});

it('validates depot selection and nullable employee IDs for an explicit end of responsibility', async () => {
  for (const input of [{ managerEmployeeId: 0 }, { managerEmployeeId: -1 }, { managerEmployeeId: 1.5 }, { depotIds: [] }, { depotIds: [1, 1] }, { depotIds: [0] }, { depotIds: '1' }]) {
    expect((await validate(plainToInstance(UpdateDriverManagementUnitDto, input))).length).toBeGreaterThan(0);
  }
  expect(await validate(plainToInstance(UpdateDriverManagementUnitDto, { managerEmployeeId: null, expectedEmployeeId: 7 }))).toEqual([]);
});

it('applies the existing unit visibility check before returning separate employee history', async () => {
  const { prisma, service } = setup();
  prisma.driverManagementAccessScope = { findMany: jest.fn().mockResolvedValue([]) };
  prisma.unitPersonnelAssignment.findMany = jest.fn().mockResolvedValue([{ employeeId: 7, employeeName: employee.fullName }]);
  const manager = { ...actor, role: Role.FARM_MANAGER };
  await expect(service.personnelHistory(10, manager)).rejects.toThrow('ngoài phạm vi');
  expect(prisma.unitPersonnelAssignment.findMany).not.toHaveBeenCalled();
  prisma.driverManagementAccessScope.findMany.mockResolvedValue([{ complexCode: 'KOUN_MOM', managementUnitId: 10 }]);
  await expect(service.personnelHistory(10, manager)).resolves.toEqual([{ employeeId: 7, employeeName: employee.fullName }]);
});
