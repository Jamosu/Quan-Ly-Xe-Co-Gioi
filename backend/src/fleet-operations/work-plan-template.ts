import { Workbook } from 'exceljs';

export const planTemplateName = 'Mau_ke_hoach_don_vi.xlsx';
export const planHeaders = ['STT', 'Hạng mục công việc', 'Vị trí', 'ĐVT', 'Khối lượng', 'Thời gian bắt đầu', 'Thời gian hoàn thành', 'Ghi chú – Diễn giải'];

export async function workPlanTemplate() {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Kế hoạch', { views: [{ state: 'frozen', ySplit: 1 }] });
  const widths = [7, 29, 19, 9, 14, 20, 23, 31];
  sheet.columns = planHeaders.map((header, index) => ({ header, width: widths[index] }));
  sheet.getColumn(3).numFmt = '@';
  sheet.getColumn(5).numFmt = '0.###';
  for (const col of [6, 7]) sheet.getColumn(col).numFmt = 'dd/mm/yyyy';
  for (const [index, location, quantity] of [[1, '17.5', 13.75], [2, '17.6', 14.125], [3, '17.7', 14]] as const) {
    sheet.addRow([index, 'Ủi đường canh tác', location, 'Km', quantity, new Date(Date.UTC(2026, 10, index)), new Date(Date.UTC(2026, 11, index)), 'Dòng minh họa']);
  }
  for (let rowIndex = 1; rowIndex <= 4; rowIndex++) {
    const row = sheet.getRow(rowIndex);
    row.height = rowIndex === 1 ? 29 : 18;
    for (let column = 1; column <= planHeaders.length; column++) {
      const cell = row.getCell(column);
      cell.font = { name: 'Calibri', size: 11, bold: rowIndex === 1, color: { argb: rowIndex === 1 ? 'FFFFFFFF' : 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: rowIndex === 1 ? 'center' : undefined, wrapText: true };
      const edge = { style: 'thin' as const, color: { argb: 'FFCBD5E1' } };
      cell.border = { top: edge, left: edge, bottom: edge, right: edge };
      if (rowIndex === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
    }
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
