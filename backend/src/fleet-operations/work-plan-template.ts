import { addJobSearch, jobHeaderRow, type ExcelJob } from '../common/utils/work-job-excel-search';
import { workLocationLabel } from '../common/utils/work-location-label';
import { Workbook } from 'exceljs';
import { outsideWorkColumns, outsideWorkSheet } from '../common/utils/work-plan-excel-columns';
import { planAssignmentCodes, planAssignmentColumns, planAssignmentNameColumns, planAssignmentRowLimit, planAssignmentSheet, planAssignmentUnitHeader, planAssignmentReferenceHeader, planHeaders, excelChoiceLabel, assignmentReferenceSheets, type AssignmentReferenceUnit } from '../common/utils/work-plan-excel-columns';
import { addAssignmentReferenceSheet, addWorkPlanExcelSheet as addSheet, type WorkPlanExcelValue } from '../common/utils/work-plan-excel-sheets';
import { ConflictException } from '@nestjs/common';
import { withFleetCode, withPlanCode, workDayAssignmentRowLimit } from '../common/utils/fleet-record-code';
import { applySlashDateColumn } from '../common/utils/excel-date-validation';
import { workBatchProgress } from '../fleet-work/fleet-work-status';
import type { WorkLocationChoice } from '../operational-locations/work-locations';

export const planTemplateName = 'Mau_ke_hoach_don_vi.xlsx';
export const outsideWorkTemplateName = 'Mau_giao_viec_phat_sinh.xlsx';
export { planHeaders };
const planWidths = [7, 36, 42, 10, 15, 20, 23, 31];
const instructions = 'Excel Microsoft 365 hỗ trợ AutoComplete khi gõ mã hoặc từ trong tên. Mở danh sách bằng mũi tên hoặc Alt + ↓. Upload sẽ kiểm tra lại.';
const lookupText = (cell: string) => `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(${cell},"~","~~"),"*","~*"),"?","~?")`;

export async function workPlanTemplate(references: { jobs: (ExcelJob & { outputUnit: string })[]; locations: WorkLocationChoice[]; unitName: string } = { jobs: [], locations: [], unitName: '' }) {
  const book = createBook();
  const header = references.jobs.length ? jobHeaderRow : 1;
  const sheet = addSheet(book, 'Kế hoạch', planHeaders, planWidths, [], planAssignmentRowLimit, header);
  const jobs = references.jobs.map(row => [excelChoiceLabel(row.code, row.name), row.code, row.name, row.outputUnit]);
  const places = references.locations.filter(row => row.status !== 'PENDING').map(row => [workLocationLabel(row), row.code, row.label, row.farmName, references.unitName]);
  const catalog = addSheet(book, 'Hạng mục công việc', ['Giá trị chọn', 'Mã công việc', 'Tên hạng mục công việc', 'ĐVT'], [65, 20, 55, 12], jobs);
  const locationSheet = addSheet(book, 'Vị trí', ['Giá trị chọn', 'Mã vị trí', 'Vị trí', 'Trang trại / Nguồn', 'Đơn vị / Xí nghiệp'], [60, 24, 36, 38, 32], places);
  locationSheet.getColumn(2).hidden = true;
  addJobSearch(sheet, catalog, references.jobs, 'B', 'A', planAssignmentRowLimit + header);
  for (let row = header + 1; row <= planAssignmentRowLimit + header; row++) {
    sheet.getCell(row, 1).value = { formula: `IF(B${row}="","",ROW()-${header})`, result: '' };
    if (jobs.length) {
      sheet.getCell(row, 4).value = { formula: `IF(B${row}="","",IFERROR(VLOOKUP(${lookupText(`B${row}`)},'Hạng mục công việc'!$A$2:$D$${jobs.length + 1},4,FALSE),IFERROR(VLOOKUP(${lookupText(`B${row}`)},'Hạng mục công việc'!$B$2:$D$${jobs.length + 1},3,FALSE),IFERROR(VLOOKUP(${lookupText(`B${row}`)},'Hạng mục công việc'!$C$2:$D$${jobs.length + 1},2,FALSE),""))))`, result: '' };
    }
    if (places.length) choose(sheet.getCell(row, 3), `INDIRECT("'Vị trí'!$A$2:$A$${places.length + 1}")`);
  }
  sheet.getCell(header, 2).note = 'Chọn nhóm ở C1 hoặc tìm công việc ở F1. ' + instructions;
  sheet.getCell(header, 3).note = 'Chọn vị trí thuộc đơn vị. Vị trí mới vẫn có thể nhập tay và đề xuất khi upload. ' + instructions;
  return Buffer.from(await book.xlsx.writeBuffer());
}

export async function outsideWorkTemplate(
  jobs: (ExcelJob & { outputUnit: string })[],
  units: { code: string; name: string; locations: WorkLocationChoice[] }[],
  references: AssignmentReferenceUnit[],
) {
  const book = createBook();
  const headers = ['STT', ...Object.values(outsideWorkColumns)];
  const header = jobs.length ? jobHeaderRow : 1;
  const sheet = addSheet(book, outsideWorkSheet, headers, [7, 19, 18, 18, 40, 22, 44, 36, 36, 38, 38, 35, 13, 20, 36], [], workDayAssignmentRowLimit, header);
  applySlashDateColumn(sheet, 2, header + 1, workDayAssignmentRowLimit + header, header);
  for (const column of [3, 4]) {
    sheet.getColumn(column).numFmt = 'hh:mm';
    sheet.getCell(header, column).note = 'Giờ làm việc theo HH:mm (24 giờ), ví dụ 17:00.';
  }
  for (const column of [6, 8, 9]) sheet.getColumn(column).numFmt = '@';
  for (const column of [12, 13]) sheet.getCell(header, column).alignment = { vertical: 'middle', horizontal: 'center', wrapText: false };
  sheet.getColumn(14).numFmt = '0.###';
  const dropdowns = new Map<number, string>();
  const addList = (name: string, column: number, length: number, sourceColumn = 'A') => {
    if (length) dropdowns.set(column, `INDIRECT("'${name}'!$${sourceColumn}$2:$${sourceColumn}$${length + 1}")`);
  };
  const jobSheet = 'Hạng mục công việc';
  const catalog = addSheet(book, jobSheet, ['Giá trị chọn', 'Mã công việc', 'Tên hạng mục công việc', 'ĐVT'], [65, 22, 48, 12],
    jobs.map(job => [excelChoiceLabel(job.code, job.name), job.code, job.name, job.outputUnit]));
  addJobSearch(sheet, catalog, jobs, 'F', 'B', workDayAssignmentRowLimit + header);
  const places = units.flatMap(unit => unit.locations.filter(place => place.status !== 'PENDING').map(place =>
    [workLocationLabel(place), place.code, place.label, place.farmName, unit.name]));
  addSheet(book, 'Vị trí', ['Giá trị chọn', 'Mã vị trí', 'Vị trí', 'Trang trại / Nguồn', 'Đơn vị / Xí nghiệp'], [65, 24, 36, 38, 32], places);
  addList('Vị trí', 7, places.length);
  addSheet(book, 'Đơn vị', ['Giá trị chọn', 'Mã đơn vị', 'Tên đơn vị'], [56, 24, 38],
    units.map(unit => [excelChoiceLabel(unit.code, unit.name), unit.code, unit.name]));
  addList('Đơn vị', 12, units.length);
  const resourceColumns = { vehicles: 8, supplements: 9, drivers: 10, leaders: 11 };
  for (const definition of assignmentReferenceSheets) {
    const { rowCount } = addAssignmentReferenceSheet(book, definition, references);
    addList(definition.sheet, resourceColumns[definition.kind], rowCount);
  }
  for (let row = header + 1; row <= workDayAssignmentRowLimit + header; row++) {
    for (const [column, range] of dropdowns) choose(sheet.getCell(row, column), range);
    if (!jobs.length) continue;
    const job = sheet.getCell(row, 6).address;
    const lookup = `VLOOKUP(${lookupText(job)},'${jobSheet}'!$B$2:$D$${jobs.length + 1}`;
    sheet.getCell(row, 5).value = { formula: `IF(${job}="","",IFERROR(${lookup},2,FALSE),""))`, result: '' };
    sheet.getCell(row, 13).value = { formula: `IF(${job}="","",IFERROR(IF(${lookup},3,FALSE)=0,"",${lookup},3,FALSE)),""))`, result: '' };
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function canExportWorkBatch(batch: { closedAt: Date | null; targetQuantity: number; acceptedQuantity: number; managementUnit: { status?: string }; plan: { extractionStatus?: string } | null }) {
  return batch.managementUnit.status !== 'INACTIVE' && !batch.closedAt && workBatchProgress(batch.targetQuantity, batch.acceptedQuantity).remainingQuantity > 0 && (!batch.plan?.extractionStatus || batch.plan.extractionStatus === 'READY');
}

export function workPlanAssignmentWorkbook(batches: Array<{
  id: number; createdAt: Date; title: string; workLocation: string; outputUnit: string; targetQuantity: number;
  acceptedQuantity: number; closedAt: Date | null; startDate: Date; expectedEndDate: Date | null; notes: string | null;
  managementUnitId?: number; managementUnit: { name: string; status?: string }; plan: { id: number; createdAt: Date; extractionStatus?: string } | null; planReference?: string | null;
}>, references: AssignmentReferenceUnit[] = []) {
  const eligible = batches.filter(canExportWorkBatch);
  if (!eligible.length) throw new ConflictException('Không có đợt đang mở và còn khối lượng để giao việc.');
  const inputs = Object.entries(planAssignmentColumns).flatMap(([key, label]) => [label, ...(key === 'vehicleCode' ? [planAssignmentNameColumns.vehicleName] : key === 'supplementalCode' ? [planAssignmentNameColumns.supplementalName] : [])]);
  const headers = [...planHeaders.slice(0, 5), planAssignmentUnitHeader, ...inputs, ...planHeaders.slice(5), ...Object.values(planAssignmentCodes), planAssignmentReferenceHeader];
  const widths = headers.map((header, index) => index < 5 ? planWidths[index] : header === planAssignmentUnitHeader ? 28 : header === planAssignmentNameColumns.vehicleName || header === planAssignmentNameColumns.supplementalName ? 36 : header === planAssignmentColumns.vehicleCode || header === planAssignmentColumns.supplementalCode || header === planAssignmentColumns.driverName || header === planAssignmentColumns.leaderName ? 48 : 23);
  const rows = eligible.map((batch, index) => [index + 1, batch.title, batch.workLocation, batch.outputUnit,
    workBatchProgress(batch.targetQuantity, batch.acceptedQuantity).remainingQuantity, batch.managementUnit.name,
    ...Array(inputs.length).fill(null), batch.startDate, batch.expectedEndDate, batch.notes,
    withFleetCode(batch).displayCode, null, batch.plan ? withPlanCode(batch.plan).displayCode : null, batch.planReference ?? null] as WorkPlanExcelValue[]);
  const book = createBook(), sheet = addSheet(book, planAssignmentSheet, headers, widths, rows);
  for (const header of [planAssignmentColumns.startTime, planAssignmentColumns.endTime]) {
    sheet.getCell(1, headers.indexOf(header) + 1).note = 'Nhập giờ theo HH:mm (24 giờ). Ví dụ, 17h hoặc 05:00 PM được hiểu là 17:00.';
  }
  for (const definition of assignmentReferenceSheets) {
    const { ranges, rowCount } = addAssignmentReferenceSheet(book, definition, references);
    const inputColumn = headers.indexOf(definition.input) + 1;
    for (const [index, batch] of eligible.entries()) {
      const row = index + 2, name = ranges.get(batch.managementUnitId);
      if (name) choose(sheet.getCell(row, inputColumn), name);
      if (definition.output && rowCount) {
        const input = sheet.getCell(row, inputColumn).address;
        sheet.getCell(row, headers.indexOf(definition.output) + 1).value = { formula: `IF(${input}="","",IFERROR(VLOOKUP(${lookupText(input)},'${definition.sheet}'!$A$2:$C$${rowCount + 1},3,FALSE),IFERROR(VLOOKUP(${lookupText(input)},'${definition.sheet}'!$B$2:$C$${rowCount + 1},2,FALSE),"")))`, result: '' };
      }
    }
    sheet.getCell(1, inputColumn).note = 'Danh sách theo đơn vị của dòng giao việc. ' + instructions;
  }
  return book.xlsx.writeBuffer().then(bytes => Buffer.from(bytes));
}

function createBook() {
  const book = new Workbook(); book.creator = 'THACO AGRI'; book.calcProperties.fullCalcOnLoad = true; return book;
}
function choose(cell: import('exceljs').Cell, formula: string) {
  cell.dataValidation = { type: 'list', allowBlank: true, formulae: [formula], showInputMessage: true, promptTitle: 'Gợi ý theo danh mục', prompt: instructions };
}
