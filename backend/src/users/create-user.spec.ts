import { ConflictException } from '@nestjs/common';
import { Role, Unit } from '@prisma/client';
import { UsersService } from './users.service';

describe('Create an account from an employee', () => {
  const dto = { employeeRecordId: 94, code: 'QLTH-CG-001', username: 'cg.sample', password: 'sample-only', fullName: 'Tên gửi từ trình duyệt', role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
  const employee = { id: 94, fullName: 'Tên trong danh mục', phone: '0900000001', email: 'employee@example.com', complex: 'KOUN_MOM', status: 'Đang làm việc', softwareRole: 'A03' };
  function fixture(value = employee) {
    const tx = {
      user: { create: jest.fn().mockResolvedValue({ id: 10 }), findFirst: jest.fn().mockResolvedValue(null) },
      employeeRecord: { findUnique: jest.fn().mockResolvedValue(value) },
    };
    const db = { user: { findUnique: jest.fn().mockResolvedValue(null) }, $transaction: jest.fn(fn => fn(tx)) };
    return { tx, db, service: new UsersService(db as never, {} as never) };
  }
  it('uses employee contact details and returns no password hash', async () => {
    const f = fixture();
    await f.service.create(dto);
    expect(f.tx.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ employeeRecordId: 94, fullName: employee.fullName, phone: employee.phone }),
    }));
    expect(f.tx.user.create.mock.calls[0][0].select.passwordHash).toBeUndefined();
  });
  it('rejects employees without email before writing an account', async () => {
    const f = fixture({ ...employee, email: '' });
    await expect(f.service.create(dto)).rejects.toThrow('email hợp lệ');
    expect(f.tx.user.create).not.toHaveBeenCalled();
  });
  it('requires an employee software role before writing an account', async () => {
    const f = fixture({ ...employee, softwareRole: 'EMPLOYEE' });
    await expect(f.service.create(dto)).rejects.toThrow('Phân vai trò phần mềm');
    expect(f.tx.user.create).not.toHaveBeenCalled();
  });
  it('rejects employees with an existing Fleet account', async () => {
    const f = fixture();
    f.tx.user.findFirst.mockResolvedValue({ id: 8 });
    await expect(f.service.create(dto)).rejects.toBeInstanceOf(ConflictException);
    expect(f.tx.user.create).not.toHaveBeenCalled();
  });
});
