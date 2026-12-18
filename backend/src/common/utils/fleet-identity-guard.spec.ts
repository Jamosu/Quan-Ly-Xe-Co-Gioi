import { assertFleetIdentity } from './fleet-identity-guard';
import { catalogDisplayCode, catalogNameKey, matchCatalog, catalogSuggestions } from './catalog-code';
import { CATALOG_CODE_ALIASES } from './catalog-code-aliases';

describe('Fleet import identities and short catalog codes',()=>{
 const db=(vehicles=[],equipment=[])=>({vehicle:{findMany:jest.fn().mockResolvedValue(vehicles)},agriculturalImplement:{findMany:jest.fn().mockResolvedValue(equipment)}} as any);
 it.each([
   [{code:' V1 '},{code:'v1'}],
   [{bravoCode:'BR-01'},{assetCode:'br-01'}],
   [{plate:'51A-123.45'},{plate:'51a12345'}],
   [{frameNumber:'000AB'},{frameNumber:'000ab'}],
   [{engineNumber:'E-001'},{engineNumber:'e-001'}],
 ])('rejects a repeated identifier without overwriting',async(input,stored)=>{
   await expect(assertFleetIdentity(db([{id:1,...stored}]),'VEHICLE',input)).rejects.toThrow('Trùng');
 });
 it('detects legacy equipment identities across both asset kinds',async()=>{
   await expect(assertFleetIdentity(db([],[{id:1,code:'TB1',standardPurpose:'Số khung: 000AB · Số máy: 00077 · Mã Bravo ERP: B01'}]),'VEHICLE',{frameNumber:'000ab'})).rejects.toThrow('số khung');
 });
 it('receipt checks only MMTB codes across both kinds while normal creation keeps all identity checks',async()=>{
   const source=db([{id:1,code:'V1',plate:'51A12345',frameNumber:'F1',bravoCode:'B1'}],[{id:2,code:'NC1'}]);
   const values={code:'NEW',plate:'51A12345',frameNumber:'F1',bravoCode:'B1',assetCode:'OTHER'};
   await expect(assertFleetIdentity(source,'VEHICLE',values,undefined,true)).resolves.toBeUndefined();
   await expect(assertFleetIdentity(source,'VEHICLE',values)).rejects.toThrow('cần đối chiếu');
   await expect(assertFleetIdentity(source,'VEHICLE',{code:'nc1'},undefined,true)).rejects.toThrow('mã MMTB');
 });
 it('allows repeated names, blanks and unchanged historical identifiers',async()=>{
   const source=db([{id:1,code:'V1',bravoCode:'LEGACY'},{id:2,bravoCode:'LEGACY'}]);
   await expect(assertFleetIdentity(source,'VEHICLE',{code:'V1',bravoCode:'LEGACY'},{id:1,code:'V1',bravoCode:'LEGACY'})).resolves.toBeUndefined();
   await expect(assertFleetIdentity(source,'VEHICLE',{code:'NEW',bravoCode:'',plate:''})).resolves.toBeUndefined();
 });
 it('keeps aliases stable, distinct in each catalog and at most 8 characters',()=>{
   const seen=new Set();
   for(const [key,value]of Object.entries(CATALOG_CODE_ALIASES)){
     expect(value).toMatch(/^[A-Z0-9_-]{1,8}$/);
     const type=key.split(':')[0],unique=type+':'+value;expect(seen.has(unique)).toBe(false);seen.add(unique);
     expect(catalogDisplayCode({type,code:key.slice(type.length+1)})).toBe(value);
   }
   expect(catalogDisplayCode({id:123},'MANUFACTURER')).toBe('HS000123');
   expect(catalogDisplayCode({code:'CHT-MĐA'},'MMTB_CODE')).toBe('CHT-MĐA');
 });
 it('matches a unique spacing/accent variant, but only suggests typos and rejects ambiguity',()=>{
   const items=[{name:'TRUNG QUỐC',code:'CN'}];
   expect(matchCatalog('trungquoc',items)).toBe(items[0]);
   expect(matchCatalog('Trhung Quuoc',items)).toBeUndefined();
   expect(catalogSuggestions('Trhung Quuoc',items)).toEqual(['TRUNG QUỐC']);
   expect(matchCatalog('trungquoc',[...items,{name:'Trung Quốc',code:'XX'}])).toBeUndefined();
   expect(catalogNameKey('SK-2008')).not.toBe(catalogNameKey('SK-200'));
 });
});
