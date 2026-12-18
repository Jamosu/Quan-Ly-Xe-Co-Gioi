import { Role, Unit } from '@prisma/client';
import { AllocationWorkflowService, workflowActions } from './allocation-workflow.service';
import { SignedAllocationDto } from './dto/allocation-workflow.dto';

const actor = (code: string) => ({
  id: 1, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 1,
  permissionGroup: { code, isActive: true, permissions: { allocation: ['view', 'create'], menuAllocation: ['view'] } },
});
const dto: SignedAllocationDto = {
  kind: 'INITIAL_ALLOCATION', assets: [{ assetType: 'VEHICLE', assetId: 1 }], toUnitId: 2,
  requestedDate: '2026-12-12', reason: 'Đã ký', purpose: 'Cơ giới', handoverRef: 'BB-01',
  documentUrls: ['https://drive.google.com/file/d/signed/view'],
};

it('requires HTTPS proof and restricts the write to the authorized groups', async () => {
  const db = { $transaction: jest.fn() };
  const service = new AllocationWorkflowService(db as never);
  await expect(service.recordSigned(dto, actor('A05'))).rejects.toThrow('Chưa có quyền');
  await expect(service.recordSigned({ ...dto, documentUrls: [] }, actor('A04'))).rejects.toThrow('HTTPS');
  await expect(service.recordSigned({ ...dto, documentUrls: ['http://example.com/document'] }, actor('A03'))).rejects.toThrow('HTTPS');
  expect(db.$transaction).not.toHaveBeenCalled();
});

it('offers signed completion of a pending transfer only to an authorized actor managing the source', () => {
  const transfer = { workflowVersion: 1, kind: 'TRANSFER', stage: 'REVIEWED', fromUnitId: 1, toUnitId: 2, complexCode: 'KOUN_MOM' } as never;
  expect(workflowActions(transfer, actor('A04'), [1], [])).toContain('complete_signed');
  expect(workflowActions(transfer, actor('A04'), [2], [])).not.toContain('complete_signed');
  expect(workflowActions(transfer, actor('A05'), [1], [])).not.toContain('complete_signed');
  expect(workflowActions({ ...(transfer as object), stage: 'COMPLETED' } as never, actor('A04'), [1], [])).not.toContain('complete_signed');
});

describe('direct depot recall', () => {
  const request = { assets: dto.assets, destinationDepotId: 8, fromUnitId: 2 };
  const manager = (code: string) => ({ ...actor(code), application: 'FLEET' as const });
  const admin = { ...manager('A04'), role: Role.SUPER_ADMIN };
  function setup() {
    const vehicle = { managementUnitId: 2, assignedUnitCode: 'XN2', complexCode: 'KOUN_MOM', status: 'HOAT_DONG' };
    const empty = { findFirst: jest.fn().mockResolvedValue(null) };
    const tx = {
      $queryRaw: jest.fn(), user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 1, username: 'test' }) },
      driverManagementAccessScope: { findFirst: jest.fn().mockResolvedValue({}) },
      driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ code: 'XN2' }) },
      vehicle: { findUnique: jest.fn().mockResolvedValue(vehicle), findUniqueOrThrow: jest.fn().mockResolvedValue(vehicle), update: jest.fn() },
      operationalLocation: { findFirst: jest.fn().mockResolvedValue({ id: 8, name: 'Bãi thử' }) },
      fleetBorrowing: { findFirst: jest.fn() }, dispatchOrder: empty, transportOrder: empty,
      workExecutionSegment: empty, fleetDailyReport: empty, agriculturalImplement: { count: jest.fn().mockResolvedValue(0) },
      catalogItem: { findMany: jest.fn().mockResolvedValue([]) },
      fleetTransfer: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }) => ({ ...data, id: 24 })),
        update: jest.fn(({ data }) => ({ ...data, id: 24, kind: 'RECALL', requestedDate: new Date() })),
      },
      fleetWorkAssignment: { findMany: jest.fn().mockResolvedValue([]) },
      operationalAuditLog: { create: jest.fn() }, fleetDocument: { findMany: jest.fn().mockResolvedValue([]) },
      alertEvent: { upsert: jest.fn() },
    };
    const db = { $transaction: jest.fn(callback => callback(tx)) };
    return { db, tx, service: new AllocationWorkflowService(db as never) };
  }
  it('snapshots each selected asset type separately and skips assets without a type', async () => {
    const { service, tx } = setup();
    tx.driverManagementUnit.findUnique.mockResolvedValue({ id: 2, level: 'TEAM', status: 'ACTIVE', complexCode: 'KOUN_MOM' });
    tx.vehicle.findUnique.mockImplementation(({ where }) => ({
      managementUnitId: null, complexCode: 'KOUN_MOM', vehicleTypeId: [null, 10, 20, 10, null][where.id],
    }));
    tx.catalogItem.findMany.mockImplementation(({ where }) => where.type === 'REGION' ? [] : [{ id: 'J' + where.allowedVehicleTypes.some.id }]);
    await service.propose({ ...dto, documentUrls: [], assets: [1, 2, 3, 4].map(assetId => ({ assetId, assetType: 'VEHICLE' as const })) }, admin);
    expect(tx.fleetTransfer.create.mock.calls.map(([{ data }]) => data.workflow.purposeJobIds)).toEqual([['J10'], ['J20'], ['J10'], []]);
    expect(tx.catalogItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      status: 'HOAT_DONG', type: 'DISPATCH_JOB_ITEM', deletedUser: null, metadataJson: { path: '$.usage', equals: 'WORK' },
    }) }));
  });
  it.each([admin, manager('A02'), manager('A03')])('completes immediately, outside D+3, for $role', async current => {
    const { tx, service } = setup();
    await expect(service.recall(request, current)).resolves.toMatchObject([{stage:'COMPLETED'}]);
    expect(tx.fleetTransfer.findFirst).toHaveBeenCalledWith({ where: expect.objectContaining({
      OR: [{exceptionExplanationId:null},{kind:{not:'RECALL'}}],
    }) });
    expect(tx.fleetTransfer.create.mock.calls[0][0].data.exceptionExplanationId).toBeUndefined();
    expect(tx.vehicle.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      managementUnitId: null, assignedUnitCode: null, homeDepotId: 8, status: 'CHO_PHAN_CONG',
    }) }));
    expect(tx.operationalAuditLog.create).toHaveBeenCalledWith({data: expect.objectContaining({action:'ALLOCATION_DIRECT_RECALL'})});
  });
  it.each([
    { kind: 'RECALL', exceptionExplanationId: 19, independent: true },
    { kind: 'RECALL', exceptionExplanationId: null, independent: false },
    { kind: 'TRANSFER', exceptionExplanationId: null, independent: false },
  ])('checks a pending $kind linked to explanation $exceptionExplanationId', async pending => {
    const { service, tx } = setup();
    tx.fleetTransfer.findFirst.mockImplementation(({ where }) => {
      if (!where.stage.notIn || where.stage.notIn.includes('PROPOSED')) return null;
      const match = !where.OR || where.OR.some((part: { exceptionExplanationId?: null; kind?: { not: string } }) =>
        'exceptionExplanationId' in part ? part.exceptionExplanationId === pending.exceptionExplanationId
          : part.kind?.not !== pending.kind);
      return match ? { id: 20, stage: 'PROPOSED', ...pending } : null;
    });
    const result = service.recall(request, manager('A03'));
    if (pending.independent) {
      await expect(result).resolves.toMatchObject([{ id: 24, stage: 'COMPLETED' }]);
      expect(tx.fleetTransfer.update).toHaveBeenCalledTimes(1);
      expect(tx.fleetTransfer.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 24 } }));
      expect(tx.fleetTransfer.create.mock.calls[0][0].data.events[0].action).toBe('direct_recall');
    } else {
      await expect(result).rejects.toThrow('hồ sơ giao nhận đang xử lý');
      expect(tx.vehicle.update).not.toHaveBeenCalled();
    }
  });

  it('keeps unit restrictions, rejects stale selection and open loans', async () => {
    const { db, tx, service } = setup();
    await expect(service.recall(request, manager('A04'))).rejects.toThrow('Chưa có quyền');
    expect(db.$transaction).not.toHaveBeenCalled();
    tx.driverManagementAccessScope.findFirst.mockResolvedValueOnce(null);
    await expect(service.recall(request, manager('A03'))).rejects.toThrow('toàn KLH');
    await expect(service.recall({...request, fromUnitId: 5}, admin)).rejects.toThrow('đổi đơn vị');
    tx.fleetBorrowing.findFirst.mockResolvedValueOnce({id:4});
    await expect(service.recall(request, admin)).rejects.toThrow('phiếu mượn');
    expect(tx.vehicle.update).not.toHaveBeenCalled();
  });
});
