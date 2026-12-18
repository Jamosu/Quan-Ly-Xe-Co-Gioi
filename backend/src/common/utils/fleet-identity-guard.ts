import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FleetIdentityValues, fleetIdentityKeys, normalizeFleetIdentifier } from './vehicle-identity';

const labels = { code:'mã MMTB', bravo:'mã Bravo / tài sản kế toán', plate:'biển số', frame:'số khung', engine:'số máy' };

/** Call within a Serializable transaction so concurrent imports cannot both pass. */
export async function assertFleetIdentity(db: Pick<Prisma.TransactionClient,'vehicle'|'agriculturalImplement'>, kind:'VEHICLE'|'IMPLEMENT', values:FleetIdentityValues, current?:FleetIdentityValues, codeOnly = false) {
  const supplied=Object.fromEntries(Object.entries(values).filter(([,value])=>value!==undefined));
  const merged={...current,...supplied};
  if(!codeOnly&&(!current||values.bravoCode!==undefined||values.assetCode!==undefined)&&merged.bravoCode&&merged.assetCode&&normalizeFleetIdentifier(merged.bravoCode)!==normalizeFleetIdentifier(merged.assetCode))throw new BadRequestException('Mã Bravo và mã tài sản kế toán là một; cần đối chiếu trước khi lưu.');
  const next=fleetIdentityKeys({...current,...supplied});
  const old=fleetIdentityKeys(current||{});
  const fields=(Object.keys(labels) as Array<keyof typeof labels>).filter(field=>(!codeOnly || field === 'code') && next[field].length && (!current || [...next[field]].sort().join('\0')!==[...old[field]].sort().join('\0')));
  if(!fields.length)return;
  // Legacy identifiers use mixed formatting and equipment text; compare normalized values across both models.
  const vehicles=await db.vehicle.findMany({select:{id:true,code:true,bravoCode:true,assetCode:true,plate:true,frameNumber:true,engineNumber:true}});
  const equipment=await db.agriculturalImplement.findMany({select:{id:true,code:true,standardPurpose:true}});
  for(const [type,rows]of [['VEHICLE',vehicles],['IMPLEMENT',equipment]] as const){
    for(const row of rows){
      if(type===kind && current && current.id===row.id)continue;
      const existing=fleetIdentityKeys(row);
      for(const field of fields)if(next[field].some(key=>existing[field].includes(key)))throw new ConflictException(`Trùng ${labels[field]} trong dữ liệu Xe/MMTB mua và thuê. Không ghi đè hồ sơ đã có.`);
    }
  }
}
