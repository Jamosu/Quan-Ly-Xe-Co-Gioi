// @vitest-environment node
import { expect, it } from 'vitest';
import { Workbook } from 'exceljs';
import * as XLSX from 'xlsx';
import { importFieldErrors, importSuggestion, importReviewWorkbook, type ImportReviewRow } from './importFeedback';
import { readPlanAssignments } from '../pages/reports/planAssignmentExcel';
import { planAssignmentCodes, planAssignmentColumns, planAssignmentSheet, planHeaders } from '../../../backend/src/common/utils/work-plan-excel-columns';

const file = async (book: Workbook) => new File([await book.xlsx.writeBuffer() as ArrayBuffer], 'kiem-tra.xlsx');
const fields = [{ key: 'code', label: 'Mã xe' }, { key: 'date', label: 'Ngày làm việc' }];
it('colors only the failed cell, preserves original values, formulas, sheets and comments', async () => {
  const original = new Workbook();
  const sheet = original.addWorksheet('Nguồn');
  sheet.addRows([['Mã xe', 'Ngày làm việc', 'Khối lượng'], ['00001', '31/02/2026', 0]]);
  sheet.getCell('A2').note = 'Ghi chú nguồn';
  sheet.getCell('B2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
  sheet.getCell('D2').value = { formula: 'C2+1', result: 1 };
  original.addWorksheet('Danh mục').addRow(['Giữ sheet nguồn']);
  const review = { line: 2, values: { code: '00001', date: '31/02/2026' }, errors: ['Ngày không tồn tại.'], fieldErrors: { date: ['Ngày không tồn tại.'] } };
  const book = await importReviewWorkbook([review], fields, { file: await file(original), sheet: 'Nguồn' });
  const out = book.getWorksheet('Nguồn')!;
  expect(out.getCell('A2').value).toBe('00001');
  expect(out.getCell('A2').note).toBe('Ghi chú nguồn');
  expect(out.getCell('A2').fill?.type).not.toBe('pattern');
  expect(out.getCell('B2').value).toBe('31/02/2026');
  expect(out.getCell('B2').fill).toMatchObject({ fgColor: { argb: 'FFFCA5A5' } });
  expect(out.getCell('B2').note).toContain('Ngày không tồn tại.');
  expect(out.getCell('B2').note).toContain('Gợi ý:');
  expect(out.getCell('C2').value).toBe(0);
  expect(out.getCell('D2').value).toMatchObject({ formula: 'C2+1', result: 1 });
  expect(book.getWorksheet('Danh mục')?.getCell('A1').value).toBe('Giữ sheet nguồn');
  expect(out.columnCount).toBe(4);

  out.getCell('B2').value = '10/12/2026';
  const corrected = await importReviewWorkbook([{ ...review, errors: [], fieldErrors: {} }], fields, { file: await file(book), sheet: 'Nguồn' });
  expect(corrected.getWorksheet('Nguồn')?.getCell('B2').fill).toMatchObject({ fgColor: { argb: 'FFE0F2FE' } });
  expect(corrected.getWorksheet('Nguồn')?.getCell('B2').note).toBeUndefined();
  expect(corrected.getWorksheet('_FleetImportCells')).toBeUndefined();
});
it('uses structured field errors, even when a correct value is named in the error message', () => {
  const row: ImportReviewRow = { line: 2, values: {}, errors: ['Model chưa khớp hãng sản xuất.'], fieldErrors: { model: ['Model chưa khớp hãng sản xuất.'] } };
  expect(importFieldErrors(row, { key: 'manufacturer', label: 'Hãng sản xuất' })).toEqual([]);
  expect(importFieldErrors(row, { key: 'model', label: 'Model' })).toHaveLength(1);
});
it('keeps the assignment template importable after download, correction and removal of old cell marks', async () => {
  const original = new Workbook();
  const sheet = original.addWorksheet(planAssignmentSheet);
  const headers = [...planHeaders.slice(0, 5), ...Object.values(planAssignmentColumns), ...planHeaders.slice(5), ...Object.values(planAssignmentCodes)];
  sheet.addRow(headers);
  sheet.addRow([1, 'Hạng mục', 'Lô 01', 'Ha', 30, '10/12/2026', 'XE-01', 'Tài xế', 'Đội trưởng', 10, '', '10:00', '', '', '10/12/2026', '', '', '261210017', '', '2612100012']);
  const source = await file(original);
  const parsed = await readPlanAssignments(source);
  expect(parsed.issues[0].fieldErrors).toHaveProperty('startTime');
  const { planAssignmentReviewFields } = await import('../pages/reports/planAssignmentExcel');
  const book = await importReviewWorkbook(parsed.issues.map(row => ({ line: row.line, values: parsed.sourceRows[row.line], errors: [row.error!], fieldErrors: row.fieldErrors })), planAssignmentReviewFields, { file: source, sheet: planAssignmentSheet });
  const start = book.getWorksheet(planAssignmentSheet)!.getCell(2, headers.indexOf(planAssignmentColumns.startTime) + 1);
  expect(start.note).toContain('Giờ bắt đầu');
  start.value = '07:00';
  const fixed = await readPlanAssignments(await file(book));
  expect(fixed.issues).toEqual([]);
  expect(fixed.rows[0]).toMatchObject({ startTime: '07:00', vehicleCode: 'XE-01', quantity: 10 });
});
it('supports explicit source columns under grouped headers and blank required cells', async () => {
  const original = new Workbook(), sheet = original.addWorksheet('Nhật ký');
  sheet.addRows([['BÁO CÁO'], ['STT', 'Ngày làm việc', 'Mã xe'], [1, 45900, '']]);
  const book = await importReviewWorkbook([{ line: 3, values: { code: '' }, errors: ['Thiếu mã xe.'], fieldErrors: { code: ['Thiếu mã xe.'] }, columns: { code: 3 } }], fields, { file: await file(original), sheet: 'Nhật ký' });
  expect(book.getWorksheet('Nhật ký')?.getCell('C3').note).toContain('Thiếu mã xe.');
  expect(book.getWorksheet('Nhật ký')?.getCell('B3').value).toBe(45900);
  expect(book.getWorksheet('Nhật ký')?.getCell('B3').note).toBeUndefined();
});
it('exports legacy xls as xlsx without replacing raw identifiers or bad values', async () => {
  const source = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(source, XLSX.utils.aoa_to_sheet([['Mã xe', 'Ngày làm việc'], ['00001', 'sai-ngày']]), 'Xe_MMTB');
  const raw = new File([XLSX.write(source, { type: 'array', bookType: 'xls' })], 'cu.xls');
  const book = await importReviewWorkbook([{ line: 2, values: {}, errors: ['Ngày không hợp lệ.'], fieldErrors: { date: ['Ngày không hợp lệ.'] } }], fields, { file: raw });
  expect(book.getWorksheet('Xe_MMTB')?.getCell('A2').value).toBe('00001');
  expect(book.getWorksheet('Xe_MMTB')?.getCell('B2').value).toBe('sai-ngày');
  expect(book.getWorksheet('Xe_MMTB')?.getCell('B2').note).toContain('Ngày không hợp lệ.');
});
it('keeps organization files reimportable after fixing highlighted source areas', async () => {
  const original = new Workbook(), sheet = original.addWorksheet('Nguồn cơ cấu');
  sheet.addRows([['Mã', 'Tên', 'Mã cấp trên', 'DT quy hoạch (ha)'], ['NT01', 'Nông trường', 'XN1', -1]]);
  const { readOrganizationFiles } = await import('./organizationExcel');
  const source = await file(original), parsed = await readOrganizationFiles([source], 'FARM');
  const row = parsed.rows[0];
  const marked = await importReviewWorkbook([{ line: row.sourceRow, values: row.originalValues!, errors: row.parseErrors!, fieldErrors: row.fieldErrors, columns: row.columns }], [{ key: 'plannedAreaHa', label: 'DT quy hoạch (ha)' }], { file: source });
  marked.getWorksheet('Nguồn cơ cấu')!.getCell('D2').value = 0;
  const fixed = await readOrganizationFiles([await file(marked)], 'FARM');
  expect(fixed.rows).toHaveLength(1);
  expect(fixed.rows[0].plannedAreaHa).toBe(0);
  expect(fixed.rows[0].parseErrors).toBeUndefined();
});

it('preserves the new workbook lookup sheets, named dropdowns and calculated names when marking errors', async () => {
  const original = new Workbook(), main = original.addWorksheet(planAssignmentSheet);
  main.addRows([['Mã xe/MMTB', 'Tên xe/MMTB', 'Giờ bắt đầu'], ['XE01 · Máy kéo', { formula: "VLOOKUP(A2,'Xe MMTB'!A2:C2,3,FALSE)", result: 'Máy kéo' }, 'bad']]);
  original.addWorksheet('Xe MMTB').addRows([['Giá trị chọn','Mã','Tên'], ['XE01 · Máy kéo','XE01','Máy kéo']]);
  for (const name of ['Tài xế','Đội trưởng','Thiết bị bổ sung']) original.addWorksheet(name).addRow(['Giá trị chọn','Mã','Tên']);
  original.definedNames.add("'Xe MMTB'!$A$2", 'Work_vehicles_1');
  main.getCell('A2').dataValidation = { type: 'list', formulae: ['Work_vehicles_1'] };
  const result = await importReviewWorkbook([{ line: 2, values: {}, errors: ['Sai giờ.'], fieldErrors: { startTime: ['Sai giờ.'] } }], [{ key: 'startTime', label: 'Giờ bắt đầu' }], { file: await file(original), sheet: planAssignmentSheet });
  expect(result.worksheets.filter(sheet => sheet.state === 'visible').map(sheet => sheet.name)).toEqual(original.worksheets.map(sheet => sheet.name));
  expect(result.getWorksheet(planAssignmentSheet)!.getCell('A2').dataValidation.formulae).toEqual(['Work_vehicles_1']);
  expect(result.definedNames.model).toEqual(original.definedNames.model);
  expect(result.getWorksheet(planAssignmentSheet)!.getCell('B2').value).toMatchObject({ formula: expect.stringContaining('VLOOKUP') });
  expect(result.getWorksheet(planAssignmentSheet)!.getCell('C2').note).toContain('Sai giờ.');
  expect(result.getWorksheet(planAssignmentSheet)!.getCell('A2').note).toBeUndefined();
});

it('marks only the raw wrong daily-report date and allows correcting and reimporting the downloaded file', async () => {
  const { DAILY_REPORT_FIELDS } = await import('./dailyReportFields');
  const { parseDailyReportSheet } = await import('./dailyReportImport');
  const original = new Workbook(), sheet = original.addWorksheet('Nhật ký');
  const values: Record<string, unknown> = { workDate: '12.2.2026', equipmentCode: 'XE01', operatorName: 'Người vận hành', jobCode: 'CV01', workLocation: 'Lô 1' };
  sheet.addRows([['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)], [1, ...DAILY_REPORT_FIELDS.map(field => values[field.key] ?? '')]]);
  const source = await file(original), bytes = await source.arrayBuffer();
  const parsed = parseDailyReportSheet(XLSX.read(bytes).Sheets['Nhật ký'], '2026-02');
  const row = parsed.rows[0];
  const marked = await importReviewWorkbook([{ line: row.line, values: row.values, errors: row.issues, fieldErrors: { workDate: row.issues }, columns: parsed.columns }], [...DAILY_REPORT_FIELDS], { file: source, sheet: 'Nhật ký' });
  const target = marked.getWorksheet('Nhật ký')!;
  expect(target.getCell('B2').value).toBe('12.2.2026');
  expect(target.getCell('B2').note).toContain('dd/mm/yyyy');
  expect(target.getCell('B2').fill).toMatchObject({ fgColor: { argb: 'FFFCA5A5' } });
  expect(target.getCell('C2').note).toBeUndefined();
  target.getCell('B2').value = '12/02/2026';
  const fixed = parseDailyReportSheet(XLSX.read(await (await file(marked)).arrayBuffer()).Sheets['Nhật ký'], '2026-02');
  expect(fixed.rows[0].date).toBe('2026-02-12'); expect(fixed.rows[0].issues).toEqual([]);
});

it('suggests only the mandatory slash date format for its date-cell error', () => {
  const suggestion = importSuggestion('Bắt buộc dd/mm/yyyy, ví dụ 12/02/2026. Chỉ dùng dấu / và đủ 2 chữ số ngày, tháng.');
  expect(suggestion).toContain('Chỉ dùng dấu /'); expect(suggestion).not.toContain('HH:mm');
});
