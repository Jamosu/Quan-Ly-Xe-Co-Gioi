import { FleetBorrowingsService } from './fleet-borrowings.service';
import { Role, Unit } from '@prisma/client';
import { AllocationWorkflowService, workflowActions } from './allocation-workflow.service';
import { requestPermission } from '../permissions/permission-catalog';
const actor = (permissions: object) => ({ id: 1, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 16, permissionGroup: { code: 'A04', isActive: true, permissions } });
it('allows A06 confirmation only for participating units in scope', () => {
  const user = actor({ allocation: ['view', 'confirm'] });
  user.permissionGroup.code = 'A06';
  const row = { complexCode: 'KM', fromUnitId: 1, toUnitId: 2, kind: 'TRANSFER', workflowVersion: 1, stage: 'HANDED_OVER' } as const;
  expect(workflowActions(row, user, [1,2], ['KM'])).toContain('receive');
  expect(workflowActions(row, user, [1], ['KM'])).not.toContain('receive');
  expect(workflowActions({ ...row, stage: 'READY_TO_HANDOVER' }, user, [1], ['KM'])).toContain('handover');
});
it('restricts the A04 roster to assigned teams without enabling creation', async () => {
  const unit = { id: 7, complexCode: Unit.KOUN_MOM, code: 'XN7', name: 'XN 7' };
  const db = {
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([unit]) },
    vehicleType: { findMany: jest.fn().mockResolvedValue([]) },
    vehicle: { findMany: jest.fn().mockResolvedValue([{ id: 1, managementUnitId: 7 }]) },
    agriculturalImplement: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new AllocationWorkflowService(db as never);
  jest.spyOn(service, 'historyScope').mockResolvedValue({ ids: [7], broad: [], where: {} });
  const result = await service.context(actor({ allocation: ['view'], menuAllocation: ['view'] }));
  expect(result.canRecordSigned).toBe(false);
  expect(result.assets).toHaveLength(1);
  for (const model of [db.vehicle, db.agriculturalImplement]) {
    expect(model.findMany.mock.calls[0][0].where.managementUnitId).toEqual({ in: [7] });
  }
  for (const permission of ['allocation', 'menuAllocation']) {
    expect((await service.context(actor({ [permission]: ['view'] }))).assets).toEqual([]);
  }
});

it('does not grant receiving for another unit or for missing/revoked group permission', () => {
  const row = { stage: 'HANDED_OVER', fromUnitId: 1, toUnitId: 2, complexCode: 'KOUN_MOM', kind: 'TRANSFER' } as never;
  expect(workflowActions(row, actor({ allocation: ['view', 'confirm'] }), [2], [])).toContain('receive');
  expect(workflowActions(row, actor({ allocation: ['view', 'confirm'] }), [1], [])).not.toContain('receive');
  expect(workflowActions(row, actor({ allocation: ['view'] }), [2], [])).not.toContain('receive');
});
it.each(['A04','A05'])('keeps dispatch and final decisions separate from request editing for %s', async code => {
  const user = actor({ vehicleRequests: ['view','edit','approve','confirm'], allocation: ['view','create'], borrowing: ['view','create'] });
  user.permissionGroup.code = code;
  const service = new AllocationWorkflowService({} as never);
  const linked = { requestId: 7 } as never;
  await expect(service.propose(linked, user)).rejects.toThrow('điều phối');
  await expect(new FleetBorrowingsService({} as never).create(linked, user)).rejects.toThrow('điều phối');
  for (const action of (code === 'A05' ? ['mark_seen','consider','decide'] : ['decide']))
    await expect(service.planRequest(1, { action } as never, user)).rejects.toThrow('Chưa được cấp');
});
it.each(['A02','A03','A06'])('limits proposals to granted complexes for %s', async code => {
  const user = actor({ vehicleRequests: ['view','edit'] });
  user.permissionGroup.code = code;
  const updatedAt = new Date();
  const dto = { action: 'propose', plan: 'TRANSFER', note: 'Đề xuất', expectedUpdatedAt: updatedAt.toISOString() };
  const row = { managementUnit: { complexCode: 'KOUN_MOM' }, managementUnitId: 2, stage: 'SUBMITTED', updatedAt, events: [] };
  const unit = { id: 2, status: 'ACTIVE', complexCode: 'KOUN_MOM' };
  const update = jest.fn().mockResolvedValue({ stage: 'PROPOSED' });
  const tx = {
    $queryRaw: jest.fn(), user: { findUniqueOrThrow: async () => ({}) },
    fleetVehicleRequest: { findUnique: async () => row, update },
    driverManagementUnit: { findUnique: async () => unit, findMany: async () => [unit] },
    driverManagementAccessScope: { findFirst: jest.fn().mockResolvedValueOnce({}) },
  };
  const service = new AllocationWorkflowService({ $transaction: (run: (db: typeof tx) => unknown) => run(tx) } as never);
  await expect(service.planRequest(1, dto, user)).resolves.toEqual({ stage: 'PROPOSED' });
  await expect(service.planRequest(1, { ...dto, action: 'decide' }, user)).rejects.toThrow('Chưa được cấp');
  await expect(service.planRequest(1, dto, user)).rejects.toThrow('toàn KLH');
  await expect(service.createRequest({} as never, user)).rejects.toThrow('Chưa có quyền');
  expect(update).toHaveBeenCalledTimes(1);
});
it.each(['A04','A05'])('creates requests for an active assigned team only for %s', async code => {
  const user = actor({ vehicleRequests: ['view','create'] });
  user.permissionGroup.code = code;
  const unit = { id: 2, status: 'ACTIVE', complexCode: 'KOUN_MOM', level: 'TEAM', unitType: 'DOI' };
  const create = jest.fn().mockResolvedValue({ id: 1 });
  const tx = {
    driverManagementUnit: { findUnique: async () => unit, findMany: async () => [unit] },
    driverManagementAccessScope: { findMany: async () => [{ managementUnitId: 2, complexCode: unit.complexCode }] },
    user: { findUniqueOrThrow: async () => ({}) }, vehicleType: { findFirst: async () => ({ id: 1 }) },
    fleetVehicleRequest: { create },
  };
  const service = new AllocationWorkflowService({ $transaction: (run: (db: typeof tx) => unknown) => run(tx) } as never);
  const dto = { managementUnitId: 2, vehicleTypeId: 1, quantity: 1, startAt: '2026-12-15', endAt: '2026-12-16', purpose: 'Đào đất', reason: 'Thiếu xe' };
  await expect(service.createRequest(dto, user)).resolves.toEqual({ id: 1 });
  unit.level = 'OWNER';
  await expect(service.createRequest(dto, user)).rejects.toThrow('Chọn đơn vị');
  unit.level = 'TEAM';
  unit.id = 3;
  await expect(service.createRequest({ ...dto, managementUnitId: 3 }, user)).rejects.toThrow('ngoài phạm vi');
  expect(create).toHaveBeenCalledTimes(1);
});
it('requires broad Ban scope to receive a recall', () => {
  const row = { stage: 'HANDED_OVER', fromUnitId: 1, toUnitId: null, complexCode: 'KOUN_MOM', kind: 'RECALL' } as never;
  expect(workflowActions(row, actor({ allocation: ['view', 'confirm'] }), [1], [])).not.toContain('receive');
  expect(workflowActions(row, actor({ allocation: ['view', 'confirm'] }), [1], ['KOUN_MOM'])).toContain('receive');
});
it('maps multipart authorization from the route before the interceptor decodes body', () => {
  expect(requestPermission('/allocation-workflow/1/receive', 'PATCH', {})).toMatchObject({ screens: ['allocation'], action: 'confirm' });
  expect(requestPermission('/allocation-workflow/1/prepare_handover', 'PATCH', {})).toMatchObject({ action: 'approve' });
  expect(requestPermission('/allocation-workflow/requests/1', 'PATCH', { action: 'decide' })).toMatchObject({ screens: ['vehicleRequests'], action: 'approve' });
});
it('lets A03 record the external TGĐ decision using edit without receiving other approval powers',()=>{
  const a03={...actor({allocation:['view','edit']}),permissionGroup:{code:'A03',isActive:true,permissions:{allocation:['view','edit']}}};
  const row:any={stage:'PROPOSED',complexCode:'KOUN_MOM',kind:'RECALL',fromUnitId:2,toUnitId:null};
  expect(workflowActions(row,a03,[1,2],['KOUN_MOM'])).not.toContain('decision');
  expect(workflowActions({...row,stage:'REVIEWED'},a03,[1,2],['KOUN_MOM'])).toContain('decision');
  expect(workflowActions(row,a03,[1,2],[])).not.toContain('decision');
  expect(workflowActions({...row,stage:'DECIDED'} as never,a03,[1,2],['KOUN_MOM'])).not.toContain('prepare_handover');
  expect(requestPermission('/allocation-workflow/1/decision','PATCH',{}, {}, 'A03').action).toBe('edit');
  expect(requestPermission('/allocation-workflow/1/decision','PATCH',{}, {groupCode:'A03'}).action).toBe('approve');
});
