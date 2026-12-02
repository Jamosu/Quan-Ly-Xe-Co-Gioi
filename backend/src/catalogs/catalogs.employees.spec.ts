import { CatalogsService } from './catalogs.service';
import { PrismaService } from '../prisma/prisma.service';

describe('partial employee edits', () => {
  const oldEmployee = { id: 1, empCode: 'NV-01', fullName: 'Nhân viên', position: 'Chuyên viên Ban Cơ giới', status: 'Đang làm việc' };
  const employeeRecord = { update: jest.fn(), create: jest.fn(), findUnique: jest.fn() };
  const db: any = { employeeRecord, driverManagementUnit: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() } };
  db.$transaction = jest.fn(callback => callback(db));
  const service = new CatalogsService(db as unknown as PrismaService);
  beforeEach(() => { jest.clearAllMocks(); employeeRecord.findUnique.mockResolvedValue(oldEmployee); employeeRecord.update.mockResolvedValue(oldEmployee); employeeRecord.create.mockResolvedValue(oldEmployee); });
  it('does not clear hidden salary or allowance fields when saving the simplified form', async () => {
    await service.updateEmployee(1, { fullName: 'Nhân viên', phone: '0900000000' });
    expect(employeeRecord.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ baseSalary: undefined, coefficients: undefined, insuranceSalary: undefined, allowancesJson: undefined, licenseClass: undefined, healthCheckExpiryDate: undefined }) }));
  });
  it('preserves numeric zero and honors explicit clearing without inserting sample salary defaults', async () => {
    await service.updateEmployee(1, { baseSalary: 0, coefficients: 0, insuranceSalary: null, allowancesJson: [] });
    expect(employeeRecord.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ baseSalary: 0, coefficients: 0, insuranceSalary: null, allowancesJson: [] }) }));
    await service.createEmployee({ empCode: 'NV-01', fullName: 'Nhân viên' });
    expect(employeeRecord.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ baseSalary: undefined, coefficients: undefined, allowancesJson: undefined }) }));
  });
  it('rejects a stale form before writing and permits an explicit email clear on the latest version', async () => {
    const current = { ...oldEmployee, email: 'employee@example.com', updatedAt: new Date('2026-12-02T02:00:00.000Z') };
    employeeRecord.findUnique.mockResolvedValue(current);
    await expect(service.updateEmployee(1, { phone: '0900000000', expectedUpdatedAt: '2026-12-02T01:00:00.000Z' }))
      .rejects.toMatchObject({ status: 409 });
    expect(employeeRecord.update).not.toHaveBeenCalled();
    await service.updateEmployee(1, { email: '', expectedUpdatedAt: current.updatedAt.toISOString() });
    expect(employeeRecord.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 1, updatedAt: current.updatedAt }, data: expect.objectContaining({ email: '' }),
    }));
  });
  it('preserves team leader designation across job changes and clears it on explicit request', async () => {
    const driver = { ...oldEmployee, position: 'Tài xế', isTeamLeader: true };
    employeeRecord.findUnique.mockResolvedValue(driver); employeeRecord.update.mockResolvedValue(driver);
    await service.updateEmployee(1, { phone: '0900000000' });
    expect(employeeRecord.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ isTeamLeader: true }) }));
    await service.updateEmployee(1, { position: 'Kế hoạch XN' });
    expect(employeeRecord.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ isTeamLeader: true }) }));
    await service.updateEmployee(1, { isTeamLeader: false });
    expect(employeeRecord.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ isTeamLeader: false }) }));
    expect(db).not.toHaveProperty('user');
  });
});
