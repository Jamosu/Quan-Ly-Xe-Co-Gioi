import type { Worksheet } from 'exceljs';

// Text preserves the separator typed by the user before Excel can convert it to a date serial.
export function applySlashDateColumn(sheet: Worksheet, column: number, firstRow: number, lastRow: number, headerRow = 1) {
  sheet.getColumn(column).numFmt = '@';
  const validDate = (address: string) => `IFERROR(AND(ISTEXT(${address}),LEN(${address})=10,MID(${address},3,1)="/",MID(${address},6,1)="/",TEXT(DATE(RIGHT(${address},4),MID(${address},4,2),LEFT(${address},2)),"dd/mm/yyyy")=${address},${address}<>"29/02/1900"),FALSE)`;
  sheet.getCell(headerRow, column).note = 'Bắt buộc dd/mm/yyyy, ví dụ 12/02/2026. Dùng dấu / và đủ 2 chữ số ngày, tháng; không nhận dấu chấm hoặc gạch ngang.';
  for (let row = firstRow; row <= lastRow; row++) {
    const cell = sheet.getCell(row, column);
    if (cell.value instanceof Date) cell.value = cell.value.toISOString().slice(0, 10).split('-').reverse().join('/');
    cell.numFmt = '@';
    cell.dataValidation = { type: 'custom', allowBlank: true,
      formulae: [`OR(${cell.address}="",${validDate(cell.address)})`], showInputMessage: true, promptTitle: 'Ngày dd/mm/yyyy',
      prompt: 'Bắt buộc dd/mm/yyyy, ví dụ 12/02/2026. Chỉ dùng dấu /; ngày và tháng đủ 2 chữ số.',
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Ngày không hợp lệ',
      error: 'Chỉ nhận dd/mm/yyyy, ví dụ 12/02/2026. Không dùng dấu chấm, gạch ngang hoặc bỏ số 0.' };
  }
  if (lastRow >= firstRow) {
    const first = sheet.getCell(firstRow, column).address, last = sheet.getCell(lastRow, column).address;
    sheet.addConditionalFormatting({ ref: `${first}:${last}`, rules: [{ type: 'expression', priority: column,
      formulae: [`AND(${first}<>"",NOT(${validDate(first)}))`], style: { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } }, font: { color: { argb: 'FF991B1B' } } } }] });
  }
}
