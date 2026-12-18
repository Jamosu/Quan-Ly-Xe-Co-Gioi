import * as XLSX from 'xlsx';
import { downloadDailyReportTemplate, buildDailyReportTemplate, parseDailyReportSheet, mapDailyImportRow } from './dailyReportImport';
import { DAILY_REPORT_FIELDS } from './dailyReportFields';
import { DISPATCH_REPORT_FIELDS } from './dispatchOrderReport';
import { DailyContext } from '../api/dailyReportsApi';

const refs: DailyContext = { units: [], assets: [{ id: 31, code: 'MM-01', name: 'Máy thật', type: 'VEHICLE' }], jobs: [{ id: 'job-1', code: 'CV-01', name: 'Đào mương' }], teamLeaders: [{ id: 7, empCode: 'TX-7', fullName: 'Đội trưởng tài xế' }] };
const values: Record<string, unknown> = { workDate: '07/11/2026', equipmentName: 'Máy thật', equipmentCode: 'MM-01', operatorName: 'Người vận hành', teamLeaderName: 'Đội trưởng tài xế', workLocation: 'Lô 7', jobCode: 'CV-01', jobName: 'Đào mương', meterStart: 100, meterEnd: 103.5, operatingTotal: 999, outputUnit: 'm3', actualOutput: 0, actualHours: 999, idleHours: 0, fuelRate: 0, standardFuel: 999, receivedFuel: 0, notes: 'Mô tả thực tế' };
beforeEach(() => { vi.useFakeTimers().setSystemTime(new Date('2026-11-07T06:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });
it('reads the legacy 19-column export without shifting notes/fuel and preserves zeros', () => {
  const legacy = DISPATCH_REPORT_FIELDS.filter(field => field.key !== 'actualHours');
  const sheet = XLSX.utils.aoa_to_sheet([['STT', ...legacy.map(field => field.label)], [1, ...legacy.map(field => values[field.key] ?? '')]]);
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
  expect(Object.keys(bad.fieldErrors)).toEqual(['equipmentCode', 'jobName', 'teamLeaderName', 'actualHours']);
});
it('checks the names against the selected codes and rejects a driver in the leader field', () => {
  const person = { id: 8, empCode: 'TX-8', fullName: 'Họ Tên Tài Xế' };
  const source = { line: 2, date: '2026-11-07', values: { ...values, actualHours: 2,
    equipmentName: 'Sai tên xe', jobName: 'Sai tên việc', operatorName: 'Tên gõ sai', teamLeaderName: person.fullName }, issues: [] };
  expect(Object.keys(mapDailyImportRow(source, { ...refs, operatorEmployees: [person] }, '2026-11', '63').fieldErrors).sort())
    .toEqual(['equipmentName', 'jobName', 'operatorName', 'teamLeaderName']);
  const fixed = mapDailyImportRow({ ...source, values: { ...values, actualHours: 2, operatorName: 'TX-8 · Họ Tên Tài Xế', teamLeaderName: 'TX-7' } }, { ...refs, operatorEmployees: [person] }, '2026-11', '63');
  expect(fixed.issues).toEqual([]);
  expect(fixed.row).toMatchObject({ operatorEmployeeId: '8', operatorName: person.fullName, teamLeaderEmployeeId: '7' });
});
it('excludes dates outside the selected month, accepts overdue rows and marks invalid or future dates', () => {
  const rows = [['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)], ...['07/10/2026', '01/11/2026', '31/02/2026'].map((date, index) => [index + 1, ...DAILY_REPORT_FIELDS.map(field => field.key === 'workDate' ? date : values[field.key] ?? '')])];
  const parsed = parseDailyReportSheet(XLSX.utils.aoa_to_sheet(rows), '2026-11');
  expect(parsed.outsideMonth).toBe(1); expect(parsed.rows).toHaveLength(2);
  expect(mapDailyImportRow(parsed.rows[0], refs, '2026-11', '63').fieldErrors.workDate).toBeUndefined();
  expect(mapDailyImportRow({ ...parsed.rows[0], date: '2026-11-30' }, refs, '2026-11', '63').fieldErrors.workDate.join(' ')).toContain('tương lai');
  expect(parsed.rows[1].issues.join(' ')).toContain('Ngày không tồn tại');
  expect(mapDailyImportRow({ ...parsed.rows[0], values: { ...values, receivedFuel: '#N/A' } }, refs, '2026-11', '63').issues.join(' ')).toContain('số không âm');
});
it('does not turn numeric date-group headings without vehicle/job/person data into report rows', () => {
  const sheet = XLSX.utils.aoa_to_sheet([['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)], ['', '', 45993], [1, ...DAILY_REPORT_FIELDS.map(field => values[field.key] ?? '')]]);
  expect(parseDailyReportSheet(sheet, '2026-11').rows).toHaveLength(1);
});

it('marks bad numeric and required values without marking valid vehicle and job cells', () => {
  const result = mapDailyImportRow({ line: 2, date: '2026-11-07', values: { ...values, actualHours: '', idleHours: -1, operatorName: '', workLocation: '' }, issues: [] }, refs, '2026-11', '63');
  expect(Object.keys(result.fieldErrors).sort()).toEqual(['idleHours', 'operatorName', 'workLocation']);
  expect(result.fieldErrors.equipmentCode).toBeUndefined();
  expect(result.fieldErrors.jobCode).toBeUndefined();
});

it('round-trips the new time column without changing meter/fuel positions and marks only a bad period cell', () => {
  const data = { ...values, actualHours: 2, workPeriod: '07:30 – 10:00' };
  const fields = [...DAILY_REPORT_FIELDS, { key: 'workPeriod', label: 'Giờ làm việc' }];
  const sheet = XLSX.utils.aoa_to_sheet([['STT', ...fields.map(field => field.label)], [1, ...fields.map(field => data[field.key] ?? '')]]);
  const parsed = parseDailyReportSheet(sheet, '2026-11');
  const mapped = mapDailyImportRow(parsed.rows[0], refs, '2026-11', '63');
  expect(mapped.issues).toEqual([]);
  expect(mapped.row).toMatchObject({ workStartTime: '07:30', workEndTime: '10:00', actualHours: '2', meterStart: '100', meterEnd: '103.5', receivedFuel: '0', notes: 'Mô tả thực tế' });
  const bad = mapDailyImportRow({ ...parsed.rows[0], values: { ...parsed.rows[0].values, workPeriod: '10:00 – 07:00' } }, refs, '2026-11', '63');
  expect(Object.keys(bad.fieldErrors)).toEqual(['workPeriod']);
});

it.each(['7.11.2026', '07-11-2026', '7/11/2026', '2026-11-07', '31/11/2026'])('marks only the date cell for invalid date %s and retains its raw value', workDate => {
  const row: Record<string, unknown> = { ...values, workDate, actualHours: 3.5 };
  const sheet = XLSX.utils.aoa_to_sheet([['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)], [1, ...DAILY_REPORT_FIELDS.map(field => row[field.key] ?? '')]]);
  const parsed = parseDailyReportSheet(sheet, '2026-11');
  expect(parsed.rows).toHaveLength(1); expect(parsed.outsideMonth).toBe(0);
  expect(parsed.rows[0].date).toBe(''); expect(parsed.rows[0].values.workDate).toBe(workDate);
  const result = mapDailyImportRow(parsed.rows[0], { units: [], assets: [], jobs: [] }, '2026-11', '63');
  expect(Object.keys(result.fieldErrors)).toEqual(['workDate']);
  expect(result.issues.length).toBe(1);
});
it('accepts dd/mm/yyyy and keeps legacy native Excel dates, including the 1904 date system', () => {
  const make = (workDate: unknown) => XLSX.utils.aoa_to_sheet([['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)], [1, ...DAILY_REPORT_FIELDS.map(field => field.key === 'workDate' ? workDate : values[field.key] ?? '')]]);
  expect(parseDailyReportSheet(make('07/11/2026'), '2026-11').rows[0].date).toBe('2026-11-07');
  const serial = (Date.UTC(2026, 10, 7) - Date.UTC(1899, 11, 30)) / 86400000;
  expect(parseDailyReportSheet(make(serial), '2026-11').rows[0].date).toBe('2026-11-07');
  expect(parseDailyReportSheet(make(serial - 1462), '2026-11', true).rows[0].date).toBe('2026-11-07');
});

it('keeps job search separate from the daily import, including dates and job lookups', async () => {
  vi.useRealTimers();
  const book = await buildDailyReportTemplate({ ...refs, jobs: [{ ...refs.jobs[0], parentName: 'Hạ tầng điện', metadataJson: { targetUnit: 'm3' } }] });
  const sheet = book.worksheets[0];
  expect(sheet.getCell('C1').dataValidation.type).toBe('list');
  expect(sheet.getCell('H53').dataValidation.formulae[0]).toContain('$I$2');
  expect(sheet.getCell('I4').formula).toContain('H4');
  expect(sheet.getCell('M53').formula).toContain('H53');
  expect(sheet.getCell('B4').dataValidation.type).toBe('custom');
  sheet.getCell('B4').value = '07/11/2026';
  sheet.getCell('H4').value = 'CV-01';
  const loaded = XLSX.read(await book.xlsx.writeBuffer(), { type: 'array' });
  const parsed = parseDailyReportSheet(loaded.Sheets['Nhật ký'], '2026-11');
  expect(parsed.rows).toHaveLength(1);
  expect(parsed.rows[0]).toMatchObject({ line: 4, date: '2026-11-07', values: { jobCode: 'CV-01' } });
});

it('keeps every vehicle code and employee across a saved diary with duplicate names', async () => {
  const context: DailyContext = { ...refs,
    assets: Array.from({ length: 119 }, (_, i) => ({ ...refs.assets[0], id: i + 1, code: 'X-' + i, name: i % 2 ? 'B' : 'A' })),
    operatorEmployees: Array.from({ length: 9 }, (_, i) => ({ id: i + 1, empCode: 'TX-' + i, fullName: 'Nguyễn An' })),
  };
  const book = await buildDailyReportTemplate(context);
  vi.useRealTimers();
  const { Workbook } = await import('exceljs');
  const saved = new Workbook();
  await saved.xlsx.load(await book.xlsx.writeBuffer());
  const main = saved.getWorksheet('Nhật ký')!, catalog = saved.getWorksheet('Xe MMTB')!;
  expect(catalog.getCell('E2').text).toBe("'Xe MMTB'!$F$2:$F$61");
  expect(catalog.getCell('E3').text).toBe("'Xe MMTB'!$F$62:$F$120");
  expect(catalog.getCell('F61').text).toBe('X-118');
  expect(catalog.getCell('F120').text).toBe('X-117');
  for (const row of [4, 53]) {
    expect(main.getCell('C' + row).dataValidation.formulae[0]).toContain('$D$2:$D$3');
    expect(main.getCell('C' + row).formula).toContain('D' + row);
    expect(main.getCell('D' + row).dataValidation.formulae[0]).toContain('$C' + row);
    expect(main.getCell('D' + row).dataValidation.formulae[0]).toContain('$A$2:$A$120');
    expect(main.getCell('E' + row).dataValidation.formulae[0]).toContain('$A$2:$A$10');
  }
  const operatorName = saved.getWorksheet('Tài xế')!.getCell('A10').text;
  const source = { line: 53, date: '2026-11-07', issues: [], values: { ...values, equipmentName: 'B', equipmentCode: 'X-117', actualHours: 3.5, operatorName } };
  const mapped = mapDailyImportRow(source, context, '2026-11', '63');
  expect(mapped.issues).toEqual([]);
  expect(mapped.row).toMatchObject({ assetKey: 'VEHICLE:118', operatorEmployeeId: '9' });
});
it('explains missing references before downloading an incomplete template', async () => {
  await expect(downloadDailyReportTemplate(refs)).rejects.toThrow('tài xế');
  await expect(downloadDailyReportTemplate({ ...refs, assets: [] })).rejects.toThrow('xe/MMTB');
});
