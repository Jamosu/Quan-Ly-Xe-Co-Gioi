import { Role, Unit } from '@prisma/client';
import { DiaryRemindersService } from './diary-reminders.service';

const dto = { date: '2026-01-01', clientRequestId: '66321da4-1c09-47c6-b232-578b7c9f9330' };
const actor = { id: 4, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroup: { code: 'A04', isActive: true, permissions: { workReminders: ['view', 'create'] } } };
function setup() {
  const db = { $transaction: jest.fn(), $queryRaw: jest.fn().mockResolvedValue([]), alertEvent: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() }, fleetDailyReport: { count: jest.fn().mockResolvedValue(0) }, user: { findMany: jest.fn().mockResolvedValue([{ id: 8, fullName: 'Tài xế A' }]) }, operationalAuditLog: { create: jest.fn() } };
  db.$transaction.mockImplementation(fn => fn(db));
  const reports = { assignments: jest.fn().mockResolvedValue([{ id: 7, driverEmployeeId: 18, managementUnitId: 3, vehicleId: 2, implementId: null, title: 'Ủi đường', workLocation: '7.2', snapshotJson: { driverName: 'Tài xế A' } }]) };
  return { db, reports, service: new DiaryRemindersService(db as never, reports as never) };
}
it('targets the assigned driver account, includes the exact date/task link and records the sender', async () => {
  const { db, service } = setup();
  expect(await service.send(7, dto, actor)).toMatchObject({ sent: 1, driverName: 'Tài xế A' });
  expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ employeeRecordId: 18, role: 'DRIVER', isActive: true }) }));
  expect(db.alertEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ driverId: 8, targetUrl: '/nhap-bao-cao-ngay/theo-cong-viec?assignmentId=7&date=2026-01-01', metadataJson: expect.objectContaining({ actorId: 4 }) }) });
  expect(db.operationalAuditLog.create).toHaveBeenCalled();
});
it('rejects a driver, a missing grant, an out-of-scope assignment and an already submitted diary', async () => {
  const { db, reports, service } = setup();
  await expect(service.send(7, dto, { ...actor, role: Role.DRIVER })).rejects.toThrow();
  await expect(service.send(7, dto, { ...actor, permissionGroup: { ...actor.permissionGroup, permissions: {} } })).rejects.toThrow();
  await expect(service.send(99, dto, actor)).rejects.toThrow('không thuộc');
  expect(db.alertEvent.create).not.toHaveBeenCalled();
  db.fleetDailyReport.count.mockResolvedValue(1);
  await expect(service.send(7, dto, actor)).rejects.toThrow('đã gửi');
  expect(reports.assignments).toHaveBeenCalledWith(dto.date, actor);
});
it('deduplicates transport retries and refuses to send to an unlinked employee', async () => {
  const { db, service } = setup();
  db.alertEvent.findUnique.mockResolvedValue({ id: 1 } as never);
  expect(await service.send(7, dto, actor)).toMatchObject({ repeatedRequest: true });
  expect(db.alertEvent.create).not.toHaveBeenCalled();
  db.alertEvent.findUnique.mockResolvedValue(null);
  db.user.findMany.mockResolvedValue([]);
  await expect(service.send(7, dto, actor)).rejects.toThrow('chưa có tài khoản');
});
