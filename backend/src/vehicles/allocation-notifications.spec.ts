import { AllocationWorkflowService } from './allocation-workflow.service';
import { Role, Unit } from '@prisma/client';
import { headerViewScope } from '../common/utils/header-view-scope';
const actor = { id:1,role:Role.FARM_MANAGER,unit:Unit.KOUN_MOM,permissionGroupId:1,permissionGroup:{code:'A04',isActive:true,permissions:{allocation:['view'],menuAllocationHistory:['view']}} };
it('limits A04 notices to transfer IDs from its own scoped records', async()=>{
  const selection = { complexCode: 'KOUN_MOM', unitId: 3 };
  const db:any = {
    fleetTransfer: { findMany: jest.fn(async () => {
      expect(headerViewScope.getStore()).toBe(selection);
      return [{ id: 12 }];
    }) },
    alertEvent: { findMany: jest.fn(() => ({
      then(resolve: (rows: Array<{ id: number; title: string; sourceId: string }>) => void) {
        expect(headerViewScope.getStore()).toBeUndefined();
        resolve([{ id: 99, title: 'Biên bản', sourceId: '12' }]);
      },
    })) },
  };
  const service=new AllocationWorkflowService(db);jest.spyOn(service as any,'scope').mockResolvedValue({ids:[3],broad:[]});
  const result = await headerViewScope.run(selection, () => service.notifications(actor, 'KOUN_MOM'));
  expect(db.fleetTransfer.findMany.mock.calls[0][0].where.OR).toEqual([{fromUnitId:{in:[3]}},{toUnitId:{in:[3]}},{complexCode:{in:[]}}]);
  expect(db.alertEvent.findMany.mock.calls[0][0].where.sourceId).toEqual({in:['12']});
  expect(result.items[0]).toMatchObject({id:'ALLOCATION:99',sourceType:'FLEET_ALLOCATION_NOTICE',isRead:false});
});
it('denies notices after history access is revoked without querying records',async()=>{
  const db:any={fleetTransfer:{findMany:jest.fn()}};const service=new AllocationWorkflowService(db);
  await expect(service.notifications({...actor,permissionGroup:{...actor.permissionGroup,permissions:{allocation:['view']}}})).rejects.toThrow('quyền');
  expect(db.fleetTransfer.findMany).not.toHaveBeenCalled();
});
