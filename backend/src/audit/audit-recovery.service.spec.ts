import { Role } from '@prisma/client';
import { ARCHIVED_SAMPLE_ACCOUNT_PREFIX } from '../common/utils/organization-sample-archive';
import { AuditController } from './audit.controller';
import { AuditRecoveryService } from './audit-recovery.service';

const path = '/danh-muc/nhan-vien';
const saved = { id: 12, empCode: 'NV-12', fullName: 'Nhân viên', status: 'Hoạt động', createdAt: '2026-12-01T02:00:00.000Z', phone: '123', email: null };
const deleted = { id: 5, entityType: 'EMPLOYEE_RECORD', entityId: saved.id, action: 'EMPLOYEE_DELETE', oldValue: saved, newValue: { recoveryVersion: 1 } };

function fixture() {
  const tx = {
    operationalAuditLog: { findUnique: jest.fn().mockResolvedValue(deleted), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 8 }) },
    employeeRecord: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    user: { findUnique: jest.fn(), update: jest.fn() },
  };
  const db = { ...tx, $transaction: jest.fn(callback => callback(tx)) };
  return { service: new AuditRecoveryService(db as never), tx };
}

it('previews and restores a deleted employee with the original ID, then audits the recovery', async () => {
  const { service, tx } = fixture();
  expect(await service.preview(5)).toMatchObject({ path, target: 'NV-12 · Nhân viên' });
  expect(tx.employeeRecord.create).not.toHaveBeenCalled();
  await expect(service.restore(5, 1, 'Xóa nhầm')).resolves.toEqual({ id: 8, path });
  expect(tx.employeeRecord.create).toHaveBeenCalledWith({ data: expect.objectContaining({ id: 12, empCode: 'NV-12', createdAt: new Date(saved.createdAt) }) });
  expect(tx.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 1, entityId: 5, action: 'AUDIT_RESTORE' }) }));
});

it('rejects duplicate restore requests and a replacement using the same employee code', async () => {
  const { service, tx } = fixture();
  tx.operationalAuditLog.findFirst.mockResolvedValueOnce({ id: 8 });
  await expect(service.restore(5, 1, 'Khôi phục')).rejects.toMatchObject({ status: 409 });
  tx.employeeRecord.findFirst.mockResolvedValueOnce({ id: 14 });
  await expect(service.restore(5, 1, 'Khôi phục')).rejects.toMatchObject({ status: 409 });
  expect(tx.employeeRecord.create).not.toHaveBeenCalled();
});

it('only undoes contact edits while the record still matches the audited version', async () => {
  const { service, tx } = fixture();
  const updatedAt = new Date('2026-12-14T14:15:00.000Z');
  const before = { ...saved, updatedAt: saved.createdAt };
  const after = { ...saved, updatedAt: updatedAt.toISOString(), email: 'example@example.invalid' };
  tx.operationalAuditLog.findUnique.mockResolvedValue({ ...deleted, action: 'EMPLOYEE_UPDATE', oldValue: before, newValue: after });
  tx.employeeRecord.findUnique.mockResolvedValueOnce({ ...after, updatedAt: new Date(updatedAt.getTime() + 1000) });
  await expect(service.restore(5, 1, 'Sai email')).rejects.toMatchObject({ status: 409 });
  expect(tx.employeeRecord.update).not.toHaveBeenCalled();
  tx.employeeRecord.findUnique.mockResolvedValueOnce({ ...after, updatedAt });
  await service.restore(5, 1, 'Sai email');
  expect(tx.employeeRecord.update).toHaveBeenCalledWith({ where: { id: 12, updatedAt }, data: { email: null } });
});

it('returns an archived sample to the users list without reactivating its credentials', async () => {
  const { service, tx } = fixture();
  const notes = ARCHIVED_SAMPLE_ACCOUNT_PREFIX + '\nGhi chú cũ';
  tx.operationalAuditLog.findUnique.mockResolvedValue({ ...deleted, entityType: 'HTTP_REQUEST', action: 'FLEET_SAMPLE_ACCOUNT_ARCHIVE', oldValue: { username: 'demo.test', isActive: true } });
  tx.user.findUnique.mockResolvedValue({ id: 12, username: 'demo.test', application: 'FLEET', isActive: false, notes });
  expect(await service.preview(5)).toMatchObject({ changes: [{ restored: 'Ngưng hoạt động' }] });
  await service.restore(5, 1, 'Đối chiếu lại');
  expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 12, isActive: false, notes }, data: { notes: 'Ghi chú cũ' } });
});

it('rejects ordinary HTTP logs without snapshots and restricts recovery to Fleet Admin', async () => {
  const { service, tx } = fixture();
  tx.operationalAuditLog.findUnique.mockResolvedValue({ ...deleted, entityType: 'HTTP_REQUEST', action: 'DELETE', newValue: { status: 200 } });
  await expect(service.restore(5, 1, 'Xóa nhầm')).rejects.toMatchObject({ status: 400 });
  const controller = new AuditController({} as never, service);
  expect(() => controller.restore(5, { reason: 'Xóa nhầm' }, { id: 7, role: Role.FARM_MANAGER })).toThrow('Admin Fleet');
  expect(() => controller.previewRestore(5, { id: 8, role: Role.SUPER_ADMIN, code: 'QLTH-CG' })).toThrow('Admin Fleet');
  expect(() => controller.previewRestore(5, { id: 10, role: Role.SUPER_ADMIN, application: 'UNIT_DISPATCH' })).toThrow('Admin Fleet');
  expect(tx.employeeRecord.create).not.toHaveBeenCalled();
});
