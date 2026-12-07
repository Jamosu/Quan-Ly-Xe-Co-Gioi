import * as XLSX from 'xlsx';
import { OperationalReport } from '../api/fleetOperationsApi';
import { monthlyManagementSheet } from './monthlyManagementSheet';

const fixture = () => ({ from: '2026-11-01', to: '2026-11-02', units: [{ id: 1, name: 'XN thử' }], registry: [{ assetKey: 'VEHICLE:1', code: 'XE-01', name: 'Máy kéo', vehicleType: 'Kéo', frameNumber: 'FRAME-1', powerHp: '120HP' }], usage: [{ assetKey: 'VEHICLE:1', code: 'XE-01', name: 'Máy kéo', reportUnitId: 1 }], monthlyActivity: [] } as unknown as OperationalReport);
it('keeps hour and kilometre rows separate, preserves daily zero and round-trips a real XLSX', () => {
  const data = fixture();
  data.monthlyActivity = [
    { assetKey: 'VEHICLE:1', unitId: 1, date: '2026-11-01', meterType: 'HOURS', quantity: 0, receivedFuel: 0, standardFuel: 0 },
    { assetKey: 'VEHICLE:1', unitId: 1, date: '2026-11-02', meterType: 'HOURS', quantity: 3, receivedFuel: 20, standardFuel: 15 },
    { assetKey: 'VEHICLE:1', unitId: 1, date: '2026-11-02', meterType: 'KM', quantity: 50, receivedFuel: 10, standardFuel: 12 },
  ];
  const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, monthlyManagementSheet(data), 'BC09');
  const sheet = XLSX.read(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })).Sheets.BC09;
  expect(sheet.L5.v).toBe(0); expect(sheet.N5.v).toBe(3); expect(sheet.P5.v).toBe(3);
  expect(sheet.P6.v).toBe(50); expect(sheet.S5.v).toBe(-5); expect(sheet.S6.v).toBe(2);
  expect(sheet.C5.v).toBe('FRAME-1'); expect(sheet.D5.v).toBe('120HP');
});
it('leaves unreported days blank and does not turn missing accepted metrics into zero', () => {
  const data = fixture(); data.monthlyActivity = [{ assetKey: 'VEHICLE:1', unitId: 1, date: '2026-11-01', meterType: 'HOURS', quantity: null, receivedFuel: null, standardFuel: 10 }];
  const sheet = monthlyManagementSheet(data);
  expect(sheet.N5).toBeUndefined(); expect(sheet.P5).toBeUndefined(); expect(sheet.Q5).toBeUndefined();
  expect(sheet.U5.v).toMatch(/thiếu chỉ số/);
});
it('includes assets with no official diary and labels multi-month periods without inventing a daily grid', () => {
  const data = fixture(); data.to = '2026-12-02'; const sheet = monthlyManagementSheet(data);
  expect(sheet.E5.v).toBe('XE-01'); expect(sheet.Q5.v).toMatch(/Chọn một tháng/);
});
