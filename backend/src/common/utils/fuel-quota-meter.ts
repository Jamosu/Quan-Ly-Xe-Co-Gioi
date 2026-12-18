export interface MeterFuelQuota {
  catalogAttributes?: unknown;
  fuelQuotaRate?: number|null; fuelQuotaUnit?: string|null;
  effectiveFuelQuotaRate?: number|null; effectiveFuelQuotaUnit?: string|null;
}
/** New km rates are litres/km; the legacy L_PER_KM column is litres/100km. */
export function fuelQuotaForMeter(asset:MeterFuelQuota|undefined,meter:'HOURS'|'KM'):number|null {
  if(!asset)return null;
  const attrs=asset.catalogAttributes as Record<string,unknown>|null|undefined,key=meter==='HOURS'?'fuelQuotaHour':'fuelQuotaKm';
  if(attrs&&Object.prototype.hasOwnProperty.call(attrs,key)){
    const value=attrs[key];
    return value!==''&&value!=null&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
  }
  const rate=asset.effectiveFuelQuotaRate??asset.fuelQuotaRate,unit=asset.effectiveFuelQuotaUnit??asset.fuelQuotaUnit;
  if(rate==null||!Number.isFinite(rate)||rate<0)return null;
  return meter==='HOURS'&&unit==='L_PER_HOUR'?rate:meter==='KM'&&unit==='L_PER_KM'?rate/100:null;
}
