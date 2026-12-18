import { expect,it,vi } from 'vitest';
import { changeDailyAsset,newDailyForm,dailyPayload,continueDailyForm } from './dailyReportForm';
import type { DailyEntry } from '../api/dailyReportsApi';

const asset={id:1,type:'VEHICLE' as const,code:'XE1',name:'Máy',catalogAttributes:{fuelQuotaHour:'12.5',fuelQuotaKm:'0.35'}};
it('takes the configured vehicle meter automatically, including a zero quota',()=>{
 const row=newDailyForm('2026-11','1');
 for(const meterStart of ['0','0.5','9.99','100']) {
  const change=changeDailyAsset(row,'VEHICLE:1',[{...asset,catalogAttributes:{fuelQuotaHour:'',fuelQuotaKm:'0.35'}}]);
  expect(dailyPayload({...row,...change,meterStart,meterEnd:meterStart},false)).toMatchObject({meterType:'KM',fuelRate:0.35});
 }
 expect(changeDailyAsset(row,'VEHICLE:1',[{...asset,catalogAttributes:{fuelQuotaHour:'0',fuelQuotaKm:''}}])).toMatchObject({meterType:'HOURS',fuelRate:'0'});
});
it('continues a nonworking diary as a nonworking entry with its reason and fresh measurements',()=>{
 const row:DailyEntry={id:7,clientRequestId:'55555555-5555-4555-8555-555555555555',reportDate:'2026-11-14',reportKind:'ACTIVITY',activity:'BROKEN_WAITING',reason:'Hỏng bơm thủy lực',managementUnitId:1,vehicleId:1,implementId:null,jobId:'',meterType:'HOURS',status:'DRAFT',version:1,createdAt:'2026-11-14T08:00:00Z',updatedAt:'2026-11-14T08:00:00Z',createdBy:{fullName:'Kế hoạch XN'},updatedBy:{fullName:'Kế hoạch XN'},valuesJson:{equipmentName:'Máy',receivedFuel:5}};
 const next=continueDailyForm(row,'2026-11');
 expect(next).toMatchObject({activity:'BROKEN_WAITING',activityReason:'Hỏng bơm thủy lực',assetKey:'VEHICLE:1',jobId:'',receivedFuel:'',meterStart:'',meterEnd:''});
 expect(dailyPayload(next,false)).not.toHaveProperty('assignmentId');
});
it('uses the sole configured meter and keeps a stored meter when the configuration is ambiguous',()=>{
 const row={...newDailyForm('2026-11','1'),meterType:'KM' as const};
 expect(changeDailyAsset(row,'VEHICLE:1',[asset])).toMatchObject({meterType:'KM',fuelRate:'0.35'});
 expect(changeDailyAsset(row,'VEHICLE:1',[{...asset,catalogAttributes:{fuelQuotaHour:'0',fuelQuotaKm:''}}])).toMatchObject({meterType:'HOURS',fuelRate:'0'});
 expect(changeDailyAsset({...row,meterType:'HOURS'},'VEHICLE:1',[{...asset,catalogAttributes:{fuelQuotaHour:'',fuelQuotaKm:'0.3'}}])).toMatchObject({meterType:'KM',fuelRate:'0.3'});
});
