export const tracksolidDeviceFields = ['imei', 'deviceName', 'mcType', 'mcTypeUseScope', 'sim', 'expiration', 'activationTime', 'remark', 'reMark', 'vehicleName', 'vehicleIcon', 'vehicleNumber', 'vehicleModels', 'carFrame', 'driverName', 'driverPhone', 'enabledFlag', 'engineNumber', 'deviceGroupId', 'deviceGroup', 'status'] as const;
export const tracksolidLocationFields = ['imei', 'deviceName', 'mcType', 'account', 'customerName', 'icon', 'status', 'lat', 'lng', 'expireFlag', 'activationFlag', 'posType', 'locDesc', 'location', 'address', 'gpsTime', 'hbTime', 'speed', 'accStatus', 'batteryPowerVal', 'powerValue', 'distance', 'temperature', 'humidity', 'sensorHumTemList', 'trackerOil', 'trackerOils', 'currentMileage', 'gpsNum', 'gpsSignal', 'direction', 'electQuantity', 'iccid', 'mac', 'chargeStatus', 'shutdown', 'confidence', 'state', 'stateTime'] as const;
export const tracksolidAlarmFields = ['imei', 'deviceName', 'model', 'account', 'alertTypeId', 'alertTypeName', 'alarmTypeName', 'alertTime', 'positioningTime', 'lat', 'lng', 'speed', 'geoid'] as const;

export function tracksolidFields(source: Record<string, unknown>, fields: readonly string[]) {
  return Object.fromEntries(fields.filter(key => Object.prototype.hasOwnProperty.call(source, key)).map(key => [key, source[key]]));
}
