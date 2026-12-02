import { fuelQuotaForMeter } from './fuel-quota-meter';
import { canonicalFleetAttributes } from './fleet-catalog-attributes';
import { assertDailyTotals, reportValues } from '../../daily-reports/daily-report-values';

it('selects exactly one rate, keeps zero and converts the legacy per-100km rate once',()=>{
 const asset={fuelQuotaRate:35,fuelQuotaUnit:'L_PER_KM',catalogAttributes:{fuelQuotaHour:'12.5',fuelQuotaKm:'0.35'}};
 expect(fuelQuotaForMeter(asset,'HOURS')).toBe(12.5);expect(fuelQuotaForMeter(asset,'KM')).toBe(0.35);
 expect(fuelQuotaForMeter({fuelQuotaRate:35,fuelQuotaUnit:'L_PER_KM'},'KM')).toBe(0.35);
 expect(fuelQuotaForMeter({...asset,catalogAttributes:{fuelQuotaHour:'0',fuelQuotaKm:''}},'HOURS')).toBe(0);
 expect(fuelQuotaForMeter({...asset,catalogAttributes:{fuelQuotaKm:''}},'KM')).toBeNull();
 const base={operatorName:'A',workLocation:'Lô 1',reportDate:'2026-11-09',meterStart:100,meterEnd:104};
 expect(reportValues({...base,meterType:'HOURS',fuelRate:12.5} as any,{}).standardFuel).toBe(50);
 expect(reportValues({...base,meterType:'KM',fuelRate:0.35} as any,{}).standardFuel).toBe(1.4);
});
it('validates both rates and preserves unrelated catalog attributes',async()=>{
 const db={catalogItem:{findMany:jest.fn().mockResolvedValue([])}} as any;
 await expect(canonicalFleetAttributes(db,{fuelQuotaHour:'12.5',fuelQuotaKm:'0.35'},{work:'Đào đất'})).resolves.toMatchObject({fuelQuotaHour:'12.5',fuelQuotaKm:'0.35',work:'Đào đất'});
 for(const value of ['-1','NaN','Infinity','  x  '])await expect(canonicalFleetAttributes(db,{fuelQuotaKm:value})).rejects.toThrow('Định mức');
});
it('does not compare km readings with hour readings, but retains overlap and 24-hour checks',()=>{
 const km={meterStart:100,meterEnd:110,operatingTotal:10,actualHours:null,idleHours:0};
 const existing=[{meterType:'HOURS',valuesJson:{meterStart:100,meterEnd:104,operatingTotal:4}}];
 expect(()=>assertDailyTotals(km,existing,'KM',true)).not.toThrow();
 expect(()=>assertDailyTotals(km,existing,'KM')).toThrow('cùng loại');
 expect(()=>assertDailyTotals(km,[{meterType:'KM',valuesJson:{meterStart:105,meterEnd:115}}],'KM',true)).toThrow('trùng');
 expect(()=>assertDailyTotals({...km,actualHours:22},existing,'KM',true)).toThrow('24 giờ');
});
