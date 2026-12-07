import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { matchCatalog, catalogSuggestions } from './catalog-code';

export async function validateImportManufacturer(db:Prisma.TransactionClient,input:{manufacturer?:string;manufacturerRefId?:number;modelName?:string;modelRefId?:number}) {
  if(!input.manufacturer&&!input.manufacturerRefId&&!input.modelName&&!input.modelRefId)return {};
  const manufacturers=await db.vehicleManufacturer.findMany({where:{active:true}});
  const manufacturer=input.manufacturerRefId?manufacturers.find(item=>item.id===input.manufacturerRefId):matchCatalog(input.manufacturer,manufacturers,'MANUFACTURER');
  if(!manufacturer)throw new BadRequestException('Hãng sản xuất chưa khớp danh mục. Gợi ý: '+catalogSuggestions(input.manufacturer,manufacturers).join(', '));
  if(input.manufacturer&&matchCatalog(input.manufacturer,[manufacturer],'MANUFACTURER')?.id!==manufacturer.id)throw new BadRequestException('Mã hãng và tên hãng không khớp.');
  const result:{manufacturer:string;manufacturerRefId:number;modelName?:string;modelRefId?:number}={manufacturer:manufacturer.name,manufacturerRefId:manufacturer.id};
  if(input.modelName||input.modelRefId){
    const models=await db.vehicleModel.findMany({where:{active:true,manufacturerId:manufacturer.id}});
    const model=input.modelRefId?models.find(item=>item.id===input.modelRefId):matchCatalog(input.modelName,models,'MODEL');
    if(!model||input.modelName&&matchCatalog(input.modelName,[model],'MODEL')?.id!==model.id)throw new BadRequestException('Model chưa khớp hãng sản xuất. Gợi ý: '+catalogSuggestions(input.modelName,models).join(', '));
    Object.assign(result,{modelName:model.name,modelRefId:model.id});
  }
  return result;
}
