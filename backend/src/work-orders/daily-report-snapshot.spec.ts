import { Role, Unit } from '@prisma/client';
import { WorkOrdersService } from './work-orders.service';

it('stores both driver values and the manager revision in the same transaction without trusting client actor IDs', async () => {
  const oldReport = { id: 71, status: 'SUBMITTED_ON_TIME', submittedByType: 'DRIVER', submittedByUserId: 5, quantityToday: 0, actualHours: 6, unit: 'm3', updatedAt: new Date('2026-10-27T09:00:00Z') };
  const tx = {
    $queryRaw: jest.fn(), operationalWorkOrder: { findUnique: jest.fn().mockResolvedValue({ id: 21, type: 'DISPATCH', category: 'UNIT_DISPATCH', status: 'IN_PROGRESS', unit: 'KOUN_MOM', targetQuantity: 20, completedQuantity: 0, targetUnit: 'm3', version: 1 }), update: jest.fn() },
    dispatchOrder: { findUnique: jest.fn().mockResolvedValue({ id: 31, workOrderId: 21, driverId: 5, status: 'WORKING', dailyReport: oldReport }) },
    dailyReport: { upsert: jest.fn().mockImplementation(({ update }) => Promise.resolve({ ...oldReport, ...update, updatedAt: new Date('2026-10-27T10:00:00Z') })) }, workOrderEvent: { create: jest.fn() },
  };
  const db = { $transaction: jest.fn(callback => callback(tx)) };
  await new WorkOrdersService(db as never, {} as never).saveDailyReport(21, { dispatchOrderId: 31, expectedVersion: 1, quantityToday: 19, actualHours: 7, managerReason: 'Đối chiếu thực tế', submittedByUserId: 5 } as never, { id: 10, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH, application: 'UNIT_DISPATCH' });
  expect(tx.workOrderEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 10, payload: expect.objectContaining({
    previousReportSnapshot: expect.objectContaining({ actorId: 5, submittedByType: 'DRIVER', quantityToday: 0, actualHours: 6 }),
    reportSnapshot: expect.objectContaining({ actorId: 10, submittedByType: 'MANAGER', quantityToday: 19, actualHours: 7 }),
  }) }) }));
});
