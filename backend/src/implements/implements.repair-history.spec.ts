import { NotFoundException } from '@nestjs/common';
import { Role, Unit } from '@prisma/client';
import { ImplementsService } from './implements.service';

describe('read-only MMTB repair history', () => {
  const actor={id:1,role:Role.SUPER_ADMIN,unit:Unit.TOAN_KLH};
  function fixture(legacy: unknown[] = [],workshop: unknown[] = []) {
    const db={repairTicket:{findMany:jest.fn().mockResolvedValue(legacy)},workshopRequest:{findMany:jest.fn().mockResolvedValue(workshop)}};
    const service=new ImplementsService(db as never);jest.spyOn(service,'findOne').mockResolvedValue({id:7} as never);return{db,service};
  }
  it('keeps both legacy and workshop IDs even with the same ID/code, ordered newest first',async()=>{
    const old={id:1,code:'SC-OLD',status:'COMPLETED',issueDescription:'Sửa trước đây',createdAt:new Date('2026-09-01'),receivedDate:new Date('2026-09-01'),incidentPhotoUrl:'old.jpg',reportedByDriver:{id:2,fullName:'Người báo cũ'}};
    const recent={id:1,code:'SC-OLD',status:'IN_PROGRESS',issueDescription:'Xưởng xử lý',createdAt:new Date('2026-10-01'),photoUrlsJson:['new.jpg'],reportedBy:{id:3,fullName:'Người báo'}};
    const{db,service}=fixture([old],[recent]),result=await service.repairHistory(7,actor);
    expect(service.findOne).toHaveBeenCalledWith(7,actor,true);expect(result.total).toBe(2);expect(result.items.map(row=>[row.source,row.id,row.code])).toEqual([['WORKSHOP_REQUEST',1,'SC-OLD'],['REPAIR_TICKET',1,'SC-OLD']]);
    expect(result.items[1]).toEqual({...old,source:'REPAIR_TICKET'});expect(result.items[0]).toMatchObject({incidentPhotoUrl:'new.jpg',receivedDate:recent.createdAt});
    expect(db.repairTicket.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{implementId:7},select:expect.objectContaining({reportedByDriver:{select:{id:true,fullName:true}}})}));
    expect(db.workshopRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{implementId:7,type:'REPAIR'},select:expect.objectContaining({reportedBy:{select:{id:true,fullName:true}}})}));
  });
  it('does not cut off legacy history at the old UI limit of 100',async()=>{
    const rows=Array.from({length:105},(_,index)=>({id:index+1,code:'OLD-'+index,createdAt:new Date('2026-09-01')}));const{service}=fixture(rows);expect((await service.repairHistory(7,actor)).items).toHaveLength(105);
  });
  it('returns empty only when both real sources are empty, not when a source fails',async()=>{
    const{service,db}=fixture();expect(await service.repairHistory(7,actor)).toEqual({items:[],total:0});db.repairTicket.findMany.mockRejectedValueOnce(Error('DB unavailable'));await expect(service.repairHistory(7,actor)).rejects.toThrow('DB unavailable');
  });
  it('does not query repair records until the existing asset access check succeeds',async()=>{
    const{service,db}=fixture();jest.mocked(service.findOne).mockRejectedValueOnce(new NotFoundException('Không tìm thấy nông cụ'));
    await expect(service.repairHistory(7,actor)).rejects.toThrow(NotFoundException);expect(db.repairTicket.findMany).not.toHaveBeenCalled();expect(db.workshopRequest.findMany).not.toHaveBeenCalled();
  });
  it('uses the real management scope to reject an inaccessible implement',async()=>{
    const db={agriculturalImplement:{findFirst:jest.fn().mockResolvedValue(null)},driverManagementAccessScope:{findMany:jest.fn().mockResolvedValue([])},repairTicket:{findMany:jest.fn()},workshopRequest:{findMany:jest.fn()}};
    const service=new ImplementsService(db as never);await expect(service.repairHistory(7,{id:9,role:Role.FARM_MANAGER,unit:Unit.KOUN_MOM})).rejects.toThrow(NotFoundException);
    expect(db.agriculturalImplement.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({id:7,AND:expect.arrayContaining([{managementUnitId:{in:[]}}])})}));expect(db.repairTicket.findMany).not.toHaveBeenCalled();expect(db.workshopRequest.findMany).not.toHaveBeenCalled();
  });
});
