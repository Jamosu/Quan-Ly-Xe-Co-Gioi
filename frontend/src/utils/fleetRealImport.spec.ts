import { it, expect } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { apiClient, apiService, setSessionAuth } from '../api/client';
import { fleetImportUnits, importUnitManager } from './fleetImportReferences';
import { previewFleetAssetImport, saveFleetAssetRows, AssetImportRow } from './fleetAssetPreview';
import { fleetTransfersApi } from '../api/fleetTransfersApi';

// Opt in explicitly: this integration check writes temporary fixtures to the local database.
it.skipIf(process.env.FLEET_REAL_IMPORT_TEST !== '1')('imports four real Excel files, verifies persisted allocation and scope, then removes only its fixtures', async () => {
  const require = createRequire(import.meta.url);
  require(path.resolve('../backend/node_modules/dotenv')).config({path:path.resolve('../backend/.env')});
  const {PrismaClient} = require(path.resolve('../backend/node_modules/@prisma/client'));
  const db = new PrismaClient();
  if (!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname)) throw new Error('Local database required');
  const prefix = `TEST-FILE-${Date.now()}`;
  const results: any[] = [];
  const before = {vehicles:await db.vehicle.count(),implements:await db.agriculturalImplement.count()};
  const originalAdapter = apiClient.defaults.adapter;
  // Real HTTP transport, with the same client mappings/interceptors and import functions as the UI.
  apiClient.defaults.adapter = async config => {
    const url = new URL(apiClient.getUri(config));
    const response = await fetch(url,{method:config.method,headers:config.headers.toJSON() as any,body:config.data});
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.message || `HTTP ${response.status}`),{response:{status:response.status,data},config});
    return {data,status:response.status,statusText:response.statusText,headers:{},config};
  };
  try {
    const login = await fetch('http://localhost:3001/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'Thaco@123',application:'FLEET'})});
    const json = await login.json(); const auth = json.data || json;
    expect(login.status).toBe(200);
    setSessionAuth(auth.accessToken || auth.access_token,{...auth.user,complexCode:'KOUN_MOM'});
    const units = await fleetImportUnits('ALL');
    expect(units.length).toBeGreaterThan(0); expect(units.every(unit=>unit.complexCode==='KOUN_MOM')).toBe(true);
    await expect(fleetImportUnits('SNOUL')).rejects.toThrow('ngoài phạm vi');
    const unit = units.find(unit=>importUnitManager(unit).name)!; expect(unit).toBeTruthy();
    const manager = importUnitManager(unit);
    const types = await apiService.getVehicleTypes({active:true});
    const categories = (await apiClient.get('/catalogs',{params:{type:'VEHICLE_CATEGORY'}})).data.data;
    const vehicleType = types.find(type=>type.active && type.category && type.assetGroup)!;
    for (const kind of ['VEHICLE','IMPLEMENT'] as const) for (const ownership of ['KLH','THUÊ'] as const) {
      const code = `${prefix}-${kind}-${ownership==='KLH'?'BUY':'RENT'}`;
      const filename = `Mau_${kind==='VEHICLE'?'Xe':'MMTB'}_${ownership==='KLH'?'Mua':'Thue'}.xlsx`;
      const book = XLSX.readFile(path.resolve(`../outputs/fleet-import-20261029/${filename}`));
      const sheet = kind==='VEHICLE'?'Ho_So_Xe':'Thiet_Bi_Nong_Cu';
      const headers = XLSX.utils.sheet_to_json<string[]>(book.Sheets[sheet],{header:1})[0];
      const source:Record<string,unknown> = {
        'Mã MMTB mới (*)':code,'Mã nông cụ / Thiết bị (*)':code,'Tên phương tiện (*)':`TEST FILE ${code}`,'Tên nông cụ / Thiết bị (*)':`TEST FILE ${code}`,
        'Nhóm tài sản (*)':vehicleType.assetGroup,'Chủng loại xe (*)':vehicleType.code,'Nhóm nông cụ (*)':'DAN_CAY','Khu liên hợp (*)':'KOUN_MOM',
        'ĐƠN VỊ SỬ DỤNG':unit.code,'NHÂN SỰ QUẢN LÝ':manager.code || manager.name,'SĐT':manager.phone,'NGÀY PHÂN BỔ':'2026-10-29',
        ...(ownership==='THUÊ'?{'SỐ HỢP ĐỒNG THUÊ':`TEST-${code}`,'ĐƠN VỊ CHO THUÊ XE':'TÂN PHÁT','NGÀY BẮT ĐẦU THUÊ':'2026-10-29','NGÀY KẾT THÚC THUÊ':'2026-11-29'}:{}),
      };
      book.Sheets[sheet] = XLSX.utils.aoa_to_sheet([headers,headers.map(header=>source[header] ?? '')]);
      const bytes = XLSX.write(book,{type:'array',bookType:'xlsx'});
      const file = new File([bytes],`${code}.xlsx`); Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes});
      const preview = await previewFleetAssetImport(file,kind,'KOUN_MOM',types,categories,ownership);
      expect(preview[0],JSON.stringify(preview[0])).toMatchObject({state:'ready',allocation:{toUnitId:unit.id,managerName:manager.name,requestedDate:'2026-10-29'}});
      const progress:AssetImportRow[]=[];
      await saveFleetAssetRows(preview,new Set([2]),row=>progress.push(row));
      expect(progress.at(-1),JSON.stringify(progress)).toMatchObject({state:'created'});
      const persisted = await (kind==='VEHICLE'?db.vehicle:db.agriculturalImplement).findUnique({where:{code}});
      expect(persisted).toMatchObject({managementUnitId:unit.id,assignedUnitCode:unit.code,managerName:manager.name,catalogAttributes:{ownership}});
      const transfer = await db.fleetTransfer.findFirst({where:kind==='VEHICLE'?{vehicleId:persisted.id}:{implementId:persisted.id}});
      expect(transfer).toMatchObject({stage:'COMPLETED',receiverPerson:manager.name,toUnitId:unit.id});
      if (ownership==='THUÊ') expect(persisted).toMatchObject({rentalContractor:'TÂN PHÁT',rentalContractNumber:`TEST-${code}`});
      const filters = {search:code,ownership,managementUnitId:unit.id,assetGroup:persisted.assetGroup};
      const filtered = kind==='VEHICLE'?await apiService.getVehicles(filters): (await apiService.getAllImplements(filters)).items;
      expect(filtered).toHaveLength(1);
      const opposite = kind==='VEHICLE'?await apiService.getVehicles({search:code,ownership:ownership==='KLH'?'THUÊ':'KLH'}):(await apiService.getAllImplements({search:code,ownership:ownership==='KLH'?'THUÊ':'KLH'})).items;
      expect(opposite).toHaveLength(0);
      const duplicate = await previewFleetAssetImport(file,kind,'KOUN_MOM',types,categories,ownership); expect(duplicate[0].state).toBe('duplicate');
      results.push({kind,ownership,code,id:persisted.id,unit:unit.code,manager:manager.name,transferId:transfer.id,filters:'passed',duplicate:'blocked'});
    }
    const allocationRows = await fleetTransfersApi.assets('KOUN_MOM');
    expect(allocationRows.filter(row=>row.code.startsWith(prefix))).toHaveLength(4);
    fs.writeFileSync(path.resolve('../tmp/four-real-file-import-evidence.json'),JSON.stringify({results,scope:{complex:'KOUN_MOM',unitCount:units.length,snoulBlocked:true},before},null,2));
    console.log(JSON.stringify({imports:results,scopeUnitCount:units.length}));
  } finally {
    const vehicles = await db.vehicle.findMany({where:{code:{startsWith:prefix}}});
    const implements_ = await db.agriculturalImplement.findMany({where:{code:{startsWith:prefix}}});
    const vehicleIds=vehicles.map((v:any)=>v.id),implementIds=implements_.map((v:any)=>v.id);
    const transfers = await db.fleetTransfer.findMany({where:{OR:[{vehicleId:{in:vehicleIds}},{implementId:{in:implementIds}}]}});
    const auditWhere={OR:[{entityType:'VEHICLE',entityId:{in:vehicleIds}},{entityType:'IMPLEMENT',entityId:{in:implementIds}},{entityType:'FLEET_TRANSFER',entityId:{in:transfers.map((t:any)=>t.id)}}]};
    const audits=await db.operationalAuditLog.findMany({where:auditWhere});
    fs.writeFileSync(path.resolve('../tmp/four-real-file-import-cleanup.json'),JSON.stringify({vehicles,implements:implements_,transfers,audits},null,2));
    await db.$transaction(async(tx:any)=>{
      await tx.operationalAuditLog.deleteMany({where:auditWhere});
      await tx.fleetTransfer.deleteMany({where:{id:{in:transfers.map((t:any)=>t.id)}}});
      await tx.vehicle.deleteMany({where:{id:{in:vehicleIds},code:{startsWith:prefix}}});
      await tx.agriculturalImplement.deleteMany({where:{id:{in:implementIds},code:{startsWith:prefix}}});
    },{timeout:30000});
    expect({vehicles:await db.vehicle.count(),implements:await db.agriculturalImplement.count()}).toEqual(before);
    console.log('Test fixtures cleaned; original profile counts restored.');
    apiClient.defaults.adapter=originalAdapter; await db.$disconnect();
  }
},300000);

