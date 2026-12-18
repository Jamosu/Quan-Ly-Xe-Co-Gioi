import { expect,it,vi } from 'vitest';
import { changeDailyAsset,changeDailyMeter,newDailyForm,dailyPayload,continueDailyForm } from './dailyReportForm';
import type { DailyEntry } from '../api/dailyReportsApi';

const asset={id:1,type:'VEHICLE' as const,code:'XE1',name:'Máy',catalogAttributes:{fuelQuotaHour:'12.5',fuelQuotaKm:'0.35'}};
it('lets the user select hours or km for an asset with both quotas',()=>{
 const row={...newDailyForm('2026-11','1'),assetKey:'VEHICLE:1',meterStart:'100',meterEnd:'104',fuelRate:'12.5'};
 expect(changeDailyMeter(row,'KM',[asset])).toEqual({meterType:'KM',meterChangeId:'',meterStart:'',meterEnd:'',fuelRate:'0.35'});
 expect(changeDailyMeter(row,'HOURS',[asset]).fuelRate).toBe('12.5');
 expect(dailyPayload({...row,...changeDailyMeter(row,'KM',[asset]),meterStart:'100',meterEnd:'110'},false)).toMatchObject({meterType:'KM',fuelRate:0.35});
});
it('clears the selected meter epoch when changing the meter or the asset',()=>{
 const row={...newDailyForm('2026-11','1'),assetKey:'VEHICLE:1',meterChangeId:'81'};
 expect(changeDailyMeter(row,'KM',[asset])).toMatchObject({meterChangeId:''});
 expect(changeDailyAsset(row,'VEHICLE:2',[asset,{...asset,id:2}])).toMatchObject({meterChangeId:''});
});
it('continues a nonworking diary as a nonworking entry with its reason and fresh measurements',()=>{
 const row:DailyEntry={id:7,clientRequestId:'55555555-5555-4555-8555-555555555555',reportDate:'2026-11-14',reportKind:'ACTIVITY',activity:'BROKEN_WAITING',reason:'Hỏng bơm thủy lực',managementUnitId:1,vehicleId:1,implementId:null,jobId:'',meterType:'HOURS',status:'DRAFT',version:1,createdAt:'2026-11-14T08:00:00Z',updatedAt:'2026-11-14T08:00:00Z',createdBy:{fullName:'Kế hoạch XN'},updatedBy:{fullName:'Kế hoạch XN'},valuesJson:{equipmentName:'Máy',receivedFuel:5}};
 const next=continueDailyForm(row,'2026-11');
 expect(next).toMatchObject({activity:'BROKEN_WAITING',activityReason:'Hỏng bơm thủy lực',assetKey:'VEHICLE:1',jobId:'',receivedFuel:'',meterStart:'',meterEnd:''});
 expect(dailyPayload(next,false)).not.toHaveProperty('assignmentId');
});
it('auto-selects the sole configured meter, keeps user choice for dual rates and handles zero',()=>{
 const row={...newDailyForm('2026-11','1'),meterType:'KM' as const};
 expect(changeDailyAsset(row,'VEHICLE:1',[asset])).toMatchObject({meterType:'KM',fuelRate:'0.35'});
 expect(changeDailyAsset(row,'VEHICLE:1',[{...asset,catalogAttributes:{fuelQuotaHour:'0',fuelQuotaKm:''}}])).toMatchObject({meterType:'HOURS',fuelRate:'0'});
 expect(changeDailyAsset({...row,meterType:'HOURS'},'VEHICLE:1',[{...asset,catalogAttributes:{fuelQuotaHour:'',fuelQuotaKm:'0.3'}}])).toMatchObject({meterType:'KM',fuelRate:'0.3'});
});
