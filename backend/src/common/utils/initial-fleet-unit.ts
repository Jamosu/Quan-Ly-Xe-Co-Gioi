import { notifyAllocation } from '../../vehicles/allocation-notifications';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OperationalActor, hasGlobalOperationalAccess } from './operational-access';
import { assertManagementUnitAccess } from './management-scope';
import { entryPermission } from '../../permissions/entry-scope';
import { InitialFleetUnitDto } from '../dto/initial-fleet-unit.dto';

export async function initialFleetUnit(tx:Prisma.TransactionClient,actor:OperationalActor,complex:string,ownership:string,input?:InitialFleetUnitDto){
  if(!input?.initialUnitId){if(input?.initialUnitDate)throw new BadRequestException('Ngày tiếp nhận cần có đơn vị sử dụng.');return undefined;}
  if(!hasGlobalOperationalAccess(actor)&&(!entryPermission(actor,'allocation')||!entryPermission(actor,ownership==='THUÊ'?'rental':'fleet')))throw new ForbiddenException('Cần quyền tạo hồ sơ và phân bổ ban đầu.');
  await assertManagementUnitAccess(tx,actor,input.initialUnitId);
  const target=await tx.driverManagementUnit.findUnique({where:{id:input.initialUnitId},include:{mainDepot:true,parent:true,responsibleEmployee:{select:{id:true,fullName:true,phone:true}}}});
  if(!target||target.status!=='ACTIVE'||target.level!=='TEAM'||target.complexCode!==complex)throw new BadRequestException('Đơn vị sử dụng phải đang hoạt động và thuộc đúng KLH.');
  return {target,region:undefined as string|undefined,date:null as Date|null,requestedDate:input.initialUnitDate||new Date(),common:{managementUnitId:null as number|null,assignedUnitCode:null as string|null,unit:target.complexCode,managerName:null as string|null,managerPhone:null as string|null}};
}

export async function auditInitialFleetUnit(tx:Prisma.TransactionClient,kind:'VEHICLE'|'IMPLEMENT',id:number,actor:OperationalActor,initial:Awaited<ReturnType<typeof initialFleetUnit>>){
  if(!initial)return;
  const asset=kind==='VEHICLE'?await tx.vehicle.findUniqueOrThrow({where:{id}}):await tx.agriculturalImplement.findUniqueOrThrow({where:{id}});
  const person=await tx.user.findUniqueOrThrow({where:{id:actor.id},select:{fullName:true}});
  const record=await tx.fleetTransfer.create({data:{...(kind==='VEHICLE'?{vehicleId:id}:{implementId:id}),workflowVersion:1,workflow:{version:0,purpose:'Theo hồ sơ nguồn nhập Excel',proposedUnitId:initial.target.id},complexCode:initial.target.complexCode,kind:'INITIAL_ALLOCATION',stage:'PROPOSED',assetCode:asset.code,assetName:asset.name,fromUnitName:'Chưa phân bổ',toUnitId:initial.target.id,toUnitName:initial.target.name,toUnitCode:initial.target.code,requestedDate:new Date(new Date(initial.requestedDate.getTime()+7*3600000).toISOString().slice(0,10)+'T00:00:00+07:00'),reason:'Đề xuất phân bổ theo nguồn Excel; cần ghi quyết định và xác nhận trước hiệu lực',receiverPerson:'',createdById:actor.id,sourceSnapshot:{managementUnitId:null,assignedUnitCode:null,allocationDate:null},events:[{action:'propose',actorId:actor.id,actorName:person.fullName,at:new Date().toISOString(),note:'Nhập hồ sơ kèm đề xuất đơn vị, chưa xác nhận bàn giao'}]}});
  await notifyAllocation(tx,record,'PROPOSED');
  await tx.operationalAuditLog.create({data:{entityType:kind,entityId:id,actorId:actor.id,action:'FLEET_IMPORT_PROPOSE_UNIT',reason:'Khởi tạo hồ sơ từ Excel kèm đề xuất phân bổ, chờ giao nhận',oldValue:{managementUnitId:null},newValue:{managementUnitId:null,proposedUnitId:initial.target.id,transferId:record.id,unitCode:initial.target.code,unitName:initial.target.name,receivedAt:initial.date?.toISOString()||null,responsibleEmployeeId:initial.target.responsibleEmployee?.id||null}}});
}
