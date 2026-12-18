import type { Workbook, Worksheet } from 'exceljs';
import { applySlashDateColumn } from './excel-date-validation';
import { assignmentReferenceSheets, excelAssetKind, excelChoiceLabel, planAssignmentCodes, planAssignmentColumns, planAssignmentSheet, planHeaders, type AssignmentReferenceUnit } from './work-plan-excel-columns';

export type WorkPlanExcelValue = string | Date | number | null;

export function addWorkPlanExcelSheet(book: Workbook, name: string, headers: string[], widths: number[], rows: WorkPlanExcelValue[][], blankRows = 0, headerRow = 1): Worksheet {
  const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: headerRow, showGridLines: false }] });
  sheet.columns = widths.map(width => ({ width }));
  sheet.getRow(headerRow).values = headers;
  sheet.addRows(rows);
  if (name === 'Kế hoạch' || name === planAssignmentSheet) {
    sheet.getColumn(3).numFmt = '@'; sheet.getColumn(5).numFmt = '0.###';
    for (const header of [planHeaders[5], planHeaders[6], planAssignmentColumns.date]) if (headers.includes(header)) sheet.getColumn(headers.indexOf(header) + 1).numFmt = '@';
    for (const header of [planAssignmentColumns.startTime, planAssignmentColumns.endTime]) if (headers.includes(header)) sheet.getColumn(headers.indexOf(header) + 1).numFmt = 'hh:mm';
    for (const header of [planAssignmentColumns.vehicleCode, planAssignmentColumns.supplementalCode, ...Object.values(planAssignmentCodes)]) if (headers.includes(header)) sheet.getColumn(headers.indexOf(header) + 1).numFmt = '@';
    if (headers.includes(planAssignmentColumns.quantity)) sheet.getColumn(headers.indexOf(planAssignmentColumns.quantity) + 1).numFmt = '0.###';
  } else { sheet.getColumn(2).numFmt = '@'; }
  for (let rowIndex = headerRow; rowIndex <= Math.max(rows.length, blankRows) + headerRow; rowIndex++) {
    const row = sheet.getRow(rowIndex); row.height = rowIndex === headerRow ? 38 : 30;
    for (let column = 1; column <= headers.length; column++) {
      const cell = row.getCell(column);
      cell.font = { name: 'Calibri', size: 11, bold: rowIndex === headerRow, color: { argb: rowIndex === headerRow ? 'FFFFFFFF' : 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: rowIndex === headerRow ? 'center' : undefined, wrapText: true };
      const edge = { style: 'thin' as const, color: { argb: 'FFCBD5E1' } }; cell.border = { top: edge, left: edge, bottom: edge, right: edge };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowIndex === headerRow ? 'FF065F46' : rowIndex % 2 === 0 ? 'FFF0F7F3' : 'FFFFFFFF' } };
    }
  }
  if (name === 'Kế hoạch' || name === planAssignmentSheet) {
    for (const header of [planHeaders[5], planHeaders[6], planAssignmentColumns.date]) {
      const column = headers.indexOf(header) + 1;
      if (!column) continue;
      applySlashDateColumn(sheet, column, headerRow + 1, Math.max(rows.length, blankRows) + headerRow, headerRow);
    }
  }
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: Math.max(rows.length, blankRows) + headerRow, column: headers.length } }; return sheet;
}

export function addAssignmentReferenceSheet(
  book: Workbook,
  definition: typeof assignmentReferenceSheets[number],
  references: AssignmentReferenceUnit[],
  listColumn: 'A' | 'B' = 'A',
) {
  const data: string[][] = [];
  const ranges = new Map<number, string>();
  for (const unit of references) {
    const start = data.length + 2;
    const entries = unit[definition.kind].map(entry => {
      const kind = 'kind' in entry ? excelAssetKind(entry.kind) : '';
      return [excelChoiceLabel(entry.code, entry.name, kind), entry.code, entry.name, unit.name, kind];
    });
    data.push(...entries);
    if (entries.length) {
      const name = `Work_${definition.kind}_${unit.id}`;
      book.definedNames.add(`'${definition.sheet}'!$${listColumn}$${start}:$${listColumn}$${start + entries.length - 1}`, name);
      ranges.set(unit.id, name);
    }
  }
  addWorkPlanExcelSheet(book, definition.sheet, ['Giá trị chọn', 'Mã', 'Tên', 'Đơn vị / Xí nghiệp', 'Loại'], [75, 24, 45, 32, 24], data);
  return { ranges, rowCount: data.length };
}
