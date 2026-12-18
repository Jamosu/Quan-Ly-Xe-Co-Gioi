import { AllocationWorkflowService } from './allocation-workflow.service';
import { Role, Unit } from '@prisma/client';
const actor = { id:1,role:Role.FARM_MANAGER,unit:Unit.KOUN_MOM,permissionGroupId:1,permissionGroup:{code:'A02',isActive:true,permissions:{allocation:['view','approve'],menuAllocationDecisions:['view']}} };
it('queries pending workflow records only inside broad permitted complexes',async()=>{
  const db:any={vehicleType:{findMany:jest.fn().mockResolvedValue([])},vehicle:{findMany:jest.fn().mockResolvedValue([])},agriculturalImplement:{findMany:jest.fn().mockResolvedValue([])},driverManagementUnit:{findMany:jest.fn().mockResolvedValue([])},fleetTransfer:{findMany:jest.fn().mockResolvedValue([{id:1,stage:'REVIEWED',complexCode:'KOUN_MOM'}])}};
  const service=new AllocationWorkflowService(db);jest.spyOn(service as any,'scope').mockResolvedValue({ids:[3],broad:['KOUN_MOM']});
  const result=await service.decisions(actor);
  expect(db.fleetTransfer.findMany.mock.calls[0][0].where).toEqual({workflowVersion:1,stage:{in:['PROPOSED','REVIEWED']},complexCode:{in:['KOUN_MOM']}});
  expect(result.records[0].allowedActions).toContain('decision');
  expect(result.assets).toEqual([]);
});
it('denies a missing menu and prevents unit-only scope from accessing the queue',async()=>{
  const db:any={fleetTransfer:{findMany:jest.fn()}};const service=new AllocationWorkflowService(db);
  await expect(service.decisions({...actor,permissionGroup:{...actor.permissionGroup,permissions:{allocation:['view','approve']}}})).rejects.toThrow('menu');
  jest.spyOn(service as any,'scope').mockResolvedValue({ids:[3],broad:[]});
  await expect(service.decisions(actor)).rejects.toThrow('phạm vi');
  expect(db.fleetTransfer.findMany).not.toHaveBeenCalled();
});
it('lets ungrouped Admin see the queue across complexes without A-group membership',async()=>{
  const db:any={vehicleType:{findMany:jest.fn().mockResolvedValue([])},vehicle:{findMany:jest.fn().mockResolvedValue([])},agriculturalImplement:{findMany:jest.fn().mockResolvedValue([])},driverManagementUnit:{findMany:jest.fn().mockResolvedValue([])},fleetTransfer:{findMany:jest.fn().mockResolvedValue([])}};
  const service=new AllocationWorkflowService(db);jest.spyOn(service as any,'scope').mockResolvedValue({ids:null,broad:[]});
  await service.decisions({id:1,role:Role.SUPER_ADMIN,unit:Unit.KOUN_MOM,permissionGroupId:null});
  expect(db.fleetTransfer.findMany.mock.calls[0][0].where).not.toHaveProperty('complexCode');
});
