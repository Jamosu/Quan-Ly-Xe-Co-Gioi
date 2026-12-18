import * as XLSX from 'xlsx';
import { parseDailyReportSheet, mapDailyImportRow } from './dailyReportImport';
import { DAILY_REPORT_FIELDS } from './dailyReportFields';
import { DISPATCH_REPORT_FIELDS } from './dispatchOrderReport';
import { DailyContext } from '../api/dailyReportsApi';

const refs: DailyContext = { units: [], assets: [{ id: 31, code: 'MM-01', name: 'Máy thật', type: 'VEHICLE' }], jobs: [{ id: 'job-1', code: 'CV-01', name: 'Đào mương' }], teamLeaders: [{ id: 7, empCode: 'TX-7', fullName: 'Đội trưởng tài xế' }] };
const values: Record<string, unknown> = { workDate: '2026-11-07', equipmentName: 'Máy thật', equipmentCode: 'MM-01', operatorName: 'Người vận hành', teamLeaderName: 'Đội trưởng tài xế', workLocation: 'Lô 7', jobCode: 'CV-01', jobName: 'Đào mương', meterStart: 100, meterEnd: 103.5, operatingTotal: 999, outputUnit: 'm3', actualOutput: 0, actualHours: 999, idleHours: 0, fuelRate: 0, standardFuel: 999, receivedFuel: 0, notes: 'Mô tả thực tế' };
beforeEach(() => { vi.useFakeTimers().setSystemTime(new Date('2026-11-07T06:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });
it('reads the new 19-column export without shifting notes/fuel and preserves zeros', () => {
  const sheet = XLSX.utils.aoa_to_sheet([['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)], [1, ...DAILY_REPORT_FIELDS.map(field => values[field.key] ?? '')]]);
  const parsed = parseDailyReportSheet(sheet, '2026-11');
  const mapped = mapDailyImportRow(parsed.rows[0], refs, '2026-11', '63');
  expect(mapped.issues).toEqual([]);
  expect(mapped.row).toMatchObject({ assetKey: 'VEHICLE:31', jobId: 'job-1', teamLeaderEmployeeId: '7', meterEnd: '103.5', actualOutput: '0', fuelRate: '0', receivedFuel: '0', actualHours: '', notes: 'Mô tả thực tế' });
});
it('reads the old 20-column merged workbook and uses only actual merged date cells', () => {
  const headers = ['STT', 'Ngày làm việc', 'TÊN MMTB', 'MÃ MMTB', 'TÊN NHÂN SỰ VẬN HÀNH', 'TÊN ĐỘI TRƯỞNG QUẢN LÝ', 'KHU VỰC - VỊ TRÍ LÀM VIỆC', 'MÃ CÔNG VIỆC', 'HẠNG MỤC CÔNG VIỆC'];
  const row = [1, ...DISPATCH_REPORT_FIELDS.map(field => values[field.key] ?? '')];
  const second = [...row]; second[0] = 2; second[1] = '';
  const sheet = XLSX.utils.aoa_to_sheet([['BÁO CÁO'], headers, [], [], Array.from({ length: 20 }, (_, i) => i + 1), row, second]);
  sheet['!merges'] = [{ s: { r: 5, c: 1 }, e: { r: 6, c: 1 } }];
  const parsed = parseDailyReportSheet(sheet, '2026-11');
  expect(parsed.rows).toHaveLength(2); expect(parsed.rows.map(row => row.date)).toEqual(['2026-11-07', '2026-11-07']);
  const mapped = mapDailyImportRow(parsed.rows[1], refs, '2026-11', '63');
  expect(mapped.row).toMatchObject({ actualHours: '', idleHours: '0', receivedFuel: '0', notes: 'Mô tả thực tế' });
  expect(mapped.issues).toEqual([]);
  delete sheet['!merges'];
  expect(parseDailyReportSheet(sheet, '2026-11').rows[1].issues).toContain('Thiếu ngày làm việc.');
});
it('maps a unique job name when its code is empty and never fabricates unknown IDs or substitutes the mechanical manager', () => {
  const source = { line: 6, date: '2026-11-07', values: { ...values, jobCode: '' }, issues: [] };
  expect(mapDailyImportRow(source, refs, '2026-11', '63').row.jobId).toBe('job-1');
  const bad = mapDailyImportRow({ ...source, values: { ...source.values, equipmentCode: 'MM01', teamLeaderName: 'Trưởng cơ giới XN', jobName: 'Việc không có' } }, refs, '2026-11', '63');
  expect(bad.row).toMatchObject({ assetKey: '', jobId: '', teamLeaderEmployeeId: '' });
  expect(bad.issues.join(' ')).toMatch(/Mã MMTB.*Công việc.*Đội trưởng/);
});
it('excludes dates outside the selected month and reports invalid dates, numbers and D+3 deadlines', () => {
  const rows = [['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)], ...['2026-10-07', '2026-11-01', '31/02/2026'].map((date, index) => [index + 1, ...DAILY_REPORT_FIELDS.map(field => field.key === 'workDate' ? date : values[field.key] ?? '')])];
  const parsed = parseDailyReportSheet(XLSX.utils.aoa_to_sheet(rows), '2026-11');
  expect(parsed.outsideMonth).toBe(1); expect(parsed.rows).toHaveLength(2);
  expect(mapDailyImportRow(parsed.rows[0], refs, '2026-11', '63').issues.join(' ')).toContain('D+3');
  expect(parsed.rows[1].issues.join(' ')).toContain('Ngày không tồn tại');
  expect(mapDailyImportRow({ ...parsed.rows[0], values: { ...values, receivedFuel: '#N/A' } }, refs, '2026-11', '63').issues.join(' ')).toContain('số không âm');
});
it('does not turn numeric date-group headings without vehicle/job/person data into report rows', () => {
  const sheet = XLSX.utils.aoa_to_sheet([['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)], ['', '', 45993], [1, ...DAILY_REPORT_FIELDS.map(field => values[field.key] ?? '')]]);
  expect(parseDailyReportSheet(sheet, '2026-11').rows).toHaveLength(1);
});
