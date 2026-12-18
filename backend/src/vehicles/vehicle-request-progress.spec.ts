import { ForbiddenException } from '@nestjs/common';
import { Application, Role, Unit } from '@prisma/client';
import { AllocationWorkflowService } from './allocation-workflow.service';

const actor = { id: 1, application: Application.FLEET, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 16, permissionGroup: { code: 'A04', isActive: true, permissions: { vehicleRequests: ['view', 'confirm'] } } };
function fixture() {
  let row = { id: 7, managementUnitId: 10, managementUnit: { complexCode: 'KOUN_MOM' }, stage: 'SUBMITTED', events: [], updatedAt: new Date('2026-11-10T00:00:00Z') };
  const db = {
    $queryRaw: jest.fn(), $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
    user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ fullName: 'TCG kiểm thử' }) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 10, complexCode: 'KOUN_MOM' }]) },
    driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ id: 10, complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'TEAM' }), findMany: jest.fn().mockResolvedValue([{ id: 10, parentId: null, complexCode: 'KOUN_MOM' }, { id: 20, parentId: null, complexCode: 'KOUN_MOM' }]) },
    fleetVehicleRequest: { findUnique: jest.fn(async () => row), update: jest.fn(async ({ data }) => row = { ...row, ...data }) },
    fleetDocument: { findFirst: jest.fn().mockResolvedValue({ filename: 'proof.txt', content: Buffer.from('proof'), chunks: [] }) },
  };
  const service = new AllocationWorkflowService(db as never);
  const move = (action: string) => service.planRequest(7, { action, note: 'Đã đối chiếu', expectedUpdatedAt: row.updatedAt.toISOString() }, actor);
  return { db, service, move };
}
it('records seen and considering with actor history but never completes the request manually', async () => {
  const f = fixture();
  expect(await f.move('mark_seen')).toMatchObject({ stage: 'SEEN', events: [expect.objectContaining({ actorName: 'TCG kiểm thử', action: 'mark_seen' })] });
  expect(await f.move('consider')).toMatchObject({ stage: 'CONSIDERING' });
  await expect(f.move('mark_seen')).rejects.toThrow('chuyển bước');
  await expect(f.move('complete')).rejects.toBeInstanceOf(ForbiddenException);
});
it('denies another unit both status changes and document download before reading the file', async () => {
  const f = fixture();
  f.db.driverManagementAccessScope.findMany.mockResolvedValue([{ managementUnitId: 20, complexCode: 'KOUN_MOM' }]);
  await expect(f.move('consider')).rejects.toBeInstanceOf(ForbiddenException);
  await expect(f.service.requestDocument(7, 9, actor)).rejects.toBeInstanceOf(ForbiddenException);
  expect(f.db.fleetVehicleRequest.update).not.toHaveBeenCalled();
  expect(f.db.fleetDocument.findFirst).not.toHaveBeenCalled();
});
it('reads evidence only through the authorized request relation', async () => {
  const f = fixture();
  expect(await f.service.requestDocument(7, 9, actor)).toEqual({ filename: 'proof.txt', content: Buffer.from('proof') });
  expect(f.db.fleetDocument.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 9, requests: { some: { id: 7 } } } }));
});
