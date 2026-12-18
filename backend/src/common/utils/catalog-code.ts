import { CATALOG_CODE_ALIASES } from './catalog-code-aliases';

export const CATALOG_CODE_MAX_LENGTH = 8;
export const SHORT_CATALOG_TYPES = ['VEHICLE_GROUP','VEHICLE_TYPE','VEHICLE_ORIGIN','SUPPLIER','RENTAL_CONTRACTOR','COMPANY_OWNER','PURCHASE_CONDITION','METER_STATUS','FUEL_TYPE','ASSET_OWNERSHIP','COMPLEX'];
export const reservedCatalogCode=(code:string,type:string)=>Object.entries(CATALOG_CODE_ALIASES).some(([key,alias])=>key.startsWith(type+':')&&alias===code);
export function catalogDisplayCode(item:{code?:string;id?:number|string;type?:string;metadataJson?:unknown}, type=item.type||'') {
  if(type==='MANUFACTURER'||type==='MODEL'||type==='UNIT') {
    const prefix={MANUFACTURER:'HS',MODEL:'MD',UNIT:'DV'}[type];
    return prefix+String(item.id).padStart(6,'0');
  }
  const custom = (item.metadataJson as { displayCode?: unknown } | null)?.displayCode;
  if (typeof custom === 'string' && custom.trim()) return custom.trim();
  return CATALOG_CODE_ALIASES[type+':'+item.code] || item.code || '';
}

export const catalogNameKey=(value:unknown)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9]/g,'');
export function matchCatalog<T extends {name:string;code?:string;id?:number|string;type?:string;aliases?:unknown}>(value:unknown,items:T[],type?:string):T|undefined{
  const key=catalogNameKey(value);
  if(!key)return undefined;
  const matches=items.filter(item=>[item.name,item.code,catalogDisplayCode(item,type),...(Array.isArray(item.aliases)?item.aliases:[])].some(name=>catalogNameKey(name)===key));
  return matches.length===1?matches[0]:undefined;
}
export function catalogSuggestions(value:unknown,items:{name:string}[]) {
  const key=catalogNameKey(value);
  const distance=(a:string,b:string)=>{let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}return row[b.length];};
  return items.map(item=>({name:item.name,distance:distance(key,catalogNameKey(item.name))})).filter(item=>item.distance<=Math.max(1,Math.floor(key.length/3))).sort((a,b)=>a.distance-b.distance).slice(0,3).map(item=>item.name);
}
