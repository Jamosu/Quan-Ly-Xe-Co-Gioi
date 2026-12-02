import { Role, Unit } from '@prisma/client';
import { workflowActions } from './allocation-workflow.service';
import { requestPermission } from '../permissions/permission-catalog';
const actor = (permissions: object) => ({ id: 1, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 16, permissionGroup: { code: 'A04', isActive: true, permissions } });
it('does not grant receiving for another unit or for missing/revoked group permission', () => {
  const row = { stage: 'HANDED_OVER', fromUnitId: 1, toUnitId: 2, complexCode: 'KOUN_MOM', kind: 'TRANSFER' } as never;
  expect(workflowActions(row, actor({ allocation: ['view', 'confirm'] }), [2], [])).toContain('receive');
  expect(workflowActions(row, actor({ allocation: ['view', 'confirm'] }), [1], [])).not.toContain('receive');
  expect(workflowActions(row, actor({ allocation: ['view'] }), [2], [])).not.toContain('receive');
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
  const row:any={stage:'PROPOSED',complexCode:'KOUN_MOM',kind:'INITIAL_ALLOCATION',toUnitId:2};
  expect(workflowActions(row,a03,[1,2],['KOUN_MOM'])).not.toContain('decision');
  expect(workflowActions({...row,stage:'REVIEWED'},a03,[1,2],['KOUN_MOM'])).toContain('decision');
  expect(workflowActions(row,a03,[1,2],[])).not.toContain('decision');
  expect(workflowActions({...row,stage:'DECIDED'} as never,a03,[1,2],['KOUN_MOM'])).not.toContain('prepare_handover');
  expect(requestPermission('/allocation-workflow/1/decision','PATCH',{}, {}, 'A03').action).toBe('edit');
  expect(requestPermission('/allocation-workflow/1/decision','PATCH',{}, {groupCode:'A03'}).action).toBe('approve');
});
