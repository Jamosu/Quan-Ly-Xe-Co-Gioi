import {initialFleetUnit,auditInitialFleetUnit} from './initial-fleet-unit';
import {Role} from '@prisma/client';
const actor={id:1,role:Role.SUPER_ADMIN};
it('imports the source unit as a proposal without assigning the asset',async()=>{
 const unit={id:10,code:'XN1',name:'XN 1',level:'TEAM',status:'ACTIVE',complexCode:'KOUN_MOM',responsibleEmployee:{id:5,fullName:'Nhân sự HR',phone:'0900001'},managerName:'Tên tài khoản cũ',managerPhone:'SĐT cũ'};
 const tx={driverManagementUnit:{findUnique:jest.fn().mockResolvedValue(unit)},vehicle:{findUniqueOrThrow:jest.fn().mockResolvedValue({code:'XE1',name:'Xe 1'})},user:{findUniqueOrThrow:jest.fn().mockResolvedValue({fullName:'Admin'})},fleetTransfer:{create:jest.fn(async ({data})=>({id:9,...data}))},fleetDocument:{findMany:jest.fn().mockResolvedValue([])},alertEvent:{upsert:jest.fn()},operationalAuditLog:{create:jest.fn()}} as any;
 expect(await initialFleetUnit(tx,actor as any,'KOUN_MOM','KLH',{})).toBeUndefined();
 await expect(initialFleetUnit(tx,actor as any,'KOUN_MOM','KLH',{initialUnitDate:new Date()})).rejects.toThrow('đơn vị');
 const initial=await initialFleetUnit(tx,actor as any,'KOUN_MOM','KLH',{initialUnitId:10});
 expect(initial).toMatchObject({date:null,common:{managementUnitId:null,managerName:null,managerPhone:null}});
 await auditInitialFleetUnit(tx,'VEHICLE',1,actor as any,initial);
 expect(tx.fleetTransfer.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({stage:'PROPOSED',toUnitId:10})}));
 expect(tx.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({action:'FLEET_IMPORT_PROPOSE_UNIT',newValue:expect.objectContaining({managementUnitId:null,proposedUnitId:10,transferId:9})})}));
 await expect(initialFleetUnit(tx,actor as any,'NAM_LAO','KLH',{initialUnitId:10})).rejects.toThrow('đúng KLH');
 await expect(initialFleetUnit(tx,{id:2,role:Role.FARM_MANAGER} as any,'KOUN_MOM','KLH',{initialUnitId:10})).rejects.toThrow('quyền');
});
