import ExcelJS from 'exceljs';
import { assignmentReportRows, buildDailyWorkWorkbook, DAILY_WORK_COLORS } from './dailyWorkReportWorkbook';
import type { FleetWorkEntry } from '../api/fleetWorkApi';
import type { DailyEntry } from '../api/dailyReportsApi';

it('exports fuel as numbers without the fuel-method control or its label', async () => {
  const book = await buildDailyWorkWorkbook([{ values: { fuelRate: 0.4, standardFuel: 0.8, receivedFuel: 1, meterType: 'KM' }, extra: {} }],
    { title: 'NHẬT KÝ', period: '11/12/2026', sortDirection: 'asc', extraColumns: [] });
  const saved = new ExcelJS.Workbook(); await saved.xlsx.load(await book.xlsx.writeBuffer());
  const sheet = saved.worksheets[0];
  expect(sheet.getCell('Q7').value).toBe(0.4); expect(sheet.getCell('R7').value).toBe(0.8); expect(sheet.getCell('S7').value).toBe(1);
  expect(sheet.columnCount).toBe(20);
  expect(JSON.stringify(sheet.getRow(7).values)).not.toMatch(/Theo km|Theo giờ|fuelMethodConfirmed|KM/);
});

it('splits Admin exports by unit ID, removes the unit column and preserves every record and sheet style', async () => {
  const options = { title: 'NHẬT KÝ', period: 'Tháng 12/2026', sortDirection: 'desc' as const, splitByUnit: true,
    extraColumns: [{ key: 'unit', label: 'Đơn vị' }, { key: 'status', label: 'Trạng thái' }] };
  const rows = [
    { unitId: 1, unitName: 'XN Chuối DP1', values: { notes: 'Dòng A', actualOutput: 0, meterStart: 0 }, extra: { unit: 'XN Chuối DP1', status: 'Hoàn thành' } },
    { unitId: 2, unitName: 'CGLĐ LP', values: { notes: 'Dòng B', actualOutput: 2 }, extra: { unit: 'CGLĐ LP', status: 'Chờ xác nhận' } },
    { unitId: 1, unitName: 'XN Chuối DP1', values: { notes: 'Dòng C', actualOutput: 5 }, extra: { unit: 'XN Chuối DP1', status: 'Hoàn thành' } },
  ];
  const book = await buildDailyWorkWorkbook(rows, options);
  const saved = new ExcelJS.Workbook(); await saved.xlsx.load(await book.xlsx.writeBuffer());
  expect(saved.worksheets.map(sheet => sheet.name)).toEqual(['XN Chuối DP1', 'CGLĐ LP']);
  const [first, second] = saved.worksheets;
  expect(first.getCell('A7').value).toBe(2); expect(first.getCell('A8').value).toBe(1); expect(second.getCell('A7').value).toBe(1);
  expect([first.getCell('T7').value, first.getCell('T8').value, second.getCell('T7').value]).toEqual(['Dòng A', 'Dòng C', 'Dòng B']);
  expect([first.getCell('N7').value, first.getCell('N8').value, second.getCell('N7').value]).toEqual([0, 5, 2]);
  for (const sheet of saved.worksheets) {
    expect(sheet.columnCount).toBe(21); expect(sheet.getCell('U2').value).toBe('Trạng thái');
    expect(sheet.getRow(2).values).not.toContain('Đơn vị');
    expect(sheet.getCell('A1').value).toContain(sheet.name);
    expect(sheet.getCell('A2').fill).toMatchObject({ fgColor: { argb: DAILY_WORK_COLORS.header } });
    expect(sheet.getCell('P7').fill).toMatchObject({ fgColor: { argb: DAILY_WORK_COLORS.idle } });
    expect(sheet.getCell('R3').master.address).toBe('Q3');
  }
  expect(first.getCell('J7').value).toBe(0); expect(first.getCell('J7').numFmt).toContain('"-"');
});

it('keeps same-name units separate and handles invalid, long, duplicate and reserved sheet names', async () => {
  const names = ['Đơn vị giống nhau', 'Đơn vị giống nhau', 'XN / LP: [Khu 1] * ?', 'Một tên đơn vị rất dài cần được rút gọn để dùng trong Excel A', 'Một tên đơn vị rất dài cần được rút gọn để dùng trong Excel B', "'Đơn vị'", 'History', "'  'Đơn vị A'  '", 'a'.repeat(28) + "' 😀"];
  const book = await buildDailyWorkWorkbook(names.map((name, index) => ({ unitId: index + 1, unitName: name, values: { notes: String(index) }, extra: {} })),
    { title: 'GIAO VIỆC', period: '10/12/2026', sortDirection: 'asc', splitByUnit: true, extraColumns: [] });
  const saved = new ExcelJS.Workbook(); await saved.xlsx.load(await book.xlsx.writeBuffer());
  expect(saved.worksheets).toHaveLength(names.length);
  expect(new Set(saved.worksheets.map(sheet => sheet.name.toLowerCase())).size).toBe(names.length);
  saved.worksheets.forEach((sheet, index) => {
    expect(sheet.name.length).toBeLessThanOrEqual(31); expect(sheet.name).not.toMatch(/[\\/*?:\[\]]|^'|'$/);
    expect(sheet.getCell('A1').value).toContain(names[index]); expect(sheet.getCell('T7').value).toBe(String(index));
  });
});

it('exports an empty Admin selection without inventing units or a unit column', async () => {
  const book = await buildDailyWorkWorkbook([], { title: 'NHẬT KÝ', period: '10/12/2026', sortDirection: 'asc', splitByUnit: true, extraColumns: [{ key: 'unit', label: 'Đơn vị' }] });
  expect(book.worksheets).toHaveLength(1);
  expect(book.worksheets[0].name).toBe('Báo cáo MMTB');
  expect(book.worksheets[0].rowCount).toBe(6); expect(book.worksheets[0].columnCount).toBe(20);
});

it('exports the CGTC AD grouped headers, colors, typed values and extras after the twenty core columns', async () => {
  const book = await buildDailyWorkWorkbook([{ values: { workDate: '2026-12-10', jobName: 'Tên danh mục', assignmentTitle: 'Công việc đã giao', meterStart: 0, meterEnd: 8, operatingTotal: 8, actualHours: 6, idleHours: 2, actualOutput: 0, receivedFuel: 0, notes: 'Ghi chú đầy đủ' }, extra: { unit: 'DP1', status: 'Hoàn thành' } }],
    { title: 'NHẬT KÝ XE / MMTB', period: 'Tháng 12/2026', sortDirection: 'asc', extraColumns: [{ key: 'unit', label: 'Đơn vị' }, { key: 'status', label: 'Trạng thái' }] });
  const reopened = new ExcelJS.Workbook(); await reopened.xlsx.load(await book.xlsx.writeBuffer());
  const sheet = reopened.worksheets[0];
  expect(sheet.getCell('I7').value).toBe('Công việc đã giao');
  expect(sheet.getCell('J7').value).toBe(0); expect(sheet.getCell('J7').numFmt).toContain('"-"');
  expect(sheet.getCell('N7').value).toBe(0); expect(sheet.getCell('O7').value).toBe(6); expect(sheet.getCell('P7').value).toBe(2);
  expect(sheet.getCell('S7').value).toBe(0); expect(sheet.getCell('T7').value).toBe('Ghi chú đầy đủ');
  expect(sheet.getCell('U2').value).toBe('Đơn vị'); expect(sheet.getCell('V7').value).toBe('Hoàn thành');
  expect(sheet.getCell('B7').value).toBe('10/12/2026'); expect(sheet.getCell('B7').numFmt).toBe('@');
  expect(sheet.getCell('B7').dataValidation).toMatchObject({ type: 'custom', showErrorMessage: true, errorStyle: 'stop' });
  expect(sheet.getCell('J2').isMerged).toBe(true); expect(sheet.getCell('R3').master.address).toBe('Q3');
  expect(sheet.getCell('A2').fill).toMatchObject({ fgColor: { argb: DAILY_WORK_COLORS.header } });
  expect(sheet.getCell('P7').fill).toMatchObject({ fgColor: { argb: DAILY_WORK_COLORS.idle } });
  expect(sheet.getCell('D7').fill).toMatchObject({ fgColor: { argb: DAILY_WORK_COLORS.reference } });
  expect(sheet.getCell('A7').font.name).toBe('Cambria');
  expect(sheet.rowCount).toBe(7);
  expect(JSON.stringify(sheet.model)).not.toMatch(/ID nhật ký|ID công việc|ID kế hoạch/);
});

it('keeps unit columns optional, missing values distinct from zero, and does not invent actuals for assignments without diaries', async () => {
  const work = { id: 1, title: 'Ủi đường', startAt: '2026-12-09T23:00:00Z', endAt: '2026-12-10T10:00:00Z', outputUnit: 'Km', plannedQuantity: 100, workLocation: 'Lô A', snapshotJson: { assetName: 'Máy ủi', assetCode: 'UI-1', driverName: 'Người vận hành', jobCode: 'CV-1', jobName: 'Danh mục ủi', unitName: 'DP1' }, updatedBy: { fullName: 'Kế hoạch' }, reports: [] } as unknown as FleetWorkEntry & { reports: DailyEntry[] };
  const rows = assignmentReportRows([work]);
  expect(rows[0].values.workDate).toBe('2026-12-10');
  expect(rows[0].values.actualOutput).toBeUndefined(); expect(rows[0].values.actualHours).toBeUndefined();
  const report = { valuesJson: { actualOutput: 30, meterStart: 0, idleHours: 0, receivedFuel: 0 }, reportDate: '2026-12-10', status: 'ACCEPTED' } as unknown as DailyEntry;
  const reported = assignmentReportRows([{ ...work, reports: [report] }]);
  expect(reported[0].values.actualOutput).toBe(30); expect(reported[0].extra.plannedQuantity).toBe(100);
  expect(reported[0].extra.diaryStatus).toBe('Hoàn thành');
  const book = await buildDailyWorkWorkbook(rows, { title: 'GIAO VIỆC', period: '10/12/2026', sortDirection: 'asc', extraColumns: [] });
  expect(book.worksheets[0].columnCount).toBe(20);
  expect(book.worksheets[0].getCell('J7').value).toBe('-');
  expect(book.worksheets[0].getCell('N7').value).toBeNull();
  expect(book.worksheets[0].getCell('J7').fill).toMatchObject({ fgColor: { argb: DAILY_WORK_COLORS.missingMeter } });
});

it('keeps slash-only date validation in every unit sheet and round trips corrected report dates', async () => {
  const { parseDailyReportSheet } = await import('./dailyReportImport');
  const XLSX = await import('xlsx');
  const rows = [1,2].map(unitId => ({ unitId, unitName: 'XN ' + unitId, values: { workDate: '2026-02-12', equipmentCode: 'XE01', operatorName: 'Người vận hành', jobCode: 'CV01', workLocation: 'Lô 1' }, extra: {} }));
  const options = { title: 'NHẬT KÝ', period: 'Tháng 02/2026', sortDirection: 'asc' as const, splitByUnit: true, extraColumns: [] };
  const book = await buildDailyWorkWorkbook(rows, options);
  const reopened = new ExcelJS.Workbook(); await reopened.xlsx.load(await book.xlsx.writeBuffer());
  for (const sheet of reopened.worksheets) {
    const cell = sheet.getCell('B7'); expect(cell.value).toBe('12/02/2026'); expect(cell.numFmt).toBe('@');
    expect(cell.dataValidation).toMatchObject({ type: 'custom', showErrorMessage: true, errorStyle: 'stop' });
    expect(cell.dataValidation.formulae[0]).toContain('MID(B7,3,1)="/"');
    expect(sheet.getCell('B2').note).toContain('dd/mm/yyyy');
    expect((sheet as typeof sheet & { conditionalFormattings: { ref: string }[] }).conditionalFormattings.map(rule => rule.ref)).toContain('B7:B7');
  }
  let source = XLSX.read(await reopened.xlsx.writeBuffer());
  for (const sheet of source.SheetNames) expect(parseDailyReportSheet(source.Sheets[sheet], '2026-02').rows[0]).toMatchObject({ date: '2026-02-12', issues: [] });
  reopened.worksheets[0].getCell('B7').value = '12.2.2026';
  source = XLSX.read(await reopened.xlsx.writeBuffer());
  const invalid = parseDailyReportSheet(source.Sheets[source.SheetNames[0]], '2026-02').rows[0];
  expect(invalid.values.workDate).toBe('12.2.2026'); expect(invalid.issues[0]).toContain('Chỉ dùng dấu /');
  reopened.worksheets[0].getCell('B7').value = '13/02/2026';
  source = XLSX.read(await reopened.xlsx.writeBuffer());
  expect(parseDailyReportSheet(source.Sheets[source.SheetNames[0]], '2026-02').rows[0]).toMatchObject({ date: '2026-02-13', issues: [] });
});
