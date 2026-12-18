import { applySlashDateColumn } from '../../../backend/src/common/utils/excel-date-validation';
import type { DailyValues } from '../api/dailyReportsApi';
import type { DailyEntry } from '../api/dailyReportsApi';
import type { FleetWorkEntry } from '../api/fleetWorkApi';
import { fleetLocalDay } from '../../../backend/src/common/utils/fleet-record-code';
import { DAILY_DIARY_WORKFLOW, diaryStatusLabel } from '../../../backend/src/common/utils/daily-diary-workflow';
import { DAILY_REPORT_FIELDS, dailyReportJobName, VEHICLE_METER_FIELDS } from './dailyReportFields';

// CGTC AD, A:T, in docs/2026-BÁO CÁO HIỆU QUẢ HĐ CỦA MMTB KV LP+DP.xlsx.
export const DAILY_WORK_COLORS = { header: 'FFE2F0D9', reference: 'FFF3F3F3', idle: 'FFCFE2F3', missingMeter: 'FFFFF2CC', border: 'FF94A38C', extra: 'FFE7E6E6' };
const referenceFields = new Set(['equipmentCode', 'operatorName', 'teamLeaderName', 'workLocation', 'jobCode', 'actualOutput', 'receivedFuel']);
export function dailyWorkCellColor(key: string, value: unknown) {
  if (key === 'idleHours') return DAILY_WORK_COLORS.idle;
  if (VEHICLE_METER_FIELDS.slice(0, 2).includes(key)) return value == null || value === '' ? DAILY_WORK_COLORS.missingMeter : DAILY_WORK_COLORS.reference;
  return referenceFields.has(key) ? DAILY_WORK_COLORS.reference : 'FFFFFFFF';
}
export interface DailyWorkExportRow { values: DailyValues; extra: Record<string, string | number | null | undefined>; unitId?: number; unitName?: string }
export function assignmentReportRows(assignments: Array<FleetWorkEntry & { reports: DailyEntry[] }>): DailyWorkExportRow[] {
  const scheduleFormat = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
  const statuses = { ASSIGNED: 'Chờ tài xế nhận', IN_PROGRESS: 'Đang thực hiện', COMPLETED: 'Hoàn thành' };
  const diaryStatuses = { DRAFT: 'Chờ nhập nhật ký', SUBMITTED_ON_TIME: 'Chờ xác nhận', ACCEPTED: 'Hoàn thành', REVISION_REQUESTED: 'Trả lại chỉnh sửa' };
  return assignments.flatMap(work => (work.reports.length ? work.reports : [undefined]).map(report => ({
    unitId: work.managementUnitId, unitName: work.snapshotJson.unitName,
    values: {
      equipmentName: work.snapshotJson.assetName,
      equipmentCode: work.snapshotJson.assetCode, operatorName: work.snapshotJson.driverName, teamLeaderName: work.snapshotJson.teamLeaderName || '',
      workLocation: work.workLocation, jobCode: work.snapshotJson.jobCode, jobName: work.snapshotJson.jobName, outputUnit: work.outputUnit,
      ...(report?.valuesJson || {}), workDate: report?.reportDate.slice(0, 10) || fleetLocalDay(work.startAt), assignmentTitle: report?.valuesJson.assignmentTitle || work.title,
    },
    extra: { unit: work.snapshotJson.unitName, plannedQuantity: work.plannedQuantity, schedule: `${scheduleFormat.format(new Date(work.startAt))} → ${scheduleFormat.format(new Date(work.endAt))}`,
      batch: work.batch?.title, assignmentNotes: work.notes, user: report?.updatedBy?.fullName || work.updatedBy.fullName,
      status: work.displayStatus ? statuses[work.displayStatus] : '', diaryStatus: report ? DAILY_DIARY_WORKFLOW.staffDirectCompletion ? diaryStatusLabel(report.status) : diaryStatuses[report.status] : 'Chờ nhập nhật ký' },
  })));
}
export interface DailyWorkWorkbookOptions {
  title: string; period: string; sortDirection: 'asc' | 'desc';
  extraColumns: Array<{ key: string; label: string }>;
  splitByUnit?: boolean;
}

export async function buildDailyWorkWorkbook(rows: DailyWorkExportRow[], options: DailyWorkWorkbookOptions) {
  const ExcelJS = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'THACO AGRI';
  if (!options.splitByUnit) {
    appendReportSheet(book, rows, options, 'Báo cáo MMTB');
    return book;
  }
  const groups = new Map<string, { name: string; rows: DailyWorkExportRow[] }>();
  for (const row of rows) {
    const name = row.unitName?.trim() || String(row.extra.unit || row.values.unitName || '').trim() || (row.unitId ? `Đơn vị ${row.unitId}` : 'Chưa xác định đơn vị');
    const key = row.unitId != null ? `id:${row.unitId}` : `name:${name}`;
    if (!groups.has(key)) groups.set(key, { name, rows: [] });
    groups.get(key)!.rows.push(row);
  }
  const sheetOptions = { ...options, extraColumns: options.extraColumns.filter(column => column.key !== 'unit') };
  if (!groups.size) appendReportSheet(book, [], sheetOptions, 'Báo cáo MMTB');
  for (const group of groups.values()) {
    let base = group.name.replace(/[\\/*?:\[\]\u0000-\u001f]/g, ' ').replace(/^[\s']+|[\s']+$/g, '') || 'Đơn vị';
    if (base.toLowerCase() === 'history') base = 'Đơn vị History';
    const shorten = (length: number) => base.slice(0, length).replace(/[\uD800-\uDBFF]$/, '').replace(/[\s']+$/g, '');
    let sheetName = shorten(31);
    for (let suffix = 2; book.worksheets.some(sheet => sheet.name.toLowerCase() === sheetName.toLowerCase()); suffix++) {
      const ending = ` (${suffix})`;
      sheetName = shorten(31 - ending.length) + ending;
    }
    appendReportSheet(book, group.rows, { ...sheetOptions, title: `${options.title} — ${group.name}` }, sheetName);
  }
  return book;
}

function appendReportSheet(book: import('exceljs').Workbook, rows: DailyWorkExportRow[], options: DailyWorkWorkbookOptions, name: string) {
  const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', xSplit: 2, ySplit: 6 }] });
  const coreColumns = DAILY_REPORT_FIELDS.length + 1, lastColumn = coreColumns + options.extraColumns.length;
  const widths = [7.57, 14.86, 27.57, 15.86, 17.43, 19.14, 19.86, 12.57, 32, 12.86, 12.86, 18.43, 9, 15, 13, 13, 16, 17, 14, 30];
  sheet.columns = Array.from({ length: lastColumn }, (_, index) => ({ width: widths[index] ?? 23 }));
  const mergeLabel = (r1: number, c1: number, r2: number, c2: number, label: string) => {
    if (r1 !== r2 || c1 !== c2) sheet.mergeCells(r1, c1, r2, c2);
    sheet.getCell(r1, c1).value = label;
  };
  mergeLabel(1, 1, 1, lastColumn, options.title);
  mergeLabel(2, 1, 4, 1, 'STT');
  DAILY_REPORT_FIELDS.slice(0, 8).forEach((field, index) => mergeLabel(2, index + 2, 4, index + 2, field.label));
  mergeLabel(2, 10, 3, 11, 'CHỈ SỐ ĐỒNG HỒ\nGIỜ/KM');
  mergeLabel(4, 10, 4, 10, 'BẮT ĐẦU'); mergeLabel(4, 11, 4, 11, 'KẾT THÚC');
  mergeLabel(2, 12, 4, 12, 'TỔNG GIỜ/KM HOẠT ĐỘNG');
  mergeLabel(2, 13, 2, 16, 'NĂNG SUẤT HOẠT ĐỘNG');
  DAILY_REPORT_FIELDS.slice(11, 15).forEach((field, index) => mergeLabel(3, index + 13, 4, index + 13, field.label));
  mergeLabel(2, 17, 2, 19, 'QUẢN TRỊ NHIÊN LIỆU');
  mergeLabel(3, 17, 3, 18, 'ĐỊNH MỨC NHIÊN LIỆU TIÊU HAO (L)');
  mergeLabel(4, 17, 4, 17, 'Định mức l/h hoặc l/km');
  mergeLabel(4, 18, 4, 18, 'Tiêu hao theo định mức');
  mergeLabel(3, 19, 4, 19, 'NHIÊN LIỆU THỰC NHẬN');
  mergeLabel(2, 20, 4, 20, 'GHI CHÚ');
  options.extraColumns.forEach((column, index) => mergeLabel(2, coreColumns + index + 1, 4, coreColumns + index + 1, column.label));
  for (let column = 1; column <= lastColumn; column++) sheet.getCell(5, column).value = column;
  mergeLabel(6, 1, 6, lastColumn, options.period);
  rows.forEach((row, index) => {
    const values = [options.sortDirection === 'desc' ? rows.length - index : index + 1, ...DAILY_REPORT_FIELDS.map(field => {
      const value = field.key === 'jobName' ? dailyReportJobName(row.values) : row.values[field.key];
      if (field.key === 'workDate' && value && /^\d{4}-\d{2}-\d{2}/.test(String(value))) return String(value).slice(0, 10).split('-').reverse().join('/');
      return value == null || value === '' ? VEHICLE_METER_FIELDS.includes(field.key) ? '-' : null : value;
    }), ...options.extraColumns.map(column => row.extra[column.key] ?? null)];
    const excelRow = sheet.addRow(values);
    excelRow.height = 36;
    excelRow.eachCell({ includeEmpty: true }, (cell, column) => {
      const field = DAILY_REPORT_FIELDS[column - 2];
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: field ? dailyWorkCellColor(field.key, row.values[field.key]) : 'FFFFFFFF' } };
      if (field?.key === 'workDate') cell.numFmt = '@';
      else if (field && VEHICLE_METER_FIELDS.includes(field.key)) cell.numFmt = '0.######;-0.######;"-"';
      else if (typeof cell.value === 'number') cell.numFmt = '0.######';
    });
  });
  const border = { style: 'thin' as const, color: { argb: DAILY_WORK_COLORS.border } };
  sheet.eachRow(row => row.eachCell({ includeEmpty: true }, (cell, column) => {
    cell.font = { name: 'Cambria', size: 12, color: { argb: 'FF000000' }, bold: row.number <= 6 };
    cell.alignment = { vertical: 'middle', horizontal: row.number <= 5 || column === 1 || column === 2 ? 'center' : typeof cell.value === 'number' ? 'right' : 'left', wrapText: true };
    cell.border = { top: border, right: border, bottom: border, left: border };
    if (row.number >= 2 && row.number <= 5) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: column <= coreColumns ? DAILY_WORK_COLORS.header : DAILY_WORK_COLORS.extra } };
  }));
  applySlashDateColumn(sheet, 2, 7, sheet.rowCount, 2);
  sheet.getRow(1).height = 26; sheet.getCell(1, 1).font = { name: 'Cambria', size: 14, bold: true };
  [2, 3, 4].forEach(row => { sheet.getRow(row).height = 28; });
  sheet.getRow(5).height = 20; sheet.getRow(6).height = 24;
  sheet.autoFilter = { from: { row: 5, column: 1 }, to: { row: Math.max(6, sheet.rowCount), column: lastColumn } };
  sheet.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:6' };
  sheet.pageSetup.printArea = `A1:${sheet.getColumn(lastColumn).letter}${Math.max(6, sheet.rowCount)}`;
}

export async function downloadDailyWorkWorkbook(book: Awaited<ReturnType<typeof buildDailyWorkWorkbook>>, filename: string) {
  const bytes = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
