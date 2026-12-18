import { fuelQuotaForMeter, vehicleFuelMeter } from './fuel-quota-meter';
import { canonicalFleetAttributes } from './fleet-catalog-attributes';
import { assertDailyTotals, reportValues } from '../../daily-reports/daily-report-values';

it('derives the meter from the sole configured vehicle rate and preserves stored meters without a clear configuration', () => {
 expect(vehicleFuelMeter({catalogAttributes:{fuelQuotaHour:'0',fuelQuotaKm:''}},'KM')).toBe('HOURS');
 expect(vehicleFuelMeter({catalogAttributes:{fuelQuotaHour:'',fuelQuotaKm:'0.35'}},'HOURS')).toBe('KM');
 expect(vehicleFuelMeter({fuelQuotaRate:35,fuelQuotaUnit:'L_PER_KM'})).toBe('KM');
 expect(vehicleFuelMeter(undefined,'KM')).toBe('KM');
});

it('selects exactly one rate, keeps zero and converts the legacy per-100km rate once',()=>{
 const asset={fuelQuotaRate:35,fuelQuotaUnit:'L_PER_KM',catalogAttributes:{fuelQuotaHour:'12.5',fuelQuotaKm:'0.35'}};
 expect(fuelQuotaForMeter(asset,'HOURS')).toBe(12.5);expect(fuelQuotaForMeter(asset,'KM')).toBe(0.35);
 expect(fuelQuotaForMeter({fuelQuotaRate:35,fuelQuotaUnit:'L_PER_KM'},'KM')).toBe(0.35);
 expect(fuelQuotaForMeter({...asset,catalogAttributes:{fuelQuotaHour:'0',fuelQuotaKm:''}},'HOURS')).toBe(0);
 expect(fuelQuotaForMeter({...asset,catalogAttributes:{fuelQuotaKm:''}},'KM')).toBeNull();
 expect(fuelQuotaForMeter({fuelQuotaRate:17,fuelQuotaUnit:'L_PER_HOUR',catalogAttributes:{fuelQuotaKm:'0.35'}},'HOURS')).toBeNull();
 expect(fuelQuotaForMeter({fuelQuotaRate:35,fuelQuotaUnit:'L_PER_KM',catalogAttributes:{fuelQuotaHour:'0'}},'KM')).toBeNull();
 const base={operatorName:'A',workLocation:'Lô 1',reportDate:'2026-11-09',meterStart:100,meterEnd:104};
 expect(reportValues({...base,meterType:'HOURS',fuelRate:12.5} as any,{}).standardFuel).toBe(50);
 expect(reportValues({...base,meterType:'KM',fuelRate:0.35} as any,{}).standardFuel).toBe(1.4);
});
it('allows one quota and rejects two, including zero or a partial update that would retain the other quota',async()=>{
 const db={catalogItem:{findMany:jest.fn().mockResolvedValue([])}} as any;
 await expect(canonicalFleetAttributes(db,{fuelQuotaHour:'12.5',fuelQuotaKm:''},{work:'Đào đất'})).resolves.toMatchObject({fuelQuotaHour:'12.5',fuelQuotaKm:'',work:'Đào đất'});
 for(const fuelQuotaHour of ['12.5','0']) await expect(canonicalFleetAttributes(db,{fuelQuotaHour,fuelQuotaKm:'0.35'})).rejects.toThrow('một định mức');
 await expect(canonicalFleetAttributes(db,{fuelQuotaKm:'0.35'},{fuelQuotaHour:'0'})).rejects.toThrow('một định mức');
 await expect(canonicalFleetAttributes(db,{fuelQuotaHour:'',fuelQuotaKm:'0.35'},{fuelQuotaHour:'0'})).resolves.toMatchObject({fuelQuotaHour:'',fuelQuotaKm:'0.35'});
 await expect(canonicalFleetAttributes(db,{fuelQuotaHour:'',fuelQuotaKm:''})).resolves.toMatchObject({fuelQuotaHour:'',fuelQuotaKm:''});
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
