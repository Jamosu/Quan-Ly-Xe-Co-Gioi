import { readFile } from 'fs/promises';
import { resolve } from 'path';
import { inspectPlanWorkbook, privateDocumentPath, planDate, uploadedFileName } from './plan-extraction';
import { outsideWorkTemplate, workPlanTemplate } from './work-plan-template';
import * as XLSX from 'xlsx';

it('downloads an empty input sheet and two reference sheets, then reads only entered plan rows', async () => {
  const buffer = await workPlanTemplate({ unitName: 'Đơn vị A', jobs: [{ code: 'CV01', name: 'Ủi đường', outputUnit: 'Km' }], locations: [] });
  const workbook = XLSX.read(buffer);
  expect(workbook.SheetNames).toEqual(['Kế hoạch', 'Hạng mục công việc', 'Vị trí']);
  expect(workbook.Sheets['Kế hoạch']['!ref']).toBe('A1:H203');
  XLSX.utils.sheet_add_aoa(workbook.Sheets['Kế hoạch'], [[1, 'CV01 · Ủi đường', '17.5', 'Km', 13.75, '01/11/2026', '01/12/2026', 'Ghi chú']], { origin: 'A4' });
  const filled = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  const { items } = inspectPlanWorkbook({ originalname: 'mau.xlsx', buffer: filled, size: filled.length });
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ title: 'CV01 · Ủi đường', workLocation: '17.5', targetQuantity: 13.75, outputUnit: 'Km', startDate: '2026-11-01', expectedEndDate: '2026-12-01', notes: 'Ghi chú' });
});

it('reads all 43 work lines from the real BM 01, preserving instead of guessing an invalid date', async () => {
  const name = 'ỦI ĐƯỜNG THÁNG 10.xlsx';
  const buffer = await readFile(resolve(__dirname, '../../../docs', name));
  const { items } = inspectPlanWorkbook({ originalname: name, buffer, size: buffer.length });
  expect(items).toHaveLength(43);
  expect(items.reduce((total, row) => total + Number(row.targetQuantity), 0)).toBeCloseTo(667.075);
  expect(items.find(row => row.workLocation === '7.2')).toMatchObject({ expectedEndDate: '31/11/2026' });
});

it('rejects disguised CSV and paths outside private storage', () => {
  const buffer = Buffer.from('a,b,c');
  expect(() => inspectPlanWorkbook({ originalname: 'mau.xlsx', buffer, size: buffer.length })).toThrow('không phải bảng tính .xlsx');
  expect(() => privateDocumentPath('../secret.xlsx')).toThrow();
  expect(() => privateDocumentPath('C:/secret.xlsx')).toThrow();
});

it.each([
  ['ke-hoach.xlsx', 'ke-hoach.xlsx'],
  ['ỦI ĐƯỜNG THÁNG 10.xlsx', 'ỦI ĐƯỜNG THÁNG 10.xlsx'],
  [Buffer.from('ỦI ĐƯỜNG THÁNG 10.xlsx', 'utf8').toString('latin1'), 'ỦI ĐƯỜNG THÁNG 10.xlsx'],
  ['café.xlsx', 'café.xlsx'],
])('preserves the uploaded plan filename %s', (originalname, expected) => {
  expect(uploadedFileName(originalname)).toBe(expected);
});

it.each(['12.2.2026', '12/02/2026', '12-2-2026', '2026-02-12'])('normalizes a valid plan date %s', value => {
  expect(planDate(value)).toBe('2026-02-12');
});
it.each(['31.2.2026', '29/02/2026', '12.2/2026', 'abc', '12/02', '0/2/2026'])('keeps an invalid plan date %s invalid', value => {
  expect(planDate(value)).toBe('');
});
it('sets both plan date columns to dd/mm/yyyy with strict validation and cell-only invalid highlighting', async () => {
  const { Workbook } = await import('exceljs');
  const book = new Workbook(); await book.xlsx.load(await workPlanTemplate() as never);
  const sheet = book.worksheets[0];
  for (const address of ['F2','G2','F201','G201']) {
    const cell = sheet.getCell(address);
    expect(cell.numFmt).toBe('@');
    expect(cell.dataValidation).toMatchObject({ type: 'custom', allowBlank: true, showErrorMessage: true, errorStyle: 'stop' });
    expect(cell.dataValidation.formulae[0]).toContain(`ISTEXT(${address})`);
    expect(cell.dataValidation.formulae[0]).toContain(`${address}<>"29/02/1900"`);
  }
  expect((sheet as typeof sheet & { conditionalFormattings: { ref: string }[] }).conditionalFormattings.map(rule => rule.ref)).toEqual(['F2:F201','G2:G201']);
});

it.each(['12.2.2026','12-02-2026','12/2/2026','2026-02-12'])('retains a wrong Excel date format %s as a cell error instead of silently normalizing it', async raw => {
  const buffer = await workPlanTemplate(); const book = XLSX.read(buffer);
  XLSX.utils.sheet_add_aoa(book.Sheets['Kế hoạch'], [[1, 'Ủi đường', 'Lô 1', 'Ha', 1, raw, '12/02/2026']], { origin: 'A2' });
  const filled = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  const { items } = inspectPlanWorkbook({ buffer: filled, size: filled.length, originalname: 'mau.xlsx' });
  expect(items[0]).toMatchObject({ startDate: raw, expectedEndDate: '2026-02-12', dateFormatErrors: { startDate: expect.stringContaining('Chỉ dùng dấu /') } });
});

it('filters the assignment code list without changing earlier job or unit lookups', async () => {
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  const data = await outsideWorkTemplate([
    { code: 'HTD03', name: 'Chôn trụ điện', parentName: 'HẠ TẦNG ĐIỆN', outputUnit: 'Trụ' },
    { code: 'CTMB22', name: 'Ủi hủy trụ chống ngã', parentName: 'CẢI TẠO MẶT BẰNG', outputUnit: 'ha' },
  ], [], []);
  await book.xlsx.load(data as never);
  const [main, jobs] = book.worksheets;
  expect(main.views[0]).toMatchObject({ state: 'frozen', ySplit: 3 });
  expect(main.getCell('C1').dataValidation.type).toBe('list');
  expect(main.getCell('F4').dataValidation.formulae[0]).toContain('$I$2');
  expect(main.getCell('F23').dataValidation.type).toBe('list');
  expect(main.getCell('E4').formula).toContain('$B$2:$D$3');
  expect(main.getCell('M23').formula).toContain('F23');
  expect(main.getCell('B4').dataValidation.type).toBe('custom');
  expect(jobs.getCell('F2').text).toContain('chon tru dien');
  expect(jobs.getCell('K2').text).toBe('HẠ TẦNG ĐIỆN');
  expect(jobs.getCell('L1').formula).toContain('$F$1');
  expect(jobs.getCell('G2').formula).toContain('$C$1');
  expect(jobs.getCell('I2').formula).toContain('INDEX($B$2');
});
